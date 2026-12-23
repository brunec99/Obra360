import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { stockKey, type StockItem } from '../src/domain/stock';
import type { SiengeStockExitBody } from '../src/domain/stock-exit';
import type { SiengeAccount } from '../src/domain/sienge-account';
import { planSiengeStockSync, siengeStockNames } from '../src/application/use-cases/stock-sienge';
import { siengeNotConfiguredMessage, siengeRequest, SiengeError } from '../src/infrastructure/integrations/sienge/client';
import { novoContador } from '../src/infrastructure/integrations/sienge/consumo';
import {
  fetchSiengeInventory,
  StockInventoryReader,
  stockInventoryReader,
  withLastStockReading,
} from '../src/infrastructure/integrations/sienge/stock-inventory';
import {
  accountStockNames,
  fetchStockResources,
  planAccountStockSync,
  planSiengeStockImport,
  StockResourceCache,
  stockNameWithAccount,
  type SiengeStockResource,
} from '../src/infrastructure/integrations/sienge/stock-resources';
import {
  clearStockExitMemory,
  peekStockAppropriationOptions,
  postStockExit,
  readStockAppropriations,
  stockAppropriationOptions,
} from '../src/infrastructure/integrations/sienge/stock-exit';
import { readStock } from '../src/infrastructure/integrations/sienge/stock-read';
import {
  forgetStockAccountsReady,
  loadStockItemAccounts,
  saveSiengeStockImport,
  StockAccountMigrationError,
} from '../src/infrastructure/repositories/supabase/stock-repository';

/** Estoque com duas contas do Sienge (05/12/2026): o Tauá lê o Sienge da Dreamis, outra base com outros
 * códigos. Confere que a conta da obra chega ao `fetch` (subdomínio e credencial), que toda memória separa as
 * contas, que o cadastro grava a conta (onConflict novo) e que um nome de outra conta não é adotado. O Sienge e o
 * Supabase são simulados no `fetch`: nada sai da máquina. O banco simulado guarda as linhas, confere as únicas da
 * migração (antes e depois da 0067) e responde 42703/PGRST204 para coluna que não existe. */

process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-de-teste';

const NOW = '2026-12-05T15:00:00.000Z';
const EARLIER = '2026-11-02T15:00:00.000Z';
const SIENGE = 'https://api.sienge.com.br';
const ATR_AUTH = `Basic ${Buffer.from('usuario-atr:senha-atr').toString('base64')}`;
const DREAMIS_AUTH = `Basic ${Buffer.from('usuario-dreamis:senha-dreamis').toString('base64')}`;
const ENV_KEYS = [
  'SIENGE_SUBDOMAIN',
  'SIENGE_API_USER',
  'SIENGE_API_PASSWORD',
  'SIENGE_DREAMIS_SUBDOMAIN',
  'SIENGE_DREAMIS_API_USER',
  'SIENGE_DREAMIS_API_PASSWORD',
  'CONSUMO_RECEBER_TOKEN',
] as const;
const realEnv = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
const realFetch = globalThis.fetch;

/* ---------- Sienge e Supabase simulados ---------- */

type SiengeCall = { url: URL; method: string; auth: string; body: unknown };
type DbCall = { method: string; table: string; url: URL; body: unknown; prefer: string };
type Row = Record<string, unknown>;
interface FakeTable {
  columns: string[];
  unique: string[][];
  defaults: Row;
  rows: Row[];
}

let siengeCalls: SiengeCall[] = [];
let siengeReply: (call: SiengeCall) => Response | Promise<Response> = call => {
  throw new Error(`chamada inesperada ao Sienge: ${call.method} ${call.url.pathname}`);
};
let dbCalls: DbCall[] = [];
let db: Record<string, FakeTable> = {};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const page = (results: unknown[]) => json({ results, resultSetMetadata: { count: results.length } });
const dbError = (status: number, code: string, message: string) => json({ code, message, details: null, hint: null }, status);

const ITEM_COLUMNS = [
  'id',
  'name',
  'name_key',
  'unit',
  'category',
  'sienge_code',
  'sienge_resource_id',
  'active',
  'created_by',
  'created_at',
  'updated_at',
];

/** O banco do estoque nos três estados: (a) sem a 0067 (`accounts: false`), (b) com a 0067 e sem a 0068
 * (`accounts: true, keys: false`: a coluna existe, as únicas ainda são de uma coluna) e (c) com as duas (padrão
 * com `accounts: true`). `workAccount`: `work_settings` com a conta (a 0067 põe as duas colunas; `true` com
 * `accounts: false` simula uma aplicação pela metade). */
function freshDb(options: { accounts: boolean; keys?: boolean; workAccount?: boolean }) {
  const { accounts } = options;
  const keys = accounts && (options.keys ?? true);
  const workAccount = options.workAccount ?? accounts;
  db = {
    stock_items: {
      columns: accounts ? [...ITEM_COLUMNS, 'sienge_account'] : ITEM_COLUMNS,
      unique: keys
        ? [['id'], ['name_key'], ['sienge_account', 'sienge_resource_id'], ['sienge_account', 'sienge_code']]
        : [['id'], ['name_key'], ['sienge_resource_id'], ['sienge_code']],
      defaults: accounts ? { sienge_account: 'atr', active: true, category: '' } : { active: true, category: '' },
      rows: [],
    },
    stock_item_codes: { columns: ['code', 'item_id', 'created_by', 'created_at'], unique: [['code']], defaults: {}, rows: [] },
    stock_minimums: {
      columns: ['work_id', 'item_id', 'min_quantity', 'updated_by', 'updated_at'],
      unique: [['work_id', 'item_id']],
      defaults: {},
      rows: [],
    },
    work_settings: {
      columns: workAccount ? ['work_id', 'sienge_building_id', 'sienge_account'] : ['work_id', 'sienge_building_id'],
      unique: [['work_id']],
      defaults: workAccount ? { sienge_account: 'atr' } : {},
      rows: [],
    },
  };
}

/** A lista de `in.(...)` do PostgREST, com os textos entre aspas e as barras de escape. */
function parseIn(list: string): string[] {
  const inner = list.slice(1, -1);
  const out: string[] = [];
  let i = 0;
  while (i < inner.length) {
    if (inner[i] === '"') {
      let j = i + 1;
      let token = '';
      while (j < inner.length && inner[j] !== '"') {
        if (inner[j] === '\\') {
          token += inner[j + 1];
          j += 2;
        } else token += inner[j++];
      }
      out.push(token);
      i = j + 2;
    } else {
      const comma = inner.indexOf(',', i);
      const end = comma < 0 ? inner.length : comma;
      out.push(inner.slice(i, end));
      i = end + 1;
    }
  }
  return out;
}
function matches(value: unknown, expr: string): boolean {
  const dot = expr.indexOf('.');
  const op = expr.slice(0, dot);
  const arg = expr.slice(dot + 1);
  const empty = value === null || value === undefined;
  if (op === 'eq') return !empty && String(value) === arg;
  if (op === 'is') return arg === 'null' ? empty : false;
  if (op === 'in') return !empty && parseIn(arg).includes(String(value));
  throw new Error(`filtro não simulado: ${expr}`);
}
const RESERVED = new Set(['select', 'limit', 'offset', 'order', 'on_conflict', 'columns']);

function handleDb(call: DbCall): Response {
  const table = db[call.table];
  if (!table) return dbError(404, 'PGRST205', `Could not find the table 'public.${call.table}'`);
  const params = call.url.searchParams;
  const filters = [...params].filter(([key]) => !RESERVED.has(key));
  const unknown = (columns: readonly string[]) => columns.find(column => !table.columns.includes(column));
  const select = (params.get('select') ?? '*').split(',').filter(Boolean);
  const readMissing = unknown([...(select[0] === '*' ? [] : select), ...filters.map(([key]) => key)]);
  if (readMissing) return dbError(400, '42703', `column ${call.table}.${readMissing} does not exist`);
  const hit = (row: Row) => filters.every(([key, expr]) => matches(row[key], expr));
  const project = (row: Row) => (select[0] === '*' ? { ...row } : Object.fromEntries(select.map(column => [column, row[column] ?? null])));

  if (call.method === 'GET') {
    const offset = Number(params.get('offset') ?? 0);
    const limit = params.has('limit') ? Number(params.get('limit')) : Number.POSITIVE_INFINITY;
    return json(
      table.rows
        .filter(hit)
        .slice(offset, offset + limit)
        .map(project),
    );
  }
  if (call.method === 'POST') {
    const list = (Array.isArray(call.body) ? call.body : [call.body]) as Row[];
    const writeMissing = unknown([...new Set(list.flatMap(row => Object.keys(row)))]);
    if (writeMissing) return dbError(400, 'PGRST204', `Could not find the '${writeMissing}' column of '${call.table}' in the schema cache`);
    const onConflict = params.get('on_conflict')?.split(',');
    if (onConflict) {
      const bad = unknown(onConflict);
      if (bad) return dbError(400, '42703', `column ${bad} does not exist`);
      const same = (set: string[]) => set.length === onConflict.length && set.every(column => onConflict.includes(column));
      if (!table.unique.some(same))
        return dbError(400, '42P10', 'there is no unique or exclusion constraint matching the ON CONFLICT specification');
    }
    const ignore = call.prefer.includes('resolution=ignore-duplicates');
    const pending: Row[] = [];
    for (const raw of list) {
      const row: Row = { ...Object.fromEntries(table.columns.map(column => [column, null])), ...table.defaults, ...raw };
      const clash = (set: string[]) =>
        [...table.rows, ...pending].some(other =>
          set.every(column => row[column] !== null && row[column] !== undefined && String(other[column]) === String(row[column])),
        );
      if (onConflict && ignore && clash(onConflict)) continue;
      const broken = table.unique.find(clash);
      if (broken) return dbError(409, '23505', `duplicate key value violates unique constraint "${call.table}_${broken.join('_')}_key"`);
      pending.push(row);
    }
    table.rows.push(...pending);
    return new Response(null, { status: 201 });
  }
  if (call.method === 'PATCH') {
    const changes = call.body as Row;
    const writeMissing = unknown(Object.keys(changes));
    if (writeMissing) return dbError(400, 'PGRST204', `Could not find the '${writeMissing}' column of '${call.table}' in the schema cache`);
    const rows = table.rows.filter(hit);
    for (const row of rows) Object.assign(row, changes);
    return call.prefer.includes('return=representation') ? json(rows.map(project)) : new Response(null, { status: 204 });
  }
  throw new Error(`método não simulado: ${call.method}`);
}

beforeEach(() => {
  siengeCalls = [];
  dbCalls = [];
  freshDb({ accounts: true });
  siengeReply = call => {
    throw new Error(`chamada inesperada ao Sienge: ${call.method} ${call.url.pathname}`);
  };
  process.env.SIENGE_SUBDOMAIN = 'empresa-teste';
  process.env.SIENGE_API_USER = 'usuario-atr';
  process.env.SIENGE_API_PASSWORD = 'senha-atr';
  process.env.SIENGE_DREAMIS_SUBDOMAIN = 'dreamis';
  process.env.SIENGE_DREAMIS_API_USER = 'usuario-dreamis';
  process.env.SIENGE_DREAMIS_API_PASSWORD = 'senha-dreamis';
  // Sem o token do painel de consumo, a contagem da ATR só avisa no log (silenciado aqui) e não chama o `fetch`.
  delete process.env.CONSUMO_RECEBER_TOKEN;
  mock.method(console, 'warn', () => undefined);
  mock.method(console, 'error', () => undefined);
  // As memórias do processo começam vazias em cada teste.
  delete (globalThis as Record<symbol, unknown>)[Symbol.for('obra360.stockInventoryReader')];
  delete (globalThis as Record<symbol, unknown>)[Symbol.for('obra360.siengeBudgetCache')];
  clearStockExitMemory();
  forgetStockAccountsReady();
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const headers = new Headers(init.headers ?? request?.headers);
    const raw = init.body ?? (request ? await request.text() : undefined);
    const body = typeof raw === 'string' && raw ? JSON.parse(raw) : undefined;
    const method = init.method ?? request?.method ?? 'GET';
    if (url.origin === SIENGE) {
      const call: SiengeCall = { url, method, auth: headers.get('Authorization') ?? '', body };
      siengeCalls.push(call);
      return siengeReply(call);
    }
    if (url.origin === 'http://supabase.invalid' && url.pathname.startsWith('/rest/v1/')) {
      const call: DbCall = { method, table: url.pathname.slice('/rest/v1/'.length), url, body, prefer: headers.get('Prefer') ?? '' };
      dbCalls.push(call);
      return handleDb(call);
    }
    throw new Error(`chamada fora dos serviços simulados: ${url.origin}${url.pathname}`);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  mock.restoreAll();
  for (const key of ENV_KEYS)
    if (realEnv[key] === undefined) delete process.env[key];
    else process.env[key] = realEnv[key];
});

const siengePath = (call: SiengeCall) => call.url.pathname.replace(/^\/[^/]+\/public\/api\/v1/, '');
const accountOfCall = (call: SiengeCall) => call.url.pathname.split('/')[1];
const itemRow = (over: Row): Row => ({
  unit: 'un',
  category: '',
  sienge_code: null,
  sienge_resource_id: null,
  active: true,
  created_by: 'u-0',
  created_at: EARLIER,
  updated_at: EARLIER,
  ...over,
  name_key: stockKey(String(over.name)),
});
const item = (id: string, name: string, over: Partial<StockItem> = {}): StockItem => ({
  id,
  name,
  unit: 'un',
  category: '',
  siengeCode: null,
  siengeResourceId: null,
  active: true,
  createdBy: 'u-0',
  createdAt: EARLIER,
  updatedAt: EARLIER,
  ...over,
});
const context = () => {
  let seq = 0;
  return { actorId: 'u-1', now: NOW, newId: () => `novo-${++seq}` };
};
const resource = (siengeCode: string, name: string, resourceId: number | null): SiengeStockResource => ({
  siengeCode,
  resourceId,
  name,
  unit: 'un',
  barcode: null,
});

/* ---------- a conta chega ao fetch ---------- */

test('conta no fetch: a posição da obra da Dreamis vai ao subdomínio dreamis com o usuário de API da Dreamis; a da ATR, ao de sempre', async () => {
  siengeReply = () => page([{ resourceId: 2, resourceName: 'Cimento CP II', unitOfMeasure: 'sc', quantity: 4, averagePrice: 30 }]);
  const dreamis = await fetchSiengeInventory(1, 'dreamis');
  const atr = await fetchSiengeInventory(1, 'atr');
  assert.deepEqual(
    siengeCalls.map(call => [call.url.origin + call.url.pathname, call.auth]),
    [
      [`${SIENGE}/dreamis/public/api/v1/stock-inventories/1/items`, DREAMIS_AUTH],
      [`${SIENGE}/empresa-teste/public/api/v1/stock-inventories/1/items`, ATR_AUTH],
    ],
  );
  assert.deepEqual([dreamis[0].resourceId, atr[0].resourceId], [2, 2]);
});

test('conta no fetch: insumos do orçamento, saída bipada e apropriação vão ao Sienge da conta pedida', async () => {
  siengeReply = call => {
    const path = siengePath(call);
    if (path === '/building-cost-estimations/1/resources') return page([]);
    if (path === '/stock-movements') return new Response(null, { status: 201 });
    if (path === '/stock-inventories/1/items/5/building-appropriation') return page([]);
    throw new Error(`chamada inesperada: ${path}`);
  };
  await fetchStockResources(1, 'dreamis');
  const body = { documentId: 'REQ', movementDate: '2026-12-05', movementTypeId: 3, costCenterId: 1, notes: 'teste', items: [] };
  await postStockExit(body as unknown as SiengeStockExitBody, 'dreamis');
  await readStockAppropriations(1, 5, 'dreamis');
  assert.deepEqual(
    siengeCalls.map(call => [call.method, accountOfCall(call), siengePath(call), call.auth]),
    [
      ['GET', 'dreamis', '/building-cost-estimations/1/resources', DREAMIS_AUTH],
      ['POST', 'dreamis', '/stock-movements', DREAMIS_AUTH],
      ['GET', 'dreamis', '/stock-inventories/1/items/5/building-appropriation', DREAMIS_AUTH],
    ],
  );
  assert.deepEqual(siengeCalls[1].body, body, 'o corpo da saída vai como foi montado');
});

test('conta sem as variáveis no servidor: a chamada não sai e o erro diz quais variáveis faltam', async () => {
  delete process.env.SIENGE_DREAMIS_API_PASSWORD;
  await assert.rejects(
    siengeRequest(novoContador('estoque', 'dreamis'), '/stock-inventories/1/items'),
    (cause: unknown) => cause instanceof SiengeError && cause.message === siengeNotConfiguredMessage('dreamis') && cause.status === 503,
  );
  assert.equal(siengeCalls.length, 0);
});

/* ---------- memórias separadas por conta ---------- */

test('memória da posição: o centro de custo 1 da Dreamis e o 1 da ATR são leituras e janelas diferentes', async () => {
  let clock = Date.parse(NOW);
  const reads: string[] = [];
  const reader = new StockInventoryReader({
    now: () => clock,
    readPosition: async (costCenterId, account) => {
      reads.push(`posição ${account}:${costCenterId}`);
      return [{ resourceId: account === 'dreamis' ? 900 : 100, name: 'x', unit: 'un', quantity: 1, averagePrice: null, lines: [] }];
    },
    readMovements: async (costCenterId, _start, _end, account) => {
      reads.push(`movimentos ${account}:${costCenterId}`);
      return [];
    },
  });
  const dreamis = await reader.read(1, { movements: true, account: 'dreamis' });
  const atr = await reader.read(1, { movements: true, account: 'atr' });
  assert.deepEqual([dreamis.resources[0].resourceId, atr.resources[0].resourceId], [900, 100]);
  await reader.read(1, { movements: true, account: 'dreamis' });
  await reader.read(1, { movements: false });
  assert.deepEqual(
    reads,
    ['posição dreamis:1', 'movimentos dreamis:1', 'posição atr:1', 'movimentos atr:1'],
    'cada conta dentro da sua janela',
  );

  // A saída lançada na Dreamis só faz a Dreamis reler.
  reader.invalidate(1, 'dreamis');
  await reader.read(1, { movements: true, account: 'dreamis' });
  await reader.read(1, { movements: true, account: 'atr' });
  assert.deepEqual(reads.slice(4), ['posição dreamis:1', 'movimentos dreamis:1']);
  clock += 1;
});

test('memória da recusa: o 403 do usuário de API da Dreamis não segura a leitura da ATR', async () => {
  const reads: SiengeAccount[] = [];
  const reader = new StockInventoryReader({
    readPosition: async (_costCenterId, account) => {
      reads.push(account);
      if (account === 'dreamis') throw new SiengeError('O usuário de API do Sienge não tem esta consulta liberada.', 502, 403);
      return [];
    },
    readMovements: async () => [],
  });
  await assert.rejects(reader.read(1, { movements: false, account: 'dreamis' }));
  await assert.rejects(reader.read(7, { movements: false, account: 'dreamis' }), 'a recusa vale para todas as obras da Dreamis');
  await reader.read(32, { movements: false, account: 'atr' });
  assert.deepEqual(reads, ['dreamis', 'atr']);
});

test('memória dos insumos do orçamento: o empreendimento 1 de cada conta tem a sua leitura', async () => {
  const reads: string[] = [];
  const cache = new StockResourceCache(async (buildingId, account) => {
    reads.push(`${account}:${buildingId}`);
    return [resource(account === 'dreamis' ? 'D1' : 'A1', 'Cimento', 2)];
  });
  const [dreamis, atr, again] = [await cache.get(1, 'dreamis'), await cache.get(1, 'atr'), await cache.get(1, 'dreamis')];
  assert.deepEqual([dreamis.resources[0].siengeCode, atr.resources[0].siengeCode, again.fresh], ['D1', 'A1', false]);
  assert.deepEqual(reads, ['dreamis:1', 'atr:1']);
});

test('memória da apropriação e dos itens do orçamento: separadas por conta; o orçamento da Dreamis é lido na Dreamis', async () => {
  siengeReply = call => {
    const path = siengePath(call);
    if (path === '/stock-inventories/1/items/5/building-appropriation') return page([]);
    if (path === '/building-cost-estimations/1/sheets') return page([]);
    throw new Error(`chamada inesperada: ${path}`);
  };
  await readStockAppropriations(1, 5, 'dreamis');
  await readStockAppropriations(1, 5, 'atr');
  await readStockAppropriations(1, 5, 'dreamis');
  assert.deepEqual(
    siengeCalls.map(accountOfCall),
    ['dreamis', 'empresa-teste'],
    'a terceira veio da memória da Dreamis; a da ATR é outra chave',
  );

  assert.equal(peekStockAppropriationOptions(1, 'dreamis'), null);
  assert.deepEqual(await stockAppropriationOptions(1, 'dreamis'), []);
  assert.deepEqual(
    [siengePath(siengeCalls[2]), accountOfCall(siengeCalls[2]), siengeCalls[2].auth],
    ['/building-cost-estimations/1/sheets', 'dreamis', DREAMIS_AUTH],
  );
  assert.deepEqual(peekStockAppropriationOptions(1, 'dreamis'), []);
  assert.equal(peekStockAppropriationOptions(1, 'atr'), null, 'os itens lidos na Dreamis não valem para o empreendimento 1 da ATR');
});

/* ---------- planos puros: quem casa com quem ---------- */

test('importação do orçamento na Dreamis: código e id de outra conta não casam; o nome ocupado ganha "(Dreamis)"', () => {
  const atrCement = item('i-atr', 'Cimento CP II', { siengeCode: 'M1', siengeResourceId: 2 });
  const catalog = { items: [atrCement], codes: [] };
  const accountOf = new Map<string, SiengeAccount>([['i-atr', 'atr']]);
  const plan = planSiengeStockImport([resource('M1', 'Cimento CP II', 2)], catalog, context(), { account: 'dreamis', accountOf });
  assert.deepEqual(plan.update, [], 'o insumo da ATR não é tocado');
  assert.deepEqual(
    plan.insert.map(entry => [entry.name, entry.siengeCode, entry.siengeResourceId]),
    [['Cimento CP II (Dreamis)', 'M1', 2]],
  );

  // Até o nome com a conta já tem dono: vem o código do orçamento depois dele.
  const taken = planSiengeStockImport(
    [resource('M1', 'Cimento CP II', 2)],
    { items: [atrCement, item('i-mao', 'Cimento CP II (Dreamis)')], codes: [] },
    context(),
    { account: 'dreamis', accountOf },
  );
  assert.deepEqual(
    taken.insert.map(entry => entry.name),
    ['Cimento CP II (Dreamis) (M1)'],
  );

  // A ATR não muda: o nome ocupado por um insumo da Dreamis ganha " (código)", como qualquer nome ocupado.
  const atr = planSiengeStockImport(
    [resource('M1', 'Cimento CP II', 2)],
    { items: [item('i-dre', 'Cimento CP II', { siengeCode: 'M1', siengeResourceId: 2 })], codes: [] },
    context(),
    { account: 'atr', accountOf: new Map([['i-dre', 'dreamis']]) },
  );
  assert.deepEqual(
    atr.insert.map(entry => [entry.name, entry.siengeCode, entry.siengeResourceId]),
    [['Cimento CP II (M1)', 'M1', 2]],
  );
  assert.deepEqual(atr.update, []);
});

test('posição na Dreamis: o insumo da ATR de mesmo nome não é adotado, nem o criado à mão; o da própria Dreamis é', () => {
  const plan = planAccountStockSync(
    [
      { resourceId: 2, name: 'Cimento CP II', unit: 'sc' },
      { resourceId: 3, name: 'Areia média', unit: 'm3' },
      { resourceId: 4, name: 'Brita 1', unit: 'm3' },
    ],
    [
      { item: item('i-atr', 'Cimento CP II', { siengeResourceId: 2 }), account: 'atr' },
      { item: item('i-mao', 'Areia média'), account: 'atr' },
      { item: item('i-dre', 'Brita 1', { siengeCode: 'D9' }), account: 'dreamis' },
    ],
    'dreamis',
    context(),
  );
  assert.deepEqual(
    plan.insert.map(entry => [entry.name, entry.siengeResourceId]),
    [
      ['Cimento CP II (Dreamis)', 2],
      ['Areia média (Dreamis)', 3],
    ],
  );
  assert.deepEqual(plan.adopt, [{ itemId: 'i-dre', siengeResourceId: 4 }]);
  assert.deepEqual(plan.skipped, []);
});

test('posição na ATR: o mesmo id de um insumo da Dreamis não é "já ligado"; o nome ocupado ganha " (Sienge id)" como sempre', () => {
  const refs = [{ resourceId: 7, name: 'Areia média', unit: 'm3' }];
  const plan = planAccountStockSync(
    refs,
    [{ item: item('i-dre', 'Areia média', { siengeResourceId: 7 }), account: 'dreamis' }],
    'atr',
    context(),
  );
  assert.deepEqual(
    plan.insert.map(entry => [entry.name, entry.siengeResourceId]),
    [['Areia média (Sienge 7)', 7]],
  );
  assert.deepEqual(plan.adopt, []);

  // Só com insumos da ATR, o plano é exatamente o de antes das contas.
  const atrOnly = [item('i-1', 'Areia média'), item('i-2', 'Cimento', { siengeResourceId: 9 })];
  const refsAtr = [...refs, { resourceId: 8, name: 'Cimento', unit: 'sc' }];
  assert.deepEqual(
    planAccountStockSync(
      refsAtr,
      atrOnly.map(entry => ({ item: entry, account: 'atr' as const })),
      'atr',
      context(),
    ),
    planSiengeStockSync(refsAtr, atrOnly, context()),
  );
});

test('nomes procurados antes do plano: na ATR os de sempre; na Dreamis também os nomes com a conta', () => {
  const ref = { resourceId: 2, name: 'Cimento CP II', unit: 'sc' };
  assert.deepEqual(accountStockNames(ref, 'atr'), siengeStockNames(ref));
  assert.deepEqual(accountStockNames(ref, 'dreamis'), [
    'Cimento CP II',
    'Cimento CP II (Sienge 2)',
    'Cimento CP II (Dreamis)',
    'Cimento CP II (Dreamis) (Sienge 2)',
  ]);
  const long = 'x'.repeat(200);
  assert.ok(stockNameWithAccount(long, 'dreamis').length <= 120 && stockNameWithAccount(long, 'dreamis').endsWith(' (Dreamis)'));
});

/* ---------- leitura da obra de ponta a ponta (banco e Sienge simulados) ---------- */

test('obra da Dreamis: lê o Sienge da Dreamis e cria "Cimento CP II (Dreamis)" com a conta, sem tocar no insumo da ATR', async () => {
  db.work_settings.rows.push({ work_id: 'w-taua', sienge_building_id: 1, sienge_account: 'dreamis' });
  db.stock_items.rows.push(
    itemRow({ id: 'i-atr', name: 'Cimento CP II', sienge_code: 'M1', sienge_resource_id: 2, sienge_account: 'atr' }),
  );
  siengeReply = call => {
    const path = siengePath(call);
    if (path === '/stock-inventories/1/items')
      return page([{ resourceId: 2, resourceName: 'Cimento CP II', unitOfMeasure: 'sc', quantity: 10, averagePrice: 30 }]);
    if (path === '/inventory-movements') return page([]);
    throw new Error(`chamada inesperada: ${path}`);
  };

  const read = await readStock('w-taua', { actorId: 'u-1' });

  assert.equal(read.sienge.status, 'ok');
  assert.deepEqual(
    siengeCalls.map(call => [accountOfCall(call), siengePath(call), call.auth]),
    [
      ['dreamis', '/stock-inventories/1/items', DREAMIS_AUTH],
      ['dreamis', '/inventory-movements', DREAMIS_AUTH],
    ],
  );
  assert.equal(siengeCalls[1].url.searchParams.get('costCenterId'), '1');

  const created = db.stock_items.rows.find(row => row.id !== 'i-atr');
  assert.deepEqual(
    [created?.name, created?.sienge_account, created?.sienge_resource_id, created?.created_by],
    ['Cimento CP II (Dreamis)', 'dreamis', 2, 'u-1'],
  );
  const atr = db.stock_items.rows.find(row => row.id === 'i-atr');
  assert.deepEqual([atr?.name, atr?.sienge_account, atr?.sienge_resource_id], ['Cimento CP II', 'atr', 2]);
  assert.deepEqual(read.balances, [{ itemId: created?.id, quantity: 10, averagePrice: 30 }]);

  const upsert = dbCalls.find(call => call.method === 'POST' && call.table === 'stock_items');
  assert.equal(upsert?.url.searchParams.get('on_conflict'), 'sienge_account,sienge_resource_id');
  assert.match(upsert?.prefer ?? '', /resolution=ignore-duplicates/);
  const byResource = dbCalls.filter(call => call.method === 'GET' && call.url.searchParams.has('sienge_resource_id'));
  assert.ok(byResource.length >= 2);
  assert.ok(
    byResource.every(call => call.url.searchParams.get('sienge_account') === 'eq.dreamis'),
    'a busca pelo id do Sienge só olha a conta da obra',
  );
});

test('obra da ATR com o banco antes da 0067: tudo como antes (chave sienge_resource_id, sem a coluna da conta)', async () => {
  freshDb({ accounts: false });
  db.work_settings.rows.push({ work_id: 'w-atm', sienge_building_id: 32 });
  db.stock_items.rows.push(itemRow({ id: 'i-mao', name: 'Cimento CP II' }));
  siengeReply = call => {
    if (siengePath(call) === '/stock-inventories/32/items')
      return page([
        { resourceId: 2, resourceName: 'Cimento CP II', unitOfMeasure: 'sc', quantity: 10, averagePrice: 30 },
        { resourceId: 3, resourceName: 'Areia média', unitOfMeasure: 'm3', quantity: 5, averagePrice: 100 },
      ]);
    throw new Error(`chamada inesperada: ${siengePath(call)}`);
  };

  const read = await readStock('w-atm', { actorId: 'u-1', movements: false });

  assert.equal(read.sienge.status, 'ok');
  assert.deepEqual(
    siengeCalls.map(call => [accountOfCall(call), call.auth]),
    [['empresa-teste', ATR_AUTH]],
  );
  // O insumo criado à mão é adotado, como sempre na ATR; o novo entra pela chave antiga.
  assert.equal(db.stock_items.rows.find(row => row.id === 'i-mao')?.sienge_resource_id, 2);
  assert.equal(db.stock_items.rows.find(row => row.name === 'Areia média')?.sienge_resource_id, 3);
  const upsert = dbCalls.find(call => call.method === 'POST' && call.table === 'stock_items');
  assert.equal(upsert?.url.searchParams.get('on_conflict'), 'sienge_resource_id');
  assert.ok(!JSON.stringify(upsert?.body).includes('sienge_account'));
  // No cadastro de insumos, só a sonda da coluna fala da conta (a ligação da obra, `loadSiengeLink`, tenta a
  // coluna de `work_settings` e volta para a leitura antiga sozinha).
  const touched = dbCalls.filter(
    call =>
      call.table === 'stock_items' &&
      (call.url.search.includes('sienge_account') || JSON.stringify(call.body ?? '').includes('sienge_account')),
  );
  assert.ok(touched.length > 0);
  assert.deepEqual(
    touched.map(call => [call.method, call.url.searchParams.get('select')]),
    touched.map(() => ['GET', 'sienge_account']),
    'só a sonda da coluna fala da conta',
  );
});

test('obra da Dreamis com stock_items sem a coluna da conta: aviso pedindo a 0067, sem chamar o Sienge', async () => {
  freshDb({ accounts: false, workAccount: true });
  db.work_settings.rows.push({ work_id: 'w-taua', sienge_building_id: 1, sienge_account: 'dreamis' });

  const read = await readStock('w-taua', { actorId: 'u-1' });

  assert.equal(read.sienge.status, 'error');
  assert.match(
    read.sienge.status === 'error' ? read.sienge.message : '',
    /Dreamis.*0067_sienge_accounts\.sql e 0068_sienge_account_keys\.sql/,
  );
  assert.equal(siengeCalls.length, 0);
  assert.ok(!dbCalls.some(call => call.method !== 'GET'), 'nada gravado');
});

test('obra da Dreamis sem as variáveis SIENGE_DREAMIS_*: o motivo diz quais faltam; a ATR segue com o aviso de sempre', async () => {
  delete process.env.SIENGE_DREAMIS_SUBDOMAIN;
  db.work_settings.rows.push({ work_id: 'w-taua', sienge_building_id: 1, sienge_account: 'dreamis' });
  const read = await readStock('w-taua', { actorId: 'u-1' });
  assert.deepEqual(read.sienge, { status: 'error', message: siengeNotConfiguredMessage('dreamis') });

  delete process.env.SIENGE_API_USER;
  db.work_settings.rows.push({ work_id: 'w-atm', sienge_building_id: 32, sienge_account: 'atr' });
  assert.deepEqual((await readStock('w-atm', { actorId: 'u-1' })).sienge, { status: 'unconfigured' });
  assert.equal(siengeCalls.length, 0);
});

test('obra da ATR depois da 0067: o insumo da Dreamis com o mesmo id e o mesmo nome fica onde está', async () => {
  db.work_settings.rows.push({ work_id: 'w-atm', sienge_building_id: 32, sienge_account: 'atr' });
  db.stock_items.rows.push(itemRow({ id: 'i-dre', name: 'Areia média', sienge_resource_id: 7, sienge_account: 'dreamis' }));
  siengeReply = () => page([{ resourceId: 7, resourceName: 'Areia média', unitOfMeasure: 'm3', quantity: 5, averagePrice: 100 }]);

  const read = await readStock('w-atm', { actorId: 'u-1', movements: false });

  const created = db.stock_items.rows.find(row => row.id !== 'i-dre');
  assert.deepEqual([created?.name, created?.sienge_account, created?.sienge_resource_id], ['Areia média (Sienge 7)', 'atr', 7]);
  assert.deepEqual(
    read.balances?.map(balance => balance.itemId),
    [created?.id],
  );
  assert.equal(db.stock_items.rows.find(row => row.id === 'i-dre')?.name, 'Areia média');
  assert.deepEqual(
    siengeCalls.map(call => [accountOfCall(call), call.auth]),
    [['empresa-teste', ATR_AUTH]],
  );
});

/* ---------- última leitura por parâmetro (`allowStale`, 23/12/2026) ---------- */

test('allowStale: só quem pede recebe a última leitura do Sienge, e a resposta diz que ela é antiga', async () => {
  db.work_settings.rows.push({ work_id: 'w-atm', sienge_building_id: 32, sienge_account: 'atr' });
  let quantity = 10;
  let release = () => {};
  let hold: Promise<void> | null = null;
  siengeReply = async () => {
    const sent = quantity;
    if (hold) await hold;
    return page([{ resourceId: 2, resourceName: 'Cimento CP II', unitOfMeasure: 'sc', quantity: sent, averagePrice: 30 }]);
  };
  const quantities = (read: Awaited<ReturnType<typeof readStock>>) => read.balances?.map(balance => balance.quantity);
  const readAtOf = (read: Awaited<ReturnType<typeof readStock>>) => (read.sienge.status === 'ok' ? read.sienge.readAt : '');

  // Primeira leitura, sem nada guardado: espera o Sienge, e nada está sendo relido.
  const first = await readStock('w-atm', { actorId: 'u-1', movements: false, allowStale: true });
  assert.deepEqual(quantities(first), [10]);
  assert.deepEqual(first.lastReading, { position: false, movements: false, positionFailure: null, movementsFailure: null });

  // Um lançamento descartou a posição, e o Sienge demora a responder a releitura.
  quantity = 7;
  stockInventoryReader().invalidatePosition(32, 'atr');
  hold = new Promise(resolve => (release = resolve));
  const stale = await readStock('w-atm', { actorId: 'u-1', movements: false, allowStale: true });
  assert.deepEqual(quantities(stale), [10], 'a última leitura do Sienge, não um saldo calculado aqui');
  assert.equal(readAtOf(stale), readAtOf(first), 'com a hora da leitura que ela é');
  assert.equal(stale.lastReading?.position, true, 'e a resposta diz que a posição está sendo relida');

  // Sem a opção (Dashboard geral, Claudia, resumo semanal), a leitura espera a nova e não leva a marca.
  const strict = readStock('w-atm', { actorId: 'u-1', movements: false });
  release();
  const fresh = await strict;
  assert.deepEqual(quantities(fresh), [7]);
  assert.equal('lastReading' in fresh, false);
  assert.equal(siengeCalls.length, 2, 'a releitura por trás e a leitura estrita são a mesma chamada');

  // `GET /api/estoque` segue pelo `withLastStockReading`: recebe a última leitura sem a opção, e a marca vem por fora.
  quantity = 5;
  stockInventoryReader().invalidatePosition(32, 'atr');
  hold = new Promise(resolve => (release = resolve));
  const scoped = await withLastStockReading(() => readStock('w-atm', { actorId: 'u-1', movements: false }));
  assert.deepEqual(quantities(scoped.result), [7]);
  assert.equal(scoped.refresh?.position, true);
  assert.equal('lastReading' in scoped.result, false, 'o corpo que a rota manda não ganha campo novo');
  // `allowStale: false` espera a leitura nova mesmo dentro do `withLastStockReading`.
  const forced = withLastStockReading(() => readStock('w-atm', { actorId: 'u-1', movements: false, allowStale: false }));
  release();
  assert.deepEqual(quantities((await forced).result), [5]);
});

/* ---------- banco com a 0067 e sem a 0068 (a coluna existe, as únicas ainda são de uma coluna) ---------- */

const postsOf = (table: string) =>
  dbCalls.filter(call => call.method === 'POST' && call.table === table).map(call => call.url.searchParams.get('on_conflict'));

test('0067 sem a 0068, obra da ATR: o upsert com a chave da conta volta 42P10 e é refeito com a chave antiga', async () => {
  freshDb({ accounts: true, keys: false });
  db.work_settings.rows.push({ work_id: 'w-atm', sienge_building_id: 32, sienge_account: 'atr' });
  siengeReply = () => page([{ resourceId: 3, resourceName: 'Areia média', unitOfMeasure: 'm3', quantity: 5, averagePrice: 100 }]);

  const read = await readStock('w-atm', { actorId: 'u-1', movements: false });

  assert.equal(read.sienge.status, 'ok');
  assert.deepEqual(postsOf('stock_items'), ['sienge_account,sienge_resource_id', 'sienge_resource_id']);
  const created = db.stock_items.rows.find(row => row.name === 'Areia média');
  assert.deepEqual([created?.sienge_resource_id, created?.sienge_account], [3, 'atr']);
  assert.deepEqual(
    read.balances?.map(balance => balance.itemId),
    [created?.id],
  );

  // A chave que funcionou fica lembrada: a importação seguinte vai direto na antiga.
  dbCalls = [];
  await saveSiengeStockImport({ insert: [item('novo-9', 'Brita 1', { siengeCode: 'A9' })], update: [], codes: [] }, 'atr');
  assert.deepEqual(postsOf('stock_items'), ['sienge_code']);
  assert.equal(db.stock_items.rows.find(row => row.id === 'novo-9')?.sienge_account, 'atr');
});

test('0067 sem a 0068, obra da Dreamis: aviso pedindo as duas migrações e nada gravado', async () => {
  freshDb({ accounts: true, keys: false });
  db.work_settings.rows.push({ work_id: 'w-taua', sienge_building_id: 1, sienge_account: 'dreamis' });
  db.stock_items.rows.push(itemRow({ id: 'i-atr', name: 'Cimento CP II', sienge_resource_id: 2, sienge_account: 'atr' }));
  siengeReply = () => page([{ resourceId: 2, resourceName: 'Cimento CP II', unitOfMeasure: 'sc', quantity: 10, averagePrice: 30 }]);

  const read = await readStock('w-taua', { actorId: 'u-1', movements: false });

  assert.equal(read.sienge.status, 'error');
  assert.match(
    read.sienge.status === 'error' ? read.sienge.message : '',
    /Dreamis.*0067_sienge_accounts\.sql e 0068_sienge_account_keys\.sql/,
  );
  // Uma tentativa só, com a chave da conta; a chave antiga nunca é tentada para a Dreamis.
  assert.deepEqual(postsOf('stock_items'), ['sienge_account,sienge_resource_id']);
  assert.deepEqual(
    db.stock_items.rows.map(row => row.id),
    ['i-atr'],
  );
  // A falta só da 0068 não se vê sem gravar: a posição da Dreamis já tinha sido lida (uma vez, guardada 15 min).
  assert.deepEqual(siengeCalls.map(accountOfCall), ['dreamis']);

  await assert.rejects(
    saveSiengeStockImport({ insert: [item('novo-1', 'Cimento CP II (Dreamis)', { siengeCode: 'M1' })], update: [], codes: [] }, 'dreamis'),
    StockAccountMigrationError,
  );
  assert.equal(db.stock_items.rows.length, 1);
});

test('aplicada a 0068 com o servidor no ar: a ATR que lembrava a chave antiga recebe 42P10 e passa para a da conta', async () => {
  freshDb({ accounts: true, keys: false });
  await saveSiengeStockImport({ insert: [item('novo-1', 'Areia', { siengeCode: 'A1' })], update: [], codes: [] }, 'atr');
  assert.deepEqual(postsOf('stock_items'), ['sienge_account,sienge_code', 'sienge_code']);

  // 0068 aplicada: as únicas de uma coluna saem e entram as compostas (as linhas ficam).
  const rows = db.stock_items.rows;
  freshDb({ accounts: true });
  db.stock_items.rows.push(...rows);
  dbCalls = [];
  await saveSiengeStockImport({ insert: [item('novo-2', 'Brita', { siengeCode: 'A2' })], update: [], codes: [] }, 'atr');
  assert.deepEqual(postsOf('stock_items'), ['sienge_code', 'sienge_account,sienge_code']);
  dbCalls = [];
  await saveSiengeStockImport({ insert: [item('novo-3', 'Cal', { siengeCode: 'A3' })], update: [], codes: [] }, 'atr');
  assert.deepEqual(postsOf('stock_items'), ['sienge_account,sienge_code'], 'daí em diante, direto na chave da conta');
  assert.deepEqual(
    db.stock_items.rows.map(row => row.id),
    ['novo-1', 'novo-2', 'novo-3'],
  );
});

/* ---------- gravação da importação e conta de cada insumo ---------- */

test('importação gravada: com a 0067, chave (conta, código) e a conta na linha; antes dela, a ATR como sempre e a Dreamis recusada', async () => {
  db.stock_items.rows.push(itemRow({ id: 'i-dre', name: 'Brita 1', sienge_code: 'D9', sienge_account: 'dreamis' }));
  const plan = {
    insert: [item('novo-1', 'Cimento CP II (Dreamis)', { siengeCode: 'M1', siengeResourceId: 2 })],
    update: [item('i-dre', 'Brita 1', { siengeCode: 'D9', siengeResourceId: 4 })],
    codes: [],
  };
  await saveSiengeStockImport(plan, 'dreamis');
  const post = dbCalls.find(call => call.method === 'POST');
  assert.equal(post?.url.searchParams.get('on_conflict'), 'sienge_account,sienge_code');
  assert.deepEqual(
    (post?.body as Row[]).map(row => row.sienge_account),
    ['dreamis'],
  );
  const patch = dbCalls.find(call => call.method === 'PATCH');
  assert.deepEqual([patch?.url.searchParams.get('id'), patch?.url.searchParams.get('sienge_account')], ['eq.i-dre', 'eq.dreamis']);
  assert.equal(db.stock_items.rows.find(row => row.id === 'i-dre')?.sienge_resource_id, 4);

  freshDb({ accounts: false });
  forgetStockAccountsReady();
  dbCalls = [];
  await saveSiengeStockImport({ insert: [item('novo-2', 'Areia', { siengeCode: 'A1' })], update: [], codes: [] }, 'atr');
  const legacy = dbCalls.find(call => call.method === 'POST');
  assert.equal(legacy?.url.searchParams.get('on_conflict'), 'sienge_code');
  assert.ok(!JSON.stringify(legacy?.body).includes('sienge_account'));

  dbCalls = [];
  await assert.rejects(saveSiengeStockImport(plan, 'dreamis'), StockAccountMigrationError);
  assert.ok(!dbCalls.some(call => call.method !== 'GET'), 'nada gravado sem a coluna da conta');
});

test('conta de cada insumo: lida da coluna com a 0067; antes dela, todos são da ATR', async () => {
  db.stock_items.rows.push(
    itemRow({ id: 'i-atr', name: 'Cimento', sienge_account: 'atr' }),
    itemRow({ id: 'i-dre', name: 'Cimento (Dreamis)', sienge_account: 'dreamis' }),
  );
  assert.deepEqual(
    [...(await loadStockItemAccounts(['i-atr', 'i-dre']))],
    [
      ['i-atr', 'atr'],
      ['i-dre', 'dreamis'],
    ],
  );
  freshDb({ accounts: false });
  forgetStockAccountsReady();
  assert.deepEqual(
    [...(await loadStockItemAccounts(['i-atr', 'i-dre']))],
    [
      ['i-atr', 'atr'],
      ['i-dre', 'atr'],
    ],
  );
});
