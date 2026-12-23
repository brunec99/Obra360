import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabasePlanningRepository } from '../src/infrastructure/repositories/supabase/planning-repository';
import { planningDataToPayload, type CommitPayload } from '../src/infrastructure/repositories/supabase/mappers';
import { applyCommand, type Command } from '../src/application/use-cases/commands';
import { baseScope, commandScope, planningReadScope, readsOnlyBase } from '../src/application/use-cases/command-scope';
import { getPlanning } from '../src/application/use-cases/get-planning';
import { scopePlanning, slimForModules } from '../src/application/use-cases/scope-planning';
import { MODULES } from '../src/application/module-access';
import { weightedProgress } from '../src/domain/rules';
import { createMockData, DEMO_DATE } from '../src/mocks/planning';
import type { SnapshotScope } from '../src/application/ports/planning-repository';

/** Recorte leve (22/12/2026): os comandos de acesso da grade de usuários e a carga de quem não tem módulo
 * pesado leem só obras, perfis e equipes. Aqui se confere que gravam e respondem o mesmo que a leitura
 * inteira. Nenhum banco externo é acessado. */

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;
interface Commit {
  expected: number;
  payload: CommitPayload;
  deletes: Record<string, string[]>;
}

/** Banco de mentira, como o de `planning-repository.test.ts`: tabelas em memória com os filtros `in`/`eq`,
 * a linha única de `planning_meta` e as duas RPCs. `planning_snapshot` devolve tudo, com todas as obras,
 * como a função de verdade faz com `works` e `profiles`. */
function fakeClient(tables: Tables, version: number) {
  const reads: string[] = [];
  const commits: Commit[] = [];
  const rpcs: string[] = [];
  const state = { version };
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
      reads.push(this.table);
      resolve({ data: this.one ? rows[0] : rows, error: null });
    }
  }
  const client = {
    from: (table: string) => new Query(table),
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcs.push(name);
      if (name === 'planning_snapshot') {
        const { history_events: _history, ...rest } = tables;
        const sorted = Object.fromEntries(
          Object.entries(rest).map(([table, rows]) => [table, [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)))]),
        );
        return { data: { version: state.version, ...sorted }, error: null };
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
  return { client: client as unknown as SupabaseClient, reads, commits, rpcs };
}

const stamp = { createdAt: '2026-09-01T12:00:00Z', updatedAt: '2026-09-01T12:00:00Z' };
/** O exemplo com uma admin que tem todas as obras (o que os gatilhos da migração 0058 garantem no banco),
 * um gestor sem obra e avisos já marcados numa pessoa, para o lote ter o que tirar. */
function seedData() {
  const data = createMockData();
  data.history = [];
  data.users.push({ id: 'admin-1', ...stamp, name: 'Admin', role: 'admin', workIds: data.works.map(w => w.id) });
  data.users.push({ id: 'gestor-9', ...stamp, name: 'Gestor sem obra', role: 'manager', workIds: [] });
  return data;
}
const seed = () => planningDataToPayload(seedData()) as unknown as Tables;
const ALL_WORKS = seedData().works.map(w => w.id);
const context = (actorId: string) => {
  let n = 0;
  return { actorId, today: DEMO_DATE, now: '2026-09-08T12:00:00Z', newId: () => `novo-${++n}` };
};
/** Um aviso por e-mail: desde as classes de usuário, é o único tipo de módulo que ainda se libera por pessoa. */
const NOTICE = MODULES.find(m => m.notice)!.section;

/** O mesmo comando pelas duas leituras: a inteira (RPC) e a do recorte que `commandScope` escolheu. */
async function bothWays(command: Command, actorId: string, workIds: string[]) {
  const go = async (scope: SnapshotScope) => {
    const db = fakeClient(seed(), 3);
    try {
      const committed = await new SupabasePlanningRepository(db.client).commit(
        draft => applyCommand(draft, command, context(actorId)),
        scope,
      );
      return { db, committed, error: undefined };
    } catch (cause) {
      return { db, committed: undefined, error: (cause as Error).message };
    }
  };
  return { full: await go({ workIds }), scoped: await go(commandScope(command, workIds)) };
}

const ACCESS_COMMANDS: Command[] = [
  { type: 'grant_access', userId: 'user-2', workId: 'obra-2' },
  { type: 'revoke_access', userId: 'user-1', workId: 'obra-2' },
  { type: 'set_role', userId: 'user-2', role: 'manager' },
  // Quem vira admin recebe todas as obras: a regra percorre as obras carregadas, que nos dois recortes são todas.
  { type: 'set_role', userId: 'gestor-9', role: 'admin' },
  { type: 'set_module_access', userId: 'user-2', section: NOTICE, enabled: true },
  { type: 'set_access_batch', userIds: ['user-2', 'user-3', 'gestor-9'], workIds: ['obra-1', 'obra-2'], enabled: true },
  { type: 'set_access_batch', userIds: ['user-1', 'user-3', 'admin-1'], workIds: ['obra-2'], enabled: false },
  { type: 'set_access_batch', userIds: ['user-2', 'user-3'], sections: [NOTICE], enabled: true },
];

test('commandScope: os comandos de acesso leem só obras, perfis e equipes', () => {
  const workIds = ['obra-1', 'obra-2'];
  assert.deepEqual(baseScope(workIds), { workIds, commitments: { ids: [] } });
  for (const command of ACCESS_COMMANDS) assert.deepEqual(commandScope(command, workIds), baseScope(workIds), command.type);
  // Cadastrar obra confere o código entre TODAS as obras, e quem cadastra pode ser gestor: fica com a leitura inteira.
  assert.deepEqual(commandScope({ type: 'create_work', name: 'Bioma', code: 'BIO' }, workIds), { workIds });
  assert.deepEqual(commandScope({ type: 'delete_team', teamId: 'equipe-1' }, workIds), { workIds });
});

for (const command of ACCESS_COMMANDS)
  test(`${command.type}: com o recorte leve grava o mesmo que com o planejamento inteiro (${JSON.stringify(command)})`, async () => {
    const { full, scoped } = await bothWays(command, 'admin-1', ALL_WORKS);
    assert.equal(full.error, undefined);
    assert.equal(scoped.error, undefined);
    assert.deepEqual(scoped.committed, full.committed, 'mesmo id e mesma versão gravada');
    assert.deepEqual(full.db.rpcs, ['planning_snapshot', 'commit_planning']);
    assert.deepEqual(scoped.db.rpcs, ['commit_planning'], 'sem ler o planejamento inteiro');
    assert.deepEqual([...new Set(scoped.db.reads)].sort(), ['planning_meta', 'profiles', 'teams', 'works']);
    assert.equal(scoped.db.commits.length, 1);
    assert.deepEqual(scoped.db.commits[0], full.db.commits[0], 'mesmo payload, mesmas exclusões, mesma versão esperada');
    // E gravou alguma coisa: o evento de histórico e, salvo lote sem efeito, os perfis que mudaram.
    assert.equal(scoped.db.commits[0].payload.history_events.length, 1);
    for (const [table, rows] of Object.entries(scoped.db.commits[0].payload))
      if (table !== 'profiles' && table !== 'history_events') assert.deepEqual(rows, [], `${table} devia ir vazia`);
  });

test('acessos: quem vira admin recebe todas as obras também pelo recorte leve', async () => {
  const { scoped } = await bothWays({ type: 'set_role', userId: 'gestor-9', role: 'admin' }, 'admin-1', ALL_WORKS);
  const profile = scoped.db.commits[0].payload.profiles.find(p => p.id === 'gestor-9')!;
  assert.equal(profile.role, 'admin');
  assert.deepEqual([...(profile.work_ids as string[])].sort(), [...ALL_WORKS].sort());
});

test('acessos: as recusas são as mesmas nas duas leituras, e nada é gravado', async () => {
  const cases: { command: Command; actorId: string; workIds: string[]; error: RegExp }[] = [
    // Quem não é admin para na primeira conferência, com as obras que tiver.
    {
      command: { type: 'grant_access', userId: 'user-2', workId: 'obra-2' },
      actorId: 'user-1',
      workIds: ['obra-1', 'obra-2'],
      error: /Somente administradores/,
    },
    {
      command: { type: 'set_role', userId: 'user-1', role: 'admin' },
      actorId: 'user-2',
      workIds: ['obra-1'],
      error: /Somente administradores/,
    },
    {
      command: { type: 'set_access_batch', userIds: ['user-1'], workIds: ['obra-1'], enabled: false },
      actorId: 'gestor-9',
      workIds: [],
      error: /Somente administradores/,
    },
    {
      command: { type: 'grant_access', userId: 'user-2', workId: 'nao-existe' },
      actorId: 'admin-1',
      workIds: ALL_WORKS,
      error: /Obra não encontrada/,
    },
    {
      command: { type: 'grant_access', userId: 'ninguem', workId: 'obra-1' },
      actorId: 'admin-1',
      workIds: ALL_WORKS,
      error: /Usuário não encontrado/,
    },
    {
      command: { type: 'revoke_access', userId: 'admin-1', workId: 'obra-1' },
      actorId: 'admin-1',
      workIds: ALL_WORKS,
      error: /Administradores veem todas as obras/,
    },
    {
      command: { type: 'set_role', userId: 'admin-1', role: 'manager' },
      actorId: 'admin-1',
      workIds: ALL_WORKS,
      error: /próprio acesso de administrador/,
    },
    {
      command: { type: 'set_module_access', userId: 'user-2', section: 'curto-prazo', enabled: true },
      actorId: 'admin-1',
      workIds: ALL_WORKS,
      error: /./,
    },
    {
      command: { type: 'set_access_batch', userIds: ['user-2'], workIds: ['nao-existe'], enabled: true },
      actorId: 'admin-1',
      workIds: ALL_WORKS,
      error: /Obra não encontrada/,
    },
  ];
  for (const { command, actorId, workIds, error } of cases) {
    const { full, scoped } = await bothWays(command, actorId, workIds);
    assert.match(full.error ?? '', error, JSON.stringify(command));
    assert.equal(scoped.error, full.error, JSON.stringify(command));
    assert.deepEqual(scoped.db.commits, []);
    assert.deepEqual(full.db.commits, []);
  }
});

test('readsOnlyBase: só quem não tem módulo que leia vagões, planos, IFC ou compromissos', () => {
  assert.equal(readsOnlyBase([]), true);
  // Módulos com dados próprios, fora do planejamento carregado, e os avisos por e-mail.
  assert.equal(readsOnlyBase(['diario', 'estoque', 'seguranca', 'checklist', 'histograma', NOTICE]), true);
  for (const section of ['curto-prazo', 'medio-prazo', 'longo-prazo', 'vagoes', 'dividas', 'importar', 'ifc', 'federacao'])
    assert.equal(readsOnlyBase([section]), false, section);
  assert.equal(readsOnlyBase(['diario', 'curto-prazo']), false);
  // A resposta vem do próprio `slimForModules`: para todo módulo do catálogo, "só a base" quer dizer que ele
  // esvazia todas as coleções fora obras, usuários e equipes num planejamento de verdade.
  const data = seedData();
  data.commitments = [
    {
      id: 'wc-1',
      ...stamp,
      workId: 'obra-1',
      name: 'Linha',
      supplier: '',
      weekStart: '2026-09-07',
      weekEnd: '2026-09-13',
      responsibleId: 'user-1',
    },
  ] as typeof data.commitments;
  let light = 0;
  for (const { section } of MODULES) {
    if (!readsOnlyBase([section])) continue;
    light++;
    const slim = slimForModules(data, [section]);
    for (const [key, rows] of Object.entries(slim))
      if (!['works', 'users', 'teams', 'history'].includes(key)) assert.deepEqual(rows, [], `${section}: ${key}`);
  }
  assert.ok(light > 0, 'há módulos que só leem a base');
});

test('planningReadScope: desenvolvedor e admin leem inteiro; sem módulo pesado, o recorte leve', () => {
  const workIds = ['obra-1'];
  assert.deepEqual(planningReadScope(workIds, { developer: true, modules: [] }), { workIds });
  assert.deepEqual(planningReadScope(workIds, { developer: false, modules: ['curto-prazo'] }), { workIds });
  assert.deepEqual(planningReadScope(workIds, { developer: false, modules: ['longo-prazo'] }), { workIds });
  assert.deepEqual(planningReadScope(workIds, { developer: false, modules: [] }), baseScope(workIds));
  assert.deepEqual(planningReadScope(workIds, { developer: false, modules: ['diario', 'estoque'] }), baseScope(workIds));
});

test('carga de quem não tem módulo pesado: o recorte leve responde o mesmo que a leitura inteira', async () => {
  // O que `/api/planning` faz: lê com o recorte, aplica o recorte de acesso e o recorte por módulo, e monta a resposta.
  const respond = async (actorId: string, workIds: string[], modules: string[], scope: SnapshotScope) => {
    const db = fakeClient(seed(), 3);
    const repository = new SupabasePlanningRepository(db.client);
    const planning = await getPlanning(
      {
        getSnapshot: async () => slimForModules(scopePlanning(await repository.getSnapshot(scope), actorId), modules),
        transaction: async () => undefined as never,
        commit: async () => undefined as never,
      },
      DEMO_DATE,
    );
    return { db, body: JSON.stringify({ ...planning, actorId }) };
  };
  const people: [string, string[]][] = [
    ['user-2', ['obra-1']], // planejador de uma obra: vê só quem divide obra com ele
    ['user-1', ['obra-1', 'obra-2']], // gestor: vê todos os usuários
    ['user-3', ['obra-1', 'obra-2']], // consulta
    ['gestor-9', []], // sem obra nenhuma
  ];
  for (const [actorId, workIds] of people)
    for (const modules of [[], ['diario', 'estoque', NOTICE]]) {
      const access = { developer: false, modules };
      assert.deepEqual(planningReadScope(workIds, access), baseScope(workIds));
      const full = await respond(actorId, workIds, modules, { workIds });
      const light = await respond(actorId, workIds, modules, planningReadScope(workIds, access));
      assert.equal(light.body, full.body, `${actorId} ${modules.join()}`);
      assert.deepEqual(full.db.rpcs, ['planning_snapshot']);
      assert.deepEqual(light.db.rpcs, [], 'sem ler o planejamento inteiro');
      const parsed = JSON.parse(light.body);
      assert.deepEqual(parsed.wagons, []);
      assert.equal(parsed.data.works.length, workIds.length);
    }
});

test('getPlanning: avanço e sucessor de cada vagão saem como na conta vagão a vagão', async () => {
  const data = seedData();
  // Dois vagões apontando para o mesmo predecessor: o sucessor é o primeiro na ordem do snapshot.
  const [first, second, third] = data.wagons;
  second.predecessorId = first.id;
  third.predecessorId = first.id;
  const planning = await getPlanning(
    { getSnapshot: async () => data, transaction: async () => undefined as never, commit: async () => undefined as never },
    DEMO_DATE,
  );
  assert.equal(planning.wagons.length, data.wagons.length);
  assert.ok(
    planning.wagons.some(w => w.successorId),
    'o exemplo tem vagões encadeados',
  );
  assert.ok(
    planning.wagons.some(w => w.progress > 0),
    'e avanço lançado',
  );
  for (const wagon of planning.wagons) {
    assert.equal(wagon.progress, weightedProgress(data.activities.filter(a => a.wagonId === wagon.id)), wagon.id);
    assert.equal(wagon.successorId, data.wagons.find(next => next.predecessorId === wagon.id)?.id, wagon.id);
  }
  assert.equal(planning.wagons.find(w => w.id === first.id)!.successorId, second.id);
});
