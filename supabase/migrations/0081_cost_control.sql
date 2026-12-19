-- Controle de custos (aba 2.1, grupo "2 · Custo"), 19/12/2026: modelo aprovado pelo usuário ("tudo como você
-- recomendou"). Por pacote de serviço da Linha de Balanço: o orçado atual do Sienge, o realizado e o comprometido (as
-- parcelas do contas a pagar da obra, bulk-data `/outcome`) e a tendência pelo quanto foi medido. A conta é feita na
-- hora, pela Linha de Balanço atual e pela última leitura do Sienge (`src/domain/cost-control.ts`); esta tabela guarda
-- só as LEITURAS e o resumo de cada uma.
--
--   cost_snapshots   uma foto por obra e por dia: a do "Atualizar do Sienge" (`manual`, no máximo uma vez por hora,
--                    porque a cota diária do bulk-data é pequena) ou a da leitura de segunda-feira às 7h de Brasília
--                    (`semanal`, regra 6). Duas leituras no mesmo dia ficam numa linha só (a última).
--                    `reading`  a leitura inteira (orçamento e parcelas apropriadas, `CostReading`); fica só nas 8 fotos
--                               mais novas da obra, as mais antigas viram nulo (o repositório apaga), porque cada leitura
--                               tem cerca de 1 MB numa obra como o Tauá.
--                    `summary`  o resumo da foto (`CostSnapshotSummary`: totais, pacotes e indiretos), que fica para
--                               sempre e desenha a tendência semana a semana.
--
-- Fica FORA do snapshot e do commit_planning, como as tabelas da 0038, da 0071 e da 0078. Só ACRESCENTA: vale com a
-- versão no ar (que não lê nada disto) e com a nova. Sem esta migração a aba 2.1 responde "indisponível" e o resto do
-- sistema segue normal. A obra (`works.id`) é texto, como em todas as tabelas; quem leu é o perfil (uuid), nulo na
-- leitura semanal. Exclusão de obra: `on delete cascade` a partir de works, então o delete_work da 0037 leva as fotos.
--
-- Mesmo contrato das demais: RLS ligada sem política e acesso só pelo servidor, com grant explícito (no takt-hub a
-- exposição automática de tabelas novas está desligada). Pode ser rodada de novo.

create table if not exists cost_snapshots (
  id uuid primary key default gen_random_uuid(),
  work_id text not null references works(id) on delete cascade,
  taken_on date not null,
  read_at timestamptz not null,
  source text not null check (source in ('manual', 'semanal')),
  reading jsonb check (reading is null or jsonb_typeof(reading) = 'object'),
  summary jsonb not null check (jsonb_typeof(summary) = 'object'),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (work_id, taken_on)
);
-- A última leitura da obra (tela e intervalo de uma hora) e as 8 mais novas que guardam a leitura inteira.
create index if not exists cost_snapshots_work_read_idx on cost_snapshots (work_id, read_at desc);

alter table cost_snapshots enable row level security;
grant select, insert, update, delete on cost_snapshots to service_role;

comment on table cost_snapshots is 'Controle de custos (0081): uma foto por obra e por dia da leitura do Sienge (orçamento atual e parcelas do contas a pagar apropriadas); a leitura inteira só nas 8 mais novas, o resumo sempre.';
comment on column cost_snapshots.source is 'manual = "Atualizar do Sienge" na aba 2.1; semanal = leitura de segunda-feira às 7h de Brasília.';
comment on column cost_snapshots.reading is 'CostReading (src/domain/cost-control-types.ts); nulo nas fotos mais antigas que as 8 mais novas da obra.';
comment on column cost_snapshots.summary is 'CostSnapshotSummary: totais, pacotes e indiretos da foto, para a tendência semana a semana.';

notify pgrst, 'reload schema';
