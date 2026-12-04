import {
  type PresenceCopy,
  type PresenceEntry,
  type PresenceFlag,
  type PresenceGroupPost,
  type PresenceList,
  type PresenceShift,
} from '../../../domain/presence';
import { getServiceClient } from './client';

/** Leitura e gravação da lista de presença (migração 0066), fora do snapshot do planejamento como o histograma. Uma
 * lista por obra, dia e turno (`presence_lists`), as cópias da mensagem (`presence_copies`) e as listas vistas nos
 * grupos pela VM (`presence_group_posts`). */

export class PresenceUnavailableError extends Error {
  constructor() {
    super('Aplique a migração 0066_presence_lists.sql no Supabase para usar a lista de presença.');
    this.name = 'PresenceUnavailableError';
  }
}
export class PresenceConflictError extends Error {
  constructor() {
    super('A lista mudou enquanto você editava (outra aba ou outra pessoa). Recarregue e confira.');
    this.name = 'PresenceConflictError';
  }
}

const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';
type DbError = { code?: string; message: string } | null;
function check(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code)) throw new PresenceUnavailableError();
  if (error.code === '23505' || error.code === '23503') throw new PresenceConflictError();
  throw new Error(`Falha ao ${action}: ${error.message}`);
}

export type ListRow = {
  id: string;
  work_id: string;
  day: string;
  shift: PresenceShift;
  entries: PresenceEntry[];
  portal_read_at: string | null;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
};
const LIST_COLUMNS = 'id,work_id,day,shift,entries,portal_read_at,created_by,updated_by,created_at,updated_at';

export type CopyRow = {
  id: string;
  list_id: string;
  copied_at: string;
  copied_by: string;
  code: string;
  message: string;
  entries: PresenceEntry[];
  flagged: string[];
  corrected: boolean;
  emailed: number;
};
const COPY_COLUMNS = 'id,list_id,copied_at,copied_by,code,message,entries,flagged,corrected,emailed';

export interface GroupPostResult {
  withCode: boolean;
  flags: PresenceFlag[];
  /** Por que a conferência não rodou (portal fora do ar, lista não achada). */
  note?: string;
}
export type PostRow = {
  id: string;
  message_id: string;
  group_jid: string;
  work_id: string;
  author: string;
  posted_at: string;
  body: string;
  received_at: string;
  processed_at: string | null;
  list_id: string | null;
  result: GroupPostResult | null;
  emailed: number;
};
const POST_COLUMNS = 'id,message_id,group_jid,work_id,author,posted_at,body,received_at,processed_at,list_id,result,emailed';

/** A lista com as cópias (do mais antigo ao mais novo) e as postagens do grupo ligadas a ela. */
export interface PresenceRecord {
  row: ListRow;
  copies: CopyRow[];
  posts: PostRow[];
}

const asEntries = (value: unknown): PresenceEntry[] => (Array.isArray(value) ? (value as PresenceEntry[]) : []);

export async function profileNames(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const { data, error } = await getServiceClient().from('profiles').select('id, name').in('id', unique);
  if (error) return new Map();
  return new Map(((data ?? []) as { id: string; name: string | null }[]).map(row => [row.id, row.name ?? '']));
}

async function recordOf(row: ListRow): Promise<PresenceRecord> {
  const db = getServiceClient();
  const [copies, posts] = await Promise.all([
    db.from('presence_copies').select(COPY_COLUMNS).eq('list_id', row.id).order('copied_at'),
    db.from('presence_group_posts').select(POST_COLUMNS).eq('list_id', row.id).order('posted_at'),
  ]);
  check(copies.error, 'ler as cópias da lista de presença');
  check(posts.error, 'ler as listas vistas no grupo');
  return {
    row: { ...row, entries: asEntries(row.entries) },
    copies: ((copies.data ?? []) as CopyRow[]).map(copy => ({
      ...copy,
      entries: asEntries(copy.entries),
      flagged: Array.isArray(copy.flagged) ? copy.flagged : [],
    })),
    posts: (posts.data ?? []) as PostRow[],
  };
}

export async function loadPresenceRecord(workId: string, day: string, shift: PresenceShift): Promise<PresenceRecord | null> {
  const { data, error } = await getServiceClient()
    .from('presence_lists')
    .select(LIST_COLUMNS)
    .eq('work_id', workId)
    .eq('day', day)
    .eq('shift', shift)
    .maybeSingle();
  check(error, 'ler a lista de presença');
  return data ? recordOf(data as ListRow) : null;
}

export async function loadPresenceRecordById(listId: string): Promise<PresenceRecord | null> {
  const { data, error } = await getServiceClient().from('presence_lists').select(LIST_COLUMNS).eq('id', listId).maybeSingle();
  check(error, 'ler a lista de presença');
  return data ? recordOf(data as ListRow) : null;
}

/** A lista da tela, com nomes de quem montou e copiou. */
export async function toPresenceList(record: PresenceRecord): Promise<PresenceList> {
  const names = await profileNames([record.row.created_by, ...record.copies.map(copy => copy.copied_by)]);
  const copies: PresenceCopy[] = record.copies.map(copy => ({
    id: copy.id,
    at: copy.copied_at,
    by: copy.copied_by,
    byName: names.get(copy.copied_by) ?? '',
    code: copy.code,
    message: copy.message,
    corrected: copy.corrected,
    emailed: copy.emailed,
  }));
  const groupPosts: PresenceGroupPost[] = record.posts
    .filter(post => post.processed_at)
    .map(post => ({
      id: post.id,
      postedAt: post.posted_at,
      author: post.author,
      withCode: !!post.result?.withCode,
      flags: post.result?.flags ?? [],
      emailed: post.emailed,
    }));
  return {
    id: record.row.id,
    workId: record.row.work_id,
    day: record.row.day,
    shift: record.row.shift,
    entries: record.row.entries,
    portalReadAt: record.row.portal_read_at,
    createdBy: record.row.created_by,
    createdByName: names.get(record.row.created_by) ?? '',
    updatedBy: record.row.updated_by,
    updatedAt: record.row.updated_at,
    copies,
    groupPosts,
  };
}

/** As pessoas como foram para o grupo: a última cópia, ou o rascunho se nunca foi copiada. */
export const finalEntries = (record: Pick<PresenceRecord, 'row' | 'copies'>): PresenceEntry[] =>
  record.copies.at(-1)?.entries ?? record.row.entries;

const SHIFT_ORDER: Record<PresenceShift, number> = { manha: 0, tarde: 1 };

/** A última lista antes deste dia e turno (para "Repetir a lista de ontem"): a tarde vem depois da manhã do mesmo dia. */
export async function loadPreviousList(
  workId: string,
  day: string,
  shift: PresenceShift,
): Promise<{ day: string; shift: PresenceShift; entries: PresenceEntry[] } | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from('presence_lists')
    .select('id,day,shift,entries')
    .eq('work_id', workId)
    .lte('day', day)
    .order('day', { ascending: false })
    .limit(6);
  check(error, 'ler a lista anterior');
  const rows = ((data ?? []) as Pick<ListRow, 'id' | 'day' | 'shift' | 'entries'>[])
    .filter(row => row.day < day || (row.day === day && SHIFT_ORDER[row.shift] < SHIFT_ORDER[shift]))
    .sort((a, b) => (a.day === b.day ? SHIFT_ORDER[b.shift] - SHIFT_ORDER[a.shift] : a.day < b.day ? 1 : -1));
  const row = rows[0];
  if (!row) return null;
  const last = await db.from('presence_copies').select('entries').eq('list_id', row.id).order('copied_at', { ascending: false }).limit(1);
  check(last.error, 'ler a lista anterior');
  const copied = ((last.data ?? []) as { entries: unknown }[])[0];
  return { day: row.day, shift: row.shift, entries: asEntries(copied ? copied.entries : row.entries) };
}

/** A função mais recente de cada pessoa do portal nas listas da obra desde `fromDay` (regra 4). */
export async function loadLastRoles(workId: string, fromDay: string): Promise<Record<string, string>> {
  const { data, error } = await getServiceClient()
    .from('presence_lists')
    .select('day,shift,entries')
    .eq('work_id', workId)
    .gte('day', fromDay)
    .order('day');
  check(error, 'ler as funções das listas');
  const roles: Record<string, string> = {};
  const rows = ((data ?? []) as Pick<ListRow, 'day' | 'shift' | 'entries'>[]).sort((a, b) =>
    a.day === b.day ? SHIFT_ORDER[a.shift] - SHIFT_ORDER[b.shift] : a.day < b.day ? -1 : 1,
  );
  for (const row of rows) for (const entry of asEntries(row.entries)) if (entry.workerId && entry.role) roles[entry.workerId] = entry.role;
  return roles;
}

/** Os dias e turnos com lista entre `fromDay` e `toDay`, para o calendário. */
export async function loadRecentLists(
  workId: string,
  fromDay: string,
  toDay: string,
): Promise<{ day: string; shift: PresenceShift; copied: boolean; present: number }[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from('presence_lists')
    .select('id,day,shift,entries')
    .eq('work_id', workId)
    .gte('day', fromDay)
    .lte('day', toDay)
    .order('day');
  check(error, 'ler as listas recentes');
  const rows = (data ?? []) as Pick<ListRow, 'id' | 'day' | 'shift' | 'entries'>[];
  if (!rows.length) return [];
  const copies = await db
    .from('presence_copies')
    .select('list_id')
    .in(
      'list_id',
      rows.map(row => row.id),
    );
  check(copies.error, 'ler as listas recentes');
  const copied = new Set(((copies.data ?? []) as { list_id: string }[]).map(copy => copy.list_id));
  return rows.map(row => ({ day: row.day, shift: row.shift, copied: copied.has(row.id), present: asEntries(row.entries).length }));
}

/** Grava o rascunho. Sem `baseUpdatedAt`, cria (já existir = conflito); com ele, só grava se ninguém gravou depois. */
export async function savePresenceRow(input: {
  id: string;
  workId: string;
  day: string;
  shift: PresenceShift;
  entries: PresenceEntry[];
  portalReadAt: string | null;
  actorId: string;
  now: string;
  baseUpdatedAt: string | null;
  existingId: string | null;
}): Promise<ListRow> {
  const db = getServiceClient();
  if (!input.existingId) {
    const { data, error } = await db
      .from('presence_lists')
      .insert({
        id: input.id,
        work_id: input.workId,
        day: input.day,
        shift: input.shift,
        entries: input.entries,
        portal_read_at: input.portalReadAt,
        created_by: input.actorId,
        updated_by: input.actorId,
        created_at: input.now,
        updated_at: input.now,
      })
      .select(LIST_COLUMNS)
      .single();
    check(error, 'criar a lista de presença');
    return data as ListRow;
  }
  let query = db
    .from('presence_lists')
    .update({ entries: input.entries, portal_read_at: input.portalReadAt, updated_by: input.actorId, updated_at: input.now })
    .eq('id', input.existingId);
  if (input.baseUpdatedAt) query = query.eq('updated_at', input.baseUpdatedAt);
  const { data, error } = await query.select(LIST_COLUMNS);
  check(error, 'gravar a lista de presença');
  const row = ((data ?? []) as ListRow[])[0];
  if (!row) throw new PresenceConflictError();
  return row;
}

export async function insertPresenceCopy(row: CopyRow): Promise<void> {
  const { error } = await getServiceClient().from('presence_copies').insert(row);
  check(error, 'guardar a cópia da lista');
}
export async function setCopyEmailed(copyId: string, emailed: number): Promise<void> {
  const { error } = await getServiceClient().from('presence_copies').update({ emailed }).eq('id', copyId);
  check(error, 'marcar o e-mail da cópia');
}

/** Apaga o rascunho que nunca foi copiado. Devolve `false` se a lista já foi copiada (fica no registro). */
export async function discardPresenceList(listId: string): Promise<boolean> {
  const db = getServiceClient();
  const copies = await db.from('presence_copies').select('id').eq('list_id', listId).limit(1);
  check(copies.error, 'conferir as cópias');
  if ((copies.data ?? []).length) return false;
  const { error } = await db.from('presence_lists').delete().eq('id', listId);
  check(error, 'apagar o rascunho');
  return true;
}

/** A obra como o Hub a reconhece (nome, sigla e empreendimento do Sienge) e o nome para as mensagens. */
export async function loadWorkBasics(workId: string): Promise<{ id: string; name: string; code: string } | null> {
  const { data, error } = await getServiceClient().from('works').select('id, name, code').eq('id', workId).maybeSingle();
  if (error) throw new Error(`Falha ao ler a obra: ${error.message}`);
  return data ? (data as { id: string; name: string; code: string }) : null;
}

/** A lista de uma obra pelo código do rodapé ("MZN-0312-M"), entre as copiadas nos últimos `days` dias. */
export async function loadRecordByCode(workId: string, code: string, sinceIso: string): Promise<PresenceRecord | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from('presence_copies')
    .select('list_id, copied_at, presence_lists!inner(work_id)')
    .eq('code', code)
    .eq('presence_lists.work_id', workId)
    .gte('copied_at', sinceIso)
    .order('copied_at', { ascending: false })
    .limit(1);
  check(error, 'achar a lista pelo código');
  const listId = ((data ?? []) as { list_id: string }[])[0]?.list_id;
  return listId ? loadPresenceRecordById(listId) : null;
}

/** As listas do dia na obra (para a postagem sem código: a lista do turno mais próximo, se houver). */
export async function loadRecordsOfDay(workId: string, day: string): Promise<PresenceRecord[]> {
  const { data, error } = await getServiceClient().from('presence_lists').select(LIST_COLUMNS).eq('work_id', workId).eq('day', day);
  check(error, 'ler as listas do dia');
  return Promise.all(((data ?? []) as ListRow[]).map(recordOf));
}

// ─── Postagens do grupo (VM) ────────────────────────────────────────────────────

/** Reserva até `limit` postagens ainda não conferidas: marca `processed_at` antes de conferir, para dois ciclos (ou dois
 * processos) não conferirem a mesma. Falha na conferência volta a postagem para a fila (`releasePost`). */
export async function claimPendingPosts(limit: number, now: string): Promise<PostRow[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from('presence_group_posts')
    .select(POST_COLUMNS)
    .is('processed_at', null)
    .order('received_at')
    .limit(limit);
  check(error, 'ler as listas vistas no grupo');
  const claimed: PostRow[] = [];
  for (const post of (data ?? []) as PostRow[]) {
    const update = await db
      .from('presence_group_posts')
      .update({ processed_at: now })
      .eq('id', post.id)
      .is('processed_at', null)
      .select('id');
    check(update.error, 'reservar a lista vista no grupo');
    if ((update.data ?? []).length) claimed.push({ ...post, processed_at: now });
  }
  return claimed;
}
export async function finishPost(id: string, input: { listId: string | null; result: GroupPostResult; emailed: number }): Promise<void> {
  const { error } = await getServiceClient()
    .from('presence_group_posts')
    .update({ list_id: input.listId, result: input.result, emailed: input.emailed })
    .eq('id', id);
  check(error, 'gravar a conferência da lista do grupo');
}
export async function releasePost(id: string): Promise<void> {
  const { error } = await getServiceClient().from('presence_group_posts').update({ processed_at: null }).eq('id', id);
  check(error, 'devolver a lista do grupo à fila');
}
