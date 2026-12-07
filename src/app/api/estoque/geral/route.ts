import { NextResponse } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import type { StockPortfolioResponse, StockPortfolioWork, StockRead } from '@/domain/stock';
import { STOCK_ENTRY_MESSAGES, type StockEntrySummary } from '@/domain/stock-entry';
import { stockEntrySince, stockEntryWindow, stockPortfolioEntries, type StockPortfolioEntries } from '@/domain/stock-entry-report';
import { todayInSaoPaulo } from '@/infrastructure/clock';
import { loadStockWorks, StockUnavailableError } from '@/infrastructure/repositories/supabase/stock-repository';
import { listStockEntriesForWorks, StockEntryUnavailableError } from '@/infrastructure/repositories/supabase/stock-entry-repository';
import { mapLimited } from '@/infrastructure/repositories/supabase/portfolio-sources';
import { readStock } from '@/infrastructure/integrations/sienge/stock-read';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
// Uma posição do Sienge por obra, uma página de cada vez (o cliente espaça as chamadas).
export const maxDuration = 300;
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
/** Obras lidas ao mesmo tempo. O intervalo entre chamadas ao Sienge é do cliente, por conta do Sienge, e vale
 * para todas as obras da mesma conta. */
const WORK_CONCURRENCY = 4;
const ROUTE = 'GET /api/estoque/geral';
const ENTRIES_ERROR = 'Não foi possível carregar as entradas de nota. Tente de novo em instantes.';

/** As entradas de nota das obras nos últimos 90 dias (regra 15 da entrada de nota, 07/12/2026), do banco do Obra 360,
 * numa leitura só para todas as obras. Nunca lança: sem a migração 0069 volta `unavailable`, outra falha volta
 * `error` (com registro), e o resto do quadro segue. */
async function readEntries(
  workIds: readonly string[],
  actorId: string,
): Promise<{ byWork: Record<string, StockEntrySummary>; entries: StockPortfolioEntries }> {
  const period = stockEntryWindow(todayInSaoPaulo());
  try {
    return stockPortfolioEntries(await listStockEntriesForWorks(workIds, stockEntrySince(period.from)), workIds, period);
  } catch (cause) {
    if (cause instanceof StockEntryUnavailableError)
      return { byWork: {}, entries: { status: 'unavailable', message: STOCK_ENTRY_MESSAGES.migration } };
    logRouteError(ROUTE, cause, { actorId, part: 'entradas' });
    return { byWork: {}, entries: { status: 'error', message: ENTRIES_ERROR } };
  }
}

/** O estoque de cada obra liberada à pessoa, para o quadro do Dashboard geral (a matriz insumo × obra sai
 * de `stockMatrix`, no navegador). As obras são as do perfil (o admin tem todas), só as ativas, em ordem
 * de código. A posição de cada uma vem do Sienge (`readStock`), SEM os movimentos, que o quadro não usa:
 * é uma leitura por obra a cada 15 minutos, no máximo.
 *
 * A obra que não pôde ser lida (sem empreendimento ligado, 403 do Sienge, outra falha) volta com a
 * situação em `sienge` e sem saldo, sem derrubar as outras. Sem a migração 0061 ou a 0062 responde
 * "indisponível". Cada obra é lida no Sienge da conta dela (05/12/2026: o Tauá, no da Dreamis).
 *
 * 07/12/2026 (regra 15 da entrada de nota): junto com as posições, as entradas de nota das mesmas obras nos últimos
 * 90 dias (`readEntries`, a tela não tem filtro de período): os números de cada obra em `works[].entries` e, em
 * `entries`, a soma, as divergências por fornecedor juntando as obras e todas as entradas do período. A leitura
 * corre em paralelo com as do Sienge e cai sozinha. */
export async function GET() {
  const gate = await requireModuleAccess('estoque');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  try {
    const works = await loadStockWorks(profile.workIds);
    const entriesRead = readEntries(
      works.map(work => work.workId),
      profile.id,
    );
    // `mapLimited` pede leituras que não lançam: a falha volta como valor.
    const reads = await mapLimited(works, WORK_CONCURRENCY, work =>
      readStock(work.workId, { actorId: profile.id, movements: false }).then(
        (read): { read: StockRead } => ({ read }),
        (cause: unknown) => ({ cause }),
      ),
    );
    const { byWork, entries } = await entriesRead;
    const body: StockPortfolioResponse = {
      available: true,
      works: works.map((work, index): StockPortfolioWork => {
        const outcome = reads[index];
        const ownEntries = byWork[work.workId] ? { entries: byWork[work.workId] } : {};
        if ('cause' in outcome) {
          // Banco sem as migrações vale para todas as obras: a resposta inteira vira "indisponível".
          if (outcome.cause instanceof StockUnavailableError) throw outcome.cause;
          logRouteError(ROUTE, outcome.cause, { actorId: profile.id, workId: work.workId });
          return {
            ...work,
            data: { items: [], codes: [], minimums: [], movements: [] },
            sienge: { status: 'error', message: 'Não foi possível carregar o estoque desta obra. Tente de novo em instantes.' },
            ...ownEntries,
          };
        }
        const { sienge, ...data } = outcome.read;
        return { ...work, data, sienge, ...ownEntries };
      }),
      entries,
    };
    return NextResponse.json(body, { headers });
  } catch (error) {
    if (error instanceof StockUnavailableError)
      return NextResponse.json({ available: false } satisfies StockPortfolioResponse, { headers });
    logRouteError(ROUTE, error, { actorId: profile.id });
    return responseError('Não foi possível carregar o estoque das obras.', 502);
  }
}
