import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { canManageStock } from '@/application/use-cases/stock-commands';
import { STOCK_ADMIN_ONLY_MESSAGE } from '@/domain/stock';
import type { StockSiengeImport } from '@/modules/estoque/api';
import {
  loadStockCatalog,
  saveSiengeStockImport,
  StockConflictError,
  StockUnavailableError,
} from '@/infrastructure/repositories/supabase/stock-repository';
import { loadSiengeBuildingId } from '@/infrastructure/repositories/supabase/daily-report-repository';
import { SIENGE_NOT_CONFIGURED, SiengeError, siengeConfigFromEnv } from '@/infrastructure/integrations/sienge/client';
import { planSiengeStockImport, StockResourceCache } from '@/infrastructure/integrations/sienge/stock-resources';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
// O orçamento de uma obra tem milhares de insumos: dezenas de páginas no Sienge, uma de cada vez.
export const maxDuration = 300;
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** A última leitura de cada empreendimento vale por 60 minutos na memória do servidor: são cerca de 26
 * chamadas pagas por leitura e a cota da empresa no Sienge está apertada. */
const cache = new StockResourceCache();

/** "Importar do Sienge" do cadastro de insumos (só admin): lê os insumos do orçamento do empreendimento
 * ligado à obra (`?workId=`), fica com os materiais e grava no cadastro da empresa pela chave do código do
 * Sienge (novo entra, existente tem nome e unidade atualizados). Não mexe em saldo nem em movimentação.
 * Dentro dos 60 minutos o Sienge não é lido de novo: a resposta traz `nextReadAt` e o cadastro é conferido
 * com a última leitura (o que conserta uma gravação que tenha falhado no meio). */
export async function POST(request: NextRequest) {
  const gate = await requireModuleAccess('estoque');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!canManageStock(profile)) return responseError(STOCK_ADMIN_ONLY_MESSAGE, 403);
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  if (!siengeConfigFromEnv()) return responseError(SIENGE_NOT_CONFIGURED, 503);

  let buildingId: number | null = null;
  try {
    buildingId = await loadSiengeBuildingId(workId);
    if (!buildingId)
      return responseError(
        'Esta obra ainda não está ligada a um empreendimento do Sienge. Faça a ligação em Configurações da obra e importe de novo.',
        400,
      );
    // O cadastro é lido antes do Sienge: sem a migração 0061 a importação para sem gastar a cota.
    await loadStockCatalog();
    const read = await cache.get(buildingId);
    // Lido de novo depois do Sienge (a leitura leva minutos): o plano parte do cadastro como está agora.
    const plan = planSiengeStockImport(read.resources, await loadStockCatalog(), commandContext(profile.id));
    await saveSiengeStockImport(plan);
    const body: StockSiengeImport = {
      imported: plan.imported,
      updated: plan.updated,
      total: plan.total,
      ...(read.fresh ? {} : { nextReadAt: read.nextReadAt }),
    };
    return NextResponse.json(body, { headers });
  } catch (error) {
    if (error instanceof SiengeError) return responseError(error.message, error.status);
    if (error instanceof StockUnavailableError) return responseError(error.message, 503);
    if (error instanceof StockConflictError)
      return responseError('O cadastro de insumos mudou durante a importação. Clique em importar de novo.', 409);
    logRouteError('POST /api/estoque/sienge', error, { actorId: profile.id, workId, buildingId });
    return responseError('Não foi possível importar os insumos do Sienge. Tente de novo em instantes.', 502);
  }
}
