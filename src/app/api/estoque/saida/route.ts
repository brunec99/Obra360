import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { canWriteStock } from '@/application/use-cases/stock-commands';
import { STOCK_EXIT_OFF_MESSAGE, STOCK_EXIT_VIA_SIENGE, STOCK_READ_ONLY_MESSAGE, stockDay, stockSiengeMessage } from '@/domain/stock';
import {
  buildStockExitPayload,
  describeAppropriations,
  parseStockExitRequest,
  searchAppropriationOptions,
  STOCK_EXIT_NO_MOVEMENTS,
  STOCK_EXIT_NO_TYPES,
  STOCK_EXIT_UNCERTAIN,
  stockExitRefusalMessage,
  stockExitTypes,
  type StockAppropriationResponse,
  type StockExitBuilt,
  type StockExitDryRun,
  type StockExitError,
  type StockExitRequest,
  type StockExitResponse,
} from '@/domain/stock-exit';
import {
  siengeAccountConfigured,
  siengeNotConfiguredMessage,
  SiengeError,
  WRITE_UNCERTAIN,
} from '@/infrastructure/integrations/sienge/client';
import { DEFAULT_SIENGE_ACCOUNT, SIENGE_ACCOUNT_LABEL, type SiengeAccount } from '@/domain/sienge-account';
import {
  peekStockAppropriationOptions,
  postStockExit,
  readStockAppropriations,
  stockAppropriationOptions,
} from '@/infrastructure/integrations/sienge/stock-exit';
import { stockInventoryReader } from '@/infrastructure/integrations/sienge/stock-inventory';
import { stockExitLinesOf, stockSiengeFailure } from '@/infrastructure/integrations/sienge/stock-read';
import { loadSiengeLink } from '@/infrastructure/repositories/supabase/daily-report-repository';
import { loadRegisteredCompanies } from '@/infrastructure/repositories/supabase/headcount-repository';
import {
  claimStockExit,
  finishStockExit,
  loadStockItemAccounts,
  loadStockLocals,
  loadStockLookup,
  StockConflictError,
  StockExitUnavailableError,
  StockUnavailableError,
} from '@/infrastructure/repositories/supabase/stock-repository';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
// A primeira busca de apropriação de uma obra lê o orçamento inteiro no Sienge (dezenas de páginas).
export const maxDuration = 300;
const headers = { 'Cache-Control': 'no-store' };
const fail = (error: string, status: number, extra: Partial<StockExitError> = {}) =>
  NextResponse.json({ error, ...extra } satisfies StockExitError, { status, headers });
const NOT_LINKED = 'Esta obra ainda não está ligada a um empreendimento do Sienge. Faça a ligação em Configurações da obra.';
/** Insumo do cadastro ligado ao Sienge de outra conta (05/12/2026): o id dele é de outra base, e lançá-lo no
 * Sienge desta obra daria saída num insumo qualquer de mesmo número. */
const foreignItemMessage = (name: string, owner: SiengeAccount, account: SiengeAccount) =>
  `${name} é um insumo do Sienge da ${SIENGE_ACCOUNT_LABEL[owner]}, e esta obra lê o Sienge da ${SIENGE_ACCOUNT_LABEL[account]}: a saída não pode ser lançada com ele. Recarregue a página e bipe o insumo da posição desta obra.`;

/** Quem pode: o módulo `estoque` e a obra liberados, e papel diferente de consulta (`canWriteStock`). */
async function gate(request: NextRequest) {
  const access = await requireModuleAccess('estoque');
  if (access.error) return { error: access.error };
  const profile = access.access.profile;
  if (!profile) return { error: fail('Perfil não provisionado. Contate o gestor.', 403) };
  if (!canWriteStock(profile)) return { error: fail(STOCK_READ_ONLY_MESSAGE, 403) };
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return { error: fail('Obra não informada.', 400) };
  if (!profile.workIds.includes(workId)) return { error: fail('Você não tem acesso a esta obra.', 403) };
  return { profile, workId };
}

/** Apoio à apropriação da saída bipada. Só leitura.
 * - `?workId=&itemId=`: onde o saldo do insumo está apropriado no Sienge (a sugestão da tela). Uma chamada
 *   ao Sienge por insumo, guardada 15 minutos; a descrição do item só vem se o orçamento já estiver na
 *   memória (a sugestão nunca dispara a leitura do orçamento). Falha vira `error`, com a lista vazia: a
 *   pessoa escolhe pela busca;
 * - `?workId=&q=`: busca nos itens do orçamento por código ou descrição (até 40). A lista de itens vale 6
 *   horas na memória; a primeira busca de uma obra lê o orçamento pelo mesmo cache da visão Custos.
 * A resposta não traz valor em reais. Tudo vai ao Sienge da conta da obra (05/12/2026: o Tauá, ao da
 * Dreamis); insumo do cadastro ligado a outra conta não tem apropriação a sugerir. */
export async function GET(request: NextRequest) {
  const gated = await gate(request);
  if ('error' in gated) return gated.error;
  const { profile, workId } = gated;
  const itemId = request.nextUrl.searchParams.get('itemId');
  const q = request.nextUrl.searchParams.get('q') ?? '';
  try {
    const { account, buildingId } = await loadSiengeLink(workId);
    if (buildingId === null) return fail(NOT_LINKED, 409);
    if (!siengeAccountConfigured(account)) return fail(siengeNotConfiguredMessage(account), 503);
    if (itemId) {
      const [lookup, accounts] = await Promise.all([
        loadStockLookup({ itemIds: [itemId], nameKeys: [], codes: [] }),
        loadStockItemAccounts([itemId]),
      ]);
      const item = lookup.items.find(entry => entry.id === itemId);
      if (!item || item.siengeResourceId === null || (accounts.get(item.id) ?? DEFAULT_SIENGE_ACCOUNT) !== account)
        return NextResponse.json({ options: [] } satisfies StockAppropriationResponse, { headers });
      try {
        const found = await readStockAppropriations(buildingId, item.siengeResourceId, account);
        const options = describeAppropriations(found, peekStockAppropriationOptions(buildingId, account));
        return NextResponse.json({ options } satisfies StockAppropriationResponse, { headers });
      } catch (cause) {
        if (!(cause instanceof SiengeError)) throw cause;
        // 404: o insumo não tem apropriação no estoque (ou a obra apropria no nível da obra).
        const error = cause.upstream === 404 ? undefined : cause.message;
        return NextResponse.json({ options: [], ...(error ? { error } : {}) } satisfies StockAppropriationResponse, { headers });
      }
    }
    try {
      const found = searchAppropriationOptions(await stockAppropriationOptions(buildingId, account), q.slice(0, 120));
      return NextResponse.json(found satisfies StockAppropriationResponse, { headers });
    } catch (cause) {
      if (cause instanceof SiengeError) return fail(`Não deu para ler o orçamento no Sienge: ${cause.message}`, cause.status);
      throw cause;
    }
  } catch (error) {
    if (error instanceof StockUnavailableError) return fail(error.message, 503);
    logRouteError('GET /api/estoque/saida', error, { actorId: profile.id, workId });
    return fail('Não foi possível consultar a apropriação. Tente novamente.', 502);
  }
}

/** Registra a saída bipada NO SIENGE (`POST /stock-movements`), um movimento por lote, só a pedido de quem
 * clicou em "Registrar saída no Sienge". O lançamento não pode ser desfeito pelo Obra 360.
 *
 * O cuidado todo é não lançar o mesmo lote duas vezes:
 * 1. o corpo sai de `buildStockExitPayload`, com a posição e os tipos de saída da leitura guardada do
 *    Sienge (nenhuma releitura só por causa do registro); recusa das regras → 400;
 * 2. com `?conferir=1` para aqui: devolve o corpo que seria enviado, sem gravar nem chamar o Sienge;
 * 3. reserva o lote em `stock_exits` pela chave `batchId` ANTES do POST. Lote já lançado → 200 com
 *    `duplicate: true`, sem novo POST; lote em envio ou sem confirmação → 409 "conferir no Sienge";
 * 4. POST ao Sienge, UMA tentativa. Aceito → `sent`. Sem resposta ou erro interno → `uncertain` (502, com
 *    `uncertain: true`), e o lote não é reenviado. Recusa (4xx) → `refused`, com o texto do Sienge: nada foi
 *    lançado e o mesmo lote pode ser corrigido e reenviado;
 * 5. depois de aceito, a posição guardada do centro de custo é descartada (`invalidatePosition`): a tela
 *    mostra a última leitura, com a hora dela, enquanto a nova chega por trás, e o próximo registro espera a
 *    nova. Os movimentos seguem na janela de 60 minutos deles. Depois de incerto, a posição e os movimentos
 *    guardados são esquecidos de vez (`forget`): quem for conferir pela aba só vê leitura feita depois do
 *    envio.
 *
 * A saída vai ao Sienge da conta da obra (05/12/2026: o Tauá lança no Sienge da Dreamis), com a posição lida
 * dessa conta. Insumo do cadastro ligado a outra conta é recusado antes de tudo (400). */
export async function POST(request: NextRequest) {
  const gated = await gate(request);
  if ('error' in gated) return gated.error;
  const { profile, workId } = gated;
  if (!STOCK_EXIT_VIA_SIENGE) return fail(STOCK_EXIT_OFF_MESSAGE, 409);
  let exit: StockExitRequest;
  try {
    exit = parseStockExitRequest(await request.json().catch(() => null));
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Pedido inválido.', 400);
  }
  const dryRun = request.nextUrl.searchParams.get('conferir') === '1';
  const context = { actorId: profile.id, workId, batchId: exit.batchId };
  const now = () => new Date().toISOString();

  let built: StockExitBuilt;
  let costCenterId: number;
  let account: SiengeAccount;
  try {
    const linked = await loadSiengeLink(workId);
    if (linked.buildingId === null) return fail(NOT_LINKED, 409);
    costCenterId = linked.buildingId;
    account = linked.account;
    if (!siengeAccountConfigured(account)) return fail(siengeNotConfiguredMessage(account), 503);
    let read;
    try {
      read = await stockInventoryReader().read(costCenterId, { movements: true, account });
    } catch (cause) {
      if (!(cause instanceof SiengeError)) throw cause;
      return fail(`Não deu para conferir o estoque no Sienge antes de registrar: ${stockSiengeMessage(stockSiengeFailure(cause))}`, 502);
    }
    if (!read.movements) return fail(`${STOCK_EXIT_NO_MOVEMENTS} ${read.movementsError?.message ?? ''}`.trim(), 409);
    const { types, defaultTypeId } = stockExitTypes(read.movements);
    if (defaultTypeId === null) return fail(STOCK_EXIT_NO_TYPES, 409);

    const itemIds = [...new Set(exit.lines.map(line => line.itemId))];
    const [lookup, contractors, locals, accounts] = await Promise.all([
      loadStockLookup({ itemIds, nameKeys: [], codes: [] }),
      loadRegisteredCompanies(workId),
      loadStockLocals(workId),
      loadStockItemAccounts(itemIds),
    ]);
    const ownerOf = (itemId: string) => accounts.get(itemId) ?? DEFAULT_SIENGE_ACCOUNT;
    const foreign = lookup.items.find(item => item.siengeResourceId !== null && ownerOf(item.id) !== account);
    if (foreign) return fail(foreignItemMessage(foreign.name, ownerOf(foreign.id), account), 400);
    const itemIdOf = new Map(
      lookup.items.flatMap(item => (item.siengeResourceId === null ? [] : [[item.siengeResourceId, item.id] as const])),
    );
    try {
      built = buildStockExitPayload(exit, {
        costCenterId,
        movementDate: stockDay(now()),
        types,
        items: lookup.items,
        lines: stockExitLinesOf(read.resources, itemIdOf),
        actorName: profile.name,
        contractors,
        locals,
      });
    } catch (error) {
      // O construtor é puro: tudo o que ele recusa é regra, com mensagem para o usuário.
      return fail(error instanceof Error ? error.message : 'Pedido inválido.', 400);
    }
    if (dryRun)
      return NextResponse.json({ dryRun: true, body: built.body, warnings: built.warnings } satisfies StockExitDryRun, { headers });

    const at = now();
    const claim = await claimStockExit({
      batchId: exit.batchId,
      workId,
      costCenterId,
      movementTypeId: built.type.id,
      movementTypeLabel: built.type.label,
      documentId: built.type.documentId,
      movementDate: built.body.movementDate,
      status: 'sending',
      contractor: built.contractor,
      localId: built.localId,
      note: built.note,
      payload: built.body,
      lines: built.lines,
      siengeStatus: null,
      error: '',
      createdBy: profile.id,
      createdAt: at,
      updatedAt: at,
    });
    if (claim.outcome === 'existing') {
      if (claim.record.workId !== workId) return fail('Este lote pertence a outra obra. Recarregue a página.', 409);
      if (claim.record.status === 'sent')
        return NextResponse.json({ status: 'sent', duplicate: true } satisfies StockExitResponse, { headers });
      return fail(STOCK_EXIT_UNCERTAIN, 409, { uncertain: true });
    }
  } catch (error) {
    if (error instanceof StockExitUnavailableError || error instanceof StockUnavailableError) return fail(error.message, 503);
    if (error instanceof StockConflictError) return fail(error.message, 409);
    logRouteError('POST /api/estoque/saida', error, context);
    return fail('Não foi possível preparar a saída. Nada foi lançado no Sienge. Tente novamente.', 502);
  }

  // Daqui em diante o lote está reservado: toda saída deste trecho grava como o envio terminou.
  const finish = (status: 'sent' | 'uncertain' | 'refused', siengeStatus: number | null, error: string) =>
    finishStockExit(exit.batchId, { status, siengeStatus, error, now: now() }).catch(cause =>
      // O registro fica em `sending`: um reenvio do lote recebe "conferir no Sienge", nunca um novo POST.
      logRouteError('POST /api/estoque/saida: gravar o resultado', cause, { ...context, status }),
    );
  try {
    await postStockExit(built.body, account);
  } catch (cause) {
    const refused = cause instanceof SiengeError && cause.message !== WRITE_UNCERTAIN;
    if (refused) {
      await finish('refused', cause.upstream, cause.message);
      return fail(stockExitRefusalMessage(cause.message), cause.status);
    }
    if (!(cause instanceof SiengeError)) logRouteError('POST /api/estoque/saida: envio', cause, context);
    // Sem confirmação: nenhuma leitura de antes do envio volta a ser mostrada, nem como "última leitura".
    stockInventoryReader().forget(costCenterId, account);
    await finish('uncertain', cause instanceof SiengeError ? cause.upstream : null, cause instanceof Error ? cause.message : '');
    return fail(STOCK_EXIT_UNCERTAIN, 502, { uncertain: true });
  }
  // Aceito: só a posição é relida; os movimentos (dezenas de páginas pagas) seguem na janela deles.
  stockInventoryReader().invalidatePosition(costCenterId, account);
  await finish('sent', 201, '');
  return NextResponse.json({ status: 'sent', duplicate: false } satisfies StockExitResponse, { headers });
}
