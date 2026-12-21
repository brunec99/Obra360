import { committedBalance } from '@/domain/cost-budget-tree';
import { COST_ALERT_LABEL, COST_TREND_RULE_LABEL } from '@/domain/cost-control';
import { COST_RULES, type CostControlReport, type CostPackageAlert, type CostSnapshotSummary } from '@/domain/cost-control-types';
import type { LocalDate } from '@/domain/entities';
import { formatIdp, idpTone } from '@/domain/lob-performance';
import type { CostControlBlock, CostControlPackage } from './extras/types';
import type { PortfolioWork } from './portfolio/types';

/** Controle de custos (aba 2.1, grupo "2 · Custo", 19/12/2026) nos dashboards, no PDF, no resumo semanal e na Claudia,
 * pela premissa do usuário de 01/12/2026 (todo campo que existe vai ao Dashboard da obra, ao Dashboard geral, ao PDF e
 * à Claudia). As contas são as do domínio (`costControlReport`, `domain/cost-control.ts`); aqui só se resume o que a
 * aba 2.1 já calcula, em `CostControlBlock` (o contrato em `extras/types.ts`), e se escrevem os textos que a tela, o
 * PDF, a Claudia e o e-mail compartilham. Sem React e sem Supabase.
 *
 * Decisões de 19/12/2026:
 * 1. A aba 0, no período que chega a hoje, monta o bloco NA HORA, como a 2.1 (Linha de Balanço atual + última leitura
 *    do Sienge): os números batem com a tela 2.1. Num período passado, e no Dashboard geral, vale a última FOTO gravada
 *    até o fim do período (o resumo que fica em `cost_snapshots`): retrato no fim do período, como os outros quadros,
 *    sem ler a leitura inteira do Sienge (cerca de 1 MB por obra) a cada abertura do geral.
 * 2. Os 5 pacotes de maior estouro = tendência − orçado positiva, do maior para o menor (empate pelo nome). Estouro
 *    abaixo de R$ 500 (zero em R$ mil, como a tabela da 2.1) não entra.
 * 3. Cores iguais às da 2.1: desvio positivo (em R$ mil) em vermelho, negativo em verde; IDC com as faixas do IDP
 *    (1,00 ou mais em dia, 0,90 a 0,99 atenção, abaixo de 0,90 crítico).
 * 4. Valores nominais, sem INCC (regra 10): todo texto diz isso.
 * 5. V1.40.1: os itens do orçamento "acima do orçado" da visão "Por linha do orçamento" (`overBudgetItems`) vão ao
 *    quadro da aba 0, à tabela do Dashboard geral (e à soma das obras), aos PDFs e às linhas de texto. A foto de antes
 *    da V1.40.1 não tem a contagem: nulo, mostrado como "—" e fora da soma.
 * 6. Saldo do comprometido (20/12/2026, regra do usuário): comprometido − realizado até hoje (na foto, até a leitura),
 *    só quando passa de zero; zero ou menos sai "—". Conta feita na hora com os totais do bloco (`committedBalance`,
 *    `domain/cost-budget-tree.ts`), nada gravado: a foto antiga já tem os dois números. A soma das obras faz a conta
 *    com a própria soma do comprometido e do realizado, não soma os saldos das obras. */

/** "1 item do orçamento acima do orçado", "3 itens do orçamento acima do orçado" (texto da Claudia e do geral). */
export const costOverBudgetText = (count: number) =>
  `${count.toLocaleString('pt-BR')} ${count === 1 ? 'item do orçamento acima do orçado' : 'itens do orçamento acima do orçado'}`;

/** Quantos pacotes de maior estouro o quadro mostra. */
export const COST_TOP_OVERRUNS = 5;
/** Abaixo disso o desvio é zero em R$ mil (a tabela da 2.1 arredonda assim). */
const HALF_THOUSAND = 500;

/** Uma foto gravada (`cost_snapshots`), como a leitura do banco a entrega. */
export interface CostSnapshotRef {
  takenOn: LocalDate;
  readAt: string;
  source: 'manual' | 'semanal';
  summary: CostSnapshotSummary;
}
/** A última foto da obra até uma data e a anterior a ela. */
export interface CostSnapshotPair {
  latest: CostSnapshotRef;
  previous?: CostSnapshotRef;
}

const dayNumber = (day: LocalDate) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
const daysFrom = (from: LocalDate, to: LocalDate) => Math.round(dayNumber(to) - dayNumber(from));

function measurementAge(cutDate: LocalDate | null, asOf: LocalDate) {
  const age = cutDate ? daysFrom(cutDate, asOf) : null;
  return { measurementAgeDays: age, measurementStale: age !== null && age > COST_RULES.staleMeasurementDays };
}

const previousOf = (previous: CostSnapshotRef | undefined): CostControlBlock['previous'] =>
  previous
    ? { takenOn: previous.takenOn, forecast: previous.summary.totals.forecast, variance: previous.summary.totals.variance }
    : undefined;

function topOf(packages: readonly CostControlPackage[]): CostControlPackage[] {
  return packages
    .filter(p => p.variance >= HALF_THOUSAND)
    .sort((a, b) => b.variance - a.variance || a.name.localeCompare(b.name, 'pt-BR'))
    .slice(0, COST_TOP_OVERRUNS);
}

/** O bloco montado agora, como a aba 2.1 (decisão 1). `latest` é a foto da mesma leitura (dá o dia e a origem) e
 * `previous`, a anterior a ela. Sem leitura do Sienge, nada (a obra ainda não usa a 2.1). */
export function costControlBlockFromReport(
  report: CostControlReport,
  input: { today: LocalDate; latest?: Pick<CostSnapshotRef, 'takenOn' | 'source'>; previous?: CostSnapshotRef },
): CostControlBlock | undefined {
  if (!report.hasReading || !report.readAt) return undefined;
  const alerts = { 'saldo-maior-que-falta': 0, 'contratado-acima-do-orcado': 0, 'gasto-sem-medicao': 0 };
  for (const row of report.packages) for (const alert of row.alerts) alerts[alert] += 1;
  const previous = previousOf(input.previous);
  return {
    basis: 'tela',
    takenOn: input.latest?.takenOn ?? brasiliaDay(report.readAt),
    readAt: report.readAt,
    ...(input.latest ? { source: input.latest.source } : {}),
    cutDate: report.cutDate,
    measurementNumber: report.measurementNumber,
    ...measurementAge(report.cutDate, input.today),
    asOf: input.today,
    totals: { ...report.totals },
    packages: report.packages.length,
    indirect: {
      budget: report.indirect.budget,
      actual: report.indirect.actual,
      committed: report.indirect.committed,
      forecast: report.indirect.forecast,
    },
    topOverruns: topOf(
      report.packages.map(p => ({
        serviceId: p.serviceId,
        name: p.name,
        budget: p.budget,
        forecast: p.forecast,
        variance: p.variance,
        measured: p.measured,
        rule: p.rule,
        alerts: [...p.alerts],
      })),
    ),
    overBudgetItems: report.budgetTree.overBudgetItems,
    alertCount: report.alertCount,
    alerts,
    indirectLowBurn: report.indirect.lowBurn,
    outside: { budget: report.outside.budget, spent: money(report.outside.actual + report.outside.committed) },
    unlinked: { budget: report.unlinked.budget, spent: money(report.unlinked.actual + report.unlinked.committed) },
    ...(previous ? { previous } : {}),
  };
}

/** O bloco da última foto até o fim do período (decisão 1). `names` (serviço → nome do pacote na Linha de Balanço)
 * liga os pacotes de maior estouro; sem ele, o bloco sai sem a lista. */
export function costControlBlockFromSnapshot(pair: CostSnapshotPair, names?: ReadonlyMap<string, string>): CostControlBlock {
  const { latest } = pair;
  const summary = latest.summary;
  const previous = previousOf(pair.previous);
  const top = names
    ? topOf(
        summary.packages.flatMap(p => {
          const name = names.get(p.serviceId);
          return name === undefined
            ? []
            : [
                {
                  serviceId: p.serviceId,
                  name,
                  budget: p.budget,
                  forecast: p.forecast,
                  variance: money(p.forecast - p.budget),
                  measured: p.measured,
                },
              ];
        }),
      )
    : undefined;
  return {
    basis: 'foto',
    takenOn: latest.takenOn,
    readAt: latest.readAt,
    source: latest.source,
    cutDate: summary.cutDate,
    measurementNumber: summary.measurementNumber,
    ...measurementAge(summary.cutDate, latest.takenOn),
    asOf: latest.takenOn,
    totals: { ...summary.totals },
    packages: summary.packages.length,
    indirect: { ...summary.indirect },
    ...(top ? { topOverruns: top } : {}),
    // A foto de antes da V1.40.1 não tem a contagem: nulo, e o quadro mostra "—".
    overBudgetItems: summary.overBudgetItems ?? null,
    ...(previous ? { previous } : {}),
  };
}

// ─── Textos ─────────────────────────────────────────────────────────────────────

const MINUS = '−';
const money = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
};
/** O dia de Brasília de um instante ISO (UTC−3, sem horário de verão desde 2019). */
export const brasiliaDay = (iso: string): LocalDate => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10);
const dm = (day: LocalDate) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const dmy = (day: LocalDate) => `${dm(day)}/${day.slice(0, 4)}`;
const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

/** "R$ 76,58 mi", "R$ 543 mil", "R$ 82,9 mil", "R$ 900": o mesmo formato dos cartões da aba 2.1. */
export function costMoneyShort(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 && Math.round(abs) > 0 ? MINUS : '';
  if (abs >= 999_500) return `${sign}R$ ${(abs / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
  if (abs >= 99_950) return `${sign}R$ ${Math.round(abs / 1e3).toLocaleString('pt-BR')} mil`;
  if (abs >= 999.5) return `${sign}R$ ${(abs / 1e3).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
  return `${sign}R$ ${Math.round(abs).toLocaleString('pt-BR')}`;
}
/** "+R$ 1,14 mi", "−R$ 5,54 mi", "R$ 0". */
export const costSignedMoney = (value: number) => (Math.round(value) > 0 ? `+${costMoneyShort(value)}` : costMoneyShort(value));
/** "R$ 1.234.567,89": para a Claudia, que cita o valor exato. */
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const costMoneyFull = (value: number) => BRL.format(value).replace(/[\u00a0\u202f]/g, ' ');
export const costSignedMoneyFull = (value: number) =>
  `${value > 0.004 ? '+' : value < -0.004 ? MINUS : ''}${costMoneyFull(Math.abs(value))}`;

/** Saldo do comprometido (decisão 6) no formato curto ("R$ 1,23 mi") ou "—" quando comprometido − realizado dá zero
 * ou menos. Cada bloco passa os próprios números (obra, pacote, linha do orçamento, soma das obras). */
export function costCommittedBalanceShort(m: { actual: number; committed: number }): string {
  const balance = committedBalance(m);
  return balance === null ? '—' : costMoneyShort(balance);
}
/** O mesmo com os centavos ("R$ 1.234.567,89") ou "—": para a Claudia e o título da célula. */
export function costCommittedBalanceFull(m: { actual: number; committed: number }): string {
  const balance = committedBalance(m);
  return balance === null ? '—' : costMoneyFull(balance);
}

/** Cor do desvio (decisão 3): estouro em vermelho, economia em verde, zero em R$ mil sem cor. */
export const costVarianceTone = (value: number): 'bad' | 'good' | 'neutral' => {
  const k = Math.round(value / 1000);
  return k > 0 ? 'bad' : k < 0 ? 'good' : 'neutral';
};
/** IDC com as faixas do IDP (decisão 3). */
export const costCpiTone = (cpi: number | null): 'good' | 'warn' | 'bad' | 'neutral' => (cpi === null ? 'neutral' : idpTone(cpi));
export const costCpiText = (cpi: number | null) => (cpi === null ? '—' : formatIdp(cpi));
/** Desvio sobre o orçado: "+3,2%", "−1%"; nulo sem orçado. */
export function costVarianceShare(variance: number, budget: number): string | null {
  if (budget <= 0) return null;
  const share = (variance / budget) * 100;
  const text = Math.abs(share).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  return `${share > 0.05 ? '+' : share < -0.05 ? MINUS : ''}${text}%`;
}
export const costPercent = (fraction: number) => `${(fraction * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/** "medição nº 5 de 12/12/2026" ou "sem medição fechada". */
export const costCutText = (block: Pick<CostControlBlock, 'cutDate' | 'measurementNumber'>) =>
  block.cutDate
    ? `medição${block.measurementNumber !== null ? ` nº ${block.measurementNumber}` : ''} de ${dmy(block.cutDate)}`
    : 'sem medição fechada (sem data de corte: o realizado é o de hoje)';

/** "foto de segunda-feira 15/12 (leitura semanal)", "Sienge lido em 19/12 às 10:42 (Atualizar do Sienge)". */
export function costReadText(block: Pick<CostControlBlock, 'basis' | 'takenOn' | 'readAt' | 'source'>): string {
  const how = block.source === 'semanal' ? 'leitura de segunda-feira às 7h' : block.source === 'manual' ? '"Atualizar do Sienge"' : '';
  const at = `${dm(brasiliaDay(block.readAt))} às ${TIME.format(new Date(block.readAt))}`;
  return block.basis === 'foto'
    ? `foto de ${dmy(block.takenOn)}${how ? ` (${how})` : ''}`
    : `Sienge lido em ${at}${how ? ` (${how})` : ''}`;
}

/** O aviso de medição velha (regra 6), ou nulo. */
export function costStaleText(block: Pick<CostControlBlock, 'measurementStale' | 'measurementAgeDays' | 'basis'>): string | null {
  if (!block.measurementStale || block.measurementAgeDays === null) return null;
  return `medição com ${block.measurementAgeDays} dias${block.basis === 'foto' ? ' no dia da foto' : ''} (mais de ${
    COST_RULES.staleMeasurementDays
  }): a tendência usa um medido antigo`;
}

/** Os avisos com contagem: "Saldo maior que o que falta (2), Gasto sem medição (1)". */
export function costAlertsText(block: Pick<CostControlBlock, 'alerts'>): string {
  if (!block.alerts) return '';
  return (Object.keys(block.alerts) as CostPackageAlert[])
    .filter(alert => block.alerts![alert] > 0)
    .map(alert => `${COST_ALERT_LABEL[alert]} (${block.alerts![alert]})`)
    .join(', ');
}

/** Uma linha de pacote para a Claudia e o PDF: "Fundação: orçado R$ 1,2 mi → tendência R$ 1,4 mi (+R$ 200 mil), 45% medido,
 * realizado ÷ % medido". */
export function costPackageText(p: CostControlPackage): string {
  return [
    `${p.name}: orçado ${costMoneyShort(p.budget)} → tendência ${costMoneyShort(p.forecast)} (${costSignedMoney(p.variance)})`,
    `${costPercent(p.measured)} medido`,
    p.rule ? COST_TREND_RULE_LABEL[p.rule].toLowerCase() : '',
    p.alerts?.length ? `avisos: ${p.alerts.map(a => COST_ALERT_LABEL[a]).join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

/** O resumo da obra numa linha (Dashboard geral, resumo semanal, panorama da Claudia). */
export function costControlLine(block: CostControlBlock): string {
  const t = block.totals;
  const share = costVarianceShare(t.variance, t.budget);
  const stale = costStaleText(block);
  const parts = [
    `orçado ${costMoneyShort(t.budget)}`,
    block.cutDate
      ? `realizado ${costMoneyShort(t.actualAtCut)} até o corte (${costMoneyShort(t.actual)} até ${block.basis === 'foto' ? 'a leitura' : 'hoje'})`
      : `realizado ${costMoneyShort(t.actual)}`,
    `comprometido ${costMoneyShort(t.committed)}`,
    `saldo do comprometido ${costCommittedBalanceShort(t)}`,
    `tendência ${costMoneyShort(t.forecast)} (desvio ${costSignedMoney(t.variance)}${share ? `, ${share} do orçado` : ''})`,
    `IDC ${costCpiText(t.cpi)}`,
    `corte: ${costCutText(block)}`,
    costReadText(block),
    block.alertCount !== undefined ? `${block.alertCount} ${block.alertCount === 1 ? 'pacote' : 'pacotes'} com aviso` : '',
    typeof block.overBudgetItems === 'number' ? costOverBudgetText(block.overBudgetItems) : '',
    stale ?? '',
    block.previous
      ? `tendência ${costSignedMoney(t.forecast - block.previous.forecast)} desde a foto de ${dm(block.previous.takenOn)}`
      : '',
  ].filter(Boolean);
  return parts.join(' · ');
}

// ─── Dashboard geral ────────────────────────────────────────────────────────────

/** A soma das obras com controle de custos no Dashboard geral. O IDC somado é Σ agregado ÷ Σ realizado até o corte
 * dos diretos de cada obra, que a foto não guarda separado: por isso a soma dá só os reais, e o IDC fica por obra. O
 * saldo do comprometido da soma sai de `committed` − `actual` desta soma (decisão 6), não da soma dos saldos. */
export interface CostControlPortfolio {
  works: number;
  budget: number;
  actualAtCut: number;
  actual: number;
  committed: number;
  forecast: number;
  variance: number;
  /** Itens do orçamento acima do orçado somando as obras que têm a contagem (decisão 5); nulo quando nenhuma tem. */
  overBudgetItems: number | null;
  /** Obras com a medição de corte velha (regra 6) e com estouro (desvio positivo em R$ mil). */
  stale: PortfolioWork[];
  overrun: PortfolioWork[];
}

export function costControlPortfolioOf(rows: readonly { work: PortfolioWork; costControl?: CostControlBlock }[]): CostControlPortfolio {
  const list = rows.flatMap(row => (row.costControl ? [{ work: row.work, block: row.costControl }] : []));
  const sum = (pick: (block: CostControlBlock) => number) => money(list.reduce((total, item) => total + pick(item.block), 0));
  const counted = list.flatMap(item => (typeof item.block.overBudgetItems === 'number' ? [item.block.overBudgetItems] : []));
  return {
    works: list.length,
    budget: sum(b => b.totals.budget),
    actualAtCut: sum(b => b.totals.actualAtCut),
    actual: sum(b => b.totals.actual),
    committed: sum(b => b.totals.committed),
    forecast: sum(b => b.totals.forecast),
    variance: sum(b => b.totals.variance),
    overBudgetItems: counted.length ? counted.reduce((total, count) => total + count, 0) : null,
    stale: list.filter(item => item.block.measurementStale).map(item => item.work),
    overrun: list.filter(item => costVarianceTone(item.block.totals.variance) === 'bad').map(item => item.work),
  };
}

/** A soma das obras numa linha (texto do Dashboard geral para a Claudia e o resumo semanal). */
export function costControlPortfolioText(total: CostControlPortfolio): string {
  const share = costVarianceShare(total.variance, total.budget);
  const names = (works: readonly PortfolioWork[]) => works.map(work => work.code || work.name).join(', ');
  return [
    `${total.works} ${total.works === 1 ? 'obra' : 'obras'}`,
    `orçado ${costMoneyShort(total.budget)}`,
    `realizado ${costMoneyShort(total.actualAtCut)} até o corte (${costMoneyShort(total.actual)} até a leitura)`,
    `comprometido ${costMoneyShort(total.committed)}`,
    `saldo do comprometido ${costCommittedBalanceShort(total)}`,
    `tendência ${costMoneyShort(total.forecast)} (desvio ${costSignedMoney(total.variance)}${share ? `, ${share} do orçado` : ''})`,
    total.overrun.length ? `com estouro: ${names(total.overrun)}` : 'nenhuma com estouro',
    total.overBudgetItems !== null ? costOverBudgetText(total.overBudgetItems) : '',
    total.stale.length ? `medição de corte velha: ${names(total.stale)}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Rodapé comum: de onde vêm os números. */
export const COST_SOURCE_NOTE =
  'Orçado = orçamento atual do Sienge; realizado = títulos emitidos (nota, medição de contrato, recibo, fatura, guia) e comprometido = previsões financeiras de contratos e pedidos, das parcelas do contas a pagar apropriadas; tudo ligado aos pacotes da Linha de Balanço pela mesma ligação da visão Custos (aba 1.1). Valores nominais, sem INCC.';
