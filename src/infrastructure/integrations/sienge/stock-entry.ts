import {
  firstRecord,
  invoiceSequentialOf,
  isOpenPurchaseOrder,
  normalizeDeliverySchedules,
  normalizeInvoiceStockItems,
  normalizeNfeNote,
  normalizePurchaseInvoices,
  normalizePurchaseOrderItems,
  normalizePurchaseOrders,
  normalizeUnitsOfMovement,
  onlyDigits,
  resultsOf,
  withSchedules,
  type InvoiceDelivery,
  type InvoiceHeaderBody,
  type InvoiceStockItem,
  type NfeKey,
  type NfeNote,
  type PurchaseOrderItem,
  type PurchaseOrderSummary,
  type SiengeInvoiceSummary,
  type UnitOfMovement,
} from '../../../domain/stock-entry';
import { siengeScopedKey, type SiengeAccount } from '../../../domain/sienge-account';
import { siengeRequest, SiengeError } from './client';
import { enviarConsumo, novoContador, type ContadorSienge } from './consumo';

/** A entrada de nota do Estoque (aba 2.5) no Sienge, 07/12/2026. Importado apenas por Route Handlers.
 *
 * Leituras (todas de `GET`, com a nova tentativa de sempre do `siengeRequest`):
 * - `readNfeNote`: a NF-e que o Sienge recebeu da SEFAZ (cabeçalho, emitente, itens e totais), 10 minutos;
 * - `findSuppliersByCnpj`: os credores com o CNPJ do emitente, 1 hora;
 * - `readBuildingCompanyId`: a empresa do empreendimento, que vai no cabeçalho da nota de compra, 6 horas;
 * - `listOpenPurchaseOrders` e `readPurchaseOrderItems`: os pedidos autorizados em aberto e os itens com as
 *   entregas, 2 minutos (o saldo muda a cada entrada; `fresh` relê antes de lançar);
 * - `readUnitsOfMovement` (09/12/2026): as unidades de movimento dos insumos do pedido na obra, com o fator de
 *   conversão, 15 minutos (o cadastro muda pouco, e o Suprimentos que cadastrar uma unidade espera no máximo isso);
 * - `findPurchaseInvoices`: as notas de compra já lançadas com o mesmo número, SEM memória, porque é a
 *   conferência de nota repetida (regra 4) e uma resposta velha deixaria lançar em dobro.
 * - `readInvoiceStockItems` (11/12/2026): os itens da nota de compra recém-lançada, para saber que insumo o Sienge
 *   deixou fora do estoque (`flagStockMovement`), SEM memória;
 * - `readPurchaseInvoice` (11/12/2026): a nota de compra pelo número interno, para "Excluir lançamento" conferir
 *   que ela sumiu do Sienge (404), SEM memória.
 *
 * Gravações (`postInvoiceHeader` e `postInvoiceItems`): uma tentativa só, como toda gravação do
 * `siengeRequest`. Erro de rede ou 5xx sobe como `SiengeError(WRITE_UNCERTAIN)`; recusa 4xx sobe com o
 * `clientMessage` do Sienge. Quem decide o que fazer (marcar "falha no lançamento", pedir conferência) é a
 * rota `/api/estoque/entrada`.
 *
 * Duas contas do Sienge (05/12/2026): toda função recebe a conta da obra, que vai ao contador (`'estoque'`,
 * que escolhe a credencial e o subdomínio) e entra na chave de toda memória daqui (`siengeScopedKey`): o
 * pedido 31777 da ATR não é o 31777 da Dreamis. A conta não tem valor padrão de propósito: uma nota lançada
 * no Sienge errado não tem volta.
 *
 * As memórias devolvem cópias: a rota pode ordenar ou marcar as listas sem estragar o que fica guardado. */

const NOTE_MS = 10 * 60 * 1000;
const SUPPLIER_MS = 60 * 60 * 1000;
const COMPANY_MS = 6 * 60 * 60 * 1000;
const ORDERS_MS = 2 * 60 * 1000;
const UNITS_MS = 15 * 60 * 1000;
const PAGE = 200;
/** Trava contra uma rota que ignore o `offset`: 50 páginas são 10 mil linhas, muito acima de um fornecedor numa
 * obra ou dos itens de um pedido. */
const MAX_PAGES = 50;
/** Leituras das entregas ao mesmo tempo, como as unidades do orçamento: o intervalo entre chamadas da conta
 * continua valendo, só a espera pela resposta é que se sobrepõe. */
const SCHEDULE_WORKERS = 3;

interface Stored<T> {
  until: number;
  value: T;
}
interface EntryMemory {
  /** Chave: conta e chave de acesso. */
  notes: Map<string, Stored<NfeNote>>;
  /** Chave: conta e CNPJ (14 dígitos). */
  suppliers: Map<string, Stored<{ ids: number[]; name: string }>>;
  /** Chave: conta e empreendimento. */
  companies: Map<string, Stored<number | null>>;
  /** Chave: conta, empreendimento e fornecedores; `scope` (conta e empreendimento) é o que a invalidação apaga. */
  orders: Map<string, Stored<PurchaseOrderSummary[]> & { scope: string }>;
  /** Chave: conta e pedido. O pedido não diz o empreendimento aqui, então a invalidação apaga os da conta. */
  items: Map<string, Stored<PurchaseOrderItem[]> & { account: SiengeAccount }>;
  /** Chave: conta, empreendimento e insumo. */
  units: Map<string, Stored<UnitOfMovement[]>>;
}
// shortcut: memória de um processo (o container de produção é um só), como as demais leituras do Sienge.
const MEMORY_KEY = Symbol.for('obra360.stockEntryMemory');
function memory(): EntryMemory {
  const holder = globalThis as { [MEMORY_KEY]?: EntryMemory };
  holder[MEMORY_KEY] ??= {
    notes: new Map(),
    suppliers: new Map(),
    companies: new Map(),
    orders: new Map(),
    items: new Map(),
    units: new Map(),
  };
  holder[MEMORY_KEY].units ??= new Map();
  return holder[MEMORY_KEY];
}

/** O valor guardado (uma cópia), ou `undefined` quando não há ou venceu. */
function recall<T>(map: Map<string, Stored<T>>, key: string): T | undefined {
  const hit = map.get(key);
  if (!hit) return undefined;
  if (hit.until <= Date.now()) {
    map.delete(key);
    return undefined;
  }
  return structuredClone(hit.value);
}
const stored = <T>(value: T, ms: number): Stored<T> => ({ until: Date.now() + ms, value: structuredClone(value) });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const positiveInt = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};
const text = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const validIds = (ids: readonly number[]) => [...new Set(ids.filter(id => Number.isInteger(id) && id > 0))];
function assertId(value: number, what: string) {
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${what} inválido.`);
}

/** Uma leitura com o contador do Estoque; a contagem vai ao painel de consumo mesmo quando a leitura falha. */
async function counted<T>(account: SiengeAccount, run: (contador: ContadorSienge) => Promise<T>): Promise<T> {
  const contador = novoContador('estoque', account);
  try {
    return await run(contador);
  } finally {
    await enviarConsumo(contador);
  }
}

async function getBody(contador: ContadorSienge, path: string, query?: Record<string, string | number>): Promise<unknown> {
  return (await siengeRequest(contador, path, { query })).body;
}

/** O total anunciado em `resultSetMetadata.count`, ou nulo quando o Sienge não informa. */
function countOf(body: unknown): number | null {
  const meta = isRecord(body) && isRecord(body.resultSetMetadata) ? body.resultSetMetadata : null;
  const count = meta?.count;
  if (typeof count === 'number') return Number.isFinite(count) ? count : null;
  return typeof count === 'string' && /^\d+$/.test(count) ? Number(count) : null;
}

/** Percorre as páginas de uma rota REST que pagina (`limit`/`offset` desde a primeira). */
async function collect(contador: ContadorSienge, path: string, query: Record<string, string | number> = {}): Promise<unknown[]> {
  const all: unknown[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await getBody(contador, path, { ...query, limit: PAGE, offset: page * PAGE });
    const results = resultsOf(body);
    all.push(...results);
    const count = countOf(body);
    if (results.length < PAGE || (count !== null && all.length >= count)) break;
  }
  return all;
}

/** Lista que não sabemos se pagina (itens da NF-e, entregas de um item): a primeira leitura vai sem
 * `limit`/`offset`, como a rota foi conferida; se o `resultSetMetadata` anunciar mais linhas do que vieram, as
 * seguintes pedem a partir do que já veio. Terminar abaixo do total anunciado é erro, não lista curta: uma nota
 * lida pela metade confrontaria e lançaria só parte dos itens. */
async function readList(contador: ContadorSienge, path: string): Promise<unknown[]> {
  const first = await getBody(contador, path);
  const all = [...resultsOf(first)];
  const count = countOf(first);
  if (count === null || all.length >= count) return all;
  for (let page = 1; page < MAX_PAGES && all.length < count; page++) {
    const results = resultsOf(await getBody(contador, path, { limit: PAGE, offset: all.length }));
    if (!results.length) break;
    all.push(...results);
  }
  if (all.length < count)
    throw new SiengeError('O Sienge devolveu a consulta pela metade. Tente de novo em instantes; nada foi lançado.', 502);
  return all;
}

/** Roda `run` sobre a lista com até `workers` ao mesmo tempo, na ordem da lista. Espera todos terminarem antes de
 * lançar o primeiro erro: assim nenhuma chamada fica contando depois de a contagem ter sido enviada. */
async function inPool<T, R>(list: readonly T[], workers: number, run: (value: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(list.length);
  const state: { next: number; failure?: { reason: unknown } } = { next: 0 };
  const worker = async () => {
    while (!state.failure && state.next < list.length) {
      const at = state.next++;
      try {
        out[at] = await run(list[at]);
      } catch (reason) {
        state.failure ??= { reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(workers, list.length) }, worker));
  if (state.failure) throw state.failure.reason;
  return out;
}

// ----- A nota (NF-e) -----

/** Parte da nota que pode faltar: 404 vira nulo (o Sienge ainda não tem aquela parte); o resto sobe. */
function optionalPart(result: PromiseSettledResult<unknown>): unknown {
  if (result.status === 'fulfilled') return result.value;
  if (result.reason instanceof SiengeError && result.reason.upstream === 404) return null;
  throw result.reason;
}

/** A NF-e como o Sienge a recebeu da SEFAZ. O cabeçalho vai primeiro e sozinho: o 403 (usuário de API sem a
 * leitura de NF-e liberada) e o 404 (a nota ainda não chegou ao Sienge) param ali, sem gastar as outras três
 * chamadas, e sobem como vieram para a rota escolher a frase. Emitente e totais com 404 seguem como nulos
 * (`normalizeNfeNote` usa o CNPJ da chave); itens com erro sobem, porque sem eles não há confronto. As três
 * partes saem juntas e a função espera as três antes de decidir, para nenhuma chamada contar depois de a
 * contagem ter sido enviada.
 *
 * Só a nota completa fica guardada (10 minutos): o conteúdo de uma NF-e autorizada não muda, mas o Sienge pode
 * ter só o resumo dela enquanto o XML completo não chega, e guardar a nota sem itens ou sem emitente faria a
 * pessoa esperar à toa depois que o Sienge completasse. Erro nunca fica guardado. */
export async function readNfeNote(key: NfeKey, account: SiengeAccount): Promise<NfeNote> {
  if (!/^\d{44}$/.test(key.key)) throw new Error('Chave de acesso inválida.');
  const memoKey = siengeScopedKey(account, key.key);
  const known = recall(memory().notes, memoKey);
  if (known) return known;
  const base = `/nfes/${key.key}`;
  const read = await counted(account, async contador => {
    const document = await getBody(contador, base);
    const [issuer, items, totals] = await Promise.allSettled([
      getBody(contador, `${base}/issuers-recipients`),
      readList(contador, `${base}/itens`),
      getBody(contador, `${base}/icms`),
    ]);
    if (items.status === 'rejected') throw items.reason;
    const parts = { document, issuer: optionalPart(issuer), totals: optionalPart(totals), items: items.value };
    return { note: normalizeNfeNote(key, parts), complete: parts.issuer !== null && parts.totals !== null };
  });
  if (read.complete && read.note.items.length) memory().notes.set(memoKey, stored(read.note, NOTE_MS));
  return read.note;
}

// ----- Fornecedor e empresa -----

/** Credor inativo só quando o Sienge diz que é; sem o campo, conta como ativo. */
const isActive = (value: unknown) => !(value === false || /^(n|nao|não|false|inativo|inactive|0)$/i.test(String(value ?? '').trim()));

/** Os credores do Sienge com o CNPJ do emitente. O filtro `cnpj` do Sienge foi conferido em 07/12/2026 (com ou
 * sem máscara), mas a lista é refiltrada aqui pelos dígitos: se um dia o filtro for ignorado, a nota não se liga
 * ao fornecedor errado. `ids` traz todos os que casam (o mesmo CNPJ pode ter mais de um cadastro), os ativos
 * primeiro; `name` é o do primeiro ativo, senão o do primeiro.
 *
 * Fica guardado 1 hora quando acha. Sem resultado não fica guardado: a frase da tela manda falar com o
 * Suprimentos, que cadastra o fornecedor, e a pessoa bipa de novo logo em seguida. */
export async function findSuppliersByCnpj(cnpj: string, account: SiengeAccount): Promise<{ ids: number[]; name: string }> {
  const digits = onlyDigits(cnpj);
  if (digits.length !== 14) return { ids: [], name: '' };
  const memoKey = siengeScopedKey(account, digits);
  const known = recall(memory().suppliers, memoKey);
  if (known) return known;
  const rows = await counted(account, async contador => resultsOf(await getBody(contador, '/creditors', { cnpj: digits, limit: PAGE })));
  const matches = rows.filter(isRecord).flatMap(row => {
    const id = positiveInt(row.id);
    if (!id || onlyDigits(row.cnpj) !== digits) return [];
    return [{ id, name: text(row.name) || text(row.tradeName), active: isActive(row.active) }];
  });
  const ordered = [...matches.filter(match => match.active), ...matches.filter(match => !match.active)];
  const value = { ids: [...new Set(ordered.map(match => match.id))], name: ordered[0]?.name ?? '' };
  if (value.ids.length) memory().suppliers.set(memoKey, stored(value, SUPPLIER_MS));
  return value;
}

/** A empresa (`companyId`) do empreendimento, que o cabeçalho da nota de compra exige. Conferido em 07/12/2026: o
 * empreendimento 34 da ATR tem `companyId: 7`. Nulo quando o Sienge não informa. Guardado 6 horas: a empresa de
 * um empreendimento praticamente não muda. */
export async function readBuildingCompanyId(buildingId: number, account: SiengeAccount): Promise<number | null> {
  assertId(buildingId, 'Empreendimento');
  const memoKey = siengeScopedKey(account, buildingId);
  const known = recall(memory().companies, memoKey);
  if (known !== undefined) return known;
  const companyId = await counted(account, async contador =>
    positiveInt(firstRecord(await getBody(contador, `/enterprises/${buildingId}`))?.companyId),
  );
  memory().companies.set(memoKey, stored(companyId, COMPANY_MS));
  return companyId;
}

// ----- Pedidos de compra -----

/** Os pedidos autorizados dos fornecedores na obra que ainda têm algo a entregar (regra 5), do mais novo para o
 * mais antigo. Uma leitura paginada por fornecedor (`buildingId`, `supplierId`, `authorized=true`); o resultado é
 * refiltrado aqui (`isOpenPurchaseOrder` e o mesmo empreendimento), porque o Sienge devolve também os
 * entregues e os cancelados. Guardado 2 minutos; `fresh` relê e regrava (antes de lançar, depois de lançar). */
export async function listOpenPurchaseOrders(
  buildingId: number,
  supplierIds: readonly number[],
  account: SiengeAccount,
  options: { fresh?: boolean } = {},
): Promise<PurchaseOrderSummary[]> {
  assertId(buildingId, 'Empreendimento');
  const suppliers = validIds(supplierIds).sort((a, b) => a - b);
  if (!suppliers.length) return [];
  const scope = siengeScopedKey(account, buildingId);
  const memoKey = `${scope}:${suppliers.join(',')}`;
  if (!options.fresh) {
    const known = recall(memory().orders, memoKey);
    if (known) return known;
  }
  const rows = await counted(account, async contador => {
    const all: unknown[] = [];
    for (const supplierId of suppliers)
      all.push(...(await collect(contador, '/purchase-orders', { buildingId, supplierId, authorized: 'true' })));
    return all;
  });
  const byId = new Map<number, PurchaseOrderSummary>();
  for (const order of normalizePurchaseOrders(rows))
    if (isOpenPurchaseOrder(order) && order.buildingId === buildingId && !byId.has(order.id)) byId.set(order.id, order);
  const value = [...byId.values()].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.id - a.id);
  memory().orders.set(memoKey, { ...stored(value, ORDERS_MS), scope });
  return value;
}

/** Os itens de um pedido com as entregas de cada um (o em aberto que a nota pode receber, regra 7). Os itens vêm
 * paginados; as entregas, uma leitura por item. Guardado 2 minutos; `fresh` relê e regrava. */
export async function readPurchaseOrderItems(
  purchaseOrderId: number,
  account: SiengeAccount,
  options: { fresh?: boolean } = {},
): Promise<PurchaseOrderItem[]> {
  assertId(purchaseOrderId, 'Pedido de compra');
  const memoKey = siengeScopedKey(account, purchaseOrderId);
  if (!options.fresh) {
    const known = recall(memory().items, memoKey);
    if (known) return known;
  }
  const value = await counted(account, async contador => {
    const bare = normalizePurchaseOrderItems(purchaseOrderId, await collect(contador, `/purchase-orders/${purchaseOrderId}/items`));
    return inPool(bare, SCHEDULE_WORKERS, async item =>
      withSchedules(
        item,
        normalizeDeliverySchedules(
          await readList(contador, `/purchase-orders/${purchaseOrderId}/items/${item.itemNumber}/delivery-schedules`),
        ),
      ),
    );
  });
  memory().items.set(memoKey, { ...stored(value, ORDERS_MS), account });
  return value;
}

// ----- Unidades de movimento dos insumos (09/12/2026) -----

/** As unidades de movimento de cada insumo na obra, com o fator de conversão
 * (`GET /building-cost-estimations/{obra}/resource-units-of-movement?resourceId=`), uma leitura por insumo (a obra
 * inteira passa de 5 mil linhas no Blentt). Guardadas 15 minutos por insumo. Insumo que o Sienge não devolve fica
 * com a lista vazia. Erro sobe: quem chama decide seguir sem o cadastro (`withUnits(itens, null)`). */
export async function readUnitsOfMovement(
  buildingId: number,
  resourceIds: readonly number[],
  account: SiengeAccount,
): Promise<Map<number, UnitOfMovement[]>> {
  assertId(buildingId, 'Empreendimento');
  const ids = validIds(resourceIds);
  const out = new Map<number, UnitOfMovement[]>();
  const missing: number[] = [];
  for (const id of ids) {
    const known = recall(memory().units, siengeScopedKey(account, `${buildingId}:${id}`));
    if (known) out.set(id, known);
    else missing.push(id);
  }
  if (!missing.length) return out;
  const read = await counted(account, contador =>
    inPool(missing, SCHEDULE_WORKERS, async resourceId => {
      const rows = await collect(contador, `/building-cost-estimations/${buildingId}/resource-units-of-movement`, { resourceId });
      return { resourceId, units: normalizeUnitsOfMovement(rows).get(resourceId) ?? [] };
    }),
  );
  for (const { resourceId, units } of read) {
    memory().units.set(siengeScopedKey(account, `${buildingId}:${resourceId}`), stored(units, UNITS_MS));
    out.set(
      resourceId,
      units.map(unit => ({ ...unit })),
    );
  }
  return out;
}

// ----- Notas de compra -----

/** As notas de compra já lançadas no Sienge com o número da NF-e, de cada cadastro do fornecedor. Sem memória: é a
 * conferência de nota repetida (regra 4), feita de novo logo antes de lançar. A comparação de série fica com
 * `sameInvoice`. */
export async function findPurchaseInvoices(
  supplierIds: readonly number[],
  number: number,
  account: SiengeAccount,
): Promise<SiengeInvoiceSummary[]> {
  const suppliers = validIds(supplierIds);
  if (!suppliers.length) return [];
  const found = await counted(account, async contador => {
    const all: SiengeInvoiceSummary[] = [];
    for (const supplierId of suppliers)
      all.push(
        ...normalizePurchaseInvoices(await getBody(contador, '/purchase-invoices', { supplierId, number: String(number), limit: PAGE })),
      );
    return all;
  });
  const bySequential = new Map<number, SiengeInvoiceSummary>();
  for (const invoice of found) if (!bySequential.has(invoice.sequentialNumber)) bySequential.set(invoice.sequentialNumber, invoice);
  return [...bySequential.values()];
}

/** Os itens da nota de compra criada (`GET /purchase-invoices/{n}/items`), com o movimento de estoque de cada um.
 * Sem memória: é lida logo depois do lançamento. Erro sobe como `SiengeError`; quem chama segue sem o aviso. */
export async function readInvoiceStockItems(sequential: number, account: SiengeAccount): Promise<InvoiceStockItem[]> {
  assertId(sequential, 'Número da nota de compra');
  return counted(account, async contador =>
    normalizeInvoiceStockItems({ results: await readList(contador, `/purchase-invoices/${sequential}/items`) }),
  );
}

/** A nota de compra pelo número interno (`GET /purchase-invoices/{n}`), sem memória. `found: false` só no 404 (a
 * nota foi excluída no Sienge); qualquer outro erro sobe como `SiengeError`, e "Excluir lançamento" não marca nada. */
export async function readPurchaseInvoice(
  sequential: number,
  account: SiengeAccount,
): Promise<{ found: false } | { found: true; number: string; supplierId: number | null }> {
  assertId(sequential, 'Número da nota de compra');
  return counted(account, async contador => {
    try {
      const body = firstRecord(await getBody(contador, `/purchase-invoices/${sequential}`));
      return { found: true as const, number: text(body?.number), supplierId: positiveInt(body?.supplierId) };
    } catch (cause) {
      if (cause instanceof SiengeError && cause.upstream === 404) return { found: false as const };
      throw cause;
    }
  });
}

/** Cria o cabeçalho da nota de compra (1ª gravação). O número interno (`sequential`) vem no corpo do 201 ou no
 * `Location`; nulo quando o Sienge não disse nenhum dos dois, e aí quem chama não tem como seguir para os itens.
 * Os `SiengeError` sobem como vieram (`WRITE_UNCERTAIN` em erro de rede ou 5xx). */
export async function postInvoiceHeader(body: InvoiceHeaderBody, account: SiengeAccount): Promise<{ sequential: number | null }> {
  return counted(account, async contador => {
    const response = await siengeRequest(contador, '/purchase-invoices', { method: 'POST', json: body });
    return { sequential: invoiceSequentialOf(response.body, response.location) };
  });
}

/** Lança os itens da nota a partir das entregas dos pedidos (2ª gravação): essa ligação baixa o pedido. A entrada
 * no estoque é decisão do Sienge por insumo (`readInvoiceStockItems` diz o que entrou; achado de 11/12/2026). Uma
 * tentativa só; os `SiengeError` sobem como vieram. */
export async function postInvoiceItems(
  sequential: number,
  body: { deliveriesOrder: InvoiceDelivery[] },
  account: SiengeAccount,
): Promise<void> {
  assertId(sequential, 'Número da nota de compra');
  await counted(account, contador =>
    siengeRequest(contador, `/purchase-invoices/${sequential}/items/purchase-orders/delivery-schedules`, { method: 'POST', json: body }),
  );
}

// ----- Memória -----

/** Descarta os pedidos guardados do empreendimento na conta e os itens de pedido da conta (a leitura dos itens não
 * sabe o empreendimento; são 2 minutos de memória, então apagar todos os da conta custa pouco). Chamada depois
 * de um lançamento, para a próxima conferência ver o saldo novo. */
export function invalidatePurchaseOrders(buildingId: number, account: SiengeAccount): void {
  const scope = siengeScopedKey(account, buildingId);
  const { orders, items } = memory();
  for (const [key, entry] of orders) if (entry.scope === scope) orders.delete(key);
  for (const [key, entry] of items) if (entry.account === account) items.delete(key);
}

/** Esvazia toda a memória da entrada de nota (testes). */
export function clearStockEntryMemory(): void {
  const store = memory();
  store.notes.clear();
  store.suppliers.clear();
  store.companies.clear();
  store.orders.clear();
  store.items.clear();
  store.units.clear();
}
