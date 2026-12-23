# Estoque (aba 3.5)

É o almoxarifado da obra. **A posição do estoque vem sempre do Sienge**: saldo e custo médio de cada insumo
são os do centro de custo da obra, e o Obra 360 não guarda saldo próprio. Por cima do Sienge, o Obra 360
guarda o cadastro único de insumos, os códigos de barras, as etiquetas com QR e o mínimo por obra, e calcula
as análises. **A saída bipada é lançada no Sienge** como movimento de estoque (seção
[Saída bipada no Sienge](#saída-bipada-no-sienge-01122026)); a entrada não é lançada pelo Obra 360.

Este documento serve à continuidade entre os modelos de IA que trabalham no repositório: comportamento
entregue, decisões, validações e pendências.

## Situação (01/12/2026)

- **05/12/2026, V1.21.1 publicada em `dc6cdaaa1f07`:** o estoque passa a falar com dois Sienges; o Tauá
  lê o Sienge da Dreamis. Migrações `0067_sienge_accounts.sql` (antes) e `0068_sienge_account_keys.sql` (depois
  da publicação) **aplicadas** em 05/12/2026; variáveis `SIENGE_DREAMIS_*` no servidor em 06/12/2026. Nesse dia, a
  importação trouxe 1.675 materiais da Dreamis para o Tauá; a posição lê o centro de custo 1 (145 saldos). Seção
  [Duas contas do Sienge](#duas-contas-do-sienge-tauá-no-sienge-da-dreamis-05122026).

- **Saída bipada no Sienge: publicada como V1.4.1 em 01/12/2026, no commit `688e8d6`.** Migração `0063_stock_exits.sql` **aplicada
  no `takt-hub` em 01/12/2026**. **Um lançamento de teste real foi feito em 01/12/2026, com autorização do usuário** (fora da
  tela, com o corpo montado pelo próprio `buildStockExitPayload`): o Sienge aceitou e criou o movimento
  REQ 1062 no Atmos. Detalhes na seção
  [Saída bipada no Sienge](#saída-bipada-no-sienge-01122026).
- O restante desta seção é o histórico de 30/11/2026.

### Histórico (30/11/2026)

O módulo teve duas versões no mesmo dia.

1. **Primeira versão (publicada).** Estoque próprio: o almoxarife bipava entrada e saída e o saldo era a soma
   das movimentações (`stock_movements`). Publicada em produção em 30/11/2026, no commit `9e9bf3c`, com a
   migração `0061_stock.sql` aplicada no `takt-hub` e o módulo liberado a 20 engenheiros (com e-mail de
   apresentação) e aos dois almoxarifes já cadastrados (Essenza e Blentt). O modelo de UX dessa versão está
   em [modelo com as seis telas](https://claude.ai/artifact/8ozLaccrxgWCxF7hztesuJ).
2. **Correção de rumo (este documento).** O dono do produto testou e decidiu: a posição tem de vir **sempre
   do Sienge**, nada de saldo próprio. A fonte foi trocada em Posição, Movimentações, Análises, no quadro do
   Dashboard geral e nos relatórios da Claudia, e a bipagem foi desligada até a saída ser gravada no Sienge.

O que vale para a correção de rumo:

- **Correção da leitura real publicada em 30/11/2026 no commit `2297300`** (sem migração nova).
- **Publicada em 30/11/2026 no commit `4eec66e`**, a pedido do usuário, mesmo com o Sienge ainda recusando a
  leitura (veja abaixo).
- **Migração `0062_stock_sienge_resource.sql` aplicada no `takt-hub` em 30/11/2026**, antes da publicação
  (coluna, unicidade e checagem conferidas no catálogo; `stock_items` e `stock_movements` estavam vazias:
  ninguém tinha bipado nada na primeira versão). Sem ela, o código responde "indisponível: aplique a
  migração 0062" em todo o módulo.
- **Leitura real conferida em 30/11/2026 (noite), com a credencial de desenvolvimento, no Atmos (centro de
  custo 32)**, depois de o administrador do Sienge liberar os recursos: 473 linhas de posição (431 insumos),
  574 movimentos em 90 dias. A conferência achou três diferenças em relação à especificação, corrigidas em
  `stock-inventory.ts`: o nome do insumo na posição vem em `resourceName` (não `resourceDescription`);
  `movementValue` é o preço UNITÁRIO do movimento (o valor é quantidade × preço); e o insumo sem preço vem
  com custo médio 0,0001, tratado como sem preço. `inputOutput` vem como `INPUT`/`OUTPUT` e as quantidades
  são positivas. Tipos de movimento vistos: 1 "Compra" (entrada, documentos NFE, NFSE, NFCE, FAT, ADTO) e
  2 "Consumo" (saída, documento REQ). Ainda não conferido: a leitura pelo usuário de API do servidor, em
  produção, e as outras obras.
- Histórico (antes da liberação): **a leitura real do Sienge ainda NÃO tinha sido exercitada.** Em 30/11/2026 o Sienge responde
  `403 {"message":"Permission denied"}` em `stock-inventories` e em `inventory-movements` para o usuário de
  API do Obra 360; a liberação foi pedida ao administrador do Sienge. O código foi escrito pelos campos da
  especificação OpenAPI `stock-inventories-v1`, com testes sobre amostras montadas a partir dela. Nenhuma
  resposta real foi vista: nomes de campo, o valor de `inputOutput` e o sinal das quantidades podem pedir
  ajuste quando a leitura for liberada.
- Enquanto o 403 durar, a aba mostra o aviso de recusa em todas as obras ligadas ao Sienge, no lugar do
  saldo próprio que a primeira versão mostrava.

A entrada `overrides` de `source-map-js` no `package.json` (posta na publicação da primeira versão, por causa
do `npm audit`) pode sair depois de 06/12/2026.

## O que a tela faz

`/obras/{obraId}/estoque`, grupo **3 · Controles de obra** do menu, item **3.5 · Estoque**. Uma página só. A
visão aberta fica no endereço (`?ver=`).

- **Linha da leitura** (ao lado do alternador): "Lido do Sienge às HH:MM · centro de custo N · nova leitura a
  partir das HH:MM" e o botão "Atualizar".
  *Leva de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`):* fora da janela, a linha passa a dizer
  "Posição das HH:MM, atualizando" ou "não atualizou", e mostra de quando são as movimentações quando são mais
  antigas que a posição ([Lote guardado no aparelho e posição pela última leitura
  (22–23/12/2026)](#lote-guardado-no-aparelho-e-posição-pela-última-leitura-2223122026)).
- **Posição** (abre primeiro): cartões (insumos com saldo, abaixo do mínimo, zerados, movimentações de hoje) e
  a tabela por insumo, com categoria, unidade, saldo, mínimo, situação e última movimentação. Filtros por
  busca (nome ou código de barras), categoria e situação. Na linha, o botão "Mínimo".
- **Movimentações:** entradas e saídas do Sienge nos últimos 90 dias, com filtro de período, tipo e busca, de
  100 em 100 ("Ver mais") e "Baixar CSV". O Sienge informa só a data (sem hora) e não informa quem
  registrou.
- **Análises:** itens em estoque, valor em estoque, entradas e saídas do período por semana, valor por
  categoria, cobertura em dias, curva ABC, saídas por tipo de movimento, parados e sem preço.
- **Insumos e etiquetas** (botão do cabeçalho): os insumos da obra, os códigos de cada um ("Códigos"),
  "Trazer insumo do cadastro da empresa" (definindo o mínimo), "Buscar insumos do Sienge" e a folha de
  etiquetas com QR (`/imprimir/estoque/{obraId}`, ou `?insumo=` para uma só).
- **Bipar saída** (botão do cabeçalho, `?ver=bipar`): a saída bipada, lançada no Sienge. Ver a seção
  [Saída bipada no Sienge](#saída-bipada-no-sienge-01122026).

No **Dashboard geral** há a aba **Estoque** (`/dashboard/estoque`), para quem tem o módulo: um cartão por
obra com os alertas, o valor e a hora da leitura, e a matriz insumo × obra. Só leitura.

### Quando o Sienge não é lido

A resposta de `GET /api/estoque` traz a situação da ligação em `sienge`. Fora do `ok`, Posição,
Movimentações e Análises dão lugar ao motivo e ao botão "Tentar de novo"; **a tela nunca mostra saldo
próprio**. "Insumos e etiquetas" continua aberta.

*Leva de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`):* isso passa a valer só quando nunca houve
leitura nesta abertura da tela. Se a atualização falha com dados na tela, **a última leitura do Sienge
continua visível**, com o aviso de que não atualizou, a hora dela e "Tentar de novo" (ou "Entrar de novo", na
sessão vencida). Continua sem saldo próprio: o que aparece é sempre uma leitura do Sienge, com a hora ([Lote
guardado no aparelho e posição pela última leitura
(22–23/12/2026)](#lote-guardado-no-aparelho-e-posição-pela-última-leitura-2223122026)).

| `sienge.status` | Quando | O que a tela diz |
| --- | --- | --- |
| `ok` | Lido. Traz `costCenterId`, `readAt`, `nextReadAt`, `movementsReadAt` e, se só os movimentos falharam, `movementsError`. | A linha "Lido do Sienge às…". |
| `unlinked` | A obra não tem empreendimento do Sienge ligado. | Orienta a ligar em Configurações da obra (com o link). |
| `unconfigured` | Faltam `SIENGE_SUBDOMAIN`, `SIENGE_API_USER` ou `SIENGE_API_PASSWORD` no servidor. | Pede para avisar o administrador do sistema. |
| `denied` | O Sienge respondeu 403. | "O Sienge recusou a leitura do estoque: falta liberar os recursos de estoque para o usuário de API." |
| `error` | Outra falha (rede, 429, 404 do centro de custo, insumo que não coube no cadastro). | A mensagem da falha. |

No Dashboard geral, a obra fora do `ok` aparece com o cartão tracejado, "Sem leitura do Sienge" e o motivo, e
"sem leitura" na coluna dela; as outras obras aparecem normalmente.

## Regras

| Regra | Como ficou |
| --- | --- |
| Fonte do saldo | Sempre o Sienge: `GET /stock-inventories/{costCenterId}/items`. O centro de custo tem o mesmo código do empreendimento ligado à obra (`work_settings.sienge_building_id`). |
| Detalhe e marca | O Sienge guarda o estoque por insumo + detalhe + marca. As linhas do mesmo insumo somam; o custo médio é ponderado pela quantidade, de modo que saldo × custo médio do insumo é a soma do valor das linhas. |
| Valor em estoque | Saldo × custo médio do Sienge. Custo médio nulo ou zero vira "sem preço" e fica fora do valor. Saldo negativo vale zero. |
| Movimentos | `GET /inventory-movements?costCenterId=&startDate=&endDate=`, últimos 90 dias (`STOCK_MOVEMENT_WINDOW_DAYS`). O valor de cada um é o `movementValue` do Sienge; a quantidade é a da unidade básica. |
| Memória da leitura | Posição: 15 minutos por centro de custo. Movimentos: 60 minutos. Pedidos simultâneos viram uma leitura só. Erro não fica guardado. Na leva de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`), a aba da obra pode receber a última leitura, mesmo vencida, enquanto a nova é feita por trás; a falha da releitura fica guardada com a hora e a tentativa seguinte por trás espera 1 minuto. |
| Depois de um 403 | O Sienge não é chamado de novo por 1 minuto, em nenhuma obra (a recusa é do usuário de API, e cada tentativa é uma chamada paga). |
| Dashboard geral | Lê só a posição de cada obra, sem os movimentos. |
| Insumo zerado | O Sienge não devolve insumo zerado. Aparece como "Zerado" o insumo com mínimo na obra, ou com movimento nos 90 dias, e sem linha de saldo. |
| Cadastro de insumos | Um só para a empresa (`stock_items`). O insumo do Sienge que ainda não existe é criado na leitura (nome, unidade, `sienge_resource_id`). |
| Estoque mínimo | Do Obra 360, por insumo e por obra, opcional. |
| Códigos | Um insumo tem vários códigos; um código tem um dono só. Trocar de dono exige o administrador desligar. |
| Saída bipada | Lançada no Sienge (`POST /stock-movements`), um movimento por lote, por `/api/estoque/saida`. Chave única: `STOCK_EXIT_VIA_SIENGE` (`domain/stock.ts`). |
| Entrada bipada | Não existe: a entrada nasce da nota fiscal de compra, no Sienge. A conferência do recebimento (sem lançar nada) está em desenho: seção [Conferência do recebimento](#conferência-do-recebimento-caminho-a-em-desenho-desde-01122026). |
| Ajuste de contagem | Não existe (a API do Sienge não tem ajuste). Os comandos `register_batch` e `adjust_item` foram removidos: nada grava saldo próprio. |

**Situações da posição:** Em dia; Abaixo do mínimo; Zerado; Conferir contagem (saldo negativo no Sienge).

### Análises

Posição, valor, valor por categoria, curva ABC, parados e sem preço são **de hoje**; entradas, saídas,
cobertura e saídas por tipo são **do período** (7, 30 ou 90 dias).

- **Cobertura em dias:** saldo ÷ consumo médio diário (saídas do período ÷ dias do período). Menos de 7 dias
  é cobertura curta.
- **Curva ABC:** por valor em estoque. A = os primeiros 80% do valor; B = os 15% seguintes; C = o resto.
- **Saídas por tipo de movimento:** o Sienge não informa quem retirou, então o quadro "quem mais retirou"
  agrupa pelo tipo de movimento (`movementTypeDescription`).
- **Parados:** com saldo e sem saída há mais de 60 dias. Insumo com saldo e **nenhum** movimento na janela
  lida aparece como "sem movimento há mais de N dias" (N = tamanho da janela). Limite conhecido: insumo que
  recebeu entrada dentro da janela e cuja última saída é anterior a ela não é contado como parado.

## Quem faz o quê

| Quem | O quê |
| --- | --- |
| Tem o módulo e não é do papel consulta | Vê tudo, define o mínimo, liga código, imprime etiqueta, traz insumo do cadastro e **bipa a saída, que é lançada no Sienge**. |
| Papel consulta (com o módulo) | Só visualiza. |
| Administrador | Além do acima: edita e inativa insumo, desliga código e usa "Buscar insumos do Sienge". |
| Ninguém, pelo Obra 360 | Lançar entrada ou acerto de contagem: são feitos no Sienge. O Obra 360 não guarda saldo próprio; a saída bipada muda o saldo porque vira movimento no Sienge. |

## Contrato

Tipos em `src/domain/stock.ts`:

- `StockItem.siengeResourceId: number | null`: o `resourceId` do Sienge.
- `StockMovement` ganhou `source?: 'sienge'`, `value?: number | null` (valor informado pelo Sienge) e
  `typeLabel?: string`.
- `StockSiengeBalance { itemId, quantity, averagePrice }`.
- `StockData` ganhou `balances?: StockSiengeBalance[]` (presente = a posição é a do Sienge) e
  `movementsSince?: string`.
- `StockSiengeState`: a união `ok | unlinked | unconfigured | denied | error` da tabela acima;
  `stockSiengeMessage(state)` dá a frase.
- `StockRead = StockData & { sienge: StockSiengeState }`: o que o servidor lê. `StockResponse` (de
  `GET /api/estoque`) é `StockRead` mais `canEdit`, `canManage`, `contractors`, `locals`, `siengeLinked`.
- `StockPortfolioWork { workId, code, name, data, sienge }`: cada obra de `GET /api/estoque/geral`.
- `StockAnalysis` ganhou `takersByType` e `flags[].atLeast`; `StockMatrix.works[].failure` traz o motivo da
  obra sem leitura.
- `stockLedgerOf(data)`: **o ponto único que escolhe a razão**. Com `balances`, `siengeStockLedger` (saldo e
  custo médio prontos, valor do movimento = o do Sienge); sem `balances`, `stockLedger` (a razão própria,
  que hoje só serve aos testes). `stockPosition`, `stockAnalysis`, `stockMatrix`, as
  telas e os relatórios da Claudia chegam à razão por aqui.
- `STOCK_EXIT_VIA_SIENGE` (com `STOCK_EXIT_OFF_MESSAGE` e `STOCK_ENTRY_NOTE`): a chave única da saída bipada.
  `StockRead.exit?: StockExitSetup` leva à tela o que a saída precisa. O contrato da saída está em
  `src/domain/stock-exit.ts` (seção própria, abaixo).
- `StockCommand` e `StockApplied` não têm mais movimentação: `register_batch` e `adjust_item` saíram.

## Banco

| Migração | Situação | O que faz |
| --- | --- | --- |
| `0061_stock.sql` | **aplicada no `takt-hub` em 30/11/2026** | Cria `stock_items`, `stock_item_codes`, `stock_minimums` e `stock_movements`. |
| `0062_stock_sienge_resource.sql` | **aplicada no `takt-hub` em 30/11/2026** | Acrescenta `stock_items.sienge_resource_id integer`, única e nula. Pode ser rodada de novo. |
| `0063_stock_exits.sql` | **aplicada no `takt-hub` em 01/12/2026** | Cria `stock_exits`, o registro do envio de cada saída bipada ao Sienge (idempotência e auditoria). Pode ser rodada de novo. Sem ela, só a saída bipada fica indisponível. |
| `0067_sienge_accounts.sql` | **aplicada em 05/12/2026**, antes da publicação da V1.21.1 | Contas do Sienge (vale também para o Diário e as Configurações). Só acrescenta: no estoque, `stock_items.sienge_account text not null default 'atr'` e a checagem dos valores. Seção [Duas contas do Sienge](#duas-contas-do-sienge-tauá-no-sienge-da-dreamis-05122026). |
| `0068_sienge_account_keys.sql` | **aplicada em 05/12/2026**, depois que a V1.21.1 entrou no ar | Tira as únicas de uma coluna `stock_items_sienge_resource_id_key` e `stock_items_sienge_code_key` e cria `stock_items_account_resource_key` (`sienge_account`, `sienge_resource_id`) e `stock_items_account_code_key` (`sienge_account`, `sienge_code`). `name_key` continua único na empresa inteira. Separada da 0067 porque tem `drop` (regra do `PUBLICAR.md`). |

| Tabela | O que guarda | Uso |
| --- | --- | --- |
| `stock_items` | Cadastro de insumos da empresa: nome, `name_key` (único), unidade, categoria, `sienge_code` (único, opcional), `sienge_resource_id` (único, opcional), `active`. | Lida e gravada. |
| `stock_item_codes` | Códigos de barras e de etiqueta; o código é a chave e aponta para um insumo. | Lida e gravada. |
| `stock_minimums` | Estoque mínimo por obra e insumo. | Lida e gravada. |
| `stock_movements` | Entradas, saídas e ajustes bipados na primeira versão. | **Sem uso: não é lida nem gravada.** Não foi apagada nem há migração para removê-la. |
| `stock_exits` | Um registro por lote de saída enviado ao Sienge: `batch_id` (chave), obra, centro de custo, tipo e documento, data, `status` (`sending`, `sent`, `uncertain`, `refused`), empreiteiro, local, observação, `payload` (o corpo enviado), `lines` (as linhas com o nome do insumo), status HTTP e erro do Sienge, quem e quando. | Gravada pela saída bipada. **Não é saldo nem entra em conta.** Sai com a obra (cascata). |

RLS ligada sem política e `grant` explícito para `service_role`, como as demais tabelas do `takt-hub`. A 0062
e a 0063 estão em `MIGRATION_CHECKS` (`migrations.ts`), em `supabase/bootstrap/conferencia.sql` e no
`obra360-schema.sql` (regerado com `npm run bootstrap:sql`).

### Como o insumo do Sienge entra no cadastro

A leitura da posição liga cada `resourceId` citado (nos saldos e nos movimentos) a um insumo do cadastro
(`planSiengeStockSync`, em `stock-sienge.ts`; gravação em `syncSiengeStockItems`):

1. já existe insumo com esse `sienge_resource_id`: é ele, e nome, unidade e categoria do cadastro não mudam;
2. existe insumo com o **mesmo nome** e ainda sem id do Sienge (importado do orçamento antes da 0062, ou
   criado à mão): esse insumo é adotado;
3. o nome já é de outro insumo do Sienge: o que chega entra com " (Sienge id)" no fim, como a importação do
   cadastro faz com nome repetido (`name_key` é único);
4. se até esse nome tem dono, o insumo não entra e a leitura vira `error` (não se mostra um valor em estoque
   incompleto).

Os novos entram por upsert na chave `sienge_resource_id` ignorando o que já existe, e a adoção só grava onde
o id ainda é nulo. A importação "Buscar insumos do Sienge" (`planSiengeStockImport`) passou a gravar o mesmo
id; se a leitura da posição já criou o insumo, é ele que recebe o código do orçamento.

## Código

- **Domínio (puro):** `src/domain/stock.ts`.
- **Adaptador (puro):** `src/application/use-cases/stock-sienge.ts` (`planSiengeStockSync`,
  `composeSiengeStock`: o Sienge no formato que a tela já usava).
- **Sienge:** `src/infrastructure/integrations/sienge/stock-inventory.ts` (as duas consultas, a normalização
  e o `StockInventoryReader`, com as janelas de memória e a memória do 403) e `stock-read.ts` (`readStock`,
  o caminho único das rotas e da Claudia; `stockSiengeFailure`). `stock-resources.ts` continua sendo a
  importação do cadastro.
- **Banco:** `stock-repository.ts` (`loadStockRegistry`, `addStockRegistryItems`, `syncSiengeStockItems`).
- **Rotas:** `/api/estoque` (leitura), `/api/estoque/geral` (Dashboard geral), `/api/estoque/commands`
  (cadastro e mínimo), `/api/estoque/saida` (saída bipada, lançada no Sienge), `/api/estoque/insumos` e
  `/api/estoque/sienge` (importação do cadastro).
- **Telas:** `src/modules/estoque/` e `src/modules/dashboard/estoque/`.
- **Claudia:** `stockReport` e `stockModuleReport` em `agent-module-reports.ts` (a obra sem leitura sai com
  o motivo, sem número), `STOCK_TOOL_SPEC`, o manual em `src/modules/agente/manual/estoque.ts` (nove seções
  reescritas) e o texto do sistema em `infrastructure/agent/chat.ts`.
- **Tour:** `src/modules/tour/pages/estoque.ts` (alvos `stock-views`, `stock-source`, `stock-cards`,
  `stock-filters`, `stock-items`) e `estoque-geral.ts`.

## Saída bipada no Sienge (01/12/2026)

**Situação: publicada como V1.4.1 em 01/12/2026 (commit `688e8d6`). Migração `0063` aplicada no `takt-hub` em 01/12/2026. Um lançamento
de teste real foi feito em 01/12/2026** (ver "Lançamento de teste" abaixo).

### Lançamento de teste (01/12/2026)

Com autorização do usuário ("o ok é a autorização"), um único `POST /stock-movements` foi enviado ao Sienge de
produção, fora da tela e sem passar pela `stock_exits` (a `0063` ainda não estava aplicada), com o corpo montado
por `buildStockExitPayload` sobre a leitura real do Atmos (centro de custo 32):

- 1 kg de Cimento CP II (insumo 130), tipo 2 "Consumo", documento "REQ", apropriação 100% na unidade
  construtiva 7, item 321 (03.001.001.014, a que o Sienge sugere para esse saldo), observação "Obra 360 · saída
  bipada por Bruno Lacerda · teste de integração, pode estornar · lote dryrun-0".
- **Resposta 201, sem corpo e sem `Location`.** O movimento apareceu em `GET /inventory-movements` como
  **REQ 1062**, Consumo, OUTPUT, 1 kg, R$ 0,6353/kg (o custo médio), e o saldo apropriado do insumo caiu de
  1.900 para 1.899 kg. Fica a critério do almoxarifado estornar o REQ 1062 no Sienge.
- Confirmado: o Sienge aceita o documento "REQ" sem o espaço do fim (a leitura devolve "REQ "), a unidade
  básica da posição, a apropriação por item e as observações nesse formato; o usuário de API tem a gravação de
  movimentos de estoque liberada.
- Leitura do Atmos no mesmo dia: o único tipo de saída nos 90 dias é 2 "Consumo" (382 saídas), documento REQ;
  é o padrão da tela.

### Decisões do dono do produto

1. Só a **saída** bipada lança no Sienge. A **entrada** não lança (no Sienge ela nasce da nota fiscal de
   compra); a "entrada bipada" será uma conferência do recebimento numa etapa futura. A tela de bipar só tem
   saída, com a frase "A entrada chega ao estoque pela nota fiscal de compra, no Sienge."
2. **Tipo de movimento:** "Consumo" como padrão, e a pessoa pode escolher outro tipo de saída.
3. **Documento:** o mesmo dos consumos existentes. O número é gerado pelo Sienge (`movementNumber` não vai).
4. **Apropriação manual:** quem bipa escolhe a unidade construtiva e o item do orçamento de cada insumo.
5. **"Ajustar contagem" continua desligado** (a API não tem ajuste).

### O que a tela faz

Botão **"Bipar saída"** no cabeçalho (`?ver=bipar`), para quem pode movimentar e com o Sienge lido. O desenho
aprovado da tela de bipar foi mantido (leitor de mão, câmera, digitação, lista do lote, quantidades). O que
entrou:

- **Tipo de saída no Sienge** (no lugar dos botões Entrada/Saída), com "Consumo" escolhido e o documento ao
  lado ("Consumo · documento REQ").
- **Detalhe ou marca de onde sai:** aparece só quando o insumo tem mais de uma linha com saldo no Sienge; com
  uma só, vai automática.
- **Apropriação** por insumo: a tela consulta onde o saldo do insumo está apropriado e sugere o primeiro
  item; "Trocar" abre o quadro com a sugestão, a busca nos itens do orçamento (por código ou descrição) e
  "Sem apropriação"; **"Aplicar a todos"** copia a apropriação de um insumo para o lote.
- **Confirmação final:** "Vai ser lançado no Sienge um movimento de Consumo (documento REQ) com N insumos, no
  centro de custo X. … **O lançamento vai para o Sienge e não pode ser desfeito pelo Obra 360.** Para corrigir
  depois, só no Sienge."
- **Avisos:** insumo sem saldo no Sienge (a linha fica bloqueada); quantidade acima do saldo lido (só avisa: o
  Sienge decide); recusa do Sienge (mostra o texto dele e mantém a lista); "Confira no Sienge antes de
  continuar" quando o Sienge não confirma (o registro trava até a pessoa responder "está no Sienge" ou "não
  está no Sienge").
- **Código desconhecido:** só liga o código a um insumo que já existe. Não se cadastra insumo novo na
  bipagem (insumo fora do Sienge não tem estoque para dar saída).
- Depois de um lançamento aceito, a lista é limpa e a posição é relida do Sienge.

**Quando fica indisponível** (a tela diz o motivo): a obra não tem nenhuma saída no Sienge nos últimos 90
dias; os movimentos não foram lidos; a migração `0063` não foi aplicada; `STOCK_EXIT_VIA_SIENGE` desligado.

### O que a leitura real do Sienge mostrou (Atmos, centro de custo 32)

- Tipos de movimento vistos: 1 "Compra" (entrada) e 2 "Consumo" (saída, documento "REQ"; o Sienge devolve
  "REQ " com espaço no fim, que é cortado). **Não existe rota que liste tipos de movimento nem documentos:** a
  lista da tela sai dos movimentos de saída já lidos da obra (janela de 90 dias, em memória), com o documento
  mais usado de cada tipo. O padrão é o tipo chamado "Consumo"; sem ele, o mais frequente.
- O estoque é por insumo + detalhe + marca. A posição da tela soma por insumo, mas a leitura passou a guardar
  as linhas (`SiengeInventoryResource.lines`), porque a saída precisa dizer de qual linha sai.
- `GET /stock-inventories/32/items/130/building-appropriation` devolve
  `[{ buildingUnitId: 7, sheetItemId: 321, costEstimationItemReference: "03.001.001.014", quantity: 1900 }]`.
- O item do orçamento traz `id` como texto ("348") em `GET /building-cost-estimations/{obra}/sheets/{uc}/items`:
  é o `sheetItemId` do movimento. A leitura do orçamento passou a guardá-lo em `SiengeBudgetLine.itemId`
  (opcional; a visão Custos não o usa e os testes dela continuam passando).
- Leituras reais feitas nesta etapa: **3 chamadas** (unidades construtivas, 4 itens de uma unidade e a
  apropriação do insumo 130), com a credencial de desenvolvimento.

### Contrato

Tipos e regras em `src/domain/stock-exit.ts` (puro).

- `StockExitSetup` (em `StockRead.exit` e em `GET /api/estoque`):
  `{ available: true, types: StockExitType[], defaultTypeId, lines: StockExitLine[] }` ou
  `{ available: false, reason }`. `StockExitType { id, label, documentId, uses }`;
  `StockExitLine { itemId, detailId, trademarkId, label, quantity, unit }` (só linhas com saldo).
- **`GET /api/estoque/saida?workId=&itemId=`**: `{ options: StockAppropriationOption[], error? }`, onde o saldo
  do insumo está apropriado (a sugestão). Uma chamada ao Sienge por insumo, guardada 15 minutos. A descrição
  só vem se o orçamento já estiver na memória (a sugestão nunca dispara a leitura do orçamento); sem ela, vai
  o código ("03.001.001.014 (unidade construtiva 7)").
- **`GET /api/estoque/saida?workId=&q=`**: `{ options, total }`, busca nos itens do orçamento (até 40), sem
  valor em reais. A lista de itens vale **6 horas** na memória e é derivada da leitura do orçamento, que usa
  o mesmo cache de 15 minutos da visão Custos (`sharedBudgetCache`, agora um só para o processo).
- **`POST /api/estoque/saida?workId=`**, corpo `StockExitRequest`:
  `{ batchId, movementTypeId, lines: [{ itemId, detailId, trademarkId, quantity, appropriation: { buildingUnitId, sheetItemId } | null }], contractor?, localId?, note? }`.
  Respostas: `200 { status: 'sent', duplicate }`; `400` regra do Obra 360; `409` obra sem ligação, sem tipos,
  ou lote em envio/sem confirmação (`uncertain: true`); `422` recusa do Sienge, com o texto dele;
  `502 { error, uncertain: true }` quando o Sienge não confirmou; `503` sem a `0063` ou sem as variáveis.
- **`POST /api/estoque/saida?workId=&conferir=1`**: não envia nem grava nada; devolve
  `{ dryRun: true, body, warnings }`, o corpo que seria enviado ao Sienge. É o modo de conferir antes do
  primeiro lançamento real (só usa leituras guardadas ou, se vencidas, leituras do Sienge).
- `buildStockExitPayload(request, context)`: a função pura que monta o corpo (`SiengeStockExitBody`).
- `POST /api/estoque/commands` deixou de conhecer `register_batch` e `adjust_item` ("Comando desconhecido").

Exemplo do corpo enviado em `POST /stock-movements` (lote de teste, montado por `buildStockExitPayload`):

```json
{
  "documentId": "REQ",
  "movementDate": "2026-11-30",
  "movementTypeId": 2,
  "costCenterId": 32,
  "notes": "Obra 360 · saída bipada por Maria Almoxarife · retirado por Hidrotec Instalações · local 6º Pavimento · concretagem da laje · lote 3f0e6c1a",
  "items": [
    {
      "resourceId": 130,
      "quantity": 50,
      "unitOfMeasure": "kg",
      "buildingAppropriations": [{ "buildingUnitId": 7, "sheetItemId": 321, "percentage": 100 }]
    },
    {
      "resourceId": 469,
      "detailId": 2,
      "quantity": 3,
      "unitOfMeasure": "un",
      "buildingAppropriations": [{ "buildingUnitId": 4, "sheetItemId": 88, "percentage": 100 }]
    },
    { "resourceId": 117, "detailId": 2, "quantity": 12.346, "unitOfMeasure": "kg" }
  ]
}
```

### Como grava (para não lançar em dobro)

Molde do Diário de Obra (`siengeRequest` com `POST`, uma tentativa só, contador de consumo na origem
`estoque`):

1. o corpo sai de `buildStockExitPayload`, com a posição e os tipos da leitura guardada;
2. o lote é **reservado em `stock_exits` antes do POST**, pela chave primária `batch_id` (gerada na tela junto
   com o lote): de dois pedidos do mesmo lote, só um insere e só um posta;
3. lote já `sent` → `200` com `duplicate: true`, sem novo POST; lote `sending` ou `uncertain` → `409` "confira
   no Sienge";
4. POST aceito → `sent`. Sem resposta, tempo esgotado ou erro interno (`WRITE_UNCERTAIN`) → `uncertain`: o
   Obra 360 **não reenvia** esse lote. Recusa 4xx → `refused` (nada foi lançado; o mesmo lote pode ser
   corrigido e reenviado);
5. depois de aceito ou incerto, `StockInventoryReader.invalidate(centro)` descarta a posição e os movimentos
   guardados, e a tela relê o Sienge;
   *Leva de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`):* na saída aceita passa a ser
   `invalidatePosition` (só a posição é relida; os movimentos seguem na janela de 60 minutos) e, na saída sem
   confirmação, `forget` (esquece tudo, para ninguém conferir a saída vendo movimentos de antes do envio)
   ([Lote guardado no aparelho e posição pela última leitura
   (22–23/12/2026)](#lote-guardado-no-aparelho-e-posição-pela-última-leitura-2223122026));
6. se a gravação do resultado falhar depois de um POST aceito, o registro fica em `sending` e um reenvio
   recebe "confira no Sienge" (nunca um segundo POST).

Na tela, "não está no Sienge" (depois de conferir) troca o `batchId` e libera um novo envio; o registro
`uncertain` antigo fica para auditoria.

### Regras do corpo

| Regra | Como ficou |
| --- | --- |
| Tipo e documento | O tipo tem de ser um dos tipos de saída vistos na obra; o documento é o mais usado com ele. |
| Data | Hoje, em Brasília. |
| Linha do estoque | O insumo precisa ser do Sienge e ter, na posição lida, a linha (detalhe e marca) pedida. Sem linha de saldo, o Obra 360 não sabe a unidade nem o detalhe e **não envia**. |
| Unidade | A unidade básica da posição (`unitOfMeasure`). |
| Saldo insuficiente | Quantidade acima do saldo lido **não bloqueia**: a tela avisa antes e o Sienge decide. |
| Apropriação | 100% num item (`buildingAppropriations` com um elemento). "Sem apropriação" omite o campo. |
| Obra com nível de apropriação "obra" | Não aceita apropriação: quando a recusa do Sienge fala de apropriação, a mensagem acrescenta o que fazer (escolher "Sem apropriação", ou um item do nível certo e não bloqueado). |
| Observações | "Obra 360 · saída bipada por {nome} · retirado por {empreiteiro} · local {local} · {observação} · lote {8 primeiros do batchId}", até 500 caracteres. |
| Quem pode | `canWriteStock` (papel diferente de consulta), com o módulo `estoque` e a obra liberados. |

### Código

- **Domínio:** `src/domain/stock-exit.ts` (`stockExitTypes`, `parseStockExitRequest`, `buildStockExitPayload`,
  `stockExitNotes`, `stockExitRefusalMessage`, `appropriationOptions`, `searchAppropriationOptions`,
  `normalizeStockAppropriations`, `describeAppropriations`); a chave em `src/domain/stock.ts`.
- **Sienge:** `stock-exit.ts` (`postStockExit`, `readStockAppropriations`, `stockAppropriationOptions`),
  `budget-shared.ts` (`sharedBudgetCache`), `stock-inventory.ts` (linhas, `typeId`, `documentId`,
  `invalidate`), `stock-read.ts` (`stockExitSetup`, `stockExitLinesOf`).
- **Banco:** `stock-repository.ts` (`claimStockExit`, `finishStockExit`, `stockExitsReady`).
- **Rota:** `src/app/api/estoque/saida/route.ts`.
- **Tela:** `scan-view.tsx` (só saída, quadro da apropriação), `scan-model.ts` (lote de saída, puro),
  `stock-overview.tsx` (botão "Bipar saída", ajuda), `position-view.tsx` (sem `AdjustForm`).
- **Removido:** `register_batch` e `adjust_item` (domínio, regras, rota e testes), a gravação em
  `stock_movements`, o formulário "Ajustar contagem" e o cadastro de insumo novo na bipagem.
- **Claudia, tour e ajuda:** seção `estoque-bipar` do manual reescrita (e trechos das outras), texto do
  sistema (`chat.ts`) e da ferramenta do estoque (`agent-module-reports.ts`), passo "Bipar saída" no tour
  (alvo `stock-scan`) e a ajuda do cabeçalho.

### Decisões tomadas na implementação, a conferir com o usuário

1. **Sem linha de saldo, a linha do lote é bloqueada** (além do aviso pedido): o Obra 360 não tem como saber
   a unidade nem o detalhe de um insumo que não está na posição.
2. **Apropriação inteira num item por insumo** (100%). Rateio entre itens não foi feito.
3. **"Sem apropriação" é uma escolha explícita** por insumo, pensada para a obra de nível "obra". Sem
   escolher nada, a linha não registra.
4. **Itens oferecidos na busca: só as folhas do orçamento com valor** (as mesmas da visão Custos). Obra que
   apropria num nível acima (etapa, subetapa) não acha o item na busca; a sugestão do Sienge continua valendo.
5. **A sugestão não lê o orçamento:** enquanto ninguém buscar, ela mostra só o código do item. A primeira
   busca de uma obra lê o orçamento inteiro (dezenas de chamadas, até cerca de um minuto) e vale 6 horas.
6. **Data do movimento = hoje.** Não há campo para lançar em data passada.
7. **Um insumo sai de uma linha (detalhe/marca) por lote.** Para tirar de dois detalhes, são dois lotes.
8. **O registro do envio sai junto com a obra excluída** (cascata, como `stock_movements`), diferente do
   histórico, que fica.
9. **Insumo novo não é mais cadastrado na bipagem.**
10. **Observações do movimento limitadas a 500 caracteres** (a especificação não diz o tamanho do campo).
11. **O cache do orçamento virou um só para o processo** (antes era da rota da visão Custos).

### Validações (01/12/2026)

- **Testes novos e reescritos:** `tests/stock-exit.test.ts` (18 testes, sobre linhas copiadas da leitura real
  do Atmos: linhas de detalhe, tipos de saída, o que a tela recebe, releitura depois do lançamento, pedido,
  corpo do POST, recusas, observações, recusa do Sienge, itens do orçamento, sugestão, registro do envio),
  `tests/stock-scan.test.ts` (15, o lote de saída), `tests/stock-commands.test.ts` (sem os comandos
  removidos), `tests/delete-work.test.ts` (a `stock_exits` sai com a obra) e `tests/stock-inventory.test.ts`.
- **Rotas reais no `next dev`** com Supabase falso e sem variáveis do Sienge: `GET /api/estoque` devolveu
  `unlinked`; `POST /api/estoque/saida` devolveu 409 (obra sem ligação), 400 (`batchId` inválido) e 403 (obra
  sem acesso); `GET /api/estoque/saida?q=` devolveu 409; `register_batch` e `adjust_item` em
  `/api/estoque/commands` devolveram 400 "Comando desconhecido".
- **Tela no navegador** (Playwright, `/api/estoque*` simuladas com a posição e os movimentos reais do Atmos
  e as regras reais de `buildStockExitPayload`), em 1440×900 e 390×844, 40 passos, todos passando: botão
  "Bipar saída" e ausência de "Ajustar contagem"; tipo "Consumo" por padrão; sugestão de apropriação; insumo
  com dois detalhes; quantidade acima do saldo; insumo sem saldo; busca pelo nome; busca de apropriação e
  "Aplicar a todos"; confirmação; recusa do Sienge; resposta incerta e liberação de novo envio; corpo
  enviado; "Sem apropriação" e a recusa de nível "obra"; código desconhecido; obra sem saída; falta da 0063;
  papel consulta. Sem rolagem lateral e console sem erro nem aviso.
- A sequência do `ci.yml` está no relatório da entrega.

**Não validado:**

- do `POST /stock-movements` real, só o caminho de sucesso foi visto (o teste de 01/12/2026): formato das
  recusas, se o Sienge aceita saída acima do saldo, tamanho aceito das observações e o comportamento com nível
  de apropriação "obra" seguem sem conferir;
- a rota `/api/estoque/saida` contra o Sienge e o banco reais (a `0063` não foi aplicada);
- a leitura do orçamento inteiro pela busca de apropriação (tempo e custo em chamadas) e a sugestão em
  insumos com mais de uma apropriação;
- obras com outros tipos de saída além de "Consumo";
- leitor de mão, celular real e câmera.

### Pendências

1. ~~Aplicar a `0063_stock_exits.sql` e publicar~~: 0063 aplicada no `takt-hub` em 01/12/2026 (tabela vazia, RLS sem
   política, grant de `service_role`), publicada como V1.4.1 no commit `688e8d6`.
2. Depois de publicar, **o primeiro lançamento pela tela**, com um insumo e quantidade pequena, conferindo o
   movimento no Sienge e a linha em `stock_exits` (`POST /api/estoque/saida?workId=…&conferir=1` devolve o
   corpo sem gravar). O teste de 01/12/2026 foi feito fora da tela.
3. ~~Confirmar se o usuário de API tem a gravação de movimentos~~: tem; o usuário local tem (teste de
   01/12/2026). O usuário de API do servidor ainda não foi exercitado.
4. Avisar os usuários do módulo e rever o modelo de UX publicado.
5. ~~Entrada bipada como conferência do recebimento~~: trocada pela **Entrada de nota** (seção
   [Entrada de nota](#entrada-de-nota-modelo-de-07122026-aguardando-aprovação)), que lança a nota no Sienge.
6. Uma tela com os envios registrados (`stock_exits`), hoje só consultável no banco.

## Entrada de nota (07/12/2026)

**Situação (07/12/2026, noite): migração 0069 aplicada no `takt-hub` e código publicado em produção como V1.22.1
(`6e6d9f91fa38`, anterior `dc6cdaaa1f07`; `ver` conferido depois); nenhum lançamento real no Sienge ainda. E-mail à Giovanna, à
Fabi (Suprimentos) e ao Gabriel enviado na mesma noite contando a evolução e pedindo os destinatários do aviso e um
primeiro teste com nota pequena.** O dono do produto aprovou o modelo e mandou programar ("pode começar a
codar") no mesmo dia. O que foi programado está em [O que foi programado](#o-que-foi-programado-07122026), abaixo da
pesquisa e das regras.

Pedido do dono do produto em 07/12/2026: tela de entrada no estoque em que o almoxarife
escaneia a chave de acesso da nota fiscal, associa a nota ao pedido de compra, o sistema confronta quantidade,
custo unitário e custo total por insumo (não batendo, mensagem de erro), e, batendo, o almoxarife salva, os
insumos entram no estoque e o financeiro preenche o resto. Depois, a nota sobe para a Central de Faturas pelo
Pipefy, também dentro do Obra 360.

Substitui o modelo da "Conferência do recebimento" de 01/12/2026 (caminho A, que só conferia e não lançava
nada no Sienge).

- **Modelo de UX (canvas com o resumo, 15 regras numeradas e as telas A–E):**
  https://claude.ai/artifact/ToDtBowi8Aw7skKwrYMamM. Aprovado em 07/12/2026 sem mudança nas regras 1 a 10, 14 e 15.
- **Decisão do dono do produto (07/12/2026): por ora, sem Pipefy.** Esta etapa só lança a nota no Sienge e dá
  entrada no estoque; a Central de Faturas e o Suprimentos seguem como hoje. As regras 11 a 13 do modelo
  (envio pelo Pipefy, anexos, avaliação do fornecedor) ficaram como "fora desta etapa"; o desenho dos dois
  caminhos está guardado abaixo para a próxima etapa.

### O que a pesquisa de 07/12/2026 achou (leituras com a credencial local, nenhuma gravação)

- **Processo de hoje (resposta da Amanda, 02/12/2026):** o almoxarife faz o pré-lançamento da nota no
  Sienge quando itens, quantidades e valores batem e avisa o Suprimentos; o Suprimentos confere, corrige ou
  exclui, junta boleto e dados bancários e protocola na Central de Faturas (pipe 7.0); o financeiro só lança
  depois do protocolo. Havia muitos erros nos pré-lançamentos do almoxarifado. Entrega parcial: o Sienge deixa
  baixar do pedido só a quantidade da nota. Não existe compra de obra sem pedido aprovado.
- **Notas de compra de 20/11 a 07/12/2026** (`GET /purchase-invoices`, 200): 146 notas, 104 NF-e. Os
  almoxarifes (EZER, GENILSON.MACIEL, SILVIO.TITO, WILLIANG, JOAO.VICTOR) lançaram 35 NF-e, **todas pela
  chave** (`eletronicInvoiceId` preenchido). O usuário `INTEGRADOR` (robô) lançou 3 NF-e **sem a chave**,
  pela API. Card do PP 31475 no pipe 6.1 (02/12): "nota fiscal lançada mais não vinculada a o.c 31475".
- **NF-e pela chave:** o Sienge tem a API "Notas Fiscais Eletrônicas de Produto" (`nfe-api-v1`):
  `GET /nfes/{chave}`, `/nfes/{chave}/itens` (descrição, unidade, quantidade, valor unitário, total, desconto,
  frete, e `numeroPedido`/`numeroItemPedido` quando o fornecedor os escreve), `/issuers-recipients`,
  `/payments`. São as notas que o Sienge importa da SEFAZ ou recebe por upload. **Responde 403 ao usuário de
  API do Obra 360** (`GET /nfes?startDate=…` em 07/12/2026): precisa liberar.
- **Lançar a nota ligada ao pedido:** `POST /purchase-invoices` (documento, número, série, fornecedor,
  empresa, tipo de movimento, datas, observação) e `POST /purchase-invoices/{sequentialNumber}/items/
  purchase-orders/delivery-schedules` (`purchaseOrderId`, `itemNumber`, `deliveryScheduleNumber`,
  `deliveredQuantity`, `keepBalance`). A especificação diz que **este segundo recurso só vale para nota lançada
  à mão, sem a chave da NF-e**; nota lançada pela chave responde 422. O cabeçalho da API não tem campo para a
  chave. Gravação não testada (permissão desconhecida).
- **Pedido e fornecedor (200):** `GET /purchase-orders/{id}` (status, autorizado, `supplierId`, `buildingId`,
  `costCenterId`), `/items` (`unitPrice`, `netPrice`, `unitOfMeasure`, `quantity`, `freightUnitPrice`, IPI),
  `/items/{n}/delivery-schedules` (`openQuantity`), `GET /creditors/{id}` (CNPJ do fornecedor, para casar com o
  CNPJ do emitente que está na chave) e `GET /purchase-invoices/deliveries-attended?purchaseOrderId=` (o PP
  31474 já consta entregue pela nota de compra 35290, de 04/12).
- **Pipefy:** a Central de Faturas é o pipe **7.0 (303001360)**; o dono do produto é membro com permissão "My
  Cards Only". O pipe 6.1 Suprimentos tem um card por pedido ("MZN 34 - TIGRE (…) - PP 31475 - NF 20905"),
  com as fases 16 "Aguardando Entrega" e 18 "Chegada do Material". O título do card na Central precisa seguir
  a ordem que o robô de lançamento espera (Amanda, 30/11/2026; padrão das medições: "ESZ 33 - CT/ESZ0083 -
  MEDIÇÃO 18 - SUPERMIX - NFSE 227"). O Obra 360 não tem chave de API do Pipefy.
- **Como o card da Central nasce (IT "Protocolo NF via Pipe", R00 de 24/09/2025, do financeiro, para
  medições):** no card do pipe 8.2 na fase "08. Liberação para Lançamento", a seção "Protocolo NF Central de
  Faturas" tem o botão "Criar novo card", que abre o formulário do 7.0 já ligado ao card de origem. Um card por
  documento (NF, NFS ou FAT). Campos: nome do solicitante; título no padrão "[sigla + nº] – [contrato] – Medição
  nº [n] – [fornecedor] – [NF|NFS|FAT] nº [n]" (ex.: "MYS 36 – CT/MYS0170 – Medição nº 1 – MADEBRAL MEDEIREIRA –
  NF nº 12345"); etiqueta "Tipo de pagamento" (ex.: "Lançamento Via Medição/Contrato"); fora do prazo
  financeiro (sim/não, com área, motivo e justificativa); adiantamento; caução/retenção; abatimento ou
  regularização (com descrição); avaliação do fornecedor de 0 a 10 (qualidade, prazo, atendimento); valor
  total; data do vencimento; parcelado e quantas parcelas; forma de pagamento (TED, PIX ou boleto) com
  favorecido, CNPJ/CPF, banco, agência e conta ou chave PIX; anexo. Não achei a instrução do caminho de
  material (pipe 6.1): falta confirmar se o card nasce do mesmo jeito, pelo card do pedido, e o padrão do
  título com o PP.

### Regras do modelo (resumo; o texto completo está no canvas)

Botão "Entrada de nota" ao lado de "Bipar saída" (mesma liberação); chave de 44 dígitos com dígito
verificador; itens vindos do Sienge (sem digitação); nota repetida para na chave; pedidos autorizados do
fornecedor na obra com saldo, o citado na nota marcado, mais de um pedido por nota; pareamento automático pelo
item do pedido escrito na nota, com troca manual; quantidade da nota ≤ em aberto, unidade diferente era erro (desde
09/12/2026 a unidade de movimento do Sienge converte: ver [Unidade de movimento](#unidade-de-movimento-09122026));
custo unitário = preço líquido do pedido (folga R$ 0,01), total do item com folga R$ 0,05, frete igual; não
bateu trava o salvar e oferece "Avisar o Suprimentos" (e-mail); salvar lança a nota de compra no Sienge
(documento NFE, tipo de movimento 1, itens pelas entregas do pedido, saldo mantido, chave na observação) e
os insumos entram no estoque; se o Sienge recusar, a tela mostra o motivo dele; se aceitar a nota e recusar os
itens, a entrada fica "Falha no lançamento" com o número da nota no Sienge, para ser excluída lá (a API não
exclui nota), e o Obra 360 nunca tenta de novo sozinho; visão "Entradas" com a situação (Divergente, Lançada no
Sienge, Falha no lançamento); números no Dashboard geral, aba 0, resumo semanal e Claudia.

**Guardado para a próxima etapa (Pipefy, fora desta por decisão de 07/12/2026):** dois caminhos a partir do card
do pedido no 6.1 (achado pelo número do PP): **com o boleto em mãos**, o Obra 360 abre o card no
7.0 ligado ao card do pedido (como o "Criar novo card" da medição), um por nota, com solicitante, título no padrão
do robô ("MZN 34 – PP 31474 – STROBELETRO – NF nº 234089", a confirmar), valor, vencimento e parcelas das
duplicatas, forma de pagamento Boleto com o fornecedor como favorecido, exceções como "Não", nota e boleto
anexados e a avaliação do fornecedor dada pelo almoxarife; **sem o boleto, TED/PIX ou exceção**, anexa a nota
no card do pedido, comenta o recebimento com a avaliação e move para "Chegada do Material", e o Suprimentos
segue como hoje; foto da nota obrigatória nos dois caminhos, boleto opcional (decide o caminho), avaliação de 0
a 10 obrigatória para abrir o card na Central; falha do Pipefy não refaz o Sienge.

### Dependências externas

1. **Administrador do Sienge (Gabriel): PEDIDO por e-mail em 07/12/2026** ("Entrada de nota no Obra 360 –
   liberação de recursos na API do Sienge"), para `atrincorporadora-bruno` e para o usuário de API do servidor:
   consulta "Notas Fiscais Eletrônicas de Produto" (`GET /nfes`, `/nfes/{chave}` e detalhes), inclusão de "Nota
   Fiscal de Compra" (`POST /purchase-invoices`) e inclusão de itens pelo pedido (`POST /purchase-invoices/
   {sequentialNumber}/items/purchase-orders/delivery-schedules`). Prometido avisar antes de qualquer
   lançamento de teste. **Resposta do Gabriel às 17h29 de 07/12/2026: liberou todos os recursos para
   `atrincorporadora-bruno`** e perguntou qual é o usuário de API do servidor. **Não há outro (dono do produto,
   07/12/2026): o Obra 360 fala com o Sienge da ATR sempre com esse mesmo usuário de API, no servidor também, como no
   Diário de Obra; o que muda por pessoa é o login do Sienge de cada um (`profiles.sienge_user_code`), que o diário
   manda como responsável.** A liberação está completa. Conferido por leitura às 20h: `GET /nfes?startDate=&endDate=`
   (147 NF-e de 01 a 07/12), `/nfes/{chave}`, `/itens`, `/issuers-recipients` e `/icms` respondem 200, com os nomes de
   campo que o domínio lê (`codigoProdutoOuServico` sem o ponto e vírgula, `valorTotalBrutoProdutosOuServicos`,
   `totalNotaFiscal`, `totalFrete`). A gravação não foi exercitada. Diferença em relação ao diário: o cadastro da
   nota de compra não tem campo de responsável na API, então o Sienge grava a nota como criada pelo usuário de API;
   quem conferiu fica na observação da nota e em `stock_entries`.
2. Amanda (fiscal): aceitar a nota lançada pela API sem a chave da NF-e, com a chave na observação (regra 10).
   Não pedido.
3. Só na próxima etapa (Pipefy): chave de API de um usuário de serviço com acesso aos pipes 6.1 e 7.0; campos do
   formulário de material e padrão do título com o PP, com a Amanda.

### O que foi programado (07/12/2026)

Tudo no ramo `entrada-nota` (worktree `Obra360-entrada`), sem commit no fechamento deste texto. Seis agentes em
paralelo, por posse de arquivo; o núcleo das regras, a rota e a casca da aba ficaram com o coordenador.

#### Fluxo e contrato

- **Botão "Entrada de nota"** no cabeçalho da aba 2.5 (hoje 3.5), ao lado de "Bipar saída", para quem movimenta o estoque
  (módulo e obra liberados, papel diferente de consulta) numa obra ligada ao Sienge. Não depende da leitura da
  posição: a tela lê a nota e os pedidos por conta própria. Abre por `?ver=entrada`.
- **Visão "Entradas"** (`?ver=entradas`), ao lado de Posição, Movimentações e Análises: as notas que passaram pela
  entrada, com a situação (Divergente, Lançada no Sienge, Falha no lançamento; Recusada pelo Sienge e Lançando só
  em "Todas"). Vem do banco do Obra 360, então abre mesmo sem o Sienge.
- **Rota `POST /api/estoque/entrada?workId=`** com `{ action, key, purchaseOrderIds?, pairs?, entryId? }`:
  - `conferir`: chave (regra 2), ligação da obra, nota no Sienge (`GET /nfes/{chave}`, `/issuers-recipients`,
    `/itens`, `/icms`), paradas por nota de devolução, complementar ou não autorizada, nota repetida no Obra 360
    (`stock_entries` lançada ou em lançamento há menos de 15 min) e no Sienge (`GET /purchase-invoices?supplierId=
    &number=`, mesmo fornecedor, número e série), fornecedor pelo CNPJ da chave (`GET /creditors?cnpj=`), pedidos
    autorizados e em aberto do fornecedor na obra (`GET /purchase-orders?buildingId=&supplierId=&authorized=true`),
    itens e entregas dos pedidos marcados, pareamento e confronto. Não grava nada. Pedidos marcados: os da tela;
    na primeira leitura, os que a nota cita (`numeroPedido`); sem citação, o único em aberto.
  - `avisar`: refaz o confronto e, não batendo, grava a divergência (`status divergent`) e manda o e-mail. Nada vai ao
    Sienge.
  - `lancar`: o mesmo `entryId` devolve o resultado guardado sem chamar o Sienge (a tela repete o id depois de uma
    falha de rede); refaz tudo com os pedidos **relidos** do Sienge (nunca da memória de 2 minutos); lê a empresa do
    empreendimento (`GET /enterprises/{id}`, `companyId`); reserva a entrada (`sending`) ANTES da primeira gravação;
    `POST /purchase-invoices` (documento `NFE`, número, série, fornecedor, empresa, tipo de movimento 1, data do
    movimento = hoje, emissão da nota, observação com a chave, quem conferiu e os pedidos); `POST /purchase-invoices/
    {n}/items/purchase-orders/delivery-schedules` com a quantidade de cada item distribuída pelas entregas em aberto
    (da mais antiga para a mais nova, `keepBalance: true`). Depois, a posição e os pedidos guardados são descartados e
    a posição é relida, para a tela D mostrar o saldo de antes e o de agora.
  - Resultados do `lancar`: `launched` (nº interno da nota de compra, `sequentialNumber`); `refused` (o cabeçalho foi
    recusado: nada criado, com o texto do Sienge; 403 vira "sem liberação de gravação"); `failed` (sem confirmação do
    cabeçalho; ou nota criada e itens recusados ou sem confirmação, com o nº da nota para excluí-la no Sienge, porque a
    API não exclui nota). O Obra 360 nunca tenta de novo sozinho.
  - `GET /api/estoque/entrada?workId=`: a lista da visão "Entradas" (aberta ao papel consulta).
- **Paradas antes do confronto** (resposta `{ error, reason }`): `chave`, `repetida`, `nao-chegou` (404 na nota: o
  Sienge recebe a NF-e da SEFAZ horas depois da emissão), `sem-liberacao` (403), `sem-fornecedor`, `sem-pedido`,
  `nota`, `sienge`, `lancamento-incerto`, `preparo` (falha do servidor antes de falar com o Sienge: nada gravado, pode
  tentar de novo; sem motivo, a tela trata um 5xx no `lancar` como "sem confirmação").
- **Permissão nova "Aviso de divergência de nota"** (`estoque-divergencia`, só e-mail, como o "Aviso de embargo"): quem a
  tem, com a obra, recebe o e-mail de "Avisar o Suprimentos". Pensada para o Suprimentos e o engenheiro da obra.
  Ninguém está marcado ainda.

#### Regras no código (`src/domain/stock-entry.ts`, puro; 48 testes em 07/12, 56 desde 09/12)

- `parseNfeKey`: 44 dígitos (aceita espaços, pontos e barras, e a chave dentro de um texto maior), UF e mês válidos,
  dígito verificador (módulo 11), só modelo 55 (65 recebe a frase da NFC-e).
- `pairEntryItems` (ordem de 09/12/2026): escolha da tela > pedido e item escritos na nota > preço convertido (ver
  [Unidade de movimento](#unidade-de-movimento-09122026)) > descrição parecida > único que sobrou (do pedido citado,
  se citar). Um item do pedido recebe no máximo um item da nota, fora a escolha da tela. Em 07/12 a descrição era
  Jaccard de palavras ≥ 0,5 e a quantidade tinha de caber na unidade do pedido.
- `confrontEntry`: sem par é erro; em 07/12 unidade diferente era erro e as contas não seguiam (sinônimos: UND = un,
  M² = m2, sem conversão); desde 09/12 a quantidade e o unitário são convertidos para a unidade do pedido antes das
  contas; quantidade ≤ em aberto, descontando o que outras linhas da mesma nota já levam do mesmo item; unitário
  líquido da nota ((total − desconto) ÷ quantidade) = preço líquido do pedido, folga R$ 0,01; total do item folga
  R$ 0,05; frete do item = quantidade × frete unitário do pedido, folga R$ 0,05. Cada erro é uma frase com os dois
  valores e a diferença.
- Leitura tolerante do JSON do Sienge: `null` é "não informado" (não é zero); a quantidade da NF-e guarda 4 casas
  (qCom); "sheduled" (grafia do Sienge) e "scheduled" são aceitos; `codigoProdutoOuServico;` (com ponto e vírgula, como
  na especificação) também.
- `summarizeStockEntries`: lançadas, divergentes (uma por chave), falhas, recusadas, valor lançado, média e máximo de
  dias entre a emissão e a entrada, fornecedores com divergência.

#### Lançamento: como não grava em dobro

1. `stock_entries` tem índice único parcial em `nfe_key` para `status in ('sending','launched')`: duas reservas da
   mesma nota não coexistem; divergente, falha e recusada não bloqueiam uma nova tentativa (quem decide é a
   conferência do Sienge, que acha a nota criada como repetida).
2. A reserva (`sending`) entra antes do `POST`; o id (`entryId`) é gerado pela tela a cada tentativa, e repetir o id
   devolve o resultado gravado.
3. Gravação no Sienge é uma tentativa só (`siengeRequest`): sem resposta vira `failed` ("conferir no Sienge").
4. Uma `sending` com 15 minutos ou mais é trocada para `failed` pela leitura seguinte ("lançamento interrompido").

#### E-mail "Avisar o Suprimentos"

Montado inteiro pelo Obra 360 (`src/infrastructure/email/stock-entry-divergence.ts`) e entregue pela fila do Takt Hub
(`takt.email_enqueue`, modelo `obra360.html`, payload `{ html, text }`, mesmos limites do embargo). Chave de
idempotência `obra360.estoque_divergencia:<entrada>:<pessoa>`. Assunto "Nota 234089 de STROBELETRO não bate com o
pedido 31474 (Mozine)". Corpo: obra, fornecedor e CNPJ, nota (nº, série, emissão, chave), pedidos, quem bipou e quando,
as linhas com erro (descrição da nota, item do pedido, em aberto, cada erro), as que bateram resumidas, totais, a frase
"Nada foi lançado no Sienge…" e o link da visão "Entradas". Nota grande é resumida em etapas até caber. Sem destinatário,
a divergência fica gravada e a tela avisa que ninguém está marcado.

> **Desde a V1.37.2 (16/12/2026)** este e-mail sai pela caixa aplicativo@atrincorporadora.com.br ("ATR · Obra 360 (não responda)"), pela fila própria do Obra 360 (`outbound_emails`, migração 0076) e o n8n da ATR, e não mais pela fila do Takt Hub. Ver [E-mail pela caixa aplicativo@](email.md).

#### Banco (`0069_stock_entries.sql`, aplicada no `takt-hub` em 07/12/2026)

Tabela `stock_entries`: uma linha por tentativa (id da tela, obra, conta do Sienge, centro de custo, empresa, chave,
nº, série, emissão, fornecedor, pedidos, total, situação, linhas do confronto em JSON, nº de linhas com erro, nº da
nota de compra criada, corpo enviado, status e erro do Sienge, quando o aviso saiu, quem e quando). RLS ligada sem
política, grant a `service_role`, `notify pgrst`. Sem ela: a visão "Entradas" diz "indisponível", o salvar fica travado
com a frase da migração, e conferir e avisar seguem (o aviso falha ao gravar). Verificação em `migrations.ts`
(`critical: false`).

#### Código

- `src/domain/stock-entry.ts`: regras, tipos da rota e dos registros, textos.
- `src/app/api/estoque/entrada/route.ts`: o fluxo.
- `src/infrastructure/integrations/sienge/stock-entry.ts`: leituras e as duas gravações; memórias por conta (nota
  completa 10 min, fornecedor 1 h, empresa 6 h, pedidos e itens 2 min, `fresh` ignora).
- `src/infrastructure/repositories/supabase/stock-entry-repository.ts`: reserva, resultado, divergência, listas.
- `src/infrastructure/email/stock-entry-divergence.ts`: o e-mail.
- `src/modules/estoque/entry-api.ts`, `entry-view.tsx` (telas A a D), `entries-view.tsx` (tela E),
  `stock-overview.tsx` (botão e visão).
- Regra 15: `src/domain/stock-entry-report.ts` (contas puras: janela de 90 dias, dias da emissão à entrada,
  fornecedores, soma das obras, bloco da aba 0 e da semana), painel em `src/modules/dashboard/extras/stock-entry-panel.tsx`
  (aba 0, cartão "2.5 Entradas de nota" em Controles de obra e as listas completas do PDF), aba Estoque do Dashboard
  geral (três tabelas dos últimos 90 dias: por obra, divergências por fornecedor e últimas entradas, 10 linhas e "Ver
  todas (N)"; tour `stock-portfolio-entries`), resumo semanal (seção "Entradas de nota (2.5)", ver
  [docs/resumo-semanal.md](resumo-semanal.md)). Na aba 0 o dado vem pela leitura de extras (`entradas=1`, só para quem tem
  Estoque) e o painel não entra na lista "Quadros".
- Claudia: `consultar_estoque` traz, em toda chamada, uma linha por obra com as entradas dos últimos 90 dias (lançadas e
  valor, divergentes, falhas, recusadas, dias da emissão à entrada, fornecedores com divergência, última entrada) e ganhou
  `foco: "notas"` (até 30 entradas, com filtros `busca`, `situacao` e `dias`; divergentes mostram os erros, falhas e
  recusadas a resposta do Sienge). Sem a 0069, diz que a entrada de nota não está disponível e segue. Manual em
  `manual/estoque.ts` (seções `estoque-entrada-nota` e `estoque-entradas`), `acesso-configuracoes.ts` (permissão
  "Aviso de divergência de nota"), `resumo-semanal.ts`, `geral.ts` e `agente.ts`; prompt em `infrastructure/agent/chat.ts`.
- Tour: `src/modules/tour/pages/estoque.ts` (`stock-entry`, `stock-entries`) e `estoque-geral.ts`
  (`stock-portfolio-entries`).
- Testes: `tests/stock-entry*.test.ts`, `tests/stock-entry-report.test.ts` e `tests/agent-stock-entries.test.ts`; os de
  `delete-work`, `module-access`, `tour-targets`, `agent-manual`, `agent-global-tools` e `agent-module-reports` foram
  atualizados.
- Fora das telas, por falta de campo no contrato: data da entrada e observação (tela B do modelo) e "pedido entregue"
  (tela D). A data do movimento é hoje; a observação do Sienge é a padrão (chave, quem conferiu, pedidos).

#### Decisões tomadas na implementação, a conferir com o dono do produto

- Pedidos de **cadastros diferentes do mesmo CNPJ** (dois credores com o mesmo CNPJ) não entram na mesma nota: o
  cabeçalho tem um fornecedor só.
- A **data do movimento** é o dia do lançamento (Brasília); a de emissão vem da nota.
- Nota **sem data de emissão** no Sienge não entra (a API exige a data).
- Frete: comparado por item (quantidade × frete unitário do pedido). Pedido com frete no cabeçalho e nota com frete nos
  itens dará erro de frete: a decidir com o Suprimentos se vale a alternativa em porcentagem da regra 8.
- O papel consulta vê a visão "Entradas", mas não bipa.

#### Validações (07/12/2026)

- Leituras reais com a credencial local, só consulta: `GET /creditors?cnpj=` acha o fornecedor com ou sem máscara;
  `GET /enterprises/34` traz `companyId: 7`; `GET /purchase-orders?buildingId=34&authorized=true&status=PENDING` lista
  14 pedidos. `GET /nfes` respondia 403 até a liberação do Gabriel (17h29); às 20h, a NF-e inteira já vinha (ver
  Dependências externas).
- Testes de unidade com Sienge e Supabase simulados. **Nenhuma gravação real** no Sienge nem no banco.
- CI local completa no ramo inteiro em 07/12/2026 (`verify:portal-kit`, `tsc`, `lint` sem erro, `prettier`, testes de
  unidade, `validate:migrations`, `build` e `e2e` 12 verdes) e `npm audit` sem alerta alto. A 0069 foi aplicada no
  `takt-hub` na noite de 07/12/2026 (tabela, 4 índices, RLS e grant ao `service_role` conferidos no catálogo, iguais
  aos da `stock_movements`), e o código subiu como V1.22.1 (`6e6d9f91fa38`).
- Pendente: QA no navegador logado em produção; marcar em Configurações → Acessos quem recebe o "Aviso de divergência
  de nota"; o primeiro lançamento real (nota pequena, com pedido no Sienge), com aviso ao Gabriel e OK do dono do
  produto; combinar com o fiscal (Amanda) que a nota lançada pela API vai sem a chave no campo próprio (a chave fica
  nas observações).

### Unidade de movimento (09/12/2026)

**Situação (09/12/2026, noite): publicado em produção como V1.27.1 (`6eb4a53b4d9f`, anterior `e1bfd629c48f`; `ver`
conferido depois); nenhuma migração; nenhum lançamento real no Sienge.** Pedido no grupo da Coordenação de Suprimentos em 09/12/2026: o Gabriel quer que o
painel leia o fator de conversão da unidade de medida (desinfetante em litros no pedido, cadastrado no Sienge em un e
galão), e a Fabi, um painel próximo ao do Sienge, com as unidades de medida cadastradas à mostra (o círculo vermelho do
print dela marca as colunas Qtd. pendente, Qtd. atendida e Un. de movimento). Com a regra 7 de 07/12 ("unidade
diferente é erro"), a NF-e de 5 un de desinfetante contra o pedido em litros travava.

- **Modelo de UX (canvas com resumo, 8 regras numeradas e telas A–C):** https://claude.ai/artifact/NswRQiiGzTANaM8gzaEite
  (privado). Aprovado pelo dono do produto em 09/12/2026 com todas as recomendações ("aprovado, pode codar"). A regra 7
  do modelo de 07/12 sai e dá lugar às regras 1 a 5 abaixo.

#### O que o Sienge tem (leituras de 09/12/2026, só consulta)

- `GET /building-cost-estimations/{obra}/resource-units-of-movement?resourceId=` traz as unidades ativas de cada insumo:
  `unitOfMeasureSymbol`, `unitOfMeasureDescription`, `conversionFactor` e `isDefault`. Só no Blentt são 5.608. O usuário
  de API do Obra 360 já lê a rota.
- O fator é sobre a **unidade padrão do insumo**: desinfetante (l padrão; 1 un = 5 l; 1 lt = 5 l), detergente (l padrão;
  1 un = 5 l; 1 ud = 0,5 l), papel higiênico (un padrão; 1 pct = 4 un). No cadastro da ATR "lt" é lata, não litro: por
  isso os sinônimos do Obra 360 (lt = l) não valem para achar a unidade no cadastro, só o símbolo exato.
- O pedido nem sempre está na unidade padrão (o papel higiênico 1017 foi pedido em pct). Por isso a conta usa os dois
  fatores.
- A nota de compra pela API (`POST /purchase-invoices/{n}/items/purchase-orders/delivery-schedules`) **não tem campo de
  unidade**: `deliveredQuantity` está na unidade do pedido. O Obra 360 converte antes de enviar.
- Nota real usada no modelo e nos testes: NF-e 54351 da Forttel (Blentt, obra 35, R$ 497,30, 7 itens) contra o PP 31681.
  Com a ligação de 07/12, nenhum item ligava sozinho (o fornecedor escreve "DESINFETANTE 05L LAVANDA - QUIMICPAR" onde o
  pedido diz "Desinfetante"); com a de 09/12, 6 dos 7 ligam pelo preço. O papel higiênico rolão (4 FD, unidade pct de 8)
  dá 32 rolos contra 30 pendentes: divergência real, que a tela mostra.

#### Regras aprovadas (resumo; o texto completo está no canvas)

1. Unidades e fatores vêm do cadastro do insumo no Sienge, lidos na hora para os insumos do pedido (memória de 15
   minutos). Nada se cadastra no Obra 360; faltando unidade, o Suprimentos cadastra no Sienge.
2. Coluna "Un. de movimento", como no Sienge, com a lista das unidades cadastradas e o fator em cada uma ("un · 1 un =
   5 l"). A unidade que o fornecedor escreveu continua à mostra no lado da nota.
3. A lista já vem escolhida: a unidade em que o custo da nota bate com o preço do pedido (folga R$ 0,01); empate, a de
   mesmo nome da unidade da nota; nenhuma, a de mesmo nome; senão, a do pedido. A tela diz a origem ("pelo preço", "pelo
   nome da nota", "a do pedido", "única cadastrada", "escolhida na tela") e destaca a quantidade atendida ("30 pct").
4. Quantidade no pedido = quantidade da nota × fator da unidade escolhida ÷ fator da unidade do pedido; custo unitário
   na unidade do pedido = custo líquido da nota ÷ essa razão (5 un × 5 ÷ 1 = 25 l; R$ 9,11 ÷ 5 = R$ 1,822 o litro). O
   confronto (quantidade até o pendente, unitário, total e frete, com as mesmas folgas) é feito na unidade do pedido.
5. Unidade do pedido fora do cadastro, ou com fator zerado: a linha trava com "A unidade do pedido (pct) não tem fator
   no cadastro do insumo no Sienge: peça ao Suprimentos o cadastro da unidade de movimento." Insumo com uma unidade só
   mostra só ela, e a conta é a de antes.
6. Ligação automática: depois do pedido e item escritos na nota, entra o **preço convertido** (o item da nota cujo
   custo, numa das unidades cadastradas, bate com o preço de um único item do pedido, e vice-versa, com a quantidade
   cabendo no pendente; empate fica para a pessoa); depois a **descrição**, que passa a contar as palavras do insumo do
   pedido que aparecem na nota (≥ 0,6).
7. Desenho do Sienge, linha a linha: à esquerda a nota (descrição, quantidade, unidade, valor, NCM); à direita a entrega
   do pedido ligada (código, insumo, pendente, atendida, unidade de movimento, valor, pedido); na ponta a situação com o
   erro escrito; embaixo, as entregas que a nota não atende. No celular, cada linha vira um cartão.
8. Ao Sienge vai a quantidade convertida (25 l), com o saldo do pedido mantido. A entrada guarda a unidade escolhida, o
   fator e a quantidade da nota.

#### Como ficou no código

- `src/domain/stock-entry.ts`:
  - `UnitOfMovement`, `normalizeUnitsOfMovement` (padrão primeiro, sem símbolo repetido) e `withUnits`, que põe
    `units` em cada item do pedido: `null` quer dizer "cadastro não lido", `[]` "lido e vazio".
  - `entryUnitOptions(item)` dá as opções com a razão f(escolhida) ÷ f(pedido). Sem leitura, ou com cadastro vazio, só
    a unidade do pedido com razão 1, que é o comportamento de antes. Pedido fora do cadastro ou com fator ≤ 0 dá
    `orderUnitMissing` (regra 5). Unidades com fator ≤ 0 ficam de fora.
  - `pickEntryUnit(nota, pedido, escolhida)` aplica a regra 3: a escolha da tela, se estiver no cadastro, depois a
    única, o preço, o nome e a do pedido. Ela devolve a origem (`UNIT_ORIGIN_LABEL`).
  - `unitFactorLabel` monta "1 un = 5 l" ou "padrão do insumo".
  - `pairEntryItems` segue a nova ordem, com unicidade mútua no preço, repetida até estabilizar. Cada par sai com
    `unit` e `unitOrigin`, e `EntryPairChoice` aceita `unit`.
  - `descriptionSimilarity` passou a ser palavras comuns ÷ palavras do pedido (`DESCRIPTION_MATCH = 0,6`). Palavra com
    número só casa igual. Palavra só de letras casa por prefixo de 3 letras ou mais.
  - `confrontEntry` monta `ConfrontLine.conversion` (unidade, fator, razão, quantidade e unitário convertidos, origem,
    se o cadastro foi lido). As frases mudaram: "Quantidade maior que a pendente no pedido: nota 4 FD = 32 rol,
    pendente 30 rol (2 a mais).", "Custo unitário diferente (por l): …".
  - Totais, frete, saldo usado por outras linhas, `buildInvoiceDeliveries` e a soma de entrada no estoque usam a
    quantidade convertida.
  - `StockEntryLine` guarda `movementUnit`, `factor`, `orderQuantity` e `unitOrigin`, opcionais porque as entradas
    antigas não têm. `entryLineConversion` escreve "5 un = 25 l". `parseStockEntryRequest` aceita `unit` (até 20
    caracteres).
- `src/infrastructure/integrations/sienge/stock-entry.ts`: `readUnitsOfMovement(obra, insumos, conta)`, uma leitura
  por insumo em paralelo limitado, com memória de 15 minutos por conta, obra e insumo. Insumo sem unidade fica
  guardado como `[]`, e erro sobe para quem chamou.
- `src/app/api/estoque/entrada/route.ts`: lê as unidades dos insumos dos pedidos. Se o Sienge recusar (`SiengeError`),
  registra no log e segue sem cadastro (`units: null`). Nesse caso, unidade diferente volta a travar com a frase "o
  cadastro de unidades do insumo não pôde ser lido do Sienge".
- Tela (`entry-view.tsx`): linhas no desenho do Sienge, seleção "Un. de movimento" com o fator, origem da escolha,
  entregas não atendidas embaixo e cartões no celular. A tela de entrada passou de 72rem para 80rem de largura
  máxima, e a grade de 10 colunas só liga com o painel do confronto a partir de 72rem (container query): janela de
  1536 px ou mais com o menu aberto. Abaixo disso, cada linha vira um cartão com a nota e o pedido lado a lado (a
  partir de 48rem) ou empilhados (celular). Assim as duas listas não cortam o texto, o que acontecia a 1366 px.
  Unidade única aparece como texto ("única cadastrada"), e não como lista travada. Visão "Entradas" (`entries-view.tsx`) e e-mail de divergência
  mostram a conversão.
- Claudia: o manual (`manual/estoque.ts`) e as respostas de `consultar_estoque` sobre notas explicam a unidade de
  movimento.
- Sem migração: as linhas do confronto já são gravadas em JSON (`stock_entries.lines`).

#### Validações (09/12/2026)

- Leituras reais, só consulta: unidades do Blentt (desinfetante, detergente, papel higiênico, rolão), NF-e 54351 e PP
  31681. **Nenhuma gravação** no Sienge nem no banco.
- Testes de unidade: `tests/stock-entry.test.ts` (56, com a NF-e 54351 e o PP 31681 reais como dados de teste: 6 pares
  pelo preço, rolão divergente, totais R$ 497,30 × R$ 511,00, entregas com 25 l) e `tests/stock-entry-sienge.test.ts`
  (uma leitura por insumo, memória de 15 minutos, cópias, outra conta e outra obra, 403 subindo).
- Prévia local no navegador (página temporária, já apagada, com respostas simuladas pela NF-e 54351 e pelo PP 31681 e
  com as contas reais do domínio), a 1600, 1536, 1440, 1366, 1100 e 390 px. Seis linhas batem e o rolão, trocado para
  pct, dá "Não bateu" com as três frases. O Vassourão aparece em "Entregas dos pedidos que esta nota não atende". O
  console ficou sem erro. A 1366 px a grade cortava o texto das listas, e foi isso que levou à mudança de largura
  acima.
- CI local completa no ramo (`verify:portal-kit`, `tsc`, `lint` sem erro, `prettier`, 2512 testes de unidade,
  `validate:migrations`, `build` e `e2e` 12 verdes).
- CI do GitHub e Imagem verdes em `6eb4a53`. Na primeira rodada, o job "Fumaça no navegador" falhou ao instalar o
  navegador (o apt do runner não achou pacotes de fonte) e passou na segunda. Publicado com o OK do dono do produto.
- Pendente: QA logado em produção com a NF-e 54351 e o primeiro
  lançamento real (só com OK). A resposta ao grupo da Coordenação de Suprimentos não foi enviada.

### Insumo fora do estoque e excluir o lançamento (11/12/2026)

**Situação: publicada como V1.31.1 (`e34a2a57231c`) em 11/12/2026. Migração `0075_stock_entry_exclusion.sql`
aplicada no `takt-hub` no mesmo dia, antes da publicação, com o OK do dono do produto.**

#### De onde veio

Em 11/12/2026 a Fabiana (Suprimentos) fez o primeiro lançamento real pela tela: NF-e 71660 da URCONSIL, Atmos, PP 31894,
nota de compra 35451, R$ 124,20 (10 un de detergente). No mesmo dia a Giovanna aprovou o fluxo pelo WhatsApp e mandou
quatro pontos. Este trabalho atende dois deles; os outros dois (lançar pela chave de acesso, por causa do NCM, e
quantidade do pedido editável em pedido parcial) seguem abertos. A resposta a ela foi enviada no mesmo dia, com o OK do
dono do produto, e já anunciava as duas mudanças.

A tela de resultado mostrou "+10 un" com "Saldo agora 0 un". A leitura do Sienge, feita só para consulta em 11/12/2026,
explicou o caso:

- A nota 35451 existe e o PP 31894 ficou atendido com 10 un (`GET /purchase-invoices/deliveries-attended`). O corpo
  enviado (empresa 10, fornecedor 1361, entrega do item 1, saldo mantido) estava certo.
- O item da nota veio com `flagStockMovement: "N"` e sem `stockMovementNumber`. Não houve movimento de estoque: dos
  2.350 movimentos do centro de custo 32 em 12 meses, nenhum é de detergente (insumo 995).
- Isso não é coisa da API. Notas lançadas à mão também deixam insumo fora do estoque. Na nota 35366 (INTEGRADOR, sem
  chave) o arame entrou e o aço CA-50 8 mm não. Na 35449 (TIFANY.SANTOS) o CA-50 10 mm entrou e o 8 mm e o CA-60 não.
  Nos dois casos o pedido e a apropriação são iguais. O que decide é o cadastro do insumo no Sienge, que a API não
  mostra (`building-cost-estimations/{obra}/resources` só traz id, descrição, unidade e categoria). Nas notas lançadas
  pela chave pelos almoxarifes (35403 e 35411) todos os itens movimentaram.
- Consequência para o código: o comentário "é essa ligação que dá a entrada no estoque do Sienge" estava errado. A
  ligação baixa o pedido; quem decide se o insumo entra na posição é o Sienge.
- Achado lateral, sem efeito: `GET /purchase-invoices/{n}` devolve `companyId` diferente da lista
  (`GET /purchase-invoices?...`): 13 × 10 na 35451, 8 × 7 em outras. A lista bate com a empresa do empreendimento.

#### Comportamento

1. **Aviso de insumo fora do estoque.** Depois de lançar, a rota lê os itens da nota criada
   (`GET /purchase-invoices/{n}/items`, sem memória). Os insumos com algum item `flagStockMovement` diferente de "S" e
   sem número de movimento vão para `stock_entries.stock_unmoved`. Na tela D, a coluna "Entrou" desses insumos diz
   "Não entrou", com a quantidade "baixada do pedido" embaixo. A frase de cima passa a "1 de 2 insumos entraram no
   estoque" ou "O insumo não entrou no estoque do Sienge". Uma caixa âmbar explica que é regra do cadastro do insumo
   no Sienge, e não falha do Obra 360, e manda falar com o Suprimentos se o insumo deveria entrar. Se essa leitura
   falhar, a entrada fica "não conferida" (nulo) e a tela mostra como antes: a nota já está lançada.
2. **Excluir o lançamento.** A API do Sienge não exclui nota de compra. No detalhe da entrada (visão "Entradas"),
   "Excluir lançamento" explica os dois passos: excluir a nota de compra no Sienge e depois confirmar aqui, com motivo
   obrigatório (5 a 500 caracteres). A rota relê a nota pelo número interno (`GET /purchase-invoices/{n}`). Se ainda
   existe (mesmo número e fornecedor), recusa: "A nota de compra 35451 ainda está no Sienge…". Se voltou 404, ou se o
   número interno agora é de outra nota, marca a entrada como `excluded` ("Excluída"), com quando, quem e o motivo, e
   descarta a posição e os pedidos guardados, porque o saldo do pedido voltou. Pode excluir a lançada e a falha em que
   o Sienge criou a nota sem os itens.
3. **A chave fica livre.** O índice único parcial da chave (0069) só olha `sending` e `launched`, e a conferência de
   nota repetida no Sienge não acha mais a nota. Por isso a mesma NF-e pode ser bipada de novo, sem mexer no índice.
4. A excluída aparece como "Excluída" (tom neutro) na visão "Entradas", com filtro próprio, e no Dashboard geral, na
   aba 0, no PDF, no resumo semanal e na Claudia. Ela não conta como lançada nem soma valor. O resumo ganhou
   `excluded` e `unstocked` (lançadas com insumo fora do estoque).

#### Decisões tomadas na implementação, a conferir com o dono do produto

- **Quem exclui:** quem pode movimentar o estoque (`canWriteStock`: módulo, obra e papel diferente de consulta), o
  mesmo que lança. A proteção é o Sienge: o Obra 360 só marca depois de conferir que a nota sumiu de lá, e a exclusão
  no Sienge tem as permissões dele. Não criei permissão nova.
- **Insumo em duas linhas da nota com só uma movimentada:** conta como fora do estoque (entrou pela metade).
- **Nota diferente no mesmo número interno:** vale como excluída. O Sienge não deveria reaproveitar o número.
- **Entrada lançada antes desta versão:** fica "não conferida" (sem aviso). A única, a da NF-e 71660, foi preenchida
  à mão com `stock_unmoved = '{995}'` logo depois da 0075 (11/12/2026, com o OK do dono do produto), e passa a mostrar
  o detergente fora do estoque.

#### Código

- Migração `0075_stock_entry_exclusion.sql`:
  - troca a verificação da situação (sai toda check de `status`, qualquer que seja o nome, e entra
    `stock_entries_status_check` com `excluded`);
  - cria `stock_unmoved integer[]`, `excluded_at`, `excluded_by`, `excluded_by_name` e `exclusion_reason`.
  - Sem ela, a leitura das entradas responde "indisponível" (a lista pede as colunas novas): **aplicar antes de
    publicar**. A versão no ar continua funcionando com ela.
  - Sonda em `migrations.ts` (coluna `exclusion_reason`).
- `src/domain/stock-entry.ts`:
  - situação `excluded`;
  - campos novos em `StockEntryRecord`;
  - `normalizeInvoiceStockItems`, `unmovedResourcesOf`, `unmovedLinesOf`, `canExcludeStockEntry` e
    `invoiceStillInSienge`;
  - ação `excluir` com `reason` em `parseStockEntryRequest`;
  - `moved` em `StockEntryStockLine`;
  - mensagens `unmoved`, `stillInSienge`, `excludeNotAllowed` e `excluded`;
  - `excluded` e `unstocked` no resumo.
- `src/infrastructure/integrations/sienge/stock-entry.ts`: `readInvoiceStockItems` e `readPurchaseInvoice` (404 vira
  `found: false`; outro erro sobe).
- Repositório: colunas novas na leitura e nos conversores, `stockUnmoved` em `finishStockEntry` e `excludeStockEntry`.
  A troca só vale se a entrada ainda estiver na situação lida; senão devolve nulo.
- Rota `/api/estoque/entrada`:
  - leitura dos itens depois de lançar e `moved` nas linhas da tela D;
  - ação `excluir`;
  - `storedLaunch` responde a entrada excluída.
- Telas:
  - `entry-view.tsx`: aviso e célula "Não entrou";
  - `entries-view.tsx`: filtro Excluída, selo de insumo fora do estoque, caixa no detalhe e seção "Excluir
    lançamento" para quem movimenta o estoque;
  - `stock-overview.tsx`: passa a liberação.
- Dashboards e PDF (`stock-entry-report.ts`, `stock-portfolio.tsx`, `stock-entry-panel.tsx`,
  `dashboard-overview.tsx`): coluna "Excluídas" e a linha "N com insumo fora do estoque" no quadro de entradas do
  Dashboard geral, na aba 0 e no PDF; a lista leva `unmoved`, `excludedAt`, `excludedByName` e `exclusionReason`.
- Resumo semanal (`weekly-report-types.ts`, `weekly-report.ts`, `stockEntryWeekOf`): a semana conta as excluídas e as
  lançadas com insumo fora do estoque, e entra o 9º ponto de atenção "N notas lançadas com insumo fora do estoque do
  Sienge (obra), a conferir com o Suprimentos". O manual do resumo (`manual/resumo-semanal.ts`) explica.
  `docs/resumo-semanal.md` não foi mexido neste ramo (há edição de outra sessão na pasta principal); o registro fica
  aqui.
- Claudia (`agent-module-reports.ts`, `STOCK_TOOL_SPEC`): `consultar_estoque` aceita `situacao: excluida`; a excluída
  sai com quando, quem e o motivo; a lançada ganha "sem entrada no estoque do Sienge: {insumos}" e passa a pedir
  atenção em "todas" as obras; a busca acha quem excluiu e o motivo. A descrição explica os dois passos e que a
  Claudia não lança, não refaz nem exclui nota. "cancelada" não virou sinônimo de "excluida", para não confundir
  com nota cancelada na SEFAZ. Manual: seção `estoque-entradas` com "Insumo fora do estoque" e "Excluir o
  lançamento", e ajustes em `estoque-entrada-nota`, `estoque-visao-geral`, `estoque-quem-faz-o-que` e
  `estoque-dashboard-geral`.
- Tour: passos "Entradas" da aba 2.5 (`tour/pages/estoque.ts`) e do Dashboard geral (`tour/pages/estoque-geral.ts`)
  citam a Excluída.
- **Ficou de fora de propósito:** o prompt do sistema da Claudia (`infrastructure/agent/chat.ts`) e o manual
  `agente.ts` ainda listam as situações sem "Excluída". A sessão da FVS tem edição não commitada nessas mesmas linhas;
  acrescentar depois que aquele trabalho entrar no main. O sentido atual continua certo ("você não exclui nota").

#### Validações

- Leituras reais, só consulta (11/12/2026): nota 35451 e itens, PP 31894 (itens, apropriação e entregas atendidas),
  posição e movimentos do centro de custo 32, notas 35366, 35403, 35411 e 35449, 666 notas de compra de 01/11 a 11/12
  (348 sem chave) e registro `stock_entries` da NF-e 71660. **Nenhuma gravação** no Sienge nem no banco.
- Testes de unidade novos:
  - domínio: itens da nota com as amostras reais, insumos fora, quem pode excluir, nota ainda no Sienge, motivo e
    resumo;
  - repositório: conversores da 0075, `stock_unmoved` no fim do lançamento, exclusão condicionada à situação e chave
    livre depois;
  - Sienge: itens sem memória, 404 da nota como "não achada" e outra conta.
- CI completa no worktree (11/12/2026): `verify:portal-kit`, `typecheck`, `lint`, `format:check`, 2.597 testes (0
  falhas), `validate:migrations` (com as conferências da 0075: `excluded` aceita, situação inventada recusada, a
  excluída não segura a chave e `stock_unmoved` grava), `build` e e2e (12 de 12).
- Navegador com APIs simuladas (`next dev`, Supabase falso, Playwright), 1366 px e 390 px:
  - lista: selo "1 insumo fora do estoque", filtro "Excluída · 1", a excluída com quando, quem e o motivo;
  - detalhe: caixa "Insumo fora do estoque"; motivo curto barrado; a primeira tentativa recusada ("A nota de
    compra 35451 ainda está no Sienge…", nada muda); a segunda marca "Excluída", o foco vai para o aviso e a lista
    se atualiza;
  - tela D: "1 de 2 insumos entraram no estoque", a caixa âmbar e "Não entrou · 10 un baixados do pedido";
  - nenhum erro no console além do 409 simulado.
- 0075 aplicada em 11/12/2026 numa transação, pelo pooler: verificação nova da situação com `excluded`, as cinco
  colunas no catálogo e a leitura REST com a chave de serviço devolvendo as colunas novas. A NF-e 71660 ficou com
  `stock_unmoved = {995}`.
- Publicação (11/12/2026): CI e Imagem verdes no GitHub, `ver` com `30f2a27d3750` no ar (ancestral do novo) e
  `publicar e34a2a57231c` OK; o `ver` seguinte confirmou `e34a2a57231c`.
- Pendente: QA logado em produção, a primeira exclusão real (depende de o Suprimentos excluir uma nota no Sienge) e conferir se o 404 é
  mesmo a resposta do Sienge para nota excluída.

## Decisões

1. **Posição sempre do Sienge, sem saldo próprio** (dono do produto, 30/11/2026).
2. **Adaptador, não tela nova:** o Sienge entra no formato `StockData`; as telas mudaram pouco.
3. **Sem leitura, sem número:** fora do `ok` não se mostra saldo, nem na Claudia, nem no Dashboard geral.
4. **Cadastro continua no Obra 360,** porque código de barras e mínimo são dados daqui.
5. **Só a saída bipada é lançada no Sienge** (dono do produto, 30/11/2026); a entrada não é lançada e o
   ajuste continua desligado. Ver a seção da saída.

Decisões tomadas na implementação, **a conferir com o usuário**:

1. **Movimentos com memória de 60 minutos** (a posição, 15): os movimentos de 90 dias podem ser dezenas de
   páginas pagas. Efeito: a "última movimentação" pode estar até 1 hora atrás do saldo.
2. **Um minuto sem chamar o Sienge depois de um 403:** "Tentar de novo" dentro desse minuto devolve a mesma
   recusa sem gastar chamada.
3. **Dashboard geral sem movimentos,** para poupar cota.
4. **"Quem mais retirou" virou "Saídas por tipo de movimento".**
5. **Parado além da janela:** "sem movimento há mais de N dias".
6. **Insumo novo do Sienge é criado numa leitura (`GET`)**, com quem abriu a tela como autor, inclusive
   quando é do papel consulta.
7. **Nome repetido ganha " (Sienge id)"**; se nem assim couber, a leitura inteira vira `error`.
8. **Posição lida e movimentos não** (`movementsError`): a posição aparece e a tela avisa.
9. **Sem a 0062, o módulo inteiro fica indisponível,** inclusive o cadastro (pedido na tarefa).
10. **A coluna "Quem registrou" e a hora saíram** das Movimentações: o Sienge não as informa.
11. **A Claudia aceita "dias" até 90** (eram 365).
12. **A tabela da Posição não ganhou colunas de custo médio e valor** (o valor continua nas Análises), para
    não mudar o modelo aprovado sem mostrar antes.

## Validações

Feitas em 30/11/2026 para a correção de rumo:

- **Testes de domínio e de adaptador** (`node:test`): `tests/stock.test.ts` (razão do Sienge, ponto único,
  posição, análise, situações da ligação, matriz com obra sem leitura), `tests/stock-inventory.test.ts`
  (normalização das duas respostas pela especificação, janelas de 15 e 60 minutos, pedidos simultâneos, 403
  com memória de 1 minuto, movimentos recusados com a posição valendo, `stockSiengeFailure`, cadastro do
  insumo novo, adaptador), `tests/stock-sienge.test.ts` (importação gravando o id) e
  `tests/stock-report.test.ts` (relatórios da Claudia com leitura, sem leitura e em várias obras).
- **Sequência do `ci.yml`:** `verify:portal-kit` OK (26 arquivos); `typecheck` sem erro; `lint` com 0 erros e
  34 avisos (os mesmos 34 de antes); `format:check` OK; `npm test` com 1.981 testes, todos passando;
  `validate:migrations` OK (com a 0062, num PostgreSQL isolado); `build` OK; `test:e2e` com `CI=1`, 10 de 10.
- **Rotas reais no `next dev`** com Supabase falso e sem as variáveis do Sienge: `GET /api/estoque` devolveu
  `sienge: { status: "unlinked" }`; `POST /api/estoque/commands` devolveu 409 com a mensagem da bipagem para
  `register_batch` e `adjust_item`, e seguiu até as regras para `set_minimum`.
- **Telas no navegador** (Playwright, `/api/estoque*` simuladas com dados montados pelo adaptador real), em
  1440×900 e em 390×844: Posição, Movimentações, Análises e Insumos com leitura `ok`; os quatro avisos
  (`denied`, `unlinked`, `unconfigured`, `error`) com "Tentar de novo" relendo e o cadastro aberto;
  movimentos recusados com a posição valendo; papel consulta; `?ver=bipar` caindo na Posição; tour (com o
  botão "Próximo" dentro da tela em todos os passos); Dashboard geral com duas obras lidas e duas sem
  leitura. Sem rolagem lateral e console sem erro nem aviso.

**Não validado:**

- **a leitura real do Sienge** (403 nos dois recursos): formato das respostas, paginação, tempo e custo em
  chamadas da leitura de 90 dias de movimentos;
- a gravação real no banco (`syncSiengeStockItems`, `loadStockRegistry`): o banco das validações era falso (a
  0062 foi aplicada depois, na publicação);
- a Claudia respondendo de fato com o relatório novo;
- uso logado em produção, por administrador e por não administrador.

### QA no navegador da primeira versão (30/11/2026, antes da correção de rumo)

Telas abertas com `next dev`, Supabase falso e `/api/estoque/*` respondidas por um servidor em memória que
usa as regras reais (`parseStockCommand`, `planStockCommand`, `stockApplied`), em 1440×900 e em 390×844 com
toque: Posição (filtros, ajuste, mínimo), Movimentações (filtros, "Ver mais" com 260 linhas, CSV), Análises
(7, 30 e 90 dias), Bipar (leitor por teclado, código novo ligado e cadastrado, busca por nome, entrada com
preço, saída acima do saldo, troca de modo, sair com lote, câmera com `BarcodeDetector` simulado e sem ele),
Insumos e etiquetas, folha de etiquetas, Dashboard geral, tours, papel consulta e obra vazia. Console sem
erro nem aviso do React.

Defeitos achados e corrigidos:

1. **Análises no celular:** as tabelas de Cobertura e da Curva ABC tinham largura mínima de 400 px e
   escondiam as colunas "Cobertura", "Valor" e "Parte"; agora cabem na tela.
2. **Entradas e saídas por semana em 90 dias:** o gráfico rola de lado e abria nas semanas mais antigas,
   cortando as recentes; agora abre no fim.
3. **Bipar no computador:** a unidade ao lado da quantidade aparecia cortada ("s…") e o nome do insumo
   quebrava em três linhas; a unidade foi para baixo do nome e as colunas foram reequilibradas.
4. **Câmera:** ao voltar do quadro "Código novo" com a câmera ainda apontada para o produto, o código era
   lido de novo (reabria o quadro ou somava 2); a pausa agora conta como código ainda visto.
5. **Tour:** o passo da tabela (alvo mais alto que a tela, texto longo) deixava o botão "Próximo" fora da
   tela; o passo aponta para os filtros e os textos encurtaram. O passo "Visões" dizia "cinco visões" no
   alternador, que tem três.

Fica registrado, sem correção: o cartão do tour (`tour-overlay.tsx`, de todo o sistema) é posicionado
contando com cerca de 220 px de altura; passo com texto longo e alvo alto pode ficar com o botão fora da
tela em qualquer aba.

## Correção: aba 2.5 do Blentt não abria (01/12/2026, V1.8.2)

**Sintoma:** a aba 2.5 (hoje 3.5) do Blentt respondia "Não foi possível carregar o estoque da obra" (502), enquanto a
leitura do Sienge do centro de custo 35 funcionava (218 saldos, 1.206 movimentos em 90 dias, ~18 s).

**Causa:** a leitura liga cada insumo citado pelo Sienge ao cadastro da empresa (`syncSiengeStockItems`).
Antes de criar os que faltam, ela procura no cadastro os nomes candidatos (o nome e o nome com
" (Sienge id)") por `.in('name_key', lote)` do supabase-js. Esse `.in()` só põe aspas quando o texto tem
vírgula ou parênteses e não escapa a aspa de dentro. Os nomes com polegada e parênteses
(`porca sextavada 1/4" (sienge 5324)`, 12 no lote do Blentt) embaralhavam a lista no PostgREST, sem erro: os
outros nomes do mesmo lote deixavam de ser achados. Um deles, "Cabo Flexível (PVC) - 750V 70°C 2,5 mm² /
Amarelo" (insumo 1123), já existia no cadastro com outro insumo do Sienge (5389, vindo de outra obra). O plano
mandou criá-lo com o mesmo nome, o banco recusou (`stock_items_name_key_key`, 23505) e a leitura inteira caiu.

O Dashboard geral (que lê só a posição) já tinha cadastrado às 10h31 os insumos com saldo; os 162 que faltavam
no Blentt aparecem só nos movimentos (locações, por exemplo) e só a aba 2.5 os cadastra.

**Correção:**
- `postgrestInList` (`stock-repository.ts`) monta a lista do filtro `in` com cada texto entre aspas e as aspas e
  barras invertidas de dentro escapadas; `selectIn` e a exclusão de códigos de barras usam `.filter(col, 'in', …)`.
- `syncSiengeStockItems` refaz o plano uma vez com o cadastro relido quando a gravação volta como conflito de
  nome (duas obras lidas ao mesmo tempo no Dashboard geral podem citar insumos diferentes de mesmo nome).

**Validação (01/12/2026):** no banco de produção, só leitura: com o lote real do Blentt (324 chaves), o `.in()`
antigo achava 0 nomes e a correção acha 1, o mesmo que a conexão direta conta. As 162 inclusões do plano,
testadas numa transação desfeita: 161 de 162 passavam antes (falhava o cabo) e 162 de 162 com a busca
corrigida. Testes de unidade em `tests/stock-postgrest-in.test.ts`.

**Em produção (01/12/2026, V1.8.2 em `22372dc57c3f`):** na primeira abertura da aba 2.5 do Blentt, às 15h52,
entraram 155 insumos no cadastro, todos de uma vez. A leitura do Sienge daquele momento (218 saldos e 1.188
movimentos desde 03/09) cita 437 insumos, e os 437 estão ligados no cadastro. Os 7 da lista do diagnóstico que
não entraram (locações, filtro, bocal, um registro) não têm movimento na janela de 90 dias que a tela usa: a
conta do diagnóstico pegou um dia a mais. Entram sozinhos se voltarem a aparecer no Sienge.

## Ajuda do leitor de código de barras (01/12/2026, V1.11.2)

O dono do produto não achou "como fica a interface quando se conecta o leitor". Não existe passo de conectar: o
leitor de mão funciona como um teclado e o navegador não sabe que ele existe. A explicação que havia era um aviso
azul no pé da tela de bipar, só no computador (`hidden lg:block`).

- **O que mudou:** em `scan-view.tsx`, o componente `ReaderHelp` (um `<details>` recolhido,
  `data-tour="stock-reader-help"`) fica logo abaixo do campo "Código ou nome do insumo", **no celular e no
  computador**, com seis itens: ligar (USB pluga; Bluetooth pareia como teclado), bipar com o selo verde "Pronto para
  bipar" (com o selo cinza, tocar no campo antes, porque a leitura iria para a quantidade ou a observação), a
  etiqueta do Obra 360 é QR e pede leitor 2D (o laser 1D só lê a embalagem), código de fábrica novo, palete ou
  carga, e "bipou e nada entrou" (sufixo Enter/CR; no celular o teclado da tela fica fechado para o leitor). O aviso
  azul do pé da tela saiu.
- **Dois cuidados de uso** (achados na conferência no navegador): no celular a ajuda aberta ocupa 561 de 844 px e
  esconde "Bipados agora", então **a primeira bipada a fecha** em tela de até 1023 px; e **fechar a ajuda devolve o
  foco ao campo** (`onToggle` chama `focusCode`), para o selo voltar ao verde sem a pessoa tocar no campo.
- **Manual da Claudia:** seção `estoque-bipar` ganhou "Leitor de código de barras (de mão)" e as palavras-chave
  "conectar o leitor", "leitor bluetooth", "leitor usb" e "leitor não lê".
- **Validações:** `tsc` sem erro novo (os erros que aparecem são de tipos velhos em `.next/`), `eslint` e
  `prettier` nos dois arquivos, `tests/agent-manual.test.ts` e `tests/stock-scan.test.ts` (26 testes) passando.
  Conferência no navegador com APIs simuladas (cópia da pasta, `next dev` + Supabase falso, 1440×900 e 390×844):
  bloco fechado logo abaixo do campo (no celular, sem rolar), seis itens inteiros sem rolagem lateral, aviso antigo
  ausente, bipagem pelo campo e com o foco no título do bloco (o atalho global leva a leitura ao campo), console
  limpo; depois dos dois cuidados acima, a ajuda fecha na bipada só em tela estreita e fechar devolve o selo verde.
  Leitor físico continua sem teste.
- Ressalva anterior a esta mudança: em 390×844 a linha recém-bipada cai em parte atrás da barra fixa "Registrar
  saída…" (com ou sem a ajuda). Sugestão anotada: rolar a linha nova até a vista em tela estreita.
- **Publicada como V1.11.2 em 01/12/2026, no commit `ff5aebb9a216`** (anterior `0139372790ef`), sem migração. CI e
  imagem verdes; depois da troca, a API respondeu 401 sem login e `/login` levou ao Portal. Falta o uso real logado
  e com leitor físico.

## Conferência do recebimento (caminho A, em desenho desde 01/12/2026)

O dono do produto perguntou se a chegada do material também podia ir ao Sienge. Foram apresentados três caminhos
(A: conferência do recebimento contra o pedido, sem lançar nada; B: entrada direta por `POST /stock-movements` só
para o que não vem de nota, como devolução e sobra; C: transferência entre obras por `/stock-movements/transfer`).
**Ele escolheu o A.** Nada foi programado ainda: o modelo de UX está publicado para aprovação.

- **Modelo (4 telas e 13 regras numeradas):** https://claude.ai/artifact/SAd9ro5Bios1fJvqHvTZCS. Telas: A, botão
  "Conferir recebimento" e alerta na Posição; B, escolher o pedido (busca por PP, fornecedor ou bipando a DANFE); C,
  conferir o pedido (Chegou por item, situações Confere/Não chegou/Faltou/Veio a mais/Fora do pedido, nota, até 2
  fotos e observação); D, visão "Recebimentos" que acompanha o pedido até a nota entrar no Sienge (Aguardando nota,
  Nota no Sienge, Divergente).
- **Por que não lançar a entrada:** a entrada de compra no Sienge nasce da nota (no Atmos, em 90 dias, todas as
  entradas são do tipo 1 "Compra", documentos NFE/NFSE/NFCE/FAT/ADTO). Lançar a chegada pelo Obra 360 e depois a
  nota dobraria o saldo, e na entrada o `unitPrice` é obrigatório (o almoxarife não sabe o preço). A API cadastra
  nota (`POST /purchase-invoices`) e vincula itens de pedido, mas a vinculação só vale para nota lançada à mão, sem
  a chave da NF-e; a lançada pela chave só se vincula na tela do Sienge.
- **O que os dados mostraram sobre o processo de hoje (01/12/2026):**
  - No Pipefy "6.1. Suprimentos" há um card por pedido (título "MZN 34 - FORNECEDOR (... - Solic N) - PP N - NF
    N"), e na fase 16 "Aguardando Entrega" o almoxarife do Mozine comenta "Material recebido, nota fiscal lançada".
    Ou seja, **a obra lança a nota no Sienge e vincula ao pedido**. Depois o card vai à "7.0. Central de Faturas",
    onde o financeiro entra (resposta da Amanda ao Thiago em 30/11: "a nossa única conexão é com o pipe da central de
    faturas quando chega em uma fase específica").
  - Conferido no Sienge: a NF 110639 (Hidrovar, PP 31473) entrou no estoque do Mozine (centro de custo 34) em
    25/11, com 5 itens, no dia do comentário. A NF 234089 (Strobeletro, **PP 31474**) foi recusada na vinculação
    ("As quantidades dos itens 2 da NF-e devem ser iguais ao somatório das entregas…"): o pedido segue `PENDING`
    com `deliveredQuantity` 0 nos dois itens (20 m de tubo de cobre e 1 tampa com previsão 02/01/2027) e a nota não
    gerou entrada. Material na obra e fora do estoque também bloqueia a saída bipada.
  - Pedidos do Mozine em novembro: 42 (19 `PENDING`, 4 `PARTIALLY_DELIVERED`, 19 `FULLY_DELIVERED`).
- **API conferida em 01/12/2026 (leitura, credencial local, 9 chamadas):** `GET /purchase-orders` (filtro
  `buildingId`), `/purchase-orders/{id}`, `/items` e `/items/{n}/delivery-schedules` respondem 200; a previsão de
  entrega traz `sheduledQuantity`, `deliveredQuantity` e `openQuantity` (com a grafia "sheduled" do Sienge).
  `GET /purchase-invoices/deliveries-attended?purchaseOrderId=` também responde 200 (dava 403 em 30/11, antes da
  liberação do Gabriel). O item do pedido traz `resourceId`, o mesmo `sienge_resource_id` do cadastro de insumos,
  que liga código bipado a item do pedido. Não conferido: se o usuário de API lê o CNPJ do fornecedor (regra 3 do
  modelo, bipar a DANFE).
- **E-mail à Amanda Camargo (financeiro), 01/12/2026**, a pedido do dono do produto: conta que a conferência pode
  ser implantada e pergunta (1) se a obra lança algo na Central de Faturas, ou lança a nota e vincula ao pedido e o
  financeiro completa; (2) como fica a entrega parcial ou a nota que não bate; (3) quando o card passa do
  Suprimentos para a Central e o que o financeiro precisa da obra para pagar; (4) se ainda chega material sem
  pedido. As regras 6–10 e 13 do modelo dependem das respostas.
- **Próximo passo:** aprovação do modelo e respostas da Amanda; depois, migração nova (tabela de conferências e
  itens), leitura dos pedidos em aberto, a tela C, a visão D e os números no Dashboard geral, aba 0, resumo semanal e
  Claudia.

## Câmera no iPhone (02/12/2026, V1.12.3)

O almoxarife do Blentt testou o módulo (áudio de 02/12/2026, 9h51): gostou, mas no iPhone a câmera não abria
na tela de bipar. Causa: a leitura usava só o `BarcodeDetector` nativo do navegador, que o Safari do iPhone (e o
Firefox) não tem; sem ele a tela trocava o botão por "Neste aparelho a leitura pela câmera não funciona".

- **O que mudou:** `camera-scanner.tsx` mostra "Ligar câmera" sempre que o aparelho tem câmera
  (`getUserMedia`). Onde o `BarcodeDetector` existe e lê algum dos formatos, nada muda. Onde não existe, carrega
  por import dinâmico `barcode-reader.ts`, que usa a **`@zxing/library` 0.23.0** (dependência nova, fixada):
  JavaScript puro, sem WebAssembly e sem baixar nada de fora; o pedaço só é baixado quando a pessoa liga a câmera
  num aparelho sem o leitor nativo. Mesmos formatos (EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39, ITF e QR).
- **Leitura:** a cada quadro, só a faixa do vídeo que a caixa `object-cover` mostra (o centro, na proporção da
  caixa, que é onde a pessoa mira), limitada a 2,5:1 (no computador a caixa chega a 7:1 e a faixa visível não
  cabia um QR inteiro: lê uma área mais alta, centrada nela), reduzida a no máximo 800 px no lado maior,
  convertida para tons de cinza e lida com `TRY_HARDER`, primeiro pelo `QRCodeReader` e depois pelo
  `MultiFormatOneDReader`. **Não usa o `MultiFormatReader`**: na 0.23.0 ele escreve um `console.warn` com a pilha
  a cada quadro sem código (o "não achei" deixou de ser `ReaderException`), cerca de 12 por segundo. A biblioteca
  não gira a imagem: código de barras na vertical pede o celular virado.
- **Texto sobre a imagem** ("Aponte para o código de barras", "Código lido") ganhou fundo escuro: sobre uma
  etiqueta branca, o texto claro sumia.
- **Dependência (regras do PUBLICAR.md):** `@zxing/library` 0.23.0 publicada em 29/04/2026, sem `preinstall`,
  `install` nem `postinstall`, repositório `github.com/zxing-js/library`; dependências `ts-custom-error` 3.3.1
  (2022) e, opcional, `@zxing/text-encoding` 0.9.0 (2022), também sem scripts de instalação.
- **Testes:** `tests/stock-barcode-reader.test.ts` (6): QR da etiqueta `O360-…`, EAN-13 desenhado pela tabela do
  padrão (a zxing-js não gera código linear), leitura contínua com o mesmo leitor, quadro sem código sem nada no
  console, código cortado sem resultado e a área lida em câmera deitada, em pé, em caixa estreita e na caixa larga
  do computador.
- **Navegador (Playwright, APIs simuladas, câmera falsa com vídeo .y4m de um QR):** Chromium sem
  `BarcodeDetector` (como o Safari) leu em cerca de 0,6 s em 390×844, sem somar de novo com o código parado na
  imagem; o pedaço da zxing só foi baixado depois do clique em "Ligar câmera". Com o leitor nativo, nada da zxing
  é baixado. No WebKit do Playwright (motor do Safari) a tela passou a mostrar "Ligar câmera" e a câmera ligou. A
  primeira rodada achou os avisos no console e o QR grande sem leitura na caixa larga do computador, corrigidos
  acima.
- **Manual da Claudia:** a frase "no iPhone, use o leitor de mão" virou a explicação da câmera nos dois aparelhos
  (permissão, Ajustes → Safari → Câmera, código na vertical), com as palavras-chave "câmera no iphone" e "câmera
  não abre".
- **Pergunta dele no mesmo áudio:** se a chegada lançada no Sienge vai sozinha para o Obra 360. Vai: a posição é
  lida do Sienge (memória de 15 minutos; a linha "Lido do Sienge às…" diz de quando é) e as movimentações, de
  hora em hora.
- **Publicada como V1.12.3 em 02/12/2026, no commit `848b2d8ff5a8`** (anterior `da6c289311a1`; a publicação levou junto a
  V1.12.2 de outra sessão, custos do longo prazo, que estava no main sem publicar), sem migração. CI e imagem verdes;
  depois da troca, a API respondeu 401 sem login e `/login` levou ao Portal. Resposta ao almoxarife enviada pelo
  WhatsApp no mesmo dia, com o texto aprovado pelo dono do produto.
- Não testado num iPhone de verdade.

## Duas contas do Sienge: Tauá no Sienge da Dreamis (05/12/2026)

**Situação: implementado no worktree `Obra360-taua` (branch `taua-dreamis`), sem commit e sem publicação.** As
migrações `0067_sienge_accounts.sql` (só acrescenta a coluna da conta) e `0068_sienge_account_keys.sql` (troca as
únicas) foram **criadas e ainda não foram aplicadas**; as variáveis `SIENGE_DREAMIS_SUBDOMAIN`,
`SIENGE_DREAMIS_API_USER` e `SIENGE_DREAMIS_API_PASSWORD` **ainda não estão no servidor**. Nenhuma chamada real ao
Sienge (nem leitura nem gravação) foi feita para esta parte: tudo foi conferido com `fetch` simulado.

O Tauá (obra tocada pela Takt) vive no Sienge da Dreamis (subdomínio `dreamis`), outra base, com outro usuário de
API e outros códigos: o empreendimento (e centro de custo) 1 da Dreamis não é o 1 da ATR, e o insumo 2 da Dreamis
não é o insumo 2 da ATR. Cada obra diz de qual conta é (`work_settings.sienge_account`, lida por `loadSiengeLink`).
A conta, os rótulos e a chave de memória ficam em `src/domain/sienge-account.ts`; o cliente (`client.ts`,
`consumo.ts`) escolhe a credencial e o intervalo pela conta do contador. Este trecho é só a parte do estoque.

### Comportamento

- **Toda leitura e gravação no Sienge usa a conta da obra.** `readStock` lê a ligação por `loadSiengeLink` e cria o
  contador como `novoContador('estoque', conta)`: posição, movimentos, insumos do orçamento ("Buscar insumos do
  Sienge"), apropriação sugerida, itens do orçamento (`sharedBudgetCache().get(empreendimento, conta)`) e a saída
  bipada (`POST /stock-movements`) vão ao Sienge da conta. `postStockExit`, `readStockAppropriations`,
  `stockAppropriationOptions`, `peekStockAppropriationOptions`, `fetchSiengeInventory(Movements)` e
  `fetchStockResources` recebem a conta **sem valor padrão**, para nenhuma chamada esquecida cair na ATR.
- **"Sienge configurado" é por conta.** As rotas checam `siengeAccountConfigured(conta)` e respondem
  `siengeNotConfiguredMessage(conta)` (503). Em `readStock`, a ATR sem variáveis continua `unconfigured` (o aviso de
  sempre); outra conta sem variáveis vira `error` com a frase da conta ("Sienge da Dreamis não configurado: defina
  SIENGE_DREAMIS_…"), porque o aviso genérico mandaria o administrador conferir as variáveis da ATR, que estão lá.
  No resumo semanal (`weekly-report-sources.ts`), a leitura da posição só é pulada inteira quando nenhuma conta está
  configurada; cada obra decide pela conta dela dentro de `readStock` (a que não tem credencial sai do mapa e o
  e-mail cala, como antes).
- **Toda memória tem a chave conta + id** (`siengeScopedKey`): as janelas de posição (15 min) e movimentos (60 min)
  do `StockInventoryReader`, o `invalidate` depois de uma saída, a memória dos insumos do orçamento
  (`StockResourceCache`, 60 min), a da apropriação (15 min, conta + centro de custo + insumo) e a dos itens do
  orçamento (6 h). A **memória do 403** também passou a ser por conta: cada conta tem o seu usuário de API, e a
  recusa de uma não segura a outra.
- **Cadastro de insumos.** Continua um só para a empresa, com nome único. Cada insumo ligado ao Sienge grava a
  conta (`stock_items.sienge_account`; o insumo criado à mão nasce `atr`, o padrão do banco).
  - Posição (`syncSiengeStockItems`, plano `planAccountStockSync` em `stock-resources.ts`): a busca por
    `sienge_resource_id` filtra `sienge_account`; o upsert (`upsertSiengeItems`) usa
    `onConflict: 'sienge_account,sienge_resource_id'` com a conta na linha; a adoção só grava onde o id é nulo
    **e** a conta é a da obra. Insumo de outra conta com o mesmo id não conta como "já ligado".
  - Importação do orçamento (`planSiengeStockImport` com `scope`, `saveSiengeStockImport(plano, conta)`): o código
    e o id só casam com insumo da mesma conta; o upsert usa `onConflict: 'sienge_account,sienge_code'`, e a
    atualização filtra a conta da obra. `loadStockCatalog` devolve a conta de cada insumo (`accountOf`).
  - Saída bipada: insumo do cadastro ligado a outra conta é recusado com 400 ("… é um insumo do Sienge da ATR, e
    esta obra lê o Sienge da Dreamis (Tauá) …"), antes de montar o corpo; a sugestão de apropriação de um insumo
    de outra conta volta vazia. A conta de cada insumo vem de `loadStockItemAccounts`.
- **Três estados do banco** (a migração foi dividida porque a troca das únicas tem `drop`):
  - **(a) sem a 0067** (sem `stock_items.sienge_account`; `stockAccountsReady()` sonda a coluna e guarda só o
    "sim"): as obras da ATR seguem exatamente como antes (chave `sienge_resource_id` e `sienge_code`, sem a coluna
    nas leituras e gravações do cadastro). Obra de outra conta recebe `StockAccountMigrationError`: em `readStock`
    vira `error` antes de qualquer chamada ao Sienge; na importação, 503. Na prática a 0067 põe as colunas de
    `work_settings` e `stock_items` juntas, então sem ela toda obra é da ATR; o caminho existe para uma aplicação
    pela metade.
  - **(b) com a 0067 e sem a 0068** (a coluna existe, as únicas ainda são de uma coluna): o PostgREST não mostra as
    únicas, então isso só aparece no upsert. `upsertSiengeItems` manda a linha com a conta e
    `onConflict` composto; o Postgres responde **42P10** (nenhuma única casa com o `onConflict`) sem gravar nada. Na
    ATR, o mesmo lote é refeito com a chave de uma coluna (`sienge_resource_id` ou `sienge_code`), com
    `sienge_account = 'atr'` na linha (o padrão da coluna). Outra conta recebe `StockAccountMigrationError`: na única
    antiga, o id 2 da Dreamis bateria no 2 da ATR e o insumo seria ignorado em silêncio. Para a Dreamis nesse estado,
    a posição do Sienge já foi lida quando o 42P10 chega (uma leitura, guardada 15 minutos; na importação, uma
    leitura do orçamento, guardada 60 minutos).
  - **(c) com as duas:** chave composta.
  - A chave que funcionou fica lembrada no processo (`keyMode`) só para escolher a primeira tentativa da ATR; a
    outra é sempre tentada quando a primeira volta 42P10, então aplicar a 0068 com o servidor no ar vale sem
    reiniciar (um 42P10 a mais na primeira gravação depois dela). A Dreamis tenta sempre a chave composta.
  - Mensagem para outra conta em (a) e (b): "O estoque desta obra é lido do Sienge da Dreamis (Tauá): aplique as
    migrações 0067_sienge_accounts.sql e 0068_sienge_account_keys.sql no Supabase para os insumos dessa conta
    entrarem no cadastro."

### Decisão: nome de insumo repetido entre contas

O nome (`name_key`) é único na empresa e as duas bases têm materiais de mesmo nome. Escolhida a saída mais segura:
**um insumo de uma conta nunca é adotado nem reaproveitado por insumo da outra**, nem quando o nome é igual.

- Insumo da **Dreamis** cujo nome já é de um insumo de **outra conta** (da ATR, ou criado à mão, que é `atr`)
  entra com **" (Dreamis)" no fim**: "Cimento CP II (Dreamis)". Se até esse nome tiver dono, vem o sufixo de sempre
  depois dele (" (Sienge id)" na posição, " (código)" na importação). O insumo que já existia não muda.
- Insumo da **ATR** cujo nome já é de um insumo da Dreamis segue a regra de sempre da ATR para nome ocupado
  (" (Sienge id)" na posição, " (código)" na importação): nada muda para a ATR.
- Por que não adotar o insumo criado à mão no Tauá: ele nasce `atr` e pode ter mínimo e código de barras de obras da
  ATR; adotá-lo ligaria esses dados a um insumo de outra base. Se alguém tiver criado à mão no Tauá um insumo que
  deveria ser o da Dreamis, o administrador renomeia ou inativa o antigo em "Insumos e etiquetas".
- Consequência na matriz do Dashboard geral: o mesmo material das duas contas aparece em duas linhas (são insumos
  diferentes no cadastro).

### Código

- `stock-inventory.ts`: `fetchSiengeInventory(centro, conta)`, `fetchSiengeInventoryMovements(…, conta)`;
  `TimedReads` com chave texto; `StockInventoryReader.read(centro, { movements, account })` e
  `invalidate(centro, conta)`; recusa por conta.
- `stock-resources.ts`: `fetchStockResources(empreendimento, conta)`, `StockResourceCache.get(empreendimento,
  conta)`, `planSiengeStockImport(…, scope)`, `stockNameWithAccount`, `accountStockNames`, `planAccountStockSync`
  (envolve `planSiengeStockSync`, que ficou como estava).
- `stock-exit.ts`: as três funções com a conta; memória com `siengeScopedKey`.
- `stock-read.ts`: `loadSiengeLink`, checagem por conta, sonda da 0067 só fora da ATR.
- `stock-repository.ts`: `StockAccountMigrationError`, `stockAccountsReady`, `stockAccountMode`,
  `upsertSiengeItems` (os três estados e o 42P10), `loadStockItemAccounts`, `forgetStockAccountsReady` (testes),
  `selectIn` com `match`, `syncSiengeStockItems` com `ctx.account`, `loadStockCatalog` com `accountOf`,
  `saveSiengeStockImport(plano, conta)`.
- Rotas: `/api/estoque/saida` (GET e POST pela conta, recusa de insumo de outra conta) e `/api/estoque/sienge`
  (conta da obra antes da checagem das variáveis; 503 sem a 0067 ou a 0068 fora da ATR). `/api/estoque` e
  `/api/estoque/geral` só mudaram nos comentários (usam `readStock`). `/api/estoque/insumos` e
  `/api/estoque/commands` não mudaram: o cadastro e os comandos não dependem da conta.
- Manual da Claudia: seção `estoque-sienge` ganhou "O Tauá e o Sienge da Dreamis" e os dois avisos novos;
  `estoque-visao-geral` diz que o Tauá lê o Sienge da Dreamis.

### Validações (05/12/2026)

- `npx tsc --noEmit`: sem erros.
- `node --import tsx --test tests/stock*.test.ts tests/sienge*.test.ts`: 198 testes passando; os de estoque que já
  existiam passam sem mudança, mais os 21 de `tests/stock-sienge-accounts.test.ts` (Sienge e Supabase simulados no
  `fetch`; o banco simulado tem os três estados, confere as únicas de cada um, responde 42703/PGRST204 para coluna
  que não existe e 42P10 para `onConflict` sem única):
  - a conta chega ao `fetch`: obra da Dreamis vai a `https://api.sienge.com.br/dreamis/public/api/v1/…` com o
    usuário `SIENGE_DREAMIS_*`; a da ATR, ao subdomínio de sempre (posição, movimentos, insumos do orçamento, saída,
    apropriação, orçamento); conta sem variáveis não chama o `fetch` e devolve a frase da conta;
  - memórias separadas por conta (posição, movimentos, `invalidate`, 403, insumos do orçamento, apropriação, itens
    do orçamento);
  - `onConflict` novo (`sienge_account,sienge_resource_id` e `sienge_account,sienge_code`), conta na linha e filtro
    `sienge_account=eq.<conta>` nas buscas pelo id;
  - colisão de nome entre contas: "Cimento CP II (Dreamis)" sem tocar no insumo da ATR, insumo criado à mão não
    adotado pela Dreamis, insumo da própria Dreamis adotado, ATR com o sufixo de sempre e plano da ATR idêntico ao
    de antes quando o cadastro só tem ATR;
  - estado (a): ATR com a chave antiga e sem a coluna; Dreamis com aviso pedindo as migrações, sem chamar o Sienge
    e sem gravar;
  - estado (b): ATR recebe 42P10 na chave composta, refaz com a antiga e lembra dela; Dreamis tenta só a composta,
    recebe 42P10, devolve o aviso das duas migrações e não grava nada (na leitura e na importação);
  - passagem de (b) para (c) com o processo no ar: a ATR que lembrava a chave antiga recebe 42P10 e passa para a
    composta.
- `tests/weekly*.test.ts` (55) e `tests/agent-manual.test.ts` (11) passando. `eslint` e `prettier` nos arquivos
  alterados.

### Pendências

1. ~~Aplicar a 0067 e a 0068~~: feito em 05/12/2026, na ordem (0067, publicação da V1.21.1, 0068).
2. ~~Pôr no servidor as variáveis `SIENGE_DREAMIS_*`~~: feito pelo Thiago em 06/12/2026.
3. **Liberar os recursos de estoque** para o usuário de API da Dreamis (`dreamis-planejamento-atr`) no Sienge da
   Dreamis, se ainda não estiverem; sem isso a aba do Tauá mostra a recusa.
4. **Primeira leitura real** do estoque do Tauá (centro de custo 1 da Dreamis): conferir campos, quantas chamadas
   custa e se o centro de custo do estoque tem mesmo o código do empreendimento, como na ATR.
5. `stock_exits` não guarda a conta: o envio é identificado pela obra (e pelo centro de custo). Se uma obra trocar de
   conta depois de lançar saídas, a auditoria antiga continua apontando o centro de custo da conta anterior.
6. Se o Tauá já tiver insumos criados à mão com o nome dos materiais da Dreamis, eles ficam como estão e os da
   Dreamis entram com " (Dreamis)": revisar em "Insumos e etiquetas" depois da primeira leitura.

## Lote guardado no aparelho e posição pela última leitura (22–23/12/2026)

**Situação: implementado, no ar desde 23/12/2026 como `V2.4.1`.** Sem migração. O código está na pasta de
trabalho, sem commit. Conferido por testes automáticos (regras puras, o leitor do Sienge com leituras
simuladas e o lote guardado com um aparelho simulado). **Nenhuma tela foi aberta no navegador e nenhuma
chamada real foi feita ao Sienge**: câmera, `localStorage` de verdade e a releitura por trás no servidor só
foram conferidos por leitura do código e pelos testes.

**Pedido do usuário** (22/12/2026): "deixar tudo mais rápido para os operadores". No estoque, a auditoria
apontou o lote bipado que se perdia quando o celular descartava a aba e a espera pela leitura do Sienge a cada
abertura da tela. **A mudança de fluxo foi aprovada pelo usuário.** Notas dos pacotes: [D5](otimizacao/D5.md)
(bipagem e posição), [P5](otimizacao/P5.md) (contagem de consumo do Sienge) e [I3](otimizacao/I3.md)
(`allowStale` por parâmetro); índice em [docs/otimizacao](otimizacao/README.md).

Duas regras do usuário continuam valendo, e os testes as cobrem:

- **A posição vem SEMPRE do Sienge.** Nada é calculado no Obra 360. O que mudou é que a tela pode mostrar a
  **última leitura do Sienge**, com a hora dela bem visível, enquanto a leitura nova acontece por trás.
- **Um lote nunca é lançado duas vezes.** O lote recuperado mantém o mesmo `batchId`, e a rota já recusava o
  segundo lançamento por ele.

### O que muda para quem usa

1. **Lote guardado no aparelho** (por obra e por pessoa). Se o Android descartar a aba, ou a página
   recarregar, a lista volta com o aviso "Lote recuperado: N insumos que estavam na tela às HH:MM", com
   "Limpar a lista" e "Fechar aviso". O lote some quando a saída é registrada, quando a pessoa limpa a lista
   ou escolhe "Sair sem registrar", ou depois de 12 horas.
2. **Envio sem resposta:** aparece "O envio das HH:MM ficou sem resposta", e registrar de novo é seguro (mesmo
   `batchId`).
3. **A câmera religa sozinha** ao voltar para a aba, quando o navegador já tem a permissão. "Desligar câmera"
   e sair da tela desligam de vez. Vale também na entrada de nota, que usa o mesmo componente.
4. **A aba abre na hora com a última leitura.** Passados os 15 minutos da memória, a linha diz "Posição das
   14:05, atualizando" e troca sozinha para "Lido do Sienge às HH:MM" quando a nova chega.
5. **Se a releitura falhar, os dados anteriores continuam na tela**, com o aviso e a hora da última leitura
   boa. A tela de erro inteira só aparece quando nunca houve leitura nesta abertura.
6. **Depois de uma saída, só a posição é relida.** A saída aparece em Movimentações na próxima leitura dos
   movimentos, em até 60 minutos, como qualquer movimento lançado direto no Sienge; a linha da tela diz de
   quando são as movimentações.
7. **Sessão vencida** mostra "Entrar de novo", que abre o login em outra aba, sem perder o lote.

### Como funciona

- **Leitor do Sienge** (`src/infrastructure/integrations/sienge/stock-inventory.ts`): `TimedReads` tem dois
  jeitos de pedir, `get` (estrito, como sempre: espera a leitura nova) e `serve` (devolve na hora a leitura
  guardada, mesmo vencida, e dispara a releitura por trás). Continua havendo uma leitura por centro de custo
  de cada vez. O modo "última leitura" é ligado por `allowStale` ou por `withLastStockReading(run)` em volta
  da chamada; sem leitura nenhuma guardada, espera como a estrita. As janelas continuam 15 minutos (posição) e
  60 (movimentos), e o intervalo mínimo entre chamadas não mudou.
- **Releitura que falha não apaga a última leitura boa:** a falha fica guardada com a hora, e a próxima
  tentativa por trás espera 1 minuto (`STOCK_REFRESH_RETRY_MS`), para a tela aberta não gastar uma chamada
  paga a cada pergunta. Os movimentos relidos por trás só são pedidos depois que a posição chega. Uma leitura
  que estava no ar quando um lançamento aconteceu não fica guardada.
- **Três jeitos de descartar:** `invalidate` (posição e movimentos; segue sendo o da entrada de nota),
  `invalidatePosition` (só a posição; saída aceita) e `forget` (esquece tudo; saída sem confirmação).
- **`GET /api/estoque`** lê por `withLastStockReading` e, fora da janela, responde na hora com a última
  leitura e o campo `refresh` (`fresh`, `refreshing` ou `failed`, com o motivo e a hora da próxima tentativa).
  `?parte=posicao` não lê nem manda empreiteiros e locais; é o que a tela usa depois de uma saída e nas
  perguntas de "já atualizou?". Enquanto o servidor relê, a tela pergunta de novo em 2, 3, 5, 8, 12, 20 e 30
  segundos, até 10 vezes, só com a aba visível; essas perguntas não chamam o Sienge.
- **`readStock` aceita `allowStale`** (I3, `src/infrastructure/integrations/sienge/stock-read.ts`): com
  `allowStale: true`, a resposta traz `lastReading` (o que está sendo relido por trás e o que falhou ao
  reler), além da hora em `sienge.readAt`. Sem o campo, nada muda. **Nenhuma tela mudou e ninguém usa a opção
  ainda:** a rota da aba continua no `withLastStockReading`; o Dashboard geral, a Claudia
  (`consultar_estoque`) e o resumo semanal seguem esperando a leitura nova.
- **`POST /api/estoque/saida`:** a leitura da posição dentro do `POST` continua estrita. O que é enviado ao
  Sienge, quem pode dar saída e a reserva do lote não mudaram.
- **Lote guardado** (`src/modules/estoque/api.ts`, `scan-view.tsx`): chave
  `obra360:estoque:lote:{obra}:{pessoa}` no `localStorage`, validade de 12 horas, leitura estrita (uma linha
  estranha derruba o lote todo). Duas abas do mesmo aparelho mostram o mesmo lote (evento `storage`), para
  nunca saírem duas listas diferentes com o mesmo `batchId`. O navegador só pergunta "sair da página?" quando
  o aparelho não conseguiu guardar o lote.
- **Só conta como lançado o corpo que diz `status: 'sent'`.** Antes, uma resposta 200 que não era da rota (a
  página de login, por exemplo) era tratada como sucesso e limpava a lista.
- **"Já lançado" com a lista mudada depois daquele envio:** a tela não diz que a lista de agora foi lançada;
  trava, avisa que o que mudou depois não foi lançado e pede para conferir no Sienge. Antes, essas linhas eram
  limpas em silêncio.
- **Câmera** (`camera-scanner.tsx`): religa só quando o navegador informa permissão `granted`, e também depois
  de a aba descartada recarregar. Cada tentativa de ligar tem um número; a que perde a vez devolve a câmera
  que abriu, e nunca ficam dois fluxos abertos.
- **Contagem de consumo do Sienge fora da resposta** (P5, `dispararConsumo`, em `client.ts`): as leituras do
  Sienge (estoque, entrada, saída, diário, custos) não esperam mais o envio da contagem de chamadas para
  responder.

### Idempotência conferida antes de guardar o lote

`POST /api/estoque/saida` reserva o lote pela chave primária `batch_id` antes de chamar o Sienge
(`claimStockExit`): lote já `sent` responde 200 com `duplicate: true`, sem novo lançamento; lote `sending` ou
`uncertain` responde 409 com `uncertain: true` ("confira no Sienge"); lote `refused` pode ser corrigido e
reenviado. Por isso o lote recuperado nunca ganha `batchId` novo sozinho: ele só troca depois de um lançamento
confirmado (ou de a pessoa limpar a lista) e em "não está no Sienge", depois de a pessoa conferir lá.

### Decisões

- **Mostrar a última leitura, nunca um saldo calculado.** A regra "posição sempre do Sienge" foi mantida: a
  tela diz a hora da leitura que está mostrando.
- **Saída sem confirmação esquece tudo** (`forget`): assim ninguém confere a saída vendo movimentos de antes
  do envio e conclui "não está no Sienge", o que liberaria um segundo lançamento.
- **Sem nova tentativa automática depois de uma releitura falhada:** a tela para de perguntar e fica o "Tentar
  de novo", para não gastar chamada paga do Sienge.
- **Só a aba da obra mostra a última leitura.** Dashboard geral, Claudia, resumo semanal e entrada de nota
  continuam na leitura estrita.

### Validação

- `tests/stock-last-reading.test.ts` (13, novo) e `tests/stock-scan-draft.test.ts` (15, novo); todos os testes
  de estoque (276 de 276) e todos os arquivos de teste que citam estoque (502 de 502);
  `tests/sienge-consumo.test.ts` (5); caso novo em `tests/stock-sienge-accounts.test.ts` para o `allowStale`.
  `tsc --noEmit`, ESLint e Prettier limpos nos arquivos dos pacotes.
- **Não validado:** a tela no navegador e no celular; a câmera e o `localStorage` de verdade; a releitura por
  trás com o Next rodando (ela termina depois de a resposta sair); qualquer chamada real ao Sienge; a
  sequência completa da CI, o build e os e2e.

### Pendências

- **Conferir no celular, em obra de teste e com insumo de valor baixo** (cada "Registrar" lança movimento real
  no Sienge), pelo roteiro de nove passos da nota D5: lote recuperado, limpar, registrar o lote recuperado,
  envio sem resposta, última leitura depois de 15 minutos, depois da saída, câmera, sessão vencida e duas
  abas.
- **Releitura por trás no servidor real:** os testes cobrem a regra, mas não o Next rodando. É o passo 5 do
  roteiro.
- **Movimentações depois de uma saída:** só aparecem na próxima leitura dos movimentos (até 60 minutos). Se o
  usuário preferir ver na hora, é trocar `invalidatePosition` por `invalidate` em uma linha de
  `saida/route.ts`.
- **Saldo de antes da saída por alguns segundos:** logo depois de registrar, a tela mostra a posição anterior
  com "atualizando" até a nova chegar. O próximo "Registrar" confere o saldo numa leitura nova no servidor.
- **Câmera:** `navigator.permissions` para câmera não existe no Firefox e, no iPhone, costuma responder
  "perguntar"; nesses casos fica o botão, como antes.
- **Lote no aparelho:** fica no `localStorage`, em texto, com os nomes dos insumos, o empreiteiro e a
  observação. Em aparelho compartilhado, outra pessoa só vê o lote se entrar com o mesmo usuário.
- **Lista esvaziada depois de um envio sem resposta:** se a pessoa remover todas as linhas e recarregar, a
  marca daquele envio se perde. Não há envio em dobro, só some o aviso.
- **Réplicas:** a memória da leitura continua sendo do processo (pendência 9); com duas réplicas, cada uma
  teria a sua última leitura.
- **Contagem do Sienge:** se o processo cair logo depois de uma leitura, aquela contagem se perde (P5).
- **`allowStale: true` sem ler `lastReading`** mostraria saldo antigo sem avisar; hoje nenhum código usa a
  opção. A rota da aba pode trocar o `withLastStockReading` por ela quando quiserem aposentar o
  `AsyncLocalStorage`. Se a Claudia passar a pedir a última leitura, o texto dela precisa dizer que a posição
  está sendo relida ou que a releitura falhou.
- **Manual da Claudia e tour** (`src/modules/agente/manual/estoque.ts`, `src/modules/tour/pages/estoque.ts`):
  atualizados em 23/12/2026 ([nota I1](otimizacao/I1.md)).

## Pendências

1. ~~Aplicar a `0062_stock_sienge_resource.sql` e publicar~~: feito em 30/11/2026 (`4eec66e`).
2. **Liberação no Sienge** dos recursos de estoque para o usuário de API (pedida ao administrador do Sienge).
3. **Conferir a leitura real** assim que o 403 cair: campos, `inputOutput`, sinais, paginação e quantas
   chamadas uma obra custa; ajustar as janelas de memória se preciso.
4. Depois da 0062, rodar **"Buscar insumos do Sienge"** uma vez por obra: grava o `sienge_resource_id` nos
   insumos já importados e evita cadastro em dobro por nome diferente.
5. **Avisar os usuários** (o módulo foi apresentado por e-mail com a bipagem) e conferir se a apresentação e
   o modelo de UX publicados precisam de nova versão.
6. ~~Gravar a saída no Sienge~~: implementado em 01/12/2026 (sem publicar). Falta aplicar a `0063`, publicar
   e fazer o **primeiro lançamento real** pela tela (pendências da seção da saída).
7. **Folha de etiquetas:** ela imprime (e liga o código `O360-` de) todos os insumos ativos da obra; com a
   posição do Sienge isso pode ser centenas de insumos. Avaliar imprimir só os escolhidos.
8. **Criar insumo à mão** não existe mais em tela nenhuma (saiu da tela de bipar, porque insumo fora do
   Sienge não tem estoque para dar saída); o comando `create_item` continua na rota.
9. **Réplicas:** as janelas de memória são do processo; com mais de uma réplica cada uma leria o Sienge.
10. Teste real com leitor e celular: ainda não feito. A câmera no iPhone ganhou leitor próprio na V1.12.3 (seção própria), sem teste num iPhone de verdade. A ajuda do leitor na tela (seção própria) foi publicada na V1.11.2 (`ff5aebb9a216`).
11. O cartão do tour (`tour-overlay.tsx`, de todo o sistema) conta com cerca de 220 px de altura: passo com
    texto longo e alvo alto pode ficar com o botão fora da tela em qualquer aba.
12. **Tauá no Sienge da Dreamis (05/12/2026):** V1.21.1 e migrações 0067/0068 no ar; falta pôr as
    variáveis `SIENGE_DREAMIS_*` no servidor e
    fazer a primeira leitura real (lista completa na seção
    [Duas contas do Sienge](#duas-contas-do-sienge-tauá-no-sienge-da-dreamis-05122026)).
13. **Lote guardado e última leitura (22–23/12/2026):** no ar desde 23/12/2026 como `V2.4.1`; nenhuma tela foi
    aberta e nenhuma chamada real foi feita ao Sienge. Pendências na seção [Lote guardado no aparelho e
    posição pela última leitura
    (22–23/12/2026)](#lote-guardado-no-aparelho-e-posição-pela-última-leitura-2223122026).
