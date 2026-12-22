/** Índice de desempenho de prazo (IDP) da Linha de Balanço, ponderado por custo (11/11/2026, modelo
 * aprovado "IDP na Linha de Balanço", com a mudança pedida pelo usuário: a apropriação dos custos é
 * uma tela própria, por pacote de serviço). Tudo puro, a partir de `LobData`.
 *
 * Regras do modelo (numeração do modelo publicado):
 *  1. IDP = % físico real ÷ % físico planejado, na mesma data, com os mesmos blocos e o mesmo peso.
 *     Com o peso por custo, é o índice do valor agregado (valor agregado ÷ valor planejado).
 *  3. A data é a da última medição fechada; a medição aberta não conta.
 *  4. O planejado sai SEMPRE de uma linha de base: a escolhida; sem escolha, a de referência (cadeado);
 *     sem referência, a manual mais recente. Obra sem linha de base manual não tem IDP (`no-baseline`,
 *     22/12/2026). Bloco que não está na linha de base FICA FORA DO IDP (22/12/2026, decisão do usuário: "tirar
 *     esses blocos do cálculo do IDP"): sai do real e do planejado, e o IDP sobre o previsto usa os mesmos
 *     blocos. O avanço físico da obra (cartão "Avanço físico", Curva S, PDF da medição) continua com eles.
 *     Antes, o bloco fora da linha de base entrava pelas datas atuais.
 *  5. Custo por pacote de serviço (soma dos itens apropriados), repartido entre os blocos do pacote
 *     pela duração.
 *  6. (22/12/2026, regra do usuário: "os pesos vêm do valor orçado do serviço; caso não tenha orçamento
 *     para a obra, vêm da duração") O peso é o custo sempre que a obra tem orçamento apropriado a algum
 *     pacote com blocos (soma acima de zero). Pacote com blocos e sem orçamento próprio pesa só a parte
 *     dele no indireto (zero sem indireto). Só a obra sem orçamento apropriado (nenhum item em pacote com
 *     blocos, ou todos somando zero) é pesada pela duração. Antes (11/11), um único pacote sem custo
 *     levava a obra inteira para a duração.
 *
 * Custo indireto (15/12/2026, pedido do Gabriel Andrade, regra do usuário "como no Agilean"): o item sem
 * pacote (não apropriado) é o custo indireto da obra e entra no peso repartido em PARTES IGUAIS entre os
 * pacotes com blocos; dentro do pacote, pela duração dos blocos, como o custo próprio. Antes ele ficava
 * de fora do peso, o que equivalia a reparti-lo na proporção do custo apropriado. O indireto sozinho não
 * faz a obra ter orçamento: sem nada apropriado aos pacotes, o peso segue a duração (regra 6). Item num
 * pacote sem blocos continua fora.
 *  7. Um peso só na aba: o avanço físico, o previsto até hoje, a curva das Medições e o IDP usam o
 *     mesmo `LobWeights`.
 * 10. Faixas: 1,00 ou mais verde; 0,90 a 0,99 amarelo; abaixo de 0,90 vermelho, pelo número mostrado
 *     (duas casas).
 * 11. Sem medição fechada ou sem nada planejado até a data, não há IDP.
 *
 * IDP sobre o previsto (12/12/2026, pedido do usuário: "o IDP deve calcular sempre em cima da linha de base;
 * até seria legal ter um IDP em relação ao previsto"): cada ponto traz também o real ÷ o previsto pelo
 * cronograma ATUAL na mesma data, com os mesmos blocos e o mesmo peso (`current`, `idpCurrent`). O IDP
 * principal continua sendo o da linha de base. O cronograma atual é o de hoje (o sistema não guarda o
 * cronograma de cada data), então nas medições antigas, já reprogramadas, o segundo índice tende a 1.
 *
 * O previsto conta dias úteis pelo calendário da obra (`data.calendar`, 23/11/2026); sem ele, segunda
 * a sexta.
 *
 * Marco (16/12/2026, pedido da Giovanna, regra 20 do modelo): bloco de duração zero, peso zero no avanço físico,
 * no previsto, no IDP e na Curva S, nos dois modos de peso (`lobWeights`). */
import {
  closedMeasurements,
  measuredPercents,
  physicalProgress,
  plannedPercent,
  type LobActivity,
  type LobBaseline,
  type LobBaselineEntry,
  type LobCalendar,
  type LobCostItem,
  type LobData,
  type LobId,
  type LobMeasurement,
  type LobService,
  type LocalDate,
} from './lob';

// ─── Valores em reais ───────────────────────────────────────────────────────────

const cents = (value: number) => Math.round(value * 100) / 100;

/** Lê um valor em reais digitado ou colado do Excel: "R$ 1.234.567,89", "1234567,89", "1.500"
 * (mil e quinhentos), "1500.5", "(1.234,00)" e "-" (vazio). Devolve `null` para vazio e `NaN` para
 * texto que não é número. Ponto seguido de exatamente três dígitos é separador de milhar, como no
 * Brasil; vírgula é sempre a casa decimal, a menos que venha antes de um ponto ("1,234.56"). */
export function parseMoney(input: unknown): number | null {
  if (typeof input === 'number') return Number.isFinite(input) ? input : NaN;
  if (typeof input !== 'string') return null;
  let text = input.replace(/ /g, ' ').trim();
  if (!text || text === '-' || text === '—') return null;
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  text = text.replace(/r\$/i, '').replace(/\s+/g, '');
  if (text.startsWith('-')) {
    negative = !negative;
    text = text.slice(1);
  }
  if (!/^[\d.,]+$/.test(text)) return NaN;
  const lastComma = text.lastIndexOf(','),
    lastDot = text.lastIndexOf('.');
  let normalized: string;
  if (lastComma >= 0 && lastDot > lastComma)
    normalized = text.replace(/,/g, ''); // 1,234.56
  else if (lastComma >= 0)
    normalized = text.replace(/\./g, '').replace(',', '.'); // 1.234,56
  else if (lastDot >= 0) {
    const parts = text.split('.');
    // "1.500" e "1.234.567": milhar; "1500.5" e "12.75": decimal.
    normalized = parts.length > 2 || parts[parts.length - 1].length === 3 ? parts.join('') : text;
  } else normalized = text;
  if ((normalized.match(/\./g) ?? []).length > 1 || normalized.includes(',')) return NaN;
  const value = Number(normalized);
  if (!Number.isFinite(value)) return NaN;
  return negative ? -value : value;
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "R$ 1.234.567,89". */
export const formatMoney = (value: number) => brl.format(value);
/** "1.234.567,89", para campo de digitação. */
export const formatMoneyInput = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ─── Custo por pacote e peso ────────────────────────────────────────────────────

/** Custo de cada pacote: soma dos itens apropriados a ele. Pacote sem item fica fora do mapa (sem
 * custo informado); um item de valor zero põe o pacote no mapa com zero. */
export function serviceCosts(costs: readonly LobCostItem[]): Map<LobId, number> {
  const result = new Map<LobId, number>();
  for (const item of costs) {
    if (!item.serviceId) continue;
    result.set(item.serviceId, cents((result.get(item.serviceId) ?? 0) + item.amount));
  }
  return result;
}

export type LobWeighting = 'cost' | 'duration';
export interface LobWeights {
  mode: LobWeighting;
  /** Por que ficou na duração (regra 6, 22/12/2026): nenhum pacote com blocos tem orçamento próprio
   * (`missing`), ou os que têm somam zero (`zero`). */
  fallback?: 'missing' | 'zero';
  /** Peso de cada bloco: custo do pacote × duração do bloco ÷ duração somada do pacote, ou a duração. */
  weight: Map<LobId, number>;
  /** Pacotes com ao menos um bloco, na ordem da obra (marco não conta como bloco, 16/12/2026). */
  servicesWithBlocks: LobId[];
  /** Pacotes com blocos e sem item de custo próprio, na ordem da obra. No peso por custo eles pesam só a
   * parte do indireto (zero sem indireto); a tela de custos os aponta para apropriar. */
  missingServiceIds: LobId[];
  /** Custo apropriado aos pacotes com blocos (zero quando nenhum tem custo), sem o indireto. */
  totalCost: number;
  /** Custo indireto: a soma dos itens sem pacote (ou de pacote que não existe mais), 15/12/2026. */
  indirectCost: number;
  /** A parte do indireto que cada pacote com blocos recebe: `indirectCost` ÷ número de pacotes com blocos. */
  indirectShare: number;
  /** A base do peso por custo: `totalCost` + `indirectCost` (só o apropriado quando não há pacote com blocos). */
  weightedCost: number;
}

const byOrder = (a: LobService, b: LobService) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'pt-BR');

/** Custo indireto (15/12/2026): a soma dos itens sem pacote. Item de um pacote que não está em `services`
 * (pacote excluído) conta como sem pacote, como na tela. */
export function indirectCostOf(services: readonly Pick<LobService, 'id'>[], costs: readonly LobCostItem[]): number {
  const known = new Set(services.map(s => s.id));
  return cents(costs.reduce((sum, item) => (item.serviceId && known.has(item.serviceId) ? sum : sum + item.amount), 0));
}

/** O peso dos blocos (regras 5 e 6): por custo quando a obra tem orçamento apropriado aos pacotes com
 * blocos (soma acima de zero); senão, pela duração, que é o peso de antes do IDP. No peso por custo, cada
 * pacote com blocos pesa o custo próprio (zero sem item) mais a parte igual do indireto (15/12/2026).
 *
 * Marco (16/12/2026, pedido da Giovanna, regra 20 do modelo): peso ZERO nos dois modos. Ele não conta como
 * "bloco" do pacote: um serviço só de marcos não entra em `servicesWithBlocks` (não pede custo, então não
 * derruba o peso por custo para a duração) e não recebe parte do indireto. */
export function lobWeights(services: readonly LobService[], activities: readonly LobActivity[], costs: readonly LobCostItem[]): LobWeights {
  const days = new Map<LobId, number>();
  for (const a of activities) if (a.durationDays > 0) days.set(a.serviceId, (days.get(a.serviceId) ?? 0) + a.durationDays);
  const ordered = [...services].sort(byOrder);
  const known = new Set(ordered.map(s => s.id));
  // Bloco de um pacote que não está na lista (não deveria acontecer) entra no fim, para não sumir do peso.
  const servicesWithBlocks = [...ordered.filter(s => days.has(s.id)).map(s => s.id), ...[...days.keys()].filter(id => !known.has(id))];
  const costOf = serviceCosts(costs);
  const missingServiceIds = servicesWithBlocks.filter(id => !costOf.has(id));
  const totalCost = cents(servicesWithBlocks.reduce((sum, id) => sum + (costOf.get(id) ?? 0), 0));
  const indirectCost = indirectCostOf(ordered, costs);
  const indirectShare = servicesWithBlocks.length ? indirectCost / servicesWithBlocks.length : 0;
  const weightedCost = servicesWithBlocks.length ? cents(totalCost + indirectCost) : totalCost;
  const costTotals = { totalCost, indirectCost, indirectShare, weightedCost };
  const weight = new Map<LobId, number>();
  if (servicesWithBlocks.length && totalCost > 0 && weightedCost > 0) {
    for (const a of activities)
      weight.set(
        a.id,
        a.durationDays > 0 ? (((costOf.get(a.serviceId) ?? 0) + indirectShare) * a.durationDays) / days.get(a.serviceId)! : 0,
      );
    return { mode: 'cost', weight, servicesWithBlocks, missingServiceIds, ...costTotals };
  }
  for (const a of activities) weight.set(a.id, Math.max(0, a.durationDays));
  return {
    mode: 'duration',
    ...(servicesWithBlocks.length
      ? { fallback: missingServiceIds.length === servicesWithBlocks.length ? ('missing' as const) : ('zero' as const) }
      : {}),
    weight,
    servicesWithBlocks,
    missingServiceIds,
    ...costTotals,
  };
}

/** "peso por custo" / "peso por duração". */
export const weightingLabel = (mode: LobWeighting) => (mode === 'cost' ? 'peso por custo' : 'peso por duração');

// ─── Planejado pela linha de base ───────────────────────────────────────────────

/** A linha de base do IDP (regra 4): a escolhida; sem escolha, a **referência dos indicadores** (16/12/2026, regra 9
 * do modelo da Giovanna, migração 0080: a travada com cadeado); sem referência marcada, a manual mais recente, como
 * antes; sem manual, nenhuma (e então não há IDP, 22/12/2026). Na virada a 0080 marca como referência a manual
 * mais recente de cada obra, então nenhum número muda. */
export function performanceBaseline(baselines: readonly LobBaseline[], chosenId?: LobId): LobBaseline | undefined {
  if (chosenId) {
    const chosen = baselines.find(b => b.id === chosenId);
    if (chosen) return chosen;
  }
  const reference = baselines.find(b => b.reference);
  if (reference) return reference;
  let best: LobBaseline | undefined;
  for (const b of baselines) if (!b.automatic && (!best || b.createdAt > best.createdAt)) best = b;
  return best;
}

/** Previsto (%) de cada bloco na data: pelas datas da linha de base quando o bloco está nela, pelas
 * atuais quando não está (bloco criado depois) ou sem linha de base. */
export function plannedPercents(
  activities: readonly LobActivity[],
  date: LocalDate,
  baseline?: LobBaseline,
  calendar?: LobCalendar,
): Record<LobId, number> {
  const frozen = new Map<LobId, LobBaselineEntry>((baseline?.snapshot ?? []).map(e => [e.activityId, e]));
  const result: Record<LobId, number> = {};
  for (const a of activities) result[a.id] = plannedPercent(frozen.get(a.id) ?? a, date, calendar);
  return result;
}

// ─── IDP ────────────────────────────────────────────────────────────────────────

/** IDP com duas casas, que é o número mostrado e o que decide a cor (regra 10). */
export const roundIdp = (value: number) => Math.round(value * 100) / 100;
export type IdpTone = 'good' | 'warn' | 'bad';
export const idpTone = (value: number): IdpTone => {
  const shown = roundIdp(value);
  return shown >= 1 ? 'good' : shown >= 0.9 ? 'warn' : 'bad';
};
export const IDP_TONE_LABEL: Record<IdpTone, string> = { good: 'em dia', warn: 'atenção', bad: 'atrasado' };
/** "0,94". */
export const formatIdp = (value: number) => roundIdp(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** IDP de um real e um planejado; indefinido sem nada planejado (regra 11). */
export const idpOf = (real: number, planned: number) => (planned > 0 ? real / planned : undefined);

export interface LobPerformancePoint {
  measurementId: LobId;
  number: number;
  date: LocalDate;
  /** % físico real na data, no peso vigente, só dos blocos que estão na linha de base do IDP (regra 4). */
  real: number;
  /** % físico planejado na data pela linha de base do IDP, nos mesmos blocos e no mesmo peso. */
  planned: number;
  /** Indefinido quando nada estava planejado até a data. */
  idp?: number;
  /** % físico previsto na data pelo cronograma atual (datas de hoje de cada bloco), nos mesmos blocos e no mesmo peso
   * (12/12/2026). */
  current: number;
  /** IDP sobre o previsto: real ÷ `current`; indefinido quando o cronograma atual não previa nada até a data. */
  idpCurrent?: number;
}
/** `no-baseline` (22/12/2026): a obra não tem linha de base manual, e o IDP só existe contra a linha de base. */
export type LobPerformanceStatus = 'no-blocks' | 'no-baseline' | 'no-measurement' | 'nothing-planned' | 'ok';
export interface LobPerformance {
  status: LobPerformanceStatus;
  weights: LobWeights;
  /** A linha de base de onde saiu o planejado; ausente só com `no-blocks` ou `no-baseline`. */
  baseline?: Pick<LobBaseline, 'id' | 'name' | 'automatic' | 'createdAt' | 'reference'>;
  /** A última medição fechada (regra 3); ausente sem medição fechada. */
  point?: LobPerformancePoint;
  /** Uma por medição fechada, da mais antiga à mais nova (visão Medições). */
  series: LobPerformancePoint[];
  /** Blocos com duração que não estão na linha de base do IDP e por isso ficam fora dele (regra 4, 22/12/2026), e a
   * fatia deles no peso da obra (0 a 1). Só com linha de base. */
  outside?: { blocks: number; share: number };
}

/** Os blocos do IDP (regra 4, 22/12/2026): só os que estão na foto da linha de base. O marco fora dela não conta como
 * bloco fora (pesa zero). */
export function idpScope(activities: readonly LobActivity[], baseline: LobBaseline, weights: ReadonlyMap<LobId, number>) {
  const frozen = new Set(baseline.snapshot.map(e => e.activityId));
  const inside = activities.filter(a => frozen.has(a.id));
  const outsideList = activities.filter(a => !frozen.has(a.id) && a.durationDays > 0);
  const weightOf = (list: readonly LobActivity[]) => list.reduce((sum, a) => sum + (weights.get(a.id) ?? 0), 0);
  const total = weightOf(activities);
  return {
    inside,
    outside: { blocks: outsideList.length, share: total > 0 ? weightOf(outsideList) / total : 0 },
  };
}
type PerformanceData = Pick<LobData, 'services' | 'activities' | 'baselines' | 'measurements' | 'items' | 'costs' | 'calendar'>;

function pointOf(
  activities: readonly LobActivity[],
  weights: ReadonlyMap<LobId, number>,
  rounds: LobMeasurement[],
  items: LobData['items'],
  measurement: LobMeasurement,
  baseline: LobBaseline,
  calendar?: LobCalendar,
): LobPerformancePoint {
  // Só as rodadas até esta (inclusive): duas medições no mesmo dia dão dois pontos diferentes.
  const percents = measuredPercents(rounds, items);
  const planned = plannedPercents(activities, measurement.date, baseline, calendar);
  const list = activities as LobActivity[];
  const real = physicalProgress(list, percents, weights) ?? 0;
  const plan = physicalProgress(list, planned, weights) ?? 0;
  const idp = idpOf(real, plan);
  const current = physicalProgress(list, plannedPercents(activities, measurement.date, undefined, calendar), weights) ?? 0;
  const idpCurrent = idpOf(real, current);
  return {
    measurementId: measurement.id,
    number: measurement.number,
    date: measurement.date,
    real,
    planned: plan,
    ...(idp !== undefined ? { idp } : {}),
    current,
    ...(idpCurrent !== undefined ? { idpCurrent } : {}),
  };
}

/** O IDP da obra na última medição fechada e a série por medição. `baselineId` é a linha de base
 * escolhida na tela (seletor "Linha de base" da Linha de Balanço); vazio cai na regra 4. Sem linha de base
 * manual não há IDP (`no-baseline`, 22/12/2026): o planejado nunca sai do cronograma atual. */
export function lobPerformance(data: PerformanceData, options: { baselineId?: LobId } = {}): LobPerformance {
  const weights = lobWeights(data.services, data.activities, data.costs);
  const chosen = performanceBaseline(data.baselines, options.baselineId);
  const baseline = chosen
    ? {
        id: chosen.id,
        name: chosen.name,
        automatic: chosen.automatic,
        createdAt: chosen.createdAt,
        ...(chosen.reference ? { reference: true } : {}),
      }
    : undefined;
  const base = { weights, ...(baseline ? { baseline } : {}) };
  if (!data.activities.length) return { status: 'no-blocks', ...base, series: [] };
  if (!chosen) return { status: 'no-baseline', ...base, series: [] };
  const { inside, outside } = idpScope(data.activities, chosen, weights.weight);
  const scoped = { ...base, outside };
  const closed = closedMeasurements(data.measurements);
  if (!closed.length) return { status: 'no-measurement', ...scoped, series: [] };
  const series = closed.map((m, index) =>
    pointOf(inside, weights.weight, closed.slice(0, index + 1), data.items, m, chosen, data.calendar),
  );
  const point = series[series.length - 1];
  return { status: point.idp === undefined ? 'nothing-planned' : 'ok', ...scoped, point, series };
}

/** O avanço físico e o previsto numa data no peso vigente (regra 7), para o cartão "Avanço físico"
 * (previsto até hoje pelo cronograma atual, como antes) e para a curva das Medições. Com `baseline`
 * (01/12/2026, pedido do Gabriel Andrade), traz também `baselinePlanned`: o avanço esperado na data pelas
 * datas da linha de base (bloco que não está nela conta pelas datas atuais, como no IDP). */
export function weightedProgress(
  data: PerformanceData,
  date: LocalDate,
  weights = lobWeights(data.services, data.activities, data.costs),
  baseline?: LobBaseline,
) {
  const percents = measuredPercents(data.measurements, data.items);
  const list = data.activities as LobActivity[];
  const baselinePlanned = baseline
    ? physicalProgress(list, plannedPercents(data.activities, date, baseline, data.calendar), weights.weight)
    : undefined;
  return {
    weights,
    physical: physicalProgress(list, percents, weights.weight),
    planned: physicalProgress(list, plannedPercents(data.activities, date, undefined, data.calendar), weights.weight),
    ...(baselinePlanned !== undefined ? { baselinePlanned } : {}),
  };
}

export interface LobServicePerformance {
  serviceId: LobId;
  /** Blocos com duração (o marco fica de fora, 16/12/2026). */
  blocks: number;
  /** Dias úteis somados dos blocos. */
  days: number;
  /** Itens de custo apropriados ao pacote. */
  itemCount: number;
  /** Custo do pacote; ausente = sem item de custo. */
  cost?: number;
  /** A parte igual do custo indireto que o pacote recebe no peso (15/12/2026); ausente para pacote sem blocos
   * ou obra sem custo indireto. */
  indirect?: number;
  /** Fatia do pacote no peso da obra (0–100), no peso vigente; ausente para pacote sem blocos. */
  share?: number;
  /** Real e planejado do pacote na data da última medição fechada, só dos blocos que estão na linha de base (regra 4,
   * 22/12/2026); ausentes sem medição fechada ou sem bloco na linha de base. */
  real?: number;
  planned?: number;
  idp?: number;
}

/** Uma linha por pacote (na ordem da obra), para a tela de custos: custo, fatia no peso e o IDP do
 * pacote na data do IDP da obra. Dentro do pacote o peso é a duração nos dois modos, então o real e o
 * planejado do pacote não mudam com o peso; muda só a fatia dele na obra. */
export function servicePerformance(data: PerformanceData, performance: LobPerformance): LobServicePerformance[] {
  const costOf = serviceCosts(data.costs);
  const itemCount = new Map<LobId, number>();
  for (const item of data.costs) if (item.serviceId) itemCount.set(item.serviceId, (itemCount.get(item.serviceId) ?? 0) + 1);
  const totalWeight = [...performance.weights.weight.values()].reduce((a, b) => a + b, 0);
  const point = performance.point;
  const closed = closedMeasurements(data.measurements);
  const rounds = point ? closed.slice(0, closed.findIndex(m => m.id === point.measurementId) + 1) : [];
  const percents = point ? measuredPercents(rounds, data.items) : {};
  const chosen = performance.baseline ? data.baselines.find(b => b.id === performance.baseline!.id) : undefined;
  const planned = point ? plannedPercents(data.activities, point.date, chosen, data.calendar) : {};
  // O IDP do pacote usa os mesmos blocos do IDP da obra: os que estão na linha de base (regra 4, 22/12/2026).
  const frozen = chosen ? new Set(chosen.snapshot.map(e => e.activityId)) : undefined;
  return [...data.services].sort(byOrder).map(service => {
    // Marco (16/12/2026, regra 20) não é bloco do pacote no peso: um serviço só de marcos aparece como "sem
    // blocos" (o custo dele não entra no IDP), sem fatia, sem indireto e sem IDP próprio.
    const blocks = data.activities.filter(a => a.serviceId === service.id && a.durationDays > 0);
    const days = blocks.reduce((sum, a) => sum + a.durationDays, 0);
    const weight = blocks.reduce((sum, a) => sum + (performance.weights.weight.get(a.id) ?? 0), 0);
    const row: LobServicePerformance = {
      serviceId: service.id,
      blocks: blocks.length,
      days,
      itemCount: itemCount.get(service.id) ?? 0,
      ...(costOf.has(service.id) ? { cost: costOf.get(service.id)! } : {}),
      ...(blocks.length && performance.weights.indirectShare > 0 ? { indirect: cents(performance.weights.indirectShare) } : {}),
      ...(blocks.length && totalWeight > 0 ? { share: (100 * weight) / totalWeight } : {}),
    };
    const idpBlocks = frozen ? blocks.filter(a => frozen.has(a.id)) : blocks;
    if (point && idpBlocks.length) {
      const real = physicalProgress(idpBlocks, percents) ?? 0;
      const plan = physicalProgress(idpBlocks, planned) ?? 0;
      const idp = idpOf(real, plan);
      Object.assign(row, { real, planned: plan, ...(idp !== undefined ? { idp } : {}) });
    }
    return row;
  });
}

// ─── Sigilo do valor (regra 9) ──────────────────────────────────────────────────

/** Para o perfil de consulta: cada item vira a porcentagem dele no total de todos os itens (quatro
 * casas), então o peso e o IDP saem iguais e o valor em reais não sai do servidor. */
export function maskCosts(costs: readonly LobCostItem[]): LobCostItem[] {
  const total = costs.reduce((sum, item) => sum + item.amount, 0);
  return costs.map(item => ({ ...item, amount: total > 0 ? Math.round((item.amount / total) * 100 * 10000) / 10000 : 0 }));
}

/** O aviso dos blocos fora do IDP (regra 4, 22/12/2026), igual em toda tela, PDF e texto da Claudia: "74 blocos fora
 * da linha de base não entram no IDP (7,5% do peso)". Vazio sem bloco fora. */
export function outsideIdpText(performance: Pick<LobPerformance, 'outside'>): string {
  const outside = performance.outside;
  if (!outside?.blocks) return '';
  const share = (100 * outside.share).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return outside.blocks === 1
    ? `1 bloco fora da linha de base não entra no IDP (${share}% do peso)`
    : `${outside.blocks} blocos fora da linha de base não entram no IDP (${share}% do peso)`;
}

/** O nome do segundo índice em toda tela, PDF e texto da Claudia (12/12/2026). */
export const IDP_CURRENT_LABEL = 'IDP sobre o previsto';
/** A explicação curta do segundo índice, para dicas e legendas. */
export const IDP_CURRENT_HINT = 'real ÷ previsto pelo cronograma atual, na mesma data e no mesmo peso';
