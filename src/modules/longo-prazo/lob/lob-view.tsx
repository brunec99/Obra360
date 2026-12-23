'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import {
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  Coins,
  Download,
  Eraser,
  Flag,
  History,
  Info,
  LoaderCircle,
  Lock,
  LockOpen,
  Minus,
  MoreHorizontal,
  Plus,
  Printer,
  Redo2,
  Ruler,
  Search,
  SquarePlus,
  Table2,
  Trash2,
  TriangleAlert,
  Undo2,
  Upload,
  Waypoints,
  X,
} from 'lucide-react';
import {
  activityFinish,
  baselineFinishDate,
  closedMeasurements,
  deadlineDelay,
  delayDays,
  formatMonths,
  isLate,
  isMilestone,
  lobSpan,
  measuredPercents,
  normalizeName,
  plannedPercent,
  removeSlackPreview,
  workdayDelta,
  type LobActivity,
  type LobBaseline,
  type LobCalendar,
  type LobCommand,
  type LobData,
  type LobPackageEdit,
  type LocalDate,
} from '@/domain/lob';
import { durationGap, lobDurations, type LobDurations } from '@/domain/lob-agent-summary';
import { isStartedActivity, planPackageMove, type PackageMoveResult } from '@/domain/lob-package';
import { isDefaultLobCalendar, lobCalendarLabel } from '@/domain/lob-calendar';
import {
  lobUndoEffect,
  lobUndoEntry,
  lobUndoLabel,
  mergeTouched,
  revertChangesCommand,
  shortUndoLabel,
  undoDatesCommand,
  type LobUndoEntry,
} from '@/domain/lob-undo';
import {
  formatIdp,
  IDP_CURRENT_HINT,
  IDP_CURRENT_LABEL,
  IDP_TONE_LABEL,
  idpTone,
  type IdpTone,
  lobPerformance,
  type LobPerformance,
  type LobWeights,
  outsideIdpText,
  performanceBaseline,
  weightedProgress,
  weightingLabel,
} from '@/domain/lob-performance';
import { lobCriticalPath } from '@/domain/lob-critical';
import { compareScenario } from '@/domain/lob-scenario';
import { addDays, isLocalDate } from '@/domain/long-term-plan';
import { isLobScheduleCommand } from '@/application/use-cases/lob-commands';
import { useDeveloper, useModules, usePlanning } from '@/modules/planejamento/planning-provider';
import { hasSectionAccess } from '@/application/module-access';
import { CreatePendingDialog, type PendingSource } from '@/modules/pendencias/create-pending-dialog';
import { Callout, LoadState, StatCard } from '@/modules/planejamento/ui';
import { useConfirm } from '@/modules/layout/confirm';
import { claudiaMenuItem, useContextMenu, useScreenPrint, type ContextMenuSpec } from '@/modules/layout/context-menu';
import { useToast } from '@/modules/layout/toast';
import { HelpNote } from '@/modules/layout/help-note';
import { formatDate, workPath } from '@/shared/format';
import { useLob, type LobFullResult, type LobSync } from './lob-api';
import { useLobUndo } from './use-lob-undo';
import { useLobScenarios } from './lob-scenarios-api';
import { LobScenarioBar } from './lob-scenario-bar';
import { LobChart, type LobChartMenuTarget, type LobZoom } from './lob-chart';
import { lobAreaMenu, lobBlockMenu, lobBlockQuestion, lobMarkedMenu, usesMarkedMenu } from './lob-context-menu';
import { CRITICAL_COLOR, WHOLE_WORK_NAME, ZOOM_SCALE_MAX, ZOOM_SCALE_MIN, ZOOM_SCALE_STEP, signedWorkdays } from './lob-model';
import { LobTable } from './lob-table';
import { LobTaskDialog, type LobTaskTab } from './lob-task-dialog';
import { useServiceRestrictions } from './service-restrictions';
import { SupplyStandardsWarning, useSupplyWork } from './supply-standards';
import { LobLocalsPanel } from './lob-locals-panel';
import { LobLaunchDialog } from './lob-launch-dialog';
import { LobBaselinesPanel } from './lob-baselines-panel';
import { LobCalendarDialog } from './lob-calendar-dialog';
import { LobPackageDialog } from './lob-package-dialog';
import { LobHistoryPanel } from './lob-history-panel';
import { NewActivityDialog, type NewActivityInput } from './lob-new-activity-dialog';
import { FlowSyncDialog, useFlowSyncPrompt } from './lob-flow-sync-dialog';
import { LOB_PRINT_LOGOS, LobPrint } from './lob-print';
import {
  lobPrintFileName,
  periodText,
  printCards,
  printChart,
  printFilters,
  printPackages,
  printSummary,
  visibleActivities,
} from './lob-print-layout';
import { Pill } from './measurement-sheet';

/** Visão "Linha de Balanço" da aba 1 (modelo aprovado em 04/11/2026, tela 1): barra de ferramentas,
 * cinco indicadores (o quinto, o IDP, desde 11/11/2026), o painel da atividade selecionada e, abaixo dele,
 * o gráfico (ou tabela) com legenda.
 * Os dados vêm de `useLob`; toda alteração é um comando ao servidor. Os de datas (mover, esticar,
 * desfazer) aparecem NA HORA, calculados aqui com a mesma regra do servidor, e gravam em segundo
 * plano, em fila (23/11/2026); os demais esperam a obra inteira de volta. "Desfazer" e "Refazer"
 * (16/12/2026, pedido da Giovanna) cobrem tudo o que mexe em blocos, ligações, pacotes, lançamentos e
 * calendário: a tela guarda a diferença de cada comando (`lob-undo.ts`) e a devolve numa gravação só;
 * vale na sessão (regra 16).
 *
 * Pacote inteiro (25/11/2026, pedido do Jorge Lucas; modelo aprovado no mesmo dia): a chave "Arrastar:
 * Pacote | Bloco" escolhe se o arrasto e as setas movem o serviço em todos os locais (`move_service`) ou
 * só o bloco; "Editar o pacote" (no painel do bloco) abre a janela da edição em massa (`edit_service`);
 * "Histórico" lista as gravações. */

type Period = 'all' | '3m' | '6m' | 'custom';
type Panel = 'locals' | 'baselines' | 'launch' | 'late' | 'calendar' | 'history';
/** Os números que o servidor espalha na resposta de "Editar o pacote". */
type PackageEditResult = LobFullResult & {
  pushed?: number;
  kept?: number;
  linksAdded?: number;
  linksRemoved?: number;
  linksUpdated?: number;
};
const ZOOMS: { id: LobZoom; label: string }[] = [
  { id: 'semana', label: 'Semana' },
  { id: 'mes', label: 'Mês' },
  { id: 'trimestre', label: 'Trimestre' },
  { id: 'obra', label: 'Obra inteira' },
];
/** Trava das datas (16/11/2026): guardada por navegador; sem nada guardado, a tela abre travada. */
const LOCK_KEY = 'obra360.lob.datas-travadas';
const readLock = () => {
  try {
    return window.localStorage.getItem(LOCK_KEY) !== '0';
  } catch {
    return true;
  }
};
/** O que o arrasto move (25/11/2026): o pacote inteiro (padrão) ou só o bloco. Guardado por pessoa
 * neste navegador. */
type DragMode = 'package' | 'block';
const DRAG_MODES: { id: DragMode; label: string; title: string }[] = [
  {
    id: 'package',
    label: 'Pacote',
    title: 'Arrastar um bloco (ou as setas) move todos os blocos do mesmo serviço juntos. Alt + arrastar move só o bloco.',
  },
  { id: 'block', label: 'Bloco', title: 'Arrastar (ou as setas) move só o bloco; as sucessoras se deslocam quando preciso.' },
];
const dragKey = (actorId: string) => `obra360.lob.arrasto:${actorId}`;
const readDragMode = (actorId: string): DragMode => {
  try {
    return window.localStorage.getItem(dragKey(actorId)) === 'bloco' ? 'block' : 'package';
  } catch {
    return 'package';
  }
};

const pct = (value: number) => `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
/** "11/11". */
const dayMonth = (date: LocalDate) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** O resumo do pacote movido (regra 5), com a mesma conta do servidor. */
const packageMoveSummary = (result: PackageMoveResult) =>
  `${plural(result.moved.length, 'bloco do pacote andou', 'blocos do pacote andaram')} ${plural(Math.abs(result.applied), 'dia útil', 'dias úteis')} ` +
  `${result.applied > 0 ? 'para a frente' : 'para trás'}; ` +
  `${result.pushed ? plural(result.pushed, 'sucessora empurrada', 'sucessoras empurradas') : 'nenhuma sucessora empurrada'}.` +
  (result.kept.length ? ` ${plural(result.kept.length, 'bloco já iniciado ficou', 'blocos já iniciados ficaram')}.` : '') +
  (result.slack.count
    ? ` ${plural(result.slack.count, 'sucessora ficou', 'sucessoras ficaram')} com folga de até ${plural(result.slack.maxDays, 'dia útil', 'dias úteis')} (não são puxadas).`
    : '');
const errorMessage = (error: unknown) => (error instanceof Error && error.message ? error.message : 'Falha na comunicação com o servidor.');
/** Atalho de teclado só vale fora de campos de texto. */
const isTyping = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  if (!element || !element.tagName) return false;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName) || element.isContentEditable;
};

export function LobView({ workId }: { workId: string }) {
  // `useSearchParams` pede uma fronteira de Suspense para a página não travar a pré-renderização.
  return (
    <Suspense fallback={<LoadState />}>
      <LobViewInner workId={workId} />
    </Suspense>
  );
}

// ─── Peças da barra de ferramentas ──────────────────────────────────────────────

/** Botão que abre um painel flutuante; fecha com Esc, clique fora ou quando um item pede. */
function Popover({
  label,
  ariaLabel,
  tourId,
  align = 'start',
  children,
}: {
  label: ReactNode;
  ariaLabel?: string;
  tourId?: string;
  align?: 'start' | 'end';
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Lado para o qual o painel abre. A barra quebra em várias linhas, e um botão alinhado à direita
  // pode cair no começo da linha: aberto para a esquerda, o painel sumia atrás do menu lateral
  // (retorno do Atmos, 16/11/2026). Ao abrir, mede e troca de lado se não couber.
  const [side, setSide] = useState(align);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open || !root.current || !panel.current) return;
    const button = root.current.getBoundingClientRect();
    const width = panel.current.offsetWidth;
    const bounds = root.current.closest('main')?.getBoundingClientRect();
    const min = (bounds?.left ?? 0) + 8;
    const max = Math.min(bounds?.right ?? window.innerWidth, window.innerWidth) - 8;
    const fitsEnd = button.right - width >= min;
    const fitsStart = button.left + width <= max;
    setSide(align === 'end' ? (fitsEnd || !fitsStart ? 'end' : 'start') : fitsStart || !fitsEnd ? 'start' : 'end');
  }, [open, align]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div ref={root} className="relative" data-tour={tourId}>
      <button
        type="button"
        className="button-ghost"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={ariaLabel}
        onClick={() => setOpen(o => !o)}
      >
        {label}
        {!ariaLabel && <ChevronDown size={14} aria-hidden className="text-slate-400" />}
      </button>
      {open && (
        <div
          ref={panel}
          className={`absolute z-40 mt-1 w-[min(18rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white p-2 shadow-xl ${side === 'end' ? 'right-0' : 'left-0'}`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** Lista de marcação para os filtros de serviços e locais. */
function CheckList({
  items,
  isChecked,
  onToggle,
  onAll,
  onNone,
  empty,
}: {
  items: { id: string; label: string; color?: string }[];
  isChecked: (id: string) => boolean;
  onToggle: (id: string) => void;
  onAll: () => void;
  onNone: () => void;
  empty: string;
}) {
  const [query, setQuery] = useState('');
  if (!items.length) return <p className="px-2 py-1.5 text-xs text-slate-500">{empty}</p>;
  const wanted = normalizeName(query);
  const shown = wanted ? items.filter(item => normalizeName(item.label).includes(wanted)) : items;
  return (
    <div>
      {items.length > 8 && (
        <label className="relative mb-1.5 block">
          <span className="sr-only">Buscar na lista</span>
          <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            className="field py-1.5 pl-8 text-sm"
            placeholder="Buscar"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        </label>
      )}
      <div className="flex gap-3 px-2 pb-1.5 text-xs">
        <button type="button" className="text-link" onClick={onAll}>
          Todos
        </button>
        <button type="button" className="text-link" onClick={onNone}>
          Nenhum
        </button>
      </div>
      <ul className="custom-scrollbar max-h-64 overflow-y-auto">
        {!shown.length && <li className="px-2 py-1.5 text-xs text-slate-500">Nada encontrado.</li>}
        {shown.map(item => (
          <li key={item.id}>
            <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm text-slate-700 hover:bg-slate-50">
              <input type="checkbox" className="accent-primary" checked={isChecked(item.id)} onChange={() => onToggle(item.id)} />
              {item.color && <span aria-hidden className="h-3 w-3 shrink-0 rounded-sm" style={{ background: item.color }} />}
              <span className="truncate">{item.label}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

const menuItem =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

/** Diálogo "Atrasos": os blocos cujo previsto até hoje passa do medido (regra 14). Marco (16/12/2026, regras 19 e
 * 20 do modelo da Giovanna): entra o que passou do dia sem ser cumprido e o que tem a data além do prazo; no lugar
 * dos percentuais, o dia do marco e "não cumprido"; prazo estourado (de marco ou bloco) leva "prazo dd/mm". */
function LateDialog({
  rows,
  onSelect,
  onClose,
}: {
  rows: {
    id: string;
    label: string;
    planned: number;
    measured: number;
    delay: number;
    /** Dia do marco (só marcos). */
    milestone?: LocalDate;
    /** Prazo estourado (marco ou bloco). */
    deadline?: LocalDate;
  }[];
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  const milestones = rows.filter(r => r.milestone).length;
  const overdue = rows.some(r => r.deadline);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="lob-late-title"
      className="m-auto max-h-[90vh] w-[min(40rem,94vw)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/55"
    >
      <div className="flex max-h-[90vh] flex-col">
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="eyebrow">Linha de Balanço</p>
            <h3 id="lob-late-title" className="mt-1 text-base font-bold text-slate-900">
              {[
                rows.length - milestones || !milestones ? plural(rows.length - milestones, 'bloco atrasado', 'blocos atrasados') : '',
                milestones ? plural(milestones, 'marco atrasado', 'marcos atrasados') : '',
              ]
                .filter(Boolean)
                .join(' e ')}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Previsto até hoje acima do medido em 10 pontos ou mais
              {milestones || overdue ? '; marco cujo dia passou sem ser cumprido; data além do prazo' : ''}. Clique para ver o bloco.
            </p>
          </div>
          <button type="button" className="button-ghost shrink-0" onClick={() => dialog.current?.close()}>
            Fechar
          </button>
        </header>
        <div className="custom-scrollbar flex-1 overflow-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Serviço · local</th>
                <th className="text-right">Previsto</th>
                <th className="text-right">Medido</th>
                <th className="text-right">Atraso</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.id} className="cursor-pointer" onClick={() => onSelect(row.id)}>
                  <th scope="row" className="font-semibold">
                    <button type="button" className="text-left hover:text-primary">
                      {row.label}
                    </button>
                  </th>
                  <td className="text-right tabular-nums">{row.milestone ? `marco ${dayMonth(row.milestone)}` : `${row.planned}%`}</td>
                  <td className="text-right tabular-nums text-danger">{row.milestone ? 'não cumprido' : `${row.measured}%`}</td>
                  <td className="text-right tabular-nums">
                    {plural(row.delay, 'dia útil', 'dias úteis')}
                    {row.deadline && <span className="block text-xs font-semibold text-danger">prazo {dayMonth(row.deadline)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </dialog>
  );
}

/** Indicador discreto da gravação em segundo plano: "Salvando…" enquanto há alteração na fila,
 * "Salvo" por alguns segundos quando ela esvazia, e o aviso quando a última falhou. */
function SaveStatus({ sync }: { sync: LobSync }) {
  const [hidden, setHidden] = useState<LobSync>();
  useEffect(() => {
    if (sync !== 'saved') return;
    const timer = window.setTimeout(() => setHidden('saved'), 3000);
    return () => {
      window.clearTimeout(timer);
      setHidden(undefined);
    };
  }, [sync]);
  const shown = sync === 'idle' || hidden === sync ? undefined : sync;
  return (
    <span role="status" aria-live="polite" className="inline-flex min-w-[5.5rem] items-center gap-1.5 text-xs text-slate-500">
      {shown === 'saving' && (
        <>
          <LoaderCircle size={13} aria-hidden className="animate-spin" /> Salvando…
        </>
      )}
      {shown === 'saved' && (
        <>
          <Check size={13} aria-hidden className="text-success" /> Salvo
        </>
      )}
      {shown === 'error' && (
        <span className="inline-flex items-center gap-1.5 font-semibold text-danger">
          <TriangleAlert size={13} aria-hidden /> Não salvou
        </span>
      )}
    </span>
  );
}

// ─── IDP ─────────────────────────────────────────────────────────────────────────

const IDP_CARD_TONE: Record<IdpTone, 'success' | 'warning' | 'danger'> = { good: 'success', warn: 'warning', bad: 'danger' };
const IDP_PILL_TONE: Record<IdpTone, 'ok' | 'warn' | 'late'> = { good: 'ok', warn: 'warn', bad: 'late' };

/** De onde sai o planejado do IDP (regra 4): a linha de base escolhida, a de referência (cadeado) ou a manual mais
 * recente. Desde 22/12/2026 (regra do usuário: "IDP = % físico real ÷ % físico planejado da linha de base") não há
 * IDP sem linha de base: o planejado nunca sai do cronograma atual, e sem nenhuma o texto fica genérico. */
export const idpReference = (performance: LobPerformance) =>
  performance.baseline ? `contra a linha de base “${performance.baseline.name}”` : 'contra a linha de base';

/** O motivo do IDP sem número quando a obra não tem linha de base manual (`no-baseline`, 22/12/2026, regra do
 * usuário). Quem edita recebe o caminho; quem só consulta, só o motivo. `elsewhere`: a tela não tem o botão
 * “Salvar linha de base”, que fica na visão Linha de Balanço (Custos, Medições). */
export const noBaselineIdpText = (readOnly: boolean, elsewhere = false) =>
  readOnly
    ? 'sem linha de base manual'
    : `sem linha de base manual: salve uma em “Salvar linha de base”${elsewhere ? ' na Linha de Balanço' : ''} e torne-a referência (cadeado)`;

/** O que o peso diz ao IDP (regra 6), com o caminho até a visão Custos. Desde 22/12/2026 (regra do usuário: "os
 * pesos vêm do valor orçado do serviço; caso não tenha orçamento para a obra, vêm da duração"): com orçamento na
 * obra o peso é o custo, e os pacotes com blocos sem orçamento próprio aparecem em âmbar, só como aviso (eles pesam
 * a parte do indireto, ou zero); a obra sem orçamento apropriado pesa pela duração. Antes, um pacote sem custo
 * levava tudo para a duração e o aviso era vermelho. Nada quando todo pacote com blocos tem orçamento. Sem a
 * migração 0044 (`costsUnavailable`) não há onde apropriar: diz que a apropriação ainda não foi ativada. */
export function IdpWeightNote({
  performance,
  costsHref,
  readOnly,
  costsUnavailable = false,
}: {
  performance: LobPerformance;
  costsHref: string;
  readOnly: boolean;
  costsUnavailable?: boolean;
}) {
  const { mode, fallback, missingServiceIds, servicesWithBlocks, indirectCost } = performance.weights;
  if (fallback && costsUnavailable)
    return <span className="mt-1 block">A apropriação de custos ainda não foi ativada no banco: peso por duração.</span>;
  const link = (
    <Link className="text-link font-semibold" href={costsHref}>
      {readOnly ? 'Ver custos' : 'Apropriar custos'}
    </Link>
  );
  if (fallback === 'missing')
    return <span className="mt-1 block">A obra não tem orçamento apropriado aos pacotes: peso por duração. {link}</span>;
  if (fallback === 'zero') return <span className="mt-1 block">Os custos apropriados somam zero: peso por duração.</span>;
  const missing = missingServiceIds.length;
  if (mode === 'cost' && missing)
    return (
      <span className="mt-1 block font-semibold text-warning" data-testid="idp-sem-orcamento">
        {missing} de {plural(servicesWithBlocks.length, 'pacote', 'pacotes')} sem orçamento próprio: {missing === 1 ? 'pesa' : 'pesam'}{' '}
        {indirectCost > 0 ? 'só a parte do indireto' : 'zero'}. {link}
      </span>
    );
  return null;
}

/** O `title` do selo "Custos N/M" da barra (22/12/2026, regra 6 nova): quantos pacotes com blocos têm orçamento
 * próprio e o que isso faz no peso do IDP. */
export function costsBadgeTitle(weights: LobWeights) {
  const total = weights.servicesWithBlocks.length;
  if (!total) return 'Custos por pacote de serviço: o peso do IDP';
  const withCost = total - weights.missingServiceIds.length;
  const count = `${withCost} de ${plural(total, 'pacote com blocos tem', 'pacotes com blocos têm')} orçamento próprio`;
  if (weights.mode === 'cost')
    return withCost === total
      ? `${count}: o IDP pesa pelo custo`
      : `${count}: o IDP pesa pelo custo, e os outros pesam ${weights.indirectCost > 0 ? 'só a parte do indireto' : 'zero'}`;
  return weights.fallback === 'zero'
    ? `${count}, mas os custos apropriados somam zero: o IDP pesa pela duração`
    : `${count}: sem orçamento apropriado na obra, o IDP pesa pela duração`;
}

/** Quinto indicador (11/11/2026, modelo "IDP na Linha de Balanço"): real ÷ planejado na última medição
 * fechada, na cor da faixa (regra 10), com a conta, a referência e o peso na dica (regras 1, 3, 4 e 7);
 * sem número nos casos da regra 11. Desde 12/12/2026 a dica traz também o IDP sobre o previsto (real ÷
 * cronograma atual na mesma data); a cor e a faixa seguem só o da linha de base. Desde 22/12/2026 (regra do
 * usuário) a obra sem linha de base manual fica sem número (`no-baseline`), com o caminho para salvar uma, e o
 * IDP sobre o previsto sai sempre que há IDP. Exportado para os testes. */
export function IdpCard({
  performance,
  costsHref,
  readOnly,
  costsUnavailable,
  referenceNote,
}: {
  performance: LobPerformance;
  costsHref: string;
  readOnly: boolean;
  costsUnavailable: boolean;
  /** Regra 10 dos cenários (16/12/2026): a linha de base do seletor não é a referência dos indicadores. */
  referenceNote?: ReactNode;
}) {
  const { status, point, weights } = performance;
  const weight = weightingLabel(weights.mode);
  const note = (
    <>
      <IdpWeightNote performance={performance} costsHref={costsHref} readOnly={readOnly} costsUnavailable={costsUnavailable} />
      {/* Regra 4 (22/12/2026, decisão do usuário): o bloco fora da linha de base não entra no IDP. */}
      {outsideIdpText(performance) && (
        <span className="mt-1 block" data-testid="idp-fora-linha-base">
          {outsideIdpText(performance)}.
        </span>
      )}
      {referenceNote}
    </>
  );
  // O segundo índice (12/12/2026): também quando a linha de base não previa nada até a medição, mas o
  // cronograma atual sim (como nas Medições e no PDF).
  const current =
    point?.idpCurrent !== undefined ? (
      <span className="block tabular-nums" data-testid="idp-previsto" title={`${IDP_CURRENT_LABEL}: ${IDP_CURRENT_HINT}`}>
        {IDP_CURRENT_LABEL} <b className="text-slate-700">{formatIdp(point.idpCurrent)}</b> ({IDP_TONE_LABEL[idpTone(point.idpCurrent)]}) ·{' '}
        {pct(point.real)} ÷ {pct(point.current)} pelo cronograma atual
      </span>
    ) : null;
  if (status === 'ok' && point?.idp !== undefined) {
    const tone = idpTone(point.idp);
    return (
      <StatCard
        label="IDP · desempenho de prazo"
        tone={IDP_CARD_TONE[tone]}
        value={
          <span className="inline-flex flex-wrap items-center gap-2">
            {formatIdp(point.idp)}
            <Pill tone={IDP_PILL_TONE[tone]}>{IDP_TONE_LABEL[tone]}</Pill>
          </span>
        }
        hint={
          <>
            <span className="block tabular-nums">
              {pct(point.real)} ÷ {pct(point.planned)} em {dayMonth(point.date)} (medição nº {point.number}) · {idpReference(performance)} ·{' '}
              {weight}
            </span>
            {current}
            {note}
          </>
        }
      />
    );
  }
  const reason =
    status === 'no-blocks'
      ? 'sem blocos ainda'
      : status === 'no-baseline'
        ? noBaselineIdpText(readOnly)
        : status === 'no-measurement'
          ? `sem medição · ${idpReference(performance)} · ${weight}`
          : `nada previsto até a data${point ? ` (medição nº ${point.number}, ${dayMonth(point.date)})` : ''} · ${idpReference(performance)} · ${weight}`;
  return (
    <StatCard
      label="IDP · desempenho de prazo"
      value="—"
      hint={
        <>
          <span className="block" data-testid="idp-motivo">
            {reason}
          </span>
          {status === 'nothing-planned' && current}
          {/* Sem blocos ou sem linha de base não há IDP, então o aviso do peso fica de fora. */}
          {status !== 'no-blocks' && status !== 'no-baseline' && note}
        </>
      }
    />
  );
}

// ─── A visão ─────────────────────────────────────────────────────────────────────

function LobViewInner({ workId }: { workId: string }) {
  const context = usePlanning();
  const confirm = useConfirm();
  const { toast } = useToast();
  // Menu do botão direito (22/12/2026, modelo "Menu do botão direito"): bloco, linha da Tabela e ponto vazio do gráfico.
  const contextMenu = useContextMenu();
  const searchParams = useSearchParams();
  // Cenários (16/12/2026, pedido da Giovanna): a sessão do oficial fica sempre aberta (a comparação e "Adotar como
  // oficial" leem e gravam nela); a do cenário só existe com um aberto. A tela inteira trabalha na sessão ativa.
  const [scenarioId, setScenarioId] = useState<string>();
  const official = useLob(workId);
  const scenarioSession = useLob(workId, scenarioId, !!scenarioId);
  const { state, sync, reload, execute, dispatch } = scenarioId ? scenarioSession : official;
  const scenarios = useLobScenarios(workId);
  const scenarioList = scenarios.state.status === 'ready' ? scenarios.state.scenarios : [];
  const activeScenario = scenarioId ? scenarioList.find(s => s.id === scenarioId) : undefined;
  const officialData = official.state.status === 'ready' ? official.state.data : undefined;
  /** "Comparar com o oficial" (regra 5): ligado ao abrir o cenário. */
  const [compare, setCompare] = useState(true);

  const [hiddenServiceIds, setHiddenServiceIds] = useState<ReadonlySet<string>>(() => new Set());
  const [localFilter, setLocalFilter] = useState<ReadonlySet<string>>(); // indefinido = todos
  const [period, setPeriod] = useState<Period>('all');
  const [custom, setCustom] = useState({ start: '', end: '' });
  const [baselineId, setBaselineId] = useState('');
  const [zoom, setZoom] = useState<LobZoom>('obra');
  // Ajuste fino do zoom (botões − e +, Ctrl+roda no gráfico): multiplica a escala do nível escolhido.
  const [zoomScale, setZoomScale] = useState(1);
  // Cada clique num nível de zoom pede o encaixe de novo; entre um e outro a escala do gráfico fica
  // congelada, para uma edição de datas não redesenhar a obra inteira.
  const [fitToken, setFitToken] = useState(0);
  // Datas travadas: o gráfico não arrasta nem move pelas setas e, desde 10/12/2026, a janela "Informações da
  // tarefa" não muda início, duração, término nem predecessoras. Evita reprogramar sem querer.
  const [locked, setLocked] = useState(true);
  const [showCritical, setShowCritical] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  /** Janela "Informações da tarefa" aberta (10/12/2026): um clique no bloco, no gráfico ou na Tabela, a abre
   * sobre o bloco selecionado, como no médio prazo. Antes (24/11) só o duplo clique abria os detalhes. */
  const [detailsOpen, setDetailsOpen] = useState(false);
  /** Aba em que a janela abre: Geral pelo clique; Predecessoras ou Medição pelo menu do botão direito (22/12/2026). */
  const [detailsTab, setDetailsTab] = useState<LobTaskTab>('geral');
  // `?lancar=<fluxo>` (vindo da visão Fluxos) já abre o diálogo com o fluxo escolhido; o efeito
  // abaixo tira o parâmetro do endereço para um recarregamento não reabrir.
  const launchParam = searchParams.get('lancar');
  const [panel, setPanel] = useState<Panel | undefined>(() => (launchParam ? 'launch' : undefined));
  const [launchFlowId, setLaunchFlowId] = useState<string | undefined>(() => launchParam ?? undefined);
  // `?atualizar=<fluxo>` (o atalho do editor do fluxo, 03/12/2026) pergunta se atualiza pelo fluxo mesmo
  // depois de "Agora não"; sai do endereço como o `?lancar=`.
  const syncParam = searchParams.get('atualizar') ?? undefined;
  const [todayToken, setTodayToken] = useState(0);
  // Desfazer e refazer (16/12/2026): uma pilha de cada lado por cronograma, a do oficial e a de cada cenário (regra 12).
  const undoStacks = useLobUndo(scenarioId ?? 'oficial');
  const [busy, setBusy] = useState(false);
  /** O que o arrasto move: o pacote inteiro (padrão) ou só o bloco (25/11/2026). */
  const [dragMode, setDragMode] = useState<DragMode>('package');
  /** Serviço aberto na janela "Editar o pacote". */
  const [editServiceId, setEditServiceId] = useState<string>();
  /** Blocos marcados para excluir de uma vez (02/12/2026): Ctrl/⌘/Shift+clique no gráfico ou as caixas da Tabela. */
  const [marked, setMarked] = useState<ReadonlySet<string>>(() => new Set());
  /** Janela "Nova tarefa" aberta (02/12/2026), com o local e o dia do duplo clique, quando veio dele. */
  const [newActivity, setNewActivity] = useState<{ localId?: string; start?: LocalDate }>();
  const deleteMarkedRef = useRef<() => void>(() => {});
  const stepRef = useRef<(direction: 'undo' | 'redo') => void>(() => {});
  // "Criar pendência" de um serviço (10/11/2026): card da Lista de pendência da aba 2, só para quem abre
  // a aba 2 (a API das pendências é do módulo "vagoes").
  const developer = useDeveloper(),
    modules = useModules();
  const canPend = hasSectionAccess('restricoes', { developer, modules });
  // Restrições de cada serviço, para o painel do bloco (24/11/2026): cards do quadro ligados a serviços.
  const restrictions = useServiceRestrictions(workId, canPend);
  const [pending, setPending] = useState<PendingSource>();

  const ready = context.state === 'ready' ? context : undefined;
  const actor = ready?.planning.data.users.find(u => u.id === ready.actorId);
  const canEditLob = !!actor && actor.role !== 'viewer';
  // Cenário adotado fica só para leitura (regra 8).
  const readOnly = !canEditLob || !!activeScenario?.adoptedAt;
  const inScenario = !!scenarioId;
  const today: LocalDate = ready?.planning.today ?? new Date().toISOString().slice(0, 10);
  const data = state.status === 'ready' ? state.data : undefined;
  const actorId = ready?.actorId;
  // Cenário contra o oficial (regras 4 e 5): término, blocos mudados e marcos, e o tracejado no gráfico, que usa o
  // mesmo desenho da linha de base com as datas do oficial de agora.
  const comparison = useMemo(
    () => (inScenario && officialData && data ? compareScenario(officialData, data) : undefined),
    [inScenario, officialData, data],
  );
  const officialGhost = useMemo<LobBaseline | undefined>(
    () =>
      inScenario && compare && officialData
        ? {
            id: 'oficial',
            workId,
            name: 'Oficial',
            automatic: true,
            createdBy: '',
            createdAt: '',
            snapshot: officialData.activities.map(a => ({
              activityId: a.id,
              serviceId: a.serviceId,
              localId: a.localId,
              start: a.start,
              durationDays: a.durationDays,
              finish: activityFinish(a, officialData.calendar),
            })),
          }
        : undefined,
    [inScenario, compare, officialData, workId],
  );
  // "Histórico" relê a lista a cada gravação que termina (a fila esvaziou). Estado derivado do render
  // anterior, como em `useStable` no gráfico: sem efeito, sem desenho a mais.
  const [historyToken, setHistoryToken] = useState(0);
  const [seenSync, setSeenSync] = useState(sync);
  if (sync !== seenSync) {
    setSeenSync(sync);
    if (sync === 'saved' || sync === 'error') setHistoryToken(t => t + 1);
  }
  // Cronograma de suprimentos da obra (15/12/2026): o aviso do macrofluxo padrão e a aba Suprimentos do painel do
  // bloco. Quem abre a Linha de Balanço tem o módulo Longo prazo, que a rota aceita; sem acesso, sem a migração 0078
  // ou com falha, nada aparece. Relê depois de cada gravação da obra (as datas das compras saem dos blocos).
  const supply = useSupplyWork(workId, true, historyToken);

  const percents = useMemo(() => (data ? measuredPercents(data.measurements, data.items) : {}), [data]);
  const measurementDates = useMemo(
    () => (data ? closedMeasurements(data.measurements).map(m => ({ number: m.number, date: m.date })) : []),
    [data],
  );
  const lateActivities = useMemo(
    () => (data ? data.activities.filter(a => isLate(a, percents[a.id], today, data.calendar)) : []),
    [data, percents, today],
  );
  // IDP e peso da aba (11/11/2026): o cartão do IDP segue a linha de base do seletor (vazio = regra 4) e
  // o "Avanço físico" usa o mesmo peso (regra 7). Memorizados: a obra chega a 600 blocos e o IDP refaz
  // o acumulado de cada medição fechada.
  const performance = useMemo(() => (data ? lobPerformance(data, { baselineId: baselineId || undefined }) : undefined), [data, baselineId]);
  const weights = performance?.weights;
  // "Linha de base até hoje" (01/12/2026, pedido do Gabriel Andrade): a mesma linha de base do IDP (a do
  // seletor ou, vazio, a manual mais recente), com o esperado para HOJE, ao lado do real e do previsto.
  const idpBaseline = useMemo(
    () => (data && performance?.baseline ? data.baselines.find(b => b.id === performance.baseline!.id) : undefined),
    [data, performance],
  );
  const progress = useMemo(
    () => (data && weights ? weightedProgress(data, today, weights, idpBaseline) : undefined),
    [data, today, weights, idpBaseline],
  );
  // Começo e fim do cronograma e o término da linha de base escolhida: memorizados, porque percorrem
  // todos os blocos e a tela redesenha a cada passagem do mouse.
  const span = useMemo(() => (data ? lobSpan(data.activities, data.calendar) : undefined), [data]);
  const baseline = useMemo(() => data?.baselines.find(b => b.id === baselineId), [data, baselineId]);
  const baselineFinish = useMemo(() => (baseline ? baselineFinishDate(baseline, data?.calendar) : undefined), [baseline, data]);
  // Desvio do término da obra em DIAS ÚTEIS do calendário da obra, como o desvio de cada bloco.
  const finishDelta = useMemo(
    () => (span && baselineFinish ? workdayDelta(baselineFinish, span.finish, data?.calendar) : undefined),
    [span, baselineFinish, data],
  );
  // Cartões "Duração da linha de base" e "Duração do planejamento" (02/12/2026, no lugar de "Serviços" e
  // "Locais"): meses corridos de ponta a ponta. A linha de base é a do IDP (a do seletor; sem escolha, a manual
  // mais recente), pela mesma conta dos dashboards e da Claudia (`lobDurations`).
  const durations = useMemo<LobDurations>(() => (data ? lobDurations(data, baselineId || undefined) : {}), [data, baselineId]);
  const durationDiff = durationGap(durations);
  const range = useMemo(() => {
    if (period === '3m') return { start: today, end: addDays(today, 91) };
    if (period === '6m') return { start: today, end: addDays(today, 182) };
    if (period === 'custom' && isLocalDate(custom.start) && isLocalDate(custom.end) && custom.start <= custom.end)
      return { start: custom.start, end: custom.end };
    return undefined;
  }, [period, custom, today]);

  useEffect(() => {
    // Lido depois da montagem (o servidor não conhece o navegador): um quadro travado a mais não faz mal.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLocked(readLock());
  }, []);
  useEffect(() => {
    if (!actorId) return;
    // Lido depois da montagem, como a trava: a preferência é deste navegador e desta pessoa.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDragMode(readDragMode(actorId));
  }, [actorId]);
  const chooseDragMode = (mode: DragMode) => {
    setDragMode(mode);
    if (!actorId) return;
    try {
      window.localStorage.setItem(dragKey(actorId), mode === 'block' ? 'bloco' : 'pacote');
    } catch {
      // Navegador sem armazenamento: a escolha vale só nesta visita.
    }
  };
  const toggleLock = () =>
    setLocked(current => {
      try {
        window.localStorage.setItem(LOCK_KEY, current ? '0' : '1');
      } catch {
        // Navegador sem armazenamento: a trava vale só nesta visita.
      }
      return !current;
    });
  const stepZoom = (direction: 1 | -1) =>
    setZoomScale(scale =>
      Math.min(ZOOM_SCALE_MAX, Math.max(ZOOM_SCALE_MIN, direction > 0 ? scale * ZOOM_SCALE_STEP : scale / ZOOM_SCALE_STEP)),
    );
  // Caminho crítico: só calcula com o destaque ligado (a obra chega a 600 blocos e 1.200 dependências).
  const critical = useMemo(
    () => (data && showCritical ? lobCriticalPath(data.activities, data.dependencies, data.calendar) : undefined),
    [data, showCritical],
  );

  // Teclas: H rola até hoje; Ctrl+Z / Cmd+Z desfaz; Ctrl+Shift+Z / Cmd+Shift+Z e Ctrl+Y refazem. Fora de campos e
  // com nenhum diálogo aberto.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || document.querySelector('dialog[open]')) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && (event.ctrlKey || event.metaKey) && !event.altKey) {
        event.preventDefault();
        stepRef.current(event.shiftKey ? 'redo' : 'undo');
      } else if (key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        stepRef.current('redo');
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && !event.ctrlKey && !event.metaKey && !event.altKey) {
        // Com blocos marcados, Delete pergunta se exclui os marcados.
        deleteMarkedRef.current();
      } else if ((event.key === 'h' || event.key === 'H') && !event.ctrlKey && !event.metaKey && !event.altKey) {
        setTodayToken(t => t + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!launchParam && !syncParam) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('lancar') && !url.searchParams.has('atualizar')) return;
    url.searchParams.delete('lancar');
    url.searchParams.delete('atualizar');
    window.history.replaceState(null, '', url.toString());
  }, [launchParam, syncParam]);

  // Fluxo que mudou depois de lançado nesta obra (03/12/2026): a tela pergunta se atualiza a Linha de Balanço.
  const flowSync = useFlowSyncPrompt({
    workId,
    data,
    today,
    enabled: !readOnly && !!data && !inScenario,
    forcedFlowId: syncParam,
    onNotice: text => toast({ title: text }),
  });

  /** Guarda o passo de um comando que já voltou do servidor (ou de uma sequência, como a "Nova tarefa"): a
   * diferença entre a obra de antes e a de agora, só nas linhas que o servidor diz ter gravado (`touched`). O
   * comando que o desfazer não cobre (medição, custos, importação, excluir local ou pacote) limpa as duas pilhas. */
  const recordStep = (command: LobCommand, before: LobData, after: LobFullResult | undefined, label?: string, touched = after?.touched) => {
    const effect = lobUndoEffect(command.type);
    if (effect === 'clear') return undoStacks.clear();
    if (effect === 'keep' || !after?.available) return;
    const entry = lobUndoEntry(before, after, label ?? lobUndoLabel(command, before, after), touched);
    if (entry) undoStacks.record(entry);
  };
  /** Executa um comando e guarda o passo dele para "Desfazer" (16/12/2026: todo comando que mexe em blocos, ligações,
   * pacotes, lançamentos ou calendário). Comando de datas (mover, esticar, mover o pacote) aparece na hora e grava
   * em segundo plano: o passo já entra, só com as datas de antes e de depois, e, se o servidor recusar, a tela
   * volta e o passo sai da pilha. Os demais esperam a obra de volta, e o passo é a diferença dela. */
  const run = async (command: LobCommand, label?: string): Promise<LobFullResult | undefined> => {
    if (!data) return undefined;
    if (isLobScheduleCommand(command)) {
      const text = label ?? lobUndoLabel(command, data);
      const { previous, next, done } = dispatch(command);
      const entry: LobUndoEntry | undefined = previous.length ? { kind: 'dates', label: text, before: previous, after: next } : undefined;
      if (entry) undoStacks.record(entry);
      try {
        await done;
      } catch (error) {
        if (entry) undoStacks.remove(entry);
        throw error;
      }
      return undefined;
    }
    const before = data;
    const response = await execute(command);
    recordStep(command, before, response, label);
    return response;
  };
  const fail = (error: unknown) => toast({ title: 'Não foi possível salvar', description: errorMessage(error), tone: 'danger' });
  /** Desfaz ou refaz o passo do topo. Passo de datas: na hora, numa gravação só (`set_activity_dates`). Os demais vão
   * ao servidor (`revert_changes`), que confere tudo contra a obra de agora; a tela espera e relê. Recusa (bloco já
   * medido, ligação que fecharia ciclo, algo que outra pessoa mudou) vira aviso com o motivo, e o passo sai da pilha. */
  const step = async (direction: 'undo' | 'redo') => {
    if (!data || readOnly || busy) return;
    const entry = direction === 'undo' ? undoStacks.takeUndo() : undoStacks.takeRedo();
    if (!entry) return;
    const moveTo = direction === 'undo' ? undoStacks.pushRedo : undoStacks.pushUndo;
    const done = direction === 'undo' ? 'Desfeito' : 'Refeito';
    const refused = direction === 'undo' ? 'Não deu para desfazer' : 'Não deu para refazer';
    const back = direction === 'undo' ? 'Ctrl+Shift+Z refaz.' : 'Ctrl+Z desfaz de novo.';
    const warn = (error: unknown) =>
      toast({ title: `${refused}: ${entry.label}`, description: errorMessage(error), tone: 'danger', duration: 12000 });
    if (entry.kind === 'dates') {
      let saved: Promise<void>;
      try {
        // Uma gravação só para todos os blocos do passo (o bloco e as sucessoras): as datas mudam na tela na hora e o
        // servidor confirma em segundo plano.
        saved = dispatch(undoDatesCommand(workId, direction, entry)).done;
      } catch (error) {
        warn(error);
        return;
      }
      moveTo(entry);
      const n = (direction === 'undo' ? entry.before : entry.after).length;
      toast({
        title: `${done}: ${entry.label}`,
        description: `${plural(n, 'bloco mudou', 'blocos mudaram')} de data. ${back}`,
      });
      try {
        await saved;
      } catch (error) {
        undoStacks.remove(entry);
        warn(error);
      }
      return;
    }
    setBusy(true);
    try {
      await execute(revertChangesCommand(workId, direction, entry));
      moveTo(entry);
      toast({ title: `${done}: ${entry.label}`, description: back });
    } catch (error) {
      warn(error);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    stepRef.current = direction => void step(direction);
  });

  // ─── Excluir vários blocos de uma vez (02/12/2026, pedido do usuário) ─────────
  // Marcar: Ctrl, ⌘ ou Shift + clique no gráfico, ou as caixas da Tabela. Bloco já medido não se exclui
  // (regra do servidor): fica marcado, mas sai da gravação, e a pergunta diz quantos ficaram.
  const measuredIds = useMemo(() => new Set((data?.items ?? []).map(i => i.activityId)), [data]);
  const markedBlocks = useMemo(() => (data ? data.activities.filter(a => marked.has(a.id)) : []), [data, marked]);
  const deletable = markedBlocks.filter(a => !measuredIds.has(a.id));
  const toggleMark = (id: string) =>
    setMarked(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const markMany = (ids: string[], on: boolean) =>
    setMarked(current => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const deleteMarked = async () => {
    if (!data || readOnly || busy || !markedBlocks.length || document.querySelector('dialog[open]')) return;
    const nameOf = (a: LobActivity) =>
      `${data.services.find(x => x.id === a.serviceId)?.name ?? 'Serviço'} · ${data.locals.find(x => x.id === a.localId)?.name ?? 'Local'}`;
    const kept = markedBlocks.length - deletable.length;
    if (!deletable.length) {
      toast({
        title: 'Nenhum bloco pode ser excluído',
        description: `${plural(kept, 'bloco marcado já foi medido', 'blocos marcados já foram medidos')}: bloco medido não pode ser excluído.`,
        tone: 'info',
      });
      return;
    }
    const names = deletable.slice(0, 4).map(nameOf).join('; ') + (deletable.length > 4 ? `; e mais ${deletable.length - 4}` : '');
    const ok = await confirm({
      title: `Excluir ${plural(deletable.length, 'bloco', 'blocos')}?`,
      description:
        `${names}. As dependências que entram e saem deles também são removidas; Ctrl+Z (Desfazer) traz tudo de volta.` +
        (kept ? ` ${plural(kept, 'bloco já medido fica', 'blocos já medidos ficam')} de fora.` : ''),
      confirmLabel: 'Excluir',
      tone: 'danger',
    });
    if (!ok) return;
    const ids = deletable.map(a => a.id);
    setBusy(true);
    try {
      await run({ type: 'delete_activities', workId, activityIds: ids });
      // Desmarca tudo, inclusive o medido que ficou de fora: não sobra nada a fazer com ele na barra.
      setMarked(new Set());
      if (selectedId && ids.includes(selectedId)) setSelectedId(undefined);
      toast({ title: `${plural(ids.length, 'bloco excluído', 'blocos excluídos')}`, description: `${names}. Ctrl+Z desfaz.` });
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    deleteMarkedRef.current = deleteMarked;
  });

  // Impressão (03/12/2026, modelo aprovado): as folhas existem só enquanto `printing`, como no médio prazo.
  // `printAsked` diferencia o botão e o Ctrl+P (que chamam a impressão depois de montar as folhas) da
  // impressão pelo menu do navegador.
  const [printing, setPrinting] = useState(false);
  const printAsked = useRef(false);
  const printingNow = useRef(false);
  const work = ready?.planning.data.works.find(w => w.id === workId);
  const printFile = lobPrintFileName(work?.code, today);
  /** "Imprimir" (botão e Ctrl+P, regra 1): monta as folhas; a janela do navegador abre quando elas e os
   * logos estão prontos (efeito abaixo). */
  const openPrint = () => {
    if (!data) return;
    // Navegador que não avisou o fim da impressão anterior: as folhas ainda estão montadas.
    if (printing) return window.print();
    printAsked.current = true;
    setPrinting(true);
  };
  useLayoutEffect(() => {
    if (!printing) return;
    printingNow.current = true;
    const previous = document.title;
    // O título da aba vira o nome sugerido do PDF (regra 12).
    document.title = printFile;
    let cancelled = false;
    if (printAsked.current) {
      printAsked.current = false;
      const images = Array.from(document.querySelectorAll<HTMLImageElement>('.lob-print-root img'));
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
    for (const src of LOB_PRINT_LOGOS) new Image().src = src;
  }, []);
  const openPrintRef = useRef(openPrint);
  useEffect(() => {
    openPrintRef.current = openPrint;
  });
  // Menu do botão direito (22/12/2026, modelo "Menu do botão direito"): o item de PDF do menu geral faz o mesmo que o
  // botão Imprimir e o Ctrl+P desta visão (a folha em A3). Antes dos retornos abaixo, porque é gancho; sem a obra
  // carregada, vale a impressão do navegador.
  useScreenPrint(data ? { label: 'Imprimir em A3', shortcut: 'Mod+P', run: () => openPrintRef.current() } : null);
  useEffect(() => {
    // Imprimir pelo menu do navegador: as folhas entram antes do retrato da página.
    const before = () => {
      if (!printingNow.current) flushSync(() => setPrinting(true));
    };
    const after = () => {
      printAsked.current = false;
      setPrinting(false);
    };
    // Ctrl+P (Cmd+P no Mac) na Linha de Balanço abre a mesma impressão (regra 1).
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

  if (state.status === 'error')
    return (
      <div className="panel p-6">
        <Callout tone="danger" role="alert">
          {state.message}
        </Callout>
        <button type="button" className="button-ghost mt-4" onClick={reload}>
          Tentar de novo
        </button>
        {inScenario && (
          <button type="button" className="button-ghost ml-2 mt-4" onClick={() => setScenarioId(undefined)}>
            Voltar ao oficial
          </button>
        )}
      </div>
    );
  if (state.status === 'unavailable')
    return (
      <Callout tone="warning" role="status">
        A Linha de Balanço ainda não foi ativada no banco: aplique a migração 0038 (
        <code className="text-xs">supabase/migrations/0038_lob.sql</code>) e recarregue a página.
      </Callout>
    );
  if (!data || !performance || context.state === 'loading') return <LoadState />;

  // ─── Derivados da obra carregada ──────────────────────────────────────────
  const services = [...data.services].sort((a, b) => a.orderIndex - b.orderIndex);
  const locals = [...data.locals].sort((a, b) => a.orderIndex - b.orderIndex);
  // Marco da obra inteira (16/12/2026, regra 20 do modelo da Giovanna): sem local, aparece como "Obra inteira".
  const localName = (id: string | null) => (id === null ? WHOLE_WORK_NAME : (data.locals.find(l => l.id === id)?.name ?? 'local'));
  const serviceName = (id: string) => data.services.find(s => s.id === id)?.name ?? 'Serviço';
  const label = (a: LobActivity) => `${serviceName(a.serviceId)} · ${localName(a.localId)}`;
  const selected = selectedId ? data.activities.find(a => a.id === selectedId) : undefined;
  /** A entrega do card sai do primeiro início do serviço na obra: o menor `start` entre os blocos dele.
   * Serviço sem bloco não tem de onde tirar a data (e nem aparece aqui: chega-se a ele por um bloco). */
  const createPending = (serviceId: string) => {
    const service = data.services.find(s => s.id === serviceId);
    const starts = data.activities.filter(a => a.serviceId === serviceId).map(a => a.start);
    if (!service || !starts.length) return;
    setPending({ origin: 'longo_prazo', sourceId: service.id, label: service.name, start: starts.reduce((a, b) => (b < a ? b : a)) });
  };
  // Calendário de dias úteis da obra (ausente = segunda a sexta sem feriados): toda conta de data
  // desta tela passa por ele, como no servidor.
  const calendar = data.calendar;
  /** A linha de base que o IDP usa quando o seletor está vazio (regra 4), para o rótulo da opção vazia. */
  const defaultIdpBaseline = performanceBaseline(data.baselines);
  /** Linha de base das datas da Tabela e do painel do bloco (08/12/2026): a do seletor ou, sem escolha, a
   * mesma do IDP (a manual mais recente). O gráfico só desenha a linha de base quando ela é escolhida. */
  const datesBaseline = baseline ?? defaultIdpBaseline;
  const physical = progress?.physical;
  const planned = progress?.planned;
  const baselinePlanned = progress?.baselinePlanned;
  const baselineGap = physical !== undefined && baselinePlanned !== undefined ? physical - baselinePlanned : undefined;
  const weightLabel = weightingLabel(performance.weights.mode);
  const withCost = performance.weights.servicesWithBlocks.length - performance.weights.missingServiceIds.length;
  const behind = physical !== undefined && planned !== undefined && physical < planned - 0.05;
  const visibleServices = services.filter(s => !hiddenServiceIds.has(s.id)).length;
  const visibleLocals = localFilter ? locals.filter(l => localFilter.has(l.id)).length : locals.length;
  const base = workPath(workId, 'longo-prazo');
  const costsHref = `${base}?visao=custos`;

  // ─── Cenários (16/12/2026, modelo aprovado da Giovanna, regras 1 a 8) ───────────────────────────────────
  /** Troca de cronograma: o que estava selecionado, marcado ou aberto era do anterior. */
  const openScenario = (id: string | undefined) => {
    setSelectedId(undefined);
    setDetailsOpen(false);
    setMarked(new Set());
    setPanel(undefined);
    setCompare(true);
    setScenarioId(id);
  };
  const createScenario = async (name: string) => {
    const created = await scenarios.create(name);
    openScenario(created.id);
    toast({ title: `Cenário “${created.name}” criado`, description: 'Cópia do oficial de agora. O que mudar aqui não mexe no oficial.' });
  };
  const deleteScenario = async (id: string) => {
    await scenarios.remove(id);
    if (id === scenarioId) openScenario(undefined);
    toast({ title: 'Cenário excluído', description: 'O oficial não mudou.' });
  };
  /** Regras 6 e 7: grava no oficial numa vez só, com a linha de base automática antes; o passo entra no Desfazer do
   * oficial, para onde a tela volta. */
  const adoptScenario = async (id: string) => {
    const scenario = scenarioList.find(s => s.id === id);
    if (!officialData || !scenario) throw new Error('O oficial ainda está carregando. Tente de novo.');
    const command: LobCommand = { type: 'adopt_scenario', workId, scenarioId: id, name: scenario.name };
    const before = officialData;
    const response = await official.execute(command);
    if (response?.available) {
      const entry = lobUndoEntry(before, response, lobUndoLabel(command, before, response), response.touched);
      if (entry) undoStacks.recordIn('oficial', entry);
    }
    await scenarios.reload();
    openScenario(undefined);
    const r = response?.available ? response : undefined;
    const parts = [
      r?.changed ? plural(r.changed, 'bloco com data nova', 'blocos com data nova') : '',
      r?.created ? plural(r.created, 'bloco novo', 'blocos novos') : '',
      r?.deleted ? plural(r.deleted, 'bloco excluído', 'blocos excluídos') : '',
      r?.keptMeasured ? `${plural(r.keptMeasured, 'bloco medido ficou', 'blocos medidos ficaram')} (medido não se exclui)` : '',
      r?.skipped ? `${plural(r.skipped, 'item não coube', 'itens não couberam')} (o oficial mudou depois da cópia)` : '',
    ].filter(Boolean);
    toast({
      title: `Cenário “${scenario.name}” adotado como oficial`,
      description: `${parts.length ? `${parts.join(', ')}. ` : ''}A linha de base automática “Antes de adotar o cenário ${scenario.name}” guarda o oficial de antes. Ctrl+Z desfaz.`,
      duration: 12000,
    });
  };
  // Regra 10: o seletor escolheu uma linha de base que não é a referência dos indicadores.
  const referenceBaseline = data.baselines.find(b => b.reference);
  const referenceNote =
    baseline && referenceBaseline && baseline.id !== referenceBaseline.id ? (
      <span className="mt-1 block font-semibold text-warning">
        Comparando com “{baseline.name}”, não com a referência “{referenceBaseline.name}” (a dos dashboards, do PDF e da Claudia).
      </span>
    ) : undefined;
  // As folhas da impressão (regras 3 a 11) saem do que está na tela: filtros de serviço e local, período,
  // linha de base escolhida e "Caminho crítico".
  const printSheets = (() => {
    if (!printing) return null;
    const chart = printChart({
      data,
      today,
      percents,
      hiddenServiceIds,
      visibleLocalIds: localFilter,
      range,
      baseline,
      criticalIds: showCritical ? critical?.criticalIds : undefined,
      measurementDates,
    });
    const shown = visibleActivities({ data, hiddenServiceIds, visibleLocalIds: localFilter });
    const packages = printPackages(data.services, shown, percents, calendar);
    const lastRound = closedMeasurements(data.measurements).at(-1);
    const point = performance.status === 'ok' ? performance.point : undefined;
    const tone = point?.idp !== undefined ? idpTone(point.idp) : undefined;
    const now = new Date();
    const clock = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(now);
    return createPortal(
      <LobPrint
        title={`Linha de Balanço${work ? ` · ${work.name}${work.code ? ` (${work.code})` : ''}` : ''}`}
        subtitle={[
          activeScenario ? `Cenário “${activeScenario.name}” (não é o oficial)` : 'Cronograma de longo prazo',
          periodText(chart.window, !!range),
          baseline ? `comparada com a linha de base “${baseline.name}”` : 'sem linha de base escolhida',
        ].join(' · ')}
        printedAt={`Impresso em ${day} às ${clock}`}
        printedBy={actor?.name}
        cards={printCards({
          durations,
          durationDiff,
          planned,
          physical,
          lastMeasurement: lastRound ? { number: lastRound.number, date: lastRound.date } : undefined,
          idp:
            point?.idp !== undefined && tone
              ? {
                  value: formatIdp(point.idp),
                  label: IDP_TONE_LABEL[tone].toLowerCase(),
                  alert: tone === 'bad',
                  ...(point.idpCurrent !== undefined ? { current: formatIdp(point.idpCurrent) } : {}),
                }
              : undefined,
          // 22/12/2026: o motivo do IDP sem número, como no cartão (a folha não convida a salvar nada).
          idpReason:
            performance.status === 'no-blocks'
              ? 'sem blocos'
              : performance.status === 'no-baseline'
                ? noBaselineIdpText(true)
                : performance.status === 'nothing-planned'
                  ? 'nada previsto até a data'
                  : undefined,
        })}
        summary={printSummary(chart, packages)}
        filters={printFilters({
          services: services.length,
          visibleServices,
          locals: locals.length,
          visibleLocals,
          critical: showCritical,
        })}
        chart={chart}
        packages={packages}
      />,
      document.body,
    );
  })();
  /** Arrasto do pacote inteiro valendo (25/11/2026): modo Pacote, com permissão e datas liberadas. */
  const packageMode = dragMode === 'package' && !readOnly && !locked;
  /** Rodapé do gráfico com o pacote em destaque (o do bloco selecionado). */
  const packageNote = (() => {
    if (!packageMode || !selected) return '';
    const blocks = data.activities.filter(a => a.serviceId === selected.serviceId);
    const kept = blocks.filter(isStartedActivity).length;
    return (
      `Pacote “${serviceName(selected.serviceId)}” em destaque: ${plural(blocks.length, 'bloco', 'blocos')}` +
      (kept ? `, ${plural(kept, 'já iniciado fica', 'já iniciados ficam')} no lugar` : '') +
      '. Arraste qualquer bloco dele (ou use as setas ← →) para mover o pacote inteiro; Alt + arrastar move só o bloco.'
    );
  })();

  const toggleService = (id: string) =>
    setHiddenServiceIds(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleLocal = (id: string) =>
    setLocalFilter(current => {
      const next = new Set(current ?? locals.map(l => l.id));
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next.size === locals.length ? undefined : next;
    });
  const move = (id: string, start: LocalDate) => {
    if (readOnly || busy || locked) return;
    // `run` aplica na hora; a recusa imediata das regras e a falha da gravação caem no mesmo aviso.
    run({ type: 'update_activity', activityId: id, start }).catch(fail);
  };
  /** Move o pacote inteiro (25/11/2026): o deslocamento pedido, em dias úteis com sinal. A conta é a
   * do servidor (`planPackageMove`, com os dados de agora): para trás, o pacote para quando o primeiro
   * bloco encosta numa predecessora de fora (regra 4) e o aviso diz qual encostou em qual; sem andar
   * nada, nem grava. Um arrasto = uma gravação = um passo do "Desfazer" (regra 5). */
  const movePackage = (serviceId: string, requested: number) => {
    if (readOnly || busy || locked || !requested) return;
    const result = planPackageMove(data.activities, data.dependencies, serviceId, requested, calendar);
    const find = (id: string) => data.activities.find(a => a.id === id);
    const block = result.limiter && find(result.limiter.activityId);
    const predecessor = result.limiter && find(result.limiter.predecessorId);
    if (!result.applied) {
      if (block && predecessor)
        toast({
          title: 'Não dá para antecipar',
          description: `${label(block)} já começa logo depois de ${label(predecessor)}.`,
          tone: 'info',
        });
      else if (result.kept.length)
        toast({
          title: 'Nenhum bloco andou',
          description: 'Todos os blocos deste pacote já começaram: nenhum se move com o pacote.',
          tone: 'info',
        });
      return;
    }
    run({ type: 'move_service', workId, serviceId, deltaDays: result.applied }).catch(fail);
    if (result.applied !== requested && block && predecessor)
      toast({
        title: `Parou em ${plural(Math.abs(result.applied), 'dia útil', 'dias úteis')}`,
        description: `${label(block)} encostou em ${label(predecessor)}. ${packageMoveSummary(result)}`,
        tone: 'info',
      });
    else toast({ title: `Pacote “${serviceName(serviceId)}” movido`, description: packageMoveSummary(result) });
  };
  /** "Editar o pacote" aberto pelo painel do bloco (só com edição liberada). O diálogo de detalhes
   * fecha antes, para as duas janelas não se sobreporem. */
  const openPackageEditor = (serviceId: string) => {
    setDetailsOpen(false);
    setEditServiceId(serviceId);
  };
  const onEditPackage = readOnly || locked ? undefined : openPackageEditor;
  /** Seleciona o bloco e abre a janela "Informações da tarefa" dele, na aba Geral ou, pelo menu do botão direito
   * (22/12/2026), já em Predecessoras ou Medição. */
  const openTask = (id: string, tab: LobTaskTab = 'geral') => {
    setSelectedId(id);
    setDetailsTab(tab);
    setDetailsOpen(true);
  };
  /** OK da janela "Informações da tarefa" (10/12/2026): os comandos em ordem e um passo só no "Desfazer" (desde
   * 16/12/2026 a diferença de tudo o que a janela gravou: datas, duração, observação, datas reais, pacote e
   * ligações). Erro antes de gravar qualquer coisa volta para a janela mostrar; erro no meio avisa que o que veio
   * antes ficou gravado (e entra no "Desfazer"). */
  const applyTask = async (commands: LobCommand[]): Promise<string | undefined> => {
    const before = data;
    const subject = selected ? label(selected) : 'Tarefa';
    let response: LobFullResult | undefined;
    const responses: LobFullResult[] = [];
    let failure: unknown;
    setBusy(true);
    try {
      for (const command of commands) {
        response = await execute(command);
        responses.push(response);
      }
    } catch (error) {
      failure = error;
    } finally {
      setBusy(false);
    }
    let summary = '';
    if (response?.available && commands[0]) {
      const entry = lobUndoEntry(
        before,
        response,
        commands.length === 1 ? lobUndoLabel(commands[0], before, response) : `edição da tarefa ${subject}`,
        mergeTouched(responses.map(r => r.touched)),
      );
      if (entry) undoStacks.record(entry);
      const previous = new Map(before.activities.map(a => [a.id, a]));
      const dates = response.activities.filter(a => {
        const b = previous.get(a.id);
        return !!b && (b.start !== a.start || b.durationDays !== a.durationDays);
      }).length;
      const links =
        entry?.kind === 'changes' &&
        entry.undo.dependencies.insert.length + entry.undo.dependencies.update.length + entry.undo.dependencies.remove.length > 0;
      summary = [dates ? `${plural(dates, 'bloco mudou', 'blocos mudaram')} de data` : '', links ? 'predecessoras atualizadas' : '']
        .filter(Boolean)
        .join(', ');
      if (summary) summary = `${summary.charAt(0).toUpperCase()}${summary.slice(1)}.`;
      if (entry) summary = `${summary ? `${summary} ` : ''}Ctrl+Z desfaz.`;
    }
    if (failure) {
      if (!responses.length) return errorMessage(failure);
      toast({
        title: 'Parte das alterações foi salva',
        description: `${errorMessage(failure)} O que veio antes deste passo ficou gravado${summary ? ` (${summary})` : ''}.`,
        tone: 'danger',
        duration: 12000,
      });
      return undefined;
    }
    toast({ title: 'Tarefa atualizada', description: summary ? `${subject}: ${summary}` : subject, tone: 'success' });
    return undefined;
  };
  /** "Excluir bloco" da janela: pergunta e grava; a seleção sai junto com o bloco. */
  const deleteBlock = async (activity: LobActivity) => {
    const ok = await confirm({
      title: `Excluir ${label(activity)}?`,
      description:
        'As dependências que entram e saem deste bloco também são removidas; Ctrl+Z (Desfazer) traz tudo de volta. Bloco já medido não pode ser excluído.',
      confirmLabel: 'Excluir',
      tone: 'danger',
    });
    if (!ok) return false;
    try {
      await run({ type: 'delete_activity', activityId: activity.id });
      setSelectedId(undefined);
      return true;
    } catch (error) {
      fail(error);
      return false;
    }
  };
  /** Grava a edição do pacote (regras 7 a 11) e resume a resposta. Se falhar, avisa e deixa a promessa
   * rejeitar: a janela continua aberta e mostra o erro. */
  const applyPackageEdit = async (edit: LobPackageEdit) => {
    const name = serviceName(edit.serviceId);
    const baselineIds = new Set(data.baselines.map(b => b.id));
    setBusy(true);
    try {
      const response = (await run({ type: 'edit_service', workId, ...edit })) as PackageEditResult | undefined;
      setEditServiceId(undefined);
      const created = response?.available ? response.baselines.find(b => !baselineIds.has(b.id)) : undefined;
      const changed = response?.changedBlocks ?? 0;
      const pushed = response?.pushed ?? 0;
      const kept = response?.kept ?? 0;
      const updated = response?.linksUpdated ?? 0;
      toast({
        title: `Pacote “${name}” editado`,
        description:
          `${plural(changed, 'bloco mudou', 'blocos mudaram')}, ${plural(pushed, 'sucessora empurrada', 'sucessoras empurradas')}, ` +
          `+${response?.linksAdded ?? 0}/−${response?.linksRemoved ?? 0} ligações` +
          (updated ? ` (${plural(updated, 'espera mudou', 'esperas mudaram')})` : '') +
          '.' +
          (kept ? ` ${plural(kept, 'bloco já iniciado ficou', 'blocos já iniciados ficaram')} de fora.` : '') +
          (created ? ` A linha de base automática “${created.name}” guarda as datas de antes.` : '') +
          ' Ctrl+Z desfaz.',
        duration: 9000,
      });
    } catch (error) {
      fail(error);
      throw error;
    } finally {
      setBusy(false);
    }
  };
  /** Grava o calendário da obra. Desde 16/12/2026 entra no "Desfazer": o passo devolve o calendário de antes e as
   * datas que ele mudou. O servidor continua guardando a linha de base automática antes da mudança. */
  const applyCalendar = async (next: LobCalendar) => {
    const response = await run({ type: 'set_calendar', workId, calendar: next });
    const moved = response?.changedBlocks ?? 0;
    toast({
      title: 'Calendário da obra atualizado',
      description: moved
        ? `${plural(moved, 'bloco mudou', 'blocos mudaram')} de data. O cronograma anterior ficou na linha de base automática “Antes da mudança de calendário”. Ctrl+Z desfaz.`
        : 'Nenhum bloco mudou de data. Ctrl+Z desfaz.',
    });
  };
  /** "Remover folgas" (02/12/2026, pedido do usuário): cada bloco não iniciado com predecessora vai para logo
   * depois dela (`removeSlack`). A tela mostra antes o que muda; o servidor guarda a linha de base automática
   * "Antes de remover folgas" e grava tudo de uma vez. As datas de antes entram no "Desfazer". */
  const removeSlackNow = async () => {
    if (readOnly || busy) return;
    const preview = removeSlackPreview(data.activities, data.dependencies, calendar);
    if (!preview.changed.length) {
      toast({
        title: 'Nenhuma folga para remover',
        description: 'Cada bloco com predecessora já começa logo depois dela.',
        tone: 'info',
      });
      return;
    }
    const finish =
      preview.finishBefore && preview.finishAfter && preview.finishBefore !== preview.finishAfter
        ? ` O término da obra vai de ${formatDate(preview.finishBefore)} para ${formatDate(preview.finishAfter)}.`
        : preview.finishAfter
          ? ` O término da obra continua em ${formatDate(preview.finishAfter)}.`
          : '';
    const how = [
      preview.earlier ? `${plural(preview.earlier, 'antecipa', 'antecipam')} para logo depois das predecessoras` : '',
      preview.later
        ? `${plural(preview.later, 'vai', 'vão')} para depois delas (${preview.later === 1 ? 'estava' : 'estavam'} antes do fim das predecessoras)`
        : '',
    ]
      .filter(Boolean)
      .join(' e ');
    const ok = await confirm({
      title: 'Remover folgas?',
      description:
        `${plural(preview.changed.length, 'bloco muda', 'blocos mudam')} de data: ${how}.` +
        `${finish} Blocos sem predecessora e blocos já iniciados ficam onde estão. Antes, o sistema guarda a linha de base automática “Antes de remover folgas”.`,
      confirmLabel: 'Remover folgas',
    });
    if (!ok) return;
    const baselineIds = new Set(data.baselines.map(b => b.id));
    setBusy(true);
    try {
      const response = await run({ type: 'remove_slack', workId });
      const created = response?.available ? response.baselines.find(b => !baselineIds.has(b.id)) : undefined;
      toast({
        title: 'Folgas removidas',
        description:
          `${plural(response?.changedBlocks ?? preview.changed.length, 'bloco mudou', 'blocos mudaram')} de data.` +
          (created ? ` A linha de base automática “${created.name}” guarda as datas de antes.` : '') +
          ' Ctrl+Z desfaz.',
        duration: 9000,
      });
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  /** "Nova tarefa" (02/12/2026, pedido do usuário: criar blocos direto na tela, sem lançar um fluxo, para os
   * pavimentos que não se repetem): serviço novo (se for o caso), o bloco e a predecessora, nessa ordem. Se
   * algum passo falhar, a janela continua aberta com o motivo; o que já foi gravado fica. Os passos gravados
   * entram juntos no "Desfazer" (16/12/2026): desfazer a nova tarefa tira o bloco, a ligação e o pacote novo. */
  const createActivity = async (input: NewActivityInput) => {
    const before = data;
    const responses: LobFullResult[] = [];
    const send = async (command: LobCommand) => {
      const response = await execute(command);
      responses.push(response);
      return response;
    };
    let serviceId: string | undefined;
    let text = '';
    try {
      if ('id' in input.service) serviceId = input.service.id;
      else {
        const name = input.service.name.trim();
        text = `novo pacote ${name}`;
        const response = await send({ type: 'create_service', workId, name, color: input.service.color });
        const created = response.available ? response.services.find(x => normalizeName(x.name) === normalizeName(name)) : undefined;
        if (!created) throw new Error('O serviço foi criado, mas não voltou do servidor. Recarregue a página.');
        serviceId = created.id;
      }
      const command: LobCommand = {
        type: 'create_activity',
        workId,
        serviceId,
        localId: input.localId,
        start: input.start,
        durationDays: input.durationDays,
      };
      const response = await send(command);
      text = lobUndoLabel(command, before, response.available ? response : undefined);
      const block = response.available
        ? response.activities.find(a => a.serviceId === serviceId && a.localId === input.localId)
        : undefined;
      let linkError = '';
      if (block && input.predecessor)
        try {
          await send({
            type: 'add_dependency',
            workId,
            predecessorId: input.predecessor.activityId,
            successorId: block.id,
            lagDays: input.predecessor.lagDays,
            kind: 'fs',
          });
        } catch (error) {
          linkError = errorMessage(error);
        }
      setNewActivity(undefined);
      if (block) setSelectedId(block.id);
      toast({
        title: 'Tarefa criada',
        description: linkError
          ? `O bloco foi criado, mas a predecessora não: ${linkError}`
          : 'O bloco já está no gráfico. Duração, predecessoras e equipe se ajustam no painel dele. Ctrl+Z desfaz.',
        tone: linkError ? 'danger' : undefined,
      });
    } finally {
      // Um passo só para o que foi gravado, mesmo que a sequência tenha parado no meio.
      const last = responses.at(-1);
      if (last?.available) {
        const entry = lobUndoEntry(before, last, text || 'nova tarefa', mergeTouched(responses.map(r => r.touched)));
        if (entry) undoStacks.record(entry);
      }
    }
  };
  const openLaunch = (flowId?: string) => {
    if (!data.locals.length) {
      toast({
        title: 'Cadastre os locais da obra primeiro',
        description: 'O fluxo é lançado nos locais marcados; sem locais não há onde colocar os blocos.',
        tone: 'info',
      });
      setPanel('locals');
      return;
    }
    setLaunchFlowId(flowId);
    setPanel('launch');
  };
  const importPlanner = async () => {
    const ok = await confirm({
      title: 'Importar o plano do Planejador?',
      description: data.activities.length
        ? `A importação só funciona com a Linha de Balanço vazia, e esta obra já tem ${plural(data.activities.length, 'bloco', 'blocos')}: ela será recusada. Exclua os blocos antes ou lance o fluxo direto.`
        : 'Cada serviço × pavimento do Planejador vira um bloco com as datas atuais, e os pavimentos viram locais. Só funciona com a Linha de Balanço vazia.',
      confirmLabel: 'Importar',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const response = await run({ type: 'import_planner', workId });
      if (response?.available)
        toast({
          title: 'Plano importado',
          description: `${plural(response.activities.length, 'bloco', 'blocos')} em ${plural(response.locals.length, 'local', 'locais')}.`,
        });
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  /** CSV dos blocos, no formato que o Excel em pt-BR lê (`;`, vírgula decimal, BOM). */
  const exportCsv = () => {
    const localOrder = new Map(locals.map((l, i) => [l.id, i]));
    const serviceOrder = new Map(services.map((s, i) => [s.id, i]));
    // Marco da obra inteira (sem local) vai para o fim do CSV.
    const orderOf = (id: string | null) => (id === null ? locals.length : (localOrder.get(id) ?? 0));
    const sorted = [...data.activities].sort(
      (a, b) => orderOf(a.localId) - orderOf(b.localId) || (serviceOrder.get(a.serviceId) ?? 0) - (serviceOrder.get(b.serviceId) ?? 0),
    );
    const rows: (string | number)[][] = [
      ['Local', 'Serviço', 'Início', 'Término', 'Duração (dias úteis)', 'Previsto até hoje (%)', 'Medido (%)'],
      ...sorted.map(a => [
        localName(a.localId),
        serviceName(a.serviceId),
        formatDate(a.start),
        formatDate(activityFinish(a, calendar)),
        a.durationDays,
        plannedPercent(a, today, calendar),
        percents[a.id] ?? 0,
      ]),
    ];
    const text = rows
      .map(row =>
        row
          .map(cell =>
            typeof cell === 'number'
              ? cell.toLocaleString('pt-BR', { useGrouping: false, maximumFractionDigits: 1 })
              : `"${cell.replace(/"/g, '""')}"`,
          )
          .join(';'),
      )
      .join('\r\n');
    const url = URL.createObjectURL(new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `linha-de-balanco-${workId}.csv` });
    link.click();
    URL.revokeObjectURL(url);
  };

  // ─── Menu do botão direito (22/12/2026, modelo "Menu do botão direito", regras 5 a 10) ─────────────────────
  // As listas ficam em `lob-context-menu.ts`; aqui entram o estado da hora e as ações que a tela já tem. Bloco no
  // gráfico (barra, marco, tracejado) e linha da Tabela abrem o mesmo menu; ponto vazio do gráfico abre o do local e
  // do dia. As outras visões (Custos, Medições, Curva S) ficam com o menu geral.
  /** Menu do bloco ou, com 2 ou mais marcados e o clique num deles, o dos marcados (regra 7). `select` seleciona o
   * bloco como o clique, sem abrir a janela; roda só quando o menu vai mesmo abrir. */
  const blockMenu = (id: string, select: () => void, inChart: boolean): ContextMenuSpec | null => {
    const activity = data.activities.find(a => a.id === id);
    if (!activity) return null;
    if (usesMarkedMenu(id, marked, markedBlocks.length, readOnly))
      return lobMarkedMenu({
        marked: markedBlocks.length,
        deletable: deletable.length,
        busy,
        deleteMarked: () => void deleteMarked(),
        unmark: () => setMarked(new Set()),
      });
    select();
    const service = serviceName(activity.serviceId);
    const local = localName(activity.localId);
    return lobBlockMenu({
      serviceName: service,
      localName: local,
      start: activity.start,
      finish: activityFinish(activity, calendar),
      milestone: isMilestone(activity),
      predecessors: data.dependencies.filter(d => d.successorId === id).length,
      packageBlocks: data.activities.filter(a => a.serviceId === activity.serviceId).length,
      marked: marked.has(id),
      readOnly,
      locked,
      canPend,
      // Ctrl, ⌘ ou Shift + clique marcam no gráfico; na Tabela, a caixa da linha.
      markShortcut: inChart ? 'Mod+clique' : undefined,
      claudia: claudiaMenuItem('Perguntar à Claudia sobre este bloco', lobBlockQuestion(service, local)),
      openTask: tab => openTask(id, tab),
      editPackage: () => openPackageEditor(activity.serviceId),
      toggleMark: () => toggleMark(id),
      createPending: () => createPending(activity.serviceId),
      deleteBlock: () => void deleteBlock(activity),
      unlock: toggleLock,
    });
  };
  const chartMenu = (target: LobChartMenuTarget): ContextMenuSpec | null =>
    target.kind === 'block'
      ? blockMenu(target.id, target.select, true)
      : lobAreaMenu({
          localName: localName(target.localId),
          date: target.date,
          readOnly,
          busy,
          canZoomIn: zoomScale < ZOOM_SCALE_MAX,
          canZoomOut: zoomScale > ZOOM_SCALE_MIN,
          // O mesmo do duplo clique na área vazia: a janela "Nova tarefa" com o local e o dia.
          newTask: () => setNewActivity({ localId: target.localId, start: target.date }),
          launchFlow: () => openLaunch(),
          goToday: () => setTodayToken(t => t + 1),
          zoomIn: () => stepZoom(1),
          zoomOut: () => stepZoom(-1),
        });

  // Marco (16/12/2026, regras 19 e 20 do modelo da Giovanna): entra na lista quando o dia dele passou sem ser
  // cumprido ou quando a data passou do prazo; a linha mostra o dia e, com o prazo estourado, "prazo dd/mm".
  const lateRows = lateActivities
    .map(a => ({
      id: a.id,
      label: label(a),
      planned: plannedPercent(a, today, calendar),
      measured: percents[a.id] ?? 0,
      delay: delayDays(a, percents[a.id], today, calendar),
      ...(isMilestone(a) ? { milestone: a.start } : {}),
      ...(a.deadline && deadlineDelay(a, calendar) > 0 ? { deadline: a.deadline } : {}),
    }))
    .sort((a, b) => b.delay - a.delay || a.label.localeCompare(b.label, 'pt-BR'));

  return (
    <section aria-label="Linha de Balanço" className="space-y-4">
      {/* Ações da obra. Os controles de visualização (filtros, zoom, trava, caminho crítico e tabela)
          ficam no cabeçalho do quadro do gráfico, mais abaixo (16/11/2026, retorno do Atmos). */}
      {/* Cronograma: oficial ou um cenário (16/12/2026). Sem a migração 0080, nada aparece. */}
      {scenarios.state.status === 'ready' && (
        <div data-tour="longo-lob-cenarios">
          <LobScenarioBar
            scenarios={scenarioList}
            activeId={scenarioId}
            onSelect={openScenario}
            canEdit={canEditLob}
            actorId={actorId}
            isAdmin={actor?.role === 'admin'}
            comparison={comparison}
            localName={localName}
            compare={compare}
            onCompareChange={setCompare}
            onCreate={createScenario}
            onRename={scenarios.rename}
            onDelete={deleteScenario}
            onAdopt={adoptScenario}
            busy={busy || sync === 'saving' || official.sync === 'saving'}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Ações da Linha de Balanço">
        {!readOnly && (
          <button data-tour="longo-lob-lancar" type="button" className="button" disabled={busy} onClick={() => openLaunch()}>
            <Plus size={16} aria-hidden /> Lançar fluxo
          </button>
        )}
        {!readOnly && (
          <button
            data-tour="longo-lob-nova-tarefa"
            type="button"
            className="button-secondary"
            disabled={busy || !data.locals.length}
            title={
              data.locals.length
                ? 'Cria um bloco direto no gráfico, sem lançar um fluxo: serviço, local, início, duração e predecessora. Também abre com duplo clique numa área vazia do gráfico.'
                : 'Cadastre os locais da obra primeiro (menu ⋯ › Locais da obra)'
            }
            onClick={() => setNewActivity({})}
          >
            <SquarePlus size={15} aria-hidden /> Nova tarefa
          </button>
        )}
        {/* Medição, custos, linhas de base, locais e Histórico ficam só no oficial (regra 2 dos cenários). */}
        {!inScenario && (
          <Link data-tour="longo-lob-nova-medicao" href={`${base}?visao=medicoes`} className="button-secondary">
            <Ruler size={15} aria-hidden /> Nova medição
          </Link>
        )}
        {/* Custos por pacote (11/11/2026): o selo diz quantos pacotes com blocos têm orçamento próprio. Desde
            22/12/2026 (regra 6 nova) o âmbar só avisa: com orçamento na obra o IDP já pesa pelo custo. */}
        {!inScenario && (
          <Link data-tour="longo-lob-custos" href={costsHref} className="button-ghost" title={costsBadgeTitle(performance.weights)}>
            <Coins size={15} aria-hidden /> Custos
            {performance.weights.servicesWithBlocks.length > 0 && (
              <span
                className={`badge-muted px-2 py-0 tabular-nums ${performance.weights.missingServiceIds.length ? 'border-warning-ring bg-warning-soft text-warning' : ''}`}
              >
                {withCost}/{performance.weights.servicesWithBlocks.length}
              </span>
            )}
          </Link>
        )}
        {!inScenario && (
          <button data-tour="longo-lob-linha-base" type="button" className="button-ghost" onClick={() => setPanel('baselines')}>
            <Flag size={15} aria-hidden /> {readOnly ? 'Linhas de base' : 'Salvar linha de base'}
            {data.baselines.length > 0 && <span className="badge-muted px-2 py-0">{data.baselines.length}</span>}
          </button>
        )}
        <button
          data-tour="longo-lob-atrasos"
          type="button"
          className="button-ghost"
          disabled={!lateActivities.length}
          onClick={() => setPanel('late')}
        >
          <TriangleAlert size={15} aria-hidden className={lateActivities.length ? 'text-danger' : undefined} /> Atrasos
          {lateActivities.length > 0 && <b className="tabular-nums text-danger">{lateActivities.length}</b>}
        </button>
        {/* Calendário de dias úteis da obra (23/11/2026): dias da semana trabalhados e dias sem trabalho. */}
        <button
          data-tour="longo-lob-calendario"
          type="button"
          className="button-ghost"
          title={`Dias úteis desta obra: ${lobCalendarLabel(calendar)}`}
          onClick={() => setPanel('calendar')}
        >
          <CalendarDays size={15} aria-hidden /> Calendário
          {!isDefaultLobCalendar(calendar) && (
            <span className="badge-muted px-2 py-0 tabular-nums">
              {calendar?.holidays.length
                ? plural(calendar.holidays.length, 'dia sem trabalho', 'dias sem trabalho')
                : `${calendar?.weekdays.length ?? 5} dias/semana`}
            </span>
          )}
        </button>
        {/* Histórico das alterações gravadas (25/11/2026). */}
        {!inScenario && (
          <button
            data-tour="lob-history"
            type="button"
            className="button-ghost"
            title="As alterações gravadas nesta Linha de Balanço"
            onClick={() => setPanel('history')}
          >
            <History size={15} aria-hidden /> Histórico
          </button>
        )}
        <span className="flex-1" />
        {!readOnly && <SaveStatus sync={sync} />}
        {/* Desfazer e Refazer (16/12/2026): o botão diz o que volta; o texto inteiro fica na dica e no leitor de tela. */}
        {!readOnly && (
          <button
            data-tour="longo-lob-desfazer"
            type="button"
            className="button-ghost"
            disabled={!undoStacks.nextUndo || busy}
            title={undoStacks.nextUndo ? `Desfazer: ${undoStacks.nextUndo.label} (Ctrl+Z)` : 'Nada a desfazer (Ctrl+Z)'}
            aria-label={undoStacks.nextUndo ? `Desfazer: ${undoStacks.nextUndo.label}` : 'Desfazer'}
            onClick={() => void step('undo')}
          >
            <Undo2 size={15} aria-hidden /> Desfazer
            {undoStacks.nextUndo && (
              <span aria-hidden className="hidden max-w-[14rem] truncate text-xs font-normal text-slate-500 2xl:inline">
                {shortUndoLabel(undoStacks.nextUndo.label)}
              </span>
            )}
          </button>
        )}
        {!readOnly && (
          <button
            type="button"
            className="button-ghost"
            disabled={!undoStacks.nextRedo || busy}
            title={undoStacks.nextRedo ? `Refazer: ${undoStacks.nextRedo.label} (Ctrl+Shift+Z ou Ctrl+Y)` : 'Nada a refazer (Ctrl+Shift+Z)'}
            aria-label={undoStacks.nextRedo ? `Refazer: ${undoStacks.nextRedo.label}` : 'Refazer'}
            onClick={() => void step('redo')}
          >
            <Redo2 size={15} aria-hidden /> Refazer
          </button>
        )}
        <Popover tourId="longo-lob-mais" label={<MoreHorizontal size={16} aria-hidden />} ariaLabel="Mais ações" align="end">
          {close => (
            <div role="menu">
              {!inScenario && (
                <button
                  type="button"
                  role="menuitem"
                  className={menuItem}
                  onClick={() => {
                    close();
                    setPanel('locals');
                  }}
                >
                  <Building2 size={15} aria-hidden /> Locais da obra
                </button>
              )}
              {!readOnly && !inScenario && (
                <button
                  type="button"
                  role="menuitem"
                  className={menuItem}
                  disabled={busy}
                  onClick={() => {
                    close();
                    importPlanner();
                  }}
                >
                  <Upload size={15} aria-hidden /> Importar do Planejador
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className={menuItem}
                disabled={!data.activities.length}
                onClick={() => {
                  close();
                  exportCsv();
                }}
              >
                <Download size={15} aria-hidden /> Exportar CSV
              </button>
            </div>
          )}
        </Popover>
        <HelpNote title="Como funciona: Linha de Balanço" compact>
          <p>
            Cada bloco é um <strong>serviço num local</strong>, com início e duração em dias úteis. A parte transparente é o que já foi
            medido e a parte cheia é o que falta fazer: serviço concluído fica todo transparente e serviço futuro, todo cheio. O contorno
            vermelho marca atraso (previsto até hoje acima do medido). Ao clicar num bloco, linhas vermelhas finas ligam-no às predecessoras
            e às sucessoras; dois cliques abrem os detalhes numa janela.
          </p>
          <p>
            Os dias úteis são os do <strong>Calendário</strong> da obra: os dias da semana trabalhados (de início, segunda a sexta) e os
            dias sem trabalho que você marcar, como feriados e recessos. No gráfico, os dias sem trabalho aparecem como faixas cinza atrás
            dos blocos nos zooms Semana e Mês. Mudar o calendário mantém as durações e reprograma as datas; antes de gravar, a tela mostra
            quantos blocos mudam e o novo término, e o sistema guarda uma linha de base automática.
          </p>
          <p>
            As datas abrem <strong>travadas</strong>, para ninguém reprogramar sem querer. Clique no cadeado para liberar e então{' '}
            <strong>arraste</strong> um bloco: ele nunca entra antes do fim das predecessoras, e as sucessoras se deslocam junto enquanto
            você arrasta. Ao soltar, a mudança aparece na hora e é gravada em segundo plano (“Salvando…”, depois “Salvo”); se a gravação
            falhar, a tela volta ao que estava e avisa. Duração, dependências, equipe e datas reais se editam no painel do bloco
            selecionado.
          </p>
          <p>
            <strong>Desfazer</strong> (Ctrl+Z) e <strong>Refazer</strong> (Ctrl+Shift+Z ou Ctrl+Y) valem para tudo o que mexe no cronograma:
            arrastar e mover o pacote, lançar um fluxo, criar uma tarefa, excluir blocos, mudar ligações, esperas e datas na janela da
            tarefa, editar o pacote, remover folgas, mudar o calendário, atualizar pelo fluxo e restaurar uma linha de base. O botão diz o
            que vai voltar; são até 50 passos de cada lado, enquanto a tela estiver aberta. Alguns casos o sistema recusa, com o motivo:
            bloco que já foi medido não sai, e uma ligação não volta se fechar um ciclo ou se outra pessoa mudou a mesma coisa depois.
            Medições, custos, a importação do Planejador e excluir um local ou um pacote não se desfazem e esvaziam as duas pilhas.
          </p>
          <p>
            <strong>Macrofluxo padrão.</strong> Nas obras do cronograma de suprimentos, o aviso amarelo acima dos indicadores diz quais
            atividades do macrofluxo padrão faltam nesta Linha de Balanço e quais compras ficam sem data por isso; o que não faz parte da
            obra se marca como “não se aplica”. Na aba <strong>Suprimentos</strong> do painel do bloco ficam a atividade padrão do serviço,
            os insumos que ela leva nesta obra, com a situação de cada compra, e as exceções só desta obra.
          </p>
          <p>
            <strong>Arrastar: Pacote ou Bloco.</strong> Em <strong>Pacote</strong> (o padrão), clicar num bloco destaca o serviço em todos
            os locais, e arrastar qualquer bloco dele (ou usar as setas ← →, com Shift para uma semana) move todos os blocos do serviço
            juntos, o mesmo número de dias úteis; as sucessoras são empurradas quando preciso. Para trás, o pacote para quando o primeiro
            bloco encosta numa predecessora de outro serviço. Blocos já iniciados (com início real) ficam onde estão. Alt + arrastar move só
            o bloco; em <strong>Bloco</strong>, o arrasto sempre move um bloco só. <strong>Editar o pacote</strong>, no painel do bloco,
            aplica a mesma duração, o ritmo entre os locais e as predecessoras a todos os locais marcados de uma vez, e antes guarda uma
            linha de base automática. <strong>Histórico</strong> lista as alterações gravadas.
          </p>
          <p>
            <strong>Marcos.</strong> Um marco é um evento de um dia só, sem duração (habite-se, vistoria, entrega). O marco de um local
            aparece como um losango na linha do local; o <strong>marco da obra inteira</strong> é uma linha vertical tracejada que corta
            todos os locais, com o nome no alto. Arrasta-se como um bloco e pode ter predecessora. Com <strong>prazo</strong>, a data que
            passa dele fica em vermelho com “+N d.u.”, e o marco entra em <strong>Atrasados</strong> (também quando o dia passou sem ser
            cumprido). Na medição, o marco é só “cumprido” ou não, com a data real; ele não pesa no avanço físico, no IDP nem na Curva S.
          </p>
          <p>
            <strong>Tipos de ligação.</strong> TI (término → início, o padrão): a sucessora só começa depois do fim da predecessora; II
            (início → início): só começa depois do início dela; TT (término → término): só termina depois do fim dela; IT (início →
            término): só termina depois do início dela. A espera em dias úteis afasta (+) ou sobrepõe (−). No bloco selecionado, as linhas
            vermelhas saem do início ou do fim conforme o tipo e trazem o rótulo (por exemplo, “II+2”); o TI sem espera fica sem rótulo.
          </p>
          <p>
            <strong>Zoom:</strong> Semana, Mês, Trimestre ou a obra inteira na largura da tela; os botões − e + (ou Ctrl + roda do mouse
            sobre o gráfico) fazem o ajuste fino. <strong>Caminho crítico</strong> destaca os blocos sem folga: os que, se atrasarem,
            empurram o término da obra pelas dependências. <strong>Imprimir</strong> (ou Ctrl+P) monta a folha em A3 deitada com o que está
            na tela: período, filtros, linha de base e caminho crítico; para PDF, escolha “Salvar como PDF” no destino.
          </p>
          <p>
            <strong>Nova tarefa</strong> cria um bloco à mão, sem lançar um fluxo (serviço existente ou novo, local, início, duração e
            predecessora), útil nos pavimentos que não se repetem; duplo clique numa área vazia do gráfico abre a mesma janela com o local e
            o dia. <strong>Remover folgas</strong> recalcula o cronograma: cada bloco não iniciado com predecessora passa a começar logo
            depois dela; antes, a tela mostra o que muda e o sistema guarda uma linha de base automática. Para{' '}
            <strong>excluir vários blocos</strong>, marque-os com Ctrl+clique (⌘+clique no Mac) ou Shift+clique no gráfico, ou pelas caixas
            da Tabela, e use “Excluir” na barra que aparece (ou a tecla Delete).
          </p>
          <p>
            <strong>Lançar fluxo</strong> cria os blocos a partir de um fluxo da empresa nos locais marcados, a partir de uma data ou{' '}
            <strong>depois de um serviço da obra</strong> (o primeiro serviço do fluxo começa, em cada local, quando termina aquele serviço
            no mesmo local, ou alguns locais abaixo ou acima, com a espera que você informar); antes de cada lançamento numa obra que já tem
            blocos, uma linha de base automática guarda o cronograma. <strong>Salvar linha de base</strong> guarda uma versão do cronograma
            com nome, para comparar no gráfico ou restaurar depois. Com uma linha de base escolhida no filtro, o tracejado mostra onde cada
            bloco estava; passe o mouse no bloco ou no tracejado para ver as datas da linha de base e o{' '}
            <strong>desvio em dias úteis</strong> (+ atrasado, − adiantado), que também aparece como selo no bloco nos zooms Mês e Semana,
            no painel do bloco e na Tabela.
          </p>
          <p>
            O <strong>IDP</strong> (desempenho de prazo) é o avanço real ÷ o planejado <strong>da linha de base</strong> na última medição
            fechada: a escolhida no filtro ou, sem escolha, a <strong>referência dos indicadores</strong> (a do cadeado em Linhas de base).
            Obra sem linha de base manual fica sem IDP. 1,00 ou mais está em dia, abaixo de 0,90 atrasado. O peso vem do{' '}
            <strong>orçamento</strong> apropriado em <strong>Custos</strong>: com orçamento na obra, ele e o avanço físico pesam pelo custo,
            e o pacote sem orçamento próprio pesa só a parte dele no custo indireto (itens sem pacote, em partes iguais entre os pacotes com
            blocos); obra sem orçamento pesa pela duração.
          </p>
          <p>
            Em <strong>Cronograma</strong>, <strong>Novo cenário</strong> copia o oficial para testar outra sequência sem mexer nele: no
            cenário valem datas, durações, ligações, lançamentos, marcos e o calendário; medição, custos, locais e linhas de base ficam no
            oficial. O tracejado mostra onde cada bloco está no oficial, e a barra compara o término e os marcos.{' '}
            <strong>Adotar como oficial</strong> leva as datas do cenário para o oficial numa gravação só, depois de guardar uma linha de
            base automática; bloco medido nunca é excluído. Indicadores, dashboards, PDF e Claudia seguem sempre o oficial.
          </p>
        </HelpNote>
      </div>

      {actor?.role === 'viewer' && (
        <Callout tone="info">Seu acesso é de consulta: a Linha de Balanço aparece aqui, mas não pode ser alterada.</Callout>
      )}
      {!readOnly && !data.locals.length && (
        <Callout tone="warning">
          Antes de lançar um fluxo, cadastre os locais da obra (Térreo, 1º pavimento… de baixo para cima).{' '}
          <button type="button" className="text-link" onClick={() => setPanel('locals')}>
            Locais da obra
          </button>
        </Callout>
      )}
      {/* O que falta do macrofluxo padrão nesta obra (15/12/2026, pedido do usuário para o Bioma). */}
      <SupplyStandardsWarning supply={supply} workId={workId} readOnly={readOnly} onOpenCalendar={() => setPanel('calendar')} />

      {/* Indicadores */}
      <div data-tour="longo-lob-indicadores" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <StatCard
          label="Duração da linha de base"
          value={durations.baseline ? formatMonths(durations.baseline.months) : '—'}
          hint={
            durations.baseline
              ? `“${durations.baseline.name}” · ${formatDate(durations.baseline.start)} a ${formatDate(durations.baseline.finish)}`
              : data.baselines.length
                ? 'escolha uma linha de base no seletor “Linha de base”'
                : 'nenhuma linha de base gravada ainda'
          }
        />
        <StatCard
          label="Duração do planejamento"
          value={durations.plan ? formatMonths(durations.plan.months) : '—'}
          hint={
            span ? (
              <>
                {formatDate(span.start)} a {formatDate(span.finish)}
                {durationDiff !== undefined && (
                  <span
                    className={
                      durationDiff > 0 ? 'block font-semibold text-danger' : durationDiff < 0 ? 'block font-semibold text-success' : 'block'
                    }
                  >
                    {durationDiff > 0
                      ? `${formatMonths(durationDiff, true)} sobre a linha de base`
                      : durationDiff < 0
                        ? `${formatMonths(-durationDiff)} abaixo da linha de base`
                        : 'igual à linha de base'}
                  </span>
                )}
              </>
            ) : (
              'sem blocos ainda'
            )
          }
        />
        <StatCard
          label="Término previsto"
          value={span ? formatDate(span.finish) : '—'}
          hint={
            finishDelta !== undefined && baselineFinish ? (
              <span className={finishDelta > 0 ? 'font-semibold text-danger' : finishDelta < 0 ? 'font-semibold text-success' : undefined}>
                {finishDelta ? `${signedWorkdays(finishDelta, false)} sobre a` : 'igual à'} linha de base
                {baseline ? ` “${baseline.name}”` : ''} ({formatDate(baselineFinish)})
              </span>
            ) : span ? (
              'escolha uma linha de base para comparar'
            ) : (
              'sem blocos ainda'
            )
          }
        />
        {/* Avanço e IDP saem só do oficial (regra 4): no cenário, a barra de cima compara as datas. */}
        {!inScenario && (
          <StatCard
            label="Avanço físico"
            value={physical !== undefined ? pct(physical) : '—'}
            hint={
              planned !== undefined ? (
                <>
                  <span className="block tabular-nums" data-testid="avanco-previsto">
                    <span className={behind ? 'font-semibold text-danger' : undefined}>Previsto até hoje {pct(planned)}</span> pelo
                    cronograma atual
                  </span>
                  <span className="block tabular-nums" data-testid="avanco-linha-de-base">
                    {baselinePlanned !== undefined && baselineGap !== undefined && performance.baseline ? (
                      <>
                        Linha de base até hoje <b className="text-slate-700">{pct(baselinePlanned)}</b> (“{performance.baseline.name}”) ·{' '}
                        <span
                          className={
                            baselineGap < -0.05
                              ? 'font-semibold text-danger'
                              : baselineGap > 0.05
                                ? 'font-semibold text-success'
                                : undefined
                          }
                        >
                          {Math.abs(baselineGap) < 0.05
                            ? 'em linha'
                            : `${baselineGap > 0 ? '+' : '−'}${Math.abs(baselineGap).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} pp`}
                        </span>
                      </>
                    ) : (
                      'Linha de base até hoje: nenhuma linha de base manual (escolha uma no seletor “Linha de base”)'
                    )}
                  </span>
                  <span className="block">
                    {plural(lateActivities.length, 'bloco atrasado', 'blocos atrasados')} · {weightLabel}
                  </span>
                </>
              ) : (
                'sem blocos ainda'
              )
            }
          />
        )}
        {!inScenario && (
          <div data-tour="longo-lob-idp" className="grid">
            <IdpCard
              performance={performance}
              costsHref={costsHref}
              readOnly={readOnly}
              costsUnavailable={state.status === 'ready' && state.costAccess === 'unavailable'}
              referenceNote={referenceNote}
            />
          </div>
        )}
      </div>

      {/* Atividade selecionada: acima do gráfico, para não tomar a lateral dele (11/11/2026) */}
      <aside className="panel p-4" data-tour="longo-lob-painel" aria-label="Atividade selecionada">
        {selected ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <div className="min-w-0">
              <p className="eyebrow">Atividade selecionada</p>
              <p className="mt-1 flex items-center gap-2 font-bold text-slate-900">
                <span
                  aria-hidden
                  className="inline-block h-3 w-3 shrink-0 rounded-sm"
                  style={{ background: data.services.find(s => s.id === selected.serviceId)?.color ?? '#8ea4b7' }}
                />
                <span className="break-words">{label(selected)}</span>
              </p>
            </div>
            <p className="text-xs tabular-nums text-slate-500">
              {isMilestone(selected) ? (
                // Marco (16/12/2026, regra 20): um dia só, sem duração; o prazo estourado sai em vermelho (regra 19).
                <>
                  Marco em {formatDate(selected.start)}
                  {selected.deadline ? (
                    <span className={deadlineDelay(selected, calendar) > 0 ? 'font-semibold text-danger' : undefined}>
                      {' '}
                      · prazo {formatDate(selected.deadline)}
                      {deadlineDelay(selected, calendar) > 0 ? ` (+${deadlineDelay(selected, calendar)} d.u.)` : ''}
                    </span>
                  ) : null}{' '}
                  ·{' '}
                  {(percents[selected.id] ?? 0) >= 100
                    ? `cumprido${selected.actualFinish ? ` em ${formatDate(selected.actualFinish)}` : ''}`
                    : 'a cumprir'}
                </>
              ) : (
                <>
                  {formatDate(selected.start)} → {formatDate(activityFinish(selected, calendar))} ·{' '}
                  {plural(selected.durationDays, 'dia útil', 'dias úteis')}
                  {selected.deadline ? (
                    <span className={deadlineDelay(selected, calendar) > 0 ? 'font-semibold text-danger' : undefined}>
                      {' '}
                      · prazo {formatDate(selected.deadline)}
                      {deadlineDelay(selected, calendar) > 0 ? ` (+${deadlineDelay(selected, calendar)} d.u.)` : ''}
                    </span>
                  ) : null}
                </>
              )}{' '}
              · {plural(data.dependencies.filter(d => d.successorId === selected.id).length, 'predecessora', 'predecessoras')}
            </p>
            <div className="ml-auto flex items-center gap-1">
              <button type="button" className="button-secondary px-2.5 py-1.5 text-xs" onClick={() => openTask(selected.id)}>
                <Info size={14} aria-hidden /> Informações da tarefa
              </button>
              <button
                type="button"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Limpar a seleção"
                onClick={() => setSelectedId(undefined)}
              >
                <X size={16} aria-hidden />
              </button>
            </div>
          </div>
        ) : data.activities.length ? (
          <div className="text-sm text-slate-500">
            <p className="eyebrow">Atividade selecionada</p>
            <p className="mt-2">
              Clique num bloco (no gráfico ou na Tabela) para abrir as informações da tarefa: início, duração e término, predecessoras com a
              espera, linha de base, medição, restrições do serviço e anotações; o OK aplica tudo de uma vez, como no médio prazo. Fechada a
              janela, o bloco fica selecionado e as linhas vermelhas finas mostram o que o prende (de quem ele depende e quem depende dele).
            </p>
            {!readOnly && (
              <p className="mt-2 text-xs">
                {locked
                  ? 'As datas estão travadas. Para reprogramar arrastando, libere a edição no cadeado acima do gráfico.'
                  : dragMode === 'package'
                    ? 'Arraste um bloco para mover o pacote inteiro (o serviço em todos os locais); Alt + arrastar move só o bloco. As sucessoras se deslocam junto. H leva até hoje; Ctrl+Z desfaz.'
                    : 'Arraste um bloco para mudar a data; as sucessoras se deslocam junto. H leva até hoje; Ctrl+Z desfaz.'}
              </p>
            )}
          </div>
        ) : (
          <div className="text-sm text-slate-600">
            <p className="eyebrow">Começar</p>
            <p className="mt-2">Nenhum bloco ainda. Cadastre os locais e lance um fluxo da empresa, ou traga o plano do Planejador.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {!readOnly && (
                <button type="button" className="button" disabled={busy} onClick={() => openLaunch()}>
                  <Plus size={16} aria-hidden /> Lançar fluxo
                </button>
              )}
              <button type="button" className="button-ghost" onClick={() => setPanel('locals')}>
                <Building2 size={15} aria-hidden /> Locais da obra
              </button>
              {!readOnly && (
                <button type="button" className="button-ghost" disabled={busy} onClick={importPlanner}>
                  <Upload size={15} aria-hidden /> Importar do Planejador
                </button>
              )}
            </div>
          </div>
        )}
      </aside>
      {/* Gráfico (ou tabela), na largura toda, com os controles de visualização no cabeçalho */}
      <div className="panel p-4" data-tour="longo-lob-grafico">
        <div className="mb-3 flex flex-wrap items-center gap-2" role="toolbar" aria-label="Visualização da Linha de Balanço">
          <Popover
            tourId="longo-lob-filtros"
            label={<>{visibleServices === services.length ? 'Serviços: todos' : `Serviços: ${visibleServices} de ${services.length}`}</>}
          >
            {() => (
              <CheckList
                items={services.map(s => ({ id: s.id, label: s.name, color: s.color }))}
                isChecked={id => !hiddenServiceIds.has(id)}
                onToggle={toggleService}
                onAll={() => setHiddenServiceIds(new Set())}
                onNone={() => setHiddenServiceIds(new Set(services.map(s => s.id)))}
                empty="Nenhum serviço ainda: lance um fluxo."
              />
            )}
          </Popover>
          <Popover label={!localFilter ? 'Locais: todos' : `Locais: ${visibleLocals} de ${locals.length}`}>
            {() => (
              <CheckList
                items={[...locals].reverse().map(l => ({ id: l.id, label: l.name }))}
                isChecked={id => !localFilter || localFilter.has(id)}
                onToggle={toggleLocal}
                onAll={() => setLocalFilter(undefined)}
                onNone={() => setLocalFilter(new Set())}
                empty="Nenhum local cadastrado."
              />
            )}
          </Popover>
          <label htmlFor="lob-period" className="sr-only">
            Período
          </label>
          <select id="lob-period" className="field w-auto py-2" value={period} onChange={event => setPeriod(event.target.value as Period)}>
            <option value="all">Período: obra inteira</option>
            <option value="3m">Período: próximos 3 meses</option>
            <option value="6m">Período: próximos 6 meses</option>
            <option value="custom">Período: personalizado</option>
          </select>
          {period === 'custom' && (
            <>
              <input
                type="date"
                className="field w-auto py-2"
                aria-label="Início do período"
                value={custom.start}
                onChange={event => setCustom(c => ({ ...c, start: event.target.value }))}
              />
              <input
                type="date"
                className="field w-auto py-2"
                aria-label="Fim do período"
                value={custom.end}
                onChange={event => setCustom(c => ({ ...c, end: event.target.value }))}
              />
            </>
          )}
          <label htmlFor="lob-baseline" className="sr-only">
            Linha de base
          </label>
          <select
            id="lob-baseline"
            className="field w-auto max-w-[16rem] py-2"
            value={baselineId}
            disabled={!!officialGhost}
            title={
              officialGhost ? 'O gráfico compara com o oficial. Desligue “Comparar com o oficial” para ver uma linha de base.' : undefined
            }
            onChange={event => setBaselineId(event.target.value)}
          >
            {/* Vazio = nada no gráfico; o IDP cai na regra 4 (a referência, a do cadeado) e diz qual usa na dica. Sem
                linha de base manual não há IDP (22/12/2026). */}
            <option value="">
              {defaultIdpBaseline
                ? `Linha de base: nenhuma no gráfico (IDP e datas: ${defaultIdpBaseline.reference ? 'referência ' : ''}“${defaultIdpBaseline.name}”)`
                : 'Linha de base: nenhuma manual (sem IDP)'}
            </option>
            {[...data.baselines]
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              .map(b => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.reference ? ' (referência)' : b.automatic ? ' (automática)' : ''}
                </option>
              ))}
          </select>
          <span className="hidden flex-1 lg:block" />
          {!showTable && (
            <>
              <div data-tour="longo-lob-zoom" className="flex items-center gap-1">
                <div
                  role="group"
                  aria-label="Escala do tempo"
                  className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5"
                >
                  {ZOOMS.map(z => (
                    <button
                      key={z.id}
                      type="button"
                      aria-pressed={zoom === z.id}
                      onClick={() => {
                        setZoom(z.id);
                        setZoomScale(1);
                        setFitToken(t => t + 1);
                      }}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${zoom === z.id ? 'bg-white text-primary-ink shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                    >
                      {z.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="button-ghost px-2"
                  aria-label="Diminuir o zoom"
                  title="Diminuir o zoom (Ctrl + roda do mouse)"
                  disabled={zoomScale <= ZOOM_SCALE_MIN}
                  onClick={() => stepZoom(-1)}
                >
                  <Minus size={15} aria-hidden />
                </button>
                <button
                  type="button"
                  className="button-ghost px-2"
                  aria-label="Aumentar o zoom"
                  title="Aumentar o zoom (Ctrl + roda do mouse)"
                  disabled={zoomScale >= ZOOM_SCALE_MAX}
                  onClick={() => stepZoom(1)}
                >
                  <Plus size={15} aria-hidden />
                </button>
              </div>
              <button
                data-tour="longo-lob-hoje"
                type="button"
                className="button-ghost"
                title="Rolar até hoje (tecla H)"
                onClick={() => setTodayToken(t => t + 1)}
              >
                Hoje <kbd className="rounded border border-slate-200 bg-slate-50 px-1 text-[10px] font-semibold text-slate-400">H</kbd>
              </button>
              <button
                data-tour="longo-lob-critico"
                type="button"
                className="button-ghost"
                aria-pressed={showCritical}
                title="Destaca os blocos sem folga: se atrasarem, empurram o término da obra"
                onClick={() => setShowCritical(v => !v)}
              >
                <Waypoints size={15} aria-hidden style={showCritical ? { color: CRITICAL_COLOR } : undefined} /> Caminho crítico
                {critical && <span className="badge-muted px-2 py-0 tabular-nums">{critical.criticalIds.size}</span>}
              </button>
              {!readOnly && (
                <button
                  data-tour="longo-lob-remover-folgas"
                  type="button"
                  className="button-ghost"
                  disabled={busy || !data.dependencies.length}
                  title={
                    data.dependencies.length
                      ? 'Recalcula o cronograma: cada bloco não iniciado com predecessora passa a começar logo depois dela. Mostra antes o que muda e guarda uma linha de base automática.'
                      : 'Sem dependências entre os blocos não há folga para remover'
                  }
                  onClick={removeSlackNow}
                >
                  <Eraser size={15} aria-hidden /> Remover folgas
                </button>
              )}
              {!readOnly && (
                <button
                  data-tour="longo-lob-trava"
                  type="button"
                  className="button-ghost"
                  aria-pressed={locked}
                  title={
                    locked
                      ? 'As datas estão travadas: arrastar e as setas não mudam nada. Clique para liberar a edição.'
                      : 'A edição das datas está liberada: arrastar um bloco reprograma. Clique para travar.'
                  }
                  onClick={toggleLock}
                >
                  {locked ? <Lock size={15} aria-hidden /> : <LockOpen size={15} aria-hidden className="text-warning" />}
                  {locked ? 'Datas travadas' : 'Datas liberadas'}
                </button>
              )}
              {/* O que o arrasto move (25/11/2026): o pacote inteiro (padrão) ou só o bloco. */}
              {!readOnly && (
                <div data-tour="lob-drag-mode" role="group" aria-label="Arrastar" className="flex items-center gap-1.5">
                  <span aria-hidden className="text-xs font-semibold text-slate-500">
                    Arrastar:
                  </span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                    {DRAG_MODES.map(m => (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={dragMode === m.id}
                        title={m.title}
                        onClick={() => chooseDragMode(m.id)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${dragMode === m.id ? 'bg-white text-primary-ink shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          <button
            data-tour="longo-lob-tabela"
            type="button"
            className="button-ghost"
            aria-pressed={showTable}
            onClick={() => setShowTable(v => !v)}
          >
            <Table2 size={15} aria-hidden /> Tabela
          </button>
          <button
            data-tour="longo-lob-imprimir"
            type="button"
            className="button-ghost"
            title="Imprimir a Linha de Balanço em A3 deitada, como está na tela (Ctrl+P)"
            onClick={openPrint}
          >
            <Printer size={15} aria-hidden /> Imprimir
          </button>
        </div>
        {!readOnly && markedBlocks.length > 0 && (
          <div
            data-tour="longo-lob-marcados"
            role="group"
            aria-label="Blocos marcados"
            className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-danger-ring bg-danger-soft px-3 py-2 text-sm"
          >
            <strong className="tabular-nums text-slate-800">{plural(markedBlocks.length, 'bloco marcado', 'blocos marcados')}</strong>
            {markedBlocks.length > deletable.length && (
              <span className="text-xs text-slate-500">
                ({plural(markedBlocks.length - deletable.length, 'já medido fica', 'já medidos ficam')} de fora)
              </span>
            )}
            <span className="flex-1" />
            <button
              type="button"
              className="button-ghost px-2.5 py-1 text-xs text-danger"
              disabled={busy || !deletable.length}
              onClick={deleteMarked}
              title="Exclui os blocos marcados e as dependências deles (tecla Delete)"
            >
              <Trash2 size={14} aria-hidden /> Excluir {plural(deletable.length, 'bloco', 'blocos')}
            </button>
            <button type="button" className="button-ghost px-2.5 py-1 text-xs" onClick={() => setMarked(new Set())}>
              Desmarcar
            </button>
          </div>
        )}
        {!data.activities.length ? (
          <p className="py-12 text-center text-sm text-slate-500">
            A Linha de Balanço desta obra ainda não tem blocos.
            {!readOnly &&
              ' Use "Lançar fluxo" para criar os blocos a partir de um fluxo da empresa, "Nova tarefa" para criar um bloco à mão, ou importe o plano do Planejador.'}
          </p>
        ) : showTable ? (
          <LobTable
            data={data}
            baseline={datesBaseline}
            percents={percents}
            today={today}
            hiddenServiceIds={hiddenServiceIds}
            visibleLocalIds={localFilter}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onOpen={openTask}
            marked={marked}
            onMark={readOnly ? undefined : markMany}
            onContextMenu={(event, id) => contextMenu.open(event, () => blockMenu(id, () => setSelectedId(id), false))}
          />
        ) : (
          <LobChart
            data={data}
            today={today}
            percents={percents}
            measurementDates={measurementDates}
            baseline={officialGhost ?? baseline}
            compareOfficial={!!officialGhost}
            tipBaseline={officialGhost ? undefined : datesBaseline}
            hiddenServiceIds={hiddenServiceIds}
            visibleLocalIds={localFilter}
            range={range}
            zoom={zoom}
            zoomScale={zoomScale}
            fitToken={fitToken}
            onZoomStep={stepZoom}
            criticalIds={critical?.criticalIds}
            floatDays={critical?.floatDays}
            selectedId={selectedId}
            readOnly={readOnly || busy || locked}
            onSelect={setSelectedId}
            onMove={move}
            packageMode={packageMode}
            onMovePackage={movePackage}
            onOpen={openTask}
            scrollToTodayToken={todayToken}
            marked={marked}
            onMark={readOnly ? undefined : toggleMark}
            onCreateAt={readOnly || busy ? undefined : (localId, start) => setNewActivity({ localId, start })}
            onContextMenu={(event, target) => contextMenu.open(event, () => chartMenu(target))}
          />
        )}
        {packageNote && !showTable && <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">{packageNote}</p>}
        {showCritical && critical && !showTable && data.activities.length > 0 && (
          <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
            {critical.criticalIds.size
              ? `${plural(critical.criticalIds.size, 'bloco crítico', 'blocos críticos')} em destaque: não têm folga até o término da obra${span ? ` (${formatDate(span.finish)})` : ''}, pelas dependências cadastradas. Os demais ficam esmaecidos.`
              : 'Nenhum bloco crítico: sem dependências entre os blocos não há caminho para calcular.'}
          </p>
        )}
      </div>

      {panel === 'locals' && (
        <LobLocalsPanel
          workId={workId}
          locals={data.locals}
          blocksOf={id => data.activities.filter(a => a.localId === id).length}
          readOnly={readOnly}
          onExecute={run}
          onClose={() => setPanel(undefined)}
        />
      )}
      {panel === 'baselines' && (
        <LobBaselinesPanel
          data={data}
          readOnly={readOnly}
          activeId={baselineId || undefined}
          onExecute={run}
          onClose={() => setPanel(undefined)}
          onCompare={id => setBaselineId(id ?? '')}
        />
      )}
      {panel === 'launch' && !readOnly && data.locals.length > 0 && (
        <LobLaunchDialog
          workId={workId}
          data={data}
          today={today}
          initialFlowId={launchFlowId}
          onExecute={run}
          onClose={() => {
            setPanel(undefined);
            setLaunchFlowId(undefined);
          }}
        />
      )}
      {panel === 'calendar' && (
        <LobCalendarDialog data={data} today={today} canEdit={!readOnly} onApply={applyCalendar} onClose={() => setPanel(undefined)} />
      )}
      <LobHistoryPanel workId={workId} open={panel === 'history'} onClose={() => setPanel(undefined)} refreshToken={historyToken} />
      {printSheets}
      {flowSync.prompt && !readOnly && !panel && !newActivity && !editServiceId && (
        <FlowSyncDialog
          key={`${flowSync.prompt.flow.id}:${flowSync.prompt.flow.revision}`}
          workId={workId}
          flow={flowSync.prompt.flow}
          data={data}
          today={today}
          onLater={() => flowSync.dismiss(flowSync.prompt!.flow)}
          onConfirm={async (removeDropped, lines) => {
            const flow = flowSync.prompt!.flow;
            const baselineIds = new Set(data.baselines.map(b => b.id));
            const response = await run({ type: 'sync_flow', workId, flowId: flow.id, removeDropped });
            flowSync.done();
            const created = response?.available ? response.baselines.find(b => !baselineIds.has(b.id)) : undefined;
            toast({
              title: `Linha de Balanço atualizada pelo fluxo ${flow.name}`,
              description:
                `${lines.join('. ')}.` + (created ? ` A linha de base automática “${created.name}” guarda as datas de antes.` : ''),
              duration: 12000,
            });
          }}
        />
      )}
      {newActivity && !readOnly && (
        <NewActivityDialog
          data={data}
          today={today}
          initialLocalId={newActivity.localId}
          initialStart={newActivity.start}
          onSubmit={createActivity}
          onClose={() => setNewActivity(undefined)}
        />
      )}
      {editServiceId && !readOnly && data.services.some(s => s.id === editServiceId) && (
        <LobPackageDialog
          open
          data={data}
          serviceId={editServiceId}
          busy={busy}
          onClose={() => setEditServiceId(undefined)}
          onApply={applyPackageEdit}
        />
      )}
      {detailsOpen && selected && (
        <LobTaskDialog
          key={selected.id}
          activity={selected}
          data={data}
          baseline={datesBaseline}
          percents={percents}
          today={today}
          readOnly={readOnly}
          datesLocked={locked}
          onUnlock={toggleLock}
          initialTab={detailsTab}
          onApply={applyTask}
          onDelete={() => deleteBlock(selected)}
          onClose={() => setDetailsOpen(false)}
          onOpenOther={openTask}
          onCreatePending={
            canPend
              ? () => {
                  setDetailsOpen(false);
                  createPending(selected.serviceId);
                }
              : undefined
          }
          onEditPackage={onEditPackage ? () => onEditPackage(selected.serviceId) : undefined}
          restrictions={canPend ? restrictions.state : undefined}
          supply={supply}
          workId={workId}
        />
      )}
      {pending && (
        <CreatePendingDialog
          workId={workId}
          source={pending}
          open
          onClose={() => {
            setPending(undefined);
            void restrictions.reload();
          }}
        />
      )}
      {panel === 'late' && (
        <LateDialog
          rows={lateRows}
          onSelect={id => {
            setSelectedId(id);
            setShowTable(false);
            setPanel(undefined);
          }}
          onClose={() => setPanel(undefined)}
        />
      )}
    </section>
  );
}
