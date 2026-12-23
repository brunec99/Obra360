import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getPlanning } from '@/application/use-cases/get-planning';
import { SupabasePlanningRepository } from '@/infrastructure/repositories/supabase/planning-repository';
import { getRouteAccess } from '@/infrastructure/auth/supabase-server';
import { planningReadScope } from '@/application/use-cases/command-scope';
import { etagMatches, PlanningWorkDenied, readPlanningData } from '@/application/planning-version';
import { todayInSaoPaulo } from '@/infrastructure/clock';
import { logRouteError, logRouteTiming, serverTimingHeader, SLOW_ROUTE_MS } from '@/infrastructure/log';
export const runtime = 'nodejs';
const ROUTE = 'GET /api/planning';
export async function GET(request: Request) {
  // Tempo por fase (`auth`, `snapshot`, `etag`, `total`) em `Server-Timing`, como na rota de comandos: a
  // carga completa é a outra requisição que a obra sente quando demora.
  const startedAt = performance.now();
  const durations: Record<string, number> = {};
  // Planejamento por obra (23/12/2026): com `?obra=<id>`, as coleções pesadas vêm só daquela obra; obras,
  // usuários e equipes, de todas as obras da pessoa, como sempre. É o que a tela de dentro de uma obra
  // pede; para o admin a carga cai de 15,8 MB para a fatia da obra (1 a 3,5 MB). Sem o parâmetro, a
  // resposta é exatamente a de antes: é o que as telas de carteira pedem (lista de obras, Dashboard
  // geral) e o que uma tela antiga, aberta durante a publicação, continua pedindo.
  const obra = new URL(request.url).searchParams.get('obra') ?? undefined;
  const { profile, developer, modules } = await getRouteAccess();
  durations.auth = performance.now() - startedAt;
  const headers = (extra: Record<string, string> = {}) => {
    durations.total = performance.now() - startedAt;
    return { 'Cache-Control': 'no-store', 'Server-Timing': serverTimingHeader(durations), ...extra };
  };
  const respond = (body: unknown, status: number) => {
    const all = headers();
    if (durations.total > SLOW_ROUTE_MS) logRouteTiming(ROUTE, durations, { actorId: profile?.id, status });
    return NextResponse.json(body, { status, headers: all });
  };
  if (!profile) return respond({ error: 'Perfil não provisionado. Contate o gestor.' }, 403);
  const snapshotStartedAt = performance.now();
  try {
    const repository = new SupabasePlanningRepository();
    // Quem não desenvolve e não tem módulo que leia mais que obras, usuários e equipes é lido pelo recorte
    // leve; a resposta é a mesma da leitura inteira (`planningReadScope`), sem o banco montar megabytes
    // que o recorte por módulo jogaria fora.
    const scope = planningReadScope(profile.workIds, { developer, modules });
    // A leitura e os recortes ficam em `readPlanningData` (a completa e a de uma obra), que os testes
    // chamam: o recorte de acesso (`scopePlanning`) e, fora do desenvolvimento, o que os módulos liberados
    // para a pessoa leem (`slimForModules`). Os recortes vêm antes de `getPlanning`, para os campos
    // derivados (status dos vagões) saírem coerentes com eles. Obra fora das da pessoa é recusada ali,
    // antes de qualquer leitura.
    const planning = await getPlanning(
      {
        getSnapshot: () =>
          readPlanningData(
            read => repository.getSnapshot(read),
            { actorId: profile.id, workIds: profile.workIds, developer, modules },
            obra,
          ),
        transaction: operation => repository.transaction(operation, scope),
        commit: operation => repository.commit(operation, scope),
      },
      todayInSaoPaulo(),
    );
    durations.snapshot = performance.now() - snapshotStartedAt;
    // ETag (22/12/2026): a versão do planejamento é uma só para todas as obras, então a tela recarrega
    // sempre que qualquer pessoa grava em qualquer obra, e quase sempre recebia de volta os mesmos
    // megabytes. Com o resumo do corpo no ETag, a tela manda o que já tem (`If-None-Match`) e, se nada
    // mudou para ela, recebe 304 sem corpo. O corpo é montado aqui (o mesmo texto que `NextResponse.json`
    // montaria) para o resumo sair dele. O ETag é fraco (`W/`): quem comprime no caminho (o Next, a
    // Cloudflare) mantém o fraco e pode trocar ou tirar o forte. `no-store` continua: nada disto usa o
    // cache do navegador nem de intermediário; a comparação é feita aqui, a cada pedido, com dado lido agora.
    const etagStartedAt = performance.now();
    const text = JSON.stringify({ ...planning, actorId: profile.id });
    const etag = `W/"${createHash('sha1').update(text).digest('base64url')}"`;
    durations.etag = performance.now() - etagStartedAt;
    const unchanged = etagMatches(request.headers.get('if-none-match'), etag);
    const all = headers({ ETag: etag });
    if (durations.total > SLOW_ROUTE_MS)
      logRouteTiming(ROUTE, durations, { actorId: profile.id, status: unchanged ? 304 : 200, ...(obra === undefined ? {} : { obra }) });
    if (unchanged) return new NextResponse(null, { status: 304, headers: all });
    return new NextResponse(text, { status: 200, headers: { ...all, 'Content-Type': 'application/json' } });
  } catch (cause) {
    durations.snapshot ??= performance.now() - snapshotStartedAt;
    // Obra que não é da pessoa (excluída, acesso retirado, endereço errado): 403, como nas demais rotas
    // por obra. A tela pede então a carga completa e mostra "Obra não encontrada", como antes.
    if (cause instanceof PlanningWorkDenied) return respond({ error: cause.message }, 403);
    logRouteError(ROUTE, cause, { actorId: profile.id, ...(obra === undefined ? {} : { obra }) });
    return respond({ error: 'Não foi possível carregar o planejamento. Tente de novo em instantes.' }, 502);
  }
}
