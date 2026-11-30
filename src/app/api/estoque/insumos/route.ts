import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { cleanStockCode, type StockCatalogResponse } from '@/domain/stock';
import { findStockByCode, searchStockCatalog, StockUnavailableError } from '@/infrastructure/repositories/supabase/stock-repository';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Consulta ao cadastro de insumos da empresa, para a bipagem. `?code=` devolve o insumo dono do código
 * lido (um ou nenhum), com o código limpo como o leitor entrega (`cleanStockCode`); `?q=` busca por nome
 * ou código do Sienge, só ativos, até 30. O cadastro é da empresa, mas a consulta pede a obra aberta
 * (`?workId=`) como as outras rotas do módulo: só lê quem tem o módulo e alguma obra liberados. */
export async function GET(request: NextRequest) {
  const gate = await requireModuleAccess('estoque');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  const params = request.nextUrl.searchParams;
  const workId = params.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  const code = params.get('code');
  try {
    const body: StockCatalogResponse =
      code !== null ? await findStockByCode(cleanStockCode(code)) : await searchStockCatalog(params.get('q') ?? '');
    return NextResponse.json(body, { headers });
  } catch (error) {
    if (error instanceof StockUnavailableError) return responseError(error.message, 503);
    logRouteError('GET /api/estoque/insumos', error, { actorId: profile.id, workId, by: code !== null ? 'code' : 'q' });
    return responseError('Não foi possível consultar o cadastro de insumos.', 502);
  }
}
