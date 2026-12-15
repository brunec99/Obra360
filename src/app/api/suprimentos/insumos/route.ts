import { NextResponse, type NextRequest } from 'next/server';
import {
  parseCatalogEntry,
  saveSupplyItem,
  SupplyCommandError,
  SUPPLY_EDIT_DENIED_MESSAGE,
  SUPPLY_NO_PROFILE_MESSAGE,
  supplyAccess,
} from '@/application/use-cases/supply-commands';
import { normalizeSupplyItemInput } from '@/domain/supply';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';
import * as supplyRepository from '@/infrastructure/repositories/supabase/supply-repository';
import { SupplyConflictError, SupplyUnavailableError } from '@/infrastructure/repositories/supabase/supply-repository';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const ROUTE = 'POST /api/suprimentos/insumos';

/** Cria (sem `id`) ou altera um insumo do cadastro único (regra 5 do cronograma de suprimentos, 15/12/2026): nome,
 * tipo, dias de cada etapa do fluxo interno, dias do fornecedor, "confirmado", fonte, ativo e, opcional, a ordem
 * (`orderIndex`; o novo entra no fim, maior + 10). Insumo não se exclui: desativa. Grava quem tem o módulo
 * Suprimentos sem ser consulta; cada mudança vai para o histórico do catálogo. Nome repetido: 409. */
export async function POST(request: NextRequest) {
  const gate = await requireModuleAccess('compras');
  if (gate.error) return gate.error;
  const { access } = gate;
  const profile = access.profile;
  if (!profile) return responseError(SUPPLY_NO_PROFILE_MESSAGE, 403);
  if (!supplyAccess(access).canEdit) return responseError(SUPPLY_EDIT_DENIED_MESSAGE, 403);
  const body: unknown = await request.json().catch(() => null);
  try {
    const entry = parseCatalogEntry(normalizeSupplyItemInput, body);
    const ctx = {
      ...commandContext(profile.id),
      onHistoryError: (cause: unknown) => logRouteError(`${ROUTE} (histórico)`, cause, { actorId: profile.id, id: entry.id }),
    };
    return NextResponse.json(await saveSupplyItem(supplyRepository, entry, ctx), { headers });
  } catch (error) {
    if (error instanceof SupplyCommandError) return responseError(error.message, error.status);
    if (error instanceof SupplyConflictError) return responseError(error.message, 409);
    if (error instanceof SupplyUnavailableError) return responseError(error.message, 503);
    logRouteError(ROUTE, error, { actorId: profile.id });
    return responseError('Não foi possível gravar o insumo. Tente novamente.', 500);
  }
}
