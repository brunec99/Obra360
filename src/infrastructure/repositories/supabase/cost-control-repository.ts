import { costControlReport, snapshotSummary } from '../../../domain/cost-control';
import { COST_RULES, type CostControlReport, type CostReading, type CostSnapshotSummary } from '../../../domain/cost-control-types';
import type { LocalDate } from '../../../domain/lob';
import { todayInSaoPaulo } from '../../clock';
import { SiengeError, siengeAccountConfigured, siengeNotConfiguredMessage } from '../../integrations/sienge/client';
import { readCostReading } from '../../integrations/sienge/cost-outcome';
import { logRouteError } from '../../log';
import { getServiceClient } from './client';
import { loadSiengeLink } from './daily-report-repository';
import { loadLobForCostControl } from './lob-repository';

/** Controle de custos (aba 2.1, 19/12/2026, migração 0081): as fotos das leituras do Sienge em `cost_snapshots`, uma por
 * obra e por dia. A tela é montada NA HORA (`costControlReport`) com a Linha de Balanço atual e a última leitura: mudar
 * a ligação ou fechar uma medição muda a tela sem ler o Sienge de novo. O resumo de cada foto fica para sempre (a
 * tendência semana a semana); a leitura inteira (cerca de 1 MB no Tauá), só nas `KEEP_READINGS` mais novas.
 *
 * Ler o Sienge (`refreshCostControl`) gasta a cota diária pequena do bulk-data: no máximo uma vez por hora por obra
 * (`COST_RULES.refreshMinIntervalMs`, conferido no banco, então vale entre processos) e, no mesmo processo, dois pedidos
 * ao mesmo tempo da mesma obra viram uma leitura só.
 *
 * 22/12/2026: da Linha de Balanço vêm só as tabelas que a tela consulta (`loadLobForCostControl`: serviços, blocos,
 * medições, itens de custo e calendário), sem as linhas de base, as dependências e as fotos. */

const TABLE = 'cost_snapshots';
/** Fotos mais novas de cada obra que guardam a leitura inteira. */
export const KEEP_READINGS = 8;
/** Semanas do gráfico da tendência. */
export const HISTORY_WEEKS = 52;

export type CostSnapshotSource = 'manual' | 'semanal';

/** O que a tela 2.1 recebe. */
export interface CostControlView {
  report: CostControlReport;
  /** Resumos das fotos, da mais antiga para a mais nova (até 52). */
  history: CostSnapshotSummary[];
  readAt: string | null;
  /** A partir de quando "Atualizar do Sienge" lê de novo (uma hora depois da última leitura); nulo sem leitura. */
  nextRefreshAt: string | null;
  /** A obra está ligada a um empreendimento do Sienge (Configurações da obra). */
  siengeLinked: boolean;
}

/** Resposta de `GET /api/custos` e de `POST /api/custos/atualizar`. `canRefresh` = o papel permite ler o Sienge (o
 * papel consulta só vê); o intervalo de uma hora vem em `nextRefreshAt`. Sem a migração 0081, `available: false`. */
export type CostControlResponse = ({ available: true; canRefresh: boolean } & CostControlView) | { available: false; error: string };

export const COST_CONTROL_MIGRATION_MESSAGE =
  'Aplique a migração 0081_cost_control.sql no Supabase para usar o Controle de custos (aba 2.1).';
export const COST_CONTROL_NOT_LINKED_MESSAGE =
  'Esta obra ainda não está ligada a um empreendimento do Sienge. O administrador faz a ligação em Configurações da obra.';

export class CostControlUnavailableError extends Error {
  constructor() {
    super(COST_CONTROL_MIGRATION_MESSAGE);
    this.name = 'CostControlUnavailableError';
  }
}
export class CostControlNotLinkedError extends Error {
  constructor() {
    super(COST_CONTROL_NOT_LINKED_MESSAGE);
    this.name = 'CostControlNotLinkedError';
  }
}
/** Última leitura com menos de uma hora: `nextRefreshAt` diz quando pode ler de novo. */
export class CostRefreshTooSoonError extends Error {
  constructor(public readonly nextRefreshAt: string) {
    super('O Sienge foi lido há menos de uma hora nesta obra. A cota diária de consultas em massa é pequena: tente de novo depois.');
    this.name = 'CostRefreshTooSoonError';
  }
}

const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';
type DbError = { code?: string; message: string } | null;
function check(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code)) throw new CostControlUnavailableError();
  throw new Error(`Falha ao ${action}: ${error.message}`);
}

type Row = Record<string, unknown>;
const isObject = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);
/** A leitura gravada (é o próprio servidor que grava): confere só o formato geral, para um jsonb estranho virar
 * "sem leitura" em vez de derrubar a tela. */
function readingFrom(value: unknown): CostReading | null {
  if (!isObject(value)) return null;
  if (!Array.isArray(value.budget) || !Array.isArray(value.appropriations) || typeof value.readAt !== 'string') return null;
  return value as unknown as CostReading;
}
function summaryFrom(value: unknown): CostSnapshotSummary | null {
  if (!isObject(value) || typeof value.takenOn !== 'string' || !isObject(value.totals) || !Array.isArray(value.packages)) return null;
  return value as unknown as CostSnapshotSummary;
}
const nextRefreshOf = (readAt: string | null) =>
  readAt && Number.isFinite(Date.parse(readAt)) ? new Date(Date.parse(readAt) + COST_RULES.refreshMinIntervalMs).toISOString() : null;

/** Grava a foto do dia (uma por obra e por dia: a segunda leitura do dia substitui a primeira) e tira a leitura inteira
 * das fotos mais antigas que as `KEEP_READINGS` mais novas. A limpeza que falha vai a log e não desfaz a gravação. */
export async function saveCostSnapshot(input: {
  workId: string;
  takenOn: LocalDate;
  source: CostSnapshotSource;
  reading: CostReading;
  summary: CostSnapshotSummary;
  userId: string | null;
}): Promise<void> {
  const db = getServiceClient();
  const { error } = await db.from(TABLE).upsert(
    {
      work_id: input.workId,
      taken_on: input.takenOn,
      read_at: input.reading.readAt,
      source: input.source,
      reading: input.reading,
      summary: input.summary,
      created_by: input.userId,
    },
    { onConflict: 'work_id,taken_on' },
  );
  check(error, 'gravar a foto do controle de custos');
  const old = await db
    .from(TABLE)
    .select('id')
    .eq('work_id', input.workId)
    .not('reading', 'is', null)
    .order('taken_on', { ascending: false })
    .range(KEEP_READINGS, KEEP_READINGS + 199);
  if (old.error) {
    logRouteError('custos saveCostSnapshot', new Error(old.error.message), { workId: input.workId, step: 'listar-antigas' });
    return;
  }
  const ids = ((old.data ?? []) as { id: string }[]).map(row => row.id);
  if (!ids.length) return;
  const cleared = await db.from(TABLE).update({ reading: null }).in('id', ids);
  if (cleared.error) logRouteError('custos saveCostSnapshot', new Error(cleared.error.message), { workId: input.workId, step: 'limpar' });
}

/** Horário da última leitura da obra (sem baixar a leitura), ou nulo. */
async function latestReadAt(workId: string): Promise<string | null> {
  const { data, error } = await getServiceClient()
    .from(TABLE)
    .select('read_at')
    .eq('work_id', workId)
    .order('read_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  check(error, 'ler a última leitura do controle de custos');
  const at = (data as { read_at?: unknown } | null)?.read_at;
  return typeof at === 'string' ? new Date(at).toISOString() : null;
}

/** A última leitura do Sienge da obra, ou nulo (nunca leu, ou a migração 0081 não foi aplicada: lança
 * `CostControlUnavailableError`). */
export async function loadLatestReading(workId: string): Promise<CostReading | null> {
  const { data, error } = await getServiceClient()
    .from(TABLE)
    .select('reading')
    .eq('work_id', workId)
    .not('reading', 'is', null)
    .order('read_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  check(error, 'ler a última leitura do controle de custos');
  return readingFrom((data as { reading?: unknown } | null)?.reading);
}

/** Os resumos das últimas 52 fotos da obra, da mais antiga para a mais nova. */
export async function listSnapshotSummaries(workId: string): Promise<CostSnapshotSummary[]> {
  const { data, error } = await getServiceClient()
    .from(TABLE)
    .select('summary')
    .eq('work_id', workId)
    .order('taken_on', { ascending: false })
    .limit(HISTORY_WEEKS);
  check(error, 'ler o histórico do controle de custos');
  return ((data ?? []) as { summary?: unknown }[])
    .map(row => summaryFrom(row.summary))
    .filter((summary): summary is CostSnapshotSummary => summary !== null)
    .reverse();
}

/** As obras com pelo menos uma foto (a leitura de segunda-feira só roda nelas: a primeira leitura é sempre de alguém,
 * pelo "Atualizar do Sienge"). */
export async function listCostSnapshotWorks(): Promise<string[]> {
  const { data, error } = await getServiceClient().from(TABLE).select('work_id').limit(10_000);
  check(error, 'ler as obras do controle de custos');
  return [...new Set(((data ?? []) as { work_id: string }[]).map(row => row.work_id))].sort();
}

/** A obra já tem a foto do dia com esta origem (a leitura de segunda-feira não se repete depois de um reinício). */
export async function hasCostSnapshot(workId: string, takenOn: LocalDate, source: CostSnapshotSource): Promise<boolean> {
  const { data, error } = await getServiceClient()
    .from(TABLE)
    .select('id')
    .eq('work_id', workId)
    .eq('taken_on', takenOn)
    .eq('source', source)
    .limit(1);
  check(error, 'ler a foto do dia do controle de custos');
  return Array.isArray(data) && data.length > 0;
}

/** A tela 2.1 de uma obra: a Linha de Balanço atual, a última leitura, o histórico e a ligação com o Sienge. Sem a
 * migração 0081 lança `CostControlUnavailableError`; sem as tabelas da Linha de Balanço, `LobUnavailableError`. */
export async function loadCostControl(workId: string, today: LocalDate = todayInSaoPaulo()): Promise<CostControlView> {
  const [lob, reading, history, link] = await Promise.all([
    loadLobForCostControl(workId),
    loadLatestReading(workId),
    listSnapshotSummaries(workId),
    loadSiengeLink(workId),
  ]);
  const report = costControlReport({ lob, reading, today });
  const readAt = reading?.readAt ?? null;
  return { report, history, readAt, nextRefreshAt: nextRefreshOf(readAt), siengeLinked: link.buildingId !== null };
}

const PENDING = Symbol.for('obra360.costControlRefresh');
const pendingRefreshes = () => {
  const holder = globalThis as unknown as Record<symbol, Map<string, Promise<CostControlView>> | undefined>;
  return (holder[PENDING] ??= new Map());
};

/** Lê o Sienge da obra (orçamento atual e parcelas do contas a pagar), monta a tela, grava a foto do dia e devolve a
 * tela. Recusa, ANTES de chamar o Sienge: obra sem empreendimento ligado (`CostControlNotLinkedError`), conta sem as
 * variáveis no servidor (`SiengeError` 503), migração 0081 ausente (`CostControlUnavailableError`) e leitura com menos
 * de uma hora (`CostRefreshTooSoonError`). `userId` nulo = a leitura de segunda-feira. */
export function refreshCostControl(
  workId: string,
  userId: string | null,
  source: CostSnapshotSource,
  now: Date = new Date(),
): Promise<CostControlView> {
  const pending = pendingRefreshes();
  const running = pending.get(workId);
  if (running) return running;
  const reading = readAndSave(workId, userId, source, now).finally(() => pending.delete(workId));
  pending.set(workId, reading);
  return reading;
}

async function readAndSave(workId: string, userId: string | null, source: CostSnapshotSource, now: Date): Promise<CostControlView> {
  const link = await loadSiengeLink(workId);
  if (link.buildingId === null) throw new CostControlNotLinkedError();
  if (!siengeAccountConfigured(link.account)) throw new SiengeError(siengeNotConfiguredMessage(link.account), 503);
  const last = await latestReadAt(workId);
  const next = nextRefreshOf(last);
  if (next && Date.parse(next) > now.getTime()) throw new CostRefreshTooSoonError(next);

  const today = todayInSaoPaulo(now);
  const reading = await readCostReading(link.account, link.buildingId, today);
  const lob = await loadLobForCostControl(workId);
  const report = costControlReport({ lob, reading, today });
  const summary = snapshotSummary(report, today);
  if (!summary) throw new Error('A leitura do Sienge não gerou o resumo da foto do controle de custos.');
  await saveCostSnapshot({ workId, takenOn: today, source, reading, summary, userId });
  const history = await listSnapshotSummaries(workId);
  return { report, history, readAt: reading.readAt, nextRefreshAt: nextRefreshOf(reading.readAt), siengeLinked: true };
}
