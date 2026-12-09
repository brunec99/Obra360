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
