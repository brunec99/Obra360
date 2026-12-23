import { NextResponse } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import {
  isLobCommandError,
  isLobScheduleCommand,
  lobCommandTarget,
  lobMutationTouched,
  parseLobCommand,
  planLobCommand,
  type LobExtras,
  type LobMutation,
  type LobScheduleResponse,
} from '@/application/use-cases/lob-commands';
import { lobPhotoPaths, type LobCommand, type LobCostAccess } from '@/domain/lob';
import type { LongTermPlanDocument } from '@/domain/long-term-plan';
import {
  applyLobMutation,
  findWorkIdForEntity,
  getFlow,
  loadLobSchedule,
  loadLobWithCosts,
  LobCalendarUnavailableError,
  LobConflictError,
  LobCostsUnavailableError,
  LobUnavailableError,
  photoFilesExist,
  withSignedUrls,
} from '@/infrastructure/repositories/supabase/lob-repository';
import { getServiceClient } from '@/infrastructure/repositories/supabase/client';
import { recordLobHistory } from '@/infrastructure/repositories/supabase/lob-history-repository';
import { buildLobHistoryEntry } from '@/application/use-cases/lob-history';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';
import {
  getLobScenario,
  LobScenarioConflictError,
  markLobScenarioAdopted,
  releaseLobScenarioAdoption,
  LobScenariosUnavailableError,
  saveLobScenarioDocument,
} from '@/infrastructure/repositories/supabase/lob-scenario-repository';
import { applyScenarioWrite, checkScenarioCommand, isLobScenarioError, scenarioData, type ScenarioWrite } from '@/domain/lob-scenario';
import type { User } from '@/domain/entities';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Começa uma leitura agora para esperá-la mais adiante (22/12/2026): as leituras independentes de um comando saem
 * juntas, mas cada uma é conferida no ponto de sempre, então a ordem dos erros não muda. Se a rota responder antes de
 * chegar a esse ponto, a falha da leitura fica sem dono; o `catch` vazio só impede que ela vire rejeição solta no
 * processo. Quem espera a promessa devolvida recebe a falha normalmente. */
function startRead<T>(read: Promise<T>): Promise<T> {
  read.catch(() => undefined);
  return read;
}

/** O plano do Planejador da obra, para "Importar do Planejador". `undefined` sem plano. */
async function loadPlannerDocument(workId: string): Promise<LongTermPlanDocument | undefined> {
  const { data, error } = await getServiceClient().from('long_term_plans').select('document').eq('work_id', workId).maybeSingle();
  if (error) return undefined;
  return (data as { document: LongTermPlanDocument } | null)?.document;
}

/** Histórico (25/11/2026): quem, quando, o quê e as datas antes e depois. Gravado depois do comando;
 * se o histórico falhar, o comando continua valendo e o erro só vai para o log. */
async function recordHistory(
  before: Parameters<typeof buildLobHistoryEntry>[0],
  command: LobCommand,
  mutation: LobMutation,
  context: ReturnType<typeof commandContext>,
) {
  try {
    const entry = buildLobHistoryEntry(before, command, mutation, context);
    if (entry) await recordLobHistory(entry);
  } catch (error) {
    logRouteError('POST /api/lob/commands (histórico)', error, { actorId: context.actorId, type: command.type });
  }
}

/** Só as tabelas que o cenário guarda (blocos, ligações, serviços e lançamentos criados nele) e o calendário; a
 * linha de base automática que alguns comandos gravam antes fica de fora (linha de base é só do oficial, regra 2). Se
 * o comando mexesse em qualquer outra coisa (medição, custos, locais), recusa: não vale no cenário. */
function scenarioWrite(mutation: LobMutation): ScenarioWrite {
  const others = ['locals', 'measurements', 'items', 'photos', 'costs'] as const;
  if (
    others.some(t => mutation.insert[t].length || mutation.update[t].length || mutation.delete[t].length) ||
    mutation.update.baselines.length ||
    mutation.delete.baselines.length ||
    mutation.removeFiles.length
  )
    throw new ScenarioRouteError('Esta alteração vale só no oficial. Volte ao oficial para fazê-la.');
  const pick = (set: LobMutation['insert']) => ({
    activities: set.activities,
    dependencies: set.dependencies,
    services: set.services,
    launches: set.launches,
  });
  return {
    insert: pick(mutation.insert),
    update: pick(mutation.update),
    delete: {
      activities: mutation.delete.activities,
      dependencies: mutation.delete.dependencies,
      services: mutation.delete.services,
      launches: mutation.delete.launches,
    },
    ...(mutation.calendar ? { calendar: mutation.calendar.value } : {}),
  };
}
class ScenarioRouteError extends Error {}

/** Um comando DENTRO de um cenário (16/12/2026, regras 2 e 4 do modelo da Giovanna): o mesmo planejador roda sobre a
 * obra vista pelo cenário (`scenarioData`), e o que ele gravaria no banco vai para o documento do cenário, com a trava
 * de revisão. Nada do oficial muda, nada entra no Histórico do oficial. Responde como a rota responde ao oficial: os
 * blocos gravados nos comandos de datas e, nos demais, a obra inteira vista pelo cenário. */
async function runInScenario(scenarioId: string, command: LobCommand, target: ReturnType<typeof lobCommandTarget>, profile: User) {
  const scenario = await getLobScenario(scenarioId);
  if (!scenario || !profile.workIds.includes(scenario.workId)) return responseError('Cenário não encontrado. Recarregue a página.', 404);
  if (scenario.adoptedAt) return responseError('Este cenário já foi adotado e fica só para leitura.', 400);
  if ('workId' in target && target.workId !== scenario.workId) return responseError('Você não tem acesso a esta obra.', 403);
  try {
    checkScenarioCommand(command, ['revert_changes']);
  } catch (error) {
    return responseError(error instanceof Error ? error.message : 'Esta alteração vale só no oficial.', 400);
  }
  // A obra é lida junto com o fluxo (22/12/2026); o fluxo continua sendo conferido primeiro.
  const officialRead = startRead(loadLobWithCosts(scenario.workId));
  const extras: LobExtras = {};
  if (command.type === 'launch_flow' || command.type === 'sync_flow') extras.flow = (await getFlow(command.flowId)) ?? undefined;
  const { data: official } = await officialRead;
  const view = scenarioData(official, scenario);
  const context = commandContext(profile.id);
  let mutation: LobMutation;
  let document;
  try {
    mutation = planLobCommand(view, command, context, extras);
    if (mutation.workId !== scenario.workId) return responseError('Você não tem acesso a esta obra.', 403);
    document = applyScenarioWrite(official, scenario.document, scenarioWrite(mutation));
  } catch (error) {
    if (isLobCommandError(error) || isLobScenarioError(error) || error instanceof ScenarioRouteError)
      return responseError((error as Error).message, 400);
    throw error;
  }
  const revision = await saveLobScenarioDocument(scenario, document, profile.id, context.now);
  if (isLobScheduleCommand(command)) {
    const body: LobScheduleResponse = { available: true, partial: true, activities: mutation.update.activities };
    return NextResponse.json({ ...body, scenarioRevision: revision }, { headers });
  }
  const fresh = await withSignedUrls(scenarioData(official, { document }));
  const extra = mutation.summary ?? {};
  // As linhas que o comando gravou, como no oficial: o Desfazer do cenário guarda só elas (pilha própria, regra 12).
  const touched = lobMutationTouched(mutation);
  return NextResponse.json({ available: true, ...fresh, ...extra, costAccess: 'full', touched, scenarioRevision: revision }, { headers });
}

/** Um comando por requisição: descobre a obra, confere o acesso, aplica as regras
 * (`planLobCommand`) sobre os dados atuais, grava e devolve a obra já atualizada. Consulta não chega
 * aqui, então os custos voltam sempre em reais (`costAccess: 'full'`), ou `'unavailable'` sem a 0044.
 *
 * Comandos de datas (mover, esticar ou devolver blocos; `isLobScheduleCommand`) seguem o caminho curto
 * (23/11/2026): leem só blocos, dependências e calendário, gravam os blocos alterados em lote e
 * respondem `{ partial: true, activities }` com o que foi gravado, sem reler a obra nem reassinar as
 * fotos. A tela já aplicou a mesma regra na hora e só confere; se divergir, ela recarrega.
 *
 * 22/12/2026, nos demais comandos: a obra é lida junto com o que o comando pede a mais (o fluxo, o plano do
 * Planejador, o cenário a adotar, a conferência dos arquivos da foto no Storage); depois de gravar, o Histórico é
 * gravado junto com a releitura da obra, e as fotos são assinadas enquanto as outras tabelas chegam. Cada resultado é
 * conferido no mesmo ponto de antes, e a resposta só sai com o Histórico já gravado (ou com a falha dele no log). */
export async function POST(request: Request) {
  const gate = await requireModuleAccess('longo-prazo');
  if (gate.error) return gate.error;
  const { profile } = gate.access;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (profile.role === 'viewer') return responseError('Seu perfil permite apenas consulta.', 403);

  let command: LobCommand;
  let target: ReturnType<typeof lobCommandTarget>;
  let scenarioId: string | undefined;
  try {
    const raw: unknown = await request.json().catch(() => null);
    // Cenário (16/12/2026): o comando vem com `scenarioId` ao lado dos campos dele.
    const id = raw && typeof raw === 'object' ? (raw as { scenarioId?: unknown }).scenarioId : undefined;
    scenarioId = typeof id === 'string' && id ? id : undefined;
    command = parseLobCommand(raw);
    target = lobCommandTarget(command);
    // "Adotar como oficial" leva o id do cenário no próprio comando, mas grava no oficial.
    if (command.type === 'adopt_scenario') scenarioId = undefined;
  } catch (error) {
    return responseError(error instanceof Error ? error.message : 'Comando inválido.', 400);
  }

  try {
    if (scenarioId) return await runInScenario(scenarioId, command, target, profile);
    const workId = 'workId' in target ? target.workId : await findWorkIdForEntity(target.table, target.id);
    if (!workId) return responseError('Registro não encontrado. Recarregue a página.', 404);
    if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);

    // Fora dos comandos de datas (que leem só o cronograma, mais abaixo), a obra inteira começa a ser lida já, junto
    // com o que o comando pede a mais. O acesso à obra foi conferido logo acima.
    const currentRead = isLobScheduleCommand(command) ? undefined : startRead(loadLobWithCosts(workId));
    // Os arquivos da foto: o caminho é fixo (`lobPhotoPaths`) e é o único que o `add_photo` aceita, então a conferência
    // no Storage não depende do plano. O resultado só é olhado depois que o comando passa pelas regras.
    const photoFilesRead =
      command.type === 'add_photo' ? startRead(photoFilesExist(lobPhotoPaths(workId, command.itemId, command.photoId))) : undefined;
    const extras: LobExtras = {};
    if (command.type === 'launch_flow' || command.type === 'sync_flow') extras.flow = (await getFlow(command.flowId)) ?? undefined;
    if (command.type === 'import_planner') extras.plannerDocument = await loadPlannerDocument(workId);
    // Adotar um cenário (16/12/2026, regras 6 e 7): o cenário vem do banco, e o nome do Histórico é o dele.
    if (command.type === 'adopt_scenario') {
      const scenario = await getLobScenario(command.scenarioId);
      if (!scenario || scenario.workId !== workId) return responseError('Cenário não encontrado. Recarregue a página.', 404);
      extras.scenario = scenario;
      command = { ...command, name: scenario.name };
    }

    if (isLobScheduleCommand(command)) {
      const schedule = await loadLobSchedule(workId);
      let mutation: LobMutation;
      const context = commandContext(profile.id);
      try {
        mutation = planLobCommand(schedule, command, context);
      } catch (error) {
        if (isLobCommandError(error) || error instanceof Error) return responseError(error.message, 400);
        throw error;
      }
      if (mutation.workId !== workId) return responseError('Você não tem acesso a esta obra.', 403);
      await applyLobMutation(mutation);
      await recordHistory(schedule, command, mutation, context);
      const body: LobScheduleResponse = { available: true, partial: true, activities: mutation.update.activities };
      return NextResponse.json(body, { headers });
    }

    const { data: current, costsAvailable, calendarAvailable } = await (currentRead ?? loadLobWithCosts(workId));
    // Sem a tabela, todo item pareceria novo: recusa antes de planejar.
    if (command.type === 'save_costs' && !costsAvailable) return responseError(new LobCostsUnavailableError().message, 503);
    // Sem a 0056 não há onde gravar o calendário: recusa antes de calcular datas com ele.
    // O mesmo vale para o desfazer (ou refazer) de uma mudança de calendário (16/12/2026).
    const writesCalendar = command.type === 'set_calendar' || (command.type === 'revert_changes' && !!command.calendar);
    if (writesCalendar && !calendarAvailable) return responseError(new LobCalendarUnavailableError().message, 503);
    let mutation: LobMutation;
    const context = commandContext(profile.id);
    try {
      mutation = planLobCommand(current, command, context, extras);
    } catch (error) {
      if (isLobCommandError(error) || error instanceof Error) return responseError(error.message, 400);
      throw error;
    }
    if (mutation.workId !== workId) return responseError('Você não tem acesso a esta obra.', 403);
    if (command.type === 'add_photo') {
      const photo = mutation.insert.photos[0];
      // O plano só aceita o caminho fixo, que é o que a conferência adiantada olhou. Se um dia ele aceitar outro, a
      // conferência volta a ser feita aqui, sobre o caminho que vai ser gravado.
      const expected = lobPhotoPaths(workId, command.itemId, command.photoId);
      const checkedAhead =
        !!photo && !!photoFilesRead && photo.storagePath === expected.storagePath && photo.thumbPath === expected.thumbPath;
      if (!photo || !(await (checkedAhead ? photoFilesRead : photoFilesExist(photo))))
        return responseError('Envie a foto antes de registrá-la.', 400);
    }
    if (command.type === 'adopt_scenario' && extras.scenario) {
      const scenario = extras.scenario;
      await markLobScenarioAdopted(scenario, profile.id, context.now);
      try {
        await applyLobMutation(mutation);
      } catch (error) {
        await releaseLobScenarioAdoption(scenario.id).catch(release =>
          logRouteError('POST /api/lob/commands (reabrir cenário)', release, { actorId: profile.id }),
        );
        throw error;
      }
    } else await applyLobMutation(mutation);
    // O Histórico e a releitura saem juntos. `recordHistory` nunca lança (a falha dele vai para o log), e a rota espera
    // por ele também quando a releitura falha, como antes: nenhuma resposta sai com o Histórico ainda por gravar.
    const history = recordHistory(current, command, mutation, context);
    let reloaded: Awaited<ReturnType<typeof loadLobWithCosts>>;
    try {
      reloaded = await loadLobWithCosts(workId, { signPhotos: true });
    } finally {
      await history;
    }
    const fresh = reloaded.data;
    const costAccess: LobCostAccess = reloaded.costsAvailable ? 'full' : 'unavailable';
    const extra = mutation.summary ?? {};
    // As linhas gravadas (16/12/2026): a tela calcula o "Desfazer" só sobre elas.
    const touched = lobMutationTouched(mutation);
    return NextResponse.json({ available: true, ...fresh, ...extra, costAccess, touched }, { headers });
  } catch (error) {
    if (error instanceof LobUnavailableError || error instanceof LobCostsUnavailableError || error instanceof LobCalendarUnavailableError)
      return responseError(error.message, 503);
    if (error instanceof LobConflictError || error instanceof LobScenarioConflictError) return responseError(error.message, 409);
    if (error instanceof LobScenariosUnavailableError) return responseError(error.message, 503);
    logRouteError('POST /api/lob/commands', error, { actorId: profile.id, type: command.type });
    return responseError('Não foi possível gravar a alteração. Tente novamente.', 502);
  }
}
