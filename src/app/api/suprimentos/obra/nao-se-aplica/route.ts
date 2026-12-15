import { NextResponse, type NextRequest } from 'next/server';
import {
  parseSupplyCommand,
  saveActivityExclusion,
  SupplyCommandError,
  SUPPLY_NO_PROFILE_MESSAGE,
  SUPPLY_WORK_DENIED_MESSAGE,
  SUPPLY_WORK_EDIT_DENIED_MESSAGE,
  supplyAccess,
} from '@/application/use-cases/supply-commands';
import { normalizeExclusionCommand } from '@/domain/supply';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';
import * as supplyRepository from '@/infrastructure/repositories/supabase/supply-repository';
import { SupplyConflictError, SupplyUnavailableError } from '@/infrastructure/repositories/supabase/supply-repository';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const ROUTE = 'POST /api/suprimentos/obra/nao-se-aplica';

/** "Não se aplica nesta obra" (cronograma de suprimentos, 15/12/2026, D6): `excluded: true` tira a atividade padrão
 * do aviso "Faltam atividades do macrofluxo padrão" da Linha de Balanço e da conta da obra; `false` devolve. Grava quem
 * tem a obra e o módulo Suprimentos ou edita a Linha de Balanço (Longo prazo), sem ser consulta; cada mudança vai para
 * o histórico da obra. */
export async function POST(request: NextRequest) {
  const gate = await requireModuleAccess('compras', 'longo-prazo');
  if (gate.error) return gate.error;
  const { access } = gate;
  const profile = access.profile;
  if (!profile) return responseError(SUPPLY_NO_PROFILE_MESSAGE, 403);
  if (!supplyAccess(access).canEditWork) return responseError(SUPPLY_WORK_EDIT_DENIED_MESSAGE, 403);
  const body: unknown = await request.json().catch(() => null);
  let workId = '';
  try {
    const command = parseSupplyCommand(normalizeExclusionCommand, body);
    workId = command.workId;
    if (!profile.workIds.includes(workId)) return responseError(SUPPLY_WORK_DENIED_MESSAGE, 403);
    const ctx = {
      ...commandContext(profile.id),
      onHistoryError: (cause: unknown) => logRouteError(`${ROUTE} (histórico)`, cause, { actorId: profile.id, workId }),
    };
    return NextResponse.json(await saveActivityExclusion(supplyRepository, command, ctx), { headers });
  } catch (error) {
    if (error instanceof SupplyCommandError) return responseError(error.message, error.status);
    if (error instanceof SupplyConflictError) return responseError(error.message, 409);
    if (error instanceof SupplyUnavailableError) return responseError(error.message, 503);
    logRouteError(ROUTE, error, { actorId: profile.id, workId });
    return responseError('Não foi possível gravar a marcação "não se aplica". Tente novamente.', 500);
  }
}
