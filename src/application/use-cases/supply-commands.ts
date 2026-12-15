import {
  CONTRACT_STEP_LABELS,
  INTERNAL_STEPS,
  INTERNAL_STEP_LABELS,
  SUPPLY_KIND_LABELS,
  internalDays,
  isContractStep,
  isEmptyContract,
  isSupplyKind,
  normalizeText,
  serviceKey,
  type ActivityExclusion,
  type ActivityExclusionCommand,
  type ContractStep,
  type RecipeCommand,
  type RecipeException,
  type RecipeExceptionCommand,
  type RecipeExceptionMode,
  type ServiceStandardLink,
  type ServiceStandardsCommand,
  type StandardActivity,
  type StandardActivityInput,
  type StepDays,
  type SupplyCatalog,
  type SupplyContract,
  type SupplyContractCommand,
  type SupplyHistoryAction,
  type SupplyItem,
  type SupplyItemInput,
  type SupplyKind,
  type SupplyOverrideCommand,
  SUPPLY_CATALOG_ENTITY_ID,
} from '../../domain/supply';
import { hasSectionAccess, type ModuleAccess } from '../module-access';

/** Gravações do cronograma de suprimentos (15/12/2026, modelo "Cronograma de suprimentos", migração 0078): as rotas
 * `POST /api/suprimentos/*` chamam estas funções. Cada uma recebe o comando já conferido pelos `normalize*` do domínio
 * (`parseSupplyCommand`), confere no catálogo os ids que o comando cita, grava pelo repositório e deixa UM evento no
 * histórico (`history_events`, `entity_type = 'supply'`) com o antes e o depois por nome. Gravação que não muda nada
 * não grava nem deixa histórico.
 *
 * O repositório entra como `SupplyStore` (as rotas passam o módulo `supply-repository` inteiro), para os testes
 * trocarem o banco por uma memória. Recusa de regra sai como `SupplyCommandError`, com a mensagem pronta para a tela
 * e o código HTTP; os erros do banco (`SupplyConflictError`, `SupplyUnavailableError`) passam direto para a rota.
 *
 * O histórico nunca derruba a gravação: se ele falhar, a falha vai para `ctx.onHistoryError` (a rota registra no log)
 * e a resposta continua sendo a da gravação feita, como na central de compras de 09/12. */

// ─── Erros, contexto e porta do repositório ─────────────────────────────────────

export class SupplyCommandError extends Error {
  readonly status: 400 | 404 | 409;
  constructor(message: string, status: 400 | 404 | 409 = 400) {
    super(message);
    this.name = 'SupplyCommandError';
    this.status = status;
  }
}
const reject = (message: string, status: 400 | 404 | 409 = 400): never => {
  throw new SupplyCommandError(message, status);
};

export interface SupplyCommandContext {
  actorId: string;
  /** Instante ISO da gravação. */
  now: string;
  newId: () => string;
  /** A gravação do histórico falhou (a gravação principal já foi feita). */
  onHistoryError?: (cause: unknown) => void;
}

/** O que os comandos usam do repositório (`supply-repository.ts`), com os mesmos nomes. */
export interface SupplyStore {
  loadSupplyCatalog(): Promise<SupplyCatalog>;
  insertStandardActivity(activity: StandardActivity): Promise<void>;
  updateStandardActivity(activity: StandardActivity): Promise<void>;
  insertSupplyItem(item: SupplyItem): Promise<void>;
  updateSupplyItem(item: SupplyItem): Promise<void>;
  setSupplyOverride(
    override: { itemId: string; workId: string; supplierDays: number | null; source: string },
    actorId: string,
    now: string,
  ): Promise<void>;
  replaceRecipe(
    activityId: string,
    itemIds: readonly string[],
    actorId: string,
    now: string,
  ): Promise<{ before: string[]; after: string[] }>;
  writeServiceStandards(
    workId: string,
    links: readonly { serviceName: string; activityId: string | null | undefined }[],
    actorId: string,
    now: string,
  ): Promise<ServiceStandardLink[]>;
  listExclusions(workIds: readonly string[]): Promise<ActivityExclusion[]>;
  setActivityExclusion(workId: string, activityId: string, excluded: boolean, actorId: string, now: string): Promise<void>;
  listRecipeExceptions(workIds: readonly string[]): Promise<RecipeException[]>;
  setRecipeException(
    exception: { workId: string; activityId: string; itemId: string; mode: RecipeExceptionMode | null },
    actorId: string,
    now: string,
  ): Promise<void>;
  findContract(workId: string, itemId: string, front: string): Promise<SupplyContract | undefined>;
  upsertContract(contract: SupplyContract): Promise<void>;
  deleteContract(workId: string, itemId: string, front: string): Promise<void>;
  recordSupplyHistory(record: {
    id: string;
    entityId: string;
    action: SupplyHistoryAction;
    authorId: string;
    occurredAt: string;
    changes: Record<string, unknown>;
  }): Promise<void>;
}

// ─── Acesso (regra 1) ───────────────────────────────────────────────────────────

export const SUPPLY_NO_PROFILE_MESSAGE = 'Perfil não provisionado. Contate o gestor.';
export const SUPPLY_WORK_DENIED_MESSAGE = 'Você não tem acesso a esta obra.';
export const SUPPLY_EDIT_DENIED_MESSAGE = 'Só quem tem o módulo Suprimentos, sem ser consulta, faz esta alteração.';
export const SUPPLY_WORK_EDIT_DENIED_MESSAGE = 'Só quem tem o módulo Suprimentos ou edita a Linha de Balanço faz esta alteração.';

/** `canEdit`: cadastros gerais e contratações (módulo Suprimentos, chave `compras`, fora o papel consulta).
 * `canEditWork`: de-para, "não se aplica" e exceções da obra (`canEdit`, ou o Longo prazo fora o papel consulta), a
 * mesma ideia do `canEditLinks` da central de compras. Quem desenvolve e os admins têm os dois módulos. */
export function supplyAccess(access: ModuleAccess & { profile: { role?: string } | null }): { canEdit: boolean; canEditWork: boolean } {
  const editor = !!access.profile && access.profile.role !== 'viewer';
  const canEdit = editor && hasSectionAccess('compras', access);
  return { canEdit, canEditWork: canEdit || (editor && hasSectionAccess('longo-prazo', access)) };
}

// ─── Leitura do corpo ───────────────────────────────────────────────────────────

/** Roda o `normalize*` do domínio e transforma a recusa dele em `SupplyCommandError` 400. */
export function parseSupplyCommand<T>(normalize: (input: unknown) => T, body: unknown): T {
  try {
    return normalize(body);
  } catch (cause) {
    throw new SupplyCommandError(cause instanceof Error && cause.message ? cause.message : 'Pedido inválido.', 400);
  }
}

/** Corpo de `POST /api/suprimentos/insumos` e `/atividades`: o cadastro, o `id` (ausente = novo) e a ordem opcional. */
export interface CatalogEntryBody<T> {
  id?: string;
  orderIndex?: number;
  input: T;
}
export const SUPPLY_ORDER_LIMIT = 1_000_000;
export function parseCatalogEntry<T>(normalize: (input: unknown) => T, body: unknown): CatalogEntryBody<T> {
  const input = parseSupplyCommand(normalize, body);
  const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const id =
    raw.id === undefined || raw.id === null || raw.id === ''
      ? undefined
      : typeof raw.id === 'string'
        ? raw.id
        : reject('Cadastro inválido.');
  const orderIndex =
    raw.orderIndex === undefined || raw.orderIndex === null
      ? undefined
      : typeof raw.orderIndex === 'number' && Number.isInteger(raw.orderIndex) && Math.abs(raw.orderIndex) <= SUPPLY_ORDER_LIMIT
        ? raw.orderIndex
        : reject('Ordem inválida.');
  return { ...(id ? { id } : {}), ...(orderIndex === undefined ? {} : { orderIndex }), input };
}

// ─── Histórico: o que fica gravado em `changes` ─────────────────────────────────

export interface ItemSnapshot {
  name: string;
  kind: SupplyKind;
  stepDays: StepDays;
  supplierDays: number;
  supplierConfirmed: boolean;
  source: string;
  active: boolean;
  orderIndex: number;
}
export interface ActivitySnapshot {
  code: string;
  name: string;
  stage: string;
  orderIndex: number;
  active: boolean;
}
export interface ContractSnapshot {
  step: ContractStep;
  stepLabel: string;
  responsible: string;
  nextAction: string;
  nextActionOn: string | null;
}
/** Estado gravado de um serviço no de-para: ligado a uma atividade, fora do padrão ou sem ligação. */
export interface ServiceLinkState {
  kind: 'atividade' | 'fora' | 'nenhuma';
  activityId: string | null;
  label: string;
}

const itemSnapshot = (i: SupplyItem): ItemSnapshot => ({
  name: i.name,
  kind: i.kind,
  stepDays: { ...i.stepDays },
  supplierDays: i.supplierDays,
  supplierConfirmed: i.supplierConfirmed,
  source: i.source,
  active: i.active,
  orderIndex: i.orderIndex,
});
const activitySnapshot = (a: StandardActivity): ActivitySnapshot => ({
  code: a.code,
  name: a.name,
  stage: a.stage,
  orderIndex: a.orderIndex,
  active: a.active,
});
const contractSnapshot = (c: Pick<SupplyContract, 'step' | 'responsible' | 'nextAction' | 'nextActionOn'>): ContractSnapshot => ({
  step: c.step,
  stepLabel: CONTRACT_STEP_LABELS[c.step],
  responsible: c.responsible,
  nextAction: c.nextAction,
  nextActionOn: c.nextActionOn ?? null,
});
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function recordHistory(
  store: SupplyStore,
  ctx: SupplyCommandContext,
  entityId: string,
  action: SupplyHistoryAction,
  changes: Record<string, unknown>,
): Promise<void> {
  try {
    await store.recordSupplyHistory({ id: ctx.newId(), entityId, action, authorId: ctx.actorId, occurredAt: ctx.now, changes });
  } catch (cause) {
    ctx.onHistoryError?.(cause);
  }
}

const nextOrder = (list: readonly { orderIndex: number }[]) => list.reduce((max, x) => Math.max(max, x.orderIndex), 0) + 10;
const sameName = (a: string, b: string) => normalizeText(a) === normalizeText(b);
const NOT_FOUND = {
  activity: 'Atividade não encontrada. Recarregue a página.',
  item: 'Insumo não encontrado. Recarregue a página.',
};

// ─── Cadastros gerais (regras 2, 5 e 7; entity_id = supply-catalog) ─────────────

/** Cria (sem `id`) ou altera uma atividade do macrofluxo padrão. Nome único (sem diferença de acento e maiúscula);
 * a ordem nova é a maior + 10 quando não vem. Atividade não se exclui: desativa. */
export async function saveStandardActivity(
  store: SupplyStore,
  body: CatalogEntryBody<StandardActivityInput>,
  ctx: SupplyCommandContext,
): Promise<{ activity: StandardActivity }> {
  const { id, orderIndex, input } = body;
  const catalog = await store.loadSupplyCatalog();
  const twin = catalog.activities.find(a => a.id !== id && sameName(a.name, input.name));
  if (twin) reject(`Já existe a atividade "${twin.name}".`, 409);
  const existing = id ? catalog.activities.find(a => a.id === id) : undefined;
  if (id && !existing) reject(NOT_FOUND.activity, 404);
  if (existing) {
    const next: StandardActivity = {
      ...existing,
      ...input,
      orderIndex: orderIndex ?? existing.orderIndex,
      updatedBy: ctx.actorId,
      updatedAt: ctx.now,
    };
    const before = activitySnapshot(existing);
    const after = activitySnapshot(next);
    if (sameJson(before, after)) return { activity: existing };
    await store.updateStandardActivity(next);
    await recordHistory(store, ctx, SUPPLY_CATALOG_ENTITY_ID, 'set_standard_activity', {
      v: 1,
      activityId: next.id,
      name: next.name,
      created: false,
      before,
      after,
    });
    return { activity: next };
  }
  const activity: StandardActivity = {
    id: ctx.newId(),
    ...input,
    orderIndex: orderIndex ?? nextOrder(catalog.activities),
    createdBy: ctx.actorId,
    createdAt: ctx.now,
    updatedBy: ctx.actorId,
    updatedAt: ctx.now,
  };
  await store.insertStandardActivity(activity);
  await recordHistory(store, ctx, SUPPLY_CATALOG_ENTITY_ID, 'set_standard_activity', {
    v: 1,
    activityId: activity.id,
    name: activity.name,
    created: true,
    before: null,
    after: activitySnapshot(activity),
  });
  return { activity };
}

/** Cria (sem `id`) ou altera um insumo (regra 5): nome único, tipo, dias de cada etapa interna, fornecedor, fonte.
 * Insumo não se exclui: desativa. */
export async function saveSupplyItem(
  store: SupplyStore,
  body: CatalogEntryBody<SupplyItemInput>,
  ctx: SupplyCommandContext,
): Promise<{ item: SupplyItem }> {
  const { id, orderIndex, input } = body;
  const catalog = await store.loadSupplyCatalog();
  const twin = catalog.items.find(i => i.id !== id && sameName(i.name, input.name));
  if (twin) reject(`Já existe o insumo "${twin.name}".`, 409);
  const existing = id ? catalog.items.find(i => i.id === id) : undefined;
  if (id && !existing) reject(NOT_FOUND.item, 404);
  if (existing) {
    const next: SupplyItem = {
      ...existing,
      ...input,
      stepDays: { ...input.stepDays },
      orderIndex: orderIndex ?? existing.orderIndex,
      updatedBy: ctx.actorId,
      updatedAt: ctx.now,
    };
    const before = itemSnapshot(existing);
    const after = itemSnapshot(next);
    if (sameJson(before, after)) return { item: existing };
    await store.updateSupplyItem(next);
    await recordHistory(store, ctx, SUPPLY_CATALOG_ENTITY_ID, 'set_supply_item', {
      v: 1,
      itemId: next.id,
      name: next.name,
      created: false,
      before,
      after,
    });
    return { item: next };
  }
  const item: SupplyItem = {
    id: ctx.newId(),
    ...input,
    stepDays: { ...input.stepDays },
    orderIndex: orderIndex ?? nextOrder(catalog.items),
    createdBy: ctx.actorId,
    createdAt: ctx.now,
    updatedBy: ctx.actorId,
    updatedAt: ctx.now,
  };
  await store.insertSupplyItem(item);
  await recordHistory(store, ctx, SUPPLY_CATALOG_ENTITY_ID, 'set_supply_item', {
    v: 1,
    itemId: item.id,
    name: item.name,
    created: true,
    before: null,
    after: itemSnapshot(item),
  });
  return { item };
}

/** Os insumos de UMA atividade padrão, para todas as obras (regra 7): a lista inteira substitui a de antes. Insumo
 * inativo só continua se já estava na atividade. */
export async function saveRecipe(store: SupplyStore, command: RecipeCommand, ctx: SupplyCommandContext): Promise<{ itemIds: string[] }> {
  const catalog = await store.loadSupplyCatalog();
  const activity = catalog.activities.find(a => a.id === command.activityId) ?? reject(NOT_FOUND.activity);
  const items = new Map(catalog.items.map(i => [i.id, i]));
  const current = new Set(catalog.recipe.filter(r => r.activityId === activity.id).map(r => r.itemId));
  for (const itemId of command.itemIds) {
    const item = items.get(itemId) ?? reject(NOT_FOUND.item);
    if (!item.active && !current.has(itemId)) reject(`O insumo ${item.name} está inativo.`);
  }
  const { before, after } = await store.replaceRecipe(activity.id, command.itemIds, ctx.actorId, ctx.now);
  const named = (ids: readonly string[]) => ids.map(id => ({ itemId: id, itemName: items.get(id)?.name ?? 'Insumo excluído' }));
  const added = after.filter(id => !before.includes(id));
  const removed = before.filter(id => !after.includes(id));
  if (added.length || removed.length)
    await recordHistory(store, ctx, SUPPLY_CATALOG_ENTITY_ID, 'set_recipe', {
      v: 1,
      activityId: activity.id,
      activityName: activity.name,
      added: named(added),
      removed: named(removed),
      after: named(after),
    });
  return { itemIds: after };
}

// ─── Por obra (regras 3, 6, 7 e 11; entity_id = id da obra) ─────────────────────

/** Dias do fornecedor próprios de uma obra (regra 6); `supplierDays: null` volta ao do insumo. */
export async function saveSupplyOverride(
  store: SupplyStore,
  command: SupplyOverrideCommand,
  ctx: SupplyCommandContext,
): Promise<{ ok: true }> {
  const catalog = await store.loadSupplyCatalog();
  const item = catalog.items.find(i => i.id === command.itemId) ?? reject(NOT_FOUND.item);
  const existing = catalog.overrides.find(o => o.itemId === command.itemId && o.workId === command.workId);
  const before = existing ? { supplierDays: existing.supplierDays, source: existing.source } : null;
  const after = command.supplierDays === null ? null : { supplierDays: command.supplierDays, source: command.source };
  if (sameJson(before, after)) return { ok: true };
  if (after && !before && !item.active) reject(`O insumo ${item.name} está inativo.`);
  await store.setSupplyOverride(command, ctx.actorId, ctx.now);
  await recordHistory(store, ctx, command.workId, 'set_override', {
    v: 1,
    itemId: item.id,
    itemName: item.name,
    itemSupplierDays: item.supplierDays,
    before,
    after,
  });
  return { ok: true };
}

/** Numa obra, acrescentar ou tirar um insumo de uma atividade (regra 7); `mode: null` desfaz a exceção. */
export async function saveRecipeException(
  store: SupplyStore,
  command: RecipeExceptionCommand,
  ctx: SupplyCommandContext,
): Promise<{ ok: true }> {
  const [catalog, exceptions] = await Promise.all([store.loadSupplyCatalog(), store.listRecipeExceptions([command.workId])]);
  const activity = catalog.activities.find(a => a.id === command.activityId) ?? reject(NOT_FOUND.activity);
  const item = catalog.items.find(i => i.id === command.itemId) ?? reject(NOT_FOUND.item);
  const before = exceptions.find(e => e.activityId === activity.id && e.itemId === item.id)?.mode ?? null;
  if (before === command.mode) return { ok: true };
  if (command.mode === 'add' && !activity.active) reject(`A atividade ${activity.name} está inativa.`);
  if (command.mode === 'add' && !item.active) reject(`O insumo ${item.name} está inativo.`);
  await store.setRecipeException(command, ctx.actorId, ctx.now);
  await recordHistory(store, ctx, command.workId, 'set_recipe_exception', {
    v: 1,
    activityId: activity.id,
    activityName: activity.name,
    itemId: item.id,
    itemName: item.name,
    before,
    after: command.mode,
  });
  return { ok: true };
}

/** De-para de serviços de uma obra (regra 3): ligar a uma atividade ativa, "fora do padrão" (`null`) ou apagar a
 * ligação gravada (`undefined`). O histórico leva só os serviços que mudaram. */
export async function saveServiceStandards(
  store: SupplyStore,
  command: ServiceStandardsCommand,
  ctx: SupplyCommandContext,
): Promise<{ ok: true }> {
  const catalog = await store.loadSupplyCatalog();
  const activities = new Map(catalog.activities.map(a => [a.id, a]));
  for (const link of command.links) {
    if (typeof link.activityId !== 'string') continue;
    const activity = activities.get(link.activityId) ?? reject(NOT_FOUND.activity);
    if (!activity.active) reject(`A atividade ${activity.name} está inativa.`);
  }
  const before = new Map(
    (await store.writeServiceStandards(command.workId, command.links, ctx.actorId, ctx.now)).map(l => [l.serviceKey, l]),
  );
  const state = (activityId: string | null | undefined): ServiceLinkState =>
    activityId === undefined
      ? { kind: 'nenhuma', activityId: null, label: 'Sem ligação' }
      : activityId === null
        ? { kind: 'fora', activityId: null, label: 'Fora do padrão' }
        : { kind: 'atividade', activityId, label: activities.get(activityId)?.name ?? 'Atividade excluída' };
  const links = command.links.flatMap(link => {
    const was = before.get(serviceKey(link.serviceName));
    const from = was ? was.activityId : undefined;
    return from === link.activityId ? [] : [{ serviceName: link.serviceName, from: state(from), to: state(link.activityId) }];
  });
  if (links.length) await recordHistory(store, ctx, command.workId, 'set_service_standards', { v: 1, links });
  return { ok: true };
}

/** "Não se aplica nesta obra": a atividade sai do aviso da Linha de Balanço (D6). */
export async function saveActivityExclusion(
  store: SupplyStore,
  command: ActivityExclusionCommand,
  ctx: SupplyCommandContext,
): Promise<{ ok: true }> {
  const [catalog, exclusions] = await Promise.all([store.loadSupplyCatalog(), store.listExclusions([command.workId])]);
  const activity = catalog.activities.find(a => a.id === command.activityId) ?? reject(NOT_FOUND.activity);
  const before = exclusions.some(e => e.activityId === activity.id);
  if (before === command.excluded) return { ok: true };
  await store.setActivityExclusion(command.workId, activity.id, command.excluded, ctx.actorId, ctx.now);
  await recordHistory(store, ctx, command.workId, 'set_activity_exclusion', {
    v: 1,
    activityId: activity.id,
    activityName: activity.name,
    code: activity.code,
    stage: activity.stage,
    excluded: command.excluded,
  });
  return { ok: true };
}

/** Etapa, responsável e próxima ação de uma contratação (regra 11). Registro vazio (`isEmptyContract`) apaga o que
 * estava gravado. A contratação regravada mantém id, quem criou e quando. Insumo inativo e frente que não é etapa do
 * macrofluxo só valem se a contratação já existia (para não travar a correção de um registro antigo). */
export async function saveSupplyContract(
  store: SupplyStore,
  command: SupplyContractCommand,
  ctx: SupplyCommandContext,
): Promise<{ contract: SupplyContract | null }> {
  const [catalog, existing] = await Promise.all([
    store.loadSupplyCatalog(),
    store.findContract(command.workId, command.itemId, command.front),
  ]);
  const item = catalog.items.find(i => i.id === command.itemId);
  const base = { v: 1, itemId: command.itemId, itemName: item?.name ?? 'Insumo excluído', front: command.front };
  if (isEmptyContract(command)) {
    if (!existing) return { contract: null };
    await store.deleteContract(command.workId, command.itemId, command.front);
    await recordHistory(store, ctx, command.workId, 'set_contract', { ...base, before: contractSnapshot(existing), after: null });
    return { contract: null };
  }
  if (!item) return reject(NOT_FOUND.item);
  if (!existing && !item.active) reject(`O insumo ${item.name} está inativo.`);
  if (!existing && command.front && !catalog.activities.some(a => a.stage === command.front)) reject('Frente inválida.');
  const contract: SupplyContract = {
    id: existing?.id ?? ctx.newId(),
    workId: command.workId,
    itemId: command.itemId,
    front: command.front,
    step: command.step,
    responsible: command.responsible,
    nextAction: command.nextAction,
    ...(command.nextActionOn ? { nextActionOn: command.nextActionOn } : {}),
    createdBy: existing?.createdBy ?? ctx.actorId,
    createdAt: existing?.createdAt ?? ctx.now,
    updatedBy: ctx.actorId,
    updatedAt: ctx.now,
  };
  const before = existing ? contractSnapshot(existing) : null;
  const after = contractSnapshot(contract);
  if (existing && sameJson(before, after)) return { contract: existing };
  await store.upsertContract(contract);
  await recordHistory(store, ctx, command.workId, 'set_contract', { ...base, before, after });
  return { contract };
}

// ─── Leitura do histórico (GET /api/suprimentos/historico) ──────────────────────

export const SUPPLY_HISTORY_DEFAULT_LIMIT = 50;
export const SUPPLY_HISTORY_MAX_LIMIT = 200;
/** `limit` da URL: inteiro de 1 a 200; ausente ou inválido, 50. */
export function parseHistoryLimit(value: string | null | undefined): number {
  const n = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return SUPPLY_HISTORY_DEFAULT_LIMIT;
  return Math.min(SUPPLY_HISTORY_MAX_LIMIT, Math.max(1, Math.floor(n)));
}

export interface SupplyHistoryRow {
  id: string;
  authorId: string;
  occurredAt: string;
  action: string;
  changes: Record<string, unknown>;
}
/** O evento como a tela recebe (o mesmo formato de `SupplyHistoryEvent` em `src/modules/suprimentos/api.ts`). */
export interface SupplyHistoryView {
  id: string;
  at: string;
  authorName: string;
  action: string;
  summary: string;
  changes: Record<string, unknown>;
}
export interface SupplyHistoryReader {
  listSupplyHistory(entityId: string, limit: number): Promise<SupplyHistoryRow[]>;
  loadPeopleNames(ids: readonly string[]): Promise<Record<string, string>>;
}

const isPersonId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

/** Os últimos eventos de uma obra (ou do catálogo, `supply-catalog`), do mais novo ao mais antigo, com o nome de quem
 * gravou e o resumo pronto. Autor que não é pessoa (a migração) aparece como "Sistema". */
export async function readSupplyHistory(
  reader: SupplyHistoryReader,
  entityId: string,
  limit: number,
): Promise<{ events: SupplyHistoryView[] }> {
  const rows = await reader.listSupplyHistory(entityId, limit);
  const names = await reader.loadPeopleNames(rows.map(r => r.authorId));
  const events = [...rows]
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .map(r => ({
      id: r.id,
      at: r.occurredAt,
      authorName: names[r.authorId] ?? (isPersonId(r.authorId) ? 'Pessoa sem cadastro' : 'Sistema'),
      action: r.action,
      summary: supplyHistorySummary(r.action, r.changes),
      changes: r.changes,
    }));
  return { events };
}

// ─── Resumo em português de cada evento ─────────────────────────────────────────

const FALLBACK_SUMMARY = 'Alteração no cronograma de suprimentos.';
type Raw = Record<string, unknown>;
const obj = (value: unknown): Raw | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : null);
const str = (value: unknown) => (typeof value === 'string' ? value : '');
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(obj).filter((x): x is Raw => x !== null) : []);
const br = (date: string) => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? date.split('-').reverse().join('/') : date);
const capitalize = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);
const days = (n: number) => `${n} ${n === 1 ? 'dia útil' : 'dias úteis'}`;
const kindLabel = (value: unknown) => (isSupplyKind(value) ? SUPPLY_KIND_LABELS[value] : str(value));
const stepLabel = (snapshot: Raw | null) =>
  snapshot
    ? str(snapshot.stepLabel) || (isContractStep(snapshot.step) ? CONTRACT_STEP_LABELS[snapshot.step] : '')
    : CONTRACT_STEP_LABELS.nao_iniciada;
const withDetail = (subject: string, parts: readonly string[]) => `${subject} — ${capitalize(parts.join('; '))}`;
const stepDaysOf = (snapshot: Raw): StepDays => {
  const raw = obj(snapshot.stepDays) ?? {};
  return Object.fromEntries(INTERNAL_STEPS.map(step => [step, num(raw[step])])) as StepDays;
};

function itemSummary(changes: Raw): string {
  const after = obj(changes.after);
  if (!after) return FALLBACK_SUMMARY;
  const name = str(after.name) || str(changes.name);
  const internal = internalDays(stepDaysOf(after));
  const supplier = num(after.supplierDays);
  const before = obj(changes.before);
  if (changes.created === true || !before)
    return `Novo insumo: ${name} (${kindLabel(after.kind)}), antecedência de ${days(internal + supplier)} (fluxo interno ${internal} + fornecedor ${supplier})`;
  const parts: string[] = [];
  if (str(before.name) !== name) parts.push(`nome: ${str(before.name)} → ${name}`);
  if (before.kind !== after.kind) parts.push(`tipo: ${kindLabel(before.kind)} → ${kindLabel(after.kind)}`);
  const [was, now] = [stepDaysOf(before), stepDaysOf(after)];
  for (const step of INTERNAL_STEPS) if (was[step] !== now[step]) parts.push(`${INTERNAL_STEP_LABELS[step]}: ${was[step]} → ${now[step]}`);
  if (num(before.supplierDays) !== supplier) parts.push(`fornecedor: ${num(before.supplierDays)} → ${days(supplier)}`);
  const lead = (s: StepDays, supplierDays: number) => internalDays(s) + supplierDays;
  if (lead(was, num(before.supplierDays)) !== lead(now, supplier))
    parts.push(`antecedência total: ${lead(was, num(before.supplierDays))} → ${days(lead(now, supplier))}`);
  if (before.supplierConfirmed !== after.supplierConfirmed)
    parts.push(after.supplierConfirmed === true ? 'prazo do fornecedor confirmado' : 'prazo do fornecedor a confirmar');
  if (str(before.source) !== str(after.source)) parts.push(str(after.source) ? `fonte: ${str(after.source)}` : 'fonte apagada');
  if (before.active !== after.active) parts.push(after.active === false ? 'desativado' : 'reativado');
  if (num(before.orderIndex) !== num(after.orderIndex)) parts.push(`ordem: ${num(before.orderIndex)} → ${num(after.orderIndex)}`);
  return parts.length ? withDetail(`Insumo ${name}`, parts) : `Insumo ${name} regravado sem mudança`;
}

function activitySummary(changes: Raw): string {
  const after = obj(changes.after);
  if (!after) return FALLBACK_SUMMARY;
  const name = str(after.name) || str(changes.name);
  const before = obj(changes.before);
  if (changes.created === true || !before) {
    const code = str(after.code);
    return `Nova atividade padrão: ${code ? `${code} · ` : ''}${name} (${str(after.stage)})`;
  }
  const parts: string[] = [];
  if (str(before.name) !== name) parts.push(`nome: ${str(before.name)} → ${name}`);
  if (str(before.code) !== str(after.code)) parts.push(`sigla: ${str(before.code) || 'sem sigla'} → ${str(after.code) || 'sem sigla'}`);
  if (str(before.stage) !== str(after.stage)) parts.push(`etapa: ${str(before.stage)} → ${str(after.stage)}`);
  if (num(before.orderIndex) !== num(after.orderIndex)) parts.push(`ordem: ${num(before.orderIndex)} → ${num(after.orderIndex)}`);
  if (before.active !== after.active) parts.push(after.active === false ? 'desativada' : 'reativada');
  return parts.length ? withDetail(`Atividade ${name}`, parts) : `Atividade ${name} regravada sem mudança`;
}

function recipeSummary(changes: Raw): string {
  const names = (value: unknown) =>
    list(value)
      .map(x => str(x.itemName))
      .join(', ');
  const parts: string[] = [];
  if (list(changes.added).length) parts.push(`entram: ${names(changes.added)}`);
  if (list(changes.removed).length) parts.push(`saem: ${names(changes.removed)}`);
  if (!parts.length) parts.push(list(changes.after).length ? `insumos: ${names(changes.after)}` : 'sem insumos');
  return withDetail(`Insumos de ${str(changes.activityName)} (todas as obras)`, parts);
}

function overrideSummary(changes: Raw): string {
  const before = obj(changes.before);
  const after = obj(changes.after);
  const itemDays = num(changes.itemSupplierDays);
  const subject = str(changes.itemName);
  if (!after) return withDetail(subject, [`fornecedor nesta obra volta ao do insumo (${days(itemDays)})`]);
  const parts: string[] = [];
  const value = num(after.supplierDays);
  if (!before) parts.push(`fornecedor nesta obra: ${days(value)} (o do insumo é ${itemDays})`);
  else if (num(before.supplierDays) !== value)
    parts.push(`fornecedor nesta obra: ${num(before.supplierDays)} → ${days(value)} (o do insumo é ${itemDays})`);
  if (str(after.source) !== str(before?.source)) parts.push(str(after.source) ? `fonte: ${str(after.source)}` : 'fonte apagada');
  return withDetail(subject, parts.length ? parts : [`fornecedor nesta obra: ${days(value)}`]);
}

function exceptionSummary(changes: Raw): string {
  const after = changes.after;
  const detail = after === 'add' ? 'acrescentado só nesta obra' : after === 'remove' ? 'tirado só nesta obra' : 'volta à receita geral';
  return withDetail(`${str(changes.itemName)} em ${str(changes.activityName)}`, [detail]);
}

const MAX_SERVICES_IN_SUMMARY = 5;
function serviceStandardsSummary(changes: Raw): string {
  const links = list(changes.links);
  if (!links.length) return FALLBACK_SUMMARY;
  const line = (l: Raw) => `"${str(l.serviceName)}": ${str(obj(l.from)?.label)} → ${str(obj(l.to)?.label)}`;
  if (links.length === 1) return `Serviço ${line(links[0])}`;
  const shown = links.slice(0, MAX_SERVICES_IN_SUMMARY).map(line);
  const rest = links.length - shown.length;
  return `${links.length} serviços — ${shown.join('; ')}${rest ? `; e mais ${rest}` : ''}`;
}

function exclusionSummary(changes: Raw): string {
  return withDetail(str(changes.activityName), [changes.excluded === true ? 'não se aplica nesta obra' : 'volta a valer nesta obra']);
}

function contractSummary(changes: Raw): string {
  const front = str(changes.front);
  const subject = `${str(changes.itemName)}${front ? ` (${front})` : ''}`;
  const before = obj(changes.before);
  const after = obj(changes.after);
  if (!after) return withDetail(subject, [`registro apagado (${stepLabel(before)} → ${CONTRACT_STEP_LABELS.nao_iniciada})`]);
  const parts: string[] = [];
  if (stepLabel(before) !== stepLabel(after)) parts.push(`etapa: ${stepLabel(before)} → ${stepLabel(after)}`);
  if (str(before?.responsible) !== str(after.responsible)) parts.push(`responsável: ${str(after.responsible) || 'nenhum'}`);
  if (str(before?.nextAction) !== str(after.nextAction)) parts.push(`próxima ação: ${str(after.nextAction) || 'nenhuma'}`);
  if (str(before?.nextActionOn) !== str(after.nextActionOn))
    parts.push(`data da próxima ação: ${str(after.nextActionOn) ? br(str(after.nextActionOn)) : 'sem data'}`);
  return withDetail(subject, parts.length ? parts : [`etapa: ${stepLabel(after)}`]);
}

const SUMMARIES: Record<SupplyHistoryAction, (changes: Raw) => string> = {
  set_standard_activity: activitySummary,
  set_supply_item: itemSummary,
  set_recipe: recipeSummary,
  set_override: overrideSummary,
  set_recipe_exception: exceptionSummary,
  set_service_standards: serviceStandardsSummary,
  set_activity_exclusion: exclusionSummary,
  set_contract: contractSummary,
};

/** Texto pronto de um evento ("Aço (Superestrutura) — Etapa: Não iniciada → Cotação; responsável: Suprimentos").
 * Ação desconhecida ou `changes` fora do formato: texto genérico, nunca erro. */
export function supplyHistorySummary(action: string, changes: unknown): string {
  const summarize = SUMMARIES[action as SupplyHistoryAction];
  const raw = obj(changes);
  if (!summarize || !raw) return FALLBACK_SUMMARY;
  try {
    return summarize(raw);
  } catch {
    return FALLBACK_SUMMARY;
  }
}
