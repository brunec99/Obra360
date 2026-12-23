import {
  CHECKLIST_BUCKET,
  type ChecklistData,
  type ChecklistEquipment,
  type ChecklistModel,
  type ChecklistPhoto,
  type ChecklistRun,
} from '../../../domain/equipment-checklist';
import { CHECKLIST_REPORT_MAX_RUNS, type ChecklistReportFiles } from '../../../domain/checklist-report';
import type { ChecklistMutation } from '../../../application/use-cases/checklist-commands';
import { getServiceClient } from './client';

/** Leitura e gravação da aba 9, Checklist de equipamentos (migração 0047). Mesmo desenho da segurança
 * (`safety-repository.ts`): fora do snapshot do planejamento, cada comando grava só as linhas que mudou. */

const MODELS = 'checklist_models';
const EQUIPMENT = 'checklist_equipment';
const RUNS = 'checklist_runs';
const PAGE = 1000;

/** Migração 0047 não aplicada: a aba responde "indisponível" em vez de erro. Com `operator`, falta a 0048
 * (colunas do operador, da assinatura e das fotos, e o bucket): a leitura segue, a gravação avisa. Com
 * `models`, falta a 0052 (os checklists de cada QR): só a gravação dessa escolha avisa. Com `location`, falta
 * a 0053 (o local da inspeção e a liberação): só a gravação que usa uma das duas avisa. Com `company`, falta a
 * 0054 (a empresa do operador e o preenchimento repetido no dia). */
export class ChecklistUnavailableError extends Error {
  constructor(readonly operator: boolean | 'models' | 'location' | 'company' = false) {
    super(
      operator === 'company'
        ? 'Aplique a migração 0054_checklist_company_repeat.sql no Supabase para gravar a empresa do operador e repetir o checklist no dia.'
        : operator === 'location'
          ? 'Aplique a migração 0053_checklist_location_release.sql no Supabase para usar o nº do equipamento ou pavimento e a liberação.'
          : operator === 'models'
            ? 'Aplique a migração 0052_checklist_equipment_models.sql no Supabase para escolher os checklists de cada QR.'
            : operator
              ? 'Aplique a migração 0048_checklist_operator.sql no Supabase para gravar inspeções com operador, assinatura e fotos.'
              : 'Aplique a migração 0047_equipment_checklist.sql no Supabase para usar o checklist de equipamentos.',
    );
    this.name = 'ChecklistUnavailableError';
  }
}
/** Outra gravação chegou antes (o mesmo checklist já preenchido no dia, registro apagado no meio tempo). */
export class ChecklistConflictError extends Error {
  constructor() {
    super('Os dados mudaram enquanto você editava. Recarregue a página e tente de novo.');
    this.name = 'ChecklistConflictError';
  }
}

const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';
type DbError = { code?: string; message: string } | null;
/** A coluna `location` ou `asks_location` (0053), ou `operator_company` (0054), ainda não existe. */
const missingColumn = (error: DbError, column = /location/) =>
  !!error && (error.code === '42703' || error.code === 'PGRST204') && column.test(error.message);
function check(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code)) throw new ChecklistUnavailableError();
  // Coluna ausente (42703 no Postgres, PGRST204 no cache do PostgREST): da 0053, da 0052 ou da 0048.
  if (error.code === '42703' || error.code === 'PGRST204')
    throw new ChecklistUnavailableError(
      /operator_company/.test(error.message)
        ? 'company'
        : /location/.test(error.message)
          ? 'location'
          : /model_ids/.test(error.message)
            ? 'models'
            : true,
    );
  // 23514: a periodicidade 'once' recusada pelo CHECK de antes da 0053.
  if (error.code === '23514' && /frequency/.test(error.message)) throw new ChecklistUnavailableError('location');
  // 23505: a unicidade (equipamento, modelo, dia, local) de antes da 0054; 23503: a obra ou o equipamento foi excluído.
  if (error.code === '23505' || error.code === '23503') throw new ChecklistConflictError();
  throw new Error(`Falha ao ${action}: ${error.message}`);
}

type ModelRow = {
  id: string;
  name: string;
  equipment_type: string;
  frequency: ChecklistModel['frequency'];
  items: ChecklistModel['items'];
  asks_location?: boolean | null;
  active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
};
type EquipmentRow = {
  id: string;
  work_id: string;
  name: string;
  equipment_type: string;
  active: boolean;
  public_token?: string;
  extra_model_ids?: string[] | null;
  hidden_model_ids?: string[] | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};
type RunRow = {
  id: string;
  work_id: string;
  equipment_id: string;
  model_id: string;
  model_name: string;
  frequency: ChecklistRun['frequency'];
  done_on: string;
  location?: string | null;
  answers: ChecklistRun['answers'];
  note: string;
  operator_name?: string;
  operator_company?: string | null;
  signature_path?: string | null;
  signed_at?: string | null;
  photos?: ChecklistPhoto[];
  source?: ChecklistRun['source'];
  created_by: string;
  created_at: string;
  updated_at: string;
};

const modelFromRow = (r: ModelRow): ChecklistModel => ({
  id: r.id,
  name: r.name,
  equipmentType: r.equipment_type,
  frequency: r.frequency,
  items: Array.isArray(r.items) ? r.items : [],
  asksLocation: r.asks_location === true,
  active: r.active,
  createdBy: r.created_by,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
/** As colunas da 0053 só vão quando usadas (`asks_location` ligado, `location` preenchido): o que já
 * funcionava antes dela (modelo sem local, inspeção sem local) segue gravando sem a migração. */
const modelToRow = (m: ChecklistModel, always = false): ModelRow => ({
  id: m.id,
  name: m.name,
  equipment_type: m.equipmentType,
  frequency: m.frequency,
  items: m.items,
  ...(m.asksLocation || always ? { asks_location: m.asksLocation } : {}),
  active: m.active,
  created_by: m.createdBy,
  created_at: m.createdAt,
  updated_at: m.updatedAt,
});
const equipmentFromRow = (r: EquipmentRow): ChecklistEquipment => ({
  id: r.id,
  workId: r.work_id,
  name: r.name,
  equipmentType: r.equipment_type,
  active: r.active,
  publicToken: r.public_token ?? '',
  extraModelIds: Array.isArray(r.extra_model_ids) ? r.extra_model_ids : [],
  hiddenModelIds: Array.isArray(r.hidden_model_ids) ? r.hidden_model_ids : [],
  createdBy: r.created_by,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
/** Sem as listas da 0052: elas só são gravadas pela escolha dos checklists do QR (`equipmentModels`). */
const equipmentToRow = (e: ChecklistEquipment): EquipmentRow => ({
  id: e.id,
  work_id: e.workId,
  name: e.name,
  equipment_type: e.equipmentType,
  active: e.active,
  public_token: e.publicToken,
  created_by: e.createdBy,
  created_at: e.createdAt,
  updated_at: e.updatedAt,
});
const runFromRow = (r: RunRow): ChecklistRun => ({
  id: r.id,
  workId: r.work_id,
  equipmentId: r.equipment_id,
  modelId: r.model_id,
  modelName: r.model_name,
  frequency: r.frequency,
  doneOn: r.done_on,
  location: r.location ?? '',
  answers: Array.isArray(r.answers) ? r.answers : [],
  note: r.note,
  operatorName: r.operator_name ?? '',
  operatorCompany: r.operator_company ?? '',
  signaturePath: r.signature_path ?? null,
  signedAt: r.signed_at ?? null,
  photos: Array.isArray(r.photos) ? r.photos.map(p => ({ id: p.id, path: p.path })) : [],
  source: r.source === 'link' ? 'link' : 'app',
  createdBy: r.created_by,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
const runToRow = (r: ChecklistRun, always = false): RunRow => ({
  id: r.id,
  work_id: r.workId,
  equipment_id: r.equipmentId,
  model_id: r.modelId,
  model_name: r.modelName,
  frequency: r.frequency,
  done_on: r.doneOn,
  ...(r.location || always ? { location: r.location } : {}),
  answers: r.answers,
  note: r.note,
  operator_name: r.operatorName,
  ...(r.operatorCompany || always ? { operator_company: r.operatorCompany } : {}),
  signature_path: r.signaturePath,
  signed_at: r.signedAt,
  photos: r.photos.map(p => ({ id: p.id, path: p.path })),
  source: r.source,
  created_by: r.createdBy,
  created_at: r.createdAt,
  updated_at: r.updatedAt,
});

/** Os modelos (todos), os equipamentos da obra e as inspeções dela a partir de `since` (dia ISO). */
export async function loadChecklist(workId: string, since: string): Promise<ChecklistData> {
  const db = getServiceClient();
  /** As inspeções da janela, página a página. */
  const readWindow = async () => {
    const rows: RunRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db
        .from(RUNS)
        .select('*')
        .eq('work_id', workId)
        .gte('done_on', since)
        .order('done_on')
        .order('id')
        .range(from, from + PAGE - 1);
      check(error, 'ler as inspeções');
      rows.push(...((data ?? []) as RunRow[]));
      if ((data ?? []).length < PAGE) return rows;
    }
  };
  // As quatro leituras não dependem uma da outra e saem juntas (22/12/2026); antes as inspeções só começavam depois
  // dos modelos e dos equipamentos, e as liberações depois das inspeções. A falha das inspeções fica guardada para
  // as conferências seguirem na ordem de sempre (checklists, equipamentos, inspeções, liberações).
  const [models, equipment, inWindow, released] = await Promise.all([
    db.from(MODELS).select('*').order('name'),
    db.from(EQUIPMENT).select('*').eq('work_id', workId).order('name'),
    readWindow().then(
      rows => ({ ok: true as const, rows }),
      (failure: unknown) => ({ ok: false as const, failure }),
    ),
    // A liberação vale para sempre: as inspeções dela anteriores à janela entram junto, senão o equipamento
    // liberado há mais de `CHECKLIST_WINDOW_DAYS` dias voltaria a aparecer como pendente.
    db.from(RUNS).select('*').eq('work_id', workId).eq('frequency', 'once').lt('done_on', since).limit(PAGE),
  ]);
  check(models.error, 'ler os checklists');
  check(equipment.error, 'ler os equipamentos');
  if (!inWindow.ok) throw inWindow.failure;
  check(released.error, 'ler as liberações');
  const runs: RunRow[] = [...inWindow.rows, ...((released.data ?? []) as RunRow[])];
  return {
    models: ((models.data ?? []) as ModelRow[]).map(modelFromRow),
    equipment: ((equipment.data ?? []) as EquipmentRow[]).map(equipmentFromRow),
    runs: runs.map(runFromRow),
  };
}

/** Para o QR do operador (22/12/2026): os modelos e só as inspeções DESTE equipamento a partir de `since`, em vez
 * do checklist inteiro da obra (`loadChecklist`), que a tela do operador lia a cada abertura e a cada envio. O
 * equipamento é o que o segredo do link já achou (`findEquipmentByToken`), e é o único que volta em `equipment`:
 * nada de outro equipamento sai do banco por aqui. Os modelos continuam vindo todos: a lista é única e pequena, e
 * quais valem para o equipamento depende do tipo comparado sem acento nem maiúsculas (`modelsFor`), o que o banco
 * não faz; o envio também precisa do modelo desativado para dar a recusa certa. As três leituras saem juntas. */
export async function loadEquipmentChecklist(equipment: ChecklistEquipment, since: string): Promise<ChecklistData> {
  const db = getServiceClient();
  const mine = () => db.from(RUNS).select('*').eq('work_id', equipment.workId).eq('equipment_id', equipment.id);
  const readWindow = async () => {
    const rows: RunRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await mine()
        .gte('done_on', since)
        .order('done_on')
        .order('id')
        .range(from, from + PAGE - 1);
      check(error, 'ler as inspeções');
      rows.push(...((data ?? []) as RunRow[]));
      if ((data ?? []).length < PAGE) return rows;
    }
  };
  const [models, inWindow, released] = await Promise.all([
    db.from(MODELS).select('*').order('name'),
    readWindow().then(
      rows => ({ ok: true as const, rows }),
      (failure: unknown) => ({ ok: false as const, failure }),
    ),
    // A liberação anterior à janela, como em `loadChecklist`: é a última que o cartão do operador mostra.
    mine().eq('frequency', 'once').lt('done_on', since).limit(PAGE),
  ]);
  check(models.error, 'ler os checklists');
  if (!inWindow.ok) throw inWindow.failure;
  check(released.error, 'ler as liberações');
  const runs: RunRow[] = [...inWindow.rows, ...((released.data ?? []) as RunRow[])];
  return {
    models: ((models.data ?? []) as ModelRow[]).map(modelFromRow),
    equipment: [equipment],
    runs: runs.map(runFromRow),
  };
}

/** Uma inspeção pelo id, mesmo fora da janela carregada (edição ou exclusão de inspeção antiga). */
export async function findChecklistRun(id: string): Promise<ChecklistRun | null> {
  const { data, error } = await getServiceClient().from(RUNS).select('*').eq('id', id).maybeSingle();
  check(error, 'localizar a inspeção');
  return data ? runFromRow(data as RunRow) : null;
}

/** A obra de um equipamento ou inspeção, ou null se não existe: a rota confere o acesso antes de gravar. */
export async function findChecklistWorkId(table: 'equipment' | 'runs', id: string): Promise<string | null> {
  const { data, error } = await getServiceClient()
    .from(table === 'runs' ? RUNS : EQUIPMENT)
    .select('work_id')
    .eq('id', id)
    .maybeSingle();
  check(error, 'localizar o registro');
  return (data as { work_id: string } | null)?.work_id ?? null;
}

/** O equipamento dono de um link de operador, ou null. Antes da 0048 a coluna não existe: "indisponível". */
export async function findEquipmentByToken(token: string): Promise<ChecklistEquipment | null> {
  const { data, error } = await getServiceClient().from(EQUIPMENT).select('*').eq('public_token', token).maybeSingle();
  check(error, 'localizar o equipamento');
  return data ? equipmentFromRow(data as EquipmentRow) : null;
}

/** Código e nome da obra, para o cabeçalho da tela do operador. */
export async function findWorkLabel(workId: string): Promise<{ code: string; name: string } | null> {
  const { data, error } = await getServiceClient().from('works').select('code, name').eq('id', workId).maybeSingle();
  if (error) throw new Error(`Falha ao ler a obra: ${error.message}`);
  return (data as { code: string; name: string } | null) ?? null;
}

const SIGNED_URL_SECONDS = 60 * 60;
/** URLs assinadas (uma hora; o bucket é privado) da assinatura e das fotos de uma inspeção. */
export async function signRunFiles(run: ChecklistRun): Promise<{ signatureUrl: string | null; photos: ChecklistPhoto[] }> {
  const paths = [...(run.signaturePath ? [run.signaturePath] : []), ...run.photos.map(p => p.path)];
  if (!paths.length) return { signatureUrl: null, photos: [] };
  const { data, error } = await getServiceClient().storage.from(CHECKLIST_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
  if (error) throw new Error(`Falha ao assinar os arquivos: ${error.message}`);
  const signed = new Map<string, string>();
  for (const entry of data ?? []) if (entry.path && entry.signedUrl && !entry.error) signed.set(entry.path, entry.signedUrl);
  return {
    signatureUrl: (run.signaturePath && signed.get(run.signaturePath)) || null,
    photos: run.photos.map(p => ({ ...p, url: signed.get(p.path) })),
  };
}

/** Para o relatório em PDF (01/12/2026): os modelos (todos), todos os equipamentos da obra, inclusive os
 * desativados (a inspeção antiga de um equipamento que saiu de uso também vai à fiscalização), e as inspeções e
 * marcas "não se aplica" com `done_on` entre `from` e `to`, as duas pontas incluídas. `only` filtra no banco por
 * equipamento e checklist, para o teto valer depois do filtro. Lê até `CHECKLIST_REPORT_MAX_RUNS`, em ordem de
 * dia; acima disso, `truncated` e só os primeiros. */
export async function loadChecklistRange(
  workId: string,
  from: string,
  to: string,
  only: { equipmentId?: string; modelId?: string } = {},
): Promise<ChecklistData & { truncated: boolean }> {
  const db = getServiceClient();
  const [models, equipment] = await Promise.all([
    db.from(MODELS).select('*').order('name'),
    db.from(EQUIPMENT).select('*').eq('work_id', workId).order('name'),
  ]);
  check(models.error, 'ler os checklists');
  check(equipment.error, 'ler os equipamentos');
  const runs: RunRow[] = [];
  // Um a mais que o teto: é como se sabe que o período passou dele.
  const wanted = CHECKLIST_REPORT_MAX_RUNS + 1;
  for (let start = 0; start < wanted; start += PAGE) {
    const end = Math.min(start + PAGE, wanted) - 1;
    let query = db.from(RUNS).select('*').eq('work_id', workId).gte('done_on', from).lte('done_on', to);
    if (only.equipmentId) query = query.eq('equipment_id', only.equipmentId);
    if (only.modelId) query = query.eq('model_id', only.modelId);
    const { data, error } = await query.order('done_on').order('id').range(start, end);
    check(error, 'ler as inspeções');
    runs.push(...((data ?? []) as RunRow[]));
    if ((data ?? []).length < end - start + 1) break;
  }
  return {
    models: ((models.data ?? []) as ModelRow[]).map(modelFromRow),
    equipment: ((equipment.data ?? []) as EquipmentRow[]).map(equipmentFromRow),
    runs: runs.slice(0, CHECKLIST_REPORT_MAX_RUNS).map(runFromRow),
    truncated: runs.length > CHECKLIST_REPORT_MAX_RUNS,
  };
}

/** Caminhos por pedido de URLs assinadas no relatório. */
const SIGN_CHUNK = 500;
/** URLs assinadas (uma hora) dos arquivos de várias inspeções de uma vez, para o relatório em PDF: a assinatura
 * sempre, as fotos só com `photos`. Arquivo que o bucket não assinar (apagado, caminho velho) fica de fora, sem
 * derrubar o relatório. Devolve por id da inspeção; a marca "não se aplica" e a inspeção sem arquivo não entram. */
export async function signRunsFiles(
  runs: readonly ChecklistRun[],
  options: { photos: boolean },
): Promise<Record<string, ChecklistReportFiles>> {
  const paths = [
    ...new Set(
      runs.flatMap(run => [...(run.signaturePath ? [run.signaturePath] : []), ...(options.photos ? run.photos.map(p => p.path) : [])]),
    ),
  ];
  const signed = new Map<string, string>();
  const storage = getServiceClient().storage.from(CHECKLIST_BUCKET);
  for (let start = 0; start < paths.length; start += SIGN_CHUNK) {
    const { data, error } = await storage.createSignedUrls(paths.slice(start, start + SIGN_CHUNK), SIGNED_URL_SECONDS);
    if (error) throw new Error(`Falha ao assinar os arquivos: ${error.message}`);
    for (const entry of data ?? []) if (entry.path && entry.signedUrl && !entry.error) signed.set(entry.path, entry.signedUrl);
  }
  const files: Record<string, ChecklistReportFiles> = {};
  for (const run of runs) {
    const signatureUrl = (run.signaturePath && signed.get(run.signaturePath)) || null;
    const photos = options.photos
      ? run.photos.flatMap(p => {
          const url = signed.get(p.path);
          return url ? [{ id: p.id, url }] : [];
        })
      : [];
    if (signatureUrl || photos.length) files[run.id] = { signatureUrl, photos };
  }
  return files;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAMES_CHUNK = 200;
/** O nome de cada perfil pelo id (só o nome), para o relatório dizer quem registrou pela tela e quem tratou. Id
 * que não é de perfil (o "qr" do link do operador) fica de fora sem consulta. */
export async function findProfileNames(ids: readonly string[]): Promise<Record<string, string>> {
  const wanted = [...new Set(ids)].filter(id => UUID.test(id));
  const names: Record<string, string> = {};
  for (let start = 0; start < wanted.length; start += NAMES_CHUNK) {
    const { data, error } = await getServiceClient()
      .from('profiles')
      .select('id, name')
      .in('id', wanted.slice(start, start + NAMES_CHUNK));
    if (error) throw new Error(`Falha ao ler os nomes: ${error.message}`);
    for (const row of (data ?? []) as { id: string; name: string | null }[]) if (row.name) names[row.id] = row.name;
  }
  return names;
}

/** Apaga arquivos do bucket sem derrubar a gravação: o que não sair fica órfão no bucket privado. */
async function removeFiles(paths: string[]): Promise<void> {
  if (!paths.length) return;
  await getServiceClient()
    .storage.from(CHECKLIST_BUCKET)
    .remove(paths)
    .catch(() => undefined);
}

/** Aplica a mutação. Nunca upsert: um registro apagado por outra pessoa não renasce pela edição. Os arquivos
 * (assinatura e fotos) sobem antes das linhas; se a gravação das linhas falhar, os que subiram saem. */
export async function applyChecklistMutation(mutation: ChecklistMutation): Promise<void> {
  const db = getServiceClient();
  const uploaded: string[] = [];
  try {
    for (const file of mutation.uploads) {
      const { error } = await db.storage
        .from(CHECKLIST_BUCKET)
        .upload(file.path, Buffer.from(file.data, 'base64'), { contentType: file.contentType, upsert: false });
      if (error) {
        // Bucket ausente: a 0048 não foi aplicada.
        if (/bucket not found/i.test(error.message)) throw new ChecklistUnavailableError(true);
        throw new Error(`Falha ao enviar o arquivo: ${error.message}`);
      }
      uploaded.push(file.path);
    }
    await applyRows(mutation);
  } catch (error) {
    await removeFiles(uploaded);
    throw error;
  }
  await removeFiles(mutation.removeFiles);
}

async function applyRows(mutation: ChecklistMutation): Promise<void> {
  const db = getServiceClient();
  if (mutation.deleteRuns.length) {
    const { error } = await db
      .from(RUNS)
      .delete()
      .eq('work_id', mutation.workId ?? '')
      .in('id', mutation.deleteRuns);
    check(error, 'excluir a inspeção');
  }
  if (mutation.insert.models.length)
    check((await db.from(MODELS).insert(mutation.insert.models.map(m => modelToRow(m)))).error, 'gravar o checklist');
  if (mutation.insert.equipment.length)
    check((await db.from(EQUIPMENT).insert(mutation.insert.equipment.map(equipmentToRow))).error, 'gravar o equipamento');
  if (mutation.insert.runs.length)
    check((await db.from(RUNS).insert(mutation.insert.runs.map(r => runToRow(r)))).error, 'gravar a inspeção');

  for (const model of mutation.update.models) {
    const { id, created_by, created_at, ...changes } = modelToRow(model, true);
    void created_by;
    void created_at;
    let { data, error } = await db.from(MODELS).update(changes).eq('id', id).select('id');
    // Sem a 0053 e sem pedir o local: grava como antes, sem a coluna nova.
    if (missingColumn(error) && !model.asksLocation) {
      const { asks_location, ...rest } = changes;
      void asks_location;
      ({ data, error } = await db.from(MODELS).update(rest).eq('id', id).select('id'));
    }
    check(error, 'atualizar o checklist');
    if (!data?.length) throw new ChecklistConflictError();
  }
  for (const equipment of mutation.update.equipment) {
    const { id, work_id, created_by, created_at, ...changes } = equipmentToRow(equipment);
    void created_by;
    void created_at;
    const { data, error } = await db.from(EQUIPMENT).update(changes).eq('id', id).eq('work_id', work_id).select('id');
    check(error, 'atualizar o equipamento');
    if (!data?.length) throw new ChecklistConflictError();
  }
  for (const links of mutation.equipmentModels) {
    const { data, error } = await db
      .from(EQUIPMENT)
      .update({ extra_model_ids: links.extraModelIds, hidden_model_ids: links.hiddenModelIds, updated_at: new Date().toISOString() })
      .eq('id', links.id)
      .eq('work_id', links.workId)
      .select('id');
    check(error, 'gravar os checklists do QR');
    if (!data?.length) throw new ChecklistConflictError();
  }
  for (const run of mutation.update.runs) {
    const { id, work_id, created_by, created_at, ...changes } = runToRow(run, true);
    void created_by;
    void created_at;
    let { data, error } = await db.from(RUNS).update(changes).eq('id', id).eq('work_id', work_id).select('id');
    // Sem a 0053 ou a 0054, e sem local nem empresa: grava como antes, sem as colunas novas.
    if (missingColumn(error, /location|operator_company/) && !run.location && !run.operatorCompany) {
      const { location, operator_company, ...rest } = changes;
      void location;
      void operator_company;
      ({ data, error } = await db.from(RUNS).update(rest).eq('id', id).eq('work_id', work_id).select('id'));
    }
    check(error, 'atualizar a inspeção');
    if (!data?.length) throw new ChecklistConflictError();
  }
}
