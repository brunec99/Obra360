# Estoque (aba 2.5)

É o almoxarifado da obra. **A posição do estoque vem sempre do Sienge**: saldo e custo médio de cada insumo
são os do centro de custo da obra, e o Obra 360 não guarda saldo próprio. Por cima do Sienge, o Obra 360
guarda o cadastro único de insumos, os códigos de barras, as etiquetas com QR e o mínimo por obra, e calcula
as análises.

Este documento serve à continuidade entre os modelos de IA que trabalham no repositório: comportamento
entregue, decisões, validações e pendências.

## Situação (30/11/2026)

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

`/obras/{obraId}/estoque`, grupo **2 · Controles de obra** do menu, item **2.5 · Estoque**. Uma página só. A
visão aberta fica no endereço (`?ver=`).

- **Linha da leitura** (ao lado do alternador): "Lido do Sienge às HH:MM · centro de custo N · nova leitura a
  partir das HH:MM" e o botão "Atualizar".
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

No **Dashboard geral** há a aba **Estoque** (`/dashboard/estoque`), para quem tem o módulo: um cartão por
obra com os alertas, o valor e a hora da leitura, e a matriz insumo × obra. Só leitura.

### Quando o Sienge não é lido

A resposta de `GET /api/estoque` traz a situação da ligação em `sienge`. Fora do `ok`, Posição,
Movimentações e Análises dão lugar ao motivo e ao botão "Tentar de novo"; **a tela nunca mostra saldo
próprio**. "Insumos e etiquetas" continua aberta.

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
| Memória da leitura | Posição: 15 minutos por centro de custo. Movimentos: 60 minutos. Pedidos simultâneos viram uma leitura só. Erro não fica guardado. |
| Depois de um 403 | O Sienge não é chamado de novo por 1 minuto, em nenhuma obra (a recusa é do usuário de API, e cada tentativa é uma chamada paga). |
| Dashboard geral | Lê só a posição de cada obra, sem os movimentos. |
| Insumo zerado | O Sienge não devolve insumo zerado. Aparece como "Zerado" o insumo com mínimo na obra, ou com movimento nos 90 dias, e sem linha de saldo. |
| Cadastro de insumos | Um só para a empresa (`stock_items`). O insumo do Sienge que ainda não existe é criado na leitura (nome, unidade, `sienge_resource_id`). |
| Estoque mínimo | Do Obra 360, por insumo e por obra, opcional. |
| Códigos | Um insumo tem vários códigos; um código tem um dono só. Trocar de dono exige o administrador desligar. |
| Bipagem e ajuste de contagem | Desligados (`STOCK_SCAN_ENABLED = false`). A rota recusa com 409 e a tela esconde os botões. |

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
| Tem o módulo e não é do papel consulta | Vê tudo, define o mínimo, liga código, imprime etiqueta, traz insumo do cadastro. |
| Papel consulta (com o módulo) | Só visualiza. |
| Administrador | Além do acima: edita e inativa insumo, desliga código e usa "Buscar insumos do Sienge". |
| Ninguém, pelo Obra 360 | Mudar o saldo. Entrada, saída e acerto de contagem são lançados no Sienge. |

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
  que hoje só serve aos testes e à bipagem desligada). `stockPosition`, `stockAnalysis`, `stockMatrix`, as
  telas e os relatórios da Claudia chegam à razão por aqui.
- `STOCK_SCAN_ENABLED` e `STOCK_SCAN_OFF_MESSAGE`: o único ponto de troca da bipagem.

## Banco

| Migração | Situação | O que faz |
| --- | --- | --- |
| `0061_stock.sql` | **aplicada no `takt-hub` em 30/11/2026** | Cria `stock_items`, `stock_item_codes`, `stock_minimums` e `stock_movements`. |
| `0062_stock_sienge_resource.sql` | **aplicada no `takt-hub` em 30/11/2026** | Acrescenta `stock_items.sienge_resource_id integer`, única e nula. Pode ser rodada de novo. |

| Tabela | O que guarda | Uso |
| --- | --- | --- |
| `stock_items` | Cadastro de insumos da empresa: nome, `name_key` (único), unidade, categoria, `sienge_code` (único, opcional), `sienge_resource_id` (único, opcional), `active`. | Lida e gravada. |
| `stock_item_codes` | Códigos de barras e de etiqueta; o código é a chave e aponta para um insumo. | Lida e gravada. |
| `stock_minimums` | Estoque mínimo por obra e insumo. | Lida e gravada. |
| `stock_movements` | Entradas, saídas e ajustes bipados na primeira versão. | **Sem uso pela leitura.** Não foi apagada nem há migração para removê-la; só receberia linha de novo se a bipagem fosse religada como era. |

RLS ligada sem política e `grant` explícito para `service_role`, como as demais tabelas do `takt-hub`. A 0062
está em `MIGRATION_CHECKS` (`migrations.ts`), em `supabase/bootstrap/conferencia.sql` e no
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
  (cadastro e mínimo; recusa `register_batch` e `adjust_item`), `/api/estoque/insumos` e
  `/api/estoque/sienge` (importação do cadastro).
- **Telas:** `src/modules/estoque/` e `src/modules/dashboard/estoque/`.
- **Claudia:** `stockReport` e `stockModuleReport` em `agent-module-reports.ts` (a obra sem leitura sai com
  o motivo, sem número), `STOCK_TOOL_SPEC`, o manual em `src/modules/agente/manual/estoque.ts` (nove seções
  reescritas) e o texto do sistema em `infrastructure/agent/chat.ts`.
- **Tour:** `src/modules/tour/pages/estoque.ts` (alvos `stock-views`, `stock-source`, `stock-cards`,
  `stock-filters`, `stock-items`) e `estoque-geral.ts`.

### Bipagem desligada

`STOCK_SCAN_ENABLED` (em `src/domain/stock.ts`) é o único ponto de troca. Com ele em `false`:

- `POST /api/estoque/commands` responde 409 a `register_batch` e `adjust_item`, com "A bipagem volta quando a
  saída estiver ligada ao Sienge…";
- a tela não mostra "Bipar entrada ou saída" nem "Ajustar contagem", e `?ver=bipar` cai na Posição.

O código da bipagem ficou no lugar (`scan-view.tsx`, `scan-model.ts`, `camera-scanner.tsx`, os dois comandos
em `stock-commands.ts` e os testes deles). **Não basta virar a constante:** religar como está voltaria a
gravar em `stock_movements`, que a posição não lê. A próxima etapa troca o "Registrar" por uma gravação no
Sienge (decisão do usuário): a saída bipada vira movimento de consumo, com a apropriação escolhida à mão; a
"entrada" bipada vira conferência do recebimento, porque no Sienge a entrada nasce da nota fiscal.

## Decisões

1. **Posição sempre do Sienge, sem saldo próprio** (dono do produto, 30/11/2026).
2. **Adaptador, não tela nova:** o Sienge entra no formato `StockData`; as telas mudaram pouco.
3. **Sem leitura, sem número:** fora do `ok` não se mostra saldo, nem na Claudia, nem no Dashboard geral.
4. **Cadastro continua no Obra 360,** porque código de barras e mínimo são dados daqui.
5. **Bipagem desligada, código mantido.**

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

## Pendências

1. ~~Aplicar a `0062_stock_sienge_resource.sql` e publicar~~: feito em 30/11/2026 (`4eec66e`).
2. **Liberação no Sienge** dos recursos de estoque para o usuário de API (pedida ao administrador do Sienge).
3. **Conferir a leitura real** assim que o 403 cair: campos, `inputOutput`, sinais, paginação e quantas
   chamadas uma obra custa; ajustar as janelas de memória se preciso.
4. Depois da 0062, rodar **"Buscar insumos do Sienge"** uma vez por obra: grava o `sienge_resource_id` nos
   insumos já importados e evita cadastro em dobro por nome diferente.
5. **Avisar os usuários** (o módulo foi apresentado por e-mail com a bipagem) e conferir se a apresentação e
   o modelo de UX publicados precisam de nova versão.
6. **Gravar a saída no Sienge** (`POST /stock-movements`) e religar a bipagem: depende da liberação, do tipo
   de movimento e da apropriação.
7. **Folha de etiquetas:** ela imprime (e liga o código `O360-` de) todos os insumos ativos da obra; com a
   posição do Sienge isso pode ser centenas de insumos. Avaliar imprimir só os escolhidos.
8. **Criar insumo à mão** só existe na tela de bipar (desligada); o comando `create_item` continua na rota.
9. **Réplicas:** as janelas de memória são do processo; com mais de uma réplica cada uma leria o Sienge.
10. Teste real com leitor e celular, e a câmera no iPhone, ficam para a volta da bipagem.
11. O cartão do tour (`tour-overlay.tsx`, de todo o sistema) conta com cerca de 220 px de altura: passo com
    texto longo e alvo alto pode ficar com o botão fora da tela em qualquer aba.
