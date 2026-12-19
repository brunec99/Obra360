import type { CostSnapshotSummary } from '../../../domain/cost-control-types';
import type { LocalDate } from '../../../domain/lob';
import type { CostSnapshotPair, CostSnapshotRef } from '../../../modules/dashboard/cost-control-block';
import { CostControlUnavailableError } from './cost-control-repository';
import { getServiceClient } from './client';

/** As fotos do Controle de custos (aba 2.1, migração 0081) para os dashboards, o resumo semanal e a Claudia
 * (19/12/2026): de cada obra pedida, a última foto até uma data e a anterior a ela, sem a leitura inteira do Sienge
 * (cerca de 1 MB por foto numa obra como o Tauá). Duas consultas para todas as obras: a primeira só com dia e id de
 * cada foto até a data (no máximo `MAX_ROWS` linhas leves), a segunda com o resumo das duas mais novas de cada obra.
 * Quem chama já conferiu as obras e o módulo `custos` da pessoa. Sem a migração 0081, `CostControlUnavailableError`. */

/** Linhas leves lidas na primeira consulta (52 semanas × 40 obras cabem com folga). */
const MAX_ROWS = 5000;

const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';
type DbError = { code?: string; message: string } | null;
function check(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code)) throw new CostControlUnavailableError();
  throw new Error(`Falha ao ${action}: ${error.message}`);
}

type Row = Record<string, unknown>;
const isObject = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);
/** O resumo gravado (é o próprio servidor que grava): confere só o formato geral, para um jsonb estranho virar "sem
 * foto" em vez de derrubar o quadro. */
function summaryFrom(value: unknown): CostSnapshotSummary | null {
  if (!isObject(value) || typeof value.takenOn !== 'string' || !isObject(value.totals) || !Array.isArray(value.packages)) return null;
  if (!isObject(value.indirect)) return null;
  return value as unknown as CostSnapshotSummary;
}

interface IdRow {
  id: string;
  work_id: string;
  taken_on: string;
}

/** Das linhas (já em ordem do dia mais novo para o mais velho), as duas mais novas de cada obra. Puro. */
export function latestTwoByWork(rows: readonly IdRow[]): Map<string, string[]> {
  const byWork = new Map<string, string[]>();
  for (const row of rows) {
    const ids = byWork.get(row.work_id) ?? [];
    if (ids.length < 2) ids.push(row.id);
    byWork.set(row.work_id, ids);
  }
  return byWork;
}

/** A última foto de cada obra com `taken_on` até `until` (inclusive) e a anterior a ela. Obra sem foto até a data fica
 * fora do mapa. */
export async function listLatestCostSnapshots(workIds: readonly string[], until: LocalDate): Promise<Map<string, CostSnapshotPair>> {
  const ids = [...new Set(workIds)];
  if (!ids.length) return new Map();
  const db = getServiceClient();
  const light = await db
    .from('cost_snapshots')
    .select('id, work_id, taken_on')
    .in('work_id', ids)
    .lte('taken_on', until)
    .order('taken_on', { ascending: false })
    .limit(MAX_ROWS);
  check(light.error, 'ler as fotos do controle de custos');
  const picked = latestTwoByWork((light.data ?? []) as IdRow[]);
  const wanted = [...picked.values()].flat();
  if (!wanted.length) return new Map();
  const full = await db.from('cost_snapshots').select('id, work_id, taken_on, read_at, source, summary').in('id', wanted);
  check(full.error, 'ler os resumos do controle de custos');
  const byId = new Map<string, CostSnapshotRef>();
  for (const row of (full.data ?? []) as Row[]) {
    const summary = summaryFrom(row.summary);
    if (!summary || typeof row.id !== 'string' || typeof row.taken_on !== 'string' || typeof row.read_at !== 'string') continue;
    byId.set(row.id, {
      takenOn: row.taken_on.slice(0, 10),
      readAt: new Date(row.read_at).toISOString(),
      source: row.source === 'semanal' ? 'semanal' : 'manual',
      summary,
    });
  }
  const result = new Map<string, CostSnapshotPair>();
  for (const [workId, [latestId, previousId]] of picked) {
    const latest = byId.get(latestId);
    if (!latest) continue;
    const previous = previousId ? byId.get(previousId) : undefined;
    result.set(workId, { latest, ...(previous ? { previous } : {}) });
  }
  return result;
}
