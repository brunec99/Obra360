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
