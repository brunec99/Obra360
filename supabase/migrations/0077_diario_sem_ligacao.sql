-- Diário de Obra (2.4), 14/12/2026: empresa sem ligação com o Sienge (modelo aprovado pelo usuário: sugerir, avisar e
-- confirmar, com o coringa em último caso). Caso que motivou: no Blentt, de 02 a 14/12/2026, os diários saíram com 18 a 25
-- pessoas a menos no Sienge, porque a lista de presença passou a trazer os nomes do portal e eles não batiam com os tipos de
-- equipe.
--
-- O coringa NÃO precisa de tabela: é uma ligação de `sienge_crew_links` com a chave '*coringa', uma por conta do Sienge.
--
--   daily_reports.sent_crews      a foto da mão de obra no envio: cada empresa (ou função) com as pessoas, o código que
--                                 seguiu e por onde (ligação, nome igual, coringa ou de fora). Nulo nos diários enviados antes
--                                 desta migração. Serve para o aviso "a lista mudou depois do envio" dizer quantas pessoas a
--                                 mais a lista tem agora.
--   sienge_unlinked_companies     as empresas (ou funções) da lista de presença sem ligação com o Sienge, por conta, obra e
--                                 empresa, mantidas pelo agendador do servidor: alimentam o número no item 2.4 do menu do
--                                 administrador e o e-mail "Aviso de empresa sem ligação com o Sienge" (no máximo um por dia).
--                                 `notified_at` = quando entrou num e-mail. A linha some quando alguém liga a empresa.
--
-- Mesmo contrato das demais: RLS ligada sem política e acesso só pelo servidor, com grant explícito (no takt-hub a exposição
-- automática de tabelas novas está desligada). Pode ser rodada de novo.

alter table daily_reports add column if not exists sent_crews jsonb
  check (sent_crews is null or jsonb_typeof(sent_crews) = 'array');

create table if not exists sienge_unlinked_companies (
  sienge_account text not null check (sienge_account in ('atr', 'dreamis')),
  work_id text not null references works(id) on delete cascade,
  company_key text not null check (length(trim(company_key)) > 0),
  company text not null,
  first_seen date not null,
  last_seen date not null,
  person_days integer not null default 0 check (person_days >= 0),
  notified_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (sienge_account, work_id, company_key)
);
create index if not exists sienge_unlinked_companies_work_idx on sienge_unlinked_companies (work_id);

alter table sienge_unlinked_companies enable row level security;
grant select, insert, update, delete on sienge_unlinked_companies to service_role;
grant select, update on daily_reports to service_role;
