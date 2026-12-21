/** Textos e contas de tela da aba 2.1, Controle de custos (19/12/2026, modelo aprovado). Tudo puro, para a tela, o PDF
 * e o teste (`tests/cost-control-ui.test.ts`) dizerem a mesma coisa. As contas do dinheiro são do domínio
 * (`@/domain/cost-control`); aqui ficam só o formato (R$ mil nas tabelas, R$ x,xx mi nos cartões), a soma da linha
 * "Diretos" e as frases que explicam um pacote. */
import { committedBalance } from '@/domain/cost-budget-tree';
import { COST_ALERT_LABEL } from '@/domain/cost-control';
import {
  COST_RULES,
  type CostBucket,
  type CostControlReport,
  type CostDocumentShare,
  type CostIndirectBucket,
  type CostItemShare,
  type CostPackageAlert,
  type CostPackageRow,
  type CostSnapshotSummary,
} from '@/domain/cost-control-types';
import type { LocalDate } from '@/domain/lob';
import { formatIdp, idpTone } from '@/domain/lob-performance';
import { formatDate } from '@/shared/format';

const MINUS = '−';
const HOUR_MS = 3_600_000;
/** Brasília sem horário de verão desde 2019: UTC−3 o ano inteiro. */
const BRASILIA_OFFSET_MS = 3 * HOUR_MS;

export const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

// ─── Dinheiro ───────────────────────────────────────────────────────────────────

/** Tabela em R$ mil, sem casas: "2.413", "−231", "0". Abaixo de R$ 500 arredonda para zero, como na planilha. */
export function thousands(value: number): string {
  const k = Math.round(value / 1000);
  if (k === 0) return '0';
  return k < 0 ? `${MINUS}${(-k).toLocaleString('pt-BR')}` : k.toLocaleString('pt-BR');
}

/** Saldo do comprometido em R$ mil ("1.234") ou "—" quando comprometido − realizado dá zero ou menos. */
export function balanceThousands(m: { actual: number; committed: number }): string {
  const balance = committedBalance(m);
  return balance === null ? '—' : thousands(balance);
}

/** Saldo do comprometido nos cartões e textos ("R$ 1,23 mi") ou "—". */
export function balanceMoneyShort(m: { actual: number; committed: number }): string {
  const balance = committedBalance(m);
  return balance === null ? '—' : moneyShort(balance);
}

/** Desvio em R$ mil com sinal: "+1.144", "−905", "0". */
export function signedThousands(value: number): string {
  const text = thousands(value);
  return text === '0' || text.startsWith(MINUS) ? text : `+${text}`;
}

/** Cartões: "R$ 76,58 mi", "R$ 543 mil", "R$ 82,9 mil", "R$ 900". Uma casa abaixo de R$ 100 mil (o gasto por mês dos
 * indiretos), nenhuma de R$ 100 mil a R$ 1 mi, duas em milhões. */
export function moneyShort(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 && Math.round(abs) > 0 ? MINUS : '';
  if (abs >= 999_500) return `${sign}R$ ${(abs / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
  if (abs >= 99_950) return `${sign}R$ ${Math.round(abs / 1e3).toLocaleString('pt-BR')} mil`;
  if (abs >= 999.5) return `${sign}R$ ${(abs / 1e3).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
  return `${sign}R$ ${Math.round(abs).toLocaleString('pt-BR')}`;
}

/** Gasto e orçado por mês dos indiretos: uma casa em mil ("R$ 115,1 mil", "R$ 359,9 mil"), como no modelo. */
export function moneyMonthly(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 999_950 || abs < 999.5) return moneyShort(value);
  const sign = value < 0 ? MINUS : '';
  return `${sign}R$ ${(abs / 1e3).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
}

/** Desvio do cartão com sinal: "+R$ 1,14 mi", "−R$ 5,54 mi", "R$ 0". */
export function signedMoneyShort(value: number): string {
  const text = moneyShort(value);
  return Math.round(value) > 0 ? `+${text}` : text;
}

/** Cor do desvio: estouro em vermelho, economia em verde, zero (em R$ mil) sem cor. */
export const varianceTone = (value: number): 'bad' | 'good' | 'neutral' => {
  const k = Math.round(value / 1000);
  return k > 0 ? 'bad' : k < 0 ? 'good' : 'neutral';
};

/** % medido: "97,3%", "0%", "100%". Uma casa, como a Linha de Balanço. */
export function percent(fraction: number): string {
  const p = fraction * 100;
  if (Math.abs(p) < 0.05) return '0%';
  if (Math.abs(p - 100) < 0.05) return '100%';
  return `${p.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

/** Percentual de regra, sem casa sobrando: "10%", "5%", "2%". */
export const percentRule = (fraction: number) => `${(fraction * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/** IDC com duas casas e a mesma faixa do IDP (1 ou mais em verde, de 0,90 em âmbar, abaixo em vermelho). */
export const cpiText = (cpi: number | null) => (cpi === null ? '—' : formatIdp(cpi));
export const cpiTone = (cpi: number | null): 'good' | 'warn' | 'bad' | 'neutral' => (cpi === null ? 'neutral' : idpTone(cpi));

// ─── Pacotes ────────────────────────────────────────────────────────────────────

type TrendFields = Pick<CostPackageRow, 'rule' | 'budget' | 'actual' | 'committed'>;

/** De onde veio a tendência da linha, numa palavra (embaixo do número, como no modelo). */
export type TrendBasis = 'medido' | 'contratado' | 'orcado';
export const TREND_BASIS_LABEL: Record<TrendBasis, string> = { medido: '÷ medido', contratado: 'real. + compr.', orcado: 'orçado' };
export function trendBasis(row: TrendFields): TrendBasis {
  if (row.rule === 'medido') return 'medido';
  if (row.rule === 'concluido') return 'contratado';
  // Regra 4, pouco medido, sem medição ou medido sem realizado até o corte: o maior entre o orçado e o realizado +
  // comprometido; o rótulo diz qual dos dois venceu.
  return row.actual + row.committed > row.budget ? 'contratado' : 'orcado';
}

/** A linha "Diretos": soma dos pacotes da tabela. Os totais do relatório (`report.totals`) incluem indiretos, fora dos
 * pacotes e sem pacote; o rodapé da tabela fecha só com as linhas dela. Medido total = agregado ÷ orçado. */
export interface DirectTotals {
  count: number;
  budget: number;
  earned: number;
  measured: number;
  actualAtCut: number;
  actual: number;
  committed: number;
  cpi: number | null;
  forecast: number;
  variance: number;
}
const cents = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
};
export function directTotals(packages: readonly CostPackageRow[]): DirectTotals {
  const sumOf = (field: 'budget' | 'earned' | 'actualAtCut' | 'actual' | 'committed' | 'forecast' | 'variance') =>
    cents(packages.reduce((total, p) => total + p[field], 0));
  const budget = sumOf('budget');
  const earned = sumOf('earned');
  const actualAtCut = sumOf('actualAtCut');
  return {
    count: packages.length,
    budget,
    earned,
    measured: budget > 0 ? earned / budget : 0,
    actualAtCut,
    actual: sumOf('actual'),
    committed: sumOf('committed'),
    cpi: earned > 0 && actualAtCut > 0 ? Math.round((earned / actualAtCut) * 1e4) / 1e4 : null,
    forecast: sumOf('forecast'),
    variance: sumOf('variance'),
  };
}

/** O % da medição aberta só aparece quando muda o número mostrado. */
export const showOpenMeasured = (row: Pick<CostPackageRow, 'measured' | 'measuredOpen'>) =>
  row.measuredOpen !== null && percent(row.measuredOpen) !== percent(row.measured);

/** Como a tendência do pacote foi calculada, numa frase com os números (detalhe do pacote e PDF). */
export function trendExplanation(row: CostPackageRow): string {
  const contracted = `${moneyShort(row.actual)} realizado + ${moneyShort(row.committed)} comprometido`;
  const floor = `o maior entre o orçado (${moneyShort(row.budget)}) e o realizado + comprometido (${contracted})`;
  switch (row.rule) {
    case 'medido':
      return `A tendência segue a medição: realizado até o corte ÷ medido (${moneyShort(row.actualAtCut)} ÷ ${percent(row.measured)} = ${moneyShort(row.forecast)}).`;
    case 'concluido':
      return `Pacote concluído: a tendência é o realizado + comprometido (${contracted} = ${moneyShort(row.forecast)}).`;
    case 'medido-sem-realizado':
      return `Medido ${percent(row.measured)}, mas nada realizado até o corte: a divisão pela medição daria zero, então a tendência é ${floor}.`;
    case 'pouco-medido':
      return `Medido abaixo de ${percentRule(COST_RULES.measuredMin)}: a tendência é ${floor}.`;
    case 'sem-medicao':
      return `Sem nada medido: a tendência é ${floor}.`;
  }
}

/** O maior saldo comprometido do pacote (o contrato ou o pedido que mais pesa). */
const biggestCommitted = (documents: readonly CostDocumentShare[]) =>
  documents
    .filter(d => d.kind === 'comprometido')
    .reduce<CostDocumentShare | undefined>((top, d) => (!top || d.amount > top.amount ? d : top), undefined);

/** Por que cada aviso do pacote acendeu, com os números dele (bloco "Por que os avisos" do detalhe). */
export function alertReasons(row: CostPackageRow, cutDate: LocalDate | null): { alert: CostPackageAlert; label: string; text: string }[] {
  const tolerance = percentRule(COST_RULES.committedTolerance);
  return row.alerts.map(alert => {
    const label = COST_ALERT_LABEL[alert];
    if (alert === 'saldo-maior-que-falta') {
      const remaining = row.budget * (1 - row.measured);
      const top = biggestCommitted(row.documents);
      // Um documento só com todo o saldo: o texto cita ele, sem "o maior".
      const biggest = !top
        ? ''
        : top.amount >= row.committed - 0.5
          ? ` (todo em ${top.document}, de ${top.creditor})`
          : ` (o maior é ${top.document}, de ${top.creditor}, com ${moneyShort(top.amount)})`;
      return {
        alert,
        label,
        text:
          `Falta executar ${percent(1 - row.measured)} do pacote, ${moneyShort(remaining)} pelo orçado, mas o saldo comprometido ainda é de ` +
          `${moneyShort(row.committed)}${biggest}, acima do que falta mais a folga de ${tolerance}. Ou o saldo está sobrando no Sienge (vale ` +
          'reduzir a previsão do contrato ou do pedido), ou o realizado está atrasado em relação à medição. O aviso fica até o saldo bater.',
      };
    }
    if (alert === 'contratado-acima-do-orcado')
      return {
        alert,
        label,
        text:
          row.budget > 0
            ? `Realizado + comprometido somam ${moneyShort(row.actual + row.committed)}, acima do orçado de ${moneyShort(row.budget)} com ${tolerance} de folga.`
            : `O pacote não tem orçado no Sienge, mas já soma ${moneyShort(row.actual + row.committed)} entre realizado e comprometido.`,
      };
    return {
      alert,
      label,
      text:
        `Já há ${moneyShort(row.actual)} realizado e nada medido ` +
        (cutDate ? `na medição de corte (${formatDate(cutDate)})` : '(nenhuma medição fechada na Linha de Balanço)') +
        '. Pode ser compra antecipada; se o serviço já começou, lance o avanço na medição da Linha de Balanço.',
    };
  });
}

// ─── Itens e documentos ─────────────────────────────────────────────────────────

/** Tendência de um item fora da medição (fora dos pacotes e sem pacote): o maior entre orçado e realizado + comprometido. */
export const itemForecast = (item: Pick<CostItemShare, 'budget' | 'actual' | 'committed'>) =>
  Math.max(item.budget, item.actual + item.committed);

/** Itens de "Fora dos pacotes" e "Sem pacote": da maior tendência à menor, como no modelo. */
export const itemsByForecast = (items: readonly CostItemShare[]) =>
  [...items].sort((a, b) => itemForecast(b) - itemForecast(a) || a.code.localeCompare(b.code));

/** "UC4 01.001.003 · Execução terraplanagem"; sem descrição, só o código. */
export const itemLabel = (item: Pick<CostItemShare, 'code' | 'description'>) =>
  item.description ? `${item.code} · ${item.description}` : item.code;

/** Marca do documento embaixo do número: comprometido, ou realizado emitido depois da data de corte. */
export function documentTag(
  doc: Pick<CostDocumentShare, 'kind' | 'date'>,
  cutDate: LocalDate | null,
): 'comprometido (saldo)' | 'depois do corte' | null {
  // O comprometido é o saldo líquido da previsão (19/12/2026): a parte já virada título ou cancelada saiu.
  if (doc.kind === 'comprometido') return 'comprometido (saldo)';
  return cutDate && doc.date > cutDate ? 'depois do corte' : null;
}

// ─── Indiretos pelo tempo ───────────────────────────────────────────────────────

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** "2026-08" → "ago". */
export const monthShort = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
/** "2026-08" → "ago/26". */
export const monthYear = (month: string) => `${monthShort(month)}/${month.slice(2, 4)}`;
/** "2026-08" → "ago/2026". */
export const monthFullYear = (month: string) => `${monthShort(month)}/${month.slice(0, 4)}`;
/** Rótulo do mês no gráfico: só o mês no ano de hoje, com o ano nos outros ("set/25", "jan"). */
export const chartMonthLabel = (month: string, today: LocalDate) =>
  month.slice(0, 4) === today.slice(0, 4) ? monthShort(month) : monthYear(month);
const shiftMonth = (month: string, delta: number) => {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
};

/** Os meses que entram na média dos indiretos (regra 5, mesma conta do domínio): os 3 meses fechados antes do mês da
 * data de corte (sem medição, de hoje), a partir do primeiro mês com realizado indireto (sem nenhum, do início do
 * cronograma). */
export function averageMonths(reference: LocalDate, monthly: CostIndirectBucket['monthly'], scheduleStart: LocalDate | null): string[] {
  const withSpend = monthly.filter(m => Math.abs(m.amount) >= 0.005).map(m => m.month);
  const first = withSpend.length ? withSpend.sort()[0] : scheduleStart ? scheduleStart.slice(0, 7) : null;
  const months: string[] = [];
  for (let k = COST_RULES.indirectAverageMonths; k >= 1; k--) {
    const month = shiftMonth(reference.slice(0, 7), -k);
    if (first && month >= first) months.push(month);
  }
  return months;
}

/** "de ago a out/2026", "de nov/2026 a jan/2027", "de out/2026". */
export function monthsRangeLabel(months: readonly string[]): string {
  if (!months.length) return '';
  const first = months[0];
  const last = months[months.length - 1];
  if (months.length === 1) return `de ${monthFullYear(first)}`;
  return first.slice(0, 4) === last.slice(0, 4)
    ? `de ${monthShort(first)} a ${monthFullYear(last)}`
    : `de ${monthFullYear(first)} a ${monthFullYear(last)}`;
}

/** "set/2025 a dez/2026": o período do gráfico dos indiretos. */
export const monthlyPeriodLabel = (monthly: CostIndirectBucket['monthly']) =>
  monthly.length
    ? monthly.length === 1
      ? monthFullYear(monthly[0].month)
      : `${monthFullYear(monthly[0].month)} a ${monthFullYear(monthly[monthly.length - 1].month)}`
    : '';

/** Meses em blocos de até `size` (a tabela do PDF quebra a série em linhas de 12). */
export function monthChunks<T>(months: readonly T[], size = 12): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < months.length; i += size) chunks.push(months.slice(i, i + size));
  return chunks;
}

// ─── Leituras e horários (Brasília) ─────────────────────────────────────────────

const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' });
/** Dia em Brasília de um instante ISO. */
export const brasiliaDay = (iso: string): LocalDate => new Date(Date.parse(iso) - BRASILIA_OFFSET_MS).toISOString().slice(0, 10);
/** "12:51" em Brasília. */
export const brasiliaTime = (iso: string) => TIME.format(new Date(iso));
const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);

/** "hoje, 19/12/2026, às 12:51", "ontem, 18/12/2026, às 07:02", "em 15/12/2026, às 07:00". */
export function readLabel(iso: string, today: LocalDate): string {
  const day = brasiliaDay(iso);
  const distance = dayNumber(today) - dayNumber(day);
  const when = distance === 0 ? 'hoje, ' : distance === 1 ? 'ontem, ' : 'em ';
  return `${when}${formatDate(day)}, às ${brasiliaTime(iso)}`;
}

/** Quando "Atualizar do Sienge" volta a valer, para "nova leitura liberada …": nulo se já vale. "às 13:51", ou
 * "em 20/12, às 13:51" quando cai em outro dia. */
export function refreshReleaseLabel(nextRefreshAt: string | null, now: number, today: LocalDate): string | null {
  if (!nextRefreshAt || Date.parse(nextRefreshAt) <= now) return null;
  const day = brasiliaDay(nextRefreshAt);
  return day === today ? `às ${brasiliaTime(nextRefreshAt)}` : `em ${formatDate(day).slice(0, 5)}, às ${brasiliaTime(nextRefreshAt)}`;
}

/** Próxima leitura automática (regra 6): a próxima segunda-feira às 7h de Brasília depois de agora. */
export function nextWeeklyReading(now: Date): LocalDate {
  const local = new Date(now.getTime() - BRASILIA_OFFSET_MS);
  let add = (1 - local.getUTCDay() + 7) % 7;
  if (add === 0 && local.getUTCHours() >= 7) add = 7;
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + add)).toISOString().slice(0, 10);
}
/** "segunda, 21/12, às 7h"; "hoje, às 7h" na própria segunda antes das 7h. */
export function weeklyReadingLabel(now: Date, today: LocalDate): string {
  const day = nextWeeklyReading(now);
  return day === today ? 'hoje, às 7h' : `segunda, ${formatDate(day).slice(0, 5)}, às 7h`;
}

// ─── Semana a semana ────────────────────────────────────────────────────────────

/** Fotos da mais antiga para a mais nova (a tabela e o gráfico leem nessa ordem). */
export const historyAscending = (history: readonly CostSnapshotSummary[]) =>
  [...history].sort((a, b) => a.takenOn.localeCompare(b.takenOn) || a.readAt.localeCompare(b.readAt));

/** "Medição 1 · 23/11"; sem medição fechada, "sem medição". */
export const cutLabel = (snapshot: Pick<CostSnapshotSummary, 'cutDate' | 'measurementNumber'>) =>
  snapshot.cutDate
    ? `${snapshot.measurementNumber ? `Medição ${snapshot.measurementNumber}` : 'Medição'} · ${formatDate(snapshot.cutDate).slice(0, 5)}`
    : 'sem medição';

// ─── Avisos do topo, cartões e frases dos indiretos (tela e PDF) ────────────────

export type CostTone = 'good' | 'warn' | 'bad' | 'neutral';

export interface CostNotice {
  id: 'sem-medicao' | 'medicao-velha' | 'ligacao';
  tone: 'warning' | 'danger';
  title: string;
  text: string;
}

/** Os avisos acima dos cartões: sem medição fechada ou medição velha (regras 3 e 6) e ligação desatualizada (regra 9:
 * orçamento atual do Sienge que não cai em nenhum pacote). */
/** Há orçamento ou gasto que a ligação não alcança (regra 9): é o aviso vermelho do topo; sem isso, "Nada sem pacote". */
export const hasUnlinked = (unlinked: Pick<CostBucket, 'budget' | 'actual' | 'committed'>) =>
  unlinked.budget >= 0.5 || unlinked.actual + unlinked.committed >= 0.5;

export function costNotices(report: CostControlReport): CostNotice[] {
  const notices: CostNotice[] = [];
  if (!report.cutDate)
    notices.push({
      id: 'sem-medicao',
      tone: 'warning',
      title: 'Nenhuma medição fechada.',
      text:
        'Sem data de corte, o realizado é o emitido até hoje, nada conta como medido e a tendência de cada pacote fica no maior entre o ' +
        'orçado e o realizado + comprometido. Feche a primeira medição na Linha de Balanço para o IDC e a tendência pela medição aparecerem.',
    });
  else if (report.measurementStale) {
    const open =
      report.openMeasurementNumber !== null && report.openMeasurementDate
        ? ` A Medição ${report.openMeasurementNumber} (${formatDate(report.openMeasurementDate).slice(0, 5)}) está aberta.`
        : '';
    const days = report.measurementAgeDays ?? 0;
    notices.push({
      id: 'medicao-velha',
      tone: 'warning',
      title: `Medição com ${plural(days, 'dia', 'dias')}.`,
      text:
        `A data de corte é a ${report.measurementNumber ? `Medição ${report.measurementNumber}` : 'última medição fechada'}, de ` +
        `${formatDate(report.cutDate)}.${open} Feche a medição da semana na Linha de ` +
        'Balanço para a tendência andar.',
    });
  }
  if (hasUnlinked(report.unlinked)) {
    const { budget } = report.unlinked;
    const spend = report.unlinked.actual + report.unlinked.committed;
    const count = report.unlinked.items.length;
    const what = [budget >= 0.5 ? `${moneyShort(budget)} do orçamento atual` : '', spend >= 0.5 ? `${moneyShort(spend)} de gasto` : '']
      .filter(Boolean)
      .join(' e ');
    notices.push({
      id: 'ligacao',
      tone: 'danger',
      title: 'Ligação com o orçamento desatualizada.',
      text:
        `${what} do Sienge (${plural(count, 'item', 'itens')}) não caem em nenhum pacote: item novo ou renumerado depois da ligação. ` +
        'Atualize a ligação na visão Custos da Linha de Balanço (aba 1.1); até lá, esse valor fica em "Sem pacote".',
    });
  }
  return notices;
}

export interface CostCard {
  label: string;
  value: string;
  valueTone: CostTone;
  hint: string;
  hintTone: CostTone;
}

/** Os seis cartões do resumo, na ordem do modelo. O do comprometido leva embaixo o saldo do comprometido do total
 * (20/12/2026): a conta com o comprometido e o realizado até hoje da obra, não a soma dos pacotes. */
export function summaryCards(report: CostControlReport): CostCard[] {
  const { totals, indirect, unlinked } = report;
  const direct = directTotals(report.packages);
  const extras = [
    indirect.lowBurn ? '+ indiretos com gasto baixo' : '',
    unlinked.budget > 0 ? '+ ligação desatualizada' : '',
    report.measurementStale ? '+ medição velha' : '',
  ].filter(Boolean);
  return [
    { label: 'Orçado', value: moneyShort(totals.budget), valueTone: 'neutral', hint: 'orçamento atual do Sienge', hintTone: 'neutral' },
    report.cutDate
      ? {
          label: 'Realizado até o corte',
          value: moneyShort(totals.actualAtCut),
          valueTone: 'neutral',
          hint: `até hoje: ${moneyShort(totals.actual)}`,
          hintTone: 'neutral',
        }
      : {
          label: 'Realizado até hoje',
          value: moneyShort(totals.actual),
          valueTone: 'neutral',
          hint: 'sem medição fechada, sem data de corte',
          hintTone: 'neutral',
        },
    {
      label: 'Comprometido',
      value: moneyShort(totals.committed),
      valueTone: 'neutral',
      hint: `saldo do comprometido: ${balanceMoneyShort(totals)}`,
      hintTone: 'neutral',
    },
    {
      label: 'IDC dos diretos',
      value: cpiText(totals.cpi),
      valueTone: cpiTone(totals.cpi),
      hint:
        totals.cpi === null
          ? 'sem medição ou sem realizado nos pacotes'
          : `agregado ${moneyShort(totals.earned)} ÷ realizado ${moneyShort(direct.actualAtCut)}`,
      hintTone: 'neutral',
    },
    {
      label: 'Tendência',
      value: moneyShort(totals.forecast),
      valueTone: 'neutral',
      hint: `desvio ${signedMoneyShort(totals.variance)}`,
      hintTone: varianceTone(totals.variance),
    },
    {
      label: 'Avisos',
      value: report.alertCount ? plural(report.alertCount, 'pacote', 'pacotes') : 'Nenhum pacote',
      valueTone: report.alertCount ? 'warn' : 'neutral',
      hint: extras.length ? extras.join(' ') : 'nenhum aviso',
      hintTone: 'neutral',
    },
  ];
}

/** Frase embaixo dos cartões quando o desvio dos indiretos com gasto baixo pesa no total (não é economia). */
export function indirectVarianceNote(report: CostControlReport): string | null {
  const { indirect, totals } = report;
  if (!indirect.lowBurn || varianceTone(indirect.variance) !== 'good') return null;
  const share = indirect.monthlyBudget > 0 ? indirect.monthlyAverage / indirect.monthlyBudget : 0;
  const lead =
    totals.variance < 0 && indirect.variance <= totals.variance * 0.8
      ? `O desvio negativo vem quase todo dos indiretos (${signedMoneyShort(indirect.variance)})`
      : `Os indiretos têm desvio de ${signedMoneyShort(indirect.variance)}`;
  return `${lead}: o gasto mensal deles está em ${percentRule(Math.round(share * 100) / 100)} do orçado por mês. Veja o bloco Indiretos antes de ler como economia.`;
}

/** A conta da tendência dos indiretos, com os números (regra 5). */
export function indirectFormula(report: CostControlReport, today: LocalDate): string {
  const { indirect } = report;
  const months = averageMonths(report.cutDate ?? today, indirect.monthly, report.scheduleStart);
  if (!report.scheduleFinish || !months.length)
    return (
      'Sem cronograma na Linha de Balanço ou sem mês fechado para a média: a tendência dos indiretos fica no maior entre o orçado e o ' +
      'realizado + comprometido.'
    );
  const remaining = indirect.monthsRemaining.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  return (
    `Tendência = realizado até ${report.cutDate ? 'o corte' : 'hoje'} + gasto por mês (média ${monthsRangeLabel(months)}) × ${remaining} ` +
    `meses até o fim do cronograma (${formatDate(report.scheduleFinish)}), nunca abaixo do realizado + comprometido.`
  );
}

/** Aviso de gasto baixo dos indiretos (regra 5). */
export function lowBurnText(indirect: CostIndirectBucket): string {
  const share = indirect.monthlyBudget > 0 ? indirect.monthlyAverage / indirect.monthlyBudget : 0;
  return (
    `os indiretos gastam ${percentRule(Math.round(share * 100) / 100)} do orçado por mês (${moneyMonthly(indirect.monthlyAverage)} contra ` +
    `${moneyMonthly(indirect.monthlyBudget)}). ` +
    'Folha, administração e canteiro podem estar lançados em outro empreendimento do Sienge ou em item fora da ligação. Enquanto isso não ' +
    'for conferido, o desvio dos indiretos não é economia.'
  );
}
