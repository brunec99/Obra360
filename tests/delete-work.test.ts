import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createMockData } from '../src/mocks/planning';
import { confirmsCode, workFootprint } from '../src/modules/configuracoes/delete-work-view';
import { removeWorkFiles } from '../src/infrastructure/repositories/supabase/work-files';

/** Exclusão de obra (0037) num PostgreSQL em memória com todas as migrações: duas obras com uma linha
 * em cada tabela, uma sai inteira e a outra fica como estava. Nenhum banco externo é acessado. */

type Value = string | number | boolean | null | string[] | Record<string, unknown>;
type Columns = Map<string, string>;

const ADMIN = '00000000-0000-4000-8000-000000000001';
const MANAGER = '00000000-0000-4000-8000-000000000002';
const STAMP = '2026-10-01T12:00:00Z';

async function database() {
  const db = new PGlite();
  await db.exec(
    'create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key); create schema storage; create table storage.buckets(id text primary key,name text,public boolean);',
  );
  for (const file of fs
    .readdirSync('supabase/migrations')
    .filter(name => name.endsWith('.sql'))
    .sort())
    await db.exec(fs.readFileSync(`supabase/migrations/${file}`, 'utf8'));
  return db;
}

/** As colunas obrigatórias sem padrão de cada tabela: o teste preenche essas por tipo, e cada linha
 * diz só o que importa (ids, chaves e os valores que as regras `check` exigem). */
async function requiredColumns(db: PGlite) {
  const { rows } = await db.query<{ table_name: string; column_name: string; data_type: string }>(
    "select table_name, column_name, data_type from information_schema.columns where table_schema='public' and is_nullable='NO' and column_default is null",
  );
  const byTable = new Map<string, Columns>();
  for (const row of rows) byTable.set(row.table_name, (byTable.get(row.table_name) ?? new Map()).set(row.column_name, row.data_type));
  return byTable;
}

const filler = (type: string): Value =>
  type === 'timestamp with time zone'
    ? STAMP
    : type === 'date'
      ? '2026-10-05'
      : ['integer', 'bigint', 'numeric', 'smallint'].includes(type)
        ? 1
        : type === 'boolean'
          ? false
          : type === 'jsonb'
            ? {}
            : type === 'ARRAY'
              ? ['x']
              : 'x';

/** Uma obra com uma linha em cada tabela que pende dela, todas com ids começando por `p`. */
async function seedWork(db: PGlite, required: Map<string, Columns>, p: string, code: string, frozen: boolean) {
  const insert = async (table: string, values: Record<string, Value>) => {
    const row: Record<string, Value> = {};
    for (const [column, type] of required.get(table) ?? []) row[column] = filler(type);
    Object.assign(row, values);
    const columns = Object.keys(row);
    const params = columns.map(column => {
      const value = row[column];
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? JSON.stringify(value) : value;
    });
    await db.query(`insert into ${table} (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')})`, params);
  };
  const w = `${p}-work`;
  await insert('works', { id: w, name: `Obra ${code}`, code, active: true });
  await insert('locations', { id: `${p}-loc`, work_id: w });
  await insert('production_sequences', { id: `${p}-seq`, work_id: w, calendar: 'business_days' });
  await insert('wagons', { id: `${p}-v1`, sequence_id: `${p}-seq` });
  await insert('wagons', { id: `${p}-v2`, sequence_id: `${p}-seq`, predecessor_id: `${p}-v1`, number: 2 });
  await insert('teams', { id: `${p}-team`, work_id: w });
  const activity = { wagon_id: `${p}-v1`, location_id: `${p}-loc`, status: 'in_progress', origin: 'manual', team_id: `${p}-team` };
  await insert('activities', { id: `${p}-a1`, ...activity });
  await insert('activities', { id: `${p}-a2`, ...activity });
  await insert('activity_dependencies', { id: `${p}-dep`, predecessor_id: `${p}-a1`, successor_id: `${p}-a2` });
  await insert('terminality_criteria', { id: `${p}-crit`, activity_id: `${p}-a1` });
  await insert('progress_entries', { id: `${p}-prog`, activity_id: `${p}-a1` });
  await insert('pending_items', { id: `${p}-pend`, wagon_id: `${p}-v1`, activity_id: `${p}-a1`, status: 'open' });
  await insert('restrictions', { id: `${p}-restr`, wagon_id: `${p}-v1`, activity_id: `${p}-a1`, status: 'open' });
  await insert('releases', { id: `${p}-rel`, wagon_id: `${p}-v2`, predecessor_id: `${p}-v1`, type: 'exceptional' });
  await insert('terminality_debts', { id: `${p}-debt`, pending_item_id: `${p}-pend`, release_id: `${p}-rel` });
  await insert('weekly_commitments', { id: `${p}-c1`, work_id: w, team_id: `${p}-team`, activity_id: `${p}-a1` });
  // Linha anterior à 0014, sem work_id: sai pela atividade da obra.
  await insert('weekly_commitments', { id: `${p}-c2`, work_id: null, activity_id: `${p}-a2` });
  await insert('baselines', { id: `${p}-base`, work_id: w });
  await insert('medium_term_plans', { id: `${p}-plan`, work_id: w, month: '2026-10' });
  await insert('plan_tasks', { id: `${p}-t1`, plan_id: `${p}-plan`, team_id: `${p}-team`, activity_id: `${p}-a1` });
  await insert('plan_tasks', { id: `${p}-t2`, plan_id: `${p}-plan` });
  await insert('plan_dependencies', { id: `${p}-pdep`, predecessor_id: `${p}-t1`, successor_id: `${p}-t2`, link_type: 'TI' });
  // Linha de base congelada: imutável, salvo na exclusão da própria obra.
  await insert('medium_term_plans', {
    id: `${p}-frozen`,
    work_id: w,
    month: '2026-10',
    baseline_of: `${p}-plan`,
    frozen_at: frozen ? STAMP : null,
  });
  await insert('plan_tasks', { id: `${p}-ft1`, plan_id: `${p}-frozen` });
  await insert('plan_tasks', { id: `${p}-ft2`, plan_id: `${p}-frozen` });
  await insert('plan_dependencies', { id: `${p}-fdep`, predecessor_id: `${p}-ft1`, successor_id: `${p}-ft2`, link_type: 'TI' });
  await insert('long_term_plans', { work_id: w, synced_sequence_id: `${p}-seq` });
  await insert('work_settings', { work_id: w, week_one_start: '2026-01-05' });
  await insert('prevision_activities', { work_id: w, external_id: `${p}-ext` });
  await insert('ifc_models', { id: `${p}-model`, work_id: w });
  await insert('ifc_model_versions', { id: `${p}-ver`, model_id: `${p}-model` });
  await insert('ifc_elements', { id: `${p}-el`, version_id: `${p}-ver` });
  await insert('ifc_properties', { id: `${p}-prop`, version_id: `${p}-ver` });
  await insert('ifc_quantities', { id: `${p}-qty`, version_id: `${p}-ver`, kind: 'area' });
  await insert('ifc_fragments', { version_id: `${p}-ver`, storage_path: `${w}/${p}-model/frag` });
  await insert('ifc_federations', { id: `${p}-fed`, work_id: w, version_ids: [`${p}-ver`] });
  await insert('link_rules', { id: `${p}-rule`, work_id: w });
  await insert('terminality_floors', { id: `${p}-floor`, work_id: w });
  await insert('terminality_units', { id: `${p}-unit`, work_id: w, floor_id: `${p}-floor` });
  await insert('terminality_types', { id: `${p}-type`, work_id: w });
  await insert('terminality_people', { id: `${p}-person`, work_id: w });
  await insert('terminality_items', {
    id: `${p}-item`,
    work_id: w,
    floor_id: `${p}-floor`,
    unit_id: `${p}-unit`,
    type_id: `${p}-type`,
    atr_person_id: `${p}-person`,
    status: 'open',
  });
  await insert('terminality_photos', {
    id: `${p}-photo`,
    item_id: `${p}-item`,
    work_id: w,
    kind: 'issue',
    storage_path: `${w}/${p}-item/photo.jpg`,
    thumb_path: `${w}/${p}-item/photo-thumb.jpg`,
  });
  // Linha de Balanço, fluxos e medições (0038): saem pela cascata a partir de works. O fluxo é da
  // empresa e fica (por isso o id não leva o prefixo da obra).
  await insert('service_flows', { id: `fluxo-${p}` });
  await insert('lob_locals', { id: `${p}-lloc`, work_id: w });
  await insert('lob_services', { id: `${p}-lsvc`, work_id: w });
  await insert('lob_launches', { id: `${p}-launch`, work_id: w, flow_id: `fluxo-${p}` });
  const block = { work_id: w, service_id: `${p}-lsvc`, local_id: `${p}-lloc` };
  await insert('lob_activities', { id: `${p}-lact1`, ...block, launch_id: `${p}-launch` });
  await insert('lob_locals', { id: `${p}-lloc2`, work_id: w, name: 'y' });
  await insert('lob_activities', { id: `${p}-lact2`, ...block, local_id: `${p}-lloc2` });
  await insert('lob_dependencies', { id: `${p}-ldep`, work_id: w, predecessor_id: `${p}-lact1`, successor_id: `${p}-lact2` });
  await insert('lob_baselines', { id: `${p}-lbase`, work_id: w });
  // Cenário da Linha de Balanço (0080): sai junto pela chave estrangeira com `on delete cascade`.
  await insert('lob_scenarios', { id: `${p}-cenario`, work_id: w, name: 'Puxado', created_by: 'u1' });
  await insert('lob_measurements', { id: `${p}-meas`, work_id: w, status: 'closed', closed_at: STAMP });
  await insert('lob_measurement_items', {
    id: `${p}-mitem`,
    measurement_id: `${p}-meas`,
    work_id: w,
    activity_id: `${p}-lact1`,
    value: 50,
  });
  await insert('lob_photos', {
    id: `${p}-mphoto`,
    item_id: `${p}-mitem`,
    measurement_id: `${p}-meas`,
    work_id: w,
    activity_id: `${p}-lact1`,
    storage_path: `${w}/${p}-mitem/foto.jpg`,
    thumb_path: `${w}/${p}-mitem/foto-thumb.jpg`,
  });
  // 0044: itens de custo (um apropriado ao pacote, um solto) saem pela cascata de work_id.
  await insert('lob_cost_items', { id: `${p}-cost1`, work_id: w, service_id: `${p}-lsvc`, description: 'Concreto', amount: 1500.5 });
  await insert('lob_cost_items', { id: `${p}-cost2`, work_id: w, service_id: null, description: 'Administração', amount: 0 });
  // 0071: o pacote de compra é cadastro da empresa (fica; o id sem o prefixo não entra na pegada da obra) e a ligação
  // serviço × pacote sai pela cascata de work_id.
  await insert('purchase_packages', { id: `pacote-${p}`, name: `Pacote ${code}`, tag: 'mat', created_by: 'u1', updated_by: 'u1' });
  await insert('lob_service_packages', {
    id: `${p}-lsp`,
    work_id: w,
    service_id: `${p}-lsvc`,
    package_id: `pacote-${p}`,
    created_by: 'u1',
  });
  // 0056: o calendário de dias úteis da Linha de Balanço (uma linha por obra) sai pela cascata de work_id.
  await insert('lob_calendars', { work_id: w, weekdays: '{1,2,3,4,5,6}', holidays: '{2026-12-25}', updated_by: 'u1' });
  // 0040: a segurança do trabalho cai com a obra pelo `on delete cascade` de work_id (delete_work não as cita).
  await insert('safety_items', { id: `${p}-sst`, work_id: w, type_id: 'sst-tipo-01', consequence: 'Morte', probability: 'Possível' });
  // 0045: o efetivo do histograma sai pela cascata de work_id.
  // 0046: os lançamentos de produção também saem pela cascata.
  await insert('production_entries', {
    id: `${p}-prod`,
    work_id: w,
    worked_on: '2026-11-03',
    service: 'Reboco',
    contractor: 'GGP',
    professionals: 2,
  });
  // 0047: os equipamentos e as inspeções do checklist saem pela cascata; o modelo é da lista única e fica
  // (por isso o id dele não começa pelo prefixo da obra).
  await insert('checklist_models', {
    id: `ck-model-${p}`,
    name: `Betoneira diário ${p}`,
    equipment_type: 'Betoneira',
    frequency: 'daily',
    items: JSON.stringify([{ id: 'i1', text: 'Proteção das partes móveis' }]),
    created_by: 'u1',
  });
  await insert('checklist_equipment', { id: `${p}-ckeq`, work_id: w, name: 'Betoneira 01', equipment_type: 'Betoneira', created_by: 'u1' });
  await insert('checklist_runs', {
    id: `${p}-ckrun`,
    work_id: w,
    equipment_id: `${p}-ckeq`,
    model_id: `ck-model-${p}`,
    model_name: 'Betoneira diário',
    frequency: 'daily',
    done_on: '2026-11-03',
    answers: JSON.stringify([{ itemId: 'i1', text: 'Proteção das partes móveis', answer: 'c', note: '' }]),
    created_by: 'u1',
  });
  await insert('headcount_entries', {
    id: `${p}-hc`,
    work_id: w,
    worked_on: '2026-11-03',
    company: 'ATR',
    role: 'Engenheiro',
    quantity: 1,
  });
  // 0066: a lista de presença, as cópias, o grupo da obra e a lista vista no grupo saem pela cascata de work_id.
  await insert('presence_lists', { id: `${p}-presenca`, work_id: w, day: '2026-11-03', shift: 'manha', entries: '[]' });
  await insert('presence_copies', { id: `${p}-copia`, list_id: `${p}-presenca`, code: `${code}-0311-M`, message: 'lista', entries: '[]' });
  await insert('presence_groups', { group_jid: `${p}-grupo@g.us`, work_id: w, label: `Grupo ${code}` });
  await insert('presence_group_posts', {
    id: `${p}-postagem`,
    message_id: `${p}-msg`,
    group_jid: `${p}-grupo@g.us`,
    work_id: w,
    posted_at: STAMP,
    body: 'Lista de presença',
    list_id: `${p}-presenca`,
  });
  // 0059: o Diário de Obra e as fotos dele saem pela cascata de work_id.
  await insert('daily_reports', { id: `${p}-diario`, work_id: w, report_date: '2026-11-03', created_by: 'u1', updated_by: 'u1' });
  await insert('daily_report_photos', {
    id: `${p}-diariofoto`,
    report_id: `${p}-diario`,
    work_id: w,
    storage_path: `${w}/${p}-diario/foto.jpg`,
    thumb_path: `${w}/${p}-diario/foto-thumb.jpg`,
    created_by: 'u1',
  });
  // 0077: as empresas sem ligação com o Sienge da obra (aviso do 3.4) saem pela cascata de work_id.
  await insert('sienge_unlinked_companies', {
    sienge_account: 'atr',
    work_id: w,
    company_key: `${p}-impermad`,
    company: 'IMPERMAD',
    first_seen: '2026-11-03',
    last_seen: '2026-11-03',
  });
  // 0061: as movimentações e os mínimos do estoque saem pela cascata de work_id; o insumo e o código de
  // barras são do cadastro da empresa e ficam (por isso o id do insumo não começa pelo prefixo da obra).
  await insert('stock_items', { id: `insumo-${p}`, name: `Cimento ${p}`, name_key: `cimento ${p}`, unit: 'saco', created_by: 'u1' });
  await insert('stock_item_codes', { code: `789${p}`, item_id: `insumo-${p}`, created_by: 'u1' });
  await insert('stock_minimums', { work_id: w, item_id: `insumo-${p}`, min_quantity: 10, updated_by: 'u1' });
  await insert('stock_movements', {
    id: `${p}-mov`,
    work_id: w,
    item_id: `insumo-${p}`,
    kind: 'in',
    quantity: 50,
    unit_price: 32.5,
    batch_id: `${p}-lote`,
    created_by: 'u1',
  });
  // 0063: o registro do envio de uma saída bipada ao Sienge também sai pela cascata de work_id.
  await insert('stock_exits', {
    batch_id: `${p}-lote-saida`,
    work_id: w,
    cost_center_id: 32,
    movement_type_id: 2,
    document_id: 'REQ',
    movement_date: '2026-11-30',
    status: 'sent',
    payload: {},
    lines: [],
    created_by: 'u1',
  });
  // 0069: o registro de cada tentativa de entrada de nota também sai pela cascata de work_id.
  await insert('stock_entries', {
    id: `${p}-entrada-nota`,
    work_id: w,
    cost_center_id: 32,
    nfe_key: `41261202821150000191550010002340891${p === 'del' ? '00000001' : '00000002'}`.padEnd(44, '0').slice(0, 44),
    nfe_number: 234089,
    nfe_series: 1,
    status: 'launched',
    created_by: 'u1',
  });
  // 0074: a ligação das empresas da obra ao Hub também sai pela cascata de work_id.
  await insert('work_contractors', { work_id: w, company_key: 'alfa', company: 'Alfa', hub_id: `${p}-hub`, hub_name: 'ALFA LTDA' });
  // 0078: o de-para, o "não se aplica", o lead time da obra, as exceções e as contratações do cronograma de suprimentos
  // saem pela cascata de work_id; as atividades padrão e os insumos são do cadastro da empresa e ficam.
  await insert('lob_service_standards', {
    work_id: w,
    service_key: 'alvenaria',
    service_name: 'Alvenaria',
    standard_activity_id: 'ap-alvenaria',
    updated_by: 'u1',
  });
  await insert('standard_activity_exclusions', { work_id: w, standard_activity_id: 'ap-grua', created_by: 'u1' });
  await insert('supply_item_overrides', { item_id: 'in-esq', work_id: w, supplier_days: 107, updated_by: 'u1' });
  await insert('work_activity_item_exceptions', {
    work_id: w,
    standard_activity_id: 'ap-alvenaria',
    item_id: 'in-aco',
    mode: 'add',
    updated_by: 'u1',
  });
  await insert('supply_contracts', {
    id: `${p}-contr`,
    work_id: w,
    item_id: 'in-aco',
    step: 'cotacao',
    created_by: 'u1',
    updated_by: 'u1',
  });
  // 0081: as fotos do Controle de custos (aba 2.1) saem pela cascata de work_id; o id é uuid (padrão do banco).
  await insert('cost_snapshots', {
    work_id: w,
    taken_on: '2026-12-21',
    read_at: STAMP,
    source: 'semanal',
    reading: { budget: [], appropriations: [] },
    summary: { takenOn: '2026-12-21' },
  });
  await insert('safety_photos', {
    id: `${p}-sstphoto`,
    item_id: `${p}-sst`,
    work_id: w,
    kind: 'issue',
    storage_path: `${w}/${p}-sst/foto.jpg`,
    thumb_path: `${w}/${p}-sst/foto-thumb.jpg`,
  });
  // 0043: a lista de pendência também cai pelo `on delete cascade` de work_id.
  await insert('pending_cards', { id: `${p}-card`, work_id: w, title: 'Pendência', due_date: '2026-11-20', responsible_id: ADMIN });
  await insert('pending_checklists', { id: `${p}-cl`, card_id: `${p}-card`, work_id: w, title: 'Compra' });
  await insert('pending_checklist_items', { id: `${p}-cli`, checklist_id: `${p}-cl`, card_id: `${p}-card`, work_id: w, text: 'Cotar' });
  await insert('pending_messages', { id: `${p}-msg`, card_id: `${p}-card`, work_id: w, author_id: ADMIN, body: 'Olá' });
  await insert('agent_insights', { work_id: w });
  await insert('agent_usage', { work_id: w, actor_id: ADMIN, month: '2026-10', kind: 'leitura', cost_usd: 0.05 });
  await insert('history_events', { id: `${p}-h`, entity_id: `${p}-v1`, entity_type: 'wagon', action: 'release', author_id: ADMIN });
  return w;
}

async function setup() {
  const db = await database();
  const required = await requiredColumns(db);
  await db.query('insert into auth.users (id) values ($1), ($2)', [ADMIN, MANAGER]);
  const gone = await seedWork(db, required, 'del', 'DEL-01', true);
  const kept = await seedWork(db, required, 'keep', 'KEEP-01', true);
  await db.query("insert into profiles (id, name, role, work_ids) values ($1, 'Admin', 'admin', $3), ($2, 'Gestor', 'manager', $3)", [
    ADMIN,
    MANAGER,
    [gone, kept],
  ]);
  // 0082: os responsáveis pelo Diário de Obra. Pedem o perfil, por isso entram depois dele; saem pela cascata de
  // work_id e o perfil fica.
  for (const workId of [gone, kept])
    await db.query('insert into daily_report_responsibles (work_id, profile_id, created_by) values ($1, $2, $2)', [workId, ADMIN]);
  // 0051: o uso do sistema por obra. Pede perfil e sessão, por isso entra depois dos perfis; o `work_id` não tem chave
  // estrangeira de propósito e a linha fica depois da exclusão, como o custo da IA.
  for (const workId of [gone, kept]) {
    const session = (
      await db.query<{ id: string }>(
        'insert into access_sessions (profile_id, started_at, last_at, seconds) values ($1, $2, $2, 60) returning id',
        [ADMIN, STAMP],
      )
    ).rows[0].id;
    await db.query(
      "insert into access_usage (session_id, profile_id, day, work_id, screen, device, seconds, first_at, last_at) values ($1, $2, '2026-10-05', $3, 'curto-prazo', 'desktop', 60, $4, $4)",
      [session, ADMIN, workId, STAMP],
    );
  }
  const tables = (
    await db.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by table_name",
    )
  ).rows.map(r => r.table_name);
  const withId = (
    await db.query<{ table_name: string }>(
      "select table_name from information_schema.columns where table_schema='public' and column_name='id'",
    )
  ).rows.map(r => r.table_name);
  const withWork = (
    await db.query<{ table_name: string }>(
      "select table_name from information_schema.columns where table_schema='public' and column_name='work_id'",
    )
  ).rows.map(r => r.table_name);
  /** Linhas de uma obra, tabela a tabela: pelo prefixo do id e pela coluna work_id. */
  const footprint = async (prefix: string, workId: string) => {
    const counts: Record<string, number> = {};
    for (const table of tables) {
      const where = [
        withId.includes(table) ? `id::text like '${prefix}-%'` : null,
        withWork.includes(table) ? `work_id = '${workId}'` : null,
      ].filter(Boolean);
      if (!where.length) continue;
      counts[table] = (await db.query<{ n: number }>(`select count(*)::int n from ${table} where ${where.join(' or ')}`)).rows[0].n;
    }
    return counts;
  };
  const deleteWork = (workId: string, code: string, actor = ADMIN) =>
    db.query<{ result: { version: number; removed: Record<string, number> } }>('select delete_work($1, $2, $3) as result', [
      workId,
      code,
      actor,
    ]);
  const version = async () => (await db.query<{ version: number }>('select version::int version from planning_meta')).rows[0].version;
  return { db, gone, kept, withWork, footprint, deleteWork, version };
}

test('delete_work apaga a obra e tudo o que é dela, sem tocar a outra obra', async () => {
  const { db, gone, kept, withWork, footprint, deleteWork, version } = await setup();
  try {
    const before = await footprint('del', gone);
    const keptBefore = await footprint('keep', kept);
    // Toda tabela com work_id recebeu linha: tabela nova pendurada em works sem entrar na exclusão
    // faria este teste falhar (pela contagem abaixo ou pela chave estrangeira).
    for (const table of withWork) assert.ok(before[table] > 0, `a semente não cobre ${table}`);
    const versionBefore = await version();

    const { result } = (await deleteWork(gone, ' del-01 ')).rows[0];
    assert.equal(result.version, versionBefore + 1);
    assert.equal(await version(), versionBefore + 1, 'as telas abertas recarregam');
    assert.equal(result.removed.weekly_commitments, 2, 'inclusive a linha antiga sem work_id');
    assert.equal(result.removed.medium_term_plans, 2, 'inclusive a linha de base congelada');
    assert.equal(result.removed.wagons, 2);
    assert.equal(result.removed.profiles_access, 2);

    const after = await footprint('del', gone);
    for (const [table, count] of Object.entries(after)) {
      // Ficam de propósito: o histórico (append-only), o livro-razão do custo da IA (o teto do mês) e o uso do
      // sistema (0051, a aba "Acessos" mostra "Obra excluída").
      if (table === 'history_events' || table === 'agent_usage' || table === 'access_usage') continue;
      assert.equal(count, 0, `${table} ainda tem linha da obra excluída`);
    }
    assert.deepEqual([before.lob_cost_items, after.lob_cost_items], [2, 0], 'os itens de custo (0044) saem com a obra');
    assert.deepEqual([before.lob_calendars, after.lob_calendars], [1, 0], 'o calendário da Linha de Balanço (0056) sai com a obra');
    assert.deepEqual([before.stock_movements, after.stock_movements], [1, 0], 'as movimentações do estoque (0061) saem com a obra');
    assert.deepEqual([before.stock_minimums, after.stock_minimums], [1, 0], 'os mínimos do estoque (0061) saem com a obra');
    assert.deepEqual([before.stock_exits, after.stock_exits], [1, 0], 'os registros de envio da saída (0063) saem com a obra');
    assert.deepEqual([before.stock_entries, after.stock_entries], [1, 0], 'as entradas de nota (0069) saem com a obra');
    assert.deepEqual([before.work_contractors, after.work_contractors], [1, 0], 'as ligações ao Hub (0074) saem com a obra');
    assert.deepEqual(
      [before.supply_contracts, after.supply_contracts],
      [1, 0],
      'as contratações do cronograma de suprimentos (0078) saem com a obra',
    );
    assert.deepEqual([before.cost_snapshots, after.cost_snapshots], [1, 0], 'as fotos do controle de custos (0081) saem com a obra');
    assert.deepEqual(
      [before.daily_report_responsibles, after.daily_report_responsibles],
      [1, 0],
      'os responsáveis pelo Diário de Obra (0082) saem com a obra',
    );
    assert.equal(
      (await db.query<{ n: number }>("select count(*)::int n from supply_items where id = 'in-aco'")).rows[0].n,
      1,
      'o insumo do cronograma de suprimentos é do cadastro da empresa e fica',
    );
    const catalog = (
      await db.query<{ items: number; codes: number }>(
        "select (select count(*)::int from stock_items where id = 'insumo-del') items, (select count(*)::int from stock_item_codes where item_id = 'insumo-del') codes",
      )
    ).rows[0];
    assert.deepEqual(catalog, { items: 1, codes: 1 }, 'o insumo e o código de barras são do cadastro da empresa e ficam');
    assert.equal(after.agent_usage, 1, 'o custo da IA continua contando no mês');
    assert.equal(after.history_events, 1, 'o histórico da obra fica');
    assert.equal(after.access_usage, 1, 'o uso do sistema na obra fica (0051)');
    assert.deepEqual(await footprint('keep', kept), keptBefore, 'a outra obra fica como estava');

    const event = (
      await db.query<{ author_id: string; changes: { code: string; name: string; removed: Record<string, number> } }>(
        "select author_id, changes from history_events where action='delete_work' and entity_id=$1",
        [gone],
      )
    ).rows;
    assert.equal(event.length, 1);
    assert.equal(event[0].author_id, ADMIN);
    assert.equal(event[0].changes.code, 'DEL-01');
    assert.equal(event[0].changes.removed.terminality_photos, 1);

    const access = (await db.query<{ work_ids: string[] }>('select work_ids from profiles order by id')).rows;
    for (const row of access) assert.deepEqual(row.work_ids, [kept], 'ninguém fica com acesso à obra excluída');

    // A exceção da linha de base vale só para a obra excluída e só dentro da transação.
    await assert.rejects(db.query("delete from plan_tasks where id='keep-ft1'"), /imutável/);
    await assert.rejects(db.query("update medium_term_plans set name='Outro nome' where id='keep-frozen'"), /imutável/);
  } finally {
    await db.close();
  }
});

test('0044: excluir o pacote deixa o item de custo não apropriado; valor negativo e descrição vazia são recusados', async () => {
  const { db, gone, kept, footprint } = await setup();
  try {
    assert.equal((await footprint('del', gone)).lob_cost_items, 2);
    // Um pacote sem blocos, para poder ser excluído (blocos seguram o pacote pela chave da 0038).
    await db.query("insert into lob_services (id, work_id, name, color) values ('del-lsvc2', $1, 'Pintura', '#000000')", [gone]);
    await db.query("update lob_cost_items set service_id = 'del-lsvc2' where id = 'del-cost1'");
    await db.query("delete from lob_services where id = 'del-lsvc2'");
    const row = (
      await db.query<{ service_id: string | null; amount: string }>("select service_id, amount from lob_cost_items where id = 'del-cost1'")
    ).rows[0];
    assert.equal(row.service_id, null, 'o item fica, sem pacote');
    assert.equal(Number(row.amount), 1500.5);
    const add = (id: string, description: string, amount: number) =>
      db.query("insert into lob_cost_items (id, work_id, description, amount, created_by) values ($1, $2, $3, $4, 'x')", [
        id,
        kept,
        description,
        amount,
      ]);
    await assert.rejects(add('keep-neg', 'Item', -1), /check/);
    await assert.rejects(add('keep-blank', '   ', 1), /check/);
    await add('keep-cents', 'Item', 10.005);
    const cents = (await db.query<{ amount: string }>("select amount from lob_cost_items where id = 'keep-cents'")).rows[0];
    assert.equal(Number(cents.amount), 10.01, 'numeric(16,2) guarda centavos');
  } finally {
    await db.close();
  }
});

test('delete_work recusa código errado, obra inexistente, quem não é admin e chamada de fora do servidor', async () => {
  const { db, gone, footprint, deleteWork, version } = await setup();
  try {
    const before = await footprint('del', gone);
    const versionBefore = await version();
    await assert.rejects(deleteWork(gone, 'KEEP-01'), /work_code_mismatch/);
    await assert.rejects(deleteWork(gone, ''), /work_code_mismatch/);
    await assert.rejects(deleteWork('nenhuma', 'DEL-01'), /work_not_found/);
    await assert.rejects(deleteWork(gone, 'DEL-01', MANAGER), /not_admin/);
    await db.exec('set role authenticated');
    await assert.rejects(deleteWork(gone, 'DEL-01'), /permission denied/);
    await db.exec('reset role');
    assert.deepEqual(await footprint('del', gone), before, 'nada foi apagado');
    assert.equal(await version(), versionBefore);
    // A linha de base congelada continua imutável fora da exclusão da obra.
    await assert.rejects(db.query("delete from medium_term_plans where id='del-frozen'"), /imutável/);
  } finally {
    await db.close();
  }
});

test('o resumo conta só o que é da obra, e o código confirma sem caixa nem espaços', () => {
  const data = createMockData();
  const footprint = workFootprint(data, 'obra-1');
  const sequences = new Set(data.sequences.filter(s => s.workId === 'obra-1').map(s => s.id));
  assert.equal(footprint.wagons, data.wagons.filter(w => sequences.has(w.sequenceId)).length);
  assert.ok(footprint.wagons > 0);
  assert.equal(footprint.people, data.users.filter(u => u.workIds.includes('obra-1')).length);
  assert.deepEqual(workFootprint(data, 'nenhuma'), { commitments: 0, wagons: 0, plans: 0, teams: 0, ifcModels: 0, people: 0 });
  assert.ok(confirmsCode(' mzn ', 'MZN'));
  assert.ok(!confirmsCode('MZ', 'MZN'));
  assert.ok(!confirmsCode('   ', ''), 'nunca confirma vazio');
});

/** Storage de mentira: caminhos de arquivo por bucket; `list` devolve o nível pedido (pasta com `id`
 * nulo), paginado; `remove` apaga ou falha no bucket marcado. */
function fakeStorage(buckets: Record<string, string[]>, failing?: string) {
  const removed: string[] = [];
  const client = {
    storage: {
      from: (name: string) => ({
        list: async (prefix: string, { limit, offset }: { limit: number; offset: number }) => {
          const level = new Map<string, boolean>();
          for (const path of buckets[name] ?? []) {
            if (!path.startsWith(`${prefix}/`)) continue;
            const [head, ...rest] = path.slice(prefix.length + 1).split('/');
            level.set(head, rest.length > 0);
          }
          const entries = [...level].sort().map(([entry, folder]) => ({ name: entry, id: folder ? null : `id-${entry}` }));
          return { data: entries.slice(offset, offset + limit), error: null };
        },
        remove: async (paths: string[]) => {
          if (name === failing) return { data: null, error: { message: 'falhou' } };
          removed.push(...paths.map(path => `${name}:${path}`));
          return { data: [], error: null };
        },
      }),
    },
  };
  return { client: client as unknown as SupabaseClient, removed };
}

test('removeWorkFiles apaga a pasta da obra nos buckets, descendo nas pastas, e só ela', async () => {
  // 1205 fotos numa pasta só: o `list` devolve 1000 por vez, e a segunda página tem que vir.
  const photos = [...Array.from({ length: 1205 }, (_, i) => `obra-x/item-1/foto-${i}.jpg`), 'obra-x/item-2/foto.jpg'];
  const { client, removed } = fakeStorage({
    ifc: ['obra-x/modelo-1/a.ifc', 'obra-x/modelo-1/a.frag', 'obra-y/modelo-2/b.ifc'],
    terminalidade: [...photos, 'obra-y/item/foto.jpg'],
    medicoes: ['obra-x/lancamento-1/foto.jpg', 'obra-x/lancamento-1/foto-thumb.jpg', 'obra-y/lancamento-2/foto.jpg'],
  });
  const result = await removeWorkFiles(client, 'obra-x');
  assert.deepEqual(result, { removed: 4 + photos.length, failed: [] });
  assert.ok(removed.includes('medicoes:obra-x/lancamento-1/foto.jpg'), 'as fotos das medições saem também');
  assert.ok(
    removed.every(path => path.includes(':obra-x/')),
    'a outra obra fica',
  );
  assert.ok(removed.includes('ifc:obra-x/modelo-1/a.frag'));
  assert.equal(new Set(removed).size, removed.length);
});

test('removeWorkFiles segue no outro bucket quando um falha e diz qual ficou', async () => {
  const { client, removed } = fakeStorage({ ifc: ['obra-x/m/a.ifc'], terminalidade: ['obra-x/i/f.jpg'] }, 'ifc');
  assert.deepEqual(await removeWorkFiles(client, 'obra-x'), { removed: 1, failed: ['ifc'] });
  assert.deepEqual(removed, ['terminalidade:obra-x/i/f.jpg']);
});

test('0056: o calendário da Linha de Balanço é um por obra, com ao menos um dia da semana válido', async () => {
  const { db, kept } = await setup();
  try {
    const row = (
      await db.query<{ weekdays: number[]; holidays: string[] }>(
        'select weekdays, holidays::text[] holidays from lob_calendars where work_id = $1',
        [kept],
      )
    ).rows[0];
    assert.deepEqual(row.weekdays, [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(row.holidays, ['2026-12-25']);
    const insert = (workId: string, weekdays: string) =>
      db.query("insert into lob_calendars (work_id, weekdays, updated_by) values ($1, $2, 'u1')", [workId, weekdays]);
    await assert.rejects(insert(kept, '{1,2,3,4,5}'), /duplicate|unique/i, 'uma linha por obra');
    await db.query('delete from lob_calendars where work_id = $1', [kept]);
    await assert.rejects(insert(kept, '{}'), /check/i, 'sem dia da semana não vale');
    await assert.rejects(insert(kept, '{1,7}'), /check/i, 'dia da semana fora de 0 a 6 não vale');
    // Sem informar nada, vale o padrão do sistema: segunda a sexta, sem feriados.
    await db.query("insert into lob_calendars (work_id, updated_by) values ($1, 'u1')", [kept]);
    const standard = (
      await db.query<{ weekdays: number[]; holidays: string[] }>(
        'select weekdays, holidays::text[] holidays from lob_calendars where work_id = $1',
        [kept],
      )
    ).rows[0];
    assert.deepEqual(standard, { weekdays: [1, 2, 3, 4, 5], holidays: [] });
  } finally {
    await db.close();
  }
});
