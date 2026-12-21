-- Responsáveis pelo Diário de Obra (3.4), 20/12/2026: modelo aprovado pelo usuário ("Aprovado", 11 regras). Em
-- Configurações da obra, um botão marca a pessoa como responsável pelo diário da obra; quem é responsável recebe um
-- lembrete por e-mail às 10h e às 15h de Brasília, nos dias de trabalho da obra, dizendo se o diário do dia já foi
-- enviado ao Sienge (o agendador `src/infrastructure/daily-reminder-scheduler.ts`, pela fila `outbound_emails` da 0076).
--
--   daily_report_responsibles   uma linha por obra e pessoa responsável. Pode haver mais de uma por obra. Quem marcou
--                               e quando aparecem na tela ("Marcado por"). Desmarcar apaga a linha.
--
-- Fica FORA do snapshot e do commit_planning, como as tabelas da 0059 e da 0077. Só ACRESCENTA: vale com a versão no ar
-- (que não lê nada disto) e com a nova. Sem esta migração a seção das Configurações responde "indisponível" e nenhum
-- lembrete sai; o Diário segue normal. Excluir a obra (delete_work da 0037) leva as linhas pelo `on delete cascade`;
-- apagar o perfil também.
--
-- Mesmo contrato das demais: RLS ligada sem política e acesso só pelo servidor, com grant explícito (no takt-hub a
-- exposição automática de tabelas novas está desligada). Pode ser rodada de novo.

create table if not exists daily_report_responsibles (
  work_id text not null references works(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (work_id, profile_id)
);
-- O agendador lê tudo de uma vez; a tela lê por obra (a chave primária já cobre). Este é para "de quais obras a pessoa
-- é responsável" (Claudia e o perfil).
create index if not exists daily_report_responsibles_profile_idx on daily_report_responsibles (profile_id);

alter table daily_report_responsibles enable row level security;
grant select, insert, delete on daily_report_responsibles to service_role;
