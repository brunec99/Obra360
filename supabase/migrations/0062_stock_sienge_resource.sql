-- Estoque (2.5), 30/11/2026, correção de rumo: a posição do estoque passa a vir SEMPRE do Sienge
-- (`GET /stock-inventories/{centro de custo}/items`), e não mais da soma de `stock_movements`. Cada linha do
-- estoque do Sienge traz o código numérico do insumo (`resourceId`); esta coluna liga esse código ao
-- cadastro único de insumos da empresa, que continua no Obra 360 porque os códigos de barras
-- (`stock_item_codes`) e o mínimo por obra (`stock_minimums`) são dados daqui, por cima do Sienge.
--
-- Nula no insumo criado à mão e no insumo importado antes desta migração (a importação "Buscar insumos do
-- Sienge" e a própria leitura da posição a preenchem). Única: um insumo do Sienge tem um cadastro só.
-- `sienge_code` (0061) continua sendo a chave da importação do cadastro pelo orçamento ("02.023.027").
--
-- `stock_movements` (0061) deixa de ser lida e fica como está: nada é apagado aqui.
-- Depende da 0061. Não reescreve commit_planning e pode ser rodada de novo.

-- A unicidade e a checagem vão na própria coluna: com `if not exists`, rodar de novo não cria nada em dobro.
alter table stock_items
  add column if not exists sienge_resource_id integer unique check (sienge_resource_id is null or sienge_resource_id > 0);

-- Mesmo contrato da 0061: RLS ligada sem política (o navegador não lê nada) e acesso só pelo servidor. A
-- coluna nova herda o grant da tabela; ele é repetido para a migração valer sozinha num banco refeito.
alter table stock_items enable row level security;
grant select, insert, update, delete on stock_items to service_role;

notify pgrst, 'reload schema';
