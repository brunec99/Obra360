import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { canWriteStock } from '@/application/use-cases/stock-commands';
import { roundQuantity, STOCK_READ_ONLY_MESSAGE, stockDay } from '@/domain/stock';
import {
  buildInvoiceDeliveries,
  buildInvoiceHeader,
  canExcludeStockEntry,
  confrontEntry,
  entryLinesOf,
  invoiceStillInSienge,
  isOpenPurchaseOrder,
  nfeNoteRefusal,
  pairEntryItems,
  withUnits,
  parseNfeKey,
  parseStockEntryRequest,
  repeatedInObra360,
  repeatedInSienge,
  sameInvoice,
  STOCK_ENTRY_MESSAGES,
  STOCK_ENTRY_OFF_MESSAGE,
  STOCK_ENTRY_VIA_SIENGE,
  unmovedResourcesOf,
  type Confront,
  type NfeKey,
  type NfeNote,
  type PurchaseOrderItem,
  type UnitOfMovement,
  type PurchaseOrderSummary,
  type StockEntryCheck,
  type StockEntryError,
  type StockEntryExcludeResponse,
  type StockEntryLaunchResponse,
  type StockEntryListResponse,
  type StockEntryNoticeResponse,
  type StockEntryRecord,
  type StockEntryRequest,
  type StockEntryStockLine,
} from '@/domain/stock-entry';
import type { SiengeAccount } from '@/domain/sienge-account';
import {
  siengeAccountConfigured,
  siengeNotConfiguredMessage,
  SiengeError,
  WRITE_UNCERTAIN,
} from '@/infrastructure/integrations/sienge/client';
import {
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
} from '@/infrastructure/integrations/sienge/stock-entry';
import { stockInventoryReader, type SiengeInventoryResource } from '@/infrastructure/integrations/sienge/stock-inventory';
import { loadSiengeLink } from '@/infrastructure/repositories/supabase/daily-report-repository';
import { loadStockWorks } from '@/infrastructure/repositories/supabase/stock-repository';
import {
  claimStockEntry,
  excludeStockEntry,
  findActiveStockEntry,
  finishStockEntry,
  getStockEntry,
  listStockEntries,
  markStockEntryNotified,
  saveDivergentStockEntry,
  StockEntryUnavailableError,
} from '@/infrastructure/repositories/supabase/stock-entry-repository';
import { notifyStockEntryDivergence } from '@/infrastructure/email/stock-entry-divergence';
import { publicOrigin } from '@/infrastructure/public-origin';
import { logRouteError } from '@/infrastructure/log';

/** Entrada de nota no estoque (aba 2.5), modelo aprovado em 07/12/2026. As regras são de `@/domain/stock-entry`;
 * aqui fica o fluxo, na ordem em que a tela o percorre.
 *
 * - `GET ?workId=`: as entradas da obra (visão "Entradas"). Aberta a quem tem o módulo e a obra, inclusive o
 *   papel consulta.
 * - `POST ?workId=` com `{ action, key, purchaseOrderIds?, pairs?, entryId? }`, só para quem movimenta o
 *   estoque (módulo, obra e papel diferente de consulta, como a saída bipada):
 *   - `conferir`: lê a nota no Sienge pela chave, para nas nota repetida, sem fornecedor ou sem pedido, e
 *     devolve os pedidos, os pares e o confronto. Não grava nada;
 *   - `avisar`: refaz o confronto e, não batendo, grava a divergência e manda o e-mail ao Suprimentos e ao
 *     engenheiro da obra. Nada vai ao Sienge;
 *   - `lancar`: refaz tudo com os pedidos relidos do Sienge (nunca da memória) e, batendo, lança a nota de compra.
 *
 * O cuidado do `lancar` é não lançar a mesma nota duas vezes nem deixar uma tentativa sem registro:
 * 1. o mesmo `entryId` devolve o que já aconteceu com ele, sem chamar o Sienge;
 * 2. nota já lançada ou em lançamento pelo Obra 360, ou já existente no Sienge (mesmo fornecedor, número e
 *    série), para antes de tudo;
 * 3. a entrada é reservada em `stock_entries` (`sending`) ANTES da primeira gravação; o índice único parcial
 *    da chave impede duas reservas da mesma nota;
 * 4. cabeçalho (`POST /purchase-invoices`) e itens (`POST .../delivery-schedules`), uma tentativa cada. Recusa
 *    do cabeçalho: `refused`, nada foi criado. Sem confirmação: `failed`, conferir no Sienge. Itens recusados
 *    depois do cabeçalho aceito: `failed` com o número da nota criada, para excluí-la no Sienge (a API não
 *    exclui nota). O Obra 360 não tenta de novo sozinho em nenhum caso;
 * 5. lançada: a posição do estoque e os pedidos guardados são descartados e a posição é relida, para a tela
 *    mostrar o saldo de antes e o de agora. Desde 11/12/2026 a rota lê também os itens da nota criada
 *    (`readInvoiceStockItems`): o insumo que o Sienge lançou sem movimento de estoque vai para `stock_unmoved` e
 *    a tela avisa (a nota e a baixa do pedido valem; só a posição não muda). Falhando essa leitura, segue sem o aviso.
 *
 * - `excluir` (11/12/2026), com `{ entryId, reason }`: a API do Sienge não exclui nota de compra. Quem tem a
 *   liberação de movimentar o estoque confirma, depois de a nota ser excluída no Sienge; a rota relê a nota de
 *   compra pelo número interno e só marca a entrada `excluded` se ela sumiu (404, ou outra nota naquele número). A
 *   chave da NF-e fica livre para nova entrada. Nada vai ao Sienge. */

export const runtime = 'nodejs';
// Um pedido com muitos itens são dezenas de leituras no Sienge (uma por entrega), a 185 por minuto.
export const maxDuration = 300;
const headers = { 'Cache-Control': 'no-store' };
const fail = (error: string, status: number, extra: Omit<StockEntryError, 'error'> = {}) =>
  NextResponse.json({ error, ...extra } satisfies StockEntryError, { status, headers });

/** Parada do fluxo com a resposta pronta para a tela. */
class EntryStop extends Error {
  constructor(public response: NextResponse) {
    super('parada');
  }
}
const stop = (error: string, status: number, extra: Omit<StockEntryError, 'error'> = {}): never => {
  throw new EntryStop(fail(error, status, extra));
};

async function gate(request: NextRequest, write: boolean) {
  const access = await requireModuleAccess('estoque');
  if (access.error) return { error: access.error };
  const profile = access.access.profile;
  if (!profile) return { error: fail('Perfil não provisionado. Contate o gestor.', 403) };
  if (write && !canWriteStock(profile)) return { error: fail(STOCK_READ_ONLY_MESSAGE, 403) };
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return { error: fail('Obra não informada.', 400) };
  if (!profile.workIds.includes(workId)) return { error: fail('Você não tem acesso a esta obra.', 403) };
  return { profile, workId };
}

/** As entradas da obra, da mais nova para a mais antiga. Sem a migração 0069, `available: false`. */
export async function GET(request: NextRequest) {
  const gated = await gate(request, false);
  if ('error' in gated) return gated.error;
  const { profile, workId } = gated;
  try {
    const entries = await listStockEntries(workId);
    return NextResponse.json({ available: true, entries } satisfies StockEntryListResponse, { headers });
  } catch (error) {
    if (error instanceof StockEntryUnavailableError)
      return NextResponse.json({ available: false, entries: [] } satisfies StockEntryListResponse, { headers });
    logRouteError('GET /api/estoque/entrada', error, { actorId: profile.id, workId });
    return fail('Não foi possível carregar as entradas. Tente novamente.', 502);
  }
}

/** O que o confronto precisa, lido do Sienge, mais a conta e o empreendimento da obra. */
interface EntryContext {
  account: SiengeAccount;
  buildingId: number;
  key: NfeKey;
  note: NfeNote;
  supplierIds: number[];
  supplierName: string;
  orders: PurchaseOrderSummary[];
  selected: number[];
  orderItems: PurchaseOrderItem[];
  confront: Confront;
  check: StockEntryCheck;
}

/** Leitura falha do Sienge numa das paradas: 403 e 404 têm frase própria; o resto vai com o texto do Sienge. */
function siengeStop(cause: unknown, what: string): never {
  if (cause instanceof SiengeError)
    return stop(`Não deu para ${what} no Sienge: ${cause.message}`, cause.status === 503 ? 503 : 502, { reason: 'sienge' });
  throw cause;
}

/** Regras 2 a 8, na ordem: chave, ligação da obra, nota no Sienge, nota repetida, fornecedor, pedidos, pares e
 * confronto. `fresh` relê os pedidos no Sienge (o lançamento nunca confia na memória de 2 minutos). */
async function buildContext(workId: string, request: StockEntryRequest, fresh: boolean): Promise<EntryContext> {
  const parsed = parseNfeKey(request.key);
  if (!parsed.ok) return stop(parsed.error, 400, { reason: 'chave' });
  const key = parsed.key;

  const link = await loadSiengeLink(workId);
  if (link.buildingId === null) return stop(STOCK_ENTRY_MESSAGES.notLinked, 409);
  const { account, buildingId } = link;
  if (!siengeAccountConfigured(account)) return stop(siengeNotConfiguredMessage(account), 503, { reason: 'preparo' });

  let note: NfeNote;
  try {
    note = await readNfeNote(key, account);
  } catch (cause) {
    if (cause instanceof SiengeError && cause.upstream === 403)
      return stop(STOCK_ENTRY_MESSAGES.nfeDenied, 403, { reason: 'sem-liberacao' });
    if (cause instanceof SiengeError && cause.upstream === 404) return stop(STOCK_ENTRY_MESSAGES.notArrived, 404, { reason: 'nao-chegou' });
    return siengeStop(cause, 'ler a nota');
  }
  const refusal = nfeNoteRefusal(note);
  if (refusal) return stop(refusal, 422, { reason: 'nota' });

  // Regra 4, no Obra 360: lançada ou em lançamento. Sem a migração, a conferência segue e só o salvar trava.
  let entriesReady = true;
  try {
    const active = await findActiveStockEntry(key.key);
    if (active?.status === 'launched') return stop(repeatedInObra360(active), 409, { reason: 'repetida' });
    if (active) return stop(STOCK_ENTRY_MESSAGES.sending, 409, { reason: 'lancamento-incerto' });
  } catch (cause) {
    if (!(cause instanceof StockEntryUnavailableError)) throw cause;
    entriesReady = false;
  }

  // Regra 5: o fornecedor pelo CNPJ da nota.
  let supplier: { ids: number[]; name: string };
  try {
    supplier = await findSuppliersByCnpj(note.supplierCnpj, account);
  } catch (cause) {
    return siengeStop(cause, 'procurar o fornecedor');
  }
  if (!supplier.ids.length) return stop(STOCK_ENTRY_MESSAGES.noSupplier(note.supplierCnpj), 404, { reason: 'sem-fornecedor' });
  const supplierName = note.supplierName || supplier.name;

  // Regra 4, no Sienge: nota de compra do mesmo fornecedor com o mesmo número e série.
  try {
    const invoices = await findPurchaseInvoices(supplier.ids, note.number, account);
    const repeated = invoices.find(invoice =>
      sameInvoice(invoice, { number: note.number, series: note.series, supplierIds: supplier.ids }),
    );
    if (repeated) return stop(repeatedInSienge(repeated), 409, { reason: 'repetida' });
  } catch (cause) {
    return siengeStop(cause, 'conferir se a nota já foi lançada');
  }

  let orders: PurchaseOrderSummary[];
  try {
    orders = (await listOpenPurchaseOrders(buildingId, supplier.ids, account, { fresh })).filter(isOpenPurchaseOrder);
  } catch (cause) {
    return siengeStop(cause, 'ler os pedidos de compra');
  }
  if (!orders.length) return stop(STOCK_ENTRY_MESSAGES.noOrder(supplierName || 'este fornecedor'), 404, { reason: 'sem-pedido' });

  // Pedidos marcados: os da tela (só os em aberto deste fornecedor nesta obra); na primeira leitura, os que a
  // nota cita; sem citação, o único em aberto.
  const openIds = new Set(orders.map(order => order.id));
  const cited = new Set(
    note.items.flatMap(item => (item.purchaseOrderId !== null && openIds.has(item.purchaseOrderId) ? [item.purchaseOrderId] : [])),
  );
  const selected = request.purchaseOrderIds
    ? request.purchaseOrderIds.filter(id => openIds.has(id))
    : cited.size
      ? [...cited]
      : orders.length === 1
        ? [orders[0].id]
        : [];

  const bareItems: PurchaseOrderItem[] = [];
  try {
    for (const id of selected) bareItems.push(...(await readPurchaseOrderItems(id, account, { fresh })));
  } catch (cause) {
    return siengeStop(cause, 'ler os itens do pedido');
  }
  // Unidades de movimento dos insumos (modelo de 09/12/2026). Sem elas a conferência segue como antes: a linha só
  // bate com a mesma unidade na nota e no pedido, e a mensagem diz que o cadastro não foi lido.
  let units: Map<number, UnitOfMovement[]> | null = null;
  if (bareItems.length) {
    try {
      units = await readUnitsOfMovement(buildingId, [...new Set(bareItems.map(item => item.resourceId))], account);
    } catch (cause) {
      if (!(cause instanceof SiengeError)) throw cause;
      console.error('[estoque/entrada] unidades de movimento não lidas', cause.message);
    }
  }
  const orderItems = withUnits(bareItems, units);

  const pairs = pairEntryItems(note.items, orderItems, request.pairs ?? []);
  const confront = confrontEntry(note.items, orderItems, pairs, selected.length);
  const supplierIdsInUse = new Set(orders.filter(order => selected.includes(order.id)).map(order => order.supplierId));
  const launchBlocked = !STOCK_ENTRY_VIA_SIENGE
    ? STOCK_ENTRY_OFF_MESSAGE
    : !entriesReady
      ? STOCK_ENTRY_MESSAGES.migration
      : supplierIdsInUse.size > 1
        ? 'Os pedidos marcados são de cadastros diferentes do mesmo fornecedor no Sienge. Marque pedidos de um cadastro só ou fale com o Suprimentos.'
        : undefined;
  const check: StockEntryCheck = {
    key: key.key,
    note,
    supplier: { ids: supplier.ids, name: supplierName, cnpj: note.supplierCnpj },
    orders: orders.map(order => ({
      id: order.id,
      date: order.date,
      status: order.status,
      totalAmount: order.totalAmount,
      buyer: order.buyer,
      cited: cited.has(order.id),
      selected: selected.includes(order.id),
    })),
    orderItems,
    pairs,
    confront,
    canLaunch: confront.ok && !launchBlocked,
    ...(launchBlocked ? { launchBlocked } : {}),
  };
  return { account, buildingId, key, note, supplierIds: supplier.ids, supplierName, orders, selected, orderItems, confront, check };
}

/** O registro da entrada (divergente ou a reserva do lançamento). */
function entryRecord(
  context: EntryContext,
  input: { id: string; workId: string; status: StockEntryRecord['status']; actorId: string; actorName: string; now: string },
  extra: Partial<StockEntryRecord> = {},
): StockEntryRecord {
  const { note, confront } = context;
  const supplierId = context.orders.find(order => context.selected.includes(order.id))?.supplierId ?? context.supplierIds[0] ?? null;
  return {
    id: input.id,
    workId: input.workId,
    account: context.account,
    costCenterId: context.buildingId,
    companyId: null,
    nfeKey: note.key,
    nfeNumber: note.number,
    nfeSeries: note.series,
    issueDate: note.issueDate,
    supplierId,
    supplierCnpj: note.supplierCnpj,
    supplierName: context.supplierName,
    purchaseOrderIds: context.selected,
    total: Math.round(note.items.reduce((sum, item) => sum + item.total - item.discount, 0) * 100) / 100,
    status: input.status,
    lines: entryLinesOf(confront),
    failing: confront.failing,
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
    createdBy: input.actorId,
    createdByName: input.actorName,
    createdAt: input.now,
    updatedAt: input.now,
    ...extra,
  };
}

/** O que a tela D mostra: cada insumo lançado, com o saldo de antes e o de agora (nulos quando a posição não
 * pôde ser lida). */
function stockLines(
  confront: Confront,
  before: SiengeInventoryResource[] | null,
  after: SiengeInventoryResource[] | null,
  unmoved: readonly number[] | null,
): StockEntryStockLine[] {
  const byResource = new Map<number, StockEntryStockLine>();
  for (const line of confront.lines) {
    const order = line.orderItem;
    if (!order) continue;
    const current = byResource.get(order.resourceId) ?? {
      resourceId: order.resourceId,
      description: order.description,
      unit: order.unit,
      entered: 0,
      unitNet: order.netPrice,
      before: before ? (before.find(resource => resource.resourceId === order.resourceId)?.quantity ?? 0) : null,
      after: after ? (after.find(resource => resource.resourceId === order.resourceId)?.quantity ?? 0) : null,
      moved: unmoved ? !unmoved.includes(order.resourceId) : null,
    };
    current.entered = roundQuantity(current.entered + (line.conversion?.quantity ?? line.item.quantity));
    byResource.set(order.resourceId, current);
  }
  return [...byResource.values()];
}

/** A resposta de um `lancar` repetido com o mesmo `entryId`: o que ficou gravado, sem chamar o Sienge. */
function storedLaunch(record: StockEntryRecord): NextResponse {
  if (record.status === 'launched')
    return NextResponse.json(
      {
        status: 'launched',
        entryId: record.id,
        invoiceSequential: record.invoiceSequential,
        launchedAt: record.updatedAt,
        total: record.total,
        purchaseOrderIds: record.purchaseOrderIds,
        stock: [],
        duplicate: true,
      } satisfies StockEntryLaunchResponse,
      { headers },
    );
  if (record.status === 'failed')
    return NextResponse.json(
      {
        status: 'failed',
        entryId: record.id,
        invoiceSequential: record.invoiceSequential,
        message: record.error || STOCK_ENTRY_MESSAGES.uncertain,
      } satisfies StockEntryLaunchResponse,
      { headers },
    );
  if (record.status === 'refused')
    return NextResponse.json({ status: 'refused', entryId: record.id, message: record.error } satisfies StockEntryLaunchResponse, {
      headers,
    });
  if (record.status === 'sending') return fail(STOCK_ENTRY_MESSAGES.sending, 409, { reason: 'lancamento-incerto' });
  if (record.status === 'excluded') return fail(STOCK_ENTRY_MESSAGES.excluded, 409);
  return fail('Esta tentativa foi registrada como divergência. Bipe a nota de novo.', 409);
}

export async function POST(request: NextRequest) {
  const gated = await gate(request, true);
  if ('error' in gated) return gated.error;
  const { profile, workId } = gated;
  let entry: StockEntryRequest;
  try {
    entry = parseStockEntryRequest(await request.json().catch(() => null));
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Pedido inválido.', 400);
  }
  const context = { actorId: profile.id, workId, action: entry.action };
  const now = () => new Date().toISOString();
  try {
    if (entry.action === 'conferir') {
      const built = await buildContext(workId, entry, false);
      return NextResponse.json(built.check satisfies StockEntryCheck, { headers });
    }

    if (entry.action === 'avisar') {
      const built = await buildContext(workId, entry, false);
      if (built.confront.ok)
        return fail('O confronto bateu: não há divergência para avisar. Salve a entrada.', 409, { check: built.check });
      if (built.confront.needsOrder) return fail('Marque o pedido de compra antes de avisar o Suprimentos.', 409, { check: built.check });
      const at = now();
      const saved = await saveDivergentStockEntry(
        entryRecord(built, { id: entry.entryId!, workId, status: 'divergent', actorId: profile.id, actorName: profile.name, now: at }),
      );
      if (saved.record.workId !== workId) return fail('Esta tentativa pertence a outra obra. Recarregue a página.', 409);
      const [work] = await loadStockWorks([workId]).catch(() => []);
      // A fila do Takt Hub não duplica: a chave do e-mail é a entrada e a pessoa.
      const sent = await notifyStockEntryDivergence({
        record: saved.record,
        workName: work?.name ?? '',
        origin: publicOrigin(request.headers, request.nextUrl.origin, process.env.PUBLIC_SITE_URL),
        route: 'POST /api/estoque/entrada (avisar)',
      });
      if (sent.notified > 0 && !saved.record.notifiedAt)
        await markStockEntryNotified(saved.record.id, now()).catch(cause =>
          logRouteError('POST /api/estoque/entrada: marcar o aviso', cause, { ...context, entryId: saved.record.id }),
        );
      return NextResponse.json({ entryId: saved.record.id, ...sent } satisfies StockEntryNoticeResponse, { headers });
    }

    if (entry.action === 'excluir') {
      const record = await getStockEntry(entry.entryId!);
      if (!record || record.workId !== workId) return fail('Entrada não encontrada nesta obra. Recarregue a página.', 404);
      if (record.status === 'excluded') return NextResponse.json({ entry: record } satisfies StockEntryExcludeResponse, { headers });
      if (!canExcludeStockEntry(record) || (record.status !== 'launched' && record.status !== 'failed'))
        return fail(STOCK_ENTRY_MESSAGES.excludeNotAllowed, 409);
      const sequential = record.invoiceSequential!;
      if (!siengeAccountConfigured(record.account)) return fail(siengeNotConfiguredMessage(record.account), 503, { reason: 'preparo' });
      let still: boolean;
      try {
        still = invoiceStillInSienge(await readPurchaseInvoice(sequential, record.account), record);
      } catch (cause) {
        return siengeStop(cause, 'conferir se a nota de compra foi excluída');
      }
      if (still) return fail(STOCK_ENTRY_MESSAGES.stillInSienge(sequential), 409);
      const excluded = await excludeStockEntry(record.id, {
        from: record.status,
        at: now(),
        by: profile.id,
        byName: profile.name,
        reason: entry.reason!,
      });
      if (!excluded) return fail('A entrada mudou enquanto a exclusão era conferida. Recarregue a página e confira de novo.', 409);
      // A nota saiu do Sienge: a posição e os pedidos guardados (o saldo do pedido voltou) são descartados.
      stockInventoryReader().invalidate(record.costCenterId, record.account);
      invalidatePurchaseOrders(record.costCenterId, record.account);
      return NextResponse.json({ entry: excluded } satisfies StockEntryExcludeResponse, { headers });
    }

    // lancar
    if (!STOCK_ENTRY_VIA_SIENGE) return fail(STOCK_ENTRY_OFF_MESSAGE, 409);
    const entryId = entry.entryId!;
    const previous = await getStockEntry(entryId);
    if (previous) {
      if (previous.workId !== workId) return fail('Esta tentativa pertence a outra obra. Recarregue a página.', 409);
      return storedLaunch(previous);
    }
    const built = await buildContext(workId, entry, true);
    if (built.check.launchBlocked) return fail(built.check.launchBlocked, 409, { check: built.check });
    if (!built.confront.ok)
      return fail('O confronto não bateu com os pedidos relidos do Sienge agora. Confira as linhas marcadas.', 409, { check: built.check });

    let companyId: number | null;
    try {
      companyId = await readBuildingCompanyId(built.buildingId, built.account);
    } catch (cause) {
      return siengeStop(cause, 'ler a empresa do empreendimento');
    }
    if (!companyId)
      return fail('O Sienge não informou a empresa do empreendimento desta obra. Nada foi lançado. Fale com o Suprimentos.', 502, {
        reason: 'sienge',
      });

    const supplierId = built.orders.find(order => built.selected.includes(order.id))!.supplierId;
    const at = now();
    const header = buildInvoiceHeader({
      note: built.note,
      supplierId,
      companyId,
      movementDate: stockDay(at),
      actorName: profile.name,
      purchaseOrderIds: built.selected,
    });
    const deliveries = buildInvoiceDeliveries(built.confront);

    // A posição de antes, da memória do leitor (sem leitura extra se a aba já leu nos últimos 15 minutos).
    const reader = stockInventoryReader();
    const before = await reader
      .read(built.buildingId, { movements: false, account: built.account })
      .then(read => read.resources)
      .catch(() => null);

    const claim = await claimStockEntry(
      entryRecord(
        built,
        { id: entryId, workId, status: 'sending', actorId: profile.id, actorName: profile.name, now: at },
        {
          companyId,
          supplierId,
          payload: { header, deliveries },
        },
      ),
    );
    if (claim.outcome === 'existing') {
      if (claim.record.workId !== workId) return fail('Esta tentativa pertence a outra obra. Recarregue a página.', 409);
      return storedLaunch(claim.record);
    }
    if (claim.outcome === 'blocked') {
      if (claim.record?.status === 'launched') return fail(repeatedInObra360(claim.record), 409, { reason: 'repetida' });
      return fail(STOCK_ENTRY_MESSAGES.sending, 409, { reason: 'lancamento-incerto' });
    }

    // Daqui em diante a entrada está reservada: toda saída deste trecho grava como o lançamento terminou.
    const finish = (
      status: 'launched' | 'failed' | 'refused',
      patch: { invoiceSequential?: number | null; stockUnmoved?: number[] | null; siengeStatus: number | null; error: string },
    ) =>
      finishStockEntry(entryId, { status, ...patch, now: now() }).catch(cause =>
        // A entrada fica em `sending`: por 15 minutos a nota não pode ser bipada de novo, e depois a conferência do
        // Sienge decide (a nota criada aparece lá como repetida).
        logRouteError('POST /api/estoque/entrada: gravar o resultado', cause, { ...context, entryId, status }),
      );

    let sequential: number | null;
    try {
      sequential = (await postInvoiceHeader(header, built.account)).sequential;
    } catch (cause) {
      if (cause instanceof SiengeError && cause.message !== WRITE_UNCERTAIN) {
        const message = cause.upstream === 403 ? STOCK_ENTRY_MESSAGES.writeDenied : STOCK_ENTRY_MESSAGES.refused(cause.message);
        await finish('refused', { siengeStatus: cause.upstream, error: message });
        return NextResponse.json({ status: 'refused', entryId, message } satisfies StockEntryLaunchResponse, { headers });
      }
      if (!(cause instanceof SiengeError)) logRouteError('POST /api/estoque/entrada: cabeçalho', cause, { ...context, entryId });
      await finish('failed', { siengeStatus: cause instanceof SiengeError ? cause.upstream : null, error: STOCK_ENTRY_MESSAGES.uncertain });
      return NextResponse.json(
        { status: 'failed', entryId, invoiceSequential: null, message: STOCK_ENTRY_MESSAGES.uncertain } satisfies StockEntryLaunchResponse,
        { headers },
      );
    }
    if (sequential === null) {
      const message =
        'O Sienge aceitou a nota de compra, mas não devolveu o número dela, e os itens não foram incluídos. Peça ao Suprimentos para conferir e excluir a nota no Sienge antes de bipar de novo.';
      await finish('failed', { siengeStatus: 201, error: message });
      return NextResponse.json({ status: 'failed', entryId, invoiceSequential: null, message } satisfies StockEntryLaunchResponse, {
        headers,
      });
    }

    try {
      await postInvoiceItems(sequential, deliveries, built.account);
    } catch (cause) {
      const uncertain = !(cause instanceof SiengeError) || cause.message === WRITE_UNCERTAIN;
      if (!(cause instanceof SiengeError)) logRouteError('POST /api/estoque/entrada: itens', cause, { ...context, entryId, sequential });
      const message = uncertain
        ? `O Sienge criou a nota de compra ${sequential} e não confirmou a inclusão dos itens. Confira a nota no Sienge: se os itens não estiverem lá, peça ao Suprimentos para excluí-la antes de bipar de novo. O Obra 360 não tenta de novo sozinho.`
        : STOCK_ENTRY_MESSAGES.itemsFailed(sequential, cause.message);
      reader.invalidate(built.buildingId, built.account);
      invalidatePurchaseOrders(built.buildingId, built.account);
      await finish('failed', {
        invoiceSequential: sequential,
        siengeStatus: cause instanceof SiengeError ? cause.upstream : null,
        error: message,
      });
      return NextResponse.json({ status: 'failed', entryId, invoiceSequential: sequential, message } satisfies StockEntryLaunchResponse, {
        headers,
      });
    }

    // Que insumo o Sienge deixou fora do estoque (11/12/2026). Falhando a leitura, a entrada fica "não conferida"
    // (nula) e a tela segue sem o aviso: a nota já está lançada.
    let unmoved: number[] | null = null;
    try {
      unmoved = unmovedResourcesOf(await readInvoiceStockItems(sequential, built.account));
    } catch (cause) {
      if (!(cause instanceof SiengeError))
        logRouteError('POST /api/estoque/entrada: itens da nota', cause, { ...context, entryId, sequential });
    }
    await finish('launched', { invoiceSequential: sequential, stockUnmoved: unmoved, siengeStatus: 201, error: '' });
    reader.invalidate(built.buildingId, built.account);
    invalidatePurchaseOrders(built.buildingId, built.account);
    let after: SiengeInventoryResource[] | null = null;
    let stockError: string | undefined;
    try {
      after = (await reader.read(built.buildingId, { movements: false, account: built.account })).resources;
    } catch (cause) {
      stockError = `A nota entrou, mas a posição do estoque não pôde ser relida agora${cause instanceof SiengeError ? `: ${cause.message}` : '.'} Atualize a Posição em alguns minutos.`;
    }
    return NextResponse.json(
      {
        status: 'launched',
        entryId,
        invoiceSequential: sequential,
        launchedAt: now(),
        total: built.check.confront.totals.nfe,
        purchaseOrderIds: built.selected,
        stock: stockLines(built.confront, before, after, unmoved),
        ...(stockError ? { stockError } : {}),
      } satisfies StockEntryLaunchResponse,
      { headers },
    );
  } catch (error) {
    if (error instanceof EntryStop) return error.response;
    // Tudo o que chega aqui aconteceu ANTES da primeira gravação no Sienge (depois da reserva, cada passo trata o
    // próprio erro): o motivo `preparo` diz à tela que nada foi gravado e que dá para tentar de novo.
    if (error instanceof StockEntryUnavailableError) return fail(error.message, 503, { reason: 'preparo' });
    logRouteError('POST /api/estoque/entrada', error, context);
    return fail(
      entry.action === 'lancar'
        ? 'Não foi possível preparar o lançamento. Nada foi gravado. Tente novamente.'
        : 'Não foi possível conferir a nota agora. Tente novamente.',
      502,
      { reason: 'preparo' },
    );
  }
}
