'use client';
import { useMemo, useState, type MouseEvent } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import {
  activityFinish,
  deadlineDelay,
  isLate,
  isMilestone,
  plannedPercent,
  type LobActivity,
  type LobBaseline,
  type LobBaselineDeviation,
  type LobCalendar,
  type LobData,
  type LobLocal,
  type LobService,
  type LocalDate,
} from '@/domain/lob';
import { formatDate } from '@/shared/format';
import { DEVIATION_COLORS, WHOLE_WORK_LOCAL, baselineDeviations, orderedLocals, signedWorkdays } from './lob-model';

/** Visão em tabela da Linha de Balanço (regra 17 do modelo): uma linha por bloco, com datas,
 * previsto, medido e situação. Respeita os mesmos filtros do gráfico e compartilha a seleção. As datas da
 * linha de base e o desvio do término em dias úteis (23/11/2026) ficam sempre à vista desde 08/12/2026:
 * da linha de base escolhida no seletor ou, sem escolha, da manual mais recente; "—" sem nenhuma.
 *
 * Marcos (16/12/2026, pedido da Giovanna, regras 17 a 20 do modelo): a linha do marco diz "marco" na duração e
 * "cumprido" no medido; o marco da obra inteira aparece como o local "Obra inteira", acima do local mais alto, com
 * qualquer filtro de locais (ele vale para todos). Quando algum bloco à vista tem prazo (em geral, um marco),
 * entra a coluna "Prazo", com os dias úteis de atraso em vermelho quando a data passou dele (regra 19). */

type SortKey =
  | 'local'
  | 'service'
  | 'start'
  | 'finish'
  | 'duration'
  | 'deadline'
  | 'baselineStart'
  | 'baselineFinish'
  | 'deviation'
  | 'planned'
  | 'measured'
  | 'status'
  | 'actualStart'
  | 'actualFinish';
type Direction = 'asc' | 'desc';
type Situation = 'late' | 'done' | 'running' | 'pending';

interface TableRow {
  activity: LobActivity;
  service: LobService;
  local: LobLocal;
  /** Posição do local de baixo para cima. */
  localIndex: number;
  finish: LocalDate;
  planned: number;
  measured: number;
  situation: Situation;
  /** Contra a linha de base escolhida; ausente sem linha de base. */
  deviation?: LobBaselineDeviation;
  /** Marco (duração zero) e os dias úteis além do prazo dele (0 sem prazo ou dentro dele). */
  milestone: boolean;
  overdue: number;
}

/** No marco, "concluído" é "cumprido", e o que ainda não venceu está "a cumprir" (16/12/2026). */
const MILESTONE_SITUATION: Partial<Record<Situation, string>> = { done: 'cumprido', running: 'a cumprir', pending: 'a cumprir' };
const SITUATION: Record<Situation, { label: string; className: string; rank: number }> = {
  late: { label: 'atrasado', className: 'border-danger-ring bg-danger-soft text-danger before:bg-danger', rank: 0 },
  running: { label: 'em andamento', className: 'in_production', rank: 1 },
  pending: { label: 'a iniciar', className: 'not_started', rank: 2 },
  done: { label: 'concluído', className: 'terminal', rank: 3 },
};
/** `baseline`: coluna tirada da linha de base (o cabeçalho diz qual é). */
const COLUMNS: { key: SortKey; label: string; numeric?: boolean; baseline?: boolean }[] = [
  { key: 'local', label: 'Local' },
  { key: 'service', label: 'Serviço' },
  { key: 'start', label: 'Início' },
  { key: 'finish', label: 'Término' },
  { key: 'duration', label: 'Duração', numeric: true },
  { key: 'deadline', label: 'Prazo' },
  { key: 'baselineStart', label: 'Início (linha de base)', baseline: true },
  { key: 'baselineFinish', label: 'Término (linha de base)', baseline: true },
  { key: 'deviation', label: 'Desvio (dias úteis)', numeric: true, baseline: true },
  { key: 'planned', label: 'Previsto até hoje', numeric: true },
  { key: 'measured', label: 'Medido', numeric: true },
  { key: 'status', label: 'Situação' },
  { key: 'actualStart', label: 'Início real' },
  { key: 'actualFinish', label: 'Término real' },
];

const percentText = (value: number) => `${String(Math.round(value * 10) / 10).replace('.', ',')}%`;
const situationOf = (a: LobActivity, measured: number, today: LocalDate, calendar?: LobCalendar): Situation =>
  measured >= 100 ? 'done' : isLate(a, measured, today, calendar) ? 'late' : measured > 0 || a.start <= today ? 'running' : 'pending';

const compared = (row: TableRow) => (row.deviation?.status === 'compared' ? row.deviation : undefined);
/** Desvio do término para ordenar: bloco novo (fora da linha de base) vai para o fim. */
const deviationRank = (row: TableRow) => compared(row)?.finishDays ?? Number.MAX_SAFE_INTEGER;

/** Comparador crescente de cada coluna. "Local" crescente é de cima para baixo (como no gráfico). */
const compare: Record<SortKey, (a: TableRow, b: TableRow) => number> = {
  local: (a, b) => b.localIndex - a.localIndex,
  service: (a, b) => a.service.orderIndex - b.service.orderIndex || a.service.name.localeCompare(b.service.name, 'pt-BR'),
  start: (a, b) => a.activity.start.localeCompare(b.activity.start),
  finish: (a, b) => a.finish.localeCompare(b.finish),
  duration: (a, b) => a.activity.durationDays - b.activity.durationDays,
  // Sem prazo vai para o fim; com prazo, pela data.
  deadline: (a, b) => (a.activity.deadline ?? '9999').localeCompare(b.activity.deadline ?? '9999'),
  baselineStart: (a, b) => (compared(a)?.baselineStart ?? '9999').localeCompare(compared(b)?.baselineStart ?? '9999'),
  baselineFinish: (a, b) => (compared(a)?.baselineFinish ?? '9999').localeCompare(compared(b)?.baselineFinish ?? '9999'),
  deviation: (a, b) => deviationRank(a) - deviationRank(b),
  planned: (a, b) => a.planned - b.planned,
  measured: (a, b) => a.measured - b.measured,
  status: (a, b) => SITUATION[a.situation].rank - SITUATION[b.situation].rank,
  actualStart: (a, b) => (a.activity.actualStart ?? '9999').localeCompare(b.activity.actualStart ?? '9999'),
  actualFinish: (a, b) => (a.activity.actualFinish ?? '9999').localeCompare(b.activity.actualFinish ?? '9999'),
};

export function LobTable({
  data,
  baseline,
  percents,
  today,
  hiddenServiceIds,
  visibleLocalIds,
  selectedId,
  onSelect,
  onOpen,
  marked,
  onMark,
  onContextMenu,
}: {
  /** `calendar` = dias úteis da obra, para o término, o previsto e a situação. */
  data: Pick<LobData, 'locals' | 'services' | 'activities' | 'calendar'>;
  /** Linha de base das colunas de datas e desvio: a do seletor ou, sem escolha, a manual mais recente.
   * Ausente (nenhuma escolhida e nenhuma manual), as colunas ficam com "—". */
  baseline?: LobBaseline;
  percents: Record<string, number>;
  today: string;
  hiddenServiceIds: ReadonlySet<string>;
  visibleLocalIds?: ReadonlySet<string>;
  selectedId?: string;
  onSelect: (id: string | undefined) => void;
  /** Clique na linha abre a janela "Informações da tarefa" do bloco (10/12/2026), como no gráfico. Sem ela,
   * o clique só seleciona (e, na linha já selecionada, limpa). */
  onOpen?: (id: string) => void;
  /** Blocos marcados para excluir em lote (02/12/2026). Com `onMark`, a tabela ganha a coluna de caixas de
   * marcar, e a do cabeçalho marca ou desmarca todas as linhas à vista (as dos filtros). */
  marked?: ReadonlySet<string>;
  onMark?: (ids: string[], on: boolean) => void;
  /** Botão direito na linha (22/12/2026, modelo "Menu do botão direito"): o mesmo menu do bloco no gráfico. Quem
   * recebe chama o `open` do menu com o evento e seleciona a linha só se o menu abrir. */
  onContextMenu?: (event: MouseEvent<HTMLTableRowElement>, id: string) => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; direction: Direction }>({ key: 'local', direction: 'asc' });
  const { locals, services, activities, calendar } = data;

  const rows = useMemo(() => {
    const shown = orderedLocals(locals, visibleLocalIds);
    const localIndex = new Map(shown.map((l, index) => [l.id, { local: l, index }]));
    // O marco da obra inteira fica acima do local mais alto, com qualquer filtro de locais (vale para todos).
    const wholeWork = { local: WHOLE_WORK_LOCAL, index: shown.length };
    const serviceById = new Map(services.map(s => [s.id, s]));
    const deviationOf = baseline ? baselineDeviations(baseline, calendar) : undefined;
    const list: TableRow[] = [];
    for (const activity of activities) {
      if (hiddenServiceIds.has(activity.serviceId)) continue;
      const entry = activity.localId === null ? wholeWork : localIndex.get(activity.localId);
      const service = serviceById.get(activity.serviceId);
      if (!entry || !service) continue;
      const measured = Math.min(100, percents[activity.id] ?? 0);
      list.push({
        activity,
        service,
        local: entry.local,
        localIndex: entry.index,
        finish: activityFinish(activity, calendar),
        planned: plannedPercent(activity, today, calendar),
        measured,
        situation: situationOf(activity, measured, today, calendar),
        deviation: deviationOf?.(activity),
        milestone: isMilestone(activity),
        overdue: activity.deadline ? deadlineDelay(activity, calendar) : 0,
      });
    }
    // Desempate sempre por local (de cima para baixo) e serviço, para a ordem ser estável.
    const primary = compare[sort.key];
    const sign = sort.direction === 'asc' ? 1 : -1;
    list.sort((a, b) => sign * primary(a, b) || compare.local(a, b) || compare.service(a, b));
    return list;
  }, [locals, services, activities, calendar, baseline, visibleLocalIds, hiddenServiceIds, percents, today, sort]);

  const toggleSort = (key: SortKey) =>
    setSort(current => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }));
  /** Clicar na linha seleciona e abre as informações da tarefa; sem `onOpen`, clicar na linha já
   * selecionada limpa a seleção. */
  const select = (id: string) => {
    if (!onOpen) return onSelect(id === selectedId ? undefined : id);
    onSelect(id);
    onOpen(id);
  };
  const selectFromButton = (e: MouseEvent<HTMLButtonElement>, id: string) => {
    e.stopPropagation();
    select(id);
  };

  if (!rows.length) return <p className="callout callout-info">Nenhum bloco para listar com os filtros atuais.</p>;
  const markedCount = onMark && marked ? rows.filter(r => marked.has(r.activity.id)).length : 0;
  // A coluna "Prazo" só aparece quando algum bloco à vista tem prazo; nas obras sem prazo, a tabela fica como era.
  const withDeadline = rows.some(r => r.activity.deadline);
  const columns = withDeadline ? COLUMNS : COLUMNS.filter(c => c.key !== 'deadline');

  return (
    <div className="relative overflow-x-auto custom-scrollbar">
      <table className="data-table">
        <caption className="sr-only">
          {rows.length} {rows.length === 1 ? 'bloco' : 'blocos'} da Linha de Balanço, ordenados por{' '}
          {columns.find(c => c.key === sort.key)?.label.toLowerCase() ?? 'local'}
          {baseline ? `, comparados com a linha de base “${baseline.name}”` : ', sem linha de base para comparar'}
        </caption>
        <thead>
          <tr>
            {onMark && (
              <th scope="col" className="w-8">
                <input
                  type="checkbox"
                  aria-label={markedCount === rows.length ? 'Desmarcar todos os blocos à vista' : 'Marcar todos os blocos à vista'}
                  checked={markedCount === rows.length}
                  ref={el => {
                    if (el) el.indeterminate = markedCount > 0 && markedCount < rows.length;
                  }}
                  onChange={() =>
                    onMark(
                      rows.map(r => r.activity.id),
                      markedCount < rows.length,
                    )
                  }
                />
              </th>
            )}
            {columns.map(column => {
              const active = sort.key === column.key;
              const Icon = active ? (sort.direction === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className={column.numeric ? 'text-right' : ''}
                  title={
                    column.baseline
                      ? baseline
                        ? `Linha de base “${baseline.name}”`
                        : 'Nenhuma linha de base para comparar: escolha uma no seletor ou salve uma em “Linhas de base”'
                      : undefined
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleSort(column.key)}
                    className={`inline-flex items-center gap-1 whitespace-nowrap uppercase tracking-wider hover:text-brand-900 ${active ? 'text-brand-900' : ''}`}
                  >
                    {column.label}
                    <Icon size={12} aria-hidden="true" className={active ? '' : 'text-brand-300'} />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => {
            const a = row.activity;
            const selected = a.id === selectedId;
            const situation = SITUATION[row.situation];
            return (
              <tr
                key={a.id}
                onClick={() => select(a.id)}
                onContextMenu={onContextMenu ? e => onContextMenu(e, a.id) : undefined}
                data-selected={selected || undefined}
                className={`cursor-pointer ${selected ? 'bg-primary-soft hover:bg-primary-soft' : ''}`}
              >
                {onMark && (
                  <td className="w-8" onClick={e => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Marcar ${row.service.name} · ${row.local.name}`}
                      checked={!!marked?.has(a.id)}
                      onChange={e => onMark([a.id], e.target.checked)}
                    />
                  </td>
                )}
                <th scope="row" className="whitespace-nowrap">
                  {row.local.name}
                </th>
                <td>
                  <button
                    type="button"
                    onClick={e => selectFromButton(e, a.id)}
                    aria-pressed={selected}
                    className="inline-flex items-center gap-2 text-left font-semibold text-slate-800 hover:text-primary-ink"
                  >
                    {row.milestone ? (
                      <svg width={12} height={12} aria-hidden="true" className="shrink-0">
                        <path d="M6 0.5L11.5 6L6 11.5L0.5 6Z" fill={row.overdue ? DEVIATION_COLORS.late : row.service.color} />
                      </svg>
                    ) : (
                      <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: row.service.color }} aria-hidden="true" />
                    )}
                    {row.service.name}
                  </button>
                </td>
                <td className="whitespace-nowrap tabular-nums">{formatDate(a.start)}</td>
                <td className="whitespace-nowrap tabular-nums">{formatDate(row.finish)}</td>
                <td className="text-right tabular-nums">
                  {row.milestone ? <span className="text-xs text-slate-500">marco</span> : a.durationDays}
                </td>
                {withDeadline && (
                  <td className="whitespace-nowrap tabular-nums">
                    {a.deadline ? (
                      <>
                        {formatDate(a.deadline)}
                        {row.overdue > 0 && (
                          <b className="ml-1.5 text-xs" style={{ color: DEVIATION_COLORS.late }}>
                            +{row.overdue} d.u.
                          </b>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                )}
                {(() => {
                  if (!baseline)
                    return (
                      <>
                        <td className="text-slate-400">—</td>
                        <td className="text-slate-400">—</td>
                        <td className="text-right text-slate-400">—</td>
                      </>
                    );
                  const deviation = compared(row);
                  if (!deviation)
                    return (
                      <td colSpan={3} className="whitespace-nowrap text-xs text-slate-500">
                        não estava na linha de base
                      </td>
                    );
                  const days = deviation.finishDays;
                  return (
                    <>
                      <td className="whitespace-nowrap tabular-nums text-slate-500">{formatDate(deviation.baselineStart)}</td>
                      <td className="whitespace-nowrap tabular-nums text-slate-500">{formatDate(deviation.baselineFinish)}</td>
                      <td
                        className="whitespace-nowrap text-right font-semibold tabular-nums"
                        style={days ? { color: days > 0 ? DEVIATION_COLORS.late : DEVIATION_COLORS.ahead } : undefined}
                        title={
                          deviation.startDays !== days
                            ? `Início: ${signedWorkdays(deviation.startDays)} · término: ${signedWorkdays(days)}`
                            : undefined
                        }
                      >
                        {days ? `${days > 0 ? '+' : '−'}${Math.abs(days)} ${days > 0 ? '(atrasado)' : '(adiantado)'}` : 'no prazo'}
                      </td>
                    </>
                  );
                })()}
                <td className="text-right tabular-nums">{row.milestone ? <span className="text-slate-400">—</span> : `${row.planned}%`}</td>
                <td className={`text-right tabular-nums ${row.situation === 'late' ? 'font-semibold text-danger' : ''}`}>
                  {row.milestone ? (row.measured >= 100 ? 'cumprido' : '—') : percentText(row.measured)}
                </td>
                <td>
                  <span className={`status ${situation.className}`}>
                    {(row.milestone && MILESTONE_SITUATION[row.situation]) || situation.label}
                  </span>
                </td>
                <td className="whitespace-nowrap tabular-nums">{a.actualStart ? formatDate(a.actualStart) : '—'}</td>
                <td className="whitespace-nowrap tabular-nums">{a.actualFinish ? formatDate(a.actualFinish) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
