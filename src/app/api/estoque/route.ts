import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { canManageStock, canWriteStock } from '@/application/use-cases/stock-commands';
import { stockSiengeMessage, type StockResponse } from '@/domain/stock';
import { loadStockLocals, stockExitsReady, StockUnavailableError } from '@/infrastructure/repositories/supabase/stock-repository';
import { STOCK_EXIT_MIGRATION } from '@/domain/stock-exit';
import { loadRegisteredCompanies } from '@/infrastructure/repositories/supabase/headcount-repository';
import { readStock, stockSiengeFailure } from '@/infrastructure/integrations/sienge/stock-read';
import {
  withLastStockReading,
  type StockReadRefresh,
  type StockRefreshFailure,
  type StockRefreshPart,
  type StockRefreshState,
} from '@/infrastructure/integrations/sienge/stock-inventory';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
// A primeira leitura dos movimentos de uma obra no Sienge pode ser dezenas de páginas, uma de cada vez.
export const maxDuration = 300;
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** O corpo desta rota: o `StockResponse` de sempre, mais `refresh` (a idade da leitura, quando ela não está
 * dentro da janela), e sem `contractors` e `locals` quando a tela pediu só a posição. */
type StockReadResponse = Omit<Extract<StockResponse, { available: true }>, 'contractors' | 'locals'> &
  Partial<Pick<Extract<StockResponse, { available: true }>, 'contractors' | 'locals'>> & { refresh?: StockRefreshState };

/** O que a tela recebe sobre a idade da leitura: cada parte está dentro da janela, sendo relida por trás ou
 * com a releitura falhada (aí com a frase do motivo, a mesma de uma leitura que falha de primeira). Nulo
 * quando as duas estão dentro da janela: a resposta sai como sempre saiu. */
function refreshState(refresh: StockReadRefresh | null): StockRefreshState | null {
  if (!refresh) return null;
  const part = (refreshing: boolean, failure: StockRefreshFailure | null): StockRefreshPart =>
    refreshing
      ? { status: 'refreshing' }
      : failure
        ? { status: 'failed', at: failure.at, retryAt: failure.retryAt, message: stockSiengeMessage(stockSiengeFailure(failure.cause)) }
        : { status: 'fresh' };
  const state = { position: part(refresh.position, refresh.positionFailure), movements: part(refresh.movements, refresh.movementsFailure) };
  return state.position.status === 'fresh' && state.movements.status === 'fresh' ? null : state;
}

/** O estoque de uma obra. A POSIÇÃO VEM SEMPRE DO SIENGE (`readStock`): saldo e custo médio do centro de
 * custo da obra, no Sienge da conta dela (05/12/2026: o Tauá lê o da Dreamis; as demais, o da ATR), e os
 * movimentos dos últimos 90 dias, no formato que a tela já usava; a tela faz as contas
 * (`stockLedgerOf`) no navegador. `sienge` diz como foi a leitura: `ok` (com o horário da leitura e o da
 * próxima), `unlinked`, `unconfigured`, `denied` (403 do Sienge) ou `error`. Fora do `ok` a resposta
 * continua 200, só com o cadastro e os mínimos da obra: a tela mostra o motivo, nunca um saldo próprio.
 *
 * Última leitura (22/12/2026): vencida a janela da memória (15 minutos a posição, 60 os movimentos), ou
 * depois de uma saída ou de uma entrada, esta rota NÃO espera mais a releitura do Sienge. Devolve na hora a
 * última leitura que o servidor tem, com a hora dela em `sienge.readAt`, e o campo `refresh` dizendo o que
 * está sendo relido por trás (`refreshing`) ou que a releitura falhou (`failed`, com o motivo e a hora da
 * próxima tentativa); a tela mostra "Posição de HH:MM, atualizando" e pergunta de novo em instantes. É
 * sempre uma leitura inteira do Sienge: nada é calculado aqui. Só a primeira leitura de uma obra (servidor
 * recém-iniciado) e a que vem depois de uma saída sem confirmação do Sienge continuam esperando. Sem
 * `refresh`, tudo o que veio está dentro da janela.
 *
 * `?parte=posicao`: a tela já tem os empreiteiros e os locais (depois de uma saída e nas perguntas de
 * "já atualizou?") e pede só o que vem do Sienge; `contractors` e `locals` não são lidos nem mandados.
 *
 * Lê quem tem o módulo e a obra liberados. `canEdit` e `canManage` dizem o que quem pediu pode fazer (a
 * tela só esconde botões, quem barra é o POST). Empreiteiros e Locais da obra seguem junto para a saída
 * bipada, e `exit` traz o que ela precisa (tipos de saída e linhas de detalhe e marca) ou o motivo de estar
 * indisponível (obra sem saída no Sienge, movimentos não lidos, migração 0063 não aplicada). Sem a
 * migração 0061 ou a 0062 responde "indisponível": só a aba 3.5 fica fora. */
export async function GET(request: NextRequest) {
  const gate = await requireModuleAccess('estoque');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  const positionOnly = request.nextUrl.searchParams.get('parte') === 'posicao';
  if (!workId) return responseError('Obra não informada.', 400);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  try {
    const [{ result: read, refresh }, contractors, locals, exitsReady] = await Promise.all([
      withLastStockReading(() => readStock(workId, { actorId: profile.id })),
      positionOnly ? null : loadRegisteredCompanies(workId),
      positionOnly ? null : loadStockLocals(workId),
      stockExitsReady(),
    ]);
    // Sem a 0063 a saída bipada não tem onde registrar o envio: a tela já abre dizendo o motivo.
    if (read.exit?.available && !exitsReady) read.exit = { available: false, reason: STOCK_EXIT_MIGRATION };
    const state = read.sienge.status === 'ok' ? refreshState(refresh) : null;
    const body: StockReadResponse = {
      available: true,
      canEdit: canWriteStock(profile),
      canManage: canManageStock(profile),
      ...(contractors && locals ? { contractors, locals } : {}),
      siengeLinked: read.sienge.status !== 'unlinked',
      ...read,
      ...(state ? { refresh: state } : {}),
    };
    return NextResponse.json(body, { headers });
  } catch (error) {
    if (error instanceof StockUnavailableError) return NextResponse.json({ available: false } satisfies StockResponse, { headers });
    logRouteError('GET /api/estoque', error, { actorId: profile.id, workId });
    return responseError('Não foi possível carregar o estoque da obra.', 502);
  }
}
