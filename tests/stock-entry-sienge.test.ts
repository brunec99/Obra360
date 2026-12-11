import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { nfeKeyDigit, parseNfeKey, type InvoiceHeaderBody, type NfeKey } from '../src/domain/stock-entry';
import type { SiengeAccount } from '../src/domain/sienge-account';
import { SiengeError, WRITE_UNCERTAIN } from '../src/infrastructure/integrations/sienge/client';
import {
  clearStockEntryMemory,
  findPurchaseInvoices,
  findSuppliersByCnpj,
  invalidatePurchaseOrders,
  listOpenPurchaseOrders,
  postInvoiceHeader,
  postInvoiceItems,
  readBuildingCompanyId,
  readInvoiceStockItems,
  readNfeNote,
  readPurchaseInvoice,
  readPurchaseOrderItems,
  readUnitsOfMovement,
} from '../src/infrastructure/integrations/sienge/stock-entry';

/** A entrada de nota no Sienge (07/12/2026) com o `fetch` simulado: nenhuma chamada sai da máquina. Cada teste diz
 * o que o "Sienge" de cada conta responde, por endereço, e confere o que o cliente pediu (conta, endereço, query,
 * método e corpo), o que ficou guardado e por quanto tempo. As amostras de pedido, item e entrega são as respostas
 * reais conferidas em 07/12/2026 no empreendimento 34 da ATR; a nota é montada com os nomes de campo da
 * especificação de `/nfes`. */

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
const DREAMIS_AUTH = `Basic ${Buffer.from('usuario-dreamis:senha-dreamis').toString('base64')}`;

type Call = { url: URL; account: SiengeAccount; path: string; query: Record<string, string>; method: string; auth: string; body: unknown };
let calls: Call[] = [];
let reply: (call: Call) => Response = call => {
  throw new Error(`chamada inesperada ao Sienge: ${call.method} ${call.path}`);
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const notFound = () => json({ status: 404, developerMessage: 'Not Found', clientMessage: 'Recurso não encontrado' }, 404);
const forbidden = () => json({ status: 403, developerMessage: 'Forbidden' }, 403);

beforeEach(() => {
  calls = [];
  reply = call => {
    throw new Error(`chamada inesperada ao Sienge: ${call.method} ${call.path}`);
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
  clearStockEntryMemory();
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    assert.equal(url.origin, 'https://api.sienge.com.br', `chamada fora do Sienge simulado: ${url.href}`);
    const subdomain = url.pathname.split('/')[1];
    assert.ok(subdomain === 'empresa-teste' || subdomain === 'dreamis', `subdomínio inesperado: ${subdomain}`);
    const headers = new Headers(init.headers);
    const call: Call = {
      url,
      account: subdomain === 'dreamis' ? 'dreamis' : 'atr',
      path: url.pathname.replace(/^\/[^/]+\/public\/api\/v1/, ''),
      query: Object.fromEntries(url.searchParams),
      method: init.method ?? 'GET',
      auth: headers.get('authorization') ?? '',
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
    };
    calls.push(call);
    return reply(call);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  mock.restoreAll();
  for (const key of ENV_KEYS)
    if (realEnv[key] === undefined) delete process.env[key];
    else process.env[key] = realEnv[key];
});

/** Quanto tempo falta para vencer o que está guardado na memória daqui (minutos), pela chave. */
function minutesLeft(store: 'notes' | 'suppliers' | 'companies' | 'orders' | 'items' | 'units', key: string): number {
  const memory = (globalThis as Record<symbol, Record<string, Map<string, { until: number }>>>)[Symbol.for('obra360.stockEntryMemory')];
  const entry = memory[store].get(key);
  assert.ok(entry, `nada guardado em ${store} com a chave ${key}`);
  return Math.round((entry.until - Date.now()) / 60_000);
}

// ─── A nota ────────────────────────────────────────────────────────────────────

/** Chave válida (ES, 12/2026, CNPJ 02.821.150/0001-91, modelo 55, série 1, nº 92466), com o dígito calculado. */
const FIRST43 = `32${'2612'}02821150000191${'55'}001${'000092466'}1${'12345678'}`;
const KEY: NfeKey = (() => {
  const parsed = parseNfeKey(`${FIRST43}${nfeKeyDigit(FIRST43)}`);
  assert.ok(parsed.ok);
  return parsed.key;
})();
const NFE = `/nfes/${KEY.key}`;

const DOCUMENT = {
  numeroDocumentoFiscal: 92466,
  serieDocumentoFiscal: 1,
  dataEmissaoDocumentoFiscal: '2026-12-03T10:15:00',
  statusRespostaLote: 'Autorizado o uso da NF-e',
  codigoFinalidadeDeEmissao: 1,
};
const ISSUER = { results: [{ cnpjEmitente: '02.821.150/0001-91', nomeEmitente: 'Comercial Hidráulica Ltda' }] };
const TOTALS = { totalNotaFiscal: 6015.4, totalFrete: 0 };
const nfeItem = (over: Record<string, unknown> = {}) => ({
  codigoProdutoOuServico: 'TC66',
  descricaoProdutoOuServico: 'TUBO COBRE 66MM 2.1/2',
  unidadeComercial: 'M',
  quantidadeComercial: 20,
  valorUnitarioComercializacao: 300.77,
  valorTotalBrutoProdutosOuServicos: 6015.4,
  numeroPedido: 'PP 31777',
  numeroItemPedido: '1',
  ...over,
});
const ITEMS = { results: [nfeItem()], resultSetMetadata: { count: 1, offset: 0, limit: 100 } };

/** O Sienge com a nota inteira; `over` troca a resposta de um endereço. */
function nfeSienge(over: Record<string, () => Response> = {}) {
  const routes: Record<string, () => Response> = {
    [NFE]: () => json(DOCUMENT),
    [`${NFE}/issuers-recipients`]: () => json(ISSUER),
    [`${NFE}/itens`]: () => json(ITEMS),
    [`${NFE}/icms`]: () => json(TOTALS),
    ...over,
  };
  return (call: Call) => {
    const route = routes[call.path];
    if (!route) throw new Error(`chamada inesperada ao Sienge: ${call.method} ${call.path}`);
    return route();
  };
}

test('nota: cabeçalho primeiro, depois emitente, itens e totais; normalizada e guardada 10 minutos por conta', async () => {
  reply = nfeSienge();
  const note = await readNfeNote(KEY, 'atr');
  assert.equal(calls[0].path, NFE, 'o cabeçalho vai primeiro e sozinho');
  assert.deepEqual(calls.map(call => call.path).sort(), [NFE, `${NFE}/icms`, `${NFE}/issuers-recipients`, `${NFE}/itens`]);
  assert.ok(calls.every(call => call.method === 'GET' && call.account === 'atr'));
  assert.deepEqual(calls.find(call => call.path === `${NFE}/itens`)?.query, {}, 'itens sem limit/offset quando cabem numa leitura');
  assert.equal(note.key, KEY.key);
  assert.equal(note.number, 92466);
  assert.equal(note.series, 1);
  assert.equal(note.issueDate, '2026-12-03');
  assert.equal(note.supplierCnpj, '02821150000191');
  assert.equal(note.supplierName, 'Comercial Hidráulica Ltda');
  assert.equal(note.total, 6015.4);
  assert.equal(note.freight, 0);
  assert.equal(note.items.length, 1);
  assert.equal(note.items[0].purchaseOrderId, 31777);
  assert.equal(note.items[0].purchaseOrderItem, 1);
  assert.equal(minutesLeft('notes', `atr:${KEY.key}`), 10);

  // Guardada: a ATR não chama de novo, e a cópia devolvida não estraga a memória.
  calls = [];
  note.items.pop();
  const again = await readNfeNote(KEY, 'atr');
  assert.equal(calls.length, 0);
  assert.equal(again.items.length, 1);

  // A Dreamis tem a sua própria leitura, no subdomínio e com a credencial dela.
  const dreamis = await readNfeNote(KEY, 'dreamis');
  assert.equal(calls.length, 4);
  assert.ok(calls.every(call => call.account === 'dreamis' && call.auth === DREAMIS_AUTH));
  assert.equal(dreamis.number, 92466);
});

test('nota: 403 no cabeçalho sobe como SiengeError sem chamar os outros endereços, e não fica guardado', async () => {
  reply = nfeSienge({ [NFE]: forbidden });
  await assert.rejects(
    () => readNfeNote(KEY, 'atr'),
    (error: unknown) => error instanceof SiengeError && error.upstream === 403,
  );
  assert.deepEqual(
    calls.map(call => call.path),
    [NFE],
  );

  // 404 (a nota ainda não chegou ao Sienge) também para no cabeçalho.
  calls = [];
  reply = nfeSienge({ [NFE]: notFound });
  await assert.rejects(
    () => readNfeNote(KEY, 'atr'),
    (error: unknown) => error instanceof SiengeError && error.upstream === 404 && error.status === 404,
  );
  assert.equal(calls.length, 1);

  // A liberação saiu: lê de novo, porque o erro não ficou guardado.
  calls = [];
  reply = nfeSienge();
  const note = await readNfeNote(KEY, 'atr');
  assert.equal(calls.length, 4);
  assert.equal(note.items.length, 1);
});

test('nota: 404 no emitente e nos totais é tolerado, a nota incompleta não fica guardada; itens com erro sobem', async () => {
  reply = nfeSienge({ [`${NFE}/issuers-recipients`]: notFound, [`${NFE}/icms`]: notFound });
  const note = await readNfeNote(KEY, 'atr');
  assert.equal(note.supplierName, '');
  assert.equal(note.supplierCnpj, KEY.cnpj, 'sem o emitente, o CNPJ sai da chave');
  assert.equal(note.total, null);
  assert.equal(note.freight, null);
  assert.equal(note.items.length, 1);

  // Incompleta: a próxima conferência lê de novo (o Sienge pode ter completado a nota).
  calls = [];
  reply = nfeSienge();
  assert.equal((await readNfeNote(KEY, 'atr')).supplierName, 'Comercial Hidráulica Ltda');
  assert.equal(calls.length, 4);

  // Erro que não é 404 no emitente sobe.
  clearStockEntryMemory();
  reply = nfeSienge({ [`${NFE}/issuers-recipients`]: forbidden });
  await assert.rejects(
    () => readNfeNote(KEY, 'atr'),
    (error: unknown) => error instanceof SiengeError && error.upstream === 403,
  );

  // Sem itens não há confronto: o erro sobe.
  reply = nfeSienge({ [`${NFE}/itens`]: notFound });
  await assert.rejects(
    () => readNfeNote(KEY, 'atr'),
    (error: unknown) => error instanceof SiengeError && error.upstream === 404,
  );
  assert.equal(
    (globalThis as Record<symbol, { notes: Map<string, unknown> }>)[Symbol.for('obra360.stockEntryMemory')].notes.size,
    0,
    'erro não fica guardado',
  );
});

test('nota: itens além do que veio na primeira leitura são lidos pelo offset; lista curta demais é erro', async () => {
  const many = { results: [nfeItem(), nfeItem({ codigoProdutoOuServico: 'LV66' })], resultSetMetadata: { count: 3, offset: 0, limit: 2 } };
  reply = nfeSienge({
    [`${NFE}/itens`]: () => {
      const last = calls[calls.length - 1];
      return last.query.offset === '2'
        ? json({ results: [nfeItem({ codigoProdutoOuServico: 'CT66' })], resultSetMetadata: { count: 3 } })
        : json(many);
    },
  });
  const note = await readNfeNote(KEY, 'atr');
  assert.deepEqual(
    note.items.map(item => item.code),
    ['TC66', 'LV66', 'CT66'],
  );
  assert.deepEqual(calls.filter(call => call.path === `${NFE}/itens`)[1].query, { limit: '200', offset: '2' });

  // O Sienge anuncia 3 e para em 2: a nota pela metade não pode seguir para o confronto.
  clearStockEntryMemory();
  reply = nfeSienge({
    [`${NFE}/itens`]: () => (calls[calls.length - 1].query.offset ? json({ results: [] }) : json(many)),
  });
  await assert.rejects(
    () => readNfeNote(KEY, 'atr'),
    (error: unknown) => error instanceof SiengeError && /pela metade/.test(error.message),
  );
});

// ─── Fornecedor e empresa ─────────────────────────────────────────────────────

test('fornecedores: filtro por CNPJ só com dígitos, refiltrado aqui, ativos primeiro; guardado 1 hora por conta', async () => {
  reply = call => {
    assert.equal(call.path, '/creditors');
    if (call.query.cnpj !== '02821150000191') return json({ results: [], resultSetMetadata: { count: 0 } });
    return json({
      results: [
        { id: 77, name: 'Hidráulica Antiga (inativo)', cnpj: '02.821.150/0001-91', active: false },
        { id: 1389, name: '  Comercial   Hidráulica Ltda ', cnpj: '02821150000191', active: true },
        { id: 500, name: 'Outro fornecedor', cnpj: '11.111.111/0001-11', active: true },
        { id: 2210, name: 'Comercial Hidráulica (2º cadastro)', cnpj: '02.821.150/0001-91' },
      ],
    });
  };
  const found = await findSuppliersByCnpj('02.821.150/0001-91', 'atr');
  assert.deepEqual(found, { ids: [1389, 2210, 77], name: 'Comercial Hidráulica Ltda' });
  assert.deepEqual(calls[0].query, { cnpj: '02821150000191', limit: '200' });
  assert.equal(minutesLeft('suppliers', 'atr:02821150000191'), 60);

  calls = [];
  assert.deepEqual(await findSuppliersByCnpj('02821150000191', 'atr'), found);
  assert.equal(calls.length, 0, 'guardado');
  await findSuppliersByCnpj('02821150000191', 'dreamis');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].account, 'dreamis');

  // Sem cadastro: lista vazia, e não fica guardado (o Suprimentos cadastra e a pessoa bipa de novo).
  calls = [];
  assert.deepEqual(await findSuppliersByCnpj('33.000.167/0001-01', 'atr'), { ids: [], name: '' });
  assert.deepEqual(await findSuppliersByCnpj('33.000.167/0001-01', 'atr'), { ids: [], name: '' });
  assert.equal(calls.length, 2);

  // Só inativos: o nome é o do primeiro.
  clearStockEntryMemory();
  reply = () => json({ results: [{ id: 9, name: 'Único Inativo', cnpj: '02821150000191', active: false }] });
  assert.deepEqual(await findSuppliersByCnpj('02821150000191', 'atr'), { ids: [9], name: 'Único Inativo' });
});

test('empresa do empreendimento: GET /enterprises/{id}, guardada 6 horas por conta', async () => {
  reply = call => {
    assert.equal(call.path, '/enterprises/34');
    return json({ id: 34, name: 'Atmos', companyId: call.account === 'atr' ? 7 : 2 });
  };
  assert.equal(await readBuildingCompanyId(34, 'atr'), 7);
  assert.equal(await readBuildingCompanyId(34, 'atr'), 7);
  assert.equal(calls.length, 1);
  assert.equal(minutesLeft('companies', 'atr:34'), 360);
  assert.equal(await readBuildingCompanyId(34, 'dreamis'), 2);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].account, 'dreamis');
});

// ─── Pedidos de compra ────────────────────────────────────────────────────────

/** Um pedido como o Sienge devolve (amostra real do empreendimento 34). */
const order = (over: Record<string, unknown> = {}) => ({
  id: 31777,
  status: 'PENDING',
  authorized: true,
  disapproved: false,
  supplierId: 1389,
  buildingId: 34,
  buyerId: 'ERICA.SILVA',
  date: '2026-12-03',
  totalAmount: 449.5,
  ...over,
});
/** Fornecedor 1389: 200 pedidos na primeira página (só o 31777 em aberto) e um em aberto na segunda. Fornecedor
 * 2210: os casos que ficam de fora (outra obra, cancelado, entregue, reprovado, não autorizado) e dois em aberto. */
function ordersSienge(call: Call): Response {
  assert.equal(call.path, '/purchase-orders');
  const supplierId = Number(call.query.supplierId);
  const offset = Number(call.query.offset);
  if (supplierId === 1389 && offset === 0) {
    const closed = Array.from({ length: 199 }, (_, at) => order({ id: 40000 + at, status: 'FULLY_DELIVERED', date: '2026-10-01' }));
    return json({ resultSetMetadata: { count: 201, offset: 0, limit: 200 }, results: [order(), ...closed] });
  }
  if (supplierId === 1389)
    return json({ resultSetMetadata: { count: 201, offset: 200, limit: 200 }, results: [order({ id: 31500, date: '2026-11-10' })] });
  return json({
    resultSetMetadata: { count: 7, offset: 0, limit: 200 },
    results: [
      order({ id: 31900, supplierId: 2210, date: '2026-12-05' }),
      order({ id: 31901, supplierId: 2210, buildingId: 35, date: '2026-12-06' }),
      order({ id: 31902, supplierId: 2210, status: 'CANCELED' }),
      order({ id: 31903, supplierId: 2210, status: 'FULLY_DELIVERED' }),
      order({ id: 31904, supplierId: 2210, disapproved: true }),
      order({ id: 31905, supplierId: 2210, authorized: false }),
      order({ id: 31600, supplierId: 2210, status: 'PARTIALLY_DELIVERED', date: '2026-11-20' }),
    ],
  });
}

test('pedidos: query por fornecedor com paginação, fechados e de outra obra de fora, do mais novo ao mais antigo', async () => {
  reply = ordersSienge;
  const orders = await listOpenPurchaseOrders(34, [2210, 1389, 1389], 'atr');
  assert.deepEqual(
    orders.map(entry => entry.id),
    [31900, 31777, 31600, 31500],
  );
  assert.deepEqual(
    calls.map(call => call.query),
    [
      { buildingId: '34', supplierId: '1389', authorized: 'true', limit: '200', offset: '0' },
      { buildingId: '34', supplierId: '1389', authorized: 'true', limit: '200', offset: '200' },
      { buildingId: '34', supplierId: '2210', authorized: 'true', limit: '200', offset: '0' },
    ],
  );
  assert.equal(orders[1].buyer, 'ERICA.SILVA');
  assert.equal(minutesLeft('orders', 'atr:34:1389,2210'), 2);
});

test('pedidos: memória de 2 minutos por conta, fresh relê e regrava, invalidação só da conta e da obra, erro não guardado', async () => {
  reply = ordersSienge;
  await listOpenPurchaseOrders(34, [1389, 2210], 'atr');
  await listOpenPurchaseOrders(34, [1389, 2210], 'dreamis');
  assert.equal(calls.length, 6);

  calls = [];
  const cached = await listOpenPurchaseOrders(34, [2210, 1389], 'atr');
  assert.equal(calls.length, 0, 'mesmos fornecedores em outra ordem: a mesma memória');
  cached.reverse();
  assert.equal((await listOpenPurchaseOrders(34, [1389, 2210], 'atr'))[0].id, 31900, 'a cópia devolvida não estraga a memória');

  // fresh relê agora e regrava.
  await listOpenPurchaseOrders(34, [1389, 2210], 'atr', { fresh: true });
  assert.equal(calls.length, 3);
  calls = [];
  await listOpenPurchaseOrders(34, [1389, 2210], 'atr');
  assert.equal(calls.length, 0);

  // Depois de um lançamento na obra 34 da ATR: a ATR relê, a Dreamis segue guardada.
  invalidatePurchaseOrders(34, 'atr');
  await listOpenPurchaseOrders(34, [1389, 2210], 'dreamis');
  assert.equal(calls.length, 0);
  await listOpenPurchaseOrders(34, [1389, 2210], 'atr');
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call.account === 'atr'));

  // Erro não fica guardado.
  clearStockEntryMemory();
  calls = [];
  reply = forbidden;
  await assert.rejects(
    () => listOpenPurchaseOrders(34, [1389], 'atr'),
    (error: unknown) => error instanceof SiengeError && error.upstream === 403,
  );
  reply = ordersSienge;
  assert.equal((await listOpenPurchaseOrders(34, [1389], 'atr')).length, 2);
  assert.equal(calls.length, 3);

  // Sem fornecedor, nada a ler.
  calls = [];
  assert.deepEqual(await listOpenPurchaseOrders(34, [], 'atr'), []);
  assert.equal(calls.length, 0);
});

/** Itens reais do pedido 31777 (o 2º é inventado, sem entregas) e as entregas do 1º. */
function itemsSienge(call: Call): Response {
  if (call.path === '/purchase-orders/31777/items')
    return json({
      resultSetMetadata: { count: 2, offset: 0, limit: 200 },
      results: [
        {
          itemNumber: 2,
          resourceId: 9801,
          resourceDescription: 'Luva de Cobre 66mm',
          resourceCode: '',
          detailDescription: '',
          trademarkDescription: '',
          unitOfMeasure: 'un',
          quantity: 4,
          unitPrice: 30,
          netPrice: 28.5,
          freightUnitPrice: 0,
          ipiTaxPercentage: 0,
        },
        {
          itemNumber: 1,
          resourceId: 9800,
          resourceDescription: 'Tubo de Cobre 66mm 2.1/2"',
          resourceCode: '',
          detailDescription: '',
          trademarkDescription: '',
          unitOfMeasure: 'm',
          quantity: 20,
          unitPrice: 300.77,
          netPrice: 300.77,
          freightUnitPrice: 0,
          ipiTaxPercentage: 0,
        },
      ],
    });
  if (call.path === '/purchase-orders/31777/items/1/delivery-schedules')
    return json({
      results: [
        { deliveryScheduleNumber: 2, sheduledDate: '2027-01-09', sheduledQuantity: 19, deliveredQuantity: 0, openQuantity: 19 },
        { deliveryScheduleNumber: 1, sheduledDate: '2027-01-02', sheduledQuantity: 1, deliveredQuantity: 1, openQuantity: 0 },
      ],
    });
  if (call.path === '/purchase-orders/31777/items/2/delivery-schedules') return json({ results: [] });
  throw new Error(`chamada inesperada ao Sienge: ${call.method} ${call.path}`);
}

test('itens do pedido: itens paginados e as entregas de cada um; memória de 2 minutos por conta, fresh e invalidação', async () => {
  reply = itemsSienge;
  const items = await readPurchaseOrderItems(31777, 'atr');
  assert.deepEqual(calls[0].query, { limit: '200', offset: '0' });
  assert.deepEqual(
    calls
      .slice(1)
      .map(call => call.path)
      .sort(),
    ['/purchase-orders/31777/items/1/delivery-schedules', '/purchase-orders/31777/items/2/delivery-schedules'],
  );
  assert.ok(
    calls.slice(1).every(call => Object.keys(call.query).length === 0),
    'entregas sem limit/offset',
  );
  assert.deepEqual(
    items.map(item => [item.itemNumber, item.description, item.unit, item.netPrice, item.open]),
    [
      [1, 'Tubo de Cobre 66mm 2.1/2"', 'm', 300.77, 19],
      [2, 'Luva de Cobre 66mm', 'un', 28.5, 0],
    ],
  );
  assert.deepEqual(
    items[0].schedules.map(schedule => [schedule.number, schedule.date, schedule.open]),
    [
      [1, '2027-01-02', 0],
      [2, '2027-01-09', 19],
    ],
  );
  assert.equal(minutesLeft('items', 'atr:31777'), 2);

  calls = [];
  await readPurchaseOrderItems(31777, 'atr');
  assert.equal(calls.length, 0);
  await readPurchaseOrderItems(31777, 'dreamis');
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call.account === 'dreamis'));

  calls = [];
  await readPurchaseOrderItems(31777, 'atr', { fresh: true });
  assert.equal(calls.length, 3);

  // A invalidação de qualquer obra da ATR apaga os itens guardados da ATR; os da Dreamis ficam.
  calls = [];
  invalidatePurchaseOrders(34, 'atr');
  await readPurchaseOrderItems(31777, 'dreamis');
  assert.equal(calls.length, 0);
  await readPurchaseOrderItems(31777, 'atr');
  assert.equal(calls.length, 3);

  // Uma entrega que falha derruba a leitura do pedido, e nada fica guardado.
  clearStockEntryMemory();
  reply = call => (call.path.endsWith('/items/2/delivery-schedules') ? forbidden() : itemsSienge(call));
  await assert.rejects(
    () => readPurchaseOrderItems(31777, 'atr'),
    (error: unknown) => error instanceof SiengeError && error.upstream === 403,
  );
  calls = [];
  reply = itemsSienge;
  await readPurchaseOrderItems(31777, 'atr');
  assert.equal(calls.length, 3);
});

// ─── Unidades de movimento (09/12/2026) ─────────────────────────────────────

/** Resposta real de 09/12/2026 para o Desinfetante do Blentt (obra 35, insumo 994). */
const UNITS_994 = {
  resultSetMetadata: { count: 3, offset: 0, limit: 200 },
  results: [
    {
      resourceDescription: 'Desinfetante',
      resourceId: 994,
      unitOfMeasureId: 15,
      isDefault: true,
      unitOfMeasureDescription: 'Litro',
      unitOfMeasureSymbol: 'l',
      conversionFactor: 1.0,
      id: 15,
    },
    {
      resourceDescription: 'Desinfetante',
      resourceId: 994,
      unitOfMeasureId: 34,
      isDefault: false,
      unitOfMeasureDescription: 'Unidade',
      unitOfMeasureSymbol: 'un',
      conversionFactor: 5.0,
      id: 34,
    },
    {
      resourceDescription: 'Desinfetante',
      resourceId: 994,
      unitOfMeasureId: 41,
      isDefault: false,
      unitOfMeasureDescription: 'Lata',
      unitOfMeasureSymbol: 'lt',
      conversionFactor: 5.0,
      id: 41,
    },
  ],
};

test('unidades de movimento: uma leitura por insumo na obra, guardadas 15 minutos por conta, obra e insumo; erro sobe', async () => {
  reply = call => {
    if (!/^\/building-cost-estimations\/\d+\/resource-units-of-movement$/.test(call.path))
      throw new Error(`chamada inesperada ao Sienge: ${call.method} ${call.path}`);
    return call.query.resourceId === '994'
      ? json(UNITS_994)
      : json({ resultSetMetadata: { count: 0, offset: 0, limit: 200 }, results: [] });
  };
  const units = await readUnitsOfMovement(35, [994, 1043, 994, 0], 'atr');
  assert.deepEqual(
    calls.map(call => call.query).sort((a, b) => a.resourceId.localeCompare(b.resourceId)),
    [
      { resourceId: '1043', limit: '200', offset: '0' },
      { resourceId: '994', limit: '200', offset: '0' },
    ],
  );
  assert.deepEqual(
    units.get(994)?.map(unit => [unit.symbol, unit.factor, unit.isDefault]),
    [
      ['l', 1, true],
      ['un', 5, false],
      ['lt', 5, false],
    ],
  );
  // O Sienge não devolveu nada para o insumo: lista vazia, também guardada.
  assert.deepEqual(units.get(1043), []);
  assert.equal(minutesLeft('units', 'atr:35:994'), 15);

  calls = [];
  const again = await readUnitsOfMovement(35, [994, 1043], 'atr');
  assert.equal(calls.length, 0);
  // A cópia guardada não muda com o que a rota faz na lista devolvida.
  again.get(994)![0].factor = 99;
  assert.equal((await readUnitsOfMovement(35, [994], 'atr')).get(994)![0].factor, 1);
  // Outra conta e outra obra leem de novo.
  await readUnitsOfMovement(35, [994], 'dreamis');
  await readUnitsOfMovement(36, [994], 'atr');
  assert.deepEqual(
    calls.map(call => [call.account, call.path.split('/')[2]]),
    [
      ['dreamis', '35'],
      ['atr', '36'],
    ],
  );

  clearStockEntryMemory();
  calls = [];
  reply = () => forbidden();
  await assert.rejects(
    () => readUnitsOfMovement(35, [994], 'atr'),
    (error: unknown) => error instanceof SiengeError && error.upstream === 403,
  );
  assert.deepEqual(await readUnitsOfMovement(35, [], 'atr'), new Map());
});

// ─── Notas de compra ──────────────────────────────────────────────────────────

test('notas de compra: uma consulta por fornecedor com o número como texto, sem memória', async () => {
  reply = call => {
    assert.equal(call.path, '/purchase-invoices');
    if (call.query.supplierId === '2210') return json({ results: [] });
    return json({
      results: [
        {
          sequentialNumber: 35341,
          documentId: 'NFE ',
          number: '92466',
          series: '1',
          supplierId: 1389,
          companyId: 7,
          createdBy: 'GENILSON.MACIEL',
          createdAt: '2026-12-04T09:12:00',
          issueDate: '2026-12-03',
          eletronicInvoiceId: null,
        },
      ],
    });
  };
  const found = await findPurchaseInvoices([1389, 2210], 92466, 'atr');
  assert.deepEqual(
    calls.map(call => call.query),
    [
      { supplierId: '1389', number: '92466', limit: '200' },
      { supplierId: '2210', number: '92466', limit: '200' },
    ],
  );
  assert.equal(found.length, 1);
  assert.equal(found[0].sequentialNumber, 35341);
  assert.equal(found[0].createdBy, 'GENILSON.MACIEL');

  await findPurchaseInvoices([1389, 2210], 92466, 'atr');
  assert.equal(calls.length, 4, 'a conferência de nota repetida sempre pergunta ao Sienge');
  calls = [];
  assert.deepEqual(await findPurchaseInvoices([], 92466, 'atr'), []);
  assert.equal(calls.length, 0);
});

// ─── Gravações ────────────────────────────────────────────────────────────────

const HEADER: InvoiceHeaderBody = {
  documentId: 'NFE',
  number: '92466',
  series: '1',
  supplierId: 1389,
  companyId: 7,
  movementTypeId: 1,
  movementDate: '2026-12-07',
  issueDate: '2026-12-03',
  notes: `Chave de acesso da NF-e: ${KEY.key}. Entrada conferida ao pedido 31777 e lançada pelo Obra 360 (aba 2.5) por Silvio Tito.`,
};

test('cabeçalho da nota de compra: POST com o corpo, número lido do corpo ou do Location, uma tentativa só', async () => {
  reply = () => json({ sequentialNumber: 35341 }, 201);
  assert.deepEqual(await postInvoiceHeader(HEADER, 'atr'), { sequential: 35341 });
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].path, '/purchase-invoices');
  assert.deepEqual(calls[0].body, HEADER);

  reply = () =>
    new Response(null, {
      status: 201,
      headers: { location: 'https://api.sienge.com.br/empresa-teste/public/api/v1/purchase-invoices/35342' },
    });
  assert.deepEqual(await postInvoiceHeader(HEADER, 'dreamis'), { sequential: 35342 });
  assert.equal(calls[1].account, 'dreamis');

  reply = () => new Response(null, { status: 201 });
  assert.deepEqual(await postInvoiceHeader(HEADER, 'atr'), { sequential: null });

  // 5xx: não se sabe se gravou, e não há segunda tentativa.
  calls = [];
  reply = () => json({ status: 500 }, 500);
  await assert.rejects(
    () => postInvoiceHeader(HEADER, 'atr'),
    (error: unknown) => error instanceof SiengeError && error.message === WRITE_UNCERTAIN,
  );
  assert.equal(calls.length, 1);

  // Recusa de regra de negócio: o texto do Sienge sobe para a tela.
  reply = () =>
    json({ status: 400, developerMessage: 'x', clientMessage: 'Já existe nota fiscal com este número para o fornecedor.' }, 400);
  await assert.rejects(
    () => postInvoiceHeader(HEADER, 'atr'),
    (error: unknown) =>
      error instanceof SiengeError &&
      error.message === 'Já existe nota fiscal com este número para o fornecedor.' &&
      error.status === 422 &&
      error.upstream === 400,
  );
});

test('itens da nota de compra: POST no endereço das entregas do pedido com o corpo', async () => {
  const body = {
    deliveriesOrder: [{ purchaseOrderId: 31777, itemNumber: 1, deliveryScheduleNumber: 2, deliveredQuantity: 19, keepBalance: true }],
  };
  reply = () => new Response(null, { status: 204 });
  await postInvoiceItems(35341, body, 'atr');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].path, '/purchase-invoices/35341/items/purchase-orders/delivery-schedules');
  assert.deepEqual(calls[0].body, body);

  // Erro de rede na gravação: incerto, uma tentativa só.
  calls = [];
  reply = () => {
    throw new TypeError('fetch failed');
  };
  await assert.rejects(
    () => postInvoiceItems(35341, body, 'atr'),
    (error: unknown) => error instanceof SiengeError && error.message === WRITE_UNCERTAIN,
  );
  assert.equal(calls.length, 1);

  // Número inválido não vira um POST num endereço errado.
  calls = [];
  await assert.rejects(() => postInvoiceItems(0, body, 'atr'));
  assert.equal(calls.length, 0);
});

// ─── Depois do lançamento e na exclusão (11/12/2026) ───────────────────────────

test('itens da nota de compra: GET dos itens com o movimento de estoque de cada um, sem memória', async () => {
  reply = call => {
    assert.equal(call.method, 'GET');
    assert.equal(call.path, '/purchase-invoices/35451/items');
    return json({
      results: [{ resourceId: 995, detailItemDescription: 'Detergente', flagStockMovement: 'N', stockMovementNumber: null }],
      resultSetMetadata: { count: 1, offset: 0, limit: 100 },
    });
  };
  assert.deepEqual(await readInvoiceStockItems(35451, 'atr'), [{ resourceId: 995, moved: false }]);
  await readInvoiceStockItems(35451, 'atr');
  assert.equal(calls.length, 2, 'lida de novo a cada lançamento');
  await assert.rejects(readInvoiceStockItems(0, 'atr'), /inválido/);
});

test('nota de compra pelo número interno: achada, 404 vira "não achada" e outro erro sobe; sem memória, por conta', async () => {
  reply = () => json({ sequentialNumber: 35451, number: '71660', supplierId: 1361, companyId: 13 });
  assert.deepEqual(await readPurchaseInvoice(35451, 'atr'), { found: true, number: '71660', supplierId: 1361 });
  assert.equal(calls[0].path, '/purchase-invoices/35451');

  reply = () => notFound();
  assert.deepEqual(await readPurchaseInvoice(35451, 'dreamis'), { found: false });
  assert.equal(calls.at(-1)!.account, 'dreamis');
  assert.equal(calls.at(-1)!.auth, DREAMIS_AUTH);

  reply = () => forbidden();
  await assert.rejects(readPurchaseInvoice(35451, 'atr'), (error: unknown) => error instanceof SiengeError);
});
