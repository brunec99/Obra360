'use client';
import { encodeGrid, decodeGrid, pasteTargets, type GridRange } from './clipboard';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import { PRINT_LOGOS, PrintSchedule, type PrintRow } from './print-schedule';
import { monthName, printFileName } from './print-layout';
import {
  ArrowDown,
  ArrowUp,
  BookUser,
  CalendarArrowDown,
  CalendarClock,
  CalendarCog,
  CalendarDays,
  CalendarPlus,
  ChartGantt,
  ClipboardList,
  ClipboardPaste,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Columns2,
  Columns3,
  Copy,
  Download,
  Flag,
  GalleryHorizontalEnd,
  GripVertical,
  IndentDecrease,
  IndentIncrease,
  Info,
  Link2,
  Link2Off,
  ListPlus,
  LocateFixed,
  Lock,
  LockOpen,
  Maximize2,
  Minimize2,
  Minus,
  PanelLeft,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  SquareChartGantt,
  StickyNote,
  Table2,
  TableProperties,
  Trash2,
  TriangleAlert,
  Undo2,
  Unlink2,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import {
  CONSTRAINT_TYPES,
  setTaskTeamIds,
  taskTeamIds,
  type ConstraintType,
  type MediumTermPlan,
  type PlanTask,
  type PlanDependency,
  type PlanningData,
  type User,
} from '@/domain/entities';
import {
  CONSTRAINT_ABBREVIATIONS,
  CONSTRAINT_LABELS,
  DEFAULT_CALENDAR,
  analyzeSchedule,
  businessDuration,
  constraintFlexibility,
  constraintNeedsDate,
  constraintOf,
  countedDays,
  endFor,
  formatDuration,
  parseDuration,
  planSnapshot,
  planWindow,
  scheduleTasks,
  temporalTarget,
  withActualEnd,
  withProjectStart,
  withActualStart,
  withProgress,
  type ScheduleAnalysis,
  type TaskDuration,
  type TaskSchedule,
  type WorkCalendar,
} from '@/domain/plan-schedule';
import { buildMspdi } from '@/domain/mspdi';
import { isMonthlyPlan, latestPlan, newestPlanFirst } from '@/domain/legalization';
import { decideRecovery, draftKey, formatSavedAt, hashText, serializeDraft } from './draft-storage';
import { parseLinks, formatLink, rollUpPlan } from '@/domain/rules';
import { leavesOfSelection } from '@/domain/plan-to-week';
import { validateDate } from '@/domain/validation';
import { useDeveloper, useModules, usePlanning } from '@/modules/planejamento/planning-provider';
import { hasSectionAccess } from '@/application/module-access';
import { CreatePendingDialog, type PendingSource } from '@/modules/pendencias/create-pending-dialog';
import { CommandForm, TextField, value } from '@/modules/planejamento/forms';
import { useHistory } from '@/modules/planejamento/history';
import { useConfirm } from '@/modules/layout/confirm';
import { claudiaMenuItem, useContextMenu, useScreenPrint, type ContextMenuSpec } from '@/modules/layout/context-menu';
import { useToast } from '@/modules/layout/toast';
import { HelpNote } from '@/modules/layout/help-note';
import { formatDate } from '@/shared/format';
import { openNativePicker } from '@/shared/native-picker';
import {
  GANTT_DAY_PX,
  GanttChart,
  addUtcDays,
  dateX,
  ganttRange,
  milestoneX,
  type GanttLink,
  type GanttRow,
  type GanttZoom,
} from './gantt-chart';
import { TimelineBand, type TimelineBandProps, type TimelineItem } from './timeline-band';
import { TeamPlanner } from './team-planner';
import { ResourceUsageView } from './resource-usage-view';
import { ResourceSheetView } from './resource-sheet-view';
import { NewPlanDrawer } from './new-plan-drawer';
import { DatePopover } from './date-picker';
import { PredecessorPopover, type PredecessorPopoverHandle } from './predecessor-popover';
import type { LinkOption } from './predecessor-list';
import { NonWorkingDaysDialog } from './non-working-days-dialog';
import { ProjectInfoDialog } from './project-info-dialog';
import { offDaysSummary } from './non-working-days';
import { CarryToWeekDialog } from './carry-to-week-dialog';
import {
  foldedForLevel,
  isWeekRange,
  maxOutlineDepth,
  shownLevel,
  stepWeek,
  weekRange,
  type DateRange,
  type OutlineRow,
} from './plan-view';
import { TaskInfoDialog, type TaskInfoChange, type TaskInfoTab, type TaskInfoValues } from './task-info-dialog';
import { useWorkLocals, type CommitmentLocal } from '@/modules/curto-prazo/use-work-locals';
import { taskMenuLines, taskMenuTitle, type TaskMenuAction } from './task-menu';
import { LOCALS_HINT, NO_LOCAL_FILTER, localFilterLabel, localFromText, matchesLocalFilter, taskLocals } from '@/domain/plan-local';

/* Cronograma do mês no layout do MS Project: tabela à esquerda, Gantt de controle à direita,
 * as duas com a mesma linha e a mesma rolagem vertical. As datas são agendadas automaticamente pela
 * rede (scheduleTasks) a cada edição do rascunho, e o servidor refaz o cálculo ao gravar.
 *
 * Como no Project, o "Modo de exibição" troca a visão principal (Gantt de controle, Planejador de
 * Equipe, Uso dos Recursos e Planilha de Recursos), com o nome dela em pé na borda esquerda; a
 * Linha do Tempo fica por cima de qualquer visão, e a barra de status embaixo tem os atalhos das
 * visões e o controle de zoom. Toda alteração feita nas visões, no Gantt (arrastar, esticar, ligar
 * barras) ou no diálogo "Informações da tarefa" passa pela mesma edição de célula da grade: mesmas
 * validações, mesmo rascunho, mesmo desfazer. */

type Draft = { tasks: PlanTask[]; links: PlanDependency[]; calendar: WorkCalendar };

/** O rascunho como a peça de fora o vê: já agendado e analisado pelo motor, a cada edição. */
export interface SheetState {
  tasks: PlanTask[];
  links: PlanDependency[];
  calendar: WorkCalendar;
  analysis: ScheduleAnalysis;
  dirty: boolean;
}
/** O que uma peça de fora pode fazer no cronograma (o "Trazer da Linha de Balanço", o resumo do topo). */
export interface SheetApi extends SheetState {
  /** Pode trocar as tarefas agora: não é só leitura, não está salvando nem editando uma célula. */
  canEdit: boolean;
  /** Troca as tarefas do rascunho num passo só do desfazer: reagenda, libera a edição e marca o rascunho. */
  replaceTasks: (tasks: PlanTask[]) => void;
  /** Seleciona a tarefa e rola até ela (abre o resumo recolhido que a esconde). */
  selectTask: (id: string) => void;
}
/** Gantt de legalização da aba 1 (04/11/2026): o mesmo cronograma, com outro cabeçalho, outra janela e
 * peças da aba 1 por cima. Sem `variant`, é o cronograma do mês do médio prazo, como sempre. */
export interface SheetVariant {
  /** No lugar de "Cronograma do mês". */
  title: string;
  /** A linha de baixo do título, no lugar de "Horizonte de três meses…". */
  subtitle: ReactNode;
  /** A janela sombreada no Gantt e usada no aviso e no filtro de fora da janela. */
  window: { start: string; end: string };
  /** Como a janela é chamada no aviso, no filtro e no indicador: "janela de 12 meses". */
  windowLabel: string;
  /** No lugar do seletor de mês; como função, enxerga o rascunho (para travar o que grava direto no banco). */
  headerExtra?: ReactNode | ((api: SheetApi) => ReactNode);
  /** No lugar de "Novo cronograma do mês", no rodapé. */
  footerExtra?: ReactNode;
  /** Zoom e colunas que aparecem antes de a pessoa guardar as preferências dela. */
  defaultZoom?: GanttZoom;
  defaultShown?: string[];
  /** Por cima da área de trabalho (o resumo do topo), recalculado a cada edição do rascunho. */
  summary?: (api: SheetApi) => ReactNode;
  /** Na barra de ferramentas, depois do grupo de edição. */
  tools?: (api: SheetApi) => ReactNode;
}
/** As visões do "Modo de exibição" do Project que o cronograma oferece. A primeira é o "Gantt de controle"
 * do Project em português (Tracking Gantt: barra da linha de base, % concluída, início e término reais);
 * até 23/11/2026 a tela a chamava de "Gráfico de Gantt" e quem vinha do Project não a encontrava. O Gantt
 * de legalização usa o mesmo nome: lá a visão também é a de controle, dentro da tela "Gantt de legalização". */
type View = 'gantt' | 'team' | 'usage' | 'resources';
const VIEWS: { id: View; label: string; Icon: typeof Check }[] = [
  { id: 'gantt', label: 'Gantt de controle', Icon: SquareChartGantt },
  { id: 'team', label: 'Planejador de Equipe', Icon: UsersRound },
  { id: 'usage', label: 'Uso dos Recursos', Icon: TableProperties },
  { id: 'resources', label: 'Planilha de Recursos', Icon: BookUser },
];
/** Altura mínima da visão (tabela e Gantt, Planejador…) quando a janela é baixa demais para tudo. */
const MIN_VIEW = 200;
/** O ancestral que rola na vertical (o miolo do layout do app); sem nenhum, a própria janela. */
function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let el = node.parentElement; el && el !== document.body; el = el.parentElement)
    if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) return el;
  return null;
}
/** Do zoom mais aberto ao mais fechado, na ordem do controle deslizante do Project (− à esquerda). */
const ZOOMS: GanttZoom[] = ['mes', 'semana', 'dia'];
const ZOOM_LABELS: Record<GanttZoom, string> = { mes: 'Meses', semana: 'Semanas', dia: 'Dias' };
/** "Adicionar à Linha do Tempo" grava `timeline: true`; tirar apaga o campo, para a tarefa voltar a
 * ser igual à gravada quando a pessoa desfaz pela mesma ação. */
const withTimeline = (t: PlanTask, on: boolean): PlanTask => {
  const { timeline: _timeline, ...rest } = t;
  return on ? { ...rest, timeline: true } : rest;
};
/** Duração em dias corridos: unidade corrida, ou tarefa sem duração gravada, que o motor mede em
 * corridos. É o que o Gantt usa para encaixar o arrasto e contar a dica. */
const elapsedOf = (t: Pick<PlanTask, 'duration'>) => (t.duration ? !businessDuration(t.duration) : true);
/** Interrupção da tarefa dividida, como o Gantt a desenha: parou em `stop` e retoma em `resume`,
 * os dois dentro da barra; fora disso, a tarefa não está dividida. */
function splitOf(t: Pick<PlanTask, 'plannedStart' | 'plannedEnd'>, s?: Pick<TaskSchedule, 'stop' | 'resume'>) {
  const { stop, resume } = s ?? {};
  return stop && resume && stop >= t.plannedStart && resume > stop && resume <= t.plannedEnd ? { stop, resume } : undefined;
}
type Col =
  | 'id'
  | 'ind'
  | 'progress'
  | 'name'
  | 'local'
  | 'duration'
  | 'actualStart'
  | 'actualEnd'
  | 'start'
  | 'end'
  | 'lateStart'
  | 'lateFinish'
  | 'totalSlack'
  | 'freeSlack'
  | 'critical'
  | 'baseStart'
  | 'baseEnd'
  | 'links'
  | 'team'
  | 'constraintType'
  | 'constraintDate'
  | 'deadline'
  | 'notes'
  | 'elapsed'
  | 'target'
  | 'gap'
  | 'variance';
type Presentation = 'split' | 'table' | 'chart';
/** Largura da divisória entre a tabela e o Gantt (`w-1.5`). */
const SPLIT_SEPARATOR = 6;
/** Opção do seletor da coluna "Nomes dos recursos" que leva às Informações da tarefa. */
const MORE_TEAMS = '__mais__';
/** Opção do filtro de recurso que deixa só as tarefas sem nenhuma equipe (30/11/2026). */
const NO_TEAM = '__sem__';
/** Espera depois da última alteração antes de gravar, e o motivo que vai ao histórico da tarefa. */
const AUTOSAVE_MS = 1200;
const AUTOSAVE_REASON = 'Salvamento automático';
const columns: { key: Col; label: string; width: number; editable?: boolean; right?: boolean }[] = [
  { key: 'id', label: 'Id', width: 40, right: true },
  { key: 'ind', label: 'Indicadores', width: 58 },
  { key: 'progress', label: '% concluída', width: 78, editable: true, right: true },
  { key: 'name', label: 'Nome da tarefa', width: 300, editable: true },
  // 11/12/2026 (proposta do Daniel): o local da tarefa, da lista "Locais da obra". Não existe no Gantt de legalização.
  { key: 'local', label: 'Local', width: 130, editable: true },
  { key: 'duration', label: 'Duração', width: 112, editable: true },
  { key: 'actualStart', label: 'Início real', width: 104, editable: true },
  { key: 'actualEnd', label: 'Término real', width: 104, editable: true },
  { key: 'start', label: 'Início', width: 104, editable: true },
  { key: 'end', label: 'Término', width: 104, editable: true },
  { key: 'lateStart', label: 'Início tardio', width: 104 },
  { key: 'lateFinish', label: 'Término tardio', width: 104 },
  { key: 'totalSlack', label: 'Folga total', width: 84, right: true },
  { key: 'freeSlack', label: 'Folga livre', width: 84, right: true },
  { key: 'critical', label: 'Crítica', width: 64 },
  { key: 'baseStart', label: 'Início da linha de base', width: 104 },
  { key: 'baseEnd', label: 'Término da linha de base', width: 104 },
  { key: 'links', label: 'Predecessoras', width: 120, editable: true },
  { key: 'team', label: 'Nomes dos recursos', width: 170, editable: true },
  { key: 'constraintType', label: 'Tipo de restrição', width: 150, editable: true },
  { key: 'constraintDate', label: 'Data da restrição', width: 104, editable: true },
  { key: 'deadline', label: 'Prazo final', width: 104, editable: true },
  { key: 'notes', label: 'Anotações', width: 220, editable: true },
  { key: 'elapsed', label: 'Decorrido / total', width: 110 },
  { key: 'target', label: '% alvo', width: 70, right: true },
  { key: 'gap', label: 'Desvio (pp)', width: 84, right: true },
  { key: 'variance', label: 'Variação (dias)', width: 90, right: true },
];
// As colunas do motor (tardias, folgas, crítica) e as de restrição ficam ocultas por padrão: a tabela
// padrão é a do Gantt de controle (Tracking Gantt) do Project; o seletor "Colunas" mostra as demais.
const DEFAULT_HIDDEN: Col[] = [
  'lateStart',
  'lateFinish',
  'totalSlack',
  'freeSlack',
  'critical',
  'constraintType',
  'constraintDate',
  'deadline',
  'notes',
  'elapsed',
  'target',
  'gap',
  'variance',
];
const LEAF_ONLY: Col[] = [
  'duration',
  'start',
  'end',
  'progress',
  'actualStart',
  'actualEnd',
  'constraintType',
  'constraintDate',
  'deadline',
];
/** Colunas editadas num `<select>`, não num `<input>`: a tecla digitada não vira semente. */
const SELECT_COLS: Col[] = ['team', 'constraintType', 'local'];
const DATE_COLS: Col[] = ['actualStart', 'actualEnd', 'constraintDate', 'deadline'];
/** Colunas de data que abrem o calendário (16/11/2026): o ícone na célula, o duplo clique, F2 ou Enter
 * abrem o editor já com o calendário; quem começa digitando não vê o calendário (Alt+↓ abre). */
const CALENDAR_COLS: Col[] = ['actualStart', 'actualEnd', 'start', 'end', 'constraintDate', 'deadline'];
type Column = (typeof columns)[number];
const COLUMN = Object.fromEntries(columns.map(c => [c.key, c])) as Record<Col, Column>;
/** Ordem padrão das colunas. Id e Indicadores ficam presas no começo, como a coluna de identificação
 * do Project; as demais, inclusive o nome, vão para onde a pessoa arrastar o cabeçalho. */
const DEFAULT_ORDER: Col[] = columns.map(c => c.key);
export const FIXED_COLS: Col[] = ['id', 'ind'];
/** Colunas criadas depois que as pessoas já tinham a ordem guardada, com a coluna ao lado da qual entram nessa
 * ordem. Sem isso, a coluna nova iria para o fim da tabela, longe da vista: a Local (11/12/2026) entra logo
 * depois do "Nome da tarefa", onde quer que a pessoa o tenha posto. */
const NEW_COLS_AFTER: Partial<Record<Col, Col>> = { local: 'name' };
/** Ordem lida das preferências: chaves desconhecidas caem, repetidas valem uma vez, as presas voltam
 * ao começo, as colunas novas entram ao lado da delas (`NEW_COLS_AFTER`) e as demais que faltam entram
 * no fim, na ordem padrão. */
export function normalizeOrder(raw: unknown): Col[] {
  const seen = new Set<Col>(FIXED_COLS);
  const kept: Col[] = [];
  for (const k of Array.isArray(raw) ? raw : [])
    if (typeof k === 'string' && k in COLUMN && !seen.has(k as Col)) {
      seen.add(k as Col);
      kept.push(k as Col);
    }
  for (const [key, after] of Object.entries(NEW_COLS_AFTER) as [Col, Col][]) {
    const at = kept.indexOf(after);
    if (seen.has(key) || at < 0) continue;
    seen.add(key);
    kept.splice(at + 1, 0, key);
  }
  return [...FIXED_COLS, ...kept, ...DEFAULT_ORDER.filter(k => !seen.has(k))];
}
/** Move `key` para antes de `target` (ou depois, com `after`). Coluna presa não se move; soltar sobre
 * uma presa põe a coluna arrastada logo depois delas. Sem mudança, devolve o mesmo array. */
export function moveColumn(order: Col[], key: Col, target: Col, after: boolean): Col[] {
  if (key === target || FIXED_COLS.includes(key) || !order.includes(key) || !order.includes(target)) return order;
  const rest = order.filter(k => k !== key);
  const at = FIXED_COLS.includes(target) ? rest.filter(k => FIXED_COLS.includes(k)).length : rest.indexOf(target) + (after ? 1 : 0);
  const next = [...rest.slice(0, at), key, ...rest.slice(at)];
  return next.every((k, i) => k === order[i]) ? order : next;
}
/** Um resumo não carrega data real, restrição (nova ou antiga) nem prazo final; os vínculos ficam
 * (16/11/2026), menos os que a estrutura nova recusa (`linksForStructure`). */
function asSummary(t: PlanTask): PlanTask {
  const summary = { ...t };
  for (const k of ['actualStart', 'actualEnd', 'deadline', 'anchorStart', 'constraintType', 'constraintDate'] as const) delete summary[k];
  return summary;
}
/** Os vínculos que a estrutura aceita, como no Project: some o que liga um resumo às próprias
 * subtarefas (seria ciclo) e o que chega ao término de um resumo (TT e IT). O resto fica, inclusive
 * os vínculos de quem acabou de virar resumo (16/11/2026). */
export function linksForStructure(tasks: PlanTask[], links: PlanDependency[]): PlanDependency[] {
  const ancestors = new Map<string, string[]>();
  const stack: PlanTask[] = [];
  for (const t of tasks) {
    while (stack.length && stack.at(-1)!.level >= t.level) stack.pop();
    ancestors.set(
      t.id,
      stack.map(s => s.id),
    );
    stack.push(t);
  }
  const summary = new Set(tasks.filter((t, i) => tasks[i + 1]?.level > t.level).map(t => t.id));
  return links.filter(
    l =>
      !ancestors.get(l.successorId)?.includes(l.predecessorId) &&
      !ancestors.get(l.predecessorId)?.includes(l.successorId) &&
      !(summary.has(l.successorId) && l.type[1] === 'T'),
  );
}
/** Recua (`delta` 1) ou diminui o recuo (`-1`) do bloco que começa na linha `from` e vai até o fim da
 * subárvore da linha `to` (índices em `tasks`): as subtarefas, visíveis ou recolhidas, acompanham e a
 * estrutura relativa se mantém. Recuar exige que a primeira linha possa virar subitem da de cima;
 * diminuir o recuo, que nenhuma linha do bloco esteja no nível 0. Quem vira resumo (a linha de cima,
 * ao recuar; a última do bloco, ao diminuir o recuo com uma irmã logo abaixo) perde datas reais,
 * restrição e prazo, como na linha única; dos vínculos, saem só os que a estrutura nova recusa
 * (`dropped` conta quantos). Não reagenda: quem chama faz isso. Com erro, devolve a frase e as
 * entradas intactas. */
export function shiftLevels(
  tasks: PlanTask[],
  from: number,
  to: number,
  delta: 1 | -1,
  links: PlanDependency[] = [],
): { tasks: PlanTask[]; links: PlanDependency[]; error?: string; dropped?: number } {
  if (from < 0 || to < from || to >= tasks.length) return { tasks, links, error: 'Selecione as linhas para recuar.' };
  let end = to + 1;
  while (end < tasks.length && tasks[end].level > tasks[to].level) end++;
  if (delta === 1 && (from === 0 || tasks[from].level > tasks[from - 1].level))
    return { tasks, links, error: 'A primeira linha selecionada não pode recuar.' };
  if (delta === -1 && tasks.slice(from, end).some(t => t.level === 0)) return { tasks, links, error: 'Há linha no nível 0 na seleção.' };
  const next = tasks.map((t, i) => (i >= from && i < end ? { ...t, level: t.level + delta } : t));
  const promoted = delta === 1 ? (next[from].level > next[from - 1].level ? from - 1 : -1) : next[end]?.level > next[to].level ? to : -1;
  if (promoted >= 0) next[promoted] = asSummary(next[promoted]);
  const kept = linksForStructure(next, links);
  return { tasks: next, links: kept, ...(kept.length < links.length ? { dropped: links.length - kept.length } : {}) };
}
/** Exclui as tarefas `ids`, cada uma com as subtarefas dela (visíveis ou recolhidas), e os vínculos
 * que tocam qualquer tarefa excluída; renumera a ordem. Tirar subárvores inteiras não deixa nível
 * pulado. `roots` são as escolhidas que não estão dentro de outra escolhida (o que a pergunta lista);
 * `removed`, tudo o que sai. Não reagenda: quem chama faz isso. */
export function removeTasks(
  tasks: PlanTask[],
  links: PlanDependency[],
  ids: Iterable<string>,
): { tasks: PlanTask[]; links: PlanDependency[]; roots: PlanTask[]; removed: PlanTask[] } {
  const chosen = new Set(ids);
  const out = new Set<string>();
  const roots: PlanTask[] = [];
  tasks.forEach((t, i) => {
    if (!chosen.has(t.id) || out.has(t.id)) return;
    roots.push(t);
    out.add(t.id);
    for (let j = i + 1; j < tasks.length && tasks[j].level > t.level; j++) out.add(tasks[j].id);
  });
  return {
    tasks: tasks.filter(t => !out.has(t.id)).map((t, i) => ({ ...t, order: i + 1 })),
    links: links.filter(l => !out.has(l.predecessorId) && !out.has(l.successorId)),
    roots,
    removed: tasks.filter(t => out.has(t.id)),
  };
}
/** Fim (exclusivo) do bloco das linhas `from` a `to` de `tasks`, com as subtarefas de todas elas. */
export function blockEnd(tasks: Pick<PlanTask, 'level'>[], from: number, to: number): number {
  let end = to + 1;
  for (let i = from; i < end; i++) {
    let sub = i + 1;
    while (sub < tasks.length && tasks[sub].level > tasks[i].level) sub++;
    end = Math.max(end, sub);
  }
  return end;
}
/** Destino do Alt+Shift+↑/↓ (02/12/2026): uma posição para cima ou para baixo entre as linhas visíveis
 * (`rows`, sem filtro), para as linhas `r0` a `r1`. Entre irmãs, troca de lugar; na ponta de um grupo,
 * sai dele um nível (para cima do resumo, subindo; para logo depois dele, descendo); ao encontrar um
 * grupo vizinho, entra nele um nível (no fim do grupo de cima, subindo; no começo do grupo aberto de
 * baixo, descendo). Sem destino (primeira linha, última no nível 0), devolve `undefined`. */
export function stepTarget(
  rows: Pick<PlanTask, 'id' | 'level'>[],
  r0: number,
  r1: number,
  delta: -1 | 1,
  folded: string[] = [],
): { id: string; edge: 'before' | 'after'; intoSummary: boolean } | undefined {
  const level = rows[r0]?.level;
  if (level === undefined) return;
  if (delta < 0) {
    const prev = rows[r0 - 1];
    if (!prev) return;
    if (prev.level <= level) return { id: prev.id, edge: 'before', intoSummary: false };
    for (let j = r0 - 1; j >= 0; j--) if (rows[j].level === level + 1) return { id: rows[j].id, edge: 'after', intoSummary: false };
    return;
  }
  let k = r1 + 1;
  while (k < rows.length && rows[k].level > level) k++;
  if (rows[k]?.level === level) return { id: rows[k].id, edge: 'after', intoSummary: !folded.includes(rows[k].id) };
  for (let j = r0 - 1; j >= 0; j--) if (rows[j].level < level) return { id: rows[j].id, edge: 'after', intoSummary: false };
  return;
}
/** Arrastar linhas (02/12/2026, pedido do Daniel no Blentt: "as linhas não podem ser arrastadas, dessa
 * forma não consigo organizar o gráfico e a tabela de forma cronológica"). Leva o bloco que começa na
 * linha `from` e vai até a linha `to` (índices em `tasks`), com as subtarefas de todas elas, visíveis
 * ou recolhidas, para logo acima (`before`) ou logo abaixo (`after`) da linha `target`. O bloco entra
 * no nível da linha de destino, como irmão dela, e a estrutura relativa dele se mantém; abaixo de um
 * resumo aberto (`intoSummary`), vira a primeira subtarefa dele, e abaixo de um recolhido, vai depois
 * das subtarefas dele. Assim nenhuma linha vira resumo sem querer; o resumo que perde a última
 * subtarefa volta a ser tarefa, como na exclusão. Os vínculos seguem as tarefas, não a posição (o Id
 * das predecessoras se renumera sozinho); saem só os que a estrutura nova recusa (`dropped`). Não
 * reagenda. Soltar no próprio bloco ou no mesmo lugar devolve `moved` falso e as entradas intactas. */
export function moveTasks(
  tasks: PlanTask[],
  from: number,
  to: number,
  target: number,
  edge: 'before' | 'after',
  links: PlanDependency[] = [],
  intoSummary = true,
): { tasks: PlanTask[]; links: PlanDependency[]; moved: boolean; error?: string; dropped?: number } {
  const same = { tasks, links, moved: false };
  if (from < 0 || to < from || to >= tasks.length || target < 0 || target >= tasks.length)
    return { ...same, error: 'Selecione as linhas para mover.' };
  const end = blockEnd(tasks, from, to);
  if (target >= from && target < end) return same;
  const block = tasks.slice(from, end);
  if (block.some(t => t.level < block[0].level))
    return {
      ...same,
      error: 'Para mover várias linhas juntas, comece a seleção pela de nível mais alto (a seleção não pode sair do resumo).',
    };
  const anchor = tasks[target];
  const inside = edge === 'after' && intoSummary && tasks[target + 1]?.level > anchor.level;
  const level = inside ? anchor.level + 1 : anchor.level;
  // Posição em `tasks`, ainda com o bloco, onde ele entra; nunca cai dentro do próprio bloco.
  const at = edge === 'before' ? target : inside ? target + 1 : blockEnd(tasks, target, target);
  const restAt = at > from ? at - block.length : at;
  const delta = level - block[0].level;
  const rest = [...tasks.slice(0, from), ...tasks.slice(end)];
  const next = [...rest.slice(0, restAt), ...block.map(t => (delta ? { ...t, level: t.level + delta } : t)), ...rest.slice(restAt)].map(
    (t, i) => (t.order === i + 1 ? t : { ...t, order: i + 1 }),
  );
  if (next.every((t, i) => t.id === tasks[i].id && t.level === tasks[i].level)) return same;
  const kept = linksForStructure(next, links);
  return { tasks: next, links: kept, moved: true, ...(kept.length < links.length ? { dropped: links.length - kept.length } : {}) };
}
/** "Classificar por Data de início" do Project com "Manter a estrutura de tópicos" (02/12/2026): em cada
 * grupo, as linhas irmãs, cada uma com as subtarefas dela, ficam em ordem de início, depois de término;
 * empate mantém a ordem atual. Os níveis não mudam, então nenhum vínculo cai. `startOf` e `endOf` dão as
 * datas que a tabela mostra (a do resumo é a calculada das subtarefas). */
export function sortByStart(tasks: PlanTask[], startOf: (t: PlanTask) => string, endOf: (t: PlanTask) => string): PlanTask[] {
  type Node = { task: PlanTask; index: number; children: Node[] };
  const roots: Node[] = [];
  const stack: Node[] = [];
  tasks.forEach((task, index) => {
    const node: Node = { task, index, children: [] };
    while (stack.length && stack.at(-1)!.task.level >= task.level) stack.pop();
    (stack.length ? stack.at(-1)!.children : roots).push(node);
    stack.push(node);
  });
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const out: PlanTask[] = [];
  const walk = (nodes: Node[]) =>
    [...nodes]
      .sort((a, b) => compare(startOf(a.task), startOf(b.task)) || compare(endOf(a.task), endOf(b.task)) || a.index - b.index)
      .forEach(node => {
        out.push(node.task);
        walk(node.children);
      });
  walk(roots);
  return out.map((t, i) => (t.order === i + 1 ? t : { ...t, order: i + 1 }));
}
/** Linhas visíveis sem filtro: ficam de fora os descendentes de resumo recolhido. */
function unfoldedRows(tasks: PlanTask[], folded: string[]): PlanTask[] {
  const parents: PlanTask[] = [];
  return tasks.filter(t => {
    while (parents.length && parents.at(-1)!.level >= t.level) parents.pop();
    const shown = !parents.some(p => folded.includes(p.id));
    parents.push(t);
    return shown;
  });
}
const PLAN_ROW = '__plano__';
/** Tipo do arrasto de linha: só o que sai da coluna Id da grade vira mover; texto arrastado não. */
const ROW_DRAG = 'application/x-obra360-tarefa';
/** Lado da linha em que o arrasto vai soltar: metade de cima, acima dela; metade de baixo, abaixo. */
const dropEdge = (e: React.DragEvent<HTMLElement>): 'before' | 'after' => {
  const box = e.currentTarget.getBoundingClientRect();
  return e.clientY < box.top + box.height / 2 ? 'before' : 'after';
};
const fieldLabels: Record<string, string> = {
  name: 'Nome',
  plannedStart: 'Início',
  plannedEnd: 'Término',
  duration: 'Duração',
  anchorStart: 'Não iniciar antes de (antigo)',
  constraintType: 'Tipo de restrição',
  constraintDate: 'Data da restrição',
  deadline: 'Prazo final',
  actualStart: 'Início real',
  actualEnd: 'Término real',
  teamId: 'Recurso',
  extraTeamIds: 'Recursos adicionais',
  localId: 'Local',
  progress: '% concluída',
  notes: 'Anotações',
  timeline: 'Linha do tempo',
  level: 'Nível',
  order: 'Ordem',
  predecessors: 'Predecessoras',
};
/** Ao abrir as Informações pelo duplo clique numa célula, a aba que trata daquela coluna. */
const INFO_TAB: Partial<Record<Col, TaskInfoTab>> = {
  links: 'predecessoras',
  team: 'recursos',
  local: 'geral',
  constraintType: 'avancado',
  constraintDate: 'avancado',
  deadline: 'avancado',
  notes: 'anotacoes',
};
/** Menu do botão direito da tarefa (22/12/2026, modelo "Menu do botão direito"): o mesmo ícone do botão da barra
 * de ferramentas que faz aquilo. A Claudia traz o dela (`claudiaMenuItem`). */
const TASK_MENU_ICONS: Record<TaskMenuAction, LucideIcon | undefined> = {
  info: Info,
  copy: Copy,
  paste: ClipboardPaste,
  insert: ListPlus,
  indent: IndentIncrease,
  outdent: IndentDecrease,
  up: ArrowUp,
  down: ArrowDown,
  link: Link2,
  unlink: Unlink2,
  pend: ClipboardList,
  carry: CalendarPlus,
  timeline: GalleryHorizontalEnd,
  scroll: LocateFixed,
  claudia: undefined,
  remove: Trash2,
  unlock: LockOpen,
};
const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
/** Filtro de status da barra de ferramentas; a impressão escreve o rótulo do filtro ativo no cabeçalho. */
const statusOptions = (legalization: boolean): [string, string][] => [
  ['all', 'Todas as tarefas'],
  ['zero', 'Não iniciadas'],
  ['ongoing', 'Em andamento'],
  ['done', 'Concluídas'],
  ['late', 'Atrasadas'],
  ['critical', 'Críticas'],
  ['conflict', 'Com vínculo desrespeitado'],
  ['deadline', 'Prazo final perdido'],
  ['window', legalization ? 'Fora da janela' : 'Fora do horizonte'],
  ['changed', 'Alteradas no rascunho'],
  ['notes', 'Com anotações'],
];
/** Data no formato que a equipe lê no Project: "Seg 24/08/26". */
const projectDate = (d?: string) =>
  d ? `${WEEKDAYS[new Date(d + 'T00:00:00Z').getUTCDay()]} ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : 'ND';
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const stamp = () => ({ createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
const blank = (s: string) => !s.trim() || /^nd$/i.test(s.trim());
/** Aceita o que se copia do Project ("Seg 24/08/26"), dd/mm/aa, dd/mm/aaaa e AAAA-MM-DD. */
function dateInput(raw: string) {
  const s = raw.trim().replace(/^[A-Za-zÀ-ú]{3}\.?\s+/, '');
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  const d = m ? `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s;
  validateDate(d);
  return d;
}
/** A data que o texto da célula representa, para o calendário marcar; texto vazio ou incompleto não marca nada. */
function typedDate(raw: string) {
  try {
    return blank(raw) ? undefined : dateInput(raw);
  } catch {
    return undefined;
  }
}
/** Tipo de restrição como se cola do Project: o nome em português ("Não iniciar antes de"), a sigla
 * (NIAD) ou o código interno (SNET), sem distinguir acento nem caixa. Vazio é "O mais breve possível". */
function constraintInput(raw: string): ConstraintType {
  const key = normalize(raw).replace(/\s+/g, ' ').trim();
  if (!key) return 'ASAP';
  const found = CONSTRAINT_TYPES.find(c => [c, CONSTRAINT_ABBREVIATIONS[c], CONSTRAINT_LABELS[c]].some(s => normalize(s) === key));
  if (!found) throw new Error('Tipo de restrição: use o nome do Project ou a sigla (NIAD, NIDD, NTAD, NTDD, DIE, DTE, OMBP, OMTP).');
  return found;
}
const startConstraint = (type: ConstraintType) => type === 'SNET' || type === 'SNLT' || type === 'MSO';
/** Folga como o Project escreve: "3 dias", "1 dia", "-2 dias". */
const SLACK_NUMBER = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
/** Folga fracionária (tarefa em horas, término no começo do dia) sai com vírgula e até duas casas:
 * "17,38 dias"; a inteira continua sem casas. */
const slackText = (n?: number) => (n === undefined ? '' : `${SLACK_NUMBER.format(n)} ${Math.abs(n) === 1 ? 'dia' : 'dias'}`);
const constraintText = (c: { type: ConstraintType; date?: string }) =>
  `${CONSTRAINT_LABELS[c.type]}${c.date && constraintNeedsDate(c.type) ? ` ${projectDate(c.date)}` : ''}`;
/** Alcançáveis a partir de `from` seguindo `step`, sem o próprio `from` (busca em largura). */
function reachable(from: string, step: (id: string) => string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [from];
  for (let i = 0; i < queue.length; i++)
    for (const next of step(queue[i]))
      if (next !== from && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
  return seen;
}
/** "Caminho da tarefa" do Project 2013, a partir de uma linha: predecessoras (subindo por todos os
 * vínculos de entrada), predecessoras determinantes (subindo só por quem de fato segura cada data),
 * sucessoras (descendo por todos os de saída) e sucessoras determinadas (descendo só por vínculos
 * em que a origem é determinante da sucessora). */
function taskPath(from: string, links: PlanDependency[], info: Map<string, TaskSchedule>) {
  const incoming = new Map<string, string[]>(),
    outgoing = new Map<string, string[]>();
  for (const l of links) {
    incoming.set(l.successorId, [...(incoming.get(l.successorId) ?? []), l.predecessorId]);
    outgoing.set(l.predecessorId, [...(outgoing.get(l.predecessorId) ?? []), l.successorId]);
  }
  return {
    predecessors: reachable(from, id => incoming.get(id) ?? []),
    driving: reachable(from, id => info.get(id)?.driverIds ?? []),
    successors: reachable(from, id => outgoing.get(id) ?? []),
    driven: reachable(from, id => (outgoing.get(id) ?? []).filter(s => info.get(s)?.driverIds.includes(id))),
  };
}
/** O plano como está gravado: as tarefas dele na ordem da grade, os vínculos que chegam a elas e uma cópia do
 * calendário. `data` traz as tarefas e os vínculos de todas as obras carregadas; até 22/12/2026 cada vínculo
 * procurava a sucessora nessa lista inteira, a cada recarga do planejamento. Agora consulta o conjunto de ids
 * das tarefas do plano: o mesmo resultado, na mesma ordem (tests/plan-snapshot-stable.test.ts, que por isso a
 * importa). */
export const stored = (data: PlanningData, plan: MediumTermPlan): Draft => {
  const tasks = data.planTasks.filter(t => t.planId === plan.id);
  const ids = new Set(tasks.map(t => t.id));
  return {
    tasks: tasks.sort((a, b) => a.order - b.order),
    links: data.planDependencies.filter(l => ids.has(l.successorId)),
    calendar: structuredClone(plan.calendar ?? DEFAULT_CALENDAR),
  };
};
/** Índice por chave em que vale o primeiro item de cada chave, como o `find` que ele substitui. */
function firstBy<T, K>(items: readonly T[], key: (item: T) => K | undefined): Map<K, T> {
  const map = new Map<K, T>();
  for (const item of items) {
    const k = key(item);
    if (k !== undefined && !map.has(k)) map.set(k, item);
  }
  return map;
}
/** Os vínculos de cada sucessora, na ordem da lista: o mesmo que filtrar a lista por sucessora, de uma vez só. */
function linksBySuccessor(links: readonly PlanDependency[]): Map<string, PlanDependency[]> {
  const map = new Map<string, PlanDependency[]>();
  for (const l of links) {
    const list = map.get(l.successorId);
    if (list) list.push(l);
    else map.set(l.successorId, [l]);
  }
  return map;
}
/** Lista de locais vazia, sempre a mesma: enquanto os locais carregam (e no Gantt de legalização, que não os
 * busca) `useWorkLocals` devolve um `[]` novo a cada render, o que refazia o local de todas as tarefas. */
const NO_LOCALS: CommitmentLocal[] = [];
/** A tabela e o Gantt rolam juntos na vertical. */
function sync(from: HTMLDivElement, to: HTMLDivElement | null) {
  if (to && Math.abs(to.scrollTop - from.scrollTop) > 1) to.scrollTop = from.scrollTop;
}
/** A célula em edição. `text` é o texto com que o editor abriu (ou o que a grade pôs nele: a data escolhida no
 * calendário, a opção da lista); o que a pessoa digita no campo fica em `TYPED` até a célula ser gravada.
 * `calendar`: o calendário das células de data está aberto; `list`: a lista suspensa da coluna Predecessoras. */
type CellEditor = { id: string; key: Col; text: string; seeded?: boolean; calendar?: boolean; list?: boolean };
/** O texto digitado no campo de cada editor aberto (22/12/2026). Antes ele morava no estado do cronograma, e
 * cada tecla redesenhava a grade inteira e o Gantt; agora mora no campo (`CellInput`) e aqui, por objeto de
 * editor, para a grade ler na hora de gravar (Enter, Tab, clique fora). A chave é o objeto: o `blur` atrasado
 * de um campo que já saiu da tela lê o texto do editor dele, nunca o do editor seguinte. */
const TYPED = new WeakMap<CellEditor, string>();
const typedText = (editor: CellEditor) => TYPED.get(editor) ?? editor.text;
/** O editor com o texto que está no campo agora: é o que se grava. */
const typed = (editor: CellEditor): CellEditor => ({ ...editor, text: typedText(editor) });
/** O plano como a regra atual o calcula. Plano gravado antes das datas reais tem % sem início real, e
 * datas que o "Não iniciar antes de" agora segura; os dois são acertados aqui e a tela avisa quantas
 * linhas mudaram, que vão ao banco no próximo salvamento automático. O `anchorStart` antigo vira
 * "Não iniciar antes de" em `constraintType`/`constraintDate` (o mapper já faz isso ao ler; aqui é a
 * defesa para rascunho antigo) e o resumo não carrega restrição. */
function initial(data: PlanningData, plan: MediumTermPlan): Draft {
  const draft = stored(data, plan);
  const summaries = new Set(draft.tasks.filter((t, i) => draft.tasks[i + 1]?.level > t.level).map(t => t.id));
  const converted = draft.tasks.map(t => {
    if (!t.anchorStart) return t;
    const { anchorStart, ...rest } = t;
    if (summaries.has(t.id) || rest.constraintType) return rest;
    return { ...rest, constraintType: 'SNET' as const, constraintDate: anchorStart };
  });
  try {
    const tasks = converted.map(t =>
      !summaries.has(t.id) && t.progress > 0 && !t.actualStart ? withProgress(t, t.progress, draft.calendar) : t,
    );
    return { ...draft, tasks: scheduleTasks(tasks, draft.links, draft.calendar) };
  } catch {
    return draft;
  }
}
const linkText = (tasks: PlanTask[], links: PlanDependency[], id: string) =>
  links
    .filter(l => l.successorId === id)
    .map(l => formatLink(tasks.findIndex(p => p.id === l.predecessorId) + 1, l))
    .join(';');

export function ScheduleSheet({ workId }: { workId: string }) {
  const context = usePlanning();
  const [id, setId] = useState('');
  if (context.state !== 'ready') return null;
  const actor = context.planning.data.users.find(u => u.id === context.actorId);
  if (!actor?.workIds.includes(workId)) return null;
  // O Gantt de legalização da aba 1 usa este mesmo cronograma, mas não é plano do mês (regra 17).
  const plans = context.planning.data.plans.filter(p => p.workId === workId && !p.baselineOf && isMonthlyPlan(p)).sort(newestPlanFirst);
  const today = context.planning.today;
  // Abre no cronograma mais recente (16/11/2026): o do mês mais adiante e, no mesmo mês, o criado por último.
  const plan = plans.find(p => p.id === id) ?? latestPlan(plans);
  return (
    <section className="panel my-5 overflow-hidden" data-tour="medio-gantt">
      {plan ? (
        <Sheet
          key={`${context.actorId}:${plan.id}`}
          plan={plan}
          data={context.planning.data}
          actorId={context.actorId}
          readOnly={actor.role === 'viewer'}
          today={today}
          execute={context.execute}
          plans={plans}
          choose={setId}
        />
      ) : (
        // Estado vazio: o que a tela faz, em uma frase, e o único botão que leva adiante.
        <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
          <ChartGantt size={28} className="text-slate-300" aria-hidden />
          <h2 className="text-base font-bold text-slate-900">Cronograma do mês</h2>
          <p className="max-w-md text-sm leading-6 text-slate-600">
            Cada mês tem o seu cronograma, com horizonte de três meses. Crie o primeiro para começar; os seguintes nascem como cópia do
            anterior.
          </p>
          <span data-tour="medio-primeiro-plano" className="inline-flex">
            <NewPlanDrawer workId={workId} plans={plans} today={today} onDone={setId} tone="primary" />
          </span>
        </div>
      )}
    </section>
  );
}

export function Sheet({
  plan,
  data,
  actorId,
  readOnly,
  today,
  execute,
  plans,
  choose,
  variant,
}: {
  plan: MediumTermPlan;
  data: PlanningData;
  actorId: string;
  readOnly: boolean;
  today: string;
  execute: Extract<ReturnType<typeof usePlanning>, { state: 'ready' }>['execute'];
  plans: MediumTermPlan[];
  choose: (id: string) => void;
  /** Gantt de legalização da aba 1; sem ele, o cronograma do mês. */
  variant?: SheetVariant;
}) {
  // Rascunho automático (16/11/2026): o que ainda não chegou ao sistema volta deste navegador ao
  // reabrir o cronograma. Original e retrato vêm do banco, como sempre; só o rascunho vem guardado.
  // Ler o localStorage já no estado inicial é seguro porque o Sheet só monta no navegador: as duas
  // telas esperam o planejamento carregar (`context.state === 'ready'`), que nunca vem do servidor.
  const persist = !readOnly && !plan.frozenAt && !plan.baselineOf;
  const storageKey = draftKey(actorId, plan.id);
  const [opening] = useState(() => {
    const current = initial(data, plan);
    const snapshot = planSnapshot(plan, data.planTasks, data.planDependencies);
    let raw: string | null = null;
    if (persist)
      try {
        raw = localStorage.getItem(storageKey);
      } catch {}
    const recovery = decideRecovery(raw, { actorId, planId: plan.id, current, currentHash: hashText(snapshot) });
    return { current, snapshot, recovery };
  });
  const [draft, setDraft] = useState<Draft>(() =>
    opening.recovery.kind === 'restore' ? structuredClone(opening.recovery.stored.draft) : opening.current,
  );
  const [base, setBase] = useState(opening.snapshot);
  const [original, setOriginal] = useState<Draft>(opening.current);
  // O aviso do rascunho recuperado. `staleHash`: o cronograma gravado mudou depois que o rascunho
  // começou; enquanto a pessoa não escolher, salvar fica barrado (gravaria por cima do que mudou).
  const [recovered, setRecovered] = useState<{ savedAt: string; staleHash?: string } | null>(() =>
    opening.recovery.kind === 'restore'
      ? {
          savedAt: opening.recovery.stored.savedAt,
          ...(opening.recovery.stale ? { staleHash: opening.recovery.stored.baseHash } : {}),
        }
      : null,
  );
  const [past, setPast] = useState<Draft[]>([]),
    [future, setFuture] = useState<Draft[]>([]);
  const [locked, setLocked] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    // Salvamento automático (17/11/2026): `busy` é a gravação em curso, que não trava a edição;
    // `saveError` é a recusa do servidor ou a queda da rede, e `retry` refaz a tentativa.
    [saveError, setSaveError] = useState(''),
    [retry, setRetry] = useState(0),
    [saveDone, setSaveDone] = useState(0);
  const [query, setQuery] = useState(''),
    [status, setStatus] = useState('all'),
    // "Realçar" do Project (01/12/2026): pinta na tabela as tarefas da situação escolhida (o caminho
    // crítico, por exemplo) sem esconder as outras, ao contrário do filtro. Vazio é sem realce.
    [highlight, setHighlight] = useState(''),
    [team, setTeam] = useState(''),
    // Filtro de local (11/12/2026): vazio é todos; `NO_LOCAL_FILTER`, as tarefas sem local; senão, o id do local.
    [localFilter, setLocalFilter] = useState(''),
    [reference, setReference] = useState(today);
  // Filtro de data (23/11/2026): só as tarefas com algum dia dentro de "De … até". Cada ponta é opcional.
  // Desde 01/12/2026 as setas "semana a semana" preenchem as duas pontas com uma semana de segunda a domingo.
  const [range, setRange] = useState<DateRange>({ from: '', to: '' });
  // A semana escolhida pelas setas leva o Gantt até a segunda-feira dela, depois da pintura com o filtro novo.
  const weekScroll = useRef<string | null>(null);
  // Datas invertidas não filtram nada: o campo "até" avisa, em vez de esvaziar a grade.
  const rangeInverted = !!range.from && !!range.to && range.from > range.to;
  const ranging = (!!range.from || !!range.to) && !rangeInverted;
  const [folded, setFolded] = useState<string[]>([]),
    [hidden, setHidden] = useState<Col[]>(() => DEFAULT_HIDDEN.filter(k => !variant?.defaultShown?.includes(k))),
    [order, setOrder] = useState<Col[]>(DEFAULT_ORDER),
    [widths, setWidths] = useState<Record<string, number>>({});
  // Arrasto do cabeçalho: a coluna em movimento e a coluna alvo, com o lado em que será solta.
  const [dragCol, setDragCol] = useState<Col | null>(null),
    [drop, setDrop] = useState<{ key: Col; after: boolean } | null>(null);
  // Arrasto de linhas pela coluna Id (02/12/2026): as linhas em movimento (índices em `draft.tasks`) e a
  // linha sobre a qual o bloco vai cair, com o lado.
  const [rowDrag, setRowDrag] = useState<{ from: number; to: number } | null>(null),
    [rowDrop, setRowDrop] = useState<{ id: string; edge: 'before' | 'after' } | null>(null);
  const [presentation, setPresentation] = useState<Presentation>('split'),
    [zoom, setZoom] = useState<GanttZoom>(variant?.defaultZoom ?? 'semana'),
    [tableWidth, setTableWidth] = useState(720);
  // "Modo de exibição" e a Linha do Tempo, ligada por padrão como no Project ao abrir um plano novo.
  const [view, setView] = useState<View>('gantt'),
    [showTimeline, setShowTimeline] = useState(true),
    [showResourceNames, setShowResourceNames] = useState(true);
  // Informações da tarefa (Shift+F2): a linha aberta e a aba em que o diálogo abre.
  const [infoOpen, setInfoOpen] = useState<{ id: string; tab?: TaskInfoTab } | null>(null);
  // "Criar pendência" (10/11/2026): a tarefa vira card do Quadro de Restrições (aba 1.4). Só para quem abre
  // o quadro. Desde 19/11/2026 vale também no Gantt de legalização, que usa esta mesma tela: o card segue a
  // própria linha (o Gantt é um só por obra, sem cópia mensal) e o quadro o mostra como "Gantt de legalização".
  const developer = useDeveloper(),
    modules = useModules();
  const canPend = hasSectionAccess('restricoes', { developer, modules });
  // "Levar para o curto prazo" (23/11/2026): só no cronograma do mês (o Gantt de legalização não vai à
  // planilha), para quem edita a obra e tem o curto prazo liberado. A semana encerrada é conferida no diálogo.
  const canCarry = !variant && !readOnly && !plan.baselineOf && hasSectionAccess('curto-prazo', { developer, modules });
  const [carrying, setCarrying] = useState(false);
  const [pending, setPending] = useState<PendingSource | null>(null);
  // Selecionar uma tarefa escondida (resumo recolhido ou filtro) abre o caminho até ela; a rolagem
  // até a barra espera a pintura em que a linha aparece.
  const pendingScroll = useRef<string | null>(null);
  // Rascunho preparado por uma edição ainda não pintada: a próxima edição do mesmo evento parte dele.
  const staged = useRef<Draft | null>(null);
  const infoOpener = useRef<HTMLElement | null>(null);
  // A área de trabalho (barras, Linha do Tempo, visão e barra de status) cabe na janela; a visão é a
  // parte flexível. `fit` é a altura medida; `viewArea` fica de fora da soma do que é fixo.
  const workspaceRef = useRef<HTMLDivElement>(null),
    viewArea = useRef<HTMLDivElement>(null),
    // A faixa da tabela + divisória + Gantt: "Dividir ao meio" mede a largura dela.
    splitArea = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<number | null>(null);
  // Tela cheia do cronograma (04/12/2026, pedido do Jorge): a área de trabalho cobre a página inteira.
  // `fullScreenArea` é a camada que cobre a página e rola; `toStage` pede a rolagem até a mesa ao entrar.
  const [fullScreen, setFullScreen] = useState(false);
  const fullScreenArea = useRef<HTMLDivElement>(null),
    toStage = useRef(false);
  useEffect(() => {
    staged.current = null;
  });
  // "Exibir" do Gantt: o caminho crítico vem ligado, como no Gantt de controle do Project.
  const [showCritical, setShowCritical] = useState(true),
    [showSlack, setShowSlack] = useState(false),
    [showPath, setShowPath] = useState(false);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [selected, setSelected] = useState<{ row: number; col: number }>({ row: 0, col: 3 }),
    [anchor, setAnchor] = useState<{ row: number; col: number }>({ row: 0, col: 3 });
  // O objeto só muda quando a grade abre, troca ou fecha o editor; o texto digitado não passa por aqui (`TYPED`).
  const [editor, setEditor] = useState<CellEditor | null>(null);
  const baselines = data.plans.filter(p => p.baselineOf === plan.id).sort((a, b) => (b.frozenAt ?? '').localeCompare(a.frozenAt ?? ''));
  // Como no Project, a linha de base aparece sempre; a mais recente é a padrão.
  const [baseId, setBaseId] = useState(() => baselines[0]?.id ?? ''),
    [meeting, setMeeting] = useState(false),
    [reviewed, setReviewed] = useState<string[]>([]);
  const [fullDetails, setFullDetails] = useState(false),
    [metrics, setMetrics] = useState({ row: 28, head: 44 });
  // O histórico só é pedido ao servidor com o painel aberto: trocar de linha com as setas não pode virar uma consulta por tecla.
  const [historyOpen, setHistoryOpen] = useState(false);
  const [offDaysOpen, setOffDaysOpen] = useState(false);
  const [projectInfoOpen, setProjectInfoOpen] = useState(false);
  // Impressão (16/11/2026): as folhas existem só enquanto `printing`. `printAsked` diferencia o botão e o
  // Ctrl+P (que chamam a impressão depois de montar as folhas) da impressão pelo menu do navegador.
  const [printing, setPrinting] = useState(false);
  const printAsked = useRef(false);
  const confirm = useConfirm();
  const { toast } = useToast();
  const router = useRouter();
  // Menu do botão direito (22/12/2026, modelo "Menu do botão direito"): o da tarefa, o do cabeçalho da grade e o
  // "Imprimir em A3" no menu geral. `columnsPicker` é o seletor "Colunas" da barra, que o menu do cabeçalho abre.
  const contextMenu = useContextMenu();
  const columnsPicker = useRef<HTMLDetailsElement>(null);
  const committedEditor = useRef<object | null>(null);
  // O rascunho que veio do servidor (abertura, recarga, retorno de uma gravação): mudança que não é da
  // pessoa não dispara gravação. `failedDraft` é o que o servidor recusou: só volta a tentar com outra
  // alteração ou pelo botão. `sentDraft` é o que acabou de ser gravado, até a tela se acertar com o banco.
  const serverDraft = useRef<Draft | null>(opening.recovery.kind === 'restore' ? null : opening.current);
  // De onde `serverDraft` foi calculado: as listas e o plano lidos na abertura e, depois, a cada vez que o plano
  // é refeito a partir do sistema.
  const [openingSource] = useState(() => ({ tasks: data.planTasks, links: data.planDependencies, plan }));
  const serverSource = useRef(openingSource);
  const failedDraft = useRef<Draft | null>(null);
  const sentDraft = useRef<Draft | null>(null);
  const latestDraft = useRef<Draft>(opening.current);
  const planningContext = usePlanning();
  const gridRef = useRef<HTMLTableElement>(null);
  const editRef = useRef<HTMLInputElement & HTMLSelectElement>(null);
  const linkListRef = useRef<PredecessorPopoverHandle>(null);
  const tableScroll = useRef<HTMLDivElement>(null),
    chartScroll = useRef<HTMLDivElement>(null);
  const prefKey = `cronograma:${actorId}:${plan.id}`;
  // Só refaz a comparação quando o rascunho ou o gravado mudam (os dois são trocados inteiros, nunca alterados no
  // lugar): antes, as duas listas viravam texto a cada render, inclusive ao andar com as setas pela grade.
  const dirty = useMemo(() => draft !== original && JSON.stringify(draft) !== JSON.stringify(original), [draft, original]);
  // Rascunho que voltou a ser igual ao gravado (desfazer, descartar, salvar) encerra o aviso de recuperado.
  if (recovered && !dirty) setRecovered(null);
  const canEdit = !readOnly && !locked && !plan.frozenAt;
  // A mesma lista enquanto as equipes carregadas não mudam: é dependência das linhas da grade e do Gantt.
  const teams = useMemo(() => data.teams.filter(t => t.workId === plan.workId), [data.teams, plan.workId]);
  /** As equipes na ordem em que as listas de escolha as mostram: alfabética pelo texto "empresa · equipe",
   * sem diferenciar acento nem maiúscula e com número em ordem de número ("GGP · 2" antes de "GGP · 10"). */
  const teamOptions = [...teams].sort((a, b) =>
    `${a.company} · ${a.name}`.localeCompare(`${b.company} · ${b.name}`, 'pt-BR', { sensitivity: 'base', numeric: true }),
  );
  const teamLabel = (id?: string) => {
    const e = teams.find(t => t.id === id);
    return e ? `${e.company} · ${e.name}` : '';
  };
  /** Nome do recurso ao lado da barra, como o Project escreve: só a equipe, com a empresa apenas
   * quando outra equipe da obra tem o mesmo nome. */
  const resourceName = (id?: string) => {
    const e = teams.find(t => t.id === id);
    if (!e) return undefined;
    return teams.some(t => t.id !== e.id && normalize(t.name) === normalize(e.name)) ? `${e.company} · ${e.name}` : e.name;
  };
  /** Todos os recursos da tarefa, separados por "; ": com a empresa (coluna e busca) ou só o nome (Gantt e impressão). */
  const teamsLabel = (t: Pick<PlanTask, 'teamId' | 'extraTeamIds'>) =>
    taskTeamIds(t)
      .map(id => teamLabel(id))
      .filter(Boolean)
      .join('; ');
  const resourceNames = (t: Pick<PlanTask, 'teamId' | 'extraTeamIds'>) =>
    taskTeamIds(t)
      .map(id => resourceName(id))
      .filter(Boolean)
      .join('; ');
  // Local (11/12/2026): os "Locais da obra", de cima para baixo como na gaveta, só no cronograma do mês (o Gantt de
  // legalização não tem a coluna e não busca a lista). `locals` é o local valendo em cada tarefa, o próprio ou o
  // herdado do resumo acima dela.
  const workLocals = useWorkLocals(variant ? '' : plan.workId);
  // Sem locais, a lista vazia é sempre a mesma (`NO_LOCALS`), para os dois cálculos abaixo não se refazerem a cada render.
  const localList = workLocals.locals.length ? workLocals.locals : NO_LOCALS;
  const knownLocals = useMemo(() => new Set(localList.map(l => l.id)), [localList]);
  const locals = useMemo(() => taskLocals(draft.tasks, knownLocals), [draft.tasks, knownLocals]);
  const nameOfLocal = workLocals.nameOf;
  const localName = (id?: string) => nameOfLocal(id);
  const hasLocals = workLocals.locals.length > 0;
  // Índices do rascunho, refeitos só quando as tarefas ou os vínculos mudam. Cada célula da grade procurava a
  // tarefa, a posição dela e os vínculos dela varrendo as listas inteiras, a cada render: `byId` e `position`
  // respondem como o `find` e o `findIndex` por id (vale a primeira), `at` como o `indexOf` da própria tarefa e
  // `linksTo` como o filtro dos vínculos pela sucessora, na mesma ordem.
  const taskIndex = useMemo(() => {
    const byId = firstBy(draft.tasks, t => t.id);
    const position = new Map<string, number>();
    const at = new Map<PlanTask, number>();
    draft.tasks.forEach((t, i) => {
      if (!position.has(t.id)) position.set(t.id, i);
      if (!at.has(t)) at.set(t, i);
    });
    return { byId, position, at };
  }, [draft.tasks]);
  const linksTo = useMemo(() => linksBySuccessor(draft.links), [draft.links]);
  /** A posição da tarefa no rascunho desta pintura (`-1` fora dele), como `draft.tasks.indexOf(t)`. */
  const indexOfTask = (t: PlanTask) => taskIndex.at.get(t) ?? -1;
  /** O resumo de onde a tarefa herda o local, para a dica da célula. */
  const inheritedFrom = (t: PlanTask) => {
    const local = locals.get(t.id);
    return local?.inherited && local.from !== undefined ? taskIndex.byId.get(local.from) : undefined;
  };
  /** O local que a tarefa passaria a herdar sem o próprio: o do resumo logo acima dela (o próprio ou herdado). É o
   * texto da primeira opção da lista ("Do resumo (4º pavimento)" no lugar de "Sem local"). */
  const parentLocalName = (t: PlanTask) => {
    const at = draft.tasks.indexOf(t);
    for (let i = at - 1; i >= 0; i--) if (draft.tasks[i].level < t.level) return localName(locals.get(draft.tasks[i].id)?.localId);
    return '';
  };
  // O Gantt de legalização traz a janela dele (12 meses até a entrega); o plano do mês, os três meses.
  const windowStart = variant?.window.start,
    windowEnd = variant?.window.end;
  const win = useMemo(
    () => (windowStart && windowEnd ? { start: windowStart, end: windowEnd } : planWindow(plan.month)),
    [windowStart, windowEnd, plan.month],
  );
  const roll = useMemo(() => rollUpPlan(draft.tasks), [draft.tasks]);
  // Passada inversa, folgas e caminho crítico sobre o rascunho já agendado: as datas são as mesmas do
  // `scheduleTasks`; o que se lê daqui são as tardias, as folgas e quem segura cada data.
  const analysis = useMemo<ScheduleAnalysis>(() => {
    try {
      return analyzeSchedule(draft.tasks, draft.links, draft.calendar);
    } catch {
      return { tasks: draft.tasks, info: new Map() };
    }
  }, [draft]);
  const info = (id: string) => analysis.info.get(id);
  // "Mostrar até o nível" (23/11/2026): a profundidade vem do número EAP calculado, não do `level` gravado.
  const outline = useMemo<OutlineRow[]>(
    () => draft.tasks.map(t => ({ id: t.id, number: roll.get(t.id)?.number ?? '1', summary: !!roll.get(t.id)?.summary })),
    [draft.tasks, roll],
  );
  const depth = useMemo(() => maxOutlineDepth(outline), [outline]);
  const levelShown = useMemo(() => shownLevel(outline, folded), [outline, folded]);
  const criticalCount = useMemo(
    () => draft.tasks.filter(t => !roll.get(t.id)?.summary && analysis.info.get(t.id)?.critical).length,
    [draft.tasks, roll, analysis],
  );
  const anyCritical = criticalCount > 0;
  // O gravado, indexado uma vez por versão: a tarefa de cada id (a primeira, como o `find`), o texto dela e o
  // texto dos vínculos que chegam a ela. A lista de alterações e o destaque das células comparam contra isto.
  const saved = useMemo(() => {
    const byId = firstBy(original.tasks, t => t.id);
    const json = new Map<string, string>();
    for (const [id, t] of byId) json.set(id, JSON.stringify(t));
    const linksJson = new Map<string, string>();
    for (const [id, list] of linksBySuccessor(original.links)) linksJson.set(id, JSON.stringify(list));
    return { byId, json, linksJson };
  }, [original]);
  /** O texto dos vínculos que chegam a cada tarefa do rascunho; sem vínculo, a tarefa não tem entrada (`[]`). */
  const draftLinksJson = useMemo(() => {
    const json = new Map<string, string>();
    for (const [id, list] of linksTo) json.set(id, JSON.stringify(list));
    return json;
  }, [linksTo]);
  // As tarefas alteradas e as excluídas do rascunho, em relação ao gravado. A conta é a mesma de antes (o texto
  // da tarefa e o dos vínculos que chegam a ela), mas só quando um dos dois lados muda e sem varrer as listas
  // inteiras para cada tarefa: num cronograma de 500 linhas eram 250 mil comparações a cada render.
  const { changed, changedIds, removed } = useMemo(() => {
    const changed = draft.tasks.filter(
      t =>
        (t !== saved.byId.get(t.id) && JSON.stringify(t) !== saved.json.get(t.id)) ||
        (draftLinksJson.get(t.id) ?? '[]') !== (saved.linksJson.get(t.id) ?? '[]'),
    );
    const present = new Set(draft.tasks.map(t => t.id));
    return {
      changed,
      changedIds: new Set(changed.map(t => t.id)),
      removed: original.tasks.filter(t => !present.has(t.id)),
    };
  }, [draft.tasks, original.tasks, saved, draftLinksJson]);
  /** Por que a tarefa não pode virar pendência agora; vazio quando pode. O card guarda o id da tarefa e a
   * entrega dele sai do início gravado no banco: por isso a linha nova ou alterada pede o salvamento antes. */
  const pendingBlock = (t?: PlanTask): string => {
    if (!t) return 'Selecione uma tarefa para criar a pendência';
    if (plan.frozenAt || plan.baselineOf)
      return `Linha de base não recebe pendência: use o ${variant ? 'cronograma vigente' : 'cronograma do mês'}`;
    if (roll.get(t.id)?.summary) return 'Tarefa-resumo não recebe pendência: escolha uma tarefa do grupo';
    if (!saved.byId.has(t.id) || changed.includes(t)) return 'Espere o cronograma salvar antes de criar a pendência';
    return '';
  };
  const pendingSource = (t: PlanTask): PendingSource => ({
    origin: 'medio_prazo',
    sourceId: t.id,
    label: t.name,
    start: roll.get(t.id)?.plannedStart ?? t.plannedStart,
  });
  const baselineTasks = useMemo(() => data.planTasks.filter(t => t.planId === baseId), [data.planTasks, baseId]);
  const baselineRoll = useMemo(() => rollUpPlan(baselineTasks), [baselineTasks]);
  const visibleCols = order
    .map(k => COLUMN[k])
    .filter(c => (!hidden.includes(c.key) || c.key === 'name') && !(variant && c.key === 'local'));
  const filtering = !!query || status !== 'all' || !!team || !!localFilter || ranging;
  const outOfWindow = (id: string) => {
    const v = roll.get(id)!;
    return !v.summary && (v.plannedEnd < win.start || v.plannedStart > win.end);
  };
  /** A situação da lista "Todas as tarefas / Não iniciadas / … / Críticas": vale para o filtro (que
   * esconde o resto) e para o "Realçar" (que só pinta). */
  const inSituation = (t: PlanTask, key: string) => {
    const v = roll.get(t.id)!;
    return (
      key === 'all' ||
      (key === 'zero' && v.progress === 0) ||
      (key === 'ongoing' && v.progress > 0 && v.progress < 100) ||
      (key === 'done' && v.progress === 100) ||
      (key === 'late' && v.progress < 100 && v.plannedEnd < reference) ||
      (key === 'changed' && changedIds.has(t.id)) ||
      (key === 'notes' && !!t.notes) ||
      (key === 'window' && outOfWindow(t.id)) ||
      (key === 'critical' && !!info(t.id)?.critical) ||
      (key === 'conflict' && !!info(t.id)?.conflict) ||
      (key === 'deadline' && !!info(t.id)?.deadlineMissed)
    );
  };
  // O realce pinta só tarefas, não resumos: "Críticas" realça as mesmas linhas que a barra de status conta.
  const highlighted = (t: PlanTask) => !!highlight && !roll.get(t.id)?.summary && inSituation(t, highlight);
  const highlightCount = highlight ? draft.tasks.filter(highlighted).length : 0;
  // As linhas que a tabela e o Gantt mostram (filtros e resumos recolhidos). Memorizadas (22/12/2026): a lista
  // era refeita a cada render, com o texto de busca de todas as tarefas normalizado de novo, e por ser sempre
  // uma lista nova obrigava o Gantt a se redesenhar inteiro até quando só a coluna selecionada mudava. As
  // dependências são tudo o que o bloco lê, direto ou pelas funções `inSituation`, `teamsLabel` e
  // `nameOfLocal`: ao acrescentar um filtro aqui, acrescente o estado dele à lista.
  const { rows, included } = useMemo(() => {
    const included = new Set<string>();
    const parents: PlanTask[] = [];
    const tokens = normalize(query).split(/\s+/);
    // Sem texto na busca, todo token é vazio e casa com qualquer tarefa: o texto dela nem precisa ser montado.
    const searching = tokens.some(Boolean);
    const closed = new Set(folded);
    draft.tasks.forEach(t => {
      while (parents.length && parents.at(-1)!.level >= t.level) parents.pop();
      const v = roll.get(t.id)!;
      const hay = searching ? normalize([t.name, t.notes, teamsLabel(t), nameOfLocal(locals.get(t.id)?.localId)].join(' ')) : '';
      const match =
        tokens.every(token => hay.includes(token)) &&
        // "Sem recurso" olha a tarefa, não o resumo (resumo não recebe equipe): o grupo aparece pelas tarefas dele.
        (!team || (team === NO_TEAM ? !v.summary && !taskTeamIds(t).length : taskTeamIds(t).includes(team))) &&
        // O local também olha a tarefa, com o herdado do resumo valendo (11/12/2026).
        matchesLocalFilter(localFilter, locals.get(t.id), v.summary) &&
        // O período olha a tarefa, não o resumo: o grupo aparece por causa das tarefas dele que caem no intervalo.
        (!ranging || (!v.summary && (!range.from || v.plannedEnd >= range.from) && (!range.to || v.plannedStart <= range.to))) &&
        inSituation(t, status);
      if (filtering ? match : !parents.some(p => closed.has(p.id))) {
        included.add(t.id);
        if (filtering) parents.forEach(p => included.add(p.id));
      }
      parents.push(t);
    });
    return { rows: draft.tasks.filter(t => included.has(t.id)), included };
    // `inSituation` lê roll, reference, changedIds, win e analysis; `teamsLabel`, as equipes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    draft.tasks,
    roll,
    locals,
    analysis,
    win,
    reference,
    changedIds,
    teams,
    nameOfLocal,
    query,
    status,
    team,
    localFilter,
    ranging,
    range.from,
    range.to,
    filtering,
    folded,
  ]);
  const active = rows[selected.row];
  const activeIndex = active ? indexOfTask(active) : -1;
  const infoTask = infoOpen ? taskIndex.byId.get(infoOpen.id) : undefined;
  const bounds = {
    r0: Math.min(anchor.row, selected.row),
    r1: Math.max(anchor.row, selected.row),
    c0: Math.min(anchor.col, selected.col),
    c1: Math.max(anchor.col, selected.col),
  };
  // Linhas se movem (arrasto pelo Id, Alt+Shift+↑/↓) com a grade liberada, sem filtro e fora da edição de célula.
  const rowsMovable = canEdit && !filtering && !editor;
  const dragEnd = rowDrag ? blockEnd(draft.tasks, rowDrag.from, rowDrag.to) : -1;
  // A tarefa da linha de base de cada tarefa, por id de origem (a primeira, como o `find` que havia aqui e que
  // varria a linha de base inteira duas vezes por linha, nas colunas de início e término da base).
  const baselineBySource = useMemo(() => firstBy(baselineTasks, b => b.sourceTaskId), [baselineTasks]);
  const baseFor = (id: string) => {
    const pair = baselineBySource.get(id);
    return pair ? baselineRoll.get(pair.id) : undefined;
  };

  // Linha 0 do Project: o resumo do cronograma inteiro.
  const planRow = useMemo(() => {
    const leaves = draft.tasks.filter(t => !roll.get(t.id)?.summary);
    if (!leaves.length) return null;
    const weight = (t: PlanTask) => Math.max(1, countedDays(t.plannedStart, t.plannedEnd, false, draft.calendar));
    const total = leaves.reduce((n, t) => n + weight(t), 0);
    const baseLeaves = baselineTasks.filter(t => !baselineRoll.get(t.id)?.summary);
    return {
      start: leaves.reduce((m, t) => (t.plannedStart < m ? t.plannedStart : m), leaves[0].plannedStart),
      end: leaves.reduce((m, t) => (t.plannedEnd > m ? t.plannedEnd : m), leaves[0].plannedEnd),
      progress: leaves.reduce((n, t) => n + t.progress * weight(t), 0) / total,
      actualStart: leaves
        .map(t => t.actualStart)
        .filter((d): d is string => !!d)
        .sort()[0],
      actualEnd: leaves.every(t => t.actualEnd)
        ? leaves
            .map(t => t.actualEnd!)
            .sort()
            .at(-1)
        : undefined,
      baseStart: baseLeaves.map(t => t.plannedStart).sort()[0],
      baseEnd: baseLeaves
        .map(t => t.plannedEnd)
        .sort()
        .at(-1),
    };
  }, [draft.tasks, draft.calendar, roll, baselineTasks, baselineRoll]);

  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(prefKey) ?? '{}');
      setFolded(Array.isArray(p.folded) ? p.folded : []);
      if (Array.isArray(p.hidden)) setHidden(p.hidden.filter((k: string) => columns.some(c => c.key === k)));
      setOrder(normalizeOrder(p.order));
      setWidths(
        p.widths && typeof p.widths === 'object'
          ? Object.fromEntries(
              Object.entries(p.widths)
                .filter(([k, v]) => columns.some(c => c.key === k) && typeof v === 'number' && v >= 36 && v <= 600)
                .map(([k, v]) => [k, Number(v)]),
            )
          : {},
      );
      if (['split', 'table', 'chart'].includes(p.presentation)) setPresentation(p.presentation);
      if (['dia', 'semana', 'mes'].includes(p.zoom)) setZoom(p.zoom);
      if (typeof p.tableWidth === 'number' && p.tableWidth >= 240 && p.tableWidth <= 2400) setTableWidth(p.tableWidth);
      if (typeof p.showCritical === 'boolean') setShowCritical(p.showCritical);
      if (typeof p.showSlack === 'boolean') setShowSlack(p.showSlack);
      if (typeof p.showPath === 'boolean') setShowPath(p.showPath);
      if (typeof p.highlight === 'string' && statusOptions(false).some(([k]) => k === p.highlight && k !== 'all'))
        setHighlight(p.highlight);
      if (VIEWS.some(v => v.id === p.view)) setView(p.view);
      if (typeof p.showTimeline === 'boolean') setShowTimeline(p.showTimeline);
      if (typeof p.showResourceNames === 'boolean') setShowResourceNames(p.showResourceNames);
    } catch {}
    setPreferencesLoaded(true);
  }, [prefKey]);
  useEffect(() => {
    if (preferencesLoaded)
      try {
        localStorage.setItem(
          prefKey,
          JSON.stringify({
            folded,
            hidden,
            order,
            widths,
            presentation,
            zoom,
            tableWidth,
            showCritical,
            showSlack,
            showPath,
            highlight,
            view,
            showTimeline,
            showResourceNames,
          }),
        );
      } catch {}
  }, [
    prefKey,
    folded,
    hidden,
    order,
    widths,
    presentation,
    zoom,
    tableWidth,
    showCritical,
    showSlack,
    showPath,
    highlight,
    view,
    showTimeline,
    showResourceNames,
    preferencesLoaded,
  ]);
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty || editor) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, editor]);
  // Rascunho automático: grava 400 ms depois da última mudança, e na hora quando a aba some (pagehide,
  // aba oculta) ou a tela fecha. Sem alteração pendente, a chave sai. A célula em digitação ainda não é
  // rascunho e não vai.
  const baseHash = useMemo(() => (persist ? (recovered?.staleHash ?? hashText(base)) : ''), [persist, base, recovered?.staleHash]);
  const pendingWrite = useRef<(() => void) | null>(null);
  const storageWarned = useRef(false);
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  });
  useEffect(() => {
    if (!persist) return;
    if (!dirty) {
      pendingWrite.current = null;
      try {
        localStorage.removeItem(storageKey);
      } catch {}
      return;
    }
    const write = () => {
      pendingWrite.current = null;
      try {
        localStorage.setItem(storageKey, serializeDraft({ actorId, planId: plan.id, savedAt: new Date().toISOString(), baseHash, draft }));
      } catch {
        if (!storageWarned.current) {
          storageWarned.current = true;
          toastRef.current({
            title: 'Rascunho não guardado neste navegador',
            description:
              'O navegador não deixou guardar a cópia de segurança (espaço cheio ou bloqueado). Espere aparecer “Tudo salvo” antes de fechar a tela.',
            tone: 'danger',
          });
        }
      }
    };
    pendingWrite.current = write;
    const timer = setTimeout(write, 400);
    return () => clearTimeout(timer);
  }, [persist, dirty, draft, storageKey, baseHash, actorId, plan.id]);
  useEffect(() => {
    const flush = () => pendingWrite.current?.();
    const hidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hidden);
      flush();
    };
  }, []);
  // Com rascunho aberto, clicar num link pergunta antes de sair. O diálogo é assíncrono, então o clique
  // é sempre barrado e a navegação refeita pelo router se a pessoa confirmar. Nova aba (target ou
  // Ctrl/Cmd+clique) e download não perdem o rascunho e passam direto.
  useEffect(() => {
    const guard = (e: MouseEvent) => {
      const link = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
      if (!link || !(dirty || editor)) return;
      if (link.target === '_blank' || link.hasAttribute('download') || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      const href = link.getAttribute('href') ?? '';
      void confirm({
        title: 'Sair antes de terminar de salvar?',
        description: persist
          ? 'As últimas alterações ainda estão sendo salvas no sistema. Se sair agora, elas ficam guardadas neste navegador e são salvas quando você reabrir este cronograma aqui.'
          : 'As últimas alterações ainda não foram salvas no sistema. Volte e espere aparecer “Tudo salvo”.',
        confirmLabel: 'Sair assim mesmo',
        cancelLabel: 'Continuar editando',
        tone: persist ? 'default' : 'danger',
      }).then(ok => {
        if (ok && href) router.push(href);
      });
    };
    document.addEventListener('click', guard, true);
    return () => document.removeEventListener('click', guard, true);
  }, [dirty, editor, confirm, router, persist]);
  // Atualizações externas não substituem um rascunho aberto.
  // `initial` e `planSnapshot` só leem as tarefas, os vínculos e o plano. Se os três são os mesmos da última
  // vez e o rascunho na tela ainda é o que ela produziu, refazer daria um rascunho igual: fica como está
  // (22/12/2026). Antes, a abertura agendava o cronograma duas vezes seguidas, e qualquer mudança no
  // planejamento carregado, mesmo de outra parte do sistema, refazia e redesenhava tudo para chegar ao mesmo.
  useEffect(() => {
    if (!dirty && !editor) {
      const seen = serverSource.current;
      if (draft === serverDraft.current && seen.tasks === data.planTasks && seen.links === data.planDependencies && seen.plan === plan)
        return;
      const next = initial(data, plan);
      serverDraft.current = next;
      serverSource.current = { tasks: data.planTasks, links: data.planDependencies, plan };
      setDraft(next);
      setOriginal(next);
      setBase(planSnapshot(plan, data.planTasks, data.planDependencies));
    }
  }, [data, plan, dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  // ——— Salvamento automático (17/11/2026) ———
  // Pedido do usuário: "vamos deixar salvando automaticamente em cada mudança sem controlar revisão";
  // o histórico de versões é a linha de base. Cada alteração da pessoa vai ao sistema AUTOSAVE_MS depois
  // da última, uma gravação por vez. A edição não espera: o que mudar durante a gravação vai na seguinte.
  useEffect(() => {
    latestDraft.current = draft;
  });
  // Fim de uma gravação: o banco já tem `sentDraft`. A referência de conflito (`base`) passa a ser a
  // versão nova, e as alterações feitas enquanto gravava continuam contando como não salvas.
  useEffect(() => {
    const sent = sentDraft.current;
    if (!sent) return;
    sentDraft.current = null;
    setBase(planSnapshot(plan, data.planTasks, data.planDependencies));
    setOriginal(latestDraft.current === sent ? sent : initial(data, plan));
    setBusy(false);
  }, [saveDone]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (readOnly || plan.frozenAt || plan.baselineOf || !dirty || busy || recovered?.staleHash) return;
    if (draft === serverDraft.current || draft === failedDraft.current) return;
    const timer = setTimeout(() => void autosave(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [draft, dirty, busy, base, recovered?.staleHash, retry]); // eslint-disable-line react-hooks/exhaustive-deps
  // Quem começa a digitar direto na célula continua digitando: a primeira tecla não fica selecionada.
  useEffect(() => {
    const input = editRef.current;
    if (!input) return;
    input.focus();
    if (editor?.seeded && 'setSelectionRange' in input) input.setSelectionRange(input.value.length, input.value.length);
    else input.select?.();
    // A lista de recursos já abre com o duplo clique (ou a tecla) que abriu a célula: sem isso eram dois
    // gestos, um para o seletor aparecer e outro para a lista abrir. Navegador que recusa fica como antes.
    if ((editor?.key === 'team' || editor?.key === 'local') && input instanceof HTMLSelectElement) {
      try {
        input.showPicker?.();
      } catch {
        /* sem gesto do usuário ou sem suporte: o seletor fica fechado, à espera do clique */
      }
    }
  }, [editor?.id, editor?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // O Gantt se alinha à tabela pela altura medida da linha e do cabeçalho, não por uma constante.
  useEffect(() => {
    const table = gridRef.current;
    if (!table) return;
    const measure = () => {
      const head = table.tHead?.getBoundingClientRect().height;
      const row = table.tBodies[0]?.rows[0]?.getBoundingClientRect().height;
      setMetrics(m => ({ row: row || m.row, head: head || m.head }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    return () => observer.disconnect();
    // A tabela só existe no Gantt de controle: voltar de outra visão monta uma tabela nova a medir.
  }, [presentation, view, rows.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // Arrastar a largura de uma coluna ou a divisória entre a tabela e o Gantt (22/12/2026): o ponteiro pode
  // avisar mais de uma vez por quadro, e cada aviso redesenhava a tabela inteira. Só a última largura pedida
  // entra, uma vez por quadro; a que estiver pendente quando o ponteiro solta entra no quadro seguinte.
  const frameJob = useRef<{ frame: number; apply: (() => void) | null }>({ frame: 0, apply: null });
  function oncePerFrame(apply: () => void) {
    const job = frameJob.current;
    job.apply = apply;
    if (job.frame) return;
    job.frame = requestAnimationFrame(() => {
      job.frame = 0;
      const run = job.apply;
      job.apply = null;
      run?.();
    });
  }
  useEffect(() => {
    const job = frameJob.current;
    return () => {
      cancelAnimationFrame(job.frame);
      job.frame = 0;
    };
  }, []);
  function stage(next: Draft) {
    // Segunda edição no mesmo evento (o arrasto na diagonal do Planejador de Equipe troca a equipe e
    // o início de uma vez): entra sobre a primeira e as duas viram um passo só do desfazer.
    if (!staged.current) setPast(p => [...p.slice(-49), draft]);
    staged.current = next;
    setFuture([]);
    setDraft(next);
    setError('');
  }
  /** O rascunho mais novo: o desta pintura, ou o que outra edição do mesmo evento acabou de preparar. */
  const latest = () => staged.current ?? draft;
  function undo() {
    if (!past.length) return;
    setFuture(f => [draft, ...f]);
    setDraft(past.at(-1)!);
    setPast(p => p.slice(0, -1));
    setEditor(null);
  }
  function redo() {
    if (!future.length) return;
    setPast(p => [...p, draft]);
    setDraft(future[0]);
    setFuture(f => f.slice(1));
    setEditor(null);
  }
  function focus(row: number, col: number, extend = false) {
    const next = { row: Math.max(0, Math.min(rows.length - 1, row)), col: Math.max(0, Math.min(visibleCols.length - 1, col)) };
    setSelected(next);
    if (!extend) setAnchor(next);
    requestAnimationFrame(() => gridRef.current?.querySelector<HTMLElement>(`[data-pos="${next.row}:${next.col}"]`)?.focus());
  }
  /** Aplica a ordem nova mantendo a seleção na mesma coluna: a seleção guarda posições em `visibleCols`. */
  function reorder(next: Col[]) {
    if (next === order) return;
    const shown = (o: Col[]) => o.filter(k => !hidden.includes(k) || k === 'name');
    const before = shown(order),
      after = shown(next);
    const remap = (col: number) => Math.max(0, after.indexOf(before[col]));
    setOrder(next);
    setSelected(s => ({ ...s, col: remap(s.col) }));
    setAnchor(a => ({ ...a, col: remap(a.col) }));
  }
  function durationText(t: PlanTask) {
    const v = roll.get(t.id)!;
    if (v.summary) return formatDuration({ value: countedDays(v.plannedStart, v.plannedEnd, true, draft.calendar), unit: 'd' });
    return formatDuration(
      t.duration ?? ({ value: countedDays(t.plannedStart, t.plannedEnd, false, draft.calendar), unit: 'dd' } as TaskDuration),
    );
  }
  function raw(t: PlanTask, key: Col): string {
    const v = roll.get(t.id)!;
    const bv = ['baseStart', 'baseEnd', 'variance'].includes(key) ? baseFor(t.id) : undefined;
    const target = ['target', 'gap'].includes(key)
      ? temporalTarget({ ...t, plannedStart: v.plannedStart, plannedEnd: v.plannedEnd }, reference, draft.calendar)
      : 0;
    switch (key) {
      case 'id':
        return String(indexOfTask(t) + 1);
      case 'ind':
        return '';
      case 'name':
        return t.name;
      case 'duration':
        return durationText(t);
      case 'start':
        return projectDate(v.plannedStart);
      case 'end':
        return projectDate(v.plannedEnd);
      case 'progress':
        return `${Math.round(v.progress)}%`;
      case 'actualStart':
        return projectDate(v.actualStart);
      case 'actualEnd':
        return projectDate(v.actualEnd);
      case 'links':
        // O mesmo texto de `linkText`, pelos índices do rascunho: sem eles, cada linha da tabela varria todos os
        // vínculos e, para cada um, todas as tarefas.
        return (linksTo.get(t.id) ?? []).map(l => formatLink((taskIndex.position.get(l.predecessorId) ?? -1) + 1, l)).join(';');
      case 'team':
        return teamsLabel(t);
      case 'local':
        return localName(locals.get(t.id)?.localId);
      case 'notes':
        return t.notes ?? '';
      case 'target':
        return `${Math.round(target)}%`;
      case 'gap':
        return `${Math.round(v.progress - target)} pp`;
      case 'elapsed': {
        const business = t.duration ? !['dd', 'md'].includes(t.duration.unit) : false;
        return `${reference < v.plannedStart ? 0 : countedDays(v.plannedStart, reference > v.plannedEnd ? v.plannedEnd : reference, business, draft.calendar)} / ${countedDays(v.plannedStart, v.plannedEnd, business, draft.calendar)}`;
      }
      case 'baseStart':
        return projectDate(bv?.plannedStart);
      case 'baseEnd':
        return projectDate(bv?.plannedEnd);
      case 'variance':
        return bv ? String(Math.round((Date.parse(v.plannedEnd) - Date.parse(bv.plannedEnd)) / 86400000)) : '';
      case 'constraintType':
        return v.summary ? '' : CONSTRAINT_LABELS[constraintOf(t).type];
      case 'constraintDate': {
        if (v.summary) return '';
        const c = constraintOf(t);
        return constraintNeedsDate(c.type) ? projectDate(c.date) : 'ND';
      }
      case 'deadline':
        return v.summary ? '' : projectDate(t.deadline);
      case 'lateStart':
        return projectDate(info(t.id)?.lateStart);
      case 'lateFinish':
        return projectDate(info(t.id)?.lateFinish);
      case 'totalSlack':
        return slackText(info(t.id)?.totalSlack);
      case 'freeSlack':
        return slackText(info(t.id)?.freeSlack);
      case 'critical':
        return info(t.id) ? (info(t.id)!.critical ? 'Sim' : 'Não') : '';
    }
  }
  function planRaw(key: Col): string {
    if (!planRow) return '';
    switch (key) {
      case 'id':
        return '0';
      case 'name':
        return plan.name;
      case 'progress':
        return `${Math.round(planRow.progress)}%`;
      case 'duration':
        return formatDuration({ value: countedDays(planRow.start, planRow.end, true, draft.calendar), unit: 'd' });
      case 'start':
        return projectDate(planRow.start);
      case 'end':
        return projectDate(planRow.end);
      case 'actualStart':
        return projectDate(planRow.actualStart);
      case 'actualEnd':
        return projectDate(planRow.actualEnd);
      case 'baseStart':
        return baseId ? projectDate(planRow.baseStart) : 'ND';
      case 'baseEnd':
        return baseId ? projectDate(planRow.baseEnd) : 'ND';
      case 'lateFinish':
        return projectDate(analysis.projectFinish);
      case 'totalSlack':
      case 'freeSlack':
        return analysis.projectFinish ? slackText(0) : '';
      case 'critical':
        return analysis.projectFinish ? (anyCritical ? 'Sim' : 'Não') : '';
      default:
        return '';
    }
  }
  function editable(t: PlanTask, key: Col) {
    return (
      canEdit &&
      !!COLUMN[key]?.editable &&
      !(roll.get(t.id)?.summary && LEAF_ONLY.includes(key)) &&
      // Sem locais cadastrados (ou com a lista ainda carregando), a coluna Local fica travada com a dica.
      !(key === 'local' && !hasLocals)
    );
  }
  /** Grava a restrição no formato novo e apaga o `anchorStart` antigo. "O mais breve possível" é a
   * ausência de restrição, por isso fica sem campo; "O mais tarde possível" não leva data. */
  function setConstraint(t: PlanTask, type: ConstraintType, date?: string) {
    delete t.anchorStart;
    delete t.constraintType;
    delete t.constraintDate;
    if (type === 'ASAP') return;
    t.constraintType = type;
    if (constraintNeedsDate(type)) t.constraintDate = date;
  }
  /** Célula que recebe colagem e Ctrl+D: as que se editam, menos as presas ao andamento real — o
   * início de quem já começou e o término e a duração de quem terminou, que se corrigem pelas datas
   * reais. Lido no rascunho que está sendo montado, para valer a ordem das colunas coladas. */
  const pasteable = (t: PlanTask, key: Col) =>
    editable(t, key) && !(key === 'start' && t.actualStart) && !((key === 'end' || key === 'duration') && t.actualEnd);
  function applyCells(entries: { id: string; key: Col; text: string }[]) {
    stage(applyCellsTo(latest(), entries));
  }
  /** As células aplicadas sobre `base`, já reagendadas, sem mexer no rascunho: quem chama decide se
   * grava direto ou se encadeia outra operação (Enter na última linha edita e insere de uma vez).
   * Com `paste` (colagem e Ctrl+D), a célula calculada, de resumo ou presa ao andamento real é pulada
   * e contada em `paste.skipped`, e o valor inválido diz em que linha e coluna está. */
  function applyCellsTo(base: Draft, entries: { id: string; key: Col; text: string }[], paste?: { skipped: number }): Draft {
    if (entries.length > 1000) throw new Error('Limite de 1000 células por operação.');
    const next = structuredClone(base);
    for (const entry of entries) {
      const at = next.tasks.findIndex(t => t.id === entry.id);
      const t = next.tasks[at];
      if (paste && t && !pasteable(t, entry.key)) {
        paste.skipped++;
        continue;
      }
      if (!t || !editable(t, entry.key)) throw new Error('O intervalo contém uma célula bloqueada ou calculada.');
      try {
        applyCell(next, at, entry);
      } catch (e) {
        throw paste ? new Error(`Linha ${at + 1} · ${COLUMN[entry.key].label}: ${(e as Error).message}`) : e;
      }
    }
    next.tasks = scheduleTasks(next.tasks, next.links, next.calendar);
    return next;
  }
  /** Uma célula sobre `next`, que `applyCellsTo` já clonou; a tarefa da linha é `next.tasks[at]`. */
  function applyCell(next: Draft, at: number, entry: { id: string; key: Col; text: string }) {
    const t = next.tasks[at];
    switch (entry.key) {
      case 'name':
        if (!entry.text.trim()) throw new Error('Nome é obrigatório.');
        t.name = entry.text.trim();
        break;
      case 'notes':
        t.notes = entry.text;
        break;
      case 'local': {
        // Vazio tira o local próprio: a tarefa volta a herdar o do resumo, se houver.
        const id = localFromText(entry.text, workLocals.locals);
        if (id) t.localId = id;
        else delete t.localId;
        break;
      }
      case 'progress': {
        const n = Number(entry.text.replace('%', '').replace(',', '.').trim());
        if (!entry.text.trim() || !Number.isFinite(n)) throw new Error('% concluída deve ficar entre 0 e 100.');
        next.tasks[at] = withProgress(t, n, next.calendar);
        break;
      }
      case 'actualStart':
        next.tasks[at] = withActualStart(t, blank(entry.text) ? undefined : dateInput(entry.text), next.calendar);
        break;
      case 'actualEnd':
        next.tasks[at] = withActualEnd(t, blank(entry.text) ? undefined : dateInput(entry.text), next.calendar);
        break;
      case 'team': {
        // Mais de um recurso (17/11/2026): separados por ponto e vírgula, como no Project ("A;B").
        const ids = entry.text
          .split(';')
          .map(part => part.trim())
          .filter(Boolean)
          .map(text => {
            const match = teams.find(
              e =>
                e.id === text ||
                `${e.company} · ${e.name}` === text ||
                normalize(e.name) === normalize(text) ||
                normalize(e.company) === normalize(text),
            );
            if (!match) throw new Error(`Recurso “${text}” não está cadastrado na obra.`);
            return match.id;
          });
        setTaskTeamIds(t, ids);
        break;
      }
      case 'duration':
        if (t.actualEnd) throw new Error('Tarefa concluída: a duração vem do início e do término reais.');
        t.duration = parseDuration(entry.text);
        break;
      case 'start': {
        if (t.actualStart) throw new Error('A tarefa já começou: corrija o Início real.');
        // Apagar o início de uma tarefa com predecessoras devolve a data à rede, como "o mais breve possível".
        if (blank(entry.text)) {
          if (!next.links.some(l => l.successorId === t.id)) throw new Error('Informe o início.');
          setConstraint(t, 'ASAP');
          break;
        }
        // Como no Project: digitar o início cria "Não iniciar antes de" nessa data.
        const start = dateInput(entry.text);
        t.duration ??= { value: countedDays(t.plannedStart, t.plannedEnd, false, next.calendar), unit: 'dd' };
        setConstraint(t, 'SNET', start);
        t.plannedStart = start;
        t.plannedEnd = endFor(start, t.duration, next.calendar).end;
        break;
      }
      case 'end': {
        if (t.actualEnd) throw new Error('Tarefa concluída: corrija o Término real.');
        const end = dateInput(entry.text);
        const business = t.duration ? !['dd', 'md'].includes(t.duration.unit) : true;
        t.duration = { value: countedDays(t.plannedStart, end, business, next.calendar), unit: business ? 'd' : 'dd' };
        if (!t.duration.value) throw new Error('Período sem dia de trabalho.');
        t.plannedEnd = end;
        // Como no Project: digitar o término cria "Não terminar antes de" nessa data.
        setConstraint(t, 'FNET', end);
        break;
      }
      case 'constraintType': {
        const type = constraintInput(entry.text);
        // Tipo com data numa tarefa sem data: o Project usa o início (ou o término) atual da tarefa.
        const date = constraintOf(t).date ?? (startConstraint(type) ? t.plannedStart : t.plannedEnd);
        setConstraint(t, type, date);
        break;
      }
      case 'constraintDate': {
        if (blank(entry.text)) {
          setConstraint(t, 'ASAP');
          break;
        }
        // Data numa tarefa sem restrição vira "Não iniciar antes de", como no Project.
        const current = constraintOf(t).type;
        setConstraint(t, constraintNeedsDate(current) ? current : 'SNET', dateInput(entry.text));
        break;
      }
      case 'deadline':
        if (blank(entry.text)) delete t.deadline;
        else t.deadline = dateInput(entry.text);
        break;
      case 'links': {
        const parsed = parseLinks(entry.text);
        if (parsed.invalid.length) throw new Error(`Predecessora inválida: ${parsed.invalid.join(', ')}`);
        next.links = next.links.filter(l => l.successorId !== t.id);
        for (const l of parsed.links) {
          const p = next.tasks[l.number - 1];
          if (!p) throw new Error(`Linha ${l.number} não existe.`);
          if (p.id === t.id) throw new Error('A tarefa não pode ser predecessora dela mesma.');
          next.links.push({
            id: crypto.randomUUID(),
            ...stamp(),
            predecessorId: p.id,
            successorId: t.id,
            type: l.type,
            lagDays: l.lagDays,
            lagBusiness: l.lagBusiness,
          });
        }
        break;
      }
    }
  }
  /** Tarefa nova logo abaixo da linha `at` (no fim, sem linha). Fica no nível dela; abaixo de um
   * resumo vira a primeira subtarefa, senão as subtarefas dele passariam para a linha nova. Nasce
   * "O mais breve possível", com 1 dia, na data da linha de cima, e já reagendada. */
  function insertBelow(base: Draft, at: number): { next: Draft; task: PlanTask; unfold?: string } {
    const next = structuredClone(base);
    const current = at >= 0 ? next.tasks[at] : undefined;
    const summary = !!current && next.tasks[at + 1]?.level > current.level;
    const start = current ? (roll.get(current.id)?.plannedStart ?? current.plannedStart) : win.start;
    const task: PlanTask = {
      id: crypto.randomUUID(),
      ...stamp(),
      planId: plan.id,
      name: 'Nova tarefa',
      plannedStart: start,
      plannedEnd: start,
      duration: { value: 1, unit: 'd' },
      progress: 0,
      order: 0,
      level: current ? current.level + (summary ? 1 : 0) : 0,
    };
    next.tasks.splice(current ? at + 1 : next.tasks.length, 0, task);
    next.tasks.forEach((t, i) => (t.order = i + 1));
    next.tasks = scheduleTasks(next.tasks, next.links, next.calendar);
    return { next, task, unfold: summary && current && folded.includes(current.id) ? current.id : undefined };
  }
  /** Grava o rascunho com a linha nova, seleciona-a e abre o nome para digitar, na coluna do nome. */
  function stageInserted({ next, task, unfold }: ReturnType<typeof insertBelow>, row: number) {
    stage(next);
    if (unfold) setFolded(f => f.filter(id => id !== unfold));
    const col = Math.max(
      0,
      visibleCols.findIndex(c => c.key === 'name'),
    );
    setSelected({ row, col });
    setAnchor({ row, col });
    committedEditor.current = null;
    setEditor({ id: task.id, key: 'name', text: task.name });
  }
  /** Colagem na grade (Ctrl+V, 16/11/2026), como no Excel e no Project: o bloco cai a partir da
   * seleção, ou se repete por ela quando ela é múltipla dele; linhas que passam da última viram
   * tarefas novas no fim; o que passa da última coluna visível fica de fora; a célula calculada, de
   * resumo ou presa ao andamento real fica como estava, sem barrar as outras; a que já mostra o mesmo
   * texto não é regravada (colar a data igual não cria restrição). Um valor inválido cancela a
   * colagem inteira e diz linha e coluna. `fill` é o Ctrl+D: mesma regra, sem linhas novas e sem
   * mexer na seleção; sem ele, o intervalo colado fica selecionado. */
  function pasteGrid(matrix: string[][], range: GridRange = bounds, fill = false) {
    if (!canEdit) throw new Error('Libere a edição da grade para colar.');
    const targets = pasteTargets(matrix, range);
    if (!targets.length) return;
    const lastRow = Math.max(...targets.map(p => p.row));
    const extra = fill ? 0 : Math.max(0, lastRow - (rows.length - 1));
    if (extra && filtering)
      throw new Error('A colagem passa da última linha do filtro. Limpe o filtro para colar criando tarefas novas no fim.');
    // As tarefas novas entram no fim, no nível e na data da última linha visível, como o "Inserir
    // tarefa" nela; o reagendamento sai uma vez só, junto com as células.
    let base = latest();
    const last = rows.at(-1);
    const start = last ? (roll.get(last.id)?.plannedStart ?? last.plannedStart) : win.start;
    const fresh: PlanTask[] = Array.from({ length: extra }, (_, i) => ({
      id: crypto.randomUUID(),
      ...stamp(),
      planId: plan.id,
      name: 'Nova tarefa',
      plannedStart: start,
      plannedEnd: start,
      duration: { value: 1, unit: 'd' },
      progress: 0,
      order: base.tasks.length + i + 1,
      level: last?.level ?? 0,
    }));
    if (fresh.length) base = { ...base, tasks: [...base.tasks, ...fresh] };
    let outside = 0,
      calculated = 0;
    const entries: { id: string; key: Col; text: string }[] = [];
    for (const p of targets) {
      const col = visibleCols[p.col];
      if (!col) outside++;
      else if (!col.editable) calculated++;
      else if (p.row < rows.length) {
        if (raw(rows[p.row], col.key) !== p.text) entries.push({ id: rows[p.row].id, key: col.key, text: p.text });
      } else entries.push({ id: fresh[p.row - rows.length].id, key: col.key, text: p.text });
    }
    const report = { skipped: 0 };
    const next = applyCellsTo(base, entries, report);
    const skipped = calculated + report.skipped;
    if (entries.length === report.skipped && !fresh.length) {
      if (skipped)
        throw new Error(
          `Nada foi colado: ${skipped === 1 ? 'a célula de destino é calculada' : 'as células de destino são calculadas'} (Id, folgas, linha de base…), de resumo ou presa ao andamento real.`,
        );
      return;
    }
    stage(next);
    if (!fill) {
      setSelected({ row: range.r0, col: range.c0 });
      setAnchor({ row: lastRow, col: Math.min(visibleCols.length - 1, Math.max(...targets.map(p => p.col))) });
    }
    const notes = [
      fresh.length ? `${fresh.length} ${fresh.length === 1 ? 'tarefa nova criada' : 'tarefas novas criadas'} no fim do cronograma.` : '',
      skipped
        ? `${skipped} ${skipped === 1 ? 'célula calculada, de resumo ou presa ao andamento real ficou' : 'células calculadas, de resumo ou presas ao andamento real ficaram'} como estava${skipped === 1 ? '' : 'm'}.`
        : '',
      outside
        ? `${outside} ${outside === 1 ? 'célula passou' : 'células passaram'} da última coluna visível e ficou${outside === 1 ? '' : 'ram'} de fora.`
        : '',
    ].filter(Boolean);
    if (notes.length) toast({ title: fill ? 'Preenchimento aplicado' : 'Colagem aplicada', description: notes.join(' '), tone: 'info' });
  }
  function commit() {
    if (!editor || committedEditor.current === editor) return true;
    try {
      // O texto digitado está no campo, não no estado: `typed` o junta ao editor na hora de gravar.
      applyCells([typed(editor)]);
      committedEditor.current = editor;
      setEditor(null);
      return true;
    } catch (e) {
      setError((e as Error).message);
      editRef.current?.focus();
      return false;
    }
  }
  function begin(t: PlanTask, key: Col, seed?: string) {
    if (editable(t, key)) {
      setError('');
      const text = raw(t, key);
      // O `<select>` abre no valor atual: a tecla digitada não substitui uma escolha de lista.
      const current =
        key === 'team'
          ? taskTeamIds(t).join(';')
          : key === 'local'
            ? t.localId && knownLocals.has(t.localId)
              ? t.localId
              : ''
            : key === 'constraintType'
              ? constraintOf(t).type
              : text === 'ND'
                ? ''
                : key === 'progress'
                  ? text.replace('%', '')
                  : text;
      const select = SELECT_COLS.includes(key);
      setEditor({
        id: t.id,
        key,
        seeded: seed !== undefined && !select,
        text: select ? current : (seed ?? current),
        calendar: seed === undefined && CALENDAR_COLS.includes(key),
        // A lista de predecessoras abre sempre: digitar já filtra por Id ou nome (04/12/2026, pedido do Jorge).
        list: key === 'links',
      });
    }
  }
  /** Dia escolhido no calendário da célula: grava na hora e devolve o foco à célula, como o Enter. Se a
   * data não passar nas regras da coluna, o editor fica aberto com ela e o erro aparece na faixa vermelha. */
  function pickDate(date: string | undefined, r: number, c: number) {
    if (!editor) return;
    const picked = { ...editor, text: date ? projectDate(date) : '' };
    try {
      applyCells([picked]);
      // O campo some com o editor; o blur que vier dele traz o editor antigo e não pode gravar de novo.
      committedEditor.current = editor;
      setEditor(null);
      focus(r, c);
    } catch (e) {
      setEditor(picked);
      setError((e as Error).message);
      editRef.current?.focus();
    }
  }
  /** Recurso (ou local, desde 11/12/2026) escolhido na lista da célula: grava na hora e devolve o foco à célula,
   * como o calendário das datas. Antes a escolha só valia ao sair da célula (Enter ou clique fora). */
  function pickTeam(value: string, r: number, c: number) {
    if (!editor) return;
    const picked = { ...editor, text: value };
    try {
      applyCells([picked]);
      committedEditor.current = editor;
      setEditor(null);
      focus(r, c);
    } catch (e) {
      setEditor(picked);
      setError((e as Error).message);
      editRef.current?.focus();
    }
  }
  /** "Dividir ao meio" (16/11/2026): volta para tabela e Gantt lado a lado, com a tabela na metade
   * esquerda e o Gantt na direita. Com colunas que não enchem a metade, o "Nome da tarefa" alarga até
   * caber (no máximo 600 px, o limite que as preferências guardam). */
  function splitInHalf() {
    setPresentation('split');
    const area = splitArea.current?.clientWidth;
    if (!area) return;
    const half = Math.max(240, Math.min(2400, Math.round((area - SPLIT_SEPARATOR) / 2)));
    setTableWidth(half);
    const missing = half - (tableTotal + 2);
    if (missing > 0) setWidths(w => ({ ...w, name: Math.min(600, (w.name ?? COLUMN.name.width) + missing) }));
  }
  /** "Imprimir" (botão e Ctrl+P): fecha a célula em digitação, como o salvar, e monta as folhas. A
   * impressão do navegador abre quando as folhas e os logos estão prontos (`useLayoutEffect` abaixo). */
  function openPrint() {
    if (editor && !commit()) return;
    // Navegador que não avisou o fim da impressão anterior: as folhas ainda estão montadas.
    if (printing) return window.print();
    printAsked.current = true;
    setPrinting(true);
  }
  /** XML do Project (MSPDI) com o rascunho como está, inclusive folgas e caminho crítico. */
  function exportXml() {
    try {
      const baseline = baseId
        ? new Map(
            draft.tasks.flatMap(t => {
              const b = baseFor(t.id);
              return b ? [[t.id, { start: b.plannedStart, end: b.plannedEnd }] as const] : [];
            }),
          )
        : undefined;
      const xml = buildMspdi({
        plan,
        tasks: draft.tasks,
        links: draft.links,
        calendar: draft.calendar,
        analysis,
        workName: data.works.find(w => w.id === plan.workId)?.name,
        baseline,
      });
      const url = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${plan.name.replace(/[\\/:*?"<>|]+/g, '-')}.xml`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  /** Apaga o rascunho guardado neste navegador (salvo, descartado). */
  function forgetStoredDraft() {
    pendingWrite.current = null;
    setRecovered(null);
    if (persist)
      try {
        localStorage.removeItem(storageKey);
      } catch {}
  }
  /** Descartar (barra do cronograma e aviso de recuperado): volta ao que está gravado. Com o rascunho
   * limpo, o efeito das atualizações externas recarrega a versão atual do banco. */
  async function discardDraft() {
    const count = changed.length + removed.length;
    if (
      !(await confirm({
        title: 'Descartar todas as alterações não salvas?',
        description: `${count} ${count === 1 ? 'tarefa volta' : 'tarefas voltam'} ao que está gravado${persist ? ', e o rascunho guardado neste navegador é apagado' : ''}.`,
        confirmLabel: 'Descartar',
        cancelLabel: 'Manter rascunho',
        tone: 'danger',
      }))
    )
      return;
    setDraft(original);
    setPast([]);
    setFuture([]);
    setEditor(null);
    failedDraft.current = null;
    setSaveError('');
    forgetStoredDraft();
  }
  /** Rascunho recuperado de um cronograma que mudou depois dele: as alterações passam a ser contadas
   * contra a versão gravada agora, e o salvamento automático volta a gravar (por cima da versão atual). */
  function adoptRecoveredDraft() {
    setOriginal(initial(data, plan));
    setBase(planSnapshot(plan, data.planTasks, data.planDependencies));
    setRecovered(r => (r ? { savedAt: r.savedAt } : r));
  }
  /** Grava o rascunho como está. Sem motivo digitado e sem revisão: o servidor registra "Salvamento
   * automático" no histórico da tarefa. Conflito (o cronograma mudou no sistema por outra pessoa ou em
   * outra aba) para as gravações e abre o aviso com as duas saídas; outra recusa fica na barra, com
   * "Tentar salvar de novo". */
  async function autosave() {
    const sent = draft;
    setBusy(true);
    setSaveError('');
    try {
      await execute({
        type: 'save_plan_revision',
        planId: plan.id,
        expectedSnapshot: base,
        reason: AUTOSAVE_REASON,
        tasks: sent.tasks,
        links: sent.links,
        calendar: sent.calendar,
      });
      sentDraft.current = sent;
      setSaveDone(n => n + 1);
    } catch (e) {
      const message = (e as Error).message;
      if (message.startsWith('Outra pessoa alterou')) {
        setRecovered({ savedAt: new Date().toISOString(), staleHash: hashText(base) });
        // A versão do sistema precisa chegar antes de "Usar sobre a versão atual".
        if (planningContext.state === 'ready') void planningContext.refresh();
      } else {
        failedDraft.current = sent;
        setSaveError(message);
      }
      setBusy(false);
    }
  }
  function retrySave() {
    failedDraft.current = null;
    setSaveError('');
    setRetry(n => n + 1);
  }
  // Assíncrona só por causa da exclusão, que pergunta antes; as outras operações não esperam nada.
  async function structural(kind: 'insert' | 'remove' | 'indent' | 'outdent' | 'link' | 'unlink') {
    if (!canEdit || filtering) return;
    const next = structuredClone(draft);
    const at = activeIndex;
    if (kind === 'insert') {
      // A linha nova entra abaixo da selecionada (no fim, sem seleção) e já abre o nome para digitar.
      if (editor && !commit()) return;
      try {
        stageInserted(insertBelow(draft, at), at >= 0 ? selected.row + 1 : rows.length);
      } catch (e) {
        setError((e as Error).message);
      }
      return;
    } else if (kind === 'link' || kind === 'unlink') {
      // Resumo entra como uma tarefa a mais (16/11/2026), menos quando subtarefas dele também estão
      // na seleção: aí quem se liga são as subtarefas, como antes, e o resumo fica de fora.
      const range = rows.slice(bounds.r0, bounds.r1 + 1);
      const numbers = range.map(t => roll.get(t.id)!.number);
      const chosen = range.filter((t, i) => !roll.get(t.id)!.summary || !numbers.some(n => n.startsWith(`${numbers[i]}.`)));
      const ids = new Set(chosen.map(t => t.id));
      if (kind === 'link') {
        if (chosen.length < 2) {
          setError('Selecione duas ou mais tarefas (Shift+setas) para vincular.');
          return;
        }
        for (let i = 1; i < chosen.length; i++)
          if (!next.links.some(l => l.predecessorId === chosen[i - 1].id && l.successorId === chosen[i].id))
            next.links.push({
              id: crypto.randomUUID(),
              ...stamp(),
              predecessorId: chosen[i - 1].id,
              successorId: chosen[i].id,
              type: 'TI',
              lagDays: 0,
              lagBusiness: true,
            });
      } else
        next.links =
          chosen.length > 1
            ? next.links.filter(l => !(ids.has(l.predecessorId) && ids.has(l.successorId)))
            : next.links.filter(l => !ids.has(l.predecessorId) && !ids.has(l.successorId));
    } else if (at >= 0) {
      if (kind === 'remove') {
        // Exclui todas as linhas do intervalo selecionado (Shift+clique ou Shift+setas), cada uma com
        // os subitens, numa pergunta só e num passo só do desfazer (16/11/2026).
        const picked = rows.slice(bounds.r0, Math.min(bounds.r1, rows.length - 1) + 1);
        const out = removeTasks(
          next.tasks,
          next.links,
          picked.map(t => t.id),
        );
        const subitems = out.removed.length - out.roots.length;
        const sub = subitems ? ` e ${subitems} ${subitems === 1 ? 'subitem' : 'subitens'}` : '';
        const ok = await confirm({
          title: out.roots.length === 1 ? `Excluir “${out.roots[0].name}”${sub}?` : `Excluir ${out.roots.length} tarefas${sub}?`,
          description: (
            <>
              {out.roots.length > 1 && (
                <ul className="mb-2 max-h-48 list-disc overflow-auto pl-5">
                  {out.roots.slice(0, 8).map(t => (
                    <li key={t.id}>
                      {next.tasks.indexOf(t) + 1} · {t.name}
                    </li>
                  ))}
                  {out.roots.length > 8 && <li className="list-none">e mais {out.roots.length - 8}</li>}
                </ul>
              )}
              A exclusão é salva sozinha em seguida. Dá para desfazer com Ctrl+Z.
            </>
          ),
          confirmLabel: 'Excluir',
          tone: 'danger',
        });
        if (!ok) return;
        next.tasks = out.tasks;
        next.links = out.links;
        // A seleção e o foco ficam na linha que subiu para o lugar da primeira excluída (ou na última que
        // sobrou), para o teclado continuar na grade depois do Delete.
        const gone = new Set(out.removed.map(t => t.id));
        const cell = { row: Math.max(0, Math.min(bounds.r0, rows.filter(t => !gone.has(t.id)).length - 1)), col: selected.col };
        setSelected(cell);
        setAnchor(cell);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => gridRef.current?.querySelector<HTMLElement>(`[data-pos="${cell.row}:${cell.col}"]`)?.focus()),
        );
      } else {
        // Recuo e seu inverso agem no intervalo selecionado (Shift+setas ou Shift+clique), da primeira
        // linha ao fim da subárvore da última, numa só entrada do desfazer.
        const first = draft.tasks.indexOf(rows[bounds.r0]),
          last = draft.tasks.indexOf(rows[Math.min(bounds.r1, rows.length - 1)]);
        const shifted = shiftLevels(next.tasks, first, last, kind === 'indent' ? 1 : -1, next.links);
        if (shifted.error) {
          setError(shifted.error);
          return;
        }
        next.tasks = shifted.tasks;
        next.links = shifted.links;
        if (shifted.dropped)
          toast({
            title: shifted.dropped === 1 ? '1 vínculo saiu' : `${shifted.dropped} vínculos saíram`,
            description: 'Um resumo não se vincula às próprias subtarefas nem recebe vínculo no término (TT ou IT), como no Project.',
            tone: 'info',
          });
        // Recuo para dentro de um resumo recolhido: abre o resumo, senão o bloco sumiria da vista; a
        // seleção desce o tanto de linhas que apareceram antes dela.
        if (kind === 'indent') {
          let p = first - 1;
          while (p >= 0 && next.tasks[p].level >= next.tasks[first].level) p--;
          if (p >= 0 && folded.includes(next.tasks[p].id)) {
            const open = folded.filter(id => id !== next.tasks[p].id);
            const shift = unfoldedRows(next.tasks, open).findIndex(t => t.id === rows[bounds.r0].id) - bounds.r0;
            setFolded(open);
            setSelected(s => ({ ...s, row: s.row + shift }));
            setAnchor(a => ({ ...a, row: a.row + shift }));
          }
        }
      }
    } else return;
    try {
      next.tasks = scheduleTasks(next.tasks, next.links, next.calendar);
      stage(next);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  /** As linhas que o arrasto ou o Alt+Shift+↑/↓ levam (índices em `draft.tasks`): o intervalo selecionado
   * quando a linha pega está nele; senão, só ela. */
  function rowBlock(row: number): { from: number; to: number } {
    const range = row >= bounds.r0 && row <= bounds.r1;
    const first = range ? bounds.r0 : row,
      last = range ? Math.min(bounds.r1, rows.length - 1) : row;
    return { from: draft.tasks.indexOf(rows[first]), to: draft.tasks.indexOf(rows[last]) };
  }
  /** Move as linhas `from` a `to` (com as subtarefas) para perto da linha `targetId`, pelo arrasto na coluna
   * Id ou pelo Alt+Shift+↑/↓ (02/12/2026): reagenda, entra como um passo do desfazer, é salvo sozinho e a
   * seleção acompanha as linhas. */
  function moveRows(from: number, to: number, targetId: string, edge: 'before' | 'after', intoSummary: boolean) {
    if (!canEdit || filtering) return;
    if (editor && !commit()) return;
    const out = moveTasks(
      draft.tasks,
      from,
      to,
      draft.tasks.findIndex(t => t.id === targetId),
      edge,
      draft.links,
      intoSummary,
    );
    if (out.error) {
      setError(out.error);
      return;
    }
    if (!out.moved) return;
    let next: Draft;
    try {
      next = { ...draft, tasks: scheduleTasks(out.tasks, out.links, draft.calendar), links: out.links };
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    stage(next);
    if (out.dropped)
      toast({
        title: out.dropped === 1 ? '1 vínculo saiu' : `${out.dropped} vínculos saíram`,
        description: 'Um resumo não se vincula às próprias subtarefas nem recebe vínculo no término (TT ou IT), como no Project.',
        tone: 'info',
      });
    const shown = unfoldedRows(next.tasks, folded);
    const first = shown.findIndex(t => t.id === draft.tasks[from].id),
      last = shown.findIndex(t => t.id === draft.tasks[to].id);
    if (first < 0 || last < 0) return;
    setAnchor(a => ({ ...a, row: first }));
    setSelected(s => ({ ...s, row: last }));
    const col = selected.col;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => gridRef.current?.querySelector<HTMLElement>(`[data-pos="${last}:${col}"]`)?.focus()),
    );
  }
  /** Alt+Shift+↑/↓ e os botões de subir e descer: as linhas selecionadas andam uma posição (`stepTarget`). */
  function stepRows(delta: -1 | 1) {
    if (!canEdit || filtering || !active) return;
    const r1 = Math.min(bounds.r1, rows.length - 1);
    const step = stepTarget(rows, bounds.r0, r1, delta, folded);
    if (step) moveRows(draft.tasks.indexOf(rows[bounds.r0]), draft.tasks.indexOf(rows[r1]), step.id, step.edge, step.intoSummary);
  }
  /** "Ordenar por início" (02/12/2026): cada grupo em ordem de início, como o "Classificar por Data de
   * início" do Project com a estrutura de tópicos mantida. Pergunta antes, porque mexe na ordem do
   * cronograma inteiro; a seleção fica na mesma tarefa. */
  async function sortRows() {
    if (!canEdit || filtering) return;
    if (editor && !commit()) return;
    const base = draft;
    const sorted = sortByStart(
      base.tasks,
      t => roll.get(t.id)?.plannedStart ?? t.plannedStart,
      t => roll.get(t.id)?.plannedEnd ?? t.plannedEnd,
    );
    if (sorted.every((t, i) => t.id === base.tasks[i].id)) {
      toast({ title: 'As tarefas já estão em ordem de início', tone: 'info' });
      return;
    }
    const ok = await confirm({
      title: 'Ordenar as tarefas por início?',
      description: (
        <>
          Em cada grupo, as linhas ficam em ordem de data de início (no empate, a que termina antes vem primeiro), como o “Classificar por
          Data de início” do Project. Os grupos continuam os mesmos, e as datas e os vínculos não mudam: só a posição das linhas e o Id. A
          nova ordem é salva sozinha em seguida. Dá para desfazer com Ctrl+Z.
        </>
      ),
      confirmLabel: 'Ordenar',
    });
    if (!ok) return;
    const activeId = active?.id;
    let next: Draft;
    try {
      next = { ...base, tasks: scheduleTasks(sorted, base.links, base.calendar) };
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    stage(next);
    const row = unfoldedRows(next.tasks, folded).findIndex(t => t.id === activeId);
    if (row >= 0) {
      setSelected(s => ({ ...s, row }));
      setAnchor(a => ({ ...a, row }));
    }
  }
  function editorKey(e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>, r: number, c: number) {
    e.stopPropagation();
    // Alt+↓ abre e fecha o calendário da célula de data e a lista de predecessoras, como a lista suspensa do Project.
    // O editor novo leva o texto que está no campo (`typed`): abrir ou fechar a lista não desfaz o que foi digitado.
    if (e.altKey && e.key === 'ArrowDown' && editor && CALENDAR_COLS.includes(editor.key)) {
      e.preventDefault();
      setEditor({ ...typed(editor), calendar: !editor.calendar });
      return;
    }
    if (e.altKey && e.key === 'ArrowDown' && editor?.key === 'links') {
      e.preventDefault();
      setEditor({ ...typed(editor), list: !editor.list });
      return;
    }
    // Setas e o Enter sobre uma tarefa marcada pelas setas ficam com a lista de predecessoras.
    if (editor?.list && linkListRef.current?.key(e)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      committedEditor.current = editor;
      setEditor(null);
      setError('');
      focus(r, c);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!editor) return;
      // Na última linha, Enter grava a célula e já cria a próxima tarefa, para digitar uma atrás da
      // outra; nas demais, desce uma linha como numa planilha.
      if (r === rows.length - 1 && canEdit && !filtering) {
        try {
          const committed = committedEditor.current === editor ? draft : applyCellsTo(draft, [typed(editor)]);
          const at = committed.tasks.findIndex(t => t.id === editor.id);
          stageInserted(insertBelow(committed, at), r + 1);
        } catch (err) {
          setError((err as Error).message);
          editRef.current?.focus();
        }
        return;
      }
      if (commit()) focus(r + 1, c);
      return;
    }
    if (e.key !== 'Tab') return;
    e.preventDefault();
    if (!commit()) return;
    const next = c + (e.shiftKey ? -1 : 1),
      row = r + (next < 0 ? -1 : next >= visibleCols.length ? 1 : 0);
    if (row >= 0 && row < rows.length) {
      focus(row, (next + visibleCols.length) % visibleCols.length);
      return;
    }
    const targets = Array.from(
      document.querySelectorAll<HTMLElement>(
        'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,a[href]',
      ),
    ).filter(el => !gridRef.current?.contains(el) && el.getClientRects().length);
    const target = e.shiftKey
      ? targets.filter(el => !!(el.compareDocumentPosition(gridRef.current!) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1)
      : targets.find(el => !!(el.compareDocumentPosition(gridRef.current!) & Node.DOCUMENT_POSITION_PRECEDING));
    requestAnimationFrame(() => target?.focus());
  }
  const show = (key: string, v: unknown) =>
    key === 'constraintType'
      ? (CONSTRAINT_LABELS[(v || 'ASAP') as ConstraintType] ?? String(v))
      : key === 'timeline'
        ? v
          ? 'Sim'
          : 'Não'
        : v === undefined || v === null || v === ''
          ? '—'
          : ['plannedStart', 'plannedEnd', 'anchorStart', 'constraintDate', 'deadline', 'actualStart', 'actualEnd'].includes(key)
            ? projectDate(String(v))
            : key === 'duration'
              ? formatDuration(v as TaskDuration)
              : key === 'teamId'
                ? teamLabel(String(v)) || '—'
                : key === 'extraTeamIds'
                  ? (v as string[]).map(id => teamLabel(id)).join('; ') || '—'
                  : key === 'localId'
                    ? localName(String(v)) || '(local excluído)'
                    : key === 'progress'
                      ? `${v}%`
                      : String(v);

  // Memorizado desde 22/12/2026: as linhas do Gantt dependem dele, e um caminho novo a cada render as refazia.
  const activeId = active?.id;
  const path = useMemo(
    () => (showPath && activeId ? taskPath(activeId, draft.links, analysis.info) : undefined),
    [showPath, activeId, draft.links, analysis],
  );
  const pathRole = (id: string): GanttRow['pathRole'] =>
    !path
      ? undefined
      : id === activeId
        ? 'selected'
        : path.driving.has(id)
          ? 'driving'
          : path.predecessors.has(id)
            ? 'predecessor'
            : path.driven.has(id)
              ? 'driven'
              : path.successors.has(id)
                ? 'successor'
                : undefined;
  const ganttRows: GanttRow[] = useMemo(
    () => [
      ...(planRow
        ? [
            {
              id: PLAN_ROW,
              name: plan.name,
              summary: true,
              milestone: false,
              level: -1,
              start: planRow.start,
              end: planRow.end,
              progress: planRow.progress,
              actualStart: planRow.actualStart,
              actualEnd: planRow.actualEnd,
              baseStart: baseId ? planRow.baseStart : undefined,
              baseEnd: baseId ? planRow.baseEnd : undefined,
              critical: anyCritical,
              lateFinish: analysis.projectFinish,
            },
          ]
        : []),
      ...rows.map(t => {
        const v = roll.get(t.id)!;
        const bv = baseFor(t.id);
        const ai = info(t.id);
        return {
          id: t.id,
          name: t.name,
          summary: v.summary,
          milestone: v.milestone,
          level: t.level,
          start: v.plannedStart,
          end: v.plannedEnd,
          progress: v.progress,
          actualStart: v.actualStart,
          actualEnd: v.actualEnd,
          baseStart: bv?.plannedStart,
          baseEnd: bv?.plannedEnd,
          outOfWindow: outOfWindow(t.id),
          critical: ai?.critical,
          deadline: v.summary ? undefined : t.deadline,
          deadlineMissed: ai?.deadlineMissed,
          lateFinish: ai?.lateFinish,
          totalSlack: ai?.totalSlack,
          freeSlack: ai?.freeSlack,
          conflict: ai?.conflict,
          pathRole: pathRole(t.id),
          startEdge: ai?.edges.earlyStart,
          endEdge: ai?.edges.earlyFinish,
          stop: ai?.stop,
          resume: ai?.resume,
          lateFinishEdge: ai?.edges.lateFinish,
          // Tarefa em dias corridos encaixa em qualquer dia ao arrastar; as demais, em dia útil.
          // A mesma regra do esticar (`resizeTask`): a dica do arrasto e a duração gravada batem.
          elapsed: !v.summary && elapsedOf(t),
          resourceLabel: v.summary ? undefined : resourceNames(t) || undefined,
        };
      }),
    ],
    // Até 22/12/2026 esta lista nunca ficava guardada, porque `rows`, `path` e `teams` eram novos a cada render.
    // Agora fica, e por isso as dependências têm de cobrir tudo o que o bloco lê pelas funções: `baseFor`
    // (linha de base), `outOfWindow` (janela), `pathRole` (caminho e linha ativa) e `resourceNames` (equipes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, roll, planRow, plan.name, baseId, anyCritical, baselineBySource, baselineRoll, analysis, path, activeId, teams, win],
  );
  // A mesma escala que o Gantt desenha: converte a rolagem dele em dias para a Linha do Tempo e o
  // "Rolar até a tarefa".
  const chartRange = useMemo(() => ganttRange(ganttRows, win, zoom, { showSlack }), [ganttRows, win, zoom, showSlack]);
  // "Semana a semana": a escala do Gantt vai até a segunda-feira da semana escolhida, com dois dias de margem.
  const weekShown = isWeekRange(range);
  function showWeek(week: DateRange) {
    weekScroll.current = week.from;
    setRange(week);
    setSelected({ row: 0, col: selected.col });
    setAnchor({ row: 0, col: selected.col });
  }
  useEffect(() => {
    const monday = weekScroll.current,
      chart = chartScroll.current;
    if (!monday) return;
    weekScroll.current = null;
    if (chart) chart.scrollLeft = Math.max(0, dateX(monday, chartRange.start, zoom) - 2 * GANTT_DAY_PX[zoom]);
  });
  const timelineItems: TimelineItem[] = useMemo(
    () =>
      draft.tasks
        .filter(t => t.timeline)
        .map(t => {
          const v = roll.get(t.id)!;
          const ai = analysis.info.get(t.id);
          return {
            id: t.id,
            name: t.name,
            start: v.plannedStart,
            end: v.plannedEnd,
            startEdge: ai?.edges.earlyStart,
            endEdge: ai?.edges.earlyFinish,
            milestone: v.milestone,
            summary: v.summary,
            progress: v.progress,
            critical: ai?.critical,
          };
        }),
    [draft.tasks, roll, analysis],
  );
  const ganttLinks: GanttLink[] = useMemo(
    () =>
      draft.links.map(l => ({
        id: l.id,
        from: l.predecessorId,
        to: l.successorId,
        type: l.type,
        driving: analysis.info.get(l.successorId)?.driverIds.includes(l.predecessorId),
      })),
    [draft.links, analysis],
  );
  const outside = useMemo(
    () =>
      draft.tasks.filter(t => {
        const v = roll.get(t.id)!;
        return !v.summary && (v.plannedEnd < win.start || v.plannedStart > win.end);
      }).length,
    [draft.tasks, roll, win],
  );
  const normalized = useMemo(() => {
    // A tarefa gravada de cada id, numa passada só: a busca por tarefa varria o plano inteiro a cada uma.
    const raw = firstBy(stored(data, plan).tasks, r => r.id);
    return original.tasks.filter(t => JSON.stringify(t) !== JSON.stringify(raw.get(t.id))).length;
  }, [data, plan, original]);
  const tableTotal = visibleCols.reduce((n, c) => n + (widths[c.key] ?? c.width), 0);
  // As linhas fixas da área de trabalho mudam com a visão, a Linha do Tempo e os avisos.
  const workspaceRows = `${view}:${showTimeline}:${!!error}:${normalized > 0}:${outside > 0}:${fullScreen}`;
  /* A "mesa" do cronograma — Linha do Tempo, visão e barra de status — tem a altura de uma tela inteira,
   * abaixo da barra fixa da trilha: rolando a página até ela, a tabela e o Gantt ocupam a tela toda, e as
   * barras de ferramentas de cima (título, comandos, Exibir, filtros e avisos) ficam acima, fora da
   * conta (08/11/2026, a pedido do usuário: "deve ser do tamanho de toda a tela"). Antes, a área de
   * trabalho inteira, barras incluídas, cabia do lugar dela até o pé da janela, e num notebook a tabela
   * ficava com umas dez linhas. A altura é fixa enquanto a janela não muda: esconder as linhas Exibir e
   * de filtros ao trocar de visão não mexe na mesa. Em janela baixa demais, a visão fica com pelo menos
   * MIN_VIEW. */
  useEffect(() => {
    const node = workspaceRef.current;
    if (!node) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rows = Array.from(node.children) as HTMLElement[];
        const sum = (list: HTMLElement[]) =>
          list.reduce((n, el) => (el === viewArea.current ? n : n + el.getBoundingClientRect().height), 0);
        // A mesa começa na Linha do Tempo (ou na visão, com a faixa escondida).
        const start = rows.findIndex(el => el === viewArea.current || el.dataset.workspaceStage !== undefined);
        const head = sum(rows.slice(0, Math.max(0, start))),
          stage = sum(rows.slice(Math.max(0, start)));
        // A página rola num contêiner do layout, não na janela; na tela cheia, rola a camada que cobre a página.
        const scroller = fullScreen ? fullScreenArea.current : scrollParent(node);
        const height = scroller ? scroller.clientHeight : window.innerHeight;
        // A barra da trilha é fixa no topo do contêiner e cobre a área de trabalho quando a página rola.
        const cover = scroller
          ? Array.from(scroller.children).reduce(
              (n, el) => (getComputedStyle(el).position === 'sticky' ? n + el.getBoundingClientRect().height : n),
              0,
            )
          : 0;
        const screen = height - cover - 16;
        const next = Math.round(head + Math.max(stage + MIN_VIEW, screen));
        setFit(f => (f === next ? f : next));
        // Ao entrar na tela cheia, a camada rola até a mesa: a tabela e o Gantt ocupam a tela; as barras ficam acima.
        if (fullScreen && toStage.current) {
          toStage.current = false;
          requestAnimationFrame(() => {
            if (fullScreenArea.current) fullScreenArea.current.scrollTop = head;
          });
        }
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const el of Array.from(node.children)) if (el !== viewArea.current) observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [workspaceRows, fullScreen]);

  /* Tela cheia: a área de trabalho (barras, Linha do Tempo, visão e barra de status) passa a cobrir a
   * página, sem a lateral e a barra de cima, e o navegador some com as bordas dele. A mesa (Linha do
   * Tempo, visão e barra de status) fica do tamanho da tela, como na página, e a camada abre rolada até
   * ela; as barras de ferramentas ficam acima, a uma rolagem. A cobertura é feita
   * aqui, e não pela tela cheia do navegador num elemento: o calendário, a lista de predecessoras, os
   * avisos e os diálogos são desenhados no body e sumiriam. Sair da tela cheia do navegador (Esc) também
   * sai daqui; sem a do navegador (recusada, como no iPad), o botão sai. */
  useEffect(() => {
    if (!fullScreen) return;
    const leave = () => {
      if (!document.fullscreenElement) setFullScreen(false);
    };
    document.addEventListener('fullscreenchange', leave);
    return () => {
      document.removeEventListener('fullscreenchange', leave);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [fullScreen]);
  function toggleFullScreen() {
    if (editor && !commit()) return;
    if (!fullScreen) {
      toStage.current = true;
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
    setFullScreen(!fullScreen);
  }

  /** Edição vinda de fora da grade (Gantt, Planejador de Equipe, Informações da tarefa): o erro vai
   * para a mesma faixa de aviso da grade. */
  function attempt(action: () => void) {
    try {
      action();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  /** "Rolar até a Tarefa" do Project (Ctrl+Shift+F5): a escala do Gantt vai até o começo da barra e,
   * se a linha estiver fora da vista, a rolagem vertical a traz para o terço de cima. Sem Gantt (só
   * a tabela), só a rolagem vertical. */
  function scrollToTask(id = active?.id) {
    const index = id ? ganttRows.findIndex(r => r.id === id) : -1;
    if (index < 0) return;
    const chart = chartScroll.current;
    if (chart) {
      const row = ganttRows[index];
      const left = row.milestone ? milestoneX(row.start, chartRange.start, zoom) : dateX(row.start, chartRange.start, zoom);
      chart.scrollLeft = Math.max(0, left - 2 * GANTT_DAY_PX[zoom] - 24);
    }
    const body = chart ?? tableScroll.current;
    if (!body) return;
    // A tabela tem a linha 0 no `tbody`, como o Gantt: a mesma conta vale para as duas.
    const top = index * metrics.row,
      height = body.clientHeight - metrics.head;
    if (top < body.scrollTop || top + metrics.row > body.scrollTop + height) body.scrollTop = Math.max(0, top - height / 3);
  }
  /** Seleção compartilhada entre as visões: a linha da tabela é a fonte. Tarefa escondida por resumo
   * recolhido ou por filtro reaparece (os resumos acima dela abrem, o filtro sai) e já fica
   * selecionada; `scroll` rola o Gantt até a barra dela — na hora, se ela já está na tela, ou
   * depois da pintura que a mostra. */
  function selectTask(id: string, scroll = false) {
    if (id === PLAN_ROW || (editor && !commit())) return;
    let r = rows.findIndex(t => t.id === id);
    if (r >= 0) {
      if (scroll) scrollToTask(id);
    } else {
      const at = draft.tasks.findIndex(t => t.id === id);
      if (at < 0) return;
      const ancestors = new Set<string>();
      for (let i = at - 1, level = draft.tasks[at].level; i >= 0 && level > 0; i--)
        if (draft.tasks[i].level < level) {
          ancestors.add(draft.tasks[i].id);
          level = draft.tasks[i].level;
        }
      const open = folded.filter(x => !ancestors.has(x));
      setFolded(open);
      if (filtering) {
        setQuery('');
        setStatus('all');
        setTeam('');
        setLocalFilter('');
        setRange({ from: '', to: '' });
      }
      // Sem filtro, as linhas da tabela são as que nenhum resumo recolhido esconde.
      r = unfoldedRows(draft.tasks, open).findIndex(t => t.id === id);
      if (r < 0) return;
      if (scroll) pendingScroll.current = id;
    }
    setSelected({ row: r, col: selected.col });
    setAnchor({ row: r, col: selected.col });
  }
  // A rolagem pedida para uma linha que só aparece nesta pintura: o DOM já tem a linha.
  useEffect(() => {
    const id = pendingScroll.current;
    if (!id) return;
    pendingScroll.current = null;
    scrollToTask(id);
  });
  /** Linhas selecionadas (intervalo de Shift+setas), em ordem; sem tabela, só a ativa. */
  const selectedTasks = active ? rows.slice(bounds.r0, bounds.r1 + 1) : [];
  const onTimeline = !!active?.timeline;
  /** "Adicionar à Linha do Tempo" / "Remover da Linha do Tempo": muda o rascunho como qualquer edição. */
  function setTimeline(ids: string[], on: boolean) {
    if (!canEdit || !ids.length) return;
    const base = latest(),
      chosen = new Set(ids);
    if (base.tasks.every(t => !chosen.has(t.id) || !!t.timeline === on)) return;
    stage({ ...base, tasks: base.tasks.map(t => (chosen.has(t.id) ? withTimeline(t, on) : t)) });
  }
  const summaryOf = (id: string) => !!roll.get(id)?.summary;
  /** As tarefas que podem ser predecessoras de `taskId`: fora a própria, as subtarefas dela e os resumos
   * acima (vínculo recusado pelo motor). Servem às Informações da tarefa e à lista da coluna Predecessoras. */
  function linkOptions(taskId: string): LinkOption[] {
    const own = roll.get(taskId)?.number ?? '';
    return draft.tasks.flatMap((t, i) => {
      const other = roll.get(t.id)?.number ?? '';
      return t.id === taskId || other.startsWith(`${own}.`) || own.startsWith(`${other}.`)
        ? []
        : [{ number: i + 1, name: t.name, summary: summaryOf(t.id), level: t.level }];
    });
  }
  /** Arrastar a barra (Gantt ou Planejador de Equipe): é digitar o início na célula, que grava "Não
   * iniciar antes de" nessa data. */
  function moveTask(id: string, start: string) {
    if (id === PLAN_ROW) return;
    if (summaryOf(id)) return setError('Resumo não se arrasta: as datas vêm das subtarefas.');
    attempt(() => applyCells([{ id, key: 'start', text: start }]));
  }
  /** Esticar a ponta direita da barra: a duração passa a caber até o novo término, nos dias úteis do
   * calendário (ou corridos, se a tarefa é medida em corridos ou não tem duração, como o motor
   * conta; em horas, continua em horas). A tarefa dividida conta só o trabalhado: do início ao dia
   * em que parou mais da retomada ao novo término, sem a interrupção — a mesma conta da dica do
   * Gantt. Não cria restrição: é o mesmo que digitar a duração. */
  function resizeTask(id: string, end: string) {
    if (id === PLAN_ROW) return;
    const base = latest(),
      t = base.tasks.find(x => x.id === id);
    if (!t) return;
    if (summaryOf(id)) return setError('Resumo não se estica: as datas vêm das subtarefas.');
    attempt(() => {
      const business = !elapsedOf(t);
      const split = splitOf(t, info(id));
      const days =
        split && end >= split.resume
          ? countedDays(t.plannedStart, split.stop, business, base.calendar) + countedDays(split.resume, end, business, base.calendar)
          : countedDays(t.plannedStart, end, business, base.calendar);
      if (!days) throw new Error('Período sem dia de trabalho.');
      const duration: TaskDuration = !business
        ? { value: days, unit: 'dd' }
        : t.duration?.unit === 'h'
          ? { value: days * base.calendar.hoursPerDay, unit: 'h' }
          : { value: days, unit: 'd' };
      applyCells([{ id, key: 'duration', text: formatDuration(duration) }]);
    });
  }
  /** Arrastar dentro da barra para o lado: o % concluída, com as regras de datas reais da célula. */
  function progressTask(id: string, progress: number) {
    if (id === PLAN_ROW) return;
    attempt(() => applyCells([{ id, key: 'progress', text: String(Math.round(Math.min(100, Math.max(0, progress)))) }]));
  }
  /** Ligar uma barra a outra: vínculo Término-Início, escrito na coluna Predecessoras da sucessora
   * como se fosse digitado — o ciclo é recusado com a mesma mensagem da coluna. */
  function linkTasks(fromId: string, toId: string) {
    if (fromId === toId || fromId === PLAN_ROW || toId === PLAN_ROW) return;
    const base = latest();
    if (base.links.some(l => l.predecessorId === fromId && l.successorId === toId)) return;
    const number = base.tasks.findIndex(t => t.id === fromId) + 1;
    const current = linkText(base.tasks, base.links, toId);
    attempt(() => applyCells([{ id: toId, key: 'links', text: current ? `${current};${number}` : String(number) }]));
  }
  /** Planejador de Equipe: soltar a tarefa na linha de outra equipe (ou em "Não atribuídas"). */
  function assignTeam(id: string, teamId: string | undefined, fromTeamId?: string) {
    // Tarefa com mais de um recurso: sai o recurso da linha de onde ela veio e entra o novo; os outros ficam.
    const current = taskTeamIds(latest().tasks.find(t => t.id === id) ?? {});
    const next =
      fromTeamId && current.includes(fromTeamId) && current.length > 1
        ? current.flatMap(c => (c === fromTeamId ? (teamId ? [teamId] : []) : [c]))
        : teamId
          ? [teamId]
          : [];
    attempt(() => applyCells([{ id, key: 'team', text: [...new Set(next)].join(';') }]));
  }
  function openInfo(id: string, tab?: TaskInfoTab) {
    if (id === PLAN_ROW || !draft.tasks.some(t => t.id === id)) return;
    if (editor && !commit()) return;
    // Quem abriu (célula, barra, bloco do Planejador, botão) recebe o foco de volta ao fechar.
    infoOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    selectTask(id);
    setInfoOpen({ id, tab });
  }
  // O que o Gantt chama de volta. As funções acima são refeitas a cada render (leem o rascunho, a seleção, o
  // editor aberto), e entregues direto ao Gantt o obrigavam a se redesenhar inteiro a cada render da grade,
  // mesmo sem nada dele ter mudado (22/12/2026). O Gantt recebe estas, que nunca mudam e chamam a versão mais
  // recente, guardada depois de cada pintura: a mesma que ele receberia como propriedade.
  const ganttActions = useRef({ selectTask, openInfo, moveTask, resizeTask, progressTask, linkTasks });
  useLayoutEffect(() => {
    ganttActions.current = { selectTask, openInfo, moveTask, resizeTask, progressTask, linkTasks };
  });
  const onGanttSelect = useCallback((id: string) => ganttActions.current.selectTask(id), []);
  const onGanttOpen = useCallback((id: string) => ganttActions.current.openInfo(id), []);
  const onGanttMove = useCallback((id: string, start: string) => ganttActions.current.moveTask(id, start), []);
  const onGanttResize = useCallback((id: string, end: string) => ganttActions.current.resizeTask(id, end), []);
  const onGanttProgress = useCallback((id: string, progress: number) => ganttActions.current.progressTask(id, progress), []);
  const onGanttLink = useCallback((fromId: string, toId: string) => ganttActions.current.linkTasks(fromId, toId), []);
  const onGanttScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => sync(e.currentTarget, tableScroll.current), []);
  function closeInfo() {
    setInfoOpen(null);
    const opener = infoOpener.current;
    infoOpener.current = null;
    // Depois que o diálogo sai da tela: o foco volta a quem o abriu e, se esse elemento sumiu (a linha
    // foi refeita), à célula selecionada da grade.
    requestAnimationFrame(() => {
      if (opener?.isConnected && opener !== document.body) opener.focus();
      else if (view === 'gantt') focus(selected.row, selected.col);
    });
  }
  /** Valores do diálogo a partir da linha, no mesmo texto que a grade mostra. */
  function infoValues(t: PlanTask): TaskInfoValues {
    const v = roll.get(t.id)!;
    const c = constraintOf(t);
    return {
      name: t.name,
      duration: durationText(t),
      progress: String(Math.round(v.progress)),
      start: v.plannedStart,
      end: v.plannedEnd,
      timeline: !!t.timeline,
      predecessors: draft.links
        .filter(l => l.successorId === t.id)
        .map(l => ({
          number: String(draft.tasks.findIndex(p => p.id === l.predecessorId) + 1),
          type: l.type,
          lag: l.lagDays ? String(l.lagDays) : '',
          lagBusiness: l.lagBusiness,
        })),
      teamIds: taskTeamIds(t).join(';'),
      localId: t.localId && knownLocals.has(t.localId) ? t.localId : '',
      constraintType: v.summary ? 'ASAP' : c.type,
      constraintDate: c.date ?? '',
      deadline: t.deadline ?? '',
      notes: t.notes ?? '',
    };
  }
  /** OK do diálogo: todas as células de uma vez, mais a Linha do Tempo, num passo só do desfazer. */
  function applyInfo(id: string, changes: TaskInfoChange[], timeline: boolean): string | undefined {
    if (!canEdit) return 'Libere a edição da grade para alterar a tarefa.';
    try {
      const base = latest();
      let next = changes.length
        ? applyCellsTo(
            base,
            changes.map(c => ({ id, key: c.key, text: c.text })),
          )
        : base;
      const task = next.tasks.find(t => t.id === id);
      if (task && !!task.timeline !== timeline)
        next = { ...next, tasks: next.tasks.map(t => (t.id === id ? withTimeline(t, timeline) : t)) };
      if (next !== base) stage(next);
      return undefined;
    } catch (e) {
      return (e as Error).message;
    }
  }
  function switchView(next: View) {
    if (next === view || (editor && !commit())) return;
    setView(next);
  }
  /** Ctrl+Z (Cmd+Z) desfaz e Ctrl+Y (Shift+Cmd+Z) refaz em qualquer ponto da tela: na grade, na barra
   * do Gantt ou no bloco do Planejador depois de arrastar, num botão. Campo de texto e lista ficam com
   * o desfazer deles, e com um diálogo aberto o rascunho não muda por baixo dele. */
  function screenKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const key = e.key.toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || e.altKey || (key !== 'z' && key !== 'y') || e.defaultPrevented) return;
    const target = e.target as HTMLElement;
    if (editor || infoOpen || target.isContentEditable || target.closest('input, textarea, select, dialog')) return;
    e.preventDefault();
    if (!canEdit) return;
    if (key === 'y' || e.shiftKey) redo();
    else undo();
  }
  function keyDown(e: React.KeyboardEvent, t: PlanTask, r: number, c: number) {
    if (editor) return;
    const cmd = e.ctrlKey || e.metaKey;
    // Shift+F2 abre as Informações da tarefa, como no Project.
    if (e.shiftKey && !cmd && e.key === 'F2') {
      e.preventDefault();
      openInfo(t.id, INFO_TAB[visibleCols[c].key]);
      return;
    }
    // Ctrl+Shift+F5: "Rolar até a Tarefa".
    if (cmd && e.shiftKey && e.key === 'F5') {
      e.preventDefault();
      scrollToTask(t.id);
      return;
    }
    // Ctrl+Z e Ctrl+Y sobem até `screenKey`, que vale para a tela inteira.
    if (cmd && e.key === 'F2') {
      e.preventDefault();
      structural(e.shiftKey ? 'unlink' : 'link');
      return;
    }
    if (e.key === 'Insert') {
      e.preventDefault();
      structural('insert');
      return;
    }
    // Delete (ou o Backspace do Mac) com a seleção no Id ou no Nome exclui as tarefas selecionadas,
    // como o Delete no nome da tarefa do Project; pergunta antes. Nas outras colunas não faz nada.
    if (
      (e.key === 'Delete' || e.key === 'Backspace') &&
      !cmd &&
      !e.altKey &&
      visibleCols.slice(bounds.c0, bounds.c1 + 1).some(col => col.key === 'id' || col.key === 'name')
    ) {
      e.preventDefault();
      structural('remove');
      return;
    }
    // Alt+Shift+↑/↓ (ou Cmd/Ctrl+Alt+↑/↓) sobe ou desce as linhas selecionadas uma posição (02/12/2026).
    if (e.altKey && (e.shiftKey || cmd) && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      stepRows(e.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    // Alt+Shift+setas é o atalho do Project; Cmd/Ctrl+Alt+setas, o pedido pela equipe no Mac.
    if (e.altKey && (e.shiftKey || cmd) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      structural(e.key === 'ArrowRight' ? 'indent' : 'outdent');
      return;
    }
    // Ctrl+D copia a primeira linha da seleção para as de baixo; com uma linha só, copia a de cima,
    // como no Excel. Pula as células calculadas como a colagem.
    if (cmd && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      const source = bounds.r0 === bounds.r1 ? bounds.r0 - 1 : bounds.r0;
      if (source < 0) return;
      try {
        pasteGrid(
          [visibleCols.slice(bounds.c0, bounds.c1 + 1).map(col => raw(rows[source], col.key))],
          { ...bounds, r0: source + 1 },
          true,
        );
      } catch (err) {
        setError((err as Error).message);
      }
      return;
    }
    if (e.key === 'F2' || e.key === 'Enter') {
      e.preventDefault();
      begin(t, visibleCols[c].key);
      return;
    }
    const moves: Record<string, [number, number]> = {
      ArrowDown: [r + 1, c],
      ArrowUp: [r - 1, c],
      ArrowLeft: [r, c - 1],
      ArrowRight: [r, c + 1],
      Home: [cmd ? 0 : r, 0],
      End: [cmd ? rows.length - 1 : r, visibleCols.length - 1],
    };
    if (moves[e.key]) {
      e.preventDefault();
      focus(...moves[e.key], e.shiftKey);
      return;
    }
    if (e.key === 'Tab') {
      const col = c + (e.shiftKey ? -1 : 1);
      const row = r + (col < 0 ? -1 : col >= visibleCols.length ? 1 : 0);
      if (row >= 0 && row < rows.length) {
        e.preventDefault();
        focus(row, (col + visibleCols.length) % visibleCols.length);
      }
      return;
    }
    if (e.key.length === 1 && !cmd && !e.altKey) {
      e.preventDefault();
      begin(t, visibleCols[c].key, e.key);
    }
  }
  /** Troca as tarefas do rascunho por fora (o "Trazer da Linha de Balanço" do Gantt de legalização):
   * reagenda, entra como um passo do desfazer e libera a edição, como faria a própria grade. */
  function replaceTasks(tasks: PlanTask[]) {
    const current = latest();
    try {
      stage({ ...current, tasks: scheduleTasks(tasks, current.links, current.calendar) });
      setLocked(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  // ——— Menu do botão direito (22/12/2026, modelo "Menu do botão direito", regras 5 a 8) ———
  // A linha da grade (qualquer célula), a barra do Gantt e o marco abrem o mesmo menu da tarefa; o cabeçalho e o
  // espaço vazio da grade abrem "Colunas…" e "Restaurar padrão" por cima do menu geral; a linha 0 (resumo do plano)
  // fica com o menu geral. Planejador de Equipe, Uso e Planilha de Recursos não têm menu próprio. Cada item chama a
  // mesma função do botão da barra ou do atalho de hoje (regra 5), com a mesma confirmação.
  /** O texto do Ctrl+C da grade: a seleção, nas colunas visíveis. Serve ao Ctrl+C e ao "Copiar" do menu. */
  function selectionText() {
    return encodeGrid(rows.slice(bounds.r0, bounds.r1 + 1).map(t => visibleCols.slice(bounds.c0, bounds.c1 + 1).map(c => raw(t, c.key))));
  }
  /** Colagem do Ctrl+V e do "Colar" do menu: o mesmo `pasteGrid`, com o erro na faixa de aviso da grade. */
  function pasteText(text: string) {
    try {
      pasteGrid(decodeGrid(text));
    } catch (err) {
      setError((err as Error).message);
    }
  }
  /** "Copiar" do menu: o mesmo texto do Ctrl+C, pela área de transferência do navegador. */
  async function copySelection() {
    try {
      await navigator.clipboard.writeText(selectionText());
    } catch {
      toast({ title: 'O navegador não liberou a cópia', description: 'Use Ctrl+C (⌘C no Mac) na grade.', tone: 'info' });
    }
  }
  /** "Colar" do menu: na primeira vez o navegador pede permissão para ler a área de transferência (regra 13). A
   * colagem roda pela versão mais recente da tela, porque a permissão pode demorar. */
  async function pasteFromMenu() {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      toast({ title: 'O navegador não liberou a colagem', description: 'Use Ctrl+V (⌘V no Mac) na grade.', tone: 'info' });
      return;
    }
    // Área de transferência sem texto (uma imagem, por exemplo) não apaga a célula, como no Ctrl+V.
    if (text) menuRuns.current?.paste(text);
  }
  /** "Restaurar padrão" do seletor de colunas (barra e menu do cabeçalho): colunas, ordem e larguras de fábrica. */
  function restoreColumns() {
    setHidden(DEFAULT_HIDDEN);
    setOrder(DEFAULT_ORDER);
    setWidths({});
  }
  /** "Colunas…" do menu do cabeçalho: abre o seletor da barra, rolando até ele quando a barra está fora da vista. */
  function openColumnsPicker() {
    const picker = columnsPicker.current;
    if (!picker) return;
    picker.open = true;
    const summary = picker.querySelector('summary');
    summary?.scrollIntoView({ block: 'nearest' });
    summary?.focus({ preventScroll: true });
  }
  const columnsMenu = (): ContextMenuSpec => ({
    items: [
      { label: 'Colunas…', icon: Columns3, onSelect: openColumnsPicker },
      { label: 'Restaurar padrão', icon: RotateCcw, onSelect: restoreColumns },
    ],
    withGeneral: true,
  });
  /** Cada item do menu da tarefa, pela função do botão ou do atalho. Roda na versão mais recente da tela
   * (`menuRuns`): o botão direito pode ter acabado de selecionar a linha, e a ação vale para a seleção nova. */
  function runTaskMenu(action: TaskMenuAction, id: string) {
    const t = draft.tasks.find(task => task.id === id);
    if (!t) return;
    switch (action) {
      case 'info':
        return openInfo(id);
      case 'copy':
        return void copySelection();
      case 'paste':
        return void pasteFromMenu();
      case 'insert':
      case 'indent':
      case 'outdent':
      case 'link':
      case 'unlink':
      case 'remove':
        return void structural(action);
      case 'up':
        return stepRows(-1);
      case 'down':
        return stepRows(1);
      case 'pend': {
        // A tarefa pode ter mudado entre o clique e a escolha: a mesma conferência do botão.
        const block = pendingBlock(t);
        return block ? setError(block) : setPending(pendingSource(t));
      }
      case 'carry':
        return setCarrying(true);
      case 'timeline':
        return setTimeline(
          selectedTasks.map(task => task.id),
          !onTimeline,
        );
      case 'scroll':
        return scrollToTask(id);
      case 'unlock':
        if (editor && !commit()) return;
        return setLocked(false);
    }
  }
  const menuRuns = useRef<{ task: typeof runTaskMenu; paste: typeof pasteText } | null>(null);
  useEffect(() => {
    menuRuns.current = { task: runTaskMenu, paste: pasteText };
  });
  /** O menu da tarefa da linha `r` (índice em `rows`). Fora da seleção, o botão direito seleciona só essa linha, na
   * coluna `col` (regra 7); dentro de uma seleção de várias linhas, o menu vale para todas e diz quantas. Numa linha
   * só, a célula dentro da seleção também a mantém: o "Copiar" leva as colunas marcadas, como o Ctrl+C. */
  function taskMenu(r: number, col: number): ContextMenuSpec | null {
    const t = rows[r];
    if (!t || (editor && !commit())) return null;
    const inRows = r >= bounds.r0 && r <= bounds.r1;
    const many = inRows && bounds.r1 > bounds.r0;
    if (!many && !(inRows && col >= bounds.c0 && col <= bounds.c1)) {
      setSelected({ row: r, col });
      setAnchor({ row: r, col });
    }
    const r0 = many ? bounds.r0 : r,
      r1 = many ? Math.min(bounds.r1, rows.length - 1) : r;
    const id = draft.tasks.indexOf(t) + 1;
    const where = variant ? `do ${variant.title}` : `do cronograma de médio prazo, “${plan.name}” de ${monthName(plan.month)}`;
    const lines = taskMenuLines({
      count: r1 - r0 + 1,
      canEdit,
      filtering,
      canMoveUp: !!stepTarget(rows, r0, r1, -1, folded),
      canMoveDown: !!stepTarget(rows, r0, r1, 1, folded),
      canPend: canPend && !pendingBlock(t),
      canCarry,
      // Com várias, o mesmo alternar do botão da barra: pela tarefa ativa.
      onTimeline: many ? onTimeline : !!t.timeline,
      ganttShown: presentation !== 'table',
      canUnlock: locked && !readOnly && !plan.frozenAt,
    });
    return {
      title: taskMenuTitle(r1 - r0 + 1, id, t.name),
      items: lines.map(line => {
        if (!line || 'type' in line) return line;
        if (line.action === 'claudia')
          return claudiaMenuItem(
            line.label,
            `Sobre a tarefa ${id} · ${t.name} ${where}: como ela está, o que depende dela e o que pode atrasar?`,
          );
        const { action, ...item } = line;
        return { ...item, icon: TASK_MENU_ICONS[action], onSelect: () => menuRuns.current?.task(action, t.id) };
      }),
    };
  }
  /** Barra ou marco do Gantt: a linha 0 (resumo do plano) não tem ação e fica com o menu geral. */
  const ganttTaskMenu = (id: string) => {
    const r = rows.findIndex(t => t.id === id);
    return r < 0 ? null : taskMenu(r, selected.col);
  };
  // O botão direito na barra, entregue ao Gantt como as demais ações dele (`ganttActions`): uma função que nunca
  // muda e usa o menu da pintura mais recente. Criada no JSX, era outra a cada render e o Gantt se redesenhava
  // inteiro junto com a grade. O menu é o da pintura em que o clique aconteceu, como antes.
  const ganttMenu = useRef({ contextMenu, ganttTaskMenu });
  useLayoutEffect(() => {
    ganttMenu.current = { contextMenu, ganttTaskMenu };
  });
  const onGanttTaskMenu = useCallback((e: React.MouseEvent<HTMLElement>, id: string) => {
    const { contextMenu: menu, ganttTaskMenu: taskMenuOf } = ganttMenu.current;
    menu.open(e, () => taskMenuOf(id));
  }, []);
  // ——— Impressão (16/11/2026, modelo aprovado em A3) ———
  // As folhas saem do que está na tela: as linhas do Gantt (com a linha 0, filtro e grupos recolhidos),
  // os textos das células, a linha de base escolhida, "Caminho crítico" e "Nomes dos recursos".
  const work = data.works.find(w => w.id === plan.workId);
  const printFile = printFileName({
    code: work?.code,
    month: plan.month,
    planName: plan.name,
    sameMonthPlans: plans.filter(p => p.month === plan.month).length,
    variantTitle: variant?.title,
  });
  const printingNow = useRef(false);
  useLayoutEffect(() => {
    if (!printing) return;
    printingNow.current = true;
    const previous = document.title;
    // O título da aba vira o nome sugerido do PDF (regra 10).
    document.title = printFile;
    let cancelled = false;
    if (printAsked.current) {
      printAsked.current = false;
      const images = Array.from(document.querySelectorAll<HTMLImageElement>('.mp-print-root img'));
      void Promise.all(images.map(img => img.decode().catch(() => undefined))).then(() => {
        if (!cancelled) window.print();
      });
    }
    return () => {
      cancelled = true;
      printingNow.current = false;
      document.title = previous;
    };
  }, [printing]); // eslint-disable-line react-hooks/exhaustive-deps
  // Logos em cache desde a abertura: a impressão pelo menu do navegador não espera imagem carregar.
  useEffect(() => {
    for (const src of PRINT_LOGOS) new Image().src = src;
  }, []);
  const openPrintRef = useRef(openPrint);
  useEffect(() => {
    openPrintRef.current = openPrint;
  });
  // "Gerar PDF" do menu geral nesta tela (22/12/2026, modelo "Menu do botão direito"): a mesma impressão em A3 do
  // botão Imprimir e do Ctrl+P. No Gantt de legalização da aba 1.1 vale o mesmo, enquanto ele está na tela.
  useScreenPrint({ label: 'Imprimir em A3', shortcut: 'Mod+P', run: () => openPrintRef.current() });
  useEffect(() => {
    // Imprimir pelo menu do navegador: as folhas entram antes do retrato da página.
    const before = () => {
      if (!printingNow.current) flushSync(() => setPrinting(true));
    };
    const after = () => {
      printAsked.current = false;
      setPrinting(false);
    };
    // Ctrl+P (Cmd+P no Mac) na tela do cronograma abre a mesma impressão (regra 1).
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        openPrintRef.current();
      }
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      window.removeEventListener('keydown', key, true);
    };
  }, []);
  const printSheets = (() => {
    if (!printing) return null;
    const byId = new Map(draft.tasks.map((t, i) => [t.id, { t, n: i + 1 }]));
    const changedIds = new Set(changed.map(t => t.id));
    const printRows: PrintRow[] = ganttRows.map(r => {
      if (r.id === PLAN_ROW)
        return {
          key: r.id,
          level: -1,
          cells: {
            id: '0',
            name: plan.name,
            local: '',
            duration: planRaw('duration'),
            start: planRaw('start'),
            end: planRaw('end'),
            progress: planRaw('progress'),
            resource: '',
          },
          bar: r,
        };
      const { t, n } = byId.get(r.id)!;
      return {
        key: t.id,
        level: t.level,
        changed: changedIds.has(t.id),
        highlighted: highlighted(t),
        cells: {
          id: String(n),
          name: t.name,
          local: raw(t, 'local'),
          duration: raw(t, 'duration'),
          start: raw(t, 'start'),
          end: raw(t, 'end'),
          progress: raw(t, 'progress'),
          resource: resourceNames(t),
        },
        bar: r,
      };
    });
    const baseline = baselines.find(b => b.id === baseId);
    const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
    const statusLabel = statusOptions(!!variant).find(([v]) => v === status)?.[1];
    const filters = [
      status !== 'all' ? statusLabel : '',
      team === NO_TEAM ? 'Sem recurso' : team ? teamLabel(team) : '',
      localFilterLabel(localFilter, localName),
      ranging
        ? range.from && range.to
          ? `de ${projectDate(range.from)} a ${projectDate(range.to)}`
          : range.from
            ? `a partir de ${projectDate(range.from)}`
            : `até ${projectDate(range.to)}`
        : '',
      query.trim() ? `busca “${query.trim()}”` : '',
    ].filter(Boolean);
    const foldedCount = folded.filter(id => roll.get(id)?.summary).length;
    const now = new Date();
    const clock = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(now);
    return createPortal(
      <PrintSchedule
        title={`${variant ? variant.title : 'Planejamento de médio prazo'}${work ? ` · ${work.name}${work.code ? ` (${work.code})` : ''}` : ''}`}
        subtitle={[
          variant ? variant.windowLabel.replace(/^./, c => c.toUpperCase()) : `Cronograma “${plan.name}” de ${monthName(plan.month)}`,
          `janela de ${formatDate(win.start)} a ${formatDate(win.end)}`,
          baseline ? `linha de base “${baseline.name}”` : 'sem linha de base',
        ].join(' · ')}
        printedAt={`Impresso em ${day} às ${clock}`}
        printedBy={data.users.find(u => u.id === actorId)?.name}
        summary={
          planRow
            ? `${count(draft.tasks.length, 'tarefa', 'tarefas')} · avanço do plano ${Math.round(planRow.progress)}% · ${count(criticalCount, 'crítica', 'críticas')} · início ${formatDate(planRow.start)} · término ${formatDate(planRow.end)}`
            : 'Cronograma sem tarefas'
        }
        filter={`Filtro: ${filters.join(' · ') || 'nenhum'}${filtering ? '' : ` · ${foldedCount ? `${typeof levelShown === 'number' ? `mostrando até o nível ${levelShown} · ` : ''}${count(foldedCount, 'grupo recolhido', 'grupos recolhidos')}` : 'todos os grupos abertos'}`}${highlight ? ` · realce em amarelo: ${highlight === 'critical' ? 'caminho crítico' : (statusOptions(!!variant).find(([v]) => v === highlight)?.[1] ?? '').toLowerCase()}` : ''}`}
        draftCount={dirty ? changed.length + removed.length : 0}
        footer={`Obra 360 · ${variant ? variant.title : 'Médio prazo'}`}
        rows={printRows}
        window={win}
        today={today}
        calendar={draft.calendar}
        showCritical={showCritical}
        showBaseline={!!baseId}
        showResources={showResourceNames}
      />,
      document.body,
    );
  })();
  /** "Definir linha de base": no rodapé e no lembrete de cronograma sem linha de base. Só aparece com
   * tudo salvo, porque a linha de base congela o que está gravado no sistema. */
  const baselineForm = (label: string) => (
    <CommandForm
      title="Definir linha de base"
      description="Congela as datas de hoje como referência: a tabela e o Gantt passam a mostrar a variação contra ela."
      submit="Salvar linha de base"
      icon="none"
      trigger={
        <>
          <Flag size={14} aria-hidden /> {label}
        </>
      }
      success="Linha de base definida"
      onDone={setBaseId}
      command={d => ({ type: 'freeze_plan_baseline', planId: plan.id, name: value(d, 'name') })}
    >
      <TextField name="name" label="Nome da linha de base" defaultValue={`Base ${formatDate(today)}`} />
    </CommandForm>
  );
  const api: SheetApi = {
    tasks: draft.tasks,
    links: draft.links,
    calendar: draft.calendar,
    analysis,
    dirty,
    canEdit: !readOnly && !plan.frozenAt && !editor,
    replaceTasks,
    selectTask: id => selectTask(id, true),
  };
  const tool =
    'inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40';
  const group = 'flex flex-wrap items-center gap-0.5 border-r border-slate-200 pr-2 last:border-r-0';
  const kbd = 'rounded border border-slate-200 bg-slate-50 px-1 font-mono text-xs text-slate-700';
  const cellClass = (col: Col, summary: boolean) =>
    `${col.startsWith('base') ? 'text-slate-500' : ''} ${COLUMN[col]?.right ? 'text-right' : ''} ${summary ? 'font-semibold text-slate-900' : ''}`;
  // Cópia de outro cronograma do mesmo mês (16/11/2026) leva o nome da origem, para distinguir das cópias do mês anterior.
  const copiedFrom = plan.copiedFromPlanId ? data.plans.find(p => p.id === plan.copiedFromPlanId) : undefined;

  return (
    // Ctrl+Z e Ctrl+Y valem na tela inteira (barra do Gantt, bloco do Planejador, botões), não só na grade.
    <div onKeyDown={screenKey}>
      {variant?.summary?.(api)}
      <div
        ref={fullScreenArea}
        data-testid="tela-cheia"
        className={fullScreen ? 'fixed inset-0 z-40 overflow-y-auto overscroll-contain bg-white' : undefined}
      >
        <div ref={workspaceRef} className="flex flex-col" style={{ height: fit ?? 'calc(100dvh - 12rem)' }}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 p-3">
            <div className="mr-auto">
              <h2 className="font-semibold text-slate-900">{variant?.title ?? 'Cronograma do mês'}</h2>
              {variant ? (
                <div className="text-xs text-slate-500">{variant.subtitle}</div>
              ) : (
                <p className="text-xs text-slate-500">
                  Horizonte de três meses: {projectDate(win.start)} a {projectDate(win.end)}
                  {copiedFrom
                    ? ` · copiado de ${monthLabel(copiedFrom.month)}${copiedFrom.month === plan.month ? ` · ${copiedFrom.name}` : ''}`
                    : ''}
                </p>
              )}
            </div>
            {variant ? (
              typeof variant.headerExtra === 'function' ? (
                variant.headerExtra(api)
              ) : (
                variant.headerExtra
              )
            ) : (
              <label data-tour="medio-mes" className="text-xs font-semibold text-slate-600">
                Mês{' '}
                <select
                  className="field w-auto py-1.5"
                  value={plan.id}
                  disabled={dirty || !!editor || busy}
                  onChange={e => choose(e.target.value)}
                >
                  {plans.map(p => (
                    <option key={p.id} value={p.id}>
                      {monthLabel(p.month)} · {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div data-tour="medio-salvar" className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span
                role="status"
                aria-live="polite"
                data-testid="estado-salvamento"
                title="O cronograma é salvo sozinho a cada alteração. O histórico de versões fica na linha de base."
                className={`text-xs ${saveError || recovered?.staleHash ? 'font-semibold text-danger' : dirty ? 'font-semibold text-warning' : 'text-slate-500'}`}
              >
                {saveError
                  ? `Não salvo: ${saveError}`
                  : recovered?.staleHash && dirty
                    ? 'Não salvo: o cronograma mudou no sistema'
                    : busy || dirty
                      ? 'Salvando…'
                      : 'Tudo salvo'}
              </span>
              {saveError && (
                <button type="button" className="button-ghost" onClick={retrySave}>
                  Tentar salvar de novo
                </button>
              )}
            </div>
          </div>
          {recovered?.staleHash && dirty && (
            <div
              role="alert"
              data-testid="rascunho-recuperado"
              className="callout callout-warning mx-3 my-2 flex flex-wrap items-center gap-x-3 gap-y-2 py-2 text-xs"
            >
              <p className="mr-auto min-w-0 max-w-4xl leading-5">
                <strong>Alterações não salvas</strong> (de {formatSavedAt(recovered.savedAt)}). O cronograma foi salvo no sistema por outra
                pessoa, em outro computador ou em outra aba depois que estas alterações começaram, e gravá-las como estão passaria por cima.
                Descarte-as para ficar com a versão do sistema, ou use-as sobre a versão atual: aí elas são gravadas por cima do que está
                lá.
              </p>
              <button type="button" className="button-ghost" disabled={readOnly} onClick={adoptRecoveredDraft}>
                Usar sobre a versão atual
              </button>
              <button type="button" className="button-ghost" onClick={() => void discardDraft()}>
                Descartar alterações
              </button>
            </div>
          )}
          {!plan.frozenAt && !plan.baselineOf && !baselines.length && draft.tasks.length > 0 && (
            <div
              role="note"
              data-testid="lembrete-linha-de-base"
              className="callout callout-info mx-3 my-2 flex flex-wrap items-center gap-x-3 gap-y-2 py-2 text-xs"
            >
              <p className="mr-auto min-w-0 max-w-4xl leading-5">
                <strong>Este cronograma ainda não tem linha de base.</strong> As alterações são salvas sozinhas e não guardam versões: é a
                linha de base que mantém o planejamento de referência e mostra os atrasos. A barra cinza do Gantt de controle e a variação
                em dias só aparecem depois de “Definir linha de base”. Defina uma agora e outra a cada replanejamento.
              </p>
              {!readOnly && !dirty && !editor && baselineForm('Definir linha de base agora')}
            </div>
          )}
          <div
            className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5"
            role="toolbar"
            aria-label="Ferramentas do cronograma"
          >
            {/* "Modo de exibição" do Project: a visão principal e, logo ao lado, a Linha do Tempo por cima dela. */}
            <div className={group}>
              <label data-tour="medio-modo-exibicao" className="flex items-center gap-1 text-xs text-slate-600">
                <span className="sr-only">Modo de exibição</span>
                <select
                  className="field w-auto py-1 text-xs font-semibold"
                  value={view}
                  title="Modo de exibição"
                  onChange={e => switchView(e.target.value as View)}
                >
                  {VIEWS.map(v => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
              <label
                data-tour="medio-linha-tempo-exibir"
                className="flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                title="Mostra ou esconde a Linha do Tempo acima da visão"
              >
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={showTimeline}
                  onChange={e => setShowTimeline(e.target.checked)}
                />
                Linha do tempo
              </label>
              <button
                data-tour="medio-tela-cheia"
                className={tool}
                aria-pressed={fullScreen}
                onClick={toggleFullScreen}
                title={fullScreen ? 'Volta o cronograma para o lugar dele na página (Esc)' : 'Abre o cronograma ocupando a tela inteira'}
              >
                {fullScreen ? <Minimize2 size={14} aria-hidden /> : <Maximize2 size={14} aria-hidden />}
                {fullScreen ? 'Sair da tela cheia' : 'Tela cheia'}
              </button>
            </div>
            <div className={group} data-tour="medio-edicao">
              <button
                className={tool}
                disabled={readOnly || !!plan.frozenAt}
                aria-pressed={!locked}
                onClick={() => {
                  if (editor && !commit()) return;
                  setLocked(!locked);
                }}
                title="A grade abre bloqueada, contra alteração acidental em reunião"
              >
                {locked ? <Lock size={14} aria-hidden /> : <LockOpen size={14} aria-hidden />}
                {locked ? 'Liberar edição' : 'Bloquear'}
              </button>
              <button className={tool} disabled={!canEdit || !past.length} onClick={undo} title="Desfazer (Ctrl+Z)">
                <Undo2 size={14} aria-hidden />
                <span className="sr-only">Desfazer</span>
              </button>
              <button className={tool} disabled={!canEdit || !future.length} onClick={redo} title="Refazer (Ctrl+Y)">
                <Redo2 size={14} aria-hidden />
                <span className="sr-only">Refazer</span>
              </button>
            </div>
            {variant?.tools && <div className={group}>{variant.tools(api)}</div>}
            {view !== 'resources' && (
              <div className={group} aria-label="Tarefa">
                {view === 'gantt' && (
                  <>
                    <button
                      className={tool}
                      data-tour="medio-inserir"
                      disabled={!canEdit || !!editor || filtering}
                      onClick={() => structural('insert')}
                      title="Inserir tarefa abaixo da selecionada (Insert)"
                    >
                      <ListPlus size={14} aria-hidden />
                      Inserir tarefa
                    </button>
                    <span data-tour="medio-recuo" className="inline-flex items-center gap-0.5">
                      <button
                        className={tool}
                        disabled={!canEdit || !active || !!editor || filtering}
                        onClick={() => structural('outdent')}
                        title="Diminuir o recuo das linhas selecionadas (Alt+Shift+←)"
                      >
                        <IndentDecrease size={14} aria-hidden />
                        <span className="sr-only">Diminuir recuo</span>
                      </button>
                      <button
                        className={tool}
                        disabled={!canEdit || !active || !!editor || filtering}
                        onClick={() => structural('indent')}
                        title="Recuar as linhas selecionadas, tornando-as subitens da de cima (Alt+Shift+→)"
                      >
                        <IndentIncrease size={14} aria-hidden />
                        <span className="sr-only">Recuar tarefa</span>
                      </button>
                    </span>
                    <span data-tour="medio-mover-linhas" className="inline-flex items-center gap-0.5">
                      <button
                        className={tool}
                        disabled={!canEdit || !active || !!editor || filtering}
                        onClick={() => stepRows(-1)}
                        title="Subir as linhas selecionadas uma posição (Alt+Shift+↑). Também dá para arrastar a linha pela coluna Id"
                      >
                        <ArrowUp size={14} aria-hidden />
                        <span className="sr-only">Subir linha</span>
                      </button>
                      <button
                        className={tool}
                        disabled={!canEdit || !active || !!editor || filtering}
                        onClick={() => stepRows(1)}
                        title="Descer as linhas selecionadas uma posição (Alt+Shift+↓). Também dá para arrastar a linha pela coluna Id"
                      >
                        <ArrowDown size={14} aria-hidden />
                        <span className="sr-only">Descer linha</span>
                      </button>
                      <button
                        className={tool}
                        disabled={!canEdit || !rows.length || !!editor || filtering}
                        onClick={() => void sortRows()}
                        title="Põe as linhas de cada grupo em ordem de data de início, como o Classificar por Data de início do Project; os grupos, as datas e os vínculos não mudam"
                      >
                        <CalendarArrowDown size={14} aria-hidden />
                        Ordenar por início
                      </button>
                    </span>
                    <span data-tour="medio-vinculos" className="inline-flex items-center gap-0.5">
                      <button
                        className={tool}
                        disabled={!canEdit || !active || !!editor || filtering}
                        onClick={() => structural('link')}
                        title="Vincular as tarefas selecionadas em Término-Início (Ctrl+F2)"
                      >
                        <Link2 size={14} aria-hidden />
                        Vincular
                      </button>
                      <button
                        className={tool}
                        disabled={!canEdit || !active || !!editor || filtering}
                        onClick={() => structural('unlink')}
                        title="Desvincular as tarefas selecionadas (Ctrl+Shift+F2)"
                      >
                        <Unlink2 size={14} aria-hidden />
                        <span className="sr-only">Desvincular</span>
                      </button>
                    </span>
                    <button
                      data-tour="medio-excluir"
                      className={`${tool} text-danger`}
                      disabled={!canEdit || !active || !!editor || filtering}
                      onClick={() => structural('remove')}
                      title={
                        bounds.r1 > bounds.r0
                          ? `Excluir as ${bounds.r1 - bounds.r0 + 1} tarefas selecionadas e os subitens (Delete)`
                          : 'Excluir tarefa e subitens (Delete). Para excluir várias, selecione as linhas com Shift+clique ou Shift+setas'
                      }
                    >
                      <Trash2 size={14} aria-hidden />
                      <span className="sr-only">{bounds.r1 > bounds.r0 ? 'Excluir tarefas selecionadas' : 'Excluir tarefa'}</span>
                    </button>
                  </>
                )}
                <button
                  data-tour="medio-informacoes"
                  className={tool}
                  disabled={!active || !!editor}
                  onClick={() => active && openInfo(active.id)}
                  title="Informações da tarefa: geral, predecessoras, recursos, avançado e anotações (Shift+F2 ou duplo clique na barra)"
                >
                  <Info size={14} aria-hidden />
                  Informações
                </button>
                <button
                  data-tour="medio-informacoes-projeto"
                  className={tool}
                  disabled={!!editor}
                  onClick={() => setProjectInfoOpen(true)}
                  title="Informações do projeto: data de início do cronograma inteiro, término e calendário, como em Projeto › Informações sobre o projeto do MS Project"
                >
                  <CalendarCog size={14} aria-hidden />
                  Projeto
                </button>
                {canPend && (
                  <button
                    data-tour="medio-criar-pendencia"
                    className={tool}
                    disabled={!!editor || !!pendingBlock(active)}
                    onClick={() => active && setPending(pendingSource(active))}
                    title={
                      pendingBlock(active) ||
                      'Cria um card no Quadro de Restrições (aba 1.4) ligado a esta tarefa: a entrega é o dia útil anterior ao início e acompanha a reprogramação'
                    }
                  >
                    <ClipboardList size={14} aria-hidden />
                    Criar pendência
                  </button>
                )}
                {canCarry && view === 'gantt' && (
                  <button
                    data-tour="medio-levar-curto"
                    className={tool}
                    disabled={!!editor}
                    onClick={() => setCarrying(true)}
                    title="Cria linhas na planilha da semana (aba 1.3) a partir das tarefas selecionadas ou de todas as previstas na semana, com o nome, a empresa, a equipe e os dias da tarefa"
                  >
                    <CalendarPlus size={14} aria-hidden />
                    Levar para o curto prazo
                  </button>
                )}
                <button
                  data-tour="medio-linha-tempo-adicionar"
                  className={tool}
                  disabled={!canEdit || !active || !!editor}
                  onClick={() =>
                    setTimeline(
                      selectedTasks.map(t => t.id),
                      !onTimeline,
                    )
                  }
                  title={
                    onTimeline
                      ? 'Tira as tarefas selecionadas da Linha do Tempo'
                      : 'Põe as tarefas selecionadas na Linha do Tempo, acima da visão'
                  }
                >
                  <GalleryHorizontalEnd size={14} aria-hidden />
                  {onTimeline ? 'Remover da Linha do Tempo' : 'Adicionar à Linha do Tempo'}
                </button>
                {view === 'gantt' && presentation !== 'table' && (
                  <button
                    data-tour="medio-rolar-tarefa"
                    className={tool}
                    disabled={!active}
                    onClick={() => scrollToTask()}
                    title="Rolar até a tarefa: leva o Gantt até a barra da linha selecionada (Ctrl+Shift+F5)"
                  >
                    <LocateFixed size={14} aria-hidden />
                    <span className="sr-only">Rolar até a tarefa</span>
                  </button>
                )}
              </div>
            )}
            {view === 'gantt' && (
              <div className={group} aria-label="Exibir">
                {presentation !== 'table' && (
                  <span
                    data-tour="medio-escala"
                    role="group"
                    aria-label="Escala de tempo do Gantt"
                    className="mr-1 inline-flex items-center gap-1 text-xs text-slate-600"
                    title="Escala de tempo do Gantt, a mesma do zoom da barra de status. Em “Dias”, a faixa de cima mostra as semanas"
                  >
                    Escala
                    <span className="inline-flex rounded-md border border-slate-200 bg-white">
                      {(['dia', 'semana', 'mes'] as const).map((z, i) => (
                        <button
                          key={z}
                          type="button"
                          aria-pressed={zoom === z}
                          className={`h-7 px-2 font-medium ${i ? 'border-l border-slate-200' : 'rounded-l-md'} ${i === 2 ? 'rounded-r-md' : ''} ${zoom === z ? 'bg-primary-soft text-primary-ink' : 'text-slate-700 hover:bg-slate-100'}`}
                          onClick={() => setZoom(z)}
                        >
                          {ZOOM_LABELS[z]}
                        </button>
                      ))}
                    </span>
                  </span>
                )}
                <label data-tour="medio-base-exibida" className="flex items-center gap-1 text-xs text-slate-600">
                  Linha de base
                  <select className="field w-auto py-1 text-xs" value={baseId} onChange={e => setBaseId(e.target.value)}>
                    <option value="">Nenhuma</option>
                    {baselines.map(b => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                        {b.frozenAt ? ` · ${formatDate(b.frozenAt.slice(0, 10))}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <span data-tour="medio-expandir" className="inline-flex items-center gap-0.5">
                  <button className={tool} disabled={filtering} onClick={() => setFolded([])}>
                    Expandir
                  </button>
                  <button
                    className={tool}
                    disabled={filtering}
                    onClick={() => setFolded(draft.tasks.filter(t => roll.get(t.id)?.summary).map(t => t.id))}
                  >
                    Recolher
                  </button>
                </span>
                <label
                  data-tour="medio-nivel"
                  className="flex items-center gap-1 text-xs text-slate-600"
                  title="Como “Mostrar subtarefas” do Project: deixa à vista as linhas até o nível escolhido. Depois, a seta de cada resumo continua valendo"
                >
                  Mostrar até
                  <select
                    className="field w-auto py-1 text-xs"
                    aria-label="Mostrar até o nível"
                    disabled={filtering || depth < 2}
                    value={levelShown === undefined ? '' : String(levelShown)}
                    onChange={e => {
                      if (!e.target.value) return;
                      setFolded(e.target.value === 'all' ? [] : foldedForLevel(outline, Number(e.target.value)));
                      setSelected({ row: 0, col: selected.col });
                      setAnchor({ row: 0, col: selected.col });
                    }}
                  >
                    {levelShown === undefined && <option value="">Personalizado</option>}
                    {Array.from({ length: Math.max(0, depth - 1) }, (_, i) => (
                      <option key={i + 1} value={i + 1}>
                        Nível {i + 1}
                      </option>
                    ))}
                    <option value="all">{depth > 1 ? `Todos (nível ${depth})` : 'Todos'}</option>
                  </select>
                </label>
                <details ref={columnsPicker} className="relative" data-tour="medio-colunas">
                  <summary className={`${tool} cursor-pointer list-none`}>Colunas</summary>
                  <div className="absolute left-0 z-40 mt-1 grid w-56 gap-1.5 rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-xl">
                    {columns
                      .filter(c => !(variant && c.key === 'local'))
                      .map(c => (
                        <label key={c.key} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={!hidden.includes(c.key) || c.key === 'name'}
                            disabled={c.key === 'name'}
                            onChange={e => setHidden(e.target.checked ? hidden.filter(k => k !== c.key) : [...hidden, c.key])}
                          />{' '}
                          {c.label}
                        </label>
                      ))}
                    <button className="button-ghost mt-1" onClick={restoreColumns}>
                      Restaurar padrão
                    </button>
                  </div>
                </details>
                <span data-tour="medio-critico" className="inline-flex items-center gap-0.5">
                  <button
                    className={tool}
                    aria-pressed={showCritical}
                    onClick={() => setShowCritical(!showCritical)}
                    title="Pinta de vermelho as tarefas sem folga no Gantt"
                  >
                    Caminho crítico
                  </button>
                  <button
                    className={tool}
                    aria-pressed={showSlack}
                    onClick={() => setShowSlack(!showSlack)}
                    title="Linha de folga depois da barra, até o término tardio"
                  >
                    Folga
                  </button>
                </span>
                <button
                  data-tour="medio-nomes-recursos"
                  className={tool}
                  aria-pressed={showResourceNames}
                  onClick={() => setShowResourceNames(!showResourceNames)}
                  title="Escreve o nome da equipe ao lado de cada barra, como o Gantt do Project"
                >
                  Recursos nas barras
                </button>
                <button
                  data-tour="medio-caminho"
                  className={tool}
                  aria-pressed={showPath}
                  onClick={() => setShowPath(!showPath)}
                  title="Realça predecessoras e sucessoras da tarefa selecionada; as determinantes em tom mais forte"
                >
                  Caminho da tarefa
                </button>
                <button data-tour="medio-reuniao" className={tool} aria-pressed={meeting} onClick={() => setMeeting(!meeting)}>
                  Modo reunião
                </button>
              </div>
            )}
          </div>
          {view === 'gantt' && (
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-1.5 text-xs">
              <span data-tour="medio-filtros" className="flex flex-wrap items-center gap-2">
                <label className="relative">
                  <span className="sr-only">Buscar tarefas</span>
                  <input
                    type="search"
                    className="field w-56 py-1 text-xs"
                    placeholder="Buscar tarefa, recurso ou anotação"
                    value={query}
                    disabled={!!editor}
                    onChange={e => {
                      setQuery(e.target.value);
                      setSelected({ row: 0, col: selected.col });
                    }}
                  />
                </label>
                <label>
                  <span className="sr-only">Filtrar por situação</span>
                  <select
                    className="field w-auto py-1 text-xs"
                    value={status}
                    disabled={!!editor}
                    onChange={e => {
                      setStatus(e.target.value);
                      setSelected({ row: 0, col: selected.col });
                    }}
                  >
                    {statusOptions(!!variant).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <label
                  data-tour="medio-realcar"
                  className="flex items-center gap-1 text-slate-600"
                  title="Como o “Realçar” do Project: pinta de amarelo na tabela as tarefas da situação escolhida, sem esconder as outras. “Críticas” realça o caminho crítico"
                >
                  Realçar
                  <select
                    className={`field w-auto py-1 text-xs ${highlight ? 'border-amber-400 bg-amber-50' : ''}`}
                    aria-label="Realçar na tabela"
                    value={highlight}
                    onChange={e => setHighlight(e.target.value)}
                  >
                    <option value="">Nada</option>
                    {statusOptions(!!variant)
                      .filter(([v]) => v !== 'all')
                      .map(([v, l]) => (
                        <option key={v} value={v}>
                          {v === 'critical' ? 'Caminho crítico' : l}
                        </option>
                      ))}
                  </select>
                  {highlight && (
                    <span role="status" className="tabular-nums" data-testid="contagem-realce">
                      {highlightCount === 1 ? '1 tarefa' : `${highlightCount} tarefas`}
                    </span>
                  )}
                </label>
                <label>
                  <span className="sr-only">Filtrar por recurso</span>
                  <select
                    className="field w-auto py-1 text-xs"
                    value={team}
                    disabled={!!editor}
                    onChange={e => {
                      setTeam(e.target.value);
                      setSelected({ row: 0, col: selected.col });
                    }}
                  >
                    <option value="">Todos os recursos</option>
                    <option value={NO_TEAM}>Sem recurso</option>
                    {teamOptions.map(t => (
                      <option key={t.id} value={t.id}>
                        {t.company} · {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                {/* Filtro de local (11/12/2026): só no cronograma do mês e com locais cadastrados na obra. */}
                {!variant && (hasLocals || !!localFilter) && (
                  <label data-tour="medio-filtro-local">
                    <span className="sr-only">Filtrar por local</span>
                    <select
                      className={`field w-auto py-1 text-xs ${localFilter ? 'border-primary' : ''}`}
                      value={localFilter}
                      disabled={!!editor}
                      title="Mostra só as tarefas do local; a tarefa sem local próprio vale pelo local do resumo dela. A impressão sai com o mesmo filtro"
                      onChange={e => {
                        setLocalFilter(e.target.value);
                        setSelected({ row: 0, col: selected.col });
                      }}
                    >
                      <option value="">Todos os locais</option>
                      <option value={NO_LOCAL_FILTER}>Sem local</option>
                      {workLocals.locals.map(local => (
                        <option key={local.id} value={local.id}>
                          {local.name}
                        </option>
                      ))}
                      {localFilter && localFilter !== NO_LOCAL_FILTER && !knownLocals.has(localFilter) && (
                        <option value={localFilter}>(local excluído)</option>
                      )}
                    </select>
                  </label>
                )}
                <span data-tour="medio-filtro-data" className="flex items-center gap-1 text-slate-600">
                  <label className="flex items-center gap-1">
                    De
                    <input
                      className="field w-auto py-1 text-xs"
                      type="date"
                      value={range.from}
                      disabled={!!editor}
                      title="Mostra só as tarefas com algum dia a partir desta data"
                      onClick={openNativePicker}
                      onChange={e => {
                        setRange(r => ({ ...r, from: e.target.value }));
                        setSelected({ row: 0, col: selected.col });
                      }}
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    até
                    <input
                      className={`field w-auto py-1 text-xs ${rangeInverted ? 'border-danger-ring' : ''}`}
                      type="date"
                      value={range.to}
                      min={range.from || undefined}
                      disabled={!!editor}
                      aria-invalid={rangeInverted}
                      title={
                        rangeInverted
                          ? 'A data final é anterior à inicial: o filtro de data não está valendo'
                          : 'Mostra só as tarefas com algum dia até esta data'
                      }
                      onClick={openNativePicker}
                      onChange={e => {
                        setRange(r => ({ ...r, to: e.target.value }));
                        setSelected({ row: 0, col: selected.col });
                      }}
                    />
                  </label>
                  <span
                    data-tour="medio-semana"
                    role="group"
                    aria-label="Semana a semana"
                    className="ml-1 inline-flex items-center rounded-md border border-slate-200 bg-white"
                  >
                    <button
                      type="button"
                      className="flex h-7 w-7 items-center justify-center rounded-l-md hover:bg-slate-100 disabled:opacity-40"
                      disabled={!!editor}
                      aria-label="Semana anterior"
                      title="Semana anterior: mostra só as tarefas com algum dia nela, de segunda a domingo"
                      onClick={() => showWeek(stepWeek(range, -1, today))}
                    >
                      <ChevronLeft size={14} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className={`h-7 border-x border-slate-200 px-2 font-medium hover:bg-slate-100 disabled:opacity-40 ${weekShown ? 'bg-primary-soft text-primary-ink' : 'text-slate-700'}`}
                      disabled={!!editor}
                      aria-pressed={weekShown && range.from === weekRange(today).from}
                      title="Mostra só as tarefas com algum dia nesta semana, de segunda a domingo; as setas andam semana a semana"
                      onClick={() => showWeek(weekRange(today))}
                    >
                      {weekShown ? `Semana ${formatDate(range.from).slice(0, 5)} a ${formatDate(range.to).slice(0, 5)}` : 'Esta semana'}
                    </button>
                    <button
                      type="button"
                      className="flex h-7 w-7 items-center justify-center rounded-r-md hover:bg-slate-100 disabled:opacity-40"
                      disabled={!!editor}
                      aria-label="Próxima semana"
                      title="Próxima semana: mostra só as tarefas com algum dia nela, de segunda a domingo"
                      onClick={() => showWeek(stepWeek(range, 1, today))}
                    >
                      <ChevronRight size={14} aria-hidden />
                    </button>
                  </span>
                  {(range.from || range.to) && (
                    <button
                      type="button"
                      className="text-link"
                      disabled={!!editor}
                      onClick={() => {
                        setRange({ from: '', to: '' });
                        setSelected({ row: 0, col: selected.col });
                      }}
                    >
                      {weekShown ? 'Ver todas as semanas' : 'Limpar datas'}
                    </button>
                  )}
                </span>
              </span>
              {!hidden.includes('target') && (
                <label data-tour="medio-referencia" className="flex items-center gap-1 text-slate-600">
                  Referência do % alvo
                  <input
                    className="field w-auto py-1 text-xs"
                    type="date"
                    value={reference}
                    onClick={openNativePicker}
                    onChange={e => {
                      if (e.target.value) setReference(e.target.value);
                    }}
                  />
                </label>
              )}
              <span data-tour="medio-atalhos" className="ml-auto flex items-center gap-0.5 text-slate-500">
                Atalhos
                <HelpNote title="Atalhos do teclado" label="Atalhos do teclado" compact align="end">
                  <p>
                    <kbd className={kbd}>F2</kbd> ou <kbd className={kbd}>Enter</kbd> edita a célula; digitar direto também começa a edição.{' '}
                    <kbd className={kbd}>Esc</kbd> cancela.
                  </p>
                  <p>
                    <kbd className={kbd}>Insert</kbd> insere uma tarefa abaixo da selecionada; <kbd className={kbd}>Enter</kbd> na última
                    linha grava e cria a próxima. <kbd className={kbd}>Alt+Shift+→</kbd> ou <kbd className={kbd}>Cmd+Alt+→</kbd> recua,{' '}
                    <kbd className={kbd}>Alt+Shift+←</kbd> ou <kbd className={kbd}>Cmd+Alt+←</kbd> diminui o recuo; com um intervalo
                    selecionado, os dois agem em todas as linhas dele.
                  </p>
                  <p>
                    <kbd className={kbd}>Ctrl+F2</kbd> vincula as tarefas selecionadas em Término-Início;{' '}
                    <kbd className={kbd}>Ctrl+Shift+F2</kbd> desvincula.
                  </p>
                  <p>
                    <kbd className={kbd}>Shift+setas</kbd> seleciona um intervalo; <kbd className={kbd}>Ctrl+C</kbd> e{' '}
                    <kbd className={kbd}>Ctrl+V</kbd> copiam e colam como na planilha; <kbd className={kbd}>Ctrl+D</kbd> preenche abaixo.
                  </p>
                  <p>
                    <kbd className={kbd}>Ctrl+Z</kbd> desfaz e <kbd className={kbd}>Ctrl+Y</kbd> refaz. <kbd className={kbd}>Ctrl+Home</kbd>{' '}
                    e <kbd className={kbd}>Ctrl+End</kbd> vão à primeira e à última linha.
                  </p>
                  <p>
                    <kbd className={kbd}>Shift+F2</kbd> abre as Informações da tarefa; o duplo clique na barra do Gantt, ou numa célula que
                    não se edita (Id, Indicadores, calculadas, ou com a grade bloqueada), também. <kbd className={kbd}>Ctrl+Shift+F5</kbd>{' '}
                    rola o Gantt até a barra da tarefa selecionada.
                  </p>
                  <p>
                    No Gantt, com a edição liberada: arrastar a barra muda o início (cria “Não iniciar antes de”), esticar a ponta direita
                    muda a duração, puxar o avanço muda o % concluída e ligar uma barra a outra cria um vínculo Término-Início. Tudo entra
                    no rascunho e se desfaz com <kbd className={kbd}>Ctrl+Z</kbd>.
                  </p>
                  <p>
                    Arraste o cabeçalho para mudar a ordem das colunas; com o foco no cabeçalho, <kbd className={kbd}>Alt+←</kbd> e{' '}
                    <kbd className={kbd}>Alt+→</kbd> também movem a coluna.
                  </p>
                </HelpNote>
              </span>
            </div>
          )}
          {normalized > 0 && (
            <p className="border-b border-primary-ring bg-primary-soft px-3 py-2 text-xs text-primary-ink">
              {normalized} {normalized === 1 ? 'tarefa foi ajustada' : 'tarefas foram ajustadas'} à regra do Project ao abrir: % concluída
              sem início real recebe o início previsto, e o “Não iniciar antes de” antigo vira “Tipo de restrição” e passa a valer junto das
              predecessoras. O ajuste é gravado junto com a próxima alteração.
            </p>
          )}
          {error && (
            <p id="schedule-error" role="alert" className="border-b border-danger-ring bg-danger-soft p-3 text-sm text-danger">
              {error}
            </p>
          )}
          {/* No Gantt de legalização, tarefa antes da janela é normal (regra 6: só fica fora da sombra);
            o filtro e o indicador continuam, sem a faixa de aviso. */}
          {outside > 0 && !variant && (
            <p className="border-b border-warning-ring bg-warning-soft px-3 py-2 text-xs text-amber-900">
              <CircleAlert size={13} className="mr-1 inline text-warning" aria-hidden />
              {outside} {outside === 1 ? 'tarefa está' : 'tarefas estão'} fora do horizonte de três meses ({projectDate(win.start)} a{' '}
              {projectDate(win.end)}). O filtro “Fora do horizonte” mostra quais.
            </p>
          )}

          {/* Linha do Tempo do Project, por cima da visão: as tarefas marcadas, o período que o Gantt mostra
           * (arraste para rolar o Gantt) e o início e o término do projeto. */}
          {showTimeline && (
            <div className="flex bg-white" data-workspace-stage>
              {/* A borda de baixo é a da própria faixa; o rótulo traz a dele, para as duas alinharem. */}
              <SideLabel className="border-b">Linha do tempo</SideLabel>
              <TimelineSlot
                scrollRef={chartScroll}
                track={view === 'gantt' && presentation !== 'table' ? presentation : ''}
                rangeStart={chartRange.start}
                zoom={zoom}
                items={timelineItems}
                projectStart={analysis.projectStart}
                projectFinish={analysis.projectFinish}
                today={today}
                calendar={draft.calendar}
                selectedId={active?.id}
                onSelect={id => selectTask(id, view === 'gantt')}
                canEdit={canEdit}
                onRemove={id => setTimeline([id], false)}
                showSideLabel={false}
                className="min-w-0 flex-1"
              />
            </div>
          )}
          <div ref={viewArea} className="flex min-h-0 flex-1 border-b border-slate-200">
            <SideLabel>{VIEWS.find(v => v.id === view)!.label}</SideLabel>
            {view === 'gantt' ? (
              <div
                ref={splitArea}
                className="flex min-w-0 flex-1"
                onCopy={e => {
                  if (editor) return;
                  e.preventDefault();
                  e.clipboardData.setData('text/plain', selectionText());
                }}
                onPaste={e => {
                  if (editor) return;
                  e.preventDefault();
                  // Área de transferência sem texto (uma imagem, por exemplo) não apaga a célula.
                  const text = e.clipboardData.getData('text/plain');
                  if (text) pasteText(text);
                }}
              >
                {presentation !== 'chart' && (
                  <div
                    ref={tableScroll}
                    onScroll={e => sync(e.currentTarget, chartScroll.current)}
                    className="min-w-0 overflow-auto"
                    style={{
                      width: presentation === 'split' ? Math.min(tableWidth, tableTotal + 2) : '100%',
                      flex: presentation === 'split' ? 'none' : '1',
                      overflowX: 'scroll',
                    }}
                    role="region"
                    aria-label="Tabela do cronograma"
                    data-tour="medio-tabela"
                    tabIndex={-1}
                    // Cabeçalho e espaço vazio da grade: "Colunas…" e "Restaurar padrão" por cima do menu geral. As
                    // linhas tratam o próprio botão direito; a linha 0 (resumo do plano) fica com o menu geral.
                    onContextMenu={e => {
                      if (e.target instanceof Element && e.target.closest('tbody')) return;
                      contextMenu.open(e, columnsMenu);
                    }}
                  >
                    <table
                      ref={gridRef}
                      className="schedule-grid project-grid"
                      role="grid"
                      aria-label="Cronograma de médio prazo"
                      aria-multiselectable="true"
                      style={{ width: tableTotal }}
                    >
                      <thead>
                        <tr>
                          {visibleCols.map((c, i) => {
                            // Id e Indicadores ficam presas no começo (FIXED_COLS); as outras se arrastam pelo
                            // cabeçalho e caem antes ou depois da coluna alvo conforme a metade em que forem soltas.
                            const fixed = FIXED_COLS.includes(c.key);
                            const side = (e: React.DragEvent<HTMLElement>) => {
                              const r = e.currentTarget.getBoundingClientRect();
                              return fixed || e.clientX > r.left + r.width / 2;
                            };
                            const target = drop?.key === c.key ? drop : undefined;
                            return (
                              <th
                                key={c.key}
                                scope="col"
                                data-col={c.key}
                                tabIndex={0}
                                draggable={!fixed}
                                aria-label={
                                  fixed ? `Coluna ${c.label}, fixa` : `Coluna ${c.label}; arraste ou use Alt com as setas para mover`
                                }
                                title={fixed ? undefined : 'Arraste para mover a coluna; com o foco aqui, Alt+← e Alt+→ também movem'}
                                style={{ width: widths[c.key] ?? c.width }}
                                className={`${c.right ? 'text-right' : ''} ${fixed ? '' : 'cursor-grab'} ${dragCol === c.key ? 'opacity-50' : ''} ${
                                  target
                                    ? target.after
                                      ? 'shadow-[inset_-3px_0_var(--color-primary)]'
                                      : 'shadow-[inset_3px_0_var(--color-primary)]'
                                    : ''
                                }`}
                                onDragStart={e => {
                                  e.dataTransfer.setData('text/plain', c.key);
                                  e.dataTransfer.effectAllowed = 'move';
                                  setDragCol(c.key);
                                }}
                                onDragEnd={() => {
                                  setDragCol(null);
                                  setDrop(null);
                                }}
                                onDragOver={e => {
                                  if (!dragCol || dragCol === c.key) return;
                                  e.preventDefault();
                                  e.dataTransfer.dropEffect = 'move';
                                  const after = side(e);
                                  setDrop(d => (d && d.key === c.key && d.after === after ? d : { key: c.key, after }));
                                }}
                                onDragLeave={e => {
                                  if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                                    setDrop(d => (d?.key === c.key ? null : d));
                                }}
                                onDrop={e => {
                                  e.preventDefault();
                                  const key = dragCol ?? (e.dataTransfer.getData('text/plain') as Col);
                                  if (key && key in COLUMN && key !== c.key) reorder(moveColumn(order, key, c.key, side(e)));
                                  setDragCol(null);
                                  setDrop(null);
                                }}
                                onKeyDown={e => {
                                  // Só com o foco no próprio cabeçalho: no separador, as setas mudam a largura.
                                  if (e.target !== e.currentTarget || !e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight'))
                                    return;
                                  e.preventDefault();
                                  const neighbor = visibleCols[e.key === 'ArrowRight' ? i + 1 : i - 1];
                                  if (!neighbor) return;
                                  reorder(moveColumn(order, c.key, neighbor.key, e.key === 'ArrowRight'));
                                  // Mover o nó no DOM tira o foco dele; devolve depois da nova pintura.
                                  requestAnimationFrame(() =>
                                    gridRef.current?.querySelector<HTMLElement>(`th[data-col="${c.key}"]`)?.focus(),
                                  );
                                }}
                              >
                                {c.key === 'ind' ? (
                                  <span title="Indicadores" data-tour="medio-col-indicadores">
                                    <span aria-hidden>ⓘ</span>
                                    <span className="sr-only">Indicadores</span>
                                  </span>
                                ) : (
                                  <ColumnLabel column={c} />
                                )}
                                <span
                                  role="separator"
                                  aria-label={`Largura de ${c.label}`}
                                  aria-orientation="vertical"
                                  aria-valuemin={36}
                                  aria-valuemax={600}
                                  aria-valuenow={widths[c.key] ?? c.width}
                                  tabIndex={0}
                                  draggable={false}
                                  className="schedule-resize"
                                  // O arrasto para redimensionar usa captura de ponteiro; cancelar o mousedown impede
                                  // que o navegador comece o arrasto de coluna a partir do separador.
                                  onMouseDown={e => e.preventDefault()}
                                  onKeyDown={e => {
                                    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                                      e.preventDefault();
                                      setWidths(w => ({
                                        ...w,
                                        [c.key]: Math.max(36, Math.min(600, (w[c.key] ?? c.width) + (e.key === 'ArrowRight' ? 10 : -10))),
                                      }));
                                    }
                                  }}
                                  onPointerDown={e => {
                                    e.currentTarget.setPointerCapture(e.pointerId);
                                    e.currentTarget.dataset.x = String(e.clientX);
                                    e.currentTarget.dataset.width = String(widths[c.key] ?? c.width);
                                  }}
                                  onPointerMove={e => {
                                    const handle = e.currentTarget;
                                    if (!handle.hasPointerCapture(e.pointerId)) return;
                                    // A largura sai daqui, já calculada: o React zera `currentTarget` ao fim do
                                    // evento, e o atualizador do estado pode rodar só na pintura seguinte. Lido lá
                                    // dentro, `currentTarget.dataset` estourava e derrubava a tela inteira.
                                    const width = Math.max(
                                      36,
                                      Math.min(600, Number(handle.dataset.width) + e.clientX - Number(handle.dataset.x)),
                                    );
                                    oncePerFrame(() => setWidths(w => (w[c.key] === width ? w : { ...w, [c.key]: width })));
                                  }}
                                />
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {planRow && (
                          <tr className="project-plan-row" data-tour="medio-linha-resumo" aria-label={`Resumo do cronograma: ${plan.name}`}>
                            {visibleCols.map(col => (
                              <td
                                key={col.key}
                                aria-readonly
                                className={cellClass(col.key, true)}
                                title={col.key === 'name' ? 'Resumo do cronograma inteiro, calculado das tarefas' : undefined}
                              >
                                {col.key === 'name' ? (
                                  <span className="flex items-center gap-1">
                                    <ChevronDown size={13} className="shrink-0 text-slate-400" aria-hidden />
                                    {planRaw(col.key)}
                                  </span>
                                ) : (
                                  planRaw(col.key)
                                )}
                              </td>
                            ))}
                          </tr>
                        )}
                        {rows.map((t, r) => {
                          const v = roll.get(t.id)!;
                          const isSelected = r === selected.row;
                          const index = indexOfTask(t);
                          // A tarefa gravada e os vínculos dos dois lados saem dos índices, uma vez por linha: cada
                          // célula procurava a tarefa na lista gravada inteira e filtrava todos os vínculos.
                          const old = saved.byId.get(t.id);
                          const linksModified = (saved.linksJson.get(t.id) ?? '[]') !== (draftLinksJson.get(t.id) ?? '[]');
                          const dragged = !!rowDrag && index >= rowDrag.from && index < dragEnd;
                          const dropClass =
                            rowDrop?.id === t.id && !dragged
                              ? rowDrop.edge === 'before'
                                ? 'schedule-drop-before'
                                : 'schedule-drop-after'
                              : '';
                          return (
                            <tr
                              key={t.id}
                              className={`${isSelected ? 'project-row-selected' : ''} ${highlighted(t) ? 'schedule-highlight' : ''} ${dragged ? 'schedule-dragging' : ''} ${dropClass}`}
                              onDragOver={e => {
                                if (!rowDrag || !e.dataTransfer.types.includes(ROW_DRAG)) return;
                                e.preventDefault();
                                e.dataTransfer.dropEffect = 'move';
                                const edge = dropEdge(e);
                                setRowDrop(d => (d?.id === t.id && d.edge === edge ? d : { id: t.id, edge }));
                              }}
                              onDrop={e => {
                                if (!rowDrag || !e.dataTransfer.types.includes(ROW_DRAG)) return;
                                e.preventDefault();
                                const block = rowDrag;
                                setRowDrag(null);
                                setRowDrop(null);
                                moveRows(block.from, block.to, t.id, dropEdge(e), !folded.includes(t.id));
                              }}
                            >
                              {visibleCols.map((col, c) => {
                                const editing = editor?.id === t.id && editor.key === col.key;
                                const selectedCell = r >= bounds.r0 && r <= bounds.r1 && c >= bounds.c0 && c <= bounds.c1;
                                const field =
                                  (
                                    { start: 'plannedStart', end: 'plannedEnd', team: 'teamId', local: 'localId' } as Record<string, string>
                                  )[col.key] ?? col.key;
                                const before = old?.[field as keyof PlanTask],
                                  now = t[field as keyof PlanTask];
                                // Valor idêntico não precisa virar texto para se saber igual (a maioria das células).
                                const modified =
                                  col.key === 'links' ? linksModified : before !== now && JSON.stringify(before) !== JSON.stringify(now);
                                const text = raw(t, col.key);
                                // As opções da lista de predecessoras, montadas uma vez por pintura da grade (e não a cada
                                // tecla no campo): só para a célula em edição com a lista aberta.
                                const linkChoices = editing && editor.list && col.key === 'links' ? linkOptions(t.id) : undefined;
                                // Local herdado do resumo (11/12/2026): aparece mais claro, com a origem na dica.
                                const heir = col.key === 'local' ? inheritedFrom(t) : undefined;
                                const localTip =
                                  col.key !== 'local'
                                    ? ''
                                    : heir
                                      ? ` · Herdado do resumo “${heir.name}”`
                                      : !hasLocals && workLocals.status !== 'loading'
                                        ? `${text ? ' · ' : ''}${workLocals.status === 'error' ? workLocals.message : LOCALS_HINT}`
                                        : '';
                                return (
                                  <td
                                    key={col.key}
                                    role="gridcell"
                                    data-pos={`${r}:${c}`}
                                    tabIndex={selected.row === r && selected.col === c ? 0 : -1}
                                    aria-selected={selectedCell}
                                    aria-readonly={!editable(t, col.key)}
                                    title={`${text}${localTip}${v.summary && LEAF_ONLY.includes(col.key) ? ' · Resumo calculado das subtarefas' : ''}${modified ? ' · Alteração não salva' : ''}${col.key === 'id' && rowsMovable ? ' · Arraste para mover a linha (Alt+Shift+↑/↓)' : ''}`}
                                    className={`group ${cellClass(col.key, v.summary)} ${selectedCell ? 'schedule-selected' : ''} ${modified ? 'schedule-modified' : ''} ${col.key === 'id' && rowsMovable ? 'cursor-grab' : ''}`}
                                    // Arrastar pela coluna Id leva a linha (ou o intervalo selecionado, se ela está nele) com as
                                    // subtarefas, como pegar a linha pelo Id no Project (02/12/2026).
                                    draggable={col.key === 'id' && rowsMovable ? true : undefined}
                                    onDragStart={
                                      col.key === 'id' && rowsMovable
                                        ? e => {
                                            if (r < bounds.r0 || r > bounds.r1) {
                                              setSelected({ row: r, col: c });
                                              setAnchor({ row: r, col: c });
                                            }
                                            setRowDrag(rowBlock(r));
                                            e.dataTransfer.effectAllowed = 'move';
                                            e.dataTransfer.setData(ROW_DRAG, t.id);
                                            // A imagem do arrasto é a linha inteira, não só o Id.
                                            const line = e.currentTarget.closest('tr');
                                            if (line) e.dataTransfer.setDragImage(line, 16, line.offsetHeight / 2);
                                          }
                                        : undefined
                                    }
                                    onDragEnd={
                                      col.key === 'id' && rowsMovable
                                        ? () => {
                                            setRowDrag(null);
                                            setRowDrop(null);
                                          }
                                        : undefined
                                    }
                                    onClick={e => {
                                      if (editor && !editing && !commit()) return;
                                      setSelected({ row: r, col: c });
                                      if (!e.shiftKey) setAnchor({ row: r, col: c });
                                    }}
                                    // Célula que se edita abre o editor; a calculada (Id, Indicadores, folgas…) ou a
                                    // grade bloqueada abrem as Informações da tarefa, como o duplo clique do Project.
                                    onDoubleClick={() => (editable(t, col.key) ? begin(t, col.key) : openInfo(t.id, INFO_TAB[col.key]))}
                                    onKeyDown={e => keyDown(e, t, r, c)}
                                    // Menu da tarefa em qualquer célula; a célula em edição fica com o Recortar, Copiar e
                                    // Colar do campo (regra 4). A tecla de menu e o Shift+F10 na célula chegam aqui também.
                                    onContextMenu={e =>
                                      contextMenu.open(e, () => (editing ? { items: [] } : taskMenu(r, c)), {
                                        fields: 'clipboard',
                                        selection: 'menu',
                                      })
                                    }
                                  >
                                    {editing ? (
                                      col.key === 'team' ? (
                                        <select
                                          ref={editRef}
                                          aria-label={`Recurso de ${t.name}`}
                                          value={editor.text}
                                          onChange={e => {
                                            // "Mais de um recurso…" abre a aba Recursos das Informações da tarefa.
                                            if (e.target.value === MORE_TEAMS) {
                                              setEditor(null);
                                              openInfo(t.id, 'recursos');
                                            } else pickTeam(e.target.value, r, c);
                                          }}
                                          onBlur={commit}
                                          onKeyDown={e => editorKey(e, r, c)}
                                        >
                                          <option value="">Sem recurso</option>
                                          {editor.text.includes(';') && <option value={editor.text}>{teamsLabel(t)} (atual)</option>}
                                          {teamOptions.map(team => (
                                            <option key={team.id} value={team.id}>
                                              {team.company} · {team.name}
                                            </option>
                                          ))}
                                          <option value={MORE_TEAMS}>Mais de um recurso…</option>
                                        </select>
                                      ) : col.key === 'local' ? (
                                        <select
                                          ref={editRef}
                                          aria-label={`Local de ${t.name}`}
                                          value={editor.text}
                                          onChange={e => pickTeam(e.target.value, r, c)}
                                          onBlur={commit}
                                          onKeyDown={e => editorKey(e, r, c)}
                                        >
                                          <option value="">{parentLocalName(t) ? `Do resumo (${parentLocalName(t)})` : 'Sem local'}</option>
                                          {workLocals.locals.map(local => (
                                            <option key={local.id} value={local.id}>
                                              {local.name}
                                            </option>
                                          ))}
                                        </select>
                                      ) : col.key === 'constraintType' ? (
                                        <select
                                          ref={editRef}
                                          aria-label={`Tipo de restrição de ${t.name}`}
                                          value={editor.text}
                                          onChange={e => setEditor({ ...editor, text: e.target.value })}
                                          onBlur={commit}
                                          onKeyDown={e => editorKey(e, r, c)}
                                        >
                                          {CONSTRAINT_TYPES.map(type => (
                                            <option key={type} value={type}>
                                              {CONSTRAINT_LABELS[type]}
                                            </option>
                                          ))}
                                        </select>
                                      ) : (
                                        // O texto digitado mora no campo (`CellInput`): cada tecla redesenha só ele, o
                                        // calendário e a lista de predecessoras, não a grade e o Gantt (22/12/2026).
                                        <CellInput
                                          editor={editor}
                                          inputRef={editRef}
                                          label={`${col.label} de ${t.name}`}
                                          invalid={!!error}
                                          describedBy={error ? 'schedule-error' : undefined}
                                          placeholder={DATE_COLS.includes(col.key) ? 'dd/mm/aa ou vazio' : undefined}
                                          onBlur={commit}
                                          onKeyDown={e => editorKey(e, r, c)}
                                        >
                                          {(text, setText) => (
                                            <>
                                              {editor.calendar && (
                                                <DatePopover
                                                  anchor={editRef}
                                                  value={typedDate(text)}
                                                  today={today}
                                                  calendar={draft.calendar}
                                                  clearable={DATE_COLS.includes(col.key)}
                                                  label={`Calendário de ${col.label} de ${t.name}`}
                                                  onPick={date => pickDate(date, r, c)}
                                                />
                                              )}
                                              {editor.list && col.key === 'links' && (
                                                <PredecessorPopover
                                                  ref={linkListRef}
                                                  anchor={editRef}
                                                  text={text}
                                                  seeded={editor.seeded}
                                                  options={linkChoices ?? []}
                                                  self={(taskIndex.position.get(t.id) ?? -1) + 1}
                                                  summary={summaryOf(t.id)}
                                                  label={`Predecessoras de ${t.name}`}
                                                  onChange={setText}
                                                />
                                              )}
                                            </>
                                          )}
                                        </CellInput>
                                      )
                                    ) : col.key === 'name' ? (
                                      <div className="flex items-center gap-1 truncate" style={{ paddingLeft: t.level * 16 }}>
                                        {v.summary ? (
                                          <button
                                            tabIndex={-1}
                                            aria-label={`${folded.includes(t.id) ? 'Expandir' : 'Recolher'} ${t.name}`}
                                            className="shrink-0 text-slate-500 hover:text-slate-900 disabled:opacity-40"
                                            disabled={filtering}
                                            onClick={e => {
                                              e.stopPropagation();
                                              setFolded(f => (f.includes(t.id) ? f.filter(id => id !== t.id) : [...f, t.id]));
                                            }}
                                          >
                                            {folded.includes(t.id) ? (
                                              <ChevronRight size={13} aria-hidden />
                                            ) : (
                                              <ChevronDown size={13} aria-hidden />
                                            )}
                                          </button>
                                        ) : (
                                          <span className="w-[13px] shrink-0" />
                                        )}
                                        <span className="shrink-0 text-slate-400">{v.number}</span>
                                        <span className="truncate">{t.name}</span>
                                      </div>
                                    ) : col.key === 'ind' ? (
                                      <Indicators
                                        done={v.progress === 100}
                                        constraint={v.summary ? undefined : constraintOf(t)}
                                        holding={info(t.id)?.drivenBy === 'constraint'}
                                        deadline={info(t.id)?.deadlineMissed ? t.deadline : undefined}
                                        conflict={!!info(t.id)?.conflict}
                                        outside={outOfWindow(t.id)}
                                        outsideLabel={variant ? `Fora da ${variant.windowLabel}` : undefined}
                                        notes={!!t.notes}
                                        lob={!!t.lobServiceId}
                                      />
                                    ) : col.key === 'id' && rowsMovable ? (
                                      <span className="flex items-center justify-end gap-0.5 text-slate-400">
                                        <GripVertical size={11} aria-hidden className="shrink-0 opacity-0 group-hover:opacity-100" />
                                        {text}
                                      </span>
                                    ) : CALENDAR_COLS.includes(col.key) && editable(t, col.key) ? (
                                      // O ícone aparece ao passar o mouse e na célula ativa; um clique nele abre o calendário.
                                      <span className="relative block">
                                        {text}
                                        <button
                                          type="button"
                                          tabIndex={-1}
                                          aria-label={`Abrir calendário de ${col.label} de ${t.name}`}
                                          title="Abrir calendário"
                                          // -right-1.5 ocupa o recuo da célula, para não cobrir o fim de "Qua 25/11/26" na largura padrão.
                                          className={`absolute -right-1.5 top-1/2 grid -translate-y-1/2 place-items-center rounded-sm bg-white p-px text-slate-500 hover:text-primary ${selected.row === r && selected.col === c ? '' : 'opacity-0 group-hover:opacity-100'}`}
                                          onClick={e => {
                                            e.stopPropagation();
                                            if (editor && !commit()) return;
                                            setSelected({ row: r, col: c });
                                            setAnchor({ row: r, col: c });
                                            begin(t, col.key);
                                          }}
                                          onDoubleClick={e => e.stopPropagation()}
                                        >
                                          <CalendarDays size={12} aria-hidden />
                                        </button>
                                      </span>
                                    ) : col.key === 'links' && editable(t, col.key) ? (
                                      // Como o calendário das datas: a seta abre a lista de predecessoras (04/12/2026, pedido do Jorge).
                                      <span className="relative block">
                                        {text}
                                        <button
                                          type="button"
                                          tabIndex={-1}
                                          aria-label={`Escolher predecessoras de ${t.name} na lista`}
                                          title="Escolher predecessoras na lista (Alt+↓)"
                                          className={`absolute -right-1.5 top-1/2 grid -translate-y-1/2 place-items-center rounded-sm bg-white p-px text-slate-500 hover:text-primary ${selected.row === r && selected.col === c ? '' : 'opacity-0 group-hover:opacity-100'}`}
                                          onClick={e => {
                                            e.stopPropagation();
                                            if (editor && !commit()) return;
                                            setSelected({ row: r, col: c });
                                            setAnchor({ row: r, col: c });
                                            begin(t, col.key);
                                          }}
                                          onDoubleClick={e => e.stopPropagation()}
                                        >
                                          <ChevronDown size={12} aria-hidden />
                                        </button>
                                      </span>
                                    ) : (
                                      <span className={col.key === 'id' ? 'text-slate-400' : heir ? 'text-slate-400 italic' : ''}>
                                        {text}
                                      </span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {!rows.length && (
                      <p className="p-5 text-sm text-slate-600">
                        {filtering ? 'Nenhuma tarefa neste filtro.' : 'Cronograma vazio. Libere a edição e use “Inserir tarefa”.'}
                      </p>
                    )}
                  </div>
                )}
                {presentation === 'split' && (
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Divisão entre tabela e Gantt"
                    aria-valuenow={tableWidth}
                    aria-valuemin={240}
                    aria-valuemax={2400}
                    tabIndex={0}
                    title="Arraste para mudar a divisão; duplo clique divide a tela ao meio"
                    className="w-1.5 shrink-0 cursor-col-resize bg-slate-200 hover:bg-primary-ring focus:bg-primary focus:outline-none"
                    onDoubleClick={splitInHalf}
                    onKeyDown={e => {
                      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                        e.preventDefault();
                        setTableWidth(w => Math.max(240, Math.min(2400, w + (e.key === 'ArrowRight' ? 40 : -40))));
                      }
                    }}
                    onPointerDown={e => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      e.currentTarget.dataset.x = String(e.clientX);
                      e.currentTarget.dataset.width = String(Math.min(tableWidth, tableTotal + 2));
                    }}
                    onPointerMove={e => {
                      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                      // Calculada aqui, não no quadro seguinte: até lá o React já zerou `currentTarget`.
                      const width = Math.max(
                        240,
                        Math.min(2400, Number(e.currentTarget.dataset.width) + e.clientX - Number(e.currentTarget.dataset.x)),
                      );
                      oncePerFrame(() => setTableWidth(width));
                    }}
                  />
                )}
                {presentation !== 'table' && (
                  <GanttChart
                    rows={ganttRows}
                    links={ganttLinks}
                    window={win}
                    today={today}
                    zoom={zoom}
                    rowHeight={metrics.row}
                    headerHeight={metrics.head}
                    calendar={draft.calendar}
                    showBaseline={!!baseId}
                    showCritical={showCritical}
                    showSlack={showSlack}
                    showPath={showPath}
                    selectedId={active?.id}
                    onSelect={onGanttSelect}
                    scrollRef={chartScroll}
                    onScroll={onGanttScroll}
                    showResourceNames={showResourceNames}
                    canEdit={canEdit}
                    onMoveTask={onGanttMove}
                    onResizeTask={onGanttResize}
                    onProgressTask={onGanttProgress}
                    onLinkTasks={onGanttLink}
                    onOpenTask={onGanttOpen}
                    onTaskMenu={onGanttTaskMenu}
                    className="min-w-0 flex-1"
                  />
                )}
              </div>
            ) : view === 'team' ? (
              <div className="flex min-w-0 flex-1 flex-col overflow-hidden" role="region" aria-label="Planejador de Equipe">
                <TeamPlanner
                  tasks={draft.tasks}
                  info={analysis.info}
                  teams={teams}
                  calendar={draft.calendar}
                  window={win}
                  today={today}
                  zoom={zoom}
                  selectedId={active?.id}
                  onSelect={id => selectTask(id)}
                  canEdit={canEdit}
                  onAssign={assignTeam}
                  onMove={moveTask}
                  onOpenTask={id => openInfo(id)}
                  className="min-h-0 flex-1"
                />
              </div>
            ) : view === 'usage' ? (
              <div className="flex min-w-0 flex-1 flex-col overflow-hidden" role="region" aria-label="Uso dos Recursos">
                <ResourceUsageView
                  tasks={draft.tasks}
                  info={analysis.info}
                  teams={teams}
                  calendar={draft.calendar}
                  window={win}
                  today={today}
                  zoom={zoom}
                  selectedId={active?.id}
                  onSelect={id => selectTask(id)}
                  onOpenTask={id => openInfo(id)}
                  className="min-h-0 flex-1"
                />
              </div>
            ) : (
              <div className="flex min-w-0 flex-1 flex-col overflow-hidden" role="region" aria-label="Planilha de Recursos">
                <ResourceSheetView
                  tasks={draft.tasks}
                  info={analysis.info}
                  teams={teams}
                  calendar={draft.calendar}
                  workId={plan.workId}
                  className="min-h-0 flex-1"
                />
              </div>
            )}
          </div>
          {/* Barra de status do Project: estado à esquerda; atalhos das visões e zoom à direita. */}
          <div
            data-tour="medio-status"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-slate-100 px-3 py-1 text-xs text-slate-600"
            role="group"
            aria-label="Barra de status"
          >
            <span className={busy || dirty || editor ? 'font-semibold text-slate-800' : ''}>
              {editor ? 'Editando' : saveError || recovered?.staleHash ? 'Alterações não salvas' : busy || dirty ? 'Salvando…' : 'Pronto'}
            </span>
            <span>
              Novas tarefas: <strong>Agendadas automaticamente</strong>
            </span>
            <span>
              {draft.tasks.length} tarefas · {draft.links.length} vínculos · {criticalCount} críticas
            </span>
            {draft.calendar.projectStart && (
              <button
                type="button"
                className="underline-offset-2 hover:underline"
                onClick={() => setProjectInfoOpen(true)}
                title="Data de início do projeto: toda tarefa sem predecessora começa nela"
              >
                Início do projeto: {projectDate(draft.calendar.projectStart)}
              </button>
            )}
            {analysis.projectFinish && <span>Fim do projeto: {projectDate(analysis.projectFinish)}</span>}
            {!draft.tasks.some(t => t.progress > 0) && <span>Sem avanço lançado ainda</span>}
            <div className="ml-auto flex flex-wrap items-center gap-1">
              <button
                type="button"
                className={`flex h-7 w-8 items-center justify-center rounded ${fullScreen ? 'bg-white text-primary-ink shadow-sm' : 'hover:bg-white/70'}`}
                aria-label={fullScreen ? 'Sair da tela cheia (barra de status)' : 'Tela cheia (barra de status)'}
                title={fullScreen ? 'Sair da tela cheia (Esc)' : 'Tela cheia'}
                aria-pressed={fullScreen}
                onClick={toggleFullScreen}
              >
                {fullScreen ? <Minimize2 size={15} aria-hidden /> : <Maximize2 size={15} aria-hidden />}
              </button>
              <span data-tour="medio-status-visoes" role="group" aria-label="Modos de exibição" className="flex items-center gap-0.5">
                {VIEWS.map(v => (
                  <button
                    key={v.id}
                    type="button"
                    className={`flex h-7 w-8 items-center justify-center rounded ${view === v.id ? 'bg-white text-primary-ink shadow-sm' : 'hover:bg-white/70'}`}
                    aria-label={v.label}
                    title={v.label}
                    aria-pressed={view === v.id}
                    onClick={() => switchView(v.id)}
                  >
                    <v.Icon size={15} aria-hidden />
                  </button>
                ))}
              </span>
              {view === 'gantt' && (
                <span
                  data-tour="medio-apresentacao"
                  role="group"
                  aria-label="Tabela e Gantt"
                  className="ml-1 flex items-center gap-0.5 border-l border-slate-300 pl-1"
                >
                  {(
                    [
                      { id: 'split', label: 'Tabela e Gantt', Icon: PanelLeft },
                      { id: 'table', label: 'Somente tabela', Icon: Table2 },
                      { id: 'chart', label: 'Somente Gantt', Icon: ChartGantt },
                    ] as const
                  ).map(m => (
                    <button
                      key={m.id}
                      type="button"
                      className={`flex h-7 w-8 items-center justify-center rounded ${presentation === m.id ? 'bg-white text-primary-ink shadow-sm' : 'hover:bg-white/70'}`}
                      aria-label={m.label}
                      title={m.label}
                      aria-pressed={presentation === m.id}
                      onClick={() => setPresentation(m.id)}
                    >
                      <m.Icon size={15} aria-hidden />
                    </button>
                  ))}
                  <button
                    type="button"
                    data-testid="dividir-ao-meio"
                    className="flex h-7 w-8 items-center justify-center rounded hover:bg-white/70"
                    aria-label="Dividir ao meio: tabela à esquerda e Gantt à direita"
                    title="Dividir ao meio: tabela à esquerda e Gantt à direita"
                    onClick={splitInHalf}
                  >
                    <Columns2 size={15} aria-hidden />
                  </button>
                </span>
              )}
              {((view === 'gantt' && presentation !== 'table') || view === 'team' || view === 'usage') && (
                <ZoomSlider zoom={zoom} onChange={setZoom} />
              )}
            </div>
          </div>
        </div>
      </div>
      {active && view !== 'resources' && (
        <aside
          data-tour="medio-detalhes"
          className={fullDetails ? 'fixed inset-0 z-40 overflow-auto bg-white p-5' : 'border-t border-slate-200 bg-slate-50 p-4'}
          aria-label="Detalhes da tarefa"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="mr-auto text-sm font-bold text-slate-900">
              {roll.get(active.id)?.number} · {active.name}
            </h3>
            <button className="button-ghost" onClick={() => setFullDetails(!fullDetails)}>
              {fullDetails ? 'Fechar tela cheia' : 'Detalhes em tela cheia'}
            </button>
            {meeting && (
              <span data-tour="medio-reuniao-navegar" className="flex flex-wrap items-center gap-2">
                <button className="button-ghost" onClick={() => focus(selected.row - 1, selected.col)}>
                  Anterior
                </button>
                <button className="button-ghost" onClick={() => focus(selected.row + 1, selected.col)}>
                  Próxima
                </button>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={reviewed.includes(active.id)}
                    onChange={e => setReviewed(e.target.checked ? [...reviewed, active.id] : reviewed.filter(id => id !== active.id))}
                  />{' '}
                  Revisado nesta reunião
                </label>
              </span>
            )}
          </div>
          <p className="mt-3 text-sm leading-6 text-slate-700">
            {raw(active, 'start')} a {raw(active, 'end')} · {raw(active, 'duration')} · {raw(active, 'progress')} concluída · Início real{' '}
            {raw(active, 'actualStart')} · Término real {raw(active, 'actualEnd')} · Predecessoras {raw(active, 'links') || '—'}
            {baseId ? ` · Variação contra a base ${raw(active, 'variance') || '—'} dias` : ''}
          </p>
          {info(active.id) && (
            <p className="mt-1 text-sm leading-6 text-slate-700">
              Início tardio {raw(active, 'lateStart')} · Término tardio {raw(active, 'lateFinish')} · Folga total{' '}
              {raw(active, 'totalSlack')} · Folga livre {raw(active, 'freeSlack')} · Crítica {raw(active, 'critical')}
              {!roll.get(active.id)?.summary && constraintOf(active).type !== 'ASAP'
                ? ` · Restrição: ${constraintText(constraintOf(active))}`
                : ''}
              {active.deadline ? ` · Prazo final: ${projectDate(active.deadline)}` : ''}
              {info(active.id)?.drivenBy === 'network'
                ? ` · Predecessoras determinantes: ${info(active.id)!
                    .driverIds.map(id => draft.tasks.findIndex(t => t.id === id) + 1)
                    .join('; ')}`
                : info(active.id)?.drivenBy === 'project'
                  ? ' · Começa na data de início do projeto'
                  : ''}
            </p>
          )}
          <p className="mt-1 text-xs text-slate-500">
            % alvo em {formatDate(reference)}: {raw(active, 'target')} — leitura de tempo decorrido, não medição física.
          </p>
          <div data-tour="medio-anotacoes" className="mt-4">
            <label className="block text-xs font-semibold text-slate-600">
              Anotações e encaminhamentos
              <textarea
                key={active.id}
                className="field mt-1.5 min-h-24 whitespace-pre-wrap font-normal"
                readOnly={!canEdit}
                value={active.notes ?? ''}
                onChange={e => {
                  try {
                    applyCells([{ id: active.id, key: 'notes', text: e.target.value }]);
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              />
            </label>
            <button
              className="button-ghost mt-2"
              disabled={!canEdit || !active.notes}
              onClick={() =>
                applyCells([
                  {
                    id: active.id,
                    key: 'notes',
                    text: active
                      .notes!.split('\n')
                      .map(l => (l.trim() ? `• ${l}` : l))
                      .join('\n'),
                  },
                ])
              }
            >
              Transformar linhas em tópicos
            </button>
          </div>
          <details
            data-tour="medio-historico-tarefa"
            className="mt-4"
            open={historyOpen}
            onToggle={e => setHistoryOpen(e.currentTarget.open)}
          >
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">Histórico da tarefa</summary>
            {historyOpen && <TaskHistory workId={plan.workId} taskId={active.id} users={data.users} show={show} />}
          </details>
        </aside>
      )}
      <details data-tour="medio-calendario" className="border-t border-slate-200 p-3 text-sm">
        <summary className="cursor-pointer font-semibold text-slate-700">Calendário de trabalho</summary>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {[0, 1, 2, 3, 4, 5, 6].map(day => (
            <label key={day}>
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={draft.calendar.weekdays.includes(day)}
                onChange={e => {
                  const calendar = {
                    ...draft.calendar,
                    weekdays: e.target.checked ? [...draft.calendar.weekdays, day] : draft.calendar.weekdays.filter(d => d !== day),
                  };
                  try {
                    stage({ ...draft, calendar, tasks: scheduleTasks(draft.tasks, draft.links, calendar) });
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              />{' '}
              {WEEKDAYS[day]}
            </label>
          ))}
          {(['hoursPerDay', 'daysPerMonth'] as const).map(key => (
            <label key={key}>
              {key === 'hoursPerDay' ? 'Horas por dia' : 'Dias por mês'}
              <input
                className="field w-24"
                type="number"
                disabled={!canEdit}
                value={draft.calendar[key]}
                onChange={e => {
                  const calendar = { ...draft.calendar, [key]: Number(e.target.value) };
                  try {
                    stage({ ...draft, calendar, tasks: scheduleTasks(draft.tasks, draft.links, calendar) });
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              />
            </label>
          ))}
          <div data-tour="medio-dias-sem-trabalho" className="flex flex-wrap items-center gap-2">
            <button type="button" className="button-ghost px-3 py-1.5" onClick={() => setOffDaysOpen(true)}>
              <CalendarDays size={14} aria-hidden /> Dias sem trabalho
            </button>
            <span className="text-xs text-slate-500">{offDaysSummary(draft.calendar.holidays, win)}</span>
          </div>
          <HelpNote title="Formatos aceitos" label="Durações e predecessoras">
            <p>Duração aceita “10 dias”, “10 dias corridos”, “8h”, “1 mês” e “0 dias” (marco).</p>
            <p>
              Predecessoras usam o Id da linha, como no Project: “12”, “12;14”, “27TI+6 dias”, “12II+2 dias corridos”, “5TT-1 dia”. Um
              resumo também se vincula: como predecessora, vale o término (ou o início) do grupo inteiro; como sucessora, todas as
              subtarefas esperam a predecessora, e só entram Término-Início e Início-Início. Resumo e as próprias subtarefas não se
              vinculam.
            </p>
            <p>
              Tipo de restrição aceita o nome do Project ou a sigla: NIAD, NIDD, NTAD, NTDD, DIE, DTE, OMBP, OMTP. Digitar o início cria
              “Não iniciar antes de”; digitar o término, “Não terminar antes de”. Prazo final não move a tarefa: reduz a folga e acende o
              indicador quando o término passa dele.
            </p>
          </HelpNote>
        </div>
      </details>
      {projectInfoOpen && (
        <ProjectInfoDialog
          tasks={draft.tasks}
          links={draft.links}
          calendar={draft.calendar}
          today={today}
          canEdit={canEdit}
          onClose={() => setProjectInfoOpen(false)}
          onApply={projectStart => {
            const calendar = withProjectStart(draft.calendar, projectStart);
            try {
              stage({ ...draft, calendar, tasks: scheduleTasks(draft.tasks, draft.links, calendar) });
            } catch (err) {
              return (err as Error).message;
            }
          }}
        />
      )}
      {offDaysOpen && (
        <NonWorkingDaysDialog
          initial={draft.calendar.holidays}
          weekdays={draft.calendar.weekdays}
          firstMonth={win.start.slice(0, 7)}
          today={today}
          canEdit={canEdit}
          onClose={() => setOffDaysOpen(false)}
          onApply={holidays => {
            const calendar = { ...draft.calendar, holidays };
            try {
              stage({ ...draft, calendar, tasks: scheduleTasks(draft.tasks, draft.links, calendar) });
            } catch (err) {
              return (err as Error).message;
            }
          }}
        />
      )}
      <div className="flex flex-wrap gap-3 border-t border-slate-200 p-3">
        <button
          type="button"
          data-tour="medio-exportar"
          className="button-ghost inline-flex items-center gap-1.5"
          disabled={!draft.tasks.length}
          onClick={exportXml}
          title="Baixa o cronograma como XML do Project, com restrições, prazos, folgas e caminho crítico"
        >
          <Download size={14} aria-hidden /> Exportar para o Project (.xml)
        </button>
        <button
          type="button"
          data-tour="medio-imprimir"
          data-testid="imprimir-cronograma"
          className="button-ghost inline-flex items-center gap-1.5"
          onClick={openPrint}
          title="Imprime a tabela e o Gantt como estão na tela, em A3 deitada (Ctrl+P)"
        >
          <Printer size={14} aria-hidden /> Imprimir
        </button>
        {!readOnly && !dirty && !editor && (
          <>
            <span data-tour="medio-definir-base" className="inline-flex">
              {baselineForm('Definir linha de base')}
            </span>
            {variant ? (
              variant.footerExtra
            ) : (
              <span data-tour="medio-novo-plano" className="inline-flex">
                <NewPlanDrawer workId={plan.workId} plans={plans} today={today} onDone={choose} />
              </span>
            )}
          </>
        )}
        {dirty && (!!saveError || !!recovered?.staleHash) && (
          <button data-tour="medio-descartar" className="button-ghost" onClick={() => void discardDraft()}>
            Descartar alterações não salvas
          </button>
        )}
      </div>
      {/* Fora da área da grade: copiar e colar dentro do diálogo não pode cair no Ctrl+C/Ctrl+V da tabela. */}
      {infoTask && (
        <TaskInfoDialog
          key={infoTask.id}
          title={`${draft.tasks.indexOf(infoTask) + 1} · ${infoTask.name}`}
          subtitle={`EDT ${roll.get(infoTask.id)?.number ?? ''} · ${raw(infoTask, 'start')} a ${raw(infoTask, 'end')} · ${raw(infoTask, 'duration')}`}
          summary={summaryOf(infoTask.id)}
          initial={infoValues(infoTask)}
          initialTab={infoOpen?.tab}
          canEdit={canEdit}
          editable={{
            name: editable(infoTask, 'name'),
            duration: editable(infoTask, 'duration') && !infoTask.actualEnd,
            progress: editable(infoTask, 'progress'),
            start: editable(infoTask, 'start') && !infoTask.actualStart,
            end: editable(infoTask, 'end') && !infoTask.actualEnd,
            links: editable(infoTask, 'links'),
            team: editable(infoTask, 'team'),
            local: editable(infoTask, 'local'),
            constraintType: editable(infoTask, 'constraintType'),
            constraintDate: editable(infoTask, 'constraintDate'),
            deadline: editable(infoTask, 'deadline'),
            notes: editable(infoTask, 'notes'),
            timeline: canEdit,
          }}
          // Fora da lista: a própria tarefa, as subtarefas dela e os resumos acima (vínculo recusado pelo motor).
          options={linkOptions(infoTask.id)}
          teams={teamOptions}
          locals={variant ? undefined : { options: workLocals.locals, inherited: parentLocalName(infoTask) }}
          onApply={(changes, timeline) => applyInfo(infoTask.id, changes, timeline)}
          onClose={closeInfo}
          pendency={
            canPend
              ? {
                  blocked: pendingBlock(infoTask),
                  // O formulário da pendência abre no lugar deste diálogo, que é modal.
                  onCreate: () => {
                    setPending(pendingSource(infoTask));
                    setInfoOpen(null);
                  },
                }
              : undefined
          }
        />
      )}
      {pending && <CreatePendingDialog workId={plan.workId} source={pending} open onClose={() => setPending(null)} />}
      {carrying && canCarry && (
        <CarryToWeekDialog
          workId={plan.workId}
          leaves={draft.tasks.filter(t => !roll.get(t.id)?.summary)}
          selected={leavesOfSelection(draft.tasks, new Set(selectedTasks.map(t => t.id)), filtering ? included : undefined)}
          preferSelection={bounds.r1 > bounds.r0 || !!(active && roll.get(active.id)?.summary)}
          teams={teams}
          localOf={id => locals.get(id)?.localId}
          calendar={draft.calendar}
          commitments={data.commitments.filter(c => c.workId === plan.workId)}
          today={today}
          actor={{ id: actorId, role: data.users.find(u => u.id === actorId)?.role ?? 'viewer' }}
          execute={execute}
          onClose={() => setCarrying(false)}
        />
      )}
      {printSheets}
    </div>
  );
}

/** O campo de texto da célula em edição (22/12/2026). O texto digitado é estado deste componente, não do
 * cronograma: cada tecla redesenha só o campo e o que acompanha o texto (`children`: o calendário e a lista de
 * predecessoras), e não a grade inteira com o Gantt, como acontecia com o texto no estado do `Sheet`. A grade
 * lê o texto de `TYPED` quando grava (Enter, Tab, clique fora, botões), pelos mesmos caminhos de antes: `onBlur`
 * e `onKeyDown` são os dela, e `inputRef` é o `editRef` que ela foca e usa de âncora. */
function CellInput({
  editor,
  inputRef,
  label,
  invalid,
  describedBy,
  placeholder,
  onBlur,
  onKeyDown,
  children,
}: {
  /** O editor aberto pela grade. Objeto novo é editor novo (ou o mesmo com outro texto posto pela grade). */
  editor: CellEditor;
  inputRef: RefObject<(HTMLInputElement & HTMLSelectElement) | null>;
  label: string;
  invalid: boolean;
  describedBy?: string;
  placeholder?: string;
  onBlur: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  /** O que fica junto do campo e depende do texto: recebe o texto de agora e como trocá-lo. */
  children: (text: string, setText: (text: string) => void) => ReactNode;
}) {
  // Abre com o que já foi digitado neste editor (a célula pode sair da tela e voltar) ou com o texto dele.
  const [text, setText] = useState(() => typedText(editor));
  // A grade trocou o editor sem fechar a célula (data do calendário recusada, Alt+↓): o campo mostra o texto
  // que veio nele (ajuste durante o render, sem efeito).
  const [seen, setSeen] = useState(editor);
  if (seen !== editor) {
    setSeen(editor);
    setText(typedText(editor));
  }
  const change = (next: string) => {
    TYPED.set(editor, next);
    setText(next);
  };
  return (
    <>
      <input
        ref={inputRef}
        aria-label={label}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        value={text}
        placeholder={placeholder}
        onChange={e => change(e.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
      {children(text, change)}
    </>
  );
}

/** Nome da visão em pé na borda esquerda, como o "GANTT DE CONTROLE" e o "LINHA DO TEMPO" do Project. */
/* O texto fica em posição absoluta: a altura da linha é a da faixa ou da visão ao lado, nunca a do
 * rótulo. Quando não cabe em pé numa linha só (a Linha do Tempo é baixa), quebra em duas colunas. */
function SideLabel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div aria-hidden className={`relative w-6 shrink-0 overflow-hidden border-r border-slate-200 bg-slate-100 ${className}`}>
      <span className="absolute inset-0 flex rotate-180 items-center justify-center py-1.5 text-center text-[10px] font-semibold uppercase leading-[11px] tracking-[0.08em] text-slate-500 [writing-mode:vertical-rl]">
        {children}
      </span>
    </div>
  );
}

/** A Linha do Tempo ligada à rolagem do Gantt. Fica num componente à parte para a rolagem só
 * repintar a faixa, não a tabela inteira: escuta o `scroll` do Gantt e converte pixels em dias pela
 * escala (`GANTT_DAY_PX`), a partir do começo do período desenhado. `track` muda quando o Gantt
 * aparece, some ou troca de lugar, para a escuta passar ao elemento novo; vazio é sem Gantt na
 * tela, e aí a faixa não mostra o período visível nem rola nada. */
function TimelineSlot({
  scrollRef,
  track,
  rangeStart,
  zoom,
  ...band
}: Omit<TimelineBandProps, 'visible' | 'onPan'> & {
  scrollRef: RefObject<HTMLDivElement | null>;
  track: string;
  rangeStart: string;
  zoom: GanttZoom;
}) {
  const [pos, setPos] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const node = track ? scrollRef.current : null;
    let frame = 0;
    const read = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = node && node.clientWidth > 0 ? { left: node.scrollLeft, width: node.clientWidth } : null;
        setPos(p => (p && next && p.left === next.left && p.width === next.width ? p : next));
      });
    };
    read();
    if (!node) return () => cancelAnimationFrame(frame);
    node.addEventListener('scroll', read, { passive: true });
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener('scroll', read);
      observer.disconnect();
    };
  }, [scrollRef, track]);
  const px = GANTT_DAY_PX[zoom];
  const first = pos ? Math.floor(pos.left / px) : 0;
  const visible = pos
    ? { start: addUtcDays(rangeStart, first), end: addUtcDays(rangeStart, Math.max(first, Math.ceil((pos.left + pos.width) / px) - 1)) }
    : undefined;
  const onPan = (start: string) => {
    const node = scrollRef.current;
    if (node) node.scrollLeft = Math.max(0, dateX(start, rangeStart, zoom));
  };
  return <TimelineBand {...band} visible={visible} onPan={track ? onPan : undefined} />;
}

/** Controle deslizante de zoom da barra de status do Project: − abre a escala (meses), + fecha
 * (dias). Vale para o Gantt, o Planejador de Equipe e o Uso dos Recursos. */
function ZoomSlider({ zoom, onChange }: { zoom: GanttZoom; onChange: (zoom: GanttZoom) => void }) {
  const at = ZOOMS.indexOf(zoom);
  const button = 'flex h-7 w-6 items-center justify-center rounded hover:bg-white/70 disabled:opacity-40';
  return (
    <span data-tour="medio-zoom" className="ml-1 flex items-center gap-1 border-l border-slate-300 pl-2">
      <button
        type="button"
        className={button}
        disabled={at <= 0}
        onClick={() => onChange(ZOOMS[at - 1])}
        aria-label="Diminuir o zoom"
        title="Diminuir o zoom"
      >
        <Minus size={13} aria-hidden />
      </button>
      <input
        type="range"
        min={0}
        max={ZOOMS.length - 1}
        step={1}
        value={at}
        className="w-20 accent-primary"
        aria-label="Zoom da escala de tempo"
        aria-valuetext={ZOOM_LABELS[zoom]}
        onChange={e => onChange(ZOOMS[Number(e.target.value)])}
      />
      <button
        type="button"
        className={button}
        disabled={at >= ZOOMS.length - 1}
        onClick={() => onChange(ZOOMS[at + 1])}
        aria-label="Aumentar o zoom"
        title="Aumentar o zoom"
      >
        <Plus size={13} aria-hidden />
      </button>
      <span className="w-14 tabular-nums">{ZOOM_LABELS[zoom]}</span>
    </span>
  );
}

/** Rótulo do cabeçalho, com a marca do tour "Como usar" nas colunas que ele explica. Cada marca vai
 * escrita por extenso porque tests/tour-targets.test.ts procura o texto `data-tour="…"` no código. */
function ColumnLabel({ column }: { column: Column }) {
  switch (column.key) {
    case 'progress':
      return <span data-tour="medio-col-avanco">{column.label}</span>;
    case 'duration':
      return <span data-tour="medio-col-duracao">{column.label}</span>;
    case 'actualStart':
      return <span data-tour="medio-col-reais">{column.label}</span>;
    case 'start':
      return <span data-tour="medio-col-datas">{column.label}</span>;
    case 'links':
      return <span data-tour="medio-col-predecessoras">{column.label}</span>;
    case 'team':
      return <span data-tour="medio-col-recursos">{column.label}</span>;
    case 'local':
      return <span data-tour="medio-col-local">{column.label}</span>;
    case 'lateStart':
      return <span data-tour="medio-col-tardias">{column.label}</span>;
    case 'totalSlack':
      return <span data-tour="medio-col-folgas">{column.label}</span>;
    case 'constraintType':
      return <span data-tour="medio-col-restricao">{column.label}</span>;
    case 'deadline':
      return <span data-tour="medio-col-prazo">{column.label}</span>;
    case 'target':
      return <span data-tour="medio-col-alvo">{column.label}</span>;
    case 'variance':
      return <span data-tour="medio-col-variacao">{column.label}</span>;
    default:
      return <>{column.label}</>;
  }
}

/** Coluna de indicadores do Project: ícone e texto, nunca só cor. A restrição aparece sempre que não
 * é "O mais breve possível", no tom da flexibilidade (semiflexível em azul, inflexível em vermelho,
 * "O mais tarde possível" em cinza), e diz quando é ela que está segurando a data. */
function Indicators({
  done,
  constraint,
  holding,
  deadline,
  conflict,
  outside,
  outsideLabel = 'Fora do horizonte de três meses',
  notes,
  lob = false,
}: {
  done: boolean;
  constraint?: { type: ConstraintType; date?: string };
  holding?: boolean;
  deadline?: string;
  conflict: boolean;
  outside: boolean;
  outsideLabel?: string;
  notes: boolean;
  /** Linha que veio da Linha de Balanço (Gantt de legalização). */
  lob?: boolean;
}) {
  const flexibility = constraint ? constraintFlexibility(constraint.type) : 'flexible';
  const items = [
    done && { Icon: Check, label: 'Tarefa concluída', tone: 'text-success' },
    constraint &&
      constraint.type !== 'ASAP' && {
        Icon: CalendarClock,
        label: `${constraintText(constraint)}${holding ? ' · segurando a data' : ''}`,
        tone: flexibility === 'inflexible' ? 'text-danger' : flexibility === 'semi' ? 'text-primary' : 'text-slate-500',
      },
    deadline && { Icon: TriangleAlert, label: `Prazo final perdido: termina depois de ${projectDate(deadline)}`, tone: 'text-danger' },
    conflict && {
      Icon: Link2Off,
      label: 'Vínculo desrespeitado: a restrição ou a data real prendem a tarefa antes do que a predecessora permite',
      tone: 'text-danger',
    },
    outside && { Icon: CircleAlert, label: outsideLabel, tone: 'text-warning' },
    notes && { Icon: StickyNote, label: 'Tem anotações', tone: 'text-slate-500' },
  ].filter(Boolean) as { Icon: typeof Check; label: string; tone: string }[];
  return (
    <span className="flex items-center gap-0.5">
      {items.map(({ Icon, label, tone }) => (
        <span key={label} title={label} className={tone}>
          <Icon size={13} aria-hidden />
          <span className="sr-only">{label}</span>
        </span>
      ))}
      {lob && (
        <span
          title="Veio da Linha de Balanço: “Trazer da Linha de Balanço” de novo atualiza início, duração e %"
          className="rounded border border-primary-ring bg-primary-soft px-0.5 text-[9px] leading-3 font-bold text-primary-ink"
        >
          LB
        </span>
      )}
    </span>
  );
}

/** Revisões de uma tarefa, lidas de /api/history: o histórico saiu do snapshot (chega vazio do
 * servidor) e só é pedido com o painel aberto. A ordem já vem do servidor, da mais recente para a
 * mais antiga. `show` é a formatação da tela (datas no formato do Project, recurso pelo nome). */
function TaskHistory({
  workId,
  taskId,
  users,
  show,
}: {
  workId: string;
  taskId: string;
  users: User[];
  show: (key: string, v: unknown) => string;
}) {
  const ids = useMemo(() => [taskId], [taskId]);
  const { status, events, reload } = useHistory(workId, ids, { action: 'plan_task_revision', limit: 50 });
  if (status === 'loading' && !events.length)
    return (
      <p role="status" className="mt-2 text-xs text-slate-500">
        Carregando histórico…
      </p>
    );
  if (status === 'error')
    return (
      <p role="alert" className="mt-2 text-xs text-danger">
        Não foi possível carregar o histórico.{' '}
        <button type="button" className="text-link" onClick={reload}>
          Tentar de novo
        </button>
      </p>
    );
  if (!events.length) return <p className="mt-2 text-xs text-slate-500">Nenhuma revisão registrada para esta tarefa.</p>;
  return (
    <div className="mt-2 divide-y divide-slate-200">
      {events.map(h => (
        <div key={h.id} className="py-2 text-xs">
          <p className="text-slate-600">
            {formatDate(h.occurredAt.slice(0, 10))} {h.occurredAt.slice(11, 19)} ·{' '}
            {users.find(u => u.id === h.authorId)?.name ?? h.authorId} · {String(h.changes.reason ?? 'Motivo não registrado')}
          </p>
          <dl className="mt-1 whitespace-pre-wrap">
            {Object.entries((h.changes.fields ?? {}) as Record<string, { before: unknown; after: unknown }>).map(([field, change]) => (
              <div key={field}>
                <dt className="font-semibold text-slate-800">{fieldLabels[field] ?? field}</dt>
                <dd className="text-slate-600">
                  {show(field, change.before)} → {show(field, change.after)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}
