-- =====================================================================================
-- Obra360 — esquema completo do banco (bootstrap)
--
-- O QUE É: todas as migrações de supabase/migrations concatenadas em ordem, mais uma seção final
-- de ajustes do bootstrap. Monta do zero as 32 tabelas, as funções commit_planning e
-- planning_snapshot, os gatilhos de imutabilidade e o bucket privado 'ifc' do Storage.
--
-- GERADO AUTOMATICAMENTE — não edite à mão. Fonte: 76 migrações, de 0001_init.sql a 0076_outbound_emails.sql.
-- Para regenerar depois de criar uma migração nova:  npm run bootstrap:sql
--
-- COMO USAR: só num projeto Supabase VAZIO (recém-criado). Abra o SQL Editor do projeto, cole o
-- arquivo INTEIRO e clique em Run UMA vez. O editor roda o texto todo numa transação: se algum
-- comando falhar, nada fica gravado. Não rode de novo num banco que já tem o esquema — várias
-- migrações usam "create table" sem "if not exists" e falham com "already exists".
-- Depois, rode supabase/bootstrap/conferencia.sql para conferir o resultado.
--
-- Num banco que já existe, continue aplicando só as migrações novas, uma a uma.
-- =====================================================================================

-- ===== 0001_init.sql =====

-- Schema inicial: espelha src/domain/entities.ts. Ids são `text` (não `uuid`) porque
-- o domínio usa ids legíveis (ex.: "obra-1", "v1") além de crypto.randomUUID() em runtime.
-- Nenhum comando da aplicação apaga linhas (applyCommand só faz push/Object.assign),
-- então não há necessidade de ON DELETE CASCADE elaborado nem de soft delete.

create table works (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  name text not null,
  code text not null,
  description text not null default '',
  active boolean not null default true,
  prevision_project_id text
);

create table locations (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  work_id text not null references works(id),
  name text not null,
  code text not null default '',
  parent_id text references locations(id)
);

create table production_sequences (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  work_id text not null references works(id),
  name text not null,
  default_takt_days integer not null,
  calendar text not null check (calendar in ('calendar_days', 'business_days'))
);

create table wagons (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  sequence_id text not null references production_sequences(id),
  number integer not null,
  predecessor_id text references wagons(id),
  planned_start date not null,
  planned_end date not null,
  takt_days integer not null,
  actual_start date,
  responsible_ids text[] not null default '{}'
);

create table activities (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  wagon_id text not null references wagons(id),
  name text not null,
  location_id text not null references locations(id),
  responsible_id text not null,
  planned_start date not null,
  planned_end date not null,
  progress numeric not null,
  status text not null check (status in ('not_started', 'in_progress', 'completed')),
  weight numeric not null,
  mandatory boolean not null,
  origin text not null check (origin in ('manual', 'mock', 'prevision')),
  prevision_external_id text unique
);

create table terminality_criteria (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  activity_id text not null references activities(id),
  description text not null,
  mandatory boolean not null,
  fulfilled boolean not null,
  confirmed_at timestamptz,
  confirmed_by text
);

create table pending_items (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  wagon_id text not null references wagons(id),
  activity_id text references activities(id),
  description text not null,
  responsible_id text not null,
  due_date date not null,
  status text not null check (status in ('open', 'resolved')),
  blocks_terminality boolean not null,
  resolved_at timestamptz,
  resolution text
);

create table restrictions (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  wagon_id text not null references wagons(id),
  activity_id text references activities(id),
  description text not null,
  responsible_id text not null,
  due_date date not null,
  status text not null check (status in ('open', 'resolved')),
  blocks_execution boolean not null,
  blocks_terminality boolean not null,
  resolved_at timestamptz,
  resolution text
);

create table releases (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  wagon_id text not null references wagons(id),
  predecessor_id text references wagons(id),
  type text not null check (type in ('initial', 'normal', 'exceptional')),
  justification text,
  authorized_by text not null,
  regularization_responsible_id text,
  due_date date,
  released_at timestamptz not null,
  accepted_pending_ids text[] not null default '{}',
  acknowledged_debt_ids text[] not null default '{}'
);

create table terminality_debts (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  pending_item_id text not null references pending_items(id),
  release_id text not null references releases(id),
  responsible_id text not null,
  due_date date not null
);

-- History nunca é atualizado nem apagado; não estende RecordBase (sem created_at/updated_at).
create table history_events (
  id text primary key,
  entity_id text not null,
  entity_type text not null,
  action text not null,
  author_id text not null,
  occurred_at timestamptz not null,
  changes jsonb not null default '{}'
);

-- Identidade/autorização (não é escrita por commit_planning; ver client.ts do repositório).
-- Mapeada para PlanningData.users em toda leitura, pois applyCommand depende disso.
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text not null,
  role text not null check (role in ('viewer', 'planner', 'manager')),
  work_ids text[] not null default '{}'
);

-- Linha única de versão para concorrência otimista em commit_planning.
create table planning_meta (
  id smallint primary key default 1 check (id = 1),
  version bigint not null default 0
);
insert into planning_meta (id, version) values (1, 0);

-- RLS habilitado sem políticas: nega tudo para anon/authenticated. O acesso real
-- acontece só pelo servidor com a service role, que ignora RLS por padrão.
alter table works enable row level security;
alter table locations enable row level security;
alter table production_sequences enable row level security;
alter table wagons enable row level security;
alter table activities enable row level security;
alter table terminality_criteria enable row level security;
alter table pending_items enable row level security;
alter table restrictions enable row level security;
alter table releases enable row level security;
alter table terminality_debts enable row level security;
alter table history_events enable row level security;
alter table profiles enable row level security;
alter table planning_meta enable row level security;

-- Aplica atomicamente um snapshot completo de PlanningData (todas as tabelas exceto
-- profiles, que não é mutada por comandos) com controle de concorrência otimista.
-- p_payload usa chaves/colunas em snake_case já mapeadas pelo repositório TypeScript.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

revoke execute on function commit_planning(bigint, jsonb) from public;
grant execute on function commit_planning(bigint, jsonb) to service_role;

-- ===== 0002_commit_planning_profiles.sql =====

-- create_work mutates the acting user's profile (actor.workIds.push(work.id) in commands.ts),
-- but 0001's commit_planning excluded profiles from the write set, silently dropping that
-- change: a manager who creates a work loses access to it until someone fixes the row by hand.
-- Fix: treat profiles like every other table — upsert on every commit. No command creates a
-- new profile (those come from Supabase Auth + the seed script), so this only ever updates
-- rows that already exist via the auth.users FK.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0003_admin_role.sql =====

-- Adds the 'admin' role (grants/revokes other users' access to works — see the
-- grant_access/revoke_access commands). Separate from 'manager': admin does not
-- inherit planning permissions, it exists solely to manage who can see what.
alter table profiles drop constraint profiles_role_check;
alter table profiles add constraint profiles_role_check check (role in ('viewer', 'planner', 'manager', 'admin'));

-- ===== 0004_prevision_schedule.sql =====

-- Cache local do cronograma do Prevision, por obra. Guarda o que a API devolve
-- (inclusive as datas de linha de base, que o domínio de planejamento não usa),
-- para a tela de atividades não precisar consultar o Prevision a cada abertura.
-- A atualização é sempre explícita, disparada pelo usuário.
create table prevision_activities (
  work_id text not null references works(id) on delete cascade,
  external_id text not null,
  name text not null,
  location text not null,
  planned_start date not null,
  planned_end date not null,
  baseline_start date,
  baseline_end date,
  progress numeric not null default 0,
  synced_at timestamptz not null default now(),
  primary key (work_id, external_id)
);

create index prevision_activities_work_idx on prevision_activities (work_id, planned_start);

alter table prevision_activities enable row level security;

-- ===== 0005_commit_planning_delete.sql =====

-- Adds real deletion to commit_planning, used by regenerate_sequence to remove the
-- not-yet-released tail of a wagon sequence before recreating it from the refreshed
-- Prevision schedule. Every other command still only pushes/updates — this is the one
-- place the domain is allowed to remove rows, and only for wagons/activities/criteria/
-- pending items/restrictions (never releases, debts, history or profiles).
-- p_deletes shape: {"wagons": [...ids], "activities": [...], "terminality_criteria": [...],
-- "pending_items": [...], "restrictions": [...]} — any key may be omitted.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  -- Children before parents, so FKs never block the delete.
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0006_sequence_start_date.sql =====

-- Lets an admin pin where a sequence's first (still-unreleased) wagon should start, instead of
-- always defaulting to "today" on regeneration. Once a sequence has a released wagon, this field
-- stops mattering for it — the frozen boundary takes over as the anchor.
alter table production_sequences add column if not exists start_date date;

create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  -- Children before parents, so FKs never block the delete.
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0007_teams_progress_baselines.sql =====

-- Fundações da expansão de escopo (longo/médio/curto prazo):
--   teams            equipes executoras, capacidade em atividades simultâneas por semana
--   activities.team_id  a equipe que executa a atividade (uma por atividade nesta versão)
--   progress_entries histórico datado de percentual executado; activities.progress segue
--                    guardando só o valor corrente, e esta tabela preserva a série temporal
--   weekly_commitments  compromissos semanais do Last Planner, base do PPC e das causas
--                    de não cumprimento (o PPC conta compromissos, não média de percentuais)
--   baselines        cópia imutável das datas planejadas da obra num momento; reprogramar
--                    o planejamento atual nunca altera uma linha de base já salva
--   restrictions.board_status  coluna do quadro Kanban de restrições

create table teams (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  work_id text not null references works(id),
  name text not null,
  weekly_capacity integer not null
);

alter table activities add column if not exists team_id text references teams(id);

create table progress_entries (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  activity_id text not null references activities(id),
  recorded_date date not null,
  progress numeric not null,
  recorded_by text not null
);

create table weekly_commitments (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  activity_id text not null references activities(id),
  week_start date not null,
  week_end date not null,
  responsible_id text not null,
  target_progress numeric not null,
  fulfilled boolean,
  cause text,
  recorded_at timestamptz,
  recorded_by text,
  unique (activity_id, week_start)
);

create table baselines (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  work_id text not null references works(id),
  name text not null,
  created_by text not null,
  wagons jsonb not null default '[]',
  activities jsonb not null default '[]'
);

alter table restrictions add column if not exists board_status text not null default 'identificada'
  check (board_status in ('identificada', 'em_tratativa', 'resolvida'));
update restrictions set board_status = 'resolvida' where status = 'resolved';

alter table teams enable row level security;
alter table progress_entries enable row level security;
alter table weekly_commitments enable row level security;
alter table baselines enable row level security;

-- Mesma função de 0006 com três blocos novos (teams antes de activities por causa da FK,
-- progress_entries depois de activities, baselines depois de works) e as duas colunas novas.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  -- Children before parents, so FKs never block the delete.
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, name, weekly_capacity)
  select id, created_at, updated_at, work_id, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, target_progress, fulfilled, cause, recorded_at, recorded_by)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, target_progress, fulfilled, cause, recorded_at, recorded_by
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, target_progress numeric, fulfilled boolean, cause text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, target_progress = excluded.target_progress,
    fulfilled = excluded.fulfilled, cause = excluded.cause,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0008_ifc_repository.sql =====

-- Repositório IFC e vínculo por regras:
--   ifc_models          o modelo em si (obra + disciplina); é só o cabeçalho, sem arquivo
--   ifc_model_versions  histórico de uploads do modelo. Cada upload é uma versão nova e
--                       imutável: o app só acrescenta (append-only), nunca atualiza nem
--                       apaga, para que a versão usada num planejamento antigo continue
--                       recuperável. O arquivo .ifc não fica no banco — vive no Storage,
--                       e a linha guarda apenas storage_path/file_size/file_name.
--   link_rules          regras que ligam elementos IFC a serviços por critérios
--                       (pavimento/tipo). Os vínculos elemento-a-elemento NÃO são
--                       persistidos de propósito: são derivados das regras a cada leitura
--                       do modelo. Como o snapshot inteiro viaja em todo comando
--                       (commit_planning recebe o payload completo), guardar milhares de
--                       vínculos por modelo inflaria cada escrita sem ganho nenhum.
-- A coluna é order_index porque `order` é palavra reservada em SQL; o mapper traduz
-- LinkRule.order <-> link_rules.order_index.

create table ifc_models (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  work_id text not null references works(id),
  name text not null,
  discipline text not null
);

create table ifc_model_versions (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  model_id text not null references ifc_models(id),
  version integer not null,
  file_name text not null,
  file_size bigint not null,
  storage_path text not null unique,
  uploaded_by text not null,
  storeys text[] not null default '{}',
  element_count integer not null default 0,
  unique (model_id, version)
);

create table link_rules (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  work_id text not null references works(id),
  order_index integer not null,
  service_name text not null,
  criteria jsonb not null default '[]'
);

-- RLS habilitado sem políticas: nega tudo para anon/authenticated. O acesso real
-- acontece só pelo servidor com a service role, que ignora RLS por padrão.
alter table ifc_models enable row level security;
alter table ifc_model_versions enable row level security;
alter table link_rules enable row level security;

-- Bucket privado dos arquivos .ifc. Mesma lógica das tabelas: nenhuma política de
-- storage para anon/authenticated, porque o download acontece só por URL assinada
-- gerada no servidor com a service role.
insert into storage.buckets (id, name, public) values ('ifc', 'ifc', false)
on conflict (id) do nothing;

-- Mesma função de 0007 com três blocos novos (ifc_models antes de ifc_model_versions
-- por causa da FK, ambos depois de works; link_rules depois de works) e o delete de
-- link_rules, que agora o app sabe remover.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  -- Children before parents, so FKs never block the delete.
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, name, weekly_capacity)
  select id, created_at, updated_at, work_id, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, target_progress, fulfilled, cause, recorded_at, recorded_by)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, target_progress, fulfilled, cause, recorded_at, recorded_by
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, target_progress numeric, fulfilled boolean, cause text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, target_progress = excluded.target_progress,
    fulfilled = excluded.fulfilled, cause = excluded.cause,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0009_restriction_lead_time.sql =====

-- O lead time é o prazo de obtenção da pendência. Quando informado junto da atividade,
-- o limite de resolução deixa de ser digitado: sai do início previsto da atividade menos
-- esse lead time, porque o prazo precisa caber antes de a frente começar. A data continua
-- gravada em due_date (é ela que as regras de bloqueio leem); lead_time_days registra
-- como ela foi obtida, e permite recalcular o limite se a atividade for reprogramada.

alter table restrictions add column if not exists lead_time_days integer
  check (lead_time_days is null or lead_time_days >= 0);

-- Mesma função de 0008, com lead_time_days somado ao bloco de restrictions.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  -- Children before parents, so FKs never block the delete.
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, name, weekly_capacity)
  select id, created_at, updated_at, work_id, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, target_progress, fulfilled, cause, recorded_at, recorded_by)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, target_progress, fulfilled, cause, recorded_at, recorded_by
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, target_progress numeric, fulfilled boolean, cause text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, target_progress = excluded.target_progress,
    fulfilled = excluded.fulfilled, cause = excluded.cause,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0010_activity_network.sql =====

-- Rede de precedência e anotações por atividade, para o médio prazo substituir o MS Project:
--   activity_dependencies  dependência término-início entre duas atividades da mesma obra
--   activities.notes       anotação livre da linha
-- O produto reprograma manualmente, por decisão de escopo: a dependência serve para ler a
-- rede e apontar incoerência (sucessora começando antes do término da predecessora), nunca
-- para mover datas sozinha.

create table activity_dependencies (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  predecessor_id text not null references activities(id),
  successor_id text not null references activities(id),
  unique (predecessor_id, successor_id),
  check (predecessor_id <> successor_id)
);

alter table activities add column if not exists notes text;

alter table activity_dependencies enable row level security;

-- Mesma função de 0009, com o bloco de activity_dependencies, notes em activities e a
-- remoção das dependências antes das atividades.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, name, weekly_capacity)
  select id, created_at, updated_at, work_id, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, target_progress, fulfilled, cause, recorded_at, recorded_by)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, target_progress, fulfilled, cause, recorded_at, recorded_by
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, target_progress numeric, fulfilled boolean, cause text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, target_progress = excluded.target_progress,
    fulfilled = excluded.fulfilled, cause = excluded.cause,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0011_production_sheet.sql =====

-- O curto prazo passa a ser a planilha de produção que a equipe já preenche, e o compromisso
-- muda de forma: sai a meta de percentual (a planilha não tem) e entram empresa, equipe,
-- período dentro da semana, os dias marcados e a justificativa. A causa continua em texto,
-- validada no domínio contra a lista fechada de 17 causas (mantê-la aqui duplicaria a lista
-- e ela sairia de sincronia).
--
-- Os defaults existem só para a migração ser segura se a tabela não estiver vazia; a aplicação
-- sempre envia os valores reais.

alter table weekly_commitments drop column if exists target_progress;
alter table weekly_commitments add column if not exists company text not null default '';
alter table weekly_commitments add column if not exists crew text not null default '';
alter table weekly_commitments add column if not exists start_date date not null default current_date;
alter table weekly_commitments add column if not exists end_date date not null default current_date;
alter table weekly_commitments add column if not exists weekdays integer[] not null default '{}';
alter table weekly_commitments add column if not exists justification text;

-- Mesma função de 0010, com o bloco de weekly_commitments na forma nova.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, name, weekly_capacity)
  select id, created_at, updated_at, work_id, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, company, crew, start_date, end_date, weekdays, fulfilled, cause, justification, recorded_at, recorded_by)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, company, crew, start_date, end_date, weekdays, fulfilled, cause, justification, recorded_at, recorded_by
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, company text, crew text, start_date date, end_date date,
    weekdays integer[], fulfilled boolean, cause text, justification text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, company = excluded.company, crew = excluded.crew,
    start_date = excluded.start_date, end_date = excluded.end_date, weekdays = excluded.weekdays,
    fulfilled = excluded.fulfilled, cause = excluded.cause, justification = excluded.justification,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0012_team_registry.sql =====

-- A tabela de equipes passa a ser o cadastro único de quem executa: ganha a empresa, que era
-- coluna solta na planilha semanal, e o compromisso passa a apontar para a equipe em vez de
-- repetir empresa e equipe como texto. O cronograma do médio prazo já usava esse cadastro
-- como recurso, então as duas telas passam a falar da mesma coisa.
--
-- Também libera exclusão de equipe e de linha da planilha, a pedido do usuário: é como se
-- corrige um apontamento, já que um cumprimento registrado não é editável.

alter table teams add column if not exists company text not null default '';

alter table weekly_commitments drop column if exists company;
alter table weekly_commitments drop column if exists crew;
alter table weekly_commitments add column if not exists team_id text references teams(id);

-- Mesma função de 0011, com company em teams, team_id no compromisso e as duas exclusões novas.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- A planilha e o cadastro de equipes agora aceitam exclusão. O compromisso sai antes da
  -- equipe, e a equipe depois das atividades, por causa das chaves estrangeiras.
  delete from weekly_commitments where id in (select jsonb_array_elements_text(p_deletes->'weekly_commitments'));
  delete from teams where id in (select jsonb_array_elements_text(p_deletes->'teams'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, company, name, weekly_capacity)
  select id, created_at, updated_at, work_id, company, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, company text,
    name text, weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, company = excluded.company,
    name = excluded.name, weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, weekdays, fulfilled, cause, justification, recorded_at, recorded_by)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, weekdays, fulfilled, cause, justification, recorded_at, recorded_by
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, team_id text, start_date date, end_date date,
    weekdays integer[], fulfilled boolean, cause text, justification text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, team_id = excluded.team_id,
    start_date = excluded.start_date, end_date = excluded.end_date, weekdays = excluded.weekdays,
    fulfilled = excluded.fulfilled, cause = excluded.cause, justification = excluded.justification,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0013_monthly_plan.sql =====

-- O médio prazo passa a ter plano mensal próprio: a folha que o planejador preenche para o
-- mês, que nasce vazia. Um plano vivo por mês por obra.
--
-- A linha de base é o próprio plano congelado: `baseline_of` aponta para o plano de origem e
-- `frozen_at` marca o congelamento. Assim ela abre no mesmo cronograma e serve de comparação,
-- em vez de virar estrutura paralela — e plano congelado não aceita edição.
--
-- A linha do plano é escrita à mão; `activity_id` liga ao longo prazo quando faz sentido, sem
-- obrigar, e é o rastro entre o mês detalhado e o serviço macro.

create table medium_term_plans (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  work_id text not null references works(id),
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  name text not null,
  baseline_of text references medium_term_plans(id),
  frozen_at timestamptz,
  created_by text not null
);

create table plan_tasks (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  plan_id text not null references medium_term_plans(id),
  name text not null,
  planned_start date not null,
  planned_end date not null,
  team_id text references teams(id),
  activity_id text references activities(id),
  notes text,
  progress numeric not null default 0,
  order_index integer not null default 1
);

create table plan_dependencies (
  id text primary key,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  predecessor_id text not null references plan_tasks(id),
  successor_id text not null references plan_tasks(id),
  unique (predecessor_id, successor_id),
  check (predecessor_id <> successor_id)
);

alter table medium_term_plans enable row level security;
alter table plan_tasks enable row level security;
alter table plan_dependencies enable row level security;

-- Mesma função de 0012, com os três blocos novos e as três exclusões novas.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- A planilha e o cadastro de equipes agora aceitam exclusão. O compromisso sai antes da
  -- equipe, e a equipe depois das atividades, por causa das chaves estrangeiras.
  delete from plan_dependencies where id in (select jsonb_array_elements_text(p_deletes->'plan_dependencies'));
  delete from plan_tasks where id in (select jsonb_array_elements_text(p_deletes->'plan_tasks'));
  delete from medium_term_plans where id in (select jsonb_array_elements_text(p_deletes->'medium_term_plans'));
  delete from weekly_commitments where id in (select jsonb_array_elements_text(p_deletes->'weekly_commitments'));
  delete from teams where id in (select jsonb_array_elements_text(p_deletes->'teams'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, company, name, weekly_capacity)
  select id, created_at, updated_at, work_id, company, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, company text,
    name text, weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, company = excluded.company,
    name = excluded.name, weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into medium_term_plans (id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by)
  select id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by
  from jsonb_to_recordset(p_payload->'medium_term_plans') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, month text, name text,
    baseline_of text, frozen_at timestamptz, created_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, month = excluded.month,
    name = excluded.name, baseline_of = excluded.baseline_of, frozen_at = excluded.frozen_at,
    created_by = excluded.created_by;

  insert into plan_tasks (id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index)
  select id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index
  from jsonb_to_recordset(p_payload->'plan_tasks') as t(
    id text, created_at timestamptz, updated_at timestamptz, plan_id text, name text,
    planned_start date, planned_end date, team_id text, activity_id text, notes text,
    progress numeric, order_index integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, plan_id = excluded.plan_id, name = excluded.name,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    team_id = excluded.team_id, activity_id = excluded.activity_id, notes = excluded.notes,
    progress = excluded.progress, order_index = excluded.order_index;

  insert into plan_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'plan_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, weekdays, fulfilled, cause, justification, recorded_at, recorded_by)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, weekdays, fulfilled, cause, justification, recorded_at, recorded_by
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, team_id text, start_date date, end_date date,
    weekdays integer[], fulfilled boolean, cause text, justification text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, team_id = excluded.team_id,
    start_date = excluded.start_date, end_date = excluded.end_date, weekdays = excluded.weekdays,
    fulfilled = excluded.fulfilled, cause = excluded.cause, justification = excluded.justification,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0014_weekly_from_scratch.sql =====

-- A semana do curto prazo passa a ser montada do zero, como o plano do mês: a linha ganha
-- `work_id` e `name` escritos à mão, e `activity_id` deixa de ser obrigatório.
--
-- O motivo está na planilha real: a coluna Atividade mistura frentes de obra com tarefas que
-- não existem no cronograma ("Diário de obra", "GFIP", "Visita", "NF - ..."). Exigir vínculo
-- com atividade importada impedia registrar metade do que a equipe de fato planeja na semana.
--
-- O default em work_id existe só para a migração ser segura se a tabela não estiver vazia; a
-- aplicação sempre envia o valor real.

alter table weekly_commitments add column if not exists work_id text references works(id);
alter table weekly_commitments add column if not exists name text not null default '';
alter table weekly_commitments alter column activity_id drop not null;

-- Mesma função de 0013, com work_id e name no bloco do compromisso.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- A planilha e o cadastro de equipes agora aceitam exclusão. O compromisso sai antes da
  -- equipe, e a equipe depois das atividades, por causa das chaves estrangeiras.
  delete from plan_dependencies where id in (select jsonb_array_elements_text(p_deletes->'plan_dependencies'));
  delete from plan_tasks where id in (select jsonb_array_elements_text(p_deletes->'plan_tasks'));
  delete from medium_term_plans where id in (select jsonb_array_elements_text(p_deletes->'medium_term_plans'));
  delete from weekly_commitments where id in (select jsonb_array_elements_text(p_deletes->'weekly_commitments'));
  delete from teams where id in (select jsonb_array_elements_text(p_deletes->'teams'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, company, name, weekly_capacity)
  select id, created_at, updated_at, work_id, company, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, company text,
    name text, weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, company = excluded.company,
    name = excluded.name, weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into medium_term_plans (id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by)
  select id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by
  from jsonb_to_recordset(p_payload->'medium_term_plans') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, month text, name text,
    baseline_of text, frozen_at timestamptz, created_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, month = excluded.month,
    name = excluded.name, baseline_of = excluded.baseline_of, frozen_at = excluded.frozen_at,
    created_by = excluded.created_by;

  insert into plan_tasks (id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index)
  select id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index
  from jsonb_to_recordset(p_payload->'plan_tasks') as t(
    id text, created_at timestamptz, updated_at timestamptz, plan_id text, name text,
    planned_start date, planned_end date, team_id text, activity_id text, notes text,
    progress numeric, order_index integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, plan_id = excluded.plan_id, name = excluded.name,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    team_id = excluded.team_id, activity_id = excluded.activity_id, notes = excluded.notes,
    progress = excluded.progress, order_index = excluded.order_index;

  insert into plan_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'plan_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, weekdays, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, weekdays, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, team_id text, start_date date, end_date date, work_id text, name text,
    weekdays integer[], fulfilled boolean, cause text, justification text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, team_id = excluded.team_id,
    start_date = excluded.start_date, end_date = excluded.end_date, weekdays = excluded.weekdays,
    fulfilled = excluded.fulfilled, cause = excluded.cause, justification = excluded.justification,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by,
    work_id = excluded.work_id, name = excluded.name;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0015_ifc_as_data.sql =====

-- O IFC é uma base de dados serializada em texto: cada linha do arquivo é uma instância
-- tipada (#123 = IFCWALL('guid', #5, 'Nome', ...)), e as relações são entidades próprias
-- (IfcRelContainedInSpatialStructure, IfcRelDefinesByProperties, IfcRelAggregates). Estas
-- tabelas transcrevem a parte que o planejamento usa: elemento, propriedade e quantidade.
--
-- Elas ficam FORA do snapshot do planejamento de propósito. Um modelo real tem de 10 mil a
-- centenas de milhares de elementos, e commit_planning trafega o PlanningData inteiro a cada
-- comando — incluir isso ali faria cada gravação custar o tamanho do modelo. Por isso a
-- função commit_planning não é tocada nesta migração: a escrita vem de rota própria e a
-- leitura é paginada e agregada no banco.
--
-- A chave natural é (version_id, express_id): o express id só é único dentro de um arquivo,
-- e cada versão do modelo é um arquivo diferente. GlobalId é estável entre versões e é o que
-- permite comparar o mesmo elemento ao longo do tempo — por isso ele é indexado à parte.

create table ifc_elements (
  id text primary key,
  created_at timestamptz not null,
  version_id text not null references ifc_model_versions(id),
  express_id integer not null,
  global_id text,
  ifc_class text not null,
  name text,
  object_type text,
  storey text,
  -- Atributos crus da instância, para não perder o que a projeção não previu.
  attributes jsonb not null default '{}',
  unique (version_id, express_id)
);

create table ifc_properties (
  id text primary key,
  created_at timestamptz not null,
  version_id text not null references ifc_model_versions(id),
  express_id integer not null,
  pset text not null,
  name text not null,
  value_text text,
  value_number numeric,
  unit text
);

create table ifc_quantities (
  id text primary key,
  created_at timestamptz not null,
  version_id text not null references ifc_model_versions(id),
  express_id integer not null,
  qset text not null,
  name text not null,
  kind text not null check (kind in ('area', 'volume', 'length', 'count', 'weight', 'time')),
  value numeric not null,
  unit text
);

create index ifc_elements_version_class on ifc_elements (version_id, ifc_class);
create index ifc_elements_version_storey on ifc_elements (version_id, storey);
create index ifc_elements_global on ifc_elements (global_id);
create index ifc_properties_lookup on ifc_properties (version_id, name);
create index ifc_properties_element on ifc_properties (version_id, express_id);
create index ifc_quantities_lookup on ifc_quantities (version_id, name);
create index ifc_quantities_element on ifc_quantities (version_id, express_id);

alter table ifc_elements enable row level security;
alter table ifc_properties enable row level security;
alter table ifc_quantities enable row level security;

-- Marca na versão o que já foi transcrito, para a tela saber se precisa extrair e para a
-- reextração ser idempotente: apaga o que é daquela versão e grava de novo.
alter table ifc_model_versions add column if not exists extracted_at timestamptz;
alter table ifc_model_versions add column if not exists element_rows integer not null default 0;

-- ===== 0016_ifc_geometry.sql =====

-- Geometria do elemento como dado, para o 3D sair da tabela e não do arquivo.
--
-- Guarda-se a caixa envolvente em coordenadas do modelo: seis números por elemento, algo como
-- 10 MB para um modelo de 100 mil elementos. Isso basta para a leitura de planejamento — a
-- massa do prédio, pavimento a pavimento, colorida por serviço e por status — e funciona em
-- qualquer tamanho de arquivo, inclusive nos que não cabem no limite do Storage.
--
-- A malha completa (triângulos por elemento) ficou de fora de propósito: são de 50 a 500 MB
-- de geometria por modelo, que precisariam de streaming por partes para renderizar. Se um dia
-- for necessária, entra em tabela própria sem desfazer esta.

alter table ifc_elements add column if not exists min_x numeric;
alter table ifc_elements add column if not exists min_y numeric;
alter table ifc_elements add column if not exists min_z numeric;
alter table ifc_elements add column if not exists max_x numeric;
alter table ifc_elements add column if not exists max_y numeric;
alter table ifc_elements add column if not exists max_z numeric;

-- Marca na versão se a transcrição trouxe geometria: um IFC sem representação geométrica é
-- válido e continua útil como dado, então a ausência precisa ser distinguível de falha.
alter table ifc_model_versions add column if not exists has_geometry boolean not null default false;

-- ===== 0017_ifc_optional_file.sql =====

-- O arquivo IFC deixa de ser obrigatório: o que vale é a transcrição.
--
-- Desde a 0015 o modelo vive em tabela (elemento, propriedade, quantidade) e desde a 0016 a
-- geometria de leitura também. O .ifc original virou anexo conveniente — e é justamente ele que
-- não cabe: o limite por arquivo do Storage trava em 50 MB no plano gratuito, enquanto um modelo
-- de obra passa disso com folga. Prender a versão ao arquivo faria o limite do Storage decidir o
-- que a obra pode planejar.
--
-- A unicidade continua: no Postgres, valores nulos não conflitam num índice único, então várias
-- versões sem arquivo convivem e dois registros nunca apontam para o mesmo objeto do Storage.
alter table ifc_model_versions alter column storage_path drop not null;

-- ===== 0018_ifc_summary.sql =====

-- O quantitativo do modelo é somado no banco, não no navegador.
--
-- A tela lia os elementos e as quantidades da versão e contava no cliente. Funcionava no modelo
-- de teste e mentia no modelo de obra: a API REST corta a resposta em 1.000 linhas (max_rows do
-- projeto), então um modelo de 80 mil elementos era resumido por uma amostra de mil — com o
-- agravante de o número sair plausível, sem erro nenhum na tela.
--
-- Agrupar é trabalho de banco de dados. Uma chamada, um jsonb, contagem exata.

create or replace function ifc_version_summary(p_version_id text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'elementos', (select count(*) from ifc_elements where version_id = p_version_id),
    'comGeometria', (select count(*) from ifc_elements where version_id = p_version_id and min_x is not null),
    'porClasse', coalesce((select jsonb_agg(item) from (
        select jsonb_build_object('nome', ifc_class, 'total', count(*)) as item
        from ifc_elements where version_id = p_version_id group by ifc_class order by count(*) desc) t), '[]'::jsonb),
    'porPavimento', coalesce((select jsonb_agg(item) from (
        select jsonb_build_object('nome', coalesce(nullif(btrim(storey), ''), 'Sem informação'), 'total', count(*)) as item
        from ifc_elements where version_id = p_version_id
        group by coalesce(nullif(btrim(storey), ''), 'Sem informação') order by count(*) desc) t), '[]'::jsonb),
    -- A unidade vem do próprio IFC e pode faltar em parte das linhas; max() pega a que existe.
    'quantidades', coalesce((select jsonb_agg(item) from (
        select jsonb_build_object('nome', name, 'kind', kind, 'unidade', max(unit), 'total', sum(value), 'itens', count(*)) as item
        from ifc_quantities where version_id = p_version_id group by name, kind order by sum(value) desc) t), '[]'::jsonb)
  );
$$;

-- A função é chamada pelo servidor da aplicação, que usa a service role; nenhum acesso anônimo.
revoke all on function ifc_version_summary(text) from public;
revoke all on function ifc_version_summary(text) from anon;
revoke all on function ifc_version_summary(text) from authenticated;
grant execute on function ifc_version_summary(text) to service_role;

-- ===== 0019_ifc_fragments.sql =====

-- A geometria do modelo passa a ser guardada convertida, não reduzida a caixas.
--
-- A caixa envolvente resolvia o tamanho e perdia a forma: o prédio saía blocado. O formato
-- Fragments (@thatopen/fragments) guarda a malha de verdade em binário compacto — um IFC de
-- 217 MB medido virou 15 MB de Fragments. Isso cabe folgado no limite por arquivo do Storage,
-- que era o bloqueio original, e abre rápido no navegador sem reabrir o STEP.
--
-- O ponteiro fica em tabela própria, fora do snapshot do planejamento: o snapshot trafega
-- inteiro a cada comando, e a conversão é escrita por outro caminho (a ingestão), não pelo
-- comando. Guardar o caminho em ifc_model_versions obrigaria a reescrever commit_planning e
-- deixaria um commit concorrente sobrescrever o que a ingestão acabou de gravar.
--
-- O binário em si não vira coluna bytea: lê-se o objeto do Storage por URL assinada, como o
-- .ifc original, sem trazer megabytes por dentro do Postgres a cada consulta.

create table if not exists ifc_fragments (
  version_id text primary key references ifc_model_versions(id) on delete cascade,
  created_at timestamptz not null,
  storage_path text not null unique,
  byte_size bigint not null
);

-- Servidor apenas, como as outras tabelas transcritas: RLS ligada e nenhuma política.
alter table ifc_fragments enable row level security;

-- ===== 0020_outline_and_supplier.sql =====

-- Item e subitem no plano do mês, e um curto prazo que não depende de cadastro nenhum.
--
-- O plano do mês ganha nível de recuo: é assim que o MS Project representa item e subitem, e é o
-- que faltava para o plano ter estrutura em vez de uma lista plana. O pai não guarda datas
-- próprias — início, término e avanço de uma linha com filhos são os dos filhos, calculados na
-- leitura, porque guardar os dois seria manter duas verdades sobre a mesma data.
--
-- A planilha da semana passa a se sustentar sozinha. Antes, escrever uma linha exigia uma equipe
-- cadastrada, e a empresa vinha do cadastro dela: quem preenche a semana ficava dependente de um
-- cadastro feito em outra tela, para uma planilha que na obra é preenchida direto. Agora o
-- fornecedor é texto na própria linha e a equipe é opcional.
--
-- E os dias marcados saem: eles eram o que o usuário preenchia para as datas serem calculadas, e
-- agora é o contrário — as datas são digitadas e o calendário da semana se preenche a partir
-- delas. Uma coluna que ninguém mais escreve não fica no banco fingindo que ainda decide algo.

alter table plan_tasks add column if not exists level integer not null default 0;
alter table weekly_commitments add column if not exists supplier text not null default '';
alter table weekly_commitments alter column team_id drop not null;
alter table weekly_commitments drop column if exists weekdays;

-- Mesma função de 0014, com o nível na tarefa e o fornecedor no compromisso.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- A planilha e o cadastro de equipes agora aceitam exclusão. O compromisso sai antes da
  -- equipe, e a equipe depois das atividades, por causa das chaves estrangeiras.
  delete from plan_dependencies where id in (select jsonb_array_elements_text(p_deletes->'plan_dependencies'));
  delete from plan_tasks where id in (select jsonb_array_elements_text(p_deletes->'plan_tasks'));
  delete from medium_term_plans where id in (select jsonb_array_elements_text(p_deletes->'medium_term_plans'));
  delete from weekly_commitments where id in (select jsonb_array_elements_text(p_deletes->'weekly_commitments'));
  delete from teams where id in (select jsonb_array_elements_text(p_deletes->'teams'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, company, name, weekly_capacity)
  select id, created_at, updated_at, work_id, company, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, company text,
    name text, weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, company = excluded.company,
    name = excluded.name, weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into medium_term_plans (id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by)
  select id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by
  from jsonb_to_recordset(p_payload->'medium_term_plans') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, month text, name text,
    baseline_of text, frozen_at timestamptz, created_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, month = excluded.month,
    name = excluded.name, baseline_of = excluded.baseline_of, frozen_at = excluded.frozen_at,
    created_by = excluded.created_by;

  insert into plan_tasks (id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level)
  select id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level
  from jsonb_to_recordset(p_payload->'plan_tasks') as t(
    id text, created_at timestamptz, updated_at timestamptz, plan_id text, name text,
    planned_start date, planned_end date, team_id text, activity_id text, notes text,
    progress numeric, order_index integer, level integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, plan_id = excluded.plan_id, name = excluded.name,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    team_id = excluded.team_id, activity_id = excluded.activity_id, notes = excluded.notes,
    progress = excluded.progress, order_index = excluded.order_index, level = excluded.level;

  insert into plan_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'plan_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, team_id text, start_date date, end_date date, work_id text, name text,
    supplier text, fulfilled boolean, cause text, justification text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, team_id = excluded.team_id,
    start_date = excluded.start_date, end_date = excluded.end_date, supplier = excluded.supplier,
    fulfilled = excluded.fulfilled, cause = excluded.cause, justification = excluded.justification,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by,
    work_id = excluded.work_id, name = excluded.name;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0021_ifc_federations.sql =====

-- Composições imutáveis, fora do snapshot de planejamento. Cada salvamento cria uma cópia.
-- `if not exists` porque as migrações são rodadas à mão, uma a uma, no painel: rodar duas vezes
-- por engano já derrubou uma sessão de trabalho com "relation already exists".
-- A API valida as versões e sua obra; as versões IFC não são excluídas pelo aplicativo.
create table if not exists ifc_federations (
  id text primary key,
  work_id text not null references works(id),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  version_ids text[] not null check (cardinality(version_ids) between 1 and 200),
  created_at timestamptz not null default now(),
  created_by text not null
);
create index if not exists ifc_federations_work_created on ifc_federations (work_id, created_at desc, id);
-- Mesmo contrato das demais tabelas IFC: acesso via servidor autorizado por obra.
alter table ifc_federations enable row level security;

-- ===== 0022_plan_link_types.sql =====

-- Vínculos do plano do mês nos quatro tipos do Project, com defasagem.
--
-- Antes havia só um par predecessora/sucessora, e a coerência era conferida como se todo vínculo
-- fosse Término-Início. Isso descreve mal a obra: a alvenaria do 5º não espera a do 4º terminar
-- para começar — ela começa alguns dias depois de a outra começar (Início-Início com defasagem),
-- e é assim que a equipe sobe o prédio. Quem só tinha TI ou mentia a data ou não usava o vínculo.
--
-- `lag_business` separa o `2d` do `2dd`: dois dias úteis e dois dias corridos caem em datas
-- diferentes quando o intervalo atravessa um fim de semana, e o Project faz essa distinção.
--
-- Os valores padrão descrevem o que já estava gravado: todo vínculo existente é TI sem defasagem.

alter table plan_dependencies add column if not exists link_type text not null default 'TI'
  check (link_type in ('TI', 'II', 'TT', 'IT'));
alter table plan_dependencies add column if not exists lag_days integer not null default 0
  check (lag_days between -365 and 365);
alter table plan_dependencies add column if not exists lag_business boolean not null default true;

-- Mesma função de 0020, com tipo e defasagem no vínculo do plano.
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- A planilha e o cadastro de equipes agora aceitam exclusão. O compromisso sai antes da
  -- equipe, e a equipe depois das atividades, por causa das chaves estrangeiras.
  delete from plan_dependencies where id in (select jsonb_array_elements_text(p_deletes->'plan_dependencies'));
  delete from plan_tasks where id in (select jsonb_array_elements_text(p_deletes->'plan_tasks'));
  delete from medium_term_plans where id in (select jsonb_array_elements_text(p_deletes->'medium_term_plans'));
  delete from weekly_commitments where id in (select jsonb_array_elements_text(p_deletes->'weekly_commitments'));
  delete from teams where id in (select jsonb_array_elements_text(p_deletes->'teams'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, company, name, weekly_capacity)
  select id, created_at, updated_at, work_id, company, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, company text,
    name text, weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, company = excluded.company,
    name = excluded.name, weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into medium_term_plans (id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by)
  select id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by
  from jsonb_to_recordset(p_payload->'medium_term_plans') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, month text, name text,
    baseline_of text, frozen_at timestamptz, created_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, month = excluded.month,
    name = excluded.name, baseline_of = excluded.baseline_of, frozen_at = excluded.frozen_at,
    created_by = excluded.created_by;

  insert into plan_tasks (id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level)
  select id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level
  from jsonb_to_recordset(p_payload->'plan_tasks') as t(
    id text, created_at timestamptz, updated_at timestamptz, plan_id text, name text,
    planned_start date, planned_end date, team_id text, activity_id text, notes text,
    progress numeric, order_index integer, level integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, plan_id = excluded.plan_id, name = excluded.name,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    team_id = excluded.team_id, activity_id = excluded.activity_id, notes = excluded.notes,
    progress = excluded.progress, order_index = excluded.order_index, level = excluded.level;

  insert into plan_dependencies (id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business)
  select id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business
  from jsonb_to_recordset(p_payload->'plan_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text,
    link_type text, lag_days integer, lag_business boolean
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id, link_type = excluded.link_type,
    lag_days = excluded.lag_days, lag_business = excluded.lag_business;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, team_id text, start_date date, end_date date, work_id text, name text,
    supplier text, fulfilled boolean, cause text, justification text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, team_id = excluded.team_id,
    start_date = excluded.start_date, end_date = excluded.end_date, supplier = excluded.supplier,
    fulfilled = excluded.fulfilled, cause = excluded.cause, justification = excluded.justification,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by,
    work_id = excluded.work_id, name = excluded.name;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

-- ===== 0023_plan_revisions.sql =====

-- Aplicada no Supabase remoto em 23/09/2026. Mantém o contrato transacional de 0022.
-- Não é reexecutável: as funções guard_* e os gatilhos usam create sem "or replace"/"if not exists".
alter table medium_term_plans add column if not exists schedule_meta jsonb not null default '{}';
alter table plan_tasks add column if not exists schedule_meta jsonb not null default '{}';
create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_payload->'plan_tasks') j
    join medium_term_plans p on p.id=j->>'plan_id' and p.frozen_at is not null
    where not exists (select 1 from plan_tasks t where t.id=j->>'id')
  ) or exists (
    select 1 from jsonb_array_elements(p_payload->'plan_dependencies') j
    join plan_tasks t on t.id=j->>'successor_id'
    join medium_term_plans p on p.id=t.plan_id and p.frozen_at is not null
    where not exists (select 1 from plan_dependencies d where d.id=j->>'id')
  ) then raise exception 'Linha de base é imutável'; end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- A planilha e o cadastro de equipes agora aceitam exclusão. O compromisso sai antes da
  -- equipe, e a equipe depois das atividades, por causa das chaves estrangeiras.
  delete from plan_dependencies where id in (select jsonb_array_elements_text(p_deletes->'plan_dependencies'));
  delete from plan_tasks where id in (select jsonb_array_elements_text(p_deletes->'plan_tasks'));
  delete from medium_term_plans where id in (select jsonb_array_elements_text(p_deletes->'medium_term_plans'));
  delete from weekly_commitments where id in (select jsonb_array_elements_text(p_deletes->'weekly_commitments'));
  delete from teams where id in (select jsonb_array_elements_text(p_deletes->'teams'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, company, name, weekly_capacity)
  select id, created_at, updated_at, work_id, company, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, company text,
    name text, weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, company = excluded.company,
    name = excluded.name, weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into medium_term_plans (id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by, schedule_meta)
  select id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by, schedule_meta
  from jsonb_to_recordset(p_payload->'medium_term_plans') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, month text, name text,
    baseline_of text, frozen_at timestamptz, created_by text, schedule_meta jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, month = excluded.month,
    name = excluded.name, baseline_of = excluded.baseline_of, frozen_at = excluded.frozen_at,
    created_by = excluded.created_by, schedule_meta = excluded.schedule_meta;

  insert into plan_tasks (id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level, schedule_meta)
  select id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level, schedule_meta
  from jsonb_to_recordset(p_payload->'plan_tasks') as t(
    id text, created_at timestamptz, updated_at timestamptz, plan_id text, name text,
    planned_start date, planned_end date, team_id text, activity_id text, notes text,
    progress numeric, order_index integer, level integer, schedule_meta jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, plan_id = excluded.plan_id, name = excluded.name,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    team_id = excluded.team_id, activity_id = excluded.activity_id, notes = excluded.notes,
    progress = excluded.progress, order_index = excluded.order_index, level = excluded.level, schedule_meta = excluded.schedule_meta;

  insert into plan_dependencies (id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business)
  select id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business
  from jsonb_to_recordset(p_payload->'plan_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text,
    link_type text, lag_days integer, lag_business boolean
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id, link_type = excluded.link_type,
    lag_days = excluded.lag_days, lag_business = excluded.lag_business;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, team_id text, start_date date, end_date date, work_id text, name text,
    supplier text, fulfilled boolean, cause text, justification text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, team_id = excluded.team_id,
    start_date = excluded.start_date, end_date = excluded.end_date, supplier = excluded.supplier,
    fulfilled = excluded.fulfilled, cause = excluded.cause, justification = excluded.justification,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by,
    work_id = excluded.work_id, name = excluded.name;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids)
  select id, created_at, updated_at, name, role, work_ids
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

revoke all on function commit_planning(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function commit_planning(bigint,jsonb,jsonb) to service_role;
-- O fluxo comum nunca altera histórico existente; os upserts idênticos seguem válidos.
create function guard_planning_history() returns trigger language plpgsql as $$
begin
  if TG_OP='DELETE' or new is distinct from old then raise exception 'Histórico é imutável'; end if;
  return new;
end $$;
create trigger planning_history_immutable before update or delete on history_events for each row execute function guard_planning_history();
create function guard_plan_baseline() returns trigger language plpgsql as $$
declare frozen boolean;
begin
  if TG_TABLE_NAME='medium_term_plans' then frozen:=old.frozen_at is not null;
  elsif TG_TABLE_NAME='plan_tasks' then select frozen_at is not null into frozen from medium_term_plans where id=old.plan_id;
  else select p.frozen_at is not null into frozen from medium_term_plans p join plan_tasks t on t.plan_id=p.id where t.id=old.successor_id;
  end if;
  if frozen and (TG_OP='DELETE' or new is distinct from old) then raise exception 'Linha de base é imutável'; end if;
  if TG_OP='DELETE' then return old; end if;
  return new;
end $$;
create trigger plan_baseline_immutable before update or delete on medium_term_plans for each row execute function guard_plan_baseline();
create trigger task_baseline_immutable before update or delete on plan_tasks for each row execute function guard_plan_baseline();
create trigger link_baseline_immutable before update or delete on plan_dependencies for each row execute function guard_plan_baseline();

-- ===== 0024_long_term_plans.sql =====

-- Planejamento de longo prazo preenchido no sistema (fluxograma → Linha de Balanço).
-- Um documento por obra, fora do snapshot de planejamento: não passa por `commit_planning`, e por
-- isso subir o código antes desta migração só deixa o planejador sem salvar — as outras telas seguem.
-- `revision` é a trava otimista: a API grava só se a revisão enviada for a que está no banco.
-- `if not exists` porque as migrações são rodadas à mão, uma a uma, no painel.
create table if not exists long_term_plans (
  work_id text primary key references works(id),
  document jsonb not null check (jsonb_typeof(document) = 'object'),
  revision integer not null check (revision >= 1),
  updated_at timestamptz not null default now(),
  updated_by text not null
);
-- Mesmo contrato das tabelas IFC: acesso só pela API, autorizada por obra no servidor.
alter table long_term_plans enable row level security;

-- ===== 0025_work_settings.sql =====

-- Configurações por obra que não pertencem ao snapshot de planejamento. Começa com a semana 1 da
-- numeração do curto prazo. Fica fora do snapshot como ifc_federations: não reescreve
-- commit_planning, e a ausência da tabela só faz a planilha voltar à numeração automática.
-- `if not exists` porque as migrações são rodadas à mão no painel e podem ser repetidas por engano.
create table if not exists work_settings (
  work_id text primary key references works(id),
  week_one_start date check (week_one_start is null or extract(isodow from week_one_start) = 1),
  updated_at timestamptz not null default now(),
  updated_by text not null
);
-- Mesmo contrato das demais tabelas fora do snapshot: acesso só pelo servidor, autorizado por obra.
alter table work_settings enable row level security;

-- ===== 0026_long_term_wagons.sql =====

-- Plano de longo prazo responsável pelas atividades dos vagões (25/09/2026).
-- Separada da 0024 porque aquela já tinha sido aplicada no Supabase quando isto foi decidido.
-- Pode ser rodada de novo: `if not exists` e `drop constraint if exists`.
-- Guarda de qual revisão e para qual sequência os vagões foram gerados por último, para a tela
-- dizer quando o plano mudou depois.
alter table long_term_plans add column if not exists synced_revision integer;
alter table long_term_plans add column if not exists synced_sequence_id text references production_sequences(id) on delete set null;
alter table long_term_plans add column if not exists synced_at timestamptz;
alter table long_term_plans add column if not exists synced_by text;

-- Atividade gerada pelo plano tem origem própria. `commit_planning` já grava `origin` como texto,
-- então basta alargar a checagem — nenhuma função é reescrita. Sem este trecho, gerar vagões
-- falha na gravação (violação da checagem) e nada é alterado.
alter table activities drop constraint if exists activities_origin_check;
alter table activities add constraint activities_origin_check check (origin in ('manual', 'mock', 'prevision', 'long_term'));

-- ===== 0027_planning_snapshot.sql =====

-- Leitura do planejamento numa ida só ao banco, recortada pelas obras do usuário.
--
-- Antes, cada requisição lia as 23 tabelas inteiras, página a página, e filtrava em memória. Com
-- esta função a API pede só as obras a que a pessoa tem acesso e recebe um JSON único. `works` e
-- `profiles` vêm sempre inteiros: o cadastro de obra confere unicidade de código entre todas, e a
-- administração de acessos precisa de todos os perfis. `history_events` não entra: o histórico é
-- lido pela rota própria, por entidade.
--
-- Reexecutável (`create or replace`). Não reescreve `commit_planning`. Sem ela o sistema continua
-- funcionando pela leitura por tabela; com ela, cada tela carrega menos e mais rápido.
create or replace function planning_snapshot(p_work_ids text[])
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select jsonb_build_object(
    'version', (select version from planning_meta where id = 1),
    'works', (select coalesce(jsonb_agg(to_jsonb(w) order by w.id), '[]'::jsonb) from works w),
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]'::jsonb) from profiles p),
    'locations', (select coalesce(jsonb_agg(to_jsonb(l) order by l.id), '[]'::jsonb) from locations l where l.work_id = any(p_work_ids)),
    'production_sequences', (select coalesce(jsonb_agg(to_jsonb(s) order by s.id), '[]'::jsonb) from production_sequences s where s.work_id = any(p_work_ids)),
    'wagons', (select coalesce(jsonb_agg(to_jsonb(w) order by w.id), '[]'::jsonb)
      from wagons w join production_sequences s on s.id = w.sequence_id where s.work_id = any(p_work_ids)),
    'activities', (select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb)
      from activities a join wagons w on w.id = a.wagon_id join production_sequences s on s.id = w.sequence_id where s.work_id = any(p_work_ids)),
    'terminality_criteria', (select coalesce(jsonb_agg(to_jsonb(c) order by c.id), '[]'::jsonb)
      from terminality_criteria c join activities a on a.id = c.activity_id join wagons w on w.id = a.wagon_id join production_sequences s on s.id = w.sequence_id where s.work_id = any(p_work_ids)),
    'pending_items', (select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]'::jsonb)
      from pending_items p join wagons w on w.id = p.wagon_id join production_sequences s on s.id = w.sequence_id where s.work_id = any(p_work_ids)),
    'restrictions', (select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]'::jsonb)
      from restrictions r join wagons w on w.id = r.wagon_id join production_sequences s on s.id = w.sequence_id where s.work_id = any(p_work_ids)),
    'releases', (select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]'::jsonb)
      from releases r join wagons w on w.id = r.wagon_id join production_sequences s on s.id = w.sequence_id where s.work_id = any(p_work_ids)),
    'terminality_debts', (select coalesce(jsonb_agg(to_jsonb(d) order by d.id), '[]'::jsonb)
      from terminality_debts d join pending_items p on p.id = d.pending_item_id join wagons w on w.id = p.wagon_id join production_sequences s on s.id = w.sequence_id where s.work_id = any(p_work_ids)),
    'teams', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from teams t where t.work_id = any(p_work_ids)),
    'progress_entries', (select coalesce(jsonb_agg(to_jsonb(e) order by e.id), '[]'::jsonb)
      from progress_entries e join activities a on a.id = e.activity_id join wagons w on w.id = a.wagon_id join production_sequences s on s.id = w.sequence_id where s.work_id = any(p_work_ids)),
    'weekly_commitments', (select coalesce(jsonb_agg(to_jsonb(c) order by c.id), '[]'::jsonb) from weekly_commitments c where c.work_id = any(p_work_ids)),
    'baselines', (select coalesce(jsonb_agg(to_jsonb(b) order by b.id), '[]'::jsonb) from baselines b where b.work_id = any(p_work_ids)),
    'activity_dependencies', (select coalesce(jsonb_agg(to_jsonb(d) order by d.id), '[]'::jsonb)
      from activity_dependencies d join activities a on a.id = d.successor_id join wagons w on w.id = a.wagon_id join production_sequences s on s.id = w.sequence_id where s.work_id = any(p_work_ids)),
    'medium_term_plans', (select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]'::jsonb) from medium_term_plans p where p.work_id = any(p_work_ids)),
    'plan_tasks', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb)
      from plan_tasks t join medium_term_plans p on p.id = t.plan_id where p.work_id = any(p_work_ids)),
    'plan_dependencies', (select coalesce(jsonb_agg(to_jsonb(d) order by d.id), '[]'::jsonb)
      from plan_dependencies d join plan_tasks t on t.id = d.successor_id join medium_term_plans p on p.id = t.plan_id where p.work_id = any(p_work_ids)),
    'ifc_models', (select coalesce(jsonb_agg(to_jsonb(m) order by m.id), '[]'::jsonb) from ifc_models m where m.work_id = any(p_work_ids)),
    'ifc_model_versions', (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb)
      from ifc_model_versions v join ifc_models m on m.id = v.model_id where m.work_id = any(p_work_ids)),
    'link_rules', (select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]'::jsonb) from link_rules r where r.work_id = any(p_work_ids))
  );
$$;

revoke all on function planning_snapshot(text[]) from public, anon, authenticated;
grant execute on function planning_snapshot(text[]) to service_role;

-- ===== 0028_terminality.sql =====

-- Aba 5, Terminalidade (08/10/2026): lista de pendências por pavimento, apartamento e empreiteiro,
-- com fotos do problema e da correção, no formato da planilha "Lista de pendências" usada hoje.
-- Fica FORA do snapshot e do commit_planning, como long_term_plans e work_settings: as pendências e
-- as fotos crescem com a obra, e cada gravação do planejamento envia o snapshot inteiro. A ausência
-- destas tabelas derruba só a aba 5. Não reescreve commit_planning e pode ser rodada de novo.

-- Cadastro de locais da obra: pavimentos e, dentro deles, unidades (apartamentos ou áreas comuns).
create table if not exists terminality_floors (
  id text primary key,
  work_id text not null references works(id),
  name text not null check (length(trim(name)) > 0),
  order_index integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (work_id, name)
);
create table if not exists terminality_units (
  id text primary key,
  work_id text not null references works(id),
  floor_id text not null references terminality_floors(id),
  name text not null check (length(trim(name)) > 0),
  order_index integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (floor_id, name)
);

-- Listas da obra: os tipos de pendência (A/C, RI, PINTURA…) e os nomes do "Responsável ATR", que
-- podem ser de quem não usa o sistema. Desativar tira da lista sem apagar o histórico.
create table if not exists terminality_types (
  id text primary key,
  work_id text not null references works(id),
  name text not null check (length(trim(name)) > 0),
  order_index integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (work_id, name)
);
create table if not exists terminality_people (
  id text primary key,
  work_id text not null references works(id),
  name text not null check (length(trim(name)) > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (work_id, name)
);

-- A pendência. `contractor` é o nome da empresa do cadastro de equipes (teams.company), guardado como
-- texto porque empresa não é entidade própria. Resolver exige a data da correção (e, na aplicação,
-- ao menos uma foto da correção); a restrição abaixo mantém status e data coerentes.
create table if not exists terminality_items (
  id text primary key,
  work_id text not null references works(id),
  floor_id text not null references terminality_floors(id),
  unit_id text references terminality_units(id),
  description text not null check (length(trim(description)) > 0),
  type_id text references terminality_types(id),
  observed_on date not null,
  atr_person_id text references terminality_people(id),
  contractor text,
  status text not null default 'open' check (status in ('open', 'resolved')),
  corrected_on date,
  resolved_at timestamptz,
  resolved_by text,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'resolved') = (corrected_on is not null))
);
create index if not exists terminality_items_work_idx on terminality_items (work_id);

-- Fotos no bucket privado `terminalidade`: a imagem comprimida no navegador e uma miniatura, ambas
-- JPEG, em `<obra>/<pendência>/<foto>.jpg` e `<foto>-thumb.jpg`. `issue` = o problema; `correction` =
-- o serviço corrigido. Apagar a pendência apaga as linhas (os arquivos, a aplicação remove).
create table if not exists terminality_photos (
  id text primary key,
  item_id text not null references terminality_items(id) on delete cascade,
  work_id text not null references works(id),
  kind text not null check (kind in ('issue', 'correction')),
  storage_path text not null,
  thumb_path text not null,
  width integer,
  height integer,
  bytes integer,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists terminality_photos_item_idx on terminality_photos (item_id);

-- Mesmo contrato das demais tabelas: RLS ligada sem política (navegador não lê nada) e acesso só pelo
-- servidor. O grant é explícito porque no projeto takt-hub a exposição automática de tabelas novas
-- está desligada.
alter table terminality_floors enable row level security;
alter table terminality_units enable row level security;
alter table terminality_types enable row level security;
alter table terminality_people enable row level security;
alter table terminality_items enable row level security;
alter table terminality_photos enable row level security;
grant select, insert, update, delete on
  terminality_floors, terminality_units, terminality_types, terminality_people, terminality_items, terminality_photos
to service_role;

-- Bucket privado. O navegador comprime para JPEG de ~300 KB; o próprio Storage recusa o que passar de
-- 2 MB ou não for JPEG, porque a URL assinada de envio aceitaria qualquer arquivo. O bloco só age onde
-- as colunas de limite existem (o Supabase real), para a validação local em PGlite seguir rodando.
insert into storage.buckets (id, name, public) values ('terminalidade', 'terminalidade', false) on conflict (id) do nothing;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets set file_size_limit = 2097152, allowed_mime_types = array['image/jpeg'] where id = 'terminalidade'$q$;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ===== 0029_work_location.sql =====

-- Local da obra para a previsão do tempo nos PDFs do curto prazo (12/10/2026): cidade/endereço como a
-- pessoa escreveu e as coordenadas que a busca devolveu. Fica em work_settings, fora do snapshot, como
-- a semana 1. Pode ser rodada de novo; não reescreve commit_planning. Sem ela, os PDFs saem sem a faixa
-- do tempo e a tela de configurações avisa.
alter table work_settings
  add column if not exists place text,
  add column if not exists latitude double precision check (latitude is null or (latitude between -90 and 90)),
  add column if not exists longitude double precision check (longitude is null or (longitude between -180 and 180));

-- As colunas novas só aparecem na API depois que o PostgREST relê o esquema.
notify pgrst, 'reload schema';

-- ===== 0030_test_access.sql =====

-- Permissão de teste (14/10/2026): quem testa o curto prazo pode receber acesso ao médio prazo sem
-- virar admin nem entrar em DEVELOPER_EMAILS. É um booleano no perfil, ligado e desligado pelo admin
-- na tela de usuários (comando set_test_access). O snapshot lê profiles com to_jsonb, então a coluna
-- nova chega sozinha à leitura; a gravação passa por commit_planning, que é reescrita aqui por inteiro
-- (cópia da 0023 com a coluna a mais no upsert de profiles). Sem esta migração o botão não grava.
alter table profiles add column if not exists test_access boolean not null default false;

create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_payload->'plan_tasks') j
    join medium_term_plans p on p.id=j->>'plan_id' and p.frozen_at is not null
    where not exists (select 1 from plan_tasks t where t.id=j->>'id')
  ) or exists (
    select 1 from jsonb_array_elements(p_payload->'plan_dependencies') j
    join plan_tasks t on t.id=j->>'successor_id'
    join medium_term_plans p on p.id=t.plan_id and p.frozen_at is not null
    where not exists (select 1 from plan_dependencies d where d.id=j->>'id')
  ) then raise exception 'Linha de base é imutável'; end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- A planilha e o cadastro de equipes agora aceitam exclusão. O compromisso sai antes da
  -- equipe, e a equipe depois das atividades, por causa das chaves estrangeiras.
  delete from plan_dependencies where id in (select jsonb_array_elements_text(p_deletes->'plan_dependencies'));
  delete from plan_tasks where id in (select jsonb_array_elements_text(p_deletes->'plan_tasks'));
  delete from medium_term_plans where id in (select jsonb_array_elements_text(p_deletes->'medium_term_plans'));
  delete from weekly_commitments where id in (select jsonb_array_elements_text(p_deletes->'weekly_commitments'));
  delete from teams where id in (select jsonb_array_elements_text(p_deletes->'teams'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, company, name, weekly_capacity)
  select id, created_at, updated_at, work_id, company, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, company text,
    name text, weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, company = excluded.company,
    name = excluded.name, weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into medium_term_plans (id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by, schedule_meta)
  select id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by, schedule_meta
  from jsonb_to_recordset(p_payload->'medium_term_plans') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, month text, name text,
    baseline_of text, frozen_at timestamptz, created_by text, schedule_meta jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, month = excluded.month,
    name = excluded.name, baseline_of = excluded.baseline_of, frozen_at = excluded.frozen_at,
    created_by = excluded.created_by, schedule_meta = excluded.schedule_meta;

  insert into plan_tasks (id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level, schedule_meta)
  select id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level, schedule_meta
  from jsonb_to_recordset(p_payload->'plan_tasks') as t(
    id text, created_at timestamptz, updated_at timestamptz, plan_id text, name text,
    planned_start date, planned_end date, team_id text, activity_id text, notes text,
    progress numeric, order_index integer, level integer, schedule_meta jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, plan_id = excluded.plan_id, name = excluded.name,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    team_id = excluded.team_id, activity_id = excluded.activity_id, notes = excluded.notes,
    progress = excluded.progress, order_index = excluded.order_index, level = excluded.level, schedule_meta = excluded.schedule_meta;

  insert into plan_dependencies (id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business)
  select id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business
  from jsonb_to_recordset(p_payload->'plan_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text,
    link_type text, lag_days integer, lag_business boolean
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id, link_type = excluded.link_type,
    lag_days = excluded.lag_days, lag_business = excluded.lag_business;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, team_id text, start_date date, end_date date, work_id text, name text,
    supplier text, fulfilled boolean, cause text, justification text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, team_id = excluded.team_id,
    start_date = excluded.start_date, end_date = excluded.end_date, supplier = excluded.supplier,
    fulfilled = excluded.fulfilled, cause = excluded.cause, justification = excluded.justification,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by,
    work_id = excluded.work_id, name = excluded.name;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids, test_access)
  select id, created_at, updated_at, name, role, work_ids, coalesce(test_access, false)
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[], test_access boolean
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids,
    test_access = excluded.test_access;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

revoke all on function commit_planning(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function commit_planning(bigint,jsonb,jsonb) to service_role;

-- As colunas novas só aparecem na API depois que o PostgREST relê o esquema.
notify pgrst, 'reload schema';

-- ===== 0031_module_access.sql =====

-- Módulos liberados por usuário (14/10/2026): a permissão de teste da 0030 (um booleano que abria só o
-- médio prazo) vira uma lista de módulos em desenvolvimento liberados para a pessoa, escolhidos pelo
-- admin na tela de usuários (comando set_module_access). Quem tinha a permissão de teste fica com o
-- médio prazo. A coluna test_access deixa de ser usada e fica no banco, sem efeito. commit_planning é
-- reescrita por inteiro (cópia da 0030 com module_access no lugar de test_access no upsert de profiles).
alter table profiles add column if not exists module_access text[] not null default '{}';
update profiles set module_access = array['medio-prazo'] where test_access and not ('medio-prazo' = any(module_access));

create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_payload->'plan_tasks') j
    join medium_term_plans p on p.id=j->>'plan_id' and p.frozen_at is not null
    where not exists (select 1 from plan_tasks t where t.id=j->>'id')
  ) or exists (
    select 1 from jsonb_array_elements(p_payload->'plan_dependencies') j
    join plan_tasks t on t.id=j->>'successor_id'
    join medium_term_plans p on p.id=t.plan_id and p.frozen_at is not null
    where not exists (select 1 from plan_dependencies d where d.id=j->>'id')
  ) then raise exception 'Linha de base é imutável'; end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- A planilha e o cadastro de equipes agora aceitam exclusão. O compromisso sai antes da
  -- equipe, e a equipe depois das atividades, por causa das chaves estrangeiras.
  delete from plan_dependencies where id in (select jsonb_array_elements_text(p_deletes->'plan_dependencies'));
  delete from plan_tasks where id in (select jsonb_array_elements_text(p_deletes->'plan_tasks'));
  delete from medium_term_plans where id in (select jsonb_array_elements_text(p_deletes->'medium_term_plans'));
  delete from weekly_commitments where id in (select jsonb_array_elements_text(p_deletes->'weekly_commitments'));
  delete from teams where id in (select jsonb_array_elements_text(p_deletes->'teams'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, company, name, weekly_capacity)
  select id, created_at, updated_at, work_id, company, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, company text,
    name text, weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, company = excluded.company,
    name = excluded.name, weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into medium_term_plans (id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by, schedule_meta)
  select id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by, schedule_meta
  from jsonb_to_recordset(p_payload->'medium_term_plans') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, month text, name text,
    baseline_of text, frozen_at timestamptz, created_by text, schedule_meta jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, month = excluded.month,
    name = excluded.name, baseline_of = excluded.baseline_of, frozen_at = excluded.frozen_at,
    created_by = excluded.created_by, schedule_meta = excluded.schedule_meta;

  insert into plan_tasks (id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level, schedule_meta)
  select id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level, schedule_meta
  from jsonb_to_recordset(p_payload->'plan_tasks') as t(
    id text, created_at timestamptz, updated_at timestamptz, plan_id text, name text,
    planned_start date, planned_end date, team_id text, activity_id text, notes text,
    progress numeric, order_index integer, level integer, schedule_meta jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, plan_id = excluded.plan_id, name = excluded.name,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    team_id = excluded.team_id, activity_id = excluded.activity_id, notes = excluded.notes,
    progress = excluded.progress, order_index = excluded.order_index, level = excluded.level, schedule_meta = excluded.schedule_meta;

  insert into plan_dependencies (id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business)
  select id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business
  from jsonb_to_recordset(p_payload->'plan_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text,
    link_type text, lag_days integer, lag_business boolean
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id, link_type = excluded.link_type,
    lag_days = excluded.lag_days, lag_business = excluded.lag_business;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, team_id text, start_date date, end_date date, work_id text, name text,
    supplier text, fulfilled boolean, cause text, justification text,
    recorded_at timestamptz, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, team_id = excluded.team_id,
    start_date = excluded.start_date, end_date = excluded.end_date, supplier = excluded.supplier,
    fulfilled = excluded.fulfilled, cause = excluded.cause, justification = excluded.justification,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by,
    work_id = excluded.work_id, name = excluded.name;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids, module_access)
  select id, created_at, updated_at, name, role, work_ids, coalesce(module_access, '{}')
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[], module_access text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids,
    module_access = excluded.module_access;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

revoke all on function commit_planning(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function commit_planning(bigint,jsonb,jsonb) to service_role;

notify pgrst, 'reload schema';

-- ===== 0032_access_requests.sql =====

-- Pedidos de acesso (14/10/2026): quem tenta entrar sem cadastro no Obra 360 pode pedir acesso pela tela
-- de login, e o admin vê os pedidos em Configurações para cadastrar ou dispensar. Fica fora do snapshot e
-- do commit_planning (não reescreve a função): é lido e gravado só pelo servidor, com a chave de serviço.
-- `verified` diz se o e-mail veio confirmado pelo Google (a pessoa passou pelo login e só não tinha
-- perfil) ou se foi digitado (o Google recusou antes, por não haver conta no Auth compartilhado).
create table if not exists access_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  email text not null unique check (email = lower(email)),
  name text not null check (length(name) between 1 and 120),
  message text check (message is null or length(message) <= 500),
  verified boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'approved', 'dismissed')),
  handled_by uuid,
  handled_at timestamptz
);
create index if not exists access_requests_pending on access_requests (status, updated_at desc);

-- Sem política: só a chave de serviço (rotas do servidor) lê e grava.
alter table access_requests enable row level security;
revoke all on access_requests from anon, authenticated;

notify pgrst, 'reload schema';

-- ===== 0033_access_requests_grant.sql =====

-- Correção da 0032 (14/10/2026): no projeto takt-hub a exposição automática de tabelas novas está
-- desligada, então access_requests nasceu sem permissão para a chave de serviço, e todo pedido de
-- acesso respondia "Não foi possível registrar o pedido agora". Mesmo grant explícito da 0028.
-- Pode ser rodada de novo.
grant select, insert, update, delete on access_requests to service_role;

notify pgrst, 'reload schema';

-- ===== 0034_terminality_resolution_note.sql =====

-- "Como foi corrigido" (15/10/2026): texto opcional que quem resolve a pendência escreve junto da
-- data e da foto da correção. Coluna nova numa tabela que já existe: o grant da 0028 cobre (a
-- permissão é da tabela). Reabrir a pendência limpa o texto, como limpa a data da correção.
-- Pode ser rodada de novo. Não reescreve commit_planning (a terminalidade fica fora do snapshot).
alter table terminality_items
  add column if not exists resolution_note text check (resolution_note is null or length(resolution_note) <= 1000);

notify pgrst, 'reload schema';

-- ===== 0035_agent.sql =====

-- Agente de IA (27/10/2026): três tabelas fora do snapshot e do commit_planning, lidas e gravadas só pelo
-- servidor com a chave de serviço. Subir o código antes desta migração não quebra nada: a rota do agente
-- responde o dossiê determinístico com `migrationMissing: true`, e só a chamada ao modelo fica à espera.
--
-- agent_insights: a última leitura gerada pelo modelo para cada obra. `briefing_hash` é o hash do dossiê
-- que a produziu; se o dossiê não mudou, a leitura guardada é devolvida sem nova chamada (sem custo).
-- agent_usage: livro-razão de cada chamada ao modelo (tokens e custo em dólares, somados a partir do
-- `usage` que a API devolve), por obra, pessoa e mês no fuso de São Paulo. É por ele que o teto mensal
-- (AGENT_MONTHLY_BUDGET_USD), a parte de cada obra e o limite por pessoa são conferidos antes de chamar.
-- agent_user_settings: limite mensal individual (nulo = só os tetos gerais valem) e corte de acesso,
-- definidos pelo admin em Configurações.
--
-- Ids de perfil são uuid do Auth, mas ficam como text, igual a `updated_by` da 0024.
-- `if not exists` porque as migrações são rodadas à mão, uma a uma, no painel.

create table if not exists agent_insights (
  work_id text primary key references works(id),
  briefing_hash text not null,
  markdown text not null,
  model text not null,
  generated_at timestamptz not null default now(),
  generated_by text not null,
  cost_usd numeric(10, 6) not null default 0
);
alter table agent_insights enable row level security;
revoke all on agent_insights from anon, authenticated;
-- No projeto takt-hub a exposição automática de tabelas novas está desligada (ver 0033): sem o grant
-- explícito, a chave de serviço não lê nem grava.
grant select, insert, update, delete on agent_insights to service_role;

create table if not exists agent_usage (
  id uuid primary key default gen_random_uuid(),
  work_id text not null references works(id),
  actor_id text not null,
  month text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  kind text not null check (kind in ('leitura', 'pergunta')),
  model text not null,
  calls integer not null default 1 check (calls >= 1),
  input_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(10, 6) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists agent_usage_month_work on agent_usage (month, work_id);
create index if not exists agent_usage_month_actor on agent_usage (month, actor_id);
alter table agent_usage enable row level security;
revoke all on agent_usage from anon, authenticated;
grant select, insert, update, delete on agent_usage to service_role;

create table if not exists agent_user_settings (
  user_id text primary key,
  monthly_limit_usd numeric(10, 2) check (monthly_limit_usd is null or monthly_limit_usd >= 0),
  blocked boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text not null
);
alter table agent_user_settings enable row level security;
revoke all on agent_user_settings from anon, authenticated;
grant select, insert, update, delete on agent_user_settings to service_role;

notify pgrst, 'reload schema';

-- ===== 0036_commitment_order.sql =====

-- Ordem da planilha do curto prazo (30/10/2026): a obra pediu para inserir linha no meio da semana e
-- para arrastar as linhas para cima e para baixo. A posição de cada linha fica em order_index; sem ela
-- (todas as linhas de antes desta migração), a linha segue a ordem de inclusão, como até hoje. Quem
-- insere ou arrasta grava a posição da semana inteira (1, 2, 3…). Coluna nova numa tabela que já
-- existe: o grant da tabela cobre. commit_planning é reescrita por inteiro (cópia da 0031 com
-- order_index no upsert de weekly_commitments). Pode ser rodada de novo.
--
-- Aplique ANTES de publicar o código: o código novo sem a coluna funciona, mas a ordem não fica
-- gravada; a função antiga ignora o campo.
alter table weekly_commitments add column if not exists order_index integer;

create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_payload->'plan_tasks') j
    join medium_term_plans p on p.id=j->>'plan_id' and p.frozen_at is not null
    where not exists (select 1 from plan_tasks t where t.id=j->>'id')
  ) or exists (
    select 1 from jsonb_array_elements(p_payload->'plan_dependencies') j
    join plan_tasks t on t.id=j->>'successor_id'
    join medium_term_plans p on p.id=t.plan_id and p.frozen_at is not null
    where not exists (select 1 from plan_dependencies d where d.id=j->>'id')
  ) then raise exception 'Linha de base é imutável'; end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- A planilha e o cadastro de equipes agora aceitam exclusão. O compromisso sai antes da
  -- equipe, e a equipe depois das atividades, por causa das chaves estrangeiras.
  delete from plan_dependencies where id in (select jsonb_array_elements_text(p_deletes->'plan_dependencies'));
  delete from plan_tasks where id in (select jsonb_array_elements_text(p_deletes->'plan_tasks'));
  delete from medium_term_plans where id in (select jsonb_array_elements_text(p_deletes->'medium_term_plans'));
  delete from weekly_commitments where id in (select jsonb_array_elements_text(p_deletes->'weekly_commitments'));
  delete from teams where id in (select jsonb_array_elements_text(p_deletes->'teams'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, company, name, weekly_capacity)
  select id, created_at, updated_at, work_id, company, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, company text,
    name text, weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, company = excluded.company,
    name = excluded.name, weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into medium_term_plans (id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by, schedule_meta)
  select id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by, schedule_meta
  from jsonb_to_recordset(p_payload->'medium_term_plans') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, month text, name text,
    baseline_of text, frozen_at timestamptz, created_by text, schedule_meta jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, month = excluded.month,
    name = excluded.name, baseline_of = excluded.baseline_of, frozen_at = excluded.frozen_at,
    created_by = excluded.created_by, schedule_meta = excluded.schedule_meta;

  insert into plan_tasks (id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level, schedule_meta)
  select id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level, schedule_meta
  from jsonb_to_recordset(p_payload->'plan_tasks') as t(
    id text, created_at timestamptz, updated_at timestamptz, plan_id text, name text,
    planned_start date, planned_end date, team_id text, activity_id text, notes text,
    progress numeric, order_index integer, level integer, schedule_meta jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, plan_id = excluded.plan_id, name = excluded.name,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    team_id = excluded.team_id, activity_id = excluded.activity_id, notes = excluded.notes,
    progress = excluded.progress, order_index = excluded.order_index, level = excluded.level, schedule_meta = excluded.schedule_meta;

  insert into plan_dependencies (id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business)
  select id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business
  from jsonb_to_recordset(p_payload->'plan_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text,
    link_type text, lag_days integer, lag_business boolean
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id, link_type = excluded.link_type,
    lag_days = excluded.lag_days, lag_business = excluded.lag_business;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name, order_index)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name, order_index
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, team_id text, start_date date, end_date date, work_id text, name text,
    supplier text, fulfilled boolean, cause text, justification text,
    recorded_at timestamptz, recorded_by text, order_index integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, team_id = excluded.team_id,
    start_date = excluded.start_date, end_date = excluded.end_date, supplier = excluded.supplier,
    fulfilled = excluded.fulfilled, cause = excluded.cause, justification = excluded.justification,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by,
    work_id = excluded.work_id, name = excluded.name, order_index = excluded.order_index;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids, module_access)
  select id, created_at, updated_at, name, role, work_ids, coalesce(module_access, '{}')
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[], module_access text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids,
    module_access = excluded.module_access;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

revoke all on function commit_planning(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function commit_planning(bigint,jsonb,jsonb) to service_role;

notify pgrst, 'reload schema';

-- ===== 0037_delete_work.sql =====

-- Exclusão de obra (30/10/2026): o usuário pediu que administradores possam excluir obras. A obra sai
-- com tudo o que é dela, numa transação só: vagões, atividades, restrições, curto prazo, médio prazo
-- (inclusive linhas de base congeladas), longo prazo, IFC, terminalidade, configurações e a leitura do
-- agente de IA. Quem chama é a rota /api/admin/works/[id], que confere o papel de admin, e depois apaga
-- os arquivos da obra nos buckets 'ifc' e 'terminalidade' (o Storage não entra na transação).
--
-- Fica de fora, de propósito:
-- - history_events: é append-only (gatilho da 0023) e não tem chave estrangeira; o histórico da obra
--   continua como trilha de auditoria, mais o evento 'delete_work' gravado aqui.
-- - agent_usage: é o livro-razão do custo da IA. Apagar as linhas da obra faria o teto do mês
--   (AGENT_MONTHLY_BUDGET_USD) contar menos do que foi gasto; por isso a chave estrangeira para works
--   sai, e o work_id fica como texto, igual a actor_id.
--
-- Concorrência: tranca planning_meta como commit_planning e soma 1 à versão, então nenhuma gravação do
-- planejamento corre ao mesmo tempo e as telas abertas recarregam. Pode ser rodada de novo.
--
-- Aplique ANTES de publicar o código: sem a função, a rota responde pedindo esta migração e nada é
-- apagado. Aplicar com o código antigo no ar também não quebra nada.

-- A linha de base congelada do médio prazo é imutável (0023). A exclusão da obra é a única exceção, e
-- só vale para as linhas da obra que está sendo excluída: delete_work marca a obra em
-- 'obra360.deleting_work', uma configuração local da transação, que some no commit ou no rollback.
create or replace function guard_plan_baseline() returns trigger language plpgsql as $$
declare frozen boolean; work text;
begin
  if TG_TABLE_NAME='medium_term_plans' then frozen:=old.frozen_at is not null; work:=old.work_id;
  elsif TG_TABLE_NAME='plan_tasks' then select frozen_at is not null, work_id into frozen, work from medium_term_plans where id=old.plan_id;
  else select p.frozen_at is not null, p.work_id into frozen, work from medium_term_plans p join plan_tasks t on t.plan_id=p.id where t.id=old.successor_id;
  end if;
  if TG_OP='DELETE' and work = current_setting('obra360.deleting_work', true) then return old; end if;
  if frozen and (TG_OP='DELETE' or new is distinct from old) then raise exception 'Linha de base é imutável'; end if;
  if TG_OP='DELETE' then return old; end if;
  return new;
end $$;

alter table agent_usage drop constraint if exists agent_usage_work_id_fkey;

create or replace function delete_work(p_work_id text, p_code text, p_actor_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_work works%rowtype;
  v_version bigint;
  v_count integer;
  v_removed jsonb := '{}'::jsonb;
  v_sequences text[];
  v_wagons text[];
  v_activities text[];
  v_pending text[];
  v_releases text[];
  v_plans text[];
  v_tasks text[];
  v_models text[];
  v_versions text[];
begin
  -- Antes de qualquer trava: é também a resposta à sondagem da tela de saúde do banco (ator fictício).
  if not exists (select 1 from profiles where id::text = p_actor_id and role = 'admin') then
    raise exception 'not_admin' using errcode = 'P0001';
  end if;
  select version into v_version from planning_meta where id = 1 for update;
  select * into v_work from works where id = p_work_id for update;
  if not found then
    raise exception 'work_not_found' using errcode = 'P0001';
  end if;
  -- O código digitado na tela confirma qual obra sai; a rota confere de novo, mas a regra mora aqui.
  if lower(btrim(coalesce(p_code, ''))) <> lower(btrim(v_work.code)) then
    raise exception 'work_code_mismatch' using errcode = 'P0001';
  end if;
  perform set_config('obra360.deleting_work', p_work_id, true);

  v_sequences := array(select id from production_sequences where work_id = p_work_id);
  v_wagons := array(select id from wagons where sequence_id = any(v_sequences));
  v_activities := array(select id from activities where wagon_id = any(v_wagons));
  v_pending := array(select id from pending_items where wagon_id = any(v_wagons));
  v_releases := array(select id from releases where wagon_id = any(v_wagons));
  v_plans := array(select id from medium_term_plans where work_id = p_work_id);
  v_tasks := array(select id from plan_tasks where plan_id = any(v_plans));
  v_models := array(select id from ifc_models where work_id = p_work_id);
  v_versions := array(select id from ifc_model_versions where model_id = any(v_models));

  -- Filhos antes dos pais, para as chaves estrangeiras nunca barrarem. Cada contagem vai ao histórico.
  -- Médio prazo (as equipes e as atividades são referenciadas pelas linhas do plano).
  delete from plan_dependencies where predecessor_id = any(v_tasks) or successor_id = any(v_tasks);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('plan_dependencies', v_count);
  delete from plan_tasks where id = any(v_tasks);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('plan_tasks', v_count);
  delete from medium_term_plans where id = any(v_plans);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('medium_term_plans', v_count);

  -- Curto prazo. Linha anterior à 0014 pode ter ficado sem work_id: sai pela atividade da obra.
  delete from weekly_commitments where work_id = p_work_id or (work_id is null and activity_id = any(v_activities));
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('weekly_commitments', v_count);

  -- Vagões.
  delete from terminality_debts where release_id = any(v_releases) or pending_item_id = any(v_pending);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('terminality_debts', v_count);
  delete from releases where id = any(v_releases);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('releases', v_count);
  delete from activity_dependencies where predecessor_id = any(v_activities) or successor_id = any(v_activities);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('activity_dependencies', v_count);
  delete from progress_entries where activity_id = any(v_activities);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('progress_entries', v_count);
  delete from terminality_criteria where activity_id = any(v_activities);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('terminality_criteria', v_count);
  delete from pending_items where id = any(v_pending);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('pending_items', v_count);
  delete from restrictions where wagon_id = any(v_wagons);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('restrictions', v_count);
  delete from activities where id = any(v_activities);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('activities', v_count);
  delete from wagons where id = any(v_wagons);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('wagons', v_count);

  -- Longo prazo e cadastros da obra.
  delete from long_term_plans where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('long_term_plans', v_count);
  delete from production_sequences where id = any(v_sequences);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('production_sequences', v_count);
  delete from baselines where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('baselines', v_count);
  delete from teams where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('teams', v_count);
  delete from locations where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('locations', v_count);
  delete from prevision_activities where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('prevision_activities', v_count);

  -- IFC (os arquivos no bucket 'ifc' saem pela rota, depois do commit).
  delete from ifc_federations where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('ifc_federations', v_count);
  delete from ifc_fragments where version_id = any(v_versions);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('ifc_fragments', v_count);
  delete from ifc_quantities where version_id = any(v_versions);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('ifc_quantities', v_count);
  delete from ifc_properties where version_id = any(v_versions);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('ifc_properties', v_count);
  delete from ifc_elements where version_id = any(v_versions);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('ifc_elements', v_count);
  delete from ifc_model_versions where id = any(v_versions);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('ifc_model_versions', v_count);
  delete from link_rules where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('link_rules', v_count);
  delete from ifc_models where id = any(v_models);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('ifc_models', v_count);

  -- Terminalidade (as fotos no bucket 'terminalidade' saem pela rota, depois do commit).
  delete from terminality_photos where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('terminality_photos', v_count);
  delete from terminality_items where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('terminality_items', v_count);
  delete from terminality_people where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('terminality_people', v_count);
  delete from terminality_types where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('terminality_types', v_count);
  delete from terminality_units where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('terminality_units', v_count);
  delete from terminality_floors where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('terminality_floors', v_count);

  delete from work_settings where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('work_settings', v_count);
  delete from agent_insights where work_id = p_work_id;
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('agent_insights', v_count);

  -- Ninguém fica com acesso a uma obra que não existe.
  update profiles set work_ids = array_remove(work_ids, p_work_id), updated_at = now() where p_work_id = any(work_ids);
  get diagnostics v_count = row_count; v_removed := v_removed || jsonb_build_object('profiles_access', v_count);

  delete from works where id = p_work_id;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  values (
    gen_random_uuid()::text,
    p_work_id,
    'work',
    'delete_work',
    p_actor_id,
    now(),
    jsonb_build_object('type', 'delete_work', 'workId', p_work_id, 'name', v_work.name, 'code', v_work.code, 'removed', v_removed)
  );

  update planning_meta set version = version + 1 where id = 1;
  return jsonb_build_object('version', v_version + 1, 'removed', v_removed);
end;
$$;

revoke all on function delete_work(text, text, text) from public, anon, authenticated;
grant execute on function delete_work(text, text, text) to service_role;

notify pgrst, 'reload schema';

-- ===== 0038_lob.sql =====

-- Aba 1, Linha de Balanço no estilo Prevision (04/11/2026, modelo aprovado): uma atividade por
-- serviço × local, dependências, linhas de base, lançamentos de fluxo e medições com fotos. Fica
-- FORA do snapshot e do commit_planning, como long_term_plans e a Terminalidade: os blocos e as
-- fotos crescem com a obra, e a ausência destas tabelas derruba só as visões novas da aba 1.
-- Não reescreve commit_planning e pode ser rodada de novo.
--
-- Exclusão de obra: toda tabela da obra aqui tem `on delete cascade` a partir de works, então o
-- delete_work da 0037 (que apaga a obra no fim) leva os blocos, as medições e as fotos junto, sem
-- reescrever aquela função. Os arquivos do bucket `medicoes` saem pela rota de exclusão, como os da
-- terminalidade. Os fluxos de serviços são da empresa e ficam.

-- Fluxos de serviços: o "macrofluxo" do Prevision. São da EMPRESA (sem obra): criados uma vez e
-- lançados em qualquer obra. O documento jsonb guarda os serviços (nome, cor, duração em dias
-- úteis, equipe, unidade, predecessoras com espera); `revision` é a trava contra sobrescrita.
create table if not exists service_flows (
  id text primary key,
  name text not null check (length(trim(name)) > 0),
  direction text not null default 'bottom_up' check (direction in ('bottom_up', 'top_down')),
  document jsonb not null default '{"services": []}'::jsonb,
  revision integer not null default 1,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_by text not null,
  updated_at timestamptz not null default now()
);

-- Locais da obra na Linha de Balanço, de baixo para cima (order_index).
create table if not exists lob_locals (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  order_index integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (work_id, name)
);

-- Serviços (pacotes de trabalho) da obra: a cor é a identidade dos blocos.
create table if not exists lob_services (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  color text not null,
  team text,
  unit text,
  order_index integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (work_id, name)
);

-- Lançamentos de fluxo: de onde vieram os blocos e com que parâmetros (locais, início, sentido, ritmo).
create table if not exists lob_launches (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  flow_id text references service_flows(id) on delete set null,
  flow_name text not null,
  params jsonb not null default '{}'::jsonb,
  activity_count integer not null default 0,
  launched_by text not null,
  launched_at timestamptz not null default now()
);

-- Um bloco: o serviço num local, com início (dia útil) e duração em dias úteis. Datas reais são
-- preenchidas pela medição e corrigíveis à mão.
create table if not exists lob_activities (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  service_id text not null references lob_services(id),
  local_id text not null references lob_locals(id),
  start_on date not null,
  duration_days integer not null check (duration_days >= 1),
  actual_start date,
  actual_finish date,
  notes text,
  launch_id text references lob_launches(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (work_id, service_id, local_id)
);
create index if not exists lob_activities_work_idx on lob_activities (work_id);

-- Dependência término → início com espera em dias úteis; `crew` = "equipe segue" (mesmo serviço no
-- local seguinte, criada pelo ritmo do lançamento). Apagar um bloco apaga as suas dependências.
create table if not exists lob_dependencies (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  predecessor_id text not null references lob_activities(id) on delete cascade,
  successor_id text not null references lob_activities(id) on delete cascade,
  lag_days integer not null default 0,
  kind text not null default 'fs' check (kind in ('fs', 'crew')),
  created_at timestamptz not null default now(),
  unique (predecessor_id, successor_id),
  check (predecessor_id <> successor_id)
);
create index if not exists lob_dependencies_work_idx on lob_dependencies (work_id);

-- Linhas de base: foto das datas de todos os blocos. `automatic` = gravada antes de um lançamento.
create table if not exists lob_baselines (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  automatic boolean not null default false,
  snapshot jsonb not null default '[]'::jsonb,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists lob_baselines_work_idx on lob_baselines (work_id);

-- Medições: rodadas numeradas com data; `open` é o rascunho (só um por obra), `closed` a salva.
create table if not exists lob_measurements (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  number integer not null,
  measured_on date not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  note text,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by text,
  unique (work_id, number),
  check ((status = 'closed') = (closed_at is not null))
);
create unique index if not exists lob_measurements_open_idx on lob_measurements (work_id) where status = 'open';

-- O acumulado realizado (%) de um bloco numa rodada; `previous_value` é o que valia antes dela.
create table if not exists lob_measurement_items (
  id text primary key,
  measurement_id text not null references lob_measurements(id) on delete cascade,
  work_id text not null references works(id) on delete cascade,
  activity_id text not null references lob_activities(id),
  value numeric(5,1) not null check (value >= 0 and value <= 100),
  previous_value numeric(5,1) not null default 0,
  note text,
  delay_cause text,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (measurement_id, activity_id)
);
create index if not exists lob_measurement_items_work_idx on lob_measurement_items (work_id);

-- Fotos no bucket privado `medicoes`: `<obra>/<lançamento>/<foto>.jpg` e `<foto>-thumb.jpg`.
create table if not exists lob_photos (
  id text primary key,
  item_id text not null references lob_measurement_items(id) on delete cascade,
  measurement_id text not null references lob_measurements(id) on delete cascade,
  work_id text not null references works(id) on delete cascade,
  activity_id text not null references lob_activities(id),
  storage_path text not null,
  thumb_path text not null,
  width integer,
  height integer,
  bytes integer,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists lob_photos_item_idx on lob_photos (item_id);
create index if not exists lob_photos_work_idx on lob_photos (work_id);

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. O grant é
-- explícito porque no projeto takt-hub a exposição automática de tabelas novas está desligada.
alter table service_flows enable row level security;
alter table lob_locals enable row level security;
alter table lob_services enable row level security;
alter table lob_launches enable row level security;
alter table lob_activities enable row level security;
alter table lob_dependencies enable row level security;
alter table lob_baselines enable row level security;
alter table lob_measurements enable row level security;
alter table lob_measurement_items enable row level security;
alter table lob_photos enable row level security;
grant select, insert, update, delete on
  service_flows, lob_locals, lob_services, lob_launches, lob_activities, lob_dependencies, lob_baselines,
  lob_measurements, lob_measurement_items, lob_photos
to service_role;

-- Bucket privado das fotos de medição, com os mesmos limites da terminalidade (JPEG até 2 MB).
insert into storage.buckets (id, name, public) values ('medicoes', 'medicoes', false) on conflict (id) do nothing;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets set file_size_limit = 2097152, allowed_mime_types = array['image/jpeg'] where id = 'medicoes'$q$;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ===== 0039_commitment_local.sql =====

-- Local da linha do curto prazo (05/11/2026): o usuário pediu, na planilha da semana, um campo de local
-- opcional para filtrar as tarefas por local ao gerar o PDF, com a mesma lista do longo prazo (os "Locais da
-- obra" da Linha de Balanço, tabela lob_locals da 0038). A linha guarda o id do local; apagar o local deixa a
-- linha sem local (on delete set null), e renomear muda o nome em todas as linhas. Coluna nova numa tabela
-- que já existe: o grant da tabela cobre. commit_planning é reescrita por inteiro (cópia da 0036 com local_id
-- no upsert de weekly_commitments). Pode ser rodada de novo.
--
-- Aplique ANTES de publicar o código: o código novo sem a coluna funciona, mas o local não fica gravado; a
-- função antiga ignora o campo. Depende da 0038 (lob_locals).
alter table weekly_commitments add column if not exists local_id text references lob_locals(id) on delete set null;
create index if not exists weekly_commitments_local_id_idx on weekly_commitments (local_id) where local_id is not null;

create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_payload->'plan_tasks') j
    join medium_term_plans p on p.id=j->>'plan_id' and p.frozen_at is not null
    where not exists (select 1 from plan_tasks t where t.id=j->>'id')
  ) or exists (
    select 1 from jsonb_array_elements(p_payload->'plan_dependencies') j
    join plan_tasks t on t.id=j->>'successor_id'
    join medium_term_plans p on p.id=t.plan_id and p.frozen_at is not null
    where not exists (select 1 from plan_dependencies d where d.id=j->>'id')
  ) then raise exception 'Linha de base é imutável'; end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- A planilha e o cadastro de equipes agora aceitam exclusão. O compromisso sai antes da
  -- equipe, e a equipe depois das atividades, por causa das chaves estrangeiras.
  delete from plan_dependencies where id in (select jsonb_array_elements_text(p_deletes->'plan_dependencies'));
  delete from plan_tasks where id in (select jsonb_array_elements_text(p_deletes->'plan_tasks'));
  delete from medium_term_plans where id in (select jsonb_array_elements_text(p_deletes->'medium_term_plans'));
  delete from weekly_commitments where id in (select jsonb_array_elements_text(p_deletes->'weekly_commitments'));
  delete from teams where id in (select jsonb_array_elements_text(p_deletes->'teams'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, company, name, weekly_capacity)
  select id, created_at, updated_at, work_id, company, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, company text,
    name text, weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, company = excluded.company,
    name = excluded.name, weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into medium_term_plans (id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by, schedule_meta)
  select id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by, schedule_meta
  from jsonb_to_recordset(p_payload->'medium_term_plans') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, month text, name text,
    baseline_of text, frozen_at timestamptz, created_by text, schedule_meta jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, month = excluded.month,
    name = excluded.name, baseline_of = excluded.baseline_of, frozen_at = excluded.frozen_at,
    created_by = excluded.created_by, schedule_meta = excluded.schedule_meta;

  insert into plan_tasks (id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level, schedule_meta)
  select id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level, schedule_meta
  from jsonb_to_recordset(p_payload->'plan_tasks') as t(
    id text, created_at timestamptz, updated_at timestamptz, plan_id text, name text,
    planned_start date, planned_end date, team_id text, activity_id text, notes text,
    progress numeric, order_index integer, level integer, schedule_meta jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, plan_id = excluded.plan_id, name = excluded.name,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    team_id = excluded.team_id, activity_id = excluded.activity_id, notes = excluded.notes,
    progress = excluded.progress, order_index = excluded.order_index, level = excluded.level, schedule_meta = excluded.schedule_meta;

  insert into plan_dependencies (id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business)
  select id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business
  from jsonb_to_recordset(p_payload->'plan_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text,
    link_type text, lag_days integer, lag_business boolean
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id, link_type = excluded.link_type,
    lag_days = excluded.lag_days, lag_business = excluded.lag_business;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name, order_index, local_id)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name, order_index, local_id
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, team_id text, start_date date, end_date date, work_id text, name text,
    supplier text, fulfilled boolean, cause text, justification text,
    recorded_at timestamptz, recorded_by text, order_index integer, local_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, team_id = excluded.team_id,
    start_date = excluded.start_date, end_date = excluded.end_date, supplier = excluded.supplier,
    fulfilled = excluded.fulfilled, cause = excluded.cause, justification = excluded.justification,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by,
    work_id = excluded.work_id, name = excluded.name, order_index = excluded.order_index, local_id = excluded.local_id;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids, module_access)
  select id, created_at, updated_at, name, role, work_ids, coalesce(module_access, '{}')
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[], module_access text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids,
    module_access = excluded.module_access;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

revoke all on function commit_planning(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function commit_planning(bigint,jsonb,jsonb) to service_role;

notify pgrst, 'reload schema';

-- ===== 0040_safety.sql =====

-- Aba 6, Segurança do trabalho (05/11/2026): vistoria dos técnicos de segurança (TST), com as colunas da
-- planilha "SST - Controle geral" — tipo de apontamento, risco (consequência e probabilidade), descrição,
-- local, data do apontamento, foto, data de correção e foto da correção. Mesmo processo da terminalidade:
-- só finaliza com a data e (na aplicação) a foto da correção. Só quem está marcado como TST grava.
-- Fica FORA do snapshot e do commit_planning, como a terminalidade (0028): a ausência destas tabelas derruba
-- só a aba 6. Não reescreve commit_planning e pode ser rodada de novo.

-- Tipo de usuário TST: soma-se ao papel (consulta, planejador, gestor, admin), como os módulos liberados.
-- O commit_planning grava profiles só nas colunas que conhece (on conflict ... do update set name, role,
-- work_ids, module_access), então esta coluna não é tocada pelo planejamento; quem a grava é a rota
-- /api/seguranca/tst, só para admin.
alter table profiles add column if not exists tst boolean not null default false;

-- "Tipo de apontamento": lista única para todas as obras (a equipe de TSTs é a mesma e a planilha compara
-- os tipos entre obras). Desativar tira da lista de escolha sem apagar o histórico.
create table if not exists safety_types (
  id text primary key,
  name text not null unique check (length(trim(name)) > 0),
  order_index integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- O apontamento. `location` é texto livre (a tela sugere os locais já usados na obra). `origin` separa o
-- que foi lançado no sistema do histórico importado da planilha. A restrição mantém status e data de
-- correção coerentes. Excluir a obra leva os apontamentos junto (delete_work apaga a linha de works).
create table if not exists safety_items (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  type_id text references safety_types(id),
  consequence text not null check (consequence in ('Morte', 'Severa', 'Significativa', 'Leve', 'Nenhuma', 'Autuação/Multa')),
  probability text not null check (probability in ('Provável', 'Possível', 'Remota', 'Rara')),
  description text not null check (length(trim(description)) > 0),
  location text not null default '',
  observed_on date not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  corrected_on date,
  resolved_at timestamptz,
  resolved_by text,
  resolution_note text,
  origin text not null default 'app' check (origin in ('app', 'planilha')),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'resolved') = (corrected_on is not null))
);
create index if not exists safety_items_work_idx on safety_items (work_id);

-- Fotos no bucket privado `seguranca`: imagem comprimida no navegador e miniatura, ambas JPEG, em
-- `<obra>/<apontamento>/<foto>.jpg` e `<foto>-thumb.jpg`. Apagar o apontamento apaga as linhas (os
-- arquivos, a aplicação remove).
create table if not exists safety_photos (
  id text primary key,
  item_id text not null references safety_items(id) on delete cascade,
  work_id text not null references works(id) on delete cascade,
  kind text not null check (kind in ('issue', 'correction')),
  storage_path text not null,
  thumb_path text not null,
  width integer,
  height integer,
  bytes integer,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists safety_photos_item_idx on safety_photos (item_id);
create index if not exists safety_photos_work_idx on safety_photos (work_id);

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. Grant explícito,
-- porque no takt-hub a exposição automática de tabelas novas está desligada.
alter table safety_types enable row level security;
alter table safety_items enable row level security;
alter table safety_photos enable row level security;
grant select, insert, update, delete on safety_types, safety_items, safety_photos to service_role;

-- Os tipos da planilha (aba "Página15", na ordem dela), para a lista nascer pronta. Ids fixos: rodar de
-- novo não duplica.
insert into safety_types (id, name, order_index) values
  ('sst-tipo-01', 'Proteções periféricas', 0),
  ('sst-tipo-02', 'SPIQ – Linha de Vida', 1),
  ('sst-tipo-03', 'Máquinas e equipamentos', 2),
  ('sst-tipo-04', 'Escada / Bancadas', 3),
  ('sst-tipo-05', 'Elétrica irregular', 4),
  ('sst-tipo-06', 'Fechamento de piso', 5),
  ('sst-tipo-07', 'Área de vivência', 6),
  ('sst-tipo-08', 'Instalações provisórias', 7),
  ('sst-tipo-09', 'Sinalização', 8),
  ('sst-tipo-10', 'Bandeja', 9),
  ('sst-tipo-11', 'Documentação', 10),
  ('sst-tipo-12', 'EPI''s', 11),
  ('sst-tipo-13', 'Organização / Limpeza', 12),
  ('sst-tipo-14', 'Condições de trabalho', 13),
  ('sst-tipo-15', 'Tela de Fachada', 14),
  ('sst-tipo-16', 'Escavação', 15)
on conflict do nothing;

-- Bucket privado, com os mesmos limites do bucket da terminalidade (2 MB, só JPEG). O bloco só age onde as
-- colunas de limite existem (o Supabase real), para a validação local em PGlite seguir rodando.
insert into storage.buckets (id, name, public) values ('seguranca', 'seguranca', false) on conflict (id) do nothing;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets set file_size_limit = 2097152, allowed_mime_types = array['image/jpeg'] where id = 'seguranca'$q$;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ===== 0041_agent_global.sql =====

-- 0041 — Claudia geral (08/11/2026). Os admins conversam com a Claudia em qualquer tela e sobre várias
-- obras numa mesma pergunta. A pergunta que não é de uma obra só é gravada no livro-razão sem obra
-- (work_id nulo) e aparece como "Geral (várias obras)" em Configurações → Agente de IA. O teto mensal e o
-- limite por pessoa continuam somando tudo; só a parte de cada obra ignora essas linhas.
-- Sem esta migração o código grava a pergunta geral na obra da tela (ou na primeira obra consultada).
-- Pode ser rodada de novo.

alter table agent_usage alter column work_id drop not null;

-- Sonda da tela de migrações (Configurações): a coluna aceitar nulo não aparece numa leitura comum.
create or replace function agent_usage_allows_general()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select is_nullable = 'YES'
       from information_schema.columns
      where table_schema = 'public' and table_name = 'agent_usage' and column_name = 'work_id'),
    false
  );
$$;
revoke all on function agent_usage_allows_general() from public, anon, authenticated;
grant execute on function agent_usage_allows_general() to service_role;

notify pgrst, 'reload schema';

-- ===== 0042_short_term_terminality_access.sql =====

-- Curto prazo e terminalidade liberados por pessoa (08/11/2026): até aqui as abas 4 e 5 eram abertas a todos
-- que tinham a obra liberada. O usuário pediu que entrassem no grupo de módulos liberados pelo admin
-- (profiles.module_access, da 0031), como médio prazo e IFC. Para ninguém perder o acesso no deploy (decisão
-- do usuário: "manter quem já usa"), todo perfil que não é admin ganha os dois; o admin revoga em lote, em
-- Configurações → Usuários → Módulos, de quem não deve ter. Admin vê todos os módulos e fica de fora, como no
-- lote. Só dados, nenhuma coluna nova. Pode ser rodada de novo, mas devolve os dois módulos a quem o admin já
-- tiver revogado: rode uma vez.
--
-- Aplique ANTES de publicar o código: o código novo sem esta migração tira as duas abas de todos os não-admins;
-- o código antigo ignora as duas seções na lista.
update profiles
set module_access = module_access || array(
  select section
  from unnest(array['curto-prazo', 'terminalidade']) as section
  where not (section = any(module_access))
)
where role <> 'admin'
  and not (module_access @> array['curto-prazo', 'terminalidade']);

-- ===== 0043_pending_board.sql =====

-- Aba 2, Lista de pendência (10/11/2026): quadro Kanban de cinco colunas (A fazer, Fazendo, Pausado,
-- Concluído, Cancelado) com conversa, menções por e-mail e checklists. O card nasce de três formas: à mão
-- na aba 2, de uma tarefa do médio prazo (plan_tasks) ou de um serviço da Linha de Balanço (lob_services).
-- Nos dois últimos a entrega é a véspera útil do início e acompanha a origem; o banco guarda a última
-- data conhecida em `due_date` e a aplicação recalcula ao ler.
--
-- Fica FORA do snapshot e do commit_planning, como a terminalidade (0028) e a segurança (0040): a ausência
-- destas tabelas derruba só a lista de pendência. Não reescreve commit_planning e pode ser rodada de novo.

-- `source_id` não tem chave estrangeira de propósito: a tarefa do plano muda de id a cada mês (a cópia
-- aponta para a anterior em schedule_meta->>'sourceTaskId') e pode ser apagada sem levar o card junto.
create table if not exists pending_cards (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  description text,
  status text not null default 'todo' check (status in ('todo', 'doing', 'paused', 'done', 'cancelled')),
  status_reason text,
  origin text not null default 'manual' check (origin in ('manual', 'medio_prazo', 'longo_prazo', 'restricao')),
  source_id text,
  source_label text,
  due_date date not null,
  lead_time_days integer not null default 0 check (lead_time_days >= 0),
  responsible_id text not null,
  order_index integer not null default 0,
  closed_at timestamptz,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((origin in ('medio_prazo', 'longo_prazo')) = (source_id is not null) or origin = 'restricao')
);
create index if not exists pending_cards_work_idx on pending_cards (work_id);

create table if not exists pending_checklists (
  id text primary key,
  card_id text not null references pending_cards(id) on delete cascade,
  work_id text not null references works(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  order_index integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists pending_checklists_work_idx on pending_checklists (work_id);

create table if not exists pending_checklist_items (
  id text primary key,
  checklist_id text not null references pending_checklists(id) on delete cascade,
  card_id text not null references pending_cards(id) on delete cascade,
  work_id text not null references works(id) on delete cascade,
  text text not null check (length(trim(text)) > 0),
  done boolean not null default false,
  done_by text,
  done_at timestamptz,
  order_index integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists pending_checklist_items_work_idx on pending_checklist_items (work_id);

-- Conversa do card. `system` é a linha de histórico (mudança de coluna, data ou responsável), com o texto
-- pronto. `mentions` guarda os ids dos perfis marcados com @.
create table if not exists pending_messages (
  id text primary key,
  card_id text not null references pending_cards(id) on delete cascade,
  work_id text not null references works(id) on delete cascade,
  kind text not null default 'message' check (kind in ('message', 'system')),
  author_id text not null,
  body text not null check (length(trim(body)) > 0),
  mentions text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists pending_messages_work_idx on pending_messages (work_id);

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. Grant explícito,
-- porque no takt-hub a exposição automática de tabelas novas está desligada.
alter table pending_cards enable row level security;
alter table pending_checklists enable row level security;
alter table pending_checklist_items enable row level security;
alter table pending_messages enable row level security;
grant select, insert, update, delete on pending_cards, pending_checklists, pending_checklist_items, pending_messages to service_role;

-- As restrições do antigo "Módulo de restrições" do longo prazo viram cards (decisão do usuário em
-- 10/11/2026: "tire do longo prazo e coloque ali"). É uma CÓPIA: as linhas de `restrictions` ficam como
-- estão, porque o vagão continua lendo as suas restrições impeditivas no detalhe dele. Id fixo por
-- restrição: rodar de novo não duplica nem desfaz o que já foi movido no quadro. O lead time antigo era
-- em dias corridos e passa a ser lido em dias úteis, com o mesmo número.
insert into pending_cards
  (id, work_id, title, status, origin, due_date, lead_time_days, responsible_id, order_index, closed_at, created_by, created_at, updated_at)
select
  'restricao-' || r.id,
  s.work_id,
  left(r.description, 160),
  case when r.status = 'resolved' then 'done' when r.board_status = 'em_tratativa' then 'doing' else 'todo' end,
  'restricao',
  r.due_date,
  coalesce(r.lead_time_days, 0),
  r.responsible_id,
  (row_number() over (partition by s.work_id order by r.due_date, r.created_at))::integer,
  case when r.status = 'resolved' then coalesce(r.resolved_at, r.updated_at) end,
  r.responsible_id,
  r.created_at,
  r.updated_at
from restrictions r
join wagons w on w.id = r.wagon_id
join production_sequences s on s.id = w.sequence_id
on conflict (id) do nothing;

-- ===== 0044_lob_costs.sql =====

-- Aba 1, apropriação de custos da Linha de Balanço (11/11/2026, IDP ponderado por custo, modelo
-- aprovado): cada linha do orçamento da obra vira um item de custo ligado (ou não) a um pacote de
-- serviço (`lob_services`). O custo do pacote é a soma dos itens dele; item sem pacote fica "não
-- apropriado" e não entra no peso. Fica FORA do snapshot e do commit_planning, como as tabelas da
-- 0038: a ausência desta tabela derruba só a apropriação (a Linha de Balanço segue, pesada pela
-- duração). Não reescreve commit_planning e pode ser rodada de novo.
--
-- Exclusão de obra: `on delete cascade` a partir de works, então o delete_work da 0037 (que apaga a
-- obra no fim) leva os itens junto, sem reescrever aquela função. Excluir um pacote deixa os itens
-- dele "não apropriados" (`on delete set null`), em vez de apagar linhas do orçamento.
create table if not exists lob_cost_items (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  service_id text references lob_services(id) on delete set null,
  code text,
  description text not null check (length(trim(description)) > 0),
  -- Em reais, duas casas; o teto da aplicação (um trilhão) cabe com folga.
  amount numeric(16,2) not null check (amount >= 0),
  order_index integer not null default 0,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists lob_cost_items_work_idx on lob_cost_items (work_id);
create index if not exists lob_cost_items_service_idx on lob_cost_items (service_id);

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. O grant é
-- explícito porque no projeto takt-hub a exposição automática de tabelas novas está desligada.
alter table lob_cost_items enable row level security;
grant select, insert, update, delete on lob_cost_items to service_role;

notify pgrst, 'reload schema';

-- ===== 0045_headcount.sql =====

-- Aba 7, Histograma de mão de obra (11/11/2026): o efetivo diário da obra, no formato da planilha
-- "ATR Histograma - Todas as obras" usada até então — Obra, Data, Empresa, Função, Número de funcionários
-- e Observação —, uma linha por empresa × função × dia. Fica FORA do snapshot e do commit_planning, como a
-- terminalidade (0028) e a segurança (0040): a ausência desta tabela derruba só a aba 7. Não reescreve
-- commit_planning e pode ser rodada de novo.

-- `company` e `role` são texto livre, já na grafia que a aplicação escolheu (a tela sugere as já usadas e
-- o comando devolve a grafia existente para "ATR " = "ATR"). A unicidade impede a linha em dobro que a
-- planilha deixava passar: o mesmo dia, empresa e função só existe uma vez por obra, e lançar de novo
-- edita a quantidade. `origin` separa o que foi lançado no sistema do histórico importado da planilha.
-- Excluir a obra leva o efetivo junto (delete_work apaga a linha de works).
create table if not exists headcount_entries (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  worked_on date not null,
  company text not null check (length(trim(company)) > 0),
  role text not null check (length(trim(role)) > 0),
  quantity integer not null check (quantity > 0 and quantity <= 500),
  note text not null default '',
  origin text not null default 'app' check (origin in ('app', 'planilha')),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (work_id, worked_on, company, role)
);
create index if not exists headcount_entries_work_day_idx on headcount_entries (work_id, worked_on);

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. Grant explícito,
-- porque no takt-hub a exposição automática de tabelas novas está desligada.
alter table headcount_entries enable row level security;
grant select, insert, update, delete on headcount_entries to service_role;

notify pgrst, 'reload schema';

-- ===== 0046_production.sql =====

-- Aba 8, Controle de produtividade (11/11/2026): o lançamento diário de serviço × empreiteiro × equipe ×
-- produção, no formato da planilha "ATR - Controle da produção" usada até então — Obra, Serviço,
-- Empreiteiro, Data, Qtd profissionais, Qtd ajudantes, Produção, Unid. e Obs. Fica FORA do snapshot e do
-- commit_planning, como a terminalidade (0028), a segurança (0040) e o histograma (0045): a ausência desta
-- tabela derruba só a aba 8. Não reescreve commit_planning e pode ser rodada de novo.

-- `service` e `contractor` são texto livre, já na grafia que a aplicação escolheu. `quantity` nula quer
-- dizer "equipe lançada, produção ainda não medida" — na planilha isso aparecia como vazio ou "0,00", e é
-- mais da metade das linhas. Não há unicidade: o mesmo serviço e empreiteiro pode ter duas frentes no dia
-- (trechos diferentes na observação). `origin` separa o lançado no sistema do histórico da planilha.
-- Excluir a obra leva os lançamentos junto (delete_work apaga a linha de works).
create table if not exists production_entries (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  worked_on date not null,
  service text not null check (length(trim(service)) > 0),
  contractor text not null check (length(trim(contractor)) > 0),
  professionals integer not null default 0 check (professionals >= 0 and professionals <= 200),
  helpers integer not null default 0 check (helpers >= 0 and helpers <= 200),
  quantity numeric(14, 3) check (quantity is null or quantity > 0),
  unit text not null default '' check (unit in ('', 'm²', 'm³', 'm', 'kg', 'un', 'vb', 't')),
  note text not null default '',
  origin text not null default 'app' check (origin in ('app', 'planilha')),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (professionals + helpers > 0),
  check (quantity is null or unit <> '')
);
create index if not exists production_entries_work_day_idx on production_entries (work_id, worked_on);

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. Grant explícito,
-- porque no takt-hub a exposição automática de tabelas novas está desligada.
alter table production_entries enable row level security;
grant select, insert, update, delete on production_entries to service_role;

notify pgrst, 'reload schema';

-- ===== 0047_equipment_checklist.sql =====

-- Aba 9, Checklist de equipamentos (11/11/2026): a inspeção diária, semanal e mensal dos equipamentos da
-- obra, no grupo SST. Fica FORA do snapshot e do commit_planning, como a segurança (0040): a ausência
-- destas tabelas derruba só a aba 9. Não reescreve commit_planning e pode ser rodada de novo.
-- Quem grava é o tipo TST (`profiles.tst`, migração 0040) e os administradores; a aplicação confere.

-- O modelo (a ficha): lista única para todas as obras, como os tipos de apontamento da segurança — a
-- equipe de TSTs é a mesma. `equipment_type` liga o modelo aos equipamentos das obras (comparação sem
-- acento e sem maiúsculas, feita na aplicação). `items` é a lista ordenada [{ id, text }]. Desativar tira
-- o modelo do quadro sem apagar o histórico.
create table if not exists checklist_models (
  id text primary key,
  name text not null check (length(trim(name)) > 0),
  equipment_type text not null check (length(trim(equipment_type)) > 0),
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly')),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  active boolean not null default true,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- O equipamento da obra ("Betoneira 01"). Excluir a obra leva os equipamentos e as inspeções junto.
create table if not exists checklist_equipment (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  equipment_type text not null check (length(trim(equipment_type)) > 0),
  active boolean not null default true,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists checklist_equipment_work_idx on checklist_equipment (work_id);

-- A inspeção: um modelo preenchido num equipamento num dia. `answers` é [{ itemId, text, answer, note }],
-- com o texto do item como estava no dia; `model_name` e `frequency` também são do dia. Um modelo só é
-- preenchido uma vez por equipamento por dia (preencher de novo edita).
create table if not exists checklist_runs (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  equipment_id text not null references checklist_equipment(id) on delete cascade,
  model_id text not null references checklist_models(id),
  model_name text not null,
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly')),
  done_on date not null,
  answers jsonb not null check (jsonb_typeof(answers) = 'array'),
  note text not null default '',
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (equipment_id, model_id, done_on)
);
create index if not exists checklist_runs_work_day_idx on checklist_runs (work_id, done_on);

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. Grant explícito,
-- porque no takt-hub a exposição automática de tabelas novas está desligada.
alter table checklist_models enable row level security;
alter table checklist_equipment enable row level security;
alter table checklist_runs enable row level security;
grant select, insert, update, delete on checklist_models, checklist_equipment, checklist_runs to service_role;

notify pgrst, 'reload schema';

-- ===== 0048_checklist_operator.sql =====

-- Aba 9, Checklist de equipamentos (12/11/2026): preenchimento pelo operador, sem login, pelo QR colado no
-- equipamento, com nome, assinatura desenhada e fotos. Só acrescenta colunas e um bucket: não reescreve
-- commit_planning e pode ser rodada de novo. Sem ela a aba 9 segue lendo, mas a gravação de inspeção e o
-- link do operador respondem "aplique a migração 0048".

-- O link secreto do equipamento: quem tem o endereço preenche os checklists pendentes daquele equipamento,
-- e só isso. Cada linha que já existe recebe um valor próprio (o default é volátil, avaliado por linha).
-- "Gerar novo link" na tela troca o valor e a etiqueta antiga deixa de valer.
alter table checklist_equipment
  add column if not exists public_token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
create unique index if not exists checklist_equipment_public_token_idx on checklist_equipment (public_token);

-- A inspeção ganha quem operou (nome digitado), a assinatura (arquivo PNG no bucket e a hora em que foi
-- colhida), as fotos ([{ id, path }], até 4) e a origem: 'app' (TST ou admin logado) ou 'link' (operador
-- pelo QR; `created_by` fica 'qr').
alter table checklist_runs add column if not exists operator_name text not null default '';
alter table checklist_runs add column if not exists signature_path text;
alter table checklist_runs add column if not exists signed_at timestamptz;
alter table checklist_runs add column if not exists photos jsonb not null default '[]'::jsonb;
alter table checklist_runs add column if not exists source text not null default 'app';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'checklist_runs_source_check') then
    alter table checklist_runs add constraint checklist_runs_source_check check (source in ('app', 'link'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'checklist_runs_photos_check') then
    alter table checklist_runs add constraint checklist_runs_photos_check check (jsonb_typeof(photos) = 'array');
  end if;
end $$;

-- Bucket privado `checklist`: `<obra>/<inspeção>/<foto>.jpg` e `<obra>/<inspeção>/assinatura-<id>.png`. Os
-- arquivos sobem pelo servidor (chave de serviço), nunca direto do navegador: o operador não tem sessão.
-- O bloco só age onde as colunas de limite existem (o Supabase real), para a validação local em PGlite.
insert into storage.buckets (id, name, public) values ('checklist', 'checklist', false) on conflict (id) do nothing;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets set file_size_limit = 2097152, allowed_mime_types = array['image/jpeg', 'image/png'] where id = 'checklist'$q$;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ===== 0049_restrictions_sst_access.sql =====

-- Quadro de Restrições, Segurança do trabalho e Checklist de equipamentos liberados por pessoa (12/11/2026).
-- Até aqui a segurança (aba 6, agora 3.1) e o checklist (aba 9, agora 3.2) eram abertos a todos que tinham a
-- obra, e o Kanban de pendências ia junto com o módulo `vagoes`. O usuário pediu os três nas liberações
-- (profiles.module_access, da 0031). Para ninguém perder o acesso no deploy, como na 0042:
--   * todo perfil que não é admin ganha `seguranca` e `checklist`;
--   * quem já tinha `vagoes` ganha `restricoes` (o quadro, agora com item próprio no menu: 1.4).
-- O admin revoga em lote, em Configurações → Usuários → Módulos, de quem não deve ter. Admin vê todos os
-- módulos e fica de fora. Só dados, nenhuma coluna nova. Pode ser rodada de novo, mas devolve os módulos a
-- quem o admin já tiver revogado: rode uma vez.
--
-- Aplique ANTES de publicar o código: o código novo sem esta migração tira as três telas de todos os
-- não-admins; o código antigo ignora as seções novas na lista.
update profiles
set module_access = module_access || array(
  select section
  from unnest(array['seguranca', 'checklist']) as section
  where not (section = any(module_access))
)
where role <> 'admin'
  and not (module_access @> array['seguranca', 'checklist']);

update profiles
set module_access = module_access || array['restricoes']
where role <> 'admin'
  and module_access @> array['vagoes']
  and not (module_access @> array['restricoes']);

-- ===== 0050_weekly_summary.sql =====

-- Resumo semanal por e-mail (12/11/2026, modelo aprovado "Dashboards completos e resumo semanal", regra 18).
-- Todo sábado, às 08:00 de Brasília, o servidor do Obra 360 enfileira na fila de e-mail do Takt Hub
-- (takt.email_enqueue, modelo 'obra360.resumo_semanal') o placar da semana que acabou: quais obras cumpriram o
-- planejamento (curto prazo) e os processos de histograma e de produtividade. Recebe quem é admin e tem esta
-- chave ligada.
--
-- Só uma coluna em `profiles`, como a `tst` da 0040: o `commit_planning` não a conhece e não a altera. Quem a
-- grava é a rota POST /api/dashboard/resumo-semanal, só para admin (Configurações → Usuários, linha de admin).
-- Nasce desligada para todos: ninguém passa a receber e-mail só por a migração ter sido aplicada.
--
-- Independente da ordem do deploy: sem ela, o agendador não envia a ninguém e a chave avisa que falta a 0050;
-- o envio avulso ("Enviar o resumo agora para mim") não depende dela. Pode ser rodada de novo.
alter table profiles add column if not exists weekly_summary boolean not null default false;

comment on column profiles.weekly_summary is
  'Admin que recebe o resumo semanal por e-mail aos sábados (0050). Gravada só pela rota /api/dashboard/resumo-semanal.';

-- ===== 0051_access_usage.sql =====

-- Acessos ao Obra 360 (15/11/2026, modelo aprovado "Aba Acessos no Dashboard geral", regra 18). O navegador conta o
-- tempo ativo em cada tela (aba visível e uso nos últimos 5 minutos, regra 4) e manda ao servidor a cada minuto
-- (`POST /api/acessos`); a aba "Acessos" do Dashboard geral, só para admin, lê daqui quem entrou, em quais módulos e
-- por quanto tempo.
--
-- Fica FORA do snapshot e do commit_planning, como a segurança (0040): não reescreve commit_planning e pode ser
-- rodada de novo. Sem ela o sistema segue normal: o registro falha em silêncio e a aba avisa que falta a 0051.
--
-- O que NÃO fica gravado (regra 8): IP, localização, nome do aparelho e o que foi digitado ou visto na tela.

-- Uma entrada no sistema (regra 5): abre quando a pessoa usa o sistema depois de 30 minutos sem uso. `seconds` é o
-- tempo ativo somado de todas as telas da sessão.
create table if not exists access_sessions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles(id) on delete cascade,
  started_at timestamptz not null,
  last_at timestamptz not null,
  seconds integer not null default 0 check (seconds >= 0)
);
create index if not exists access_sessions_profile_idx on access_sessions (profile_id, last_at desc);
create index if not exists access_sessions_last_idx on access_sessions (last_at);

-- O tempo ativo de uma sessão numa tela, num dia (Brasília), numa obra e num aparelho (regras 6 e 8). `work_id` sem
-- chave estrangeira de propósito: excluir a obra não apaga o histórico de uso (como o custo da IA), e a tela mostra
-- "Obra excluída". Telas fora das obras e o modo de campo sem `?obra=` gravam `work_id` nulo.
create table if not exists access_usage (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references access_sessions(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  day date not null,
  work_id text,
  screen text not null check (length(screen) between 1 and 40),
  field boolean not null default false,
  device text not null check (device in ('desktop', 'mobile')),
  seconds integer not null default 0 check (seconds >= 0),
  first_at timestamptz not null,
  last_at timestamptz not null
);
create unique index if not exists access_usage_key_idx
  on access_usage (session_id, day, coalesce(work_id, ''), screen, field, device);
create index if not exists access_usage_day_idx on access_usage (day);
create index if not exists access_usage_profile_idx on access_usage (profile_id, last_at desc);

-- Grava um minuto (ou o que o navegador acumulou) de uma pessoa numa tela. Chamada só pelo servidor, com a chave de
-- serviço, depois de conferir a sessão. Regras:
-- - Sessão nova quando a última da pessoa terminou há mais de 30 minutos (regra 5).
-- - Nunca soma mais que o relógio: o tempo de cada registro é limitado ao que passou desde o registro anterior da
--   mesma pessoa (+2 s de folga para a rede), o que cobre duas abas abertas ao mesmo tempo. O primeiro registro de
--   uma sessão vale no máximo 120 s, o que o navegador junta entre dois envios.
-- - As gravações da mesma pessoa entram em fila (trava por pessoa), para duas abas não abrirem duas sessões.
-- - Guarda de 13 meses (regra 15): o que passou disso sai aqui mesmo, pelo índice de `last_at`.
create or replace function record_access(
  p_profile uuid,
  p_work text,
  p_screen text,
  p_field boolean,
  p_device text,
  p_seconds integer,
  p_at timestamptz default now()
) returns void
language plpgsql
set search_path = public
as $$
declare
  v_day date := (p_at at time zone 'America/Sao_Paulo')::date;
  v_session access_sessions%rowtype;
  v_seconds integer := least(greatest(coalesce(p_seconds, 0), 0), 300);
begin
  if v_seconds = 0 then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('access_usage:' || p_profile::text));
  select * into v_session from access_sessions where profile_id = p_profile order by last_at desc limit 1;
  if not found or v_session.last_at < p_at - interval '30 minutes' then
    v_seconds := least(v_seconds, 120);
    insert into access_sessions (profile_id, started_at, last_at, seconds)
    values (p_profile, p_at - make_interval(secs => v_seconds), p_at, 0)
    returning * into v_session;
  else
    v_seconds := least(v_seconds, greatest(0, ceil(extract(epoch from (p_at - v_session.last_at)))::integer + 2));
  end if;
  insert into access_usage (session_id, profile_id, day, work_id, screen, field, device, seconds, first_at, last_at)
  values (v_session.id, p_profile, v_day, nullif(p_work, ''), p_screen, coalesce(p_field, false), p_device, v_seconds, p_at, p_at)
  on conflict (session_id, day, coalesce(work_id, ''), screen, field, device)
  do update set seconds = access_usage.seconds + excluded.seconds, last_at = greatest(access_usage.last_at, excluded.last_at);
  update access_sessions
  set last_at = greatest(last_at, p_at), seconds = seconds + v_seconds
  where id = v_session.id;
  delete from access_sessions where last_at < p_at - interval '13 months';
end;
$$;

-- A leitura da aba numa ida só (um valor jsonb, sem o limite de linhas da API): o uso do período, as sessões que
-- esse uso toca, o último registro de cada pessoa (de qualquer data, para "Último acesso") e o primeiro dia guardado
-- ("medindo desde"). Linhas como listas, para a resposta sair menor que objetos com nomes repetidos.
create or replace function access_report(p_from date, p_to date)
returns jsonb
language sql
stable
set search_path = public
as $$
  with u as (
    select * from access_usage where day between p_from and p_to and seconds > 0
  )
  select jsonb_build_object(
    'usage', coalesce((
      select jsonb_agg(jsonb_build_array(session_id, profile_id, day, work_id, screen, field, device, seconds, last_at))
      from u
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_array(s.id, s.profile_id, s.started_at, s.last_at, s.seconds))
      from access_sessions s
      where s.id in (select session_id from u)
    ), '[]'::jsonb),
    'last', coalesce((
      select jsonb_agg(jsonb_build_array(l.profile_id, l.last_at, l.work_id, l.screen, l.field, l.device))
      from (
        select distinct on (profile_id) profile_id, last_at, work_id, screen, field, device
        from access_usage
        where seconds > 0
        order by profile_id, last_at desc
      ) l
    ), '[]'::jsonb),
    'since', (select min(day) from access_usage)
  );
$$;

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. Grant explícito, porque no
-- takt-hub a exposição automática de tabelas novas está desligada; as funções saem do `public` (que as recebe por
-- padrão) e ficam só com a chave de serviço.
alter table access_sessions enable row level security;
alter table access_usage enable row level security;
grant select, insert, update, delete on access_sessions, access_usage to service_role;
revoke all on function record_access(uuid, text, text, boolean, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function record_access(uuid, text, text, boolean, text, integer, timestamptz) to service_role;
revoke all on function access_report(date, date) from public, anon, authenticated;
grant execute on function access_report(date, date) to service_role;

comment on table access_sessions is 'Entradas no Obra 360 (0051): sessão nova depois de 30 min sem uso. Gravada só por record_access.';
comment on table access_usage is 'Tempo ativo por sessão, dia, obra, tela e aparelho (0051). Gravado só por record_access; guarda de 13 meses.';

notify pgrst, 'reload schema';

-- ===== 0052_checklist_equipment_models.sql =====

-- Aba 3.2, Checklist de equipamentos (16/11/2026): escolher, equipamento por equipamento, os checklists que
-- o QR mostra. Pedido da equipe de SST: "incluir e desativar os checklists que estão vinculados no QR code".
-- O equipamento continua recebendo sozinho os modelos ativos do tipo dele; estas duas listas guardam só a
-- exceção. `hidden_model_ids`: modelos do tipo que o admin tirou deste equipamento. `extra_model_ids`:
-- modelos de outro tipo que o admin incluiu nele. Vazias = o comportamento de antes (só o tipo).
-- Só acrescenta colunas: não reescreve commit_planning e pode ser rodada de novo. Sem ela a aba segue igual,
-- e só a gravação da escolha responde "aplique a migração 0052".
alter table checklist_equipment add column if not exists extra_model_ids text[] not null default '{}';
alter table checklist_equipment add column if not exists hidden_model_ids text[] not null default '{}';

notify pgrst, 'reload schema';

-- ===== 0053_checklist_location_release.sql =====

-- Aba 3.2, Checklist de equipamentos (17/11/2026): dois pedidos da equipe de SST.
--
-- 1. "Incluir opção de colocar o número do equipamento ou pavimento no checklist." O modelo passa a poder
--    pedir o local a quem preenche (`checklist_models.asks_location`), e a inspeção guarda o que foi escrito
--    (`checklist_runs.location`). Com local, o mesmo checklist é preenchido mais de uma vez no período, uma
--    por local ("Rede U, piso a piso": um por pavimento). Por isso a unicidade deixa de ser
--    (equipamento, modelo, dia) e passa a ser (equipamento, modelo, dia, local); sem local (''), vale o
--    mesmo de antes. A aplicação compara o local sem acento e sem maiúsculas antes de gravar.
--
-- 2. "Incluir opção de liberação de equipamento no campo de Periodicidade [...] que seja feito uma única
--    vez." A periodicidade ganha o valor 'once' (Liberação), no modelo e na inspeção.
--
-- Só acrescenta colunas e alarga duas regras: nenhuma linha existente muda (location = '' e
-- asks_location = false). Não reescreve commit_planning e pode ser rodada de novo. Sem ela a aba segue
-- igual, e só a gravação que usa o local ou a liberação responde "aplique a migração 0053".

alter table checklist_models add column if not exists asks_location boolean not null default false;
alter table checklist_runs add column if not exists location text not null default '';

alter table checklist_models drop constraint if exists checklist_models_frequency_check;
alter table checklist_models add constraint checklist_models_frequency_check
  check (frequency in ('daily', 'weekly', 'monthly', 'once'));
alter table checklist_runs drop constraint if exists checklist_runs_frequency_check;
alter table checklist_runs add constraint checklist_runs_frequency_check
  check (frequency in ('daily', 'weekly', 'monthly', 'once'));

-- A unicidade nova entra antes de a antiga sair: em nenhum momento a tabela fica sem a regra.
create unique index if not exists checklist_runs_spot_day_idx on checklist_runs (equipment_id, model_id, done_on, location);
alter table checklist_runs drop constraint if exists checklist_runs_equipment_id_model_id_done_on_key;

notify pgrst, 'reload schema';

-- ===== 0054_checklist_company_repeat.sql =====

-- Aba 3.2, Checklist de equipamentos (20/11/2026): dois pedidos da equipe de SST.
--
-- 1. "Incluir no checklist além do nome do colaborador o nome da empresa que o mesmo trabalha." A inspeção
--    guarda a empresa do operador (`checklist_runs.operator_company`), ao lado do nome. Pelo QR é
--    obrigatória; na tela logada, opcional.
--
-- 2. "Permitir o preenchimento duplicado do mesmo equipamento, pois acontece do equipamento ser usado por
--    mais de uma pessoa no dia." A unicidade (equipamento, modelo, dia, local) sai: o mesmo checklist aceita
--    mais de uma inspeção no dia. No lugar dela fica um índice comum, para as mesmas buscas. A liberação
--    (periodicidade 'once') segue única, pela regra da aplicação.
--
-- Só acrescenta uma coluna e afrouxa uma regra: nenhuma linha existente muda (operator_company = ''). Não
-- reescreve commit_planning e pode ser rodada de novo. Sem ela, o checklist pelo QR responde "ainda não está
-- disponível" (a empresa é obrigatória ali) e a segunda inspeção do dia é recusada.

alter table checklist_runs add column if not exists operator_company text not null default '';

create index if not exists checklist_runs_spot_idx on checklist_runs (equipment_id, model_id, done_on);
drop index if exists checklist_runs_spot_day_idx;
-- Banco que nunca recebeu a 0053 ainda tem a unicidade original da 0047.
alter table checklist_runs drop constraint if exists checklist_runs_equipment_id_model_id_done_on_key;

notify pgrst, 'reload schema';

-- ===== 0055_portal_sso_uso_unico.sql =====

-- Entrada pelo Portal Inteligência da ATR (login único): o token do Portal vale UMA vez.
--
-- O token chega na barra de endereço (/portal-login?token=...), então pode sobrar no histórico. Sem esta
-- marca, quem o achasse dentro dos 5 minutos de validade entraria de novo. Mesmo desenho dos outros
-- sistemas da ATR (função `consumir_token_sso` do pacote padrão), com nome próprio, porque este projeto
-- do Supabase é dividido com o Takt Hub e outros sistemas: nada aqui pode colidir com o que é deles.
--
-- Guarda o SHA-256 da chave de uso único calculada pelo kit (emissor + app + id do token), nunca o token.
-- Sem policy DE PROPÓSITO: só o servidor do Obra 360 (chave de serviço) chama a função. RLS ligada +
-- nenhuma policy = negado para anon e authenticated.

create table if not exists public.obra360_sso_token_usado (
  token_hash text primary key,
  usado_em   timestamptz not null default now(),
  expira_em  timestamptz not null
);

comment on table public.obra360_sso_token_usado is
  'Obra 360: tokens do Portal Inteligência já trocados por sessão (SHA-256). Impede reuso dentro da '
  'validade. [rls-sem-policy-proposital] Quem escreve é public.obra360_consumir_token_sso, com service_role.';

alter table public.obra360_sso_token_usado enable row level security;
revoke all on table public.obra360_sso_token_usado from anon, authenticated;

create index if not exists obra360_sso_token_usado_expira on public.obra360_sso_token_usado (expira_em);

-- TRUE na primeira vez, FALSE em qualquer repetição. A atomicidade vem do `on conflict do nothing` na
-- chave primária: duas chamadas simultâneas com o mesmo token não recebem TRUE as duas.
create or replace function public.obra360_consumir_token_sso(p_token_hash text, p_expira_em timestamptz)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token_hash is null or pg_catalog.length(p_token_hash) = 0 then
    return false;
  end if;

  -- Limpeza oportunista: a janela é de 5 minutos, a tabela fica com algumas dezenas de linhas.
  delete from public.obra360_sso_token_usado where expira_em < pg_catalog.now() - interval '1 hour';

  insert into public.obra360_sso_token_usado (token_hash, expira_em)
  values (p_token_hash, p_expira_em)
  on conflict (token_hash) do nothing;

  return found;
end $$;

revoke all on function public.obra360_consumir_token_sso(text, timestamptz) from public;
revoke all on function public.obra360_consumir_token_sso(text, timestamptz) from anon, authenticated;
grant execute on function public.obra360_consumir_token_sso(text, timestamptz) to service_role;

-- ===== 0056_lob_calendar.sql =====

-- Aba 1, calendário de dias úteis da Linha de Balanço, POR OBRA (23/11/2026, retorno de quem vem do
-- Prevision): os dias da semana trabalhados e os dias sem trabalho (feriados e recessos). Uma linha
-- por obra, gravada só quando alguém configura o calendário. Obra SEM linha usa o padrão, segunda a
-- sexta sem feriados, que era a regra fixa do sistema: aplicar esta migração não muda nenhuma data
-- de nenhuma obra. As durações dos blocos (lob_activities.duration_days) continuam em dias úteis e
-- não são convertidas.
--
-- Fica FORA do snapshot e do commit_planning, como as tabelas da 0038 e da 0044: a ausência desta
-- tabela derruba só a gravação do calendário (a leitura segue com o padrão). Não reescreve
-- commit_planning e pode ser rodada de novo.
--
-- Exclusão de obra: `on delete cascade` a partir de works, então o delete_work da 0037 (que apaga a
-- obra no fim) leva o calendário junto, sem reescrever aquela função.
create table if not exists lob_calendars (
  work_id text primary key references works(id) on delete cascade,
  -- Dias da semana trabalhados: 0 = domingo … 6 = sábado. Ao menos um.
  weekdays smallint[] not null default '{1,2,3,4,5}'::smallint[]
    check (cardinality(weekdays) between 1 and 7 and weekdays <@ '{0,1,2,3,4,5,6}'::smallint[]),
  -- Dias sem trabalho (feriados e recessos). O teto é o mesmo da aplicação.
  holidays date[] not null default '{}'::date[] check (cardinality(holidays) <= 1500),
  updated_by text not null,
  updated_at timestamptz not null default now()
);

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. O grant é
-- explícito porque no projeto takt-hub a exposição automática de tabelas novas está desligada.
alter table lob_calendars enable row level security;
grant select, insert, update, delete on lob_calendars to service_role;

notify pgrst, 'reload schema';

-- ===== 0057_sienge_link.sql =====

-- Ligação da obra com o empreendimento do Sienge (23/11/2026): o código do empreendimento de onde a
-- visão Custos da Linha de Balanço busca o orçamento ("Buscar do Sienge"). Fica em work_settings, fora
-- do snapshot, como a semana 1 e o local. Pode ser rodada de novo; não reescreve commit_planning. Sem
-- ela, a seção "Orçamento do Sienge" das Configurações da obra avisa e a busca fica indisponível.
alter table work_settings
  add column if not exists sienge_building_id integer check (sienge_building_id is null or sienge_building_id > 0);

-- A coluna nova só aparece na API depois que o PostgREST relê o esquema.
notify pgrst, 'reload schema';

-- ===== 0058_admin_all_works.sql =====

-- Administrador vê todas as obras (24/11/2026). Até aqui a obra liberada era por pessoa também para o
-- admin: quem cadastrava a obra era o único a enxergá-la, e outro admin que tentasse cadastrar a mesma
-- obra recebia "Código de obra já utilizado." sem vê-la na lista (caso da Bioma, BIO).
--
-- A regra fica no banco, em `profiles.work_ids`, porque todo o sistema lê o acesso dali (rotas, recorte
-- do snapshot, telas): o perfil de papel `admin` sempre contém todas as obras, por qualquer caminho de
-- gravação (commit_planning, convite, primeiro login, SQL). Pode ser rodada de novo; não reescreve
-- commit_planning nem delete_work.

-- 1. Perfil admin gravado (novo, promovido ou com work_ids alterado) recebe as obras que faltam. A ordem
--    que já estava é mantida. A obra em exclusão (`obra360.deleting_work`, posta por delete_work antes de
--    tirá-la dos perfis) fica de fora, senão voltaria para a lista com a linha de `works` ainda existindo.
create or replace function admin_profile_all_works() returns trigger language plpgsql as $$
begin
  if new.role = 'admin' then
    new.work_ids := coalesce(new.work_ids, '{}') || array(
      select w.id from works w
      where not (w.id = any(coalesce(new.work_ids, '{}')))
        and w.id is distinct from nullif(current_setting('obra360.deleting_work', true), '')
      order by w.created_at, w.id
    );
  end if;
  return new;
end $$;

drop trigger if exists admin_profile_all_works on profiles;
create trigger admin_profile_all_works
  before insert or update on profiles
  for each row execute function admin_profile_all_works();

-- 2. Obra nova entra no perfil de todos os administradores, não só no de quem cadastrou.
create or replace function admin_profiles_receive_work() returns trigger language plpgsql as $$
begin
  update profiles set work_ids = array_append(work_ids, new.id)
  where role = 'admin' and not (new.id = any(work_ids));
  return new;
end $$;

drop trigger if exists admin_profiles_receive_work on works;
create trigger admin_profiles_receive_work
  after insert on works
  for each row execute function admin_profiles_receive_work();

-- 3. Acerto dos administradores que já existem: a gravação passa pelo gatilho do item 1.
update profiles set work_ids = work_ids where role = 'admin';

-- ===== 0059_daily_report.sql =====

-- Diário de Obra (2.4), 24/11/2026: o diário do dia é preenchido no Obra 360 e enviado ao Sienge pela API
-- `construction-daily-report`, só quando a pessoa clica em "Enviar". Fica FORA do snapshot e do
-- commit_planning, como o histograma (0045) e a terminalidade (0028): a ausência destas tabelas derruba só
-- o módulo do diário. Não reescreve commit_planning e pode ser rodada de novo.

-- Um diário por obra e dia (a unicidade abaixo). A mão de obra NÃO fica aqui: é o histograma do dia
-- (`headcount_entries`), que o diário lê e grava. Jornada/clima (`shifts`), atividades, ocorrências e
-- equipamentos vão em jsonb porque só existem dentro do diário e são gravados sempre juntos, com a versão.
-- `version` sobe a cada gravação: a aplicação atualiza com `where version = <lida>` e recusa a gravação de
-- quem leu uma versão antiga. `status = 'sent'` trava o diário; `sienge_building_id` e `sienge_id` guardam
-- o empreendimento e o número do diário no Sienge na hora do envio (a ligação da obra pode mudar depois, e
-- a exclusão no Sienge precisa do par usado no envio). `last_error` é a última recusa do Sienge, já no
-- texto que a tela mostra. Excluir a obra leva os diários junto (delete_work apaga a linha de works).
create table if not exists daily_reports (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  report_date date not null,
  status text not null default 'draft' check (status in ('draft', 'sent')),
  shifts jsonb not null default '[]'::jsonb,
  rainfall numeric(6,2) check (rainfall is null or (rainfall >= 0 and rainfall < 9999.99)),
  notes text not null default '',
  tasks jsonb not null default '[]'::jsonb,
  events jsonb not null default '[]'::jsonb,
  equipments jsonb not null default '[]'::jsonb,
  sienge_building_id integer,
  sienge_id integer,
  sent_at timestamptz,
  sent_by text,
  last_error text not null default '',
  version integer not null default 1 check (version >= 1),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  unique (work_id, report_date)
);

-- Fotos no bucket privado `diario`: a imagem comprimida no navegador e uma miniatura, ambas JPEG, em
-- `<obra>/<diário>/<foto>.jpg` e `<foto>-thumb.jpg`. Apagar o diário apaga as linhas (os arquivos, a
-- aplicação remove). O local é o cadastro da obra (`lob_locals`); excluir o local só desliga a foto dele.
-- `sienge_status` acompanha o envio foto a foto: o diário é criado no Sienge primeiro e cada foto sobe
-- depois, como anexo, então uma foto pode falhar sozinha (`error`, com a mensagem) e ser reenviada.
create table if not exists daily_report_photos (
  id text primary key,
  report_id text not null references daily_reports(id) on delete cascade,
  work_id text not null references works(id) on delete cascade,
  storage_path text not null,
  thumb_path text not null,
  description text not null default '',
  local_id text references lob_locals(id) on delete set null,
  show_in_reports boolean not null default true,
  sienge_status text not null default 'pending' check (sienge_status in ('pending', 'sent', 'error')),
  sienge_error text not null default '',
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists daily_report_photos_report_idx on daily_report_photos (report_id);

-- Ligação empresa do histograma → tipo de equipe do Sienge. É GLOBAL (sem obra): a mesma empreiteira
-- trabalha em várias obras e o tipo de equipe do Sienge é um cadastro da empresa inteira. A chave é o
-- nome normalizado da empresa (`headcountKey`: sem acento, minúsculo), para "GGP " e "ggp" serem a mesma
-- linha; `company` guarda a grafia para mostrar.
create table if not exists sienge_crew_links (
  company_key text primary key check (length(trim(company_key)) > 0),
  company text not null,
  crew_type_id integer not null check (crew_type_id > 0),
  updated_by text not null,
  updated_at timestamptz not null default now()
);

-- Local da obra → código do local no Sienge (sem ele a foto não entra no Relatório Fotográfico de lá).
-- A coluna entra em `lob_locals` porque o cadastro de locais é um só para a obra inteira.
alter table lob_locals add column if not exists sienge_site_id integer check (sienge_site_id is null or sienge_site_id > 0);

-- Código de usuário do Sienge de cada pessoa: vai como responsável do diário. Vazio = ainda não informou.
alter table profiles add column if not exists sienge_user_code text not null default '';

-- Mesmo contrato das demais tabelas: RLS ligada sem política (navegador não lê nada) e acesso só pelo
-- servidor. Grant explícito, porque no takt-hub a exposição automática de tabelas novas está desligada.
alter table daily_reports enable row level security;
alter table daily_report_photos enable row level security;
alter table sienge_crew_links enable row level security;
grant select, insert, update, delete on daily_reports, daily_report_photos, sienge_crew_links to service_role;

-- Bucket privado das fotos do diário, com os mesmos limites da terminalidade (JPEG até 2 MB): o próprio
-- Storage recusa o resto, porque a URL assinada de envio aceitaria qualquer arquivo. O bloco só age onde
-- as colunas de limite existem (o Supabase real), para a validação local em PGlite seguir rodando.
insert into storage.buckets (id, name, public) values ('diario', 'diario', false) on conflict (id) do nothing;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets set file_size_limit = 2097152, allowed_mime_types = array['image/jpeg'] where id = 'diario'$q$;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ===== 0060_history_events_entity_index.sql =====

-- Histórico por entidade, 27/11/2026: as leituras filtram por entity_id e ordenam por data (a gaveta
-- "Histórico" da Linha de Balanço, a Claudia lendo as últimas alterações e o /api/history dos vagões), e a
-- tabela só cresce. Sem índice, cada leitura varria a tabela inteira. Só cria índice: pode ser rodada de novo.
create index if not exists history_events_entity_occurred_idx on history_events (entity_id, occurred_at desc);

-- ===== 0061_stock.sql =====

-- Estoque (2.5), 30/11/2026: o almoxarifado da obra. O almoxarife bipa os insumos na chegada e na saída e a
-- aba mostra a posição, as movimentações e as análises. Fica FORA do snapshot e do commit_planning, como o
-- histograma (0045) e o Diário de Obra (0059): a ausência destas tabelas derruba só o módulo do estoque.
-- Não reescreve commit_planning e pode ser rodada de novo. Os ids são texto, gerados na aplicação.

-- Cadastro de insumos, um só para a EMPRESA (por isso não tem work_id e não sai na exclusão de uma obra):
-- o mesmo material tem o mesmo cadastro em todas as obras. `name_key` é o nome sem acento, caixa nem espaço
-- sobrando (`stockKey`, calculado na aplicação): a unicidade dele é o que impede "Cimento CP-II" e
-- "cimento cp-ii" de virarem dois insumos. `sienge_code` é o código do insumo no Sienge, a chave da
-- importação; nulo para o insumo criado na bipagem. Insumo não é apagado: `active = false` o tira das buscas.
create table if not exists stock_items (
  id text primary key,
  name text not null check (length(trim(name)) > 0),
  name_key text not null unique check (length(name_key) > 0),
  unit text not null check (length(trim(unit)) > 0),
  category text not null default '',
  sienge_code text unique check (sienge_code is null or length(trim(sienge_code)) > 0),
  active boolean not null default true,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Códigos de barras (ou da etiqueta do sistema) de cada insumo. O código é a chave: um código tem um dono
-- só, e um insumo pode ter vários (a mesma mercadoria de dois fabricantes).
create table if not exists stock_item_codes (
  code text primary key check (length(code) > 0),
  item_id text not null references stock_items(id) on delete cascade,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists stock_item_codes_item_idx on stock_item_codes (item_id);

-- Estoque mínimo de um insumo numa obra. Sem linha = sem mínimo.
create table if not exists stock_minimums (
  work_id text not null references works(id) on delete cascade,
  item_id text not null references stock_items(id) on delete cascade,
  min_quantity numeric(14,3) not null check (min_quantity > 0),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (work_id, item_id)
);

-- Movimentações. O saldo NÃO é guardado: sai da soma destas linhas, que a aplicação só insere (nunca altera
-- nem apaga; o que corrige é um ajuste de contagem). `quantity` é positiva na entrada e na saída; no ajuste
-- é a diferença com sinal (contado − saldo) e pode ser zero quando o ajuste só define o preço. `unit_price`
-- vem na entrada (ou no ajuste); a saída sai pelo custo médio, calculado na leitura. `batch_id` junta o que
-- foi registrado de uma vez. `contractor` é a grafia do cadastro de empreiteiros da obra (texto, como no
-- histograma). O local é o cadastro da obra (`lob_locals`); excluir o local só desliga a movimentação dele.
-- `on delete restrict` no insumo: insumo com movimentação não pode sumir do cadastro. Excluir a obra leva as
-- movimentações e os mínimos junto (delete_work apaga a linha de works) e mantém o cadastro de insumos.
create table if not exists stock_movements (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  item_id text not null references stock_items(id) on delete restrict,
  kind text not null check (kind in ('in', 'out', 'adjust')),
  quantity numeric(14,3) not null check (kind = 'adjust' or quantity > 0),
  unit_price numeric(14,4) check (unit_price is null or unit_price > 0),
  batch_id text not null,
  contractor text not null default '',
  local_id text references lob_locals(id) on delete set null,
  document text not null default '',
  note text not null default '',
  moved_at timestamptz not null default now(),
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists stock_movements_work_moved_idx on stock_movements (work_id, moved_at);
create index if not exists stock_movements_item_idx on stock_movements (item_id);

-- Mesmo contrato das demais tabelas: RLS ligada sem política (navegador não lê nada) e acesso só pelo
-- servidor. Grant explícito, porque no takt-hub a exposição automática de tabelas novas está desligada.
alter table stock_items enable row level security;
alter table stock_item_codes enable row level security;
alter table stock_minimums enable row level security;
alter table stock_movements enable row level security;
grant select, insert, update, delete on stock_items, stock_item_codes, stock_minimums, stock_movements to service_role;

notify pgrst, 'reload schema';

-- ===== 0062_stock_sienge_resource.sql =====

-- Estoque (2.5), 30/11/2026, correção de rumo: a posição do estoque passa a vir SEMPRE do Sienge
-- (`GET /stock-inventories/{centro de custo}/items`), e não mais da soma de `stock_movements`. Cada linha do
-- estoque do Sienge traz o código numérico do insumo (`resourceId`); esta coluna liga esse código ao
-- cadastro único de insumos da empresa, que continua no Obra 360 porque os códigos de barras
-- (`stock_item_codes`) e o mínimo por obra (`stock_minimums`) são dados daqui, por cima do Sienge.
--
-- Nula no insumo criado à mão e no insumo importado antes desta migração (a importação "Buscar insumos do
-- Sienge" e a própria leitura da posição a preenchem). Única: um insumo do Sienge tem um cadastro só.
-- `sienge_code` (0061) continua sendo a chave da importação do cadastro pelo orçamento ("02.023.027").
--
-- `stock_movements` (0061) deixa de ser lida e fica como está: nada é apagado aqui.
-- Depende da 0061. Não reescreve commit_planning e pode ser rodada de novo.

-- A unicidade e a checagem vão na própria coluna: com `if not exists`, rodar de novo não cria nada em dobro.
alter table stock_items
  add column if not exists sienge_resource_id integer unique check (sienge_resource_id is null or sienge_resource_id > 0);

-- Mesmo contrato da 0061: RLS ligada sem política (o navegador não lê nada) e acesso só pelo servidor. A
-- coluna nova herda o grant da tabela; ele é repetido para a migração valer sozinha num banco refeito.
alter table stock_items enable row level security;
grant select, insert, update, delete on stock_items to service_role;

notify pgrst, 'reload schema';

-- ===== 0063_stock_exits.sql =====

-- Estoque (2.5), 30/11/2026: a SAÍDA bipada vira movimento de estoque no Sienge (`POST /stock-movements`).
-- O Obra 360 continua sem saldo próprio: esta tabela NÃO é movimentação nem entra em conta nenhuma. Ela
-- guarda o REGISTRO DO ENVIO de cada lote bipado, com dois papéis:
--   1. idempotência: `batch_id` nasce na tela junto com o lote e é a chave primária. A linha é inserida
--      ANTES do POST ao Sienge; de dois pedidos do mesmo lote, só um insere e só um posta. Reenviar um lote
--      já lançado não lança de novo;
--   2. auditoria: quem lançou, quando, o corpo enviado ao Sienge (`payload`) e as linhas do lote com o nome
--      de cada insumo (`lines`), o empreiteiro, o local e como o envio terminou.
--
-- `status`:
--   sending   reservado, POST em andamento (ou o processo caiu no meio: conferir no Sienge);
--   sent      o Sienge aceitou (201);
--   uncertain o Sienge não confirmou (rede, tempo esgotado, erro interno): conferir no Sienge antes de
--             qualquer novo envio; o Obra 360 não reenvia este lote sozinho;
--   refused   o Sienge recusou (regra de negócio, permissão): nada foi lançado e o lote pode ser reenviado.
--
-- `stock_movements` (0061) segue sem uso. Depende da 0061 (obras e locais já existem antes dela). Fica fora
-- do snapshot e do commit_planning; não reescreve commit_planning e pode ser rodada de novo.
create table if not exists stock_exits (
  batch_id text primary key check (length(batch_id) >= 8),
  work_id text not null references works(id) on delete cascade,
  cost_center_id integer not null check (cost_center_id > 0),
  movement_type_id integer not null check (movement_type_id > 0),
  movement_type_label text not null default '',
  document_id text not null check (length(trim(document_id)) > 0),
  movement_date date not null,
  status text not null check (status in ('sending', 'sent', 'uncertain', 'refused')),
  contractor text not null default '',
  local_id text references lob_locals(id) on delete set null,
  note text not null default '',
  payload jsonb not null,
  lines jsonb not null,
  sienge_status integer,
  error text not null default '',
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists stock_exits_work_created_idx on stock_exits (work_id, created_at);

-- Mesmo contrato das demais tabelas: RLS ligada sem política (o navegador não lê nada) e acesso só pelo
-- servidor. Grant explícito, porque no takt-hub a exposição automática de tabelas novas está desligada.
alter table stock_exits enable row level security;
grant select, insert, update, delete on stock_exits to service_role;

notify pgrst, 'reload schema';

-- ===== 0064_pending_card_tag.sql =====

-- Quadro de Restrições (aba 1.4), 01/12/2026: etiqueta obrigatória em toda restrição (pedido do usuário:
-- "crie a tag mat, mo, sst e método. permita filtrar por tags"). Uma etiqueta por card:
--   mat     material (compra, entrega, especificação);
--   mo      mão de obra (contratação, equipe, empreiteiro);
--   sst     segurança do trabalho;
--   metodo  método (projeto, definição técnica, sequência, procedimento).
--
-- A obrigação fica na aplicação (`planPendingCommand`: `create_card` sem etiqueta é recusado, `update_card`
-- troca mas não tira). A coluna aceita nulo de propósito: os cards criados antes desta migração não têm
-- etiqueta e não há como deduzir a certa; eles aparecem como "Sem etiqueta" até alguém escolher no card.
--
-- Só acrescenta uma coluna a `pending_cards` (0043): o código anterior grava sem ela e continua
-- funcionando, por isso esta migração vai ao banco ANTES da publicação. Fica fora do snapshot e do
-- commit_planning; não reescreve commit_planning e pode ser rodada de novo. O grant da 0043 vale para a
-- coluna nova.
alter table pending_cards add column if not exists tag text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pending_cards_tag_check') then
    alter table pending_cards
      add constraint pending_cards_tag_check check (tag is null or tag in ('mat', 'mo', 'sst', 'metodo'));
  end if;
end $$;

-- O filtro do quadro roda na tela, mas a contagem por etiqueta dos dashboards lê a obra inteira.
create index if not exists pending_cards_work_tag_idx on pending_cards (work_id, tag);

-- ===== 0065_drop_access_requests.sql =====

-- Entrada só pelo Portal Inteligência (01/12/2026, V1.6.1): o pedido de acesso próprio do Obra 360 saiu com
-- a tela de login. A tabela `access_requests` (0032, grant na 0033) ficou no banco sem uso, guardando nome,
-- e-mail e mensagem de quem pediu acesso. Na revisão do login único (01/12/2026), o Thiago (AIRON Labs)
-- sugeriu apagá-la: dado pessoal que ninguém vai usar não fica guardado.
--
-- Nenhum código lê nem grava a tabela desde a V1.6.1 (84092baa1615). A única referência era a conferência de
-- migrações (`migrations.ts`), que sai no mesmo commit desta migração. Por isso a ordem não importa: com o
-- código antigo no ar, a conferência mostraria "Pedidos de acesso" como pendente, sem efeito (não crítica).
-- Índice, RLS e grants saem junto com a tabela. Pode ser rodada de novo.
drop table if exists access_requests;

-- ===== 0066_presence_lists.sql =====

-- Lista de presença com a documentação (03/12/2026, Histograma 2.2, fase 1). O almoxarife marca quem está na obra no
-- turno (manhã ou tarde); a marca de cada pessoa vem do portal de documentação (app SST do Hub de Engenharia, lido
-- pelo servidor na consulta `sst_colaboradores_obra`); ele copia a mensagem pronta e cola no grupo da obra no WhatsApp.
-- O e-mail à responsável de SST sai só quando alguém que não está liberado aparece como liberado: pela marca trocada
-- à mão na tela, ou pelo texto mexido no grupo, que a VM do agente de WhatsApp lê e manda para cá.
--
-- Tabelas (todas fora do snapshot e do commit_planning, como o histograma da 0045):
--   presence_lists       uma lista por obra, dia e turno; `entries` é o rascunho inteiro (pessoas, empresa, função,
--                        marca do portal, marca à mão com motivo, autor e hora), no formato `PresenceEntry` de
--                        src/domain/presence.ts;
--   presence_copies      cada vez que o almoxarife copia a mensagem: o texto, o código do rodapé, as pessoas como
--                        estavam e as assinaturas das marcas à mão já avisadas por e-mail (não avisa duas vezes);
--   presence_groups      os grupos de WhatsApp das obras (lista fechada): a VM só consegue mandar texto destes;
--   presence_group_posts as listas que a VM viu nos grupos; o agendador do servidor confere e marca `processed_at`;
--   presence_vm_keys     o hash (sha256, hexadecimal) da chave da VM. A chave em si fica só na VM: esta migração não
--                        traz nenhuma; a linha é inserida à mão, fora do repositório.
--
-- A VM não tem a chave de serviço: chama a função `presence_report_group_post` com a chave pública (anon) mais a chave
-- dela. A função confere o hash, aceita só grupo da lista e texto de até 20.000 caracteres, e não lê nada de volta.
--
-- `headcount_entries.origin` ganha 'lista': as linhas da Folha do dia escritas pela lista (decisão de 03/12/2026: a
-- lista da manhã, ou a da tarde sem a da manhã, preenche o histograma; os bloqueados contam).
--
-- Excluir a obra leva tudo junto. Pode ser rodada de novo.

create table if not exists presence_lists (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  day date not null,
  shift text not null check (shift in ('manha', 'tarde')),
  entries jsonb not null default '[]'::jsonb check (jsonb_typeof(entries) = 'array'),
  portal_read_at timestamptz,
  created_by text not null,
  updated_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (work_id, day, shift)
);
create index if not exists presence_lists_work_day_idx on presence_lists (work_id, day);

create table if not exists presence_copies (
  id text primary key,
  list_id text not null references presence_lists(id) on delete cascade,
  copied_at timestamptz not null default now(),
  copied_by text not null,
  code text not null check (length(code) between 6 and 20),
  message text not null check (length(message) <= 30000),
  entries jsonb not null check (jsonb_typeof(entries) = 'array'),
  flagged jsonb not null default '[]'::jsonb check (jsonb_typeof(flagged) = 'array'),
  corrected boolean not null default false,
  emailed integer not null default 0
);
create index if not exists presence_copies_list_idx on presence_copies (list_id, copied_at);
create index if not exists presence_copies_code_idx on presence_copies (code);

create table if not exists presence_groups (
  group_jid text primary key check (group_jid like '%@g.us'),
  work_id text not null references works(id) on delete cascade,
  label text not null
);

create table if not exists presence_group_posts (
  id text primary key default gen_random_uuid()::text,
  message_id text not null unique check (length(message_id) between 1 and 200),
  group_jid text not null references presence_groups(group_jid) on delete cascade,
  work_id text not null references works(id) on delete cascade,
  author text not null default '',
  posted_at timestamptz not null,
  body text not null check (length(body) between 1 and 20000),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  list_id text references presence_lists(id) on delete set null,
  result jsonb,
  emailed integer not null default 0
);
create index if not exists presence_group_posts_pending_idx on presence_group_posts (received_at) where processed_at is null;
create index if not exists presence_group_posts_work_idx on presence_group_posts (work_id, posted_at);

create table if not exists presence_vm_keys (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  label text not null,
  created_at timestamptz not null default now()
);

-- Os grupos das obras (conferidos no WhatsApp em 03/12/2026). Obra que não existir neste banco fica de fora.
insert into presence_groups (group_jid, work_id, label)
select g.jid, w.id, g.label
from (values
  ('120363306663337128@g.us', 'MZN', 'Grupo MZN - OBRA'),
  ('120363063867728641@g.us', 'BLT', 'Grupo BLT - Obra'),
  ('120363403699799833@g.us', 'TAU', 'Grupo TAUÁ - OBRA'),
  ('120363418791415635@g.us', 'ATM', 'Grupo ATR ATM - OBRA'),
  ('120363220875311602@g.us', 'ESZ', 'Grupo ATR ESZ - Obra'),
  ('120363408781287775@g.us', 'BRZ', 'Grupo Brizz - Obra')
) as g(jid, code, label)
join works w on w.code = g.code
on conflict (group_jid) do nothing;

-- A VM entrega o texto de uma lista vista no grupo. Devolve 'ok', 'repetida', 'grupo_fora_da_lista' ou
-- 'texto_invalido'; chave errada é erro (28000). SECURITY DEFINER com search_path fixo; não devolve dado nenhum.
create or replace function presence_report_group_post(
  p_key text,
  p_message_id text,
  p_group text,
  p_author text,
  p_posted_at timestamptz,
  p_body text
) returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_work text;
  v_inserted integer;
begin
  if p_key is null or length(p_key) < 32
     or not exists (select 1 from presence_vm_keys where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex')) then
    raise exception 'nao_autorizado' using errcode = '28000';
  end if;
  select work_id into v_work from presence_groups where group_jid = p_group;
  if v_work is null then
    return 'grupo_fora_da_lista';
  end if;
  if p_message_id is null or length(p_message_id) not between 1 and 200
     or p_body is null or length(p_body) not between 1 and 20000 or p_posted_at is null then
    return 'texto_invalido';
  end if;
  insert into presence_group_posts (message_id, group_jid, work_id, author, posted_at, body)
  values (p_message_id, p_group, v_work, left(coalesce(p_author, ''), 120), p_posted_at, p_body)
  on conflict (message_id) do nothing;
  get diagnostics v_inserted = row_count;
  return case when v_inserted > 0 then 'ok' else 'repetida' end;
end;
$$;
revoke all on function presence_report_group_post(text, text, text, text, timestamptz, text) from public;
grant execute on function presence_report_group_post(text, text, text, text, timestamptz, text) to anon, service_role;

-- A Folha do dia aceita as linhas escritas pela lista de presença.
alter table headcount_entries drop constraint if exists headcount_entries_origin_check;
alter table headcount_entries add constraint headcount_entries_origin_check check (origin in ('app', 'planilha', 'lista'));

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. Grant explícito, porque no
-- takt-hub a exposição automática de tabelas novas está desligada. A VM só usa a função acima.
alter table presence_lists enable row level security;
alter table presence_copies enable row level security;
alter table presence_groups enable row level security;
alter table presence_group_posts enable row level security;
alter table presence_vm_keys enable row level security;
grant select, insert, update, delete on presence_lists to service_role;
grant select, insert, update, delete on presence_copies to service_role;
grant select, insert, update, delete on presence_groups to service_role;
grant select, insert, update, delete on presence_group_posts to service_role;
grant select, insert, update, delete on presence_vm_keys to service_role;

notify pgrst, 'reload schema';

-- ===== 0067_sienge_accounts.sql =====

-- Contas do Sienge (05/12/2026). O Tauá vive no Sienge da Dreamis, outra base do Sienge (subdomínio `dreamis`), com
-- outro usuário de API e outros códigos: o empreendimento 1 da Dreamis não é o empreendimento 1 da ATR, e o insumo 2
-- da Dreamis (Pedreiro) não é o insumo 2 da ATR. Esta migração põe a conta em tudo que guarda código do Sienge:
--
--   work_settings.sienge_account   de qual Sienge é a obra ('atr' para todas as que já existiam);
--   daily_reports.sienge_account   em qual Sienge o diário foi enviado (a exclusão pela reabertura usa esta, não a da
--                                  obra, que pode ter mudado depois do envio);
--   profiles.sienge_user_codes     o login de cada pessoa nos Sienges que não são o da ATR ({"dreamis": "ALICE.TAKT"});
--                                  o da ATR continua em `sienge_user_code` (0059);
--   sienge_crew_links              a conta da ligação. Na ATR a ligação é empresa → tipo de equipe; na Dreamis, que
--                                  manda mão de obra por insumo, é função → insumo de mão de obra (`company_key` guarda
--                                  a função normalizada e `crew_type_id`, o código do insumo); a conta entra na chave
--                                  na 0068;
--   stock_items                    a conta do insumo do Sienge; (conta, insumo) e (conta, código do orçamento) passam
--                                  a ser as únicas na 0068. O nome continua único na empresa inteira.
--
-- Tudo nasce 'atr': nada muda para as obras que já existiam. Pode ser rodada de novo.
--
-- Só ACRESCENTA (colunas com padrão e checks), para valer com a versão no ar e com a nova (PUBLICAR.md): é aplicada
-- antes de publicar. A troca das chaves (a conta entrando na chave de `sienge_crew_links` e nas únicas do estoque) é
-- a 0068, aplicada depois que a versão nova estiver no ar: a versão anterior grava o estoque pela única de uma coluna.

alter table work_settings add column if not exists sienge_account text not null default 'atr';
alter table daily_reports add column if not exists sienge_account text not null default 'atr';
alter table profiles add column if not exists sienge_user_codes jsonb not null default '{}'::jsonb;
alter table sienge_crew_links add column if not exists sienge_account text not null default 'atr';
alter table stock_items add column if not exists sienge_account text not null default 'atr';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'work_settings_sienge_account_check') then
    alter table work_settings add constraint work_settings_sienge_account_check check (sienge_account in ('atr', 'dreamis'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'daily_reports_sienge_account_check') then
    alter table daily_reports add constraint daily_reports_sienge_account_check check (sienge_account in ('atr', 'dreamis'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sienge_crew_links_sienge_account_check') then
    alter table sienge_crew_links add constraint sienge_crew_links_sienge_account_check check (sienge_account in ('atr', 'dreamis'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stock_items_sienge_account_check') then
    alter table stock_items add constraint stock_items_sienge_account_check check (sienge_account in ('atr', 'dreamis'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_sienge_user_codes_object') then
    alter table profiles add constraint profiles_sienge_user_codes_object check (jsonb_typeof(sienge_user_codes) = 'object');
  end if;
end $$;

-- As colunas novas herdam o grant das tabelas; ele é repetido para a migração valer sozinha num banco refeito.
grant select, insert, update, delete on work_settings, daily_reports, sienge_crew_links, stock_items to service_role;
grant select, update on profiles to service_role;

notify pgrst, 'reload schema';

-- ===== 0068_sienge_account_keys.sql =====

-- Contas do Sienge, parte 2 (05/12/2026): a conta entra nas CHAVES. Vem depois da 0067, que só acrescentou as
-- colunas, e é aplicada DEPOIS que a versão que conhece as contas estiver no ar (PUBLICAR.md: migração que tira uma
-- restrição vai numa segunda etapa). A versão anterior grava o cadastro do estoque com `on conflict
-- (sienge_resource_id)`, que deixa de existir aqui; a nova tenta (conta, insumo) e, sem esta migração, volta à
-- antiga para a ATR.
--
--   sienge_crew_links  chave (conta, empresa ou função): a mesma chave pode existir na ATR (empresa) e na Dreamis
--                      (função);
--   stock_items        únicas (conta, insumo) e (conta, código do orçamento) no lugar das de uma coluna (0061 e
--                      0062): o insumo 2 da Dreamis (Pedreiro) não é o insumo 2 da ATR.
--
-- Pode ser rodada de novo.

do $$
begin
  -- Só troca enquanto a chave ainda for de uma coluna.
  if exists (
    select 1 from pg_constraint
    where conname = 'sienge_crew_links_pkey' and conrelid = 'sienge_crew_links'::regclass and array_length(conkey, 1) = 1
  ) then
    alter table sienge_crew_links drop constraint sienge_crew_links_pkey;
    alter table sienge_crew_links add constraint sienge_crew_links_pkey primary key (sienge_account, company_key);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'stock_items_account_resource_key') then
    alter table stock_items add constraint stock_items_account_resource_key unique (sienge_account, sienge_resource_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stock_items_account_code_key') then
    alter table stock_items add constraint stock_items_account_code_key unique (sienge_account, sienge_code);
  end if;
  alter table stock_items drop constraint if exists stock_items_sienge_resource_id_key;
  alter table stock_items drop constraint if exists stock_items_sienge_code_key;
end $$;

notify pgrst, 'reload schema';

-- ===== 0069_stock_entries.sql =====

-- Estoque (2.5), 07/12/2026: ENTRADA DE NOTA. O almoxarife bipa a chave da NF-e, o Obra 360 confronta a nota com
-- os pedidos de compra do fornecedor na obra e, batendo, lança a nota de compra no Sienge ligada às entregas do
-- pedido (é essa ligação que dá a entrada no estoque do Sienge). Não batendo, nada vai ao Sienge e "Avisar o
-- Suprimentos" grava a divergência e manda o e-mail.
--
-- Como na saída (0063), o Obra 360 continua SEM SALDO PRÓPRIO: esta tabela NÃO é movimentação nem entra em conta
-- nenhuma de posição (a posição é sempre lida do Sienge). Ela guarda UMA LINHA POR TENTATIVA de salvar ou de
-- avisar, com dois papéis:
--   1. idempotência: `id` nasce na tela a cada tentativa e é a chave primária. A linha é inserida ANTES das duas
--      gravações no Sienge; de dois pedidos com o mesmo id, só um insere e só um lança. A tela que reenvia o
--      mesmo id depois de uma falha de rede recebe o resultado guardado, sem lançar de novo;
--   2. auditoria: quem conferiu, quando, a nota (chave, número, série, emissão, fornecedor), os pedidos, as
--      linhas do confronto com o erro de cada uma (`lines`), o corpo enviado ao Sienge (`payload`), o número
--      interno da nota de compra criada (`invoice_sequential`) e como terminou. Alimenta também os indicadores
--      (Dashboard geral, aba 0, resumo semanal e Claudia).
--
-- `status`:
--   divergent o confronto não bateu: nada foi ao Sienge; a linha é o registro do aviso ao Suprimentos
--             (`notified_at` diz quando o e-mail entrou na fila);
--   sending   reservado, lançamento em andamento (ou o processo caiu no meio: conferir no Sienge). Passados 15
--             minutos sem resposta o servidor troca para `failed` na próxima leitura da chave;
--   launched  o Sienge criou a nota de compra e aceitou os itens: a entrada está no estoque do Sienge;
--   failed    o Sienge não confirmou, ou criou o cabeçalho e recusou os itens: conferir no Sienge antes de
--             qualquer nova tentativa; o Obra 360 não tenta de novo sozinho;
--   refused   o Sienge recusou logo no cabeçalho (regra de negócio, permissão): nada foi criado lá.
--
-- Por que o índice da chave da NF-e é PARCIAL (`stock_entries_nfe_key_active_idx`): a mesma nota pode ter várias
-- linhas (avisada duas vezes, recusada e depois lançada), então a chave não pode ser única na tabela inteira. O
-- que não pode acontecer é a mesma nota lançada ou em lançamento duas vezes ao mesmo tempo, e é só isso que o
-- índice trava (`sending` e `launched`). Uma divergente, falha ou recusada não bloqueia nova tentativa: nesses
-- casos quem decide se a nota já entrou é a conferência no Sienge (nota de compra repetida do fornecedor).
--
-- A conta do Sienge (`sienge_account`, mesmo domínio da 0067) diz em qual Sienge valem o centro de custo, a
-- empresa, o fornecedor, os pedidos e o número da nota de compra: os da Dreamis (Tauá) não são os da ATR.
--
-- Só ACRESCENTA (tabela nova, fora do snapshot e do commit_planning), então vale com a versão no ar e com a
-- nova (PUBLICAR.md). Depende da 0001 (obras). Pode ser rodada de novo.
create table if not exists stock_entries (
  id text primary key check (length(id) >= 8),
  work_id text not null references works(id) on delete cascade,
  sienge_account text not null default 'atr' check (sienge_account in ('atr', 'dreamis')),
  cost_center_id integer not null check (cost_center_id > 0),
  company_id integer,
  nfe_key text not null check (nfe_key ~ '^[0-9]{44}$'),
  nfe_number integer not null,
  nfe_series integer not null,
  issue_date date,
  supplier_id integer,
  supplier_cnpj text not null default '',
  supplier_name text not null default '',
  purchase_order_ids integer[] not null default '{}',
  total numeric(14, 2) not null default 0,
  status text not null check (status in ('divergent', 'sending', 'launched', 'failed', 'refused')),
  lines jsonb not null default '[]'::jsonb,
  failing integer not null default 0,
  invoice_sequential integer,
  payload jsonb,
  sienge_status integer,
  error text not null default '',
  notified_at timestamptz,
  created_by text not null,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A visão "Entradas" da obra (da mais nova para a mais antiga) e os indicadores por período.
create index if not exists stock_entries_work_created_idx on stock_entries (work_id, created_at desc);
-- A conferência da nota repetida (regra 4) procura pela chave em qualquer situação.
create index if not exists stock_entries_nfe_key_idx on stock_entries (nfe_key);
-- A trava: no máximo uma linha lançada ou em lançamento por nota (ver o cabeçalho).
create unique index if not exists stock_entries_nfe_key_active_idx on stock_entries (nfe_key) where status in ('sending', 'launched');

-- Mesmo contrato das demais tabelas: RLS ligada sem política (o navegador não lê nada) e acesso só pelo
-- servidor. Grant explícito, porque no takt-hub a exposição automática de tabelas novas está desligada.
alter table stock_entries enable row level security;
grant select, insert, update, delete on stock_entries to service_role;

notify pgrst, 'reload schema';

-- ===== 0070_sienge_daily_mode.sql =====

-- Diário de Obra (2.4), 08/12/2026: MODO DA MÃO DE OBRA POR OBRA. Até aqui o modo vinha só da conta do Sienge
-- (`SIENGE_DAILY_MODE`): na ATR a mão de obra vai por EMPRESA, como tipo de equipe (`crewTypeId`); na Dreamis
-- (Tauá), por FUNÇÃO, como insumo de mão de obra do orçamento da obra (`resourceId`). O Brizz, obra da ATR, lança
-- os diários à mão no Sienge por insumo ("Pessoal / Carpinteiro", "Pessoal / Servente I"), e o diário enviado pelo
-- Obra 360 saía só com "ATR" (as empreiteiras não têm tipo de equipe). Esta coluna deixa o administrador escolher o
-- modo da mão de obra de cada obra, em Configurações da obra, junto com o empreendimento do Sienge:
--
--   work_settings.sienge_daily_mode   'type' (por empresa, tipo de equipe), 'resource' (por função, insumo de mão de
--                                     obra do orçamento) ou NULO = o padrão da conta da obra, como era.
--
-- O equipamento continua pelo padrão da conta (tipo de equipamento na ATR, insumo na Dreamis): o orçamento das obras
-- da ATR não tem insumos de equipamento e o Sienge da Dreamis não tem tipos. As ligações função → insumo ficam em
-- `sienge_crew_links`, com a conta da obra (na ATR convivem com as ligações empresa → tipo de equipe; as chaves são
-- nomes normalizados e não se confundem na prática).
--
-- Só ACRESCENTA (coluna nula com check): vale com a versão no ar e com a nova. Pode ser rodada de novo.

alter table work_settings add column if not exists sienge_daily_mode text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'work_settings_sienge_daily_mode_check') then
    alter table work_settings add constraint work_settings_sienge_daily_mode_check check (sienge_daily_mode in ('type', 'resource'));
  end if;
end $$;

-- A coluna nova herda o grant da tabela; repetido para a migração valer sozinha num banco refeito.
grant select, insert, update, delete on work_settings to service_role;

notify pgrst, 'reload schema';

-- ===== 0071_purchase_packages.sql =====

-- Central de compras, fase 1 (09/12/2026, proposta da Giovanna / Suprimentos de 08/12, modelo aprovado
-- "Central de compras · fase 1"): a aba "Compras" do Dashboard geral lista as compras previstas de todas as
-- obras a partir da Linha de Balanço e cruza com os cards do Quadro de Restrições. Três coisas no banco:
--
--   purchase_packages      cadastro ÚNICO (sem obra) dos pacotes de compra que o Suprimentos cota: nome,
--                          etiqueta (mat = material, eqp = equipamento comprado ou locado), lead time padrão
--                          em DIAS ÚTEIS, palavras para a sugestão automática e ativo.
--   lob_service_packages   ligação serviço da Linha de Balanço × pacote, POR OBRA, com lead time próprio
--                          (nulo = o padrão do pacote). Um serviço pode ter nenhum, um ou vários pacotes.
--   lob_services.no_purchase  "não precisa de compra": o serviço sai da conta dos "sem pacote".
--   pending_cards.package_id  o pacote do card da compra; o check da etiqueta ganha 'eqp'.
--
-- Fica FORA do snapshot e do commit_planning, como as tabelas da 0038 e da 0043. Só ACRESCENTA (tabelas,
-- colunas com padrão ou nulas, índice) e alarga o check da etiqueta: vale com a versão no ar (que nunca grava
-- 'eqp' nem package_id) e com a nova. Sem esta migração a aba Compras responde "indisponível", o quadro segue
-- lendo e só a gravação do card avisa que falta a migração. Pode ser rodada de novo.
--
-- Exclusão de obra: `on delete cascade` a partir de works, então o delete_work da 0037 leva as ligações
-- junto. Excluir um serviço da Linha de Balanço leva as ligações dele. O pacote não se exclui: desativa
-- (`active = false`), e as ligações que já tem continuam valendo (regra 2 do modelo).

create table if not exists purchase_packages (
  id text primary key,
  name text not null check (length(trim(name)) > 0),
  tag text not null check (tag in ('mat', 'eqp')),
  -- Lead time padrão em dias úteis, o mesmo teto do card do quadro (PENDING_LIMITS.leadTime).
  lead_time_days integer not null default 0 check (lead_time_days between 0 and 999),
  -- Palavras separadas por vírgula que, achadas no nome do serviço, sugerem este pacote.
  keywords text not null default '',
  active boolean not null default true,
  order_index integer not null default 0,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_by text not null,
  updated_at timestamptz not null default now()
);
-- Dois pacotes não podem ter o mesmo nome (sem diferença de maiúsculas).
create unique index if not exists purchase_packages_name_idx on purchase_packages (lower(name));

create table if not exists lob_service_packages (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  service_id text not null references lob_services(id) on delete cascade,
  package_id text not null references purchase_packages(id),
  -- Lead time desta ligação em dias úteis; nulo = o padrão do pacote.
  lead_time_days integer check (lead_time_days between 0 and 999),
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (service_id, package_id)
);
create index if not exists lob_service_packages_work_idx on lob_service_packages (work_id);
create index if not exists lob_service_packages_package_idx on lob_service_packages (package_id);

alter table lob_services add column if not exists no_purchase boolean not null default false;

alter table pending_cards add column if not exists package_id text references purchase_packages(id) on delete set null;
create index if not exists pending_cards_package_idx on pending_cards (package_id);

-- A etiqueta ganha 'eqp' (equipamento). O check da 0064 é refeito só mais largo: nenhuma linha existente
-- deixa de valer e a versão no ar continua gravando as quatro etiquetas de antes.
alter table pending_cards drop constraint if exists pending_cards_tag_check;
alter table pending_cards
  add constraint pending_cards_tag_check check (tag is null or tag in ('mat', 'mo', 'sst', 'metodo', 'eqp'));

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. O grant é
-- explícito porque no projeto takt-hub a exposição automática de tabelas novas está desligada; as colunas
-- novas herdam o grant das tabelas (repetido para a migração valer sozinha num banco refeito).
alter table purchase_packages enable row level security;
alter table lob_service_packages enable row level security;
grant select, insert, update, delete on purchase_packages, lob_service_packages to service_role;
grant select, insert, update, delete on lob_services, pending_cards to service_role;

comment on table purchase_packages is 'Central de compras (0071): pacotes de compra do Suprimentos, cadastro único, lead time em dias úteis.';
comment on table lob_service_packages is 'Central de compras (0071): pacote(s) de compra de cada serviço da Linha de Balanço, por obra.';

notify pgrst, 'reload schema';

-- ===== 0072_commitment_fvs_nc.sql =====

-- NC da FVS na linha do curto prazo (09/12/2026): o painel "NCs da FVS" da planilha da semana leva uma não
-- conformidade aberta da FVS para a semana como linha comum, e a linha guarda o id da NC na FVS (fvs_nc_id).
-- Com ele a tela diz "na semana N" no painel, não repete a NC na mesma semana da obra (o servidor confere) e
-- mostra a situação lida da FVS na linha. É texto sem chave estrangeira: a NC vive no banco da FVS (Hub de
-- Engenharia), não neste. Coluna nova numa tabela que já existe: o grant da tabela cobre. commit_planning é
-- reescrita por inteiro (cópia da 0039 com fvs_nc_id no upsert de weekly_commitments). Pode ser rodada de novo.
--
-- Aplique ANTES de publicar o código: sem ela a função antiga ignora o campo e a ligação não fica gravada
-- (a linha nasce, mas sem "na semana N" e sem a situação da FVS depois de recarregar).
alter table weekly_commitments add column if not exists fvs_nc_id text;
create index if not exists weekly_commitments_fvs_nc_id_idx on weekly_commitments (fvs_nc_id) where fvs_nc_id is not null;

create or replace function commit_planning(p_expected_version bigint, p_payload jsonb, p_deletes jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current bigint;
begin
  select version into v_current from planning_meta where id = 1 for update;

  if v_current <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_payload->'plan_tasks') j
    join medium_term_plans p on p.id=j->>'plan_id' and p.frozen_at is not null
    where not exists (select 1 from plan_tasks t where t.id=j->>'id')
  ) or exists (
    select 1 from jsonb_array_elements(p_payload->'plan_dependencies') j
    join plan_tasks t on t.id=j->>'successor_id'
    join medium_term_plans p on p.id=t.plan_id and p.frozen_at is not null
    where not exists (select 1 from plan_dependencies d where d.id=j->>'id')
  ) then raise exception 'Linha de base é imutável'; end if;

  -- Children before parents, so FKs never block the delete.
  delete from activity_dependencies where id in (select jsonb_array_elements_text(p_deletes->'activity_dependencies'));
  delete from activity_dependencies where predecessor_id in (select jsonb_array_elements_text(p_deletes->'activities'))
     or successor_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from progress_entries where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from weekly_commitments where activity_id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from terminality_criteria where id in (select jsonb_array_elements_text(p_deletes->'terminality_criteria'));
  delete from pending_items where id in (select jsonb_array_elements_text(p_deletes->'pending_items'));
  delete from restrictions where id in (select jsonb_array_elements_text(p_deletes->'restrictions'));
  delete from activities where id in (select jsonb_array_elements_text(p_deletes->'activities'));
  delete from wagons where id in (select jsonb_array_elements_text(p_deletes->'wagons'));
  -- A planilha e o cadastro de equipes agora aceitam exclusão. O compromisso sai antes da
  -- equipe, e a equipe depois das atividades, por causa das chaves estrangeiras.
  delete from plan_dependencies where id in (select jsonb_array_elements_text(p_deletes->'plan_dependencies'));
  delete from plan_tasks where id in (select jsonb_array_elements_text(p_deletes->'plan_tasks'));
  delete from medium_term_plans where id in (select jsonb_array_elements_text(p_deletes->'medium_term_plans'));
  delete from weekly_commitments where id in (select jsonb_array_elements_text(p_deletes->'weekly_commitments'));
  delete from teams where id in (select jsonb_array_elements_text(p_deletes->'teams'));
  -- Regras de vínculo não têm filhos, então a ordem aqui é indiferente.
  delete from link_rules where id in (select jsonb_array_elements_text(p_deletes->'link_rules'));

  insert into works (id, created_at, updated_at, name, code, description, active, prevision_project_id)
  select id, created_at, updated_at, name, code, description, active, prevision_project_id
  from jsonb_to_recordset(p_payload->'works') as t(
    id text, created_at timestamptz, updated_at timestamptz, name text, code text,
    description text, active boolean, prevision_project_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, code = excluded.code,
    description = excluded.description, active = excluded.active,
    prevision_project_id = excluded.prevision_project_id;

  insert into locations (id, created_at, updated_at, work_id, name, code, parent_id)
  select id, created_at, updated_at, work_id, name, code, parent_id
  from jsonb_to_recordset(p_payload->'locations') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    code text, parent_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    code = excluded.code, parent_id = excluded.parent_id;

  insert into teams (id, created_at, updated_at, work_id, company, name, weekly_capacity)
  select id, created_at, updated_at, work_id, company, name, weekly_capacity
  from jsonb_to_recordset(p_payload->'teams') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, company text,
    name text, weekly_capacity integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, company = excluded.company,
    name = excluded.name, weekly_capacity = excluded.weekly_capacity;

  insert into baselines (id, created_at, updated_at, work_id, name, created_by, wagons, activities)
  select id, created_at, updated_at, work_id, name, created_by, wagons, activities
  from jsonb_to_recordset(p_payload->'baselines') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    created_by text, wagons jsonb, activities jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    created_by = excluded.created_by, wagons = excluded.wagons, activities = excluded.activities;

  insert into ifc_models (id, created_at, updated_at, work_id, name, discipline)
  select id, created_at, updated_at, work_id, name, discipline
  from jsonb_to_recordset(p_payload->'ifc_models') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    discipline text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    discipline = excluded.discipline;

  insert into ifc_model_versions (id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count)
  select id, created_at, updated_at, model_id, version, file_name, file_size, storage_path, uploaded_by, storeys, element_count
  from jsonb_to_recordset(p_payload->'ifc_model_versions') as t(
    id text, created_at timestamptz, updated_at timestamptz, model_id text, version integer,
    file_name text, file_size bigint, storage_path text, uploaded_by text,
    storeys text[], element_count integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, model_id = excluded.model_id, version = excluded.version,
    file_name = excluded.file_name, file_size = excluded.file_size,
    storage_path = excluded.storage_path, uploaded_by = excluded.uploaded_by,
    storeys = excluded.storeys, element_count = excluded.element_count;

  insert into link_rules (id, created_at, updated_at, work_id, order_index, service_name, criteria)
  select id, created_at, updated_at, work_id, order_index, service_name, criteria
  from jsonb_to_recordset(p_payload->'link_rules') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text,
    order_index integer, service_name text, criteria jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id,
    order_index = excluded.order_index, service_name = excluded.service_name,
    criteria = excluded.criteria;

  insert into production_sequences (id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date)
  select id, created_at, updated_at, work_id, name, default_takt_days, calendar, start_date
  from jsonb_to_recordset(p_payload->'production_sequences') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, name text,
    default_takt_days integer, calendar text, start_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, name = excluded.name,
    default_takt_days = excluded.default_takt_days, calendar = excluded.calendar,
    start_date = excluded.start_date;

  insert into wagons (id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids)
  select id, created_at, updated_at, sequence_id, number, predecessor_id, planned_start, planned_end, takt_days, actual_start, responsible_ids
  from jsonb_to_recordset(p_payload->'wagons') as t(
    id text, created_at timestamptz, updated_at timestamptz, sequence_id text, number integer,
    predecessor_id text, planned_start date, planned_end date, takt_days integer,
    actual_start date, responsible_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, sequence_id = excluded.sequence_id, number = excluded.number,
    predecessor_id = excluded.predecessor_id, planned_start = excluded.planned_start,
    planned_end = excluded.planned_end, takt_days = excluded.takt_days,
    actual_start = excluded.actual_start, responsible_ids = excluded.responsible_ids;

  insert into activities (id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes)
  select id, created_at, updated_at, wagon_id, name, location_id, responsible_id, planned_start, planned_end, progress, status, weight, mandatory, origin, prevision_external_id, team_id, notes
  from jsonb_to_recordset(p_payload->'activities') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, name text,
    location_id text, responsible_id text, planned_start date, planned_end date,
    progress numeric, status text, weight numeric, mandatory boolean, origin text,
    prevision_external_id text, team_id text, notes text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, name = excluded.name,
    location_id = excluded.location_id, responsible_id = excluded.responsible_id,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    progress = excluded.progress, status = excluded.status, weight = excluded.weight,
    mandatory = excluded.mandatory, origin = excluded.origin,
    prevision_external_id = excluded.prevision_external_id, team_id = excluded.team_id,
    notes = excluded.notes;

  insert into activity_dependencies (id, created_at, updated_at, predecessor_id, successor_id)
  select id, created_at, updated_at, predecessor_id, successor_id
  from jsonb_to_recordset(p_payload->'activity_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id;

  insert into medium_term_plans (id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by, schedule_meta)
  select id, created_at, updated_at, work_id, month, name, baseline_of, frozen_at, created_by, schedule_meta
  from jsonb_to_recordset(p_payload->'medium_term_plans') as t(
    id text, created_at timestamptz, updated_at timestamptz, work_id text, month text, name text,
    baseline_of text, frozen_at timestamptz, created_by text, schedule_meta jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, work_id = excluded.work_id, month = excluded.month,
    name = excluded.name, baseline_of = excluded.baseline_of, frozen_at = excluded.frozen_at,
    created_by = excluded.created_by, schedule_meta = excluded.schedule_meta;

  insert into plan_tasks (id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level, schedule_meta)
  select id, created_at, updated_at, plan_id, name, planned_start, planned_end, team_id, activity_id, notes, progress, order_index, level, schedule_meta
  from jsonb_to_recordset(p_payload->'plan_tasks') as t(
    id text, created_at timestamptz, updated_at timestamptz, plan_id text, name text,
    planned_start date, planned_end date, team_id text, activity_id text, notes text,
    progress numeric, order_index integer, level integer, schedule_meta jsonb
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, plan_id = excluded.plan_id, name = excluded.name,
    planned_start = excluded.planned_start, planned_end = excluded.planned_end,
    team_id = excluded.team_id, activity_id = excluded.activity_id, notes = excluded.notes,
    progress = excluded.progress, order_index = excluded.order_index, level = excluded.level, schedule_meta = excluded.schedule_meta;

  insert into plan_dependencies (id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business)
  select id, created_at, updated_at, predecessor_id, successor_id, link_type, lag_days, lag_business
  from jsonb_to_recordset(p_payload->'plan_dependencies') as t(
    id text, created_at timestamptz, updated_at timestamptz, predecessor_id text, successor_id text,
    link_type text, lag_days integer, lag_business boolean
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, predecessor_id = excluded.predecessor_id,
    successor_id = excluded.successor_id, link_type = excluded.link_type,
    lag_days = excluded.lag_days, lag_business = excluded.lag_business;

  insert into progress_entries (id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by)
  select id, created_at, updated_at, activity_id, recorded_date, progress, recorded_by
  from jsonb_to_recordset(p_payload->'progress_entries') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text,
    recorded_date date, progress numeric, recorded_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    recorded_date = excluded.recorded_date, progress = excluded.progress,
    recorded_by = excluded.recorded_by;

  insert into weekly_commitments (id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name, order_index, local_id, fvs_nc_id)
  select id, created_at, updated_at, activity_id, week_start, week_end, responsible_id, team_id, start_date, end_date, supplier, fulfilled, cause, justification, recorded_at, recorded_by, work_id, name, order_index, local_id, fvs_nc_id
  from jsonb_to_recordset(p_payload->'weekly_commitments') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, week_start date,
    week_end date, responsible_id text, team_id text, start_date date, end_date date, work_id text, name text,
    supplier text, fulfilled boolean, cause text, justification text,
    recorded_at timestamptz, recorded_by text, order_index integer, local_id text, fvs_nc_id text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    week_start = excluded.week_start, week_end = excluded.week_end,
    responsible_id = excluded.responsible_id, team_id = excluded.team_id,
    start_date = excluded.start_date, end_date = excluded.end_date, supplier = excluded.supplier,
    fulfilled = excluded.fulfilled, cause = excluded.cause, justification = excluded.justification,
    recorded_at = excluded.recorded_at, recorded_by = excluded.recorded_by,
    work_id = excluded.work_id, name = excluded.name, order_index = excluded.order_index, local_id = excluded.local_id,
    fvs_nc_id = excluded.fvs_nc_id;

  insert into terminality_criteria (id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by)
  select id, created_at, updated_at, activity_id, description, mandatory, fulfilled, confirmed_at, confirmed_by
  from jsonb_to_recordset(p_payload->'terminality_criteria') as t(
    id text, created_at timestamptz, updated_at timestamptz, activity_id text, description text,
    mandatory boolean, fulfilled boolean, confirmed_at timestamptz, confirmed_by text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, activity_id = excluded.activity_id,
    description = excluded.description, mandatory = excluded.mandatory,
    fulfilled = excluded.fulfilled, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by;

  insert into pending_items (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_terminality, resolved_at, resolution
  from jsonb_to_recordset(p_payload->'pending_items') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_terminality boolean, resolved_at timestamptz, resolution text
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_terminality = excluded.blocks_terminality, resolved_at = excluded.resolved_at,
    resolution = excluded.resolution;

  insert into restrictions (id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days)
  select id, created_at, updated_at, wagon_id, activity_id, description, responsible_id, due_date, status, blocks_execution, blocks_terminality, resolved_at, resolution, board_status, lead_time_days
  from jsonb_to_recordset(p_payload->'restrictions') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, activity_id text,
    description text, responsible_id text, due_date date, status text,
    blocks_execution boolean, blocks_terminality boolean, resolved_at timestamptz, resolution text,
    board_status text, lead_time_days integer
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, activity_id = excluded.activity_id,
    description = excluded.description, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date, status = excluded.status,
    blocks_execution = excluded.blocks_execution, blocks_terminality = excluded.blocks_terminality,
    resolved_at = excluded.resolved_at, resolution = excluded.resolution,
    board_status = excluded.board_status, lead_time_days = excluded.lead_time_days;

  insert into releases (id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids)
  select id, created_at, updated_at, wagon_id, predecessor_id, type, justification, authorized_by, regularization_responsible_id, due_date, released_at, accepted_pending_ids, acknowledged_debt_ids
  from jsonb_to_recordset(p_payload->'releases') as t(
    id text, created_at timestamptz, updated_at timestamptz, wagon_id text, predecessor_id text,
    type text, justification text, authorized_by text, regularization_responsible_id text,
    due_date date, released_at timestamptz, accepted_pending_ids text[], acknowledged_debt_ids text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, wagon_id = excluded.wagon_id, predecessor_id = excluded.predecessor_id,
    type = excluded.type, justification = excluded.justification, authorized_by = excluded.authorized_by,
    regularization_responsible_id = excluded.regularization_responsible_id, due_date = excluded.due_date,
    released_at = excluded.released_at, accepted_pending_ids = excluded.accepted_pending_ids,
    acknowledged_debt_ids = excluded.acknowledged_debt_ids;

  insert into terminality_debts (id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date)
  select id, created_at, updated_at, pending_item_id, release_id, responsible_id, due_date
  from jsonb_to_recordset(p_payload->'terminality_debts') as t(
    id text, created_at timestamptz, updated_at timestamptz, pending_item_id text,
    release_id text, responsible_id text, due_date date
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, pending_item_id = excluded.pending_item_id,
    release_id = excluded.release_id, responsible_id = excluded.responsible_id,
    due_date = excluded.due_date;

  insert into history_events (id, entity_id, entity_type, action, author_id, occurred_at, changes)
  select id, entity_id, entity_type, action, author_id, occurred_at, changes
  from jsonb_to_recordset(p_payload->'history_events') as t(
    id text, entity_id text, entity_type text, action text, author_id text,
    occurred_at timestamptz, changes jsonb
  )
  on conflict (id) do update set
    entity_id = excluded.entity_id, entity_type = excluded.entity_type, action = excluded.action,
    author_id = excluded.author_id, occurred_at = excluded.occurred_at, changes = excluded.changes;

  insert into profiles (id, created_at, updated_at, name, role, work_ids, module_access)
  select id, created_at, updated_at, name, role, work_ids, coalesce(module_access, '{}')
  from jsonb_to_recordset(p_payload->'profiles') as t(
    id uuid, created_at timestamptz, updated_at timestamptz, name text, role text, work_ids text[], module_access text[]
  )
  on conflict (id) do update set
    updated_at = excluded.updated_at, name = excluded.name, role = excluded.role, work_ids = excluded.work_ids,
    module_access = excluded.module_access;

  update planning_meta set version = version + 1 where id = 1;
  return v_current + 1;
end;
$$;

revoke all on function commit_planning(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function commit_planning(bigint,jsonb,jsonb) to service_role;

notify pgrst, 'reload schema';

-- ===== 0073_safety_reopen.sql =====

-- Justificativa da reabertura dos apontamentos de segurança (aba 3.1), pedido da equipe de SST em 09/12/2026:
-- "Quando reabrir o apontamento incluir a justificativa da reabertura e comunicar ao TST via email".
--
-- Só acrescenta colunas que aceitam nulo ou têm valor padrão: a versão no ar continua gravando os apontamentos
-- sem elas (o update dela não cita as colunas novas, que ficam como estão). Guarda a última reabertura (quando,
-- quem e por quê) e quantas vezes o apontamento foi reaberto; finalizar de novo não apaga a justificativa.
alter table safety_items add column if not exists reopen_count integer not null default 0;
alter table safety_items add column if not exists reopened_at timestamptz;
alter table safety_items add column if not exists reopened_by text;
alter table safety_items add column if not exists reopen_reason text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'safety_items_reopen_count_check') then
    alter table safety_items add constraint safety_items_reopen_count_check check (reopen_count >= 0);
  end if;
end $$;

-- ===== 0074_work_contractors.sql =====

-- Empreiteiros da obra ligados ao cadastro único do Hub de Engenharia (10/12/2026, etapa 2 da proposta "NCs da FVS
-- na semana do curto prazo"; modelo "Empreiteiros ligados ao portal" aprovado pelo usuário em 10/12/2026).
--
-- A FVS, o portal do SST e o Auditor usam a mesma tabela de empreiteiros do Hub (CNPJ obrigatório); a NC e a ficha
-- da FVS guardam o id dessa tabela. O cadastro "Empreiteiros e equipes" do Obra 360 é texto livre por equipe
-- (teams.company). Esta tabela guarda, por obra, qual empreiteiro do Hub é cada empresa do cadastro:
--
--   company_key   a empresa sem acento, sem caixa e sem espaço repetido (a chave do cadastro); a ligação segue a
--                 empresa mesmo quando só a grafia muda.
--   company       a grafia do cadastro no momento da ligação (só para leitura humana).
--   hub_id        o id do empreiteiro no Hub (o mesmo da FVS e da sst_empresas).
--   cnpj          só dígitos, 14; nulo se o Hub não devolveu.
--   hub_name      a razão social no Hub.
--
-- Um para um por obra (decisão E1): uma empresa tem no máximo um empreiteiro do Hub, e um empreiteiro do Hub no
-- máximo uma empresa. Fica FORA do snapshot e do commit_planning, como as tabelas da 0038 e da 0071: grava pela rota
-- /api/work-contractors, com a chave de serviço. Só ACRESCENTA uma tabela: vale com a versão no ar (que não a usa) e
-- com a nova. Sem ela, Configurações avisa e o painel de NCs do curto prazo continua casando pelo nome. Pode ser
-- rodada de novo. Exclusão de obra: `on delete cascade` a partir de works, então o delete_work da 0037 leva junto.

create table if not exists work_contractors (
  work_id text not null references works(id) on delete cascade,
  company_key text not null check (length(company_key) > 0),
  company text not null check (length(trim(company)) > 0),
  hub_id text not null check (length(hub_id) > 0),
  cnpj text check (cnpj is null or cnpj ~ '^[0-9]{14}$'),
  hub_name text not null default '',
  linked_by text,
  linked_at timestamptz not null default now(),
  primary key (work_id, company_key)
);
create unique index if not exists work_contractors_hub_idx on work_contractors (work_id, hub_id);

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. O grant é explícito porque
-- no projeto takt-hub a exposição automática de tabelas novas está desligada.
alter table work_contractors enable row level security;
grant select, insert, update, delete on work_contractors to service_role;

comment on table work_contractors is 'Empreiteiros da obra ligados ao cadastro único do Hub (0074): empresa do cadastro × id do Hub, CNPJ e razão social; um para um por obra.';

notify pgrst, 'reload schema';

-- ===== 0075_stock_entry_exclusion.sql =====

-- Estoque (2.5), 11/12/2026: EXCLUIR O LANÇAMENTO de uma entrada de nota e AVISO de insumo sem entrada no estoque.
-- Pedidos da Giovanna (Suprimentos) depois do primeiro lançamento real (NF-e 71660, Atmos, nota de compra 35451).
--
-- 1. Situação nova `excluded` ("Excluída"). A API do Sienge não exclui nota de compra: o Suprimentos exclui a nota
--    no Sienge e, no Obra 360, "Excluir lançamento" confere que ela sumiu de lá antes de marcar a entrada. Só então
--    a linha sai de `launched` (ou de `failed`, quando a nota foi criada sem os itens) para `excluded`, com quando,
--    quem e o motivo. Como o índice único parcial da chave (`stock_entries_nfe_key_active_idx`, 0069) só olha
--    `sending` e `launched`, a entrada excluída libera a chave da NF-e para ser bipada de novo, sem mexer no índice.
--
-- 2. `stock_unmoved`: os insumos (id do Sienge) da nota que o Sienge lançou SEM movimento de estoque
--    (`flagStockMovement = 'N'` nos itens da nota de compra). Não é falha do lançamento: o pedido é baixado e a nota
--    fica no Sienge, mas o insumo não entra na posição, porque o Sienge decide por insumo (o mesmo acontece em nota
--    lançada à mão). Nulo quer dizer "não conferido" (entradas anteriores a esta migração, ou leitura que falhou);
--    lista vazia, "tudo entrou no estoque".
--
-- Só ACRESCENTA colunas e alarga a lista de situações: a versão no ar (que não conhece `excluded` nem as colunas
-- novas) continua funcionando com ela, então a migração vai ANTES da publicação (PUBLICAR.md). Depende da 0069.
-- Pode ser rodada de novo.
-- A verificação da situação nasceu sem nome na 0069 (o Postgres a chama de `stock_entries_status_check`); para não
-- depender do nome, sai toda verificação da tabela que fale de `status`, e entra a nova, com nome.
do $$
declare
  found record;
begin
  for found in
    select conname from pg_constraint
    where conrelid = 'stock_entries'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%status%'
  loop
    execute format('alter table stock_entries drop constraint %I', found.conname);
  end loop;
end $$;
alter table stock_entries
  add constraint stock_entries_status_check
  check (status in ('divergent', 'sending', 'launched', 'failed', 'refused', 'excluded'));

alter table stock_entries add column if not exists stock_unmoved integer[];
alter table stock_entries add column if not exists excluded_at timestamptz;
alter table stock_entries add column if not exists excluded_by text;
alter table stock_entries add column if not exists excluded_by_name text not null default '';
alter table stock_entries add column if not exists exclusion_reason text not null default '';

-- A tabela já tem RLS ligada sem política e grant ao service_role (0069); coluna nova herda o grant da tabela.
notify pgrst, 'reload schema';

-- ===== 0076_outbound_emails.sql =====

-- Fila de e-mail do próprio Obra 360, entregue pela caixa aplicativo@atrincorporadora.com.br (11/12/2026, pedido do
-- usuário: "quero colocar o email do app para enviar os emails ao invés do nao-responda@taktengenharia").
--
-- Até a 0074 todo e-mail do Obra 360 entrava na fila do Takt Hub (takt.email_enqueue) e saía pelo SMTP do Takt, como
-- nao-responda@taktengenharia.com.br. A ATR passou a ter um n8n (https://atr-n8n.aironlab.com.br, administrado pelo
-- Thiago, AIRON Labs) com um subfluxo que envia pela caixa aplicativo@ ("ATR · Obra 360 (não responda)"). Esse
-- subfluxo só é chamado de dentro do n8n. Por isso:
--
--   1. o servidor do Obra 360 grava cada e-mail PRONTO (assunto, HTML e texto) nesta tabela, com chave de
--      idempotência (repetir o pedido não duplica o e-mail);
--   2. o fluxo "Obra 360 · fila de e-mail" do n8n, a cada minuto, pega até 20 linhas por outbound_email_claim,
--      chama o subfluxo do Thiago para cada uma e devolve o resultado por outbound_email_mark;
--   3. o n8n entra no banco com o papel obra360_mailer, que só executa essas duas funções: não lê nenhuma tabela.
--
-- Nada fica aberto na internet (o n8n busca; o Obra 360 não chama o n8n) e o servidor não precisa de variável nova.
--
-- Situação (status), no mesmo vocabulário de takt.email_outbox para o relatório semanal ler as duas filas igual:
--   pending    esperando o n8n (available_at diz a partir de quando);
--   sending    pega pelo n8n (claimed_at); se ficar assim 15 minutos, o n8n caiu no meio e a linha volta à fila;
--   sent       o subfluxo respondeu "enviado" (sent_at);
--   failed     "recusado" (endereço inválido, sem volta) ou "falhou" na 5ª tentativa;
--   cancelled  "retido_teste": o subfluxo está em modo de teste e reteve o e-mail.
-- result guarda a resposta crua do subfluxo; last_error, o motivo (até 500 caracteres, sem o corpo do e-mail).
--
-- Só ACRESCENTA tabela, funções e papel: vale com a versão no ar (que ainda usa a fila do Takt) e com a nova. Pode ser
-- rodada de novo. A senha do obra360_mailer NÃO está aqui: é definida à parte (docs/email.md) e fica só no n8n.

create table if not exists outbound_emails (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind ~ '^obra360\.[a-z0-9_]+$'),
  idempotency_key text not null unique check (length(idempotency_key) between 1 and 300),
  to_user_id uuid,
  to_email text not null check (to_email = lower(trim(to_email)) and to_email ~ '^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$'),
  subject text not null check (length(subject) between 1 and 200 and subject !~ '[\r\n]'),
  html text not null check (length(html) <= 65000 and html ~* '^\s*<!doctype html'),
  text_body text not null check (length(text_body) between 1 and 20000),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  result text check (result is null or result in ('enviado', 'retido_teste', 'recusado', 'falhou')),
  last_error text check (last_error is null or length(last_error) <= 500),
  available_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists outbound_emails_queue_idx on outbound_emails (available_at) where status in ('pending', 'sending');
create index if not exists outbound_emails_user_idx on outbound_emails (to_user_id, created_at desc);

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. O grant é explícito porque
-- no projeto takt-hub a exposição automática de tabelas novas está desligada.
alter table outbound_emails enable row level security;
grant select, insert, update on outbound_emails to service_role;

comment on table outbound_emails is 'Fila de e-mail do Obra 360 (0076): o servidor grava o e-mail pronto; o fluxo do n8n da ATR entrega pela caixa aplicativo@ e devolve o resultado.';

-- Pega até p_limit e-mails para o n8n e os marca como "sending". As colunas devolvidas já têm os nomes do pedido do
-- subfluxo "Enviar e-mail ATR (Obra 360 e SGI)" (setor, para, cc, assunto, html, referencia, origem): o nó Execute
-- Workflow repassa o item como veio. Vai só o HTML, porque o subfluxo aceita html OU texto. Linha em "sending" há mais
-- de 15 minutos volta a ser entregue (o n8n caiu no meio); passada a 5ª tentativa, vira "failed" sem sair.
create or replace function outbound_email_claim(p_limit integer default 20)
returns table (referencia text, setor text, para text, cc text, assunto text, html text, origem text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  update public.outbound_emails as o
     set status = 'failed',
         result = coalesce(o.result, 'falhou'),
         last_error = coalesce(o.last_error, 'Ficou sem resposta do n8n em 5 tentativas.')
   where o.status = 'sending'
     and o.claimed_at < now() - interval '15 minutes'
     and o.attempts >= 5;

  return query
  with picked as (
    select q.id
      from public.outbound_emails q
     where (q.status = 'pending' and q.available_at <= now())
        or (q.status = 'sending' and q.claimed_at < now() - interval '15 minutes')
     order by q.available_at, q.created_at
     limit greatest(1, least(coalesce(p_limit, 20), 50))
     for update skip locked
  ), taken as (
    update public.outbound_emails as o
       set status = 'sending',
           claimed_at = now(),
           attempts = o.attempts + 1
      from picked
     where o.id = picked.id
    returning o.id, o.to_email, o.subject, o.html, o.kind, o.available_at, o.created_at
  )
  select t.id::text, 'obra360'::text, t.to_email, ''::text, t.subject, t.html, ('obra360-fila:' || t.kind)::text
    from taken t
   order by t.available_at, t.created_at;
end;
$$;

-- Grava a resposta do subfluxo para uma linha pega. "enviado" → sent; "retido_teste" → cancelled; "recusado" →
-- failed; "falhou" (ou resposta desconhecida) → volta à fila daqui a 5, 10, 15 e 20 minutos e vira failed na 5ª
-- tentativa. Linha que não está em "sending" (já marcada, ou id desconhecido) não muda: devolve false.
create or replace function outbound_email_mark(p_id text, p_result text, p_error text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result text := case when p_result in ('enviado', 'retido_teste', 'recusado', 'falhou') then p_result else 'falhou' end;
  v_error text := nullif(left(trim(coalesce(p_error, '')), 500), '');
  v_id uuid;
begin
  if p_id is null or p_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  if v_result = 'falhou' and v_error is null and p_result is distinct from 'falhou' then
    v_error := left('Resposta inesperada do subfluxo: ' || coalesce(p_result, '(vazia)'), 500);
  end if;

  update public.outbound_emails as o
     set result = v_result,
         last_error = case when v_result = 'enviado' then null else v_error end,
         status = case
           when v_result = 'enviado' then 'sent'
           when v_result = 'retido_teste' then 'cancelled'
           when v_result = 'recusado' then 'failed'
           when o.attempts >= 5 then 'failed'
           else 'pending'
         end,
         sent_at = case when v_result = 'enviado' then now() else o.sent_at end,
         available_at = case
           when v_result = 'falhou' and o.attempts < 5 then now() + make_interval(mins => 5 * o.attempts)
           else o.available_at
         end
   where o.id = p_id::uuid
     and o.status = 'sending'
  returning o.id into v_id;

  return v_id is not null;
end;
$$;

-- As duas funções são SECURITY DEFINER e devolvem endereço e corpo de e-mail: ninguém além do n8n (obra360_mailer) e
-- do servidor (service_role) pode chamá-las. No Supabase os privilégios padrão do schema public dão EXECUTE a anon e
-- authenticated; por isso o revoke explícito (o mesmo cuidado da 0023 com o commit_planning).
revoke all on function outbound_email_claim(integer) from public, anon, authenticated;
revoke all on function outbound_email_mark(text, text, text) from public, anon, authenticated;
grant execute on function outbound_email_claim(integer) to service_role;
grant execute on function outbound_email_mark(text, text, text) to service_role;

-- Papel do n8n: entra no banco (pelo pooler) e só executa as duas funções acima. Nasce sem login; a senha e o LOGIN
-- são dados à parte, fora do repositório (docs/email.md, "Papel do n8n").
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'obra360_mailer') then
    create role obra360_mailer nologin noinherit connection limit 3;
  end if;
end;
$$;
grant usage on schema public to obra360_mailer;
grant execute on function outbound_email_claim(integer) to obra360_mailer;
grant execute on function outbound_email_mark(text, text, text) to obra360_mailer;

notify pgrst, 'reload schema';

-- ===== Ajustes do bootstrap (gerados por scripts/build-bootstrap-sql.mjs; não são migração) =====

-- 1) Remove a sobrecarga antiga commit_planning(bigint, jsonb), criada pela 0001 e reescrita pela 0002.
--    A partir da 0005 a função passou a ter três parâmetros (p_deletes), e "create or replace" com
--    outra assinatura cria uma função NOVA em vez de substituir: a de dois parâmetros ficava para trás,
--    com o corpo da 0002 (que grava profiles) e SECURITY DEFINER. A 0001 só tirou o EXECUTE de PUBLIC;
--    no Supabase os privilégios padrão do schema public dão EXECUTE direto a anon e authenticated, e a
--    0023 só revogou isso da versão de três parâmetros. Resultado: qualquer um com a chave anônima
--    poderia chamar a versão antiga pela API. A aplicação sempre chama a de três parâmetros.
drop function if exists public.commit_planning(bigint, jsonb);

-- 2) Garante à service_role o acesso às tabelas que o servidor lê e grava pela API (PostgREST).
--    No Supabase isso já vem dos privilégios padrão do schema public; fica explícito para o banco
--    novo não depender dessa configuração do projeto. anon e authenticated continuam barrados pela
--    RLS ligada sem nenhuma política em todas as tabelas.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;

-- 3) Pede ao PostgREST que releia o esquema já, para a API enxergar tabelas e funções novas.
notify pgrst, 'reload schema';
