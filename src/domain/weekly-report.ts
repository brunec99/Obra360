import type { LocalDate } from './entities';
import { planDurationText } from './lob-agent-summary';
import { milestonePlace, milestoneStatusText, type LobMilestoneLine } from './lob-milestone-report';
import { formatIdp, IDP_CURRENT_LABEL } from './lob-performance';
import { fvsNcTallyText } from './fvs-ncs-week';
import { NO_TAG_LABEL, PENDING_TAG_LABELS, PENDING_TAGS, type PendingTag } from './pending-board';
import {
  CONTRACT_STEP_LABELS,
  filterSupplyRows,
  SUPPLY_SITUATION_LABELS,
  SUPPLY_SITUATIONS,
  SUPPLY_TOGETHER_DAYS,
  summarizeSupply,
  type SupplyPortfolioResponse,
  type SupplyRow,
  type SupplySituation,
} from './supply';
import { formatStockMoney } from './stock';
import { addDays, startOfWeek } from './validation';
import { joinList, PLAN_OK_PERCENT, PLAN_PARTIAL_PERCENT, type WeeklyCell, type WeeklyRow, type WeeklyVerdict } from './weekly-summary';
import type {
  DiaryWeek,
  ReportCard,
  ReportCell,
  ReportRoutineRow,
  ReportSection,
  ReportTone,
  StockEntryWeek,
  StockWeek,
  UsageWeek,
  WeeklyReport,
  WeeklyReportSources,
  WeeklyReportWeek,
} from './weekly-report-types';
import type { LegalizationBlock } from '../modules/dashboard/extras/types';
import type { PortfolioRow, PortfolioShort } from '../modules/dashboard/portfolio/types';
import {
  costCommittedBalanceShort,
  costCpiText,
  costCpiTone,
  costMoneyShort,
  costSignedMoney,
  costVarianceShare,
  costVarianceTone,
} from '../modules/dashboard/cost-control-block';

/** Relatório semanal por e-mail (01/12/2026, modelo aprovado "Relatório semanal do Obra 360", 13 regras): das
 * fontes da semana (`WeeklyReportSources`) para o relatório pronto para desenhar (`WeeklyReport`). Puro e sem IA
 * (regra 9): textos, cores e ordem saem dos números. O contrato está em `weekly-report-types.ts`; quem lê o banco
 * é `infrastructure/email/weekly-report-sources.ts` e quem desenha é `weekly-report-render.ts`.
 *
 * Decisões onde o modelo era omisso:
 * - Lista de obras: as do resumo (obras ativas) mais alguma que só o Dashboard geral traga; "Quem cumpriu a semana"
 *   e o PPC das obras saem só do resumo, a mesma régua do "cumprir".
 * - Físico (Linha de Balanço): com IDP calculado (`lob.status === 'ok'`), real, planejado, data e IDP vêm da
 *   Linha de Balanço, para a célula ficar coerente (IDP = real ÷ planejado); sem isso, do plano de longo prazo,
 *   sem IDP. O desvio é real − planejado com uma casa, e é ele que decide "atrás" no cartão e na frase. Desde
 *   02/12/2026 o detalhe traz também a duração do planejamento contra a linha de base, em meses ("planejamento 25,7
 *   meses (+1,2 mês vs linha de base)"), só quando o físico vem da Linha de Balanço. Desde 12/12/2026 o detalhe e o
 *   ponto de atenção do físico trazem também o IDP sobre o previsto (real ÷ previsto pelo cronograma atual, na mesma
 *   data e no mesmo peso: "IDP 0,89 · IDP sobre o previsto 0,97"). O desvio, a cor e a obra mais atrasada continuam
 *   saindo do planejado da linha de base. Desde 22/12/2026 (regra do usuário: "IDP = % físico real ÷ % físico planejado
 *   da linha de base"), a Linha de Balanço sem linha de base manual não tem IDP: a célula diz "sem linha de base" (ou
 *   mostra o físico do plano de longo prazo, quando a obra tem um medido).
 * - Médio prazo: 1 ou 2 tarefas atrasadas em âmbar, 3 ou mais em vermelho.
 * - Produtividade: parcela medida abaixo de 50% em âmbar.
 * - Graves: o Dashboard geral não tem "Morte + Severa em aberto" (os graves dele são os feitos no período); a
 *   coluna é "Risco de morte em aberto" (`death.open`), com o aberto mais antigo e, desde 09/12/2026, os
 *   finalizados na semana com a média de dias que levaram (o cartão novo do Dashboard geral).
 * - Efetivo médio: sem seta (mais gente não é melhor nem pior) e sem pico (o pico de cada obra cai em dia
 *   diferente; somá-los não seria o pico do total).
 * - Terminalidade e segurança: a seta compara com o em aberto na véspera da semana (`openAtStart`).
 * - Coluna sem dado em nenhuma obra some (regra 3); obra sem dado nas colunas que ficaram vai para "Sem dado de…".
 * - Etiqueta da restrição (01/12/2026, MAT, MO, SST, Método): a célula "Restrições" lista, depois de "de N em aberto",
 *   as etiquetas com card em aberto e os vencidos de cada uma ("de 12 em aberto: MAT 5 (2 vencidas), Método 7"); as
 *   zeradas ficam de fora para caber na célula (nos dashboards as quatro aparecem sempre). O ponto de atenção das
 *   restrições vencidas diz as etiquetas dos vencidos, somando as obras ("6 restrições vencidas (MAT 4, SST 2); …").
 * - Entradas de nota (07/12/2026, regra 15 do modelo da entrada de nota): seção própria "Entradas de nota (3.5)",
 *   logo depois de Controles de obra, só com as obras que registraram entrada na semana (a obra sem entrada não vai
 *   para "Sem dado de…": a entrada de nota é nova e ainda não é usada em todas). Colunas: lançadas (com o valor),
 *   divergentes (com os fornecedores), falhas no lançamento (com as recusadas pelo Sienge) e dias da emissão à
 *   entrada (média e máximo). Com duas obras ou mais, uma nota com o total. Divergência e falha viram o 9º ponto de
 *   atenção (o último, o primeiro a sair quando já há oito). Sem a leitura das entradas, a seção some. Desde
 *   11/12/2026 o detalhe de "Lançadas" diz as lançadas com insumo fora do estoque do Sienge (em âmbar; também entram
 *   no 9º ponto de atenção, para conferir com o Suprimentos) e as excluídas (a nota de compra excluída no Sienge e a
 *   exclusão conferida; não contam como lançadas nem somam valor), e a nota do total também.
 * - Marcos da Linha de Balanço (16/12/2026, regra 20 do modelo da Giovanna): nota curta no fim do Prazo, depois da
 *   legalização, com os marcos cumpridos na semana e os em aberto atrasados de cada obra (`lobMilestonesNote`). Marco
 *   não pesa: o físico e o IDP não mudam por ele.
 * - NCs da FVS (10/12/2026, pendência C2 da etapa 1): o detalhe da célula "Curto prazo" ganha "NCs da FVS: 3
 *   programadas · 2 Sim · 1 Não" quando a obra programou alguma NC na semana (linhas levadas pelo painel "NCs da
 *   FVS"); sem NC programada, nada muda.
 * - Suprimentos (15/12/2026, regra 15 do modelo "Cronograma de suprimentos"; substitui a seção "Compras previstas" da
 *   central de compras de 09/12): seção logo depois das Entradas de nota com as próximas contratações a começar (até
 *   `SUPPLY_REPORT_ROWS`), uma por linha, com a obra, o insumo e a frente na coluna da obra; colunas "começar até"
 *   (com a necessidade e a antecedência), situação (com o prazo da etapa ou os dias até o "começar até"), etapa
 *   registrada (com o responsável e a próxima ação) e "cotar junto". As notas trazem as contratações por situação, o
 *   "cotar junto", o que passou das dez, as sem data por obra e a legenda. É a aba Suprimentos aberta sem filtro:
 *   material e equipamento, sem "serviço iniciado". Atrasadas e as de até 30 dias viram o ponto de atenção 4b.
 * - 2 · Custo (19/12/2026, módulo 2.1 · Controle de custos): seção entre Prazo e Controles de obra com a última foto
 *   semanal de cada obra até o sábado (`PortfolioRow.costControl`, a mesma do Dashboard geral): orçado, realizado até o
 *   corte, comprometido, tendência com o desvio, IDC e a data de corte com o dia da foto e o aviso de medição velha.
 *   Desde 20/12/2026, embaixo do comprometido, o saldo do comprometido (comprometido − realizado até a leitura; "—"
 *   quando dá zero ou menos), com a conta feita pelos números da foto de cada obra.
 *   O resumo vai só a administradores (`loadWeeklyRecipients`), que têm todo módulo, e por isso o Dashboard geral da
 *   semana é lido com `access: 'all'`; se um dia for a quem não é admin, a célula precisa seguir o módulo `custos` de
 *   cada um. Sem obra com foto, a seção some. Valores nominais, sem INCC. */

/** Mais de 10 p.p. atrás do planejado fica vermelho (faixas do Dashboard geral, regra 7). */
export const PHYSICAL_BAD_PP = 10;
/** Parcela medida da produtividade abaixo disto fica âmbar. */
export const MEASURED_WARN_PERCENT = 50;
/** A partir de quantas tarefas atrasadas no médio prazo a célula fica vermelha (abaixo, âmbar). */
export const MEDIUM_BAD_LATE = 3;
/** Obras na tabela de uso do sistema (regra 8). */
export const USAGE_TOP = 5;
/** Pontos de atenção (regra 9). */
export const ATTENTION_MAX = 8;
export const SUBJECT_MAX = 200;
/** Semanas apuradas no "4 sem." do curto prazo. */
const RECENT_WEEKS = 4;

// ─── Formatos ───────────────────────────────────────────────────────────────────────────────────────

const MINUS = '−';
const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
/** "1.234": inteiro com separador de milhar. */
export const formatInt = (value: number) => integer.format(Math.round(value));
const decimalFormats = new Map<number, Intl.NumberFormat>();
/** "9,4" (uma casa), "0,89" (duas casas): sempre com o número fixo de casas. */
export function formatDecimal(value: number, digits = 1): string {
  let format = decimalFormats.get(digits);
  if (!format) {
    format = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    decimalFormats.set(digits, format);
  }
  return format.format(value);
}
const roundTo = (value: number, digits: number) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};
/** "+1,4 p.p.", "−4,8 p.p.", "0,0 p.p.", com o sinal de menos tipográfico. */
export function formatPp(delta: number, digits = 1): string {
  const value = roundTo(delta, digits);
  return `${value > 0 ? '+' : value < 0 ? MINUS : ''}${formatDecimal(Math.abs(value), digits)} p.p.`;
}
const percent1 = (value: number) => `${formatDecimal(roundTo(value, 1), 1)}%`;
const count = (value: number, one: string, many: string) => `${formatInt(value)} ${value === 1 ? one : many}`;
const dayMonth = (date: LocalDate) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
const weekday = (date: LocalDate) => new Date(`${date}T00:00:00Z`).getUTCDay();
const WEEKDAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const WEEKDAY_ON = ['no domingo', 'na segunda', 'na terça', 'na quarta', 'na quinta', 'na sexta', 'no sábado'];
const byName = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });
const sum = <T>(items: readonly T[], value: (item: T) => number) => items.reduce((total, item) => total + value(item), 0);
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const works = (value: number) => (value === 1 ? 'obra' : 'obras');
/** "(Atmos)" com uma obra; "(Blentt 3, Atmos 2)" com mais de uma, da maior para a menor. */
const byWorkList = (items: { name: string; count: number }[]) =>
  items.length === 1 ? `(${items[0].name})` : `(${items.map(item => `${item.name} ${formatInt(item.count)}`).join(', ')})`;
const ranked = (items: { name: string; count: number }[]) =>
  items.filter(item => item.count > 0).sort((a, b) => b.count - a.count || byName(a.name, b.name));
/** Etiquetas do Quadro de Restrições com algum card na conta pedida, na ordem do bloco (MAT, MO, SST, Método e "Sem
 * etiqueta"), como "MAT 5 (2 vencidas), SST 1" (01/12/2026). `withOverdue` põe os vencidos entre parênteses. Bloco
 * antigo, sem `byTag`, devolve vazio. */
const tagList = (
  tags: readonly { label: string; open: number; overdue: number }[] | undefined,
  pick: 'open' | 'overdue',
  withOverdue = false,
) =>
  (tags ?? [])
    .filter(item => item[pick] > 0)
    .map(
      item =>
        `${item.label} ${formatInt(item[pick])}${withOverdue && item.overdue ? ` (${count(item.overdue, 'vencida', 'vencidas')})` : ''}`,
    )
    .join(', ');

// ─── Obras ──────────────────────────────────────────────────────────────────────────────────────────

/** Uma obra com tudo o que as fontes da semana trazem dela. */
interface WorkContext {
  id: string;
  name: string;
  summary?: WeeklyRow;
  row?: PortfolioRow;
  diary?: DiaryWeek;
  stock?: StockWeek;
  /** Entradas de nota da semana (07/12/2026); ausente sem entrada na semana ou sem a leitura. */
  entries?: StockEntryWeek;
}

/** As obras do resumo e, se houver, as que só o Dashboard geral traz, em ordem de nome. */
function worksOf(week: WeeklyReportWeek): WorkContext[] {
  const byId = new Map<string, WorkContext>();
  for (const summary of week.summary.rows) byId.set(summary.work.id, { id: summary.work.id, name: summary.work.name, summary });
  for (const row of week.portfolio.rows) {
    const known = byId.get(row.work.id);
    if (known) known.row = row;
    else byId.set(row.work.id, { id: row.work.id, name: row.work.name, row });
  }
  return [...byId.values()]
    .map(work => {
      const diary: DiaryWeek | undefined = week.diary[work.id];
      const stock: StockWeek | undefined = week.stock[work.id];
      const entries: StockEntryWeek | undefined = week.entries?.[work.id];
      return { ...work, ...(diary ? { diary } : {}), ...(stock ? { stock } : {}), ...(entries ? { entries } : {}) };
    })
    .sort((a, b) => byName(a.name, b.name));
}

// ─── Quem cumpriu a semana (regra 5) ────────────────────────────────────────────────────────────────

const outOfScore = (verdict: WeeklyVerdict) => verdict === 'u' || verdict === 'i';

/** Diário de Obra na semana, com o sentido de `coverageCell`: cumprir é enviar ao Sienge em todos os dias úteis
 * esperados. Obra que nunca teve diário sai "Não usa" e não reprova. */
export function diaryCell(diary: DiaryWeek | undefined): WeeklyCell {
  if (!diary || diary.kind === 'absent') return { verdict: 'u', detail: 'a obra não usa o Diário de Obra' };
  if (diary.kind === 'unavailable') return { verdict: 'i', detail: 'não foi possível ler' };
  const { expected, launched, missing, missingCount } = diary.coverage;
  if (!expected) return { verdict: 'c', detail: 'semana sem dia útil' };
  const sent = `de ${expected} ${expected === 1 ? 'enviado' : 'enviados'}`;
  if (!launched) return { verdict: 'z', detail: `0 ${sent}` };
  if (!missingCount) return { verdict: 'c', detail: `${launched} ${sent}` };
  return { verdict: 'n', detail: `faltou ${joinList(missing.map(day => WEEKDAY_SHORT[weekday(day)]))}` };
}

function routineOf(list: readonly WorkContext[]): { rows: ReportRoutineRow[]; score: { ok: number; of: number } } {
  const rows = list.flatMap(work => {
    if (!work.summary) return [];
    const { planning, headcount, production } = work.summary;
    const diary = diaryCell(work.diary);
    const others = [headcount, production, diary];
    const row: ReportRoutineRow = {
      work: work.name,
      planning: { verdict: planning.verdict, detail: planning.detail },
      headcount: { verdict: headcount.verdict, detail: headcount.detail },
      production: { verdict: production.verdict, detail: production.detail },
      diary,
      all: planning.verdict === 'c' && others.every(cell => cell.verdict === 'c' || outOfScore(cell.verdict)),
    };
    return [{ row, fulfilled: [planning, ...others].filter(cell => cell.verdict === 'c').length }];
  });
  // Quem cumpriu tudo primeiro, depois por itens cumpridos, depois pelo nome (regra 16 do resumo).
  rows.sort((a, b) => Number(b.row.all) - Number(a.row.all) || b.fulfilled - a.fulfilled || byName(a.row.work, b.row.work));
  return { rows: rows.map(item => item.row), score: { ok: rows.filter(item => item.row.all).length, of: rows.length } };
}

// ─── Indicadores por obra ───────────────────────────────────────────────────────────────────────────

/** O PPC da semana: apurado, em aberto (alguma linha sem Status) ou sem programação. */
type WeekPpc = { kind: 'closed'; percent: number } | { kind: 'open' } | { kind: 'none' };
function weekPpcOf(work: WorkContext): WeekPpc | undefined {
  if (work.summary) {
    const { verdict } = work.summary.planning;
    if (work.summary.percent !== undefined) return { kind: 'closed', percent: work.summary.percent };
    return verdict === 'a' ? { kind: 'open' } : { kind: 'none' };
  }
  const current = work.row?.short?.current;
  if (!current) return undefined;
  if (current.percent !== undefined) return { kind: 'closed', percent: Math.round(current.percent) };
  return current.openWeeks > 0 ? { kind: 'open' } : { kind: 'none' };
}

/** O PPC das últimas semanas apuradas da série (até 4, incluindo a do relatório), somando linhas (Σ/Σ). */
function recentPpc(short: PortfolioShort | undefined): { weeks: number; percent: number } | undefined {
  const closed = (short?.series ?? []).filter(bucket => bucket.percent !== undefined && bucket.planned > 0).slice(-RECENT_WEEKS);
  const planned = sum(closed, bucket => bucket.planned);
  if (!planned) return undefined;
  return { weeks: closed.length, percent: Math.round((sum(closed, bucket => bucket.fulfilled) / planned) * 100) };
}

/** Faixas do PPC (regra 7): 80% ou mais normal, 70% a 79% âmbar, abaixo vermelho. */
const ppcTone = (percent: number): ReportTone | undefined =>
  percent >= PLAN_OK_PERCENT ? undefined : percent >= PLAN_PARTIAL_PERCENT ? 'warn' : 'bad';

interface Physical {
  real: number;
  planned: number;
  /** Real − planejado em p.p., com uma casa. */
  delta: number;
  date?: LocalDate;
  idp?: number;
  /** IDP sobre o previsto (12/12/2026): real ÷ previsto pelo cronograma atual; junto do IDP. */
  idpCurrent?: number;
  /** "planejamento 25,7 meses (+1,2 mês vs linha de base)", só quando o físico vem da Linha de Balanço (02/12/2026). */
  duration?: string;
}
/** O físico da obra: da Linha de Balanço quando o IDP foi calculado; senão, do plano de longo prazo. */
function physicalOf(row: PortfolioRow | undefined): Physical | undefined {
  const lob = row?.balance?.lob;
  const delta = (real: number, planned: number) => roundTo(roundTo(real, 1) - roundTo(planned, 1), 1);
  if (lob?.status === 'ok' && lob.real !== undefined && lob.planned !== undefined) {
    const duration = planDurationText({
      ...(lob.planDuration ? { plan: lob.planDuration } : {}),
      ...(lob.baselineDuration ? { baseline: lob.baselineDuration } : {}),
    });
    return {
      real: lob.real,
      planned: lob.planned,
      delta: delta(lob.real, lob.planned),
      ...(lob.measurementDate ? { date: lob.measurementDate } : {}),
      ...(lob.idp !== undefined ? { idp: lob.idp } : {}),
      ...(lob.idp !== undefined && lob.idpCurrent !== undefined ? { idpCurrent: lob.idpCurrent } : {}),
      ...(duration ? { duration } : {}),
    };
  }
  const long = row?.longTerm;
  if (long?.measured !== undefined)
    return {
      real: long.measured,
      planned: long.planned,
      delta: delta(long.measured, long.planned),
      ...(long.lastMeasurement ? { date: long.lastMeasurement } : {}),
    };
  return undefined;
}
/** Por que não há físico, quando a obra tem Linha de Balanço ou plano de longo prazo. */
function physicalGap(row: PortfolioRow | undefined): string | undefined {
  const status = row?.balance?.lob?.status;
  // 22/12/2026 (regra do usuário): sem linha de base manual a Linha de Balanço não tem planejado nem IDP.
  if (status === 'no-baseline') return 'sem linha de base';
  if (status === 'nothing-planned') return 'nada planejado até a medição';
  if (status === 'no-measurement' || row?.longTerm) return 'sem medição';
  return undefined;
}
/** Faixas do Dashboard geral: à frente ou no planejado verde, atrás âmbar, mais de 10 p.p. atrás vermelho. */
const physicalTone = (delta: number): ReportTone => (delta >= 0 ? 'ok' : delta >= -PHYSICAL_BAD_PP ? 'warn' : 'bad');

const coverageGap = (coverage: { expected: number; launched: number; missingCount: number }) =>
  coverage.missingCount > 0 ? `${coverage.launched} de ${coverage.expected} dias lançados` : undefined;

// ─── Métricas da semana (cartões, frase e setas) ────────────────────────────────────────────────────

interface WeekMetrics {
  routine: { ok: number; of: number };
  /** Alguma obra teve linha no curto prazo na semana. */
  shortUsed: boolean;
  ppc?: { percent: number; yes: number; planned: number; works: number };
  physical?: { behind: number; of: number; worst?: { work: WorkContext; physical: Physical } };
  restrictions?: { overdue: number; open: number };
  terminality?: { open: number; openAtStart: number };
  safety?: { open: number; openAtStart: number; over7: number };
  checklist?: { withNonConformity: number; runs: number };
  headcount?: { average: number; works: number };
}

function metricsOf(list: readonly WorkContext[], routine: { score: { ok: number; of: number } }): WeekMetrics {
  const summaries = list.flatMap(work => (work.summary ? [work.summary] : []));
  const closed = summaries.filter(row => row.percent !== undefined);
  const planned = sum(closed, row => row.planned);
  const yes = sum(closed, row => row.yes);

  const measured = list.flatMap(work => {
    const physical = physicalOf(work.row);
    return physical ? [{ work, physical }] : [];
  });
  const behind = measured.filter(item => item.physical.delta < 0);
  const worst = [...behind].sort((a, b) => a.physical.delta - b.physical.delta || byName(a.work.name, b.work.name))[0];

  const rows = list.flatMap(work => (work.row ? [work.row] : []));
  const restrictions = rows.flatMap(row => (row.restrictions ? [row.restrictions] : []));
  const terminality = rows.flatMap(row => (row.terminality ? [row.terminality] : []));
  const safety = rows.flatMap(row => (row.safety ? [row.safety] : []));
  const checklist = rows.flatMap(row => (row.checklist ? [row.checklist] : []));
  const headcount = rows.flatMap(row => (row.headcount && row.headcount.coverage.launched > 0 ? [row.headcount] : []));

  return {
    routine: routine.score,
    shortUsed: summaries.some(row => row.planning.verdict !== 's'),
    ...(planned ? { ppc: { percent: Math.round((yes / planned) * 100), yes, planned, works: closed.length } } : {}),
    ...(measured.length ? { physical: { behind: behind.length, of: measured.length, ...(worst ? { worst } : {}) } } : {}),
    ...(restrictions.length
      ? { restrictions: { overdue: sum(restrictions, item => item.overdue), open: sum(restrictions, item => item.open) } }
      : {}),
    ...(terminality.length
      ? { terminality: { open: sum(terminality, item => item.open), openAtStart: sum(terminality, item => item.openAtStart) } }
      : {}),
    ...(safety.length
      ? {
          safety: {
            open: sum(safety, item => item.open),
            openAtStart: sum(safety, item => item.openAtStart),
            over7: sum(safety, item => item.openOver7),
          },
        }
      : {}),
    ...(checklist.length
      ? {
          checklist: {
            withNonConformity: sum(checklist, item => item.runsWithNonConformity),
            runs: sum(checklist, item => item.runsInPeriod),
          },
        }
      : {}),
    ...(headcount.length ? { headcount: { average: sum(headcount, item => item.dailyAverage), works: headcount.length } } : {}),
  };
}

// ─── Cartões (regras 4 e 6) ─────────────────────────────────────────────────────────────────────────

/** A seta contra a referência: "▲ 1", "▼ 41", "▲ 3 p.p."; sem seta sem referência ou sem mudança. */
function deltaOf(current: number, previous: number | undefined, lowerIsBetter: boolean, unit = ''): ReportCard['delta'] {
  if (previous === undefined) return undefined;
  const diff = Math.round(current) - Math.round(previous);
  if (!diff) return undefined;
  return { text: `${diff > 0 ? '▲' : '▼'} ${formatInt(Math.abs(diff))}${unit}`, good: lowerIsBetter ? diff < 0 : diff > 0 };
}
const card = (label: string, value: string, detail: string, delta?: ReportCard['delta']): ReportCard => ({
  label,
  value,
  detail,
  ...(delta ? { delta } : {}),
});

function cardsOf(now: WeekMetrics, before: WeekMetrics | undefined): ReportCard[] {
  const cards: ReportCard[] = [];
  const { routine } = now;
  if (routine.of)
    cards.push(
      card(
        'Cumpriram tudo',
        `${routine.ok} de ${routine.of}`,
        'planejamento e lançamentos',
        deltaOf(routine.ok, before?.routine.of ? before.routine.ok : undefined, false),
      ),
    );
  if (now.ppc)
    cards.push(
      card(
        'PPC das obras',
        `${now.ppc.percent}%`,
        `${formatInt(now.ppc.yes)} de ${formatInt(now.ppc.planned)} · ${count(now.ppc.works, 'obra', 'obras')}`,
        deltaOf(now.ppc.percent, before?.ppc?.percent, false, ' p.p.'),
      ),
    );
  else if (now.shortUsed) cards.push(card('PPC das obras', '—', 'nenhuma obra apurou'));
  if (now.physical) {
    const { behind, of, worst } = now.physical;
    cards.push(
      card(
        'Físico atrás',
        `${behind} de ${of}`,
        worst ? `pior: ${worst.work.name}, ${formatPp(worst.physical.delta)}` : 'nenhuma obra atrás do planejado',
        deltaOf(behind, before?.physical?.behind, true),
      ),
    );
  }
  if (now.restrictions)
    cards.push(
      card(
        'Restrições vencidas',
        formatInt(now.restrictions.overdue),
        `de ${formatInt(now.restrictions.open)} em aberto`,
        deltaOf(now.restrictions.overdue, before?.restrictions?.overdue, true),
      ),
    );
  if (now.terminality)
    cards.push(
      card(
        'Terminalidade',
        formatInt(now.terminality.open),
        'em aberto no sábado',
        deltaOf(now.terminality.open, now.terminality.openAtStart, true),
      ),
    );
  if (now.safety)
    cards.push(
      card(
        'Segurança',
        formatInt(now.safety.open),
        `em aberto · ${now.safety.over7 ? formatInt(now.safety.over7) : 'nenhum'} há mais de 7 dias`,
        deltaOf(now.safety.open, now.safety.openAtStart, true),
      ),
    );
  if (now.checklist)
    cards.push(
      card(
        'Checklists',
        formatInt(now.checklist.withNonConformity),
        `com não conformidade · ${now.checklist.runs ? `de ${formatInt(now.checklist.runs)}` : 'nenhuma inspeção'}`,
        deltaOf(now.checklist.withNonConformity, before?.checklist?.withNonConformity, true),
      ),
    );
  if (now.headcount)
    cards.push(card('Efetivo médio', formatInt(now.headcount.average), `pessoas por dia · ${count(now.headcount.works, 'obra', 'obras')}`));
  return cards;
}

// ─── Seções (regra 4) ───────────────────────────────────────────────────────────────────────────────

/** Uma célula e se ela traz dado (célula só com "—" e um motivo não conta para a obra ficar na tabela). */
type Filled = { cell: ReportCell; has: boolean };
const empty = (detail?: string, detailTone?: ReportTone): Filled => ({
  cell: { main: '—', ...(detail ? { detail } : {}), ...(detail && detailTone ? { detailTone } : {}) },
  has: false,
});
const filled = (main: string, extra: { detail?: string; tone?: ReportTone; detailTone?: ReportTone } = {}): Filled => ({
  cell: {
    main,
    ...(extra.detail ? { detail: extra.detail } : {}),
    ...(extra.tone ? { tone: extra.tone } : {}),
    ...(extra.detail && extra.detailTone ? { detailTone: extra.detailTone } : {}),
  },
  has: true,
});
interface Column {
  label: string;
  fill: (work: WorkContext) => Filled;
}

/** Monta a tabela: some a coluna sem dado em nenhuma obra (regra 3) e a obra sem dado nas colunas que ficaram
 * vai para a nota "Sem dado de…". Sem nenhuma linha e sem nota, a seção fica fora. */
function sectionOf(
  base: Pick<ReportSection, 'key' | 'title' | 'note'>,
  columns: readonly Column[],
  list: readonly WorkContext[],
  noData: string,
  notes: readonly string[] = [],
): ReportSection | undefined {
  const grid = list.map(work => ({ work, cells: columns.map(column => column.fill(work)) }));
  const kept = columns.map((_, at) => grid.some(line => line.cells[at].has));
  const lines = grid.map(line => ({ work: line.work, cells: line.cells.filter((_, at) => kept[at]) }));
  const rows = lines.filter(line => line.cells.some(cell => cell.has));
  const missing = lines.filter(line => !line.cells.some(cell => cell.has)).map(line => line.work.name);
  if (!rows.length && !notes.length) return undefined;
  return {
    ...base,
    columns: columns.filter((_, at) => kept[at]).map(column => column.label),
    rows: rows.map(line => ({ work: line.work.name, cells: line.cells.map(cell => cell.cell) })),
    footnotes: [...notes, ...(rows.length && missing.length ? [`${noData}: ${missing.join(', ')}.`] : [])],
  };
}

/** "Atmos 7 de 12 marcos, previsão 3 d.u. depois da entrega"; a palavra "marcos" só no primeiro, como no modelo. */
function legalizationNote(list: readonly WorkContext[]): string | undefined {
  let named = false;
  const items = list.flatMap(work => {
    const block: LegalizationBlock | undefined = work.row?.balance?.legalization;
    if (!block) return [];
    let progress: string;
    if (block.milestones.total > 0) {
      progress = `${block.milestones.done} de ${block.milestones.total}${named ? '' : ' marcos'}`;
      named = true;
    } else if (block.tasks.total > 0) progress = `${block.tasks.done} de ${block.tasks.total} tarefas`;
    else return [];
    const days = Math.abs(block.lateDays);
    const forecast =
      !block.deliveryDate || !block.forecast
        ? ''
        : block.lateDays > 0
          ? `, previsão ${days} d.u. depois da entrega`
          : block.lateDays < 0
            ? `, previsão ${days} d.u. antes da entrega`
            : ', no prazo';
    return [`${work.name} ${progress}${forecast}`];
  });
  return items.length ? `Legalização: ${items.join('; ')}.` : undefined;
}

const WEEKLY_MILESTONES = 3;
/** Até três marcos em texto; passando, "e mais N" (o total vem de fora quando a lista já veio cortada). */
const fewMilestones = (lines: readonly LobMilestoneLine[], text: (line: LobMilestoneLine) => string, total = lines.length) =>
  `${lines.slice(0, WEEKLY_MILESTONES).map(text).join('; ')}${total > WEEKLY_MILESTONES ? ` e mais ${total - WEEKLY_MILESTONES}` : ''}`;

/** Marcos da Linha de Balanço (16/12/2026, pedido da Giovanna, regra 20 do modelo "Cenários e mais na Linha de
 * Balanço"): nota curta no Prazo, só com obra que cumpriu marco na semana ou tem marco em aberto atrasado (além do
 * prazo ou com o dia passado), até três de cada por obra: "Marcos da Linha de Balanço: Atmos, cumpridos na semana: Fim
 * da estrutura · Obra inteira (12/12); atrasados: Vistoria de liberação · 3º pavimento (3 d.u. além do prazo)." A obra
 * sem marco, ou com todos em dia, fica de fora: os próximos marcos estão no Dashboard geral. */
function lobMilestonesNote(list: readonly WorkContext[]): string | undefined {
  const items = list.flatMap(work => {
    const summary = work.row?.balance?.lob?.milestones;
    if (!summary) return [];
    const met = summary.metInPeriod ?? [];
    const parts = [
      met.length
        ? `cumpridos na semana: ${fewMilestones(
            met,
            line =>
              `${line.name} · ${milestonePlace(line)} (${[
                line.metDate ? dayMonth(line.metDate) : '',
                line.beyondDeadline ? `${line.beyondDeadline} d.u. além do prazo` : '',
              ]
                .filter(Boolean)
                .join(', ')})`,
          )}`
        : '',
      summary.late
        ? `${summary.late === 1 ? 'atrasado' : 'atrasados'}: ${fewMilestones(
            summary.lateLines,
            line => `${line.name} · ${milestonePlace(line)} (${milestoneStatusText(line)})`,
            summary.late,
          )}`
        : '',
    ].filter(Boolean);
    return parts.length ? [`${work.name}, ${parts.join('; ')}`] : [];
  });
  return items.length ? `Marcos da Linha de Balanço: ${items.join(' · ')}.` : undefined;
}

const shortColumn: Column = {
  label: 'Curto prazo',
  fill: work => {
    const ppc = weekPpcOf(work);
    const recent = recentPpc(work.row?.short);
    const cause = ppc?.kind === 'closed' ? work.row?.short?.causes.find(item => item.total > 0)?.cause : undefined;
    const ncs = work.row?.short?.fvsNcs;
    const detail = [
      recent ? `${recent.weeks} sem.: ${recent.percent}%` : '',
      cause ? `causa: ${cause}` : '',
      ncs?.planned ? `NCs da FVS: ${fvsNcTallyText(ncs)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (ppc?.kind === 'closed') return filled(`${ppc.percent}%`, { detail, tone: ppcTone(ppc.percent) });
    if (ppc?.kind === 'open') return filled('não apurou', { detail });
    if (ppc?.kind === 'none' && recent) return filled('sem programação', { detail });
    return empty();
  },
};
const physicalColumn: Column = {
  label: 'Físico (Linha de Balanço)',
  fill: work => {
    const physical = physicalOf(work.row);
    if (!physical) return empty(physicalGap(work.row));
    const detail = [
      `${percent1(physical.real)} de ${percent1(physical.planned)}`,
      physical.idp !== undefined ? `IDP ${formatIdp(physical.idp)}` : '',
      physical.idpCurrent !== undefined ? `${IDP_CURRENT_LABEL} ${formatIdp(physical.idpCurrent)}` : '',
      physical.date ? `med. ${dayMonth(physical.date)}` : '',
      physical.duration ?? '',
    ]
      .filter(Boolean)
      .join(' · ');
    return filled(formatPp(physical.delta), { detail, tone: physicalTone(physical.delta) });
  },
};
const mediumColumn: Column = {
  label: 'Médio prazo',
  fill: work => {
    const medium = work.row?.medium;
    if (!medium) return empty();
    const variance = medium.finishVariance;
    const detail =
      variance === undefined
        ? undefined
        : variance === 0
          ? 'no prazo da linha de base'
          : `${variance > 0 ? '+' : MINUS}${formatInt(Math.abs(variance))} d.u. contra a linha de base`;
    const tone: ReportTone | undefined = medium.late >= MEDIUM_BAD_LATE ? 'bad' : medium.late > 0 ? 'warn' : undefined;
    return filled(count(medium.late, 'atrasada', 'atrasadas'), { detail, tone });
  },
};
const restrictionsColumn: Column = {
  label: 'Restrições',
  fill: work => {
    const block = work.row?.restrictions;
    if (!block) return empty();
    // Desde 01/12/2026, as etiquetas com card em aberto (as zeradas ficam de fora, para caber na célula).
    const tags = tagList(block.byTag, 'open', true);
    return filled(count(block.overdue, 'vencida', 'vencidas'), {
      detail: `de ${formatInt(block.open)} em aberto${tags ? `: ${tags}` : ''}`,
      tone: block.overdue > 0 ? 'bad' : undefined,
    });
  },
};

const terminalityColumn: Column = {
  label: 'Terminalidade',
  fill: work => {
    const block = work.row?.terminality;
    if (!block) return empty();
    const share = block.percentLabel && block.percentLabel !== '—' ? ` · ${block.percentLabel} do total` : '';
    return filled(`${formatInt(block.open)} em aberto`, { detail: `${count(block.resolved, 'resolvida', 'resolvidas')}${share}` });
  },
};
const headcountColumn: Column = {
  label: 'Histograma',
  fill: work => {
    const block = work.row?.headcount;
    if (!block) return empty();
    if (!block.coverage.launched) return empty(block.coverage.expected ? 'nenhum dia lançado' : undefined, 'bad');
    const gap = coverageGap(block.coverage);
    return filled(`${formatInt(block.dailyAverage)} por dia`, {
      detail: gap ?? `pico ${formatInt(block.peak)} · ${Math.round(block.contractorShare * 100)}% empreiteiro`,
      ...(gap ? { detailTone: 'bad' as const } : {}),
    });
  },
};
const productionColumn: Column = {
  label: 'Produtividade',
  fill: work => {
    const block = work.row?.production;
    if (!block) return empty();
    if (block.measuredShare === undefined) return empty(block.coverage.expected ? 'nenhum dia lançado' : undefined, 'bad');
    const share = Math.round(block.measuredShare * 100);
    const gap = coverageGap(block.coverage);
    const top = block.services[0];
    return filled(`${share}% medido`, {
      detail: gap ?? (top ? `${top.name} ${formatDecimal(roundTo(top.perManDay, 1), 1)} ${top.unit}/homem-dia` : undefined),
      tone: share < MEASURED_WARN_PERCENT ? 'warn' : undefined,
      ...(gap ? { detailTone: 'bad' as const } : {}),
    });
  },
};
const stockColumn: Column = {
  label: 'Estoque',
  fill: work => {
    const stock = work.stock;
    if (!stock || stock.kind === 'absent') return empty();
    if (stock.kind === 'unavailable') return empty('não foi possível ler');
    const below = stock.belowMinimum;
    return filled(count(stock.exits, 'saída', 'saídas'), {
      detail: below === undefined ? undefined : below > 0 ? `${count(below, 'item', 'itens')} abaixo do mínimo` : 'nenhum abaixo do mínimo',
      ...(below ? { detailTone: 'bad' as const } : {}),
    });
  },
};

const safetyOpenColumn: Column = {
  label: 'Segurança em aberto',
  fill: work => {
    const block = work.row?.safety;
    if (!block) return empty();
    return filled(formatInt(block.open), {
      ...(block.openOver7 ? { detail: `${formatInt(block.openOver7)} há mais de 7 dias`, detailTone: 'bad' as const } : {}),
    });
  },
};
const safetyFlowColumn: Column = {
  label: 'Feitos / finalizados',
  fill: work => {
    const block = work.row?.safety;
    return block ? filled(`${formatInt(block.opened)} / ${formatInt(block.resolved)}`) : empty();
  },
};
/** Dias com até uma casa ("3,5", "4"), para a média de dias para resolver o risco de morte. */
const formatDays = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
const deathColumn: Column = {
  label: 'Risco de morte em aberto',
  fill: work => {
    const death = work.row?.safety?.death;
    if (!death) return empty();
    const detail = [
      death.open > 0 && death.oldestOpenDays !== undefined ? `mais antigo há ${count(death.oldestOpenDays, 'dia', 'dias')}` : '',
      death.resolved > 0 && death.averageDaysToResolve !== undefined
        ? `${count(death.resolved, 'finalizado', 'finalizados')} em ${formatDays(death.averageDaysToResolve)} ${death.averageDaysToResolve === 1 ? 'dia' : 'dias'} em média`
        : '',
    ].filter(Boolean);
    return filled(formatInt(death.open), {
      tone: death.open > 0 ? 'bad' : undefined,
      ...(detail.length ? { detail: detail.join(' · ') } : {}),
    });
  },
};
const checklistColumn: Column = {
  label: 'Checklists',
  fill: work => {
    const block = work.row?.checklist;
    if (!block) return empty();
    const parts = [
      block.runsWithNonConformity ? `${formatInt(block.runsWithNonConformity)} com não conformidade` : '',
      block.pending ? `${formatInt(block.pending)} ${block.pending === 1 ? 'pendente' : 'pendentes'} hoje` : '',
    ].filter(Boolean);
    return filled(count(block.runsInPeriod, 'inspeção', 'inspeções'), {
      detail: parts.length ? parts.join(' · ') : 'sem não conformidade',
      ...(parts.length ? { detailTone: 'bad' as const } : {}),
    });
  },
};

// ─── Entradas de nota (3.5), 07/12/2026 ───────────────────────────────────────────────────────────────

/** "STROBEL ELETRO (2), MADEBRAL": os fornecedores com divergência, o número só quando passa de uma nota. */
const supplierList = (rows: readonly { supplier: string; divergent: number }[]) =>
  rows.map(row => `${row.supplier}${row.divergent > 1 ? ` (${formatInt(row.divergent)})` : ''}`).join(', ');
/** "2,5 dias"; "1,0 dia". */
const daysLabel = (value: number) => `${formatDecimal(roundTo(value, 1), 1)} ${value === 1 ? 'dia' : 'dias'}`;

function entryCells(entries: StockEntryWeek): ReportCell[] {
  const cell = (main: string, extra: Omit<ReportCell, 'main'> = {}): ReportCell => filled(main, extra).cell;
  // O valor das lançadas, as lançadas com insumo fora do estoque e as excluídas (as duas desde 11/12/2026).
  const launchedDetail = [
    entries.launched ? formatStockMoney(entries.launchedValue) : '',
    entries.unstocked ? `${formatInt(entries.unstocked)} com insumo fora do estoque` : '',
    entries.excluded ? count(entries.excluded, 'excluída', 'excluídas') : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return [
    cell(formatInt(entries.launched), {
      ...(launchedDetail ? { detail: launchedDetail } : {}),
      ...(entries.unstocked ? { detailTone: 'warn' as const } : {}),
    }),
    cell(formatInt(entries.divergent), {
      ...(entries.divergent ? { tone: 'bad' as const } : {}),
      ...(entries.bySupplier.length ? { detail: supplierList(entries.bySupplier) } : {}),
    }),
    cell(formatInt(entries.failed), {
      ...(entries.failed ? { tone: 'bad' as const } : {}),
      ...(entries.refused ? { detail: `${count(entries.refused, 'recusada', 'recusadas')} pelo Sienge` } : {}),
    }),
    entries.averageDays === null
      ? { main: '—' }
      : cell(
          daysLabel(entries.averageDays),
          entries.maxDays === null ? {} : { detail: `média · máximo ${count(entries.maxDays, 'dia', 'dias')}` },
        ),
  ];
}

/** A seção das entradas de nota: uma linha por obra com entrada na semana e, com duas ou mais, o total. Sem nenhuma
 * obra com entrada (ou sem a leitura), a seção fica fora. */
function entriesSection(list: readonly WorkContext[]): ReportSection | undefined {
  const used = list.flatMap(work => (work.entries ? [{ name: work.name, entries: work.entries }] : []));
  if (!used.length) return undefined;
  const footnotes: string[] = [];
  if (used.length > 1) {
    const total = (pick: (entries: StockEntryWeek) => number) => sum(used, item => pick(item.entries));
    const launched = total(entries => entries.launched);
    const refused = total(entries => entries.refused);
    const excluded = total(entries => entries.excluded);
    const unstocked = total(entries => entries.unstocked);
    const launchedNote = [
      launched ? formatStockMoney(total(entries => entries.launchedValue)) : '',
      unstocked ? `${formatInt(unstocked)} com insumo fora do estoque` : '',
    ].filter(Boolean);
    footnotes.push(
      `Total: ${count(launched, 'nota lançada', 'notas lançadas')}${launchedNote.length ? ` (${launchedNote.join('; ')})` : ''}, ${count(
        total(entries => entries.divergent),
        'divergente',
        'divergentes',
      )}, ${count(
        total(entries => entries.failed),
        'falha',
        'falhas',
      )} no lançamento${refused ? `, ${count(refused, 'recusada', 'recusadas')} pelo Sienge` : ''}${excluded ? `, ${count(excluded, 'excluída', 'excluídas')}` : ''}.`,
    );
  }
  return {
    key: 'entradas',
    title: 'Entradas de nota (3.5)',
    note: 'notas registradas na semana',
    columns: ['Lançadas', 'Divergentes', 'Falhas', 'Emissão → entrada'],
    rows: used.map(item => ({ work: item.name, cells: entryCells(item.entries) })),
    footnotes,
  };
}

/** Os fornecedores com divergência somando as obras, do que mais diverge para o que menos. */
function suppliersOf(list: readonly WorkContext[]): { supplier: string; divergent: number }[] {
  const totals = new Map<string, number>();
  for (const work of list)
    for (const row of work.entries?.bySupplier ?? []) totals.set(row.supplier, (totals.get(row.supplier) ?? 0) + row.divergent);
  return [...totals]
    .map(([supplier, divergent]) => ({ supplier, divergent }))
    .filter(row => row.divergent > 0)
    .sort((a, b) => b.divergent - a.divergent || byName(a.supplier, b.supplier));
}

/** "14 h"; abaixo de uma hora, em minutos. */
function hoursLabel(seconds: number): { text: string; value: number } {
  if (seconds < 3600) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    return { text: `${minutes} min`, value: minutes / 60 };
  }
  const hours = Math.round(seconds / 3600);
  return { text: `${formatInt(hours)} h`, value: hours };
}
const usd = (value: number) => `US$ ${Number.isInteger(value) ? formatInt(value) : formatDecimal(value, 2)}`;

function usageSection(usage: UsageWeek, names: ReadonlyMap<string, string>): ReportSection | undefined {
  const used = usage.byWork
    .flatMap(item => {
      const name = names.get(item.workId);
      return name && item.seconds > 0 ? [{ ...item, name }] : [];
    })
    .sort((a, b) => b.seconds - a.seconds || byName(a.name, b.name));
  const top = used.slice(0, USAGE_TOP);
  const rest = used.slice(USAGE_TOP);
  const footnotes: string[] = [];
  if (rest.length) {
    const floor = hoursLabel(top[top.length - 1].seconds);
    const tie = rest.some(item => hoursLabel(item.seconds).text === floor.text);
    footnotes.push(`E mais ${count(rest.length, 'obra', 'obras')} com ${tie ? 'até' : 'menos de'} ${floor.text}.`);
  }
  if (usage.agent) {
    const { conversations, costUsd, monthlyBudgetUsd } = usage.agent;
    footnotes.push(
      `Claudia: ${count(conversations, 'pergunta', 'perguntas')}, ${usd(roundTo(costUsd, 2))} na semana (teto de ${usd(monthlyBudgetUsd)} por mês).`,
    );
  }
  if (!top.length && !footnotes.length) return undefined;
  return {
    key: 'uso',
    title: 'Uso do sistema',
    note: 'pessoas e horas na semana',
    columns: ['Pessoas', 'Horas', 'Mais usado'],
    rows: top.map(item => ({
      work: item.name,
      cells: [
        { main: formatInt(item.people) },
        { main: hoursLabel(item.seconds).text },
        { main: item.topScreens.length ? item.topScreens.join(', ') : '—' },
      ],
    })),
    footnotes,
  };
}

// ─── Suprimentos (cronograma de suprimentos, 15/12/2026, regra 15) ──────────────────────────────────

/** Quantas contratações a seção lista, das próximas a começar. */
export const SUPPLY_REPORT_ROWS = 10;

/** As contratações da seção Suprimentos: as mesmas da aba Suprimentos do Dashboard geral aberta sem filtro (material e
 * equipamento, sem "serviço iniciado"; `filterSupplyRows`), contadas por `summarizeSupply`, com as obras do cronograma
 * (pelo menos um serviço ligado ao macrofluxo padrão). Retrato de hoje: a conta lê a Linha de Balanço na hora, não há
 * semana. Sem a leitura ou sem a migração (`available: false`), `undefined`. Puro. */
export function supplyOverview(supply: SupplyPortfolioResponse | undefined) {
  if (!supply?.available) return undefined;
  const rows = filterSupplyRows(supply.rows);
  const summary = summarizeSupply(rows, Number.POSITIVE_INFINITY);
  const names = new Map(supply.works.map(work => [work.workId, work.name]));
  /** Por obra, em ordem de nome, as contratações de uma situação. */
  const byWork = (situation: SupplySituation) =>
    ranked(
      [...new Set(rows.map(row => row.workId))].map(workId => ({
        name: names.get(workId) ?? workId,
        count: rows.filter(row => row.workId === workId && row.situation === situation).length,
      })),
    );
  return { rows, summary, byWork, worksInSchedule: supply.works.filter(work => work.status.inSchedule).length };
}

const SUPPLY_TONE: Partial<Record<SupplySituation, ReportTone>> = { atrasada: 'bad', urgente: 'warn', contratada: 'ok' };
/** A situação no meio da frase, no singular e no plural ("2 atrasadas, 1 a começar em até 30 dias"). */
const SUPPLY_SITUATION_TEXT: Record<SupplySituation, [string, string]> = {
  atrasada: ['atrasada', 'atrasadas'],
  urgente: ['a começar em até 30 dias', 'a começar em até 30 dias'],
  proximos_90: ['nos próximos 90 dias', 'nos próximos 90 dias'],
  programada: ['programada', 'programadas'],
  andamento: ['em andamento', 'em andamento'],
  contratada: ['contratada', 'contratadas'],
  iniciado: ['com o serviço iniciado', 'com o serviço iniciado'],
  sem_data: ['sem data', 'sem data'],
};
const supplyDate = (date: LocalDate | undefined) => (date ? `${dayMonth(date)}/${date.slice(0, 4)}` : '—');
/** "TAU · Aço CA-50 (Estrutura)": a obra, o insumo e a frente, na coluna da obra. */
const supplyLabel = (row: SupplyRow) => `${row.workCode || row.workName} · ${row.itemName}${row.front ? ` (${row.front})` : ''}`;
/** "há 3 dias", "hoje", "em 12 dias": de hoje ao "começar até". */
const supplyWhen = (days: number | undefined) =>
  days === undefined ? '' : days < 0 ? `há ${count(-days, 'dia', 'dias')}` : days === 0 ? 'hoje' : `em ${count(days, 'dia', 'dias')}`;

/** A seção "Suprimentos": as próximas contratações a começar (até `SUPPLY_REPORT_ROWS`, das atrasadas e das de até
 * 30 dias para as programadas), com "começar até", situação, etapa registrada e "cotar junto"; e, nas notas, as
 * contratações por situação, o "cotar junto", o que ficou de fora e a legenda. Sem contratação nenhuma (ou sem a
 * leitura), a seção fica fora. */
function supplySection(supply: SupplyPortfolioResponse | undefined): ReportSection | undefined {
  const overview = supplyOverview(supply);
  if (!overview || !overview.summary.total) return undefined;
  const { summary } = overview;
  const shown = summary.next.slice(0, SUPPLY_REPORT_ROWS);
  const situations = SUPPLY_SITUATIONS.filter(situation => summary.bySituation[situation] > 0).map(situation =>
    count(summary.bySituation[situation], ...SUPPLY_SITUATION_TEXT[situation]),
  );
  const footnotes = [
    `Total: ${count(summary.total, 'contratação', 'contratações')} de material e equipamento em ${count(
      overview.worksInSchedule,
      'obra',
      'obras',
    )} do cronograma: ${joinList(situations)}.`,
  ];
  if (summary.together)
    footnotes.push(
      `Cotar junto: ${count(summary.together, 'contratação tem', 'contratações têm')} o mesmo insumo em outra obra com "começar até" a até ${SUPPLY_TOGETHER_DAYS} dias.`,
    );
  if (summary.next.length > shown.length)
    footnotes.push(
      `E mais ${count(summary.next.length - shown.length, 'contratação a fazer', 'contratações a fazer')} na aba Suprimentos do Dashboard geral.`,
    );
  const undated = overview.byWork('sem_data');
  if (undated.length)
    footnotes.push(
      `Sem data: ${count(summary.bySituation.sem_data, 'contratação', 'contratações')} ${byWorkList(undated)}, por falta de atividade do macrofluxo padrão na Linha de Balanço.`,
    );
  footnotes.push(
    '"Começar até" = necessidade em obra (início do primeiro bloco na Linha de Balanço) menos a antecedência (fluxo interno + fornecedor), em dias úteis do calendário da obra. Serviço já iniciado e mão de obra ficam fora.',
  );
  return {
    key: 'suprimentos',
    title: 'Suprimentos',
    note: 'próximas contratações, retrato de hoje',
    columns: ['Começar até', 'Situação', 'Etapa', 'Cotar junto'],
    rows: shown.map(row => {
      const tone = SUPPLY_TONE[row.situation];
      const who = [row.contract?.responsible, row.contract?.nextAction].filter(Boolean).join(' · ');
      return {
        work: supplyLabel(row),
        cells: [
          {
            main: supplyDate(row.start),
            detail: `necessidade ${supplyDate(row.need)}${row.leadDays !== undefined ? ` · ${formatInt(row.leadDays)} d.u.` : ''}`,
          },
          {
            main: SUPPLY_SITUATION_LABELS[row.situation],
            ...(tone ? { tone } : {}),
            ...(row.stepDue
              ? { detail: `etapa até ${supplyDate(row.stepDue)}` }
              : supplyWhen(row.daysToStart)
                ? { detail: supplyWhen(row.daysToStart) }
                : {}),
          },
          { main: CONTRACT_STEP_LABELS[row.step], ...(who ? { detail: who } : {}) },
          { main: row.together.length ? row.together.map(other => other.workCode || other.workName).join(', ') : '—' },
        ],
      };
    }),
    footnotes,
  };
}

// ─── 2 · Custo (19/12/2026) ─────────────────────────────────────────────────────────────────────────

const COST_TONE: Record<'good' | 'warn' | 'bad' | 'neutral', ReportTone | undefined> = {
  good: 'ok',
  warn: 'warn',
  bad: 'bad',
  neutral: undefined,
};
const costOf = (work: WorkContext) => work.row?.costControl;
const costBudgetColumn: Column = {
  label: 'Orçado',
  fill: work => {
    const block = costOf(work);
    return block ? filled(costMoneyShort(block.totals.budget)) : empty();
  },
};
const costActualColumn: Column = {
  label: 'Realizado',
  fill: work => {
    const block = costOf(work);
    if (!block) return empty();
    const t = block.totals;
    return block.cutDate
      ? filled(costMoneyShort(t.actualAtCut), { detail: `até o corte · ${costMoneyShort(t.actual)} até a leitura` })
      : filled(costMoneyShort(t.actual), { detail: 'sem medição fechada' });
  },
};
const costCommittedColumn: Column = {
  label: 'Comprometido',
  fill: work => {
    const block = costOf(work);
    return block
      ? filled(costMoneyShort(block.totals.committed), { detail: `saldo do comprometido ${costCommittedBalanceShort(block.totals)}` })
      : empty();
  },
};
const costForecastColumn: Column = {
  label: 'Tendência',
  fill: work => {
    const block = costOf(work);
    if (!block) return empty();
    const t = block.totals;
    const share = costVarianceShare(t.variance, t.budget);
    const tone = COST_TONE[costVarianceTone(t.variance)];
    return filled(costMoneyShort(t.forecast), {
      detail: `desvio ${costSignedMoney(t.variance)}${share ? ` (${share})` : ''}`,
      ...(tone ? { detailTone: tone } : {}),
    });
  },
};
const costCpiColumn: Column = {
  label: 'IDC',
  fill: work => {
    const block = costOf(work);
    if (!block) return empty();
    const tone = COST_TONE[costCpiTone(block.totals.cpi)];
    return filled(costCpiText(block.totals.cpi), { ...(tone ? { tone } : {}) });
  },
};
const costCutColumn: Column = {
  label: 'Corte',
  fill: work => {
    const block = costOf(work);
    if (!block) return empty();
    const photo = `foto ${dayMonth(block.takenOn)}`;
    const stale = block.measurementStale && block.measurementAgeDays !== null;
    return filled(block.cutDate ? dayMonth(block.cutDate) : 'sem corte', {
      detail: stale ? `medição com ${block.measurementAgeDays} dias · ${photo}` : photo,
      ...(stale ? { detailTone: 'warn' as const } : {}),
    });
  },
};
const COST_NOTE =
  'Do Sienge (orçamento atual e parcelas do contas a pagar apropriadas), ligado aos pacotes da Linha de Balanço; realizado até a data de corte (a última medição fechada); saldo do comprometido = comprometido − realizado até a leitura, "—" quando dá zero ou menos; desvio = tendência − orçado, positivo é estouro. Valores nominais, sem INCC.';

function costSection(list: readonly WorkContext[]): ReportSection | undefined {
  if (!list.some(work => costOf(work))) return undefined;
  return sectionOf(
    { key: 'custo', title: '2 · Custo', note: 'controle de custos (2.1), última foto até o sábado' },
    [costBudgetColumn, costActualColumn, costCommittedColumn, costForecastColumn, costCpiColumn, costCutColumn],
    list,
    'Sem controle de custos',
    [COST_NOTE],
  );
}

function sectionsOf(
  list: readonly WorkContext[],
  usage: UsageWeek | undefined,
  supply: SupplyPortfolioResponse | undefined,
): ReportSection[] {
  const legalization = legalizationNote(list);
  const milestones = lobMilestonesNote(list);
  const sections = [
    sectionOf(
      { key: 'prazo', title: '1 · Prazo', note: 'fluxo na semana, retrato no sábado' },
      [shortColumn, physicalColumn, mediumColumn, restrictionsColumn],
      list,
      'Sem dado de prazo',
      [legalization, milestones].filter((note): note is string => !!note),
    ),
    costSection(list),
    sectionOf(
      { key: 'controles', title: '3 · Controles de obra' },
      [terminalityColumn, headcountColumn, productionColumn, stockColumn],
      list,
      'Sem dado de controles',
    ),
    entriesSection(list),
    supplySection(supply),
    sectionOf(
      { key: 'sst', title: '4 · SST' },
      [safetyOpenColumn, safetyFlowColumn, deathColumn, checklistColumn],
      list,
      'Sem apontamento nem checklist',
    ),
    usage ? usageSection(usage, new Map(list.map(work => [work.id, work.name]))) : undefined,
  ];
  return sections.filter((section): section is ReportSection => !!section);
}

// ─── Pontos de atenção (regra 9) ────────────────────────────────────────────────────────────────────

/** Os cards do Quadro de Restrições por etiqueta somando as obras da semana (01/12/2026), na ordem do bloco: MAT, MO,
 * SST, Método e "Sem etiqueta". */
function restrictionTagsOf(list: readonly WorkContext[]): { label: string; open: number; overdue: number }[] {
  const totals = new Map<PendingTag | null, { label: string; open: number; overdue: number }>([
    ...PENDING_TAGS.map(tag => [tag, { label: PENDING_TAG_LABELS[tag], open: 0, overdue: 0 }] as const),
    [null, { label: NO_TAG_LABEL, open: 0, overdue: 0 }],
  ]);
  for (const work of list)
    for (const item of work.row?.restrictions?.byTag ?? []) {
      const total = totals.get(item.tag);
      if (!total) continue;
      total.open += item.open;
      total.overdue += item.overdue;
    }
  return [...totals.values()];
}

function attentionOf(list: readonly WorkContext[], sources: WeeklyReportSources, now: WeekMetrics): string[] {
  const out: string[] = [];
  const { summary } = sources.current;

  // 1. O pior PPC apurado abaixo de 80%, com a causa principal (o texto do resumo).
  const worstPpc = summary.rows
    .filter(row => row.percent !== undefined && row.percent < PLAN_OK_PERCENT)
    .sort((a, b) => a.percent! - b.percent! || b.planned - a.planned)[0];
  if (worstPpc)
    out.push(
      summary.attention.find(item => item.startsWith(`${worstPpc.work.name}: PPC de `)) ??
        `${worstPpc.work.name}: PPC de ${worstPpc.percent}%, o menor da semana.`,
    );

  // 2. Obras sem apuração e sem programação.
  const open = list.filter(work => work.summary?.planning.verdict === 'a');
  const none = list.filter(work => work.summary?.planning.verdict === 's').map(work => work.name);
  if (open.length || none.length) {
    const pending = sum(open, work => work.row?.short?.current.pending ?? 0);
    const parts = [
      open.length
        ? `${joinList(open.map(work => work.name))} ${open.length === 1 ? 'não apurou' : 'não apuraram'} a semana${
            pending ? `: ${count(pending, 'linha sem Status', 'linhas sem Status')}` : ''
          }`
        : '',
      none.length ? `${open.length ? 'sem' : 'Sem'} programação no curto prazo: ${joinList(none)}` : '',
    ].filter(Boolean);
    out.push(`${parts.join('; ')}.`);
  }

  // 3. O físico mais atrasado, com as tarefas atrasadas do médio prazo da mesma obra.
  const worst = now.physical?.worst;
  if (worst) {
    const late = worst.work.row?.medium?.late ?? 0;
    out.push(
      `${worst.work.name}: ${formatDecimal(Math.abs(worst.physical.delta), 1)} p.p. atrás no físico${
        worst.physical.idp !== undefined
          ? ` (IDP ${formatIdp(worst.physical.idp)}${
              worst.physical.idpCurrent !== undefined ? `; ${IDP_CURRENT_LABEL} ${formatIdp(worst.physical.idpCurrent)}` : ''
            })`
          : ''
      }${late ? ` e ${count(late, 'tarefa atrasada', 'tarefas atrasadas')} no médio prazo` : ''}.`,
    );
  }

  // 4. Restrições vencidas (com as etiquetas, desde 01/12/2026) e a obra com mais.
  const overdue = ranked(list.map(work => ({ name: work.name, count: work.row?.restrictions?.overdue ?? 0 })));
  if (overdue.length) {
    const total = sum(overdue, item => item.count);
    const tags = tagList(restrictionTagsOf(list), 'overdue');
    const label = `${count(total, 'restrição vencida', 'restrições vencidas')}${tags ? ` (${tags})` : ''}`;
    out.push(
      overdue.length === 1
        ? `${label}, ${total === 1 ? 'da' : 'todas da'} obra ${overdue[0].name}.`
        : `${label}; ${overdue[0].name} tem ${formatInt(overdue[0].count)}.`,
    );
  }

  // 4b. Suprimentos (cronograma de suprimentos, 15/12/2026): contratações atrasadas e as de até 30 dias, somando as obras.
  const supply = supplyOverview(sources.supply);
  if (supply) {
    const late = supply.byWork('atrasada');
    const urgent = supply.byWork('urgente');
    const parts = [
      late.length
        ? `${count(supply.summary.bySituation.atrasada, 'contratação atrasada', 'contratações atrasadas')} ${byWorkList(late)}`
        : '',
      urgent.length ? `${formatInt(supply.summary.bySituation.urgente)} a começar em até 30 dias ${byWorkList(urgent)}` : '',
    ].filter(Boolean);
    if (parts.length) out.push(`Suprimentos: ${parts.join('; ')}.`);
  }

  // 5. Segurança aberta há mais de 7 dias e risco de morte em aberto.
  const over7 = ranked(list.map(work => ({ name: work.name, count: work.row?.safety?.openOver7 ?? 0 })));
  const death = ranked(list.map(work => ({ name: work.name, count: work.row?.safety?.death.open ?? 0 })));
  if (over7.length || death.length) {
    const over7Total = sum(over7, item => item.count);
    const deathTotal = sum(death, item => item.count);
    const parts = [
      over7.length
        ? `${count(over7Total, 'apontamento de segurança aberto', 'apontamentos de segurança abertos')} há mais de 7 dias ${byWorkList(over7)}`
        : '',
      death.length
        ? over7.length
          ? `${formatInt(deathTotal)} com risco de morte em aberto ${byWorkList(death)}`
          : `${count(deathTotal, 'apontamento de segurança', 'apontamentos de segurança')} com risco de morte em aberto ${byWorkList(death)}`
        : '',
    ].filter(Boolean);
    out.push(`${parts.join('; ')}.`);
  }

  // 6. Checklists com não conformidade.
  const nonConformity = ranked(list.map(work => ({ name: work.name, count: work.row?.checklist?.runsWithNonConformity ?? 0 })));
  if (nonConformity.length) {
    const total = sum(nonConformity, item => item.count);
    const names = nonConformity.map(item => item.name).sort(byName);
    out.push(`${count(total, 'checklist com não conformidade', 'checklists com não conformidade')}: ${joinList(names)}.`);
  }

  // 7. Diário de obra que faltou.
  // Quem não enviou em nenhum dia vai junto numa frase; quem enviou em parte, uma por obra.
  const noDiary: string[] = [];
  const partial = list.flatMap(work => {
    if (work.diary?.kind !== 'ready') return [];
    const { expected, launched, missing, missingCount } = work.diary.coverage;
    if (!expected || !missingCount) return [];
    if (!launched) {
      noDiary.push(work.name);
      return [];
    }
    const when = missingCount <= 2 ? joinList(missing.map(day => WEEKDAY_ON[weekday(day)])) : `em ${missingCount} de ${expected} dias`;
    return [`${work.name} não enviou ${when}`];
  });
  const diaries = [...(noDiary.length ? [`nenhum diário enviado ao Sienge na semana em ${joinList(noDiary)}`] : []), ...partial];
  if (diaries.length) out.push(`Diário de obra: ${diaries.join('; ')}.`);

  // 8. Estoque abaixo do mínimo.
  const below = ranked(list.map(work => ({ name: work.name, count: (work.stock?.kind === 'ready' && work.stock.belowMinimum) || 0 })));
  if (below.length) {
    const total = sum(below, item => item.count);
    if (below.length === 1) {
      const stock = list.find(work => work.name === below[0].name)?.stock;
      const items = stock?.kind === 'ready' ? (stock.belowMinimumItems ?? []) : [];
      const shown = items.slice(0, 3);
      const names = shown.length ? ` (${joinList(shown)}${items.length > shown.length ? ' e outros' : ''})` : '';
      out.push(`Estoque: ${count(total, 'item', 'itens')} da obra ${below[0].name} abaixo do mínimo${names}.`);
    } else out.push(`Estoque abaixo do mínimo: ${count(total, 'item', 'itens')} ${byWorkList(below)}.`);
  }

  // 9. Entradas de nota divergentes (com os fornecedores), falhas no lançamento (07/12/2026) e lançadas com insumo fora
  // do estoque do Sienge (11/12/2026).
  const divergent = ranked(list.map(work => ({ name: work.name, count: work.entries?.divergent ?? 0 })));
  const failed = ranked(list.map(work => ({ name: work.name, count: work.entries?.failed ?? 0 })));
  const unstocked = ranked(list.map(work => ({ name: work.name, count: work.entries?.unstocked ?? 0 })));
  if (divergent.length || failed.length || unstocked.length) {
    const suppliers = suppliersOf(list);
    const shown = suppliers.slice(0, 3);
    const parts = [
      divergent.length
        ? `${count(
            sum(divergent, item => item.count),
            'nota divergente',
            'notas divergentes',
          )} ${byWorkList(divergent)}${shown.length ? `, de ${supplierList(shown)}${suppliers.length > shown.length ? ' e outros' : ''}` : ''}`
        : '',
      failed.length
        ? `${count(
            sum(failed, item => item.count),
            'falha no lançamento',
            'falhas no lançamento',
          )} ${byWorkList(failed)}, a conferir no Sienge`
        : '',
      unstocked.length
        ? `${count(
            sum(unstocked, item => item.count),
            'nota lançada',
            'notas lançadas',
          )} com insumo fora do estoque do Sienge ${byWorkList(unstocked)}, a conferir com o Suprimentos`
        : '',
    ].filter(Boolean);
    out.push(`Entradas de nota: ${parts.join('; ')}.`);
  }

  return out.slice(0, ATTENTION_MAX);
}

// ─── Frase e assunto ────────────────────────────────────────────────────────────────────────────────

function sentenceOf(range: string, list: readonly WorkContext[], now: WeekMetrics, before: WeekMetrics | undefined): string {
  const { ok, of } = now.routine;
  const parts: string[] = [];
  parts.push(
    of
      ? `Na semana de ${range}, ${ok} de ${of} ${works(of)} ${ok === 1 ? 'cumpriu' : 'cumpriram'} tudo.`
      : `Na semana de ${range}, nenhuma obra ativa.`,
  );
  if (now.ppc) {
    const previous = before?.ppc?.percent;
    const versus =
      previous === undefined
        ? ''
        : previous === now.ppc.percent
          ? ', igual ao da semana anterior'
          : `, ${now.ppc.percent > previous ? 'acima' : 'abaixo'} dos ${previous}% da semana anterior`;
    const whose = now.ppc.works === 1 ? 'da única obra apurada' : `das ${now.ppc.works} obras apuradas`;
    parts.push(`O PPC ${whose} foi de ${now.ppc.percent}%${versus}.`);
  }
  const open = list.filter(work => work.summary?.planning.verdict === 'a').map(work => work.name);
  if (open.length) parts.push(`${joinList(open)} ${open.length === 1 ? 'não apurou' : 'não apuraram'} a semana.`);

  const physical = now.physical
    ? now.physical.behind
      ? `o físico está atrás do planejado em ${now.physical.behind} de ${now.physical.of} ${works(now.physical.of)}`
      : now.physical.of === 1
        ? 'o físico está no planejado ou à frente na única obra medida'
        : `o físico está no planejado ou à frente nas ${now.physical.of} obras medidas`
    : '';
  // Os mesmos números dos cartões: restrições vencidas (valor) e segurança há mais de 7 dias (detalhe).
  type Tally = { n: number; some: string; zero: string; noun: string };
  const counts: Tally[] = [];
  if (now.restrictions)
    counts.push({
      n: now.restrictions.overdue,
      some: count(now.restrictions.overdue, 'restrição vencida', 'restrições vencidas'),
      zero: 'nenhuma restrição vencida',
      noun: 'restrição vencida',
    });
  if (now.safety)
    counts.push({
      n: now.safety.over7,
      some: `${count(now.safety.over7, 'apontamento de segurança aberto', 'apontamentos de segurança abertos')} há mais de 7 dias`,
      zero: 'nenhum apontamento de segurança aberto há mais de 7 dias',
      noun: 'apontamento de segurança aberto há mais de 7 dias',
    });
  const positive = counts.filter(item => item.n > 0);
  const tally = positive.length
    ? `há ${joinList(counts.map(item => (item.n > 0 ? item.some : item.zero)))}`
    : counts.length
      ? `não há ${counts.map(item => item.noun).join(' nem ')}`
      : '';
  if (physical && tally) parts.push(`${capitalize(physical)}, e ${tally}.`);
  else if (physical || tally) parts.push(`${capitalize(physical || tally)}.`);
  return parts.join(' ');
}

function subjectOf(range: string, now: WeekMetrics): string {
  const { ok, of } = now.routine;
  const ppc = now.ppc ? ` · PPC ${now.ppc.percent}%` : '';
  return clip(`Relatório da semana ${range}: ${ok} de ${of} ${works(of)} ${ok === 1 ? 'cumpriu' : 'cumpriram'} tudo${ppc}`, SUBJECT_MAX);
}

// ─── Relatório ──────────────────────────────────────────────────────────────────────────────────────

/** O relatório da semana, pronto para desenhar. Puro: as fontes vêm de `weekly-report-sources.ts`. */
export function buildWeeklyReport(sources: WeeklyReportSources): WeeklyReport {
  const week = startOfWeek(sources.week);
  const friday = addDays(week, 4);
  const saturday = addDays(week, 5);
  const range = `${dayMonth(week)} a ${dayMonth(friday)}`;

  const list = worksOf(sources.current);
  const routine = routineOf(list);
  const now = metricsOf(list, routine);
  let before: WeekMetrics | undefined;
  if (sources.previous) {
    const previousList = worksOf(sources.previous);
    before = metricsOf(previousList, routineOf(previousList));
  }

  return {
    week,
    friday,
    saturday,
    subject: subjectOf(range, now),
    sentence: sentenceOf(range, list, now, before),
    cards: cardsOf(now, before),
    routine,
    sections: sectionsOf(list, sources.usage, sources.supply),
    attention: attentionOf(list, sources, now),
  };
}

/** Endereço da página do PDF do Dashboard geral na escala semanal, na semana do relatório (regra 10, segundo
 * botão); `undefined` sem endereço público https. Os parâmetros são os de `parsePortfolioParams`. */
export function weeklyPdfLink(origin: string | undefined, week: LocalDate): string | undefined {
  const text = origin?.trim();
  if (!text) return undefined;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:') return undefined;
    return `${url.origin}/imprimir/dashboard-geral?escala=semana&periodo=${week}`;
  } catch {
    return undefined;
  }
}
