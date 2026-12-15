import { NextResponse, type NextRequest } from 'next/server';
import {
  parseSupplyCommand,
  saveSupplyContract,
  SupplyCommandError,
  SUPPLY_EDIT_DENIED_MESSAGE,
  SUPPLY_NO_PROFILE_MESSAGE,
  SUPPLY_WORK_DENIED_MESSAGE,
  supplyAccess,
} from '@/application/use-cases/supply-commands';
import { normalizeContractCommand } from '@/domain/supply';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';
import * as supplyRepository from '@/infrastructure/repositories/supabase/supply-repository';
import { SupplyConflictError, SupplyUnavailableError } from '@/infrastructure/repositories/supabase/supply-repository';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const ROUTE = 'POST /api/suprimentos/contratacao';

/** Etapa, responsável e próxima ação de uma contratação (obra × insumo × frente, regra 11 do cronograma de
 * suprimentos, 15/12/2026). Grava quem tem o módulo Suprimentos sem ser consulta e tem a obra. Registro vazio (não
 * iniciada, sem responsável, sem ação e sem data) apaga o que estava gravado e responde `{ contract: null }`. Cada
 * mudança vai para o histórico da obra. Erros: 400 (campo), 403 (acesso), 409 (conflito), 503 (sem a 0078). */
export async function POST(request: NextRequest) {
  const gate = await requireModuleAccess('compras');
  if (gate.error) return gate.error;
  const { access } = gate;
  const profile = access.profile;
  if (!profile) return responseError(SUPPLY_NO_PROFILE_MESSAGE, 403);
  if (!supplyAccess(access).canEdit) return responseError(SUPPLY_EDIT_DENIED_MESSAGE, 403);
  const body: unknown = await request.json().catch(() => null);
  let workId = '';
  try {
    const command = parseSupplyCommand(normalizeContractCommand, body);
    workId = command.workId;
    if (!profile.workIds.includes(workId)) return responseError(SUPPLY_WORK_DENIED_MESSAGE, 403);
    const ctx = {
      ...commandContext(profile.id),
      onHistoryError: (cause: unknown) => logRouteError(`${ROUTE} (histórico)`, cause, { actorId: profile.id, workId }),
    };
    return NextResponse.json(await saveSupplyContract(supplyRepository, command, ctx), { headers });
  } catch (error) {
    if (error instanceof SupplyCommandError) return responseError(error.message, error.status);
    if (error instanceof SupplyConflictError) return responseError(error.message, 409);
    if (error instanceof SupplyUnavailableError) return responseError(error.message, 503);
    logRouteError(ROUTE, error, { actorId: profile.id, workId });
    return responseError('Não foi possível gravar a contratação. Tente novamente.', 500);
  }
}
