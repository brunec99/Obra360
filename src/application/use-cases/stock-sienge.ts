import {
  cleanStockText,
  STOCK_LIMITS,
  stockKey,
  type StockCode,
  type StockData,
  type StockItem,
  type StockMinimum,
  type StockMovement,
  type StockSiengeBalance,
} from '../../domain/stock';

/** O adaptador da aba 2.5 (30/11/2026): o estoque lido do Sienge entra no formato que a tela já usa
 * (`StockData`). Duas contas, as duas puras:
 * - `planSiengeStockSync`: quais insumos do Sienge ainda não estão no cadastro da empresa e como entram;
 * - `composeSiengeStock`: os saldos e os movimentos do Sienge, já com os ids do cadastro.
 * A rede fica em `infrastructure/integrations/sienge/stock-inventory.ts` e o banco em
 * `stock-repository.ts`; quem junta tudo é `stock-read.ts`. */

/** O que a leitura do Sienge traz de um insumo, do saldo ou de um movimento. */
export interface SiengeStockRef {
  resourceId: number;
  name: string;
  unit: string;
}

export interface SiengeStockSyncPlan {
  /** Insumos do Sienge que ainda não existem no cadastro. */
  insert: StockItem[];
  /** Insumos do cadastro com o mesmo nome e ainda sem insumo do Sienge ligado: passam a ser o dono do id. */
  adopt: { itemId: string; siengeResourceId: number }[];
  /** Insumos do Sienge que não couberam no cadastro (o nome e o nome com o código já são de outros). */
  skipped: number[];
}

/** O nome com " (Sienge 1234)" no fim, sem passar do limite do cadastro. */
function nameWithResource(name: string, resourceId: number): string {
  const suffix = ` (Sienge ${resourceId})`;
  return `${name.slice(0, STOCK_LIMITS.name - suffix.length).trim()}${suffix}`;
}

/** Os nomes que um insumo do Sienge pode ocupar no cadastro, na ordem de preferência: o próprio e o nome
 * com o código. A rota busca essas chaves no cadastro antes de planejar. */
export function siengeStockNames(ref: SiengeStockRef): string[] {
  const name = cleanStockText(ref.name).slice(0, STOCK_LIMITS.name).trim() || `Insumo ${ref.resourceId} do Sienge`;
  return [name, nameWithResource(name, ref.resourceId)];
}

/** Decide como os insumos do Sienge sem cadastro entram. `catalog` são as linhas do cadastro que já têm um
 * dos ids pedidos ou um dos nomes candidatos (`siengeStockNames`).
 * - quem já tem o `siengeResourceId` não muda: nome, unidade, categoria e ativo/inativo são do cadastro;
 * - nome igual ao de um insumo ainda sem id do Sienge (importado do orçamento antes da 0062, ou criado à
 *   mão): esse insumo é adotado, e não nasce um segundo com o mesmo material;
 * - nome já ligado a OUTRO insumo do Sienge: o que chega ganha " (Sienge id)" no fim, como a importação do
 *   cadastro faz com nome repetido (`planSiengeStockImport`), porque o cadastro não aceita dois nomes iguais;
 * - o insumo novo entra sem categoria e sem código do orçamento (`siengeCode`); a importação do cadastro
 *   completa o código depois, pelo mesmo id.
 * Puro. */
export function planSiengeStockSync(
  refs: readonly SiengeStockRef[],
  catalog: readonly StockItem[],
  ctx: { actorId: string; now: string; newId: () => string },
): SiengeStockSyncPlan {
  const linked = new Set<number>();
  const nameOwner = new Map<string, StockItem>();
  for (const item of catalog) {
    if (item.siengeResourceId !== null) linked.add(item.siengeResourceId);
    nameOwner.set(stockKey(item.name), item);
  }
  const adopted = new Set<string>();
  const plan: SiengeStockSyncPlan = { insert: [], adopt: [], skipped: [] };

  for (const ref of refs) {
    if (linked.has(ref.resourceId)) continue;
    linked.add(ref.resourceId);
    const [name, withCode] = siengeStockNames(ref);
    const twin = nameOwner.get(stockKey(name));
    if (twin && twin.siengeResourceId === null && !adopted.has(twin.id)) {
      adopted.add(twin.id);
      plan.adopt.push({ itemId: twin.id, siengeResourceId: ref.resourceId });
      continue;
    }
    const free = twin ? withCode : name;
    if (nameOwner.has(stockKey(free))) {
      plan.skipped.push(ref.resourceId);
      continue;
    }
    const item: StockItem = {
      id: ctx.newId(),
      name: free,
      unit: cleanStockText(ref.unit).slice(0, STOCK_LIMITS.unit).trim() || 'un',
      category: '',
      siengeCode: null,
      siengeResourceId: ref.resourceId,
      active: true,
      createdBy: ctx.actorId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    };
    nameOwner.set(stockKey(free), item);
    plan.insert.push(item);
  }
  return plan;
}

/** Um saldo do Sienge, por insumo. */
export interface SiengeStockBalanceInput {
  resourceId: number;
  quantity: number;
  averagePrice: number | null;
}
/** Um movimento do Sienge, como `normalizeInventoryMovements` entrega. */
export interface SiengeStockMovementInput {
  id: number;
  resourceId: number;
  kind: 'in' | 'out';
  date: string;
  quantity: number;
  value: number | null;
  typeLabel: string;
  document: string;
  supplier: string;
  detail: string;
}

/** Monta o `StockData` da obra com a posição do Sienge. `itemIdOf` liga o insumo do Sienge ao cadastro;
 * `items` são os insumos do cadastro citados (pelos saldos, pelos movimentos e pelos mínimos da obra).
 * Saldo ou movimento de insumo sem cadastro fica de fora e é contado em `unmatched` (a leitura trata isso
 * como falha, para a tela não mostrar um valor em estoque incompleto).
 * O Sienge informa só a data do movimento: `movedAt` é o meio-dia de Brasília desse dia, o que mantém
 * `stockDay` no dia certo. Puro. */
export function composeSiengeStock(input: {
  workId: string;
  items: StockItem[];
  codes: StockCode[];
  minimums: StockMinimum[];
  itemIdOf: ReadonlyMap<number, string>;
  balances: readonly SiengeStockBalanceInput[];
  movements: readonly SiengeStockMovementInput[];
  movementsSince: string | null;
}): { data: StockData; unmatched: number } {
  const missing = new Set<number>();
  const balances: StockSiengeBalance[] = [];
  for (const row of input.balances) {
    const itemId = input.itemIdOf.get(row.resourceId);
    if (!itemId) missing.add(row.resourceId);
    else balances.push({ itemId, quantity: row.quantity, averagePrice: row.averagePrice });
  }
  const movements: StockMovement[] = [];
  for (const move of input.movements) {
    const itemId = input.itemIdOf.get(move.resourceId);
    if (!itemId) {
      missing.add(move.resourceId);
      continue;
    }
    const movedAt = `${move.date}T15:00:00.000Z`;
    movements.push({
      id: `sienge-${move.id}`,
      workId: input.workId,
      itemId,
      kind: move.kind,
      quantity: move.quantity,
      unitPrice: move.value !== null && move.value > 0 && move.quantity > 0 ? move.value / move.quantity : null,
      batchId: `sienge-${move.document || move.id}`,
      contractor: '',
      localId: null,
      document: [move.document, move.supplier].filter(Boolean).join(' · '),
      note: move.detail,
      movedAt,
      createdBy: '',
      createdAt: movedAt,
      source: 'sienge',
      value: move.value,
      typeLabel: move.typeLabel,
    });
  }
  return {
    data: {
      items: input.items,
      codes: input.codes,
      minimums: input.minimums,
      movements,
      balances,
      ...(input.movementsSince ? { movementsSince: input.movementsSince } : {}),
    },
    unmatched: missing.size,
  };
}
