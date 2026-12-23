# Controle de custos (aba 2.1)

Pedido do usuário em 19/12/2026: um módulo de controle financeiro da obra, logo abaixo de Prazo no menu, começando pelo
Tauá (que roda no Sienge da Dreamis). Em cada pacote de serviço da Linha de Balanço, o orçado, o realizado e a
tendência pelo quanto foi medido, acompanhados toda semana.

O documento separa o que está implementado do que está pendente. Valores em reais de obra não entram aqui: o
repositório é público.

## Regras aprovadas (19/12/2026)

O usuário respondeu às dez perguntas com "tudo como você recomendou". O cabeçalho de
`src/domain/cost-control-types.ts` repete as regras, e o modelo de tela "Controle de custos (2.1) · Tauá" foi montado
com elas.

1. **Menu.** Grupo novo "2 · Custo", logo abaixo de "1 · Prazo", com a tela "2.1 Controle de custos"
   (`/obras/{obraId}/custos`). Controles de obra passou de 2 para 3 (3.1 a 3.6) e SST de 3 para 4 (4.1 e 4.2). A
   tabela com os números antigos e os novos está em [Menu numerado e liberações](menu-e-liberacoes-2026-11-12.md).
2. **Fonte do dinheiro.** Usa as parcelas do contas a pagar da obra no Sienge (bulk-data `/outcome`, por
   empreendimento), cada uma apropriada a itens do orçamento (unidade construtiva + código da EAP + percentual).
   - **Realizado:** título de verdade (nota, fatura, recibo, guia, medição de contrato).
   - **Comprometido:** previsão financeira (`forecastDocument` "S"), de contrato de medição (PCT) ou de pedido de compra
     (PPC).
3. **Data de corte.** O realizado que entra no IDC e na tendência é o emitido até a data da última medição fechada da
   Linha de Balanço. O "realizado até hoje" aparece ao lado.
4. **Tendência por pacote.**

   | Medido do pacote | Tendência |
   | --- | --- |
   | 10% ou mais | realizado ÷ % medido |
   | abaixo de 10% | o maior entre o orçado e o realizado + comprometido |
   | 100% (99,9% ou mais) | realizado + comprometido |

5. **Indiretos.** Item do orçamento repartido entre 10 ou mais pacotes. Ficam num bloco próprio, com tendência pelo
   tempo.
6. **Ciclo semanal.** Toda segunda-feira às 7h (Brasília) o sistema lê o Sienge, grava a foto da semana e manda o
   resumo por e-mail. A tela avisa quando a última medição fechada tem mais de 7 dias.
7. **Acesso.** Liberado por pessoa, como o Estoque (desde 20/12/2026, pelas [classes de usuário](classes-usuario.md)). No Tauá: Gabriel (Takt), Antoni, Gustavo e Alice.
8. **Detalhe.** O clique no pacote abre os itens do orçamento e os documentos do Sienge que somam o realizado e o
   comprometido.
9. **Blocos fora dos pacotes.**
   - **Fora dos pacotes:** item que a ligação deixou sem pacote de propósito.
   - **Sem pacote:** orçamento ou gasto em item que a ligação não alcança (item novo ou renumerado no Sienge).
10. **Valores nominais.** Nesta versão não há correção pelo INCC.

## Decisões tomadas na implementação (19/12/2026)

Onde as regras deixavam espaço:

- **Orçado.** É o orçamento ATUAL do Sienge, lido a cada atualização, e não o valor gravado na ligação. A ligação
  (`lob_cost_items`, a mesma da visão Custos da aba 1.1) só diz para qual pacote vai cada código, e em que proporção.
- **Casamento de um item do Sienge com a ligação.** Tenta nesta ordem:
  1. o código exato;
  2. o ancestral mais longo;
  3. todos os descendentes.

  O valor é repartido pela proporção das linhas da ligação daquele código (em partes iguais se a soma for zero).
  - Linha de ligação que aponta para um pacote apagado vai para "Fora dos pacotes".
  - Linha de ligação sem código fica de fora da conta.
- **Valor líquido da parcela.** O valor é o original menos as baixas de cancelamento (tipo 3) e de substituição
  (tipo 5). Quando a previsão de um contrato vira nota, fatura ou medição, o Sienge dá baixa nela como "substituição".
  Sem descontar, o comprometido contaria duas vezes o que já virou título. No Tauá isso dobrava boa parte do
  comprometido.
  - O abatimento de adiantamento fica como custo. A nota abatida e o adiantamento podem estar os dois apropriados à
    obra, mas o adiantamento muitas vezes não está. Rever com o uso.
- **O que sai da leitura.**
  - título "em inclusão" (ainda não salvo);
  - parcela que zera;
  - parcela sem apropriação no empreendimento da obra;
  - parcela repetida.

  O título "incompleto" entra.
- **Período lido.** Uma chamada de 01/01/2018 até hoje + 31 dias (há títulos emitidos com data adiante). Passando de
  4.370 dias, a leitura se divide sozinha. O primeiro título do Tauá é de agosto de 2025.
- **Avisos do pacote.**
  - **Saldo maior que o que falta:** o comprometido passa do orçado que falta executar (orçado × (1 − medido)) mais 5% do
    orçado.
  - **Contratado acima do orçado:** realizado + comprometido acima do orçado + 5%.
  - **Gasto sem medição:** realizado acima de 2% do orçado sem nada medido. O limite de 2% evita encher a tela por compra
    antecipada miúda.
- **Medido sem realizado.** Um pacote com 10% ou mais medido e nada realizado até o corte usaria realizado ÷ medido,
  que daria zero. Nesse caso a tendência é o maior entre o orçado e o realizado + comprometido (regra
  `medido-sem-realizado`).
- **Indiretos.**
  - **Tendência:** realizado até o corte + (média dos 3 meses fechados antes do mês do corte × meses até o fim do
    cronograma), nunca abaixo do realizado + comprometido.
  - **Sem cronograma ou sem mês para a média:** o maior entre o orçado e o realizado + comprometido.
  - **Aviso de gasto baixo:** a média mensal está abaixo da metade do orçado por mês.
- **Atualizar do Sienge.**
  - **Limite:** no máximo uma vez por hora por obra, porque a cota diária do bulk-data é pequena. O limite é conferido
    no banco antes de chamar o Sienge, e duas atualizações simultâneas da mesma obra viram uma.
  - **Quem pode:** o perfil de consulta não atualiza.
- **Fotos.** Uma por obra e por dia; duas leituras no mesmo dia ficam numa linha só. A leitura inteira (cerca de 1 MB
  no Tauá) fica só nas 8 fotos mais novas. O resumo fica para sempre e desenha o gráfico semana a semana.

## Como funciona (implementado em 19/12/2026, V1.39.1)

- **Leitura:** `src/infrastructure/integrations/sienge/cost-outcome.ts`.
  - `readCostReading(conta, empreendimento, hoje)` lê o orçamento atual pela REST e as parcelas pelo bulk-data.
  - `readOutcome` / `normalizeOutcome` são puras e testadas.
  - A chamada ao bulk-data é `siengeBulkRequest`, em `client.ts`. Ela repete uma vez só em falha de rede, nunca em 429,
    5xx ou tempo esgotado.
  - O consumo é registrado com a origem `custos`.
- **Contas:** `src/domain/cost-control.ts`.
  - `costControlReport({ lob, reading, today })` monta o relatório na hora, com a Linha de Balanço atual e a última
    leitura.
  - `snapshotSummary` monta o resumo da foto.
  - Os rótulos são `COST_TREND_RULE_LABEL`, `COST_ALERT_LABEL` e `COST_ALERT_HINT`.
- **Banco:** migração `0081_cost_control.sql`, tabela `cost_snapshots`. O repositório é
  `src/infrastructure/repositories/supabase/cost-control-repository.ts`, com `loadCostControl`, `refreshCostControl`,
  `saveCostSnapshot` e `listSnapshotSummaries`.
- **Rotas:** `GET /api/custos?workId=` e `POST /api/custos/atualizar`, liberadas pelo módulo `custos`.
  - A atualização recusa com 429 (e a hora liberada) antes de uma hora.
  - A obra sem Sienge ligado responde 400.
- **Leitura semanal:** `src/infrastructure/cost-control-scheduler.ts`, registrado em `src/instrumentation.ts`.
  - **Quando:** segunda-feira a partir das 7h de Brasília, uma vez por obra.
  - **Quais obras:** as que têm Sienge ligado e já têm pelo menos uma foto. A primeira foto sai do "Atualizar do Sienge".
  - **E-mail:** um por obra, montado por `src/domain/cost-control-email.ts`, pela fila `outbound_emails`. Vai para os
    administradores e para quem tem o módulo `custos`, nos dois casos só se tiver a obra.
- **Tela:** `src/modules/custos/`. Tem:
  - o cabeçalho com "Atualizar do Sienge" e "Gerar PDF" (A4 deitado, pela impressão do navegador, como o PDF das
    Medições);
  - os avisos: medição velha, nomeando a medição aberta; ligação desatualizada; gasto baixo dos indiretos;
  - os seis cartões e a tabela por pacote, com o detalhe na própria linha;
  - os indiretos com o gráfico mensal, "Fora dos pacotes", "Sem pacote" e "Semana a semana" (gráfico a partir da
    segunda foto);
  - as 17 regras na ajuda do cabeçalho.

  O tour está em `src/modules/tour/pages/custos.ts`.
- **Menu e acesso:** `work-nav.tsx`, `module-access.ts` (seção restrita `custos`, prefixo `/api/custos`),
  `access-usage.ts`, `claudia-topics.ts` e o índice do manual da Claudia.

## Permissões no Sienge da Dreamis

O usuário autorizou em 19/12/2026. No usuário de API do Tauá foram marcadas só rotas de leitura (GET):

- Insumos da obra (bulk);
- Contratos do suprimentos e seus itens e aditivos;
- Medições de contrato;
- Parcelas do contas a pagar (bulk `/outcome` e `/outcome/by-bills`);
- Títulos do contas a pagar.

Ficaram de fora todas as rotas de gravação, os anexos, a assinatura digital e os dados de pagamento.

## Validações (19/12/2026)

- **Testes do domínio:** `tests/cost-control.test.ts`, 17 testes. Cobrem:
  - o casamento exato, por ancestral e por descendentes;
  - os indiretos com 9 e com 10 pacotes;
  - a repartição e a data de corte;
  - os limites de 10% e de 99,9%;
  - os avisos, incluindo a margem de 2% (1,9% não avisa, 2,1% avisa);
  - a média e a tendência dos indiretos;
  - "sem pacote" e "fora dos pacotes", os totais e a medição velha (7 dias não avisa, 8 avisa).
- **Outros testes:** `tests/cost-outcome.test.ts` (leitura e baixas, com parcelas reais anonimizadas),
  `tests/cost-control-email.test.ts`, `tests/cost-control-ui.test.ts`, o `tests/delete-work.test.ts` com a tabela nova,
  o `tests/module-access.test.ts` e o tour.
- **Rodada com os dados reais do Tauá,** fora do banco: orçamento lido pela REST e duas chamadas ao bulk-data.
  - Com a ligação de 06/12, parte grande do orçamento atual cai em "Sem pacote" e alguns códigos casam com o serviço
    errado. Exemplo: um código que era da contenção hoje é das esquadrias.
  - Com a ligação nova (gravada em 19/12/2026, com o DARF nos indiretos), nada fica sem pacote.
- **QA da tela no navegador** com o relatório real do Tauá (57 pacotes), com as rotas simuladas, a 1440, 1280 e
  390 px, e o PDF gerado (4 páginas). A tela não foi conferida logado.

## Achado: orçamento do Tauá renumerado depois de 06/12

A Dreamis reestruturou o orçamento depois de 06/12: renumerou códigos e separou itens em "- MATERIAL" e
"- MÃO DE OBRA".

- Dos 213 códigos da ligação gravada em 06/12, 78 não existem mais e 71 hoje são outro serviço.
- Uma ligação nova foi montada pelo método de 06/12. O usuário aprovou e ela foi **gravada em 19/12/2026**:
  - diretos item a item;
  - indiretos por grupo, repartidos pelos 58 pacotes pela duração;
  - mantidas as escolhas que a equipe fez na tela;
  - 20 itens marcados para conferir (19 depois da decisão do polimento);
  - o DARF (orçado zero no Sienge) entrou com valor zero nos 58 pacotes, para os lançamentos dele caírem nos
    indiretos;
  - o polimento do piso do estacionamento foi para "EST - Piso de concreto".
- Resultado: 3.238 linhas trocadas por 3.466, numa transação só, com a soma igual à das folhas do orçamento atual.
- A cópia de antes ficou em `~/Applications/Obra360-backups/custos-TAU-antes-depara-2026-12-19.json` (fora do
  repositório).
- Com a ligação nova, o IDP do Tauá pelo custo mudou, porque os pesos dos pacotes mudaram.

## Achado: empreendimento 6 "(TAUÁ) - ADM" (19/12/2026)

O usuário aprovou somar o empreendimento 6 aos indiretos, na hipótese de que a folha e a administração da obra
estivessem lá, porque os indiretos gastam por mês bem menos que o orçado. A conferência mostrou outra coisa:

- A planilha de orçamento do empreendimento 6 existe (UC1) e está vazia: não há orçado.
- As parcelas do empreendimento 6 (uma chamada ao bulk `/outcome`, `buildingId=6`) não têm rateio por orçamento
  (`buildingsCosts` vazio). A apropriação é só por centro de custo e categoria financeira.
- O conteúdo é o custo de incorporação da SPE, desde 2023: taxa de incorporação, transferências entre contas,
  permuta, corretagem e comissões, potencial construtivo e outorga, marketing, decorado, projetos, impostos e
  cartório. As categorias de obra (insumos, mão de obra, empreitada) são uma parte pequena, e a folha da equipe
  quase não aparece.
- Por isso **não foi somado**. Somar levaria custo de incorporação, sem orçado, para dentro dos indiretos da obra.
- Os indiretos seguem abaixo do orçado por mês. A explicação provável é que a equipe própria seja paga fora do
  Sienge da Dreamis, mas isso não foi conferido.
- **Decisão do usuário (20/12/2026): fica fora.** O controle de custos olha só a obra (empreendimento 1). Não haverá
  bloco "Incorporação". O código já lê só o empreendimento da obra (`readCostReading` com o `buildingId` ligado à
  obra), e nada mudou nele.

## Visão "Por linha do orçamento" (V1.40.1, 19/12/2026)

Pedido do usuário depois da V1.39.1: ver o controle por linha do orçamento, com a EAP do Sienge, o realizado e o
comprometido, mantendo a visão por pacote e com um botão para separar uma da outra. O modelo (prancha "2.1 · Por
linha do orçamento", com os números da leitura de 19/12) foi aprovado com "Aplique". Ao aplicar, o usuário pediu mais
quatro colunas: tendência por linha, % físico executado, % financeiro realizado e a diferença entre eles.

**Como funciona:**

- **Botão:** "Por pacote | Por linha do orçamento" acima da tabela (`cost-control-overview.tsx`).
  - A escolha fica no navegador (`localStorage`, chave `obra360.custos.visao`), e a tela abre na última visão usada.
  - O botão troca só a tabela: cartões, avisos e "Semana a semana" ficam.
  - Na visão por orçamento saem os indiretos, "Fora dos pacotes" e "Sem pacote", porque a árvore já mostra todas as
    linhas.
- **Árvore:** `src/domain/cost-budget-tree.ts` (`costBudgetTree`), montada dentro de `costControlReport` e entregue em
  `report.budgetTree`.
  - Os níveis são unidade construtiva › grupos da EAP › item, na ordem do código.
  - Item com orçado zero e com lançamento (o DARF) aparece no lugar dele.
  - Lançamento numa unidade construtiva que não está no orçamento vai para "Sem linha no orçamento", no fim.
- **Colunas, regra por regra:**
  - **Realizado:** até hoje.
  - **Saldo:** orçado − realizado − comprometido.
  - **"Acima do orçado":** realizado + comprometido passa do orçado com a folga de 5% dos avisos dos pacotes.
  - **Pacote** (só no item): o pacote da Linha de Balanço pela ligação. "Indireto (N pacotes)" quando o item é repartido
    em 10 ou mais pacotes; "Fora dos pacotes" quando a linha da ligação não tem pacote; "Sem pacote" quando a ligação
    não alcança o item.
  - **% físico:**
    - item ligado a pacotes: o medido de cada pacote na data de corte, pesado pela fração que cada um recebe do item;
    - item indireto: o avanço físico da obra (agregado ÷ orçado dos pacotes diretos);
    - item fora dos pacotes ou sem pacote: vazio;
    - grupos: a média dos itens que têm % físico, pesada pelo orçado.
  - **% financeiro:** realizado até o corte ÷ orçado. É o mesmo par de datas do IDC. Sem medição fechada, entra o
    realizado até hoje.
  - **Diferença:** % financeiro − % físico, em pontos percentuais. Passou de 5 pontos à frente, vermelho; passou de 5
    pontos atrás, verde (constante `COST_RULES.gapTolerance`).
  - **Tendência:** a regra dos pacotes (`costTrend`, agora no mesmo arquivo da árvore e usada pelos dois) com o % físico
    da linha. Nos grupos, é a soma das linhas.
  - **Desvio:** tendência − orçado.
- **A soma das tendências das linhas não bate com o cartão, e isso é esperado.**
  - No cartão, cada pacote é uma conta só e os indiretos vão pelo tempo.
  - Na árvore, cada linha tem a sua conta, e a linha ainda sem lançamento fica com o orçado.
  - No Tauá, com a leitura de 19/12, a árvore soma cerca de 13% a mais que o cartão.
  - A tela escreve essa diferença embaixo da tabela, e a ajuda e o PDF explicam.
- **Tela:** `src/modules/custos/budget-table.tsx`, com textos e filtros em `budget-format.ts`.
  - Abre fechada nas unidades.
  - "Abrir até" abre tudo num nível; o clique no grupo abre ou fecha; o clique no item mostra o pacote, a conta do
    % físico, a da tendência e os documentos do Sienge.
  - A busca (código ou descrição, sem acento) e os filtros "Só com lançamento" e "Só acima do orçado" abrem o que
    acharam.
  - A ajuda ganhou a lista "Visão por linha do orçamento", e o tour ganhou três passos.
- **PDF:** imprime a visão aberta (`cost-print.tsx`, prop `view`). Na visão por orçamento, sai cada unidade, o primeiro
  nível dela e os itens acima do orçado com o caminho de grupos (`budgetPrintRows`).
- **Nomes dos grupos:**
  - A leitura do Sienge passa a guardar `sheets` e `groups` (`CostReading`), tirados do mesmo orçamento REST, sem
    chamada a mais. `normalizeSheetItems` devolve os agrupadores, e `SiengeBudget.groups` os junta.
  - A rota `/api/sienge/budget` da visão Custos tira esse campo, e a resposta dela não mudou.
  - Leituras de antes mostram os grupos só pelo código e um aviso na tela.
- **Foto semanal:** `CostSnapshotSummary.overBudgetItems`, o número de itens acima do orçado. Fotos antigas não têm
  o campo.
- **Resposta da rota:** no Tauá, `GET /api/custos` passou de cerca de 270 KB para 900 KB sem compressão, cerca de
  100 KB com gzip. O Next comprime por padrão.

**Validações:**

- Testes em `tests/cost-budget-tree.test.ts`: árvore, colunas, grupos, indireto, leitura antiga, sem medição, filtros,
  textos, linhas do PDF e agrupadores do Sienge.
- Com os dados reais do Tauá, lidos do banco sem gravar: os totais da árvore batem com os cartões em orçado, realizado
  e comprometido. Há 668 itens, 38 deles acima do orçado.
- Conferido no navegador, com as rotas simuladas e a leitura real, nas duas visões, em 1440 px e 390 px: busca, item
  aberto, filtro, a visão guardada depois de recarregar, a ajuda e o PDF. Sem erro no console.

## Coluna "Saldo do comprometido" (V2.1.1, 20/12/2026)

O usuário pediu que esta publicação marque o Controle de custos como evolução do sistema: ela sobe para **V2.1.1**
(de V1.41.1), e não V1.41.2. **Publicada em 20/12/2026 no commit `eeb9d6b94840`** (CI e imagem verdes, rotas sem
login respondendo 401 depois da troca; sem migração).

Pedido do usuário: "crie uma linha que se chama saldo do comprometido. Ela deve ser a dif entre comprometido e
realizado quando >0; se igual ou menor, ela deve aparecer com um traço".

Antes, foi explicado a ele que o "Comprometido" da 2.1 já é o saldo das previsões: a parte que virou nota, fatura ou
medição sai do comprometido e entra no realizado. Ele escolheu a conta pedida mesmo assim, sem a coluna "Contratado"
que tinha sido sugerida.

**Regra:**

- Saldo do comprometido = comprometido − realizado até hoje, quando o resultado passa de zero. Com zero ou menos,
  aparece "—".
- Vale o realizado até hoje, e não o realizado até o corte, porque o comprometido é o de hoje.
- Cada linha faz a conta com os próprios números: pacote, item, grupo da EAP, bloco e total. O total **não** é a soma
  das linhas, porque as linhas com "—" não abatem as outras.
- A conta fica numa função só, `committedBalance` em `src/domain/cost-budget-tree.ts`. Os textos são `balanceThousands`
  (R$ mil nas tabelas) e `balanceMoneyShort` (cartões), em `src/modules/custos/cost-format.ts`.

**Onde aparece:**

- **Tela 2.1:**
  - coluna logo depois de "Comprometido" na visão por pacote (linhas e "Diretos") e na visão por linha do orçamento
    (itens, grupos e total), antes do "Saldo";
  - coluna "Saldo compr." nos itens do detalhe do pacote e nos blocos "Fora dos pacotes" e "Sem pacote";
  - o número no bloco dos indiretos;
  - a dica do cartão "Comprometido" passou a ser "saldo do comprometido: R$ …".
  - A ajuda ganhou a regra e avisa que ela não é o "Saldo" da visão por orçamento (orçado − realizado − comprometido).
    O tour cita a coluna.
- **PDF da 2.1:** as mesmas colunas, cabendo no A4 deitado.
- **Dashboard da obra (aba 0) e o PDF dele:** cartão "Saldo do comprometido" ao lado do "Comprometido". A dica do
  "Comprometido" passou a "contratos e pedidos a faturar", para não repetir "saldo".
- **Dashboard geral e o PDF dele:** coluna na tabela de custos, com o total feito pela própria soma.
- **Resumo semanal de sábado:** o saldo embaixo do comprometido.
- **E-mail de segunda da 2.1:** linha "Saldo do comprometido" nos totais.
- **Claudia:**
  - `consultar_custos` dá o saldo no total, em cada pacote, nos itens, nos blocos e em cada linha do orçamento;
  - `panorama_obras` dá o saldo por obra e na soma;
  - o manual (`custos.ts`) define a regra.
- Nas fotos antigas o saldo também aparece, porque a conta é feita na hora: nada novo é gravado e não há migração. No
  painel e no resumo de uma foto, o realizado é o da leitura.

**Larguras:** as duas tabelas ganharam uma coluna e mantiveram a largura mínima de 1.100 px. A 1.440 px, com o menu
aberto, cabem sem rolar. Com 1.200 px, a coluna Avisos ficava cortada.

**Validação (20/12/2026):**

- Testes novos ou ampliados:
  - `tests/cost-committed-balance.test.ts`: a regra, o traço, o meio centavo e o ponto flutuante;
  - `tests/cost-budget-tree.test.ts`: item, grupo e total da árvore;
  - `tests/cost-control-ui.test.ts`: o cartão, e o total "—" com linha de 300;
  - `tests/cost-control-dashboards.test.ts`: painel, Dashboard geral, soma das obras, Claudia, resumo semanal e manual;
  - `tests/cost-control-email.test.ts`: e-mail.
- CI completa no ramo `saldo-comprometido`: `verify:portal-kit`, `typecheck`, `lint` (0 erros), `format:check`,
  `npm test` (3.036 de 3.036), `validate:migrations`, `build` e `CI=1 npm run test:e2e` (12 de 12).
- No navegador, com a leitura real do Tauá (última foto, lida do banco sem gravar) e as rotas simuladas, a 1.440 e
  390 px, nas duas visões:
  - um pacote com comprometido maior que o realizado mostra a diferença;
  - um pacote com realizado maior que o comprometido mostra "—";
  - os grupos da EAP fazem a conta com os próprios totais;
  - o cartão mostra o saldo do total;
  - PDF das duas visões gerado; sem erro no console.
- **Não conferido:** tela logada, os dashboards no navegador (só por teste) e o e-mail real de segunda.

## Obras da ATR no Controle de custos (20/12/2026)

O usuário perguntou se a 2.1 já funciona nas obras do Sienge da ATR. O código não depende da conta: a mesma leitura
serve à ATR e à Dreamis. Hoje só o Tauá tem foto de custos, e duas coisas foram conferidas, sem gravar nada.

- **O Sienge da ATR recusa a leitura.** O usuário de API `atrincorporadora-bruno` não tem a consulta em massa
  "Parcelas do Contas a Pagar" (bulk-data `/outcome`) liberada. A leitura de teste do Brizz voltou "O usuário de API do
  Sienge não tem esta consulta em massa (bulk-data) liberada". Na ATR, quem libera é o TI do Sienge. O pedido, só de
  leitura, foi enviado ao TI do Sienge em 20/12/2026, com o OK do usuário.
- **O de-para alcança o orçamento atual.** O orçamento atual de cada obra foi lido pela REST e cruzado com a ligação
  da Linha de Balanço:

  | Obra | Nos pacotes | Indiretos | Fora dos pacotes | Sem pacote |
  | --- | --- | --- | --- | --- |
  | Atmos | 95,0% | 1,3% | 3,7% | 0,0% |
  | Blentt | 83,0% | 12,0% | 5,0% | 0,0% |
  | Brizz | 89,8% | 9,4% | 0,8% | 0,0% |
  | Essenza | 92,0% | 0,0% | 8,0% | 0,0% |
  | Mozine | 76,8% | 15,6% | 7,6% | 0,0% |
  | Bioma | 0,0% | 0,0% | 100,0% | 0,0% |

  Ao contrário do Tauá em 19/12, nenhuma das cinco tem orçamento renumerado que caia em "Sem pacote". O Bioma ainda não
  tem nenhum item ligado a pacote da Linha de Balanço. A Nova Sede não tem Linha de Balanço, e o SEPAT não tem
  empreendimento ligado.
- **Depois da liberação:**
  - fazer a primeira leitura de cada uma das cinco obras pelo "Atualizar do Sienge" (ou pela mesma função, da máquina
    local). A leitura de segunda-feira só pega obra que já tem foto;
  - liberar o módulo `custos` a quem for usar em cada obra. Hoje só os administradores veem.

## Pendências

- [x] Aprovação do modelo da tela (19/12/2026).
- [x] Ligação nova do Tauá aprovada e gravada (19/12/2026), com o DARF e o polimento.
- [x] Empreendimento 6 do Sienge da Dreamis, "(TAUÁ) - ADM": conferido em 19/12/2026 e **não somado**; em 20/12/2026
      o usuário decidiu que fica fora de vez, sem bloco "Incorporação" (ver "Achado: empreendimento 6" acima).
- [x] Migração 0081 aplicada no `takt-hub` em 19/12/2026 (tabela, RLS e grant conferidos no catálogo).
- [x] Módulo `custos` liberado a Antoni, Gustavo e Alice (Takt, só o Tauá) em 19/12/2026.
- [x] Módulo `custos` liberado aos engenheiros das obras em 20/12/2026, a pedido do usuário ("libere o módulo de custos
      para os engenheiros das obras"): 26 perfis, gravados numa transação direto no `takt-hub`.
      - **Critério,** o mesmo do Estoque em 30/11: planejador ou gestor com e-mail da ATR e obra ativa, que tem o Diário
        de Obra liberado ou é da engenharia.
      - **Ficaram de fora:** almoxarifes, Suprimentos, a coordenação de suprimentos, a assistência técnica e o perfil de
        obra sem engenharia. Os três da Takt já tinham.
      - **Total:** 29 perfis com o módulo.
      - **Efeito:** quem tem o Tauá passa a receber o e-mail de segunda às 7h. Nas obras da ATR, a 2.1 abre sem leitura
        até o Sienge liberar a consulta em massa.
- [ ] Liberar ao Gabriel da Takt, que ainda não tem perfil: ele precisa entrar uma vez pelo Portal.
- [x] Primeira leitura do Tauá em 19/12/2026, 16h46 de Brasília (foto 1, "manual", em nome do Bruno), pela mesma
      função do "Atualizar do Sienge", rodada da máquina local contra o banco de produção. Os totais bateram com o
      modelo corrigido. Com ela, a obra entra na leitura de segunda-feira.
- [x] Publicado como **V1.39.1** em 19/12/2026, commit `f73d029f95d5` (CI e imagem verdes, rotas novas respondem 401
      sem login).
- [ ] Conferir logado: tela, PDF, a leitura de segunda-feira e o e-mail.
- [x] Visão por linha do orçamento publicada como **V1.40.1** em 19/12/2026, commit `02e25eb178c2` (CI e imagem verdes,
      rotas respondem 401 sem login).
- [x] Nova leitura do Tauá depois da publicação (19/12/2026, 23h58 de Brasília, pela mesma função do "Atualizar do
      Sienge", da máquina local), que substituiu a foto do dia. A leitura tem os nomes das 7 unidades construtivas e dos
      grupos da EAP, e os totais não mudaram. São 668 itens, 38 acima do orçado.
- [ ] Visão por linha do orçamento: conferir logado (tela, PDF, Claudia com "linha").
- [x] Coluna "Saldo do comprometido" publicada como **V2.1.1** em 20/12/2026, commit `eeb9d6b94840`.
- [ ] Saldo do comprometido: conferir logado (tela, PDF, dashboards e o e-mail de segunda).
- [ ] Obras da ATR: liberação da consulta em massa "Parcelas do Contas a Pagar" para `atrincorporadora-bruno` (pedido
      enviado ao TI do Sienge em 20/12/2026), primeira leitura das cinco obras e acesso ao módulo `custos`.
- [ ] Leva de otimização de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`, sem mudança de tela nem de número;
      notas [P6](otimizacao/P6.md) e [P9](otimizacao/P9.md)): `loadCostControl` e a leitura do Sienge passaram a usar
      `loadLobForCostControl` (serviços, blocos, medições, valores lançados, itens de custo e calendário; seis leituras no
      lugar de onze, sem nenhuma linha de base, que o `costControlReport` não consulta), e a aba 2.1 abre pela base do
      planejamento (`usePlanningBase()`), sem esperar a carga completa. Validado por testes de unidade (`cost-control*`) e
      pela comparação antes × depois do P6 com serviços simulados; falta conferir a tela 2.1 logada, com os mesmos números
      de antes.
- [ ] Depois do uso: rever o abatimento de adiantamento e a margem de 2% do "gasto sem medição"; ligar as demais obras
      (conta ATR) quando a ligação de cada uma estiver conferida; INCC.
