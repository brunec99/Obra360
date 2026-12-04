import type { LocalDate } from '../../../domain/entities';
import type { PresenceEntry, PresenceFlag, PresenceShift } from '../../../domain/presence';
import { addDays } from '../../../domain/validation';
import type { PresenceSource, PresenceSourceList, PresenceSourcePost } from '../../../modules/dashboard/presence-panel';
import { getServiceClient } from './client';

/** A lista de presença (migração 0066, Histograma 2.2) para os dashboards e a Claudia (03/12/2026): SÓ LEITURA, com
 * o cliente de serviço como os demais repositórios. Lê, de uma obra e de um intervalo de dias, as listas com dia no
 * intervalo, as cópias de cada uma (sem a mensagem), as pessoas só da ÚLTIMA cópia (o que foi para o grupo), as listas
 * vistas nos grupos do WhatsApp com data no intervalo (sem o texto, só a conferência) e o último dia com lista copiada
 * até o fim do intervalo. As contas ficam em `buildPresenceBlock` (`src/modules/dashboard/presence-panel.ts`).
 *
 * Custo: cinco consultas curtas por obra; as cópias e as postagens vêm em páginas de mil (o PostgREST corta aí) e os
 * ids vão em lotes de cem nos `in`, para a URL não crescer. A gravação da lista é de outro arquivo
 * (`presence-repository.ts`); este não grava nada. */

/** Migração 0066 não aplicada: a célula do dashboard vira "indisponível" e a Claudia diz que o módulo não está no ar. */
export class PresenceDashboardUnavailableError extends Error {
  constructor() {
    super('Aplique a migração 0066_presence_lists.sql no Supabase para ver a lista de presença nos dashboards.');
    this.name = 'PresenceDashboardUnavailableError';
  }
}

const PAGE = 1000;
const IN_CHUNK = 100;
const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205' || code === 'PGRST200';
type DbError = { code?: string; message: string } | null;
function check(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code)) throw new PresenceDashboardUnavailableError();
  throw new Error(`Falha ao ${action}: ${error.message}`);
}

type Page<T> = PromiseLike<{ data: T[] | null; error: DbError }>;
/** Todas as linhas de uma consulta, de mil em mil (`range` é inclusivo). */
async function paged<T>(query: (from: number, to: number) => Page<T>, action: string): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    check(error, action);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}
const chunks = <T>(items: readonly T[], size = IN_CHUNK) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

type ListRow = { id: string; day: string; shift: PresenceShift };
type CopyRow = { id: string; list_id: string; copied_at: string; emailed: number | null; corrected: boolean | null };
type EntriesRow = { id: string; entries: unknown };
type PostRow = {
  posted_at: string;
  author: string | null;
  processed_at: string | null;
  result: { withCode?: unknown; flags?: unknown; note?: unknown } | null;
  emailed: number | null;
};

const asEntries = (value: unknown): PresenceEntry[] => (Array.isArray(value) ? (value as PresenceEntry[]) : []);
const asFlags = (value: unknown): PresenceFlag[] =>
  Array.isArray(value) ? (value as PresenceFlag[]).filter(flag => flag && typeof flag === 'object' && typeof flag.name === 'string') : [];
/** O início do dia em Brasília (UTC−3, sem horário de verão desde 2019), para filtrar `posted_at`. */
const brasiliaStart = (day: LocalDate) => `${day}T00:00:00-03:00`;

export async function loadPresenceRange(workId: string, start: LocalDate, end: LocalDate): Promise<PresenceSource> {
  const db = getServiceClient();
  const [lists, last, posts] = await Promise.all([
    paged<ListRow>(
      (from, to) =>
        db
          .from('presence_lists')
          .select('id,day,shift')
          .eq('work_id', workId)
          .gte('day', start)
          .lte('day', end)
          .order('day')
          .order('shift')
          .range(from, to) as unknown as Page<ListRow>,
      'ler as listas de presença do período',
    ),
    // O último dia com lista COPIADA até o fim do período (a obra parada é a que não tem nenhuma no período).
    db
      .from('presence_lists')
      .select('day, presence_copies!inner(id)')
      .eq('work_id', workId)
      .lte('day', end)
      .order('day', { ascending: false })
      .limit(1),
    paged<PostRow>(
      (from, to) =>
        db
          .from('presence_group_posts')
          .select('posted_at,author,processed_at,result,emailed')
          .eq('work_id', workId)
          .gte('posted_at', brasiliaStart(start))
          .lt('posted_at', brasiliaStart(addDays(end, 1)))
          .order('posted_at')
          .range(from, to) as unknown as Page<PostRow>,
      'ler as listas vistas no grupo',
    ),
  ]);
  check(last.error, 'ler a última lista de presença copiada');

  const copies: CopyRow[] = [];
  for (const ids of chunks(lists.map(list => list.id)))
    copies.push(
      ...(await paged<CopyRow>(
        (from, to) =>
          db
            .from('presence_copies')
            .select('id,list_id,copied_at,emailed,corrected')
            .in('list_id', ids)
            .order('copied_at')
            .order('id')
            .range(from, to) as unknown as Page<CopyRow>,
        'ler as cópias das listas de presença',
      )),
    );
  const byList = new Map<string, CopyRow[]>();
  for (const copy of copies) byList.set(copy.list_id, [...(byList.get(copy.list_id) ?? []), copy]);
  // Só as pessoas da última cópia de cada lista: as anteriores foram corrigidas.
  const lastCopies = [...byList.values()].map(own => own.at(-1)!.id);
  const entries = new Map<string, PresenceEntry[]>();
  for (const ids of chunks(lastCopies)) {
    const { data, error } = await db.from('presence_copies').select('id,entries').in('id', ids);
    check(error, 'ler as pessoas das listas de presença');
    for (const row of (data ?? []) as EntriesRow[]) entries.set(row.id, asEntries(row.entries));
  }

  const sourceLists: PresenceSourceList[] = lists.map(list => {
    const own = byList.get(list.id) ?? [];
    const lastCopy = own.at(-1);
    return {
      id: list.id,
      day: list.day,
      shift: list.shift,
      copies: own.map(copy => ({ copiedAt: copy.copied_at, emailed: copy.emailed ?? 0, corrected: !!copy.corrected })),
      ...(lastCopy ? { entries: entries.get(lastCopy.id) ?? [] } : {}),
    };
  });
  const sourcePosts: PresenceSourcePost[] = posts.map(post => {
    const checked = !!post.processed_at && !!post.result;
    const note = typeof post.result?.note === 'string' ? post.result.note : '';
    return {
      postedAt: post.posted_at,
      author: post.author ?? '',
      checked,
      withCode: checked ? post.result?.withCode === true : null,
      flags: checked ? asFlags(post.result?.flags) : [],
      ...(note ? { note } : {}),
      emailed: post.emailed ?? 0,
    };
  });
  const lastDay = ((last.data ?? []) as { day: string }[])[0]?.day ?? null;
  return { lists: sourceLists, posts: sourcePosts, lastDay };
}
