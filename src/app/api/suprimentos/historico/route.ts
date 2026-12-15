import { NextResponse, type NextRequest } from 'next/server';
import {
  parseHistoryLimit,
  readSupplyHistory,
  SUPPLY_NO_PROFILE_MESSAGE,
  SUPPLY_WORK_DENIED_MESSAGE,
} from '@/application/use-cases/supply-commands';
import { SUPPLY_CATALOG_ENTITY_ID } from '@/domain/supply';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { logRouteError } from '@/infrastructure/log';
import { listSupplyHistory } from '@/infrastructure/repositories/supabase/supply-history-repository';
import { loadPeopleNames } from '@/infrastructure/repositories/supabase/supply-repository';
import type { SupplyHistoryEvent } from '@/modules/suprimentos/api';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const ROUTE = 'GET /api/suprimentos/historico';

/** GET /api/suprimentos/historico?workId=&limit= (cronograma de suprimentos, 15/12/2026, regras 5 e 11): os últimos
 * eventos (50 por padrão, até 200), do mais novo ao mais antigo, com o nome de quem gravou e o resumo pronto. Com
 * `workId`: o de-para, as exceções, o "não se aplica", o lead time da obra e as contratações daquela obra (quem tem a
 * obra e o módulo Suprimentos ou o Longo prazo). Sem `workId`: insumos, atividades padrão e insumos por atividade
 * (módulo Suprimentos). Lê `history_events`, que não depende da 0078. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const workId = params.get('workId') ?? '';
  const limit = parseHistoryLimit(params.get('limit'));
  const gate = workId ? await requireModuleAccess('compras', 'longo-prazo') : await requireModuleAccess('compras');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  if (!profile) return responseError(SUPPLY_NO_PROFILE_MESSAGE, 403);
  if (workId && !profile.workIds.includes(workId)) return responseError(SUPPLY_WORK_DENIED_MESSAGE, 403);
  try {
    const body: { events: SupplyHistoryEvent[] } = await readSupplyHistory(
      { listSupplyHistory, loadPeopleNames },
      workId || SUPPLY_CATALOG_ENTITY_ID,
      limit,
    );
    return NextResponse.json(body, { headers });
  } catch (error) {
    logRouteError(ROUTE, error, { actorId: profile.id, workId });
    return responseError('Não foi possível consultar o histórico. Tente de novo em instantes.', 500);
  }
}
