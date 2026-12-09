'use client';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Check, Package, Pencil, Plus, RefreshCw, X } from 'lucide-react';
import {
  byPackageName,
  normalizePackageInput,
  PURCHASE_LIMITS,
  PURCHASE_TAG_LABELS,
  PURCHASE_TAG_NAMES,
  PURCHASE_TAGS,
  type PurchasePackage,
  type PurchasePackageInput,
  type PurchasePackagesResponse,
  type PurchaseTag,
} from '@/domain/purchases';
import { Chip, TAG_SOLID, TAG_TONE } from '@/modules/pendencias/parts';
import { HelpNote } from '@/modules/layout/help-note';
import { useToast } from '@/modules/layout/toast';
import { Callout } from '@/modules/planejamento/ui';

/** Configurações › Pacotes de compra (central de compras, fase 1, 09/12/2026, Tela 2 e regra 2 do modelo aprovado
 * "Central de compras · fase 1"). Cadastro ÚNICO para todas as obras do que o Suprimentos cota: nome, etiqueta MAT
 * ou EQP, lead time padrão em dias úteis, palavras para a sugestão e ativo. Lê e grava por `/api/compras/pacotes`,
 * que só aceita quem tem o módulo Compras (admin e quem desenvolve sempre têm): a rota decide, e a seção só aparece
 * para quem ela aceita (403 → nada é desenhado; `available: false` → o aviso da migração 0071). A ligação dos
 * pacotes com os serviços não é aqui: fica na aba Compras do Dashboard geral e no painel do bloco da Linha de
 * Balanço. Pacote não se exclui: desativa, e as ligações que já tem continuam valendo. */

const ROUTE = '/api/compras/pacotes';

type State =
  | { status: 'loading' }
  /** A rota negou (403): a pessoa não tem o módulo Compras. */
  | { status: 'hidden' }
  | { status: 'error'; message: string }
  | { status: 'unavailable'; message: string }
  | { status: 'ready'; packages: PurchasePackage[] };

class PackagesError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'PackagesError';
  }
}
async function readResponse(res: Response): Promise<PurchasePackagesResponse> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new PackagesError((body as { error?: string }).error ?? 'Falha na comunicação com o servidor.', res.status);
  return body as PurchasePackagesResponse;
}
const toState = (body: PurchasePackagesResponse): State =>
  body.available
    ? { status: 'ready', packages: body.packages }
    : { status: 'unavailable', message: body.message ?? 'Aplique a migração 0071_purchase_packages.sql no Supabase.' };
const failureOf = (cause: unknown): State =>
  cause instanceof PackagesError && cause.status === 403
    ? { status: 'hidden' }
    : { status: 'error', message: cause instanceof Error ? cause.message : 'Falha na comunicação com o servidor.' };

// ─── Formulário (parte pura, coberta por tests/purchase-packages-settings.test.ts) ──────────────────────────────────

/** O que a linha de edição guarda: o lead time fica em texto até gravar (campo vazio não é zero). */
export interface PackageForm {
  name: string;
  tag: PurchaseTag;
  leadTimeDays: string;
  keywords: string;
  active: boolean;
}
export const EMPTY_PACKAGE_FORM: PackageForm = { name: '', tag: 'mat', leadTimeDays: '', keywords: '', active: true };
export const packageFormOf = (pkg: PurchasePackage): PackageForm => ({
  name: pkg.name,
  tag: pkg.tag,
  leadTimeDays: String(pkg.leadTimeDays),
  keywords: pkg.keywords,
  active: pkg.active,
});

/** Confere o formulário antes de mandar, com a MESMA regra da rota (`normalizePackageInput`) e a mensagem pronta
 * para a tela; o lead time em branco ou com letras cai na mensagem do lead time. */
export function parsePackageForm(form: PackageForm): { ok: true; input: PurchasePackageInput } | { ok: false; message: string } {
  const lead = form.leadTimeDays.trim();
  const leadTimeDays = /^\d+$/.test(lead) ? Number(lead) : Number.NaN;
  try {
    return { ok: true, input: normalizePackageInput({ ...form, leadTimeDays }) };
  } catch (cause) {
    return { ok: false, message: cause instanceof Error ? cause.message : 'Pedido inválido.' };
  }
}

/** "5 dias úteis", "1 dia útil". */
export const leadTimeText = (days: number) => `${days} ${days === 1 ? 'dia útil' : 'dias úteis'}`;

// ─── Tela ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Grava um pacote (sem `id` cria; com `id` altera) e devolve o cadastro inteiro atualizado. Lança `PackagesError`
 * com a mensagem da rota. */
export type SavePackage = (id: string | undefined, input: PurchasePackageInput) => Promise<void>;

function TagPicker({ value, onChange, disabled }: { value: PurchaseTag; onChange: (tag: PurchaseTag) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Etiqueta do pacote" className="flex gap-1">
      {PURCHASE_TAGS.map(tag => {
        const checked = value === tag;
        return (
          <button
            key={tag}
            type="button"
            role="radio"
            aria-checked={checked}
            title={PURCHASE_TAG_NAMES[tag]}
            disabled={disabled}
            onClick={() => {
              if (!checked) onChange(tag);
            }}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ring-1 ring-inset transition disabled:opacity-60 ${
              checked ? TAG_SOLID[tag] : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'
            }`}
          >
            {PURCHASE_TAG_LABELS[tag]}
            <span className="sr-only"> ({PURCHASE_TAG_NAMES[tag]})</span>
          </button>
        );
      })}
    </div>
  );
}

/** A linha de inclusão ou de edição, dentro da própria tabela: os cinco campos, Salvar e Cancelar; o erro da rota (ou
 * da conferência local) sai numa linha abaixo, sem fechar o formulário. */
function PackageFormRow({
  initial,
  onSave,
  onCancel,
  isNew,
}: {
  initial: PackageForm;
  onSave: (input: PurchasePackageInput) => Promise<void>;
  onCancel: () => void;
  isNew: boolean;
}) {
  const [form, setForm] = useState<PackageForm>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof PackageForm>(key: K, value: PackageForm[K]) => setForm(current => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const parsed = parsePackageForm(form);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSave(parsed.input);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível gravar o pacote de compra.');
      setBusy(false);
    }
  };
  // Uma `<form>` não pode envolver linhas da tabela: os campos apontam para ela pelo `form=`.
  const formId = isNew ? 'purchase-package-new' : 'purchase-package-edit';
  return (
    <>
      <tr className="bg-primary-soft/40">
        <th scope="row">
          <form id={formId} onSubmit={submit} />
          <input
            form={formId}
            className="field w-full min-w-44 py-1.5 text-sm"
            value={form.name}
            maxLength={PURCHASE_LIMITS.name}
            placeholder="Nome do pacote"
            aria-label="Nome do pacote"
            autoFocus
            required
            disabled={busy}
            onChange={e => set('name', e.target.value)}
          />
        </th>
        <td>
          <TagPicker value={form.tag} onChange={tag => set('tag', tag)} disabled={busy} />
        </td>
        <td>
          <div className="flex items-center gap-2">
            <input
              form={formId}
              className="field w-20 py-1.5 text-sm"
              type="number"
              inputMode="numeric"
              min={0}
              max={PURCHASE_LIMITS.leadTime}
              step={1}
              value={form.leadTimeDays}
              aria-label="Lead time padrão em dias úteis"
              disabled={busy}
              onChange={e => set('leadTimeDays', e.target.value)}
            />
            <span className="whitespace-nowrap text-xs text-slate-400">dias úteis</span>
          </div>
        </td>
        <td>
          <input
            form={formId}
            className="field w-full min-w-56 py-1.5 text-sm"
            value={form.keywords}
            maxLength={PURCHASE_LIMITS.keywords}
            placeholder="concreto, usinado, bombeado"
            aria-label="Palavras para a sugestão, separadas por vírgula"
            disabled={busy}
            onChange={e => set('keywords', e.target.value)}
          />
        </td>
        <td>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              form={formId}
              type="checkbox"
              checked={form.active}
              disabled={busy}
              onChange={e => set('active', e.target.checked)}
              aria-label="Pacote ativo"
            />
            Ativo
          </label>
        </td>
        <td>
          <div className="flex items-center justify-end gap-1">
            <button type="submit" form={formId} className="button px-3 py-1.5 text-xs" disabled={busy}>
              <Check size={14} aria-hidden />
              {busy ? 'Gravando…' : 'Salvar'}
            </button>
            <button type="button" className="button-ghost px-3 py-1.5 text-xs" disabled={busy} onClick={onCancel}>
              <X size={14} aria-hidden />
              Cancelar
            </button>
          </div>
        </td>
      </tr>
      {error && (
        <tr>
          <td colSpan={6} className="py-2">
            <p className="text-xs font-medium text-danger" role="alert">
              {error}
            </p>
          </td>
        </tr>
      )}
    </>
  );
}

/** O painel da seção, com os dados já lidos (exportado para o teste desenhar os estados sem rede). */
export function PurchasePackagesSection({
  state,
  onSave,
  onRetry,
}: {
  state: Exclude<State, { status: 'loading' } | { status: 'hidden' }>;
  onSave: SavePackage;
  onRetry: () => void;
}) {
  const { toast } = useToast();
  /** `'new'` = linha de inclusão aberta; id = a linha em edição; `undefined` = nenhuma. */
  const [editing, setEditing] = useState<string | undefined>();
  const [toggling, setToggling] = useState<string | undefined>();
  const [retrying, setRetrying] = useState(false);
  const packages = state.status === 'ready' ? [...state.packages].sort(byPackageName) : [];

  const save = async (id: string | undefined, input: PurchasePackageInput) => {
    await onSave(id, input);
    setEditing(undefined);
    toast({ title: id ? `Pacote "${input.name}" alterado.` : `Pacote "${input.name}" cadastrado.`, tone: 'success' });
  };
  /** O interruptor Ativo grava o pacote inteiro com a marca trocada (a rota só tem o POST completo). */
  const toggle = async (pkg: PurchasePackage) => {
    if (toggling) return;
    setToggling(pkg.id);
    try {
      await onSave(pkg.id, { name: pkg.name, tag: pkg.tag, leadTimeDays: pkg.leadTimeDays, keywords: pkg.keywords, active: !pkg.active });
      toast({
        title: pkg.active ? `Pacote "${pkg.name}" desativado.` : `Pacote "${pkg.name}" ativado.`,
        description: pkg.active
          ? 'As ligações que ele já tem continuam valendo; ele só deixa de ser oferecido em ligação nova.'
          : undefined,
        tone: 'success',
      });
    } catch (cause) {
      toast({
        title: 'Não foi possível alterar o pacote.',
        description: cause instanceof Error ? cause.message : 'Falha na comunicação com o servidor.',
        tone: 'danger',
      });
    } finally {
      setToggling(undefined);
    }
  };
  const retry = async () => {
    setRetrying(true);
    await onRetry();
    setRetrying(false);
  };

  return (
    <section aria-labelledby="purchase-packages-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="purchase-packages-title" className="flex items-center gap-2 text-sm font-bold text-slate-800">
          <Package size={16} className="text-primary" aria-hidden />
          Pacotes de compra
        </h2>
        {state.status === 'ready' && (
          <button type="button" className="button" disabled={editing === 'new'} onClick={() => setEditing('new')}>
            <Plus size={15} aria-hidden />
            Novo pacote
          </button>
        )}
      </div>
      <div className="panel p-5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-sm text-slate-500">
            Um pacote é o que o Suprimentos cota: concreto, aço, esquadrias… Cada um tem etiqueta, lead time padrão em dias úteis e as
            palavras que o sistema usa para sugerir a ligação com os serviços. A lista é uma só para todas as obras.
          </p>
          <HelpNote title="Como funciona: pacotes de compra" compact>
            <p>
              <strong>Cadastro único.</strong> Os pacotes valem para todas as obras; cada obra só diz quais serviços da Linha de Balanço
              usam cada pacote. Edita quem tem o módulo Compras e o admin.
            </p>
            <p>
              <strong>A ligação com os serviços</strong> não é aqui: fica na aba <strong>Compras</strong> do Dashboard geral (botão
              &quot;Ligar serviços&quot;, obra a obra) ou no painel do bloco da <strong>Linha de Balanço</strong> (aba 1.1). Cada ligação
              pode ter lead time próprio; sem ele vale o padrão do pacote.
            </p>
            <p>
              <strong>Lead time padrão</strong> em dias úteis, no calendário da obra: &quot;começar até&quot; = véspera útil do início do
              serviço menos o lead time, a mesma conta do Quadro de Restrições. <strong>Palavras para a sugestão</strong>: separadas por
              vírgula; achadas no nome do serviço, sugerem este pacote (a ligação só vale depois de confirmada).
            </p>
            <p>
              <strong>Pacote inativo não some das ligações que já tem</strong>: as compras previstas continuam; ele só deixa de ser
              oferecido em ligação nova e no card. Pacote não se exclui, desativa.
            </p>
          </HelpNote>
        </div>

        {state.status === 'error' && (
          <div className="mt-3 space-y-3">
            <Callout tone="danger" role="alert">
              Não foi possível carregar os pacotes de compra. {state.message}
            </Callout>
            <button type="button" className="button-ghost" onClick={retry} disabled={retrying}>
              <RefreshCw size={15} aria-hidden />
              {retrying ? 'Tentando…' : 'Tentar de novo'}
            </button>
          </div>
        )}
        {state.status === 'unavailable' && (
          <div className="mt-3">
            <Callout tone="warning">
              Para cadastrar os pacotes de compra, aplique a migração <code>0071_purchase_packages.sql</code> no Supabase. {state.message}
            </Callout>
          </div>
        )}
        {state.status === 'ready' && (
          <>
            {!packages.length && editing !== 'new' ? (
              <p className="mt-3 text-sm text-slate-700">
                Nenhum pacote cadastrado. Sem pacotes não existe compra prevista: cadastre o que o Suprimentos cota.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto custom-scrollbar" role="region" aria-label="Pacotes de compra" tabIndex={0}>
                <table className="data-table min-w-[820px]">
                  <thead>
                    <tr>
                      <th scope="col">Pacote</th>
                      <th scope="col">Etiqueta</th>
                      <th scope="col">Lead time padrão (dias úteis)</th>
                      <th scope="col">Palavras para a sugestão</th>
                      <th scope="col">Ativo</th>
                      <th scope="col">
                        <span className="sr-only">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {editing === 'new' && (
                      <PackageFormRow
                        isNew
                        initial={EMPTY_PACKAGE_FORM}
                        onSave={input => save(undefined, input)}
                        onCancel={() => setEditing(undefined)}
                      />
                    )}
                    {packages.map(pkg =>
                      editing === pkg.id ? (
                        <PackageFormRow
                          key={pkg.id}
                          isNew={false}
                          initial={packageFormOf(pkg)}
                          onSave={input => save(pkg.id, input)}
                          onCancel={() => setEditing(undefined)}
                        />
                      ) : (
                        <tr key={pkg.id} className={pkg.active ? undefined : 'text-slate-400'}>
                          <th scope="row" className={pkg.active ? undefined : 'font-medium text-slate-500'}>
                            {pkg.name}
                          </th>
                          <td>
                            <Chip tone={TAG_TONE[pkg.tag]} title={PURCHASE_TAG_NAMES[pkg.tag]}>
                              {PURCHASE_TAG_LABELS[pkg.tag]}
                            </Chip>
                          </td>
                          <td className="whitespace-nowrap">{leadTimeText(pkg.leadTimeDays)}</td>
                          <td className="max-w-xs">
                            {pkg.keywords ? (
                              <span className="block truncate text-xs" title={pkg.keywords}>
                                {pkg.keywords}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                          <td>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={pkg.active}
                              aria-label={`${pkg.name}: ${pkg.active ? 'ativo' : 'inativo'}`}
                              disabled={toggling === pkg.id || editing !== undefined}
                              onClick={() => toggle(pkg)}
                              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition disabled:opacity-60 ${
                                pkg.active ? 'bg-primary' : 'bg-slate-300'
                              }`}
                            >
                              <span
                                aria-hidden
                                className={`inline-block h-4 w-4 rounded-full bg-white shadow transition ${pkg.active ? 'translate-x-4' : 'translate-x-0.5'}`}
                              />
                            </button>
                            <span className="ml-2 align-middle text-xs">{pkg.active ? 'Ativo' : 'Inativo'}</span>
                          </td>
                          <td className="text-right">
                            <button
                              type="button"
                              className="button-ghost px-3 py-1.5 text-xs"
                              disabled={editing !== undefined || toggling !== undefined}
                              onClick={() => setEditing(pkg.id)}
                            >
                              <Pencil size={14} aria-hidden />
                              Editar
                            </button>
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">
              A lista real e os lead times vêm do Suprimentos. Pacote inativo continua nas ligações que já tem; só deixa de ser oferecido em
              ligação nova.
            </p>
          </>
        )}
      </div>
    </section>
  );
}

/** A seção inteira: lê a rota ao montar e decide se aparece. `fallback` é o que fica no lugar quando a rota nega
 * (quem não tem o módulo Compras): nas Configurações do não-admin, o aviso "Acesso restrito". `quiet` não desenha o
 * esqueleto enquanto a rota não responde (o não-admin sem o módulo não deve ver a seção piscar). */
export function PurchasePackages({ fallback, quiet = false }: { fallback?: ReactNode; quiet?: boolean }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const load = useCallback(async () => {
    try {
      const res = await fetch(ROUTE, { cache: 'no-store' });
      setState(toState(await readResponse(res)));
    } catch (cause) {
      setState(failureOf(cause));
    }
  }, []);
  useEffect(() => {
    let active = true;
    fetch(ROUTE, { cache: 'no-store' })
      .then(readResponse)
      .then(body => {
        if (active) setState(toState(body));
      })
      .catch((cause: unknown) => {
        if (active) setState(failureOf(cause));
      });
    return () => {
      active = false;
    };
  }, []);

  const save: SavePackage = async (id, input) => {
    const res = await fetch(ROUTE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(id ? { id } : {}), ...input }),
    });
    const body = await readResponse(res);
    setState(toState(body));
  };

  if (state.status === 'hidden') return <>{fallback ?? null}</>;
  if (state.status === 'loading')
    return quiet ? null : (
      <section aria-labelledby="purchase-packages-loading" className="panel p-5">
        <h2 id="purchase-packages-loading" className="flex items-center gap-2 text-sm font-bold text-slate-800">
          <Package size={16} className="text-primary" aria-hidden />
          Pacotes de compra
        </h2>
        <div className="mt-3 space-y-2" role="status" aria-label="Carregando os pacotes de compra">
          <div className="skeleton h-4 w-1/3" aria-hidden />
          <div className="skeleton h-4 w-1/2" aria-hidden />
        </div>
      </section>
    );
  return <PurchasePackagesSection state={state} onSave={save} onRetry={load} />;
}
