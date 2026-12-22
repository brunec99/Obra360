import type { LobDurations } from '@/domain/lob-agent-summary';
import { formatIdp, IDP_CURRENT_LABEL, idpTone, IDP_TONE_LABEL } from '@/domain/lob-performance';
import { dayMonth, isWeekly, pct, plural, type DashboardReference, type PanelSummary, type Tone } from '../model';
import type { PortfolioSafety } from '../portfolio/types';
import type {
  DailyBlock,
  DailyResponsiblesBlock,
  HeadcountBlock,
  LegalizationBlock,
  LobBlock,
  RestrictionsBlock,
  WorkdayCoverage,
} from './types';

/** Quadros novos da aba 0 (12/11/2026, modelo "Dashboards completos e resumo semanal"): os textos e as faixas
 * que a tela, o PDF e o resumo do topo compartilham, e os três cartões que entram no resumo (regra 9): "Efetivo
 * médio" (3.2), "Cards vencidos" (1.4) e "Segurança em aberto" (4.1). Só o efetivo ganha oração na frase.
 * Tudo puro, sem React.
 *
 * 01/12/2026 (premissa do usuário: todo dado que existe aparece): o Diário de Obra (3.4) entra sem cartão nem
 * oração (o topo continua com no máximo nove cartões), e as listas inteiras do histograma, da produtividade e do
 * diário ganham no PDF as folhas "Listas completas", montadas por `flowColumns`. */

/** O quadro "Linha de Balanço e legalização" está pronto quando um dos dois tem dado. */
export interface BalancePanelData {
  lob?: LobBlock;
  legalization?: LegalizationBlock;
}

/** "no mês", "na semana", "no período" a partir de "do mês" (`period.of`). */
export const periodIn = (ref: Pick<DashboardReference, 'period'>) => ref.period.of.replace(/^d/, 'n');

/** Um número com até uma casa decimal, no padrão brasileiro ("8,4", "12"). */
export const oneDecimal = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
/** Efetivo médio: inteiro a partir de 10 pessoas, uma casa abaixo disso. */
export const crewLabel = (value: number) => (value >= 10 ? String(Math.round(value)) : oneDecimal(value));
/** Parcela 0–1 como "71%". */
export const shareLabel = (share: number) => pct(share * 100);

/** Chuva acumulada do diário: "12,5 mm". */
export const rainLabel = (mm: number) => `${oneDecimal(mm)} mm`;
/** Diários que entram no clima (os que têm turno); os demais não entram na barra. */
export const weatherTotal = (data: Pick<DailyBlock, 'weather'>) => Object.values(data.weather).reduce((sum, value) => sum + value, 0);

// ─── Dias lançados (histograma, produtividade e Diário de Obra) ─────────────────────────────────────
/** Faixas do modelo aprovado: 90% ou mais dos dias úteis em verde, de 70% a 89% em âmbar, abaixo em vermelho.
 * Sem dia útil esperado (período que ainda não teve dia útil encerrado), neutro. */
export function coverageTone(coverage: WorkdayCoverage): Tone {
  if (coverage.expected <= 0) return 'neutral';
  const ratio = coverage.launched / coverage.expected;
  return ratio >= 0.9 ? 'good' : ratio >= 0.7 ? 'warn' : 'bad';
}
const COVERAGE_TEXT: Record<Tone, string> = {
  good: 'em dia',
  warn: 'atenção',
  bad: 'lançamento falho',
  neutral: 'sem dia útil encerrado',
  here: '',
};
export const coverageLabel = (coverage: WorkdayCoverage) => COVERAGE_TEXT[coverageTone(coverage)];
export const coverageValue = (coverage: WorkdayCoverage) => `${coverage.launched}/${coverage.expected}`;
/** "faltou 21/10 e 28/10", "faltaram 21/10, 22/10, 23/10 e mais 4"; vazio quando nada faltou. */
export function missingText(coverage: WorkdayCoverage, show = 4): string {
  const total = coverage.missingCount;
  if (!total) return '';
  const days = coverage.missing.slice(0, show).map(dayMonth);
  const rest = total - days.length;
  const list =
    rest > 0 ? `${days.join(', ')} e mais ${rest}` : days.length > 1 ? `${days.slice(0, -1).join(', ')} e ${days.at(-1)}` : days[0];
  return `${total === 1 ? 'faltou' : 'faltaram'} ${list}`;
}

// ─── Mão de obra no Sienge (Diário de Obra, 14/12/2026) ─────────────────────────────────────────────
/** Desde quando o envio do diário guarda a mão de obra como foi ao Sienge (`daily_reports.sent_crews`, migração
 * 0077): os diários enviados antes não entram nas contas, e toda tela diz isso. */
export const CREW_SINCE = '14/12/2026';
export const CREW_SCOPE = `nos diários enviados desde ${CREW_SINCE}`;
type CrewCounts = { listed: number; toSienge: number; wildcard: number; excluded: number };
/** % das pessoas da lista que foram ao Sienge ("90%"); com alguém de fora nunca mostra 100%. Vazio sem pessoa. */
export function crewShareLabel(crew: Pick<CrewCounts, 'listed' | 'toSienge' | 'excluded'>): string {
  if (crew.listed <= 0) return '';
  const value = Math.round((crew.toSienge / crew.listed) * 100);
  return pct(crew.excluded > 0 ? Math.min(99, value) : value);
}
/** Tom da parte que foi ao Sienge: todos = bom; alguém de fora = atenção; sem pessoa, neutro. */
export const crewTone = (crew: Pick<CrewCounts, 'listed' | 'excluded'>): Tone =>
  crew.listed <= 0 ? 'neutral' : crew.excluded > 0 ? 'warn' : 'good';
/** "47 de 52 (90%) · 5 no coringa · 0 de fora", em pessoas·dia, como a aba 0, o geral, o PDF e a Claudia dizem. */
export function crewSummaryText(crew: CrewCounts): string {
  if (crew.listed <= 0) return 'nenhuma pessoa na lista no envio';
  const n = (value: number) => Math.round(value).toLocaleString('pt-BR');
  return `${n(crew.toSienge)} de ${n(crew.listed)} (${crewShareLabel(crew)}) · ${n(crew.wildcard)} no coringa · ${n(crew.excluded)} de fora`;
}

// ─── Responsáveis pelo Diário de Obra (20/12/2026) ──────────────────────────────────────────────────
/** Os dois horários do lembrete, como a tela de Configurações e o alto do Diário de Obra dizem. */
export const DAILY_REMINDER_TIMES = 'lembrete às 10h e às 15h';
export const DAILY_NO_RESPONSIBLE = 'sem responsável';
/** "A", "A e B", "A, B e C". */
const joinNames = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
/** O aviso "sem responsável" (regra 10): obra ligada ao Sienge em que ninguém recebe o lembrete. Sem a informação
 * (banco sem a migração 0082) ou na obra sem ligação, que não tem lembrete (regra 8), não há aviso. */
export const dailyWithoutResponsible = (responsibles: DailyResponsiblesBlock | undefined): boolean =>
  !!responsibles && responsibles.siengeLinked === true && responsibles.names.length === 0;
/** "Mariana Costa e Pedro Lima", "sem responsável" ou "nenhum"; depois, "1 marcado não recebe" e, na obra sem ligação,
 * "sem lembrete: obra sem ligação com o Sienge". O mesmo texto na tela, no PDF e na Claudia. */
export function dailyResponsiblesText(responsibles: DailyResponsiblesBlock): string {
  const { names, blocked, siengeLinked } = responsibles;
  const parts = [names.length ? joinNames(names) : siengeLinked === true ? DAILY_NO_RESPONSIBLE : 'nenhum'];
  if (blocked) parts.push(plural(blocked, 'marcado não recebe', 'marcados não recebem'));
  if (siengeLinked === false) parts.push('sem lembrete: obra sem ligação com o Sienge');
  return parts.join(' · ');
}

// ─── Linha de Balanço ───────────────────────────────────────────────────────────────────────────────
export const weightingText = (lob: Pick<LobBlock, 'weighting'>) => (lob.weighting === 'cost' ? 'peso por custo' : 'peso por duração');
/** O que dizer no lugar do IDP quando ele não existe. `no-baseline` (22/12/2026, regra do usuário): o IDP compara o real
 * com a linha de base, então a obra sem linha de base manual não tem IDP. */
export function lobStatusText(lob: Pick<LobBlock, 'status'>): string {
  switch (lob.status) {
    case 'no-blocks':
      return 'Linha de Balanço sem blocos lançados.';
    case 'no-baseline':
      return 'Sem linha de base manual: sem IDP. O IDP compara o real com a linha de base salva na aba 1.1.';
    case 'no-measurement':
      return 'Nenhuma medição fechada até a data: sem IDP.';
    case 'nothing-planned':
      return 'Nada estava planejado até a data da medição: sem IDP.';
    default:
      return '';
  }
}
export const idpView = (lob: LobBlock) =>
  lob.idp === undefined
    ? undefined
    : { value: formatIdp(lob.idp), tone: idpTone(lob.idp) as Tone, label: IDP_TONE_LABEL[idpTone(lob.idp)] };
/** IDP sobre o previsto (12/12/2026): real ÷ previsto pelo cronograma atual, com o número, a faixa e o previsto. Só
 * junto do IDP (que, desde 22/12/2026, só existe com linha de base manual): é informação secundária, não decide cor de
 * quadro, ordem nem o pior IDP. */
export const idpCurrentView = (lob: Pick<LobBlock, 'idp' | 'idpCurrent' | 'current'>) =>
  lob.idp === undefined || lob.idpCurrent === undefined
    ? undefined
    : {
        value: formatIdp(lob.idpCurrent),
        tone: idpTone(lob.idpCurrent) as Tone,
        label: IDP_TONE_LABEL[idpTone(lob.idpCurrent)],
        current: lob.current ?? 0,
      };
/** "IDP sobre o previsto 1,02 (em dia)", ou vazio quando o bloco não tem o segundo índice. */
export function idpCurrentText(lob: Pick<LobBlock, 'idp' | 'idpCurrent' | 'current'>): string {
  const view = idpCurrentView(lob);
  return view ? `${IDP_CURRENT_LABEL} ${view.value} (${view.label})` : '';
}
/** As durações do bloco (02/12/2026) no formato de `lobDurationsText` e `planDurationText` (domínio). */
export const blockDurations = (lob: Pick<LobBlock, 'planDuration' | 'baselineDuration'>): LobDurations => ({
  ...(lob.planDuration ? { plan: lob.planDuration } : {}),
  ...(lob.baselineDuration ? { baseline: lob.baselineDuration } : {}),
});

// ─── Cartões e frase do resumo ──────────────────────────────────────────────────────────────────────
/** "Efetivo médio" (aba 3.2), somado no período, e a oração do efetivo na frase do topo. */
export function headcountSummary(data: HeadcountBlock, ref: DashboardReference): PanelSummary {
  const where = periodIn(ref);
  const value = crewLabel(data.dailyAverage);
  const tone = coverageTone(data.coverage);
  const none = data.manDays === 0;
  return {
    kpi: {
      module: 'histograma',
      label: `Efetivo médio ${ref.period.of}`,
      value: none ? '—' : value,
      tag: { text: `${coverageValue(data.coverage)} dias lançados`, tone },
      hint: none
        ? `Nenhum lançamento ${where}${data.lastDay ? `; último em ${dayMonth(data.lastDay)}` : ''}`
        : `por dia útil lançado ${where} · pico de ${data.peak}${data.peakDay ? ` em ${dayMonth(data.peakDay)}` : ''} · ${shareLabel(data.contractorShare)} de empreiteiros`,
      ...(tone === 'bad' || tone === 'warn' ? { tone } : {}),
    },
    sentence: none
      ? [{ text: `O histograma não teve lançamento ${where}.` }]
      : [
          { text: `O efetivo médio ${where} foi de ` },
          { text: `${value} ${value === '1' ? 'pessoa' : 'pessoas'}`, strong: true },
          {
            text: ` por dia útil, com o histograma lançado em ${data.coverage.launched} de ${plural(data.coverage.expected, 'dia útil', 'dias úteis')}.`,
          },
        ],
  };
}

/** "Cards vencidos" (aba 1.4), retrato em `asOf`. Sem oração na frase (regra 9). */
export function restrictionsSummary(data: RestrictionsBlock): PanelSummary {
  return {
    kpi: {
      module: 'restricoes',
      label: 'Cards vencidos',
      value: String(data.overdue),
      tag: {
        text: data.open === 0 ? 'nenhum aberto' : `de ${plural(data.open, 'aberto', 'abertos')}`,
        tone: data.overdue > 0 ? 'bad' : 'good',
      },
      hint: `passaram da entrega em ${dayMonth(data.asOf)}${data.startOverdue ? ` · ${plural(data.startOverdue, 'começo atrasado', 'começos atrasados')}` : ''}`,
      ...(data.overdue > 0 ? { tone: 'bad' as const } : {}),
    },
    sentence: [],
  };
}

/** "Segurança em aberto" (aba 4.1), retrato no sábado final. Sem oração na frase (regra 9). */
export function safetySummary(data: PortfolioSafety, ref: DashboardReference): PanelSummary {
  return {
    kpi: {
      module: 'seguranca',
      label: 'Segurança em aberto',
      value: String(data.open),
      tag:
        data.open === 0
          ? { text: 'nada em aberto', tone: 'good' }
          : { text: `${data.openOver7} há mais de 7 dias`, tone: data.openOver7 > 0 ? 'bad' : 'neutral' },
      hint: `apontamentos em ${dayMonth(ref.weekEnd)} · ${data.opened} feitos e ${data.resolved} finalizados ${isWeekly(ref) ? 'na semana' : periodIn(ref)}`,
      ...(data.openOver7 > 0 ? { tone: 'warn' as const } : {}),
    },
    sentence: [],
  };
}

// ─── Listas completas no PDF (01/12/2026) ───────────────────────────────────────────────────────────
/** As listas inteiras (empresas e funções do histograma; serviços medidos, empreiteiros e serviços a medir da
 * produtividade; ocorrências e equipamentos do diário quando passam do que o quadro mostra) saem no PDF nas
 * folhas "Listas completas", em duas colunas por folha. A folha tem altura fixa e o painel corta o que passa,
 * então tudo ali tem altura fixa em linhas de 17 px (`.dsh-xd` em `styles.ts`): cabeçalho da lista (título e
 * até duas linhas de descrição) = 3 linhas, cabeçalho da tabela = 1, cada item = 1, intervalo entre listas = 1.
 * A coluna comporta 33 linhas (561 px dos cerca de 600 úteis), com folga para a nota de rodapé quebrar. */
export interface FlowItem {
  /** Linhas de dados (zero numa nota). */
  rows: number;
  /** Linhas fixas antes dos dados: título, descrição e, na tabela, o cabeçalho. */
  overhead: number;
  /** A tabela continua na coluna seguinte quando não cabe; a nota não quebra. */
  split: boolean;
}
/** Um pedaço de uma lista numa coluna: as linhas `from` (inclusive) a `to` (exclusive) do item `item`. */
export interface FlowPiece {
  item: number;
  from: number;
  to: number;
}
export interface FlowOptions {
  /** Linhas por coluna. */
  capacity: number;
  /** Linhas em branco entre duas listas na mesma coluna. */
  gap: number;
  /** Menos linhas do que isto no fim de uma coluna não começam uma lista: ela vai inteira para a seguinte. */
  minRows: number;
  columnsPerSheet: number;
}
export const DETAIL_FLOW: FlowOptions = { capacity: 33, gap: 1, minRows: 3, columnsPerSheet: 2 };

/** Distribui as listas, na ordem, em colunas de `capacity` linhas: a lista que não cabe no resto da coluna
 * continua na seguinte (repetindo título e cabeçalho), e uma nota que não cabe vai inteira para a seguinte. */
export function flowColumns(items: readonly FlowItem[], options: FlowOptions = DETAIL_FLOW): FlowPiece[][] {
  const { capacity, gap, minRows } = options;
  const columns: FlowPiece[][] = [];
  let column: FlowPiece[] = [];
  let used = 0;
  const close = () => {
    if (column.length) columns.push(column);
    column = [];
    used = 0;
  };
  items.forEach((item, index) => {
    let from = 0;
    for (;;) {
      const spacing = column.length ? gap : 0;
      const free = capacity - used - spacing;
      const left = item.rows - from;
      // Cabe inteira; ou é uma nota maior que uma coluna vazia, que entra assim mesmo para não travar.
      if (item.overhead + left <= free || (!column.length && !item.split)) {
        column.push({ item: index, from, to: item.rows });
        used += spacing + item.overhead + left;
        return;
      }
      const room = free - item.overhead;
      if (item.split && room >= Math.min(minRows, left)) {
        column.push({ item: index, from, to: from + room });
        from += room;
      }
      close();
    }
  });
  close();
  return columns;
}

/** As colunas de `flowColumns` agrupadas por folha. */
export function flowSheets(items: readonly FlowItem[], options: FlowOptions = DETAIL_FLOW): FlowPiece[][][] {
  const columns = flowColumns(items, options);
  const sheets: FlowPiece[][][] = [];
  for (let index = 0; index < columns.length; index += options.columnsPerSheet)
    sheets.push(columns.slice(index, index + options.columnsPerSheet));
  return sheets;
}
