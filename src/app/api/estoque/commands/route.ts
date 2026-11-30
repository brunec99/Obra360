import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import {
  canManageStock,
  canWriteStock,
  parseStockCommand,
  planStockCommand,
  stockApplied,
  stockCommandNeeds,
  type StockMutation,
} from '@/application/use-cases/stock-commands';
import { STOCK_READ_ONLY_MESSAGE, STOCK_SCAN_ENABLED, STOCK_SCAN_OFF_MESSAGE, type StockCommand } from '@/domain/stock';
import {
  applyStockMutationToDb,
  loadStockLocals,
  loadStockLookup,
  loadStockRegistry,
  StockConflictError,
  StockUnavailableError,
} from '@/infrastructure/repositories/supabase/stock-repository';
import { loadRegisteredCompanies } from '@/infrastructure/repositories/supabase/headcount-repository';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Um comando da aba 2.5 por requisição. `?workId=` é a obra aberta na tela. Carrega o que é do Obra 360
 * no estoque da obra (cadastro citado e mínimos) e as linhas do cadastro que o comando cita
 * (`stockCommandNeeds`), aplica as regras (`planStockCommand`), grava e devolve só o que mudou
 * (`stockApplied`): a tela aplica a mesma mutação no que já tem, sem reler o Sienge. Quem é do papel
 * consulta não grava; o que é só de admin (alterar o cadastro, desligar código) quem recusa é o plano.
 *
 * Bipagem e ajuste de contagem (`register_batch`, `adjust_item`) estão DESLIGADOS enquanto a saída não
 * for gravada no Sienge (`STOCK_SCAN_ENABLED`, em `domain/stock.ts`): a posição vem só do Sienge, e uma
 * movimentação gravada aqui não apareceria em lugar nenhum. Seguem valendo: criar e editar insumo, ligar
 * e desligar código de barras e o mínimo por obra. */
export async function POST(request: NextRequest) {
  const gate = await requireModuleAccess('estoque');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!canWriteStock(profile)) return responseError(STOCK_READ_ONLY_MESSAGE, 403);

  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  let command: StockCommand;
  try {
    command = parseStockCommand(await request.json().catch(() => null));
  } catch (error) {
    return responseError(error instanceof Error ? error.message : 'Comando inválido.', 400);
  }
  if (!workId) return responseError('Obra não informada.', 400);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  if (!STOCK_SCAN_ENABLED && (command.type === 'register_batch' || command.type === 'adjust_item'))
    return responseError(STOCK_SCAN_OFF_MESSAGE, 409);

  try {
    // Empreiteiros e locais só interessam ao lote (quem retirou e onde aplicou).
    const batch = command.type === 'register_batch';
    const [registry, lookup, contractors, locals] = await Promise.all([
      loadStockRegistry(workId),
      loadStockLookup(stockCommandNeeds(command)),
      batch ? loadRegisteredCompanies(workId) : [],
      batch ? loadStockLocals(workId) : [],
    ]);
    let mutation: StockMutation;
    try {
      mutation = planStockCommand(
        // Sem movimentações próprias: os comandos que restam só olham o cadastro e os mínimos.
        { ...registry, movements: [] },
        lookup,
        command,
        { ...commandContext(profile.id), canManage: canManageStock(profile), contractors, localIds: locals.map(local => local.id) },
        workId,
      );
    } catch (error) {
      // O planejador é puro: tudo o que ele recusa é regra de negócio, com mensagem para o usuário.
      return responseError(error instanceof Error ? error.message : 'Comando inválido.', 400);
    }
    await applyStockMutationToDb(mutation);
    return NextResponse.json(stockApplied(mutation), { headers });
  } catch (error) {
    if (error instanceof StockUnavailableError) return responseError(error.message, 503);
    if (error instanceof StockConflictError) return responseError(error.message, 409);
    logRouteError('POST /api/estoque/commands', error, { actorId: profile.id, workId, type: command.type });
    return responseError('Não foi possível gravar a alteração. Tente novamente.', 502);
  }
}
