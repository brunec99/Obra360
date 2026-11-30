import { NextResponse } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import type { StockPortfolioResponse } from '@/domain/stock';
import { loadStock, loadStockWorks, StockUnavailableError } from '@/infrastructure/repositories/supabase/stock-repository';
import { mapLimited } from '@/infrastructure/repositories/supabase/portfolio-sources';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
/** Obras lidas ao mesmo tempo: cada uma são três ou quatro consultas. */
const WORK_CONCURRENCY = 4;

/** O estoque de cada obra liberada à pessoa, para o quadro do Dashboard geral (a matriz insumo × obra sai
 * de `stockMatrix`, no navegador). As obras são as do perfil (o admin tem todas), só as ativas, em ordem
 * de código. Sem a migração 0061 responde "indisponível". */
export async function GET() {
  const gate = await requireModuleAccess('estoque');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  try {
    const works = await loadStockWorks(profile.workIds);
    // `mapLimited` pede leituras que não lançam: a falha volta como valor e é relançada aqui.
    const reads = await mapLimited(works, WORK_CONCURRENCY, work =>
      loadStock(work.workId).then(
        data => ({ data }),
        (cause: unknown) => ({ cause }),
      ),
    );
    const body: StockPortfolioResponse = {
      available: true,
      works: works.map((work, index) => {
        const read = reads[index];
        if ('cause' in read) throw read.cause;
        return { ...work, data: read.data };
      }),
    };
    return NextResponse.json(body, { headers });
  } catch (error) {
    if (error instanceof StockUnavailableError)
      return NextResponse.json({ available: false } satisfies StockPortfolioResponse, { headers });
    logRouteError('GET /api/estoque/geral', error, { actorId: profile.id });
    return responseError('Não foi possível carregar o estoque das obras.', 502);
  }
}
