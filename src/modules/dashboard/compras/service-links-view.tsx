'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, LoaderCircle, RefreshCw, X } from 'lucide-react';
import {
  PURCHASE_LIMITS,
  PURCHASE_TAG_LABELS,
  type PurchasePackage,
  type PurchasesPortfolioWork,
  type ServicePackagesCommand,
  type ServicePackagesEntry,
  type ServicePackagesResponse,
} from '@/domain/purchases';
import { useToast } from '@/modules/layout/toast';
import { TAG_TONE } from '@/modules/pendencias/parts';
import { Callout } from '@/modules/planejamento/ui';
import { formatDate } from '@/shared/format';
import { errorText, fetchServicePackages, saveServicePackages } from './api';
import {
  addablePackages,
  countUnlinked,
  draftChanged,
  draftOf,
  linksCommand,
  parseLeadTime,
  serviceSituation,
  suggestionLabel,
  workLabel,
  workOptions,
  type LinkDraft,
} from './purchases-view';

/** Tela 3 do modelo "Central de compras · fase 1" (09/12/2026): "Ligar serviços". Por obra, cada serviço da Linha
 * de Balanço recebe nenhum, um ou vários pacotes de compra, cada um com lead time próprio quando precisar (regra 3),
 * ou a marca "Não precisa de compra" para sair da conta dos "sem pacote". O sistema SUGERE o pacote pelo nome do
 * serviço e por uma ligação igual em outra obra, e a sugestão só vira ligação quando alguém confirma (regra 4).
 *
 * Cada mudança grava na hora, como o quadro (nota da Tela 3): confirmar sugestão, ligar outro pacote, desligar e a
 * marca "não precisa" mandam o serviço inteiro (`ServicePackagesCommand`) no POST; o lead time, que é digitado,
 * grava ao sair do campo ou no Enter. A resposta do POST é a obra inteira e substitui a lista, então as sugestões
 * já saem atualizadas. Sem `canEdit`, tudo é só leitura. Depois de gravar, `onSaved` avisa a aba para reler as
 * contagens das obras. */

/** A leitura guarda a obra a que pertence: trocar de aba mostra "carregando" sem um setState no efeito. */
type Load = { workId: string } & (
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'unavailable'; message: string }
  | { status: 'ready'; data: Extract<ServicePackagesResponse, { available: true }> }
);

export function ServiceLinksView({
  works,
  workId,
  onPickWork,
  onSaved,
}: {
  works: readonly PurchasesPortfolioWork[];
  /** Obra aberta (já conferida por `pickLinkWork`). */
  workId: string;
  onPickWork: (workId: string) => void;
  onSaved: () => void;
}) {
  const options = useMemo(() => workOptions(works), [works]);
  const [stored, setLoad] = useState<Load>({ status: 'loading', workId: '' });
  const [attempt, setAttempt] = useState(0);
  const apply = useCallback((of: string, response: ServicePackagesResponse) => {
    setLoad(
      response.available
        ? { status: 'ready', workId: of, data: response }
        : { status: 'unavailable', workId: of, message: response.message },
    );
  }, []);

  useEffect(() => {
    if (!workId) return;
    let active = true;
    fetchServicePackages(workId)
      .then(response => active && apply(workId, response))
      .catch(cause => active && setLoad({ status: 'error', workId, message: errorText(cause, 'Falha ao carregar os serviços da obra.') }));
    return () => {
      active = false;
    };
  }, [workId, attempt, apply]);

  // Leitura de outra obra (ou nenhuma ainda) = carregando esta.
  const load: Load = stored.workId === workId ? stored : { status: 'loading', workId };
  const retry = () => {
    setLoad({ status: 'loading', workId });
    setAttempt(n => n + 1);
  };
  const current = options.find(w => w.workId === workId);
  // O badge da aba acompanha o que está na tela depois de cada gravação, sem esperar a releitura da aba.
  const unlinked = (work: PurchasesPortfolioWork) =>
    work.workId === workId && load.status === 'ready' ? countUnlinked(load.data.services) : work.servicesUnlinked;

  if (!options.length)
    return (
      <section aria-label="Ligar serviços" className="panel p-6">
        <h2 className="text-[15px] font-semibold text-slate-900">Ligar serviços</h2>
        <p role="status" className="mt-1 text-sm text-slate-500">
          Nenhuma obra liberada para você tem Linha de Balanço lançada. A ligação serviço × pacote nasce dela.
        </p>
      </section>
    );

  return (
    <section aria-label="Ligar serviços" className="panel">
      <div className="border-b border-slate-100 px-4 py-3.5">
        <h2 className="text-[15px] font-semibold text-slate-900">Ligar serviços</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Serviços na ordem da Linha de Balanço, com o início do primeiro bloco. "Sugerido" é o pacote que o sistema propôs pelo nome do
          serviço ou por uma ligação igual em outra obra; só vale depois de confirmado.
        </p>
        <div role="tablist" aria-label="Obra" className="mt-3 flex flex-wrap gap-1">
          {options.map(work => {
            const on = work.workId === workId;
            const n = unlinked(work);
            return (
              <button
                key={work.workId}
                type="button"
                role="tab"
                aria-selected={on}
                title={work.name}
                onClick={() => onPickWork(work.workId)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  on ? 'border-primary bg-primary text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300'
                }`}
              >
                {workLabel(work)}
                <span className={`font-medium ${on ? 'text-white/80' : n ? 'text-amber-800' : 'text-slate-400'}`}>{n} sem pacote</span>
              </button>
            );
          })}
        </div>
      </div>
      {load.status === 'loading' && (
        <p role="status" className="flex items-center gap-2 px-4 py-6 text-sm text-slate-500">
          <LoaderCircle size={15} aria-hidden className="animate-spin" />
          Carregando os serviços de {current ? workLabel(current) : 'a obra'}…
        </p>
      )}
      {load.status === 'error' && (
        <div className="px-4 py-5">
          <p role="alert" className="text-sm font-semibold text-slate-800">
            Não foi possível carregar os serviços da obra.
          </p>
          <p className="mt-1 text-sm text-slate-500">{load.message}</p>
          <button type="button" className="button-ghost mt-3" onClick={retry}>
            <RefreshCw size={15} aria-hidden />
            Tentar de novo
          </button>
        </div>
      )}
      {load.status === 'unavailable' && (
        <p role="status" className="px-4 py-5 text-sm text-slate-600">
          {load.message}
        </p>
      )}
      {load.status === 'ready' && current && (
        <ServicesTable work={current} data={load.data} onApply={response => apply(current.workId, response)} onSaved={onSaved} />
      )}
    </section>
  );
}

const TH = 'px-3 py-2.5 text-left text-xs font-semibold text-slate-500';

function ServicesTable({
  work,
  data,
  onApply,
  onSaved,
}: {
  work: PurchasesPortfolioWork;
  data: Extract<ServicePackagesResponse, { available: true }>;
  onApply: (response: ServicePackagesResponse) => void;
  onSaved: () => void;
}) {
  const packages = useMemo(() => new Map(data.packages.map(p => [p.id, p])), [data.packages]);
  const active = data.packages.filter(p => p.active);
  const unlinked = countUnlinked(data.services);
  /** Grava UM serviço e troca a lista pela resposta; lança o erro para a linha mostrar. */
  const save = async (command: ServicePackagesCommand) => {
    const response = await saveServicePackages(work.workId, command);
    onApply(response);
    onSaved();
  };
  if (!data.services.length)
    return (
      <p role="status" className="px-4 py-5 text-sm text-slate-600">
        {work.name} não tem serviço na Linha de Balanço.
      </p>
    );
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] border-collapse text-sm" aria-label={`Serviços de ${work.name} e seus pacotes de compra`}>
          <thead>
            <tr className="border-b border-slate-200">
              <th scope="col" className={`${TH} pl-4`}>
                Serviço (LOB)
              </th>
              <th scope="col" className={TH}>
                Início do 1º bloco
              </th>
              <th scope="col" className={TH}>
                Pacote de compra
              </th>
              <th scope="col" className={`${TH} text-right`}>
                Lead time
              </th>
              <th scope="col" className={`${TH} pr-4`}>
                Situação
              </th>
            </tr>
          </thead>
          <tbody>
            {data.services.map(entry => (
              <ServiceRow key={entry.id} entry={entry} packages={packages} active={active} canEdit={data.canEdit} onSave={save} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
        {data.services.length} {data.services.length === 1 ? 'serviço' : 'serviços'} de {work.name}
        {unlinked ? ` · ${unlinked} sem pacote` : ' · todos com pacote ou marcados'}. Lead time em dias úteis; vazio = padrão do pacote.{' '}
        {data.canEdit
          ? 'Cada mudança grava na hora, como o quadro; o lead time grava ao sair do campo.'
          : 'Só leitura: liga pacotes quem tem o módulo Compras ou edita a Linha de Balanço da obra.'}
        {!active.length && data.canEdit && ' Nenhum pacote ativo cadastrado: cadastre em Configurações › Pacotes de compra.'}
      </p>
    </>
  );
}

const SMALL_FIELD = 'field h-8 px-2 py-1 text-xs';

/** Uma linha da tabela: o rascunho local (pacotes + lead times + marca), que grava a cada ação. */
function ServiceRow({
  entry,
  packages,
  active,
  canEdit,
  onSave,
}: {
  entry: ServicePackagesEntry;
  packages: Map<string, PurchasePackage>;
  active: readonly PurchasePackage[];
  canEdit: boolean;
  onSave: (command: ServicePackagesCommand) => Promise<void>;
}) {
  const { toast } = useToast();
  const [drafts, setDrafts] = useState<LinkDraft[]>(() => draftOf(entry));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A resposta do servidor é a verdade: sempre que o serviço gravado muda, o rascunho volta a ele.
  const stored = JSON.stringify([entry.links, entry.noPurchase]);
  const [seen, setSeen] = useState(stored);
  if (seen !== stored) {
    setSeen(stored);
    setDrafts(draftOf(entry));
    setError('');
  }
  const situation = serviceSituation(entry);
  const canAdd = canEdit && active.length > 0;

  const commit = async (next: LinkDraft[], noPurchase: boolean, done?: string) => {
    const command = linksCommand(entry.id, next, noPurchase);
    if ('error' in command) return setError(command.error);
    if (!draftChanged(entry, next, noPurchase)) return;
    setBusy(true);
    setError('');
    try {
      await onSave(command);
      if (done) toast({ title: done, description: entry.name, tone: 'success' });
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível gravar os pacotes do serviço.'));
      setDrafts(draftOf(entry));
    } finally {
      setBusy(false);
    }
  };
  const add = (packageId: string, done: string) => {
    if (!packageId || drafts.some(d => d.packageId === packageId)) return;
    const next = [...drafts, { packageId, leadTime: '' }];
    setDrafts(next);
    void commit(next, false, done);
  };
  const remove = (packageId: string) => {
    const next = drafts.filter(d => d.packageId !== packageId);
    setDrafts(next);
    void commit(next, false, 'Pacote desligado.');
  };
  const swap = (from: string, to: string) => {
    if (!to || to === from || drafts.some(d => d.packageId === to)) return;
    const next = drafts.map(d => (d.packageId === from ? { packageId: to, leadTime: '' } : d));
    setDrafts(next);
    void commit(next, false, 'Pacote trocado.');
  };
  const setLead = (packageId: string, leadTime: string) =>
    setDrafts(ds => ds.map(d => (d.packageId === packageId ? { ...d, leadTime } : d)));
  const saveLead = () => void commit(drafts, false, 'Lead time gravado.');

  return (
    <tr className={`border-t border-slate-100 align-top ${entry.started ? 'text-slate-500' : ''}`}>
      <th scope="row" className="py-2 pl-4 pr-3 text-left font-semibold text-slate-900">
        {entry.name}
      </th>
      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700">
        {entry.start ? formatDate(entry.start) : <span className="text-slate-400">sem bloco lançado</span>}
      </td>
      <td className="px-3 py-2">
        <div className="flex flex-col gap-1.5">
          {drafts.map(draft => {
            const pkg = packages.get(draft.packageId);
            const label = pkg?.name ?? 'pacote excluído';
            return (
              <div key={draft.packageId} className="flex items-center gap-1.5">
                {pkg && (
                  <span className={`inline-flex rounded-full px-1.5 py-px text-[10px] font-bold ring-1 ring-inset ${TAG_TONE[pkg.tag]}`}>
                    {PURCHASE_TAG_LABELS[pkg.tag]}
                  </span>
                )}
                {canEdit ? (
                  <>
                    <select
                      className={`${SMALL_FIELD} w-auto min-w-40`}
                      aria-label={`Pacote ligado a ${entry.name}`}
                      value={draft.packageId}
                      disabled={busy}
                      onChange={event => swap(draft.packageId, event.target.value)}
                    >
                      <option value={draft.packageId}>{label}</option>
                      {addablePackages([...packages.values()], drafts).map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-700"
                      title={`Desligar ${label}`}
                      aria-label={`Desligar ${label} de ${entry.name}`}
                      disabled={busy}
                      onClick={() => remove(draft.packageId)}
                    >
                      <X size={13} aria-hidden />
                    </button>
                  </>
                ) : (
                  <span className="text-slate-800">{label}</span>
                )}
              </div>
            );
          })}
          {canEdit &&
            entry.suggestions.map(suggestion => {
              const pkg = packages.get(suggestion.packageId);
              if (!pkg) return null;
              return (
                <div key={suggestion.packageId} className="flex flex-wrap items-center gap-1.5">
                  <span className={`inline-flex rounded-full px-1.5 py-px text-[10px] font-bold ring-1 ring-inset ${TAG_TONE[pkg.tag]}`}>
                    {PURCHASE_TAG_LABELS[pkg.tag]}
                  </span>
                  <span className="text-slate-700">{pkg.name}</span>
                  <span className="rounded-full border border-yellow-300 bg-yellow-50 px-2 py-px text-[10.5px] font-bold text-yellow-900">
                    {suggestionLabel(suggestion)}
                  </span>
                  <button
                    type="button"
                    className="text-link inline-flex items-center gap-1 text-xs"
                    disabled={busy}
                    onClick={() => add(suggestion.packageId, 'Sugestão confirmada: pacote ligado.')}
                  >
                    <Check size={12} aria-hidden />
                    Confirmar
                  </button>
                </div>
              );
            })}
          {canAdd && !entry.noPurchase && (
            <select
              className={`${SMALL_FIELD} w-auto min-w-40 text-slate-500`}
              aria-label={`Ligar pacote a ${entry.name}`}
              value=""
              disabled={busy}
              onChange={event => add(event.target.value, 'Pacote ligado.')}
            >
              <option value="">{drafts.length ? '+ Ligar outro pacote…' : 'Escolher pacote…'}</option>
              {addablePackages(active, drafts).map(p => (
                <option key={p.id} value={p.id}>
                  {PURCHASE_TAG_LABELS[p.tag]} · {p.name}
                </option>
              ))}
            </select>
          )}
          {!canEdit && !drafts.length && <span className="text-slate-400">{entry.noPurchase ? 'Não precisa de compra' : '—'}</span>}
        </div>
      </td>
      <td className="px-3 py-2 text-right tabular-nums">
        <div className="flex flex-col items-end gap-1.5">
          {drafts.length === 0 && <span className="py-1 text-slate-400">—</span>}
          {drafts.map(draft => {
            const pkg = packages.get(draft.packageId);
            const fallback = pkg ? String(pkg.leadTimeDays) : '';
            if (!canEdit)
              return (
                <span key={draft.packageId} className="py-1 text-slate-800">
                  {draft.leadTime || fallback} d.u.{draft.leadTime && draft.leadTime !== fallback ? ' *' : ''}
                </span>
              );
            const invalid = parseLeadTime(draft.leadTime) === undefined;
            return (
              <input
                key={draft.packageId}
                className={`${SMALL_FIELD} w-20 text-right ${invalid ? 'border-rose-400' : ''}`}
                type="text"
                inputMode="numeric"
                maxLength={4}
                aria-label={`Lead time de ${pkg?.name ?? 'pacote'} em ${entry.name}, dias úteis`}
                aria-invalid={invalid || undefined}
                title={`Dias úteis. Vazio = padrão do pacote (${fallback || '—'}). Máximo ${PURCHASE_LIMITS.leadTime}.`}
                placeholder={fallback}
                value={draft.leadTime}
                disabled={busy}
                onChange={event => setLead(draft.packageId, event.target.value)}
                onBlur={saveLead}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    saveLead();
                  }
                }}
              />
            );
          })}
        </div>
      </td>
      <td className="py-2 pl-3 pr-4">
        <div className="flex flex-wrap items-center gap-2">
          {busy ? (
            <span role="status" className="inline-flex items-center gap-1 text-xs text-slate-500">
              <LoaderCircle size={13} aria-hidden className="animate-spin" />
              Gravando…
            </span>
          ) : (
            <span
              className={
                situation.kind === 'ligado'
                  ? 'text-xs font-bold text-emerald-700'
                  : situation.kind === 'sem_pacote'
                    ? 'text-xs font-semibold text-amber-800'
                    : 'text-xs text-slate-500'
              }
            >
              {situation.text}
            </span>
          )}
          {canEdit && !busy && !drafts.length && situation.kind !== 'sem_bloco' && situation.kind !== 'iniciado' && (
            <button
              type="button"
              className="text-link text-xs"
              onClick={() => void commit([], !entry.noPurchase, entry.noPurchase ? 'Marca desfeita.' : 'Marcado: não precisa de compra.')}
            >
              {entry.noPurchase ? 'Desfazer' : 'Não precisa de compra'}
            </button>
          )}
        </div>
        {error && (
          <div className="mt-1.5 text-xs">
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          </div>
        )}
      </td>
    </tr>
  );
}
