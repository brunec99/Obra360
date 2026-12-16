-- Tipos de ligação e marcos na Linha de Balanço (16/12/2026, pedido da Giovanna; modelo aprovado "Cenários e mais na
-- Linha de Balanço", regras 17 a 24).
--
--   lob_dependencies.link_type   TI (término → início, o de sempre), II (início → início), TT (término → término) ou
--                                IT (início → término), como no Project. Todas as ligações gravadas até aqui eram
--                                término → início: o padrão 'TI' as mantém exatamente como estão, sem mudar nenhuma
--                                data (regra 21). A "equipe segue" (kind = 'crew') é sempre TI.
--   lob_services.milestone       serviço de MARCO: os blocos dele têm duração zero (regra 17).
--   lob_activities.duration_days passa a aceitar 0 (o marco). Bloco comum continua com 1 dia útil ou mais: quem
--                                confere é o comando (o serviço diz se é marco), como sempre foi com as demais regras.
--   lob_activities.local_id      passa a aceitar nulo, SÓ no marco da obra inteira (a linha vertical tracejada); um
--                                marco da obra inteira por serviço (o unique (work_id, service_id, local_id) não
--                                pega nulo, daí o índice parcial).
--   lob_activities.deadline      prazo do marco (regra 19): término depois dele deixa o marco vermelho.
--
-- Só ACRESCENTA e afrouxa: a versão no ar (que não lê nada disto) continua funcionando, porque nenhuma linha antiga
-- muda e ela nunca grava marco. Quem lê as tabelas direto do banco (a FVS lê lob_activities e lob_services para as
-- datas de liberação) precisa saber que local_id pode vir nulo nos marcos da obra inteira, e que bloco de duração 0
-- é marco. Pode ser rodada de novo.

alter table lob_dependencies add column if not exists link_type text not null default 'TI';
alter table lob_dependencies drop constraint if exists lob_dependencies_link_type_check;
alter table lob_dependencies add constraint lob_dependencies_link_type_check check (link_type in ('TI', 'II', 'TT', 'IT'));
alter table lob_dependencies drop constraint if exists lob_dependencies_crew_ti_check;
alter table lob_dependencies add constraint lob_dependencies_crew_ti_check check (kind <> 'crew' or link_type = 'TI');

alter table lob_services add column if not exists milestone boolean not null default false;

alter table lob_activities add column if not exists deadline date;
alter table lob_activities alter column local_id drop not null;
-- O check da 0038 nasceu sem nome explícito (o Postgres o chama de lob_activities_duration_days_check); para não
-- depender do nome, sai todo check de lob_activities que exija duration_days >= 1.
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'lob_activities'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%duration_days >= 1%'
  loop
    execute format('alter table lob_activities drop constraint %I', c.conname);
  end loop;
end $$;
alter table lob_activities drop constraint if exists lob_activities_duration_days_check;
alter table lob_activities add constraint lob_activities_duration_days_check check (duration_days >= 0);
alter table lob_activities drop constraint if exists lob_activities_whole_work_check;
alter table lob_activities add constraint lob_activities_whole_work_check check (local_id is not null or duration_days = 0);
create unique index if not exists lob_activities_whole_work_idx on lob_activities (work_id, service_id) where local_id is null;

-- As tabelas da 0038 já têm grant para service_role; colunas novas herdam. Nada a conceder.

notify pgrst, 'reload schema';
