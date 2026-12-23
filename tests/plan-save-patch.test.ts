import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabasePlanningRepository } from '../src/infrastructure/repositories/supabase/planning-repository';
import { planningDataToPayload, rowsToPlanningData, type Rows } from '../src/infrastructure/repositories/supabase/mappers';
import { DEFAULT_CALENDAR, parseDuration, planSnapshot, scheduleTasks } from '../src/domain/plan-schedule';
import { applyCommand, type Command } from '../src/application/use-cases/commands';
import { commandScope, planningReadScope } from '../src/application/use-cases/command-scope';
import { getPlanning, type Planning } from '../src/application/use-cases/get-planning';
import { scopePlanning, slimForModules } from '../src/application/use-cases/scope-planning';
import {
  applyCommandLocally,
  applyPlanSavePatch,
  buildPlanSavePatch,
  readPlanSavePatch,
  type PlanSavePatch,
} from '../src/application/use-cases/local-apply';
import { confirmsOwnWrite } from '../src/application/planning-version';
import { createMockData, DEMO_DATE } from '../src/mocks/planning';
import type { PlanDependency, PlanningData, PlanTask } from '../src/domain/entities';

// Salvamento do cronograma do médio prazo sem a recarga inteira (22/12/2026). A rota de comandos relê o
// plano depois de gravar e devolve um retalho; a tela o encaixa no planejamento em memória. O que estes
// testes prendem: o planejamento em memória COM o retalho é, byte a byte, o de uma carga completa nova,
// e portanto o `planSnapshot` que a tela manda no salvamento seguinte é o que o servidor calcula do banco
// (diferente, seria o falso "Outra pessoa alterou o cronograma"). Tudo passa pelo repositório de verdade
// (`SupabasePlanningRepository`) falando com um banco de mentira que guarda o que foi gravado.

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

/** Ordem do jsonb do Postgres: chaves mais curtas primeiro e, no mesmo tamanho, pela ordem dos bytes. */
const jsonbKeys = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
/** Um valor como uma coluna jsonb o devolve: sem `undefined` e com as chaves na ordem do jsonb. */
function jsonb(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(jsonb);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => jsonbKeys(a, b))
      .map(([key, item]) => [key, jsonb(item)]),
  );
}
/** Uma linha como o banco a guarda e devolve: o que o navegador ou o servidor montou nunca volta igual.
 * As colunas `timestamptz` saem com `+00:00` no lugar do `Z`, as colunas jsonb (`schedule_meta`) saem
 * com as chaves reordenadas e o `undefined` some. É por isso que a tela não projeta o salvamento. */
function stored(row: Row): Row {
  return Object.fromEntries(
    Object.entries(row)
      .filter(([, value]) => value !== undefined)
      .map(([column, value]) => [
        column,
        typeof value === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value) ? value.replace(/Z$/, '+00:00') : jsonb(value),
      ]),
  );
}
/** `to_jsonb(linha)` da `planning_snapshot`: as colunas também saem na ordem do jsonb, diferente da
 * ordem do `select *`. O mapeador não pode depender dela. */
const asJsonbRow = (row: Row): Row => jsonb(row) as Row;
const byId = (a: Row, b: Row) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);

/** Banco de mentira que GUARDA o que `commit_planning` recebe (upsert por id, exclusões, versão + 1 e
 * `version_conflict` quando a versão esperada não é a atual), com as leituras por tabela (`in`, `eq`,
 * `range`, ordenadas por id) e a `planning_snapshot`. `beforeRead` roda antes de cada leitura de tabela,
 * para o teste encaixar uma gravação de outra pessoa no meio. */
function fakeDatabase(seed: Tables, version = 10) {
  const tables: Tables = Object.fromEntries(Object.entries(seed).map(([table, rows]) => [table, rows.map(stored)]));
  const state = { version, reads: [] as string[], rpcs: [] as string[] };
  class Query {
    private where: Record<string, string[]> = {};
    private one = false;
    private from = 0;
    private to = Infinity;
    constructor(private readonly table: string) {}
    select() {
      return this;
    }
    in(column: string, values: string[]) {
      this.where[column] = values;
      return this;
    }
    eq(column: string, value: unknown) {
      this.where[column] = [String(value)];
      return this;
    }
    order() {
      return this;
    }
    range(from: number, to: number) {
      this.from = from;
      this.to = to;
      return this;
    }
    single() {
      this.one = true;
      return this;
    }
    then(resolve: (value: { data: unknown; error: null }) => void) {
      const source = this.table === 'planning_meta' ? [{ id: 1, version: state.version }] : (tables[this.table] ?? []);
      const rows = source
        .filter(row => Object.entries(this.where).every(([column, values]) => values.includes(String(row[column]))))
        .sort(byId)
        .slice(this.from, this.to + 1);
      state.reads.push(this.table);
      resolve({ data: structuredClone(this.one ? rows[0] : rows), error: null });
    }
  }
  const client = {
    from: (table: string) => new Query(table),
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.rpcs.push(name);
      if (name === 'planning_snapshot') {
        const { history_events: _history, ...rest } = tables;
        const snapshot = Object.fromEntries(Object.entries(rest).map(([table, rows]) => [table, [...rows].sort(byId).map(asJsonbRow)]));
        return { data: structuredClone({ version: state.version, ...snapshot }), error: null };
      }
      if (name !== 'commit_planning') return { data: null, error: { message: `função ${name} desconhecida` } };
      if (args.p_expected_version !== state.version) return { data: null, error: { message: 'version_conflict' } };
      for (const [table, rows] of Object.entries(args.p_payload as Tables)) {
        const kept = new Map((tables[table] ?? []).map(row => [row.id, row]));
        for (const row of rows) kept.set(row.id, stored(row));
        tables[table] = [...kept.values()];
      }
      for (const [table, ids] of Object.entries(args.p_deletes as Record<string, string[]>))
        tables[table] = (tables[table] ?? []).filter(row => !ids.includes(String(row.id)));
      state.version += 1;
      return { data: state.version, error: null };
    },
  };
  return { client: client as unknown as SupabaseClient, tables, state };
}
type Database = ReturnType<typeof fakeDatabase>;

/** Ids como os de produção: UUIDs em minúsculas, fora de ordem de criação. */
function uuids(seed: number) {
  let n = seed;
  return () => {
    const hex = () => {
      n = (n * 1103515245 + 12345) % 2147483648;
      return n.toString(16).padStart(8, '0');
    };
    const [a, b, c, d] = [hex(), hex(), hex(), hex()];
    return `${a}-${b.slice(0, 4)}-4${b.slice(5)}-8${c.slice(1, 4)}-${c.slice(4)}${d}`;
  };
}

interface Actor {
  id: string;
  workIds: string[];
  developer: boolean;
  modules: string[];
}
/** Gestora das duas obras, vendo todos os módulos (como quem desenvolve e como o admin). */
const MARINA: Actor = { id: 'user-1', workIds: ['obra-1', 'obra-2'], developer: true, modules: [] };
/** Planejador só da obra 1, com o médio prazo liberado por pessoa. */
const RAFAEL: Actor = { id: 'user-2', workIds: ['obra-1'], developer: false, modules: ['medio-prazo'] };

/** `GET /api/planning` e o `parsePlanning` do provedor: a leitura, os recortes de acesso e de módulo,
 * `getPlanning`, o texto JSON que viaja e o que a tela guarda dele. */
async function fullLoad(db: Database, actor: Actor): Promise<Planning> {
  const repository = new SupabasePlanningRepository(db.client);
  const scope = planningReadScope(actor.workIds, actor);
  const trim = actor.developer ? (data: PlanningData) => data : (data: PlanningData) => slimForModules(data, actor.modules);
  const planning = await getPlanning(
    {
      getSnapshot: async () => trim(scopePlanning(await repository.getSnapshot(scope), actor.id)),
      transaction: operation => repository.transaction(operation, scope),
      commit: operation => repository.commit(operation, scope),
    },
    DEMO_DATE,
  );
  const { actorId: _actorId, ...loaded } = JSON.parse(JSON.stringify({ ...planning, actorId: actor.id })) as Planning & { actorId: string };
  return loaded;
}

let clock = 0;
/** `POST /api/planning/commands` para um `save_plan_revision`, como a rota faz: grava pelo recorte do
 * comando, relê o mesmo recorte, lê a versão DEPOIS e só manda o retalho se ela é a gravada. O corpo
 * passa por JSON, como na rede. `between` roda entre a gravação e a releitura. */
async function post(db: Database, actor: Actor, command: Command, between?: () => Promise<unknown>) {
  const repository = new SupabasePlanningRepository(db.client);
  const scope = commandScope(command, actor.workIds);
  const context = {
    actorId: actor.id,
    today: DEMO_DATE,
    now: `2026-09-08T12:${String(++clock).padStart(2, '0')}:00.000Z`,
    newId: uuids(9000 + clock),
  };
  let draft: PlanningData | undefined;
  const { result: id, version } = await repository.commit(data => {
    const result = applyCommand(data, command, context);
    draft = structuredClone(data);
    return result;
  }, scope);
  await between?.();
  let patch: PlanSavePatch | undefined;
  if (command.type === 'save_plan_revision') {
    const raw = await repository.getSnapshot(scope);
    const read = await repository.getVersion();
    if (read === version) patch = buildPlanSavePatch(raw, { actorId: actor.id, ...actor }, command.planId, read) ?? undefined;
  }
  const body = JSON.parse(JSON.stringify(patch ? { id, version, patch } : { id, version })) as {
    id: string;
    version: number;
    patch?: unknown;
  };
  return { body, draft: draft! };
}

interface Draft {
  tasks: PlanTask[];
  links: PlanDependency[];
}
/** O comando que a tela manda: as tarefas do plano na ordem da grade, os vínculos que chegam a elas, o
 * calendário do plano e o retrato do que ela tem em memória. */
function saveCommand(memory: Planning, planId: string, edit: (draft: Draft) => Draft): Command {
  const { data } = memory;
  const plan = data.plans.find(p => p.id === planId)!;
  const tasks = data.planTasks.filter(t => t.planId === planId).sort((a, b) => a.order - b.order);
  const ids = new Set(tasks.map(t => t.id));
  const next = edit(structuredClone({ tasks, links: data.planDependencies.filter(l => ids.has(l.successorId)) }));
  const calendar = plan.calendar ?? DEFAULT_CALENDAR;
  return {
    type: 'save_plan_revision',
    planId,
    expectedSnapshot: planSnapshot(plan, data.planTasks, data.planDependencies),
    reason: 'Salvamento automático',
    tasks: scheduleTasks(next.tasks, next.links, calendar),
    links: next.links,
    calendar,
  };
}
const snapshotOf = (planning: Planning, planId: string) =>
  planSnapshot(
    planning.data.plans.find(p => p.id === planId)!,
    planning.data.planTasks,
    planning.data.planDependencies,
  );
const rename = (from: string, to: string) => (draft: Draft) => ({
  ...draft,
  tasks: draft.tasks.map(t => (t.name === from ? { ...t, name: to } : t)),
});
/** Vínculo novo como a tela o cria. */
const linkOf = (id: string, predecessorId: string, successorId: string): PlanDependency => ({
  id,
  createdAt: '2026-09-08T12:00:00.000Z',
  updatedAt: '2026-09-08T12:00:00.000Z',
  predecessorId,
  successorId,
  type: 'TI',
  lagDays: 0,
  lagBusiness: true,
});
/** Tarefa nova como a tela a cria, no fim da grade. */
const taskOf = (id: string, planId: string, name: string, plannedStart: string, plannedEnd: string): PlanTask => ({
  id,
  createdAt: '2026-09-08T12:00:00.000Z',
  updatedAt: '2026-09-08T12:00:00.000Z',
  planId,
  name,
  plannedStart,
  plannedEnd,
  progress: 0,
  order: 99,
  level: 0,
  duration: parseDuration('3d'),
});

/** Obra 1: plano A (quatro tarefas, dois vínculos, recurso, prazo final), a linha de base dele e o plano
 * B. Obra 2: plano C. Mais o curto prazo e os vagões do exemplo, que o retalho nunca pode tocar. */
function seed(extraTasksInA = 0) {
  const data = createMockData();
  data.history = [];
  const newId = uuids(7);
  const context = { actorId: 'user-1', today: DEMO_DATE, now: '2026-09-01T12:00:00.000Z', newId };
  const run = (command: Command) => applyCommand(data, command, context);
  const task = (planId: string, name: string, plannedStart: string, plannedEnd: string, teamId?: string) =>
    run({ type: 'create_plan_task', planId, name, plannedStart, plannedEnd, ...(teamId ? { teamId } : {}) });
  const a = run({ type: 'create_plan', workId: 'obra-1', month: '2026-09', name: 'Plano A' });
  const t1 = task(a, 'Alvenaria', '2026-09-07', '2026-09-11', 'equipe-1');
  const t2 = task(a, 'Reboco', '2026-09-14', '2026-09-18');
  const t3 = task(a, 'Pintura', '2026-09-21', '2026-09-23');
  task(a, 'Limpeza', '2026-09-24', '2026-09-28');
  run({ type: 'link_plan_tasks', predecessorId: t1, successorId: t2 });
  run({ type: 'link_plan_tasks', predecessorId: t2, successorId: t3 });
  let previous = t3;
  for (let i = 0; i < extraTasksInA; i++) {
    const id = task(a, `Serviço ${i}`, '2026-09-07', '2026-09-08');
    run({ type: 'link_plan_tasks', predecessorId: previous, successorId: id });
    // Segunda predecessora, de outro lote de leitura: é onde a ordem dos vínculos poderia sair diferente.
    if (i > 200 && i % 7 === 0) run({ type: 'link_plan_tasks', predecessorId: t1, successorId: id });
    previous = id;
  }
  // Como a tela grava: com duração, prazo final (campo do jsonb) e já calculado pela rede.
  const inA = data.planTasks
    .filter(t => t.planId === a)
    .map(t => ({ ...t, duration: parseDuration('3d'), ...(t.id === t3 ? { deadline: '2026-12-18' } : {}) }));
  data.planTasks = [...data.planTasks.filter(t => t.planId !== a), ...scheduleTasks(inA, data.planDependencies, DEFAULT_CALENDAR)];
  const base = run({ type: 'freeze_plan_baseline', planId: a, name: 'Base de setembro' });
  const b = run({ type: 'create_plan', workId: 'obra-1', month: '2026-10', name: 'Plano B' });
  const b1 = task(b, 'Forro', '2026-10-05', '2026-10-09');
  const b2 = task(b, 'Piso', '2026-10-12', '2026-10-16');
  run({ type: 'link_plan_tasks', predecessorId: b1, successorId: b2 });
  const c = run({ type: 'create_plan', workId: 'obra-2', month: '2026-09', name: 'Plano C' });
  const c1 = task(c, 'Fundação', '2026-09-07', '2026-09-11');
  const c2 = task(c, 'Estrutura', '2026-09-14', '2026-09-18');
  run({ type: 'link_plan_tasks', predecessorId: c1, successorId: c2 });
  data.history = [];
  return { tables: planningDataToPayload(data) as unknown as Tables, a, b, c, base };
}

/** O que o provedor faz com a resposta: lê o retalho, confere a versão e o encaixa. */
function applyResponse(memory: Planning, body: { version: number; patch?: unknown }): Planning | null {
  const patch = readPlanSavePatch(body.patch);
  if (!patch || patch.version !== body.version) return null;
  return applyPlanSavePatch(memory, patch);
}

test('salvar: a memória com o retalho é, byte a byte, a carga completa nova', async () => {
  const { tables, a } = seed();
  const db = fakeDatabase(tables);
  const memory = await fullLoad(db, MARINA);
  const frozen = JSON.stringify(memory);
  const known = db.state.version;
  const { body, draft } = await post(db, MARINA, saveCommand(memory, a, rename('Pintura', 'Pintura externa')));
  assert.ok(body.patch, 'a resposta traz o retalho');
  assert.ok(confirmsOwnWrite(known, body.version), 'a versão gravada é a conhecida + 1');
  const patched = applyResponse(memory, body);
  assert.ok(patched);
  const fresh = await fullLoad(db, MARINA);
  assert.equal(snapshotOf(patched, a), snapshotOf(fresh, a), 'o retrato do plano é o da carga completa');
  assert.equal(JSON.stringify(patched), JSON.stringify(fresh), 'o planejamento inteiro é o da carga completa, na mesma ordem');
  assert.notEqual(snapshotOf(patched, a), snapshotOf(memory, a), 'e mudou de verdade');
  assert.ok(patched.data.planTasks.some(t => t.name === 'Pintura externa'));
  // Nunca altera a entrada, e as referências que as telas observam são novas.
  assert.equal(JSON.stringify(memory), frozen);
  assert.notEqual(patched, memory);
  assert.notEqual(patched.data, memory.data);
  assert.notEqual(patched.data.plans, memory.data.plans);
  assert.notEqual(patched.data.planTasks, memory.data.planTasks);
  assert.notEqual(patched.data.planDependencies, memory.data.planDependencies);
  // Por que a tela não projeta: o que o servidor montou antes de gravar não é o que o banco devolve.
  const projected = planSnapshot(
    draft.plans.find(p => p.id === a)!,
    JSON.parse(JSON.stringify(draft.planTasks)) as PlanTask[],
    JSON.parse(JSON.stringify(draft.planDependencies)) as PlanDependency[],
  );
  assert.notEqual(projected, snapshotOf(fresh, a), 'uma projeção local daria o falso "Outra pessoa alterou o cronograma"');
  assert.equal(applyCommandLocally(memory, saveCommand(memory, a, rename('Reboco', 'Emboço')), a, MARINA.id, 'agora'), null);
});

test('salvamentos seguidos: o retrato da memória com o retalho passa na conferência do servidor', async () => {
  const { tables, a } = seed();
  const db = fakeDatabase(tables);
  let memory = await fullLoad(db, MARINA);
  const edits = [rename('Pintura', 'Pintura externa'), rename('Reboco', 'Emboço'), rename('Limpeza', 'Limpeza fina')];
  for (const edit of edits) {
    // Se o retrato da memória diferisse do banco num caractere, `applyCommand` recusaria aqui.
    const { body } = await post(db, MARINA, saveCommand(memory, a, edit));
    const patched = applyResponse(memory, body);
    assert.ok(patched);
    assert.equal(JSON.stringify(patched), JSON.stringify(await fullLoad(db, MARINA)));
    memory = patched;
  }
  assert.deepEqual(
    memory.data.planTasks
      .filter(t => t.planId === a)
      .sort((x, y) => x.order - y.order)
      .map(t => t.name),
    ['Alvenaria', 'Emboço', 'Pintura externa', 'Limpeza fina'],
  );
  assert.deepEqual(db.state.rpcs, ['planning_snapshot', ...edits.flatMap(() => ['commit_planning', 'planning_snapshot'])]);
  assert.ok(!db.state.reads.includes('weekly_commitments'), 'a gravação e a releitura nunca leem o curto prazo');
});

test('plano de outra obra, os outros planos e o resto do planejamento não são tocados', async () => {
  const { tables, a, b, c, base } = seed();
  const db = fakeDatabase(tables);
  const memory = await fullLoad(db, MARINA);
  assert.ok(
    memory.data.planTasks.some(t => t.planId === c),
    'o plano da obra 2 está carregado junto',
  );
  const { body } = await post(db, MARINA, saveCommand(memory, a, rename('Alvenaria', 'Alvenaria de vedação')));
  const patched = applyResponse(memory, body);
  assert.ok(patched);
  for (const planId of [b, c, base]) {
    const before = memory.data.planTasks.filter(t => t.planId === planId);
    const after: PlanTask[] = patched.data.planTasks.filter(t => t.planId === planId);
    assert.ok(before.length > 0);
    assert.equal(after.length, before.length);
    // Os mesmos objetos, não cópias iguais.
    assert.ok(after.every((task, i) => task === before[i]));
    assert.equal(
      patched.data.plans.find(p => p.id === planId),
      memory.data.plans.find(p => p.id === planId),
    );
    const ids = new Set(before.map(t => t.id));
    const linksBefore = memory.data.planDependencies.filter(l => ids.has(l.successorId));
    const linksAfter: PlanDependency[] = patched.data.planDependencies.filter(l => ids.has(l.successorId));
    assert.ok(linksBefore.length > 0);
    assert.equal(linksAfter.length, linksBefore.length);
    assert.ok(linksAfter.every((link, i) => link === linksBefore[i]));
    assert.equal(snapshotOf(patched, planId), snapshotOf(memory, planId));
  }
  for (const key of Object.keys(memory.data) as (keyof PlanningData)[])
    if (!['plans', 'planTasks', 'planDependencies'].includes(key)) assert.equal(patched.data[key], memory.data[key], key);
  assert.equal(patched.wagons, memory.wagons);
  assert.equal(JSON.stringify(patched), JSON.stringify(await fullLoad(db, MARINA)));
});

test('tarefa excluída, vínculo excluído, tarefa e vínculo novos: igual à carga completa', async () => {
  const { tables, a } = seed();
  const db = fakeDatabase(tables);
  let memory = await fullLoad(db, MARINA);
  const id = (planning: Planning, name: string) => planning.data.planTasks.find(t => t.planId === a && t.name === name)!.id;
  const save = async (edit: (draft: Draft) => Draft) => {
    const { body } = await post(db, MARINA, saveCommand(memory, a, edit));
    const patched = applyResponse(memory, body);
    assert.ok(patched);
    const fresh = await fullLoad(db, MARINA);
    assert.equal(snapshotOf(patched, a), snapshotOf(fresh, a));
    assert.equal(JSON.stringify(patched), JSON.stringify(fresh));
    memory = patched;
  };
  // 1. Só um vínculo excluído (Reboco → Pintura).
  const pintura = id(memory, 'Pintura');
  await save(draft => ({ ...draft, links: draft.links.filter(l => l.successorId !== pintura) }));
  assert.equal(memory.data.planDependencies.filter(l => l.successorId === pintura).length, 0);
  // 2. Tarefa excluída, com o vínculo que chegava a ela (Alvenaria → Reboco).
  const reboco = id(memory, 'Reboco');
  await save(draft => ({
    tasks: draft.tasks.filter(t => t.id !== reboco),
    links: draft.links.filter(l => l.successorId !== reboco && l.predecessorId !== reboco),
  }));
  assert.ok(!memory.data.planTasks.some(t => t.id === reboco));
  assert.ok(!memory.data.planDependencies.some(l => l.successorId === reboco || l.predecessorId === reboco));
  // 3. Tarefa nova e vínculo novo, com ids gerados no navegador.
  const next = uuids(424242);
  const novo = next();
  await save(draft => ({
    tasks: [...draft.tasks, taskOf(novo, a, 'Rodapé', '2026-09-29', '2026-10-01')],
    links: [...draft.links, linkOf(next(), id(memory, 'Limpeza'), novo)],
  }));
  assert.equal(memory.data.planTasks.filter(t => t.planId === a).length, 4);
  assert.equal(memory.data.planDependencies.filter(l => l.successorId === novo).length, 1);
  // 4. Tudo excluído: o plano fica, vazio.
  await save(() => ({ tasks: [], links: [] }));
  assert.equal(memory.data.planTasks.filter(t => t.planId === a).length, 0);
  assert.ok(memory.data.plans.some(p => p.id === a));
});

test('conflito entre duas pessoas continua acusando, antes e depois do retalho', async () => {
  const { tables, a } = seed();
  const db = fakeDatabase(tables);
  let marina = await fullLoad(db, MARINA);
  const rafael = await fullLoad(db, RAFAEL);
  // Marina salva e fica com o retalho; Rafael ainda tem a versão de antes e é recusado.
  const first = await post(db, MARINA, saveCommand(marina, a, rename('Pintura', 'Pintura externa')));
  marina = applyResponse(marina, first.body)!;
  await assert.rejects(post(db, RAFAEL, saveCommand(rafael, a, rename('Reboco', 'Emboço'))), /Outra pessoa alterou o cronograma/);
  // Rafael recarrega e salva; agora é o retrato da Marina (memória + retalho) que ficou para trás.
  const reloaded = await fullLoad(db, RAFAEL);
  const second = await post(db, RAFAEL, saveCommand(reloaded, a, rename('Reboco', 'Emboço')));
  assert.ok(second.body.patch);
  await assert.rejects(post(db, MARINA, saveCommand(marina, a, rename('Limpeza', 'Limpeza fina'))), /Outra pessoa alterou o cronograma/);
});

test('quem tem o médio prazo liberado por pessoa recebe o retalho igual à carga completa dele', async () => {
  const { tables, a } = seed();
  const db = fakeDatabase(tables);
  const memory = await fullLoad(db, RAFAEL);
  assert.equal(memory.data.works.length, 1, 'só a obra 1');
  const { body } = await post(db, RAFAEL, saveCommand(memory, a, rename('Pintura', 'Pintura externa')));
  const patched = applyResponse(memory, body);
  assert.ok(patched);
  assert.equal(JSON.stringify(patched), JSON.stringify(await fullLoad(db, RAFAEL)));
});

test('plano grande (vínculos lidos em lotes): mesma ordem da carga completa', async () => {
  const { tables, a } = seed(330);
  const db = fakeDatabase(tables);
  const memory = await fullLoad(db, MARINA);
  assert.ok(memory.data.planTasks.filter(t => t.planId === a).length > 300);
  const { body } = await post(db, MARINA, saveCommand(memory, a, rename('Serviço 250', 'Serviço 250 revisto')));
  assert.ok(db.state.reads.filter(table => table === 'plan_dependencies').length >= 12, 'três lotes por ponta, na gravação e na releitura');
  const patched = applyResponse(memory, body);
  assert.ok(patched);
  const fresh = await fullLoad(db, MARINA);
  assert.equal(snapshotOf(patched, a), snapshotOf(fresh, a));
  assert.equal(JSON.stringify(patched.data.planDependencies), JSON.stringify(fresh.data.planDependencies));
  assert.equal(JSON.stringify(patched), JSON.stringify(fresh));
});

test('outra gravação entre a gravação e a releitura: a resposta vai sem retalho', async () => {
  const { tables, a } = seed();
  const db = fakeDatabase(tables);
  const memory = await fullLoad(db, MARINA);
  // Qualquer gravação sobe a versão, mesmo de outra parte do sistema: aqui, uma equipe nova.
  const { body } = await post(db, MARINA, saveCommand(memory, a, rename('Pintura', 'Pintura externa')), () =>
    post(db, RAFAEL, { type: 'create_team', workId: 'obra-1', company: 'ATR', name: 'Elétrica', weeklyCapacity: 2 }),
  );
  assert.equal(body.patch, undefined);
  assert.equal(body.version, 11, 'a gravação saiu; só o retalho ficou de fora');
  assert.equal(applyResponse(memory, body), null, 'sem retalho, a tela recarrega tudo como antes');
});

test('sem garantia de igualdade com a carga completa, o servidor não monta o retalho', async () => {
  const { tables, a, c } = seed();
  const db = fakeDatabase(tables);
  const repository = new SupabasePlanningRepository(db.client);
  const read = (planId: string, workIds: string[]) => repository.getSnapshot({ workIds, plan: { planId } });
  const raw = await read(a, ['obra-1']);
  const build = (actor: Partial<Actor>, data = raw, planId = a) =>
    buildPlanSavePatch(data, { actorId: 'user-2', developer: false, modules: ['medio-prazo'], ...actor }, planId, 11);
  assert.ok(build({}));
  assert.equal(build({})!.version, 11);
  // Sem módulo que leia planos, a carga completa não traz o plano: nada de retalho.
  assert.equal(build({ modules: [] }), null);
  assert.equal(build({ modules: ['curto-prazo'] }), null);
  // Só a aba 1 (Gantt de legalização): o plano do mês não aparece na carga completa dessa pessoa.
  assert.equal(build({ modules: ['longo-prazo'] }), null);
  // Plano de obra sem acesso: a releitura recortada nem o traz.
  assert.equal(build({}, await read(c, ['obra-1']), c), null);
  // Vínculo com uma ponta em outro plano: os comandos não criam, e a releitura não sabe o que a carga mostraria.
  const taskOfA = raw.planTasks.find(t => t.planId === a)!.id;
  const crossed = structuredClone(raw);
  crossed.planDependencies.push(linkOf('vinculo-de-fora', 'tarefa-de-outro-plano', taskOfA));
  assert.equal(build({}, crossed), null);
  const leaving = structuredClone(raw);
  leaving.planDependencies.push(linkOf('vinculo-para-fora', taskOfA, 'tarefa-de-outro-plano'));
  assert.equal(build({}, leaving), null);
});

test('Gantt de legalização para quem só tem a aba 1: retalho igual à carga completa', async () => {
  const { tables } = seed();
  const data = rowsToPlanningData({ ...tables, history_events: [] } as unknown as Rows);
  const legalization = applyCommand(
    data,
    { type: 'create_legalization_plan', workId: 'obra-1', deliveryDate: '2027-06-30', template: 'atr' },
    { actorId: 'user-1', today: DEMO_DATE, now: '2026-09-02T12:00:00.000Z', newId: uuids(31) },
  );
  data.history = [];
  const db = fakeDatabase(planningDataToPayload(data) as unknown as Tables);
  const actor: Actor = { id: 'user-2', workIds: ['obra-1'], developer: false, modules: ['longo-prazo'] };
  const memory = await fullLoad(db, actor);
  assert.deepEqual(
    memory.data.plans.map(p => p.id),
    [legalization],
    'só o Gantt de legalização',
  );
  const first = memory.data.planTasks.filter(t => t.planId === legalization).sort((x, y) => x.order - y.order)[1];
  const { body } = await post(
    db,
    actor,
    saveCommand(memory, legalization, draft => ({
      ...draft,
      tasks: draft.tasks.map(t => (t.id === first.id ? { ...t, notes: 'Protocolo 123' } : t)),
    })),
  );
  const patched = applyResponse(memory, body);
  assert.ok(patched);
  assert.equal(JSON.stringify(patched), JSON.stringify(await fullLoad(db, actor)));
});

test('applyPlanSavePatch e readPlanSavePatch: retalho que não fecha não entra', async () => {
  const { tables, a, b } = seed();
  const db = fakeDatabase(tables);
  const memory = await fullLoad(db, MARINA);
  const { body } = await post(db, MARINA, saveCommand(memory, a, rename('Pintura', 'Pintura externa')));
  const patch = readPlanSavePatch(body.patch)!;
  assert.ok(patch);
  // Plano que a tela não tem (carga de quem não o vê, plano excluído no meio).
  const without = { ...memory, data: { ...memory.data, plans: memory.data.plans.filter(p => p.id !== a) } };
  assert.equal(applyPlanSavePatch(without, patch), null);
  // Tarefa de outro plano, tarefa repetida, vínculo com ponta fora das tarefas do retalho.
  assert.equal(applyPlanSavePatch(memory, { ...patch, tasks: [...patch.tasks, { ...patch.tasks[0], id: 'x', planId: b }] }), null);
  assert.equal(applyPlanSavePatch(memory, { ...patch, tasks: [...patch.tasks, patch.tasks[0]] }), null);
  assert.equal(applyPlanSavePatch(memory, { ...patch, links: [...patch.links, linkOf('y', 'de-fora', patch.tasks[0].id)] }), null);
  assert.equal(applyPlanSavePatch(memory, { ...patch, plan: { ...patch.plan, id: b } }), null);
  // Forma da resposta: qualquer coisa fora do esperado é "sem retalho".
  for (const bad of [
    undefined,
    null,
    'patch',
    {},
    { ...patch, planId: '' },
    { ...patch, plan: null },
    { ...patch, plan: { ...patch.plan, id: b } },
    { ...patch, tasks: 'x' },
    { ...patch, tasks: [null] },
    { ...patch, links: [{}] },
    { ...patch, version: '11' },
    { ...patch, version: Number.NaN },
  ])
    assert.equal(readPlanSavePatch(bad), undefined);
  assert.deepEqual(readPlanSavePatch(body.patch), patch);
});
