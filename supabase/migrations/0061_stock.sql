-- Estoque (2.5), 30/11/2026: o almoxarifado da obra. O almoxarife bipa os insumos na chegada e na saída e a
-- aba mostra a posição, as movimentações e as análises. Fica FORA do snapshot e do commit_planning, como o
-- histograma (0045) e o Diário de Obra (0059): a ausência destas tabelas derruba só o módulo do estoque.
-- Não reescreve commit_planning e pode ser rodada de novo. Os ids são texto, gerados na aplicação.

-- Cadastro de insumos, um só para a EMPRESA (por isso não tem work_id e não sai na exclusão de uma obra):
-- o mesmo material tem o mesmo cadastro em todas as obras. `name_key` é o nome sem acento, caixa nem espaço
-- sobrando (`stockKey`, calculado na aplicação): a unicidade dele é o que impede "Cimento CP-II" e
-- "cimento cp-ii" de virarem dois insumos. `sienge_code` é o código do insumo no Sienge, a chave da
-- importação; nulo para o insumo criado na bipagem. Insumo não é apagado: `active = false` o tira das buscas.
create table if not exists stock_items (
  id text primary key,
  name text not null check (length(trim(name)) > 0),
  name_key text not null unique check (length(name_key) > 0),
  unit text not null check (length(trim(unit)) > 0),
  category text not null default '',
  sienge_code text unique check (sienge_code is null or length(trim(sienge_code)) > 0),
  active boolean not null default true,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Códigos de barras (ou da etiqueta do sistema) de cada insumo. O código é a chave: um código tem um dono
-- só, e um insumo pode ter vários (a mesma mercadoria de dois fabricantes).
create table if not exists stock_item_codes (
  code text primary key check (length(code) > 0),
  item_id text not null references stock_items(id) on delete cascade,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists stock_item_codes_item_idx on stock_item_codes (item_id);

-- Estoque mínimo de um insumo numa obra. Sem linha = sem mínimo.
create table if not exists stock_minimums (
  work_id text not null references works(id) on delete cascade,
  item_id text not null references stock_items(id) on delete cascade,
  min_quantity numeric(14,3) not null check (min_quantity > 0),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (work_id, item_id)
);

-- Movimentações. O saldo NÃO é guardado: sai da soma destas linhas, que a aplicação só insere (nunca altera
-- nem apaga; o que corrige é um ajuste de contagem). `quantity` é positiva na entrada e na saída; no ajuste
-- é a diferença com sinal (contado − saldo) e pode ser zero quando o ajuste só define o preço. `unit_price`
-- vem na entrada (ou no ajuste); a saída sai pelo custo médio, calculado na leitura. `batch_id` junta o que
-- foi registrado de uma vez. `contractor` é a grafia do cadastro de empreiteiros da obra (texto, como no
-- histograma). O local é o cadastro da obra (`lob_locals`); excluir o local só desliga a movimentação dele.
-- `on delete restrict` no insumo: insumo com movimentação não pode sumir do cadastro. Excluir a obra leva as
-- movimentações e os mínimos junto (delete_work apaga a linha de works) e mantém o cadastro de insumos.
create table if not exists stock_movements (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  item_id text not null references stock_items(id) on delete restrict,
  kind text not null check (kind in ('in', 'out', 'adjust')),
  quantity numeric(14,3) not null check (kind = 'adjust' or quantity > 0),
  unit_price numeric(14,4) check (unit_price is null or unit_price > 0),
  batch_id text not null,
  contractor text not null default '',
  local_id text references lob_locals(id) on delete set null,
  document text not null default '',
  note text not null default '',
  moved_at timestamptz not null default now(),
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists stock_movements_work_moved_idx on stock_movements (work_id, moved_at);
create index if not exists stock_movements_item_idx on stock_movements (item_id);

-- Mesmo contrato das demais tabelas: RLS ligada sem política (navegador não lê nada) e acesso só pelo
-- servidor. Grant explícito, porque no takt-hub a exposição automática de tabelas novas está desligada.
alter table stock_items enable row level security;
alter table stock_item_codes enable row level security;
alter table stock_minimums enable row level security;
alter table stock_movements enable row level security;
grant select, insert, update, delete on stock_items, stock_item_codes, stock_minimums, stock_movements to service_role;

notify pgrst, 'reload schema';
