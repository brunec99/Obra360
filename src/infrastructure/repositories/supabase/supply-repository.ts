import { normalizeLobCalendar, type LobCalendar } from '../../../domain/lob-calendar';
import {
  SUPPLY_MIGRATION_MESSAGE,
  serviceKey,
  summarizeServiceBlocks,
  type ActivityExclusion,
  type ContractStep,
  type RecipeException,
  type RecipeLink,
  type ServiceStandardLink,
  type StandardActivity,
  type SupplyCatalog,
  type SupplyContract,
  type SupplyHistoryAction,
  type SupplyItem,
  type SupplyItemOverride,
  type SupplyWorkInput,
  SUPPLY_HISTORY_ENTITY,
} from '../../../domain/supply';
import { logRouteError } from '../../log';
import { getServiceClient } from './client';

/** Leitura e gravação do cronograma de suprimentos (migração 0078, 15/12/2026): o macrofluxo padrão
 * (`standard_activities`), os insumos e lead times (`supply_items`, `supply_item_overrides`), os insumos por atividade
 * (`standard_activity_items`, `work_activity_item_exceptions`), o de-para por obra (`lob_service_standards`,
 * `standard_activity_exclusions`) e as contratações registradas (`supply_contracts`). Fora do snapshot do
 * planejamento. Sem a 0078, tudo aqui lança `SupplyUnavailableError`, que as rotas transformam em "indisponível".
 *
 * O que a conta lê da Linha de Balanço (serviços, blocos, calendário, fluxos lançados) é só leitura e nunca falha
 * por falta da 0078: obra sem as tabelas da 0038 volta `lobAvailable: false`. */

const PAGE = 1000;
/** Ids por filtro `in`: vai na URL, e 100 ids não esbarram no limite dela. */
const IN_CHUNK = 100;

export class SupplyUnavailableError extends Error {
  constructor(message = SUPPLY_MIGRATION_MESSAGE) {
    super(message);
    this.name = 'SupplyUnavailableError';
  }
}
/** Nome repetido, ou gravação concorrente da mesma chave. */
export class SupplyConflictError extends Error {
  constructor(message = 'Já existe um cadastro com esse nome.') {
    super(message);
    this.name = 'SupplyConflictError';
  }
}

const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';
const missingColumn = (code?: string) => code === '42703' || code === 'PGRST204';
type DbError = { code?: string; message: string } | null;
function check(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code) || missingColumn(error.code)) throw new SupplyUnavailableError();
  if (error.code === '23505') throw new SupplyConflictError();
  if (error.code === '23503') throw new SupplyConflictError('A obra, a atividade ou o insumo não existe mais. Recarregue a página.');
  if (error.code === '23514') throw new SupplyConflictError('Valor fora do permitido. Confira os campos.');
  throw new Error(`Falha ao ${action}: ${error.message}`);
}

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Lê uma tabela inteira em páginas, opcionalmente presa a um `in` por lotes. */
async function readAll<T>(
  table: string,
  columns: string,
  order: string[],
  filter?: { column: string; values: readonly string[] },
): Promise<T[]> {
  const out: T[] = [];
  const batches = filter ? chunks(filter.values, IN_CHUNK) : [null];
  if (filter && !filter.values.length) return out;
  for (const batch of batches) {
    for (let from = 0; ; from += PAGE) {
      let query = getServiceClient().from(table).select(columns);
      if (batch && filter) query = query.in(filter.column, [...batch]);
      for (const column of order) query = query.order(column);
      const { data, error } = await query.range(from, from + PAGE - 1);
      check(error, `ler ${table}`);
      out.push(...((data ?? []) as unknown as T[]));
      if (!data || data.length < PAGE) break;
    }
  }
  return out;
}

// ----- Linhas (snake_case, como na migração) e conversões -----

type ActivityRow = {
  id: string;
  code: string;
  name: string;
  stage: string;
  order_index: number;
  active: boolean;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
};
type ItemRow = {
  id: string;
  name: string;
  kind: string;
  eap_days: number;
  approval1_days: number;
  quote_days: number;
  approval2_days: number;
  contract_days: number;
  supplier_days: number;
  supplier_confirmed: boolean;
  source: string;
  active: boolean;
  order_index: number;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
};
type OverrideRow = { item_id: string; work_id: string; supplier_days: number; source: string; updated_by: string; updated_at: string };
type RecipeRow = { standard_activity_id: string; item_id: string };
type ExceptionRow = {
  work_id: string;
  standard_activity_id: string;
  item_id: string;
  mode: string;
  updated_by: string;
  updated_at: string;
};
type LinkRow = {
  work_id: string;
  service_key: string;
  service_name: string;
  standard_activity_id: string | null;
  updated_by: string;
  updated_at: string;
};
type ExclusionRow = { work_id: string; standard_activity_id: string; created_by: string; created_at: string };
type ContractRow = {
  id: string;
  work_id: string;
  item_id: string;
  front: string;
  step: string;
  responsible: string;
  next_action: string;
  next_action_on: string | null;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
};

const n = (value: unknown) => Number(value) || 0;

export const activityFromRow = (r: ActivityRow): StandardActivity => ({
  id: r.id,
  code: r.code ?? '',
  name: r.name,
  stage: r.stage,
  orderIndex: n(r.order_index),
  active: r.active !== false,
  createdBy: r.created_by,
  createdAt: r.created_at,
  updatedBy: r.updated_by,
  updatedAt: r.updated_at,
});
const activityToRow = (a: StandardActivity): ActivityRow => ({
  id: a.id,
  code: a.code,
  name: a.name,
  stage: a.stage,
  order_index: a.orderIndex,
  active: a.active,
  created_by: a.createdBy,
  created_at: a.createdAt,
  updated_by: a.updatedBy,
  updated_at: a.updatedAt,
});
export const itemFromRow = (r: ItemRow): SupplyItem => ({
  id: r.id,
  name: r.name,
  // Valor fora da lista não acontece pelo check da migração; cai em material para a leitura nunca falhar.
  kind: r.kind === 'eqp' ? 'eqp' : r.kind === 'mo' ? 'mo' : 'mat',
  stepDays: {
    eap: n(r.eap_days),
    alcada1: n(r.approval1_days),
    cotacao: n(r.quote_days),
    alcada2: n(r.approval2_days),
    contrato: n(r.contract_days),
  },
  supplierDays: n(r.supplier_days),
  supplierConfirmed: r.supplier_confirmed === true,
  source: r.source ?? '',
  active: r.active !== false,
  orderIndex: n(r.order_index),
  createdBy: r.created_by,
  createdAt: r.created_at,
  updatedBy: r.updated_by,
  updatedAt: r.updated_at,
});
const itemToRow = (i: SupplyItem): ItemRow => ({
  id: i.id,
  name: i.name,
  kind: i.kind,
  eap_days: i.stepDays.eap,
  approval1_days: i.stepDays.alcada1,
  quote_days: i.stepDays.cotacao,
  approval2_days: i.stepDays.alcada2,
  contract_days: i.stepDays.contrato,
  supplier_days: i.supplierDays,
  supplier_confirmed: i.supplierConfirmed,
  source: i.source,
  active: i.active,
  order_index: i.orderIndex,
  created_by: i.createdBy,
  created_at: i.createdAt,
  updated_by: i.updatedBy,
  updated_at: i.updatedAt,
});
const overrideFromRow = (r: OverrideRow): SupplyItemOverride => ({
  itemId: r.item_id,
  workId: r.work_id,
  supplierDays: n(r.supplier_days),
  source: r.source ?? '',
  updatedBy: r.updated_by,
  updatedAt: r.updated_at,
});
const exceptionFromRow = (r: ExceptionRow): RecipeException => ({
  workId: r.work_id,
  activityId: r.standard_activity_id,
  itemId: r.item_id,
  mode: r.mode === 'remove' ? 'remove' : 'add',
  updatedBy: r.updated_by,
  updatedAt: r.updated_at,
});
const linkFromRow = (r: LinkRow): ServiceStandardLink => ({
  workId: r.work_id,
  serviceKey: r.service_key,
  serviceName: r.service_name,
  activityId: r.standard_activity_id ?? null,
  updatedBy: r.updated_by,
  updatedAt: r.updated_at,
});
const exclusionFromRow = (r: ExclusionRow): ActivityExclusion => ({
  workId: r.work_id,
  activityId: r.standard_activity_id,
  createdBy: r.created_by,
  createdAt: r.created_at,
});
export const contractFromRow = (r: ContractRow): SupplyContract => ({
  id: r.id,
  workId: r.work_id,
  itemId: r.item_id,
  front: r.front ?? '',
  step: (r.step as ContractStep) ?? 'nao_iniciada',
  responsible: r.responsible ?? '',
  nextAction: r.next_action ?? '',
  ...(r.next_action_on ? { nextActionOn: String(r.next_action_on).slice(0, 10) } : {}),
  createdBy: r.created_by,
  createdAt: r.created_at,
  updatedBy: r.updated_by,
  updatedAt: r.updated_at,
});

// ----- Catálogo (vale para todas as obras) -----

export async function listStandardActivities(): Promise<StandardActivity[]> {
  const rows = await readAll<ActivityRow>('standard_activities', '*', ['order_index', 'name', 'id']);
  return rows.map(activityFromRow);
}
export async function listSupplyItems(): Promise<SupplyItem[]> {
  const rows = await readAll<ItemRow>('supply_items', '*', ['order_index', 'name', 'id']);
  return rows.map(itemFromRow);
}
export async function listRecipe(): Promise<RecipeLink[]> {
  const rows = await readAll<RecipeRow>('standard_activity_items', 'standard_activity_id, item_id', ['standard_activity_id', 'item_id']);
  return rows.map(r => ({ activityId: r.standard_activity_id, itemId: r.item_id }));
}
export async function listOverrides(): Promise<SupplyItemOverride[]> {
  const rows = await readAll<OverrideRow>('supply_item_overrides', '*', ['item_id', 'work_id']);
  return rows.map(overrideFromRow);
}

/** O catálogo inteiro numa leitura (quatro tabelas, em paralelo). */
export async function loadSupplyCatalog(): Promise<SupplyCatalog> {
  const [activities, items, recipe, overrides] = await Promise.all([
    listStandardActivities(),
    listSupplyItems(),
    listRecipe(),
    listOverrides(),
  ]);
  return { activities, items, recipe, overrides };
}

export async function insertStandardActivity(activity: StandardActivity): Promise<void> {
  const { error } = await getServiceClient().from('standard_activities').insert(activityToRow(activity));
  check(error, 'gravar em standard_activities');
}
/** Atualiza por id, nunca upsert: uma atividade apagada por outra pessoa não pode renascer. */
export async function updateStandardActivity(activity: StandardActivity): Promise<void> {
  const row: Partial<ActivityRow> = activityToRow(activity);
  delete row.id;
  delete row.created_by;
  delete row.created_at;
  const { data, error } = await getServiceClient().from('standard_activities').update(row).eq('id', activity.id).select('id');
  check(error, 'atualizar standard_activities');
  if (!data?.length) throw new SupplyConflictError('Atividade não encontrada. Recarregue a página.');
}

export async function insertSupplyItem(item: SupplyItem): Promise<void> {
  const { error } = await getServiceClient().from('supply_items').insert(itemToRow(item));
  check(error, 'gravar em supply_items');
}
export async function updateSupplyItem(item: SupplyItem): Promise<void> {
  const row: Partial<ItemRow> = itemToRow(item);
  delete row.id;
  delete row.created_by;
  delete row.created_at;
  const { data, error } = await getServiceClient().from('supply_items').update(row).eq('id', item.id).select('id');
  check(error, 'atualizar supply_items');
  if (!data?.length) throw new SupplyConflictError('Insumo não encontrado. Recarregue a página.');
}

/** Grava ou apaga (`supplierDays: null`) o lead time próprio de uma obra. */
export async function setSupplyOverride(
  override: { itemId: string; workId: string; supplierDays: number | null; source: string },
  actorId: string,
  now: string,
): Promise<void> {
  const client = getServiceClient();
  if (override.supplierDays === null) {
    const { error } = await client.from('supply_item_overrides').delete().eq('item_id', override.itemId).eq('work_id', override.workId);
    check(error, 'apagar de supply_item_overrides');
    return;
  }
  const { error } = await client.from('supply_item_overrides').upsert(
    {
      item_id: override.itemId,
      work_id: override.workId,
      supplier_days: override.supplierDays,
      source: override.source,
      updated_by: actorId,
      updated_at: now,
    },
    { onConflict: 'item_id,work_id' },
  );
  check(error, 'gravar em supply_item_overrides');
}

/** Substitui os insumos de UMA atividade: apaga os que saíram e insere os novos. Devolve antes e depois. */
export async function replaceRecipe(
  activityId: string,
  itemIds: readonly string[],
  actorId: string,
  now: string,
): Promise<{ before: string[]; after: string[] }> {
  const client = getServiceClient();
  const { data, error } = await client.from('standard_activity_items').select('item_id').eq('standard_activity_id', activityId);
  check(error, 'ler standard_activity_items');
  const before = ((data ?? []) as { item_id: string }[]).map(r => r.item_id);
  const wanted = new Set(itemIds);
  const remove = before.filter(id => !wanted.has(id));
  const insert = [...wanted].filter(id => !before.includes(id));
  if (remove.length) {
    const del = await client.from('standard_activity_items').delete().eq('standard_activity_id', activityId).in('item_id', remove);
    check(del.error, 'apagar de standard_activity_items');
  }
  if (insert.length) {
    const ins = await client.from('standard_activity_items').upsert(
      insert.map(item_id => ({ standard_activity_id: activityId, item_id, created_by: actorId, created_at: now })),
      { onConflict: 'standard_activity_id,item_id', ignoreDuplicates: true },
    );
    check(ins.error, 'gravar em standard_activity_items');
  }
  return { before, after: [...wanted] };
}

// ----- Por obra -----

export async function listServiceStandards(workIds?: readonly string[]): Promise<ServiceStandardLink[]> {
  const rows = await readAll<LinkRow>(
    'lob_service_standards',
    '*',
    ['work_id', 'service_key'],
    workIds ? { column: 'work_id', values: workIds } : undefined,
  );
  return rows.map(linkFromRow);
}
export async function listExclusions(workIds: readonly string[]): Promise<ActivityExclusion[]> {
  const rows = await readAll<ExclusionRow>('standard_activity_exclusions', '*', ['work_id', 'standard_activity_id'], {
    column: 'work_id',
    values: workIds,
  });
  return rows.map(exclusionFromRow);
}
export async function listRecipeExceptions(workIds: readonly string[]): Promise<RecipeException[]> {
  const rows = await readAll<ExceptionRow>('work_activity_item_exceptions', '*', ['work_id', 'standard_activity_id', 'item_id'], {
    column: 'work_id',
    values: workIds,
  });
  return rows.map(exceptionFromRow);
}
export async function listContracts(workIds: readonly string[]): Promise<SupplyContract[]> {
  const rows = await readAll<ContractRow>('supply_contracts', '*', ['work_id', 'item_id', 'front'], { column: 'work_id', values: workIds });
  return rows.map(contractFromRow);
}

/** Grava o de-para de serviços de UMA obra: `activityId` texto ou `null` (fora do padrão) faz upsert; `undefined`
 * apaga a ligação gravada. Devolve as ligações de antes dos serviços tocados (para o histórico). */
export async function writeServiceStandards(
  workId: string,
  links: readonly { serviceName: string; activityId: string | null | undefined }[],
  actorId: string,
  now: string,
): Promise<ServiceStandardLink[]> {
  const client = getServiceClient();
  const keys = links.map(l => serviceKey(l.serviceName));
  const before = (await listServiceStandards([workId])).filter(l => keys.includes(l.serviceKey));
  const upserts = links
    .filter(l => l.activityId !== undefined)
    .map(l => ({
      work_id: workId,
      service_key: serviceKey(l.serviceName),
      service_name: l.serviceName,
      standard_activity_id: l.activityId ?? null,
      updated_by: actorId,
      updated_at: now,
    }));
  const removes = links.filter(l => l.activityId === undefined).map(l => serviceKey(l.serviceName));
  for (const batch of chunks(upserts, PAGE)) {
    const { error } = await client.from('lob_service_standards').upsert(batch, { onConflict: 'work_id,service_key' });
    check(error, 'gravar em lob_service_standards');
  }
  for (const batch of chunks(removes, IN_CHUNK)) {
    const { error } = await client.from('lob_service_standards').delete().eq('work_id', workId).in('service_key', batch);
    check(error, 'apagar de lob_service_standards');
  }
  return before;
}

export async function setActivityExclusion(
  workId: string,
  activityId: string,
  excluded: boolean,
  actorId: string,
  now: string,
): Promise<void> {
  const client = getServiceClient();
  if (!excluded) {
    const { error } = await client
      .from('standard_activity_exclusions')
      .delete()
      .eq('work_id', workId)
      .eq('standard_activity_id', activityId);
    check(error, 'apagar de standard_activity_exclusions');
    return;
  }
  const { error } = await client
    .from('standard_activity_exclusions')
    .upsert(
      { work_id: workId, standard_activity_id: activityId, created_by: actorId, created_at: now },
      { onConflict: 'work_id,standard_activity_id', ignoreDuplicates: true },
    );
  check(error, 'gravar em standard_activity_exclusions');
}

/** Grava ou apaga (`mode: null`) a exceção de uma obra numa atividade. */
export async function setRecipeException(
  exception: { workId: string; activityId: string; itemId: string; mode: 'add' | 'remove' | null },
  actorId: string,
  now: string,
): Promise<void> {
  const client = getServiceClient();
  if (exception.mode === null) {
    const { error } = await client
      .from('work_activity_item_exceptions')
      .delete()
      .eq('work_id', exception.workId)
      .eq('standard_activity_id', exception.activityId)
      .eq('item_id', exception.itemId);
    check(error, 'apagar de work_activity_item_exceptions');
    return;
  }
  const { error } = await client.from('work_activity_item_exceptions').upsert(
    {
      work_id: exception.workId,
      standard_activity_id: exception.activityId,
      item_id: exception.itemId,
      mode: exception.mode,
      updated_by: actorId,
      updated_at: now,
    },
    { onConflict: 'work_id,standard_activity_id,item_id' },
  );
  check(error, 'gravar em work_activity_item_exceptions');
}

/** A contratação registrada de (obra, insumo, frente), ou nada. */
export async function findContract(workId: string, itemId: string, front: string): Promise<SupplyContract | undefined> {
  const { data, error } = await getServiceClient()
    .from('supply_contracts')
    .select('*')
    .eq('work_id', workId)
    .eq('item_id', itemId)
    .eq('front', front)
    .maybeSingle();
  check(error, 'ler supply_contracts');
  return data ? contractFromRow(data as ContractRow) : undefined;
}

/** Grava a contratação (upsert pela chave obra × insumo × frente). */
export async function upsertContract(contract: SupplyContract): Promise<void> {
  const { error } = await getServiceClient()
    .from('supply_contracts')
    .upsert(
      {
        id: contract.id,
        work_id: contract.workId,
        item_id: contract.itemId,
        front: contract.front,
        step: contract.step,
        responsible: contract.responsible,
        next_action: contract.nextAction,
        next_action_on: contract.nextActionOn ?? null,
        created_by: contract.createdBy,
        created_at: contract.createdAt,
        updated_by: contract.updatedBy,
        updated_at: contract.updatedAt,
      },
      { onConflict: 'work_id,item_id,front' },
    );
  check(error, 'gravar em supply_contracts');
}
export async function deleteContract(workId: string, itemId: string, front: string): Promise<void> {
  const { error } = await getServiceClient()
    .from('supply_contracts')
    .delete()
    .eq('work_id', workId)
    .eq('item_id', itemId)
    .eq('front', front);
  check(error, 'apagar de supply_contracts');
}

// ----- O que a conta lê da Linha de Balanço (só leitura) -----

/** Lê uma tabela da Linha de Balanço da obra; `null` = banco sem a 0038. */
async function lobRows<T>(table: string, columns: string, workId: string, order: string): Promise<T[] | null> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await getServiceClient()
      .from(table)
      .select(columns)
      .eq('work_id', workId)
      .order(order)
      .range(from, from + PAGE - 1);
    if (error) {
      if (missingTable(error.code)) return null;
      throw new Error(`Falha ao ler ${table}: ${error.message}`);
    }
    all.push(...((data ?? []) as unknown as T[]));
    if (!data || data.length < PAGE) return all;
  }
}

export interface SupplyLobSources {
  lobAvailable: boolean;
  calendar?: LobCalendar;
  services: SupplyWorkInput['services'];
  /** Chave do serviço → atividades padrão dadas pelos fluxos LANÇADOS na obra (regra 4). */
  flowLinks: SupplyWorkInput['flowLinks'];
}

/** Serviços com os blocos resumidos, calendário e as ligações dos fluxos lançados na obra. Sem a 0038 volta
 * `lobAvailable: false`; sem calendário gravado (ou sem a 0056), `calendar` ausente. */
export async function loadSupplyLobSources(workId: string): Promise<SupplyLobSources> {
  const [services, blocks, launches, calendar] = await Promise.all([
    lobRows<{ id: string; name: string }>('lob_services', 'id, name', workId, 'order_index'),
    lobRows<{ service_id: string; start_on: string; duration_days: number; actual_start: string | null }>(
      'lob_activities',
      'service_id, start_on, duration_days, actual_start',
      workId,
      'id',
    ),
    lobRows<{ flow_id: string | null }>('lob_launches', 'flow_id', workId, 'launched_at'),
    getServiceClient().from('lob_calendars').select('weekdays, holidays').eq('work_id', workId).maybeSingle(),
  ]);
  if (!services || !blocks) return { lobAvailable: false, services: [], flowLinks: [] };
  let cal: LobCalendar | undefined;
  if (!calendar.error && calendar.data) {
    try {
      const row = calendar.data as { weekdays: number[]; holidays: string[] };
      cal = normalizeLobCalendar({
        weekdays: (row.weekdays ?? []).map(Number),
        holidays: (row.holidays ?? []).map(d => String(d).slice(0, 10)),
      });
    } catch (cause) {
      logRouteError('supply loadSupplyLobSources (calendário)', cause, { workId });
    }
  }
  const summarized = summarizeServiceBlocks(
    services,
    blocks.map(b => ({
      serviceId: b.service_id,
      start: String(b.start_on).slice(0, 10),
      durationDays: Number(b.duration_days) || 1,
      ...(b.actual_start ? { actualStart: String(b.actual_start).slice(0, 10) } : {}),
    })),
    cal,
  );
  const flowIds = [...new Set((launches ?? []).map(l => l.flow_id).filter((id): id is string => Boolean(id)))];
  const flowLinks = new Map<string, Set<string>>();
  if (flowIds.length) {
    const { data, error } = await getServiceClient().from('service_flows').select('id, document').in('id', flowIds);
    if (error) logRouteError('supply loadSupplyLobSources (fluxos)', error, { workId });
    for (const flow of (data ?? []) as { id: string; document: { services?: unknown } | null }[]) {
      const list = Array.isArray(flow.document?.services)
        ? (flow.document!.services as { name?: unknown; standardActivityId?: unknown }[])
        : [];
      for (const s of list) {
        if (typeof s.name !== 'string' || typeof s.standardActivityId !== 'string' || !s.standardActivityId) continue;
        const key = serviceKey(s.name);
        const set = flowLinks.get(key) ?? new Set<string>();
        set.add(s.standardActivityId);
        flowLinks.set(key, set);
      }
    }
  }
  return {
    lobAvailable: true,
    ...(cal ? { calendar: cal } : {}),
    services: summarized,
    flowLinks: [...flowLinks].map(([serviceKey, set]) => ({ serviceKey, activityIds: [...set] })),
  };
}

/** Obras liberadas à pessoa, só as ativas, em ordem de código. */
export async function loadSupplyWorks(workIds: readonly string[]): Promise<{ workId: string; code: string; name: string }[]> {
  if (!workIds.length) return [];
  const all: { id: string; code: string | null; name: string; active: boolean | null }[] = [];
  for (const batch of chunks(workIds, IN_CHUNK)) {
    const { data, error } = await getServiceClient().from('works').select('id,code,name,active').in('id', batch);
    if (error) throw new Error(`Falha ao ler as obras: ${error.message}`);
    all.push(...((data ?? []) as typeof all));
  }
  return all
    .filter(work => work.active !== false)
    .map(work => ({ workId: work.id, code: work.code ?? '', name: work.name }))
    .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR') || a.name.localeCompare(b.name, 'pt-BR'));
}

/** Nomes das pessoas (id → nome), para "quem mudou". Ids que não são de pessoa (a migração) ficam de fora. */
export async function loadPeopleNames(ids: readonly string[]): Promise<Record<string, string>> {
  const wanted = [...new Set(ids.filter(id => /^[0-9a-f-]{36}$/i.test(id)))];
  const out: Record<string, string> = {};
  for (const batch of chunks(wanted, IN_CHUNK)) {
    const { data, error } = await getServiceClient().from('profiles').select('id, name').in('id', batch);
    if (error) {
      logRouteError('supply loadPeopleNames', error, {});
      return out;
    }
    for (const r of (data ?? []) as { id: string; name: string }[]) out[r.id] = r.name;
  }
  return out;
}

// ----- Histórico (regras 5 e 11) -----

/** Uma mudança do cronograma de suprimentos em `history_events` (`entity_type = 'supply'`). */
export async function recordSupplyHistory(record: {
  id: string;
  entityId: string;
  action: SupplyHistoryAction;
  authorId: string;
  occurredAt: string;
  changes: Record<string, unknown>;
}): Promise<void> {
  const { error } = await getServiceClient().from('history_events').insert({
    id: record.id,
    entity_id: record.entityId,
    entity_type: SUPPLY_HISTORY_ENTITY,
    action: record.action,
    author_id: record.authorId,
    occurred_at: record.occurredAt,
    changes: record.changes,
  });
  if (error) throw new Error(`Falha ao gravar o histórico do cronograma de suprimentos: ${error.message}`);
}
