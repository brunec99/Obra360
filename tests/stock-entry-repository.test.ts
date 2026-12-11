import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { StockEntryLine, StockEntryRecord } from '../src/domain/stock-entry';
import {
  claimStockEntry,
  excludeStockEntry,
  findActiveStockEntry,
  finishStockEntry,
  getStockEntry,
  isStaleSending,
  listStockEntries,
  listStockEntriesForWorks,
  markStockEntryNotified,
  saveDivergentStockEntry,
  STOCK_ENTRY_INTERRUPTED_ERROR,
  stockEntriesReady,
  stockEntryFromRow,
  StockEntryUnavailableError,
  stockEntryToRow,
  type StockEntryRow,
} from '../src/infrastructure/repositories/supabase/stock-entry-repository';

/** Registro da entrada de nota (tabela `stock_entries`, migração 0069), 07/12/2026: conversores puros e as travas
 * de idempotência (chave primária e índice único parcial da chave da NF-e em `sending`/`launched`). O Supabase é
 * simulado pelo `fetch` com uma tabela em memória que imita o PostgREST (numeric como texto, `timestamptz` com
 * fuso, 23505 com o nome da restrição): nada sai da máquina e nenhum banco é tocado. */

Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.invalid', SUPABASE_SERVICE_ROLE_KEY: 'chave-de-teste' });

type Request = { method: string; table: string; params: URLSearchParams; body: unknown };
type Stored = StockEntryRow;
let rows: Stored[];
let requests: Request[];
/** Sem a 0069: toda chamada responde tabela inexistente. */
let missing: boolean;
/** 23505 sem o nome da restrição (outra versão do PostgREST): a leitura pelo id decide. */
let anonymousConflicts: boolean;

const KEY_A = '3'.repeat(44);
const KEY_B = '4'.repeat(44);
const ACTIVE = ['sending', 'launched'];

const json = (body: unknown, status = 200) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;

/** Um filtro do PostgREST (`eq.x`, `in.("a","b")`, `gte.x`) aplicado a um valor da linha. */
function matches(value: unknown, filter: string): boolean {
  const [op, ...rest] = filter.split('.');
  const arg = rest.join('.');
  if (op === 'eq') return String(value) === arg;
  // Instantes guardados com fuso e microssegundos: compara pelo tempo, como o Postgres.
  if (op === 'gte') return Date.parse(String(value)) >= Date.parse(arg);
  if (op === 'in')
    return arg
      .replace(/^\(|\)$/g, '')
      .split(',')
      .map(item => item.replace(/^"|"$/g, ''))
      .includes(String(value));
  throw new Error(`filtro não simulado: ${filter}`);
}
const RESERVED = new Set(['select', 'order', 'offset', 'limit', 'columns', 'on_conflict']);
const filtered = (params: URLSearchParams) =>
  rows.filter(row =>
    [...params.entries()].every(([key, value]) => RESERVED.has(key) || matches((row as Record<string, unknown>)[key], value)),
  );
/** Como o Postgres devolve: numeric como texto e instante com fuso e microssegundos. */
const asStored = (row: Record<string, unknown>): Stored =>
  ({
    ...row,
    total: Number(row.total).toFixed(2),
    created_at: String(row.created_at).replace('Z', '123+00:00'),
    updated_at: String(row.updated_at).replace('Z', '123+00:00'),
  }) as Stored;
const conflict = (constraint: string, column: string, value: string) =>
  json(
    anonymousConflicts
      ? { code: '23505', message: 'duplicate key value violates unique constraint', details: null }
      : {
          code: '23505',
          message: `duplicate key value violates unique constraint "${constraint}"`,
          details: `Key (${column})=(${value}) already exists.`,
        },
    409,
  );

beforeEach(() => {
  rows = [];
  requests = [];
  missing = false;
  anonymousConflicts = false;
  globalThis.fetch = (async (input: URL | string, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const table = url.pathname.replace('/rest/v1/', '');
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    requests.push({ method, table, params: url.searchParams, body });
    assert.equal(table, 'stock_entries');
    if (missing) return json({ code: 'PGRST205', message: "Could not find the table 'public.stock_entries' in the schema cache" }, 404);
    const params = url.searchParams;
    if (method === 'POST') {
      const row = body as Record<string, unknown>;
      if (rows.some(other => other.id === row.id)) return conflict('stock_entries_pkey', 'id', String(row.id));
      if (ACTIVE.includes(String(row.status)) && rows.some(other => other.nfe_key === row.nfe_key && ACTIVE.includes(other.status)))
        return conflict('stock_entries_nfe_key_active_idx', 'nfe_key', String(row.nfe_key));
      rows.push(asStored(row));
      return json(undefined, 201);
    }
    if (method === 'PATCH') {
      const changed = filtered(params);
      for (const row of changed) Object.assign(row, body);
      // `select=id` (o encerramento da sending vencida) devolve só os ids; uma lista de colunas, as linhas inteiras.
      if (!params.has('select')) return json(undefined, 204);
      return params.get('select') === 'id' ? json(changed.map(row => ({ id: row.id }))) : json(changed);
    }
    let list = filtered(params);
    const order = params.get('order');
    if (order) {
      const keys = order.split(',').map(part => part.split('.') as [keyof Stored, string]);
      list = [...list].sort((a, b) => {
        for (const [key, direction] of keys) {
          const cmp = String(a[key]).localeCompare(String(b[key]));
          if (cmp) return direction === 'desc' ? -cmp : cmp;
        }
        return 0;
      });
    }
    const offset = Number(params.get('offset') ?? 0);
    const limit = params.has('limit') ? Number(params.get('limit')) : list.length;
    return json(list.slice(offset, offset + limit));
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const line: StockEntryLine = {
  index: 1,
  description: 'Cimento CP II 50 kg',
  unit: 'SC',
  quantity: 120,
  unitNet: 38.9,
  totalNet: 4668,
  purchaseOrderId: 31474,
  itemNumber: 1,
  resourceId: 130,
  orderDescription: 'Cimento CP II',
  orderUnit: 'SC',
  orderNetPrice: 38.9,
  open: 200,
  pairOrigin: 'nota',
  issues: [],
};
const entry = (over: Partial<StockEntryRecord> = {}): StockEntryRecord => ({
  id: 'entrada-0001',
  workId: 'atmos',
  account: 'atr',
  costCenterId: 32,
  companyId: 1,
  nfeKey: KEY_A,
  nfeNumber: 12345,
  nfeSeries: 1,
  issueDate: '2026-12-04',
  supplierId: 77,
  supplierCnpj: '02821150000191',
  supplierName: 'Casa do Construtor',
  purchaseOrderIds: [31474],
  total: 6704.61,
  status: 'sending',
  lines: [line],
  failing: 0,
  invoiceSequential: null,
  payload: null,
  siengeStatus: null,
  error: '',
  notifiedAt: null,
  stockUnmoved: null,
  excludedAt: null,
  excludedBy: null,
  excludedByName: '',
  exclusionReason: '',
  createdBy: 'u-1',
  createdByName: 'Silvio Tito',
  createdAt: '2026-12-07T14:00:00.000Z',
  updatedAt: '2026-12-07T14:00:00.000Z',
  ...over,
});
const stored = (id: string) => rows.find(row => row.id === id)!;
const writes = () => requests.filter(request => request.method !== 'GET');

test('conversores: ida e volta sem perda, numeric como texto e instante com fuso', () => {
  const record = entry({
    payload: {
      header: {
        documentId: 'NFE',
        number: '12345',
        series: '1',
        supplierId: 77,
        companyId: 1,
        movementTypeId: 1,
        movementDate: '2026-12-07',
        issueDate: '2026-12-04',
        notes: 'Chave de acesso da NF-e: ...',
      },
      deliveries: {
        deliveriesOrder: [{ purchaseOrderId: 31474, itemNumber: 1, deliveryScheduleNumber: 1, deliveredQuantity: 120, keepBalance: true }],
      },
    },
    invoiceSequential: 35341,
    siengeStatus: 201,
    status: 'launched',
    notifiedAt: '2026-12-07T14:05:00.000Z',
  });
  assert.deepEqual(stockEntryFromRow(stockEntryToRow(record)), record);
  const fromDb = stockEntryFromRow({
    ...stockEntryToRow(record),
    total: '6704.61',
    cost_center_id: '32',
    purchase_order_ids: ['31474', 31475],
    invoice_sequential: '35341',
    created_at: '2026-12-07 14:00:00.123456+00',
    updated_at: '2026-12-07T11:00:00-03:00',
    notified_at: '2026-12-07T14:05:00+00:00',
  });
  assert.equal(fromDb.total, 6704.61);
  assert.equal(fromDb.costCenterId, 32);
  assert.deepEqual(fromDb.purchaseOrderIds, [31474, 31475]);
  assert.equal(fromDb.invoiceSequential, 35341);
  assert.equal(fromDb.createdAt, '2026-12-07T14:00:00.123Z');
  assert.equal(fromDb.updatedAt, '2026-12-07T14:00:00.000Z');
  assert.equal(fromDb.notifiedAt, '2026-12-07T14:05:00.000Z');
});

test('conversores: nulos e valores fora do esperado viram o padrão do domínio', () => {
  const record = stockEntryFromRow({
    ...stockEntryToRow(entry()),
    lines: null,
    payload: null,
    purchase_order_ids: null,
    company_id: null,
    supplier_id: null,
    invoice_sequential: null,
    sienge_status: null,
    issue_date: null,
    notified_at: null,
    sienge_account: 'outra',
    status: 'desconhecida',
  });
  assert.deepEqual(record.lines, []);
  assert.equal(record.payload, null);
  assert.deepEqual(record.purchaseOrderIds, []);
  assert.equal(record.companyId, null);
  assert.equal(record.supplierId, null);
  assert.equal(record.invoiceSequential, null);
  assert.equal(record.siengeStatus, null);
  assert.equal(record.issueDate, null);
  assert.equal(record.notifiedAt, null);
  assert.equal(record.account, 'atr');
  assert.equal(record.status, 'failed');
  assert.equal(stockEntryFromRow({ ...stockEntryToRow(entry()), sienge_account: 'dreamis' }).account, 'dreamis');
  // `payload` que não é objeto (texto, lista) também é nulo.
  assert.equal(stockEntryFromRow({ ...stockEntryToRow(entry()), payload: [] }).payload, null);
});

test('reserva: insere sempre em sending; o mesmo id é "existing" e outra tentativa da nota ativa é "blocked"', async () => {
  assert.deepEqual(await claimStockEntry(entry({ status: 'divergent' })), { outcome: 'claimed' });
  assert.equal(stored('entrada-0001').status, 'sending');
  assert.equal(stored('entrada-0001').total, '6704.61');

  const again = await claimStockEntry(entry());
  assert.equal(again.outcome, 'existing');
  assert.equal(again.outcome === 'existing' && again.record.id, 'entrada-0001');
  assert.equal(again.outcome === 'existing' && again.record.total, 6704.61);

  const other = await claimStockEntry(entry({ id: 'entrada-0002' }));
  assert.equal(other.outcome, 'blocked');
  assert.equal(other.outcome === 'blocked' && other.record?.id, 'entrada-0001');
  assert.equal(rows.length, 1);

  // Outra nota não é travada pela primeira.
  assert.deepEqual(await claimStockEntry(entry({ id: 'entrada-0003', nfeKey: KEY_B })), { outcome: 'claimed' });
});

test('reserva: sem o nome da restrição no 23505, a leitura pelo id separa os dois conflitos', async () => {
  anonymousConflicts = true;
  await claimStockEntry(entry());
  assert.equal((await claimStockEntry(entry())).outcome, 'existing');
  const other = await claimStockEntry(entry({ id: 'entrada-0002' }));
  assert.equal(other.outcome, 'blocked');
  assert.equal(other.outcome === 'blocked' && other.record?.id, 'entrada-0001');
});

test('reserva: falha, recusa e divergência não travam uma nova tentativa da mesma nota', async () => {
  for (const status of ['failed', 'refused'] as const) {
    rows = [];
    await claimStockEntry(entry());
    await finishStockEntry('entrada-0001', { status, siengeStatus: 500, error: 'Erro', now: '2026-12-07T14:01:00.000Z' });
    assert.deepEqual(await claimStockEntry(entry({ id: 'entrada-0002' })), { outcome: 'claimed' }, status);
  }
  rows = [];
  await saveDivergentStockEntry(entry({ id: 'entrada-0009' }));
  assert.deepEqual(await claimStockEntry(entry()), { outcome: 'claimed' });
});

test('fim do lançamento: só troca o que está em sending e grava o número da nota só quando vem', async () => {
  await claimStockEntry(entry());
  await finishStockEntry('entrada-0001', {
    status: 'launched',
    invoiceSequential: 35341,
    siengeStatus: 201,
    error: '',
    now: '2026-12-07T14:00:30.000Z',
  });
  const patch = writes().at(-1)!;
  assert.equal(patch.method, 'PATCH');
  assert.equal(patch.params.get('id'), 'eq.entrada-0001');
  assert.equal(patch.params.get('status'), 'eq.sending');
  assert.deepEqual(patch.body, {
    status: 'launched',
    sienge_status: 201,
    error: '',
    updated_at: '2026-12-07T14:00:30.000Z',
    invoice_sequential: 35341,
  });
  const launched = await getStockEntry('entrada-0001');
  assert.equal(launched?.status, 'launched');
  assert.equal(launched?.invoiceSequential, 35341);
  assert.equal(launched?.updatedAt, '2026-12-07T14:00:30.000Z');

  // Já encerrada: um segundo fim não reescreve.
  await finishStockEntry('entrada-0001', { status: 'failed', siengeStatus: 500, error: 'tarde demais', now: '2026-12-07T14:02:00.000Z' });
  assert.equal((await getStockEntry('entrada-0001'))?.status, 'launched');

  // Sem número (ou nulo), a coluna não entra no PATCH; o erro é cortado em 1000 caracteres.
  await claimStockEntry(entry({ id: 'entrada-0002', nfeKey: KEY_B }));
  await finishStockEntry('entrada-0002', {
    status: 'failed',
    invoiceSequential: null,
    siengeStatus: 504,
    error: 'x'.repeat(1500),
    now: '2026-12-07T14:03:00.000Z',
  });
  const failed = writes().at(-1)!.body as Record<string, unknown>;
  assert.ok(!('invoice_sequential' in failed));
  assert.equal(String(failed.error).length, 1000);
});

test('entrada ativa: a lançada, a sending recente; a sending de 15 minutos vira falha e não é devolvida', async () => {
  assert.equal(await findActiveStockEntry(KEY_A), null);

  await claimStockEntry(entry());
  const fresh = await findActiveStockEntry(KEY_A, new Date('2026-12-07T14:14:59.000Z'));
  assert.equal(fresh?.id, 'entrada-0001');
  assert.equal(fresh?.status, 'sending');
  assert.equal(stored('entrada-0001').status, 'sending');

  const now = new Date('2026-12-07T14:15:00.000Z');
  assert.equal(await findActiveStockEntry(KEY_A, now), null);
  const expired = await getStockEntry('entrada-0001');
  assert.equal(expired?.status, 'failed');
  assert.equal(expired?.error, STOCK_ENTRY_INTERRUPTED_ERROR);
  assert.equal(expired?.updatedAt, now.toISOString());
  assert.equal(writes().at(-1)!.params.get('status'), 'eq.sending', 'a troca só pega quem ainda está em sending');

  await claimStockEntry(entry({ id: 'entrada-0002', createdAt: now.toISOString(), updatedAt: now.toISOString() }));
  await finishStockEntry('entrada-0002', { status: 'launched', siengeStatus: 201, error: '', now: now.toISOString() });
  // Lançada não expira, por mais velha que seja.
  assert.equal((await findActiveStockEntry(KEY_A, new Date('2027-01-01T00:00:00.000Z')))?.id, 'entrada-0002');
});

test('prazo da sending: conta da última gravação, a partir de 15 minutos', () => {
  const at = { createdAt: '2026-12-07T14:00:00.000Z', updatedAt: '2026-12-07T14:00:00.000Z' };
  assert.equal(isStaleSending({ ...at, status: 'sending' }, new Date('2026-12-07T14:14:59.999Z')), false);
  assert.equal(isStaleSending({ ...at, status: 'sending' }, new Date('2026-12-07T14:15:00.000Z')), true);
  assert.equal(isStaleSending({ ...at, status: 'launched' }, new Date('2026-12-08T00:00:00.000Z')), false);
});

test('divergência: grava em divergent; repetir o mesmo id devolve o registro guardado; o aviso marca notified_at', async () => {
  const first = await saveDivergentStockEntry(entry({ status: 'sending', failing: 2 }));
  assert.equal(first.created, true);
  assert.equal(first.record.status, 'divergent');
  assert.equal(stored('entrada-0001').status, 'divergent');

  await markStockEntryNotified('entrada-0001', '2026-12-07T14:01:00.000Z');
  const again = await saveDivergentStockEntry(entry({ failing: 9 }));
  assert.equal(again.created, false);
  assert.equal(again.record.failing, 2);
  assert.equal(again.record.notifiedAt, '2026-12-07T14:01:00.000Z');
  assert.equal(rows.length, 1);
  // Divergente não ocupa o índice parcial: outra divergência da mesma nota entra.
  assert.equal((await saveDivergentStockEntry(entry({ id: 'entrada-0002' }))).created, true);
});

test('leitura pelo id: devolve o registro ou nulo', async () => {
  assert.equal(await getStockEntry('entrada-0001'), null);
  await claimStockEntry(entry());
  assert.equal((await getStockEntry('entrada-0001'))?.nfeKey, KEY_A);
});

test('listas: da mais nova para a mais antiga, por obra, com período e sem consulta para lista vazia', async () => {
  const at = (minute: number) => `2026-12-07T14:${String(minute).padStart(2, '0')}:00.000Z`;
  await saveDivergentStockEntry(entry({ id: 'entrada-0001', createdAt: at(1), updatedAt: at(1) }));
  await saveDivergentStockEntry(entry({ id: 'entrada-0002', createdAt: at(3), updatedAt: at(3) }));
  await saveDivergentStockEntry(entry({ id: 'entrada-0003', createdAt: at(2), updatedAt: at(2), workId: 'taua', account: 'dreamis' }));
  await saveDivergentStockEntry(entry({ id: 'entrada-0004', createdAt: at(4), updatedAt: at(4), workId: 'blentt' }));

  assert.deepEqual(
    (await listStockEntries('atmos')).map(record => record.id),
    ['entrada-0002', 'entrada-0001'],
  );
  assert.deepEqual(
    (await listStockEntries('atmos', 1)).map(record => record.id),
    ['entrada-0002'],
  );

  requests = [];
  assert.deepEqual(await listStockEntriesForWorks([]), []);
  assert.equal(requests.length, 0);

  const all = await listStockEntriesForWorks(['atmos', 'taua', 'atmos']);
  assert.deepEqual(
    all.map(record => record.id),
    ['entrada-0002', 'entrada-0003', 'entrada-0001'],
  );
  assert.equal(all.find(record => record.id === 'entrada-0003')?.account, 'dreamis');
  assert.match(requests.at(-1)!.params.get('work_id') ?? '', /^in\.\(/);

  const recent = await listStockEntriesForWorks(['atmos', 'taua', 'blentt'], at(2));
  assert.deepEqual(
    recent.map(record => record.id),
    ['entrada-0004', 'entrada-0002', 'entrada-0003'],
  );
  assert.equal(requests.at(-1)!.params.get('created_at'), `gte.${at(2)}`);
});

test('listas: mais de 1000 linhas vêm em páginas, sem pular nem repetir', async () => {
  for (let index = 0; index < 1203; index++) {
    const minute = new Date(Date.parse('2026-12-01T00:00:00.000Z') + index * 60_000).toISOString();
    rows.push(
      asStored(
        stockEntryToRow(
          entry({ id: `entrada-${String(index).padStart(5, '0')}`, status: 'divergent', createdAt: minute, updatedAt: minute }),
        ),
      ),
    );
  }
  requests = [];
  const list = await listStockEntriesForWorks(['atmos']);
  assert.equal(list.length, 1203);
  assert.equal(new Set(list.map(record => record.id)).size, 1203);
  assert.equal(list[0].id, 'entrada-01202');
  assert.equal(requests.length, 2);
  assert.equal((await listStockEntries('atmos', 1100)).length, 1100);
});

test('sem a migração 0069: toda função lança StockEntryUnavailableError e a prontidão responde falso', async () => {
  missing = true;
  assert.equal(await stockEntriesReady(), false);
  const isUnavailable = (error: unknown) => error instanceof StockEntryUnavailableError && /0069_stock_entries\.sql/.test(error.message);
  await assert.rejects(getStockEntry('entrada-0001'), isUnavailable);
  await assert.rejects(findActiveStockEntry(KEY_A), isUnavailable);
  await assert.rejects(claimStockEntry(entry()), isUnavailable);
  await assert.rejects(
    finishStockEntry('entrada-0001', { status: 'launched', siengeStatus: 201, error: '', now: entry().createdAt }),
    isUnavailable,
  );
  await assert.rejects(saveDivergentStockEntry(entry()), isUnavailable);
  await assert.rejects(markStockEntryNotified('entrada-0001', entry().createdAt), isUnavailable);
  await assert.rejects(listStockEntries('atmos'), isUnavailable);
  await assert.rejects(listStockEntriesForWorks(['atmos']), isUnavailable);
  missing = false;
  assert.equal(await stockEntriesReady(), true);
});

test('prontidão: outro erro do banco não vira "indisponível"', async () => {
  globalThis.fetch = (async () => json({ code: '57014', message: 'canceling statement due to statement timeout' }, 500)) as typeof fetch;
  assert.equal(await stockEntriesReady(), true);
  await assert.rejects(getStockEntry('entrada-0001'), /Falha ao ler a entrada de nota: canceling statement/);
});

test('conversores da 0075: insumos fora do estoque como número e exclusão; linha sem as colunas fica "não conferida"', () => {
  const row = stockEntryToRow(
    entry({
      status: 'excluded',
      stockUnmoved: [995],
      excludedAt: '2026-12-11T17:00:00.000Z',
      excludedBy: 'u-2',
      excludedByName: 'Fabiana Mildemberg',
      exclusionReason: 'Nota lançada em duplicidade',
    }),
  );
  assert.deepEqual(row.stock_unmoved, [995]);
  assert.equal(row.exclusion_reason, 'Nota lançada em duplicidade');
  const back = stockEntryFromRow({ ...row, stock_unmoved: ['995', '0'], excluded_at: '2026-12-11T17:00:00.123456+00:00' });
  assert.deepEqual(back.stockUnmoved, [995]);
  assert.equal(back.excludedAt, '2026-12-11T17:00:00.123Z');
  assert.equal(back.excludedByName, 'Fabiana Mildemberg');
  const old = { ...row } as Partial<StockEntryRow>;
  for (const key of ['stock_unmoved', 'excluded_at', 'excluded_by', 'excluded_by_name', 'exclusion_reason'] as const) delete old[key];
  const before0075 = stockEntryFromRow(old as StockEntryRow);
  assert.equal(before0075.stockUnmoved, null);
  assert.equal(before0075.excludedAt, null);
  assert.equal(before0075.excludedBy, null);
  assert.equal(before0075.excludedByName, '');
  assert.equal(before0075.exclusionReason, '');
});

test('fim do lançamento: os insumos fora do estoque entram no PATCH só quando conferidos (lista, mesmo vazia)', async () => {
  await claimStockEntry(entry());
  await finishStockEntry('entrada-0001', {
    status: 'launched',
    invoiceSequential: 35451,
    stockUnmoved: [995],
    siengeStatus: 201,
    error: '',
    now: '2026-12-11T16:16:28.000Z',
  });
  assert.deepEqual((writes().at(-1)!.body as Record<string, unknown>).stock_unmoved, [995]);
  assert.deepEqual((await getStockEntry('entrada-0001'))?.stockUnmoved, [995]);

  await claimStockEntry(entry({ id: 'entrada-0002', nfeKey: KEY_B }));
  await finishStockEntry('entrada-0002', {
    status: 'launched',
    invoiceSequential: 35452,
    stockUnmoved: null,
    siengeStatus: 201,
    error: '',
    now: '2026-12-11T16:20:00.000Z',
  });
  assert.ok(!('stock_unmoved' in (writes().at(-1)!.body as Record<string, unknown>)));
});

test('exclusão: só troca a linha que ainda está na situação lida, devolve a entrada excluída e libera a chave', async () => {
  await claimStockEntry(entry());
  await finishStockEntry('entrada-0001', {
    status: 'launched',
    invoiceSequential: 35451,
    siengeStatus: 201,
    error: '',
    now: '2026-12-11T16:16:28.000Z',
  });
  const patch = { at: '2026-12-11T17:00:00.000Z', by: 'u-2', byName: 'Fabiana Mildemberg', reason: 'Nota lançada em duplicidade' };

  // A entrada não está mais na situação lida: nada muda e volta nulo.
  assert.equal(await excludeStockEntry('entrada-0001', { ...patch, from: 'failed' }), null);
  assert.equal((await getStockEntry('entrada-0001'))?.status, 'launched');

  const excluded = await excludeStockEntry('entrada-0001', { ...patch, from: 'launched' });
  const write = writes().at(-1)!;
  assert.equal(write.params.get('id'), 'eq.entrada-0001');
  assert.equal(write.params.get('status'), 'eq.launched');
  assert.deepEqual(write.body, {
    status: 'excluded',
    excluded_at: '2026-12-11T17:00:00.000Z',
    excluded_by: 'u-2',
    excluded_by_name: 'Fabiana Mildemberg',
    exclusion_reason: 'Nota lançada em duplicidade',
    updated_at: '2026-12-11T17:00:00.000Z',
  });
  assert.equal(excluded?.status, 'excluded');
  assert.equal(excluded?.excludedByName, 'Fabiana Mildemberg');
  assert.equal(excluded?.invoiceSequential, 35451);

  // Excluída não é ativa: a mesma NF-e pode ser reservada de novo, e a busca da ativa não a devolve.
  assert.equal(await findActiveStockEntry(KEY_A), null);
  assert.deepEqual(await claimStockEntry(entry({ id: 'entrada-0003' })), { outcome: 'claimed' });
});
