'use client';
import { useCallback, useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { LocalDate } from '@/domain/long-term-plan';
import {
  PURCHASE_LIMITS,
  PURCHASE_TAG_LABELS,
  PURCHASE_TAG_NAMES,
  type ServicePackagesCommand,
  type ServicePackagesResponse,
} from '@/domain/purchases';
import { useToast } from '@/modules/layout/toast';
import { TAG_TONE } from '@/modules/pendencias/parts';
import { formatDate } from '@/shared/format';
import { CommitField } from './lob-activity-panel';
import {
  addablePackages,
  leadTimeCommand,
  linkCommand,
  noPurchaseCommand,
  servicePackageLines,
  suggestionLabel,
  unlinkCommand,
} from './service-packages-model';

/** Pacotes de compra do serviço no painel do bloco da Linha de Balanço (09/12/2026, central de compras, regra 3
 * do modelo: "o mesmo campo aparece no painel do bloco da aba 1.1"). Lê e grava em /api/compras/servicos, a
 * mesma rota da tela "Ligar serviços" da aba Compras; um serviço por gravação, a lista inteira. Sem a migração
 * 0071 (`available: false`) ou sem acesso (403) a seção não aparece e o painel segue igual (regra 15). */

type Ready = Extract<ServicePackagesResponse, { available: true }>;
export type ServicePackagesState =
  { status: 'loading' } | { status: 'error' } | { status: 'unavailable' } | { status: 'ready'; data: Ready };

const url = (workId: string) => `/api/compras/servicos?workId=${encodeURIComponent(workId)}`;

/** Lê uma vez ao abrir a visão, de novo quando a janela volta ao foco e depois de cada gravação (a rota devolve
 * a obra inteira). No estilo de `useServiceRestrictions`. */
export function useServicePackages(workId: string, enabled: boolean) {
  const [state, setState] = useState<ServicePackagesState>({ status: 'loading' });
  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      const response = await fetch(url(workId), { cache: 'no-store' });
      if (response.status === 403) return setState({ status: 'unavailable' });
      const body = (await response.json().catch(() => null)) as ServicePackagesResponse | null;
      if (!response.ok || !body) throw new Error('Falha ao ler os pacotes do serviço.');
      setState(body.available ? { status: 'ready', data: body } : { status: 'unavailable' });
    } catch {
      // Falha na releitura não apaga o que já está na tela.
      setState(previous => (previous.status === 'ready' ? previous : { status: 'error' }));
    }
  }, [enabled, workId]);
  useEffect(() => {
    if (!enabled) return;
    // Lê fora do corpo do efeito (num microtask), como as outras telas com leitura própria.
    const first = setTimeout(() => void load(), 0);
    const onVisible = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(first);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, load]);
  /** Grava um serviço e troca o estado pelo retorno. Lança `Error` com a mensagem do servidor. */
  const save = useCallback(
    async (command: ServicePackagesCommand) => {
      const response = await fetch(url(workId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
      });
      const body = (await response.json().catch(() => ({}))) as Partial<Ready> & { error?: string };
      if (!response.ok) throw new Error(body.error ?? 'Não foi possível gravar os pacotes do serviço.');
      if (body.available) setState({ status: 'ready', data: body as Ready });
    },
    [workId],
  );
  return { state, reload: load, save };
}
export type ServicePackagesHook = ReturnType<typeof useServicePackages>;

const CHIP = 'inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-4 ring-1 ring-inset';
const SUGGESTED = `${CHIP} bg-amber-50 text-amber-800 ring-amber-200`;

export function ServicePackages({
  purchases,
  serviceId,
  readOnly,
  today,
  titleClassName,
}: {
  purchases: ServicePackagesHook;
  serviceId: string;
  /** Quem vê a Linha de Balanço em consulta não liga pacote, mesmo que a rota deixasse. */
  readOnly: boolean;
  today: LocalDate;
  titleClassName: string;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState('');
  const { state } = purchases;
  if (state.status === 'unavailable') return null;
  const data = state.status === 'ready' ? state.data : undefined;
  const entry = data?.services.find(s => s.id === serviceId);
  const canEdit = !!data?.canEdit && !readOnly;
  const lines = data && entry ? servicePackageLines(entry, data.packages, data.calendar, today) : [];
  const addable = data && entry ? addablePackages(data.packages, entry) : [];
  const suggestions = entry?.suggestions ?? [];
  const nameOf = (id: string) => data?.packages.find(p => p.id === id)?.name ?? 'pacote excluído';

  /** Toda gravação passa aqui: ocupado enquanto espera, erro vira aviso com a mensagem do servidor. */
  const send = async (command: ServicePackagesCommand) => {
    setBusy(true);
    try {
      await purchases.save(command);
      return true;
    } catch (error) {
      toast({
        title: 'Não foi possível gravar os pacotes de compra',
        description: error instanceof Error && error.message ? error.message : 'Falha na comunicação com o servidor.',
        tone: 'danger',
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className={titleClassName}>Pacotes de compra{data ? ` (${lines.length})` : ''}</p>
      {state.status === 'loading' && <p className="mt-1 text-xs text-slate-500">Carregando os pacotes de compra…</p>}
      {state.status === 'error' && (
        <p className="mt-1 text-xs text-slate-500">Não foi possível ler os pacotes de compra agora. Eles continuam na aba Compras.</p>
      )}
      {data && entry && (
        <>
          {entry.noPurchase && !lines.length && (
            <p className="mt-1 text-xs text-slate-600">
              Marcado como “não precisa de compra”.
              {canEdit && (
                <>
                  {' '}
                  <button type="button" className="text-link" disabled={busy} onClick={() => void send(noPurchaseCommand(entry, false))}>
                    Desfazer
                  </button>
                </>
              )}
            </p>
          )}
          {!entry.noPurchase && !lines.length && !suggestions.length && (
            <p className="mt-1 text-xs text-slate-500">Nenhum pacote de compra ligado a este serviço.</p>
          )}
          {lines.length > 0 && (
            <ul className="mt-1 space-y-1">
              {lines.map(line => (
                <li key={line.packageId} className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`${CHIP} ${TAG_TONE[line.tag]}`} title={PURCHASE_TAG_NAMES[line.tag]}>
                      {PURCHASE_TAG_LABELS[line.tag]}
                    </span>
                    <span className={`min-w-0 font-semibold ${line.missing ? 'italic text-slate-500' : 'text-slate-800'}`}>
                      {line.name}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        className="ml-auto rounded p-0.5 text-slate-400 hover:text-danger disabled:opacity-50"
                        aria-label={`Desligar o pacote ${line.name} deste serviço`}
                        disabled={busy}
                        onClick={() => void send(unlinkCommand(entry, line.packageId))}
                      >
                        <X size={13} aria-hidden />
                      </button>
                    )}
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1 tabular-nums text-slate-600">
                    <span>lead</span>
                    {canEdit ? (
                      <CommitField
                        type="number"
                        min={0}
                        max={PURCHASE_LIMITS.leadTime}
                        value={String(line.leadTimeDays)}
                        disabled={busy}
                        ariaLabel={`Lead time de ${line.name}, em dias úteis`}
                        className="field w-14 px-1.5 py-0.5 text-right text-xs tabular-nums"
                        onCommit={value => {
                          const days = Number(value);
                          if (value !== '' && Number.isInteger(days) && days >= 0 && days <= PURCHASE_LIMITS.leadTime)
                            void send(leadTimeCommand(entry, line.packageId, days));
                        }}
                      />
                    ) : (
                      <b>{line.leadTimeDays}</b>
                    )}
                    <span>d.u.{line.overridden ? ' (próprio)' : ''}</span>
                    {line.startBy ? (
                      <>
                        <span>· começar até</span>
                        <b className={line.late ? 'text-danger' : 'text-slate-800'}>{formatDate(line.startBy)}</b>
                        {entry.started && <span className="text-slate-400">· serviço iniciado</span>}
                      </>
                    ) : (
                      <span>· sem bloco lançado</span>
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {suggestions.length > 0 && (
            <ul className="mt-1 space-y-1">
              {suggestions.map(suggestion => (
                <li key={suggestion.packageId} className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className={SUGGESTED}>{suggestionLabel(suggestion)}</span>
                  <span className="font-semibold text-slate-700">{nameOf(suggestion.packageId)}</span>
                  {canEdit && (
                    <button
                      type="button"
                      className="text-link"
                      disabled={busy}
                      onClick={() => void send(linkCommand(entry, suggestion.packageId))}
                      title="Liga o pacote a este serviço; a sugestão só vale depois de confirmada"
                    >
                      Confirmar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {addable.length > 0 && (
                <>
                  <label htmlFor={`lob-add-package-${serviceId}`} className="sr-only">
                    Ligar outro pacote
                  </label>
                  <select
                    id={`lob-add-package-${serviceId}`}
                    className="field min-w-0 flex-1 py-1 text-xs"
                    value={adding}
                    disabled={busy}
                    onChange={event => setAdding(event.target.value)}
                  >
                    <option value="">Ligar outro pacote…</option>
                    {addable.map(pkg => (
                      <option key={pkg.id} value={pkg.id}>
                        {PURCHASE_TAG_LABELS[pkg.tag]} · {pkg.name} · {pkg.leadTimeDays} d.u.
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="button-ghost px-2 py-1 text-xs"
                    disabled={busy || !adding}
                    onClick={async () => {
                      if (adding && (await send(linkCommand(entry, adding)))) setAdding('');
                    }}
                  >
                    <Plus size={13} aria-hidden /> Ligar
                  </button>
                </>
              )}
              {!lines.length && !entry.noPurchase && (
                <button
                  type="button"
                  className="text-link text-xs"
                  disabled={busy}
                  onClick={() => void send(noPurchaseCommand(entry, true))}
                >
                  Não precisa de compra
                </button>
              )}
            </div>
          )}
          <p className="mt-1 text-[11px] text-slate-400">
            A compra é do serviço inteiro: “começar até” é a véspera útil do início do primeiro bloco menos o lead time, no calendário da
            obra.
          </p>
        </>
      )}
    </div>
  );
}
