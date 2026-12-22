'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ClipboardList, Layers, Lock, Plus, Trash2, X } from 'lucide-react';
import {
  LOB_LINK_TYPE_LABEL,
  LOB_LINK_TYPES,
  activityFinish,
  baselineDeviation,
  byRound,
  deadlineDelay,
  delayDays,
  descendants,
  isLate,
  isWholeWork,
  linkLabel,
  linkTypeOf,
  nextWorkday,
  plannedPercent,
  type LobActivity,
  type LobBaseline,
  type LobCommand,
  type LobData,
  type LobLinkType,
  type LobPhoto,
  type LocalDate,
} from '@/domain/lob';
import { isLocalDate } from '@/domain/long-term-plan';
import { useConfirm } from '@/modules/layout/confirm';
import { formatDate, formatTimestamp } from '@/shared/format';
import { openNativePicker } from '@/shared/native-picker';
import { PhotoLightbox } from './lob-activity-panel';
import { DEVIATION_COLORS, deviationText, predecessorChoices } from './lob-model';
import {
  durationToFinish,
  earliestStart,
  lobTaskCommands,
  lobTaskValues,
  parseDuration,
  parseLag,
  rowMinimumStart,
  taskFinish,
  type LobTaskPredecessor,
  type LobTaskValues,
} from './lob-task-edits';
import { PredecessorPicker } from './predecessor-picker';
import { ServiceRestrictions, type ServiceRestrictionsState } from './service-restrictions';
import { ServiceSupplySection, type SupplyWorkHook } from './supply-standards';

/* "Informações da tarefa" da Linha de Balanço (10/12/2026, pedido do usuário): clicar num bloco, no
 * gráfico ou na Tabela, abre esta janela, no molde da do médio prazo (abas Geral, Predecessoras,
 * Medição, Restrições, Suprimentos e Anotações; OK aplica tudo de uma vez, Cancelar descarta). A aba
 * Suprimentos (15/12/2026, cronograma de suprimentos) substitui os "Pacotes de compra" da central de
 * 09/12, que ficavam na aba Restrições: ela grava na hora, fora do OK, e o cadeado não a trava (ele
 * trava só datas e predecessoras). Substitui o painel
 * "Atividade selecionada" que ficava acima do gráfico (e a janela do duplo clique, que era o mesmo
 * painel): campo a campo, ele gravava a cada saída de campo e, rolado o gráfico, ficava fora da vista.
 * As regras dos comandos estão em `lob-task-edits.ts`.
 *
 * Tipos de ligação e marcos (16/12/2026, pedido da Giovanna, regras 17 a 22 do modelo): a aba Predecessoras
 * ganha a coluna "Tipo" (TI, II, TT, IT; a "equipe segue" fica em TI, travada) e a coluna "O que ela impõe";
 * as sucessoras mostram o rótulo curto ("II+4"). No marco (duração zero) a janela diz "Marco", mostra uma data
 * só ("Data"), o prazo opcional e, em vermelho, os dias úteis depois do prazo; o marco da obra inteira aparece
 * como "Obra inteira" no lugar do local. Na medição, o marco é "cumprido" com uma data real só. */

export type LobTaskTab = 'geral' | 'predecessoras' | 'medicao' | 'restricoes' | 'suprimentos' | 'anotacoes';

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const dateLabel = (date: LocalDate) => `${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${formatDate(date)}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** O que o tipo da ligação lê da predecessora: o término (TI, TT) ou o início (II, IT). */
const readsFinish = (type: LobLinkType) => type === 'TI' || type === 'TT';
/** Losango do marco (regra 17), como no gráfico. */
const Diamond = ({ color }: { color: string }) => (
  <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rotate-45 rounded-[1px]" style={{ background: color }} />
);
const Swatch = ({ color }: { color: string }) => (
  <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: color }} />
);

export interface LobTaskDialogProps {
  activity: LobActivity;
  data: LobData;
  /** Linha de base das datas: a escolhida no seletor ou, sem escolha, a manual mais recente (08/12/2026). */
  baseline?: LobBaseline;
  percents: Record<string, number>;
  today: LocalDate;
  /** Consulta: tudo à vista, nada se altera. */
  readOnly: boolean;
  /** Cadeado do gráfico fechado ("Datas travadas", desde 10/12/2026 também na janela): início, duração,
   * término e predecessoras ficam só para ver; datas reais, anotações, equipe e unidade seguem editáveis. */
  datesLocked?: boolean;
  /** Abre o cadeado de dentro da janela (o botão do gráfico fica atrás dela). */
  onUnlock?: () => void;
  initialTab?: LobTaskTab;
  /** Manda os comandos do OK, em ordem, como um passo só no "Desfazer". Devolve a mensagem de erro quando
   * nada foi gravado (a janela fica aberta com ela); com parte gravada, quem chamou avisa e a janela fecha. */
  onApply: (commands: LobCommand[]) => Promise<string | undefined>;
  /** Exclui o bloco (pergunta antes); devolve verdadeiro se excluiu. */
  onDelete: () => Promise<boolean>;
  onClose: () => void;
  /** Abre outra tarefa (predecessora ou sucessora) no lugar desta. */
  onOpenOther: (id: string) => void;
  /** "Criar pendência do serviço" (Quadro de Restrições, aba 1.4). Ausente para quem não abre o quadro. */
  onCreatePending?: () => void;
  /** "Editar o pacote" (25/11/2026). Ausente em consulta ou sem o serviço. */
  onEditPackage?: () => void;
  restrictions?: ServiceRestrictionsState;
  /** O cronograma de suprimentos da obra (aba Suprimentos); a aba só aparece com a leitura pronta. */
  supply?: SupplyWorkHook;
  workId: string;
}

export function LobTaskDialog({
  activity,
  data,
  baseline,
  percents,
  today,
  readOnly,
  datesLocked = false,
  onUnlock,
  initialTab = 'geral',
  onApply,
  onDelete,
  onClose,
  onOpenOther,
  onCreatePending,
  onEditPackage,
  restrictions,
  supply,
  workId,
}: LobTaskDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const confirm = useConfirm();
  const calendar = data.calendar;
  const service = data.services.find(s => s.id === activity.serviceId);
  const local = data.locals.find(l => l.id === activity.localId);
  // O ponto de partida fica guardado: o OK compara com o que a janela mostrou ao abrir.
  const [start] = useState(() => lobTaskValues(activity, data.dependencies, service));
  const [values, setValues] = useState<LobTaskValues>(start);
  const [tab, setTab] = useState<LobTaskTab>(initialTab);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [newPredecessor, setNewPredecessor] = useState('');
  const [newLag, setNewLag] = useState('0');
  const [newType, setNewType] = useState<LobLinkType>('TI');
  const [pickerVersion, setPickerVersion] = useState(0);
  const [viewing, setViewing] = useState<LobPhoto>();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const set = <K extends keyof LobTaskValues>(key: K, value: LobTaskValues[K]) => setValues(v => ({ ...v, [key]: value }));
  const setRow = (index: number, patch: Partial<LobTaskPredecessor>) =>
    set(
      'predecessors',
      values.predecessors.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    );

  const serviceName = (id: string) => data.services.find(s => s.id === id)?.name ?? 'Serviço';
  // Local nulo = marco da obra inteira (regra 17).
  const localName = (id: string | null) => (id === null ? 'Obra inteira' : (data.locals.find(l => l.id === id)?.name ?? 'local'));
  const colorOf = (id: string) => data.services.find(s => s.id === id)?.color ?? '#8ea4b7';
  const byId = useMemo(() => new Map(data.activities.map(a => [a.id, a])), [data.activities]);
  const label = (a: LobActivity) => `${serviceName(a.serviceId)} · ${localName(a.localId)}`;
  const title = label(activity);
  const editing = !readOnly && !saving;
  // Reprogramar (datas planejadas e ligações) respeita o cadeado do gráfico.
  const scheduling = editing && !datesLocked;
  /** Marco (duração zero, regra 17): uma data só, sem duração, com prazo opcional. */
  const milestone = start.milestone;
  const swatchColor = service?.color ?? '#8ea4b7';
  const lockNotice = !readOnly && datesLocked && (
    <div role="status" className="callout callout-info flex flex-wrap items-center gap-x-3 gap-y-2 text-xs leading-5">
      <Lock size={14} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1">
        <b>Datas travadas.</b> {milestone ? 'A data e as predecessoras ficam' : 'Início, duração, término e predecessoras ficam'} só para
        ver enquanto o cadeado do gráfico estiver fechado.
      </span>
      {onUnlock && (
        <button type="button" className="button-ghost px-2 py-1 text-xs" disabled={saving} onClick={onUnlock}>
          Liberar datas
        </button>
      )}
    </div>
  );
  const unapplied = !readOnly && JSON.stringify(values) !== JSON.stringify(start);

  // ─── Datas ──────────────────────────────────────────────────────────────
  const finish = milestone
    ? isLocalDate(values.start)
      ? nextWorkday(values.start, calendar)
      : ''
    : taskFinish(values.start, values.duration, calendar);
  /** A duração que vale nas contas das ligações (TT e IT dependem dela): a digitada, 0 no marco. */
  const ownDays = milestone ? 0 : (parseDuration(values.duration) ?? activity.durationDays);
  const minimum = earliestStart(values.predecessors, byId, calendar, ownDays);
  const wanted = isLocalDate(values.start) ? nextWorkday(values.start, calendar) : undefined;
  const pushed = !!minimum && !!wanted && minimum > wanted;
  // Prazo do marco (regra 19) pelo que está na janela: a data que vai valer ao aplicar (a das predecessoras, se
  // empurrar) ou a real, quando cumprido.
  const plannedDate = pushed ? minimum : wanted;
  const overdue =
    milestone && plannedDate
      ? deadlineDelay(
          { start: plannedDate, durationDays: 0, deadline: values.deadline || undefined, actualFinish: values.actualFinish || undefined },
          calendar,
        )
      : 0;
  const followers = descendants(data.dependencies, activity.id);
  const successors = data.dependencies.filter(d => d.predecessorId === activity.id);
  const deviation = baseline
    ? baselineDeviation(
        activity,
        baseline.snapshot.find(e => e.activityId === activity.id),
        calendar,
      )
    : undefined;
  const changeFinish = (next: string) => {
    if (!isLocalDate(next) || !isLocalDate(values.start)) return;
    const days = durationToFinish(values.start, next, calendar);
    if (days < 1) {
      setError('O término não pode vir antes do início.');
      return;
    }
    setError('');
    set('duration', String(days));
  };

  // ─── Situação e medição ───────────────────────────────────────────────────
  const measured = percents[activity.id] ?? 0;
  const planned = plannedPercent(activity, today, calendar);
  const late = isLate(activity, percents[activity.id], today, calendar);
  const delay = delayDays(activity, percents[activity.id], today, calendar);
  const rounds = [...data.measurements].sort(byRound);
  const lastItem = rounds
    .map(m => data.items.find(i => i.measurementId === m.id && i.activityId === activity.id))
    .filter(Boolean)
    .pop();
  const mine = data.photos.filter(p => p.activityId === activity.id);
  const photoRound = [...rounds].reverse().find(m => mine.some(p => p.measurementId === m.id));
  const photos = photoRound ? mine.filter(p => p.measurementId === photoRound.id) : [];

  // ─── Predecessoras ────────────────────────────────────────────────────────
  // Candidatas pelas ligações da janela (as retiradas voltam à lista, as acrescentadas saem dela): o que
  // fecharia um ciclo aparece apagado, com o motivo.
  const candidates = useMemo(
    () =>
      predecessorChoices(
        {
          ...data,
          dependencies: [
            ...data.dependencies.filter(d => d.successorId !== activity.id),
            ...values.predecessors.map(
              r => ({ predecessorId: r.predecessorId, successorId: activity.id }) as (typeof data.dependencies)[number],
            ),
          ],
        },
        activity.id,
      ),
    [data, activity.id, values.predecessors],
  );
  const addPredecessor = () => {
    const lag = parseLag(newLag);
    if (!newPredecessor || lag === undefined) return;
    set('predecessors', [...values.predecessors, { predecessorId: newPredecessor, kind: 'fs', type: newType, lag: String(lag) }]);
    setNewPredecessor('');
    setNewLag('0');
    setNewType('TI');
    setPickerVersion(v => v + 1);
  };

  const tabs: { id: LobTaskTab; label: string }[] = [
    { id: 'geral', label: 'Geral' },
    { id: 'predecessoras', label: `Predecessoras (${values.predecessors.length})` },
    { id: 'medicao', label: 'Medição' },
    ...(restrictions ? [{ id: 'restricoes' as const, label: 'Restrições' }] : []),
    ...(supply?.state.status === 'ready' && service ? [{ id: 'suprimentos' as const, label: 'Suprimentos' }] : []),
    { id: 'anotacoes', label: 'Anotações' },
  ];

  async function ok() {
    if (readOnly) return onClose();
    let commands: LobCommand[];
    try {
      commands = lobTaskCommands(activity, start, values, today);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    if (!commands.length) return onClose();
    setSaving(true);
    setError('');
    const message = await onApply(commands);
    setSaving(false);
    if (message) setError(message);
    else onClose();
  }
  const remove = async () => {
    if (await onDelete()) onClose();
  };
  /** Fecha perguntando antes, se algo foi mexido e não aplicado. */
  const close = async () => {
    if (
      unapplied &&
      !(await confirm({
        title: 'Descartar as alterações?',
        description: 'O que foi mexido nesta janela ainda não foi aplicado.',
        confirmLabel: 'Descartar',
        tone: 'danger',
      }))
    )
      return;
    onClose();
  };

  const tabClass = (on: boolean) =>
    `-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors ${on ? 'border-primary text-primary-ink' : 'border-transparent text-slate-500 hover:text-slate-800'}`;
  const fieldLabel = 'block text-xs font-semibold text-slate-600';
  // Campo bloqueado (trava, consulta ou gravando) aparece apagado: o branco de campo editável engana.
  const off = 'disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500';
  const blockedByChanges = 'Aplique (OK) ou cancele as alterações antes';

  return (
    <dialog
      ref={ref}
      aria-labelledby="lob-task-title"
      data-tour="longo-lob-detalhes"
      onCancel={e => {
        e.preventDefault();
        void close();
      }}
      className="m-auto max-h-[92vh] w-[min(95vw,52rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/55"
    >
      <form
        className="flex max-h-[92vh] flex-col"
        onSubmit={e => {
          e.preventDefault();
          void ok();
        }}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <p className="eyebrow">{milestone ? 'Informações do marco' : 'Informações da tarefa'}</p>
            <h3 id="lob-task-title" className="mt-1 flex items-center gap-2 text-base font-bold text-slate-900">
              {milestone ? <Diamond color={swatchColor} /> : <Swatch color={swatchColor} />}
              <span className="truncate">{title}</span>
              {milestone && (
                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  Marco
                </span>
              )}
            </h3>
            {milestone ? (
              <p className="mt-0.5 text-xs tabular-nums text-slate-500">
                {dateLabel(activity.start)}
                {activity.deadline ? ` · prazo ${formatDate(activity.deadline)}` : ' · sem prazo'} ·{' '}
                {measured >= 100 || activity.actualFinish ? 'cumprido' : 'a cumprir'}
                {deadlineDelay(activity, calendar) > 0 && (
                  <span className="font-semibold text-danger">
                    {' '}
                    · {plural(deadlineDelay(activity, calendar), 'dia útil', 'dias úteis')} depois do prazo
                  </span>
                )}
              </p>
            ) : (
              <p className="mt-0.5 text-xs tabular-nums text-slate-500">
                {dateLabel(activity.start)} → {dateLabel(activityFinish(activity, calendar))} ·{' '}
                {plural(activity.durationDays, 'dia útil', 'dias úteis')} · previsto até hoje {planned}% · medido {measured}%
              </p>
            )}
            {/* 22/12/2026, pedido do usuário: "ao abrir uma tarefa do longo prazo deve aparecer qual a data de início e
                término da linha de base dela". No topo, à vista em todas as abas; o detalhe com o desvio segue na aba Geral. */}
            <p className="mt-0.5 text-xs tabular-nums text-slate-500" data-testid="lob-task-baseline-dates">
              {!baseline ? (
                'Linha de base: nenhuma manual'
              ) : deviation?.status === 'compared' ? (
                <>
                  Linha de base:{' '}
                  <b className="font-semibold text-slate-700">
                    {milestone
                      ? dateLabel(deviation.baselineStart)
                      : `${dateLabel(deviation.baselineStart)} → ${dateLabel(deviation.baselineFinish)}`}
                  </b>
                  {!milestone && ` · ${plural(deviation.baselineDurationDays, 'dia útil', 'dias úteis')}`} · “{baseline.name}”
                </>
              ) : (
                <>
                  Linha de base: {milestone ? 'este marco' : 'este bloco'} não está em “{baseline.name}”
                </>
              )}
            </p>
          </div>
          <button type="button" className="button-ghost shrink-0 px-2" onClick={() => void close()} aria-label="Fechar sem aplicar">
            <X size={16} aria-hidden />
          </button>
        </div>
        <div
          role="tablist"
          aria-label="Informações da tarefa"
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-200 px-5"
        >
          {tabs.map(t => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`lob-task-tab-${t.id}`}
              aria-controls={`lob-task-panel-${t.id}`}
              aria-selected={tab === t.id}
              tabIndex={tab === t.id ? 0 : -1}
              className={tabClass(tab === t.id)}
              onClick={() => setTab(t.id)}
              onKeyDown={e => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                e.preventDefault();
                const at = tabs.findIndex(x => x.id === tab) + (e.key === 'ArrowRight' ? 1 : -1);
                const next = tabs[(at + tabs.length) % tabs.length].id;
                setTab(next);
                requestAnimationFrame(() => document.getElementById(`lob-task-tab-${next}`)?.focus());
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id={`lob-task-panel-${tab}`}
          aria-labelledby={`lob-task-tab-${tab}`}
          className="min-h-[20rem] flex-1 overflow-auto px-5 py-4 text-sm"
        >
          {tab === 'geral' && (
            <div className="grid gap-4">
              {lockNotice}
              {milestone ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className={fieldLabel}>
                      Data
                      <input
                        className={`field mt-1.5 ${off}`}
                        type="date"
                        onClick={openNativePicker}
                        value={values.start}
                        disabled={!scheduling}
                        onChange={e => {
                          setError('');
                          set('start', e.target.value);
                        }}
                      />
                      {isLocalDate(values.start) && (
                        <span className="mt-1 block font-normal text-slate-500">{dateLabel(values.start)}</span>
                      )}
                    </label>
                    <div>
                      <label htmlFor="lob-task-deadline" className={fieldLabel}>
                        Prazo (opcional)
                      </label>
                      <div className="mt-1.5 flex items-center gap-1">
                        <input
                          id="lob-task-deadline"
                          className={`field min-w-0 ${off}`}
                          type="date"
                          onClick={openNativePicker}
                          value={values.deadline}
                          disabled={!editing}
                          aria-describedby={overdue > 0 ? 'lob-task-overdue' : undefined}
                          onChange={e => {
                            setError('');
                            set('deadline', e.target.value);
                          }}
                        />
                        {values.deadline && editing && (
                          <button
                            type="button"
                            className="rounded p-1 text-slate-400 hover:text-danger"
                            aria-label="Limpar o prazo"
                            onClick={() => set('deadline', '')}
                          >
                            <X size={14} aria-hidden />
                          </button>
                        )}
                      </div>
                      {isLocalDate(values.deadline) && (
                        <span className="mt-1 block text-xs text-slate-500">{dateLabel(values.deadline)}</span>
                      )}
                    </div>
                    <div className="text-xs">
                      <p className="font-semibold text-slate-600">Local</p>
                      <p className="mt-2.5 text-slate-700">
                        {isWholeWork(activity) ? 'Obra inteira (linha vertical)' : localName(activity.localId)}
                      </p>
                    </div>
                  </div>
                  {overdue > 0 && (
                    <p id="lob-task-overdue" role="status" className="callout callout-danger text-xs leading-5">
                      <b className="text-danger">{plural(overdue, 'dia útil', 'dias úteis')} depois do prazo.</b> O marco fica vermelho no
                      gráfico e entra no aviso de atrasados da aba 1.1.
                    </p>
                  )}
                  <p className="text-xs leading-5 text-slate-500">
                    O marco ocupa um dia só e não pesa no avanço. Ligado por TI, ele cai no último dia da predecessora, e a sucessora dele
                    começa no dia útil seguinte (regra 18). Sem predecessora, fica na data digitada e pode ser arrastado. Data em dia sem
                    trabalho passa ao dia útil seguinte.{' '}
                    {followers.size
                      ? `As sucessoras (${plural(followers.size, 'bloco', 'blocos')} depois deste) são empurradas se a nova data chegar nelas; folga dada à mão fica.`
                      : 'Nenhum bloco depende deste.'}
                  </p>
                </>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className={fieldLabel}>
                      Início
                      <input
                        className={`field mt-1.5 ${off}`}
                        type="date"
                        onClick={openNativePicker}
                        value={values.start}
                        disabled={!scheduling}
                        onChange={e => {
                          setError('');
                          set('start', e.target.value);
                        }}
                      />
                      {isLocalDate(values.start) && (
                        <span className="mt-1 block font-normal text-slate-500">{dateLabel(values.start)}</span>
                      )}
                    </label>
                    <label className={fieldLabel}>
                      Duração (dias úteis)
                      <input
                        className={`field mt-1.5 tabular-nums ${off}`}
                        type="number"
                        min={1}
                        step={1}
                        inputMode="numeric"
                        value={values.duration}
                        disabled={!scheduling}
                        onChange={e => {
                          setError('');
                          set('duration', e.target.value);
                        }}
                      />
                    </label>
                    <label className={fieldLabel}>
                      Término
                      <input
                        className={`field mt-1.5 ${off}`}
                        type="date"
                        onClick={openNativePicker}
                        value={finish}
                        min={isLocalDate(values.start) ? values.start : undefined}
                        disabled={!scheduling || !isLocalDate(values.start)}
                        onChange={e => changeFinish(e.target.value)}
                      />
                      {finish && <span className="mt-1 block font-normal text-slate-500">{dateLabel(finish)}</span>}
                    </label>
                  </div>
                  <p className="text-xs leading-5 text-slate-500">
                    Mudar o término refaz a duração, contando só os dias úteis do calendário da obra. Início em dia sem trabalho passa ao
                    dia útil seguinte.{' '}
                    {followers.size
                      ? `As sucessoras (${plural(followers.size, 'bloco', 'blocos')} depois deste) são empurradas se o novo término chegar nelas; folga dada à mão fica.`
                      : 'Nenhum bloco depende deste.'}
                  </p>
                </>
              )}
              {pushed && (
                <p role="status" className="callout callout-warning text-xs leading-5">
                  Pelas predecessoras, {milestone ? 'este marco fica' : 'este bloco começa'} no mínimo em <b>{dateLabel(minimum!)}</b>: ao
                  aplicar, {milestone ? 'a data' : 'o início'} vai para essa data. Para {milestone ? 'ficar' : 'começar'} antes, reduza a
                  espera, troque o tipo ou retire a predecessora na aba Predecessoras.
                </p>
              )}

              <div>
                <p className="text-xs font-bold text-slate-700">Linha de base</p>
                <dl className="mt-1.5 grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
                  <dt className="text-slate-500">{milestone ? 'Data (base)' : 'Início (base)'}</dt>
                  <dd className="m-0 tabular-nums text-slate-700">
                    {deviation?.status === 'compared' ? dateLabel(deviation.baselineStart) : '—'}
                  </dd>
                  {!milestone && (
                    <>
                      <dt className="text-slate-500">Término (base)</dt>
                      <dd className="m-0 tabular-nums text-slate-700">
                        {deviation?.status === 'compared' ? (
                          <>
                            {dateLabel(deviation.baselineFinish)} · {plural(deviation.baselineDurationDays, 'dia útil', 'dias úteis')}
                          </>
                        ) : (
                          '—'
                        )}
                      </dd>
                    </>
                  )}
                  <dt className="text-slate-500">Desvio</dt>
                  <dd className="m-0" data-tour="longo-lob-desvio-bloco">
                    {!baseline || !deviation ? (
                      <span className="text-slate-500">
                        Nenhuma linha de base para comparar: escolha uma no seletor “Linha de base” ou salve uma em “Linhas de base”.
                      </span>
                    ) : deviation.status === 'compared' ? (
                      <span
                        className="font-semibold"
                        style={
                          deviation.finishDays
                            ? { color: deviation.finishDays > 0 ? DEVIATION_COLORS.late : DEVIATION_COLORS.ahead }
                            : undefined
                        }
                      >
                        {deviationText(deviation)}
                      </span>
                    ) : (
                      <span className="text-slate-500">Este bloco {deviationText(deviation)}.</span>
                    )}
                    {baseline && <span className="block truncate text-slate-400">“{baseline.name}”</span>}
                  </dd>
                </dl>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className={fieldLabel}>
                  Equipe
                  <input
                    className="field mt-1.5"
                    value={values.team}
                    placeholder="Equipe do serviço"
                    disabled={!editing || !service}
                    onChange={e => set('team', e.target.value)}
                  />
                </label>
                <label className={fieldLabel}>
                  Unidade de medição
                  <input
                    className="field mt-1.5"
                    value={values.unit}
                    placeholder="%, m², apartamento…"
                    disabled={!editing || !service}
                    onChange={e => set('unit', e.target.value)}
                  />
                </label>
                <p className="text-[11px] text-slate-400 sm:col-span-2">
                  Equipe e unidade valem para o serviço {service?.name ?? ''} inteiro, em todos os locais.
                </p>
              </div>
            </div>
          )}

          {tab === 'predecessoras' && (
            <div>
              {lockNotice && <div className="mb-3">{lockNotice}</div>}
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[40rem] text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th scope="col" className="px-2 py-2 font-semibold">
                        Tarefa (serviço · local)
                      </th>
                      <th scope="col" className="w-24 px-2 py-2 font-semibold">
                        Tipo
                      </th>
                      <th scope="col" className="w-32 px-2 py-2 font-semibold">
                        Espera
                      </th>
                      <th scope="col" className="w-36 px-2 py-2 font-semibold">
                        O que ela impõe
                      </th>
                      <th scope="col" className="w-10 px-2 py-2">
                        <span className="sr-only">Remover</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {values.predecessors.map((row, i) => {
                      const pred = byId.get(row.predecessorId);
                      const imposed = pred && rowMinimumStart(row, pred, ownDays, calendar);
                      const crew = row.kind === 'crew';
                      const predLabel = pred ? label(pred) : 'a predecessora';
                      return (
                        <tr key={row.dependencyId ?? `novo-${row.predecessorId}`} className="border-t border-slate-100">
                          <td className="px-2 py-1.5">
                            {pred ? (
                              <button
                                type="button"
                                className="flex min-w-0 items-center gap-2 text-left font-medium text-slate-700 hover:text-primary disabled:cursor-default disabled:hover:text-slate-700"
                                disabled={unapplied}
                                title={unapplied ? blockedByChanges : 'Abrir esta tarefa'}
                                onClick={() => onOpenOther(pred.id)}
                              >
                                <Swatch color={colorOf(pred.serviceId)} />
                                <span className="truncate">{label(pred)}</span>
                                {!row.dependencyId && (
                                  <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-semibold text-primary-ink">
                                    nova
                                  </span>
                                )}
                              </button>
                            ) : (
                              <span className="text-slate-400">Tarefa excluída</span>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            {/* "Equipe segue" é sempre término → início (regra 21): o tipo fica à vista, travado. */}
                            <select
                              className={`field w-[4.5rem] px-1.5 py-1 text-xs ${off}`}
                              aria-label={`Tipo da ligação com ${predLabel}`}
                              aria-describedby={crew ? `lob-task-crew-${i}` : undefined}
                              title={crew ? 'Equipe segue: sempre término → início' : LOB_LINK_TYPE_LABEL[row.type]}
                              value={row.type}
                              disabled={!scheduling || crew}
                              onChange={e => setRow(i, { type: e.target.value as LobLinkType })}
                            >
                              {LOB_LINK_TYPES.map(type => (
                                <option key={type} value={type} title={LOB_LINK_TYPE_LABEL[type]}>
                                  {type}
                                </option>
                              ))}
                            </select>
                            {crew && (
                              <span id={`lob-task-crew-${i}`} className="mt-0.5 block text-[10px] text-slate-500">
                                equipe segue
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <span className="flex items-center gap-1 text-slate-500">
                              <input
                                className={`field w-16 px-2 py-1 text-right text-xs tabular-nums ${off}`}
                                inputMode="numeric"
                                aria-label={`Espera da ligação com ${predLabel}, em dias úteis`}
                                value={row.lag}
                                disabled={!scheduling}
                                onChange={e => setRow(i, { lag: e.target.value })}
                              />
                              d úteis
                            </span>
                          </td>
                          <td className="px-2 py-1.5 tabular-nums text-slate-600">
                            {imposed ? (
                              <>
                                {milestone ? 'data' : 'início'} a partir de {formatDate(imposed)}
                                {pred && (
                                  <span className="block text-[10px] text-slate-400">
                                    {readsFinish(row.type)
                                      ? `ela termina ${formatDate(activityFinish(pred, calendar))}`
                                      : `ela começa ${formatDate(pred.start)}`}
                                  </span>
                                )}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            {scheduling && (
                              <button
                                type="button"
                                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-danger"
                                aria-label={`Remover a predecessora ${pred ? label(pred) : i + 1}`}
                                onClick={() =>
                                  set(
                                    'predecessors',
                                    values.predecessors.filter((_, j) => j !== i),
                                  )
                                }
                              >
                                <Trash2 size={14} aria-hidden />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {!values.predecessors.length && (
                      <tr>
                        <td colSpan={5} className="px-2 py-3 text-slate-500">
                          Sem predecessora: o bloco começa na data que tiver.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {scheduling && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <label htmlFor="lob-task-new-predecessor" className="sr-only">
                    Adicionar predecessora
                  </label>
                  <PredecessorPicker
                    key={`${activity.id}:${pickerVersion}`}
                    id="lob-task-new-predecessor"
                    options={candidates}
                    value={newPredecessor}
                    onChange={setNewPredecessor}
                  />
                  <select
                    className="field w-[4.5rem] px-1.5 py-1 text-xs"
                    aria-label={`Tipo da ligação da nova predecessora: ${LOB_LINK_TYPE_LABEL[newType]}`}
                    title={LOB_LINK_TYPE_LABEL[newType]}
                    value={newType}
                    onChange={event => setNewType(event.target.value as LobLinkType)}
                  >
                    {LOB_LINK_TYPES.map(type => (
                      <option key={type} value={type} title={LOB_LINK_TYPE_LABEL[type]}>
                        {type}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    className="field w-16 px-1.5 py-1 text-right text-xs tabular-nums"
                    aria-label="Espera da nova predecessora, em dias úteis"
                    value={newLag}
                    onChange={event => setNewLag(event.target.value)}
                  />
                  <button type="button" className="button-ghost px-2 py-1 text-xs" disabled={!newPredecessor} onClick={addPredecessor}>
                    <Plus size={13} aria-hidden /> Adicionar
                  </button>
                </div>
              )}
              <p className="mt-2 text-xs leading-5 text-slate-500">
                Tipo: <b>TI</b> término → início (começa depois que ela termina), <b>II</b> início → início, <b>TT</b> término → término,{' '}
                <b>IT</b> início → término. A espera conta em dias úteis do calendário da obra (negativa antecipa).{' '}
                {milestone ? 'Ligado por TI, o marco cai no último dia da predecessora (regra 18). ' : ''}A ligação “equipe segue” é sempre
                TI. Ligação que fecharia um ciclo aparece apagada na busca.
              </p>
              <p className="mt-4 text-xs font-bold text-slate-700">Sucessoras</p>
              {successors.length ? (
                <>
                  <ul className="mt-1 flex flex-wrap gap-1.5">
                    {successors.map(dep => {
                      const succ = byId.get(dep.successorId);
                      return succ ? (
                        <li key={dep.id}>
                          <button
                            type="button"
                            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:text-primary disabled:hover:text-slate-700"
                            disabled={unapplied}
                            title={unapplied ? blockedByChanges : 'Abrir esta tarefa'}
                            onClick={() => onOpenOther(succ.id)}
                          >
                            <Swatch color={colorOf(succ.serviceId)} />
                            {label(succ)}
                            <span
                              className="rounded bg-white px-1 text-[10px] font-bold tabular-nums text-slate-500"
                              title={`${LOB_LINK_TYPE_LABEL[linkTypeOf(dep)]}${dep.kind === 'crew' ? ' (equipe segue)' : ''}, espera ${dep.lagDays}`}
                            >
                              {linkLabel(dep)}
                            </span>
                          </button>
                        </li>
                      ) : null;
                    })}
                  </ul>
                  <p className="mt-1 text-xs text-slate-500">
                    Com o que vem depois delas, {plural(followers.size, 'bloco acompanha', 'blocos acompanham')} este ao arrastar.
                  </p>
                </>
              ) : (
                <p className="mt-1 text-xs text-slate-500">Nenhuma: mover este bloco não arrasta outro.</p>
              )}
            </div>
          )}

          {tab === 'medicao' && (
            <div>
              {milestone ? (
                // Marco (regra 20): não pesa no avanço; na medição ele é "cumprido", com a data real.
                late ? (
                  <div className="callout callout-danger text-xs leading-5">
                    <b>Atrasado {plural(delay, 'dia útil', 'dias úteis')}.</b>{' '}
                    {deadlineDelay(activity, calendar) > 0
                      ? `Passou ${plural(deadlineDelay(activity, calendar), 'dia útil', 'dias úteis')} do prazo e ainda não foi cumprido`
                      : 'O dia do marco passou e ele ainda não foi cumprido'}
                    {lastItem?.delayCause && (
                      <>
                        . Motivo informado: <b>{lastItem.delayCause}</b>
                      </>
                    )}
                    .
                  </div>
                ) : measured >= 100 || activity.actualFinish ? (
                  <div className="callout callout-success text-xs leading-5">
                    Cumprido{activity.actualFinish ? ` em ${formatDate(activity.actualFinish)}` : ''}.
                  </div>
                ) : (
                  <div className="callout callout-info text-xs leading-5">
                    Marco a cumprir em {formatDate(activity.start)}. Ele não pesa no avanço, no IDP nem na Curva S.
                  </div>
                )
              ) : late ? (
                <div className="callout callout-danger text-xs leading-5">
                  <b>Atrasado {plural(delay, 'dia útil', 'dias úteis')}.</b> Previsto até hoje {planned}%, medido {measured}%
                  {lastItem?.delayCause && (
                    <>
                      . Motivo informado: <b>{lastItem.delayCause}</b>
                    </>
                  )}
                  .
                </div>
              ) : measured >= 100 ? (
                <div className="callout callout-success text-xs leading-5">Concluído: 100% medido.</div>
              ) : (
                <div className="callout callout-info text-xs leading-5">
                  Previsto até hoje {planned}% · medido {measured}%{data.measurements.length ? '' : ' (ainda sem medição)'}.
                </div>
              )}
              {milestone && (
                <div className="mt-3 max-w-xs">
                  <label htmlFor="lob-task-done" className={fieldLabel}>
                    Cumprido em
                  </label>
                  <div className="mt-1.5 flex items-center gap-1">
                    <input
                      id="lob-task-done"
                      className="field min-w-0"
                      type="date"
                      max={today}
                      onClick={openNativePicker}
                      // O marco tem uma data real só: início e término reais andam juntos.
                      value={values.actualFinish || values.actualStart}
                      disabled={!editing}
                      onChange={e => setValues(v => ({ ...v, actualStart: e.target.value, actualFinish: e.target.value }))}
                    />
                    {(values.actualFinish || values.actualStart) && editing && (
                      <button
                        type="button"
                        className="rounded p-1 text-slate-400 hover:text-danger"
                        aria-label="Limpar a data em que o marco foi cumprido"
                        onClick={() => setValues(v => ({ ...v, actualStart: '', actualFinish: '' }))}
                      >
                        <X size={14} aria-hidden />
                      </button>
                    )}
                  </div>
                </div>
              )}
              {!milestone && (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {(
                    [
                      ['Início real', 'actualStart'],
                      ['Término real', 'actualFinish'],
                    ] as const
                  ).map(([text, field]) => (
                    <div key={field}>
                      <label htmlFor={`lob-task-${field}`} className={fieldLabel}>
                        {text}
                      </label>
                      <div className="mt-1.5 flex items-center gap-1">
                        <input
                          id={`lob-task-${field}`}
                          className="field min-w-0"
                          type="date"
                          max={today}
                          onClick={openNativePicker}
                          value={values[field]}
                          disabled={!editing}
                          onChange={e => set(field, e.target.value)}
                        />
                        {values[field] && editing && (
                          <button
                            type="button"
                            className="rounded p-1 text-slate-400 hover:text-danger"
                            aria-label={`Limpar ${text.toLowerCase()}`}
                            onClick={() => set(field, '')}
                          >
                            <X size={14} aria-hidden />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <p className="mt-1 text-[11px] text-slate-400">
                {milestone
                  ? 'A medição dá o marco por cumprido com a data real; aqui ela pode ser corrigida ou limpa.'
                  : 'A medição preenche as datas reais; aqui elas podem ser corrigidas ou limpas.'}
              </p>
              <p className="mt-4 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Camera size={13} aria-hidden /> Fotos da medição
                {photoRound && (
                  <span className="font-normal text-slate-500">
                    #{photoRound.number} · {formatDate(photoRound.date)} · {plural(photos.length, 'foto', 'fotos')}
                  </span>
                )}
              </p>
              {photos.length ? (
                <ul className="mt-1 grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-1.5">
                  {photos.map(photo => (
                    <li key={photo.id}>
                      <button
                        type="button"
                        className="block aspect-[4/3] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                        onClick={() => setViewing(photo)}
                        aria-label={`Abrir foto de ${formatTimestamp(photo.createdAt)}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- miniatura assinada do Storage */}
                        <img src={photo.thumbUrl ?? photo.url} alt="" className="h-full w-full object-cover" loading="lazy" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-xs text-slate-500">Nenhuma foto deste bloco ainda. As fotos entram pela medição.</p>
              )}
              {viewing && (
                <PhotoLightbox
                  photo={viewing}
                  label={`${title} · ${formatTimestamp(viewing.createdAt)}`}
                  onClose={() => setViewing(undefined)}
                />
              )}
            </div>
          )}

          {tab === 'restricoes' && service && restrictions && (
            <div>
              <p className="text-xs text-slate-500">Do serviço {service.name}, em todos os locais.</p>
              <ServiceRestrictions
                state={restrictions}
                serviceId={service.id}
                serviceName={service.name}
                workId={workId}
                today={today}
                titleClassName="mt-3 text-xs font-bold text-slate-700"
              />
            </div>
          )}

          {tab === 'suprimentos' && service && supply && (
            <ServiceSupplySection supply={supply} workId={workId} service={service} readOnly={readOnly} />
          )}

          {tab === 'anotacoes' && (
            <label className={fieldLabel}>
              Observação do bloco
              <textarea
                className="field mt-1.5 min-h-56 whitespace-pre-wrap font-normal"
                value={values.notes}
                readOnly={!editing}
                placeholder="Anote o que importa para este bloco."
                onChange={e => set('notes', e.target.value)}
              />
            </label>
          )}
        </div>
        {error && (
          <p role="alert" className="mx-5 mb-2 rounded-lg border border-danger-ring bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-3">
          {onCreatePending && service && (
            <button
              type="button"
              data-tour="longo-lob-criar-pendencia"
              className="button-ghost"
              disabled={unapplied || saving}
              onClick={onCreatePending}
              title={
                unapplied
                  ? blockedByChanges
                  : `Cria um card no Quadro de Restrições (aba 1.4) ligado ao serviço ${service.name}: a entrega é o dia útil anterior ao primeiro início do serviço na obra e acompanha a reprogramação`
              }
            >
              <ClipboardList size={15} aria-hidden /> Criar pendência
            </button>
          )}
          {onEditPackage && service && (
            <button
              type="button"
              data-tour="lob-edit-package"
              className="button-ghost"
              disabled={unapplied || saving}
              onClick={onEditPackage}
              title={unapplied ? blockedByChanges : `Duração, ritmo e predecessoras iguais em todos os locais de ${service.name}`}
            >
              <Layers size={15} aria-hidden /> Editar o pacote
            </button>
          )}
          {!readOnly && (
            <button type="button" className="button-ghost hover:text-danger" disabled={saving} onClick={() => void remove()}>
              <Trash2 size={15} aria-hidden /> {milestone ? 'Excluir marco' : 'Excluir bloco'}
            </button>
          )}
          <span className="ml-auto" />
          {readOnly && <p className="text-xs text-slate-500">Somente leitura.</p>}
          {local ? (
            <span className="hidden text-[11px] text-slate-400 sm:inline">Local: {local.name}</span>
          ) : (
            isWholeWork(activity) && <span className="hidden text-[11px] text-slate-400 sm:inline">Obra inteira</span>
          )}
          <button type="button" className="button-ghost" onClick={() => void close()}>
            {readOnly ? 'Fechar' : 'Cancelar'}
          </button>
          {!readOnly && (
            <button type="submit" className="button" disabled={saving}>
              {saving ? 'Salvando…' : 'OK'}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
