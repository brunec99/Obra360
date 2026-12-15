import { NextResponse, type NextRequest } from 'next/server';
import {
  parseSupplyCommand,
  saveRecipe,
  SupplyCommandError,
  SUPPLY_EDIT_DENIED_MESSAGE,
  SUPPLY_NO_PROFILE_MESSAGE,
  supplyAccess,
} from '@/application/use-cases/supply-commands';
import { normalizeRecipeCommand } from '@/domain/supply';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';
import * as supplyRepository from '@/infrastructure/repositories/supabase/supply-repository';
import { SupplyConflictError, SupplyUnavailableError } from '@/infrastructure/repositories/supabase/supply-repository';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const ROUTE = 'POST /api/suprimentos/receita';

/** Os insumos de UMA atividade padrão, para todas as obras (regra 7 do cronograma de suprimentos, 15/12/2026): a
 * lista inteira substitui a de antes (vazia tira todos). Insumo inativo só continua se já estava na atividade. Grava
 * quem tem o módulo Suprimentos sem ser consulta; responde a lista gravada e deixa no histórico do catálogo o que
 * entrou e o que saiu. */
export async function POST(request: NextRequest) {
  const gate = await requireModuleAccess('compras');
  if (gate.error) return gate.error;
  const { access } = gate;
  const profile = access.profile;
  if (!profile) return responseError(SUPPLY_NO_PROFILE_MESSAGE, 403);
  if (!supplyAccess(access).canEdit) return responseError(SUPPLY_EDIT_DENIED_MESSAGE, 403);
  const body: unknown = await request.json().catch(() => null);
  let activityId = '';
  try {
    const command = parseSupplyCommand(normalizeRecipeCommand, body);
    activityId = command.activityId;
    const ctx = {
      ...commandContext(profile.id),
      onHistoryError: (cause: unknown) => logRouteError(`${ROUTE} (histórico)`, cause, { actorId: profile.id, activityId }),
    };
    return NextResponse.json(await saveRecipe(supplyRepository, command, ctx), { headers });
  } catch (error) {
    if (error instanceof SupplyCommandError) return responseError(error.message, error.status);
    if (error instanceof SupplyConflictError) return responseError(error.message, 409);
    if (error instanceof SupplyUnavailableError) return responseError(error.message, 503);
    logRouteError(ROUTE, error, { actorId: profile.id, activityId });
    return responseError('Não foi possível gravar os insumos da atividade. Tente novamente.', 500);
  }
}
