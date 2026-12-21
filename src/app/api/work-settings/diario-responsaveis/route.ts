import { NextResponse, type NextRequest } from 'next/server';
import { getRouteProfile } from '@/infrastructure/auth/supabase-server';
import {
  dailyResponsiblesView,
  dailyResponsibleRefusal,
  parseDailyResponsibleCommand,
  type DailyReminderSlotStatus,
  type DailyResponsiblesResponse,
} from '@/application/use-cases/daily-responsibles';
import { DAILY_REMINDER_SLOTS, isDailyReminderDay } from '@/domain/daily-reminder';
import { lobCalendarLabel } from '@/domain/lob-calendar';
import { todayInSaoPaulo } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';
import { loadSiengeLink } from '@/infrastructure/repositories/supabase/daily-report-repository';
import {
  countDailyReminderEmails,
  DailyResponsiblesUnavailableError,
  loadDailyResponsibles,
  loadPeopleByIds,
  loadWorkPeople,
  MIGRATION_0082_MESSAGE,
  setDailyResponsible,
} from '@/infrastructure/repositories/supabase/daily-responsible-repository';
import { loadLobCalendar } from '@/infrastructure/repositories/supabase/lob-repository';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** "Responsáveis pelo Diário de Obra" nas Configurações da obra (20/12/2026, modelo aprovado). Fica fora de
 * `/api/diario`, que é do módulo 3.4, porque as Configurações da obra são abertas a todos: lê quem tem a obra; marca e
 * desmarca quem tem a obra e não é Consulta (regra 1), e só se marca quem pode enviar o diário numa obra ligada ao
 * Sienge (regras 2 e 8). Sem a migração 0082 responde `available: false`. */
export async function GET(request: NextRequest) {
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  const profile = await getRouteProfile().catch(() => null);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  try {
    return NextResponse.json(await readView(workId, profile.role !== 'viewer'), { headers });
  } catch (error) {
    if (error instanceof DailyResponsiblesUnavailableError)
      return NextResponse.json({ available: false, message: MIGRATION_0082_MESSAGE } satisfies DailyResponsiblesResponse, { headers });
    logRouteError('GET /api/work-settings/diario-responsaveis', error, { actorId: profile.id, workId });
    return responseError('Não foi possível carregar os responsáveis pelo Diário de Obra.', 502);
  }
}

/** Marca ou desmarca uma pessoa; devolve a seção já atualizada. */
export async function POST(request: Request) {
  const profile = await getRouteProfile().catch(() => null);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (profile.role === 'viewer') return responseError('Seu perfil permite apenas consulta.', 403);
  let command;
  try {
    command = parseDailyResponsibleCommand(await request.json().catch(() => null));
  } catch (error) {
    return responseError(error instanceof Error ? error.message : 'Pedido inválido.', 400);
  }
  if (!profile.workIds.includes(command.workId)) return responseError('Você não tem acesso a esta obra.', 403);
  try {
    if (command.responsible) {
      const [link, [target]] = await Promise.all([loadSiengeLink(command.workId), loadPeopleByIds([command.profileId])]);
      const refusal = dailyResponsibleRefusal(command, target ?? null, link.buildingId !== null);
      if (refusal) return responseError(refusal, 400);
    }
    await setDailyResponsible(command.workId, command.profileId, command.responsible, profile.id);
    return NextResponse.json(await readView(command.workId, true), { headers });
  } catch (error) {
    if (error instanceof DailyResponsiblesUnavailableError) return responseError(MIGRATION_0082_MESSAGE, 503);
    logRouteError('POST /api/work-settings/diario-responsaveis', error, { actorId: profile.id, workId: command.workId });
    return responseError('Não foi possível gravar. Tente novamente.', 502);
  }
}

async function readView(workId: string, canEdit: boolean): Promise<DailyResponsiblesResponse> {
  const today = todayInSaoPaulo();
  const [marks, people, link, calendar] = await Promise.all([
    loadDailyResponsibles(workId),
    loadWorkPeople(workId),
    loadSiengeLink(workId),
    loadLobCalendar(workId).catch(() => undefined),
  ]);
  const known = new Set(people.map(person => person.id));
  const extra = [
    ...new Set([...marks.map(mark => mark.profileId), ...marks.flatMap(mark => (mark.createdBy ? [mark.createdBy] : []))]),
  ].filter(id => !known.has(id));
  const others = await loadPeopleByIds(extra);
  const names = new Map([...people, ...others].map(person => [person.id, person.name]));
  const reminderDay = isDailyReminderDay(today, calendar);
  const responsibleIds = marks.map(mark => mark.profileId);
  let slots: DailyReminderSlotStatus[] | null = null;
  if (reminderDay) {
    const counts = await Promise.all(DAILY_REMINDER_SLOTS.map(slot => countDailyReminderEmails(today, slot, responsibleIds)));
    slots = counts.every(count => count !== null) ? DAILY_REMINDER_SLOTS.map((slot, index) => ({ slot, ...counts[index]! })) : null;
  }
  return dailyResponsiblesView({
    workId,
    people,
    formerPeople: others.filter(person => responsibleIds.includes(person.id)),
    marks,
    names,
    siengeLinked: link.buildingId !== null,
    canEdit,
    today,
    reminderDay,
    calendarLabel: lobCalendarLabel(calendar),
    slots,
  });
}
