import { NextResponse, type NextRequest } from 'next/server';
import { SUPPLY_NO_PROFILE_MESSAGE, SUPPLY_WORK_DENIED_MESSAGE, supplyAccess } from '@/application/use-cases/supply-commands';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { logRouteError } from '@/infrastructure/log';
import { readSupplyWork } from '@/infrastructure/repositories/supabase/supply-portfolio';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const ROUTE = 'GET /api/suprimentos/obra';
/** Texto que `readSupplyWork` lança para obra inativa ou inexistente: vira 404 sem linha de erro no log. */
const WORK_NOT_FOUND = 'Obra não encontrada ou inativa.';

/** GET /api/suprimentos/obra?workId= (cronograma de suprimentos, 15/12/2026): o de-para dos serviços, o aviso
 * "Faltam atividades do macrofluxo padrão" e as contratações de UMA obra, para a Linha de Balanço (aviso e painel do
 * bloco), a aba 0 e Configurações › Macrofluxo padrão. Lê quem tem a obra e o módulo Suprimentos ou o Longo prazo.
 * `canEdit` (cadastros e contratações) = Suprimentos sem ser consulta; `canEditWork` (de-para, "não se aplica",
 * exceções) = `canEdit` ou Longo prazo sem ser consulta. Sem a 0078 responde `available: false` (200). */
export async function GET(request: NextRequest) {
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  const gate = await requireModuleAccess('compras', 'longo-prazo');
  if (gate.error) return gate.error;
  const { access } = gate;
  const profile = access.profile;
  if (!profile) return responseError(SUPPLY_NO_PROFILE_MESSAGE, 403);
  if (!profile.workIds.includes(workId)) return responseError(SUPPLY_WORK_DENIED_MESSAGE, 403);
  try {
    const { canEdit, canEditWork } = supplyAccess(access);
    const body = await readSupplyWork({ workId, actorId: profile.id, canEdit, canEditWork, label: ROUTE });
    return NextResponse.json(body, { headers });
  } catch (error) {
    if (error instanceof Error && error.message === WORK_NOT_FOUND) return responseError(WORK_NOT_FOUND, 404);
    logRouteError(ROUTE, error, { actorId: profile.id, workId });
    return responseError('Não foi possível carregar o cronograma de suprimentos da obra. Tente de novo em instantes.', 500);
  }
}
