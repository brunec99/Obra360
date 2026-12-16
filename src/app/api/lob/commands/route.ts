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
import type { LobCommand, LobCostAccess } from '@/domain/lob';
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

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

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

/** Um comando por requisição: descobre a obra, confere o acesso, aplica as regras
 * (`planLobCommand`) sobre os dados atuais, grava e devolve a obra já atualizada. Consulta não chega
 * aqui, então os custos voltam sempre em reais (`costAccess: 'full'`), ou `'unavailable'` sem a 0044.
 *
 * Comandos de datas (mover, esticar ou devolver blocos; `isLobScheduleCommand`) seguem o caminho curto
 * (23/11/2026): leem só blocos, dependências e calendário, gravam os blocos alterados em lote e
 * respondem `{ partial: true, activities }` com o que foi gravado, sem reler a obra nem reassinar as
 * fotos. A tela já aplicou a mesma regra na hora e só confere; se divergir, ela recarrega. */
export async function POST(request: Request) {
  const gate = await requireModuleAccess('longo-prazo');
  if (gate.error) return gate.error;
  const { profile } = gate.access;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (profile.role === 'viewer') return responseError('Seu perfil permite apenas consulta.', 403);

  let command: LobCommand;
  let target: ReturnType<typeof lobCommandTarget>;
  try {
    command = parseLobCommand(await request.json().catch(() => null));
    target = lobCommandTarget(command);
  } catch (error) {
    return responseError(error instanceof Error ? error.message : 'Comando inválido.', 400);
  }

  try {
    const workId = 'workId' in target ? target.workId : await findWorkIdForEntity(target.table, target.id);
    if (!workId) return responseError('Registro não encontrado. Recarregue a página.', 404);
    if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);

    const extras: LobExtras = {};
    if (command.type === 'launch_flow' || command.type === 'sync_flow') extras.flow = (await getFlow(command.flowId)) ?? undefined;
    if (command.type === 'import_planner') extras.plannerDocument = await loadPlannerDocument(workId);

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

    const { data: current, costsAvailable, calendarAvailable } = await loadLobWithCosts(workId);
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
      if (!photo || !(await photoFilesExist(photo))) return responseError('Envie a foto antes de registrá-la.', 400);
    }
    await applyLobMutation(mutation);
    await recordHistory(current, command, mutation, context);
    const reloaded = await loadLobWithCosts(workId);
    const fresh = await withSignedUrls(reloaded.data);
    const costAccess: LobCostAccess = reloaded.costsAvailable ? 'full' : 'unavailable';
    const extra = mutation.summary ?? {};
    // As linhas gravadas (16/12/2026): a tela calcula o "Desfazer" só sobre elas.
    const touched = lobMutationTouched(mutation);
    return NextResponse.json({ available: true, ...fresh, ...extra, costAccess, touched }, { headers });
  } catch (error) {
    if (error instanceof LobUnavailableError || error instanceof LobCostsUnavailableError || error instanceof LobCalendarUnavailableError)
      return responseError(error.message, 503);
    if (error instanceof LobConflictError) return responseError(error.message, 409);
    logRouteError('POST /api/lob/commands', error, { actorId: profile.id, type: command.type });
    return responseError('Não foi possível gravar a alteração. Tente novamente.', 502);
  }
}
