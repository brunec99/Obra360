import { planHeadcountFill } from '../application/use-cases/presence-commands';
import {
  blockedEntries,
  checkGroupList,
  manualFlags,
  parseGroupList,
  parsePresenceCode,
  presenceCode,
  presenceMessage,
  presenceTotals,
  referenceFromEntry,
  referenceFromWorker,
  refreshFromPortal,
  type PortalRead,
  type PresenceCopy,
  type PresenceCopyResult,
  type PresenceFlag,
  type PresenceShift,
} from '../domain/presence';
import { notifyPresence } from './email/presence-email';
import { readPortalWorkers } from './integrations/fvs/sst-workers';
import { logRouteError } from './log';
import { atrSiengeBuildingId } from '../domain/sienge-account';
import { loadSiengeLink } from './repositories/supabase/daily-report-repository';
import { loadContractorLinks } from './repositories/supabase/work-contractors-repository';
import {
  HeadcountUnavailableError,
  applyHeadcountMutationToDb,
  loadHeadcountRange,
  loadRegisteredCompanies,
} from './repositories/supabase/headcount-repository';
import {
  finalEntries,
  finishPost,
  insertPresenceCopy,
  loadPresenceRecord,
  loadRecordByCode,
  loadRecordsOfDay,
  loadWorkBasics,
  releasePost,
  savePresenceRow,
  setCopyEmailed,
  toPresenceList,
  type PostRow,
  type PresenceRecord,
} from './repositories/supabase/presence-repository';

/** O que a rota e o agendador da lista de presença (03/12/2026) fazem com o banco, o portal e a fila de e-mail. As
 * regras ficam em `domain/presence.ts` e `application/use-cases/presence-commands.ts`. */

export interface WorkContext {
  id: string;
  name: string;
  code: string;
  registered: string[];
}

export async function loadWorkContext(workId: string): Promise<WorkContext | null> {
  const [basics, registered] = await Promise.all([loadWorkBasics(workId), loadRegisteredCompanies(workId).catch(() => [] as string[])]);
  return basics ? { ...basics, registered } : null;
}

/** Os funcionários do portal da obra, já com a empresa do cadastro da obra. O portal guarda o código do Sienge da
 * ATR: obra de outra conta (Tauá, na Dreamis) casa pela sigla ou pelo nome, nunca pelo código (05/12/2026). */
export async function readPortalForWork(work: WorkContext, fresh = false): Promise<PortalRead> {
  const [siengeBuildingId, stored] = await Promise.all([
    loadSiengeLink(work.id).then(atrSiengeBuildingId, () => null),
    // Etapa 2 (10/12/2026): empresas ligadas ao Hub; sem a migração 0074, casa só pelo nome, como antes.
    loadContractorLinks(work.id).catch(() => ({ available: false, links: [] })),
  ]);
  return readPortalWorkers({ name: work.name, code: work.code, siengeBuildingId }, work.registered, { fresh, links: stored.links });
}

/** A lista da tarde só preenche a Folha do dia quando o dia não tem lista da manhã copiada. */
async function fillsHeadcount(workId: string, day: string, shift: PresenceShift): Promise<boolean> {
  if (shift === 'manha') return true;
  const morning = await loadPresenceRecord(workId, day, 'manha');
  return !morning || morning.copies.length === 0;
}

async function fillHeadcount(record: PresenceRecord, work: WorkContext, actorId: string, now: string, route: string): Promise<number> {
  try {
    if (!(await fillsHeadcount(record.row.work_id, record.row.day, record.row.shift))) return 0;
    const { entries: dayEntries } = await loadHeadcountRange(record.row.work_id, record.row.day, record.row.day);
    const mutation = planHeadcountFill({
      workId: record.row.work_id,
      day: record.row.day,
      entries: record.row.entries,
      dayEntries,
      registeredCompanies: work.registered,
      knownNames: { companies: [], roles: [] },
      actorId,
      now,
      newId: () => crypto.randomUUID(),
    });
    await applyHeadcountMutationToDb(mutation);
    return mutation.lines;
  } catch (error) {
    // A Folha do dia nunca impede a cópia: o almoxarife já tem a mensagem.
    if (!(error instanceof HeadcountUnavailableError))
      logRouteError(`${route} (Folha do dia)`, error, { workId: record.row.work_id, listId: record.row.id });
    return 0;
  }
}

/** Copiar a mensagem (regras 6, 8, 9, 10 e 11 do modelo): relê o portal, guarda a cópia, avisa por e-mail a marca à
 * mão nova que libera quem o portal não libera e preenche a Folha do dia. */
export async function copyPresence(input: {
  record: PresenceRecord;
  work: WorkContext;
  actor: { id: string; name: string };
  siteOrigin: string | undefined;
  now: string;
  route: string;
}): Promise<PresenceCopyResult> {
  const { record, work, actor, now } = input;
  const portal = await readPortalForWork(work, true);
  const entries = portal.status === 'ok' ? refreshFromPortal(record.row.entries, portal.workers) : record.row.entries;
  const readAt = portal.status === 'ok' ? portal.readAt : null;
  const previous = record.copies.at(-1)?.entries ?? null;
  const code = presenceCode(work.code, record.row.day, record.row.shift);
  const message = presenceMessage({
    workName: work.name,
    day: record.row.day,
    shift: record.row.shift,
    authorName: actor.name,
    entries,
    readAt,
    code,
    previous,
  });
  const alreadyFlagged = new Set(record.copies.flatMap(copy => copy.flagged));
  const { flags, signatures } = manualFlags(entries, alreadyFlagged);

  const row = await savePresenceRow({
    id: record.row.id,
    workId: record.row.work_id,
    day: record.row.day,
    shift: record.row.shift,
    entries,
    portalReadAt: readAt ?? record.row.portal_read_at,
    actorId: actor.id,
    now,
    baseUpdatedAt: null,
    existingId: record.row.id,
  });
  const copyId = crypto.randomUUID();
  await insertPresenceCopy({
    id: copyId,
    list_id: row.id,
    copied_at: now,
    copied_by: actor.id,
    code,
    message,
    entries,
    flagged: signatures,
    corrected: !!previous,
    emailed: 0,
  });
  const updated: PresenceRecord = { ...record, row: { ...row, entries } };

  let emailed = 0;
  if (flags.length) {
    emailed = await notifyPresence({
      origin: 'tela',
      workName: work.name,
      workId: work.id,
      day: row.day,
      shift: row.shift,
      authorName: actor.name,
      at: now,
      flags,
      totals: presenceTotals(entries),
      blocked: blockedEntries(entries).map(entry => ({ name: entry.name, company: entry.company, reason: entry.portalReason })),
      siteOrigin: input.siteOrigin,
      sourceId: copyId,
      authorId: actor.id,
      route: input.route,
    });
    if (emailed) await setCopyEmailed(copyId, emailed).catch(error => logRouteError(input.route, error, { copyId }));
  }
  const headcountLines = await fillHeadcount(updated, work, actor.id, now, input.route);
  const fresh = await loadPresenceRecord(row.work_id, row.day, row.shift);
  const list = await toPresenceList(fresh ?? updated);
  const copy: PresenceCopy = list.copies.find(item => item.id === copyId) ?? {
    id: copyId,
    at: now,
    by: actor.id,
    byName: actor.name,
    code,
    message,
    corrected: !!previous,
    emailed,
  };
  return { list, copy, message, emailed, headcountLines };
}

// ─── Conferência das listas vistas no grupo (regra 13) ──────────────────────────

const DAY_MS = 86_400_000;
const brasiliaDay = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(iso),
  );

/** Confere uma lista postada no grupo da obra e avisa por e-mail quem aparece liberado sem estar. Com o código do
 * Obra 360, compara com a cópia (e o portal para quem foi acrescentado no WhatsApp); sem código, compara com o portal
 * e liga a postagem à lista do dia, se houver. Devolve quantos e-mails entraram na fila. */
export async function checkGroupPost(post: PostRow, siteOrigin: string | undefined, route: string): Promise<number> {
  try {
    const work = await loadWorkContext(post.work_id);
    if (!work) {
      await finishPost(post.id, { listId: null, result: { withCode: false, flags: [], note: 'obra não encontrada' }, emailed: 0 });
      return 0;
    }
    const parsed = parseGroupList(post.body);
    const code = parsed.code && parsePresenceCode(parsed.code)?.code;
    const record = code ? await loadRecordByCode(work.id, code, new Date(Date.parse(post.posted_at) - 3 * DAY_MS).toISOString()) : null;
    const portal = await readPortalForWork(work);
    const workers = portal.status === 'ok' ? portal.workers.map(referenceFromWorker) : [];

    let listId: string | null = record?.row.id ?? null;
    let flags: PresenceFlag[];
    let note: string | undefined;
    if (record) {
      const copied = finalEntries(record);
      flags = checkGroupList(parsed, copied.map(referenceFromEntry), workers);
    } else if (portal.status === 'ok') {
      flags = checkGroupList(parsed, workers);
      const ofDay = await loadRecordsOfDay(work.id, brasiliaDay(post.posted_at));
      listId = ofDay.find(item => item.copies.length)?.row.id ?? null;
      if (code) note = `código ${code} não achado entre as listas copiadas`;
    } else {
      flags = [];
      note = `sem conferência: ${portal.message}`;
    }

    let emailed = 0;
    if (flags.length) {
      const copied = record ? finalEntries(record) : null;
      const authorId = record?.copies.at(-1)?.copied_by ?? null;
      emailed = await notifyPresence({
        origin: 'grupo',
        workName: work.name,
        workId: work.id,
        day: record?.row.day ?? brasiliaDay(post.posted_at),
        shift: record?.row.shift ?? null,
        authorName: post.author,
        at: post.posted_at,
        withCode: !!record,
        flags,
        totals: copied ? presenceTotals(copied) : null,
        blocked: copied
          ? blockedEntries(copied).map(entry => ({ name: entry.name, company: entry.company, reason: entry.portalReason }))
          : [],
        siteOrigin,
        sourceId: `post-${post.id}`,
        authorId,
        route,
      });
    }
    await finishPost(post.id, { listId, result: { withCode: !!record, flags, ...(note ? { note } : {}) }, emailed });
    return emailed;
  } catch (error) {
    logRouteError(route, error, { postId: post.id, workId: post.work_id });
    // Falha passageira volta para a fila; depois de 6 horas tentando, fica registrada sem conferência.
    const stale = Date.now() - Date.parse(post.received_at) > 6 * 3_600_000;
    if (stale)
      await finishPost(post.id, { listId: null, result: { withCode: false, flags: [], note: 'falha na conferência' }, emailed: 0 }).catch(
        () => undefined,
      );
    else await releasePost(post.id).catch(() => undefined);
    return 0;
  }
}
