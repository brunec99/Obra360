# Cronograma de suprimentos: aba "Suprimentos" do Dashboard geral

Em uma frase: **a compra deixa de ser cadastrada à mão**. Cada atividade do **macrofluxo padrão** leva os seus
**insumos**, cada insumo tem o seu **lead time** (fluxo interno + fornecedor) e a **Linha de Balanço** de cada obra dá
a data. O resultado é um cronograma por insumo, com a obra pintada e as etapas da contratação. O Quadro de
Restrições volta a ser só da obra.

Este documento serve à continuidade entre os modelos de IA que trabalham no repositório. Ele registra a origem e as
decisões, as regras do modelo aprovado como comportamento, o banco, a conta, as rotas e os acessos, as telas, o que
veio da central de compras de 09/12, o script de dados, as validações e as pendências. O que está marcado como
**próxima etapa** ou **pendente** não está pronto. Substitui a [Central de compras](central-compras.md) (V1.24.1,
09/12/2026, migração 0071).

## Situação (15/12/2026)

| Item | Situação em 15/12/2026 |
| --- | --- |
| Modelo "Cronograma de suprimentos" (4 telas, 16 regras numeradas, decisões D1 a D9) | Publicado e **aprovado pelo usuário em 15/12/2026, com todas as recomendações (a)** |
| Código (contrato de domínio, rotas `/api/suprimentos/*`, telas, PDF, resumo semanal, Claudia, retirada da central) | Feito na branch `cronograma-suprimentos` (pasta `Obra360-suprimentos`), em paralelo por vários agentes sobre o mesmo contrato (`src/domain/supply.ts` e `src/modules/suprimentos/api.ts`). **Publicado como V1.37.1 em 15/12/2026 (commit `de4e15f5b9d6`)**, com CI e imagem verdes |
| Migração `0078_supply_schedule.sql` | **Aplicada no `takt-hub` em 15/12/2026**, antes da V1.37.1, pelo pooler, na mesma transação do script de dados (ensaio com rollback antes). Conferidos: 67 atividades, 25 insumos, 34 ligações da receita, RLS nas 8 tabelas, `service_role` com leitura e gravação, `anon` e `authenticated` sem leitura (os mesmos privilégios das tabelas existentes), leitura REST com a chave de serviço. Não reescreve `commit_planning`; sem ela as telas respondiam "indisponível" |
| Script `scripts/suprimentos/dados-bioma-taua.sql` | **Rodado no `takt-hub` em 15/12/2026**, junto com a 0078: 55 ligações do Bioma, 58 do Tauá, 1 lead time da obra e 6 fluxos do Bioma no padrão |
| Central de compras (0071) | Código retirado nesta etapa. As tabelas da 0071 **ficam no banco, sem uso** (nada é apagado) |
| Uso real logado | Não feito (sem login, `/dashboard/suprimentos` vai ao login e `/api/suprimentos/geral` responde 401) |
| Resposta à Giovanna (Suprimentos) | Pendente ([O que falta](#o-que-falta)) |

## Origem e decisão

- **08 e 09/12/2026.** A proposta da Giovanna de Brida Santi (Suprimentos), "Dashboard central de compras - Obra
  360", virou a central de compras (fase 1, V1.24.1, migração 0071). Ali a compra prevista era o **serviço da Linha
  de Balanço ligado a um pacote de compra**, e o card do Quadro de Restrições ganhou o campo "Pacote de compra".
  Em 10/12 a Giovanna cadastrou **8 pacotes**, e o Bioma ganhou **6 ligações** de serviço com pacote.
- **15/12/2026.** O Suprimentos mandou a planilha "ATR - Macrorestrições e prazos de contratação.xlsx" (o fluxo
  interno por item, em dias úteis) e o PDF "ATR - Proposta de fluxo de restrições.pdf". O usuário (Bruno) pediu para
  refazer a central como um **cronograma gerado pela Linha de Balanço**: um macrofluxo padrão, o de-para de cada obra,
  os insumos de cada atividade e os lead times. Pediu também um aviso na Linha de Balanço do Bioma ("Gere um aviso na
  linha de balanço do Bioma falando que falta essas coisas").
- **Pedido da Giovanna em 15/12.** Ela pediu etapa, responsável e próxima ação **no card do quadro**. O modelo pôs
  esses campos **na contratação do cronograma**, e o quadro ficou só da obra (regra 14). A resposta a ela está
  pendente.
- **Modelo aprovado em 15/12/2026.** O modelo "Cronograma de suprimentos" usa dados reais. Tem a Tela 1
  (cronograma), as Telas 2 e 3 (insumos por atividade, insumos e lead times), a Tela 4 (macrofluxo padrão e de-para),
  as regras numeradas, as decisões D1 a D9, a seção "A central de 09/12" e a seção "Fora desta etapa". Foi aprovado
  com todas as recomendações (a).

## As 15 regras, como ficaram

O modelo tinha 16 regras. O código juntou as regras 10 ("a conta corre de trás para frente") e 11 ("a Linha de
Balanço é lida na hora") do modelo numa só, a regra 10. Por isso, das regras 11 a 15 do código, cada uma é a regra
seguinte do modelo (a 15 do código é a 16 do modelo). Os comentários do código usam a numeração daqui, a de
`src/domain/supply.ts`.

1. **Onde fica e quem vê.** A aba Compras do Dashboard geral vira **Suprimentos**, com o cronograma. O acesso é o
   mesmo módulo (chave `compras`), que passa a se chamar Suprimentos na lista de módulos. A aba mostra as obras
   ativas liberadas à pessoa.
2. **Macrofluxo padrão.** É um cadastro único das atividades padrão da ATR (código, nome, etapa da obra e ordem),
   em Configurações › Macrofluxo padrão. Começa com as **67 atividades** do de-para do Bioma com o Tauá.
3. **De-para por obra.** Cada serviço da Linha de Balanço aponta para uma atividade padrão ou fica "fora do padrão".
   Vários serviços podem apontar para a mesma atividade: no Bioma, "Estrutura" e "Estrutura de concreto"; no Tauá,
   as torres T1 e T2. O sistema sugere pelo nome, e a sugestão só vale depois de confirmada. A ligação fica no
   **nome normalizado** do serviço (`serviceKey`: sem acento, minúsculo, espaços simples) e por isso sobrevive à
   reimportação do Prevision, que recria os serviços. A ligação que vale segue esta ordem: a manual (de-para da
   obra), depois a do fluxo (quando dá uma atividade só) e, por fim, nenhuma. A sugestão aparece na tela, mas não
   conta na conta.
4. **Fluxos padrão.** Cada serviço de um fluxo de serviços fica ligado a uma atividade padrão (`standardActivityId`
   dentro do documento jsonb de `service_flows`). A obra lançada por fluxo ligado nasce com o de-para feito.
5. **Insumos e lead times.** É um cadastro único com estes campos:
   - nome e tipo (material, equipamento ou mão de obra);
   - o fluxo interno, com os dias de cada uma das cinco etapas (EAP, 1ª alçada, cotação, 2ª alçada, contrato);
   - os dias do fornecedor depois da assinatura;
   - se o fornecedor já confirmou esses dias;
   - a fonte do número.

   Edita quem tem o módulo, e cada mudança fica no histórico.
6. **Lead time por obra.** Um insumo pode ter dias de fornecedor próprios numa obra. Exemplo: esquadrias no Tauá
   levam 64 + 107 = 171 dias úteis pela planilha de 15/12, contra 280 no cadastro geral.
7. **Insumos por atividade.** Cada atividade padrão leva os seus insumos, e isso vale para todas as obras. Exemplo:
   a estrutura de concreto leva aço, concreto, madeirite, madeira, escoramento, protensão e mão de obra de
   estrutura. Numa obra dá para acrescentar ou tirar um insumo só ali.
8. **Contratação = obra × insumo.** Quando o insumo aparece em etapas diferentes da obra, vira uma contratação por
   etapa, a **frente**. Exemplo: o aço da Infraestrutura separado do aço da Superestrutura. Com uma etapa só, a
   frente fica vazia. Chave: `workId|itemId|frente`.
9. **Necessidade em obra.** É o início do primeiro bloco entre os serviços da obra ligados às atividades que levam o
   insumo naquela frente. O consumo vai até o fim do último bloco.
10. **A conta corre de trás para frente, em dias úteis do calendário da obra.** Obra sem calendário conta de segunda
    a sexta, sem feriados; hoje é o caso do Bioma e da Sonatta.
    - "Começar até" = necessidade − antecedência total.
    - Cada etapa interna ocupa a sua faixa a partir do "começar até".
    - A assinatura é o fim do contrato.
    - O fornecedor vai da assinatura à necessidade.

    A Linha de Balanço é lida na hora. Se ela muda, as datas mudam, e a etapa registrada continua a mesma: só mudam as
    datas-limite.
11. **Etapa, responsável e próxima ação em cada contratação.** As etapas são: não iniciada, EAP, 1ª alçada, cotação,
    2ª alçada, contrato, contratada e entregue. O responsável vem sugerido pela etapa (tabela em
    [Contratação](#contratação-etapa-responsável-e-próxima-ação)). Cada troca fica no histórico.
12. **Situação.** As situações são: atrasada, começar em até 30 dias, próximos 90 dias, programada, em andamento,
    contratada, serviço iniciado e sem data. "Serviço iniciado" fica fora da lista até alguém registrar a etapa
    ([Situações](#situações)).
13. **Cotar junto.** O selo vai no mesmo insumo em duas ou mais obras com "começar até" a até 60 dias corridos um do
    outro. É a base dos lotes de cotação (próxima etapa).
14. **O Quadro de Restrições volta a ser só da obra.** Sai o "Pacote de compra" do card, e a etiqueta EQP fica
    ([Quadro de Restrições](#quadro-de-restrições-14-o-quadro-volta-a-ser-só-da-obra)).
15. **Os mesmos números em todo lugar.** Estes lugares leem a mesma conta de `src/domain/supply.ts`: o Dashboard
    geral, a aba 0 da obra (quadro de suprimentos da obra), o PDF do Dashboard geral, o resumo semanal de sábado e a
    Claudia.

## As 9 decisões (todas como recomendadas, a)

| Decisão | Escolhida | Como ficou |
| --- | --- | --- |
| D1 · De onde sai o macrofluxo padrão | (a) Os fluxos do Bioma mais o que só o Tauá tem | As 67 atividades da 0078, em 12 etapas da obra: 24 pares diretos, 5 a conferir, 25 só no Tauá e 13 só no Bioma. Ao Bioma faltam, entre outras, os equipamentos, as prumadas, a pintura final, os acabamentos elétricos, a limpeza grossa, os retoques e o paisagismo. Ao Tauá faltam a enfiação dos apartamentos, gás, bombas, quadros, piso vinílico, soleiras, serralheria e guarda-corpo |
| D2 · Equipamento na Linha de Balanço | (a) Linha própria no local "Equipamentos", como o Tauá faz | Grua, cremalheira, elevador definitivo e balancim só ganham data quando a obra tem a linha deles. O Bioma ganhou a linha "Grua" em 15/12 à tarde; cremalheira, elevador definitivo e balancim ainda ficam "sem data" e entram no aviso da Linha de Balanço |
| D3 · Tamanho de uma contratação | (a) Obra × insumo × etapa da obra | É a frente da regra 8. Com (b), o aço da estrutura do Tauá sumiria atrás da contenção, que começou em junho de 2026 |
| D4 · Antecedência enquanto o fornecedor não confirma | (a) O cadastro de 10/12 nos 8 itens já lançados e a "referência anterior" da planilha de 15/12 nos demais, sempre com a fonte ao lado | Está no catálogo da 0078 ([tabela](#catálogo-inicial-insumos-e-lead-times)). Todo insumo nasce com o fornecedor "a confirmar" (faixa riscada). Atenção: o PDF do Suprimentos soma 15 + 10 + 30 = 55 dias úteis até o fim da negociação, e a planilha soma 43 até o contrato. O sistema usa a planilha, que é por item. Falta alinhar com o Suprimentos |
| D5 · Calendário da conta | (a) O calendário da obra (`lob_calendars`, o mesmo da Linha de Balanço) | Antes, falta cadastrar os feriados e o recesso do Bioma e da Sonatta, que ainda não têm calendário |
| D6 · Sonatta agora ou depois dos fluxos padrão | (a) Lançar já pelos fluxos do Bioma | O que falta entra depois como fluxo novo nas duas obras (Equipamentos, Prumadas, Acabamentos finais). Até lá, o aviso da Linha de Balanço diz o que falta |
| D7 · Obras que entram | (a) Tauá, Bioma e Sonatta já; Atmos, Blentt, Brizz, Essenza e Mozine quando alguém fizer o de-para delas | No código: entra no cronograma a obra com pelo menos um serviço ligado (`inSupplySchedule`). As outras aparecem no rodapé da aba como "fora do cronograma" |
| D8 · Mão de obra | (a) O cadastro aceita o tipo desde já; o cronograma abre só com material e equipamento | `DEFAULT_SUPPLY_KINDS = mat + eqp`. A mão de obra aparece ao marcar o filtro "Tipo" |
| D9 · Visão da primeira entrega | (a) Cronograma e lista | O alternador Cronograma \| Lista. O Kanban por etapa fica para depois |

## Banco (migração 0078, aplicada em 15/12/2026)

`supabase/migrations/0078_supply_schedule.sql` só acrescenta oito tabelas e o catálogo inicial. Ela vale com a versão
no ar (que não lê nada disto) e com a nova, então pode ser aplicada antes ou depois do deploy.

| Tabela | O que guarda |
| --- | --- |
| `standard_activities` | Macrofluxo padrão (regra 2): `id` (`ap-*`), `code` (sigla, até 12 caracteres, repetível), `name` (único, sem diferença de maiúsculas), `stage` (etapa da obra), `order_index`, `active` |
| `lob_service_standards` | De-para por obra (regra 3): chave (`work_id`, `service_key`); `service_name` como estava na gravação; `standard_activity_id` nula = "fora do padrão" |
| `standard_activity_exclusions` | "Não se aplica nesta obra": a atividade sai do aviso da Linha de Balanço daquela obra |
| `supply_items` | Insumos (regra 5): `id` (`in-*`), `name` (único), `kind` (`mat`, `eqp`, `mo`), os dias das cinco etapas (`eap_days`, `approval1_days`, `quote_days`, `approval2_days`, `contract_days`), `supplier_days`, `supplier_confirmed`, `source`, `active`, `order_index`. Tudo em dias úteis, de 0 a 999 |
| `supply_item_overrides` | Dias do fornecedor próprios de uma obra (regra 6), com a fonte |
| `standard_activity_items` | Insumos por atividade, para todas as obras (regra 7) |
| `work_activity_item_exceptions` | Numa obra, acrescentar (`add`) ou tirar (`remove`) um insumo de uma atividade |
| `supply_contracts` | A etapa registrada de uma contratação (regras 8 e 11): `work_id`, `item_id`, `front`, `step` (check com as oito etapas), `responsible` (até 80), `next_action` (até 300), `next_action_on`; única por (obra, insumo, frente) |

- **Fluxos de serviços.** O serviço do fluxo ganha `standardActivityId` **dentro do documento jsonb** de
  `service_flows` (`FlowService.standardActivityId` em `src/domain/lob.ts`), sem coluna nova. Mudar só a atividade
  padrão de um serviço não conta como mudança do fluxo para a obra (`src/domain/lob-flow-sync.ts`, regra 11 de lá):
  a pergunta "Atualizar a Linha de Balanço pelo fluxo" não aparece por isso.
- **Fora do snapshot e do `commit_planning`**, como as tabelas da 0038, da 0043 e da 0071.
- **RLS ligada sem política e grant explícito para `service_role`.** Só o servidor lê e grava.
- **Exclusão de obra.** Há `on delete cascade` a partir de `works`. O `delete_work` da 0037 leva junto o de-para, as
  exclusões, os lead times da obra, as exceções e as contratações. Atividade padrão e insumo não se excluem pela tela:
  são desativados (`active = false`).
- **Pode ser rodada de novo.** O catálogo inicial entra com `on conflict do nothing` e não desfaz o que alguém já
  editou.
- **Histórico.** Cada gravação vai para `history_events` com `entity_type = 'supply'`. O `entity_id` é o id da obra,
  ou `supply-catalog` para os cadastros gerais. As ações são estas: `set_standard_activity`, `set_supply_item`,
  `set_recipe`, `set_override`, `set_recipe_exception`, `set_service_standards`, `set_activity_exclusion` e
  `set_contract`.
- **Sondagem.** Configurações (admin) › Banco de dados confere a 0078 pela tabela `supply_contracts`, como não
  crítica. A mensagem de indisponível é `SUPPLY_MIGRATION_MESSAGE`.

### Catálogo inicial: insumos e lead times

Fluxo interno pela planilha de 15/12:

- **Padrão** = EAP 15 + 1ª alçada 5 + cotação 15 + 2ª alçada 3 + contrato 5 = **43 dias úteis**.
- **Crítico** = 20 + 7 + 25 + 5 + 7 = **64 dias úteis**.

Um insumo com outros dias aparece como "Personalizado". Todos nascem com o fornecedor **a confirmar**.

| Insumo | Tipo | Fluxo interno | Fornecedor | Antecedência total | Fonte |
| --- | --- | --- | --- | --- | --- |
| Grua | EQP | Crítico 64 | 203 | 267 | Cadastro do Suprimentos (Giovanna), 10/12/2026 |
| Elevador cremalheira | EQP | Crítico 64 | 201 | 265 | Cadastro de 10/12 |
| Elevadores definitivos | EQP | Crítico 64 | 216 | 280 | Cadastro de 10/12 |
| Balancim de fachada | EQP | Padrão 43 | 86 | 129 | Planilha de 15/12: referência anterior de 180 dias corridos |
| Escoramento metálico | EQP | Padrão 43 | 86 | 129 | Planilha de 15/12: 180 dias corridos |
| Esquadrias de alumínio | MAT | Crítico 64 | 216 (Tauá: 107) | 280 (Tauá: 171) | Cadastro de 10/12; no Tauá, a planilha de 15/12 (pelo script de dados) |
| Aço, Concreto usinado, Madeirite, Blocos cerâmicos | MAT | Padrão 43 | 27 | 70 | Cadastro de 10/12 |
| Revestimentos cerâmicos, Portas de madeira | MAT | Padrão 43 | 86 | 129 | Planilha de 15/12: 180 dias corridos |
| Cordoalhas e protensão, Tirantes, Argamassa estabilizada, Argamassa de contrapiso, Drywall (perfis e chapas), Impermeabilização, Louças e metais, Bancadas e pedras, Tintas | MAT | Padrão 43 | 21 | 64 | Planilha de 15/12: 90 dias corridos |
| Madeira (sarrafos e pontaletes) | MAT | Padrão 43 | 0 | 43 | Sem referência: só o fluxo interno |
| Mão de obra de estrutura, Mão de obra de alvenaria, Perfuração de estacas | MO | Padrão 43 | 21 | 64 | Planilha de 15/12: 90 dias corridos |

A 0078 também cria as **34 ligações de insumos por atividade**:

- **aço e concreto:** contenção, estacas, blocos de fundação, estrutura de concreto e piso de concreto;
- **estrutura de concreto, além disso:** madeirite, madeira, escoramento, protensão e mão de obra de estrutura;
- **contenção:** tirantes;
- **estacas:** perfuração de estacas;
- **alvenaria:** blocos, argamassa estabilizada e mão de obra de alvenaria;
- **emboço interno:** argamassa estabilizada;
- **contrapiso convencional:** argamassa de contrapiso;
- **estrutura de drywall:** drywall;
- **impermeabilização:** impermeabilização;
- **revestimento cerâmico:** revestimentos cerâmicos;
- **esquadrias de alumínio:** esquadrias;
- **portas de madeira:** portas;
- **louças e metais:** louças e metais;
- **tampos e cubas:** bancadas e pedras;
- **massa corrida e 1ª demão:** tintas;
- **grua, elevador cremalheira, elevador definitivo e montagem de balancins:** o equipamento de mesmo nome.

## Cálculo

A conta é de `src/domain/supply.ts` e roda no servidor, sobre a Linha de Balanço lida na hora.

1. **De-para** (`resolveServiceStandards`). Para cada serviço da Linha de Balanço da obra, a atividade padrão vale
   nesta ordem:
   1. a manual, de `lob_service_standards`;
   2. a do fluxo, quando os serviços do fluxo com aquele nome dão uma atividade só;
   3. nenhuma.

   A sugestão pelo nome (`suggestStandardActivity`) só aparece na tela. A obra entra no cronograma se tiver pelo
   menos um serviço ligado (D7).
2. **Receita da obra** (`effectiveRecipe`). São os insumos de cada atividade, para todas as obras, mais as exceções
   `add` da obra e menos as `remove`.
3. **Contratações** (`computeWorkSupplyRows`). Há uma por insumo, ou uma por insumo e frente quando as atividades
   que o levam estão em etapas diferentes da obra (D3).
   - A necessidade é o menor início de bloco entre os serviços ligados a essas atividades.
   - O fim do consumo é o maior término.
   - A atividade sem serviço com bloco vai para "atividades que faltam" da contratação.
   - Sem nenhuma atividade com bloco, a contratação fica **sem data**.
4. **Datas** (`supplyDates`). Primeiro sai a antecedência:
   - antecedência = soma das cinco etapas + dias do fornecedor;
   - os dias do fornecedor são os da obra (`supply_item_overrides`) quando houver, senão os do cadastro.

   Depois, as datas:
   - "começar até" = `addWorkdays(necessidade, −antecedência, calendário da obra)`;
   - cada etapa ocupa os seus dias úteis a partir daí;
   - a assinatura é o fim do contrato.
5. **Situação** (`supplySituation`), com "dias para começar" em dias **corridos** de hoje até o "começar até"
   ([Situações](#situações)).
6. **Cotar junto** (`computeSupplyRows`) e ordem da lista (`bySupplyUrgency`): situação (a pior primeiro), "começar
   até", obra, insumo e frente.

**Exemplo (Tauá, grua, dados de 15/12/2026).** O resultado é este:

- **Necessidade:** a linha de montagem da grua na Linha de Balanço do Tauá começa em 12/02/2027.
- **Antecedência:** 267 dias úteis, ou seja, 64 de fluxo interno crítico (EAP 20, 1ª alçada 7, cotação 25, 2ª alçada
  5, contrato 7) + 203 de fornecedor depois da assinatura.
- **"Começar até":** 267 dias úteis para trás no calendário do Tauá, ou seja, **09/01/2026**.
- **Assinatura:** cai 64 dias úteis depois do "começar até", e os 203 dias do fornecedor vão da assinatura a
  12/02/2027.
- **Situação:** em 15/12/2026 o "começar até" passou há 340 dias corridos e nenhuma etapa foi registrada. A
  contratação é **atrasada**. Se a grua já está em contratação, basta registrar a etapa: a situação passa a depender
  do prazo da etapa registrada.

## Situações

| Situação | Quando |
| --- | --- |
| Atrasada | Com etapa interna registrada, o fim previsto dessa etapa já passou. Sem etapa registrada, o "começar até" já passou |
| Começar em até 30 dias | Sem etapa registrada, o "começar até" está entre hoje e 30 dias corridos |
| Próximos 90 dias | Entre 31 e 90 dias corridos |
| Programada | Mais de 90 dias corridos |
| Em andamento | Etapa interna registrada (EAP a contrato), dentro do prazo dela |
| Contratada | Etapa "contratada" ou "entregue" |
| Serviço iniciado | Sem etapa registrada e o serviço já começou: um bloco tem início real, ou a necessidade é hoje ou antes. Fica fora da lista e dos totais até alguém registrar a etapa; o filtro "Mostrar serviços já iniciados" traz de volta |
| Sem data | O insumo é de atividade que a obra não tem na Linha de Balanço, ou tem sem bloco lançado. Fica na seção "Sem data", com as atividades que faltam |

**Cotar junto.** Vale para o mesmo insumo em outra obra, com as duas contratações com data e ainda a contratar (nem
"serviço iniciado" nem "contratada"). O "começar até" das duas fica a até 60 dias corridos um do outro
(`SUPPLY_TOGETHER_DAYS`). A contratação ganha o selo e a lista das outras.

## Contratação: etapa, responsável e próxima ação

A janela da contratação grava em `supply_contracts` pela rota `/api/suprimentos/contratacao`. Os campos são estes:

- a etapa atual;
- o responsável: texto livre até 80 caracteres, ou a lista;
- a próxima ação, até 300 caracteres;
- a data da próxima ação.

Ao trocar a etapa com o responsável vazio, ele vem preenchido pela planilha (`STEP_RESPONSIBLE`). Uma contratação
com tudo vazio e "não iniciada" é apagada (`isEmptyContract`). Uma contratação que deixa de existir na conta (o insumo
saiu da receita, por exemplo) vira "órfã" (`orphanContracts`). Ela não é apagada sozinha.

| Etapa | Responsável sugerido |
| --- | --- |
| EAP | Engenharia da obra |
| 1ª alçada | Custos |
| Cotação | Suprimentos |
| 2ª alçada | Alçada competente |
| Contrato | Suprimentos e partes |
| Contratada, Entregue | Fornecedor e obra |

## Rotas e acessos

Contrato em `src/modules/suprimentos/api.ts`:

| Rota | Para que serve | Quem |
| --- | --- | --- |
| `GET /api/suprimentos/geral` | Todas as contratações das obras ativas liberadas à pessoa (`SupplyPortfolioResponse`) | Módulo Suprimentos |
| `GET /api/suprimentos/obra?workId=` | O de-para, o aviso e as contratações de uma obra (`SupplyWorkResponse`) | Suprimentos ou Longo prazo, com a obra |
| `GET /api/suprimentos/catalogo` | Só o catálogo e as obras, sem a conta (Configurações e editor de fluxo) | Suprimentos ou Longo prazo |
| `GET /api/suprimentos/historico?workId=&limit=` | Histórico da obra (sem `workId`: o do catálogo) | Com obra: Suprimentos ou Longo prazo. Sem obra: Suprimentos |
| `POST /api/suprimentos/contratacao` | Etapa, responsável e próxima ação | `canEdit` |
| `POST /api/suprimentos/insumos`, `/insumos/obra` | Insumo e lead time por obra | `canEdit` |
| `POST /api/suprimentos/atividades`, `/receita` | Atividade padrão e insumos por atividade | `canEdit` |
| `POST /api/suprimentos/obra/de-para`, `/obra/excecao`, `/obra/nao-se-aplica` | De-para, exceção de insumo e "não se aplica" na obra | `canEditWork` |

- `canEdit` = o módulo Suprimentos, sem o papel consulta.
- `canEditWork` = `canEdit`, ou o módulo Longo prazo sem o papel consulta.
- Admin e quem desenvolve sempre têm acesso.
- Sem a 0078, as leituras respondem `available: false` (200) com `SUPPLY_MIGRATION_MESSAGE`, e as telas somem ou
  dizem "indisponível".
- **Módulo** (`src/application/module-access.ts`): a chave continua `compras`, agora rotulada "Suprimentos". O
  prefixo restrito é `/api/suprimentos`. O módulo `compras` dá `/api/suprimentos` inteiro. O `longo-prazo` dá
  `/api/suprimentos/obra` (com `/obra/de-para`, `/obra/excecao` e `/obra/nao-se-aplica`), `/api/suprimentos/catalogo`
  (coluna "Atividade padrão" do editor de fluxo) e `/api/suprimentos/historico` (com obra; sem obra a própria rota
  ainda pede o módulo Suprimentos). As rotas `/api/compras/*` não existem mais.
- **Acessos ao Obra 360** (`src/domain/access-usage.ts`): `/dashboard/suprimentos` e o antigo `/dashboard/compras`
  contam como a tela "Suprimentos (Dashboard geral)".
## Telas

### Dashboard geral › Suprimentos (`/dashboard/suprimentos`, Tela 1)

A aba Suprimentos ocupa o lugar de Compras na barra do Dashboard geral. O endereço antigo `/dashboard/compras`
redireciona para `/dashboard/suprimentos`. Quem não tem o módulo volta para a aba Obras. De cima para baixo:

- **Cartões.** Quatro cartões filtram pela situação: atrasadas, começar em até 30 dias, próximos 90 dias e sem
  data. A contagem segue os filtros ativos.
- **Filtros.** São eles: obras (com a cor de cada uma), tipo (padrão material e equipamento, D8), janela (12 meses,
  24 meses ou tudo) e "Mostrar serviços já iniciados". O alternador fica entre Cronograma e Lista. Tudo vai na URL
  (`visao=lista`, `obra`, `tipo`, `janela=12|24`, `iniciados=1`, `situacao=atrasadas|30-dias|90-dias|sem-data`), e
  o link copiado reproduz a visão.
- **Cronograma.** Há um grupo por insumo (nome, tipo, "cotar junto" e antecedência) e, dentro dele, uma faixa por
  contratação, com a sigla da obra na cor dela e a frente. Cada faixa mostra:
  - as cinco etapas internas em sequência;
  - o fornecedor, da assinatura à necessidade, riscado quando o prazo é a confirmar;
  - a marca da necessidade em obra;
  - o consumo até o fim do último bloco.

  A linha âmbar é hoje. Cada faixa abre a contratação.
- **Sem data.** Embaixo do cronograma ficam as contratações sem data, com as atividades que faltam na Linha de
  Balanço da obra.
- **Lista.** Há uma linha por contratação, na ordem do domínio, com a etapa registrada, o responsável e a próxima
  ação.
- **Rodapé.** Mostra as obras fora do cronograma por falta de de-para (D7), as obras que não puderam ser lidas e a
  hora da leitura.
- **Janela da contratação.** Mostra o que a conta diz:
  - a necessidade e de onde vem;
  - a antecedência e a fonte;
  - o "cotar junto";
  - as etapas com as datas-limite e o responsável sugerido.

  Nela se registra a etapa, o responsável, a próxima ação e até quando, e embaixo fica o histórico da contratação.
  Sem `canEdit`, tudo fica só para leitura.

### Configurações › Suprimentos (Telas 2 e 3)

- **Insumos e lead times.** A tabela agrupa por tipo, na ordem equipamento, material, mão de obra. Dentro do grupo,
  vai da maior antecedência para a menor. Cada insumo mostra:
  - o perfil do fluxo interno ("Padrão · 43", "Crítico · 64", "Personalizado · N");
  - os dias do fornecedor e se já foram confirmados;
  - a antecedência total e a fonte.

  No formulário, escolher Padrão ou Crítico preenche as cinco etapas. A tela também tem o lead time por obra
  (regra 6). Mudar um número aqui redesenha o cronograma.
- **Insumos por atividade.** Para cada atividade padrão, os insumos que ela leva em todas as obras (regra 7).

### Configurações › Macrofluxo padrão (Tela 4)

- As atividades padrão por etapa da obra, na ordem do macrofluxo. Dá para procurar pela sigla ou pelo nome, incluir,
  editar (o nome é único), desativar e subir ou descer dentro da etapa.
- O **de-para de uma obra**: para cada serviço da Linha de Balanço, a lista "Atividade padrão" tem as atividades,
  "fora do padrão" e "sem ligação". A sugestão vem pré-escolhida, mas só vale depois de gravada.
- A comparação entre as obras do cronograma.

### Linha de Balanço (aba 1.1)

- **Aviso "Faltam atividades do macrofluxo padrão"**, acima dos indicadores (D6). Aparece para obra do cronograma
  com algo a resolver: atividade padrão que falta, serviço sem ligação ou obra sem calendário. Fica fechado por
  padrão, numa linha como "Faltam 26 atividades do macrofluxo padrão nesta Linha de Balanço · 3 compras sem data
  (elevador cremalheira, balancim, …)". Aberto, mostra o que falta por etapa e os insumos que ficam sem data
  por causa disso. Cada atividade tem "Não se aplica nesta obra", que grava a exclusão.
- **Painel do bloco, aba "Suprimentos"** (no lugar de "Pacotes de compra" da central). Mostra:
  - a atividade padrão do serviço, com o de-para editável para quem tem `canEditWork`;
  - os insumos dessa atividade nesta obra, com a contratação de cada um;
  - as exceções da obra (acrescentar ou tirar um insumo).

  As gravações são na hora, fora do OK do painel. A leitura se refaz depois de cada gravação da Linha de Balanço,
  porque as datas saem dos blocos.
- **Editor de fluxo**: o campo "Atividade padrão" em cada serviço do fluxo (regra 4), que grava `standardActivityId`
  no documento do fluxo.
- Sem acesso (403), sem a 0078 ou com falha na leitura, nada disso aparece, e a Linha de Balanço segue igual.

### Aba 0 da obra

O quadro **"Suprimentos da obra"** (`src/modules/dashboard/panels/supply-panel.tsx`, `data-tour="painel-suprimentos"`)
fica no fim do grupo Prazo, depois do Quadro de Restrições. Ele lê `/api/suprimentos/obra?workId=` e traz:

- a contagem por situação;
- as próximas contratações (5 na tela e "Ver todas");
- as atividades do macrofluxo padrão que faltam na Linha de Balanço, com link para ela;
- "Abrir Suprimentos", que leva à aba do Dashboard geral já filtrada.

É um retrato de hoje: não segue o período nem os filtros de empreiteiro e pavimento, e não entra em "Quadros". Aparece
para quem tem o módulo Suprimentos ou o Longo prazo, só quando a obra tem serviço ligado ao macrofluxo padrão. Sem a
0078, sem acesso (403) ou com obra inativa (404), o quadro some. No PDF da aba 0 ele vira a folha "SUPRIMENTOS DA OBRA",
depois da folha da Linha de Balanço e Restrições, com até 10 linhas por lista e folhas "LISTAS COMPLETAS" quando passa.

### PDF do Dashboard geral

A folha "SUPRIMENTOS" (`supply-print.tsx`, com "SUPRIMENTOS (CONTINUAÇÃO)" quando passa de uma folha) substitui a
folha "Compras previstas". Lê `/api/suprimentos/geral` (`useSupplyForPrint`). Só sai para quem tem o módulo
Suprimentos. Os números são os da aba aberta sem filtro: material e equipamento, sem "serviço iniciado". Com obras
escolhidas no PDF, só elas entram. A folha traz:

- os cartões por situação e o "cotar junto";
- as contratações a fazer e em andamento;
- as contratadas;
- as sem data, com as atividades que faltam.

É um retrato de hoje: a conta lê a Linha de Balanço na hora, não o período do PDF.

### Resumo semanal de sábado

A seção "Suprimentos" (`src/domain/weekly-report.ts`) substitui "Compras previstas". Ela traz:

- as próximas contratações a começar, até 10, das atrasadas e das de até 30 dias para as programadas;
- a contagem por situação;
- o "cotar junto";
- "e mais N";
- as sem data por obra.

É a aba Suprimentos aberta sem filtro, de todas as obras ativas, lida com `canEdit: false`. A chave da seção é
`suprimentos`; ela fica depois de "Entradas de nota" e antes de SST, e só aparece quando o cronograma tem pelo menos uma
contratação. Os pontos de atenção ganham o item "Suprimentos: N contratações atrasadas (…); M a começar em até 30 dias
(…)". Sem a 0078, a seção some.

### Claudia

A ferramenta **`consultar_suprimentos`** (só leitura, pede o módulo Suprimentos; parâmetros `obra`, `foco` = cronograma,
contratacao, faltas ou cotar_junto, `insumo`, `situacao`, `tipo` = mat, eqp, mo ou todos, e `dias`) da Claudia geral (`src/application/use-cases/agent-supply-report.ts`)
substitui `listar_compras_previstas`, pela regra 15. Ela lê o mesmo dado da aba Suprimentos (`readSupplyPortfolio` →
`computeSupplyRows`). O retrato do topo usa o mesmo recorte da tela, do PDF e do resumo: material e equipamento, sem
serviço iniciado. Os filtros de insumo, situação e dias valem só para a lista. A ferramenta não grava nada: a etapa,
o responsável e a próxima ação se registram na janela da contratação. As ferramentas de restrição não falam mais de
pacote. A descrição de `listar_restricoes` diz que as contratações de material e
equipamento de todas as obras são do cronograma de suprimentos, e não cards do quadro.

## Quadro de Restrições (1.4): o quadro volta a ser só da obra

Regra 14, entregue nesta etapa:

- **O que saiu do card.** O campo "Pacote de compra" saiu do card, da janela do card e do formulário de criação
  (quadro, médio prazo, Gantt de legalização e Linha de Balanço). Saíram junto:
  - a obrigatoriedade no card MAT ou EQP ligado a serviço;
  - o selo do pacote;
  - o filtro "Pacote" do quadro;
  - a lead time sugerida pelo pacote.
- **Quadro e criação.** O quadro não lê mais os pacotes (`GET /api/pendencias` sem `packages` nem
  `servicePackages`). O parâmetro `?pacote=` de links antigos é ignorado.
- **Etiqueta EQP.** A etiqueta **EQP** continua. Trocar a etiqueta na janela do card volta a gravar na hora.
- **Comandos.** `create_card` e `update_card` não aceitam mais `packageId`. Um valor que ainda chegue (uma aba
  antiga aberta) é ignorado.
- **Claudia.** As ferramentas de restrição (`propor_restricoes`, `listar_restricoes`) perderam o campo `pacote`.
- **Banco.** A coluna `pending_cards.package_id` fica no banco **sem uso**: o código não lê nem grava. A
  atualização do card só manda as colunas que mudaram, então os **2 cards do Bioma** que têm pacote continuam no
  quadro como estão, com o valor guardado e sem nada na tela.
- **Ajuda do quadro.** Diz que o quadro é da obra e que a antecedência das contratações de material e equipamento de
  todas as obras fica na aba Suprimentos do Dashboard geral.

## O que veio da central de compras de 09/12 e o que saiu

Nada do que foi cadastrado se perde.

**Aproveitado**, já no catálogo inicial da 0078:

- Os **8 pacotes de 10/12** viraram insumos com as mesmas antecedências:
  - aço, concreto usinado, madeirite e blocos cerâmicos: 70 dias úteis;
  - grua: 267;
  - elevador cremalheira: 265;
  - elevadores definitivos e esquadrias de alumínio: 280.
- As **6 ligações do Bioma** viraram insumos por atividade:
  - alvenaria → blocos;
  - contenção → aço e concreto;
  - piso de concreto → aço;
  - estrutura → madeirite;
  - esquadrias → esquadrias.
- Também vêm de lá a leitura da Linha de Balanço de todas as obras, a conta em dias úteis no calendário da obra e o
  acesso pelo módulo (`compras`, agora "Suprimentos").

**Saiu**:

- A lista "Compras previstas" e a tela "Ligar serviços". Deram lugar às Telas 1, 2 e 4.
- No card do Quadro de Restrições: o "Pacote de compra", a obrigatoriedade dele e o "Criar card" da aba.
- A seção "Pacotes de compra" do painel do bloco da Linha de Balanço. No lugar dela entra a aba "Suprimentos" do
  painel.
- O cadastro "Pacotes de compra" de Configurações.
- A folha "Compras previstas" do PDF, a seção do resumo semanal e a ferramenta da Claudia. As três foram refeitas
  sobre a conta nova.
- O código da central:
  - `src/domain/purchases.ts`;
  - `purchases-repository.ts` e `purchases-portfolio.ts`;
  - as rotas `/api/compras/{geral,pacotes,servicos}`;
  - `src/modules/dashboard/compras/*`;
  - `src/modules/configuracoes/purchase-packages.tsx`;
  - o painel `service-packages` da Linha de Balanço;
  - `purchases-print.tsx`;
  - os testes da central.

**No banco, sem uso:** as tabelas e colunas da 0071 continuam lá e nada é apagado:

- `purchase_packages`, com os 8 pacotes;
- `lob_service_packages`, com as 6 ligações;
- `lob_services.no_purchase`;
- `pending_cards.package_id`.

O `eqp` no check da etiqueta do card também veio da 0071 e **continua em uso**.

## Script de dados do Bioma e do Tauá

`scripts/suprimentos/dados-bioma-taua.sql` roda **uma vez no `takt-hub`, depois da 0078, numa transação**, e pode
ser rodado de novo. Ele faz três coisas:

1. **De-para.** Grava 55 dos serviços do Bioma (obra `92ee29b7-…`) e os 58 do Tauá (obra `36c2e3e1-…`) em
   `lob_service_standards`, com `updated_by = 'de-para-15-12-2026'`. A normalização é a mesma de `serviceKey`.
   Entra por upsert.
2. **Esquadrias no Tauá.** Grava 107 dias úteis de fornecedor em `supply_item_overrides`, com a fonte "64 internos +
   107 depois da assinatura (a confirmar)", total 171.
3. **Os 6 fluxos do Bioma** viram os fluxos padrão (regra 4): cada serviço ganha `standardActivityId`, e o fluxo
   ganha o nome padrão. Os fluxos são estes:
   - Fachada (revisão 27);
   - Barrilete (25);
   - Cobertura (10);
   - Térreo (86);
   - Pavimento tipo (120);
   - Fundação com subsolo e tirantes (36).

   Cada fluxo só muda se a revisão ainda for a lida em 15/12. Fluxo editado depois fica como está e aparece na
   contagem do fim. A revisão **não sobe**, então a Linha de Balanço do Bioma não pergunta "Atualizar pelo fluxo".

No fim, uma consulta de conferência deve dar 55, 58, 1 e 6: as ligações do Bioma, as do Tauá, o lead time da obra e
os fluxos com o nome padrão.

**Estado: rodado no `takt-hub` em 15/12/2026**, na transação da 0078 (deu 55, 58, 1 e 6). O Bioma estava sendo
preenchido nessa tarde: "Grua" (15h39) entrou no script ligada a `ap-grua`; Drenagem, Esgoto Enterrado e Pluvial
Enterrada (16h) entraram ligados a `ap-infra-externa`, como "Infras externa enterradas"; **SPDA** ficou sem ligação (não
há atividade padrão parecida, nem no Tauá) e **Impermeabilização Blocos** (16h10) entrou depois do script. Esses dois,
e o que vier depois, se ligam no de-para da obra (aviso da Linha de Balanço ou Configurações › Macrofluxo padrão).
A Sonatta não está no script: ela entra lançada pelos fluxos padrão (D6).

## Código

- **Domínio.** `src/domain/supply.ts` é o contrato: tipos, limites, regras numeradas, conta, normalizadores e
  histórico. Também são do domínio `FlowService.standardActivityId` em `src/domain/lob.ts` e a regra 11 de
  `src/domain/lob-flow-sync.ts`.
- **Banco.**
  - `supabase/migrations/0078_supply_schedule.sql`;
  - `src/infrastructure/repositories/supabase/supply-repository.ts`, `supply-portfolio.ts` e
    `supply-history-repository.ts`;
  - a sondagem em `migrations.ts`.
- **Casos de uso.** `src/application/use-cases/supply-commands.ts`: `supplyAccess`, os comandos e a leitura do
  histórico. A ferramenta da Claudia fica em `src/application/use-cases/agent-supply-report.ts`
  (`consultar_suprimentos`).
- **Rotas.** `src/app/api/suprimentos/**`. O cliente fica em `src/modules/suprimentos/api.ts`.
- **Telas.**
  - `src/app/(app)/dashboard/suprimentos/page.tsx` e `src/modules/dashboard/suprimentos/*`: o cronograma, a lista,
    a seção sem data, a janela da contratação e as peças;
  - `src/modules/configuracoes/supply-settings*` e `standard-activities*`;
  - `src/modules/longo-prazo/lob/supply-standards{.tsx,-model.ts}`: o aviso, o painel do bloco e o catálogo do
    editor de fluxo.
- **PDF e resumo.** `src/modules/dashboard/portfolio/supply-print.tsx` e a seção Suprimentos de
  `src/domain/weekly-report.ts`.
- **Acesso.** `src/application/module-access.ts`, `src/domain/access-usage.ts` e a aba em
  `src/modules/dashboard/dashboard-tabs.tsx`.
- **Quadro de Restrições, sem pacote.**
  - `src/domain/pending-board.ts` e `src/application/use-cases/pending-commands.ts`;
  - `src/app/api/pendencias/{route,commands/route}.ts`;
  - `src/infrastructure/repositories/supabase/pending-repository.ts`;
  - `src/modules/pendencias/*`;
  - `src/application/use-cases/agent-restriction-tools.ts` e `src/infrastructure/agent/restrictions.ts`.

## Validações

**Conferência com dados reais (15/12/2026).** A conta foi rodada sobre as Linhas de Balanço do Bioma e do Tauá
lidas do banco em 15/12 (releitura às 16h, já com a linha "Grua" do Bioma), com o catálogo da 0078 e o de-para do script. Nada foi gravado no banco. O resultado:

- **56 contratações** (Bioma + Tauá).
- **6 atrasadas**:
  - no Tauá: grua, elevador cremalheira e escoramento;
  - no Bioma: aço e concreto da infraestrutura, e tirantes.
- **Grua do Bioma urgente:** a linha "Grua" entrou na Linha de Balanço em 15/12, com o bloco em 23/12/2027; com
  267 dias úteis, a contratação precisa começar até 15/12/2026, o próprio dia.
- **3 sem data, no Bioma:** elevador cremalheira, balancim e elevador definitivo. O Bioma não tem essas linhas de
  equipamento (D2).
- **4 com serviço iniciado**, fora da lista até registrar a etapa.
- **Cotar junto em 5 insumos:** aço, concreto usinado, portas de madeira, bancadas e pedras, e louças e metais. No
  aço e no concreto, a contenção do Bioma e a estrutura do Tauá começam com 52 dias de diferença.
- **Aviso da Linha de Balanço:**
  - **Bioma, 27 atividades:** as 24 que só o Tauá tem (a grua já não falta) e 3 ligadas mas sem bloco (revestimento das áreas externas,
    infra externa e calçamento);
  - **Tauá, 13 atividades:** as que só o Bioma tem.
- **Exemplo da grua do Tauá:** necessidade em 12/02/2027, 267 dias úteis e "começar até" 09/01/2026, atrasada
  ([Cálculo](#cálculo)).

**Testes da retirada da central e do quadro sem pacote (15/12/2026):**

- `node --import tsx --test tests/pending-commands.test.ts tests/pending-view.test.ts tests/agent-restriction-tools.test.ts`:
  **64 de 64**. Inclui os testes novos:
  - card MAT ou EQP ligado a serviço nasce sem pacote;
  - `packageId` que ainda chegue é ignorado;
  - trocar MAT por EQP não mexe em pacote;
  - `?pacote=` é ignorado;
  - `propor_restricoes` sem `pacote`, com "| EQP |" na lista e o filtro EQP.
- `node --import tsx --test tests/module-access.test.ts tests/access-usage.test.ts`: **32 de 32**. Cobre:
  - o rótulo "Suprimentos";
  - `/api/suprimentos/*` só para Suprimentos;
  - `/api/suprimentos/obra*` também para Longo prazo;
  - `/api/compras*` sem módulo;
  - `/dashboard/suprimentos` e `/dashboard/compras` como a tela Suprimentos.
- `eslint` nos arquivos do quadro: sem aviso. `tsc --noEmit`: sem erro nos arquivos do quadro. Os erros que restavam
  na hora eram de arquivos de outras frentes desta mesma etapa, ainda em reescrita.

**CI completo no worktree (15/12/2026, depois de todas as frentes):**

- `verify:portal-kit`, `typecheck` e `format:check`: sem erro. `lint`: sem erro (só os avisos que já existiam).
- `npm test`: **2.712 testes**. Os 2 que falharam na primeira rodada foram resolvidos. O de exclusão de obra pedia a
  semente das 5 tabelas novas da 0078, que foi acrescentada e agora passa. O de desempenho da Linha de Balanço passa
  sozinho (2,2 s) e só falhou com a máquina carregada.
- `validate:migrations` no PGlite: OK, com as asserções da 0078 (catálogo de 67 + 25, grua 267, chaves únicas, etapa
  inventada recusada, cascata da obra).
- `build`: OK, com as 12 rotas `/api/suprimentos/*`, `/dashboard/suprimentos` e o redirecionamento
  `/dashboard/compras`.
- e2e com `CI=1`: 12 de 12.
- O script de dados rodou duas vezes no PGlite, com todas as migrações, e deu o mesmo resultado nas duas: 52 + 58
  ligações, 1 lead time da obra e 6 fluxos com o nome padrão.

**No navegador, sem banco (15/12/2026):** `next dev` com Supabase falso e as rotas `/api/suprimentos/*` respondidas
com a conta real sobre as Linhas de Balanço do Bioma e do Tauá:

- a aba Suprimentos em cronograma e em lista;
- a janela da contratação, com etapa, responsável, próxima ação e histórico;
- 400 px sem rolagem lateral;
- o aviso do Bioma: "Faltam 28 atividades do macrofluxo padrão nesta Linha de Balanço · 4 compras sem data (grua,
  elevador cremalheira, elevadores definitivos, …) (antes da linha "Grua"; com ela, 27 e 3) · obra sem calendário cadastrado", aberto por etapa.

**Produção (15/12/2026):** CI e imagem do GitHub verdes em `de4e15f5b9d6`; 0078 e script de dados aplicados numa
transação (ensaio com rollback antes); V1.37.1 publicada pelo `PUBLICAR.md` e conferida no `ver`. Conta refeita com os
dados do banco depois da publicação: 56 contratações, 6 atrasadas, 3 sem data, 4 com serviço iniciado, 5 insumos com
"cotar junto"; o aviso do Bioma lista **26 atividades** (a infra externa já não falta) e SPDA e Impermeabilização Blocos
aparecem sem ligação.

**Não feito:** uso real logado.

## O que falta

1. **Ligar SPDA e Impermeabilização Blocos** do Bioma no de-para da obra (ou marcar fora do padrão).
2. **Calendários do Bioma e da Sonatta** (D5): cadastrar os feriados e o recesso. Até lá, a conta usa segunda a
   sexta, sem feriados.
3. **Lançar a Sonatta pelos fluxos do Bioma** (D6), e conferir se ela nasce com o de-para feito.
4. **Fluxos novos Equipamentos, Prumadas e Acabamentos finais** (D2, D6), nas duas obras. Grua, cremalheira, balancim
   e elevador definitivo do Bioma só ganham data com a linha de equipamentos.
5. **Alinhar com o Suprimentos o fluxo interno.** O PDF soma 55 dias úteis até o fim da negociação, e a planilha soma
   43 até o contrato (D4). Também falta pedir aos fornecedores a confirmação dos dias (todos nascem "a confirmar"),
   inclusive as esquadrias do Tauá (107).
6. **Responder à Giovanna.** Em 15/12 ela pediu etapa, responsável e próxima ação no card do quadro. O modelo
   aprovado pôs esses campos na contratação do cronograma, e o quadro ficou só da obra. Junto, perguntar quem da
   equipe precisa do módulo Suprimentos.
7. **De-para das demais obras** (D7): Atmos, Blentt, Brizz, Essenza e Mozine entram quando alguém fizer o de-para
   delas em Configurações › Macrofluxo padrão. Conferir também os 5 pares "a conferir" do de-para do Bioma com o Tauá.
8. **Conferir logado** (V1.37.1 no ar desde 15/12/2026): a aba, as duas telas de Configurações, o aviso no
   Bioma, o painel do bloco, o PDF e o resumo de sábado.

## Fora desta etapa (próximas etapas, não implementado)

- Lotes de cotação: criar, fechar e contestar um lote a partir do selo "cotar junto".
- Valor em R$ por contratação, pelo orçamento do Sienge.
- Solicitação de compra no Sienge a partir da contratação.
- Alerta por e-mail de contratação atrasada ou a começar.
- Kanban por etapa (D9 b).
- Mão de obra além do cadastro (D8): o cronograma da mão de obra com o detalhamento próprio.
