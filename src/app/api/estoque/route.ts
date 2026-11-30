import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { canManageStock, canWriteStock } from '@/application/use-cases/stock-commands';
import type { StockResponse } from '@/domain/stock';
import { loadStock, loadStockLocals, StockUnavailableError } from '@/infrastructure/repositories/supabase/stock-repository';
import { loadRegisteredCompanies } from '@/infrastructure/repositories/supabase/headcount-repository';
import { loadSiengeBuildingId } from '@/infrastructure/repositories/supabase/daily-report-repository';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** O estoque de uma obra, inteiro (movimentações, mínimos e os insumos que ela cita): a tela calcula saldo,
 * custo médio e análises no navegador. Lê quem tem o módulo e a obra liberados. `canEdit` e `canManage`
 * dizem o que quem pediu pode fazer (a tela só esconde botões, quem barra é o POST). Junto vão as listas
 * dos campos da saída: empreiteiros do cadastro da obra e Locais da obra. Sem a migração 0061 responde
 * "indisponível": só a aba 2.5 fica fora. */
export async function GET(request: NextRequest) {
  const gate = await requireModuleAccess('estoque');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  try {
    const [data, contractors, locals, buildingId] = await Promise.all([
      loadStock(workId),
      loadRegisteredCompanies(workId),
      loadStockLocals(workId),
      // A ligação com o Sienge só liga o botão de importar: uma falha aqui não derruba a aba.
      loadSiengeBuildingId(workId).catch(() => null),
    ]);
    const body: StockResponse = {
      available: true,
      canEdit: canWriteStock(profile),
      canManage: canManageStock(profile),
      contractors,
      locals,
      siengeLinked: buildingId !== null,
      ...data,
    };
    return NextResponse.json(body, { headers });
  } catch (error) {
    if (error instanceof StockUnavailableError) return NextResponse.json({ available: false } satisfies StockResponse, { headers });
    logRouteError('GET /api/estoque', error, { actorId: profile.id, workId });
    return responseError('Não foi possível carregar o estoque da obra.', 502);
  }
}
