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
