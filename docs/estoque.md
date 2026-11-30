# Estoque (aba 2.5)

Decidido com o usuário em 30/11/2026, a partir do modelo de UX aprovado no mesmo dia
([modelo com as seis telas](https://claude.ai/artifact/8ozLaccrxgWCxF7hztesuJ)). É o almoxarifado da obra: o
almoxarife bipa os insumos na chegada e na saída (câmera do celular ou leitor de código de barras) e a aba
mostra a posição, as movimentações e as análises.

**Situação (30/11/2026):** código escrito e enviado ao `main` no mesmo dia e **publicado em produção em 30/11/2026, no commit `9e9bf3c`** (antes disso a publicação parou no `npm audit` do `PUBLICAR.md`, por alertas altos em `zod` e `source-map-js`; corrigidos no mesmo dia com `zod` 4.6.7 e `source-map-js` fixado em 1.2.4 por `overrides` no `package.json`, porque a 1.3.0 ainda não tinha 7 dias. A entrada `overrides` pode sair depois de 06/12/2026). As telas foram
abertas e exercitadas no navegador com dados simulados (ver "QA no navegador"). **A migração
`0061_stock.sql` foi aplicada no `takt-hub` em 30/11/2026** (transação única; conferido: quatro tabelas
vazias, RLS ligada sem política, grant de `service_role`, leitura REST com a chave de serviço respondendo 200). **O módulo foi liberado em 30/11/2026 a 20 engenheiros** (a mesma lista que recebeu o Diário de Obra),
com e-mail de apresentação, e aos dois almoxarifes já cadastrados (Essenza e Blentt), que não receberam
e-mail; os almoxarifes das outras obras entram conforme cada obra indicar. Nada foi testado com leitor, celular ou banco reais. A integração com o Sienge desta etapa
é só a leitura do cadastro de insumos; ver "Sienge".

Este documento serve à continuidade entre os modelos de IA que trabalham no repositório: comportamento
entregue, decisões, validações e pendências.

## O que a tela faz

`/obras/{obraId}/estoque`, grupo **2 · Controles de obra** do menu, item **2.5 · Estoque**. Uma página só,
com cinco visões: três no alternador (Posição, Movimentações, Análises) e duas abertas pelos botões do
cabeçalho ("Bipar entrada ou saída" e "Insumos e etiquetas"). A visão aberta fica no endereço (`?ver=`).

- **Posição** (abre primeiro): cartões (insumos com saldo, abaixo do mínimo, zerados, movimentações de hoje)
  e a tabela por insumo, com categoria, unidade, saldo, mínimo, situação e última movimentação. Filtros por
  busca (nome ou código de barras), categoria e situação. Na linha, os botões "Ajustar contagem" e
  "Mínimo".
- **Movimentações:** a lista de entradas, saídas e ajustes, com filtro de período, tipo e busca, de 100 em
  100 ("Ver mais") e "Baixar CSV" do que está filtrado.
- **Análises:** itens em estoque, valor em estoque, entradas e saídas do período por semana, valor por
  categoria, cobertura em dias, curva ABC, quem mais retirou, parados e sem preço.
- **Bipar:** registrar um lote de entrada ou de saída.
- **Insumos e etiquetas:** os insumos da obra, os códigos de cada um ("Códigos"), "Trazer insumo do cadastro
  da empresa" (definindo o mínimo), "Buscar insumos do Sienge" e a folha de etiquetas com QR
  (`/imprimir/estoque/{obraId}`, ou `?insumo=` para uma só). Abrir a folha liga os códigos `O360-` que
  faltam.

No **Dashboard geral** há a aba **Estoque** (`/dashboard/estoque`), para quem tem o módulo: um cartão por
obra com os alertas e a matriz insumo × obra. Só leitura.

### Bipar

O almoxarife escolhe **Entrada** ou **Saída** e lê os códigos:

- **Leitor de código de barras USB ou Bluetooth:** digita como um teclado e aperta Enter. O campo "Código
  ou nome do insumo" recebe o foco ao abrir e de volta depois de cada leitura, de cada botão da tela e do
  Enter nos campos de quantidade e preço; tecla digitada fora de um campo também vai para ele. No celular o
  foco automático não abre o teclado virtual.
- **Câmera do celular:** botão "Ligar câmera", só onde o navegador tem `BarcodeDetector` (Chrome no
  Android). Onde não tem (iPhone, Safari, Firefox), no lugar do botão sai a linha "Neste aparelho a leitura
  pela câmera não funciona. Use o leitor de mão ou digite…". O mesmo código só conta de novo depois de
  1,5 s fora da imagem, inclusive ao voltar do quadro de código novo.
- **Cada bipada soma 1** na linha do insumo; a quantidade pode ser digitada com vírgula ("2,5", até três
  casas decimais), e há os botões −, + e "Tirar".
- **Trocar Entrada/Saída** mantém as linhas e pede confirmação quando há preço, nota, empreiteiro ou local
  a perder. **Sair com lote não registrado** pede confirmação.
- **Vários insumos num lote, um "Registrar".** Até 200 insumos por lote. O mesmo insumo em duas linhas
  vira uma movimentação só.
- **Entrada:** preço unitário por insumo (opcional) e nota fiscal ou fornecedor (opcional, um por lote).
- **Saída:** quem retirou (empreiteiro do cadastro da obra) e local de aplicação (Locais da obra), os dois
  opcionais. A saída não leva preço.

**Código ainda sem cadastro:** a tela oferece ligar o código a um insumo existente (busca por nome ou
código do Sienge, até 30 resultados) ou cadastrar um insumo novo na hora (nome, unidade, categoria
opcional), já com o código ligado.

**Insumo sem código de barras** (areia, brita, material a granel): busca pelo nome, ou etiqueta com QR
impressa pelo sistema. O código da etiqueta tem o prefixo `O360-` e é bipado como qualquer outro.

## Regras

| Regra | Como ficou |
| --- | --- |
| Cadastro de insumos | Um só para a empresa (`stock_items`, sem obra). Nome único, comparado sem acento, caixa nem espaço sobrando. |
| Saldo | Por obra. Não é guardado: é a soma das movimentações. |
| Movimentações | Só entram. Nunca são alteradas nem apagadas, nem por administrador. Corrige-se com ajuste de contagem. |
| Data da movimentação | O instante da gravação. Não há lançamento retroativo nesta etapa. |
| Saída maior que o saldo | Aceita. O saldo fica negativo e o insumo aparece como "Conferir contagem". |
| Estoque mínimo | Por insumo e por obra, opcional. Em branco tira o mínimo (a tela não aceita zero). |
| Ajuste de contagem | Informa-se o contado (zero ou mais); o sistema grava a diferença com sinal. Com preço, redefine o custo médio. Contagem igual ao saldo e sem preço é recusada. |
| Códigos | Um insumo tem vários códigos; um código tem um dono só. Trocar de dono exige o administrador desligar. |
| Insumo inativo | Não pode ser bipado; continua na posição enquanto tem saldo. Insumo não é apagado. |
| Empreiteiro da saída | Precisa estar no cadastro de empreiteiros da obra (Configurações da obra). |
| Local da saída | Um dos Locais da obra (`lob_locals`). Excluir o local só desliga a movimentação dele. |
| Exclusão da obra | Leva as movimentações e os mínimos; o cadastro de insumos fica. |

**Situações da posição:** Em dia; Abaixo do mínimo (tem saldo, menor que o mínimo); Zerado; Conferir
contagem (saldo negativo).

**Limites:** nome 120 caracteres, unidade 12, categoria 40, código 64, textos livres 200; quantidade maior
que zero e até 1.000.000; preço maior que zero.

### Valor: custo médio ponderado

Como no Sienge. Em cada obra, cada insumo tem um custo médio, e o valor em estoque é saldo × custo médio.

- **Entrada com preço** recalcula a média: (saldo × média + quantidade × preço) ÷ saldo novo. Com saldo
  zerado ou negativo, a média passa a ser o preço da entrada.
- **Entrada sem preço** entra pela média que houver e não a muda.
- **Saída** sai pelo custo médio do momento e não muda a média.
- **Ajuste** de quantidade não muda a média; ajuste com preço redefine a média.
- **Insumo que nunca teve preço** fica fora do valor, da curva ABC e do valor por categoria, e aparece como
  "sem preço".
- Saldo negativo vale zero no valor, não um valor negativo.

### Análises

Posição, valor, valor por categoria, curva ABC, parados e sem preço são **de hoje**; entradas, saídas,
cobertura e retiradas são **do período** escolhido.

- **Entradas e saídas por semana:** valor por semana (segunda a domingo), só das movimentações com preço;
  ajustes não entram.
- **Cobertura em dias:** saldo ÷ consumo médio diário (saídas do período ÷ dias do período). Menos de 7
  dias é cobertura curta. Só entram insumos com saída no período.
- **Curva ABC:** por valor em estoque. A = os primeiros 80% do valor; B = os 15% seguintes; C = o resto.
- **Quem mais retirou:** valor retirado por empreiteiro no período; a saída sem empreiteiro fica numa linha
  à parte.
- **Parados:** com saldo e sem saída há mais de 60 dias (para quem nunca saiu, desde a primeira entrada).
- **Sem preço** e **Conferir contagem**: as duas listas de coisas a resolver.

## Quem faz o quê

| Quem | O quê |
| --- | --- |
| Tem o módulo e não é do papel consulta | Bipa entrada e saída, ajusta a contagem, define o mínimo, cria insumo e liga código. |
| Papel consulta (com o módulo) | Só visualiza. |
| Administrador | Além do acima: edita e inativa insumo, desliga código e usa "Buscar insumos do Sienge". |

O cadastro é da empresa: editar um insumo ou desligar um código vale para todas as obras, por isso fica com
o administrador. Não existe papel "almoxarife": é quem tem o módulo e a obra.

## Liberação, menu e telemetria

- **Liberado por pessoa desde o nascimento** (`src/application/module-access.ts`): `estoque` em
  `RESTRICTED_SECTIONS`, `/api/estoque` nas APIs restritas e coluna "Estoque" em Configurações → Usuários →
  Módulos, entre Diário de Obra e Checklist de equipamentos. Sem o módulo, a aba não aparece, o endereço
  leva ao Dashboard da obra e as APIs respondem 403. A folha de etiquetas (`/imprimir/estoque/{obraId}`)
  segue a mesma liberação, pela regra das folhas de impressão. Nenhuma migração de liberação: o módulo
  nasce sem ninguém marcado.
- **Menu** (`src/modules/layout/work-nav.tsx`): item 2.5 do grupo Controles de obra.
- **Acessos** (`src/domain/access-usage.ts`): a tela `estoque` (2.5) entra no catálogo; a aba Estoque do
  Dashboard geral conta como "Dashboard geral".
- **Tour:** `src/modules/tour/pages/estoque.ts` (alvos `stock-views`, `stock-cards`, `stock-filters`,
  `stock-scan`; o passo da posição aponta para `stock-filters`) e `estoque-geral.ts` (alvos `stock-portfolio-cards`, `stock-portfolio-table`); chaves
  `estoque` e `estoqueGeral` em `tours.ts`.
- **Claudia:** manual em `src/modules/agente/manual/estoque.ts`, com nove seções (visão geral, bipar,
  código sem cadastro e etiquetas, posição/mínimo/ajuste, valor e custo médio, análises, quem faz o quê,
  Sienge, Dashboard geral); tela "Aba 2.5 · Estoque" no índice (teto do índice de 17.500 para 19.000
  caracteres). A ferramenta `consultar_estoque` lê posição, alertas e valor de uma obra; a Claudia não
  registra movimentação. O chip de contexto da janela (`claudia-topics.ts`) ganhou "Estoque" e, de
  passagem, "Diário de Obra", que faltava ali.

## Sienge

### Como o estoque funciona no Sienge

- O saldo é por **centro de custo + insumo**.
- A **entrada** nasce da **nota fiscal de compra**.
- A **saída** é um movimento de **consumo**, apropriado ao orçamento.
- O **valor** é pelo **custo médio**.

O módulo foi desenhado no mesmo formato (cadastro único, saldo por obra, custo médio ponderado) para que a
ligação futura não exija tradução.

### O que esta etapa faz

Só **puxa o cadastro de insumos**: botão **"Buscar insumos do Sienge"** (`POST /api/estoque/sienge`), só
para administrador, em obra com o empreendimento do Sienge ligado (a mesma ligação da visão Custos e do
Diário de Obra), com no máximo **uma leitura por hora** por obra. O **código do insumo no Sienge**
(`stock_items.sienge_code`, único) é a chave: ler de novo atualiza o que já veio, sem duplicar, e é ele que
identifica o mesmo insumo entre as obras. Insumo criado na bipagem fica sem código do Sienge.

### O que a API do Sienge não permite hoje

A leitura da posição e o envio das saídas são **etapa futura**. O usuário de API do Obra 360 recebe **403**
nos recursos de estoque do Sienge (`stock-inventories` e `inventory-movements`). Para avançar, o
administrador do Sienge precisa:

1. liberar esses dois recursos para o usuário de API;
2. definir o **tipo de movimento** que as saídas do Obra 360 usam;
3. definir a **regra de apropriação** (em qual item do orçamento cada consumo cai).

Enquanto isso, o que se bipa fica só no Obra 360: a entrada bipada não substitui o lançamento da nota
fiscal no Sienge, e o saldo e o valor daqui podem diferir dos de lá.

## Banco

Migração **`0061_stock.sql` (aplicada no `takt-hub` em 30/11/2026)**. Fora do snapshot e do `commit_planning`, como o
histograma (0045) e o Diário de Obra (0059): a falta das tabelas derruba só este módulo. Pode ser rodada de
novo.

| Tabela | O que guarda |
| --- | --- |
| `stock_items` | Cadastro de insumos da empresa: nome, `name_key` (único), unidade, categoria, `sienge_code` (único, opcional), `active`. |
| `stock_item_codes` | Códigos de barras e de etiqueta; o código é a chave e aponta para um insumo. |
| `stock_minimums` | Estoque mínimo por obra e insumo. |
| `stock_movements` | Entradas, saídas e ajustes: quantidade, preço, lote, empreiteiro, local, documento, observação, instante. |

RLS ligada sem política (o navegador não lê nada) e `grant` explícito para `service_role`, como as demais
tabelas do `takt-hub`.

## Código

- **Contrato e contas (puro):** `src/domain/stock.ts` (tipos, razão com custo médio, posição, análises,
  matriz das obras) e `src/application/use-cases/stock-commands.ts` (validação e plano de cada comando).
- **Rotas:** `/api/estoque` (leitura da obra), `/api/estoque/insumos` (busca no cadastro e dono de um
  código), `/api/estoque/commands` (gravação), `/api/estoque/sienge` (importação do cadastro) e
  `/api/estoque/geral` (Dashboard geral).
- **Telas:** `src/modules/estoque/` (aba e bipagem) e `src/modules/dashboard/estoque/` (Dashboard geral).

## Decisões

1. **Cadastro único da empresa, saldo por obra.** É como o Sienge funciona e é o que permite a matriz
   insumo × obra.
2. **Saldo calculado, movimentação imutável.** O histórico fica inteiro e a correção é sempre um ajuste
   assinado.
3. **Saída acima do saldo é aceita.** O material saiu de verdade; travar o almoxarife só esconderia o
   problema. O aviso "Conferir contagem" pede a contagem.
4. **Preço opcional.** O almoxarife nem sempre tem a nota em mãos; o insumo sem preço fica visível como tal
   em vez de entrar com valor inventado.
5. **Custo médio ponderado,** igual ao Sienge.
6. **Câmera pelo leitor nativo do navegador,** sem biblioteca nova. O custo é o iPhone ficar sem câmera
   nesta etapa (ver pendências).
7. **Sienge em etapas:** agora só o cadastro; posição e saídas dependem de liberação no Sienge.
8. **Criar insumo e ligar código são de quem movimenta; editar, inativar e desligar código são do
   administrador,** porque o cadastro vale para todas as obras.

## Validações

Feitas em 30/11/2026, no registro do módulo (liberação, menu, telemetria, tour e manual):

- `tests/module-access.test.ts`: bloco do Estoque (seção restrita, redirecionamento, folha de etiquetas,
  as cinco rotas e a ordem na grade de usuários).
- `tests/access-usage.test.ts`: a tela 2.5 e a aba do Dashboard geral no catálogo de acessos.
- `tests/agent-manual.test.ts`: forma das nove seções, cobertura da tela, busca pelas palavras-chave e
  tamanho do índice.
- `tests/tour-targets.test.ts`: confere que os alvos do tour existem nas telas.

### QA no navegador (30/11/2026)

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

**Não validado:** nenhuma gravação real (a migração não foi aplicada); leitor de código de barras e
celular reais; a leitura do cadastro no Sienge de ponta a ponta; uso logado por um não-administrador.

## Pendências

1. ~~Aplicar a migração `0061_stock.sql`~~: aplicada em 30/11/2026.
2. ~~Publicar~~: publicado em 30/11/2026 (`9e9bf3c`); falta o teste logado em produção e **liberar o módulo** às pessoas (Configurações → Usuários →
   Módulos).
3. **Teste real** com leitor de código de barras e com o celular na obra.
4. **Câmera no iPhone:** exigiria uma biblioteca nova de leitura de código, sujeita à regra do `npm audit`
   do `PUBLICAR.md`.
5. **Etapa 2 do Sienge:** leitura da posição e envio das saídas, depois da liberação dos recursos e da
   definição do tipo de movimento e da regra de apropriação.
6. Fora desta etapa: transferência entre obras como movimentação própria (hoje é uma saída numa obra e uma
   entrada na outra), lançamento com data retroativa e aviso por e-mail de insumo abaixo do mínimo.
