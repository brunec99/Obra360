'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Copy, Eye, RefreshCw, RotateCcw, Search, UserPlus } from 'lucide-react';
import { addDays, formatDay, weekdayName } from '@/domain/headcount';
import {
  NO_ROLE,
  PRESENCE_LIMITS,
  PRESENCE_SHIFTS,
  SHIFT_LABEL,
  brDate,
  entryMark,
  groupByCompany,
  presenceCode,
  presenceMessage,
  presenceTotals,
  type PortalWorker,
  type PresenceCopyResult,
  type PresenceEntry,
  type PresenceShift,
} from '@/domain/presence';
import { Callout, Empty } from '@/modules/planejamento/ui';
import { useToast } from '@/modules/layout/toast';
import { useConfirm } from '@/modules/layout/confirm';
import { discardPresence, usePresence, usePresenceDraft, type PresenceReady } from './presence-api';
import {
  addAvulso,
  changedAfterCopy,
  clampDay,
  clearManualMark,
  entryNote,
  filterWorkers,
  marksSummary,
  optionList,
  removeEntry,
  repeatEntries,
  repeatLabel,
  setEntryRole,
  setManualMark,
  timeOf,
  toggleWorker,
  workerCompanies,
  workerCounts,
  type AvulsoInput,
} from './presence-logic';
import {
  AvulsoForm,
  GREEN_BUTTON,
  HandBadge,
  MARK_TONE,
  ManualMarkDialog,
  MarkBadge,
  MarkEmoji,
  MessageDialog,
  PresenceHistory,
  RowMenu,
} from './presence-parts';

/** Lista de presença do Histograma (2.2), 03/12/2026, como na seção 1 do modelo aprovado
 * (https://claude.ai/artifact/StV5bWuoVWtXPw5HQyNeNY). À esquerda, os funcionários da obra no portal de
 * documentação, com a marca de cada um; à direita, a lista do turno por empresa. O almoxarife marca quem está na
 * obra, troca uma marca à mão quando precisa (com motivo) e copia a mensagem pronta para o grupo. O servidor relê o
 * portal na cópia, manda o e-mail à responsável de SST quando uma marca à mão libera quem o portal não libera e
 * preenche a Folha do dia. No celular as duas colunas ficam uma embaixo da outra.
 * Desde 04/12/2026 é a única entrada do efetivo e fica no alto da página do Histograma, acima dos gráficos; o dia é
 * da página (`day`/`onDayChange`), para o efetivo do dia mostrado embaixo acompanhar a lista. */

const CHIPS_SHOWN = 7;
const dayLabel = (iso: string) => `${formatDay(iso)} (${weekdayName(iso)})`;
const newId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export interface PresenceViewProps {
  workId: string;
  work: { name: string; code: string };
  today: string;
  actorName: string;
  /** Empresas do cadastro da obra (Configurações → Empreiteiros e equipes). */
  registered: string[];
  /** Funções já lançadas no histograma da obra. */
  histogramRoles: string[];
  /** A cópia escreveu na Folha do dia: os gráficos da página precisam reler. */
  onHeadcountChanged: () => void;
  /** O dia da lista é da página: o efetivo do dia, embaixo, acompanha. */
  day: string;
  onDayChange: (day: string) => void;
}

export function PresenceView(props: PresenceViewProps) {
  const { workId, today, day, onDayChange } = props;
  const { toast } = useToast();
  const confirm = useConfirm();
  const [shift, setShift] = useState<PresenceShift>('manha');
  const { state, reload } = usePresence(workId, day, shift);
  const [retrying, setRetrying] = useState(false);
  const flushRef = useRef<(() => Promise<boolean>) | null>(null);
  const registerFlush = useCallback((flush: (() => Promise<boolean>) | null) => {
    flushRef.current = flush;
  }, []);

  // Trocar de dia ou turno grava antes o que estiver pendente na lista aberta; se a gravação falhar, pergunta.
  const go = async (nextDay: string, nextShift: PresenceShift) => {
    const saved = (await flushRef.current?.()) ?? true;
    if (
      !saved &&
      !(await confirm({
        title: 'A última mudança da lista não foi gravada',
        description: 'Trocando de dia ou turno agora, ela se perde. Fique para tentar de novo, ou troque mesmo assim.',
        confirmLabel: 'Trocar mesmo assim',
        cancelLabel: 'Ficar',
      }))
    )
      return;
    onDayChange(clampDay(nextDay, today));
    setShift(nextShift);
  };
  const onConflict = useCallback(
    (message: string) => {
      toast({
        title: 'Outra pessoa gravou esta lista antes',
        description: `${message} A tela recarregou com a versão gravada; refaça a última mudança, se precisar.`,
        tone: 'info',
      });
      void reload();
    },
    [reload, toast],
  );

  const dayAfter = addDays(day, 1);
  const canGoForward = dayAfter <= today;
  const leading = (
    <>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="button-ghost px-2.5"
          aria-label="Dia anterior"
          title={`Dia anterior: ${dayLabel(addDays(day, -1))}`}
          onClick={() => go(addDays(day, -1), shift)}
        >
          <ChevronLeft size={16} aria-hidden />
        </button>
        <input
          type="date"
          className="field w-auto py-1.5"
          aria-label="Dia da lista"
          value={day}
          max={today}
          onChange={event => event.target.value && go(event.target.value, shift)}
        />
        <button
          type="button"
          className="button-ghost px-2.5"
          aria-label="Próximo dia"
          title={canGoForward ? `Próximo dia: ${dayLabel(dayAfter)}` : 'Não se monta lista de dia futuro'}
          disabled={!canGoForward}
          onClick={() => canGoForward && go(dayAfter, shift)}
        >
          <ChevronRight size={16} aria-hidden />
        </button>
        {day !== today && (
          <button type="button" className="button-ghost px-2.5" onClick={() => go(today, shift)}>
            Hoje
          </button>
        )}
      </div>
      <div role="group" aria-label="Turno" className="inline-flex gap-1 rounded-lg bg-slate-100 p-1">
        {PRESENCE_SHIFTS.map(option => (
          <button
            key={option}
            type="button"
            aria-pressed={shift === option}
            onClick={() => option !== shift && go(day, option)}
            className={`rounded-md px-3 py-1 text-sm font-semibold transition-colors ${shift === option ? 'bg-primary text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            {SHIFT_LABEL[option]}
          </button>
        ))}
      </div>
    </>
  );
  const bar = (extra?: ReactNode) => (
    <div data-tour="presence-bar" className="mb-4 flex flex-wrap items-center gap-2">
      {leading}
      {extra}
    </div>
  );

  if (state.status === 'loading')
    return (
      <>
        {bar()}
        <div role="status" aria-label="Carregando a lista de presença" className="grid gap-4 lg:grid-cols-2">
          {[0, 1].map(i => (
            <div key={i} className="panel space-y-3 p-4">
              {Array.from({ length: 7 }, (_, row) => (
                <div key={row} className="skeleton h-4" style={{ width: `${65 + ((row * 11) % 30)}%` }} />
              ))}
            </div>
          ))}
        </div>
      </>
    );
  if (state.status === 'error')
    return (
      <>
        {bar()}
        <div className="panel space-y-4 p-6">
          <Callout tone="danger" role="alert">
            Não foi possível carregar a lista de presença. {state.message}
          </Callout>
          <button
            type="button"
            className="button-ghost"
            disabled={retrying}
            onClick={() => {
              setRetrying(true);
              reload().finally(() => setRetrying(false));
            }}
          >
            <RefreshCw size={15} aria-hidden />
            {retrying ? 'Tentando…' : 'Tentar de novo'}
          </button>
        </div>
      </>
    );
  if (state.status === 'unavailable')
    return (
      <>
        {bar()}
        <Callout tone="warning" role="status">
          A lista de presença ainda não foi ativada no banco: aplique a migração 0066.
        </Callout>
      </>
    );
  return (
    <PresenceBoard
      key={`${day}|${shift}|${state.token}`}
      {...props}
      day={day}
      shift={shift}
      data={state.data}
      bar={bar}
      reload={reload}
      registerFlush={registerFlush}
      onConflict={onConflict}
    />
  );
}

type Dialog =
  { mode: 'preview' } | { mode: 'ready'; result: PresenceCopyResult; autoCopied: boolean } | { mode: 'manual'; key: string } | null;

function PresenceBoard({
  workId,
  work,
  actorName,
  registered,
  histogramRoles,
  onHeadcountChanged,
  day,
  shift,
  data,
  bar,
  reload,
  registerFlush,
  onConflict,
}: PresenceViewProps & {
  day: string;
  shift: PresenceShift;
  data: PresenceReady;
  bar: (extra?: ReactNode) => ReactNode;
  reload: () => Promise<void>;
  registerFlush: (flush: (() => Promise<boolean>) | null) => void;
  onConflict: (message: string) => void;
}) {
  const { toast } = useToast();
  const confirm = useConfirm();
  const draft = usePresenceDraft({ workId, day, shift, initial: data, onConflict });
  const { entries, list, flush } = draft;
  const [query, setQuery] = useState('');
  const [company, setCompany] = useState<string | null>(null);
  const [allChips, setAllChips] = useState(false);
  const [avulsoOpen, setAvulsoOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [copying, setCopying] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  // Mudou depois da última cópia nesta tela (a hora gravada cobre o que mudou antes de abrir a tela).
  const [editedAfterCopy, setEditedAfterCopy] = useState(false);
  const update = (change: (current: PresenceEntry[]) => PresenceEntry[]) =>
    draft.update(current => {
      const next = change(current);
      if (next !== current && list?.copies.length) setEditedAfterCopy(true);
      return next;
    });

  useEffect(() => {
    registerFlush(flush);
    return () => registerFlush(null);
  }, [flush, registerFlush]);

  const { canEdit, portal, previous, lastRoles } = data;
  const workers = portal.status === 'ok' ? portal.workers : [];
  const inList = new Set(entries.map(entry => entry.workerId).filter(Boolean));
  const shown = filterWorkers(workers, query, company);
  const chips = workerCompanies(workers);
  const counts = workerCounts(workers);
  const totals = presenceTotals(entries);
  const groups = groupByCompany(entries);
  const companyOptions = optionList(
    ['ATR'],
    registered,
    workers.map(w => w.company),
    entries.map(e => e.company),
  );
  const roleOptions = optionList(
    histogramRoles,
    workers.map(w => w.role),
    entries.map(e => e.role),
  );
  const markedFromPortal = entries.filter(entry => entry.source === 'portal').length;
  const lastCopy = list?.copies.at(-1);
  const dayShort = brDate(day).slice(0, 5);
  const full = entries.length >= PRESENCE_LIMITS.entries;

  const warnFull = () =>
    toast({
      title: `A lista chegou a ${PRESENCE_LIMITS.entries} pessoas`,
      description: 'Tire alguém antes de pôr outra pessoa.',
      tone: 'danger',
    });
  const toggle = (worker: PortalWorker) => {
    if (!inList.has(worker.id) && full) return warnFull();
    update(current => toggleWorker(current, worker, lastRoles));
  };
  const repeat = () => {
    if (!previous) return;
    let added = 0;
    update(current => {
      const result = repeatEntries(current, previous.entries, portal.status === 'ok' ? portal.workers : null);
      added = result.added;
      return added ? result.entries : current;
    });
    toast(
      added
        ? { title: `${added} ${added === 1 ? 'pessoa repetida' : 'pessoas repetidas'}`, description: 'Desmarque quem faltou hoje.' }
        : { title: 'Todos da lista anterior já estão nesta', tone: 'info' },
    );
  };
  const addOne = (input: AvulsoInput) => {
    if (full) return warnFull();
    const id = newId();
    update(current => addAvulso(current, input, id));
  };
  const removeOne = (entry: PresenceEntry) => {
    const at = entries.findIndex(item => item.key === entry.key);
    update(current => removeEntry(current, entry.key));
    toast({
      title: `${entry.name} saiu da lista`,
      action: {
        label: 'Desfazer',
        onClick: () =>
          update(current =>
            current.some(item => item.key === entry.key) ? current : [...current.slice(0, at), entry, ...current.slice(at)],
          ),
      },
    });
  };
  const refresh = async () => {
    setRefreshing(true);
    await flush();
    await reload();
    setRefreshing(false);
  };
  const copyMessage = async () => {
    setCopying(true);
    try {
      const result = await draft.copy();
      if (!result) return;
      setEditedAfterCopy(false);
      let autoCopied = false;
      try {
        // No iPhone a cópia depois do `await` pode ser recusada; o diálogo tem o botão Copiar, que é um gesto novo.
        await navigator.clipboard.writeText(result.message);
        autoCopied = true;
      } catch {
        autoCopied = false;
      }
      setDialog({ mode: 'ready', result, autoCopied });
      if (result.headcountLines > 0) onHeadcountChanged();
    } catch (error) {
      toast({
        title: 'Não foi possível copiar a mensagem',
        description: error instanceof Error ? error.message : undefined,
        tone: 'danger',
      });
    } finally {
      setCopying(false);
    }
  };
  const discard = async () => {
    const ok = await confirm({
      title: 'Descartar o rascunho desta lista?',
      description: `A lista de ${dayShort} (${SHIFT_LABEL[shift].toLowerCase()}) nunca foi copiada. As ${entries.length} pessoas saem e a lista volta a ficar vazia.`,
      confirmLabel: 'Descartar',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await flush();
      await discardPresence(workId, day, shift);
      toast({ title: 'Rascunho descartado' });
      await reload();
    } catch (error) {
      toast({ title: 'Não foi possível descartar', description: error instanceof Error ? error.message : undefined, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const preview = presenceMessage({
    workName: work.name,
    day,
    shift,
    authorName: list?.createdByName || actorName,
    entries,
    readAt: portal.status === 'ok' ? portal.readAt : null,
    code: presenceCode(work.code, day, shift),
  });
  const manualEntry = dialog?.mode === 'manual' ? entries.find(entry => entry.key === dialog.key) : undefined;
  const syncLabel = (() => {
    if (draft.sync === 'error')
      return (
        <span role="alert" className="text-danger">
          não salvo: {draft.error}{' '}
          <button type="button" className="font-semibold underline" onClick={() => void flush()}>
            tentar de novo
          </button>
        </span>
      );
    if (draft.sync === 'pending' || draft.sync === 'saving') return 'salvando…';
    if (draft.sync === 'saved' && list) return `rascunho salvo ${timeOf(list.updatedAt)}`;
    return canEdit ? 'nada salvo ainda' : 'nenhuma lista neste turno';
  })();

  const portalStatus = (
    <p className="ml-auto text-xs text-slate-500">
      {portal.status === 'ok' ? (
        <>Marcas lidas do portal às {timeOf(portal.readAt)} · </>
      ) : (
        <span className="font-semibold text-warning">Portal indisponível · </span>
      )}
      <button type="button" className="text-link" onClick={refresh} disabled={refreshing}>
        {refreshing ? 'atualizando…' : portal.status === 'ok' ? 'atualizar' : 'tentar de novo'}
      </button>
    </p>
  );

  return (
    <>
      {bar(
        <>
          {canEdit && previous && (
            <button
              type="button"
              className="button-ghost"
              onClick={repeat}
              title={`Lista de ${brDate(previous.day).slice(0, 5)} · ${SHIFT_LABEL[previous.shift]}, ${previous.entries.length} pessoas. Quem já está nesta lista fica.`}
            >
              <RotateCcw size={15} aria-hidden />
              {repeatLabel(previous, day)}
            </button>
          )}
          {canEdit && (
            <button type="button" className="button-ghost" aria-expanded={avulsoOpen} onClick={() => setAvulsoOpen(true)}>
              <UserPlus size={15} aria-hidden />
              Avulso
            </button>
          )}
          {portalStatus}
        </>,
      )}

      {canEdit && shift === 'tarde' && !entries.length && previous?.day === day && (
        <div className="mb-4">
          <Callout tone="info">
            A lista da tarde começa pela da manhã: “Repetir a lista da manhã” põe as {previous.entries.length} pessoas, e aí é só tirar quem
            saiu e pôr quem chegou.
          </Callout>
        </div>
      )}

      <div className={canEdit ? 'grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]' : 'grid gap-4'}>
        {canEdit && (
          <section data-tour="presence-portal" className="panel min-w-0" aria-labelledby="presence-portal-title">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-slate-100 px-4 py-3">
              <h2 id="presence-portal-title" className="text-sm font-bold text-slate-900">
                Funcionários da {work.name} no portal
              </h2>
              {portal.status === 'ok' && (
                <p className="text-xs text-slate-500">
                  {workers.length} na obra · {chips.length} {chips.length === 1 ? 'empresa' : 'empresas'} · hoje {marksSummary(counts)}
                </p>
              )}
            </div>
            {avulsoOpen && (
              <AvulsoForm
                entries={entries}
                workers={workers}
                companiesListId="presence-companies"
                rolesListId="presence-roles"
                onAdd={addOne}
                onPickWorker={worker => {
                  toggle(worker);
                  setAvulsoOpen(false);
                }}
                onClose={() => setAvulsoOpen(false)}
              />
            )}
            {portal.status === 'unavailable' ? (
              <div className="p-4">
                <Callout tone="warning" role="status">
                  Portal de documentação indisponível: {portal.message} Quem já está na lista fica com a marca da última leitura, e o avulso
                  continua funcionando.
                </Callout>
              </div>
            ) : workers.length === 0 ? (
              <div className="p-4">
                <Empty>Nenhum funcionário alocado nesta obra no portal de documentação. Use o avulso para pôr as pessoas na lista.</Empty>
              </div>
            ) : (
              <>
                <label className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 shadow-sm focus-within:border-primary focus-within:ring-2 focus-within:ring-primary-ring">
                  <Search size={15} aria-hidden className="shrink-0 text-slate-400" />
                  <span className="sr-only">Buscar funcionário</span>
                  <input
                    type="search"
                    className="min-w-0 flex-1 border-0 bg-transparent py-0.5 text-sm text-slate-900 outline-none"
                    placeholder="Buscar por nome, empresa ou função"
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                  />
                </label>
                <div role="group" aria-label="Filtrar por empresa" className="flex flex-wrap gap-1.5 px-4 py-2.5">
                  {[{ company: null, count: workers.length }, ...(allChips ? chips : chips.slice(0, CHIPS_SHOWN))].map(chip => (
                    <button
                      key={chip.company ?? '—'}
                      type="button"
                      aria-pressed={company === chip.company}
                      onClick={() => setCompany(chip.company)}
                      className={`max-w-full truncate rounded-full border px-2.5 py-0.5 text-xs ${company === chip.company ? 'border-primary-ring bg-primary-soft font-semibold text-primary-ink' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}
                    >
                      {chip.company ?? 'Todas'} <span className="tabular-nums text-slate-400">{chip.count}</span>
                    </button>
                  ))}
                  {chips.length > CHIPS_SHOWN && (
                    <button
                      type="button"
                      className="rounded-full border border-dashed border-slate-300 px-2.5 py-0.5 text-xs text-slate-600"
                      aria-expanded={allChips}
                      onClick={() => setAllChips(value => !value)}
                    >
                      {allChips ? 'menos' : `+${chips.length - CHIPS_SHOWN}`}
                    </button>
                  )}
                </div>
                {shown.length === 0 ? (
                  <p className="border-t border-slate-100 px-4 py-3 text-sm text-slate-500">Ninguém com essa busca.</p>
                ) : (
                  <ul className="max-h-[min(60vh,34rem)] overflow-y-auto border-t border-slate-100" aria-label="Funcionários do portal">
                    {shown.map(worker => (
                      <li key={worker.id} className="border-b border-slate-50 last:border-b-0">
                        <label className="grid cursor-pointer grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2.5 px-4 py-2 hover:bg-slate-50">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-brand-600"
                            checked={inList.has(worker.id)}
                            onChange={() => toggle(worker)}
                          />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-slate-800">{worker.name}</span>
                            <span className="block truncate text-xs text-slate-500">
                              {worker.company}
                              {worker.role ? ` · ${worker.role}` : ''}
                            </span>
                          </span>
                          <MarkBadge mark={worker.mark} reason={worker.reason} className="max-w-[9.5rem] sm:max-w-[14rem]" />
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
                  {shown.length === workers.length ? `${workers.length} pessoas` : `${shown.length} de ${workers.length} pessoas`} ·
                  marcadas: <b className="tabular-nums text-slate-700">{markedFromPortal}</b>
                </p>
              </>
            )}
          </section>
        )}

        <div className="min-w-0 space-y-4">
          <section data-tour="presence-list" className="panel min-w-0" aria-labelledby="presence-list-title">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-slate-100 px-4 py-3">
              <h2 id="presence-list-title" className="text-sm font-bold text-slate-900">
                Lista de {dayShort} · {SHIFT_LABEL[shift]}
              </h2>
              <p className="text-xs text-slate-500">
                {entries.length} {entries.length === 1 ? 'pessoa' : 'pessoas'} · {syncLabel}
              </p>
              {canEdit && list && !list.copies.length && (
                <button
                  type="button"
                  className="ml-auto text-xs font-semibold text-slate-500 hover:text-danger"
                  disabled={busy}
                  onClick={discard}
                >
                  Descartar o rascunho
                </button>
              )}
            </div>
            {canEdit && (editedAfterCopy || changedAfterCopy(list)) && lastCopy && (
              <div className="px-4 pt-3">
                <Callout tone="warning">
                  A lista mudou depois da cópia das {timeOf(lastCopy.at)}. Copie de novo: a mensagem sai como “corrigida”, com o que mudou
                  no topo.
                </Callout>
              </div>
            )}
            {entries.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500">
                {canEdit
                  ? 'Ninguém na lista ainda. Marque as pessoas à esquerda, repita a lista anterior ou ponha um avulso.'
                  : 'Nenhuma pessoa nesta lista.'}
              </p>
            ) : (
              groups.map(group => {
                const groupTotals = presenceTotals(group.entries);
                const allAvulso = group.entries.every(entry => entry.source === 'avulso');
                return (
                  <div key={group.company} role="group" aria-label={group.company}>
                    <h3 className="flex flex-wrap items-center gap-x-2 border-t border-slate-100 bg-slate-50 px-4 py-1.5 text-xs font-bold text-primary-ink first:border-t-0">
                      {group.company}
                      <span className="font-medium text-slate-500">
                        {groupTotals.present} · {marksSummary(groupTotals, false)}
                        {allAvulso ? ' · avulso' : ''}
                      </span>
                    </h3>
                    <ul>
                      {group.entries.map(entry => (
                        <ListRow
                          key={entry.key}
                          entry={entry}
                          canEdit={canEdit}
                          rolesListId="presence-roles"
                          onRole={role => update(current => setEntryRole(current, entry.key, role))}
                          onManual={() => setDialog({ mode: 'manual', key: entry.key })}
                          onClearManual={() => update(current => clearManualMark(current, entry.key))}
                          onRemove={() => removeOne(entry)}
                        />
                      ))}
                    </ul>
                  </div>
                );
              })
            )}
            <div className="flex flex-wrap items-center gap-2 rounded-b-2xl border-t border-slate-100 bg-slate-50 px-4 py-3">
              <p className="mr-auto text-sm text-slate-700">
                <b className="tabular-nums">{totals.present}</b> {totals.present === 1 ? 'presente' : 'presentes'} · {marksSummary(totals)}
              </p>
              <div className="ml-auto flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  className="button-ghost"
                  disabled={!entries.length && !lastCopy}
                  onClick={() => setDialog({ mode: 'preview' })}
                >
                  <Eye size={15} aria-hidden />
                  Ver a mensagem
                </button>
                {canEdit && (
                  <button
                    data-tour="presence-copy"
                    type="button"
                    className={GREEN_BUTTON}
                    disabled={copying || !entries.length}
                    onClick={copyMessage}
                  >
                    <Copy size={15} aria-hidden />
                    {copying ? 'Copiando…' : 'Copiar a mensagem'}
                  </button>
                )}
              </div>
            </div>
          </section>
          <PresenceHistory list={list} />
        </div>
      </div>

      <datalist id="presence-companies">
        {companyOptions.map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <datalist id="presence-roles">
        {roleOptions.map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {manualEntry && (
        <ManualMarkDialog
          entry={manualEntry}
          onClose={() => setDialog(null)}
          onApply={(mark, reason) => {
            update(current => setManualMark(current, manualEntry.key, mark, reason));
            setDialog(null);
          }}
        />
      )}
      {dialog?.mode === 'preview' && (
        <MessageDialog
          mode="preview"
          message={!canEdit && lastCopy ? lastCopy.message : preview}
          onClose={() => setDialog(null)}
          onCopyRequest={canEdit && entries.length ? copyMessage : undefined}
          copyBusy={copying}
          notes={
            !canEdit && lastCopy ? (
              <Callout tone="info">
                Última cópia, às {timeOf(lastCopy.at)} por {lastCopy.byName || 'alguém'}.
              </Callout>
            ) : (
              <Callout tone="info">
                Prévia montada agora. Ao copiar, o Obra 360 lê o portal de novo e guarda a cópia; alguma marca pode mudar.
                {lastCopy
                  ? ` Esta lista já foi copiada às ${timeOf(lastCopy.at)}: a próxima cópia sai como “corrigida”, com o que mudou no topo.`
                  : ''}
              </Callout>
            )
          }
        />
      )}
      {dialog?.mode === 'ready' && (
        <MessageDialog
          mode="ready"
          message={dialog.result.message}
          onClose={() => setDialog(null)}
          notes={
            <>
              <Callout tone={dialog.autoCopied ? 'success' : 'info'} role="status">
                {dialog.autoCopied ? 'Mensagem copiada. Cole no grupo da obra.' : 'Toque em Copiar para levar a mensagem ao grupo da obra.'}
              </Callout>
              {dialog.result.emailed > 0 && (
                <Callout tone="warning">
                  Quem está marcado em “Aviso da lista de presença” recebeu e-mail: há marca trocada à mão que libera quem o portal não
                  libera.
                </Callout>
              )}
              {dialog.result.headcountLines > 0 ? (
                <Callout tone="success">
                  O efetivo de {dayShort} agora é esta lista: {dialog.result.headcountLines}{' '}
                  {dialog.result.headcountLines === 1 ? 'linha' : 'linhas'} de empresa × função, bloqueados incluídos. Vale para os gráficos
                  e para o Diário de Obra.
                </Callout>
              ) : (
                shift === 'tarde' && <Callout tone="info">O efetivo do dia continua sendo a lista da manhã.</Callout>
              )}
            </>
          }
        />
      )}
    </>
  );
}

/** Uma pessoa na lista: nome, função editável, marca e o ⋯. Embaixo, o motivo do portal ou a troca à mão. */
function ListRow({
  entry,
  canEdit,
  rolesListId,
  onRole,
  onManual,
  onClearManual,
  onRemove,
}: {
  entry: PresenceEntry;
  canEdit: boolean;
  rolesListId: string;
  onRole: (role: string) => void;
  onManual: () => void;
  onClearManual: () => void;
  onRemove: () => void;
}) {
  const mark = entryMark(entry);
  const note = entryNote(entry);
  const items = [
    { label: 'Trocar a marca à mão', onSelect: onManual },
    ...(entry.manual ? [{ label: 'Voltar à marca do portal', onSelect: onClearManual }] : []),
    { label: 'Tirar da lista', onSelect: onRemove, danger: true },
  ];
  return (
    <li
      className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 border-t border-slate-100 px-4 py-2 ${entry.manual ? 'bg-orange-50/80' : ''}`}
    >
      {/* O ⋯ fica sempre na ponta direita: no celular a função e a marca descem para a segunda linha, e o menu abre
          para a esquerda sem sair da tela. */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="min-w-0 flex-1 basis-36">
          <span className="block truncate text-sm font-medium text-slate-800" title={entry.name}>
            {entry.name}
          </span>
          {entry.source === 'avulso' && <span className="block text-[11px] text-slate-500">avulso</span>}
        </span>
        {canEdit ? (
          <RoleInput key={`${entry.key}:${entry.role}`} entry={entry} listId={rolesListId} onCommit={onRole} />
        ) : (
          <span className="text-xs text-slate-600">{entry.role || NO_ROLE}</span>
        )}
        <span className="flex items-center gap-1">
          <MarkEmoji mark={mark} />
          {entry.manual && <HandBadge />}
        </span>
      </div>
      {canEdit ? (
        <div className="self-start pt-px">
          <RowMenu label={`Ações de ${entry.name}`} items={items} />
        </div>
      ) : (
        <span />
      )}
      {note &&
        ('manual' in note ? (
          <p className="col-span-2 mt-1 text-xs text-orange-900">
            {note.manual.author}: “{note.manual.reason}”. Portal: <s className="text-rose-700">{note.manual.portal}</s>
          </p>
        ) : (
          <p className={`col-span-2 mt-1 text-xs ${MARK_TONE[mark].text}`}>{note.reason}</p>
        ))}
    </li>
  );
}

/** A função da linha: lista sugerida com as funções da obra e do portal; grava ao sair do campo (ou Enter). */
function RoleInput({ entry, listId, onCommit }: { entry: PresenceEntry; listId: string; onCommit: (role: string) => void }) {
  const [value, setValue] = useState(entry.role);
  return (
    <input
      className="field w-40 px-2 py-1 text-xs sm:w-44"
      list={listId}
      autoComplete="off"
      placeholder="Função"
      aria-label={`Função de ${entry.name}`}
      maxLength={PRESENCE_LIMITS.role}
      value={value}
      onChange={event => setValue(event.target.value)}
      onBlur={() => value !== entry.role && onCommit(value)}
      onKeyDown={event => event.key === 'Enter' && event.currentTarget.blur()}
    />
  );
}
