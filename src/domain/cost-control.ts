/** Controle de custos da obra (aba 2.1, grupo "2 · Custo", 19/12/2026, pedido do usuário). Tudo puro: recebe a Linha
 * de Balanço atual, a última leitura do Sienge (`CostReading`) e o dia de hoje, e monta o que a tela, o e-mail e a
 * foto semanal mostram. As regras aprovadas estão numeradas no cabeçalho de `cost-control-types.ts`; aqui fica COMO
 * cada uma vira conta.
 *
 * Ligação (de-para): as linhas de `LobData.costs` com código, agrupadas pelo código ("UC5 02.001.003.002"). Um
 * código cujas linhas caem em 10 ou mais pacotes, todas com pacote, é INDIRETO (regra 5): o item inteiro vai para o
 * bloco de indiretos, por mais que a ligação o reparta. Linha sem pacote vai para "Fora dos pacotes" (regra 9), e
 * também a linha de um pacote que não existe mais na Linha de Balanço (serviço apagado): o dinheiro não some. O
 * valor gravado na ligação serve só de PESO para repartir; o orçado vem sempre do orçamento ATUAL do Sienge.
 *
 * Alvo de um item do Sienge (unidade construtiva + código da EAP), na ordem: o código exato da ligação; senão o
 * ancestral mais longo ("UC5 02.001" serve "UC5 02.001.003.002", item que o Sienge criou embaixo de um já ligado);
 * senão todos os descendentes ("UC5 02" reparte entre os "UC5 02.…" ligados); senão nenhum, e o valor vai para
 * "Sem pacote" (regra 9). A repartição entre as linhas do alvo é proporcional ao valor de cada linha na ligação;
 * com soma zero, em partes iguais.
 *
 * Os itens do detalhe (regra 8) são os itens do SIENGE, pelo código em que o dinheiro está (o da folha do orçamento
 * ou o da apropriação), com a descrição do orçamento atual, senão a da apropriação, senão a da ligação: é o que o
 * engenheiro encontra no Sienge, mesmo quando a ligação está num agrupador acima.
 *
 * Dinheiro somado sem arredondar e arredondado a centavos só no fim, em cada linha e em cada total: o total sai da
 * soma sem arredondar (o realizado total bate com o do Sienge no centavo), e por isso a soma das linhas mostradas
 * pode diferir dele em centavos, como em qualquer relatório com repartição. */
import { costBudgetTree, costTrend, emptyBudgetTree, type CostBudgetRouting } from './cost-budget-tree';
import {
  COST_RULES,
  type CostAppropriation,
  type CostBudgetItemLink,
  type CostBucket,
  type CostControlReport,
  type CostDocumentShare,
  type CostIndirectBucket,
  type CostItemShare,
  type CostPackageAlert,
  type CostPackageRow,
  type CostReading,
  type CostSnapshotSummary,
  type CostTotals,
  type CostTrendRule,
} from './cost-control-types';
import {
  addMonths,
  closedMeasurements,
  lobSpan,
  measuredPercents,
  openMeasurement,
  physicalProgress,
  type LobActivity,
  type LobCostItem,
  type LobData,
  type LobId,
  type LobService,
  type LocalDate,
} from './lob';
import { daysBetween } from './long-term-plan';
import { siengeCode } from './sienge-budget';

/** O mesmo mês médio de `monthsBetween` (lob.ts): dias corridos ÷ 30,4375. */
const DAYS_PER_MONTH = 30.4375;
/** Meio centavo: abaixo disso o valor é zero (sobra de ponto flutuante da repartição). */
const HALF_CENT = 0.005;

// ─── Textos ─────────────────────────────────────────────────────────────────────

const pct = (fraction: number) => `${(fraction * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/** Como a tendência do pacote foi calculada (regra 4), para a coluna "Regra" e o e-mail. */
export const COST_TREND_RULE_LABEL: Record<CostTrendRule, string> = {
  concluido: 'Concluído: realizado + comprometido',
  medido: 'Realizado ÷ % medido',
  'medido-sem-realizado': 'Medido sem realizado até o corte: o maior entre orçado e realizado + comprometido',
  'pouco-medido': `Medido abaixo de ${pct(COST_RULES.measuredMin)}: o maior entre orçado e realizado + comprometido`,
  'sem-medicao': 'Sem medição: o maior entre orçado e realizado + comprometido',
};

/** Selo do aviso na linha do pacote. */
export const COST_ALERT_LABEL: Record<CostPackageAlert, string> = {
  'saldo-maior-que-falta': 'Saldo maior que o que falta',
  'contratado-acima-do-orcado': 'Contratado acima do orçado',
  'gasto-sem-medicao': 'Gasto sem medição',
};

/** Explicação do aviso (dica do selo, e-mail e manual da Claudia). */
export const COST_ALERT_HINT: Record<CostPackageAlert, string> = {
  'saldo-maior-que-falta': `O comprometido passa do que falta executar pelo orçado (orçado × (1 − % medido)), com ${pct(COST_RULES.committedTolerance)} de folga.`,
  'contratado-acima-do-orcado': `Realizado + comprometido já passa do orçado, com ${pct(COST_RULES.committedTolerance)} de folga.`,
  'gasto-sem-medicao': `Há realizado acima de ${pct(COST_RULES.noMeasurementSpendMin)} do orçado, mas nada medido na data de corte.`,
};

// ─── Ligação e alvo ─────────────────────────────────────────────────────────────

/** Um código da ligação: as linhas de `LobData.costs` com ele e se é indireto. */
export interface CostLink {
  code: string;
  rows: LobCostItem[];
  indirect: boolean;
}
/** A ligação inteira, por código. */
export type CostLinkage = Map<string, CostLink>;

/** Código como a ligação e o Sienge escrevem, sem espaços sobrando ("UC5  02.001 " → "UC5 02.001"). */
const normalizeCode = (code: string | undefined | null) => (code ?? '').replace(/\s+/g, ' ').trim();

/** Regra 5: as linhas de UM código são indiretas quando caem em 10 ou mais pacotes distintos e todas têm pacote. Uma
 * linha sem pacote tira o código dos indiretos: é parte "fora dos pacotes", e a repartição segue linha a linha. */
export function isIndirectCode(rows: readonly Pick<LobCostItem, 'serviceId'>[]): boolean {
  if (!rows.length || rows.some(r => !r.serviceId)) return false;
  return new Set(rows.map(r => r.serviceId)).size >= COST_RULES.indirectMinPackages;
}

/** Ligação a partir dos itens de custo da Linha de Balanço; linha sem código fica de fora (o orçado vem do Sienge,
 * então um valor digitado à mão, sem código, não tem como receber orçado nem apropriação). */
export function costLinkage(costs: readonly LobCostItem[]): CostLinkage {
  const linkage: CostLinkage = new Map();
  for (const row of costs) {
    const code = normalizeCode(row.code);
    if (!code) continue;
    const link = linkage.get(code) ?? { code, rows: [], indirect: false };
    link.rows.push(row);
    linkage.set(code, link);
  }
  for (const link of linkage.values()) link.indirect = isIndirectCode(link.rows);
  return linkage;
}

export type CostTargetKind = 'exato' | 'ancestral' | 'descendentes';
export interface CostTarget {
  kind: CostTargetKind;
  /** Códigos da ligação que recebem o valor (um só, salvo nos descendentes). */
  codes: string[];
}

/** Para onde vai um item do Sienge na ligação: o código exato, o ancestral mais longo ou todos os descendentes; nulo
 * quando a ligação não alcança o item ("Sem pacote"). Ancestral e descendente só dentro da mesma unidade construtiva
 * e por segmento inteiro da EAP: "UC5 02.001" não é ancestral de "UC5 02.0011". */
export function costTargetCodes(linkage: ReadonlyMap<string, unknown>, sheetId: number, wbsCode: string): CostTarget | null {
  const wbs = normalizeCode(wbsCode);
  const exact = siengeCode(sheetId, wbs);
  if (linkage.has(exact)) return { kind: 'exato', codes: [exact] };
  const parts = wbs.split('.');
  for (let n = parts.length - 1; n >= 1; n--) {
    const ancestor = siengeCode(sheetId, parts.slice(0, n).join('.'));
    if (linkage.has(ancestor)) return { kind: 'ancestral', codes: [ancestor] };
  }
  const prefix = `${exact}.`;
  const descendants = [...linkage.keys()].filter(code => code.startsWith(prefix)).sort();
  return descendants.length ? { kind: 'descendentes', codes: descendants } : null;
}

// ─── Acumuladores ───────────────────────────────────────────────────────────────

interface ItemAcc {
  budget: number;
  actual: number;
  committed: number;
}
interface Acc {
  budget: number;
  actual: number;
  actualAtCut: number;
  committed: number;
  items: Map<string, ItemAcc>;
  documents: Map<string, CostDocumentShare>;
}
const newAcc = (): Acc => ({ budget: 0, actual: 0, actualAtCut: 0, committed: 0, items: new Map(), documents: new Map() });

/** Uma fatia de um item do Sienge: o bloco que recebe e a fração do valor. */
interface Share {
  acc: Acc;
  fraction: number;
}

const money = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
};
/** Índice (IDC) com quatro casas: a tela mostra duas, a foto semanal não guarda sobra de ponto flutuante. */
const ratio = (value: number) => Math.round(value * 1e4) / 1e4;
const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);

function itemOf(acc: Acc, code: string): ItemAcc {
  let item = acc.items.get(code);
  if (!item) acc.items.set(code, (item = { budget: 0, actual: 0, committed: 0 }));
  return item;
}

function addDocument(acc: Acc, a: CostAppropriation, amount: number) {
  const key = `${a.kind}|${a.document}|${a.creditor}|${a.date}`;
  const doc = acc.documents.get(key);
  if (doc) doc.amount += amount;
  else
    acc.documents.set(key, {
      kind: a.kind,
      document: a.document,
      documentName: a.documentName,
      creditor: a.creditor,
      date: a.date,
      amount,
    });
}

/** Itens do detalhe: por código do Sienge, do maior orçado ao menor; sem nada que arredonde a centavo, fora. */
function itemShares(acc: Acc, describe: (code: string) => string): CostItemShare[] {
  return [...acc.items]
    .map(([code, item]) => ({
      code,
      description: describe(code),
      budget: money(item.budget),
      actual: money(item.actual),
      committed: money(item.committed),
    }))
    .filter(i => i.budget !== 0 || i.actual !== 0 || i.committed !== 0)
    .sort((a, b) => b.budget - a.budget || b.actual + b.committed - (a.actual + a.committed) || a.code.localeCompare(b.code));
}

/** Documentos do detalhe: todos, do maior valor ao menor (a tela pagina). */
function documentShares(acc: Acc): CostDocumentShare[] {
  return [...acc.documents.values()]
    .map(d => ({ ...d, amount: money(d.amount) }))
    .filter(d => d.amount !== 0)
    .sort((a, b) => b.amount - a.amount || b.date.localeCompare(a.date) || a.document.localeCompare(b.document));
}

// ─── Regra 4: tendência e avisos do pacote ──────────────────────────────────────

/** Avisos do pacote. "Saldo maior que o que falta" e "contratado acima do orçado" podem vir juntos e dizem coisas
 * diferentes: o primeiro olha o comprometido contra o que falta executar (depende do % medido), o segundo o total
 * contratado contra o orçado inteiro (não depende da medição). Com o realizado igual ao valor agregado eles coincidem;
 * com o realizado acima, só o segundo avisa; com o realizado abaixo (pacote faturado atrasado), só o primeiro. A folga
 * de 5% do orçado vale para os dois; no pacote sem orçado, qualquer valor contratado já passa do orçado. */
function packageAlerts(m: { budget: number; actual: number; committed: number }, measured: number): CostPackageAlert[] {
  const alerts: CostPackageAlert[] = [];
  const tolerance = COST_RULES.committedTolerance * m.budget;
  if (m.budget > 0 && m.committed > m.budget * (1 - measured) + tolerance + HALF_CENT) alerts.push('saldo-maior-que-falta');
  if (m.actual + m.committed > m.budget + tolerance + HALF_CENT) alerts.push('contratado-acima-do-orcado');
  // Compra antecipada miúda (até 2% do orçado) não avisa; pacote sem orçado avisa com qualquer realizado.
  if (measured === 0 && m.actual > Math.max(COST_RULES.noMeasurementSpendMin * m.budget, 0) + HALF_CENT) alerts.push('gasto-sem-medicao');
  return alerts;
}

/** % medido (0 a 1) dos blocos de um pacote, ponderado pela duração (marco pesa zero). Seis casas para tirar a sobra
 * de ponto flutuante antes de comparar com os limites da regra 4 (10% e 99,9%). */
function measuredOf(activities: LobActivity[] | undefined, percents: Record<LobId, number>): number {
  if (!activities?.length) return 0;
  return Math.round((physicalProgress(activities, percents) ?? 0) * 1e4) / 1e6;
}

// ─── Regra 5: indiretos pelo tempo ──────────────────────────────────────────────

const monthOf = (date: LocalDate) => date.slice(0, 7);
const shiftMonth = (month: string, months: number) => monthOf(addMonths(`${month}-01`, months));

/** Série mensal do realizado indireto, sem buracos (mês sem título entra com zero), do primeiro ao último mês. */
function monthlySeries(byMonth: Map<string, number>): { month: string; amount: number }[] {
  const months = [...byMonth.keys()].sort();
  if (!months.length) return [];
  const series: { month: string; amount: number }[] = [];
  for (let m = months[0]; m <= months[months.length - 1]; m = shiftMonth(m, 1)) series.push({ month: m, amount: byMonth.get(m) ?? 0 });
  return series;
}

/** Tendência dos indiretos pelo tempo (regra 5):
 *
 *   média mensal = realizado dos últimos 3 meses FECHADOS antes do mês da data de corte (sem medição, do mês de hoje)
 *                  ÷ quantos desses meses entram. Mês sem título conta como zero, mas só entram os meses a partir do
 *                  primeiro com realizado indireto (o início da obra não puxa a média para baixo); sem realizado
 *                  indireto nenhum, a partir do mês de início do cronograma (obra andando sem indireto é o aviso).
 *   tendência    = realizado até o corte + média mensal × meses que faltam (do corte ao término do cronograma da
 *                  Linha de Balanço), nunca abaixo do realizado até hoje + comprometido.
 *   orçado/mês   = orçado ÷ meses do cronograma (do início ao término, dias corridos ÷ 30,4375).
 *   aviso        = média mensal abaixo da metade do orçado por mês (indireto talvez apropriado em outro lugar).
 *
 * Sem cronograma ou sem nenhum mês fechado que entre na média (corte no primeiro mês da obra), não há base para
 * projetar: a tendência fica no maior entre o orçado e o realizado + comprometido, como nos outros blocos, e não avisa. */
function indirectTrend(acc: Acc, byMonth: Map<string, number>, span: { start: LocalDate; finish: LocalDate } | null, reference: LocalDate) {
  const contracted = acc.actual + acc.committed;
  const scheduleMonths = span ? (daysBetween(span.start, span.finish) + 1) / DAYS_PER_MONTH : 0;
  const monthlyBudget = scheduleMonths > 0 ? acc.budget / scheduleMonths : 0;
  const monthsRemaining = span ? Math.max(0, daysBetween(reference, span.finish) / DAYS_PER_MONTH) : 0;

  const withSpend = [...byMonth].filter(([, amount]) => Math.abs(amount) >= HALF_CENT).map(([month]) => month);
  const firstMonth = withSpend.length ? withSpend.sort()[0] : span ? monthOf(span.start) : null;
  const refMonth = monthOf(reference);
  const months: string[] = [];
  for (let k = 1; k <= COST_RULES.indirectAverageMonths; k++) {
    const month = shiftMonth(refMonth, -k);
    if (firstMonth && month >= firstMonth) months.push(month);
  }
  const monthlyAverage = months.length ? sum(months.map(m => byMonth.get(m) ?? 0)) / months.length : 0;

  const projects = !!span && months.length > 0;
  const forecast = projects ? Math.max(acc.actualAtCut + monthlyAverage * monthsRemaining, contracted) : Math.max(acc.budget, contracted);
  const lowBurn = projects && monthlyBudget > 0 && monthlyAverage < monthlyBudget / 2;
  return { forecast, monthlyBudget, monthsRemaining, monthlyAverage, lowBurn };
}

// ─── Relatório ──────────────────────────────────────────────────────────────────

const zeroTotals = (): CostTotals => ({
  budget: 0,
  actualAtCut: 0,
  actual: 0,
  committed: 0,
  earned: 0,
  cpi: null,
  forecast: 0,
  variance: 0,
});
const emptyBucket = (): CostBucket => ({
  budget: 0,
  actualAtCut: 0,
  actual: 0,
  committed: 0,
  forecast: 0,
  variance: 0,
  items: [],
  documents: [],
});

/** Bloco entregue, com a tendência já calculada (dinheiro arredondado aqui). */
function bucketOf(acc: Acc, forecast: number, describe: (code: string) => string): CostBucket {
  const budget = money(acc.budget);
  const rounded = money(forecast);
  return {
    budget,
    actualAtCut: money(acc.actualAtCut),
    actual: money(acc.actual),
    committed: money(acc.committed),
    forecast: rounded,
    variance: money(rounded - budget),
    items: itemShares(acc, describe),
    documents: documentShares(acc),
  };
}

/** A tela 2.1 inteira, montada na hora com a Linha de Balanço atual e a última leitura do Sienge. Sem leitura, só a
 * data de corte e o cronograma (a tela mostra o botão "Atualizar do Sienge"), com dinheiro zero e nenhum pacote. */
export function costControlReport(input: { lob: LobData; reading: CostReading | null; today: LocalDate }): CostControlReport {
  const { lob, reading, today } = input;

  // Regra 3 e regra 6: data de corte = última medição fechada.
  const closed = closedMeasurements(lob.measurements);
  const last = closed.length ? closed[closed.length - 1] : undefined;
  const cutDate = last?.date ?? null;
  const measurementAgeDays = cutDate ? daysBetween(cutDate, today) : null;
  const span = lobSpan(lob.activities, lob.calendar);
  const schedule = span ? { start: span.start, finish: span.finish } : null;

  const openRound = openMeasurement(lob.measurements);
  const header = {
    readAt: reading?.readAt ?? null,
    cutDate,
    measurementNumber: last?.number ?? null,
    measurementAgeDays,
    measurementStale: measurementAgeDays !== null && measurementAgeDays > COST_RULES.staleMeasurementDays,
    openMeasurementNumber: openRound?.number ?? null,
    openMeasurementDate: openRound?.date ?? null,
    scheduleStart: schedule?.start ?? null,
    scheduleFinish: schedule?.finish ?? null,
  };
  if (!reading) {
    return {
      hasReading: false,
      ...header,
      totals: zeroTotals(),
      packages: [],
      indirect: { ...emptyBucket(), monthly: [], monthlyAverage: 0, monthlyBudget: 0, monthsRemaining: 0, lowBurn: false },
      outside: emptyBucket(),
      unlinked: emptyBucket(),
      alertCount: 0,
      budgetTree: emptyBudgetTree(),
    };
  }

  const linkage = costLinkage(lob.costs);
  const services = new Map<LobId, LobService>(lob.services.map(s => [s.id, s]));
  const packageAccs = new Map<LobId, Acc>();
  const indirect = newAcc();
  const outside = newAcc();
  const unlinked = newAcc();
  const indirectByMonth = new Map<string, number>();

  const packageAcc = (serviceId: LobId) => {
    let acc = packageAccs.get(serviceId);
    if (!acc) packageAccs.set(serviceId, (acc = newAcc()));
    return acc;
  };

  // Regras 2, 5 e 9: cada item do Sienge vira fatias pelos blocos que o recebem (memorizado por código).
  const routes = new Map<string, Share[]>();
  const route = (sheetId: number, wbsCode: string): Share[] => {
    const key = siengeCode(sheetId, normalizeCode(wbsCode));
    const cached = routes.get(key);
    if (cached) return cached;
    const target = costTargetCodes(linkage, sheetId, wbsCode);
    let shares: Share[];
    if (!target) shares = [{ acc: unlinked, fraction: 1 }];
    else {
      const rows = target.codes.flatMap(code => {
        const link = linkage.get(code)!;
        return link.rows.map(row => ({ row, indirect: link.indirect }));
      });
      const weight = sum(rows.map(r => r.row.amount));
      shares = rows.map(({ row, indirect: isIndirect }) => ({
        acc: isIndirect ? indirect : row.serviceId && services.has(row.serviceId) ? packageAcc(row.serviceId) : outside,
        fraction: weight > 0 ? row.amount / weight : 1 / rows.length,
      }));
    }
    routes.set(key, shares);
    return shares;
  };

  // Descrição do item do detalhe: orçamento atual → apropriação → ligação.
  const budgetNames = new Map<string, string>();
  const appropriationNames = new Map<string, string>();

  // Regra 2 (orçado): o orçamento ATUAL do Sienge, folha a folha.
  for (const line of reading.budget) {
    const code = siengeCode(line.sheetId, normalizeCode(line.wbsCode));
    if (line.description && !budgetNames.has(code)) budgetNames.set(code, line.description);
    for (const { acc, fraction } of route(line.sheetId, line.wbsCode)) {
      const value = line.amount * fraction;
      acc.budget += value;
      itemOf(acc, code).budget += value;
    }
  }

  // Regras 2 e 3 (realizado e comprometido): as parcelas apropriadas; o realizado até o corte entra no IDC.
  for (const a of reading.appropriations) {
    const code = siengeCode(a.sheetId, normalizeCode(a.wbsCode));
    if (a.itemName && !appropriationNames.has(code)) appropriationNames.set(code, a.itemName);
    const realizado = a.kind === 'realizado';
    const atCut = !cutDate || a.date <= cutDate;
    for (const { acc, fraction } of route(a.sheetId, a.wbsCode)) {
      const value = a.amount * fraction;
      const item = itemOf(acc, code);
      if (realizado) {
        acc.actual += value;
        if (atCut) acc.actualAtCut += value;
        item.actual += value;
        if (acc === indirect) indirectByMonth.set(monthOf(a.date), (indirectByMonth.get(monthOf(a.date)) ?? 0) + value);
      } else {
        acc.committed += value;
        item.committed += value;
      }
      addDocument(acc, a, value);
    }
  }

  const describe = (code: string) =>
    budgetNames.get(code) ?? appropriationNames.get(code) ?? linkage.get(code)?.rows.find(r => r.description)?.description ?? '';

  // Regra 4: % medido de cada pacote no corte, e na medição aberta por cima do fechado (só para mostrar).
  const activitiesOf = new Map<LobId, LobActivity[]>();
  for (const a of lob.activities) {
    const list = activitiesOf.get(a.serviceId);
    if (list) list.push(a);
    else activitiesOf.set(a.serviceId, [a]);
  }
  const closedPercents = cutDate ? measuredPercents(lob.measurements, lob.items, cutDate) : {};
  const open = openMeasurement(lob.measurements);
  const openPercents = open
    ? { ...closedPercents, ...Object.fromEntries(lob.items.filter(i => i.measurementId === open.id).map(i => [i.activityId, i.value])) }
    : null;

  const packages: CostPackageRow[] = [];
  // Valores sem arredondar de cada linha entregue, para os totais (pacotes primeiro, depois os blocos).
  type Raw = { budget: number; actualAtCut: number; actual: number; committed: number; forecast: number };
  const raw: Raw[] = [];
  const rawOf = (acc: Acc, forecast: number): Raw => ({
    budget: acc.budget,
    actualAtCut: acc.actualAtCut,
    actual: acc.actual,
    committed: acc.committed,
    forecast,
  });
  let directEarned = 0;
  let directAtCut = 0;
  let directBudget = 0;
  for (const service of [...lob.services].sort((a, b) => a.orderIndex - b.orderIndex)) {
    const acc = packageAccs.get(service.id);
    if (!acc) continue;
    const activities = activitiesOf.get(service.id);
    const measured = cutDate ? measuredOf(activities, closedPercents) : 0;
    const { rule, forecast } = costTrend(acc, measured);
    const bucket = bucketOf(acc, forecast, describe);
    // Pacote sem dinheiro nenhum (marco, serviço fora do orçamento) não entra na tabela.
    if (bucket.budget === 0 && bucket.actual === 0 && bucket.committed === 0) continue;
    const earned = acc.budget * measured;
    raw.push(rawOf(acc, forecast));
    directEarned += earned;
    directAtCut += acc.actualAtCut;
    directBudget += acc.budget;
    packages.push({
      serviceId: service.id,
      name: service.name,
      color: service.color,
      budget: bucket.budget,
      actualAtCut: bucket.actualAtCut,
      actual: bucket.actual,
      committed: bucket.committed,
      measured,
      measuredOpen: openPercents ? measuredOf(activities, openPercents) : null,
      earned: money(earned),
      cpi: earned > 0 && acc.actualAtCut > 0 ? ratio(earned / acc.actualAtCut) : null,
      forecast: bucket.forecast,
      variance: bucket.variance,
      rule,
      alerts: packageAlerts(acc, measured),
      items: bucket.items,
      documents: bucket.documents,
    });
  }

  const reference = cutDate ?? today;
  const trend = indirectTrend(indirect, indirectByMonth, schedule, reference);
  const indirectBucket: CostIndirectBucket = {
    ...bucketOf(indirect, trend.forecast, describe),
    monthly: monthlySeries(indirectByMonth).map(m => ({ month: m.month, amount: money(m.amount) })),
    monthlyAverage: money(trend.monthlyAverage),
    monthlyBudget: money(trend.monthlyBudget),
    monthsRemaining: Math.round(trend.monthsRemaining * 100) / 100,
    lowBurn: trend.lowBurn,
  };
  // Regra 9: fora dos pacotes e sem pacote não têm medição nem tempo: o maior entre orçado e realizado + comprometido.
  const outsideForecast = Math.max(outside.budget, outside.actual + outside.committed);
  const unlinkedForecast = Math.max(unlinked.budget, unlinked.actual + unlinked.committed);
  raw.push(rawOf(indirect, trend.forecast), rawOf(outside, outsideForecast), rawOf(unlinked, unlinkedForecast));

  // Totais: todos os blocos; valor agregado e IDC só dos pacotes diretos.
  const total = (field: keyof Raw) => sum(raw.map(r => r[field]));
  const totals: CostTotals = {
    budget: money(total('budget')),
    actualAtCut: money(total('actualAtCut')),
    actual: money(total('actual')),
    committed: money(total('committed')),
    earned: money(directEarned),
    cpi: directEarned > 0 && directAtCut > 0 ? ratio(directEarned / directAtCut) : null,
    forecast: money(total('forecast')),
    variance: money(total('forecast') - total('budget')),
  };

  // Visão "Por linha do orçamento" (V1.40.1): cada item com o pacote da ligação e o % físico pela medição dos pacotes.
  const workPhysical = cutDate && directBudget > 0 ? Math.round((directEarned / directBudget) * 1e6) / 1e6 : null;
  const serviceMeasured = new Map<LobId, number>();
  const measuredOfService = (id: LobId) => {
    let value = serviceMeasured.get(id);
    if (value === undefined) serviceMeasured.set(id, (value = measuredOf(activitiesOf.get(id), closedPercents)));
    return value;
  };
  const routing = (sheetId: number, wbsCode: string): CostBudgetRouting => {
    const target = costTargetCodes(linkage, sheetId, wbsCode);
    if (!target) return { link: { kind: 'sem-pacote', packages: [], count: 0 }, physical: null };
    const rows = target.codes.flatMap(code => {
      const link = linkage.get(code)!;
      return link.rows.map(row => ({ row, indirect: link.indirect }));
    });
    const weight = sum(rows.map(r => r.row.amount));
    const hit = new Set<LobId>();
    let indirectRows = false;
    let measuredWeight = 0;
    let measuredSum = 0;
    for (const { row, indirect: isIndirect } of rows) {
      const share = weight > 0 ? row.amount / weight : 1 / rows.length;
      if (isIndirect) {
        indirectRows = true;
        if (row.serviceId) hit.add(row.serviceId);
        if (workPhysical !== null) {
          measuredWeight += share;
          measuredSum += share * workPhysical;
        }
      } else if (row.serviceId && services.has(row.serviceId)) {
        hit.add(row.serviceId);
        if (cutDate) {
          measuredWeight += share;
          measuredSum += share * measuredOfService(row.serviceId);
        }
      }
    }
    const physical = measuredWeight > 0 ? measuredSum / measuredWeight : null;
    let link: CostBudgetItemLink;
    if (indirectRows) link = { kind: 'indireto', packages: [], count: hit.size };
    else if (hit.size) {
      const list = [...hit]
        .map(id => services.get(id)!)
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map(service => ({ serviceId: service.id, name: service.name, color: service.color }));
      link = { kind: 'pacote', packages: list, count: list.length };
    } else link = { kind: 'fora', packages: [], count: 0 };
    return { link, physical };
  };

  return {
    hasReading: true,
    ...header,
    totals,
    packages,
    indirect: indirectBucket,
    outside: bucketOf(outside, outsideForecast, describe),
    unlinked: bucketOf(unlinked, unlinkedForecast, describe),
    alertCount: packages.filter(p => p.alerts.length > 0).length,
    budgetTree: costBudgetTree({ reading, cutDate, workPhysical, routing }),
  };
}

/** O resumo que fica da foto semanal (gráfico da tendência semana a semana); nulo sem leitura do Sienge. */
export function snapshotSummary(report: CostControlReport, takenOn: LocalDate): CostSnapshotSummary | null {
  if (!report.hasReading || !report.readAt) return null;
  return {
    takenOn,
    readAt: report.readAt,
    cutDate: report.cutDate,
    measurementNumber: report.measurementNumber,
    totals: { ...report.totals },
    packages: report.packages.map(p => ({
      serviceId: p.serviceId,
      budget: p.budget,
      actual: p.actual,
      committed: p.committed,
      measured: p.measured,
      forecast: p.forecast,
    })),
    indirect: {
      budget: report.indirect.budget,
      actual: report.indirect.actual,
      committed: report.indirect.committed,
      forecast: report.indirect.forecast,
    },
    overBudgetItems: report.budgetTree.overBudgetItems,
  };
}
