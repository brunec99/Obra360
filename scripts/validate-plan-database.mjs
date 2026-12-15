// PGLITE_MODULE pode apontar para uma instalação temporária: nenhum banco externo é acessado.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.PGLITE_MODULE ?? '@electric-sql/pglite');
const db = new PGlite();
try {
  await db.exec(
    'create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key); create schema storage; create table storage.buckets(id text primary key,name text,public boolean);',
  );
  for (const file of fs
    .readdirSync('supabase/migrations')
    .filter(n => n.endsWith('.sql'))
    .sort())
    await db.exec(fs.readFileSync('supabase/migrations/' + file, 'utf8'));
  const sql = fs.readFileSync('supabase/migrations/0023_plan_revisions.sql', 'utf8');
  const payload = Object.fromEntries([...sql.matchAll(/jsonb_to_recordset\(p_payload->'([^']+)'/g)].map(m => [m[1], []]));
  const stamp = { created_at: '2026-09-22T12:00:00Z', updated_at: '2026-09-22T12:00:00Z' };
  payload.works = [{ id: 'w', ...stamp, name: 'Teste', code: 'T', description: '', active: true }];
  payload.medium_term_plans = [
    { id: 'p', ...stamp, work_id: 'w', month: '2026-09', name: 'Plano', created_by: 'tester', schedule_meta: { version: 1 } },
  ];
  payload.plan_tasks = [
    {
      id: 't',
      ...stamp,
      plan_id: 'p',
      name: 'Tarefa',
      planned_start: '2026-09-22',
      planned_end: '2026-09-23',
      progress: 0,
      order_index: 1,
      level: 0,
      schedule_meta: { version: 1, duration: { value: 2, unit: 'd' } },
    },
  ];
  payload.history_events = [
    {
      id: 'h',
      entity_id: 't',
      entity_type: 'planning',
      action: 'plan_task_revision',
      author_id: 'tester',
      occurred_at: stamp.created_at,
      changes: { reason: 'Teste' },
    },
  ];
  const commit = (version, p = payload, deletes = {}) =>
    db.query('select commit_planning($1,$2::jsonb,$3::jsonb)', [version, JSON.stringify(p), JSON.stringify(deletes)]);
  await commit(0);
  assert.equal((await db.query("select schedule_meta->>'version' version from plan_tasks where id='t'")).rows[0].version, '1');
  await assert.rejects(commit(0), /version_conflict/);
  const invalid = structuredClone(payload);
  invalid.plan_tasks[0].name = 'Não deve gravar';
  invalid.plan_tasks.push({ ...invalid.plan_tasks[0], id: 'bad', team_id: 'missing' });
  await assert.rejects(commit(1, invalid));
  assert.equal((await db.query("select name from plan_tasks where id='t'")).rows[0].name, 'Tarefa');
  payload.medium_term_plans.push({ ...payload.medium_term_plans[0], id: 'b', baseline_of: 'p', frozen_at: stamp.created_at });
  payload.plan_tasks.push({ ...payload.plan_tasks[0], id: 'bt', plan_id: 'b', schedule_meta: { version: 1, sourceTaskId: 't' } });
  await commit(1);
  await commit(2); // upserts idênticos das bases e do histórico continuam válidos.
  const modified = structuredClone(payload);
  modified.plan_tasks[1].progress = 99;
  await assert.rejects(commit(3, modified), /imutável/);
  await assert.rejects(db.query("delete from plan_tasks where id='bt'"), /imutável/);
  await assert.rejects(db.query("update history_events set changes='{}' where id='h'"), /imutável/);
  await assert.rejects(db.query("delete from history_events where id='h'"), /imutável/);
  await db.exec('set role authenticated');
  await assert.rejects(commit(3), /permission denied/);
  await db.exec('reset role');
  const liveOnly = structuredClone(payload);
  liveOnly.plan_tasks = liveOnly.plan_tasks.filter(t => t.id !== 't');
  await commit(3, liveOnly, { plan_tasks: ['t'] });
  assert.equal((await db.query("select count(*)::int n from plan_tasks where id='t'")).rows[0].n, 0);
  // 0027: a leitura numa ida só devolve o mesmo que as tabelas, recortada por obra, com a versão.
  const snap = (await db.query('select planning_snapshot($1::text[]) as s', [['w']])).rows[0].s;
  assert.equal(snap.version, 4);
  assert.equal(snap.works.length, 1);
  assert.equal(snap.medium_term_plans.length, 2);
  assert.ok(snap.plan_tasks.some(t => t.id === 'bt' && t.schedule_meta.sourceTaskId === 't'));
  assert.equal(snap.history_events, undefined, 'o histórico fica fora do snapshot');
  const other = (await db.query('select planning_snapshot($1::text[]) as s', [['outra']])).rows[0].s;
  assert.equal(other.works.length, 1, 'works vem inteiro');
  assert.equal(other.plan_tasks.length, 0, 'o recorte por obra vale');
  await db.exec('set role authenticated');
  await assert.rejects(db.query("select planning_snapshot('{}')"), /permission denied/);
  await db.exec('reset role');

  // Gravação parcial, como o adaptador faz desde 12/10/2026 (diffChangedRows): o payload leva só as
  // linhas novas ou alteradas e os eventos novos. Vale porque commit_planning faz upsert e só apaga o
  // que p_deletes lista — o que fica de fora do payload não é tocado, nem apagado.
  const week = (id, week_start, week_end) => ({
    id,
    ...stamp,
    work_id: 'w',
    name: 'Alvenaria ' + id,
    supplier: 'Empreiteira',
    activity_id: null,
    week_start,
    week_end,
    responsible_id: 'tester',
    team_id: 'eq',
    start_date: week_start,
    end_date: week_start,
    fulfilled: null,
    cause: null,
    justification: null,
    recorded_at: null,
    recorded_by: null,
  });
  const full = structuredClone(liveOnly);
  full.teams = [{ id: 'eq', ...stamp, work_id: 'w', company: 'Empreiteira', name: 'Alvenaria', weekly_capacity: 3 }];
  full.weekly_commitments = [
    week('c1', '2026-10-05', '2026-10-11'),
    week('c2', '2026-10-05', '2026-10-11'),
    week('c3', '2026-10-12', '2026-10-18'),
  ];
  await commit(4, full);
  const snapshot = async () => (await db.query('select planning_snapshot($1::text[]) as s', [['w']])).rows[0].s;
  const historyCount = async () => (await db.query('select count(*)::int n from history_events')).rows[0].n;
  const before = await snapshot();
  const eventsBefore = await historyCount();
  assert.equal(before.version, 5);
  assert.equal(before.weekly_commitments.length, 3);
  const tables = Object.keys(before).filter(key => key !== 'version');
  const sameExcept = (a, b, except) => {
    for (const table of tables) if (table !== except) assert.deepEqual(b[table], a[table], `${table} não devia mudar`);
  };
  // Só a linha apurada e o evento novo; todas as outras chaves vão vazias.
  const partial = Object.fromEntries(Object.keys(payload).map(key => [key, []]));
  partial.weekly_commitments = [
    {
      ...full.weekly_commitments[1],
      updated_at: '2026-10-09T18:00:00Z',
      fulfilled: true,
      recorded_at: '2026-10-09T18:00:00Z',
      recorded_by: 'tester',
      // Posição na planilha da semana (0036): gravada pela função e devolvida pelo snapshot.
      order_index: 2,
    },
  ];
  partial.history_events = [
    {
      id: 'h-c2',
      entity_id: 'c2',
      entity_type: 'planning',
      action: 'record_fulfillment',
      author_id: 'tester',
      occurred_at: '2026-10-09T18:00:00Z',
      changes: {},
    },
  ];
  await commit(5, partial);
  const after = await snapshot();
  assert.equal(after.version, 6);
  sameExcept(before, after, 'weekly_commitments');
  assert.deepEqual(
    after.weekly_commitments.filter(c => c.id !== 'c2'),
    before.weekly_commitments.filter(c => c.id !== 'c2'),
    'as linhas fora do payload ficam como estavam',
  );
  const c2 = after.weekly_commitments.find(c => c.id === 'c2');
  assert.deepEqual([c2.fulfilled, c2.recorded_by, c2.order_index], [true, 'tester', 2]);
  assert.equal(before.weekly_commitments.find(c => c.id === 'c1').order_index, null);
  assert.equal(await historyCount(), eventsBefore + 1);
  // Listas vazias ou chaves ausentes: só a versão sobe.
  await commit(6, Object.fromEntries(Object.keys(payload).map(key => [key, []])));
  await commit(7, {});
  const idle = await snapshot();
  assert.equal(idle.version, 8);
  sameExcept(after, idle);
  assert.equal(await historyCount(), eventsBefore + 1);
  // Local da linha (0039): a função grava o id do local da Linha de Balanço, o snapshot devolve, e apagar o
  // local deixa a linha sem local em vez de recusar.
  await db.exec("insert into lob_locals (id, work_id, name, order_index) values ('loc1', 'w', 'Torre A', 1)");
  const withLocal = Object.fromEntries(Object.keys(payload).map(key => [key, []]));
  withLocal.weekly_commitments = [{ ...c2, updated_at: '2026-10-10T18:00:00Z', local_id: 'loc1' }];
  await commit(8, withLocal);
  const located = await snapshot();
  assert.equal(located.weekly_commitments.find(c => c.id === 'c2').local_id, 'loc1');
  assert.equal(located.weekly_commitments.find(c => c.id === 'c1').local_id, null);
  const missingLocal = Object.fromEntries(Object.keys(payload).map(key => [key, []]));
  missingLocal.weekly_commitments = [{ ...c2, updated_at: '2026-10-10T19:00:00Z', local_id: 'nao-existe' }];
  await assert.rejects(commit(9, missingLocal));
  await db.exec("delete from lob_locals where id = 'loc1'");
  assert.equal((await snapshot()).weekly_commitments.find(c => c.id === 'c2').local_id, null);
  // NC da FVS (0072): a função grava o id da NC, o snapshot devolve, e quem não manda o campo deixa a linha comum.
  const withNc = Object.fromEntries(Object.keys(payload).map(key => [key, []]));
  withNc.weekly_commitments = [{ ...c2, updated_at: '2026-10-10T20:00:00Z', fvs_nc_id: 'nc-fvs-1' }];
  await commit(9, withNc); // a 9 anterior foi recusada, então a versão segue 8 → 9.
  assert.equal((await snapshot()).weekly_commitments.find(c => c.id === 'c2').fvs_nc_id, 'nc-fvs-1');
  assert.equal((await snapshot()).weekly_commitments.find(c => c.id === 'c1').fvs_nc_id, null);
  // Empreiteiros ligados ao Hub (0074): uma ligação por empresa e por id do Hub na obra, e CNPJ só com 14 dígitos.
  await db.exec(
    "insert into work_contractors (work_id, company_key, company, hub_id, cnpj, hub_name) values ('w', 'alfa', 'Alfa', 'h1', '12345678000190', 'ALFA LTDA')",
  );
  await assert.rejects(db.exec("insert into work_contractors (work_id, company_key, company, hub_id) values ('w', 'beta', 'Beta', 'h1')"));
  await assert.rejects(db.exec("insert into work_contractors (work_id, company_key, company, hub_id) values ('w', 'alfa', 'Alfa', 'h2')"));
  await assert.rejects(
    db.exec("insert into work_contractors (work_id, company_key, company, hub_id, cnpj) values ('w', 'gama', 'Gama', 'h3', '123')"),
  );
  assert.equal((await db.query("select count(*)::int n from work_contractors where work_id = 'w'")).rows[0].n, 1);
  // Entrada de nota excluída (0075): `excluded` passa pela verificação da situação, situação inventada não, e a
  // excluída não segura a chave da NF-e (o índice único parcial da 0069 só olha `sending` e `launched`).
  const nfe = '4'.repeat(44);
  const entryRow = (id, status) =>
    db.query(
      'insert into stock_entries (id, work_id, cost_center_id, nfe_key, nfe_number, nfe_series, status, created_by) values ($1, $2, 32, $3, 71660, 1, $4, $5)',
      [id, 'w', nfe, status, 'u'],
    );
  await entryRow('entrada-excluida', 'excluded');
  await assert.rejects(entryRow('entrada-invalida', 'apagada'));
  await entryRow('entrada-nova-1', 'launched');
  await assert.rejects(entryRow('entrada-nova-2', 'sending'));
  await db.exec(
    "update stock_entries set stock_unmoved = '{995}', excluded_by_name = 'Fabiana', exclusion_reason = 'teste' where id = 'entrada-excluida'",
  );
  assert.deepEqual((await db.query("select stock_unmoved from stock_entries where id = 'entrada-excluida'")).rows[0].stock_unmoved, [995]);
  // Cronograma de suprimentos (0078): catálogo inicial (67 atividades, 25 insumos, grua 64 + 203 = 267 dias úteis),
  // de-para pela chave do serviço (fora do padrão = atividade nula), uma contratação por obra × insumo × frente,
  // etapa inventada recusada, e a obra excluída leva o que é dela.
  assert.equal((await db.query('select count(*)::int n from standard_activities')).rows[0].n, 67);
  assert.equal((await db.query('select count(*)::int n from supply_items')).rows[0].n, 25);
  assert.equal(
    (
      await db.query(
        "select eap_days + approval1_days + quote_days + approval2_days + contract_days + supplier_days n from supply_items where id = 'in-grua'",
      )
    ).rows[0].n,
    267,
  );
  assert.equal(
    (await db.query("select count(*)::int n from standard_activity_items where standard_activity_id = 'ap-estrutura-de-concreto'")).rows[0]
      .n,
    7,
  );
  await db.exec(
    "insert into works (id, created_at, updated_at, name, code, description, active) values ('ws', now(), now(), 'Suprimentos', 'SUP', '', true)",
  );
  await db.exec(
    "insert into lob_service_standards (work_id, service_key, service_name, standard_activity_id, updated_by) values ('ws', 'est - estrutura', 'EST - Estrutura', 'ap-estrutura-de-concreto', 'u'), ('ws', 'canteiro', 'Canteiro', null, 'u')",
  );
  await assert.rejects(
    db.exec(
      "insert into lob_service_standards (work_id, service_key, service_name, updated_by) values ('ws', 'canteiro', 'Canteiro', 'u')",
    ),
  );
  await db.exec(
    "insert into supply_contracts (id, work_id, item_id, front, step, created_by, updated_by) values ('sc1', 'ws', 'in-aco', 'Infraestrutura', 'cotacao', 'u', 'u')",
  );
  await db.exec(
    "insert into supply_contracts (id, work_id, item_id, front, created_by, updated_by) values ('sc2', 'ws', 'in-aco', 'Superestrutura', 'u', 'u')",
  );
  await assert.rejects(
    db.exec(
      "insert into supply_contracts (id, work_id, item_id, front, created_by, updated_by) values ('sc3', 'ws', 'in-aco', 'Infraestrutura', 'u', 'u')",
    ),
  );
  await assert.rejects(
    db.exec(
      "insert into supply_contracts (id, work_id, item_id, step, created_by, updated_by) values ('sc4', 'ws', 'in-grua', 'comprada', 'u', 'u')",
    ),
  );
  await db.exec("insert into supply_item_overrides (item_id, work_id, supplier_days, updated_by) values ('in-esq', 'ws', 107, 'u')");
  await db.exec(
    "insert into work_activity_item_exceptions (work_id, standard_activity_id, item_id, mode, updated_by) values ('ws', 'ap-alvenaria', 'in-aco', 'add', 'u')",
  );
  await db.exec("insert into standard_activity_exclusions (work_id, standard_activity_id, created_by) values ('ws', 'ap-grua', 'u')");
  await db.exec("delete from works where id = 'ws'");
  for (const table of [
    'lob_service_standards',
    'supply_contracts',
    'supply_item_overrides',
    'work_activity_item_exceptions',
    'standard_activity_exclusions',
  ])
    assert.equal((await db.query(`select count(*)::int n from ${table}`)).rows[0].n, 0, table);
  // Acessos (0051): sessão nova depois de 30 min sem uso, nunca mais que o relógio (duas abas), leitura numa ida só,
  // guarda de 13 meses e funções só para a chave de serviço.
  const person = '00000000-0000-4000-8000-000000000051';
  await db.query('insert into auth.users (id) values ($1)', [person]);
  await db.query("insert into profiles (id, name, role) values ($1, 'Pessoa', 'viewer')", [person]);
  const record = (at, seconds, screen = 'curto-prazo', work = 'w', field = false, device = 'desktop') =>
    db.query('select record_access($1, $2, $3, $4, $5, $6, $7::timestamptz)', [person, work, screen, field, device, seconds, at]);
  const sessionsOf = async () =>
    (await db.query('select seconds, started_at from access_sessions where profile_id = $1 order by started_at', [person])).rows;
  const usageSeconds = async screen =>
    (await db.query('select coalesce(sum(seconds), 0)::int n from access_usage where profile_id = $1 and screen = $2', [person, screen]))
      .rows[0].n;
  await record('2026-11-13T12:00:00Z', 60);
  await record('2026-11-13T12:01:00Z', 60);
  await record('2026-11-13T12:01:01Z', 60, 'dashboard'); // segunda aba: só o segundo que passou (+2 de folga)
  await record('2026-11-13T12:02:01Z', 0); // nada a somar, e não conta como registro
  await record('2026-11-13T12:02:30Z', 500); // teto de 300 s, depois o relógio desde 12:01:01 (89 + 2)
  assert.equal(await usageSeconds('curto-prazo'), 211);
  assert.equal(await usageSeconds('dashboard'), 3);
  assert.equal((await sessionsOf()).length, 1);
  await record('2026-11-13T12:40:00Z', 500, 'seguranca', null, true, 'mobile'); // 37 min depois: sessão nova, até 120 s
  const sessions = await sessionsOf();
  assert.deepEqual(
    sessions.map(s => s.seconds),
    [214, 120],
  );
  assert.equal(
    (await db.query("select count(*)::int n from access_usage where work_id is null and field and device = 'mobile'")).rows[0].n,
    1,
  );
  // 21:30 de Brasília ainda é dia 13 (00:30 UTC do dia 14).
  await record('2026-11-14T00:30:00Z', 30, 'obras', null);
  assert.equal((await db.query("select day::text from access_usage where screen = 'obras'")).rows[0].day, '2026-11-13');
  const report = (await db.query("select access_report('2026-11-13', '2026-11-13') r")).rows[0].r;
  assert.equal(report.usage.length, 4);
  assert.equal(report.sessions.length, 3);
  assert.equal(report.last.length, 1);
  assert.equal(report.last[0][3], 'obras');
  assert.equal(report.since, '2026-11-13');
  assert.equal((await db.query("select access_report('2026-10-01', '2026-10-02') r")).rows[0].r.usage.length, 0);
  await record('2027-12-20T12:00:00Z', 10); // 13 meses depois: o histórico antigo sai
  assert.equal((await sessionsOf()).length, 1);
  await db.exec('set role authenticated');
  await assert.rejects(record('2027-12-20T12:01:00Z', 10), /permission denied/);
  await assert.rejects(db.query("select access_report('2026-11-13', '2026-11-13')"), /permission denied/);
  await db.exec('reset role');
  // No Supabase a chave de serviço passa por cima da RLS; aqui o papel precisa ganhar isso.
  await db.exec('alter role service_role bypassrls; set role service_role');
  await record('2027-12-20T12:01:00Z', 10);
  assert.equal((await db.query("select access_report('2027-12-20', '2027-12-20') r")).rows[0].r.usage.length, 1);
  await db.exec('reset role');
  console.log(
    'PostgreSQL isolado: migrações, metadados, conflito de versão, rollback, base imutável, histórico append-only, exclusão autorizada, snapshot por obra (0027), gravação parcial (só o que mudou), ordem da planilha (0036), local da linha (0039), acessos (0051), empreiteiros ligados ao Hub (0074), entrada de nota excluída (0075), cronograma de suprimentos (0078) e RPCs sem acesso público: OK',
  );
} finally {
  await db.close();
}
