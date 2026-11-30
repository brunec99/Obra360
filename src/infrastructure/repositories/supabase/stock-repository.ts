import {
  stockKey,
  type StockCatalogResponse,
  type StockCode,
  type StockData,
  type StockItem,
  type StockLocal,
  type StockMinimum,
  type StockMovement,
} from '../../../domain/stock';
import type { StockLookup, StockMutation, StockNeeds } from '../../../application/use-cases/stock-commands';
import { getServiceClient } from './client';

/** Leitura e gravação da aba 2.5, Estoque (migração 0061). Mesmo desenho do histograma
 * (`headcount-repository.ts`): fora do snapshot do planejamento, cada comando grava só as linhas que mudou.
 *
 * Duas diferenças para os outros módulos:
 * - o cadastro de insumos (`stock_items`, `stock_item_codes`) é da empresa, sem obra; o que é da obra são
 *   as movimentações e os mínimos. `loadStock` traz só os insumos que a obra cita;
 * - movimentação só entra: não há `update` nem `delete` em `stock_movements` neste arquivo. */

const ITEMS = 'stock_items';
const CODES = 'stock_item_codes';
const MINIMUMS = 'stock_minimums';
const MOVEMENTS = 'stock_movements';
const PAGE = 1000;
const INSERT_CHUNK = 500;
/** Ids e códigos vão na URL da consulta (`in.(...)`): lotes pequenos para não estourar o tamanho dela. */
const IN_CHUNK = 100;
const UPDATE_CONCURRENCY = 50;

/** Migração 0061 não aplicada: a aba responde "indisponível" em vez de erro. */
export class StockUnavailableError extends Error {
  constructor() {
    super('Aplique a migração 0061_stock.sql no Supabase para usar o estoque.');
    this.name = 'StockUnavailableError';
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
type DbError = { code?: string; message: string } | null;
function check(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code)) throw new StockUnavailableError();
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
  active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
};
const ITEM_COLUMNS = 'id,name,name_key,unit,category,sienge_code,active,created_by,created_at,updated_at';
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
const MOVEMENT_COLUMNS =
  'id,work_id,item_id,kind,quantity,unit_price,batch_id,contractor,local_id,document,note,moved_at,created_by,created_at';

export const stockItemFromRow = (r: ItemRow): StockItem => ({
  id: r.id,
  name: r.name,
  unit: r.unit,
  category: r.category,
  siengeCode: r.sienge_code,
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
const unique = (list: readonly string[]) => [...new Set(list.filter(Boolean))];

/** Linhas de uma tabela do cadastro cuja `column` está em `values`, em lotes. */
async function selectIn<Row>(table: string, columns: string, column: string, values: readonly string[], action: string): Promise<Row[]> {
  const db = getServiceClient();
  const results = await Promise.all(chunks(unique(values), IN_CHUNK).map(part => db.from(table).select(columns).in(column, part)));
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

/** O estoque de uma obra: todas as movimentações (da mais antiga para a mais nova), os mínimos, e do
 * cadastro só os insumos que a obra cita, com os códigos deles. As movimentações vêm de 1000 em 1000:
 * conta na primeira página e pede as outras em paralelo, como o histograma. */
export async function loadStock(workId: string): Promise<StockData> {
  const db = getServiceClient();
  const page = (from: number) =>
    db
      .from(MOVEMENTS)
      .select(MOVEMENT_COLUMNS, from === 0 ? { count: 'exact' } : undefined)
      .eq('work_id', workId)
      .order('moved_at')
      .order('id')
      .range(from, from + PAGE - 1);
  const [first, minimumRead] = await Promise.all([page(0), db.from(MINIMUMS).select(MINIMUM_COLUMNS).eq('work_id', workId).limit(10_000)]);
  check(first.error, 'ler as movimentações do estoque');
  check(minimumRead.error, 'ler os estoques mínimos');
  const rows = [...((first.data ?? []) as MovementRow[])];
  const total = first.count ?? rows.length;
  const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(total / PAGE) - 1) }, (_, i) => page((i + 1) * PAGE)));
  for (const result of rest) {
    check(result.error, 'ler as movimentações do estoque');
    rows.push(...((result.data ?? []) as MovementRow[]));
  }
  const movements = rows.map(stockMovementFromRow);
  const minimums = ((minimumRead.data ?? []) as MinimumRow[]).map(stockMinimumFromRow);
  const itemIds = unique([...movements.map(m => m.itemId), ...minimums.map(m => m.itemId)]);
  const [items, codes] = await Promise.all([itemsById(itemIds), codesOfItems(itemIds)]);
  return { items, codes, minimums, movements };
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

/** Aplica a mutação na ordem que as chaves estrangeiras pedem: insumos, códigos, mínimos e, por último,
 * as movimentações. Não é uma transação: o que vem antes de uma movimentação é cadastro, que continua
 * válido se a movimentação falhar (e cada comando grava um tipo de coisa só). */
export async function applyStockMutationToDb(mutation: StockMutation): Promise<void> {
  const db = getServiceClient();

  for (const part of chunks(mutation.items.insert, INSERT_CHUNK)) {
    const { error } = await db.from(ITEMS).insert(part.map(stockItemToRow));
    check(error, 'cadastrar o insumo');
  }
  // Nunca upsert: o insumo tem de existir, e quem cria é só o `insert` acima.
  for (const item of mutation.items.update) {
    const { id, created_by, created_at, sienge_code, ...changes } = stockItemToRow(item);
    void created_by;
    void created_at;
    void sienge_code;
    const { data, error } = await db.from(ITEMS).update(changes).eq('id', id).select('id');
    check(error, 'atualizar o insumo');
    if (!data?.length) throw new StockConflictError();
  }

  for (const part of chunks(mutation.codes.insert, INSERT_CHUNK)) {
    const { error } = await db.from(CODES).insert(part.map(stockCodeToRow));
    check(error, 'ligar o código ao insumo');
  }
  for (const part of chunks(mutation.codes.delete, IN_CHUNK)) {
    const { error } = await db.from(CODES).delete().in('code', part);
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

  for (const part of chunks(mutation.movements, INSERT_CHUNK)) {
    const { error } = await db.from(MOVEMENTS).insert(part.map(stockMovementToRow));
    check(error, 'registrar a movimentação');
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

/** O cadastro inteiro (ativos e inativos), para a importação do Sienge decidir o que é novo, o que mudou
 * e quais nomes e códigos já têm dono. São alguns milhares de linhas, lidas de 1000 em 1000. */
export async function loadStockCatalog(): Promise<StockLookup> {
  const db = getServiceClient();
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
    all<ItemRow>(ITEMS, ITEM_COLUMNS, 'id', 'ler o cadastro de insumos'),
    all<CodeRow>(CODES, CODE_COLUMNS, 'code', 'ler os códigos dos insumos'),
  ]);
  return { items: items.map(stockItemFromRow), codes: codes.map(stockCodeFromRow) };
}

/** Grava o que a importação do Sienge planejou (`planSiengeStockImport`), em lotes. Os novos entram por
 * upsert na chave `sienge_code` ignorando o que já existe: rodar a importação duas vezes ao mesmo tempo, ou
 * de novo depois de uma falha no meio, não duplica nada nem troca o id de um insumo. Os que mudaram no
 * Sienge recebem só nome, unidade e categoria (`active` e quem criou ficam como estão). Código de barras
 * que ganhou dono no meio tempo é ignorado. */
export async function saveSiengeStockImport(plan: { insert: StockItem[]; update: StockItem[]; codes: StockCode[] }): Promise<void> {
  const db = getServiceClient();
  for (const part of chunks(plan.insert, INSERT_CHUNK)) {
    const { error } = await db.from(ITEMS).upsert(part.map(stockItemToRow), { onConflict: 'sienge_code', ignoreDuplicates: true });
    check(error, 'gravar os insumos do Sienge');
  }
  for (const part of chunks(plan.update, UPDATE_CONCURRENCY)) {
    const results = await Promise.all(
      part.map(item => {
        const { name, name_key, unit, category, updated_at } = stockItemToRow(item);
        return db.from(ITEMS).update({ name, name_key, unit, category, updated_at }).eq('id', item.id);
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
