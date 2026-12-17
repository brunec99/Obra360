-- Cenários da Linha de Balanço e linha de base de referência (16/12/2026, pedido da Giovanna; modelo aprovado
-- "Cenários e mais na Linha de Balanço", regras 1 a 10).
--
--   lob_scenarios               cópia de trabalho do cronograma oficial de uma obra ("puxado", "com sábado"…): blocos,
--                               ligações, serviços e lançamentos criados no cenário, e o calendário do cenário, num
--                               documento jsonb. Locais, medições, fotos, custos e linhas de base ficam só no oficial
--                               (regra 2); o cenário os lê do oficial. Nenhum indicador lê esta tabela (regra 4):
--                               IDP, avanço, Curva S, dashboards, Claudia, resumo de sábado, suprimentos e a FVS
--                               continuam lendo só lob_activities e companhia. `revision` sobe a cada gravação (trava
--                               de duas abas gravando ao mesmo tempo). Adotado (`adopted_at`) = só leitura.
--   lob_baselines.reference     a linha de base TRAVADA como referência dos indicadores (regra 9): uma por obra no
--                               máximo, e não se exclui enquanto for a referência. Na virada, a referência de cada obra
--                               é a linha de base MANUAL mais recente, que é a que o IDP usa hoje (`performanceBaseline`
--                               sem escolha): nenhum número muda.
--
-- Só ACRESCENTA: a versão no ar não lê nada disto. Pode ser rodada de novo (a marcação da referência só vale para a
-- obra que ainda não tem nenhuma). Exclusão de obra: `on delete cascade` a partir de works, então o delete_work da 0037
-- leva os cenários junto.

create table if not exists lob_scenarios (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  name text not null check (length(trim(name)) > 0 and length(name) <= 120),
  document jsonb not null default '{}'::jsonb,
  revision integer not null default 1 check (revision >= 1),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_by text,
  updated_at timestamptz not null default now(),
  adopted_by text,
  adopted_at timestamptz
);
create index if not exists lob_scenarios_work_idx on lob_scenarios (work_id);

-- Mesmo contrato das demais tabelas da Linha de Balanço: RLS ligada sem política e acesso só pelo servidor. O grant é
-- explícito porque no projeto takt-hub a exposição automática de tabelas novas está desligada.
alter table lob_scenarios enable row level security;
grant select, insert, update, delete on lob_scenarios to service_role;
comment on table lob_scenarios is 'Linha de Balanço (0080): cenários de trabalho de uma obra; nenhum indicador lê esta tabela.';

alter table lob_baselines add column if not exists reference boolean not null default false;
create unique index if not exists lob_baselines_reference_idx on lob_baselines (work_id) where reference;
update lob_baselines b
set reference = true
where b.id in (
  select distinct on (work_id) id
  from lob_baselines
  where not automatic
  order by work_id, created_at desc, id desc
)
and not exists (select 1 from lob_baselines r where r.work_id = b.work_id and r.reference);

notify pgrst, 'reload schema';
