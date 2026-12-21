import type { SupabaseClient } from '@supabase/supabase-js';
import { dailyReminderKeyPrefix, type DailyReminderSlot } from '../../../domain/daily-reminder';
import { getServiceClient } from './client';

/** Responsáveis pelo Diário de Obra (migração 0082, 20/12/2026): quem recebe o lembrete das 10h e das 15h, por obra.
 * Fora do snapshot, como o diário. Sem a tabela, a leitura lança `DailyResponsiblesUnavailableError`: a seção das
 * Configurações responde "indisponível" e o agendador para sem derrubar nada. */

const TABLE = 'daily_report_responsibles';
const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';

export const MIGRATION_0082_MESSAGE =
  'Aplique a migração 0082_diario_responsaveis.sql no Supabase para marcar os responsáveis pelo Diário de Obra.';

export class DailyResponsiblesUnavailableError extends Error {
  constructor() {
    super(MIGRATION_0082_MESSAGE);
    this.name = 'DailyResponsiblesUnavailableError';
  }
}

export interface DailyResponsibleRow {
  workId: string;
  profileId: string;
  /** Quem marcou; nulo se o perfil foi apagado depois. */
  createdBy: string | null;
  createdAt: string;
}

type Row = { work_id: string; profile_id: string; created_by: string | null; created_at: string };
const fromRow = (row: Row): DailyResponsibleRow => ({
  workId: row.work_id,
  profileId: row.profile_id,
  createdBy: row.created_by,
  createdAt: row.created_at,
});

function check(error: { code?: string; message: string } | null, what: string): void {
  if (!error) return;
  if (missingTable(error.code)) throw new DailyResponsiblesUnavailableError();
  throw new Error(`Falha ao ${what} (${error.code ?? 'sem código'}).`);
}

/** Os responsáveis de uma obra, na ordem em que foram marcados. */
export async function loadDailyResponsibles(workId: string, client: SupabaseClient = getServiceClient()): Promise<DailyResponsibleRow[]> {
  const { data, error } = await client
    .from(TABLE)
    .select('work_id, profile_id, created_by, created_at')
    .eq('work_id', workId)
    .order('created_at', { ascending: true });
  check(error, 'ler os responsáveis pelo Diário de Obra');
  return ((data ?? []) as Row[]).map(fromRow);
}

/** Todos os responsáveis de todas as obras (o agendador lê uma vez por lembrete). */
export async function loadAllDailyResponsibles(client: SupabaseClient = getServiceClient()): Promise<DailyResponsibleRow[]> {
  const { data, error } = await client.from(TABLE).select('work_id, profile_id, created_by, created_at');
  check(error, 'ler os responsáveis pelo Diário de Obra');
  return ((data ?? []) as Row[]).map(fromRow);
}

/** De quais obras a pessoa é responsável (a Claudia e o Diário). Sem a tabela, vazio. */
export async function loadDailyResponsibleWorkIds(profileId: string, client: SupabaseClient = getServiceClient()): Promise<string[]> {
  const { data, error } = await client.from(TABLE).select('work_id').eq('profile_id', profileId);
  if (error) {
    if (missingTable(error.code)) return [];
    throw new Error(`Falha ao ler as obras de que a pessoa é responsável pelo diário (${error.code ?? 'sem código'}).`);
  }
  return ((data ?? []) as { work_id: string }[]).map(row => row.work_id);
}

/** Marca (`responsible: true`) ou desmarca. Marcar de novo quem já é responsável não muda quem marcou nem quando. */
export async function setDailyResponsible(
  workId: string,
  profileId: string,
  responsible: boolean,
  actorId: string,
  client: SupabaseClient = getServiceClient(),
): Promise<void> {
  if (responsible) {
    const { error } = await client
      .from(TABLE)
      .upsert(
        { work_id: workId, profile_id: profileId, created_by: actorId },
        { onConflict: 'work_id,profile_id', ignoreDuplicates: true },
      );
    check(error, 'marcar o responsável pelo Diário de Obra');
    return;
  }
  const { error } = await client.from(TABLE).delete().eq('work_id', workId).eq('profile_id', profileId);
  check(error, 'desmarcar o responsável pelo Diário de Obra');
}

/** Uma pessoa como a seção e o agendador precisam: papel, obras e módulos liberados. */
export interface DailyReminderPerson {
  id: string;
  name: string;
  role: string;
  workIds: string[];
  modules: string[];
}

type ProfileRow = { id: string; name: string | null; role: string | null; work_ids: string[] | null; module_access?: string[] | null };
const personOf = (row: ProfileRow): DailyReminderPerson => ({
  id: row.id,
  name: row.name ?? '',
  role: row.role ?? 'viewer',
  workIds: Array.isArray(row.work_ids) ? row.work_ids : [],
  modules: Array.isArray(row.module_access) ? row.module_access : [],
});

/** Quem tem acesso à obra (a lista da seção). Em nome, como a grade de usuários. */
export async function loadWorkPeople(workId: string, client: SupabaseClient = getServiceClient()): Promise<DailyReminderPerson[]> {
  const { data, error } = await client.from('profiles').select('id, name, role, work_ids, module_access').contains('work_ids', [workId]);
  if (error) throw new Error(`Falha ao ler as pessoas da obra (${error.code ?? 'sem código'}).`);
  return ((data ?? []) as ProfileRow[]).map(personOf).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id));
}

/** Perfis por id (os responsáveis, no agendador; quem marcou, na seção). Ids que não existem ficam de fora. */
export async function loadPeopleByIds(ids: readonly string[], client: SupabaseClient = getServiceClient()): Promise<DailyReminderPerson[]> {
  const unique = [...new Set(ids)].filter(Boolean);
  if (!unique.length) return [];
  const { data, error } = await client.from('profiles').select('id, name, role, work_ids, module_access').in('id', unique);
  if (error) throw new Error(`Falha ao ler os perfis (${error.code ?? 'sem código'}).`);
  return ((data ?? []) as ProfileRow[]).map(personOf);
}

/** Quantos lembretes de um dia e horário foram para estas pessoas e quantos a caixa já entregou (a linha "Hoje" da
 * seção). Sem a fila (0076), ou com falha na leitura, `null`: a seção só não mostra a linha. */
export async function countDailyReminderEmails(
  day: string,
  slot: DailyReminderSlot,
  userIds: readonly string[],
  client: SupabaseClient = getServiceClient(),
): Promise<{ queued: number; delivered: number } | null> {
  if (!userIds.length) return { queued: 0, delivered: 0 };
  const { data, error } = await client
    .from('outbound_emails')
    .select('status')
    .like('idempotency_key', `${dailyReminderKeyPrefix(day, slot)}%`)
    .in('to_user_id', [...userIds]);
  if (error) return null;
  const rows = (data ?? []) as { status: string }[];
  return { queued: rows.length, delivered: rows.filter(row => row.status === 'sent').length };
}
