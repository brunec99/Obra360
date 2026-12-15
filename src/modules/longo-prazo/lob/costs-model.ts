/** Funções puras da tela "Custos" da aba 1 (11/11/2026, apropriação de custos por pacote de serviço,
 * para o IDP ponderado por custo): o rascunho dos itens, o que mandar no `save_costs`, a leitura das
 * linhas coladas do orçamento e o preenchimento de uma coluna de valores colada na tabela.
 *
 * O rascunho tem o mesmo formato dos itens do servidor (`LobCostItem`): assim o peso, os cartões e o
 * IDP da tela saem de `lob-performance.ts` sobre o rascunho, antes de gravar. */
import { LOB_LIMITS, normalizeName, type LobCostInput, type LobCostItem, type LobId, type LobService } from '@/domain/lob';
import { parseMoney } from '@/domain/lob-performance';
import { splitCents } from '@/domain/lob-prevision-costs';

export type DraftCost = LobCostItem;

/** Descrição do item criado ao digitar o custo direto na linha do pacote. */
export const PACKAGE_COST_DESCRIPTION = 'Custo do pacote';

const cents = (value: number) => Math.round(value * 100) / 100;
const cleanText = (text: string) => text.replace(/\s+/g, ' ').trim();

// ─── Valores digitados ──────────────────────────────────────────────────────────

export type AmountInput = { kind: 'empty' } | { kind: 'invalid'; reason: string } | { kind: 'value'; amount: number };

/** Lê um valor em reais de um campo: vazio, inválido (texto, negativo, acima do teto) ou o valor em
 * centavos. */
export function readAmount(text: string): AmountInput {
  const parsed = parseMoney(text);
  if (parsed === null) return { kind: 'empty' };
  if (Number.isNaN(parsed)) return { kind: 'invalid', reason: 'Valor inválido: use números, como 1.234,56.' };
  if (parsed < 0) return { kind: 'invalid', reason: 'O valor não pode ser negativo.' };
  if (parsed > LOB_LIMITS.maxCostAmount) return { kind: 'invalid', reason: 'Valor acima do limite de um item.' };
  return { kind: 'value', amount: cents(parsed) };
}

// ─── Rascunho ───────────────────────────────────────────────────────────────────

export interface DraftContext {
  workId: LobId;
  actorId: LobId;
  /** Carimbo ISO dos itens novos. */
  now: string;
  newId: () => LobId;
}
export interface NewCost {
  serviceId?: LobId;
  code?: string;
  description: string;
  amount: number;
}

const nextOrder = (draft: readonly DraftCost[]) => draft.reduce((max, item) => Math.max(max, item.orderIndex), -1) + 1;

function makeItem(fields: NewCost, orderIndex: number, context: DraftContext): DraftCost {
  const code = fields.code ? cleanText(fields.code).slice(0, LOB_LIMITS.costCode) : '';
  return {
    id: context.newId(),
    workId: context.workId,
    ...(fields.serviceId ? { serviceId: fields.serviceId } : {}),
    ...(code ? { code } : {}),
    description: cleanText(fields.description).slice(0, LOB_LIMITS.costDescription),
    amount: cents(fields.amount),
    orderIndex,
    createdBy: context.actorId,
    createdAt: context.now,
    updatedAt: context.now,
  };
}

/** Itens na ordem do orçamento (a ordem da gravação; os novos vão para o fim). */
export const byItemOrder = (a: DraftCost, b: DraftCost) => a.orderIndex - b.orderIndex || a.createdAt.localeCompare(b.createdAt);

export const itemsOf = (draft: readonly DraftCost[], serviceId: LobId) =>
  draft.filter(item => item.serviceId === serviceId).sort(byItemOrder);

export function addItems(draft: readonly DraftCost[], items: readonly NewCost[], context: DraftContext): DraftCost[] {
  const start = nextOrder(draft);
  return [...draft, ...items.map((fields, index) => makeItem(fields, start + index, context))];
}

/** Custo digitado na linha do pacote (0 ou 1 item): cria o item "Custo do pacote", troca o valor do
 * único item ou, com `null` (campo apagado), tira esse item e o pacote volta a "sem custo". Pacote
 * com dois ou mais itens não muda: o custo dele é a soma, editada item a item. */
export function setPackageAmount(draft: readonly DraftCost[], serviceId: LobId, amount: number | null, context: DraftContext): DraftCost[] {
  const items = draft.filter(item => item.serviceId === serviceId);
  if (items.length > 1) return [...draft];
  const [only] = items;
  if (amount === null) return only ? draft.filter(item => item.id !== only.id) : [...draft];
  if (!only) return addItems(draft, [{ serviceId, description: PACKAGE_COST_DESCRIPTION, amount }], context);
  return draft.map(item => (item.id === only.id ? { ...item, amount: cents(amount) } : item));
}

export type ItemPatch = Partial<Pick<DraftCost, 'code' | 'description' | 'amount'>> & { serviceId?: LobId | null };

/** Altera um item; `code` vazio tira o código e `serviceId: null` deixa o item não apropriado. */
export function updateItem(draft: readonly DraftCost[], id: LobId, patch: ItemPatch): DraftCost[] {
  return draft.map(item => {
    if (item.id !== id) return item;
    const next: DraftCost = { ...item };
    if (patch.description !== undefined) next.description = cleanText(patch.description).slice(0, LOB_LIMITS.costDescription);
    if (patch.amount !== undefined) next.amount = cents(patch.amount);
    if (patch.code !== undefined) {
      const code = cleanText(patch.code).slice(0, LOB_LIMITS.costCode);
      if (code) next.code = code;
      else delete next.code;
    }
    if (patch.serviceId !== undefined) {
      if (patch.serviceId) next.serviceId = patch.serviceId;
      else delete next.serviceId;
    }
    return next;
  });
}

export function moveItems(draft: readonly DraftCost[], ids: Iterable<LobId>, serviceId: LobId | null): DraftCost[] {
  const set = new Set(ids);
  return draft.map(item => (set.has(item.id) ? updateItem([item], item.id, { serviceId })[0] : item));
}

export function removeItems(draft: readonly DraftCost[], ids: Iterable<LobId>): DraftCost[] {
  const set = new Set(ids);
  return draft.filter(item => !set.has(item.id));
}

// ─── Ratear um item entre pacotes (15/12/2026) ──────────────────────────────────

/** Rateio pedido pelo Gabriel Andrade: uma linha do orçamento que serve a vários pacotes (os balancins
 * entre os pacotes de fachada, por exemplo) vira uma linha por pacote, com o mesmo código e a mesma
 * descrição e a parte do valor de cada um. É o mesmo formato do item repartido das cargas do Prevision e
 * do Sienge: o "Buscar do Sienge" trata as linhas de mesmo código como um item só e mantém a repartição. */
export type SplitBasis = 'equal' | 'duration' | 'cost';
export const SPLIT_BASIS_LABEL: Record<SplitBasis, string> = {
  equal: 'Partes iguais',
  duration: 'Pela duração dos blocos',
  cost: 'Pelo custo já apropriado',
};
export const SPLIT_BASIS_HINT: Record<SplitBasis, string> = {
  equal: 'cada pacote marcado recebe o mesmo valor',
  duration: 'na proporção dos dias úteis somados dos blocos de cada pacote',
  cost: 'na proporção do custo que cada pacote já tem (sem os itens que estão sendo rateados)',
};

/** O peso de cada pacote marcado, na ordem dada. Pela duração, `days` (dias úteis dos blocos); pelo
 * custo, o custo de cada pacote no rascunho sem os itens que estão sendo rateados. Sem peso nenhum (todos
 * zero), `splitCents` cai em partes iguais. */
export function splitWeights(
  draft: readonly DraftCost[],
  itemIds: Iterable<LobId>,
  serviceIds: readonly LobId[],
  basis: SplitBasis,
  days: ReadonlyMap<LobId, number>,
): number[] {
  if (basis === 'equal') return serviceIds.map(() => 1);
  if (basis === 'duration') return serviceIds.map(id => days.get(id) ?? 0);
  const skip = new Set(itemIds);
  const cost = new Map<LobId, number>();
  for (const item of draft)
    if (item.serviceId && !skip.has(item.id)) cost.set(item.serviceId, (cost.get(item.serviceId) ?? 0) + item.amount);
  return serviceIds.map(id => cost.get(id) ?? 0);
}

/** A parte de cada pacote no rateio de um valor: centavos inteiros e a soma igual ao valor. */
export const splitAmounts = (amount: number, weights: readonly number[]) => splitCents(amount, weights);

/** Rateia cada item escolhido entre os pacotes, pelos pesos dados (um por pacote, na mesma ordem). A
 * primeira parte fica com o id e a ordem do item (ele continua sendo o mesmo item, agora num pacote), as
 * outras entram logo depois dele na ordem do orçamento. Parte de R$ 0,00 não entra, a menos que todas
 * sejam zero (o item continua, no primeiro pacote). Item que não está no rascunho é ignorado. */
export function splitItems(
  draft: readonly DraftCost[],
  itemIds: Iterable<LobId>,
  serviceIds: readonly LobId[],
  weights: readonly number[],
  context: DraftContext,
): DraftCost[] {
  const chosen = new Set(itemIds);
  if (!chosen.size || !serviceIds.length) return [...draft];
  const result: DraftCost[] = [];
  for (const item of draft) {
    if (!chosen.has(item.id)) {
      result.push(item);
      continue;
    }
    const amounts = splitAmounts(item.amount, weights);
    let parts = serviceIds.map((serviceId, index) => ({ serviceId, amount: amounts[index] })).filter(part => part.amount > 0);
    if (!parts.length) parts = [{ serviceId: serviceIds[0], amount: 0 }];
    parts.forEach((part, index) => {
      if (index === 0) result.push({ ...item, serviceId: part.serviceId, amount: part.amount });
      else
        result.push({
          ...makeItem(
            { serviceId: part.serviceId, code: item.code, description: item.description, amount: part.amount },
            item.orderIndex,
            context,
          ),
        });
    });
  }
  return result;
}

/** Em quantos pacotes cada código está (item rateado = o mesmo código em dois ou mais pacotes). Item sem
 * código não entra: sem código não há como saber que duas linhas são o mesmo item do orçamento. */
export function splitPackagesByCode(draft: readonly DraftCost[]): Map<string, number> {
  const services = new Map<string, Set<LobId>>();
  for (const item of draft) {
    if (!item.code || !item.serviceId) continue;
    const set = services.get(item.code) ?? new Set<LobId>();
    set.add(item.serviceId);
    services.set(item.code, set);
  }
  const result = new Map<string, number>();
  for (const [code, set] of services) if (set.size > 1) result.set(code, set.size);
  return result;
}

// ─── Gravação ───────────────────────────────────────────────────────────────────

const comparable = (item: DraftCost) => ({
  serviceId: item.serviceId ?? null,
  code: item.code ? cleanText(item.code) : null,
  description: cleanText(item.description),
  amount: cents(item.amount),
});

/** O `save_costs` que leva o servidor ao rascunho: `upsert` com os itens novos e os alterados (na
 * ordem do rascunho) e `remove` com os ids do servidor que saíram. Item igual ao do servidor fica de
 * fora. */
export function costsDiff(server: readonly DraftCost[], draft: readonly DraftCost[]): { upsert: LobCostInput[]; remove: LobId[] } {
  const before = new Map(server.map(item => [item.id, item]));
  const kept = new Set<LobId>();
  const upsert: LobCostInput[] = [];
  for (const item of [...draft].sort(byItemOrder)) {
    kept.add(item.id);
    const now = comparable(item);
    const old = before.get(item.id);
    if (old) {
      const was = comparable(old);
      if (was.serviceId === now.serviceId && was.code === now.code && was.description === now.description && was.amount === now.amount)
        continue;
    }
    upsert.push({ id: item.id, ...now });
  }
  const remove = server.filter(item => !kept.has(item.id)).map(item => item.id);
  return { upsert, remove };
}

export const diffSize = (diff: { upsert: readonly unknown[]; remove: readonly unknown[] }) => diff.upsert.length + diff.remove.length;

/** Por que o rascunho não pode ser gravado como está (limites do servidor), ou nada. O lote conta
 * itens gravados e excluídos juntos, pelo lado seguro. */
export function saveBlocker(
  draft: readonly DraftCost[],
  diff: { upsert: readonly unknown[]; remove: readonly unknown[] },
): string | undefined {
  const fmt = (n: number) => n.toLocaleString('pt-BR');
  if (draft.length > LOB_LIMITS.costItems)
    return `A obra aceita até ${fmt(LOB_LIMITS.costItems)} itens de custo, e o rascunho tem ${fmt(draft.length)}. Exclua ou junte itens antes de salvar.`;
  if (diffSize(diff) > LOB_LIMITS.costBatch)
    return `São ${fmt(diffSize(diff))} alterações, e cada gravação aceita até ${fmt(LOB_LIMITS.costBatch)}. Descarte e faça em etapas menores (por exemplo, importe parte do orçamento, salve e importe o resto).`;
  const blank = draft.filter(item => !cleanText(item.description)).length;
  if (blank) return `${blank === 1 ? 'Um item está' : `${blank} itens estão`} sem descrição.`;
  return undefined;
}

// ─── Colar do orçamento ─────────────────────────────────────────────────────────

export interface BudgetLine {
  /** Número da linha no texto colado (a partir de 1). */
  line: number;
  code?: string;
  description: string;
  amount: number;
  /** Pacote reconhecido pelo nome numa das células; ausente = não apropriado. */
  serviceId?: LobId;
}
export interface IgnoredBudgetLine {
  line: number;
  text: string;
  reason: string;
}
export interface BudgetPaste {
  lines: BudgetLine[];
  ignored: IgnoredBudgetLine[];
}

/** Código de orçamento: curto, só dígitos separados por ponto, traço ou barra, com uma letra
 * opcional no fim ("01.02.003", "3-1", "12a"). */
const CODE = /^\d+(?:[.\-/]\d+)*[a-z]?$/i;
/** Linha de total do orçamento: importar dobraria o custo. */
const TOTAL_LINE = new Set(['total', 'subtotal', 'total geral', 'valor total', 'total da obra', 'total do orcamento']);

/** Separa as células de uma linha colada: tabulação (Excel); sem tabulação, ponto e vírgula (CSV). */
const cellsOf = (row: string) => (row.includes('\t') ? row.split('\t') : row.includes(';') ? row.split(';') : [row]).map(cleanText);

/** Lê as linhas coladas do Excel. Em cada linha: o valor é a última célula que é um número ≥ 0; uma
 * célula com o nome de um pacote (sem diferença de acento ou caixa) aponta o pacote; a primeira célula
 * curta com cara de código, antes da descrição, vira o código; a descrição é o texto restante mais longo (sem texto além do
 * nome do pacote, a descrição é o próprio nome). Linha sem valor ou sem descrição vai para as
 * ignoradas com o motivo; o cabeçalho cai aí por não ter valor. */
export function parseBudgetPaste(text: string, services: readonly Pick<LobService, 'id' | 'name'>[]): BudgetPaste {
  const byName = new Map<string, LobId>();
  for (const s of services) if (!byName.has(normalizeName(s.name))) byName.set(normalizeName(s.name), s.id);
  const lines: BudgetLine[] = [];
  const ignored: IgnoredBudgetLine[] = [];
  text.split(/\r\n|\r|\n/).forEach((row, index) => {
    const line = index + 1;
    if (!row.trim()) return;
    const cells = cellsOf(row);
    const shown = cells.filter(Boolean).join(' · ').slice(0, 160);
    const numbers = cells.map(cell => (cell ? parseMoney(cell) : null));
    let valueAt = -1;
    for (let i = cells.length - 1; i >= 0; i--) {
      const n = numbers[i];
      if (n !== null && Number.isFinite(n) && n >= 0) {
        valueAt = i;
        break;
      }
    }
    if (valueAt < 0) {
      const negative = numbers.some(n => n !== null && Number.isFinite(n) && n < 0);
      ignored.push({ line, text: shown, reason: negative ? 'valor negativo' : 'sem valor em reais' });
      return;
    }
    const amount = cents(numbers[valueAt]!);
    if (amount > LOB_LIMITS.maxCostAmount) {
      ignored.push({ line, text: shown, reason: 'valor acima do limite de um item' });
      return;
    }
    let serviceId: LobId | undefined;
    let serviceName: string | undefined;
    let code: string | undefined;
    const texts: string[] = [];
    cells.forEach((cell, i) => {
      if (i === valueAt || !cell) return;
      const service = byName.get(normalizeName(cell));
      if (service && !serviceId) {
        serviceId = service;
        serviceName = cell;
        return;
      }
      // O código vem antes da descrição: um número depois dela é quantidade, não código.
      if (!code && !texts.length && cell.length <= LOB_LIMITS.costCode && CODE.test(cell)) {
        code = cell;
        return;
      }
      // Quantidade, preço unitário e outros números não são descrição.
      const n = numbers[i];
      if (n !== null && Number.isFinite(n)) return;
      texts.push(cell);
    });
    const description = texts.reduce((best, cell) => (cell.length > best.length ? cell : best), '') || serviceName || '';
    if (!description) {
      ignored.push({ line, text: shown, reason: 'sem descrição' });
      return;
    }
    if (
      TOTAL_LINE.has(
        normalizeName(description)
          .replace(/[^a-z ]/g, '')
          .trim(),
      )
    ) {
      ignored.push({ line, text: shown, reason: 'linha de total' });
      return;
    }
    lines.push({
      line,
      ...(code ? { code } : {}),
      description: description.slice(0, LOB_LIMITS.costDescription),
      amount,
      ...(serviceId ? { serviceId } : {}),
    });
  });
  return { lines, ignored };
}

/** Joga as linhas lidas no rascunho: acrescenta ao fim ou, com `replace`, no lugar de todos os itens. */
export function importBudget(
  draft: readonly DraftCost[],
  lines: readonly BudgetLine[],
  replace: boolean,
  context: DraftContext,
): DraftCost[] {
  const base = replace ? [] : draft;
  return addItems(
    base,
    lines.map(l => ({ serviceId: l.serviceId, code: l.code, description: l.description, amount: l.amount })),
    context,
  );
}

// ─── Coluna colada na tabela dos pacotes ────────────────────────────────────────

export interface ColumnFill {
  /** Valor de cada pacote preenchido, na ordem. */
  assignments: { serviceId: LobId; amount: number }[];
  /** Pacotes pulados por terem dois ou mais itens (o valor da linha deles fica de fora). */
  skipped: number;
  /** Linhas com texto que não é valor (o pacote da linha não muda). */
  invalid: number;
  /** Linhas em branco (o pacote da linha não muda). */
  blank: number;
  /** Valores que sobraram depois do último pacote. */
  leftover: number;
}

/** Valores de uma coluna colada: uma linha do texto por pacote, sem a quebra final que o Excel põe.
 * Com várias colunas, vale a última célula que é número. `null` = linha em branco; `NaN` = inválida. */
export function columnValues(text: string): (number | null)[] {
  const rows = text.replace(/(\r\n|\r|\n)+$/, '').split(/\r\n|\r|\n/);
  return rows.map(row => {
    const cells = row.split('\t').map(cleanText).filter(Boolean);
    if (!cells.length) return null;
    for (let i = cells.length - 1; i >= 0; i--) {
      const read = readAmount(cells[i]);
      if (read.kind === 'value') return read.amount;
    }
    return NaN;
  });
}

/** Linha i da coluna colada vai para o i-ésimo pacote a partir do campo onde se colou, na ordem da
 * tabela, como no Excel. Pacote com dois ou mais itens é pulado junto com o valor da linha dele, para
 * as linhas seguintes continuarem alinhadas com os pacotes. */
export function columnFill(
  orderedServiceIds: readonly LobId[],
  startServiceId: LobId,
  values: readonly (number | null)[],
  itemCount: (serviceId: LobId) => number,
): ColumnFill {
  const result: ColumnFill = { assignments: [], skipped: 0, invalid: 0, blank: 0, leftover: 0 };
  const start = orderedServiceIds.indexOf(startServiceId);
  if (start < 0) return { ...result, leftover: values.length };
  values.forEach((value, offset) => {
    const serviceId = orderedServiceIds[start + offset];
    if (serviceId === undefined) result.leftover += 1;
    else if (itemCount(serviceId) > 1) result.skipped += 1;
    else if (value === null) result.blank += 1;
    else if (Number.isNaN(value)) result.invalid += 1;
    else result.assignments.push({ serviceId, amount: value });
  });
  return result;
}

/** Quantas linhas tem um texto colado, sem a quebra final: com 2 ou mais, a colagem num campo é uma coluna. */
export const pastedRows = (text: string) => text.replace(/(\r\n|\r|\n)+$/, '').split(/\r\n|\r|\n/).length;

// ─── Sugestão da Claudia ────────────────────────────────────────────────────────

/** Sugestão de vínculo entre o orçamento e os pacotes (16/11/2026): a Claudia propõe o pacote de cada
 * item não apropriado, a tela aplica só no rascunho e marca o item até a pessoa mexer nele ou salvar. */
export type SuggestionConfidence = 'alta' | 'media' | 'baixa';
export interface CostSuggestion {
  itemId: LobId;
  /** `null` = a Claudia não achou pacote (custo indireto, por exemplo). */
  serviceId: LobId | null;
  confidence: SuggestionConfidence;
}
/** O que vai ao servidor de cada item: nunca o valor em reais. */
export interface SuggestionCandidate {
  id: LobId;
  code?: string;
  description: string;
}
/** Item sugerido → o pacote que a Claudia propôs e a confiança dela. */
export type SuggestionMarks = ReadonlyMap<LobId, { serviceId: LobId; confidence: SuggestionConfidence }>;

/** Itens por chamada ao modelo e teto de itens por clique em "Sugerir com a Claudia". */
export const SUGGEST_BATCH = 300;
export const SUGGEST_MAX = 3000;

const isUnassigned = (item: DraftCost, serviceIds: ReadonlySet<LobId>) => !item.serviceId || !serviceIds.has(item.serviceId);

/** Os itens não apropriados do rascunho, na ordem do orçamento, só com id, código e descrição. Item sem
 * descrição fica de fora (não há o que ler). */
export function suggestionCandidates(draft: readonly DraftCost[], serviceIds: ReadonlySet<LobId>): SuggestionCandidate[] {
  return draft
    .filter(item => isUnassigned(item, serviceIds) && cleanText(item.description))
    .sort(byItemOrder)
    .map(item => ({ id: item.id, ...(item.code ? { code: item.code } : {}), description: cleanText(item.description) }));
}

/** Corta a lista em lotes de até `size` itens, na ordem. */
export function suggestionBatches<T>(items: readonly T[], size: number = SUGGEST_BATCH): T[][] {
  const step = Math.max(1, Math.floor(size));
  const batches: T[][] = [];
  for (let start = 0; start < items.length; start += step) batches.push(items.slice(start, start + step));
  return batches;
}

/** As sugestões que valem para o rascunho: item que existe e continua não apropriado, pacote que existe
 * na obra; item repetido fica com a primeira. O resto (sem pacote, item que a pessoa já apontou enquanto
 * a Claudia lia, pacote desconhecido) é descartado. */
export function usableSuggestions(
  draft: readonly DraftCost[],
  suggestions: readonly CostSuggestion[],
  serviceIds: ReadonlySet<LobId>,
): Map<LobId, { serviceId: LobId; confidence: SuggestionConfidence }> {
  const open = new Set(draft.filter(item => isUnassigned(item, serviceIds)).map(item => item.id));
  const usable = new Map<LobId, { serviceId: LobId; confidence: SuggestionConfidence }>();
  for (const s of suggestions) {
    if (!s.serviceId || !serviceIds.has(s.serviceId) || !open.has(s.itemId) || usable.has(s.itemId)) continue;
    usable.set(s.itemId, { serviceId: s.serviceId, confidence: s.confidence });
  }
  return usable;
}

/** Aplica as sugestões no rascunho: cada item ainda não apropriado vai para o pacote sugerido. Nada além
 * do pacote muda, e item já apropriado não é tocado. */
export function applySuggestions(
  draft: readonly DraftCost[],
  suggestions: readonly CostSuggestion[],
  serviceIds: ReadonlySet<LobId>,
): DraftCost[] {
  const usable = usableSuggestions(draft, suggestions, serviceIds);
  if (!usable.size) return [...draft];
  return draft.map(item => {
    const hit = usable.get(item.id);
    return hit ? { ...item, serviceId: hit.serviceId } : item;
  });
}

/** As marcas que ainda valem: o item existe e continua no pacote que a Claudia sugeriu. */
export function liveMarks(
  draft: readonly DraftCost[],
  marks: SuggestionMarks,
): Map<LobId, { serviceId: LobId; confidence: SuggestionConfidence }> {
  const live = new Map<LobId, { serviceId: LobId; confidence: SuggestionConfidence }>();
  for (const item of draft) {
    const mark = marks.get(item.id);
    if (mark && item.serviceId === mark.serviceId) live.set(item.id, mark);
  }
  return live;
}

/** "Desfazer sugestões": os itens que continuam no pacote sugerido voltam a não apropriados. Item que a
 * pessoa já moveu para outro pacote fica onde ela pôs. */
export function undoSuggestions(draft: readonly DraftCost[], marks: SuggestionMarks): DraftCost[] {
  return moveItems(draft, liveMarks(draft, marks).keys(), null);
}

export interface SuggestionSummary {
  /** Itens enviados à Claudia. */
  asked: number;
  /** Itens que ganharam pacote. */
  linked: number;
  /** Itens que ficaram sem pacote. */
  unlinked: number;
  /** Dos que ganharam pacote, quantos com confiança baixa ("confira"). */
  lowConfidence: number;
}

/** Conta o resumo de uma rodada: `asked` itens enviados e as marcas aplicadas a partir deles. */
export function suggestionSummary(asked: number, marks: SuggestionMarks): SuggestionSummary {
  const linked = Math.min(asked, marks.size);
  let lowConfidence = 0;
  for (const mark of marks.values()) if (mark.confidence === 'baixa') lowConfidence += 1;
  return { asked, linked, unlinked: asked - linked, lowConfidence };
}

const CONFIDENCE_ORDER: Record<SuggestionConfidence, number> = { baixa: 0, media: 1, alta: 2 };

/** Itens sugeridos para a revisão: confiança baixa primeiro, depois a ordem do orçamento. */
export function suggestedItems(
  draft: readonly DraftCost[],
  marks: SuggestionMarks,
): { item: DraftCost; confidence: SuggestionConfidence }[] {
  const live = liveMarks(draft, marks);
  return draft
    .filter(item => live.has(item.id))
    .map(item => ({ item, confidence: live.get(item.id)!.confidence }))
    .sort((a, b) => CONFIDENCE_ORDER[a.confidence] - CONFIDENCE_ORDER[b.confidence] || byItemOrder(a.item, b.item));
}
