import { NextResponse, type NextRequest } from 'next/server';
import { getRouteAccess } from '@/infrastructure/auth/supabase-server';
import { todayInSaoPaulo } from '@/infrastructure/clock';
import { logRouteError, logRouteTiming, serverTimingHeader, SLOW_ROUTE_MS } from '@/infrastructure/log';
import { parseExtrasQuery, readDashboardExtras } from '@/infrastructure/repositories/supabase/dashboard-extras';
import type { DashboardExtrasResponse } from '@/modules/dashboard/extras/types';

/** Quadros novos dos dashboards (12/11/2026, modelo aprovado "Dashboards completos e resumo semanal", regra 11):
 * histograma, produtividade, Quadro de Restrições, IDP da Linha de Balanço, checklist de equipamentos, Diário de
 * Obra e custo (01/12/2026), lista de presença (03/12/2026, do Histograma 3.2), com `seguranca=1` a segurança e, com
 * `entradas=1` (07/12/2026, a aba 0), as entradas de nota do Estoque, já calculados para o intervalo `de`–`ate`. Sem `obra`, todas as obras liberadas
 * para a pessoa (Dashboard geral); com `obra`, só ela (aba 0). Como `GET /api/dashboard/obras`, fica fora de
 * `RESTRICTED_API_PREFIXES`: o proxy só exige login, e cada bloco só vem para quem tem o módulo dele (sem 403
 * para quem não tem: a célula não vem). Os reais do custo seguem a visão Custos (`GET /api/lob`): o papel consulta
 * não os recebe, e isso sai do perfil, nunca da URL. As leituras estão em `readDashboardExtras`. Desde 19/12/2026, o
 * Controle de custos (2.1) só para quem tem o módulo `custos`. */

export const runtime = 'nodejs';
const ROUTE = 'GET /api/dashboard/extras';

export async function GET(request: NextRequest) {
  const startedAt = performance.now();
  const durations: Record<string, number> = {};
  const { profile, developer, modules } = await getRouteAccess();
  durations.auth = performance.now() - startedAt;
  const respond = (body: DashboardExtrasResponse | { error: string }, status: number) => {
    durations.total = performance.now() - startedAt;
    if (durations.total > SLOW_ROUTE_MS) logRouteTiming(ROUTE, durations, { actorId: profile?.id, status });
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', 'Server-Timing': serverTimingHeader(durations) } });
  };
  if (!profile) return respond({ error: 'Perfil não provisionado. Contate o gestor.' }, 403);
  const query = parseExtrasQuery(request.nextUrl.searchParams);
  if (!query.ok) return respond({ error: query.error }, 400);
  if (query.workId && !profile.workIds.includes(query.workId)) return respond({ error: 'Obra não liberada para o seu usuário.' }, 403);
  try {
    const body = await readDashboardExtras({
      workIds: query.workId ? [query.workId] : profile.workIds,
      range: { start: query.start, end: query.end, today: todayInSaoPaulo() },
      access: { developer, modules },
      includeSafety: query.includeSafety,
      includePresence: true,
      includeStockEntries: query.includeStockEntries === true,
      money: profile.role !== 'viewer',
      // Controle de custos (2.1, 19/12/2026): na aba 0 (uma obra) a célula é montada na hora, como a tela 2.1; no
      // Dashboard geral, o resumo da última foto. O acesso é o do módulo `custos` (`allowedExtras`), inclusive para o
      // papel consulta, que lê a 2.1 inteira.
      costControlLive: Boolean(query.workId),
      actorId: profile.id,
      label: ROUTE,
      durations,
    });
    return respond(body, 200);
  } catch (cause) {
    logRouteError(ROUTE, cause, { actorId: profile.id });
    return respond({ error: 'Não foi possível carregar os dados dos quadros. Tente de novo em instantes.' }, 502);
  }
}
