import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { loadLobWithCosts, LobUnavailableError } from '@/infrastructure/repositories/supabase/lob-repository';
import {
  deleteLobScenario,
  getLobScenario,
  insertLobScenario,
  listLobScenarios,
  listLobScenarioSummaries,
  LobScenarioConflictError,
  LobScenariosUnavailableError,
  renameLobScenario,
} from '@/infrastructure/repositories/supabase/lob-scenario-repository';
import { isLobScenarioError, LOB_SCENARIO_LIMITS, newScenarioDocument, validScenarioName } from '@/domain/lob-scenario';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Cenários da Linha de Balanço (16/12/2026, pedido da Giovanna; regras 1, 3 e 8 do modelo).
 *
 * GET `?workId=` lista os cenários da obra (sem os documentos); `?id=` devolve um cenário com o documento. Quem abre a
 * aba 1.1 da obra vê (regra 3). Sem a migração 0080 responde `available: false`, e a tela esconde os cenários.
 *
 * POST cria (`action: 'create'`, cópia do oficial de agora), renomeia (`'rename'`) ou exclui (`'delete'`, quem criou
 * ou o admin, regra 8). Consulta não grava. As alterações DENTRO do cenário vão pela rota de comandos, com
 * `scenarioId`; adotar também (`adopt_scenario`), porque grava no oficial. */
export async function GET(request: NextRequest) {
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  const id = request.nextUrl.searchParams.get('id') ?? '';
  const gate = await requireModuleAccess('longo-prazo');
  if (gate.error) return gate.error;
  const { profile } = gate.access;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  try {
    if (id) {
      const scenario = await getLobScenario(id);
      if (!scenario || !profile.workIds.includes(scenario.workId)) return responseError('Cenário não encontrado.', 404);
      return NextResponse.json({ available: true, scenario }, { headers });
    }
    if (!workId) return responseError('Obra não informada.', 400);
    if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
    return NextResponse.json({ available: true, scenarios: await listLobScenarioSummaries(workId) }, { headers });
  } catch (error) {
    if (error instanceof LobScenariosUnavailableError) return NextResponse.json({ available: false }, { headers });
    logRouteError('GET /api/lob/scenarios', error, { actorId: profile.id, workId, id });
    return responseError('Não foi possível carregar os cenários.', 502);
  }
}

type Body = { action?: unknown; workId?: unknown; id?: unknown; name?: unknown };

export async function POST(request: Request) {
  const gate = await requireModuleAccess('longo-prazo');
  if (gate.error) return gate.error;
  const { profile } = gate.access;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (profile.role === 'viewer') return responseError('Seu perfil permite apenas consulta.', 403);
  const body = ((await request.json().catch(() => null)) ?? {}) as Body;
  const context = commandContext(profile.id);
  try {
    if (body.action === 'create') {
      const workId = typeof body.workId === 'string' ? body.workId : '';
      if (!workId) return responseError('Obra não informada.', 400);
      if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
      const others = await listLobScenarios(workId);
      if (others.filter(s => !s.adoptedAt).length >= LOB_SCENARIO_LIMITS.open)
        return responseError(`A obra já tem ${LOB_SCENARIO_LIMITS.open} cenários abertos. Exclua um antes de criar outro.`, 400);
      const name = validScenarioName(body.name, others);
      const { data } = await loadLobWithCosts(workId);
      if (!data.activities.length) return responseError('A Linha de Balanço da obra não tem blocos para copiar.', 400);
      const scenario = {
        id: context.newId(),
        workId,
        name,
        document: newScenarioDocument(data),
        revision: 1,
        createdBy: profile.id,
        createdAt: context.now,
        updatedBy: profile.id,
        updatedAt: context.now,
      };
      await insertLobScenario(scenario);
      return NextResponse.json({ available: true, scenario }, { headers });
    }
    const id = typeof body.id === 'string' ? body.id : '';
    if (!id) return responseError('Cenário não informado.', 400);
    const scenario = await getLobScenario(id);
    if (!scenario || !profile.workIds.includes(scenario.workId)) return responseError('Cenário não encontrado. Recarregue a página.', 404);
    if (body.action === 'rename') {
      if (scenario.adoptedAt) return responseError('Cenário adotado fica só para leitura.', 400);
      const name = validScenarioName(body.name, await listLobScenarios(scenario.workId), scenario.id);
      await renameLobScenario(scenario.id, name, profile.id, context.now);
      return NextResponse.json({ available: true, ok: true }, { headers });
    }
    if (body.action === 'delete') {
      if (scenario.createdBy !== profile.id && profile.role !== 'admin')
        return responseError('Só quem criou o cenário ou um administrador pode excluí-lo.', 403);
      await deleteLobScenario(scenario.id);
      return NextResponse.json({ available: true, ok: true }, { headers });
    }
    return responseError('Ação desconhecida.', 400);
  } catch (error) {
    if (isLobScenarioError(error) && error instanceof Error) return responseError(error.message, 400);
    if (error instanceof LobScenariosUnavailableError || error instanceof LobUnavailableError) return responseError(error.message, 503);
    if (error instanceof LobScenarioConflictError) return responseError(error.message, 409);
    logRouteError('POST /api/lob/scenarios', error, { actorId: profile.id, action: String(body.action) });
    return responseError('Não foi possível gravar o cenário. Tente novamente.', 502);
  }
}
