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
