-- Contas do Sienge, parte 2 (05/12/2026): a conta entra nas CHAVES. Vem depois da 0067, que só acrescentou as
-- colunas, e é aplicada DEPOIS que a versão que conhece as contas estiver no ar (PUBLICAR.md: migração que tira uma
-- restrição vai numa segunda etapa). A versão anterior grava o cadastro do estoque com `on conflict
-- (sienge_resource_id)`, que deixa de existir aqui; a nova tenta (conta, insumo) e, sem esta migração, volta à
-- antiga para a ATR.
--
--   sienge_crew_links  chave (conta, empresa ou função): a mesma chave pode existir na ATR (empresa) e na Dreamis
--                      (função);
--   stock_items        únicas (conta, insumo) e (conta, código do orçamento) no lugar das de uma coluna (0061 e
--                      0062): o insumo 2 da Dreamis (Pedreiro) não é o insumo 2 da ATR.
--
-- Pode ser rodada de novo.

do $$
begin
  -- Só troca enquanto a chave ainda for de uma coluna.
  if exists (
    select 1 from pg_constraint
    where conname = 'sienge_crew_links_pkey' and conrelid = 'sienge_crew_links'::regclass and array_length(conkey, 1) = 1
  ) then
    alter table sienge_crew_links drop constraint sienge_crew_links_pkey;
    alter table sienge_crew_links add constraint sienge_crew_links_pkey primary key (sienge_account, company_key);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'stock_items_account_resource_key') then
    alter table stock_items add constraint stock_items_account_resource_key unique (sienge_account, sienge_resource_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stock_items_account_code_key') then
    alter table stock_items add constraint stock_items_account_code_key unique (sienge_account, sienge_code);
  end if;
  alter table stock_items drop constraint if exists stock_items_sienge_resource_id_key;
  alter table stock_items drop constraint if exists stock_items_sienge_code_key;
end $$;

notify pgrst, 'reload schema';
