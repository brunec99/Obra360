'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  LOB_LIMITS,
  LOB_LINK_TYPE_LABEL,
  LOB_LINK_TYPES,
  activityFinish,
  deadlineDelay,
  nextWorkday,
  type LobActivity,
  type LobData,
  type LobLinkType,
  type LocalDate,
} from '@/domain/lob';
import { formatDate } from '@/shared/format';
import { orderedLocals } from './lob-model';
import { PredecessorPicker } from './predecessor-picker';
import {
  NEW_SERVICE,
  WHOLE_WORK,
  effectiveStart,
  forcedStart,
  milestoneByService,
  milestonePlacements,
  newActivityProblem,
  nextFreeColor,
  serviceChoices,
  suggestedDuration,
  takenLocals,
  type NewActivityDraft,
  type NewActivityInput,
  type NewActivityKind,
} from './new-activity';

/* "Nova tarefa" da Linha de Balanço (02/12/2026, pedido do usuário: criar tarefas direto na tela do
 * planejamento, sem mexer no fluxo, para os pavimentos que não se repetem). Um bloco por vez: serviço
 * (da obra ou novo), local, início, duração e, se quiser, a predecessora. As regras ficam em `new-activity.ts`.
 *
 * Tipo Bloco ou Marco (16/12/2026, pedido da Giovanna, regras 17 a 19 e 22 do modelo): o Marco tem nome (um
 * marco da obra ou um novo), os locais (vários de uma vez, ou a "Obra inteira", sozinha), a data, o prazo
 * opcional e a predecessora com o tipo da ligação. Ligado por TI, o marco cai no último dia da predecessora: com
 * predecessora, a data sai da ligação e o campo mostra a conta. O Bloco segue como era, com o tipo da ligação a
 * mais (TI de partida). Quem grava é `submitNewActivity` (em `new-activity.ts`), chamado pela visão. */

export type { NewActivityInput } from './new-activity';

export interface NewActivityDialogProps {
  data: LobData;
  today: LocalDate;
  /** Local e data do ponto em que a pessoa deu duplo clique no gráfico, se veio de lá. */
  initialLocalId?: string;
  initialStart?: LocalDate;
  /** Grava; se rejeitar, a janela continua aberta com a mensagem. */
  onSubmit: (input: NewActivityInput) => Promise<void>;
  onClose: () => void;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Não foi possível criar a tarefa.');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Até seis itens numa lista, depois "e mais N". */
const MAX_PREVIEW = 6;

export function NewActivityDialog({ data, today, initialLocalId, initialStart, onSubmit, onClose }: NewActivityDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const services = useMemo(
    () => [...data.services].sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'pt-BR')),
    [data.services],
  );
  // De cima para baixo, como no gráfico (o último pavimento no alto).
  const locals = useMemo(() => orderedLocals(data.locals).reverse(), [data.locals]);
  const localName = useMemo(() => new Map(data.locals.map(l => [l.id, l.name])), [data.locals]);
  const serviceName = useMemo(() => new Map(data.services.map(s => [s.id, s.name])), [data.services]);
  const knownLocal = initialLocalId && data.locals.some(l => l.id === initialLocalId) ? initialLocalId : '';

  const [draft, setDraft] = useState<NewActivityDraft>(() => ({
    kind: 'block',
    serviceId: '',
    newName: '',
    newColor: nextFreeColor(data.services),
    localId: knownLocal,
    localIds: knownLocal ? [knownLocal] : [],
    start: initialStart ?? nextWorkday(today, data.calendar),
    durationDays: 5,
    deadline: '',
    predecessorId: '',
    predecessorServiceId: '',
    lagDays: 0,
    linkType: 'TI',
  }));
  const [durationText, setDurationText] = useState('5');
  const [lagText, setLagText] = useState('0');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [tried, setTried] = useState(false);
  const [pickerVersion, setPickerVersion] = useState(0);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const milestone = draft.kind === 'milestone';
  const update = (patch: Partial<NewActivityDraft>) => {
    setDraft(current => ({ ...current, ...patch }));
    setError('');
  };
  /** Trocar o Tipo recomeça o nome (as listas são outras: serviços comuns ou marcos) e a predecessora. */
  const chooseKind = (kind: NewActivityKind) => {
    if (kind === draft.kind) return;
    setTried(false);
    setPickerVersion(v => v + 1);
    update({ kind, serviceId: '', newName: '', predecessorId: '', predecessorServiceId: '' });
  };
  const chooseService = (serviceId: string) => {
    const taken = takenLocals(data.activities, serviceId);
    if (milestone) {
      // Os locais em que este marco já está deixam de valer.
      update({ serviceId, localIds: (draft.localIds ?? []).filter(id => !taken.has(id)) });
      return;
    }
    const duration = suggestedDuration(data.activities, serviceId);
    setDurationText(String(duration));
    // O local escolhido que já tem bloco desse serviço deixa de valer.
    update({ serviceId, durationDays: duration, ...(taken.has(draft.localId) ? { localId: '' } : {}) });
  };
  /** Locais do marco: a "Obra inteira" vale sozinha (o marco dela não tem local, regra 17). */
  const toggleLocal = (id: string) => {
    const current = draft.localIds ?? [];
    const next = current.includes(id)
      ? current.filter(x => x !== id)
      : id === WHOLE_WORK
        ? [WHOLE_WORK]
        : [...current.filter(x => x !== WHOLE_WORK), id];
    // Passar de um local para vários (ou voltar) troca o jeito de escolher a predecessora: bloco ou serviço.
    if (next.length > 1 !== current.length > 1) setPickerVersion(v => v + 1);
    update({ localIds: next, ...(next.length > 1 !== current.length > 1 ? { predecessorId: '', predecessorServiceId: '' } : {}) });
  };

  const choices = useMemo(() => serviceChoices(services, draft.kind), [services, draft.kind]);
  const taken = takenLocals(data.activities, draft.serviceId);
  const problem = newActivityProblem(data, draft);
  const start = milestone ? undefined : effectiveStart(data, draft);
  const forced = milestone ? undefined : forcedStart(data, draft);
  const finish = start && !problem ? activityFinish({ start, durationDays: draft.durationDays }, data.calendar) : undefined;
  const placements = milestone ? milestonePlacements(data, draft) : undefined;
  const byService = milestone && milestoneByService(draft);
  const label = (a: Pick<LobActivity, 'serviceId' | 'localId'>) =>
    `${serviceName.get(a.serviceId) ?? 'Serviço'} · ${a.localId === null ? 'Obra inteira' : (localName.get(a.localId) ?? 'local')}`;
  const localOrder = useMemo(() => new Map(data.locals.map(l => [l.id, l.orderIndex])), [data.locals]);
  const serviceOrder = useMemo(() => new Map(data.services.map(s => [s.id, s.orderIndex])), [data.services]);
  const predecessorOptions = useMemo(
    () =>
      [...data.activities]
        .sort(
          (a, b) =>
            // O marco da obra inteira (sem local) vem antes dos locais.
            (a.localId === null ? -1 : (localOrder.get(a.localId) ?? 0)) - (b.localId === null ? -1 : (localOrder.get(b.localId) ?? 0)) ||
            (serviceOrder.get(a.serviceId) ?? 0) - (serviceOrder.get(b.serviceId) ?? 0),
        )
        .map(a => ({
          id: a.id,
          label: `${serviceName.get(a.serviceId) ?? 'Serviço'} · ${a.localId === null ? 'Obra inteira' : (localName.get(a.localId) ?? 'local')}`,
        })),
    [data.activities, localOrder, serviceOrder, serviceName, localName],
  );
  /** Marco em vários locais: os serviços com bloco em algum dos locais marcados. */
  const predecessorServices = useMemo(() => {
    const chosen = new Set(draft.localIds ?? []);
    const withBlock = new Set(data.activities.filter(a => a.localId !== null && chosen.has(a.localId)).map(a => a.serviceId));
    return services.filter(s => withBlock.has(s.id) && s.id !== draft.serviceId);
  }, [data.activities, draft.localIds, draft.serviceId, services]);
  const predecessor = data.activities.find(a => a.id === draft.predecessorId);
  const linked = byService ? !!draft.predecessorServiceId : !!predecessor;
  const linkType = draft.linkType ?? 'TI';
  // Marco num local só com predecessora: a data sai da ligação, e o campo mostra a conta (regra 18).
  const linkedDate = milestone && !byService && predecessor && placements?.[0]?.start;

  async function submit() {
    setTried(true);
    if (problem) return;
    const link = (activityId: string) => ({
      activityId,
      lagDays: draft.lagDays,
      ...(linkType !== 'TI' ? { linkType } : {}),
    });
    const service =
      draft.serviceId === NEW_SERVICE
        ? { name: draft.newName.trim(), color: draft.newColor, ...(milestone ? { milestone: true } : {}) }
        : { id: draft.serviceId };
    let input: NewActivityInput;
    if (milestone) {
      if (!placements?.length) return;
      input = {
        service,
        localId: placements[0].localId,
        start: placements[0].start,
        durationDays: 0,
        milestones: placements.map(p => ({
          localId: p.localId,
          start: p.start,
          ...(p.predecessorId ? { predecessor: link(p.predecessorId) } : {}),
        })),
        ...(draft.deadline ? { deadline: draft.deadline } : {}),
      };
    } else {
      if (!start) return;
      input = {
        service,
        localId: draft.localId,
        start,
        durationDays: draft.durationDays,
        ...(draft.predecessorId ? { predecessor: link(draft.predecessorId) } : {}),
      };
    }
    setSaving(true);
    setError('');
    try {
      await onSubmit(input);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  const row = 'grid grid-cols-1 gap-1.5 py-2.5 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-baseline sm:gap-3';
  const shownProblem = error || (tried ? problem : undefined);
  const segment = (on: boolean) =>
    // `relative`: o rádio invisível (sr-only, absoluto) fica preso ao botão, e o foco nele não rola a página.
    `relative cursor-pointer px-3 py-1.5 text-sm font-semibold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-primary-ring ${
      on ? 'bg-primary text-white' : 'bg-white text-slate-600 hover:text-slate-900'
    }`;
  const typeSelect = (
    <select
      aria-label={`Tipo da ligação com a predecessora: ${LOB_LINK_TYPE_LABEL[linkType]}`}
      title={LOB_LINK_TYPE_LABEL[linkType]}
      className="field w-[4.5rem] shrink-0 px-1.5 py-1 text-xs"
      value={linkType}
      disabled={saving || !linked}
      onChange={e => update({ linkType: e.target.value as LobLinkType })}
    >
      {LOB_LINK_TYPES.map(type => (
        <option key={type} value={type} title={LOB_LINK_TYPE_LABEL[type]}>
          {type}
        </option>
      ))}
    </select>
  );
  const lagInput = (
    <label className="flex shrink-0 items-center gap-1.5 text-xs text-slate-600">
      espera
      <input
        type="number"
        aria-label="Espera depois da predecessora, em dias úteis"
        className="field w-16 px-1.5 py-1 text-right text-xs tabular-nums"
        min={-LOB_LIMITS.lagDays}
        max={LOB_LIMITS.lagDays}
        value={lagText}
        disabled={saving || !linked}
        onChange={e => {
          setLagText(e.target.value);
          update({ lagDays: Number(e.target.value) });
        }}
      />
      d
    </label>
  );
  const wholeChosen = (draft.localIds ?? []).includes(WHOLE_WORK);
  const overdueOf = (date: LocalDate) =>
    draft.deadline ? deadlineDelay({ start: date, durationDays: 0, deadline: draft.deadline }, data.calendar) : 0;
  const placeName = (localId: string | null) => (localId === null ? 'Obra inteira' : (localName.get(localId) ?? 'local'));

  return (
    <dialog
      ref={ref}
      aria-labelledby="lob-new-activity-title"
      onCancel={e => {
        e.preventDefault();
        if (!saving) onClose();
      }}
      className="m-auto w-[min(95vw,46rem)] overflow-visible rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/55"
    >
      <form
        className="flex flex-col"
        onSubmit={e => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <p className="eyebrow">Linha de Balanço</p>
            <h3 id="lob-new-activity-title" className="mt-1 text-base font-bold text-slate-900">
              Nova tarefa
            </h3>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              {milestone
                ? 'Um marco: duração zero, com nome, data e ligações. Num local vira um losango; na obra inteira, uma linha vertical.'
                : 'Um bloco direto no gráfico, sem lançar fluxo: útil nos pavimentos que não se repetem.'}
            </p>
          </div>
          <button type="button" className="button-ghost shrink-0 px-2" onClick={onClose} disabled={saving} aria-label="Fechar sem criar">
            <X size={16} aria-hidden />
          </button>
        </div>

        {/* Sem rolagem própria (03/12/2026): a lista de predecessoras sai por cima da borda da janela em vez de
            ficar cortada; a janela é curta e cabe na tela. A lista de locais do marco rola sozinha. */}
        <div className="divide-y divide-slate-100 px-5 py-2 text-sm">
          <fieldset className={`relative ${row}`}>
            <legend className="sr-only">Tipo</legend>
            <span aria-hidden className="font-semibold text-slate-700">
              Tipo
            </span>
            <div className="flex w-fit overflow-hidden rounded-lg border border-slate-200">
              {(
                [
                  ['block', 'Bloco'],
                  ['milestone', 'Marco'],
                ] as const
              ).map(([kind, text]) => (
                <label key={kind} className={segment(draft.kind === kind)}>
                  <input
                    type="radio"
                    name="lob-new-kind"
                    className="sr-only"
                    value={kind}
                    checked={draft.kind === kind}
                    disabled={saving}
                    onChange={() => chooseKind(kind)}
                  />
                  {text}
                </label>
              ))}
            </div>
          </fieldset>

          <div className={row}>
            <label htmlFor="lob-new-service" className="font-semibold text-slate-700">
              {milestone ? 'Nome' : 'Serviço'}
            </label>
            <div className="min-w-0">
              <select
                id="lob-new-service"
                className="field w-full"
                value={draft.serviceId}
                disabled={saving}
                onChange={e => chooseService(e.target.value)}
              >
                <option value="">{milestone ? 'Escolha o marco…' : 'Escolha o serviço…'}</option>
                {choices.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                <option value={NEW_SERVICE}>{milestone ? '+ Novo marco…' : '+ Novo serviço…'}</option>
              </select>
              {draft.serviceId === NEW_SERVICE && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="color"
                    aria-label={milestone ? 'Cor do marco novo' : 'Cor do serviço novo'}
                    className="h-8 w-10 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                    value={draft.newColor}
                    disabled={saving}
                    onChange={e => update({ newColor: e.target.value })}
                  />
                  <input
                    type="text"
                    aria-label={milestone ? 'Nome do marco novo' : 'Nome do serviço novo'}
                    className="field min-w-0 flex-1"
                    placeholder={
                      milestone
                        ? 'Nome do marco (ex.: Fim da estrutura, Vistoria de liberação)'
                        : 'Nome do serviço (ex.: Impermeabilização da piscina)'
                    }
                    maxLength={LOB_LIMITS.name}
                    value={draft.newName}
                    disabled={saving}
                    autoFocus
                    onChange={e => update({ newName: e.target.value })}
                  />
                </div>
              )}
            </div>
          </div>

          {milestone ? (
            <fieldset className={`relative ${row}`}>
              <legend className="sr-only">Locais do marco</legend>
              <span aria-hidden className="font-semibold text-slate-700">
                Local
              </span>
              <div className="min-w-0">
                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 p-1.5">
                  {[{ id: WHOLE_WORK, name: 'Obra inteira (linha vertical)' }, ...locals].map(l => {
                    const on = (draft.localIds ?? []).includes(l.id);
                    const busy = taken.has(l.id);
                    return (
                      <label
                        key={l.id}
                        className={`flex items-center gap-2 rounded px-1.5 py-1 text-sm ${busy ? 'text-slate-400' : 'cursor-pointer text-slate-700 hover:bg-slate-50'} ${
                          l.id === WHOLE_WORK ? 'mb-1 border-b border-slate-100 pb-1.5 font-semibold' : ''
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="shrink-0 accent-primary"
                          checked={on}
                          disabled={saving || busy}
                          onChange={() => toggleLocal(l.id)}
                        />
                        <span className="min-w-0 truncate">{l.name}</span>
                        {busy && <span className="ml-auto shrink-0 text-[11px]">já tem este marco</span>}
                      </label>
                    );
                  })}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {wholeChosen
                    ? 'Obra inteira: uma linha vertical tracejada, com o nome no alto. Ela vale sozinha.'
                    : 'Num local, vira um losango naquela linha. Marque vários para pôr o mesmo marco em cada um.'}
                </p>
                {!locals.length && <p className="mt-1 text-xs text-slate-500">A obra ainda não tem locais: só a obra inteira.</p>}
              </div>
            </fieldset>
          ) : (
            <div className={row}>
              <label htmlFor="lob-new-local" className="font-semibold text-slate-700">
                Local
              </label>
              <div className="min-w-0">
                <select
                  id="lob-new-local"
                  className="field w-full"
                  value={draft.localId}
                  disabled={saving}
                  onChange={e => update({ localId: e.target.value })}
                >
                  <option value="">Escolha o local…</option>
                  {locals.map(l => (
                    <option key={l.id} value={l.id} disabled={taken.has(l.id)}>
                      {l.name}
                      {taken.has(l.id) ? ' (já tem este serviço)' : ''}
                    </option>
                  ))}
                </select>
                {!locals.length && (
                  <p className="mt-1 text-xs text-slate-500">A obra ainda não tem locais: cadastre-os em “Locais” antes.</p>
                )}
              </div>
            </div>
          )}

          {milestone ? (
            <div className={row}>
              <label htmlFor="lob-new-start" className="font-semibold text-slate-700">
                Data
              </label>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    id="lob-new-start"
                    type="date"
                    className="field w-44 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
                    value={linkedDate || draft.start}
                    disabled={saving || !!linkedDate}
                    aria-describedby="lob-new-start-note"
                    onChange={e => update({ start: e.target.value })}
                  />
                  <span className="flex items-center gap-2 text-slate-700">
                    <label htmlFor="lob-new-deadline" className="font-semibold">
                      Prazo <span className="font-normal text-slate-500">(opcional)</span>
                    </label>
                    <input
                      id="lob-new-deadline"
                      type="date"
                      className="field w-44"
                      value={draft.deadline ?? ''}
                      disabled={saving}
                      onChange={e => update({ deadline: e.target.value })}
                    />
                  </span>
                </div>
                <p id="lob-new-start-note" className="mt-1 text-xs leading-5 text-slate-500">
                  {linkedDate
                    ? 'A data sai da ligação com a predecessora (abaixo): ligado por TI, o marco cai no último dia dela.'
                    : byService && draft.predecessorServiceId
                      ? 'Vale para os locais sem a predecessora; nos demais, a data sai da ligação.'
                      : 'Sem predecessora, o marco fica nesta data e pode ser arrastado.'}
                </p>
              </div>
            </div>
          ) : (
            <div className={row}>
              <label htmlFor="lob-new-start" className="font-semibold text-slate-700">
                Início
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  id="lob-new-start"
                  type="date"
                  className="field w-44"
                  value={draft.start}
                  disabled={saving}
                  onChange={e => update({ start: e.target.value })}
                />
                <label className="flex items-center gap-2 text-slate-700">
                  <span className="font-semibold">Duração</span>
                  <input
                    type="number"
                    aria-label="Duração em dias úteis"
                    className="field w-20 text-right tabular-nums"
                    min={1}
                    max={LOB_LIMITS.durationDays}
                    value={durationText}
                    disabled={saving}
                    onChange={e => {
                      setDurationText(e.target.value);
                      update({ durationDays: Number(e.target.value) });
                    }}
                  />
                  <span className="text-xs text-slate-500">dias úteis</span>
                </label>
              </div>
            </div>
          )}

          <div className={row}>
            <label htmlFor="lob-new-predecessor" className="font-semibold text-slate-700">
              {byService ? 'Depois de' : 'Predecessora'}
            </label>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                {byService ? (
                  <select
                    id="lob-new-predecessor"
                    className="field min-w-0 flex-[1_1_12rem]"
                    value={draft.predecessorServiceId ?? ''}
                    disabled={saving}
                    onChange={e => update({ predecessorServiceId: e.target.value })}
                  >
                    <option value="">Sem predecessora</option>
                    {predecessorServices.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name}, no mesmo local
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="min-w-0 flex-[1_1_12rem]">
                    <PredecessorPicker
                      key={pickerVersion}
                      id="lob-new-predecessor"
                      options={predecessorOptions}
                      value={draft.predecessorId}
                      disabled={saving}
                      onChange={id => update({ predecessorId: id })}
                    />
                  </div>
                )}
                {typeSelect}
                {lagInput}
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                {byService
                  ? draft.predecessorServiceId
                    ? `Cada marco fica ligado ao bloco de ${serviceName.get(draft.predecessorServiceId) ?? 'serviço'} do próprio local (${LOB_LINK_TYPE_LABEL[linkType].toLowerCase()}).`
                    : 'Opcional. Em vários locais, a predecessora é um serviço: cada marco liga ao bloco dele no mesmo local.'
                  : predecessor
                    ? milestone
                      ? `Depois de ${label(predecessor)} (${LOB_LINK_TYPE_LABEL[linkType].toLowerCase()}).`
                      : `Começa depois que ${label(predecessor)} terminar, pelo tipo ${linkType} (${LOB_LINK_TYPE_LABEL[linkType].toLowerCase()}).`
                    : 'Opcional. Outras ligações se fazem depois, na janela da tarefa.'}{' '}
                Tipo: TI término → início, II início → início, TT término → término, IT início → término.
              </p>
            </div>
          </div>

          <div className="py-3 text-xs leading-5 text-slate-600" aria-live="polite">
            {milestone ? (
              placements?.length && !problem ? (
                <>
                  <ul className="space-y-0.5">
                    {placements.slice(0, MAX_PREVIEW).map(p => {
                      const late = overdueOf(p.start);
                      const pred = p.predecessorId ? data.activities.find(a => a.id === p.predecessorId) : undefined;
                      return (
                        <li key={p.localId ?? WHOLE_WORK}>
                          <span className="font-semibold text-slate-800">
                            {placeName(p.localId)}: {formatDate(p.start)}
                          </span>
                          {pred ? ` · pela ligação com ${label(pred)}` : ' · na data digitada'}
                          {late > 0 && (
                            <span className="font-semibold text-danger"> · {plural(late, 'dia útil', 'dias úteis')} depois do prazo</span>
                          )}
                        </li>
                      );
                    })}
                    {placements.length > MAX_PREVIEW && <li>e mais {placements.length - MAX_PREVIEW} locais.</li>}
                  </ul>
                  <p className="mt-1.5 text-slate-500">
                    Ligado por TI, o marco cai no último dia da predecessora, e a sucessora dele começa no dia útil seguinte (regra 18). Ele
                    não pesa no avanço, no IDP nem na Curva S; na medição, é “cumprido” com a data real.
                  </p>
                </>
              ) : (
                <p>Escolha o nome, o local (ou a obra inteira) e a data para ver onde o marco cai.</p>
              )
            ) : finish && start ? (
              <p>
                <span className="font-semibold text-slate-800">
                  {formatDate(start)} a {formatDate(finish)}
                </span>
                {forced
                  ? ` · a predecessora só deixa começar em ${formatDate(forced)}, então o início vai para essa data.`
                  : start !== draft.start
                    ? ` · ${formatDate(draft.start)} não é dia útil no calendário da obra; o bloco começa no dia útil seguinte.`
                    : ''}
              </p>
            ) : (
              <p>Escolha o serviço, o local, o início e a duração para ver as datas do bloco.</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 px-5 py-3">
          {shownProblem && (
            <p role="alert" className="mr-auto text-xs font-semibold text-danger">
              {shownProblem}
            </p>
          )}
          <button type="button" className="button-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="button" disabled={saving || (tried && !!problem)}>
            {saving
              ? 'Criando…'
              : milestone
                ? (draft.localIds ?? []).length > 1
                  ? `Criar ${(draft.localIds ?? []).length} marcos`
                  : 'Criar marco'
                : 'Criar tarefa'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
