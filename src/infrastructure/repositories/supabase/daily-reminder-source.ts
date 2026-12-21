import type { SupabaseClient } from '@supabase/supabase-js';
import type { DailyReportBrief } from '../../../domain/daily-reminder';
import type { LocalDate } from '../../../domain/long-term-plan';
import { getServiceClient } from './client';

/** Os diários que o lembrete do Diário de Obra lê (20/12/2026, regras 3 e 5 do modelo aprovado): de várias obras, os de
 * um intervalo de dias (hoje e os 7 antes), só a situação de cada um (enviado, rascunho, recusado), quando e por quem.
 * O conteúdo do diário (jornada, atividades, fotos) não interessa ao lembrete e não é lido. Quem gravou e quem enviou
 * ficam na 0059 como o id do perfil em texto (`updated_by`, `sent_by`); os nomes vêm de `profiles` numa leitura só,
 * para o e-mail dizer "rascunho salvo às 09:12 por Pedro Lima". Id que não é de perfil fica sem nome (o e-mail tira o
 * "por"). Só leitura; a falha sai só com o código, como nos outros repositórios lidos pelos agendadores. */

const REPORTS = 'daily_reports';
const COLUMNS = 'work_id, report_date, status, last_error, updated_at, updated_by, sent_at, sent_by, sienge_id';
/** Página do PostgREST (a mesma dos outros leitores por intervalo) e lotes dos filtros `in`, para a URL não crescer. */
const PAGE = 1000;
const WORK_CHUNK = 100;
const NAME_CHUNK = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Uma linha de `daily_reports` como o PostgREST devolve as colunas lidas aqui. */
export interface DailyReminderReportRow {
  work_id: string;
  report_date: string;
  status: string | null;
  last_error: string | null;
  updated_at: string | null;
  updated_by: string | null;
  sent_at: string | null;
  sent_by: string | null;
  sienge_id: number | null;
}

/** A linha do banco no formato do domínio, com os nomes já trocados. Puro. */
export function dailyReportBriefOf(row: DailyReminderReportRow, names: ReadonlyMap<string, string>): DailyReportBrief {
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? '') : '');
  const siengeId = row.sienge_id;
  return {
    date: String(row.report_date).slice(0, 10),
    status: row.status === 'sent' ? 'sent' : 'draft',
    lastError: row.last_error ?? '',
    updatedAt: row.updated_at ?? '',
    updatedByName: nameOf(row.updated_by),
    sentAt: row.sent_at ?? null,
    sentByName: nameOf(row.sent_by),
    siengeId: typeof siengeId === 'number' && Number.isInteger(siengeId) && siengeId > 0 ? siengeId : null,
  };
}

/** O nome de cada perfil pelo id. Só ids no formato de perfil vão à consulta. */
async function profileNames(ids: readonly (string | null)[], client: SupabaseClient): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === 'string' && UUID.test(id)))];
  const names = new Map<string, string>();
  for (let at = 0; at < wanted.length; at += NAME_CHUNK) {
    const { data, error } = await client
      .from('profiles')
      .select('id, name')
      .in('id', wanted.slice(at, at + NAME_CHUNK));
    if (error) throw new Error(`Falha ao ler os nomes de quem gravou os diários (${error.code ?? 'sem código'}).`);
    for (const row of (data ?? []) as { id: string; name: string | null }[]) if (row.name?.trim()) names.set(row.id, row.name.trim());
  }
  return names;
}

/** Os diários das obras de `from` a `to` (os dois inclusive), por obra e por dia. Toda obra pedida tem a sua entrada,
 * vazia quando não há diário no intervalo (todos os dias "não começado"). */
export async function loadDailyReminderReports(
  workIds: readonly string[],
  from: LocalDate,
  to: LocalDate,
  client: SupabaseClient = getServiceClient(),
): Promise<Map<string, Map<LocalDate, DailyReportBrief>>> {
  const unique = [...new Set(workIds)].filter(Boolean);
  const result = new Map<string, Map<LocalDate, DailyReportBrief>>(unique.map(id => [id, new Map()]));
  if (!unique.length) return result;
  const rows: DailyReminderReportRow[] = [];
  for (let at = 0; at < unique.length; at += WORK_CHUNK) {
    const chunk = unique.slice(at, at + WORK_CHUNK);
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await client
        .from(REPORTS)
        .select(COLUMNS)
        .in('work_id', chunk)
        .gte('report_date', from)
        .lte('report_date', to)
        .order('work_id', { ascending: true })
        .order('report_date', { ascending: true })
        .range(offset, offset + PAGE - 1);
      if (error) throw new Error(`Falha ao ler os diários das obras (${error.code ?? 'sem código'}).`);
      const page = (data ?? []) as DailyReminderReportRow[];
      rows.push(...page);
      if (page.length < PAGE) break;
    }
  }
  const names = await profileNames(
    rows.flatMap(row => [row.updated_by, row.sent_by]),
    client,
  );
  for (const row of rows) {
    const brief = dailyReportBriefOf(row, names);
    result.get(row.work_id)?.set(brief.date, brief);
  }
  return result;
}
