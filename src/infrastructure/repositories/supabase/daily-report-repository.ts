import {
  DAILY_BUCKET,
  dailyPhotoPaths,
  dailyPreviousOf,
  type DailyCompanyLink,
  type DailyDaySummary,
  type DailyLocal,
  type DailyPhoto,
  type DailyPhotoSiengeStatus,
  type DailyPhotoView,
  type DailyPresenceSummary,
  type DailyPrevious,
  type DailyReport,
  type DailyReportMutation,
  type DailyReportPlanData,
  type DailySupport,
} from '../../../domain/daily-report';
import {
  DEFAULT_SIENGE_ACCOUNT,
  siengeCrewMode,
  toSiengeAccount,
  type SiengeAccount,
  type SiengeLink,
} from '../../../domain/sienge-account';
import { WILDCARD_CREW_KEY, type SiengeCrewLine } from '../../../domain/sienge-daily-report';
import { logRouteError } from '../../log';
import { getServiceClient } from './client';
import { clearUnlinkedCompany } from './sienge-unlinked-repository';

/** Leitura e gravação do Diário de Obra (migração 0059). Mesmo desenho do histograma
 * (`headcount-repository.ts`): fora do snapshot do planejamento, cada comando grava só o que mudou. O diário
 * é uma linha com versão (`version`): toda atualização leva `where version = <lida>` e, sem linha afetada,
 * vira conflito — nunca upsert, para a gravação de quem leu uma versão antiga não passar por cima.
 * A mão de obra é o histograma (`headcount_entries`): o diário só lê (desde 04/12/2026 quem grava é a lista de
 * presença do Histograma, pelo repositório dele). */

const REPORTS = 'daily_reports';
const PHOTOS = 'daily_report_photos';
const LINKS = 'sienge_crew_links';
const SIGNED_URL_SECONDS = 60 * 60;
const SIGN_BATCH = 200;
/** Leitura por intervalo dos dashboards (`loadDailyRange`): página do PostgREST e lote de ids no filtro de fotos. */
const RANGE_PAGE = 1000;
const PHOTO_ID_BATCH = 100;

/** Migração 0059 não aplicada: o módulo responde "indisponível" em vez de erro. Também a 0067 (contas do Sienge),
 * quando a obra é de outra conta: aí com `MIGRATION_0067_MESSAGE`. */
export class DailyReportUnavailableError extends Error {
  constructor(message = 'Aplique a migração 0059_daily_report.sql no Supabase para usar o Diário de Obra.') {
    super(message);
    this.name = 'DailyReportUnavailableError';
  }
}
/** A obra é de uma conta do Sienge que não é a ATR, mas as migrações das contas do Sienge (0067, as colunas, e 0068,
 * a conta nas chaves) não foram aplicadas. */
export const MIGRATION_0067_MESSAGE =
  'Aplique as migrações 0067_sienge_accounts.sql e 0068_sienge_account_keys.sql no Supabase para usar o Sienge da Dreamis no diário.';
/** Outra gravação chegou antes (versão antiga, diário do dia já criado, linha apagada no meio tempo). */
export class DailyReportConflictError extends Error {
  constructor(message = 'O diário mudou enquanto você editava. Recarregue a página e tente de novo.') {
    super(message);
    this.name = 'DailyReportConflictError';
  }
}

const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';
/** 42703 = coluna inexistente no Postgres; PGRST204 = coluna fora do cache de esquema do PostgREST. */
const missingColumn = (code?: string) => code === '42703' || code === 'PGRST204';
type DbError = { code?: string; message: string } | null;
function check(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code) || missingColumn(error.code)) throw new DailyReportUnavailableError();
  // 23505: já existe diário da obra no dia (ou a foto já foi registrada); 23503: obra, diário ou local excluído.
  if (error.code === '23505' || error.code === '23503') throw new DailyReportConflictError();
  throw new Error(`Falha ao ${action}: ${error.message}`);
}

/* ---------- linhas ---------- */

type ReportRow = {
  id: string;
  work_id: string;
  report_date: string;
  status: DailyReport['status'];
  shifts: DailyReport['shifts'] | null;
  rainfall: number | string | null;
  notes: string;
  tasks: DailyReport['tasks'] | null;
  events: DailyReport['events'] | null;
  equipments: DailyReport['equipments'] | null;
  sienge_building_id: number | null;
  sienge_id: number | null;
  sent_at: string | null;
  sent_by: string | null;
  last_error: string;
  version: number;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
};
const REPORT_COLUMNS =
  'id,work_id,report_date,status,shifts,rainfall,notes,tasks,events,equipments,sienge_building_id,sienge_id,sent_at,sent_by,last_error,version,created_by,created_at,updated_by,updated_at';

export const dailyReportFromRow = (r: ReportRow): DailyReport => ({
  id: r.id,
  workId: r.work_id,
  date: r.report_date,
  status: r.status,
  shifts: Array.isArray(r.shifts) ? r.shifts : [],
  // `numeric` chega como texto pelo PostgREST em alguns casos.
  rainfall: r.rainfall === null || r.rainfall === '' ? null : Number(r.rainfall),
  notes: r.notes ?? '',
  tasks: Array.isArray(r.tasks) ? r.tasks : [],
  events: Array.isArray(r.events) ? r.events : [],
  equipments: Array.isArray(r.equipments) ? r.equipments : [],
  siengeBuildingId: r.sienge_building_id,
  siengeId: r.sienge_id,
  sentAt: r.sent_at,
  sentBy: r.sent_by,
  lastError: r.last_error ?? '',
  version: r.version,
  createdBy: r.created_by,
  createdAt: r.created_at,
  updatedBy: r.updated_by,
  updatedAt: r.updated_at,
});
export const dailyReportToRow = (d: DailyReport): ReportRow => ({
  id: d.id,
  work_id: d.workId,
  report_date: d.date,
  status: d.status,
  shifts: d.shifts,
  rainfall: d.rainfall,
  notes: d.notes,
  tasks: d.tasks,
  events: d.events,
  equipments: d.equipments,
  sienge_building_id: d.siengeBuildingId,
  sienge_id: d.siengeId,
  sent_at: d.sentAt,
  sent_by: d.sentBy,
  last_error: d.lastError,
  version: d.version,
  created_by: d.createdBy,
  created_at: d.createdAt,
  updated_by: d.updatedBy,
  updated_at: d.updatedAt,
});

type PhotoRow = {
  id: string;
  report_id: string;
  work_id: string;
  storage_path: string;
  thumb_path: string;
  description: string;
  local_id: string | null;
  show_in_reports: boolean;
  sienge_status: DailyPhotoSiengeStatus;
  sienge_error: string;
  created_by: string;
  created_at: string;
};
const PHOTO_COLUMNS =
  'id,report_id,work_id,storage_path,thumb_path,description,local_id,show_in_reports,sienge_status,sienge_error,created_by,created_at';

export const dailyPhotoFromRow = (r: PhotoRow): DailyPhoto => ({
  id: r.id,
  reportId: r.report_id,
  workId: r.work_id,
  storagePath: r.storage_path,
  thumbPath: r.thumb_path,
  description: r.description ?? '',
  localId: r.local_id,
  showInReports: r.show_in_reports,
  siengeStatus: r.sienge_status,
  siengeError: r.sienge_error ?? '',
  createdBy: r.created_by,
  createdAt: r.created_at,
});
export const dailyPhotoToRow = (p: DailyPhoto): PhotoRow => ({
  id: p.id,
  report_id: p.reportId,
  work_id: p.workId,
  storage_path: p.storagePath,
  thumb_path: p.thumbPath,
  description: p.description,
  local_id: p.localId,
  show_in_reports: p.showInReports,
  sienge_status: p.siengeStatus,
  sienge_error: p.siengeError,
  created_by: p.createdBy,
  created_at: p.createdAt,
});

/* ---------- leituras ---------- */

/** As fotos de um diário, na ordem em que entraram. */
async function loadPhotos(reportId: string): Promise<DailyPhoto[]> {
  const { data, error } = await getServiceClient()
    .from(PHOTOS)
    .select(PHOTO_COLUMNS)
    .eq('report_id', reportId)
    .order('created_at')
    .order('id');
  check(error, 'ler as fotos do diário');
  return ((data ?? []) as PhotoRow[]).map(dailyPhotoFromRow);
}

/** O diário da obra no dia (nulo se ainda não existe) e as fotos dele. */
export async function loadDailyReport(workId: string, date: string): Promise<{ report: DailyReport | null; photos: DailyPhoto[] }> {
  const { data, error } = await getServiceClient()
    .from(REPORTS)
    .select(REPORT_COLUMNS)
    .eq('work_id', workId)
    .eq('report_date', date)
    .maybeSingle();
  check(error, 'ler o diário');
  if (!data) return { report: null, photos: [] };
  const report = dailyReportFromRow(data as ReportRow);
  return { report, photos: await loadPhotos(report.id) };
}

/** O diário pelo id, com as fotos; nulo se não existe. */
export async function loadDailyReportById(id: string): Promise<{ report: DailyReport; photos: DailyPhoto[] } | null> {
  const { data, error } = await getServiceClient().from(REPORTS).select(REPORT_COLUMNS).eq('id', id).maybeSingle();
  check(error, 'ler o diário');
  if (!data) return null;
  return { report: dailyReportFromRow(data as ReportRow), photos: await loadPhotos(id) };
}

/** A obra de um diário, ou null se ele não existe: a rota confere o acesso antes de gravar. */
export async function findReportWorkId(id: string): Promise<string | null> {
  const { data, error } = await getServiceClient().from(REPORTS).select('work_id').eq('id', id).maybeSingle();
  check(error, 'localizar o diário');
  return (data as { work_id: string } | null)?.work_id ?? null;
}

/** Uma foto e a obra dela, ou null se não existe. */
export async function findPhoto(photoId: string): Promise<{ photo: DailyPhoto; workId: string } | null> {
  const { data, error } = await getServiceClient().from(PHOTOS).select(PHOTO_COLUMNS).eq('id', photoId).maybeSingle();
  check(error, 'localizar a foto');
  if (!data) return null;
  const photo = dailyPhotoFromRow(data as PhotoRow);
  return { photo, workId: photo.workId };
}

/** Os locais da obra (cadastro da Linha de Balanço), na ordem do cadastro, com o código do Sienge.
 * Sem a migração 0038 (não há cadastro de locais) a lista vem vazia. */
export async function loadDailyLocals(workId: string): Promise<DailyLocal[]> {
  const { data, error } = await getServiceClient()
    .from('lob_locals')
    .select('id,name,sienge_site_id')
    .eq('work_id', workId)
    .order('order_index')
    .order('name');
  if (error && missingTable(error.code)) return [];
  check(error, 'ler os locais da obra');
  return ((data ?? []) as { id: string; name: string; sienge_site_id: number | null }[]).map(row => ({
    id: row.id,
    name: row.name,
    siengeSiteId: row.sienge_site_id,
  }));
}

/** O que o planejador de comandos precisa. O alvo é o diário do comando (`reportId`), o diário da foto
 * (`photoId`) ou o do dia (`date`); sem nenhum (ligações e código de usuário), só os locais. */
export async function loadDailyPlanData(
  workId: string,
  target: { date?: string; reportId?: string; photoId?: string } = {},
): Promise<DailyReportPlanData> {
  const loadTarget = async (): Promise<{ report: DailyReport | null; photos: DailyPhoto[] }> => {
    const none = { report: null, photos: [] };
    if (target.photoId) {
      const found = await findPhoto(target.photoId);
      if (!found || found.workId !== workId) return none;
      return (await loadDailyReportById(found.photo.reportId)) ?? none;
    }
    if (target.reportId) {
      const found = await loadDailyReportById(target.reportId);
      return found && found.report.workId === workId ? found : none;
    }
    if (target.date) return loadDailyReport(workId, target.date);
    return none;
  };
  const [current, locals] = await Promise.all([loadTarget(), loadDailyLocals(workId)]);
  return { report: current.report, photos: current.photos, localIds: locals.map(local => local.id) };
}

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Datas dos diários já enviados ao Sienge, para o histograma (2.2) avisar que mexer no efetivo desses dias
 * não muda o que foi ao Sienge. Sem a migração 0059 devolve vazio: o histograma não depende do diário. */
export async function loadSentDailyDates(workId: string): Promise<string[]> {
  const { data, error } = await getServiceClient().from(REPORTS).select('report_date').eq('work_id', workId).eq('status', 'sent');
  if (error) return [];
  return ((data ?? []) as { report_date: string }[]).map(row => row.report_date);
}

/** Os diários da obra nos `days` dias até `untilDate` (inclusive), do mais novo para o mais antigo, com a
 * contagem de fotos e de fotos que ainda não foram ao Sienge. */
export async function loadDailyDays(workId: string, untilDate: string, days = 60): Promise<DailyDaySummary[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from(REPORTS)
    .select('id,report_date,status,sienge_id')
    .eq('work_id', workId)
    .lte('report_date', untilDate)
    .gte('report_date', addDays(untilDate, -(days - 1)))
    .order('report_date', { ascending: false });
  check(error, 'ler os diários da obra');
  const rows = (data ?? []) as { id: string; report_date: string; status: DailyReport['status']; sienge_id: number | null }[];
  if (!rows.length) return [];
  const photos = await db
    .from(PHOTOS)
    .select('report_id,sienge_status')
    .in(
      'report_id',
      rows.map(row => row.id),
    );
  check(photos.error, 'ler as fotos dos diários');
  const count = new Map<string, { photos: number; pending: number }>();
  for (const photo of (photos.data ?? []) as { report_id: string; sienge_status: DailyPhotoSiengeStatus }[]) {
    const entry = count.get(photo.report_id) ?? { photos: 0, pending: 0 };
    entry.photos += 1;
    if (photo.sienge_status !== 'sent') entry.pending += 1;
    count.set(photo.report_id, entry);
  }
  return rows.map(row => ({
    date: row.report_date,
    status: row.status,
    siengeId: row.sienge_id,
    photos: count.get(row.id)?.photos ?? 0,
    photosPending: count.get(row.id)?.pending ?? 0,
  }));
}

/** Quantos diários anteriores a leitura de `loadDailyPrevious` olha: basta para achar o último com
 * equipamento e a jornada de cada turno sem trazer a obra inteira. */
const PREVIOUS_LOOKBACK = 20;

/** O que o diário de `date` aproveita dos anteriores da obra (14/12/2026): os equipamentos do último diário que
 * teve equipamento ("Copiar anterior") e a jornada de cada turno (sugestão do diário novo). Só lê. */
export async function loadDailyPrevious(workId: string, date: string): Promise<DailyPrevious> {
  const { data, error } = await getServiceClient()
    .from(REPORTS)
    .select('report_date,shifts,equipments')
    .eq('work_id', workId)
    .lt('report_date', date)
    .order('report_date', { ascending: false })
    .limit(PREVIOUS_LOOKBACK);
  check(error, 'ler os diários anteriores');
  return dailyPreviousOf(
    ((data ?? []) as { report_date: string; shifts: unknown; equipments: unknown }[]).map(row => ({
      date: row.report_date,
      shifts: Array.isArray(row.shifts) ? row.shifts : [],
      equipments: Array.isArray(row.equipments) ? row.equipments : [],
    })),
  );
}

/** Dashboards (01/12/2026, Diário de Obra no Dashboard geral): os diários com data de `from` a `to`, as fotos
 * deles (só o diário e a situação no Sienge) e, em consultas de uma linha, o último dia com diário e o último com
 * diário enviado até `to` (`null` = nenhum), sem trazer a obra inteira. Sem a migração 0059, lança
 * `DailyReportUnavailableError`. */
export async function loadDailyRange(
  workId: string,
  from: string,
  to: string,
): Promise<{
  reports: DailyReport[];
  photos: Pick<DailyPhoto, 'reportId' | 'siengeStatus'>[];
  lastDay: string | null;
  lastSentDay: string | null;
  /** A mão de obra como foi no envio, por diário enviado (0077, 14/12/2026). Só os que têm a foto; sem a coluna, vazio. */
  sentCrews: Record<string, SiengeCrewLine[]>;
}> {
  const db = getServiceClient();
  const lastOf = async (sentOnly: boolean): Promise<string | null> => {
    let query = db.from(REPORTS).select('report_date').eq('work_id', workId).lte('report_date', to);
    if (sentOnly) query = query.eq('status', 'sent');
    const { data, error } = await query.order('report_date', { ascending: false }).limit(1);
    check(error, 'ler os diários da obra');
    return ((data ?? []) as { report_date: string }[])[0]?.report_date ?? null;
  };
  const [lastDay, lastSentDay] = await Promise.all([lastOf(false), lastOf(true)]);
  if (!lastDay || lastDay < from) return { reports: [], photos: [], lastDay, lastSentDay, sentCrews: {} };
  // Um diário por dia: um ano de obra são uns 365. A página de 1000 é a mesma dos outros leitores por intervalo.
  const rows: ReportRow[] = [];
  for (let at = 0; ; at += RANGE_PAGE) {
    const { data, error } = await db
      .from(REPORTS)
      .select(REPORT_COLUMNS)
      .eq('work_id', workId)
      .gte('report_date', from)
      .lte('report_date', to)
      .order('report_date')
      .order('id')
      .range(at, at + RANGE_PAGE - 1);
    check(error, 'ler os diários da obra');
    rows.push(...((data ?? []) as ReportRow[]));
    if ((data ?? []).length < RANGE_PAGE) break;
  }
  const reports = rows.map(dailyReportFromRow);
  // Fotos em lotes de ids (o filtro `in` vai na URL) e, dentro de cada lote, paginadas: até 30 por diário.
  const photos: Pick<DailyPhoto, 'reportId' | 'siengeStatus'>[] = [];
  const ids = reports.map(report => report.id);
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += PHOTO_ID_BATCH) batches.push(ids.slice(i, i + PHOTO_ID_BATCH));
  const loadBatch = async (batch: string[]) => {
    const found: { report_id: string; sienge_status: DailyPhotoSiengeStatus }[] = [];
    for (let at = 0; ; at += RANGE_PAGE) {
      const { data, error } = await db
        .from(PHOTOS)
        .select('report_id,sienge_status')
        .in('report_id', batch)
        .order('id')
        .range(at, at + RANGE_PAGE - 1);
      check(error, 'ler as fotos dos diários');
      found.push(...((data ?? []) as typeof found));
      if ((data ?? []).length < RANGE_PAGE) break;
    }
    return found;
  };
  for (const batch of await Promise.all(batches.map(loadBatch)))
    for (const row of batch) photos.push({ reportId: row.report_id, siengeStatus: row.sienge_status });
  return { reports, photos, lastDay, lastSentDay, sentCrews: await loadSentCrewsRange(workId, from, to) };
}

/** As fotos da mão de obra no envio dos diários enviados do intervalo. Leitura à parte de `REPORT_COLUMNS`, para o
 * resto funcionar antes da 0077 (sem a coluna, vazio). */
async function loadSentCrewsRange(workId: string, from: string, to: string): Promise<Record<string, SiengeCrewLine[]>> {
  const found: Record<string, SiengeCrewLine[]> = {};
  const db = getServiceClient();
  for (let at = 0; ; at += RANGE_PAGE) {
    const { data, error } = await db
      .from(REPORTS)
      .select('id,sent_crews')
      .eq('work_id', workId)
      .eq('status', 'sent')
      .not('sent_crews', 'is', null)
      .gte('report_date', from)
      .lte('report_date', to)
      .order('id')
      .range(at, at + RANGE_PAGE - 1);
    if (error) {
      if (!missingColumn(error.code)) logRouteError('daily-report loadSentCrewsRange', error, { workId });
      return {};
    }
    for (const row of (data ?? []) as { id: string; sent_crews: unknown }[]) {
      const lines = parseSentCrews(row.sent_crews);
      if (lines) found[row.id] = lines;
    }
    if ((data ?? []).length < RANGE_PAGE) break;
  }
  return found;
}

/** As ligações com o Sienge de uma conta (valem para todas as obras dessa conta): empresa → tipo de equipe na ATR,
 * função → insumo de mão de obra na Dreamis. Antes da migração 0067 só existem as da ATR. */
export async function loadCompanyLinks(account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT): Promise<DailyCompanyLink[]> {
  const db = getServiceClient();
  let read = await db.from(LINKS).select('company_key,company,crew_type_id').eq('sienge_account', account).order('company');
  if (read.error && missingColumn(read.error.code)) {
    if (account !== DEFAULT_SIENGE_ACCOUNT) return [];
    read = await db.from(LINKS).select('company_key,company,crew_type_id').order('company');
  }
  const { data, error } = read;
  check(error, 'ler as ligações de empresa com o Sienge');
  return ((data ?? []) as { company_key: string; company: string; crew_type_id: number }[]).map(row => ({
    companyKey: row.company_key,
    company: row.company,
    crewTypeId: row.crew_type_id,
  }));
}

/** As listas de presença do dia (manhã e tarde), com as pessoas e a hora da última mudança (14/12/2026, regra 12 do
 * modelo "empresa sem ligação"): a conferência do envio mostra, para quem envia ver se a lista da tarde já entrou.
 * Sem a tabela (antes da 0066) ou com erro, vazio: é só informação. */
export async function loadPresenceSummary(workId: string, date: string): Promise<DailyPresenceSummary[]> {
  const { data, error } = await getServiceClient()
    .from('presence_lists')
    .select('shift,entries,updated_at')
    .eq('work_id', workId)
    .eq('day', date);
  if (error) {
    if (!missingTable(error.code) && !missingColumn(error.code)) logRouteError('daily-report loadPresenceSummary', error, { workId, date });
    return [];
  }
  return ((data ?? []) as { shift: string; entries: unknown; updated_at: string }[])
    .filter(
      (row): row is { shift: 'manha' | 'tarde'; entries: unknown; updated_at: string } => row.shift === 'manha' || row.shift === 'tarde',
    )
    .map(row => ({ shift: row.shift, people: Array.isArray(row.entries) ? row.entries.length : 0, updatedAt: row.updated_at }))
    .sort((a, b) => (a.shift === b.shift ? 0 : a.shift === 'manha' ? -1 : 1));
}

const SENT_CREW_VIAS = new Set(['link', 'name', 'wildcard', 'excluded']);
/** A foto da mão de obra no envio (`daily_reports.sent_crews`, 0077), limpa. Nulo quando não há (diário enviado antes
 * da migração, ou a coluna ainda não existe). */
export async function loadDailySentCrews(reportId: string): Promise<SiengeCrewLine[] | null> {
  const { data, error } = await getServiceClient().from(REPORTS).select('sent_crews').eq('id', reportId).maybeSingle();
  if (error) {
    if (!missingColumn(error.code) && !missingTable(error.code)) logRouteError('daily-report loadDailySentCrews', error, { reportId });
    return null;
  }
  return parseSentCrews((data as { sent_crews?: unknown } | null)?.sent_crews);
}

/** O `sent_crews` como veio do banco, limpo; nulo quando não é lista. */
function parseSentCrews(raw: unknown): SiengeCrewLine[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const { name, quantity, id, via } = item as Record<string, unknown>;
    if (typeof name !== 'string' || typeof quantity !== 'number' || typeof via !== 'string' || !SENT_CREW_VIAS.has(via)) return [];
    return [{ name, quantity, id: typeof id === 'number' ? id : null, via: via as SiengeCrewLine['via'] }];
  });
}

/** Grava a foto da mão de obra no envio. Nunca lança: o diário já está no Sienge, e sem a foto só o aviso "a lista mudou
 * depois do envio" perde a conta de pessoas. */
export async function saveDailySentCrews(reportId: string, lines: readonly SiengeCrewLine[]): Promise<void> {
  const { error } = await getServiceClient().from(REPORTS).update({ sent_crews: lines }).eq('id', reportId);
  if (error && !missingColumn(error.code)) logRouteError('daily-report saveDailySentCrews', error, { reportId });
}

/** Os logins de uma pessoa nos Sienges que não são o da ATR (`profiles.sienge_user_codes`, migração 0067), como
 * estão no banco. Antes da migração, nulo. */
async function loadOtherSiengeUserCodes(profileId: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await getServiceClient().from('profiles').select('sienge_user_codes').eq('id', profileId).maybeSingle();
  if (error && missingColumn(error.code)) return null;
  check(error, 'ler o código de usuário do Sienge');
  const codes = (data as { sienge_user_codes: unknown } | null)?.sienge_user_codes;
  return codes && typeof codes === 'object' && !Array.isArray(codes) ? (codes as Record<string, unknown>) : {};
}

/** O código de usuário do Sienge de uma pessoa na conta; vazio se ela ainda não informou. O da ATR fica em
 * `sienge_user_code` (0059); os das outras contas, em `sienge_user_codes` ({"dreamis": "ALICE.TAKT"}, 0067): a
 * mesma pessoa tem um login em cada Sienge. */
export async function loadSiengeUserCode(profileId: string, account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT): Promise<string> {
  if (account !== DEFAULT_SIENGE_ACCOUNT) {
    const code = (await loadOtherSiengeUserCodes(profileId))?.[account];
    return typeof code === 'string' ? code : '';
  }
  const { data, error } = await getServiceClient().from('profiles').select('sienge_user_code').eq('id', profileId).maybeSingle();
  check(error, 'ler o código de usuário do Sienge');
  return (data as { sienge_user_code: string | null } | null)?.sienge_user_code ?? '';
}

/** Grava em qual conta do Sienge o diário vai (05/12/2026), ANTES de criá-lo lá: a reabertura e as fotos usam a
 * conta do diário, não a da obra, que pode mudar depois do envio. Antes da migração 0067 só existe a ATR, e aí
 * não há o que gravar. */
export async function saveDailyReportAccount(reportId: string, account: SiengeAccount): Promise<void> {
  const { error } = await getServiceClient().from(REPORTS).update({ sienge_account: account }).eq('id', reportId);
  if (error && missingColumn(error.code)) {
    if (account === DEFAULT_SIENGE_ACCOUNT) return;
    throw new DailyReportUnavailableError(MIGRATION_0067_MESSAGE);
  }
  check(error, 'gravar a conta do Sienge do diário');
}

/** Em qual conta do Sienge o diário foi enviado; 'atr' para os anteriores à migração 0067. */
export async function loadDailyReportAccount(reportId: string): Promise<SiengeAccount> {
  const { data, error } = await getServiceClient().from(REPORTS).select('sienge_account').eq('id', reportId).maybeSingle();
  if (error && missingColumn(error.code)) return DEFAULT_SIENGE_ACCOUNT;
  check(error, 'ler a conta do Sienge do diário');
  return toSiengeAccount((data as { sienge_account: string | null } | null)?.sienge_account);
}

/** Os compromissos do curto prazo da semana que contém a data, na ordem da planilha. O diário só os
 * sugere como atividade: falha aqui (coluna de uma migração antiga faltando) vira lista vazia. */
export async function loadWeekCommitments(workId: string, date: string): Promise<DailySupport['commitments']> {
  const { data, error } = await getServiceClient()
    .from('weekly_commitments')
    .select('id,name,supplier,local_id')
    .eq('work_id', workId)
    .lte('week_start', date)
    .gte('week_end', date)
    .order('order_index', { nullsFirst: false })
    .order('id');
  if (error) {
    if (!missingTable(error.code) && !missingColumn(error.code)) throw new Error(`Falha ao ler o curto prazo da semana: ${error.message}`);
    return [];
  }
  return ((data ?? []) as { id: string; name: string | null; supplier: string | null; local_id: string | null }[])
    .filter(row => (row.name ?? '').trim())
    .map(row => ({ id: row.id, name: (row.name ?? '').trim(), supplier: row.supplier ?? '', localId: row.local_id }));
}

/** A ligação da obra com o Sienge (05/12/2026): de qual conta é a obra (`work_settings.sienge_account`, migração
 * 0067), o empreendimento ligado (`sienge_building_id`, migração 0057), ou nulo, e o modo da mão de obra do diário
 * (`sienge_daily_mode`, migração 0070, 08/12/2026; nulo = padrão da conta). Cada coluna que ainda não existe desce um
 * degrau: sem a 0070 o modo é o da conta; sem a 0067 a obra é da ATR; sem a tabela ou a coluna do empreendimento, a
 * obra conta como não ligada. `work-settings/route.ts` lê as mesmas colunas dentro da rota. */
export async function loadSiengeLink(workId: string): Promise<SiengeLink> {
  const db = getServiceClient();
  type Row = { sienge_building_id?: number | null; sienge_account?: string | null; sienge_daily_mode?: string | null };
  const parse = (row: Row | null): SiengeLink => {
    const id = row?.sienge_building_id ?? null;
    const account = toSiengeAccount(row?.sienge_account);
    return {
      account,
      buildingId: typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null,
      crewMode: siengeCrewMode(account, row?.sienge_daily_mode),
    };
  };
  const tiers = ['sienge_building_id, sienge_account, sienge_daily_mode', 'sienge_building_id, sienge_account', 'sienge_building_id'];
  for (const [index, select] of tiers.entries()) {
    const { data, error } = await db.from('work_settings').select(select).eq('work_id', workId).maybeSingle();
    if (!error) return parse(data as Row | null);
    if (missingTable(error.code)) return parse(null);
    if (!missingColumn(error.code)) throw new Error(`Falha ao ler a ligação da obra com o Sienge: ${error.message}`);
    if (index === tiers.length - 1) return parse(null);
  }
  return parse(null);
}

/** Só o empreendimento ligado à obra, sem a conta. Quem chama o Sienge com ele precisa da conta: use
 * `loadSiengeLink`. */
export async function loadSiengeBuildingId(workId: string): Promise<number | null> {
  return (await loadSiengeLink(workId)).buildingId;
}

/* ---------- arquivos ---------- */

type PhotoPaths = { storagePath: string; thumbPath: string };
const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** A imagem e a miniatura estão entre os nomes listados na pasta do diário. Puro, para teste. */
export const hasDailyPhotoFiles = (names: readonly string[], paths: PhotoPaths) =>
  names.includes(baseName(paths.storagePath)) && names.includes(baseName(paths.thumbPath));

/** Confere no Storage se os dois arquivos já subiram: `add_photo` não registra foto sem arquivo (ela
 * falharia só na hora de ir ao Sienge). Uma listagem só, filtrada pelo id da foto. */
export async function dailyPhotoFilesExist(paths: PhotoPaths): Promise<boolean> {
  const dir = paths.storagePath.slice(0, paths.storagePath.lastIndexOf('/'));
  const search = baseName(paths.storagePath).replace(/\.jpg$/, '');
  const { data, error } = await getServiceClient().storage.from(DAILY_BUCKET).list(dir, { search, limit: 10 });
  if (error) throw new Error(`Falha ao conferir os arquivos da foto: ${error.message}`);
  return hasDailyPhotoFiles(
    (data ?? []).map(entry => entry.name),
    paths,
  );
}

/** URLs de envio direto ao Storage para a imagem e a miniatura de uma foto, no caminho fixo de
 * `dailyPhotoPaths`. Nulo quando o Storage não libera. */
export async function createDailyUploadUrls(workId: string, reportId: string, photoId: string) {
  const paths = dailyPhotoPaths(workId, reportId, photoId);
  const bucket = getServiceClient().storage.from(DAILY_BUCKET);
  const [image, thumb] = await Promise.all([
    bucket.createSignedUploadUrl(paths.storagePath),
    bucket.createSignedUploadUrl(paths.thumbPath),
  ]);
  if (image.error || !image.data || thumb.error || !thumb.data) return null;
  return {
    image: { path: image.data.path, signedUrl: image.data.signedUrl, token: image.data.token },
    thumb: { path: thumb.data.path, signedUrl: thumb.data.signedUrl, token: thumb.data.token },
  };
}

/** Preenche `url` e `thumbUrl` com URLs assinadas por uma hora (o bucket é privado). Foto cujo arquivo
 * falhou ao assinar segue com `null`: a tela mostra o espaço vazio em vez de quebrar a lista. */
export async function signDailyPhotos(photos: readonly DailyPhoto[]): Promise<DailyPhotoView[]> {
  const paths = [...new Set(photos.flatMap(p => [p.storagePath, p.thumbPath]))];
  const signed = new Map<string, string>();
  if (paths.length) {
    const bucket = getServiceClient().storage.from(DAILY_BUCKET);
    const batches: string[][] = [];
    for (let i = 0; i < paths.length; i += SIGN_BATCH) batches.push(paths.slice(i, i + SIGN_BATCH));
    const results = await Promise.all(batches.map(batch => bucket.createSignedUrls(batch, SIGNED_URL_SECONDS)));
    for (const { data: urls, error } of results) {
      if (error) throw new Error(`Falha ao assinar as fotos: ${error.message}`);
      for (const entry of urls ?? []) if (entry.path && entry.signedUrl && !entry.error) signed.set(entry.path, entry.signedUrl);
    }
  }
  return photos.map(p => ({ ...p, url: signed.get(p.storagePath) ?? null, thumbUrl: signed.get(p.thumbPath) ?? null }));
}

/** O arquivo da foto, para mandar ao Sienge. */
export async function downloadDailyPhoto(storagePath: string): Promise<Buffer> {
  const { data, error } = await getServiceClient().storage.from(DAILY_BUCKET).download(storagePath);
  if (error || !data) throw new Error(`Falha ao baixar a foto do diário: ${error?.message ?? 'arquivo vazio'}`);
  return Buffer.from(await data.arrayBuffer());
}

/** Apaga arquivos do bucket. Falha do Storage vira erro: quem chama decide se ela importa. */
export async function removeDailyFiles(paths: readonly string[]): Promise<void> {
  if (!paths.length) return;
  const { error } = await getServiceClient()
    .storage.from(DAILY_BUCKET)
    .remove([...paths]);
  if (error) throw new Error(`Falha ao apagar os arquivos do diário: ${error.message}`);
}

/* ---------- gravação ---------- */

/** Grava a linha do diário. `expectVersion` nulo = inserção (já existe diário no dia → conflito); senão
 * atualiza só se a linha ainda estiver na versão lida. Nunca upsert. */
export async function saveDailyReportRow(report: DailyReport, expectVersion: number | null): Promise<void> {
  const db = getServiceClient();
  const row = dailyReportToRow(report);
  if (expectVersion === null) {
    const { error } = await db.from(REPORTS).insert(row);
    check(error, 'criar o diário');
    return;
  }
  // Obra, data e autoria da criação não mudam numa atualização.
  const { id, work_id, report_date, created_by, created_at, ...changes } = row;
  void report_date;
  void created_by;
  void created_at;
  const { data, error } = await db
    .from(REPORTS)
    .update(changes)
    .eq('id', id)
    .eq('work_id', work_id)
    .eq('version', expectVersion)
    .select('id');
  check(error, 'gravar o diário');
  if (!data?.length) throw new DailyReportConflictError();
}

/** Último recurso do envio: o Sienge JÁ criou o diário e a gravação com versão falhou (alguém salvou o
 * rascunho no meio do envio). Marca só as colunas do envio, sem conferir a versão, para o diário não ficar
 * rascunho aqui e existir lá. Devolve se achou a linha. */
export async function forceDailyReportSent(
  reportId: string,
  sent: { siengeBuildingId: number; siengeId: number; actorId: string; now: string; version: number },
): Promise<boolean> {
  const { data, error } = await getServiceClient()
    .from(REPORTS)
    .update({
      status: 'sent',
      sienge_building_id: sent.siengeBuildingId,
      sienge_id: sent.siengeId,
      sent_at: sent.now,
      sent_by: sent.actorId,
      last_error: '',
      version: sent.version,
    })
    .eq('id', reportId)
    .select('id');
  check(error, 'marcar o diário como enviado');
  return !!data?.length;
}

/** O resultado do envio de uma foto ao Sienge. */
export async function savePhotoSiengeStatus(photoId: string, status: DailyPhotoSiengeStatus, error = ''): Promise<void> {
  const result = await getServiceClient()
    .from(PHOTOS)
    .update({ sienge_status: status, sienge_error: status === 'error' ? error.slice(0, 600) : '' })
    .eq('id', photoId);
  check(result.error, 'gravar o envio da foto');
}

/** Reabertura: o diário saiu do Sienge e os anexos foram com ele, então todas as fotos voltam a "pendente". */
export async function resetPhotosToPending(reportId: string): Promise<void> {
  const { error } = await getServiceClient().from(PHOTOS).update({ sienge_status: 'pending', sienge_error: '' }).eq('report_id', reportId);
  check(error, 'reabrir as fotos do diário');
}

/** Aplica o que o planejador decidiu, na ordem segura:
 * 1. o diário primeiro — a versão é o portão: se outra pessoa gravou antes, nada mais é tocado;
 * 2. as fotos (a nova só depois de conferir que os dois arquivos estão no bucket);
 * 3. as exclusões, as ligações com o Sienge e o código de usuário;
 * 4. os arquivos por último, depois que nenhuma linha aponta para eles — e sem falhar o comando se o
 *    Storage recusar (sobra um arquivo órfão no bucket privado, sem efeito na tela).
 * `actorId` é quem mandou o comando: fica na ligação da empresa (`sienge_crew_links.updated_by`). `account` é a
 * conta do Sienge da obra (05/12/2026): a ligação e o login do Sienge são gravados nela. */
export async function applyDailyMutation(
  mutation: DailyReportMutation,
  actorId: string,
  account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT,
): Promise<void> {
  const db = getServiceClient();
  const { workId } = mutation;

  if (mutation.saveReport) await saveDailyReportRow(mutation.saveReport, mutation.expectVersion);

  if (mutation.insertPhoto) {
    const photo = mutation.insertPhoto;
    if (!(await dailyPhotoFilesExist(photo)))
      throw new DailyReportConflictError('Os arquivos da foto não chegaram ao servidor. Envie a foto de novo.');
    const { error } = await db.from(PHOTOS).insert(dailyPhotoToRow(photo));
    check(error, 'registrar a foto');
  }
  if (mutation.updatePhoto) {
    const { id, work_id, report_id, storage_path, thumb_path, created_by, created_at, ...changes } = dailyPhotoToRow(mutation.updatePhoto);
    void [report_id, storage_path, thumb_path, created_by, created_at];
    // Nunca upsert: uma foto apagada por outra pessoa não pode renascer pela edição.
    const { data, error } = await db.from(PHOTOS).update(changes).eq('id', id).eq('work_id', work_id).select('id');
    check(error, 'atualizar a foto');
    if (!data?.length) throw new DailyReportConflictError();
  }
  if (mutation.deletePhotoId) {
    const { error } = await db.from(PHOTOS).delete().eq('id', mutation.deletePhotoId).eq('work_id', workId);
    check(error, 'excluir a foto');
  }
  if (mutation.deleteReportId) {
    // Só rascunho sai: se o diário foi enviado no meio tempo, a exclusão não acha a linha e vira conflito.
    const { data, error } = await db
      .from(REPORTS)
      .delete()
      .eq('id', mutation.deleteReportId)
      .eq('work_id', workId)
      .eq('status', 'draft')
      .select('id');
    check(error, 'excluir o diário');
    if (!data?.length) throw new DailyReportConflictError();
  }
  if (mutation.localLink) {
    const { data, error } = await db
      .from('lob_locals')
      .update({ sienge_site_id: mutation.localLink.siengeSiteId })
      .eq('id', mutation.localLink.localId)
      .eq('work_id', workId)
      .select('id');
    check(error, 'ligar o local ao Sienge');
    if (!data?.length) throw new DailyReportConflictError('Local não encontrado. Recarregue a página.');
  }
  if (mutation.companyLink) {
    const link = mutation.companyLink;
    // Antes da 0067 a tabela não tem a conta: só a ATR grava, como antes.
    const legacy = (code?: string) => missingColumn(code) && account === DEFAULT_SIENGE_ACCOUNT;
    if (link.crewTypeId === null) {
      let { error } = await db.from(LINKS).delete().eq('company_key', link.companyKey).eq('sienge_account', account);
      if (error && legacy(error.code)) ({ error } = await db.from(LINKS).delete().eq('company_key', link.companyKey));
      if (error && missingColumn(error.code)) throw new DailyReportUnavailableError(MIGRATION_0067_MESSAGE);
      check(error, 'desfazer a ligação da empresa com o Sienge');
    } else {
      // A ligação é uma linha por empresa (ou função) e conta, sem versão: a última escolha do administrador vale.
      const row = {
        company_key: link.companyKey,
        company: link.company,
        crew_type_id: link.crewTypeId,
        updated_by: actorId,
        updated_at: new Date().toISOString(),
      };
      let { error } = await db.from(LINKS).upsert({ ...row, sienge_account: account }, { onConflict: 'sienge_account,company_key' });
      // 42P10: a chave da tabela ainda é só a empresa (0067 não aplicada).
      if (error && (legacy(error.code) || (error.code === '42P10' && account === DEFAULT_SIENGE_ACCOUNT)))
        ({ error } = await db.from(LINKS).upsert(row));
      if (error && (missingColumn(error.code) || error.code === '42P10')) throw new DailyReportUnavailableError(MIGRATION_0067_MESSAGE);
      check(error, 'ligar a empresa ao Sienge');
      // A empresa ligada sai na hora do aviso do administrador (número do 2.4 e e-mail), sem esperar o agendador.
      if (link.companyKey !== WILDCARD_CREW_KEY) await clearUnlinkedCompany(account, link.companyKey);
    }
  }
  if (mutation.siengeUser) {
    let patch: Record<string, unknown> = { sienge_user_code: mutation.siengeUser.code };
    if (account !== DEFAULT_SIENGE_ACCOUNT) {
      // Um login por conta no mesmo campo: lê, troca só a conta da obra e grava (é a própria pessoa que grava o dela).
      const codes = await loadOtherSiengeUserCodes(mutation.siengeUser.userId);
      if (codes === null) throw new DailyReportUnavailableError(MIGRATION_0067_MESSAGE);
      const next = { ...codes };
      if (mutation.siengeUser.code) next[account] = mutation.siengeUser.code;
      else delete next[account];
      patch = { sienge_user_codes: next };
    }
    const { data, error } = await db.from('profiles').update(patch).eq('id', mutation.siengeUser.userId).select('id');
    check(error, 'gravar o código de usuário do Sienge');
    if (!data?.length) throw new DailyReportConflictError('Perfil não encontrado. Recarregue a página.');
  }
  if (mutation.removeFiles.length) {
    try {
      await removeDailyFiles(mutation.removeFiles);
    } catch (error) {
      logRouteError('daily-report applyDailyMutation', error, { workId, files: mutation.removeFiles.length });
    }
  }
}
