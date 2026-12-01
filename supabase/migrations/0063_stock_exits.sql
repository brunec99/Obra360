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
