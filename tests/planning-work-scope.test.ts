import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabasePlanningRepository } from '../src/infrastructure/repositories/supabase/planning-repository';
import { planningDataToPayload } from '../src/infrastructure/repositories/supabase/mappers';
import { applyCommand, type Command } from '../src/application/use-cases/commands';
import { baseScope } from '../src/application/use-cases/command-scope';
import { getPlanning, type Planning } from '../src/application/use-cases/get-planning';
import { scopePlanning } from '../src/application/use-cases/scope-planning';
import {
  confirmsOwnWrite,
  heavyOfWork,
  lightPlanning,
  planNeedChange,
  planningNeedOf,
  planningUrl,
  PlanningWorkDenied,
  readPlanningData,
  sameScope,
  scopeToLoad,
  serves,
  shouldReload,
  type PlanningNeed,
  type PlanningReader,
  type PlanningScope,
} from '../src/application/planning-version';
import { createMockData, DEMO_DATE } from '../src/mocks/planning';
import type { SnapshotScope } from '../src/application/ports/planning-repository';
import type { PlanningData, Team } from '../src/domain/entities';

// Planejamento por obra (23/12/2026). `GET /api/planning?obra=<id>` devolve as coleções pesadas só de uma
// obra, e o provedor pede esse recorte nas telas de dentro da obra. O que estes testes prendem:
// 1. a resposta com `?obra=` tem, para aquela obra, exatamente as linhas pesadas da resposta completa, e
//    nenhuma de outra obra; obras, usuários e equipes saem iguais (admin, planejador com várias obras,
//    pessoa com recorte por módulo, com e sem a `planning_snapshot` no banco);
// 2. obra fora das da pessoa é recusada antes de qualquer leitura;
// 3. as decisões puras do provedor: qual carga cada endereço pede, quando o que está em memória serve,
//    o que acontece ao trocar de endereço e o que isso significa para a versão conhecida.
// A leitura passa pelo repositório de verdade (`SupabasePlanningRepository`) contra um banco de mentira;
// nenhum banco externo é acessado.

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;
const byId = (a: Row, b: Row) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
const idsOf = (rows: Row[]) => new Set(rows.map(row => String(row.id)));

/** `planning_snapshot(p_work_ids)` como a migração 0027 a escreve: `works` e `profiles` inteiros, e cada
 * outra tabela só com as linhas das obras pedidas, pelos mesmos caminhos (vagão pela sequência, atividade
 * pelo vagão, vínculo pela sucessora…). */
function snapshotOf(tables: Tables, workIds: string[]): Tables {
  const of = (table: string) => tables[table] ?? [];
  const inWork = (row: Row) => workIds.includes(String(row.work_id));
  const sequences = of('production_sequences').filter(inWork);
  const wagons = of('wagons').filter(w => idsOf(sequences).has(String(w.sequence_id)));
  const activities = of('activities').filter(a => idsOf(wagons).has(String(a.wagon_id)));
  const pending = of('pending_items').filter(p => idsOf(wagons).has(String(p.wagon_id)));
  const plans = of('medium_term_plans').filter(inWork);
  const tasks = of('plan_tasks').filter(t => idsOf(plans).has(String(t.plan_id)));
  const models = of('ifc_models').filter(inWork);
  const snapshot: Tables = {
    works: of('works'),
    profiles: of('profiles'),
    locations: of('locations').filter(inWork),
    production_sequences: sequences,
    wagons,
    activities,
    terminality_criteria: of('terminality_criteria').filter(c => idsOf(activities).has(String(c.activity_id))),
    pending_items: pending,
    restrictions: of('restrictions').filter(r => idsOf(wagons).has(String(r.wagon_id))),
    releases: of('releases').filter(r => idsOf(wagons).has(String(r.wagon_id))),
    terminality_debts: of('terminality_debts').filter(d => idsOf(pending).has(String(d.pending_item_id))),
    teams: of('teams').filter(inWork),
    progress_entries: of('progress_entries').filter(e => idsOf(activities).has(String(e.activity_id))),
    weekly_commitments: of('weekly_commitments').filter(inWork),
    baselines: of('baselines').filter(inWork),
    activity_dependencies: of('activity_dependencies').filter(d => idsOf(activities).has(String(d.successor_id))),
    medium_term_plans: plans,
    plan_tasks: tasks,
    plan_dependencies: of('plan_dependencies').filter(d => idsOf(tasks).has(String(d.successor_id))),
    ifc_models: models,
    ifc_model_versions: of('ifc_model_versions').filter(v => idsOf(models).has(String(v.model_id))),
    link_rules: of('link_rules').filter(inWork),
  };
  return Object.fromEntries(Object.entries(snapshot).map(([table, rows]) => [table, [...rows].sort(byId)]));
}

/** Banco de mentira, como o de `command-scope.test.ts`: tabelas em memória com os filtros `in`/`eq`, a
 * linha única de `planning_meta` e a `planning_snapshot`. Com `rpc: false` a função não existe no banco
 * (código PGRST202) e o repositório cai na leitura por tabela, que traz tudo. */
function fakeClient(tables: Tables, options: { rpc: boolean } = { rpc: true }) {
  const reads: { table: string; where: Record<string, string[]> }[] = [];
  const snapshots: string[][] = [];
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
      const source = this.table === 'planning_meta' ? [{ id: 1, version: 7 }] : (tables[this.table] ?? []);
      const rows = source
        .filter(row => Object.entries(this.where).every(([column, values]) => values.includes(String(row[column]))))
        .sort(byId)
        .slice(this.from, this.to + 1);
      reads.push({ table: this.table, where: this.where });
      resolve({ data: structuredClone(this.one ? rows[0] : rows), error: null });
    }
  }
  const client = {
    from: (table: string) => new Query(table),
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name !== 'planning_snapshot') return { data: null, error: { code: '', message: `função ${name} não é lida aqui` } };
      snapshots.push(args.p_work_ids as string[]);
      if (!options.rpc) return { data: null, error: { code: 'PGRST202', message: 'função ausente' } };
      return { data: structuredClone({ version: 7, ...snapshotOf(tables, args.p_work_ids as string[]) }), error: null };
    },
  };
  return { client: client as unknown as SupabaseClient, reads, snapshots };
}

const HEAVY = [
  'locations',
  'sequences',
  'wagons',
  'activities',
  'criteria',
  'pendingItems',
  'restrictions',
  'releases',
  'debts',
  'progressEntries',
  'commitments',
  'baselines',
  'dependencies',
  'plans',
  'planTasks',
  'planDependencies',
  'ifcModels',
  'ifcVersions',
  'linkRules',
] as const;
const stamp = { createdAt: '2026-09-01T12:00:00Z', updatedAt: '2026-09-01T12:00:00Z' };
const WORKS = ['obra-1', 'obra-2', 'obra-3'];
/** Prefixo dos ids de tudo o que pertence a cada obra clonada: é por ele que o teste sabe, sem passar por
 * nenhuma regra do sistema, de que obra é uma linha. */
const PREFIX: Record<string, string> = { 'obra-2': 'o2:', 'obra-3': 'o3:' };
const workOfId = (id: string) => (id.startsWith('o2:') ? 'obra-2' : id.startsWith('o3:') ? 'obra-3' : 'obra-1');

/** Três obras com TODAS as coleções pesadas preenchidas. A obra 1 é o exemplo do sistema mais o que os
 * comandos criam (curto prazo, linha de base, cronograma do mês com vínculos e linha de base, Gantt de
 * legalização, modelo IFC com versão, regra de vínculo, dependência entre atividades, avanço). As obras 2 e
 * 3 são cópias dela com os ids prefixados. */
function seedData(): PlanningData {
  const data = createMockData();
  data.history = [];
  let n = 0;
  const context = {
    actorId: 'user-1',
    today: DEMO_DATE,
    now: '2026-09-08T12:00:00.000Z',
    newId: () => `novo-${String(++n).padStart(3, '0')}`,
  };
  const run = (command: Command) => applyCommand(data, command, context);
  for (const [name, weekStart] of [
    ['Alvenaria do 2º pavimento', '2026-09-07'],
    ['Reboco do 1º pavimento', '2026-09-07'],
    ['Contrapiso', '2026-09-14'],
  ])
    run({ type: 'create_commitment', workId: 'obra-1', name, weekStart, responsibleId: 'user-1', teamId: 'equipe-1' });
  run({ type: 'create_baseline', workId: 'obra-1', name: 'Linha de base dos vagões' });
  const plan = run({ type: 'create_plan', workId: 'obra-1', month: '2026-09', name: 'Setembro' });
  const tasks = ['Alvenaria', 'Reboco', 'Pintura'].map((name, i) =>
    run({
      type: 'create_plan_task',
      planId: plan,
      name,
      plannedStart: `2026-09-${String(7 + i * 7).padStart(2, '0')}`,
      plannedEnd: `2026-09-${String(11 + i * 7).padStart(2, '0')}`,
    }),
  );
  run({ type: 'link_plan_tasks', predecessorId: tasks[0], successorId: tasks[1] });
  run({ type: 'link_plan_tasks', predecessorId: tasks[1], successorId: tasks[2] });
  run({ type: 'freeze_plan_baseline', planId: plan, name: 'Base de setembro' });
  run({ type: 'create_legalization_plan', workId: 'obra-1', deliveryDate: '2027-06-30', template: 'atr' });
  const model = run({ type: 'create_ifc_model', workId: 'obra-1', name: 'Arquitetura', discipline: 'Arquitetura' });
  run({ type: 'add_ifc_version', modelId: model, fileName: 'arquitetura.ifc', fileSize: 1024, storeys: ['Térreo'], elementCount: 10 });
  run({
    type: 'create_link_rule',
    workId: 'obra-1',
    serviceName: 'Alvenaria',
    criteria: [{ property: 'tipo', operator: 'contem', value: 'parede' }],
  });
  const [first, second] = data.activities.filter(a => a.wagonId === data.activities[0].wagonId);
  run({ type: 'link_activities', predecessorId: first.id, successorId: second.id });
  // Avanço lançado: o comando depende do estado do vagão do exemplo, então a linha entra direto.
  data.progressEntries.push({
    ...stamp,
    id: 'avanco-1',
    activityId: first.id,
    recordedDate: '2026-09-05',
    progress: first.progress,
    recordedBy: 'user-1',
  });
  for (const key of HEAVY) assert.ok(data[key].length > 0, `a obra do exemplo tem linhas em ${key}`);

  // Cópias: todo id das coleções pesadas e das equipes, onde quer que apareça (chave estrangeira, lista de
  // ids, retrato da linha de base), ganha o prefixo da obra; `obra-1` vira a obra de destino.
  // O texto da obra 1 é tirado uma vez, antes de qualquer cópia entrar nas coleções.
  const source = Object.fromEntries([...HEAVY, 'teams' as const].map(key => [key, data[key]]));
  const ids = new Set(Object.values(source).flatMap(rows => rows.map(row => row.id)));
  const original = JSON.stringify(source);
  for (const workId of ['obra-2', 'obra-3']) {
    const copy = JSON.parse(original, (_key, value) =>
      value === 'obra-1' ? workId : typeof value === 'string' && ids.has(value) ? PREFIX[workId] + value : value,
    ) as typeof source;
    for (const key of [...HEAVY, 'teams' as const]) (data[key] as unknown[]).push(...copy[key]);
  }
  data.works.push({ ...stamp, id: 'obra-3', name: 'Torre Mirante', code: 'TM-03', description: '', active: true });
  data.users.push({ ...stamp, id: 'admin-1', name: 'Admin', role: 'admin', workIds: [...WORKS] });
  data.users.push({ ...stamp, id: 'plan-13', name: 'Planejadora de duas obras', role: 'planner', workIds: ['obra-1', 'obra-3'] });
  return data;
}
const SEED = seedData();
const seed = () => structuredClone(planningDataToPayload(SEED)) as unknown as Tables;

const ALL_MODULES = ['curto-prazo', 'medio-prazo', 'longo-prazo', 'vagoes', 'dividas', 'importar', 'ifc', 'federacao'];
const reader = (actorId: string, developer: boolean, modules: string[] = []): PlanningReader => ({
  actorId,
  workIds: SEED.users.find(u => u.id === actorId)!.workIds,
  developer,
  modules,
});
const ADMIN = reader('admin-1', true);

type Body = Planning & { actorId: string };
/** `GET /api/planning`, como a rota faz: a leitura e os recortes (`readPlanningData`), `getPlanning` e o
 * texto JSON que viaja. `workId` é o `?obra=`. */
async function respond(who: PlanningReader, workId?: string, options?: { rpc: boolean }) {
  const db = fakeClient(seed(), options);
  const repository = new SupabasePlanningRepository(db.client);
  const planning = await getPlanning(
    {
      getSnapshot: () => readPlanningData(scope => repository.getSnapshot(scope), who, workId),
      transaction: async () => undefined as never,
      commit: async () => undefined as never,
    },
    DEMO_DATE,
  );
  const text = JSON.stringify({ ...planning, actorId: who.actorId });
  return { db, text, body: JSON.parse(text) as Body };
}

/** A resposta completa só com as coleções pesadas de uma obra, escrita aqui sem usar nenhuma função do
 * sistema: é contra ela que a resposta de `?obra=` é comparada. */
function filteredByWork(full: Body, workId: string): Body {
  const { data } = full;
  const has = <T extends { id: string }>(rows: T[]) => {
    const ids = new Set(rows.map(row => row.id));
    return (id: string | undefined) => id !== undefined && ids.has(id);
  };
  const sequences = data.sequences.filter(s => s.workId === workId);
  const wagons = data.wagons.filter(w => has(sequences)(w.sequenceId));
  const activities = data.activities.filter(a => has(wagons)(a.wagonId));
  const pendingItems = data.pendingItems.filter(p => has(wagons)(p.wagonId));
  const plans = data.plans.filter(p => p.workId === workId);
  const planTasks = data.planTasks.filter(t => has(plans)(t.planId));
  const ifcModels = data.ifcModels.filter(m => m.workId === workId);
  return {
    ...full,
    wagons: full.wagons.filter(w => has(sequences)(w.sequenceId)),
    data: {
      ...data,
      locations: data.locations.filter(l => l.workId === workId),
      sequences,
      wagons,
      activities,
      criteria: data.criteria.filter(c => has(activities)(c.activityId)),
      pendingItems,
      restrictions: data.restrictions.filter(r => has(wagons)(r.wagonId)),
      releases: data.releases.filter(r => has(wagons)(r.wagonId)),
      debts: data.debts.filter(d => has(pendingItems)(d.pendingItemId)),
      progressEntries: data.progressEntries.filter(e => has(activities)(e.activityId)),
      commitments: data.commitments.filter(c => c.workId === workId),
      baselines: data.baselines.filter(b => b.workId === workId),
      dependencies: data.dependencies.filter(d => has(activities)(d.successorId) && has(activities)(d.predecessorId)),
      plans,
      planTasks,
      planDependencies: data.planDependencies.filter(d => has(planTasks)(d.successorId) && has(planTasks)(d.predecessorId)),
      ifcModels,
      ifcVersions: data.ifcVersions.filter(v => has(ifcModels)(v.modelId)),
      linkRules: data.linkRules.filter(r => r.workId === workId),
    },
  };
}

/** A resposta de `?obra=` contra a completa da mesma pessoa. Devolve as duas, para conferências a mais. */
async function sameAsFull(who: PlanningReader, workId: string, options?: { rpc: boolean }) {
  const label = `${who.actorId} [${who.modules.join()}] ${workId}`;
  const full = await respond(who, undefined, options);
  const scoped = await respond(who, workId, options);
  const expected = filteredByWork(full.body, workId);
  assert.deepEqual(Object.keys(scoped.body.data), Object.keys(full.body.data), `${label}: as mesmas coleções, na mesma ordem`);
  for (const key of ['works', 'users', 'teams', 'history'] as const)
    assert.deepEqual(scoped.body.data[key], full.body.data[key], `${label}: ${key} como na carga completa`);
  for (const key of HEAVY) {
    assert.deepEqual(scoped.body.data[key], expected.data[key], `${label}: ${key} são os da obra, na mesma ordem`);
    for (const row of scoped.body.data[key]) assert.equal(workOfId(row.id), workId, `${label}: ${key} ${row.id} é de outra obra`);
  }
  assert.deepEqual(scoped.body.wagons, expected.wagons, `${label}: vagões com os mesmos campos derivados`);
  for (const wagon of scoped.body.wagons) assert.equal(workOfId(wagon.id), workId, `${label}: vagão ${wagon.id} é de outra obra`);
  assert.equal(scoped.body.today, full.body.today);
  assert.equal(scoped.body.actorId, full.body.actorId);
  // E a resposta inteira, de uma vez: nada além das coleções pesadas muda.
  assert.deepEqual(scoped.body, expected, label);
  return { full, scoped };
}

test('?obra= para o admin: as linhas pesadas da obra, nenhuma de outra, e o resto como na carga completa', async () => {
  for (const workId of WORKS) {
    const { full, scoped } = await sameAsFull(ADMIN, workId);
    // O teste tem dentes: a obra tem linhas em todas as coleções pesadas, e a completa tem as das três obras.
    for (const key of HEAVY) {
      assert.ok(scoped.body.data[key].length > 0, `${workId}: ${key} tem linhas`);
      assert.equal(full.body.data[key].length, scoped.body.data[key].length * 3, `${workId}: ${key} é um terço da completa`);
    }
    assert.equal(scoped.body.data.works.length, 3);
    assert.deepEqual(new Set(scoped.body.data.teams.map(t => t.workId)), new Set(WORKS), 'equipes de todas as obras');
    // O banco monta só a obra pedida; as equipes das outras vêm da leitura leve.
    assert.deepEqual(scoped.db.snapshots, [[workId]]);
    assert.deepEqual(scoped.db.reads.map(r => r.table).sort(), ['planning_meta', 'profiles', 'teams', 'works']);
    assert.deepEqual(scoped.db.reads.find(r => r.table === 'teams')!.where, { work_id: WORKS });
    assert.deepEqual(full.db.snapshots, [WORKS]);
    assert.ok(scoped.text.length < full.text.length / 2, 'a resposta da obra é bem menor que a completa');
  }
});

test('?obra= para planejador com várias obras e para gestor: só as obras dele entram nas coleções leves', async () => {
  // Planejadora das obras 1 e 3, com todos os módulos pesados liberados.
  const planner = reader('plan-13', false, ALL_MODULES);
  for (const workId of planner.workIds) {
    const { scoped } = await sameAsFull(planner, workId);
    assert.deepEqual(scoped.body.data.works.map(w => w.id).sort(), ['obra-1', 'obra-3']);
    assert.deepEqual(new Set(scoped.body.data.teams.map(t => t.workId)), new Set(['obra-1', 'obra-3']));
    assert.ok(scoped.body.data.commitments.length > 0 && scoped.body.data.planTasks.length > 0 && scoped.body.wagons.length > 0);
    assert.deepEqual(scoped.db.snapshots, [[workId]]);
  }
  // Gestor das obras 1 e 2 (vê todos os usuários) e consulta das mesmas obras.
  for (const actorId of ['user-1', 'user-3'])
    for (const workId of ['obra-1', 'obra-2']) await sameAsFull(reader(actorId, false, ALL_MODULES), workId);
});

test('?obra= para pessoa com recorte por módulo: o mesmo recorte da carga completa, só da obra', async () => {
  const cases: { modules: string[]; kept: (typeof HEAVY)[number][]; empty: (typeof HEAVY)[number][] }[] = [
    { modules: ['curto-prazo'], kept: ['commitments'], empty: ['wagons', 'plans', 'planTasks', 'ifcModels', 'locations'] },
    // Só a aba 1: os vagões e o Gantt de legalização, com tarefas e vínculos; os planos do mês ficam fora.
    {
      modules: ['longo-prazo'],
      kept: ['wagons', 'activities', 'plans', 'planTasks', 'planDependencies'],
      empty: ['commitments', 'ifcModels'],
    },
    {
      modules: ['medio-prazo'],
      kept: ['wagons', 'plans', 'planTasks', 'planDependencies', 'commitments'],
      empty: ['ifcModels', 'linkRules'],
    },
    { modules: ['ifc'], kept: ['ifcModels', 'ifcVersions', 'linkRules'], empty: ['commitments', 'wagons', 'plans'] },
    { modules: ['vagoes', 'curto-prazo', 'diario'], kept: ['wagons', 'commitments', 'restrictions'], empty: ['plans', 'ifcModels'] },
  ];
  for (const { modules, kept, empty } of cases)
    for (const actorId of ['plan-13', 'user-1']) {
      const who = reader(actorId, false, modules);
      for (const workId of who.workIds) {
        const { scoped } = await sameAsFull(who, workId);
        for (const key of kept) assert.ok(scoped.body.data[key].length > 0, `${modules.join()}: ${key} vem`);
        for (const key of empty) assert.deepEqual(scoped.body.data[key], [], `${modules.join()}: ${key} não vem`);
      }
    }
  // Só a aba 1: dos planos, só o Gantt de legalização da obra pedida e a linha de base dele, se houver.
  const { scoped } = await sameAsFull(reader('plan-13', false, ['longo-prazo']), 'obra-3');
  assert.ok(scoped.body.data.plans.every(p => p.workId === 'obra-3' && p.kind === 'legalizacao'));
});

test('?obra= para quem só lê a base: a mesma resposta da carga completa, sem ler o planejamento da obra', async () => {
  for (const modules of [[], ['diario', 'estoque', 'seguranca']])
    for (const actorId of ['plan-13', 'user-1', 'user-2']) {
      const who = reader(actorId, false, modules);
      const { full, scoped } = await sameAsFull(who, who.workIds[0]);
      assert.equal(scoped.text, full.text, 'byte a byte');
      assert.deepEqual(scoped.db.snapshots, [], 'pelo recorte leve, sem a planning_snapshot');
      for (const key of HEAVY) assert.deepEqual(scoped.body.data[key], []);
    }
});

test('?obra= para quem só tem aquela obra: o mesmo corpo da carga completa, numa leitura só', async () => {
  // O ETag é o resumo do corpo: com o corpo igual, a tela que troca de recorte recebe 304.
  for (const [developer, modules] of [
    [false, ALL_MODULES],
    [false, ['curto-prazo']],
    [true, []],
  ] as const) {
    const who = reader('user-2', developer, [...modules]);
    assert.deepEqual(who.workIds, ['obra-1']);
    const { full, scoped } = await sameAsFull(who, 'obra-1');
    assert.equal(scoped.text, full.text, 'byte a byte');
    assert.deepEqual(scoped.db.snapshots, [['obra-1']]);
    assert.deepEqual(scoped.db.reads, [], 'sem a leitura leve: as equipes já vieram todas');
  }
});

test('sem ?obra=, a leitura é a de antes: a escolha de planningReadScope, scopePlanning e o recorte por módulo', async () => {
  const people: [PlanningReader, SnapshotScope][] = [
    [ADMIN, { workIds: WORKS }],
    [reader('plan-13', false, ['curto-prazo']), { workIds: ['obra-1', 'obra-3'] }],
    [reader('user-1', false, []), baseScope(['obra-1', 'obra-2'])],
  ];
  for (const [who, scope] of people) {
    const asked: SnapshotScope[] = [];
    const data = await readPlanningData(async given => {
      asked.push(given);
      return new SupabasePlanningRepository(fakeClient(seed()).client).getSnapshot(given);
    }, who);
    assert.deepEqual(asked, [scope], who.actorId);
    assert.deepEqual(
      data.works.map(w => w.id),
      who.workIds,
    );
  }
});

test('obra fora das da pessoa é recusada antes de qualquer leitura', async () => {
  const cases: [PlanningReader, string][] = [
    [ADMIN, 'nao-existe'],
    [ADMIN, ''],
    [reader('user-2', false, ALL_MODULES), 'obra-2'],
    [reader('user-1', false, ALL_MODULES), 'obra-3'],
    [reader('plan-13', true), 'obra-2'],
    // Quem só lê a base também: a obra é conferida antes de escolher a leitura.
    [reader('user-2', false, []), 'obra-3'],
  ];
  for (const [who, workId] of cases) {
    let reads = 0;
    await assert.rejects(
      readPlanningData(
        async () => {
          reads++;
          return SEED;
        },
        who,
        workId,
      ),
      (cause: unknown) => cause instanceof PlanningWorkDenied && cause.message === 'Você não tem acesso a esta obra.',
      `${who.actorId} ${workId}`,
    );
    assert.equal(reads, 0, `${who.actorId} ${workId}: nada foi lido`);
  }
});

test('equipes: as da obra vêm da leitura das linhas pesadas; as das outras, da leitura leve, na ordem dela', async () => {
  const team = (id: string, workId: string, name: string): Team => ({ ...stamp, id, workId, company: 'Empresa', name, weeklyCapacity: 1 });
  const users = SEED.users;
  const works = SEED.works;
  const empty = scopePlanning({ ...SEED, teams: [] }, 'admin-1');
  for (const key of HEAVY) (empty[key] as unknown[]) = [];
  // Entre as duas leituras alguém renomeou uma equipe da obra 1, criou outra nela e apagou uma da obra 2.
  const own = { ...empty, works, users, teams: [team('a', 'obra-1', 'Renomeada'), team('n', 'obra-1', 'Nova')] };
  const light = {
    ...empty,
    works,
    users,
    teams: [team('a', 'obra-1', 'Nome antigo'), team('b', 'obra-2', 'B'), team('x', 'obra-1', 'Apagada'), team('c', 'obra-3', 'C')],
  };
  const data = await readPlanningData(async scope => (scope.commitments ? light : own), ADMIN, 'obra-1');
  assert.deepEqual(
    data.teams.map(t => [t.id, t.name]),
    [
      ['a', 'Renomeada'],
      ['b', 'B'],
      ['c', 'C'],
      ['n', 'Nova'],
    ],
  );
});

test('heavyOfWork: deixa só a obra e não toca em obras, usuários e equipes', () => {
  const all = scopePlanning(structuredClone(SEED), 'admin-1');
  for (const workId of WORKS) {
    const own = heavyOfWork(all, workId);
    assert.equal(own.works, all.works);
    assert.equal(own.users, all.users);
    assert.equal(own.teams, all.teams);
    for (const key of HEAVY) {
      assert.ok(own[key].length > 0 && own[key].length * 3 === all[key].length, `${workId}: ${key}`);
      for (const row of own[key]) assert.equal(workOfId(row.id), workId, `${key} ${row.id}`);
    }
  }
  // Vínculo com uma ponta em outra obra (os comandos não criam): some, como em `scopePlanning`.
  const crossed = structuredClone(all);
  crossed.dependencies[0].predecessorId = crossed.activities.find(
    a => workOfId(a.id) !== workOfId(crossed.dependencies[0].successorId),
  )!.id;
  const owner = workOfId(crossed.dependencies[0].successorId);
  assert.equal(heavyOfWork(crossed, owner).dependencies.length, heavyOfWork(all, owner).dependencies.length - 1);
});

// Última da parte do servidor de propósito: depois de descobrir que a função não existe, o repositório
// passa cinco minutos lendo por tabela (estado do módulo), e os testes acima precisam da função.
test('sem a planning_snapshot no banco (leitura por tabela): ?obra= responde o mesmo', async () => {
  const fallback = { rpc: false };
  for (const who of [
    ADMIN,
    reader('plan-13', false, ALL_MODULES),
    reader('plan-13', false, ['longo-prazo']),
    reader('user-2', false, ['curto-prazo']),
  ])
    for (const workId of who.workIds) {
      const { scoped } = await sameAsFull(who, workId, fallback);
      assert.ok(
        scoped.db.reads.some(r => r.table === 'weekly_commitments' && Object.keys(r.where).length === 0),
        'leu a tabela inteira',
      );
    }
  const withRpc = await respond(ADMIN, 'obra-2');
  const without = await respond(ADMIN, 'obra-2', fallback);
  assert.equal(without.text, withRpc.text, 'as duas leituras dão o mesmo corpo');
});

// ——— Decisões do provedor ———

const work = (workId: string): PlanningScope => ({ workId });

test('planningNeedOf: a carga que cada endereço pede', () => {
  const cases: [string, PlanningNeed][] = [
    ['/obras/obra-1', work('obra-1')],
    ['/obras/obra-1/curto-prazo', work('obra-1')],
    ['/obras/obra-1/vagoes/vagao-9', work('obra-1')],
    ['/obras/7f3c%20a/dashboard', work('7f3c a')],
    // Carteira: comparam obras.
    ['/obras', 'all'],
    ['/dashboard', 'all'],
    ['/imprimir/dashboard-geral', 'all'],
    // Impressão de uma obra: fica como estava (página própria, com provedor próprio).
    ['/imprimir/curto-prazo/obra-1', 'all'],
    ['/imprimir/dashboard/obra-1', 'all'],
    // Só leem obras, usuários e equipes: qualquer carga serve.
    ['/configuracoes', 'any'],
    ['/configuracoes/agente', 'any'],
    ['/dashboard/acessos', 'any'],
    ['/dashboard/estoque', 'any'],
    ['/dashboard/suprimentos', 'any'],
    // Endereço que ninguém classificou recebe tudo.
    ['/', 'all'],
    ['/obras/', 'all'],
    ['/relatorios', 'all'],
    ['/configuracoes-novas', 'all'],
  ];
  for (const [pathname, need] of cases) assert.deepEqual(planningNeedOf(pathname), need, pathname);
  // Id malformado no endereço não derruba a tela: vale o texto como veio (o servidor recusa a obra).
  assert.deepEqual(planningNeedOf('/obras/%E0%A4%A/x'), work('%E0%A4%A'));
});

test('serves: a carga completa serve qualquer tela; a de uma obra, só aquela obra', () => {
  assert.equal(serves('all', 'all'), true);
  assert.equal(serves('all', work('a')), true, 'quem vem da lista de obras vê a obra na hora');
  assert.equal(serves('all', 'any'), true);
  assert.equal(serves(work('a'), work('a')), true);
  assert.equal(serves(work('a'), 'any'), true, 'Configurações só lê obras, usuários e equipes');
  assert.equal(serves(work('a'), work('b')), false, 'nunca a resposta da obra A com a tela na obra B');
  assert.equal(serves(work('a'), 'all'), false, 'nunca a fatia de uma obra numa tela de carteira');
  assert.equal(sameScope('all', 'all'), true);
  assert.equal(sameScope(work('a'), work('a')), true);
  assert.equal(sameScope(work('a'), work('b')), false);
  assert.equal(sameScope('all', work('a')), false);
  assert.equal(sameScope(work('a'), 'all'), false);
});

test('scopeToLoad e planningUrl: a recarga sai no recorte da tela corrente', () => {
  assert.equal(scopeToLoad('all', work('a')), 'all');
  assert.deepEqual(scopeToLoad(work('a'), undefined), work('a'));
  assert.deepEqual(scopeToLoad(work('a'), 'all'), work('a'), 'com a completa em memória, a recarga já baixa só a obra');
  assert.deepEqual(scopeToLoad('any', work('a')), work('a'), 'Configurações recarrega o que já está em memória');
  assert.equal(scopeToLoad('any', 'all'), 'all');
  assert.equal(scopeToLoad('any', undefined), 'all', 'Configurações aberta direto: a completa, como sempre');
  // Obra recusada pelo servidor: a completa, para a tela mostrar "Obra não encontrada" como antes.
  const refused = new Set(['x']);
  assert.equal(scopeToLoad(work('x'), undefined, refused), 'all');
  assert.deepEqual(scopeToLoad(work('a'), undefined, refused), work('a'));
  assert.equal(scopeToLoad('any', work('x'), refused), 'all');
  assert.equal(planningUrl('all'), '/api/planning', 'sem parâmetro: a rota responde como antes');
  assert.equal(planningUrl(work('obra-1')), '/api/planning?obra=obra-1');
  assert.equal(planningUrl(work('a b&c=d')), '/api/planning?obra=a%20b%26c%3Dd');
  assert.equal(new URL(planningUrl(work('a b&c=d')), 'http://x').searchParams.get('obra'), 'a b&c=d');
});

test('planNeedChange: abertura e troca de endereço', () => {
  const decide = (need: PlanningNeed, memory?: PlanningScope, flying?: PlanningScope, refused?: Set<string>) =>
    planNeedChange({ need, memory, flying, refused });
  const stay = { drop: false, supersede: false, load: 'no' };
  // Abertura (nada em memória, nada voando): a carga normal da tela.
  for (const need of [work('a'), 'all', 'any'] as PlanningNeed[])
    assert.deepEqual(decide(need), { drop: false, supersede: false, load: 'loud' });
  // O modo estrito roda o efeito duas vezes: a carga que já saiu é a que vale.
  assert.deepEqual(decide(work('a'), undefined, work('a')), stay);
  assert.deepEqual(decide('all', undefined, 'all'), stay);
  // Mesma obra, outra aba: nada.
  assert.deepEqual(decide(work('a'), work('a')), stay);
  assert.deepEqual(decide(work('a'), work('a'), work('a')), stay);
  // Trocar de obra: o que está em memória sai e a tela mostra o carregamento.
  assert.deepEqual(decide(work('b'), work('a')), { drop: true, supersede: false, load: 'loud' });
  // Obra para tela de carteira: carrega o completo.
  assert.deepEqual(decide('all', work('a')), { drop: true, supersede: false, load: 'loud' });
  // Carteira para obra com a completa em memória: serve, nada é baixado.
  assert.deepEqual(decide(work('a'), 'all'), stay);
  // ...e se uma recarga completa voava, é trocada pela da obra, por trás do que está na tela.
  assert.deepEqual(decide(work('a'), 'all', 'all'), { drop: false, supersede: true, load: 'silent' });
  // Clicou numa obra antes de a completa chegar: não espera os megabytes das outras obras.
  assert.deepEqual(decide(work('a'), undefined, 'all'), { drop: false, supersede: true, load: 'loud' });
  // Resposta atrasada: saiu da obra A com a carga dela voando.
  assert.deepEqual(decide(work('b'), undefined, work('a')), { drop: false, supersede: true, load: 'loud' });
  assert.deepEqual(decide('all', undefined, work('a')), { drop: false, supersede: true, load: 'loud' });
  assert.deepEqual(decide(work('b'), work('a'), work('a')), { drop: true, supersede: true, load: 'loud' });
  assert.deepEqual(decide('all', work('a'), work('a')), { drop: true, supersede: true, load: 'loud' });
  // Foi e voltou antes de a outra carga chegar: a que voava é descartada e a obra carrega de novo.
  assert.deepEqual(decide(work('a'), undefined, work('b')), { drop: false, supersede: true, load: 'loud' });
  // Com a completa em memória, sair da obra A (recarga dela voando) para a obra B: a recarga de A não
  // pode substituir a completa pela fatia errada; sai a de B, por trás.
  assert.deepEqual(decide(work('b'), 'all', work('a')), { drop: false, supersede: true, load: 'silent' });
  // Configurações: qualquer carga serve, e a que vem vindo fica.
  assert.deepEqual(decide('any', work('a')), stay);
  assert.deepEqual(decide('any', 'all'), stay);
  assert.deepEqual(decide('any', work('a'), work('a')), stay);
  assert.deepEqual(decide('any', 'all', work('a')), stay);
  assert.deepEqual(decide('any', undefined, work('a')), stay);
  assert.deepEqual(decide('any', undefined, 'all'), stay);
  // Obra recusada pelo servidor: a carga dela é a completa.
  assert.deepEqual(decide(work('x'), undefined, 'all', new Set(['x'])), stay);
  assert.deepEqual(decide(work('x'), 'all', undefined, new Set(['x'])), stay);
});

test('troca de recorte e versão: o que sai da memória leva a versão conhecida junto', () => {
  // O provedor em miniatura: o que está em memória, com a versão que representa, e a tela pedida. Segue as
  // mesmas regras do provedor: ao descartar, a versão conhecida fica indefinida; o que as telas veem é o
  // que está em memória SE serve ao endereço.
  let memory: { scope: PlanningScope; version: number } | undefined;
  let need: PlanningNeed = work('a');
  const go = (next: PlanningNeed) => {
    need = next;
    const decision = planNeedChange({ need, memory: memory?.scope });
    if (decision.drop) memory = undefined;
    return decision;
  };
  const arrive = (scope: PlanningScope, version: number) => {
    if (serves(scope, need)) memory = { scope, version };
  };
  const shown = () => (memory && serves(memory.scope, need) ? memory : undefined);
  const known = () => shown()?.version;

  assert.equal(go(work('a')).load, 'loud');
  arrive(work('a'), 10);
  assert.deepEqual(shown()?.scope, work('a'));
  // Comando projetado na obra A: versão conhecida + 1 confirma sem baixar nada, como sempre.
  assert.equal(confirmsOwnWrite(known(), 11), true);
  // Conferência com a versão igual não recarrega; com outra, recarrega no recorte da tela.
  assert.equal(shouldReload(known(), 10), false);
  assert.equal(shouldReload(known(), 12), true);
  assert.deepEqual(scopeToLoad(need, memory?.scope), work('a'));

  // Troca para a obra B: nada de A fica valendo.
  assert.equal(go(work('b')).load, 'loud');
  assert.equal(shown(), undefined, 'a tela da obra B não vê os dados da obra A');
  assert.equal(confirmsOwnWrite(known(), 11), false, 'sem carga, nenhum comando é confirmado pela versão');
  assert.equal(shouldReload(known(), 10), true, 'e toda conferência recarrega');
  // Resposta atrasada da obra A: não serve à tela.
  arrive(work('a'), 10);
  assert.equal(shown(), undefined);
  arrive(work('b'), 12);
  assert.equal(known(), 12);

  // Volta à obra A: carrega de novo; a versão 10 de antes não reaparece como atual.
  assert.equal(go(work('a')).load, 'loud');
  assert.equal(known(), undefined);
  arrive(work('a'), 13);
  assert.equal(known(), 13);

  // Tela de carteira: só a completa serve.
  assert.equal(go('all').load, 'loud');
  assert.equal(shown(), undefined, 'a fatia da obra A não é mostrada como carteira');
  arrive('all', 14);
  assert.equal(shown()?.scope, 'all');
  // Da carteira para uma obra: a completa serve, com a versão dela, e a recarga seguinte baixa só a obra.
  assert.equal(go(work('b')).load, 'no');
  assert.equal(known(), 14);
  assert.equal(confirmsOwnWrite(known(), 15), true);
  assert.deepEqual(scopeToLoad(need, memory?.scope), work('b'));
  arrive(work('b'), 16);
  assert.deepEqual(shown()?.scope, work('b'));
  // Configurações: o que está em memória continua valendo e é o que se recarrega.
  assert.equal(go('any').load, 'no');
  assert.equal(known(), 16);
  assert.deepEqual(scopeToLoad(need, memory?.scope), work('b'));
  // De volta à carteira: a fatia sai e pede-se a completa.
  assert.deepEqual(go('all'), { drop: true, supersede: false, load: 'loud' });
  assert.equal(known(), undefined);
});

test('lightPlanning: a base tirada de uma carga é a de /api/planning/base', async () => {
  const full = (await respond(ADMIN)).body;
  const { actorId: _actorId, ...planning } = full;
  const light = lightPlanning(planning);
  assert.equal(light.data.works, planning.data.works);
  assert.equal(light.data.users, planning.data.users);
  assert.equal(light.data.teams, planning.data.teams);
  assert.deepEqual(Object.keys(light.data).sort(), Object.keys(planning.data).sort());
  for (const key of [...HEAVY, 'history' as const]) assert.deepEqual(light.data[key], []);
  assert.deepEqual(light.wagons, []);
  assert.equal(light.today, planning.today);
  // O que a rota da base devolve para a mesma pessoa: a mesma leitura leve e o mesmo recorte de acesso.
  const repository = new SupabasePlanningRepository(fakeClient(seed()).client);
  const base = await getPlanning(
    {
      getSnapshot: async () => scopePlanning(await repository.getSnapshot(baseScope(ADMIN.workIds)), ADMIN.actorId),
      transaction: async () => undefined as never,
      commit: async () => undefined as never,
    },
    DEMO_DATE,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(light)), JSON.parse(JSON.stringify(base)));
  // E a base é a mesma tirada da carga de uma obra: obras, usuários e equipes vêm iguais em todo recorte.
  const { actorId: _other, ...scoped } = (await respond(ADMIN, 'obra-2')).body;
  assert.deepEqual(lightPlanning(scoped), light);
});
