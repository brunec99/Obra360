import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { canWriteHeadcount } from '@/application/use-cases/headcount-commands';
import { parsePresenceCommand, sanitizeEntries } from '@/application/use-cases/presence-commands';
import { HEADCOUNT_READ_ONLY_MESSAGE, isIsoDate } from '@/domain/headcount';
import { isPresenceShift, type PresenceResponse, type PresenceShift } from '@/domain/presence';
import { todayInSaoPaulo } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';
import { emailSiteOrigin } from '@/infrastructure/public-origin';
import { copyPresence, loadWorkContext, readPortalForWork } from '@/infrastructure/presence-service';
import {
  PresenceConflictError,
  PresenceUnavailableError,
  discardPresenceList,
  loadLastRoles,
  loadPresenceRecord,
  loadPreviousList,
  loadRecentLists,
  savePresenceRow,
  toPresenceList,
} from '@/infrastructure/repositories/supabase/presence-repository';

export const runtime = 'nodejs';
const ROUTE = '/api/histograma/presenca';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

const addDays = (day: string, days: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/** Lista de presença do Histograma (03/12/2026). `GET ?workId=&day=&shift=`: a lista do dia e turno, a anterior (para
 * "Repetir a lista de ontem"), os funcionários do portal com a marca de cada um, a função mais recente de cada pessoa
 * e os dias com lista. Quem tem o módulo histograma vê; quem lança (não é do papel consulta) edita. */
export async function GET(request: NextRequest) {
  const gate = await requireModuleAccess('histograma');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  const params = request.nextUrl.searchParams;
  const workId = params.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  const today = todayInSaoPaulo();
  const day = params.get('day') || today;
  if (!isIsoDate(day) || day > today) return responseError('Data inválida.', 400);
  const shiftParam = params.get('shift') || 'manha';
  if (!isPresenceShift(shiftParam)) return responseError('Turno inválido.', 400);
  const shift: PresenceShift = shiftParam;

  try {
    // As leituras da lista não dependem da obra e saem junto com ela (22/12/2026); só o portal espera a obra, de
    // quem precisa do nome e da sigla. A obra continua sendo conferida primeiro ("não encontrada" e a falha dela
    // vêm antes de qualquer outra); o `catch` vazio só evita rejeição sem tratamento quando a resposta sai por ali.
    const workRead = loadWorkContext(workId);
    const reads = Promise.all([
      loadPresenceRecord(workId, day, shift),
      loadPreviousList(workId, day, shift),
      loadLastRoles(workId, addDays(today, -60)),
      loadRecentLists(workId, addDays(today, -14), today),
      workRead.then(found => (found ? readPortalForWork(found) : null)),
    ]);
    reads.catch(() => undefined);
    const work = await workRead;
    if (!work) return responseError('Obra não encontrada.', 404);
    const [record, previous, lastRoles, recent, portal] = await reads;
    // O portal só volta nulo sem a obra, caso já respondido acima; a conferência é para o tipo.
    if (!portal) return responseError('Obra não encontrada.', 404);
    const body: PresenceResponse = {
      available: true,
      canEdit: canWriteHeadcount(profile),
      list: record ? await toPresenceList(record) : null,
      previous,
      portal,
      lastRoles,
      recent,
    };
    return NextResponse.json(body, { headers });
  } catch (error) {
    if (error instanceof PresenceUnavailableError) return NextResponse.json({ available: false } satisfies PresenceResponse, { headers });
    logRouteError(`GET ${ROUTE}`, error, { actorId: profile.id, workId });
    return responseError('Não foi possível carregar a lista de presença.', 502);
  }
}

/** `POST ?workId=` com `PresenceCommand`: `save` grava o rascunho (as marcas o servidor refaz pelo portal), `copy`
 * guarda a cópia e devolve a mensagem (com e-mail e Folha do dia), `discard` apaga o rascunho nunca copiado. */
export async function POST(request: NextRequest) {
  const gate = await requireModuleAccess('histograma');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!canWriteHeadcount(profile)) return responseError(HEADCOUNT_READ_ONLY_MESSAGE, 403);
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);

  const today = todayInSaoPaulo();
  let command;
  try {
    command = parsePresenceCommand(await request.json().catch(() => null), today);
  } catch (error) {
    return responseError(error instanceof Error ? error.message : 'Comando inválido.', 400);
  }
  const actor = { id: profile.id, name: profile.name };
  const now = new Date().toISOString();

  try {
    // A obra e a lista do dia saem juntas (22/12/2026); a obra continua sendo conferida primeiro.
    const workRead = loadWorkContext(workId);
    const recordRead = loadPresenceRecord(workId, command.day, command.shift);
    recordRead.catch(() => undefined);
    const work = await workRead;
    if (!work) return responseError('Obra não encontrada.', 404);
    const record = await recordRead;

    if (command.type === 'save') {
      if (record && command.baseUpdatedAt && record.row.updated_at !== command.baseUpdatedAt) throw new PresenceConflictError();
      if (!record && command.baseUpdatedAt) throw new PresenceConflictError();
      const portal = await readPortalForWork(work);
      let entries;
      try {
        entries = sanitizeEntries(command.entries, {
          workers: portal.status === 'ok' ? portal.workers : null,
          stored: record?.row.entries ?? [],
          actor,
          now,
        });
      } catch (error) {
        return responseError(error instanceof Error ? error.message : 'Lista inválida.', 400);
      }
      await savePresenceRow({
        id: record?.row.id ?? crypto.randomUUID(),
        workId,
        day: command.day,
        shift: command.shift,
        entries,
        portalReadAt: portal.status === 'ok' ? portal.readAt : (record?.row.portal_read_at ?? null),
        actorId: actor.id,
        now,
        baseUpdatedAt: record ? record.row.updated_at : null,
        existingId: record?.row.id ?? null,
      });
      const saved = await loadPresenceRecord(workId, command.day, command.shift);
      if (!saved) throw new PresenceConflictError();
      return NextResponse.json({ list: await toPresenceList(saved) }, { headers });
    }

    if (command.type === 'copy') {
      if (!record || !record.row.entries.length) return responseError('A lista está vazia: marque quem está na obra antes de copiar.', 400);
      const result = await copyPresence({ record, work, actor, siteOrigin: emailSiteOrigin(), now, route: `POST ${ROUTE}` });
      return NextResponse.json(result, { headers });
    }

    // discard
    if (!record) return NextResponse.json({ ok: true }, { headers });
    if (!(await discardPresenceList(record.row.id)))
      return responseError('Esta lista já foi copiada e fica no registro. Corrija e copie de novo.', 409);
    return NextResponse.json({ ok: true }, { headers });
  } catch (error) {
    if (error instanceof PresenceUnavailableError) return responseError(error.message, 503);
    if (error instanceof PresenceConflictError) return responseError(error.message, 409);
    logRouteError(`POST ${ROUTE}`, error, { actorId: profile.id, workId, type: command.type });
    return responseError('Não foi possível gravar a lista de presença. Tente novamente.', 502);
  }
}
