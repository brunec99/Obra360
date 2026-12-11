-- Estoque (2.5), 11/12/2026: EXCLUIR O LANÇAMENTO de uma entrada de nota e AVISO de insumo sem entrada no estoque.
-- Pedidos da Giovanna (Suprimentos) depois do primeiro lançamento real (NF-e 71660, Atmos, nota de compra 35451).
--
-- 1. Situação nova `excluded` ("Excluída"). A API do Sienge não exclui nota de compra: o Suprimentos exclui a nota
--    no Sienge e, no Obra 360, "Excluir lançamento" confere que ela sumiu de lá antes de marcar a entrada. Só então
--    a linha sai de `launched` (ou de `failed`, quando a nota foi criada sem os itens) para `excluded`, com quando,
--    quem e o motivo. Como o índice único parcial da chave (`stock_entries_nfe_key_active_idx`, 0069) só olha
--    `sending` e `launched`, a entrada excluída libera a chave da NF-e para ser bipada de novo, sem mexer no índice.
--
-- 2. `stock_unmoved`: os insumos (id do Sienge) da nota que o Sienge lançou SEM movimento de estoque
--    (`flagStockMovement = 'N'` nos itens da nota de compra). Não é falha do lançamento: o pedido é baixado e a nota
--    fica no Sienge, mas o insumo não entra na posição, porque o Sienge decide por insumo (o mesmo acontece em nota
--    lançada à mão). Nulo quer dizer "não conferido" (entradas anteriores a esta migração, ou leitura que falhou);
--    lista vazia, "tudo entrou no estoque".
--
-- Só ACRESCENTA colunas e alarga a lista de situações: a versão no ar (que não conhece `excluded` nem as colunas
-- novas) continua funcionando com ela, então a migração vai ANTES da publicação (PUBLICAR.md). Depende da 0069.
-- Pode ser rodada de novo.
-- A verificação da situação nasceu sem nome na 0069 (o Postgres a chama de `stock_entries_status_check`); para não
-- depender do nome, sai toda verificação da tabela que fale de `status`, e entra a nova, com nome.
do $$
declare
  found record;
begin
  for found in
    select conname from pg_constraint
    where conrelid = 'stock_entries'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%status%'
  loop
    execute format('alter table stock_entries drop constraint %I', found.conname);
  end loop;
end $$;
alter table stock_entries
  add constraint stock_entries_status_check
  check (status in ('divergent', 'sending', 'launched', 'failed', 'refused', 'excluded'));

alter table stock_entries add column if not exists stock_unmoved integer[];
alter table stock_entries add column if not exists excluded_at timestamptz;
alter table stock_entries add column if not exists excluded_by text;
alter table stock_entries add column if not exists excluded_by_name text not null default '';
alter table stock_entries add column if not exists exclusion_reason text not null default '';

-- A tabela já tem RLS ligada sem política e grant ao service_role (0069); coluna nova herda o grant da tabela.
notify pgrst, 'reload schema';
