import { NextResponse } from 'next/server';
import { getPlanning } from '@/application/use-cases/get-planning';
import { baseScope } from '@/application/use-cases/command-scope';
import { scopePlanning } from '@/application/use-cases/scope-planning';
import { SupabasePlanningRepository } from '@/infrastructure/repositories/supabase/planning-repository';
import { getRouteAccess } from '@/infrastructure/auth/supabase-server';
import { todayInSaoPaulo } from '@/infrastructure/clock';
import { logRouteError, logRouteTiming, serverTimingHeader, SLOW_ROUTE_MS } from '@/infrastructure/log';
export const runtime = 'nodejs';
const ROUTE = 'GET /api/planning/base';
/** A base do planejamento (22/12/2026): obras, usuários e equipes da pessoa, na mesma forma de
 * `/api/planning` (`data`, `today`, `wagons`, `actorId`), com as coleções pesadas vazias. As telas que
 * só precisam disso (lista de obras, configurações, usuários) esperavam a carga completa, que para o
 * admin passa de 15 MB; a tela pede as duas juntas e usa esta enquanto a completa não chega
 * (`usePlanningBase`). Mesma conferência de perfil e mesmo recorte de acesso da carga completa
 * (`scopePlanning`): ninguém recebe aqui obra, equipe ou usuário que não receberia lá. O recorte por
 * módulo não se aplica, porque ele só esvazia coleções que aqui já vêm vazias. */
export async function GET() {
  const startedAt = performance.now();
  const durations: Record<string, number> = {};
  const { profile } = await getRouteAccess();
  durations.auth = performance.now() - startedAt;
  const respond = (body: unknown, status: number) => {
    durations.total = performance.now() - startedAt;
    if (durations.total > SLOW_ROUTE_MS) logRouteTiming(ROUTE, durations, { actorId: profile?.id, status });
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', 'Server-Timing': serverTimingHeader(durations) } });
  };
  if (!profile) return respond({ error: 'Perfil não provisionado. Contate o gestor.' }, 403);
  const snapshotStartedAt = performance.now();
  try {
    const repository = new SupabasePlanningRepository();
    const scope = baseScope(profile.workIds);
    const planning = await getPlanning(
      {
        getSnapshot: async () => scopePlanning(await repository.getSnapshot(scope), profile.id),
        transaction: operation => repository.transaction(operation, scope),
        commit: operation => repository.commit(operation, scope),
      },
      todayInSaoPaulo(),
    );
    durations.snapshot = performance.now() - snapshotStartedAt;
    return respond({ ...planning, actorId: profile.id }, 200);
  } catch (cause) {
    durations.snapshot = performance.now() - snapshotStartedAt;
    logRouteError(ROUTE, cause, { actorId: profile.id });
    return respond({ error: 'Não foi possível carregar a base do planejamento.' }, 502);
  }
}
