import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTERNAL_PROFILES,
  SUPPLY_CATALOG_ENTITY_ID,
  normalizeContractCommand,
  normalizeStandardActivityInput,
  normalizeSupplyItemInput,
  serviceKey,
  type ActivityExclusion,
  type RecipeException,
  type ServiceStandardLink,
  type StandardActivity,
  type SupplyCatalog,
  type SupplyContract,
  type SupplyItem,
} from '../src/domain/supply';
import {
  parseCatalogEntry,
  parseHistoryLimit,
  parseSupplyCommand,
  readSupplyHistory,
  saveActivityExclusion,
  saveRecipe,
  saveRecipeException,
  saveServiceStandards,
  saveStandardActivity,
  saveSupplyContract,
  saveSupplyItem,
  saveSupplyOverride,
  SupplyCommandError,
  supplyAccess,
  supplyHistorySummary,
  type SupplyCommandContext,
  type SupplyStore,
} from '../src/application/use-cases/supply-commands';
import * as supplyRepository from '../src/infrastructure/repositories/supabase/supply-repository';

/** Gravações do cronograma de suprimentos (15/12/2026): cada comando confere o catálogo, grava pelo repositório e deixa
 * UM evento no histórico com o antes e o depois por nome; gravação sem mudança não grava nem deixa histórico. O banco
 * é uma memória com a mesma porta (`SupplyStore`) que as rotas preenchem com `supply-repository.ts`. */

const NOW = '2026-12-15T13:00:00.000Z';
const EARLIER = '2026-12-10T10:00:00.000Z';
const W = 'obra-1';
const stamp = { createdBy: 'u-0', createdAt: EARLIER, updatedBy: 'u-0', updatedAt: EARLIER };

const activity = (id: string, name: string, stage: string, orderIndex: number, over: Partial<StandardActivity> = {}): StandardActivity => ({
  id,
  code: '',
  name,
  stage,
  orderIndex,
  active: true,
  ...stamp,
  ...over,
});
const item = (id: string, name: string, over: Partial<SupplyItem> = {}): SupplyItem => ({
  id,
  name,
  kind: 'mat',
  stepDays: { ...INTERNAL_PROFILES.padrao.days },
  supplierDays: 27,
  supplierConfirmed: false,
  source: '',
  active: true,
  orderIndex: 10,
  ...stamp,
  ...over,
});

const ESTACAS = activity('ap-estacas', 'Estacas', 'Infraestrutura', 30, { code: 'FUN' });
const ESTRUTURA = activity('ap-estrutura', 'Estrutura de concreto', 'Superestrutura', 50, { code: 'EST' });
const ALVENARIA = activity('ap-alvenaria', 'Alvenaria', 'Vedações', 140, { code: 'ALV' });
const ANTIGA = activity('ap-antiga', 'Grua antiga', 'Equipamentos', 900, { active: false });
const ACO = item('in-aco', 'Aço', { orderIndex: 60 });
const CONCRETO = item('in-conc', 'Concreto usinado', { orderIndex: 70 });
const MADEIRITE = item('in-madeirite', 'Madeirite', { orderIndex: 80 });
const VELHO = item('in-velho', 'Insumo antigo', { orderIndex: 90, active: false });
const GRUA = item('in-grua', 'Grua', { kind: 'eqp', stepDays: { ...INTERNAL_PROFILES.critico.days }, supplierDays: 203, orderIndex: 10 });

const baseCatalog = (): SupplyCatalog => ({
  activities: [ESTACAS, ESTRUTURA, ALVENARIA, ANTIGA],
  items: [GRUA, ACO, CONCRETO, MADEIRITE, VELHO],
  recipe: [
    { activityId: ESTACAS.id, itemId: ACO.id },
    { activityId: ESTRUTURA.id, itemId: ACO.id },
    { activityId: ESTRUTURA.id, itemId: MADEIRITE.id },
    { activityId: ESTRUTURA.id, itemId: VELHO.id },
  ],
  overrides: [],
});

type HistoryRecord = Parameters<SupplyStore['recordSupplyHistory']>[0];

/** O banco em memória: guarda o estado, as escritas feitas (para conferir que o "sem mudança" não grava) e o
 * histórico. */
function memory(
  seed: {
    catalog?: SupplyCatalog;
    links?: ServiceStandardLink[];
    exclusions?: ActivityExclusion[];
    exceptions?: RecipeException[];
    contracts?: SupplyContract[];
  } = {},
) {
  const state = structuredClone({
    catalog: seed.catalog ?? baseCatalog(),
    links: seed.links ?? [],
    exclusions: seed.exclusions ?? [],
    exceptions: seed.exceptions ?? [],
    contracts: seed.contracts ?? [],
  });
  const writes: string[] = [];
  const history: HistoryRecord[] = [];
  const replace = <T>(list: T[], match: (x: T) => boolean, next: T) => {
    const i = list.findIndex(match);
    if (i < 0) throw new Error('não encontrado');
    list[i] = next;
  };
  const store: SupplyStore = {
    async loadSupplyCatalog() {
      return structuredClone(state.catalog);
    },
    async insertStandardActivity(a) {
      writes.push('insertStandardActivity');
      state.catalog.activities.push(a);
    },
    async updateStandardActivity(a) {
      writes.push('updateStandardActivity');
      replace(state.catalog.activities, x => x.id === a.id, a);
    },
    async insertSupplyItem(i) {
      writes.push('insertSupplyItem');
      state.catalog.items.push(i);
    },
    async updateSupplyItem(i) {
      writes.push('updateSupplyItem');
      replace(state.catalog.items, x => x.id === i.id, i);
    },
    async setSupplyOverride(o, actorId, now) {
      writes.push('setSupplyOverride');
      state.catalog.overrides = state.catalog.overrides.filter(x => !(x.itemId === o.itemId && x.workId === o.workId));
      if (o.supplierDays !== null)
        state.catalog.overrides.push({
          itemId: o.itemId,
          workId: o.workId,
          supplierDays: o.supplierDays,
          source: o.source,
          updatedBy: actorId,
          updatedAt: now,
        });
    },
    async replaceRecipe(activityId, itemIds) {
      writes.push('replaceRecipe');
      const before = state.catalog.recipe.filter(r => r.activityId === activityId).map(r => r.itemId);
      const after = [...new Set(itemIds)];
      state.catalog.recipe = [
        ...state.catalog.recipe.filter(r => r.activityId !== activityId),
        ...after.map(itemId => ({ activityId, itemId })),
      ];
      return { before, after };
    },
    async writeServiceStandards(workId, links, actorId, now) {
      writes.push('writeServiceStandards');
      const keys = links.map(l => serviceKey(l.serviceName));
      const before = state.links.filter(l => l.workId === workId && keys.includes(l.serviceKey));
      state.links = state.links.filter(l => !(l.workId === workId && keys.includes(l.serviceKey)));
      for (const l of links)
        if (l.activityId !== undefined)
          state.links.push({
            workId,
            serviceKey: serviceKey(l.serviceName),
            serviceName: l.serviceName,
            activityId: l.activityId,
            updatedBy: actorId,
            updatedAt: now,
          });
      return structuredClone(before);
    },
    async listExclusions(workIds) {
      return state.exclusions.filter(e => workIds.includes(e.workId));
    },
    async setActivityExclusion(workId, activityId, excluded, actorId, now) {
      writes.push('setActivityExclusion');
      state.exclusions = state.exclusions.filter(e => !(e.workId === workId && e.activityId === activityId));
      if (excluded) state.exclusions.push({ workId, activityId, createdBy: actorId, createdAt: now });
    },
    async listRecipeExceptions(workIds) {
      return state.exceptions.filter(e => workIds.includes(e.workId));
    },
    async setRecipeException(ex, actorId, now) {
      writes.push('setRecipeException');
      state.exceptions = state.exceptions.filter(
        e => !(e.workId === ex.workId && e.activityId === ex.activityId && e.itemId === ex.itemId),
      );
      if (ex.mode) state.exceptions.push({ ...ex, mode: ex.mode, updatedBy: actorId, updatedAt: now });
    },
    async findContract(workId, itemId, front) {
      const found = state.contracts.find(c => c.workId === workId && c.itemId === itemId && c.front === front);
      return found ? structuredClone(found) : undefined;
    },
    async upsertContract(c) {
      writes.push('upsertContract');
      state.contracts = [...state.contracts.filter(x => !(x.workId === c.workId && x.itemId === c.itemId && x.front === c.front)), c];
    },
    async deleteContract(workId, itemId, front) {
      writes.push('deleteContract');
      state.contracts = state.contracts.filter(x => !(x.workId === workId && x.itemId === itemId && x.front === front));
    },
    async recordSupplyHistory(record) {
      history.push(record);
    },
  };
  return { store, state, writes, history };
}

const context = (over: Partial<SupplyCommandContext> = {}): SupplyCommandContext => {
  let seq = 0;
  return { actorId: 'u-1', now: NOW, newId: () => `novo-${++seq}`, ...over };
};
const rejects = async (run: () => Promise<unknown>, message: string, status: number) =>
  assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof SupplyCommandError, `esperava SupplyCommandError, veio ${String(error)}`);
    assert.equal(error.message, message);
    assert.equal(error.status, status);
    return true;
  });
const summaryOf = (record: HistoryRecord) => supplyHistorySummary(record.action, record.changes);

test('a porta SupplyStore é o próprio módulo supply-repository (as rotas passam o módulo inteiro)', () => {
  const store: SupplyStore = supplyRepository;
  for (const name of Object.keys(memory().store)) assert.equal(typeof store[name as keyof SupplyStore], 'function', name);
});

// ─── Acesso ─────────────────────────────────────────────────────────────────────

test('supplyAccess: canEdit = Suprimentos sem ser consulta; canEditWork também com o Longo prazo', () => {
  const who = (role: string | null, modules: string[], developer = false) =>
    supplyAccess({ developer, modules, profile: role === null ? null : { role } });
  assert.deepEqual(who('planner', ['compras']), { canEdit: true, canEditWork: true });
  assert.deepEqual(who('viewer', ['compras', 'longo-prazo']), { canEdit: false, canEditWork: false });
  assert.deepEqual(who('manager', ['longo-prazo']), { canEdit: false, canEditWork: true });
  assert.deepEqual(who('planner', ['histograma']), { canEdit: false, canEditWork: false });
  // Admin e quem desenvolve têm os módulos; consulta continua só lendo.
  assert.deepEqual(who('admin', [], true), { canEdit: true, canEditWork: true });
  assert.deepEqual(who('viewer', [], true), { canEdit: false, canEditWork: false });
  assert.deepEqual(who(null, ['compras']), { canEdit: false, canEditWork: false });
});

// ─── Leitura do corpo ───────────────────────────────────────────────────────────

test('parseSupplyCommand e parseCatalogEntry: recusa do domínio vira 400 com a mesma mensagem', () => {
  assert.throws(
    () => parseSupplyCommand(normalizeContractCommand, { workId: W, itemId: 'i', step: 'pedido' }),
    (e: unknown) => e instanceof SupplyCommandError && e.status === 400 && e.message === 'Etapa inválida.',
  );
  assert.throws(
    () => parseSupplyCommand(normalizeStandardActivityInput, null),
    (e: unknown) => e instanceof SupplyCommandError && e.message === 'Informe o nome da atividade.',
  );
  const body = { id: 'ap-x', orderIndex: 25, name: 'Nova', stage: 'Etapa' };
  assert.deepEqual(parseCatalogEntry(normalizeStandardActivityInput, body), {
    id: 'ap-x',
    orderIndex: 25,
    input: { code: '', name: 'Nova', stage: 'Etapa', active: true },
  });
  assert.deepEqual(parseCatalogEntry(normalizeStandardActivityInput, { ...body, id: '', orderIndex: null }), {
    input: { code: '', name: 'Nova', stage: 'Etapa', active: true },
  });
  assert.throws(() => parseCatalogEntry(normalizeStandardActivityInput, { ...body, id: 7 }), { message: 'Cadastro inválido.' });
  assert.throws(() => parseCatalogEntry(normalizeStandardActivityInput, { ...body, orderIndex: 1.5 }), { message: 'Ordem inválida.' });
  assert.throws(() => parseCatalogEntry(normalizeStandardActivityInput, { ...body, orderIndex: '3' }), { message: 'Ordem inválida.' });
});

// ─── Atividades padrão ──────────────────────────────────────────────────────────

const activityBody = (over: Record<string, unknown> = {}) =>
  parseCatalogEntry(normalizeStandardActivityInput, { code: 'eqp', name: 'Elevador cremalheira', stage: 'Equipamentos', ...over });

test('atividade nova: id do contexto, ordem = maior + 10, histórico do catálogo', async () => {
  const db = memory();
  const { activity: created } = await saveStandardActivity(db.store, activityBody(), context());
  assert.equal(created.id, 'novo-1');
  assert.equal(created.code, 'EQP');
  assert.equal(created.orderIndex, 910);
  assert.equal(created.createdBy, 'u-1');
  assert.equal(created.createdAt, NOW);
  assert.deepEqual(db.writes, ['insertStandardActivity']);
  assert.equal(db.history.length, 1);
  const [event] = db.history;
  assert.equal(event.entityId, SUPPLY_CATALOG_ENTITY_ID);
  assert.equal(event.action, 'set_standard_activity');
  assert.equal(event.id, 'novo-2');
  assert.equal(event.authorId, 'u-1');
  assert.equal(event.occurredAt, NOW);
  assert.equal(summaryOf(event), 'Nova atividade padrão: EQP · Elevador cremalheira (Equipamentos)');
  // Ordem informada vale.
  const other = memory();
  assert.equal((await saveStandardActivity(other.store, activityBody({ orderIndex: 85 }), context())).activity.orderIndex, 85);
});

test('atividade: nome repetido (sem acento e maiúscula) é 409 e nada grava', async () => {
  const db = memory();
  await rejects(
    () => saveStandardActivity(db.store, activityBody({ name: 'ESTRUTURA DE  CONCRETO' }), context()),
    'Já existe a atividade "Estrutura de concreto".',
    409,
  );
  await rejects(
    () => saveStandardActivity(db.store, activityBody({ name: 'Alvenária' }), context()),
    'Já existe a atividade "Alvenaria".',
    409,
  );
  assert.deepEqual(db.writes, []);
  assert.equal(db.history.length, 0);
  // O próprio nome, na alteração, não conta como repetido.
  await saveStandardActivity(
    db.store,
    activityBody({ id: ALVENARIA.id, name: 'Alvenaria', stage: 'Vedações', code: 'ALV', active: false }),
    context(),
  );
  assert.deepEqual(db.writes, ['updateStandardActivity']);
});

test('atividade alterada: mantém quem criou; sem mudança não grava; id que não existe é 404', async () => {
  const db = memory();
  const body = activityBody({ id: ESTRUTURA.id, code: 'EST', name: 'Estrutura de concreto', stage: 'Superestrutura' });
  const same = await saveStandardActivity(db.store, body, context());
  assert.deepEqual(same.activity, ESTRUTURA);
  assert.deepEqual(db.writes, []);
  assert.equal(db.history.length, 0);

  const { activity: changed } = await saveStandardActivity(
    db.store,
    { ...body, orderIndex: 55, input: { ...body.input, active: false, code: 'ESC' } },
    context(),
  );
  assert.equal(changed.createdBy, 'u-0');
  assert.equal(changed.createdAt, EARLIER);
  assert.equal(changed.updatedBy, 'u-1');
  assert.equal(changed.updatedAt, NOW);
  assert.equal(db.state.catalog.activities.find(a => a.id === ESTRUTURA.id)!.active, false);
  assert.equal(summaryOf(db.history[0]), 'Atividade Estrutura de concreto — Sigla: EST → ESC; ordem: 50 → 55; desativada');
  assert.deepEqual(db.history[0].changes.before, {
    code: 'EST',
    name: 'Estrutura de concreto',
    stage: 'Superestrutura',
    orderIndex: 50,
    active: true,
  });

  await rejects(
    () => saveStandardActivity(db.store, activityBody({ id: 'ap-sumiu', name: 'Outra' }), context()),
    'Atividade não encontrada. Recarregue a página.',
    404,
  );
});

// ─── Insumos ────────────────────────────────────────────────────────────────────

const itemBody = (over: Record<string, unknown> = {}) =>
  parseCatalogEntry(normalizeSupplyItemInput, {
    name: 'Elevador cremalheira',
    kind: 'eqp',
    stepDays: INTERNAL_PROFILES.critico.days,
    supplierDays: 201,
    source: 'Cadastro do Suprimentos (Giovanna), 10/12/2026',
    ...over,
  });

test('insumo novo: ordem = maior + 10 e resumo com a antecedência total', async () => {
  const db = memory();
  const { item: created } = await saveSupplyItem(db.store, itemBody(), context());
  assert.equal(created.id, 'novo-1');
  assert.equal(created.orderIndex, 100);
  assert.equal(created.supplierConfirmed, false);
  assert.deepEqual(db.writes, ['insertSupplyItem']);
  assert.equal(db.history[0].entityId, SUPPLY_CATALOG_ENTITY_ID);
  assert.equal(db.history[0].action, 'set_supply_item');
  assert.equal(
    summaryOf(db.history[0]),
    'Novo insumo: Elevador cremalheira (Equipamento), antecedência de 265 dias úteis (fluxo interno 64 + fornecedor 201)',
  );
});

test('insumo alterado: o que mudou, por nome; repetido 409; sem mudança não grava', async () => {
  const db = memory();
  const same = itemBody({ id: ACO.id, name: 'Aço', kind: 'mat', stepDays: INTERNAL_PROFILES.padrao.days, supplierDays: 27, source: '' });
  assert.deepEqual((await saveSupplyItem(db.store, same, context())).item, ACO);
  assert.deepEqual(db.writes, []);

  const changed = itemBody({
    id: ACO.id,
    name: 'Aço',
    kind: 'mat',
    stepDays: { ...INTERNAL_PROFILES.padrao.days, cotacao: 20 },
    supplierDays: 30,
    supplierConfirmed: true,
    source: 'Gerdau, 15/12/2026',
  });
  const { item: saved } = await saveSupplyItem(db.store, changed, context());
  assert.equal(saved.createdAt, EARLIER);
  assert.equal(saved.updatedAt, NOW);
  assert.equal(saved.orderIndex, 60);
  assert.equal(
    summaryOf(db.history[0]),
    'Insumo Aço — Cotação: 15 → 20; fornecedor: 27 → 30 dias úteis; antecedência total: 70 → 78 dias úteis; prazo do fornecedor confirmado; fonte: Gerdau, 15/12/2026',
  );
  await rejects(
    () => saveSupplyItem(db.store, itemBody({ name: 'concreto usinado' }), context()),
    'Já existe o insumo "Concreto usinado".',
    409,
  );
  await rejects(
    () => saveSupplyItem(db.store, itemBody({ id: 'in-sumiu', name: 'Novo nome' }), context()),
    'Insumo não encontrado. Recarregue a página.',
    404,
  );
  assert.equal(db.history.length, 1);
});

// ─── Insumos por atividade ──────────────────────────────────────────────────────

test('receita: a lista substitui a de antes; histórico com o que entra e o que sai', async () => {
  const db = memory();
  const result = await saveRecipe(db.store, { activityId: ESTRUTURA.id, itemIds: [ACO.id, CONCRETO.id, VELHO.id] }, context());
  assert.deepEqual(result.itemIds, [ACO.id, CONCRETO.id, VELHO.id]);
  assert.deepEqual(
    db.state.catalog.recipe.filter(r => r.activityId === ESTRUTURA.id).map(r => r.itemId),
    [ACO.id, CONCRETO.id, VELHO.id],
  );
  assert.equal(db.history[0].entityId, SUPPLY_CATALOG_ENTITY_ID);
  assert.equal(summaryOf(db.history[0]), 'Insumos de Estrutura de concreto (todas as obras) — Entram: Concreto usinado; saem: Madeirite');
  // Mesma lista: grava (o repositório decide), mas não deixa histórico.
  await saveRecipe(db.store, { activityId: ESTRUTURA.id, itemIds: [CONCRETO.id, ACO.id, VELHO.id] }, context());
  assert.equal(db.history.length, 1);
});

test('receita: insumo inativo só fica se já estava; atividade e insumo precisam existir', async () => {
  const db = memory();
  await rejects(
    () => saveRecipe(db.store, { activityId: ESTACAS.id, itemIds: [VELHO.id] }, context()),
    'O insumo Insumo antigo está inativo.',
    400,
  );
  await rejects(
    () => saveRecipe(db.store, { activityId: 'ap-sumiu', itemIds: [] }, context()),
    'Atividade não encontrada. Recarregue a página.',
    400,
  );
  await rejects(
    () => saveRecipe(db.store, { activityId: ESTACAS.id, itemIds: ['in-sumiu'] }, context()),
    'Insumo não encontrado. Recarregue a página.',
    400,
  );
  assert.deepEqual(db.writes, []);
  // Lista vazia tira todos.
  await saveRecipe(db.store, { activityId: ESTACAS.id, itemIds: [] }, context());
  assert.equal(summaryOf(db.history[0]), 'Insumos de Estacas (todas as obras) — Saem: Aço');
});

// ─── Lead time da obra ──────────────────────────────────────────────────────────

test('lead time da obra (regra 6): grava, troca e volta ao do insumo; histórico na obra', async () => {
  const db = memory();
  await saveSupplyOverride(db.store, { itemId: GRUA.id, workId: W, supplierDays: 180, source: '' }, context());
  assert.deepEqual(
    db.state.catalog.overrides.map(o => [o.workId, o.itemId, o.supplierDays]),
    [[W, GRUA.id, 180]],
  );
  assert.equal(db.history[0].entityId, W);
  assert.equal(db.history[0].action, 'set_override');
  assert.equal(summaryOf(db.history[0]), 'Grua — Fornecedor nesta obra: 180 dias úteis (o do insumo é 203)');
  // Igual ao gravado: nada.
  await saveSupplyOverride(db.store, { itemId: GRUA.id, workId: W, supplierDays: 180, source: '' }, context());
  assert.equal(db.writes.length, 1);
  await saveSupplyOverride(db.store, { itemId: GRUA.id, workId: W, supplierDays: 150, source: 'Locadora X' }, context());
  assert.equal(summaryOf(db.history[1]), 'Grua — Fornecedor nesta obra: 180 → 150 dias úteis (o do insumo é 203); fonte: Locadora X');
  await saveSupplyOverride(db.store, { itemId: GRUA.id, workId: W, supplierDays: null, source: '' }, context());
  assert.deepEqual(db.state.catalog.overrides, []);
  assert.equal(summaryOf(db.history[2]), 'Grua — Fornecedor nesta obra volta ao do insumo (203 dias úteis)');
  // Apagar o que não existe: nada.
  await saveSupplyOverride(db.store, { itemId: GRUA.id, workId: W, supplierDays: null, source: '' }, context());
  assert.equal(db.history.length, 3);
  await rejects(
    () => saveSupplyOverride(db.store, { itemId: VELHO.id, workId: W, supplierDays: 5, source: '' }, context()),
    'O insumo Insumo antigo está inativo.',
    400,
  );
  await rejects(
    () => saveSupplyOverride(db.store, { itemId: 'in-sumiu', workId: W, supplierDays: 5, source: '' }, context()),
    'Insumo não encontrado. Recarregue a página.',
    400,
  );
});

// ─── Exceções da obra ───────────────────────────────────────────────────────────

test('exceção da obra (regra 7): acrescentar, tirar e desfazer; ativos para acrescentar', async () => {
  const db = memory();
  await saveRecipeException(db.store, { workId: W, activityId: ESTACAS.id, itemId: CONCRETO.id, mode: 'add' }, context());
  assert.equal(db.history[0].entityId, W);
  assert.equal(summaryOf(db.history[0]), 'Concreto usinado em Estacas — Acrescentado só nesta obra');
  await saveRecipeException(db.store, { workId: W, activityId: ESTACAS.id, itemId: CONCRETO.id, mode: 'add' }, context());
  assert.equal(db.history.length, 1, 'a mesma exceção de novo não grava');
  await saveRecipeException(db.store, { workId: W, activityId: ESTRUTURA.id, itemId: MADEIRITE.id, mode: 'remove' }, context());
  assert.equal(summaryOf(db.history[1]), 'Madeirite em Estrutura de concreto — Tirado só nesta obra');
  await saveRecipeException(db.store, { workId: W, activityId: ESTACAS.id, itemId: CONCRETO.id, mode: null }, context());
  assert.equal(summaryOf(db.history[2]), 'Concreto usinado em Estacas — Volta à receita geral');
  assert.deepEqual(
    db.state.exceptions.map(e => [e.activityId, e.itemId, e.mode]),
    [[ESTRUTURA.id, MADEIRITE.id, 'remove']],
  );
  await rejects(
    () => saveRecipeException(db.store, { workId: W, activityId: ANTIGA.id, itemId: ACO.id, mode: 'add' }, context()),
    'A atividade Grua antiga está inativa.',
    400,
  );
  await rejects(
    () => saveRecipeException(db.store, { workId: W, activityId: ESTACAS.id, itemId: VELHO.id, mode: 'add' }, context()),
    'O insumo Insumo antigo está inativo.',
    400,
  );
  await rejects(
    () => saveRecipeException(db.store, { workId: W, activityId: ESTACAS.id, itemId: 'x', mode: 'add' }, context()),
    'Insumo não encontrado. Recarregue a página.',
    400,
  );
  // Tirar de uma atividade inativa vale (não acrescenta nada).
  await saveRecipeException(db.store, { workId: W, activityId: ANTIGA.id, itemId: ACO.id, mode: 'remove' }, context());
  assert.equal(db.history.length, 4);
});

// ─── De-para ────────────────────────────────────────────────────────────────────

const link = (serviceName: string, activityId: string | null): ServiceStandardLink => ({
  workId: W,
  serviceKey: serviceKey(serviceName),
  serviceName,
  activityId,
  updatedBy: 'u-0',
  updatedAt: EARLIER,
});

test('de-para (regra 3): ligar, fora do padrão e apagar; o histórico leva só o que mudou', async () => {
  const db = memory({ links: [link('EST - Estrutura de concreto T1', ESTRUTURA.id), link('Limpeza', null)] });
  await saveServiceStandards(
    db.store,
    {
      workId: W,
      links: [
        { serviceName: 'EST - Estrutura de concreto T1', activityId: ESTRUTURA.id }, // igual: fica fora do histórico
        { serviceName: 'FUN - Estacas', activityId: ESTACAS.id },
        { serviceName: 'Limpeza', activityId: undefined },
        { serviceName: 'Canteiro', activityId: null },
      ],
    },
    context(),
  );
  assert.deepEqual(db.state.links.map(l => [l.serviceName, l.activityId, l.updatedBy]).sort(), [
    ['Canteiro', null, 'u-1'],
    ['EST - Estrutura de concreto T1', ESTRUTURA.id, 'u-1'],
    ['FUN - Estacas', ESTACAS.id, 'u-1'],
  ]);
  assert.equal(db.history.length, 1);
  assert.equal(db.history[0].entityId, W);
  assert.equal(db.history[0].action, 'set_service_standards');
  assert.equal(
    summaryOf(db.history[0]),
    '3 serviços — "FUN - Estacas": Sem ligação → Estacas; "Limpeza": Fora do padrão → Sem ligação; "Canteiro": Sem ligação → Fora do padrão',
  );
  // Um só serviço, e nada mudou: sem histórico.
  await saveServiceStandards(db.store, { workId: W, links: [{ serviceName: 'FUN - Estacas', activityId: ALVENARIA.id }] }, context());
  assert.equal(summaryOf(db.history[1]), 'Serviço "FUN - Estacas": Estacas → Alvenaria');
  await saveServiceStandards(db.store, { workId: W, links: [{ serviceName: 'fun - estacas', activityId: ALVENARIA.id }] }, context());
  assert.equal(db.history.length, 2);
});

test('de-para: atividade precisa existir e estar ativa', async () => {
  const db = memory();
  await rejects(
    () => saveServiceStandards(db.store, { workId: W, links: [{ serviceName: 'Grua', activityId: ANTIGA.id }] }, context()),
    'A atividade Grua antiga está inativa.',
    400,
  );
  await rejects(
    () => saveServiceStandards(db.store, { workId: W, links: [{ serviceName: 'Grua', activityId: 'ap-sumiu' }] }, context()),
    'Atividade não encontrada. Recarregue a página.',
    400,
  );
  assert.deepEqual(db.writes, []);
});

test('de-para: mais de cinco serviços no resumo mostram "e mais N"', () => {
  const links = Array.from({ length: 7 }, (_, i) => ({
    serviceName: `S${i + 1}`,
    from: { kind: 'nenhuma', activityId: null, label: 'Sem ligação' },
    to: { kind: 'fora', activityId: null, label: 'Fora do padrão' },
  }));
  assert.match(
    supplyHistorySummary('set_service_standards', { v: 1, links }),
    /^7 serviços — "S1": Sem ligação → Fora do padrão; .*"S5".*; e mais 2$/,
  );
});

// ─── "Não se aplica" ────────────────────────────────────────────────────────────

test('"não se aplica nesta obra": marca, desmarca e não repete', async () => {
  const db = memory();
  await saveActivityExclusion(db.store, { workId: W, activityId: ESTACAS.id, excluded: true }, context());
  assert.deepEqual(
    db.state.exclusions.map(e => [e.workId, e.activityId, e.createdBy]),
    [[W, ESTACAS.id, 'u-1']],
  );
  assert.equal(summaryOf(db.history[0]), 'Estacas — Não se aplica nesta obra');
  await saveActivityExclusion(db.store, { workId: W, activityId: ESTACAS.id, excluded: true }, context());
  assert.equal(db.writes.length, 1);
  await saveActivityExclusion(db.store, { workId: W, activityId: ESTACAS.id, excluded: false }, context());
  assert.equal(summaryOf(db.history[1]), 'Estacas — Volta a valer nesta obra');
  assert.deepEqual(db.state.exclusions, []);
  await rejects(
    () => saveActivityExclusion(db.store, { workId: W, activityId: 'ap-sumiu', excluded: true }, context()),
    'Atividade não encontrada. Recarregue a página.',
    400,
  );
});

// ─── Contratação ────────────────────────────────────────────────────────────────

const contractCommand = (over: Record<string, unknown> = {}) =>
  normalizeContractCommand({ workId: W, itemId: ACO.id, front: 'Superestrutura', step: 'cotacao', responsible: 'Suprimentos', ...over });

test('contratação nova (regra 11): id do contexto, histórico na obra com etapa e responsável', async () => {
  const db = memory();
  const { contract } = await saveSupplyContract(db.store, contractCommand(), context());
  assert.ok(contract);
  assert.equal(contract.id, 'novo-1');
  assert.equal(contract.createdBy, 'u-1');
  assert.equal(contract.nextActionOn, undefined);
  assert.deepEqual(db.writes, ['upsertContract']);
  assert.equal(db.history[0].entityId, W);
  assert.equal(db.history[0].action, 'set_contract');
  assert.equal(summaryOf(db.history[0]), 'Aço (Superestrutura) — Etapa: Não iniciada → Cotação; responsável: Suprimentos');
  assert.deepEqual(db.history[0].changes.after, {
    step: 'cotacao',
    stepLabel: 'Cotação',
    responsible: 'Suprimentos',
    nextAction: '',
    nextActionOn: null,
  });
  assert.equal(db.history[0].changes.before, null);
});

test('contratação regravada: mantém id e quem criou; sem mudança não grava; vazia apaga', async () => {
  const existing: SupplyContract = {
    id: 'c-1',
    workId: W,
    itemId: ACO.id,
    front: 'Superestrutura',
    step: 'cotacao',
    responsible: 'Suprimentos',
    nextAction: '',
    ...stamp,
  };
  const db = memory({ contracts: [existing] });
  assert.deepEqual((await saveSupplyContract(db.store, contractCommand(), context())).contract, existing);
  assert.deepEqual(db.writes, []);

  const { contract } = await saveSupplyContract(
    db.store,
    contractCommand({ step: 'alcada2', responsible: 'Alçada competente', nextAction: 'Levar ao diretor', nextActionOn: '2026-12-22' }),
    context(),
  );
  assert.equal(contract?.id, 'c-1');
  assert.equal(contract?.createdBy, 'u-0');
  assert.equal(contract?.createdAt, EARLIER);
  assert.equal(contract?.updatedBy, 'u-1');
  assert.equal(contract?.nextActionOn, '2026-12-22');
  assert.equal(
    summaryOf(db.history[0]),
    'Aço (Superestrutura) — Etapa: Cotação → 2ª alçada; responsável: Alçada competente; próxima ação: Levar ao diretor; data da próxima ação: 22/12/2026',
  );

  // Registro vazio: apaga e responde null.
  const empty = await saveSupplyContract(db.store, contractCommand({ step: 'nao_iniciada', responsible: '' }), context());
  assert.deepEqual(empty, { contract: null });
  assert.deepEqual(db.state.contracts, []);
  assert.equal(summaryOf(db.history[1]), 'Aço (Superestrutura) — Registro apagado (2ª alçada → Não iniciada)');
  // Vazio sem nada gravado: nada.
  await saveSupplyContract(db.store, contractCommand({ step: 'nao_iniciada', responsible: '' }), context());
  assert.equal(db.history.length, 2);
  assert.deepEqual(db.writes, ['upsertContract', 'deleteContract']);
});

test('contratação: insumo existe e ativo (salvo registro antigo); frente é etapa do macrofluxo', async () => {
  const db = memory();
  await rejects(
    () => saveSupplyContract(db.store, contractCommand({ itemId: 'in-sumiu' }), context()),
    'Insumo não encontrado. Recarregue a página.',
    400,
  );
  await rejects(
    () => saveSupplyContract(db.store, contractCommand({ itemId: VELHO.id }), context()),
    'O insumo Insumo antigo está inativo.',
    400,
  );
  await rejects(() => saveSupplyContract(db.store, contractCommand({ front: 'Cobertura' }), context()), 'Frente inválida.', 400);
  assert.deepEqual(db.writes, []);
  // Frente vazia vale; registro de insumo já inativo continua editável e apagável.
  await saveSupplyContract(db.store, contractCommand({ front: '' }), context());
  const old = memory({
    contracts: [{ id: 'c-v', workId: W, itemId: VELHO.id, front: 'Cobertura', step: 'eap', responsible: '', nextAction: '', ...stamp }],
  });
  await saveSupplyContract(
    old.store,
    contractCommand({ itemId: VELHO.id, front: 'Cobertura', step: 'contratada', responsible: '' }),
    context(),
  );
  assert.equal(old.state.contracts[0].step, 'contratada');
  await saveSupplyContract(
    old.store,
    contractCommand({ itemId: VELHO.id, front: 'Cobertura', step: 'nao_iniciada', responsible: '' }),
    context(),
  );
  assert.deepEqual(old.state.contracts, []);
  assert.equal(summaryOf(old.history[0]), 'Insumo antigo (Cobertura) — Etapa: EAP → Contratada');
});

test('histórico que falha não derruba a gravação: vai para onHistoryError', async () => {
  const db = memory();
  const failures: unknown[] = [];
  const store: SupplyStore = {
    ...db.store,
    recordSupplyHistory: async () => {
      throw new Error('banco fora');
    },
  };
  const { contract } = await saveSupplyContract(store, contractCommand(), context({ onHistoryError: cause => failures.push(cause) }));
  assert.ok(contract);
  assert.equal(db.state.contracts.length, 1);
  assert.equal(failures.length, 1);
  assert.equal((failures[0] as Error).message, 'banco fora');
  // Sem onHistoryError, também não lança.
  await saveActivityExclusion(store, { workId: W, activityId: ESTACAS.id, excluded: true }, context());
  assert.equal(db.state.exclusions.length, 1);
});

test('erros do banco passam direto para a rota (409 e 503 lá)', async () => {
  const db = memory();
  const conflict = new supplyRepository.SupplyConflictError();
  const store: SupplyStore = {
    ...db.store,
    insertSupplyItem: async () => {
      throw conflict;
    },
  };
  await assert.rejects(() => saveSupplyItem(store, itemBody(), context()), conflict);
  const unavailable = new supplyRepository.SupplyUnavailableError();
  await assert.rejects(
    () =>
      saveRecipe(
        {
          ...db.store,
          loadSupplyCatalog: async () => {
            throw unavailable;
          },
        },
        { activityId: ESTACAS.id, itemIds: [] },
        context(),
      ),
    unavailable,
  );
});

// ─── Leitura do histórico ───────────────────────────────────────────────────────

test('readSupplyHistory: mais novo primeiro, nome de quem gravou e resumo pronto', async () => {
  const PERSON = '11111111-2222-3333-4444-555555555555';
  const GONE = '99999999-2222-3333-4444-555555555555';
  const asked: { entityId?: string; limit?: number; ids?: readonly string[] } = {};
  const reader = {
    async listSupplyHistory(entityId: string, limit: number) {
      asked.entityId = entityId;
      asked.limit = limit;
      return [
        {
          id: 'h1',
          authorId: PERSON,
          occurredAt: '2026-12-14T10:00:00.000Z',
          action: 'set_activity_exclusion',
          changes: { v: 1, activityName: 'Grua', excluded: true },
        },
        {
          id: 'h2',
          authorId: GONE,
          occurredAt: '2026-12-15T10:00:00.000Z',
          action: 'set_contract',
          changes: {
            v: 1,
            itemName: 'Aço',
            front: '',
            before: null,
            after: { step: 'eap', stepLabel: 'EAP', responsible: '', nextAction: '', nextActionOn: null },
          },
        },
        { id: 'h3', authorId: 'migracao-0078', occurredAt: '2026-12-13T10:00:00.000Z', action: 'outra_coisa', changes: {} },
      ];
    },
    async loadPeopleNames(ids: readonly string[]) {
      asked.ids = ids;
      return { [PERSON]: 'Giovanna' };
    },
  };
  const { events } = await readSupplyHistory(reader, W, 30);
  assert.equal(asked.entityId, W);
  assert.equal(asked.limit, 30);
  assert.deepEqual(
    events.map(e => [e.id, e.authorName, e.summary]),
    [
      ['h2', 'Pessoa sem cadastro', 'Aço — Etapa: Não iniciada → EAP'],
      ['h1', 'Giovanna', 'Grua — Não se aplica nesta obra'],
      ['h3', 'Sistema', 'Alteração no cronograma de suprimentos.'],
    ],
  );
  assert.equal(events[0].at, '2026-12-15T10:00:00.000Z');
  assert.equal(events[0].action, 'set_contract');
});

test('parseHistoryLimit: 50 por padrão, de 1 a 200', () => {
  assert.equal(parseHistoryLimit(null), 50);
  assert.equal(parseHistoryLimit(''), 50);
  assert.equal(parseHistoryLimit('abc'), 50);
  assert.equal(parseHistoryLimit('10'), 10);
  assert.equal(parseHistoryLimit('0'), 1);
  assert.equal(parseHistoryLimit('12.7'), 12);
  assert.equal(parseHistoryLimit('999'), 200);
});

test('supplyHistorySummary: ação desconhecida ou changes fora do formato nunca quebram', () => {
  assert.equal(supplyHistorySummary('set_contract', null), 'Alteração no cronograma de suprimentos.');
  assert.equal(supplyHistorySummary('set_supply_item', { after: null }), 'Alteração no cronograma de suprimentos.');
  assert.equal(supplyHistorySummary('set_service_standards', { links: 'x' }), 'Alteração no cronograma de suprimentos.');
  assert.equal(supplyHistorySummary('set_recipe', { activityName: 'A' }), 'Insumos de A (todas as obras) — Sem insumos');
  assert.equal(
    supplyHistorySummary('set_supply_item', {
      created: true,
      after: { name: 'Grua', kind: 'eqp', stepDays: INTERNAL_PROFILES.critico.days, supplierDays: 203 },
    }),
    'Novo insumo: Grua (Equipamento), antecedência de 267 dias úteis (fluxo interno 64 + fornecedor 203)',
  );
});
