import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { canManageStock, canWriteStock } from '@/application/use-cases/stock-commands';
import type { StockResponse } from '@/domain/stock';
import { loadStockLocals, stockExitsReady, StockUnavailableError } from '@/infrastructure/repositories/supabase/stock-repository';
import { STOCK_EXIT_MIGRATION } from '@/domain/stock-exit';
import { loadRegisteredCompanies } from '@/infrastructure/repositories/supabase/headcount-repository';
import { readStock } from '@/infrastructure/integrations/sienge/stock-read';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
// A primeira leitura dos movimentos de uma obra no Sienge pode ser dezenas de páginas, uma de cada vez.
export const maxDuration = 300;
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** O estoque de uma obra. A POSIÇÃO VEM SEMPRE DO SIENGE (`readStock`): saldo e custo médio do centro de
 * custo da obra, no Sienge da conta dela (05/12/2026: o Tauá lê o da Dreamis; as demais, o da ATR), e os
 * movimentos dos últimos 90 dias, no formato que a tela já usava; a tela faz as contas
 * (`stockLedgerOf`) no navegador. `sienge` diz como foi a leitura: `ok` (com o horário da leitura e o da
 * próxima), `unlinked`, `unconfigured`, `denied` (403 do Sienge) ou `error`. Fora do `ok` a resposta
 * continua 200, só com o cadastro e os mínimos da obra: a tela mostra o motivo, nunca um saldo próprio.
 *
 * Lê quem tem o módulo e a obra liberados. `canEdit` e `canManage` dizem o que quem pediu pode fazer (a
 * tela só esconde botões, quem barra é o POST). Empreiteiros e Locais da obra seguem junto para a saída
 * bipada, e `exit` traz o que ela precisa (tipos de saída e linhas de detalhe e marca) ou o motivo de estar
 * indisponível (obra sem saída no Sienge, movimentos não lidos, migração 0063 não aplicada). Sem a
 * migração 0061 ou a 0062 responde "indisponível": só a aba 2.5 fica fora. */
export async function GET(request: NextRequest) {
  const gate = await requireModuleAccess('estoque');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  try {
    const [read, contractors, locals, exitsReady] = await Promise.all([
      readStock(workId, { actorId: profile.id }),
      loadRegisteredCompanies(workId),
      loadStockLocals(workId),
      stockExitsReady(),
    ]);
    // Sem a 0063 a saída bipada não tem onde registrar o envio: a tela já abre dizendo o motivo.
    if (read.exit?.available && !exitsReady) read.exit = { available: false, reason: STOCK_EXIT_MIGRATION };
    const body: StockResponse = {
      available: true,
      canEdit: canWriteStock(profile),
      canManage: canManageStock(profile),
      contractors,
      locals,
      siengeLinked: read.sienge.status !== 'unlinked',
      ...read,
    };
    return NextResponse.json(body, { headers });
  } catch (error) {
    if (error instanceof StockUnavailableError) return NextResponse.json({ available: false } satisfies StockResponse, { headers });
    logRouteError('GET /api/estoque', error, { actorId: profile.id, workId });
    return responseError('Não foi possível carregar o estoque da obra.', 502);
  }
}
