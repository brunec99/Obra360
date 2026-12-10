import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabasePlanningRepository } from '../src/infrastructure/repositories/supabase/planning-repository';
import {
  planningDataToPayload,
  rowsToPlanningData,
  type CommitPayload,
  type Rows,
} from '../src/infrastructure/repositories/supabase/mappers';
import { DEFAULT_CALENDAR, parseDuration, planSnapshot, scheduleTasks } from '../src/domain/plan-schedule';
import { applyCommand, type Command } from '../src/application/use-cases/commands';
import { commandScope } from '../src/application/use-cases/command-scope';
import { createMockData, DEMO_DATE } from '../src/mocks/planning';
import type { PlanningData, WeeklyCommitment } from '../src/domain/entities';

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;
interface Commit {
  expected: number;
  payload: CommitPayload;
  deletes: Record<string, string[]>;
}

/** Banco de mentira: tabelas em memória com os filtros `in`/`eq`, paginação por `range`, a linha
 * única de `planning_meta` e as duas RPCs. Registra cada leitura e cada commit para o teste conferir
 * o que viajaria de verdade. */
function fakeClient(tables: Tables, version: number) {
  const reads: { table: string; where: Record<string, string[]> }[] = [];
  const commits: Commit[] = [];
  const rpcs: string[] = [];
  const state = { version, failNext: undefined as string | undefined };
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
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        .slice(this.from, this.to + 1);
      reads.push({ table: this.table, where: this.where });
      resolve({ data: this.one ? rows[0] : rows, error: null });
    }
  }
  const client = {
    from: (table: string) => new Query(table),
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcs.push(name);
      if (name === 'planning_snapshot') {
        const { history_events: _history, ...rest } = tables;
        return { data: { version: state.version, ...rest }, error: null };
      }
      if (state.failNext) {
        const message = state.failNext;
        state.failNext = undefined;
        // Como no banco: quem conflitou foi outra gravação, que subiu a versão.
        state.version += 1;
        return { data: null, error: { message } };
      }
      commits.push({
        expected: args.p_expected_version as number,
        payload: args.p_payload as CommitPayload,
        deletes: args.p_deletes as Record<string, string[]>,
      });
      state.version += 1;
      return { data: state.version, error: null };
    },
  };
  return {
    client: client as unknown as SupabaseClient,
    reads,
    commits,
    rpcs,
    failNextCommit: (message: string) => {
      state.failNext = message;
    },
  };
}

const stamp = { createdAt: '2026-09-01T12:00:00Z', updatedAt: '2026-09-01T12:00:00Z' };
const commitment = (id: string, weekStart: string, workId = 'obra-1'): WeeklyCommitment => ({
  id,
  ...stamp,
  workId,
  name: `Linha ${id}`,
  supplier: 'SM MARTINS',
  weekStart,
  weekEnd: weekStart === '2026-09-07' ? '2026-09-13' : '2026-09-20',
  responsibleId: 'user-1',
  teamId: 'equipe-1',
  startDate: weekStart,
  endDate: weekStart,
});
/** Duas semanas da obra 1 e uma linha da obra 2, que nunca deve viajar. */
function seed(): Tables {
  const data = createMockData();
  data.history = [];
  data.commitments = [
    commitment('wc-1', '2026-09-07'),
    commitment('wc-2', '2026-09-07'),
    commitment('wc-3', '2026-09-14'),
    commitment('wc-4', '2026-09-07', 'obra-2'),
  ];
  return planningDataToPayload(data) as unknown as Tables;
}
const context = () => {
  let n = 0;
  return { actorId: 'user-1', today: DEMO_DATE, now: '2026-09-08T12:00:00Z', newId: () => `novo-${++n}` };
};
const run = (db: ReturnType<typeof fakeClient>, command: Command, peek?: (draft: PlanningData) => void) =>
  new SupabasePlanningRepository(db.client).transaction(
    draft => {
      peek?.(draft);
      return applyCommand(draft, command, context());
    },
    commandScope(command, ['obra-1']),
  );
const onlyTables = (payload: Record<string, unknown[]>, except: string[]) => {
  for (const [table, rows] of Object.entries(payload)) if (!except.includes(table)) assert.deepEqual(rows, [], `${table} devia ir vazia`);
};
const readOf = (db: ReturnType<typeof fakeClient>, table: string) => db.reads.filter(r => r.table === table).map(r => r.where);

test('apontamento: lê só obra, perfis, equipes e a linha; grava só a linha e o evento', async () => {
  const db = fakeClient(seed(), 7);
  const id = await run(db, { type: 'record_fulfillment', commitmentId: 'wc-2', fulfilled: true });
  assert.equal(id, 'wc-2');
  assert.deepEqual(db.rpcs, ['commit_planning'], 'sem planning_snapshot');
  assert.equal(db.reads[0].table, 'planning_meta', 'a versão vem antes das linhas');
  assert.deepEqual([...new Set(db.reads.map(r => r.table))].sort(), ['planning_meta', 'profiles', 'teams', 'weekly_commitments', 'works']);
  assert.deepEqual(readOf(db, 'works'), [{ id: ['obra-1'] }]);
  assert.deepEqual(readOf(db, 'teams'), [{ work_id: ['obra-1'] }]);
  assert.deepEqual(readOf(db, 'weekly_commitments'), [{ work_id: ['obra-1'], id: ['wc-2'] }]);
  const [commit] = db.commits;
  assert.equal(commit.expected, 7);
  assert.deepEqual(
    commit.payload.weekly_commitments.map(c => [c.id, c.fulfilled, c.recorded_by]),
    [['wc-2', true, 'user-1']],
  );
  const again = fakeClient(seed(), 7);
  const committed = await new SupabasePlanningRepository(again.client).commit(
    draft => applyCommand(draft, { type: 'record_fulfillment', commitmentId: 'wc-2', fulfilled: true }, context()),
    commandScope({ type: 'record_fulfillment', commitmentId: 'wc-2', fulfilled: true }, ['obra-1']),
  );
  assert.deepEqual(committed, { result: 'wc-2', version: 8 }, 'a versão gravada é a esperada + 1, sem outra leitura');
  assert.equal(commit.payload.history_events.length, 1);
  onlyTables(commit.payload, ['weekly_commitments', 'history_events']);
  for (const ids of Object.values(commit.deletes)) assert.deepEqual(ids, []);
});

test('mover de semana: a linha e a semana de destino entram no rascunho, sem repetir; só a linha movida viaja', async () => {
  const db = fakeClient(seed(), 1);
  let draftIds: string[] = [];
  await run(
    db,
    {
      type: 'update_commitment',
      commitmentId: 'wc-2',
      name: 'Linha wc-2',
      supplier: 'SM MARTINS',
      weekStart: '2026-09-15',
      startDate: '2026-09-15',
      endDate: '2026-09-15',
    },
    draft => (draftIds = draft.commitments.map(c => c.id).sort()),
  );
  assert.deepEqual(draftIds, ['wc-2', 'wc-3']);
  assert.deepEqual(readOf(db, 'weekly_commitments'), [
    { work_id: ['obra-1'], week_start: ['2026-09-14'] },
    { work_id: ['obra-1'], id: ['wc-2'] },
  ]);
  const [commit] = db.commits;
  assert.deepEqual(
    commit.payload.weekly_commitments.map(c => [c.id, c.week_start]),
    [['wc-2', '2026-09-14']],
  );
  onlyTables(commit.payload, ['weekly_commitments', 'history_events']);

  // Mesma semana: as duas leituras trazem a mesma linha, e o rascunho fica com uma cópia só.
  const same = fakeClient(seed(), 1);
  await run(
    same,
    {
      type: 'update_commitment',
      commitmentId: 'wc-1',
      name: 'Outra',
      supplier: 'SM MARTINS',
      weekStart: '2026-09-09',
      startDate: '2026-09-09',
      endDate: '2026-09-09',
    },
    draft => (draftIds = draft.commitments.map(c => c.id).sort()),
  );
  assert.deepEqual(draftIds, ['wc-1', 'wc-2']);
});

test('excluir linha: nada no payload, o id em p_deletes', async () => {
  const db = fakeClient(seed(), 3);
  await run(db, { type: 'delete_commitment', commitmentId: 'wc-1' });
  const [commit] = db.commits;
  onlyTables(commit.payload, ['history_events']);
  assert.deepEqual(commit.deletes.weekly_commitments, ['wc-1']);
});

test('equipe nova: nenhum compromisso é lido; só a equipe e o evento viajam', async () => {
  const db = fakeClient(seed(), 3);
  await run(db, { type: 'create_team', workId: 'obra-1', company: 'ATR ENG', name: 'Hidráulica', weeklyCapacity: 2 });
  assert.deepEqual(readOf(db, 'weekly_commitments'), []);
  const [commit] = db.commits;
  assert.deepEqual(
    commit.payload.teams.map(t => [t.id, t.name]),
    [['novo-1', 'Hidráulica']],
  );
  onlyTables(commit.payload, ['teams', 'history_events']);
});

test('conflito de versão: relê o recorte e grava com a versão nova', async () => {
  const db = fakeClient(seed(), 7);
  db.failNextCommit('version_conflict');
  await run(db, { type: 'clear_fulfillment', commitmentId: 'wc-1' });
  assert.equal(readOf(db, 'planning_meta').length, 2);
  assert.deepEqual(db.rpcs, ['commit_planning', 'commit_planning']);
  assert.deepEqual(
    db.commits.map(c => c.expected),
    [8],
  );
  // Outro erro do banco sobe como está.
  const other = fakeClient(seed(), 7);
  other.failNextCommit('Linha de base é imutável');
  await assert.rejects(run(other, { type: 'clear_fulfillment', commitmentId: 'wc-1' }), /imutável/);
});

test('planejamento inteiro (linha vinculada a atividade): lê pela RPC e ainda assim grava só o que mudou', async () => {
  const db = fakeClient(seed(), 2);
  await run(db, {
    type: 'create_commitment',
    workId: 'obra-1',
    name: 'Revestimento vinculado',
    weekStart: '2026-09-07',
    responsibleId: 'user-1',
    activityId: 'a1',
  });
  assert.deepEqual(db.rpcs, ['planning_snapshot', 'commit_planning']);
  assert.deepEqual(db.reads, [], 'nenhuma leitura por tabela');
  const [commit] = db.commits;
  assert.deepEqual(
    commit.payload.weekly_commitments.map(c => [c.id, c.activity_id]),
    [['novo-1', 'a1']],
  );
  onlyTables(commit.payload, ['weekly_commitments', 'history_events']);
  for (const ids of Object.values(commit.deletes)) assert.deepEqual(ids, []);
});

// ——— Recorte do cronograma do médio prazo (10/12/2026) ———
// A linha de base não saía: cada gravação do médio prazo lia o planejamento inteiro das obras (15,8 MB
// para o admin, 13 MB de curto prazo). Agora o salvamento automático, a linha de base e a exclusão leem
// só o plano, e o que vai ao banco tem de ser exatamente o mesmo que a leitura inteira mandaria.

/** Plano A da obra 1 (três tarefas, um vínculo, recurso da obra), plano B da obra 1 e plano C da obra 2,
 * mais as linhas de curto prazo do `seed`, que nunca devem ser lidas. */
function planSeed() {
  const data = rowsToPlanningData({ ...(seed() as unknown as Rows) });
  const ctx = context();
  const run1 = (command: Command) => applyCommand(data, command, ctx);
  const a = run1({ type: 'create_plan', workId: 'obra-1', month: '2026-09', name: 'Plano A' });
  const t1 = run1({
    type: 'create_plan_task',
    planId: a,
    name: 'Alvenaria',
    plannedStart: '2026-09-07',
    plannedEnd: '2026-09-11',
    teamId: 'equipe-1',
  });
  const t2 = run1({ type: 'create_plan_task', planId: a, name: 'Reboco', plannedStart: '2026-09-14', plannedEnd: '2026-09-18' });
  run1({ type: 'create_plan_task', planId: a, name: 'Pintura', plannedStart: '2026-09-21', plannedEnd: '2026-09-23' });
  run1({ type: 'link_plan_tasks', predecessorId: t1, successorId: t2 });
  // O plano A gravado como a tela grava: com duração e já calculado pela rede.
  const inA = data.planTasks.filter(t => t.planId === a).map(t => ({ ...t, duration: parseDuration('3d') }));
  const calculated = scheduleTasks(inA, data.planDependencies, DEFAULT_CALENDAR);
  data.planTasks = [...data.planTasks.filter(t => t.planId !== a), ...calculated];
  const b = run1({ type: 'create_plan', workId: 'obra-1', month: '2026-10', name: 'Plano B' });
  run1({ type: 'create_plan_task', planId: b, name: 'Forro', plannedStart: '2026-10-05', plannedEnd: '2026-10-09' });
  const c = run1({ type: 'create_plan', workId: 'obra-2', month: '2026-09', name: 'Plano C' });
  run1({ type: 'create_plan_task', planId: c, name: 'Fundação', plannedStart: '2026-09-07', plannedEnd: '2026-09-11' });
  data.history = [];
  return { tables: planningDataToPayload(data) as unknown as Tables, data, a, b, c };
}
/** O mesmo comando pelas duas leituras (inteira pela RPC e recortada pelo plano), com ids iguais. */
async function bothWays(tables: Tables, command: Command, workIds = ['obra-1']) {
  const full = fakeClient(structuredClone(tables), 3);
  const scoped = fakeClient(structuredClone(tables), 3);
  const go = (db: ReturnType<typeof fakeClient>, scope: ReturnType<typeof commandScope>) =>
    new SupabasePlanningRepository(db.client).transaction(draft => applyCommand(draft, command, context()), scope);
  const fullId = await go(full, { workIds });
  const scopedId = await go(scoped, commandScope(command, workIds));
  return { full, scoped, fullId, scopedId };
}

test('médio prazo: salvar, linha de base e excluir leem só o plano', () => {
  const workIds = ['obra-1'];
  assert.deepEqual(commandScope({ type: 'freeze_plan_baseline', planId: 'p-1', name: 'Base' }, workIds), {
    workIds,
    plan: { planId: 'p-1' },
  });
  assert.deepEqual(commandScope({ type: 'delete_plan', planId: 'p-1' }, workIds), { workIds, plan: { planId: 'p-1' } });
  assert.deepEqual(commandScope({ type: 'delete_plan', planId: 7 as unknown as string }, workIds), { workIds, plan: { planId: '' } });
  // Criar e importar plano continuam com o planejamento inteiro.
  assert.deepEqual(commandScope({ type: 'create_plan', workId: 'obra-1', month: '2026-09' }, workIds), { workIds });
});

test('linha de base pelo recorte do plano: sem RPC nem curto prazo, e o mesmo payload da leitura inteira', async () => {
  const { tables, a } = planSeed();
  const command: Command = { type: 'freeze_plan_baseline', planId: a, name: 'Base 10/12' };
  const { full, scoped, fullId, scopedId } = await bothWays(tables, command);
  assert.equal(scopedId, fullId);
  assert.deepEqual(full.rpcs, ['planning_snapshot', 'commit_planning']);
  assert.deepEqual(scoped.rpcs, ['commit_planning'], 'sem planning_snapshot');
  assert.equal(scoped.reads[0].table, 'planning_meta', 'a versão vem antes das linhas');
  const tablesRead = [...new Set(scoped.reads.map(r => r.table))].sort();
  assert.deepEqual(tablesRead, ['medium_term_plans', 'plan_dependencies', 'plan_tasks', 'planning_meta', 'profiles', 'teams', 'works']);
  assert.deepEqual(readOf(scoped, 'plan_tasks'), [{ plan_id: [a] }]);
  assert.deepEqual(readOf(scoped, 'works'), [{ id: ['obra-1'] }]);
  assert.equal(readOf(scoped, 'weekly_commitments').length, 0, 'curto prazo nunca é lido');
  const [fullCommit] = full.commits;
  const [scopedCommit] = scoped.commits;
  assert.deepEqual(scopedCommit.payload, fullCommit.payload);
  assert.deepEqual(scopedCommit.deletes, fullCommit.deletes);
  assert.equal(scopedCommit.payload.medium_term_plans.length, 1);
  assert.equal(scopedCommit.payload.plan_tasks.length, 3);
  assert.equal(scopedCommit.payload.plan_dependencies.length, 1);
  onlyTables(scopedCommit.payload, ['medium_term_plans', 'plan_tasks', 'plan_dependencies', 'history_events']);
});

test('salvamento automático pelo recorte: grava só o plano, igual à leitura inteira', async () => {
  const { tables, a } = planSeed();
  // O que a tela tem é o que o banco devolve: a conferência de conflito é sobre essa leitura.
  const data = rowsToPlanningData({ ...tables, history_events: [] } as unknown as Rows);
  const plan = data.plans.find(p => p.id === a)!;
  const tasks = data.planTasks.filter(t => t.planId === a).map(t => (t.name === 'Pintura' ? { ...t, name: 'Pintura externa' } : t));
  const links = data.planDependencies.filter(l => tasks.some(t => t.id === l.successorId));
  const command: Command = {
    type: 'save_plan_revision',
    planId: a,
    expectedSnapshot: planSnapshot(plan, data.planTasks, data.planDependencies),
    reason: 'Salvamento automático',
    tasks: scheduleTasks(tasks, links, plan.calendar ?? DEFAULT_CALENDAR),
    links,
    calendar: plan.calendar ?? DEFAULT_CALENDAR,
  };
  const { full, scoped } = await bothWays(tables, command);
  const [fullCommit] = full.commits;
  const [scopedCommit] = scoped.commits;
  assert.deepEqual(scopedCommit.payload, fullCommit.payload);
  assert.deepEqual(scopedCommit.deletes, fullCommit.deletes);
  // O salvamento regrava as tarefas do plano (versão por tarefa), nunca as de outro plano.
  assert.deepEqual(scopedCommit.payload.plan_tasks.map(t => [t.plan_id, t.name]).sort(), [
    [a, 'Alvenaria'],
    [a, 'Pintura externa'],
    [a, 'Reboco'],
  ]);
  for (const ids of Object.values(scopedCommit.deletes)) assert.deepEqual(ids, []);
});

test('excluir cronograma pelo recorte: apaga as tarefas e os vínculos do plano, igual à leitura inteira', async () => {
  const { tables, a } = planSeed();
  const { full, scoped } = await bothWays(tables, { type: 'delete_plan', planId: a });
  const [fullCommit] = full.commits;
  const [scopedCommit] = scoped.commits;
  assert.deepEqual(scopedCommit.deletes, fullCommit.deletes);
  assert.deepEqual(scopedCommit.payload, fullCommit.payload);
  assert.equal(scopedCommit.deletes.plan_tasks.length, 3);
  assert.equal(scopedCommit.deletes.plan_dependencies.length, 1);
  assert.deepEqual(scopedCommit.deletes.medium_term_plans, [a]);
});

test('recorte do plano: plano de obra sem acesso ou inexistente é recusado como antes', async () => {
  const { tables, c } = planSeed();
  const db = fakeClient(structuredClone(tables), 3);
  await assert.rejects(
    new SupabasePlanningRepository(db.client).transaction(
      draft => applyCommand(draft, { type: 'freeze_plan_baseline', planId: c, name: 'Base' }, context()),
      commandScope({ type: 'freeze_plan_baseline', planId: c, name: 'Base' }, ['obra-1']),
    ),
    /Plano não encontrado/,
  );
  assert.deepEqual(readOf(db, 'plan_tasks'), [], 'tarefas da obra sem acesso não são lidas');
  assert.deepEqual(db.commits, []);
  const missing = fakeClient(structuredClone(tables), 3);
  await assert.rejects(
    new SupabasePlanningRepository(missing.client).transaction(
      draft => applyCommand(draft, { type: 'delete_plan', planId: 'nao-existe' }, context()),
      commandScope({ type: 'delete_plan', planId: 'nao-existe' }, ['obra-1']),
    ),
    /Plano não encontrado/,
  );
});

test('recorte do plano: plano grande lê os vínculos em lotes, sem repetir', async () => {
  const { data, a } = planSeed();
  // 320 tarefas encadeadas no plano A: três lotes de ids para cada ponta do vínculo.
  const ctx = context();
  let previous = data.planTasks.filter(t => t.planId === a).at(-1)!.id;
  for (let i = 0; i < 317; i++) {
    const id = applyCommand(
      data,
      { type: 'create_plan_task', planId: a, name: `T${i}`, plannedStart: '2026-09-07', plannedEnd: '2026-09-08' },
      { ...ctx, newId: () => `g-${i}-${Math.random()}` },
    );
    applyCommand(
      data,
      { type: 'link_plan_tasks', predecessorId: previous, successorId: id },
      { ...ctx, newId: () => `l-${i}-${Math.random()}` },
    );
    previous = id;
  }
  data.history = [];
  const big = planningDataToPayload(data) as unknown as Tables;
  const db = fakeClient(big, 3);
  let loaded: PlanningData | undefined;
  await new SupabasePlanningRepository(db.client).transaction(
    draft => {
      loaded = structuredClone(draft);
      return applyCommand(draft, { type: 'freeze_plan_baseline', planId: a, name: 'Base' }, context());
    },
    commandScope({ type: 'freeze_plan_baseline', planId: a, name: 'Base' }, ['obra-1']),
  );
  const linkReads = readOf(db, 'plan_dependencies');
  assert.equal(linkReads.length, 6, 'três lotes de 150 para cada ponta');
  assert.ok(linkReads.every(where => Object.values(where)[0].length <= 150));
  const expected = data.planDependencies.filter(l =>
    data.planTasks.some(t => t.planId === a && (t.id === l.successorId || t.id === l.predecessorId)),
  );
  assert.equal(loaded!.planDependencies.length, expected.length, 'cada vínculo uma vez só');
  assert.equal(db.commits[0].payload.plan_dependencies.length, expected.length);
});
