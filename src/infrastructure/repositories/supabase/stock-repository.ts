import {
  stockKey,
  type StockCatalogResponse,
  type StockCode,
  type StockItem,
  type StockLocal,
  type StockMinimum,
  type StockMovement,
} from '../../../domain/stock';
import type { StockLookup, StockMutation, StockNeeds } from '../../../application/use-cases/stock-commands';
import { STOCK_EXIT_MIGRATION } from '../../../domain/stock-exit';
import type { SiengeStockRef } from '../../../application/use-cases/stock-sienge';
import { DEFAULT_SIENGE_ACCOUNT, SIENGE_ACCOUNT_LABEL, toSiengeAccount, type SiengeAccount } from '../../../domain/sienge-account';
import { accountStockNames, planAccountStockSync } from '../../integrations/sienge/stock-resources';
import { getServiceClient } from './client';

/** Leitura e gravação da aba 2.5, Estoque (migrações 0061 e 0062). Mesmo desenho do histograma
 * (`headcount-repository.ts`): fora do snapshot do planejamento, cada comando grava só as linhas que mudou.
 *
 * Desde a correção de rumo de 30/11/2026 a POSIÇÃO vem do Sienge (`stock-read.ts`); aqui fica o que é do
 * Obra 360 por cima dela:
 * - o cadastro de insumos (`stock_items`, `stock_item_codes`), que é da empresa, sem obra, ligado ao insumo
 *   do Sienge por `sienge_resource_id`;
 * - o mínimo por obra (`stock_minimums`).
 * `stock_movements` NÃO é lida nem gravada: a tabela fica como está (os conversores de linha dela seguem
 * aqui só pelos testes). A saída bipada é lançada no Sienge; o que fica no banco é o REGISTRO DO ENVIO de
 * cada lote (`stock_exits`, migração 0063), para auditoria e para o mesmo lote nunca ir duas vezes.
 *
 * Duas contas do Sienge (05/12/2026): o id e o código do orçamento de um insumo só valem dentro da conta (o
 * insumo 2 da Dreamis não é o 2 da ATR), então `stock_items.sienge_account` (migração 0067) diz de qual conta
 * são, e as únicas passam a ser (conta, id) e (conta, código) (migração 0068). O nome continua único na empresa
 * inteira. O código funciona nos três estados do banco:
 * (a) sem a 0067 (sem a coluna): a ATR segue exatamente como antes, sem a coluna;
 * (b) com a 0067 e sem a 0068 (a coluna existe, as únicas ainda são de uma coluna): a ATR grava a conta e o upsert
 *     com a chave composta volta 42P10, então é refeito com a chave antiga (`upsertSiengeItems`);
 * (c) com as duas: chave composta.
 * Obra de outra conta só funciona no (c); no (a) e no (b) recebe `StockAccountMigrationError`. */

const ITEMS = 'stock_items';
const CODES = 'stock_item_codes';
const MINIMUMS = 'stock_minimums';
const EXITS = 'stock_exits';
const PAGE = 1000;
const INSERT_CHUNK = 500;
/** Ids e códigos vão na URL da consulta (`in.(...)`): lotes pequenos para não estourar o tamanho dela. */
const IN_CHUNK = 100;
const UPDATE_CONCURRENCY = 50;

/** Migração 0061 ou 0062 não aplicada: a aba responde "indisponível" em vez de erro. */
export class StockUnavailableError extends Error {
  constructor() {
    super('Estoque indisponível: aplique a migração 0062_stock_sienge_resource.sql (e a 0061_stock.sql, se ainda faltar) no Supabase.');
    this.name = 'StockUnavailableError';
  }
}
/** Obra de outra conta do Sienge com o banco sem a migração 0067 (sem `stock_items.sienge_account`) ou sem a
 * 0068 (as únicas ainda de uma coluna): os insumos dela não têm onde dizer de qual conta são, ou o id 2 dela
 * bateria no id 2 da ATR na única antiga. Gravá-los misturaria os ids das duas bases. */
export class StockAccountMigrationError extends Error {
  constructor(account: SiengeAccount) {
    super(
      `O estoque desta obra é lido do Sienge da ${SIENGE_ACCOUNT_LABEL[account]}: aplique as migrações 0067_sienge_accounts.sql e 0068_sienge_account_keys.sql no Supabase para os insumos dessa conta entrarem no cadastro.`,
    );
    this.name = 'StockAccountMigrationError';
  }
}
/** Outra gravação chegou antes (o nome ou o código acabou de ser cadastrado, o insumo ou a obra sumiu). */
export class StockConflictError extends Error {
  constructor() {
    super('Os dados mudaram enquanto você editava. Recarregue a página e tente de novo.');
    this.name = 'StockConflictError';
  }
}

const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';
/** Coluna que não existe: `sienge_resource_id` antes da 0062 (42703 na leitura, PGRST204 na gravação). */
const missingColumn = (code?: string) => code === '42703' || code === 'PGRST204';
type DbError = { code?: string; message: string } | null;
function check(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code) || missingColumn(error.code)) throw new StockUnavailableError();
  // 23505: nome (`name_key`), código do Sienge ou código de barras repetido; 23503: insumo, obra ou local
  // que não existe mais.
  if (error.code === '23505' || error.code === '23503') throw new StockConflictError();
  throw new Error(`Falha ao ${action}: ${error.message}`);
}

/** O Postgres devolve `numeric` como texto e `timestamptz` com fuso (`+00:00`) e microssegundos. O domínio
 * faz contas e ordena os instantes como texto, então tudo sai daqui como número e ISO em UTC com `Z`, o
 * mesmo formato do que a aplicação grava. */
const toNumber = (value: number | string) => Number(value);
const toIso = (value: string) => {
  const time = Date.parse(value);
  return Number.isNaN(time) ? value : new Date(time).toISOString();
};

type ItemRow = {
  id: string;
  name: string;
  name_key: string;
  unit: string;
  category: string;
  sienge_code: string | null;
  sienge_resource_id: number | null;
  active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
};
const ITEM_COLUMNS = 'id,name,name_key,unit,category,sienge_code,sienge_resource_id,active,created_by,created_at,updated_at';
/** A linha com a conta do Sienge (migração 0067). Só é lida e gravada depois de `stockAccountsReady()`. */
type AccountedItemRow = ItemRow & { sienge_account: string | null };
const ACCOUNTED_ITEM_COLUMNS = `${ITEM_COLUMNS},sienge_account`;
type CodeRow = { code: string; item_id: string; created_by: string; created_at: string };
const CODE_COLUMNS = 'code,item_id,created_by,created_at';
type MinimumRow = { work_id: string; item_id: string; min_quantity: number | string; updated_by: string; updated_at: string };
const MINIMUM_COLUMNS = 'work_id,item_id,min_quantity,updated_by,updated_at';
type MovementRow = {
  id: string;
  work_id: string;
  item_id: string;
  kind: StockMovement['kind'];
  quantity: number | string;
  unit_price: number | string | null;
  batch_id: string;
  contractor: string;
  local_id: string | null;
  document: string;
  note: string;
  moved_at: string;
  created_by: string;
  created_at: string;
};

export const stockItemFromRow = (r: ItemRow): StockItem => ({
  id: r.id,
  name: r.name,
  unit: r.unit,
  category: r.category,
  siengeCode: r.sienge_code,
  siengeResourceId: r.sienge_resource_id === null || r.sienge_resource_id === undefined ? null : Number(r.sienge_resource_id),
  active: r.active,
  createdBy: r.created_by,
  createdAt: toIso(r.created_at),
  updatedAt: toIso(r.updated_at),
});
/** `name_key` sai sempre do nome: é a unicidade do banco que barra o insumo em dobro. */
export const stockItemToRow = (i: StockItem): ItemRow => ({
  id: i.id,
  name: i.name,
  name_key: stockKey(i.name),
  unit: i.unit,
  category: i.category,
  sienge_code: i.siengeCode,
  sienge_resource_id: i.siengeResourceId,
  active: i.active,
  created_by: i.createdBy,
  created_at: i.createdAt,
  updated_at: i.updatedAt,
});
export const stockCodeFromRow = (r: CodeRow): StockCode => ({
  code: r.code,
  itemId: r.item_id,
  createdBy: r.created_by,
  createdAt: toIso(r.created_at),
});
export const stockCodeToRow = (c: StockCode): CodeRow => ({
  code: c.code,
  item_id: c.itemId,
  created_by: c.createdBy,
  created_at: c.createdAt,
});
export const stockMinimumFromRow = (r: MinimumRow): StockMinimum => ({
  workId: r.work_id,
  itemId: r.item_id,
  minQuantity: toNumber(r.min_quantity),
  updatedBy: r.updated_by,
  updatedAt: toIso(r.updated_at),
});
export const stockMinimumToRow = (m: StockMinimum): MinimumRow => ({
  work_id: m.workId,
  item_id: m.itemId,
  min_quantity: m.minQuantity,
  updated_by: m.updatedBy,
  updated_at: m.updatedAt,
});
export const stockMovementFromRow = (r: MovementRow): StockMovement => ({
  id: r.id,
  workId: r.work_id,
  itemId: r.item_id,
  kind: r.kind,
  quantity: toNumber(r.quantity),
  unitPrice: r.unit_price === null ? null : toNumber(r.unit_price),
  batchId: r.batch_id,
  contractor: r.contractor,
  localId: r.local_id,
  document: r.document,
  note: r.note,
  movedAt: toIso(r.moved_at),
  createdBy: r.created_by,
  createdAt: toIso(r.created_at),
});
export const stockMovementToRow = (m: StockMovement): MovementRow => ({
  id: m.id,
  work_id: m.workId,
  item_id: m.itemId,
  kind: m.kind,
  quantity: m.quantity,
  unit_price: m.unitPrice,
  batch_id: m.batchId,
  contractor: m.contractor,
  local_id: m.localId,
  document: m.document,
  note: m.note,
  moved_at: m.movedAt,
  created_by: m.createdBy,
  created_at: m.createdAt,
});

const chunks = <T>(list: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const unique = <T extends string | number>(list: readonly T[]) => [...new Set(list.filter(Boolean))];

/** A lista do filtro `in` do PostgREST com cada texto entre aspas e as aspas e barras invertidas de dentro
 * escapadas. O `.in()` do supabase-js só põe aspas quando o texto tem vírgula ou parênteses e não escapa a
 * aspa de dentro: em 01/12/2026, no Blentt, nomes com polegada e parênteses (`Porca sextavada 1/4" (Sienge
 * 5324)`) embaralhavam a lista, os outros nomes do lote deixavam de ser achados, o cadastro tentava criar
 * de novo um nome que já existia e a aba 2.5 não abria. Puro. */
export function postgrestInList(values: readonly (string | number)[]): string {
  const quote = (value: string | number) =>
    typeof value === 'number' ? String(value) : `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  return `(${values.map(quote).join(',')})`;
}

/** Linhas de uma tabela do cadastro cuja `column` está em `values`, em lotes. `match`: colunas que também
 * precisam ser iguais (a conta do Sienge, por exemplo). */
async function selectIn<Row>(
  table: string,
  columns: string,
  column: string,
  values: readonly (string | number)[],
  action: string,
  match: Record<string, string> = {},
): Promise<Row[]> {
  const db = getServiceClient();
  const results = await Promise.all(
    chunks(unique(values), IN_CHUNK).map(part => {
      let query = db.from(table).select(columns).filter(column, 'in', postgrestInList(part));
      for (const [key, value] of Object.entries(match)) query = query.eq(key, value);
      return query;
    }),
  );
  const rows: Row[] = [];
  for (const result of results) {
    check(result.error, action);
    rows.push(...((result.data ?? []) as Row[]));
  }
  return rows;
}

const itemsById = async (ids: readonly string[]) =>
  (await selectIn<ItemRow>(ITEMS, ITEM_COLUMNS, 'id', ids, 'ler o cadastro de insumos')).map(stockItemFromRow);
const codesOfItems = async (itemIds: readonly string[]) =>
  (await selectIn<CodeRow>(CODES, CODE_COLUMNS, 'item_id', itemIds, 'ler os códigos dos insumos')).map(stockCodeFromRow);

/* ---------- contas do Sienge (0067 e 0068) ---------- */

// Só o "sim" fica guardado: aplicada a migração, a coluna não some. O "não" é perguntado de novo a cada vez,
// para a aplicação valer sem reiniciar o servidor.
let accountsReady = false;
/** Qual chave do upsert o banco aceitou por último: `account` (a composta da 0068) ou `legacy` (a de uma coluna).
 * Aprendida pelo 42P10 e só usada para escolher a primeira tentativa da ATR; o outro lado é sempre tentado de
 * novo quando a primeira volta 42P10, então a aplicação da 0068 vale sem reiniciar o servidor. */
let keyMode: 'account' | 'legacy' | null = null;
/** O Postgres não achou a única do `onConflict` (42P10): banco com a 0067 e sem a 0068, ou o contrário. */
const NO_MATCHING_KEY = '42P10';
const ON_CONFLICT = {
  resource: { account: 'sienge_account,sienge_resource_id', legacy: 'sienge_resource_id' },
  code: { account: 'sienge_account,sienge_code', legacy: 'sienge_code' },
} as const;

/** O banco já tem `stock_items.sienge_account` (migração 0067)? Sem a tabela sai `StockUnavailableError`, como
 * no resto do módulo; outro erro é lançado. */
export async function stockAccountsReady(): Promise<boolean> {
  if (accountsReady) return true;
  const { error } = await getServiceClient().from(ITEMS).select('sienge_account').limit(1);
  if (error && missingColumn(error.code)) return false;
  check(error, 'ler o cadastro de insumos');
  accountsReady = true;
  return true;
}
/** Esquece o que foi aprendido sobre o banco (`stockAccountsReady` e a chave do upsert) (testes). */
export function forgetStockAccountsReady() {
  accountsReady = false;
  keyMode = null;
}

/** Se o cadastro grava a conta (`true`) ou segue como antes da 0067 (`false`, só para a ATR). Obra de outra conta
 * sem a 0067 recebe `StockAccountMigrationError`, antes de qualquer leitura do Sienge. A falta só da 0068 não é
 * vista aqui (o PostgREST não mostra as únicas): ela aparece no primeiro upsert (`upsertSiengeItems`). */
export async function stockAccountMode(account: SiengeAccount): Promise<boolean> {
  const ready = await stockAccountsReady();
  if (!ready && account !== DEFAULT_SIENGE_ACCOUNT) throw new StockAccountMigrationError(account);
  return ready;
}

/** Cria os insumos do Sienge por upsert, ignorando o que já existe, na chave do id (`resource`, leitura da
 * posição) ou do código do orçamento (`code`, importação), conforme o estado do banco:
 * - (a) sem a coluna da conta (`scoped` falso, só ATR): chave de uma coluna e linha sem a conta, como antes;
 * - com a coluna, a linha leva a conta e a chave é a composta (0068). Se o banco ainda não tem a composta (b), o
 *   Postgres responde 42P10: a ATR refaz com a chave de uma coluna (a conta 'atr' segue na linha, que é o padrão
 *   da coluna de qualquer jeito); outra conta recebe `StockAccountMigrationError`, porque na única antiga o id dela
 *   bateria no da ATR e o insumo seria ignorado em silêncio. Nada é gravado pelo pedido que volta 42P10. */
async function upsertSiengeItems(
  items: readonly StockItem[],
  key: keyof typeof ON_CONFLICT,
  account: SiengeAccount,
  scoped: boolean,
  action: string,
): Promise<void> {
  const db = getServiceClient();
  for (const part of chunks(items, INSERT_CHUNK)) {
    if (!scoped) {
      const { error } = await db
        .from(ITEMS)
        .upsert(part.map(stockItemToRow), { onConflict: ON_CONFLICT[key].legacy, ignoreDuplicates: true });
      check(error, action);
      continue;
    }
    const rows = part.map(item => ({ ...stockItemToRow(item), sienge_account: account }));
    // Fora da ATR só serve a chave com a conta. Na ATR, primeiro a que funcionou da última vez.
    const modes: ('account' | 'legacy')[] =
      account !== DEFAULT_SIENGE_ACCOUNT ? ['account'] : keyMode === 'legacy' ? ['legacy', 'account'] : ['account', 'legacy'];
    let error: DbError = null;
    for (const mode of modes) {
      ({ error } = await db.from(ITEMS).upsert(rows, { onConflict: ON_CONFLICT[key][mode], ignoreDuplicates: true }));
      if (error?.code !== NO_MATCHING_KEY) {
        if (!error) keyMode = mode;
        break;
      }
      keyMode = mode === 'account' ? 'legacy' : 'account';
    }
    if (error?.code === NO_MATCHING_KEY && account !== DEFAULT_SIENGE_ACCOUNT) throw new StockAccountMigrationError(account);
    check(error, action);
  }
}

/** De qual conta do Sienge é cada insumo pedido. O que não volta (insumo que não existe) fica fora do mapa; antes
 * da 0067, todos são da ATR. */
export async function loadStockItemAccounts(itemIds: readonly string[]): Promise<Map<string, SiengeAccount>> {
  if (!itemIds.length) return new Map();
  if (!(await stockAccountsReady())) return new Map(unique(itemIds).map(id => [id, DEFAULT_SIENGE_ACCOUNT]));
  const rows = await selectIn<{ id: string; sienge_account: string | null }>(
    ITEMS,
    'id,sienge_account',
    'id',
    itemIds,
    'ler o cadastro de insumos',
  );
  return new Map(rows.map(row => [row.id, toSiengeAccount(row.sienge_account)]));
}

export interface StockRegistry {
  items: StockItem[];
  codes: StockCode[];
  minimums: StockMinimum[];
}

/** O que é do Obra 360 no estoque de uma obra: os mínimos e, do cadastro, os insumos que têm mínimo na
 * obra, com os códigos de barras deles. É tudo o que os comandos do cadastro precisam e o que a tela
 * recebe quando o Sienge não pôde ser lido.
 *
 * A primeira consulta sonda `sienge_resource_id`: sem a 0061 (tabela) ou a 0062 (coluna) sai
 * `StockUnavailableError` mesmo numa obra sem mínimo nenhum. `stock_movements` não é lida. */
export async function loadStockRegistry(workId: string): Promise<StockRegistry> {
  const db = getServiceClient();
  const [probe, minimumRead] = await Promise.all([
    db.from(ITEMS).select('id,sienge_resource_id').limit(1),
    db.from(MINIMUMS).select(MINIMUM_COLUMNS).eq('work_id', workId).limit(10_000),
  ]);
  check(probe.error, 'ler o cadastro de insumos');
  check(minimumRead.error, 'ler os estoques mínimos');
  const minimums = ((minimumRead.data ?? []) as MinimumRow[]).map(stockMinimumFromRow);
  const itemIds = unique(minimums.map(m => m.itemId));
  const [items, codes] = await Promise.all([itemsById(itemIds), codesOfItems(itemIds)]);
  return { items, codes, minimums };
}

/** Junta ao registro da obra os insumos que o Sienge citou (já lidos por `syncSiengeStockItems`), buscando
 * só os códigos de barras dos que ainda não estavam nele. */
export async function addStockRegistryItems(registry: StockRegistry, extra: readonly StockItem[]): Promise<StockRegistry> {
  const have = new Set(registry.items.map(item => item.id));
  const added = extra.filter(item => !have.has(item.id));
  if (!added.length) return registry;
  return {
    items: [...registry.items, ...added],
    codes: [...registry.codes, ...(await codesOfItems(added.map(item => item.id)))],
    minimums: registry.minimums,
  };
}

/** Liga os insumos que o Sienge citou (nos saldos e nos movimentos) ao cadastro da empresa e devolve o
 * insumo de cada `resourceId`. O que ainda não existe é criado (`planAccountStockSync` decide como: adota o
 * insumo de mesmo nome e mesma conta ainda sem id, ou cria um novo). Os novos entram por upsert na chave
 * (conta, `sienge_resource_id`) ignorando o que já existe, e a adoção só grava onde o id ainda é nulo e a
 * conta é a da obra: duas leituras ao mesmo tempo não duplicam nem trocam o dono de um id. No fim o cadastro
 * é relido pelos ids da conta, então o mapa devolvido é o que o banco tem de fato; um insumo que não coube
 * (nome e nome com o código já ocupados) simplesmente não aparece nele.
 * Nome que outra leitura acabou de ocupar (o Dashboard geral lê todas as obras ao mesmo tempo, e duas obras
 * podem citar insumos diferentes de mesmo nome) volta como conflito: aí o plano é refeito uma vez com o
 * cadastro relido, em vez de a aba inteira não abrir.
 *
 * `ctx.account` é a conta do Sienge da obra lida (05/12/2026). Antes da migração 0067 ou da 0068 a ATR segue com
 * a chave `sienge_resource_id` (`upsertSiengeItems`) e outra conta recebe `StockAccountMigrationError`. */
export async function syncSiengeStockItems(
  refs: readonly SiengeStockRef[],
  ctx: { actorId: string; now: string; newId: () => string; account: SiengeAccount },
): Promise<Map<number, StockItem>> {
  try {
    return await syncSiengeStockItemsOnce(refs, ctx);
  } catch (cause) {
    if (!(cause instanceof StockConflictError)) throw cause;
    return syncSiengeStockItemsOnce(refs, ctx);
  }
}

async function syncSiengeStockItemsOnce(
  refs: readonly SiengeStockRef[],
  ctx: { actorId: string; now: string; newId: () => string; account: SiengeAccount },
): Promise<Map<number, StockItem>> {
  const { account } = ctx;
  const scoped = await stockAccountMode(account);
  const byResource = new Map<number, SiengeStockRef>();
  for (const ref of refs) if (!byResource.has(ref.resourceId)) byResource.set(ref.resourceId, ref);
  const ids = [...byResource.keys()];
  const read = async () =>
    scoped
      ? (
          await selectIn<AccountedItemRow>(ITEMS, ACCOUNTED_ITEM_COLUMNS, 'sienge_resource_id', ids, 'ler o cadastro de insumos', {
            sienge_account: account,
          })
        ).map(stockItemFromRow)
      : (await selectIn<ItemRow>(ITEMS, ITEM_COLUMNS, 'sienge_resource_id', ids, 'ler o cadastro de insumos')).map(stockItemFromRow);
  const toMap = (items: readonly StockItem[]) =>
    new Map(items.flatMap(item => (item.siengeResourceId === null ? [] : [[item.siengeResourceId, item] as const])));

  const linked = toMap(await read());
  const missing = [...byResource.values()].filter(ref => !linked.has(ref.resourceId));
  if (!missing.length) return linked;

  // O nome é único na empresa inteira: os de mesmo nome são procurados em todas as contas, cada um com a sua.
  const twins = await selectIn<AccountedItemRow>(
    ITEMS,
    scoped ? ACCOUNTED_ITEM_COLUMNS : ITEM_COLUMNS,
    'name_key',
    missing.flatMap(ref => accountStockNames(ref, account).map(stockKey)),
    'ler o cadastro de insumos',
  );
  const plan = planAccountStockSync(
    missing,
    [
      ...[...linked.values()].map(item => ({ item, account })),
      ...twins.map(row => ({ item: stockItemFromRow(row), account: toSiengeAccount(row.sienge_account) })),
    ],
    account,
    ctx,
  );
  await upsertSiengeItems(plan.insert, 'resource', account, scoped, 'cadastrar os insumos do Sienge');
  const db = getServiceClient();
  for (const part of chunks(plan.adopt, UPDATE_CONCURRENCY)) {
    const results = await Promise.all(
      part.map(adopt => {
        const query = db
          .from(ITEMS)
          .update({ sienge_resource_id: adopt.siengeResourceId, updated_at: ctx.now })
          .eq('id', adopt.itemId)
          .is('sienge_resource_id', null);
        return scoped ? query.eq('sienge_account', account) : query;
      }),
    );
    for (const result of results) check(result.error, 'ligar os insumos ao Sienge');
  }
  return toMap(await read());
}

/** As linhas do cadastro (de qualquer obra) que um comando cita: os insumos pelos ids e pelos nomes, os
 * donos dos códigos, e todos os códigos dos insumos pedidos por id (o plano os devolve à tela junto com o
 * insumo bipado pela primeira vez na obra). */
export async function loadStockLookup(needs: StockNeeds): Promise<StockLookup> {
  const [byId, byName, byCode] = await Promise.all([
    itemsById(needs.itemIds),
    selectIn<ItemRow>(ITEMS, ITEM_COLUMNS, 'name_key', needs.nameKeys, 'ler o cadastro de insumos'),
    selectIn<CodeRow>(CODES, CODE_COLUMNS, 'code', needs.codes, 'ler os códigos dos insumos'),
  ]);
  const items = new Map<string, StockItem>();
  for (const item of [...byId, ...byName.map(stockItemFromRow)]) items.set(item.id, item);
  const codes = new Map<string, StockCode>(byCode.map(row => [row.code, stockCodeFromRow(row)]));
  // O dono de um código pedido (para a recusa dizer de quem ele é) e os códigos dos insumos pedidos.
  const owners = unique([...codes.values()].map(code => code.itemId)).filter(id => !items.has(id));
  const [ownerItems, ownCodes] = await Promise.all([itemsById(owners), codesOfItems(byId.map(item => item.id))]);
  for (const item of ownerItems) items.set(item.id, item);
  for (const code of ownCodes) codes.set(code.code, code);
  return { items: [...items.values()], codes: [...codes.values()] };
}

/** Aplica a mutação na ordem que as chaves estrangeiras pedem: insumos, códigos e mínimos. Não é uma
 * transação: cada comando grava um tipo de coisa só. Nada aqui grava em `stock_movements`. */
export async function applyStockMutationToDb(mutation: StockMutation): Promise<void> {
  const db = getServiceClient();

  for (const part of chunks(mutation.items.insert, INSERT_CHUNK)) {
    const { error } = await db.from(ITEMS).insert(part.map(stockItemToRow));
    check(error, 'cadastrar o insumo');
  }
  // Nunca upsert: o insumo tem de existir, e quem cria é só o `insert` acima.
  for (const item of mutation.items.update) {
    // As duas chaves do Sienge não são do formulário: quem as grava é a importação e a leitura da posição.
    const { id, created_by, created_at, sienge_code, sienge_resource_id, ...changes } = stockItemToRow(item);
    void created_by;
    void created_at;
    void sienge_code;
    void sienge_resource_id;
    const { data, error } = await db.from(ITEMS).update(changes).eq('id', id).select('id');
    check(error, 'atualizar o insumo');
    if (!data?.length) throw new StockConflictError();
  }

  for (const part of chunks(mutation.codes.insert, INSERT_CHUNK)) {
    const { error } = await db.from(CODES).insert(part.map(stockCodeToRow));
    check(error, 'ligar o código ao insumo');
  }
  for (const part of chunks(mutation.codes.delete, IN_CHUNK)) {
    const { error } = await db.from(CODES).delete().filter('code', 'in', postgrestInList(part));
    check(error, 'desligar o código');
  }

  if (mutation.minimums.upsert.length) {
    const { error } = await db.from(MINIMUMS).upsert(mutation.minimums.upsert.map(stockMinimumToRow), { onConflict: 'work_id,item_id' });
    check(error, 'gravar o estoque mínimo');
  }
  for (const part of chunks(mutation.minimums.delete, IN_CHUNK)) {
    const { error } = await db.from(MINIMUMS).delete().eq('work_id', mutation.workId).in('item_id', part);
    check(error, 'tirar o estoque mínimo');
  }
}

/** Escapa o texto para um `ilike` dentro de um filtro `or=(...)` do PostgREST: primeiro os curingas do
 * LIKE (`%`, `_` e a própria barra), depois as aspas do valor entre aspas. O `*` (que o PostgREST troca
 * por `%`) vira `_`: casa com o próprio asterisco sem abrir a busca. Puro, para teste. */
export function stockLikePattern(text: string): string {
  const like = text.replace(/[\\%_]/g, match => `\\${match}`).replace(/\*/g, '_');
  return `"%${like.replace(/[\\"]/g, match => `\\${match}`)}%"`;
}

/** O filtro da busca do cadastro: todas as palavras no nome (pela chave sem acento, então "aco" acha
 * "Aço"), ou o texto no código do Sienge. Nulo quando não há o que buscar. Puro, para teste. */
export function stockSearchFilter(q: string): string | null {
  const words = stockKey(q).split(' ').filter(Boolean).slice(0, 6);
  if (!words.length) return null;
  const byName = words.map(word => `name_key.ilike.${stockLikePattern(word)}`).join(',');
  return `and(${byName}),sienge_code.ilike.${stockLikePattern(q.replace(/\s+/g, ''))}`;
}

/** Busca no cadastro da empresa, só insumos ativos, em ordem alfabética, com os códigos de cada um. */
export async function searchStockCatalog(q: string, limit = 30): Promise<StockCatalogResponse> {
  const filter = stockSearchFilter(q.slice(0, 200));
  if (!filter) return { items: [], codes: [] };
  const { data, error } = await getServiceClient()
    .from(ITEMS)
    .select(ITEM_COLUMNS)
    .eq('active', true)
    .or(filter)
    .order('name')
    .limit(limit);
  check(error, 'buscar no cadastro de insumos');
  const items = ((data ?? []) as ItemRow[]).map(stockItemFromRow);
  return { items, codes: await codesOfItems(items.map(item => item.id)) };
}

/** O insumo dono de um código bipado (já limpo por `cleanStockCode`), com todos os códigos dele; vazio
 * quando o código ainda não está no cadastro. O insumo inativo também volta: quem recusa é o comando,
 * com a mensagem certa. */
export async function findStockByCode(code: string): Promise<StockCatalogResponse> {
  if (!code) return { items: [], codes: [] };
  const { data, error } = await getServiceClient().from(CODES).select('item_id').eq('code', code).maybeSingle();
  check(error, 'localizar o código');
  const itemId = (data as { item_id: string } | null)?.item_id;
  if (!itemId) return { items: [], codes: [] };
  const [items, codes] = await Promise.all([itemsById([itemId]), codesOfItems([itemId])]);
  return { items, codes };
}

/** Locais da obra (o cadastro da Linha de Balanço, `lob_locals`), na ordem do cadastro. Sem a tabela
 * devolve vazio: o estoque funciona sem local de aplicação. */
export async function loadStockLocals(workId: string): Promise<StockLocal[]> {
  const { data, error } = await getServiceClient()
    .from('lob_locals')
    .select('id,name')
    .eq('work_id', workId)
    .order('order_index')
    .order('name');
  if (error) {
    if (missingTable(error.code)) return [];
    throw new Error(`Falha ao ler os locais da obra: ${error.message}`);
  }
  return (data ?? []) as StockLocal[];
}

/** Código e nome das obras ativas entre as liberadas à pessoa, em ordem de código (Dashboard geral). */
export async function loadStockWorks(workIds: readonly string[]): Promise<{ workId: string; code: string; name: string }[]> {
  if (!workIds.length) return [];
  const { data, error } = await getServiceClient()
    .from('works')
    .select('id,code,name,active')
    .in('id', [...workIds]);
  if (error) throw new Error(`Falha ao ler as obras: ${error.message}`);
  return ((data ?? []) as { id: string; code: string | null; name: string; active: boolean | null }[])
    .filter(work => work.active !== false)
    .map(work => ({ workId: work.id, code: work.code ?? '', name: work.name }))
    .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR') || a.name.localeCompare(b.name, 'pt-BR'));
}

/* ---------- importação do Sienge ---------- */

/** O cadastro inteiro com a conta do Sienge de cada insumo (`accountOf`, vazio antes da 0067: tudo da ATR). */
export type StockCatalog = StockLookup & { accountOf: Map<string, SiengeAccount> };

/** O cadastro inteiro (ativos e inativos), para a importação do Sienge decidir o que é novo, o que mudou
 * e quais nomes e códigos já têm dono. São alguns milhares de linhas, lidas de 1000 em 1000. Com a 0067, cada
 * insumo vem com a conta: o código e o id só casam dentro da conta (`planSiengeStockImport`). */
export async function loadStockCatalog(): Promise<StockCatalog> {
  const db = getServiceClient();
  const scoped = await stockAccountsReady();
  const all = async <Row>(table: string, columns: string, order: string, action: string) => {
    const rows: Row[] = [];
    for (let at = 0; ; at += PAGE) {
      const { data, error } = await db
        .from(table)
        .select(columns)
        .order(order)
        .range(at, at + PAGE - 1);
      check(error, action);
      rows.push(...((data ?? []) as Row[]));
      if ((data ?? []).length < PAGE) break;
    }
    return rows;
  };
  const [items, codes] = await Promise.all([
    all<AccountedItemRow>(ITEMS, scoped ? ACCOUNTED_ITEM_COLUMNS : ITEM_COLUMNS, 'id', 'ler o cadastro de insumos'),
    all<CodeRow>(CODES, CODE_COLUMNS, 'code', 'ler os códigos dos insumos'),
  ]);
  return {
    items: items.map(stockItemFromRow),
    codes: codes.map(stockCodeFromRow),
    accountOf: new Map(scoped ? items.map(row => [row.id, toSiengeAccount(row.sienge_account)] as const) : []),
  };
}

/** Grava o que a importação do Sienge planejou (`planSiengeStockImport`), em lotes. Os novos entram por
 * upsert na chave (conta, `sienge_code`) ignorando o que já existe: rodar a importação duas vezes ao mesmo
 * tempo, ou de novo depois de uma falha no meio, não duplica nada nem troca o id de um insumo. Os que mudaram
 * no Sienge recebem nome, unidade, categoria e as duas chaves do Sienge (o código do orçamento e o
 * `sienge_resource_id`, que liga o insumo à linha do estoque; `active`, quem criou e a conta ficam como estão,
 * e só se troca insumo da conta da obra). Código de barras que ganhou dono no meio tempo é ignorado. Antes da
 * 0067 ou da 0068 a ATR grava com a chave `sienge_code` (`upsertSiengeItems`); outra conta recebe
 * `StockAccountMigrationError`. */
export async function saveSiengeStockImport(
  plan: { insert: StockItem[]; update: StockItem[]; codes: StockCode[] },
  account: SiengeAccount,
): Promise<void> {
  const scoped = await stockAccountMode(account);
  await upsertSiengeItems(plan.insert, 'code', account, scoped, 'gravar os insumos do Sienge');
  const db = getServiceClient();
  for (const part of chunks(plan.update, UPDATE_CONCURRENCY)) {
    const results = await Promise.all(
      part.map(item => {
        const { name, name_key, unit, category, sienge_code, sienge_resource_id, updated_at } = stockItemToRow(item);
        const query = db
          .from(ITEMS)
          .update({ name, name_key, unit, category, sienge_code, sienge_resource_id, updated_at })
          .eq('id', item.id);
        return scoped ? query.eq('sienge_account', account) : query;
      }),
    );
    for (const result of results) check(result.error, 'atualizar os insumos do Sienge');
  }
  // Os códigos dependem dos ids planejados: um insumo que outra importação criou ao mesmo tempo ficou com
  // outro id, e o código dele entra na próxima leitura. Por isso só vão os códigos de insumos que existem.
  const existing = new Set((await itemsById(plan.codes.map(code => code.itemId))).map(item => item.id));
  const codes = plan.codes.filter(code => existing.has(code.itemId));
  for (const part of chunks(codes, INSERT_CHUNK)) {
    const { error } = await db.from(CODES).upsert(part.map(stockCodeToRow), { onConflict: 'code', ignoreDuplicates: true });
    check(error, 'gravar os códigos de barras do Sienge');
  }
}

/* ---------- registro do envio da saída ao Sienge (0063) ---------- */

/** Migração 0063 não aplicada: só a saída bipada fica indisponível; o resto do módulo segue. */
export class StockExitUnavailableError extends Error {
  constructor() {
    super(STOCK_EXIT_MIGRATION);
    this.name = 'StockExitUnavailableError';
  }
}

/** Situação do envio de um lote:
 * - `sending`: reservado, o POST ao Sienge está em andamento (ou o processo caiu no meio: conferir);
 * - `sent`: o Sienge aceitou;
 * - `uncertain`: o Sienge não confirmou (rede, tempo esgotado, erro interno): conferir no Sienge;
 * - `refused`: o Sienge recusou (regra de negócio, permissão): nada foi lançado e o lote pode ser reenviado. */
export type StockExitStatus = 'sending' | 'sent' | 'uncertain' | 'refused';

export interface StockExitRecord {
  batchId: string;
  workId: string;
  costCenterId: number;
  movementTypeId: number;
  movementTypeLabel: string;
  documentId: string;
  movementDate: string;
  status: StockExitStatus;
  contractor: string;
  localId: string | null;
  note: string;
  /** O corpo enviado ao Sienge e as linhas do lote com o nome de cada insumo. */
  payload: unknown;
  lines: unknown;
  siengeStatus: number | null;
  error: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}
type ExitRow = {
  batch_id: string;
  work_id: string;
  cost_center_id: number;
  movement_type_id: number;
  movement_type_label: string;
  document_id: string;
  movement_date: string;
  status: StockExitStatus;
  contractor: string;
  local_id: string | null;
  note: string;
  payload: unknown;
  lines: unknown;
  sienge_status: number | null;
  error: string;
  created_by: string;
  created_at: string;
  updated_at: string;
};
const EXIT_COLUMNS =
  'batch_id,work_id,cost_center_id,movement_type_id,movement_type_label,document_id,movement_date,status,contractor,local_id,note,payload,lines,sienge_status,error,created_by,created_at,updated_at';
export const stockExitToRow = (r: StockExitRecord): ExitRow => ({
  batch_id: r.batchId,
  work_id: r.workId,
  cost_center_id: r.costCenterId,
  movement_type_id: r.movementTypeId,
  movement_type_label: r.movementTypeLabel,
  document_id: r.documentId,
  movement_date: r.movementDate,
  status: r.status,
  contractor: r.contractor,
  local_id: r.localId,
  note: r.note,
  payload: r.payload,
  lines: r.lines,
  sienge_status: r.siengeStatus,
  error: r.error,
  created_by: r.createdBy,
  created_at: r.createdAt,
  updated_at: r.updatedAt,
});
export const stockExitFromRow = (r: ExitRow): StockExitRecord => ({
  batchId: r.batch_id,
  workId: r.work_id,
  costCenterId: Number(r.cost_center_id),
  movementTypeId: Number(r.movement_type_id),
  movementTypeLabel: r.movement_type_label,
  documentId: r.document_id,
  movementDate: r.movement_date,
  status: r.status,
  contractor: r.contractor,
  localId: r.local_id,
  note: r.note,
  payload: r.payload,
  lines: r.lines,
  siengeStatus: r.sienge_status === null ? null : Number(r.sienge_status),
  error: r.error,
  createdBy: r.created_by,
  createdAt: toIso(r.created_at),
  updatedAt: toIso(r.updated_at),
});

function checkExit(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code) || missingColumn(error.code)) throw new StockExitUnavailableError();
  throw new Error(`Falha ao ${action}: ${error.message}`);
}

/** A tabela do registro de envios existe? Usada pela leitura da aba para a tela dizer de antemão que a
 * saída bipada está indisponível (falta a 0063). Outro erro não vira "indisponível". */
export async function stockExitsReady(): Promise<boolean> {
  const { error } = await getServiceClient().from(EXITS).select('batch_id').limit(1);
  return !(error && (missingTable(error.code) || missingColumn(error.code)));
}

/** Reserva o envio de um lote ANTES do POST ao Sienge. A chave primária (`batch_id`) é a trava: de dois
 * pedidos do mesmo lote, só um insere.
 * - `claimed`: reservado agora (lote novo, ou lote que o Sienge tinha recusado e está sendo reenviado);
 * - `existing`: o lote já tem registro em outra situação (`sent`, `sending`, `uncertain`) e NÃO deve ser
 *   postado de novo; quem chama responde conforme a situação. */
export async function claimStockExit(
  record: StockExitRecord,
): Promise<{ outcome: 'claimed' } | { outcome: 'existing'; record: StockExitRecord }> {
  const db = getServiceClient();
  const row = stockExitToRow(record);
  const inserted = await db.from(EXITS).insert(row);
  if (!inserted.error) return { outcome: 'claimed' };
  if (inserted.error.code !== '23505') checkExit(inserted.error, 'reservar o envio da saída');
  // O lote recusado pelo Sienge (nada foi lançado) volta a `sending` com o corpo novo; a condição no
  // `status` garante que só um pedido faz essa troca.
  const { batch_id, created_by, created_at, ...changes } = row;
  void created_by;
  void created_at;
  const retried = await db
    .from(EXITS)
    .update(changes)
    .eq('batch_id', batch_id)
    .eq('work_id', record.workId)
    .eq('status', 'refused')
    .select('batch_id');
  checkExit(retried.error, 'reservar o envio da saída');
  if (retried.data?.length) return { outcome: 'claimed' };
  const current = await db.from(EXITS).select(EXIT_COLUMNS).eq('batch_id', batch_id).maybeSingle();
  checkExit(current.error, 'ler o envio da saída');
  if (!current.data) throw new StockConflictError();
  return { outcome: 'existing', record: stockExitFromRow(current.data as ExitRow) };
}

/** Grava como o envio terminou. Só troca um registro que está em `sending`. */
export async function finishStockExit(
  batchId: string,
  result: { status: Exclude<StockExitStatus, 'sending'>; siengeStatus: number | null; error: string; now: string },
): Promise<void> {
  const { error } = await getServiceClient()
    .from(EXITS)
    .update({ status: result.status, sienge_status: result.siengeStatus, error: result.error.slice(0, 1000), updated_at: result.now })
    .eq('batch_id', batchId)
    .eq('status', 'sending');
  checkExit(error, 'gravar o resultado do envio da saída');
}
