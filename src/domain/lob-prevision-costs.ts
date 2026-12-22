/** Apropriação dos custos da Linha de Balanço pelos pesos do Prevision (02/12/2026).
 *
 * No Prevision, cada item do orçamento (importado do Sienge) é ligado às atividades com uma
 * porcentagem ("peso de orçamento"): o item inteiro numa atividade (1 = 100%) ou espalhado por várias,
 * como os indiretos (canteiro, equipe local, equipamentos), rateados por todas. O custo de uma
 * atividade (`budgetCost`) é a soma de porcentagem × valor do item. Aqui essa ligação é refeita sobre
 * os itens do Sienge que já estão na visão Custos: cada item é repartido entre os pacotes de serviço
 * na proporção das atividades de cada pacote no Prevision; o que o Prevision não distribui fica "não
 * apropriado", como lá. Funções puras: a leitura do Prevision e a gravação ficam no script
 * `scripts/import-lob-costs-prevision.ts`. */
import type { LobCostItem, LobId } from './lob';
import { siengeSheetOfCode } from './sienge-budget';

/** O orçamento de uma obra no Prevision: os itens de todas as planilhas (unidades construtivas) e as
 * ligações das atividades com eles. */
export interface PrevisionBudget {
  /** Uma por planilha do Sienge importada no Prevision ("7 - Edificação"). */
  reports: { id: string; name: string; items: { id: string; code: string; description: string; totalCost: number }[] }[];
  /** Ligações atividade × item: o serviço da atividade (pelo nome, igual ao pacote da Linha de
   * Balanço) e a porcentagem do item que cabe a ela, de 0 a 1. */
  weights: { serviceName: string; itemId: string; percentage: number }[];
  /** Custo total de cada atividade no Prevision, para conferir a soma. */
  activityCosts: number[];
}

/** Unidade construtiva da planilha pelo nome ("7 - Edificação" → 7, "UC 3 - INSTALAÇÕES" → 3). */
export function previsionSheetOf(reportName: string): number | null {
  const match = /(\d+)/.exec(reportName);
  const sheet = match ? Number(match[1]) : NaN;
  return Number.isInteger(sheet) && sheet > 0 ? sheet : null;
}

/** O código do item do Prevision no formato dos itens do Sienge da visão Custos: o Prevision encurta
 * as partes da EAP ("07.08.01") e o Sienge as escreve com três dígitos depois da primeira
 * ("UC7 07.008.001"). */
export function previsionBudgetCode(sheet: number, code: string): string {
  const parts = code.trim().split('.');
  return `UC${sheet} ${parts.map((part, index) => part.padStart(index === 0 ? 2 : 3, '0')).join('.')}`;
}

/** Reparte um valor em centavos na proporção dos pesos, pelo maior resto: a soma das partes é sempre
 * o valor. Pesos todos zerados repartem por igual. */
export function splitCents(total: number, weights: readonly number[]): number[] {
  if (!weights.length) return [];
  const cents = Math.round(Number(`${total}e2`)) || 0;
  const positive = weights.map(w => (Number.isFinite(w) && w > 0 ? w : 0));
  const sum = positive.reduce((s, w) => s + w, 0);
  const base = sum > 0 ? positive : positive.map(() => 1);
  const baseSum = sum > 0 ? sum : base.length;
  const raw = base.map(w => (cents * w) / baseSum);
  const parts = raw.map(Math.floor);
  let rest = cents - parts.reduce((s, v) => s + v, 0);
  const order = raw
    .map((value, index) => ({ fraction: value - parts[index], index }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of order) {
    if (rest <= 0) break;
    parts[index]++;
    rest--;
  }
  return parts.map(c => c / 100);
}

/** Quanto de um item do orçamento cabe a cada pacote: pacote → fração (a soma pode ficar abaixo de 1;
 * o resto é o que o Prevision não distribuiu). */
export type PackageShares = Map<LobId, number>;

export interface PrevisionShares {
  /** Por código do item no formato do Sienge, só os itens que o Prevision distribui. */
  byCode: Map<string, PackageShares>;
  /** Valor de cada item do Prevision pelo código, para repartir um grupo pelos filhos distribuídos. */
  totals: Map<string, number>;
  /** Serviços do Prevision sem pacote de mesmo nome na Linha de Balanço (o peso deles fica de fora). */
  missingServices: string[];
  /** Planilhas cujo nome não traz o número da unidade construtiva (ficam de fora). */
  unknownReports: string[];
}

const normalizeName = (name: string) => name.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

/** As frações de cada item distribuído pelos pacotes da Linha de Balanço, casando o serviço do
 * Prevision com o pacote pelo nome. */
export function previsionShares(budget: PrevisionBudget, services: readonly { id: LobId; name: string }[]): PrevisionShares {
  const serviceByName = new Map(services.map(s => [normalizeName(s.name), s.id]));
  const itemCode = new Map<string, string>();
  const totals = new Map<string, number>();
  const unknownReports: string[] = [];
  for (const report of budget.reports) {
    const sheet = previsionSheetOf(report.name);
    if (sheet === null) {
      unknownReports.push(report.name.trim());
      continue;
    }
    for (const item of report.items) {
      const code = previsionBudgetCode(sheet, item.code);
      itemCode.set(item.id, code);
      totals.set(code, item.totalCost);
    }
  }
  const byCode = new Map<string, PackageShares>();
  const missing = new Set<string>();
  for (const weight of budget.weights) {
    const code = itemCode.get(weight.itemId);
    if (!code || !(weight.percentage > 0)) continue;
    const serviceId = serviceByName.get(normalizeName(weight.serviceName));
    if (!serviceId) {
      missing.add(weight.serviceName.trim());
      continue;
    }
    const shares = byCode.get(code) ?? new Map<LobId, number>();
    shares.set(serviceId, (shares.get(serviceId) ?? 0) + weight.percentage);
    byCode.set(code, shares);
  }
  return { byCode, totals, missingServices: [...missing].sort(), unknownReports };
}

/** As frações de um item do Sienge da visão Custos: as do item distribuído mais próximo acima dele (ou
 * ele mesmo); sem isso, a soma dos filhos distribuídos, cada um na proporção do seu valor dentro do
 * item. `null` = o Prevision não distribui este item. */
export function sharesForCode(code: string, shares: PrevisionShares): PackageShares | null {
  let nearest: string | null = null;
  for (const candidate of shares.byCode.keys())
    if ((code === candidate || code.startsWith(`${candidate}.`)) && (!nearest || candidate.length > nearest.length)) nearest = candidate;
  if (nearest) return new Map(shares.byCode.get(nearest)!);
  const total = shares.totals.get(code);
  if (!total || total <= 0) return null;
  const combined = new Map<LobId, number>();
  for (const [candidate, packages] of shares.byCode) {
    if (!candidate.startsWith(`${code}.`)) continue;
    // Só o filho distribuído mais alto do ramo: um neto distribuído dentro de um filho distribuído já
    // está contado no filho.
    if ([...shares.byCode.keys()].some(other => other !== candidate && candidate.startsWith(`${other}.`) && other.startsWith(`${code}.`)))
      continue;
    const fraction = (shares.totals.get(candidate) ?? 0) / total;
    for (const [serviceId, share] of packages) combined.set(serviceId, (combined.get(serviceId) ?? 0) + fraction * share);
  }
  return combined.size ? combined : null;
}

/** Uma parte de um item repartido: o pacote (ausente = não apropriado) e o valor. */
export interface CostPart {
  serviceId?: LobId;
  amount: number;
}
/** Um item do Sienge (todas as linhas de mesmo código, se já estava repartido) e como fica. */
export interface CostApportionment {
  code: string;
  description: string;
  /** As linhas de hoje, na ordem da tela. */
  current: LobCostItem[];
  /** As partes novas, a maior primeiro; a parte não apropriada (o resto) por último. */
  parts: CostPart[];
}

export interface PrevisionCostPlan {
  /** Itens que o Prevision distribui, com as partes novas. */
  apportioned: CostApportionment[];
  /** Itens do Sienge que o Prevision não distribui: ficam como estão. */
  untouched: LobCostItem[];
  /** Soma dos itens distribuídos que vai para pacotes. */
  toPackages: number;
  /** Custo por pacote depois da carga (só a parte que vem do Prevision). */
  byPackage: Map<LobId, number>;
}

/** Fração que não chega a um centavo inteiro nem conta como sobra: arredondamento do Prevision. */
const EPSILON = 1e-6;

/** Reparte os itens do Sienge da visão Custos pelos pesos do Prevision. Só mexe nos itens com código
 * do Sienge ("UC7 …") que o Prevision distribui; os demais (digitados, colados, de outras unidades ou
 * que o Prevision não liga a nenhuma atividade) ficam como estão. Linhas de mesmo código, de uma carga
 * anterior, são somadas e repartidas de novo. */
export function planPrevisionCosts(costs: readonly LobCostItem[], shares: PrevisionShares): PrevisionCostPlan {
  const groups = new Map<string, LobCostItem[]>();
  const untouched: LobCostItem[] = [];
  const ordered = [...costs].sort((a, b) => a.orderIndex - b.orderIndex || a.createdAt.localeCompare(b.createdAt));
  for (const item of ordered) {
    if (!item.code || siengeSheetOfCode(item.code) === null) {
      untouched.push(item);
      continue;
    }
    const group = groups.get(item.code) ?? [];
    group.push(item);
    groups.set(item.code, group);
  }
  const apportioned: CostApportionment[] = [];
  const byPackage = new Map<LobId, number>();
  let toPackages = 0;
  for (const [code, current] of groups) {
    const packageShares = sharesForCode(code, shares);
    if (!packageShares) {
      untouched.push(...current);
      continue;
    }
    const total = current.reduce((s, item) => s + item.amount, 0);
    const entries = [...packageShares].sort((a, b) => b[1] - a[1]);
    const distributed = entries.reduce((s, [, share]) => s + share, 0);
    // Peso acima de 100% (item ligado duas vezes no Prevision) é reduzido na proporção.
    const scale = distributed > 1 ? 1 / distributed : 1;
    const weights = entries.map(([, share]) => share * scale);
    const rest = Math.max(0, 1 - distributed * scale);
    const amounts = splitCents(total, rest > EPSILON ? [...weights, rest] : weights);
    const parts: CostPart[] = [];
    entries.forEach(([serviceId], index) => {
      if (amounts[index] > 0) parts.push({ serviceId, amount: amounts[index] });
    });
    if (rest > EPSILON && amounts[entries.length] > 0) parts.push({ amount: amounts[entries.length] });
    if (!parts.length) parts.push({ amount: 0 });
    for (const part of parts) {
      if (!part.serviceId) continue;
      byPackage.set(part.serviceId, Math.round(((byPackage.get(part.serviceId) ?? 0) + part.amount) * 100) / 100);
      toPackages += part.amount;
    }
    apportioned.push({ code, description: current[0].description, current, parts });
  }
  untouched.sort((a, b) => a.orderIndex - b.orderIndex || a.createdAt.localeCompare(b.createdAt));
  return { apportioned, untouched, toPackages: Math.round(toPackages * 100) / 100, byPackage };
}

/** Descrição do item de R$ 0 dos pacotes que o Prevision deixa sem custo. */
export const PREVISION_ZERO_DESCRIPTION = 'Sem custo no Prevision (peso zero)';

/** Pacotes com blocos que ficam sem nenhum item depois do plano: no Prevision as atividades deles não
 * têm item de orçamento ligado, ou seja, pesam zero. Ganham um item de R$ 0 que deixa isso registrado na
 * visão Custos (até 22/12/2026 o item era o que fazia o peso por custo valer, porque a regra pedia item em
 * todo pacote com blocos; desde então o pacote sem item também pesa zero, fora a parte do indireto).
 * Pacote que já tem algum item não entra. */
export function zeroCostPackages(plan: PrevisionCostPlan, packagesWithBlocks: Iterable<LobId>): LobId[] {
  const covered = new Set<LobId>(plan.byPackage.keys());
  for (const item of plan.untouched) if (item.serviceId) covered.add(item.serviceId);
  return [...new Set(packagesWithBlocks)].filter(id => !covered.has(id));
}

export type PrevisionCostUpsert = { id: LobId; serviceId: LobId | null; code: string | null; description: string; amount: number };

/** As gravações de `save_costs` que levam a visão Custos ao plano: cada parte reaproveita uma linha de
 * hoje do mesmo código (a maior parte fica com a primeira linha), sobras são apagadas e faltas, criadas.
 * `zeroPackages` (de `zeroCostPackages`) ganham o item de R$ 0. */
export function previsionCostChanges(
  plan: PrevisionCostPlan,
  newId: () => LobId,
  zeroPackages: readonly LobId[] = [],
): { upsert: PrevisionCostUpsert[]; remove: LobId[] } {
  const upsert: PrevisionCostUpsert[] = [];
  const remove: LobId[] = [];
  for (const entry of plan.apportioned) {
    entry.parts.forEach((part, index) => {
      const reused = entry.current[index];
      if (
        reused &&
        (reused.serviceId ?? null) === (part.serviceId ?? null) &&
        reused.amount === part.amount &&
        reused.description === entry.description
      )
        return;
      upsert.push({
        id: reused?.id ?? newId(),
        serviceId: part.serviceId ?? null,
        code: entry.code,
        description: entry.description,
        amount: part.amount,
      });
    });
    for (const extra of entry.current.slice(entry.parts.length)) remove.push(extra.id);
  }
  for (const serviceId of zeroPackages)
    upsert.push({ id: newId(), serviceId, code: null, description: PREVISION_ZERO_DESCRIPTION, amount: 0 });
  return { upsert, remove };
}
