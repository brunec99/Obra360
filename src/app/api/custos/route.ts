import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import {
  CostControlUnavailableError,
  loadCostControl,
  type CostControlResponse,
} from '@/infrastructure/repositories/supabase/cost-control-repository';
import { LobUnavailableError } from '@/infrastructure/repositories/supabase/lob-repository';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** A aba 2.1, Controle de custos (19/12/2026), de uma obra (`?workId=`). Não chama o Sienge: monta a tela na hora com a
 * Linha de Balanço atual e a ÚLTIMA leitura gravada (`cost_snapshots`, migração 0081), mais o histórico das fotos para a
 * tendência semana a semana. Ler o Sienge de novo é o `POST /api/custos/atualizar`.
 *
 * Valores em reais da obra inteira: lê quem tem o módulo "custos" liberado e a obra (como o Estoque). Sem a migração
 * 0081 responde 200 com `available: false` e o motivo: só a aba 2.1 fica fora. */
export async function GET(request: NextRequest) {
  const gate = await requireModuleAccess('custos');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  try {
    const view = await loadCostControl(workId);
    const body: CostControlResponse = { available: true, canRefresh: profile.role !== 'viewer', ...view };
    return NextResponse.json(body, { headers });
  } catch (error) {
    if (error instanceof CostControlUnavailableError || error instanceof LobUnavailableError)
      return NextResponse.json({ available: false, error: error.message } satisfies CostControlResponse, { headers });
    logRouteError('GET /api/custos', error, { actorId: profile.id, workId });
    return responseError('Não foi possível carregar o controle de custos da obra.', 502);
  }
}
