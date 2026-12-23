# Agente de IA

Este documento registra a continuidade entre os modelos de IA que trabalham no repositório, no que toca ao agente de IA dentro do sistema. A cada alteração, atualizar aqui: comportamento entregue, decisões, arquivos, migração, validação e pendências. Não descrever intenção como funcionalidade pronta. O resumo fica no `README.md`, seção "Agente de IA".

Desde 08/11/2026 os admins têm também a **Claudia geral**: uma janela flutuante em toda tela, com assuntos guardados no navegador, que lê todas as obras e todos os módulos (seção "Claudia geral" abaixo).

Os trechos marcados **(conferir no código)** descrevem arquivos que ainda estavam sendo escritos por outra sessão quando este documento foi redigido (27/10/2026) — o painel `agent-panel.tsx` e os três arquivos de teste — e foram documentados pelo contrato combinado, não pela leitura do código. Quem passar por eles deve conferir e tirar a marca. O restante foi descrito a partir do código.

## Para que serve

O agente lê os três níveis do planejamento de uma obra — longo prazo (plano macro, Linha de Balanço e vagões), médio prazo (plano do mês) e curto prazo (planilha semanal) — e aponta o que não bate entre eles. Os três níveis são planilhas independentes que não conversam (ver `docs/planejamento-tres-niveis.md`); o que só um sistema faz é levar informação de um nível ao outro, e o agente é mais um jeito de fazer isso.

Ele tem quatro partes:

- um **radar determinístico**: regras fixas sobre os dados da obra, que funcionam sem chave da API e sem custo;
- uma **leitura** da obra, escrita pelo modelo da Anthropic sobre o dossiê que o radar produz;
- uma **conversa**: perguntas sobre a obra e pedidos de edição da planilha da semana, que viram propostas aplicadas pela própria tela;
- uma **ajuda do sistema** (29/10/2026): um manual do Obra 360 em seções, que o modelo consulta quando a dúvida é sobre como usar o sistema, e não sobre os dados da obra (ver "Manual do sistema e dúvidas de uso").

Três limites valem em tudo: o modelo **nunca grava**; o agente lê só os níveis que a pessoa pode abrir; e o custo é contado por chamada, com teto mensal.

## O que o usuário pediu (27/10/2026)

- Iniciar "a implantação de agentes de IA ao sistema".
- Um agente com **nome engraçado ligado ao planejamento**, com propostas para ele escolher. "Vagner" (vagão + nome de gente) foi o nome de trabalho; ele não gostou e, ainda em 27/10/2026, escolheu **Claudia, "sua assistente de planejamento"**. O nome, a tagline e a persona (no feminino) estão em `src/modules/agente/agent-identity.ts`.
- O agente deve **correlacionar curto, médio e longo prazo** e trazer insights.
- Deve ser uma **janela de chat** em que a pessoa pede edições do planejamento. Exemplos dele: "as tarefas X, Y e Z do planejamento de médio prazo não estão na semana atual"; "as tarefas da semana passada não feitas não estão na semana atual".
- Ele tem **US$ 100/mês de crédito** na Anthropic, e o uso do agente **não pode passar de US$ 20/mês com seis obras** ao mesmo tempo.
- Gravou no `.env.local` a chave como `API_ANTHROPIC` e o modelo como `MODEL=SONNET5.5`.
- Pediu uma **tela de administração** em que os admins veem quanto cada usuário consumiu de API, cortam o acesso e definem limites mensais.

## O que o usuário pediu (29/10/2026)

- "O nome da nossa agente é Claudia. Quero que ela entenda perfeitamente como funciona o sistema e ajude o usuário no caso de dúvidas." Até então ela só conhecia os **dados** da obra (o dossiê); não sabia o que cada tela, botão ou regra do Obra 360 faz. A resposta foi o manual do sistema descrito abaixo.

## O que o usuário pediu (08/11/2026)

- "Para admins a Claudia deve estar disponível em todas as telas como um popup separado que guarde o assunto. Quero poder perguntar sobre as obras e dados em diferentes módulos." Até então a Claudia era uma gaveta presa à obra aberta: fora de `/obras/<id>` não aparecia, a conversa zerava ao trocar de obra ou recarregar, e ela só lia o longo, o médio e o curto prazo de uma obra.
- Antes do código foi publicado um **modelo de UX** (página com a janela sobre a Terminalidade de uma obra, a lista de assuntos, a pílula minimizada e o celular, dados de exemplo) com **12 regras numeradas**. O usuário respondeu "aprovado, pode seguir" sem mudar nenhuma. As regras estão resumidas na seção "Claudia geral" abaixo, com o número de cada uma.

## O que foi entregue

| Camada | Arquivo |
| --- | --- |
| Dossiê e radar (puro) | `src/domain/agent-briefing.ts`, testes em `tests/agent-briefing.test.ts` (conferir no código) |
| Custo, teto e configuração (puro) | `src/domain/agent-cost.ts`, testes em `tests/agent-cost.test.ts` (conferir no código) |
| Ferramentas do chat (puro) | `src/application/use-cases/agent-tools.ts`, testes em `tests/agent-tools.test.ts` (conferir no código) |
| Identidade | `src/modules/agente/agent-identity.ts` |
| Livro-razão e leitura guardada | `src/infrastructure/agent/ledger.ts` |
| Chamada ao modelo | `src/infrastructure/agent/chat.ts` |
| API do agente | `src/app/api/agente/route.ts` (GET e POST) |
| API do admin | `src/app/api/admin/agente/route.ts` (GET) e `src/app/api/admin/agente/[userId]/route.ts` (PUT) |
| Painel na obra | `src/modules/agente/agent-panel.tsx` (`AgentButton` e o painel) (conferir no código) |
| Tela do admin | `src/app/(app)/configuracoes/agente/page.tsx` e `src/modules/agente/agent-admin.tsx` |
| Tour | passo global `AGENT_STEP` em `src/modules/tour/tours.ts`; `src/modules/tour/pages/agente-admin.ts` |
| Migração | `supabase/migrations/0035_agent.sql`, registrada em `src/infrastructure/repositories/supabase/migrations.ts` como `0035_agent` |
| Ambiente | `.env.example` (bloco "Agente de IA") |
| Manual do sistema (29/10/2026) | `src/modules/agente/manual/`: `types.ts` (o tipo `ManualSection`), `index.ts` (união, índice, busca e renderização), um arquivo por módulo: `geral.ts`, `acesso-configuracoes.ts`, `longo-prazo.ts`, `vagoes.ts`, `medio-prazo.ts`, `curto-prazo.ts`, `terminalidade.ts`, `apoio-bim.ts`, `agente.ts`; testes em `tests/agent-manual.test.ts` |
| Ferramenta `consultar_manual` | `src/application/use-cases/agent-tools.ts` (`consultManual`) |
| Tela da pessoa na pergunta | `screenOf` em `agent-panel.tsx`, campo `screen` do POST em `route.ts`, `screenBlock` em `chat.ts` |
| Teste de fumaça | `scripts/agent-smoke.ts` (`--apenas`, `--duvida`, `--tela`) |
| Claudia geral: janela, assuntos (08/11/2026) | `src/modules/agente/claudia-window.tsx` (`ClaudiaProvider`, `ClaudiaButton`, `ClaudiaWindow`), `src/modules/agente/claudia-topics.ts` (assuntos, puro), testes em `tests/claudia-topics.test.ts`; peças reaproveitadas exportadas de `agent-panel.tsx` |
| Claudia geral: rota | `src/app/api/agente/geral/route.ts` (GET estado, POST pergunta; só admin) |
| Claudia geral: ferramentas | `src/application/use-cases/agent-global-tools.ts` (despachante, `resolveWork`, panorama, vagões, Linha de Balanço, configurações, embrulho das ferramentas por obra), `src/application/use-cases/agent-module-reports.ts` (terminalidade e segurança); testes em `tests/agent-global-tools.test.ts` e `tests/agent-module-reports.test.ts` |
| Claudia geral: dados e modelo | `src/infrastructure/agent/global-data.ts` (carregador sob demanda), `answerGlobalQuestion`/`globalSystemText`/`globalContextBlock` em `chat.ts`; testes em `tests/agent-global-chat.test.ts` |
| Panorama no servidor | `src/modules/dashboard/portfolio/compose.ts` (`composePortfolio`), `portfolio-text.ts` (`portfolioText`), `sources.ts` (ajudantes movidos do hook); leitores em `src/infrastructure/repositories/supabase/portfolio-sources.ts` (`readPortfolioSources`); testes em `tests/portfolio-compose.test.ts` |
| Uso sem obra | `GENERAL_USAGE_KEY` e `recordUsage` com `fallbackWorkId` em `ledger.ts`; `globalUsageWorkOf` e `ESTIMATED_GLOBAL_QUESTION_USD` em `agent-cost.ts`; linha "Geral (várias obras)" em `agent-admin.tsx` e `api/admin/agente/route.ts`; migração `0041_agent_global.sql` |

### Dossiê determinístico e radar

`buildBriefing` (`src/domain/agent-briefing.ts`) recebe o `PlanningData` da obra, o documento do plano de longo prazo, a data de hoje, a semana 1 da obra (configurações; sem ela, a primeira semana com linha) e a lista de **níveis que a pessoa pode ler**. Devolve o `AgentBriefing`: os resumos por nível, os achados, o texto que vai para o modelo e o `hash` desse texto.

**Resumos por nível** (`LongTermSummary`, `MediumTermSummary`, `ShortTermSummary`):

- **Longo prazo:** avanço físico medido contra o previsto para hoje (o previsto assume avanço linear de cada serviço, a mesma aproximação da curva S), data da última medição, serviços atrasados (previsto menos medido, em pontos), serviços adiantados, deslocamento do término contra a linha de base, vagões vencidos sem terminalidade e restrições vencidas.
- **Médio prazo:** o plano do mês vivo (sem `baselineOf` e sem `frozenAt`, o de mês mais recente), tarefas folha, comparação com a última linha de base congelada (`baselineVariance`), tarefas vencidas sem concluir, tarefas abaixo do alvo temporal (`targetPercent`), tarefas que vencem em até 14 dias, vínculos desrespeitados e prazos finais estourados (`analyzeSchedule`), e equipes sobrecarregadas nas próximas 4 semanas (`weeklyTeamLoad`).
- **Curto prazo:** PPC da semana atual e das últimas 8 semanas fechadas, média das últimas 4, tendência (última semana 10 pontos acima ou abaixo da média das 3 anteriores: "subindo", "caindo", "estável"), Pareto de causas na janela, linhas que repetem a falha (mesmo nome e empresa com Não em duas ou mais semanas), empreiteiros com PPC mais baixo (só quem tem ao menos 5 linhas na janela), linhas de semanas fechadas sem apontamento e **"Não" da semana anterior sem linha de mesmo nome e empresa na semana atual**.

**Achados** (`BriefingFinding`): cada um tem um `id` fixo de regra, o nível (`longo`, `medio`, `curto` ou `cruzado`), a severidade (`alerta`, `atencao`, `positivo`, `info`), título, detalhe e até 8 itens (`MAX_ITEMS`). A ordem é alertas, atenção, positivos e informações; dentro do grupo, cruzados primeiro. Os ids, por nível:

- **Longo:** `longo-sem-plano`, `longo-avanco-atrasado` (5 pontos ou mais; alerta a partir de 15), `longo-avanco-adiantado`, `longo-sem-medicao`, `longo-medicao-antiga` (mais de 30 dias), `longo-servicos-atrasados` (alerta quando o maior atraso chega a 25 pontos), `longo-termino-deslizou` (alerta acima de 30 dias), `longo-vagoes-vencidos`, `longo-restricoes-vencidas`.
- **Médio:** `medio-sem-plano`, `medio-plano-desatualizado` (plano de mês anterior ao atual), `medio-atraso-linha-base` (alerta a partir de 5 dias), `medio-sem-linha-base`, `medio-vencidas`, `medio-abaixo-do-alvo` (20 pontos ou mais atrás do alvo temporal), `medio-vinculos`, `medio-prazo-final`, `medio-equipes-sobrecarga`.
- **Curto:** `curto-semana-vazia`, `curto-ppc-baixo` (média abaixo de 60%), `curto-ppc-alto` (85% ou mais), `curto-ppc-caindo`, `curto-falhas-repetidas`, `curto-sem-apontamento`, `curto-nao-levadas`.
- **Cruzados:** `cruzado-plano-sem-planilha` (tarefa do plano do mês prevista para esta semana sem linha de nome parecido na planilha), `cruzado-plano-coberto`, `cruzado-planilha-fora-do-plano` (linha da semana sem tarefa no mês), `cruzado-equipe-sobrecarga-falhas` (equipe sobrecarregada que já teve Não por falta de mão de obra, baixa produtividade ou superestimação), `cruzado-frente-atrasada` (serviço atrasado no macro, tarefa atrasada no mês e Não na semana, pareados pelo nome), `cruzado-ppc-avanco` (PPC médio abaixo de 70% com o macro 5 pontos atrás ou 3 ou mais tarefas do mês atrasadas ou vencidas), `cruzado-restricoes-causas` (restrições vencidas convivendo com causas de insumo: tarefas antecedentes, material, equipamento, definição de projeto), `cruzado-ritmo` (PPC de 85% ou mais, sem atraso contra a linha de base e macro dentro de 5 pontos).

**Pareamento por nome.** As correlações casam frentes por nome normalizado (`nameKey`: sem acento, caixa nem espaço repetido) e `namesPair` aceita que um nome contenha o outro a partir de quatro letras. É a mesma estratégia da conferência de cobertura do médio prazo: o vínculo formal entre níveis (`activityId`) é opcional e raro. É sugestão, e o texto do dossiê diz isso ao modelo.

**Texto e hash.** O dossiê vira um texto em seções ("## Longo prazo", "## Médio prazo", "## Curto prazo", "## Achados automáticos"), com a obra, a data, o dia da semana, a semana atual e os níveis lidos no cabeçalho. `briefingHash` é um FNV-1a de 32 bits desse texto: serve só para saber se os dados relevantes mudaram desde a última leitura.

O **radar** da tela são esses achados, com severidade e nível. Ele aparece mesmo sem chave da API, sem migração e sem orçamento.

### Leitura guardada

A **leitura** é um texto curto escrito pelo modelo sobre o dossiê, na persona do agente (`AGENT.persona`: engenheiro de planejamento de obra, direto, que conhece Last Planner, linha de balanço, takt e MS Project, cita nomes e números e nunca inventa dado).

**Como é gerada** (`generateReading` em `src/infrastructure/agent/chat.ts`): uma chamada, sem ferramentas, com até 4.000 tokens de saída (o raciocínio do modelo conta nesse limite) e `effort: 'medium'` (sem parâmetro `thinking`: os modelos 5.5 pensam por padrão, e o esforço médio segura o custo). O prompt do sistema fixa a estrutura, em markdown e com cerca de 350 palavras: "# Leitura da obra" (3 a 5 pontos com nomes e números), "# Correlações entre os níveis" (dizendo em uma linha se um nível não foi lido), "# O que fazer esta semana" (3 a 5 ações com o responsável provável) e "# Dados que faltam". As regras do prompt: só o dossiê, correlações como indícios, nada de número inventado.

**Onde fica e quando é refeita.** Guardada **por obra** na tabela `agent_insights` (`work_id` como chave primária, `briefing_hash`, `markdown`, `model`, `generated_at`, `generated_by`, `cost_usd`), uma por obra, para todas as pessoas. O fluxo na rota `src/app/api/agente/route.ts`:

- `GET /api/agente?workId=`: confere o acesso à obra e calcula os níveis liberados (`hasSectionAccess` para `longo-prazo`, `medio-prazo` e `curto-prazo`), monta o dossiê (`buildBriefing` sobre o snapshot da obra, o documento do plano de longo prazo e a semana 1 de `work_settings`) e devolve: nome e tagline do agente, o dossiê inteiro (achados e texto), `configured` (há chave), `canEdit` (perfil não é de consulta), a leitura guardada (`markdown`, modelo, quando, quem, custo, `hash` e `current`, que diz se o hash ainda bate com o dossiê de agora), o uso do mês, `blocked` e a decisão de orçamento. **Não chama o modelo.**
- `POST /api/agente` com `kind: 'leitura'`: se a leitura guardada tem o mesmo `hash` do dossiê, devolve-a com `unchanged: true`, **sem chamar o modelo e sem custo**. Se mudou (ou não há), confere o orçamento com a reserva de US$ 0,10, chama o modelo, grava a leitura (`saveInsight`) e o uso (`recordUsage`) e devolve a leitura nova. Falha ao guardar depois da chamada vira registro de erro, não erro para a pessoa: a chamada já foi paga.

**Sem a migração 0035**, o GET responde o dossiê e o radar com `migrationMissing: true` e uso zerado; o POST (leitura ou pergunta) responde **503** "Aplique a migração 0035_agent.sql no Supabase para usar o agente de IA". **Sem chave**, o GET responde `configured: false` e o POST responde 503 "Agente de IA não configurado".

### Conversa e propostas de edição

O `POST /api/agente` com `kind: 'pergunta'` recebe a pergunta (até 1.500 caracteres) e o histórico da conversa, que fica no navegador e não é persistido. `trimHistory` manda ao modelo só as últimas 8 mensagens, cada uma cortada em 2.000 caracteres, começando por uma da pessoa (a API exige). Depois da conferência de orçamento (reserva de US$ 0,08), `answerQuestion` roda um **laço manual de ferramentas** de no máximo **6 iterações** (`MAX_TOOL_ITERATIONS`), com até 4.000 tokens de saída por ida (raciocínio incluído) e `effort: 'medium'`: cada resposta com `tool_use` é devolvida inteira ao modelo (inclusive os blocos de raciocínio), seguida de uma mensagem da pessoa com todos os `tool_result` (com `is_error` quando a ferramenta recusou a entrada). Se a sexta ida ainda pedir ferramenta, a resposta fica com o texto que houver ou com um aviso ("Precisei de mais consultas do que cabem numa pergunta só"). O prompt do sistema manda o modelo listar (`listar_semana`, `listar_tarefas_mes`) antes de propor, nunca dizer que algo foi gravado, e resumir o que a proposta faz e o que ficou de fora.

O **dossiê vai no prompt do sistema com `cache_control: ephemeral`**, para as perguntas seguidas sobre a mesma obra reaproveitarem o prefixo em vez de pagar a entrada inteira. A chamada usa `fallbacks: 'default'` (beta `server-side-fallback-2026-07-01`): recusa por política cai num modelo substituto escolhido pelo servidor, e por isso o custo é calculado pelo `model` que **cada resposta** devolve, não pelo pedido (`Tally`). Erros da API são traduzidos como na análise do curto prazo: chave inválida 503, limite da Anthropic 429, sem conexão 502, demais 502; `stop_reason: 'refusal'` vira "O modelo não pôde analisar estes dados" (502). Ao fim, a rota grava o uso no livro-razão e devolve o texto, as propostas e o uso do mês.

As ferramentas (`AGENT_TOOL_SPECS` e `runAgentTool` em `src/application/use-cases/agent-tools.ts`) são funções puras que recebem o `ToolContext` (dados da obra, hoje, quem pergunta e o papel, níveis liberados, semana 1, plano de longo prazo e gerador de id):

- **Leitura** (devolvem texto ao modelo):
  - `listar_semana`: as linhas da planilha de uma semana, com apelido, atividade, empresa, equipe, período e apontamento, mais o PPC. A semana pode ser "atual", "anterior", "proxima", o número da semana da obra ou uma data dentro dela (`resolveWeek`).
  - `listar_tarefas_mes`: tarefas folha do plano do mês vivo, com filtro `semana_atual`, `atrasadas`, `em_andamento`, `proximas` (começam em até 14 dias) ou `todas`, e a situação de cada uma (vencida, abaixo do alvo quando 20 pontos ou mais atrás do alvo temporal, em andamento, a iniciar, concluída).
  - `listar_servicos_macro`: serviços do longo prazo. Desde 01/12/2026, primeiro a **Linha de Balanço** (aba 1.1, serviço × local; cada serviço com bloco, com equipe, locais, início do primeiro bloco, fim do último, local do primeiro bloco, medido, previsto para hoje e situação), lida por `ToolContext.lob` em `runAgentToolAsync`; depois o plano do Planejador (serviço por pavimentos, com pavimentos, período, medido e previsto). Ver "Longo prazo pela Linha de Balanço (01/12/2026)".
  - Listas param em 200 itens (`MAX_LIST`). Nível não liberado para a pessoa responde erro ao modelo ("não está liberado para esta pessoa").
- **Propostas** (devolvem uma `AgentProposal`; o modelo lê de volta "nada foi gravado ainda"):
  - `propor_levar`: cria uma linha igual (mesma atividade, empresa, equipe, período deslocado em semanas inteiras) na semana de destino, sem apontamento; a linha de origem não muda. Sem semana, vai para a seguinte à de cada linha. Linha já existente no destino (mesmo nome e empresa) fica de fora, com o motivo.
  - `propor_criar_linhas`: linhas novas numa semana, cada item vindo de uma tarefa do plano do mês (apelido `t:`; nome, equipe, empresa e período saem dela, com as datas recortadas para dentro da semana) ou escrito à mão (nome, empresa, equipe cadastrada, início e fim). Linha de mesmo nome e empresa já na semana fica de fora.
  - `propor_apontar`: Sim, ou Não com uma causa da lista fechada (`causeOf` aceita o nome normalizado ou um trecho de ao menos 5 letras que caiba numa causa só; trecho ambíguo como "falta" ou "produtividade" fica de fora com as candidatas listadas, para o modelo perguntar) e justificativa opcional de até 500 caracteres.
  - Até 60 itens por proposta (`MAX_PROPOSAL_ITEMS`). Levar e criar linhas passam pelo `editGate`: perfil de consulta não propõe, e semana encerrada para edição (`canEditWeek`) só com admin — as mesmas regras da planilha. Apontar segue a planilha: livre em qualquer semana para quem edita a obra (só a consulta é recusada).

**Apelidos.** Cada linha e tarefa aparece ao modelo com um apelido curto: `c:` ou `t:` mais os **8 primeiros caracteres do id** (`handleOf`). `resolveHandle` aceita o id inteiro ou o prefixo que case com uma só linha. O servidor resolve o apelido de volta ao id; o modelo nunca vê a lista de ids inteiros.

**Aplicar.** A proposta carrega `commands` prontos — `create_commitment` e `record_fulfillments`, os mesmos comandos da planilha — e a tela mostra um cartão com o título, uma linha por comando, o que ficou de fora e o botão **Aplicar**. Aplicar roda os comandos pelo mesmo caminho da planilha: mesmas permissões, projeção otimista e Desfazer (conferir no código: `agent-panel.tsx`).

### Manual do sistema e dúvidas de uso (29/10/2026)

**O problema.** A Claudia recebia só o dossiê dos dados da obra. Perguntas como "como aponto um Não?", "onde defino a semana 1?", "por que não vejo a aba de médio prazo?" ou "o que você sabe fazer?" não tinham fonte: o modelo responderia pelo que supõe de um sistema de planejamento genérico, inventando botões. A regra do prompt ("não invente") não resolve falta de informação.

**A solução: um manual do Obra 360 lido sob demanda.** Em `src/modules/agente/manual/` há um arquivo por módulo, cada um exportando `sections: ManualSection[]` (`types.ts`): `id` estável em kebab-case com prefixo do módulo, `title`, `summary` de uma linha, `keywords` que a pessoa usaria na pergunta, `screen` (a seção da obra ou uma tela fora dela: `obras`, `configuracoes-gerais`, `geral`, `agente`) e `body` em markdown simples, escrito para quem usa o sistema: para que serve a tela e como está organizada, passo a passo das tarefas comuns, o que cada botão, campo e coluna faz, quem pode o quê (consulta, planejador, gestor, admin), avisos e mensagens de erro, perguntas frequentes. Os nomes de botões e campos são os literais da tela; nada de arquivo, função, tabela ou rota de API (um teste varre o texto atrás disso). São **59 seções em 29/10/2026**, cerca de 204 mil caracteres no total:

| Arquivo | Seções | Tela (`screen`) |
| --- | --- | --- |
| `geral.ts` | `geral-o-que-e-o-obra-360`, `geral-niveis-de-planejamento`, `geral-glossario` | `geral` |
| `acesso-configuracoes.ts` | `acesso-entrar-sair`, `acesso-erros-pedido`, `acesso-perfis-modulos`, `navegacao-geral` (geral); `obras-lista` (obras); `configuracoes-usuarios-acessos` (configuracoes-gerais); `obra-configuracoes-equipes`, `obra-configuracoes-semana-local` (configuracoes) | várias |
| `longo-prazo.ts` | `longo-prazo-visao-geral`, `-planejador-servico`, `-planejador-grafico`, `-planejador-linhas-base-medicoes`, `-gerar-vagoes`, `-visao-vagoes` (até 10/11/2026 `-vagoes-restricoes`: o quadro de restrições saiu do longo prazo), `-curva-avanco-linhas-base` | `longo-prazo` |
| `vagoes.ts` | `vagoes-conceitos`, `vagoes-lista`, `vagoes-atividades`, `vagoes-terminalidade-pendencias-restricoes`, `vagoes-liberacao`, `vagoes-lista-de-pendencia` (10/11/2026) (vagoes); `dividas-tela` (dividas); `integracoes-prevision` (importar) | várias |
| `medio-prazo.ts` | `medio-prazo-visao-geral`, `-criar-salvar-exportar`, `-colunas-indicadores-gantt`, `-editar-grade-teclado`, `-predecessoras-agendamento`, `-restricoes-prazo-critico`, `-avanco-linha-de-base`, `-recursos-equipes` | `medio-prazo` |
| `curto-prazo.ts` | `curto-prazo-visao-geral`, `-incluir-editar-linhas`, `-apontamento`, `-lote-alca-desfazer`, `-semanas`, `-fechamento`, `-pdf-impressao`, `-causas-e-duvidas` (a lista de causas é gerada de `NON_FULFILLMENT_CAUSES`, nunca copiada à mão) | `curto-prazo` |
| `terminalidade.ts` | `terminalidade-visao-geral`, `-filtros-roscas-classificacao`, `-incluir-editar`, `-resolver-reabrir-excluir`, `-pdf`, `-modo-de-campo`, `-perguntas-frequentes` | `terminalidade` |
| `apoio-bim.ts` | `ifc-visao-geral`, `ifc-enviar-versao`, `ifc-quantitativo`, `ifc-visualizador` (ifc); `federacao-montar-conjunto`, `federacao-explorar-cena` (federacao) | várias |
| `agente.ts` | `agente-o-que-faz`, `agente-leitura-e-radar`, `agente-conversa-e-propostas`, `agente-duvidas-sobre-o-sistema`, `agente-limites-e-custo` (o nome vem de `AGENT.name`) | `agente` |

**Como o modelo chega ao manual.** Dois caminhos, pensados para o custo:

- O **índice** (`manualIndex()`: uma linha `- id: summary` por seção, agrupadas por tela com o rótulo de `SCREEN_LABEL`) vai no prompt do sistema da pergunta (`QUESTION_SYSTEM`), **antes** do bloco do dossiê que leva o `cache_control`: entra no prefixo em cache junto com as ferramentas. São cerca de 9,4 mil caracteres (2,6 mil tokens). A leitura (`READING_SYSTEM`) não recebe o índice: não responde dúvida.
- A **ferramenta `consultar_manual`** (`{ tema }`) devolve o texto de até 3 seções (`MANUAL_MAX_SECTIONS`), cortado em 7.000 caracteres (`MANUAL_MAX_CHARS`) com aviso para pedir a seção pelo id. `tema` pode ser um id do índice (devolve só aquela seção, inclusive quando o id vem dentro de uma frase) ou palavras. Sem nada que case, a ferramenta responde erro com o índice inteiro, para o modelo escolher um id. O texto de cada seção só paga tokens quando é consultado: uma pergunta sobre os dados da obra não paga o manual.

**Busca por palavras** (`findManualSections` em `index.ts`): a pergunta e os textos são normalizados por `nameKey` (sem acento, caixa nem espaço repetido); as palavras são reduzidas a um radical (`stem`: tira **uma** terminação comum do português, da mais longa para a mais curta, deixando ao menos quatro letras, e fica com as cinco primeiras: "apontar", "aponto", "apontamento" e "apontamentos" viram "apont"; "recuo" e "recuar", "recu"; "recurso" fica "recur"); palavras que toda pergunta tem (`STOPWORDS`: "como", "faço", "onde", "não", "sistema", "tela" e também os nomes de módulo e de peça da interface, "aba", "botão", "longo", "médio", "curto", "prazo") não pontuam. A pontuação de uma seção soma: expressão-chave inteira contida na pergunta (6 pontos com mais de uma palavra, 4 com uma, **2 quando feita só de palavras comuns**, como "o que é" ou "médio prazo", que servem de fallback para a visão geral do módulo); palavra da pergunta no título (3), nas palavras-chave (2) e no texto (3, 2 ou 1 conforme a palavra apareça em até 3, até 8 ou mais seções: palavra rara pesa mais, para a seção específica vencer a visão geral). Seções com 2 pontos ou mais entram, da maior para a menor; empate mantém a ordem dos arquivos. Expressões repetidas depois de normalizar ("médio prazo" e "medio prazo") contam uma vez.

**A tela em que a pessoa está.** O painel manda no POST o campo `screen` (`screenOf(pathname)`: a seção da URL `/obras/<id>/<seção>`; a tela de um vagão conta como `vagoes`). A rota aceita só valores de `SCREEN_LABEL` (`isManualScreen`) e `answerQuestion` acrescenta um terceiro bloco ao `system`, **depois** do bloco do dossiê (fora do cache, porque muda a cada pergunta e é pequeno): "Tela em que a pessoa está agora: Aba 4 · Cronograma de curto prazo. Quando ela disser 'esta tela', 'aqui' ou 'este botão', é dessa tela que fala."

**O prompt.** `QUESTION_SYSTEM` ganhou o parágrafo da ajuda: quando a pergunta for sobre o sistema (como fazer, onde fica, o que significa, por que não consegue, quem pode, o que a própria assistente sabe fazer), chamar `consultar_manual` com o id ou o tema e responder com o que o manual devolver, em passos curtos, com os nomes dos botões entre aspas; pode consultar mais de uma vez; se o manual não cobrir, dizer que não encontrou e indicar o botão "?" (Como usar); nunca descrever funcionalidade que o manual não confirme; resolver dúvida de uso e pergunta sobre dados juntas quando vierem juntas; não clica nem grava. A persona em `AGENT.persona` passou a dizer que ela "conhece o Obra 360 tela a tela e explica como usá-lo". O passo do tour (`AGENT_STEP`) e o `placeholder` do campo de pergunta citam as dúvidas de uso, e a quarta sugestão do painel é "Como funciona o sistema? O que você sabe fazer?".

**Como o manual foi escrito.** Sete agentes em paralelo, um por arquivo, com posse estrita do arquivo e a instrução de confiar no código acima do tour e dos docs, e de não escrever funcionalidade que não tivessem confirmado. Cada um relatou as divergências que encontrou entre documentação e código; elas estão em "Divergências entre documentação e código encontradas em 29/10/2026", abaixo, porque algumas são pendências de produto, não só de texto.

### Custo, teto e limites

Tudo em `src/domain/agent-cost.ts`, funções puras usadas pela rota e pelos testes:

- `MODEL_PRICES`: preço por milhão de tokens (tabela da Anthropic em 10/2026) para `claude-opus-5-5` (4 / 20), `claude-sonnet-5-5` (2 / 10) e `claude-haiku-5-5` (0,10 / 0,50), com escrita de cache a 1,25× a entrada e leitura de cache a 10%. `priceFor` casa pelo prefixo do id; modelo desconhecido é cobrado como o mais caro, para o teto nunca ser furado por otimismo.
- `costOf(usage, model)`: o custo de uma chamada, com seis casas, a partir dos tokens que a API devolve. Não é estimativa: é o que vai para o livro-razão.
- `budgetDecision(state, estimate)`: pode chamar o modelo? A ordem é fixa: **corte do admin** (`bloqueado`), **teto do mês** (`mes`, absoluto, todas as obras), **parte da obra** (`obra`) e **limite da pessoa** (`usuario`, só quando o admin definiu um). `estimate` é a reserva da chamada que está para acontecer (`ESTIMATED_CALL_USD`: 0,10 para leitura, 0,08 para pergunta), para a última chamada do mês não passar do teto. Cada recusa tem a mensagem que a tela mostra, sempre terminando com "O radar continua funcionando".
- `workBudgetOf(budgetUsd, activeWorks)`: a parte de cada obra é **1,5× (teto ÷ obras ativas)** (`WORK_SHARE_TOLERANCE`). Com o teto de US$ 20 e seis obras, US$ 5,00 por obra; o total continua preso ao teto.
- `agentConfigFromEnv(env)`: a chave vem de `ANTHROPIC_API_KEY` ou, na falta, de `API_ANTHROPIC`; o modelo de `AGENT_MODEL` ou `MODEL`, com apelidos (`SONNET5.5`, `OPUS5.5`, `HAIKU5.5`, `sonnet`, `opus-5.5`…; um id que começa com `claude-` passa direto; desconhecido cai no padrão `claude-sonnet-5-5`); o teto de `AGENT_MONTHLY_BUDGET_USD`, padrão 20. Os nomes canônicos têm preferência quando os dois existem.
- `monthKey(today)`: o mês do livro-razão é o da data civil no fuso da obra.

Cada chamada ao modelo grava uma linha em `agent_usage` (obra, pessoa, mês, tipo `leitura` ou `pergunta`, modelo, número de idas ao modelo, tokens de entrada, saída, leitura e escrita de cache, custo). Antes de chamar, a rota lê o mês inteiro (`monthUsage` em `src/infrastructure/agent/ledger.ts`, paginado em blocos de 1.000 linhas, porque o PostgREST corta em 1.000 e um mês movimentado ficaria subcontado), conta as obras ativas (`works.active`), lê os limites da pessoa e monta o `BudgetState`; recusa responde **429** com a mensagem e o motivo (`reason`), e o radar continua. Toda função do ledger devolve um `LedgerResult` que separa "a tabela não existe" (migração ausente: a rota segue sem o modelo) de erro de verdade (502). O GET devolve o uso do mês para o rodapé do painel: gasto do mês e teto, gasto da obra e a parte dela, gasto da pessoa e o limite dela, e o modelo.

### Tela de administração

**Configurações → Agente de IA** (`/configuracoes/agente`), só para admin: quem não é vai para a lista de obras, como nas outras telas restritas. O painel (`AgentAdmin`) lê `GET /api/admin/agente?month=` e grava com `PUT /api/admin/agente/{userId}`:

- **Seletor de mês**, com o mês atual no fuso de São Paulo por padrão; as setas voltam ou avançam um mês e não passam do atual.
- **Resumo do mês**: gasto contra o teto (barra com cor de aviso a partir de 70% e de perigo a partir de 90%), chamadas (leituras e perguntas em todas as obras) e o modelo em uso.
- **Pessoas**, da que mais gastou para a que menos gastou: nome, papel, gasto, chamadas (leituras e perguntas), última chamada, **limite mensal** (campo em dólares; salva ao sair do campo ou com Enter; vazio é sem limite; valor inválido avisa e volta ao anterior) e **corte de acesso** (botão com o estado em texto, chip "Cortado"; liberar reabre na hora). Cada gravação atualiza só a linha; o rodapé soma tudo.
- **Obras**, da que mais gastou para a que menos: código, nome, gasto, chamadas e a parte da obra no teto. Obra inativa aparece em cinza: conta o que gastou, mas não entra na divisão do teto.
- Sem a migração, um aviso pede a 0035 e explica que até lá nada é registrado; o relatório vem com zeros.
- A ajuda da tela ("Como funciona") explica o teto geral, a parte de cada obra, o limite por pessoa, o corte e que o custo é calculado dos tokens devolvidos.

**Rotas** (só admin; outro perfil recebe 403):

- `GET /api/admin/agente?month=YYYY-MM` (sem `month`, o mês atual em São Paulo) devolve `AgentAdminReport`: mês, teto, modelo, `migrationMissing`, totais, pessoas (todos os perfis, com o gasto do mês e os limites) e obras (todas, com a parte do teto calculada sobre as ativas). Sem as tabelas da 0035, devolve o relatório zerado com `migrationMissing: true`; outro erro de leitura responde 502.
- `PUT /api/admin/agente/{userId}` recebe `monthlyLimitUsd` (número de 0 a 1.000.000, arredondado a duas casas, ou `null` para sem limite) e/ou `blocked` (booleano). Só o que vier no corpo muda; o resto fica. Corpo sem nada a alterar responde 400, usuário inexistente 404 e migração ausente 503. Grava em `agent_user_settings` com quem alterou e quando.

### Onde fica na interface e tour

- **Admin, desde 08/11/2026:** o `ClaudiaButton` substitui o `AgentButton` e aparece em toda tela; ver "Claudia geral" abaixo. Os parágrafos seguintes descrevem a Claudia da obra, que continua a dos demais perfis.
- **Botão do agente** no cabeçalho de **toda tela da obra**, antes do zoom e da ajuda (`AgentButton`, de `src/modules/agente/agent-panel.tsx`, montado em `src/app/(app)/layout.tsx`; fora de `/obras/<id>` não renderiza). Abre uma gaveta (`Drawer` larga) com, nesta ordem: avisos (sem chave, sem migração, acesso cortado, orçamento esgotado pelo campo `budget` do GET, mostrado antes de a pessoa levar o 429); **Leitura de {nome}** (markdown da leitura guardada, "Leitura de {data} por {pessoa} · modelo · custo", chip âmbar "Os dados mudaram desde esta leitura" e botão "Nova leitura", desabilitado quando os dados não mudaram); **Radar** (achados com chip de severidade nos tokens do sistema, rótulo do nível e itens em `<details>`); **Conversa** (balões, três sugestões antes da primeira pergunta, textarea com Enter para enviar, cartões de proposta com "Aplicar" e "Descartar"); "O que o agente leu" (o dossiê em texto); e o rodapé fixo de uso (mês, obra, pessoa quando há limite, modelo). Decisões do painel: o estado inteiro (resposta do GET, conversa, propostas) vive no botão, preso ao `workId`, porque a gaveta desmonta o conteúdo ao fechar e trocar de obra zera tudo; o histórico enviado ao modelo tem só as rodadas respondidas; "Aplicar" roda os comandos da proposta em sequência pelo `execute` do provedor do planejamento (projeção otimista, permissões e Desfazer da planilha), mostra "Aplicando 2 de 5…", em erro para no comando que falhou e oferece "Tentar de novo" sem repetir os gravados, e ao terminar refaz o GET em silêncio para o radar acompanhar; quem não edita a obra vê a proposta sem o botão.
- **Link "Agente de IA"** na barra lateral, abaixo de Configurações, só para admin.
- **Tour:** o passo `AGENT_STEP` (alvo `agente`) é adicionado a todos os tours antes do fecho, em `withClosing`; fora da obra o alvo não existe e o passo é pulado. Dentro da gaveta os alvos `agente-leitura`, `agente-radar`, `agente-conversa`, `agente-proposta` e `agente-uso` já existem, mas ainda não há tour que os percorra: a gaveta é um `<dialog>` modal, e a camada do tour fica atrás dela (próxima etapa). A tela do admin tem o tour `agenteAdmin` (`src/modules/tour/pages/agente-admin.ts`, resolvido por `/configuracoes/agente`): um passo de abertura e os alvos `agente-admin-ajuda`, `agente-admin-mes`, `agente-admin-resumo`, `agente-admin-usuarios`, `agente-admin-limite`, `agente-admin-corte` e `agente-admin-obras`. Só a primeira linha da tabela de pessoas leva as marcações de limite e corte, porque o teste de alvos exige o atributo literal no código.
- O nome do agente aparece no botão, no painel, no tour e na apresentação ao modelo; trocar `AGENT.name` muda tudo.

### Claudia geral (08/11/2026, só admin)

Pedido do usuário em 08/11/2026, com o modelo de UX aprovado sem mudança. Os números entre parênteses são as regras do modelo.

**Quem e onde (1, 2, 3, 12).** Só o perfil admin. O layout (`src/app/(app)/layout.tsx`) troca, para o admin, o `AgentButton` pelo `ClaudiaButton` no cabeçalho de **toda tela** (lista de obras, Dashboard geral, Configurações e dentro das obras) e monta a `ClaudiaWindow` uma vez, dentro de `ClaudiaProvider`, que fica no layout e por isso não desmonta ao navegar. Ctrl+J (⌘J no Mac) abre e fecha. A janela flutua no canto inferior direito, 430 × 650 px (altura limitada à tela), **sem escurecer nem bloquear a página** (não é `<dialog>` modal, `aria-modal="false"`); "Ampliar" leva a 720 px de largura e à altura da tela; "Minimizar" vira uma pílula com o título do assunto; Esc ou × fecham sem apagar nada; o estado (aberta, minimizada, ampliada) fica no navegador. No celular a janela ocupa a tela toda, com a seta de voltar. Os demais perfis seguem com a Claudia da obra, sem mudança.

**Assuntos (4, 11).** A conversa pertence ao assunto, não à tela nem à obra: trocar de tela, de obra ou recarregar não apaga nada, e uma resposta pedida continua chegando enquanto a pessoa navega. "Novo assunto" abre outro; a lista guarda os **20 últimos** (por última atividade), com o título tirado da primeira pergunta, renomeável e apagável. Ficam no **localStorage deste navegador**, numa chave por pessoa (decisão aprovada: sem migração; trocar de computador ou limpar o navegador perde os assuntos). Resposta pendente quando a página recarrega vira o aviso "A resposta foi interrompida porque a página recarregou. Pergunte de novo." O modelo recebe as **8 últimas** rodadas respondidas do assunto (o servidor corta, como na Claudia da obra), cada pergunta antiga prefixada com a tela de onde foi feita ("[Tela: Mozine · Terminalidade] …").

**Contexto (5).** O chip de contexto mostra a obra e a tela abertas e acompanha a navegação. O POST manda `context: { workId, screen }`: pergunta sem obra citada vale para a obra da tela; fora de uma obra, para todas; obra citada pelo nome ou sigla vale para ela (`resolveWork`: id, sigla ou nome sem acento e caixa, fragmento único, nome dentro de uma frase). Cada pergunta guarda o contexto de onde foi feita, e a conversa mostra o marcador cinza quando ele muda. O bloco de contexto (tela, obra, data de hoje) vai **fora do cache**; o prompt fixo (persona, regras de escolha da obra, ferramentas, lista de obras da pessoa e índice do manual) e as definições das ferramentas vão no prefixo em cache.

**O que ela lê (6, 7).** Só leitura, das obras da pessoa (`profile.workIds`), carregadas sob demanda e guardadas durante a pergunta (`createAgentDataLoader`, `global-data.ts`), com os mesmos recortes das rotas de cada módulo:

- as seis ferramentas da Claudia da obra (`listar_semana`, `listar_tarefas_mes`, `listar_servicos_macro`, `propor_*`) com o parâmetro `obra`, sobre o mesmo `ToolContext`; o texto devolvido começa por "Obra X (SIGLA)." para o modelo não misturar obras;
- `panorama_obras`: os **mesmos números do Dashboard geral**, porque o servidor repete as etapas do `usePortfolio` com as mesmas funções (`composePortfolio`) e as mesmas leituras (`readPortfolioSources`, movidas da rota `/api/dashboard/obras`, que só passou a chamá-las). Padrão: as últimas 4 semanas (personalizado, da segunda três semanas antes da atual até hoje); aceita escala, chave (`AAAA-MM`, `AAAA-T1`, `AAAA`) e lista de obras. O texto (`portfolioText`, até 10 mil caracteres) traz a frase e os cartões da página, uma linha por obra com os rótulos da página, o Pareto de causas, os empreiteiros em mais de uma obra e os tipos de segurança. Desde 12/11/2026 cada obra traz também Linha de Balanço (IDP) e legalização, Quadro de Restrições, histograma, produtividade e checklist de equipamentos; desde 23/11/2026 o histograma e a produtividade dizem a **data do último lançamento** (ver "Panorama: último lançamento e descrição completa");
- `resumo_obra`: o dossiê com o radar (`buildBriefing`);
- `consultar_vagoes` (status, takt vencido, restrições pelo mesmo prazo do quadro de vagões, pendências, dívidas, liberações), `consultar_lob` (Linha de Balanço por serviço e local: previsto × medido hoje, IDP, atraso, última medição e histórico; desde 01/12/2026 a lista de serviços com datas também sai em `listar_servicos_macro`, nas duas Claudias), `consultar_configuracoes_obra` (semana 1, local, equipes, locais);
- `consultar_terminalidade` e `consultar_seguranca` (uma obra ou "todas"): resumo com as mesmas contas das telas (`summarize`, `percentLabel`, `safetyDays`, `OPEN_OVER_DAYS`), contagem por grupo e as linhas, as abertas mais antigas primeiro; filtros por situação, pavimento/local, apartamento, tipo, empreiteiro, responsável, risco, TST, busca na descrição e datas. A segurança mostra quem lançou pelo nome do perfil (o carregador junta os nomes, como o "Apontado por" da tela);
- `consultar_manual`, como na Claudia da obra.

Cada consulta bem-sucedida vira um selo cinza na resposta ("Terminalidade · Mozine", "Panorama das obras"). Fica de fora: modelos IFC, o conteúdo das fotos (ela só sabe quantas há), usuários e acessos, e o consumo de IA. O laço é o da Claudia da obra, com ferramentas assíncronas rodando em paralelo dentro da mesma volta, até 8 voltas; passados 38 s, a próxima volta vai com `tool_choice: none` e ela responde com o que já leu, para a função (60 s) não ser cortada.

**Edições (8).** As três de hoje, só na planilha do curto prazo, agora em qualquer obra e de qualquer tela: a proposta leva `workId`/`workName`, o cartão mostra a obra, e "Aplicar" usa o `execute` do provedor do planejamento, que está no layout e tem todas as obras da pessoa. Nada grava sem o clique.

**Aba "Obra" (9).** Leitura e radar da obra do contexto, pelo mesmo `GET /api/agente?workId=` e "Nova leitura" da gaveta; fora de uma obra a aba some.

**Custo (10).** Reserva de US$ 0,12 (`ESTIMATED_GLOBAL_QUESTION_USD`) conferida contra o **teto do mês** e o **limite da pessoa**; a parte de cada obra não vale (a rota monta o `BudgetState` com `workUsd` zero). A linha vai para `agent_usage` como `pergunta`: na única obra que as ferramentas leram; sem obra lida, na obra da tela; com várias (ou nenhuma, fora de obra), **sem obra** (`globalUsageWorkOf`), que a tela do admin mostra como "Geral (várias obras)" (`GENERAL_USAGE_KEY`). Sem a 0041 o banco recusa a linha sem obra (`23502`) e `recordUsage` grava de novo na obra da tela, na primeira consultada ou na primeira da pessoa (`fallbackWorkId`): o teto continua somando a chamada, que já foi paga. O rodapé da janela mostra o custo do assunto e o uso do mês.

**Detalhes da janela que o modelo não mostrava** (decididos na implementação, pequenos e reversíveis): resposta com erro também gera aviso quando a janela não está à vista, com o link "Repetir a pergunta" no erro; apagar um assunto tem "Desfazer" no aviso; duas abas do mesmo navegador ficam em sincronia pelo evento `storage` (a que está esperando resposta grava por cima quando termina); o estado da rota (`GET`) só é lido ao abrir a janela e de novo depois de 5 minutos, sem consulta periódica; o atalho ignora Ctrl+Shift+J (console do navegador); o provedor só liga o atalho e a janela quando há um `ClaudiaButton` montado, então montar a janela para quem não é admin não a mostra. Chaves do navegador: `obra360:claudia:assuntos:<id da pessoa>` (`{ version: 1, topics }`) e `obra360:claudia:janela:<id da pessoa>` (`{ mode, expanded, activeId }`).

**Rota** `/api/agente/geral` (perfil que não é admin recebe 403 "A Claudia geral é só para administradores."): `GET` devolve `{ configured, blocked, migrationMissing, budget, usage }` para o rodapé; `POST` recebe `{ question, history, context: { workId?, screen? } }` e devolve `{ answer, proposals, consulted, usage, costUsd, model }`. A obra do contexto fora do acesso da pessoa é ignorada. Erros de ferramenta voltam ao modelo como aviso em português e vão para o registro da rota (`onError`).

### Variáveis de ambiente

Documentadas em `.env.example`:

| Variável | O que faz | Padrão |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Chave da Anthropic; a mesma do "Analisar com IA" do curto prazo. `API_ANTHROPIC` é aceita como apelido. | sem chave, o painel mostra só o radar e avisa |
| `AGENT_MODEL` | Id completo ou apelido (`SONNET5.5`, `OPUS5.5`, `HAIKU5.5`). `MODEL` é aceito como apelido. | `claude-sonnet-5-5` |
| `AGENT_MONTHLY_BUDGET_USD` | Teto mensal, em dólares, para todas as obras. | 20 |
| `NEXT_PUBLIC_AGENT_NAME` | Nome da assistente na tela. É público: vai para o navegador. | `Claudia` |

O usuário gravou `API_ANTHROPIC` e `MODEL=SONNET5.5` no `.env.local`; os dois são lidos. Na Vercel, as variáveis ainda não foram definidas (ver Próximas etapas).

## Decisões

- **O modelo nunca grava.** As ferramentas de edição devolvem propostas; a tela aplica com os comandos existentes, pelo mesmo caminho da planilha, com as mesmas permissões e o Desfazer. Isso vale também para o que o modelo "decidir" sozinho dentro do laço: sem clique em Aplicar, nada muda.
- **Níveis lidos seguem o acesso por módulo** (`hasSectionAccess` em `src/application/module-access.ts`). Quem não tem o longo ou o médio prazo liberado não os vê no dossiê, no radar nem nas ferramentas; o modelo recebe "não está liberado para esta pessoa".
- **Leitura guardada por obra e refeita só quando os dados mudam.** O `hash` do dossiê decide; não há leitura por pessoa nem por hora.
- **Radar sem modelo.** As regras fixas são a parte que não custa nada e não depende de chave, migração ou orçamento; a leitura e a conversa são a camada por cima.
- **Pareamento por nome**, não por vínculo, nas correlações entre níveis — a mesma decisão da cobertura do médio prazo. É conferência, erra quando o nome muda entre níveis, e o texto diz isso ao modelo.
- **Custo medido, não estimado.** O livro-razão guarda o custo calculado dos tokens que a API devolve. As estimativas servem só para a reserva antes da chamada e para o planejamento do orçamento.
- **Teto absoluto do mês, parte por obra, limite por pessoa opcional.** A parte por obra existe para uma obra não consumir o crédito das outras; o limite por pessoa é ferramenta do admin, e não vem definido.
- **Apelidos de 8 caracteres** para as listas caberem em poucos tokens; o servidor resolve de volta.
- **Sem `thinking` explícito e `effort` médio.** Os modelos 5.5 pensam por padrão; o esforço médio segura o custo da leitura e da pergunta. Mudar isso muda a tabela de custo.
- **Custo pelo modelo da resposta.** Com `fallbacks: 'default'`, o servidor pode responder com outro modelo; o livro-razão cobra o que de fato respondeu, e modelo desconhecido é cobrado como o mais caro.
- **Histórico no navegador**, cortado a 8 mensagens e 2.000 caracteres cada antes de ir ao modelo. Persistir é próxima etapa.
- **Tabelas fora do snapshot.** `agent_insights`, `agent_usage` e `agent_user_settings` não entram no `commit_planning` nem no `planning_snapshot`: a leitura e o livro-razão crescem com o uso, e o planejamento não precisa deles. Subir o código antes da migração não quebra nada.
- **Nome.** "Claudia, sua assistente de planejamento", escolha do usuário em 27/10/2026 depois de rejeitar o nome de trabalho "Vagner". Nome, tagline e persona ficam na constante `AGENT`; `NEXT_PUBLIC_AGENT_NAME` sobrepõe só o nome, e os textos do tour e do painel falam dela no feminino.
- **Manual em código, não em arquivo solto nem no banco** (29/10/2026). As seções são TypeScript versionado ao lado do código que descrevem, como os tours: quem muda uma tela muda o manual no mesmo commit, o teste de cobertura exige uma seção para cada tela de `MODULES`, e a lista de causas sai da constante do domínio. Um manual no banco ou num `.md` solto envelheceria sem ninguém notar.
- **Índice no prompt, texto sob demanda.** Pôr o manual inteiro no prompt custaria uns 57 mil tokens por pergunta "fria" (cache de 5 minutos); o índice custa 2,6 mil e o texto só é pago quando consultado, em até 3 seções e 7.000 caracteres. A dúvida de uso custa uma ida a mais ao modelo; a pergunta sobre dados não paga nada do manual.
- **Busca determinística e local**, sem embeddings nem chamada extra ao modelo: normalização, radical de cinco letras, palavras comuns descartadas e peso por raridade. É o suficiente para o modelo chegar à seção certa em uma ou duas consultas, porque ele também tem o índice e pode pedir pelo id.
- **A tela da pessoa vai fora do cache.** O bloco "Tela em que a pessoa está agora" fica depois do `cache_control`, porque muda a cada pergunta e tem uma linha; antes dele, invalidaria o prefixo em cache a cada troca de aba.
- **Código vale mais que tour e doc** ao escrever o manual, e divergência vira registro aqui, não texto inventado.
- **Claudia geral numa rota própria, só para admin** (08/11/2026). A rota da obra (`/api/agente`) ficou como estava, para os demais perfis não mudarem; a geral (`/api/agente/geral`) não tem dossiê fixo no prompt e carrega cada obra e módulo só quando uma ferramenta pede, porque juntar todas as obras em cada pergunta pesaria megabytes e dólares.
- **Panorama com as mesmas contas da página** (08/11/2026). Em vez de uma conta própria (que divergiria do Dashboard geral na primeira pergunta), as etapas do `usePortfolio` foram repetidas no servidor com as mesmas funções puras, e os ajudantes e leitores que estavam presos ao hook e à rota foram movidos sem mudança de comportamento. O hook não foi reescrito (está em produção); a duplicação é só da orquestração, de umas cem linhas.
- **Assuntos no navegador** (regra 4 aprovada). Sem migração e sem guardar texto de pergunta no banco; o preço é perder os assuntos ao trocar de computador. Guardar no banco foi a alternativa oferecida e não escolhida.
- **Custo da pergunta geral fora da parte da obra** (regra 10). A parte por obra existe para uma obra não consumir o crédito das outras; uma pergunta que compara obras não é de nenhuma delas. O teto do mês e o limite da pessoa continuam valendo.

## Migração 0035 (criada em 27/10/2026; aplicada no takt-hub pelo usuário no mesmo dia)

`supabase/migrations/0035_agent.sql`, criada em 27/10/2026. **O usuário informou, ainda em 27/10, que a aplicou no Supabase `takt-hub` e definiu as variáveis na Vercel.** Isso não foi conferido pelo código: a máquina de desenvolvimento não tem a CLI do Supabase nem a da Vercel, e o `.env.local` ainda aponta para o projeto antigo (`fanktscgrprylqqnwjje`, que dá NXDOMAIN desde 08/10). A conferência fica para o primeiro uso logado: em **Configurações** (admin) a migração `0035_agent` deve aparecer como aplicada. Cria três tabelas, todas fora do snapshot, com RLS ligada sem políticas, `revoke` para `anon` e `authenticated` e **grant explícito para `service_role`** — no `takt-hub` a exposição automática de tabelas novas está desligada (ver 0033), e sem o grant a chave de serviço não lê nem grava:

- `agent_insights`: a última leitura por obra (`work_id` chave primária, `briefing_hash`, `markdown`, `model`, `generated_at`, `generated_by`, `cost_usd`).
- `agent_usage`: o livro-razão de cada chamada (`work_id`, `actor_id`, `month` no formato `YYYY-MM`, `kind` em `leitura` ou `pergunta`, `model`, `calls`, os quatro contadores de tokens, `cost_usd`), com índices por mês e obra e por mês e pessoa.
- `agent_user_settings`: `monthly_limit_usd` (nulo = só os tetos gerais valem) e `blocked`, por pessoa, com quem alterou e quando.

Ids de perfil ficam como `text`, igual a `updated_by` da 0024. A migração usa `if not exists` e **pode ser rodada de novo**; termina com `notify pgrst, 'reload schema'`.

**Como aplicar:**

1. No SQL Editor do projeto `takt-hub`, colar o conteúdo de `supabase/migrations/0035_agent.sql` e executar. O bootstrap `obra360-schema.sql` não deve ser rodado de novo num banco que já existe (ver `docs/go-live-curto-prazo.md`).
2. Conferir em **Configurações** (admin) que a migração `0035_agent` aparece como aplicada: a sonda é a tabela `agent_usage`.
3. Se o grant tiver ficado de fora por qualquer motivo, rodar à parte:

```sql
grant select, insert, update, delete on agent_insights to service_role;
grant select, insert, update, delete on agent_usage to service_role;
grant select, insert, update, delete on agent_user_settings to service_role;
notify pgrst, 'reload schema';
```

**Sem a migração:** a rota GET responde o dossiê e o radar com `migrationMissing: true`; leitura e pergunta respondem 503 pedindo a migração; a tela do admin mostra o aviso e a tela de migrações lista a 0035 como ausente (`critical: false`: nada além do agente para).

## Migração 0041 (criada em 08/11/2026; NÃO aplicada)

`supabase/migrations/0041_agent_global.sql`: `agent_usage.work_id` passa a aceitar nulo (pergunta da Claudia geral que não é de uma obra só) e cria a função `agent_usage_allows_general()` (só `service_role` executa), que é a sonda da tela de migrações em Configurações (`0041_agent_global`, `critical: false`). Pode ser rodada de novo; termina com `notify pgrst, 'reload schema'`. Fora do snapshot e do `commit_planning`. O bootstrap (`supabase/bootstrap/obra360-schema.sql`) foi regerado com ela.

**Sem a migração:** tudo funciona; a pergunta geral que leu várias obras é gravada na obra da tela (ou na primeira consultada), e a linha "Geral (várias obras)" não aparece no admin. **Não foi aplicada no `takt-hub`**: aplicar só com pedido do usuário.

## Validação (27/10/2026)

- **Testes automatizados:** `tests/agent-briefing.test.ts` (13 testes: resumos dos três níveis com valores calculados à mão, 18 achados esperados por id, severidade e itens, correlações, recorte por `levels`, hash estável, ordem, `namesPair`, obra sem dados), `tests/agent-cost.test.ts` (11 testes: `costOf`, `priceFor` por prefixo, `workBudgetOf`, as quatro recusas e o permitido em `budgetDecision`, apelidos e chaves em `agentConfigFromEnv`) e `tests/agent-tools.test.ts` (22 testes: apelidos, `resolveWeek`, as três listas, as três propostas com o que fica de fora, consulta e semana encerrada). A revisão dos testes achou dois desvios nas ferramentas, corrigidos no mesmo dia: `propor_apontar` travava a semana encerrada para o planejador (a planilha e o servidor não travam o apontamento) e `causeOf` escolhia a primeira causa que contivesse um trecho genérico ("falta" virava "Falta de equipamento"); agora o apontamento é livre para quem edita e o trecho ambíguo fica de fora com as candidatas.
- **Sequência do `ci.yml`, rodada localmente em 27/10/2026:** `npm run typecheck` sem erros; `npm run lint` com 0 erros (28 avisos pré-existentes em outros arquivos); `npm run format:check` limpo; `npm test` com 726 testes passando (46 novos); `npm run validate:migrations` OK com a 0035 no PGlite; `npm run build` OK, com as rotas `/api/agente`, `/api/admin/agente`, `/api/admin/agente/[userId]` e a página `/configuracoes/agente` na saída. O `test:e2e` (fumaça do login) não foi rodado nesta sessão.
- **Chamada contra a API real da Anthropic, em 27/10/2026**, com `node --import tsx scripts/agent-smoke.ts` (chave e `MODEL=SONNET5.5` do `.env.local`, obra de exemplo de `tests/fixtures/agent-planning.ts`, sem banco). O apelido virou `claude-sonnet-5-5`; o beta `server-side-fallback-2026-07-01`, `fallbacks: 'default'` e `output_config.effort` foram aceitos; o modelo que respondeu foi o pedido (sem substituto). Resultado:
  - **Leitura:** 9,5 s, 1 chamada, 26 tokens de entrada + 2.645 de escrita de cache + 1.231 de saída (raciocínio incluído), **US$ 0,02**. O texto seguiu as quatro seções do prompt, citou os achados certos (macro 70% contra 100%, PPC 25% na S42, Impermeabilização sem linha na S43, Alfa com 2 frentes para capacidade 1) e não inventou dado.
  - **Pergunta com edição** ("quais tarefas do plano de outubro deveriam estar na semana atual e não estão? leve o que ficou sem fazer na semana passada"): 7,8 s, **3 idas ao modelo** (listas e `propor_levar`), 2.510 de entrada + 4.747 de escrita de cache + **9.494 de leitura de cache** (o bloco do dossiê foi reaproveitado entre as idas) + 849 de saída, **US$ 0,03**. Gerou **uma proposta correta**: levar o Contrapiso apto 602 para a semana 43; não duplicou o Reboco apto 501 (já tinha linha na 43) e não levou a Pintura externa (sem apontamento), explicando os dois. Para a Impermeabilização pediu datas e confirmação da equipe antes de propor, em vez de criar a linha por conta própria.
  - **Total da dupla: US$ 0,05**, abaixo da reserva conferida antes de cada chamada (US$ 0,10 + US$ 0,08). O dossiê da obra de exemplo tem 4 mil caracteres; numa obra real com os três níveis cheios ele é maior, por isso a tabela de custo abaixo mantém a estimativa, a ser conferida com o livro-razão.
- **Não validado nesta data:** o painel e a tela do admin **no navegador, logado** (proposta aplicada e desfeita, 429 ao estourar um teto, limite e corte do admin, custo gravado em `agent_usage`). O `.env.local` aponta para o projeto Supabase antigo, então o teste logado tem de ser feito na produção ou depois de trocar o `.env.local` para o `takt-hub`.

## Validação (29/10/2026)

- **Testes automatizados:** `tests/agent-manual.test.ts` (11 testes): forma de toda seção (id único em kebab-case, título, resumo de 20 a 170 caracteres, 5 ou mais palavras-chave minúsculas, texto de 400 a 9.000 caracteres, `screen` conhecido); nenhum texto com caminho de código, rota de API ou nome de tabela; toda tela de `MODULES` mais `obras`, `configuracoes-gerais`, `geral` e `agente` com ao menos uma seção, e o índice listando todas (e com menos de 14 mil caracteres); busca pelo id exato e pelo id dentro de uma frase; cada seção achada pela maioria das próprias palavras-chave; perguntas reais ("o que é takt?", "como aponto Não com causa na planilha da semana?", "como gero o PDF da terminalidade só de um pavimento", "quanto custa usar a Claudia?") caindo na seção ou na tela certa, e perguntas vazias ou só de palavras comuns devolvendo nada; acentos e variações ("GLOSSÁRIO", "glossario", "propostas aplicadas"); `renderManual` cortando no limite com aviso; a ferramenta `consultar_manual` por id, por tema e sem casar (erro com o índice); a lista de causas inteira no manual do curto prazo; `screenBlock` e `isManualScreen`. `tests/agent-tools.test.ts` passou a esperar a sétima ferramenta.
- **Sequência do `ci.yml`, rodada localmente em 29/10/2026:** `typecheck` sem erros; `lint` com 0 erros (28 avisos pré-existentes); `format:check` limpo; `npm test` com **746 testes passando** (11 novos do manual); `validate:migrations` OK (nenhuma migração nova); `build` OK, com as rotas do agente na saída; `test:e2e` com 8 testes passando (build com as variáveis falsas do Supabase, como no CI).
- **Chamada contra a API real da Anthropic, em 29/10/2026**, com `node --import tsx scripts/agent-smoke.ts --apenas duvida` (Sonnet 5.5, obra de exemplo, tela `curto-prazo`, pergunta "Não estou conseguindo marcar uma tarefa como não feita nesta tela. Como eu faço, e por que a causa é obrigatória?"): 6,4 s, **2 idas ao modelo**, `consultar_manual` chamada uma vez, 1.899 tokens de entrada + 9.636 de escrita de cache + 9.636 de leitura de cache + 605 de saída, **US$ 0,04**. A resposta seguiu o manual: Status → "Não", linha rosa e célula "Escolha a causa", só então grava, aviso "N linhas marcadas como Não aguardam a causa", justificativa opcional, perfil de consulta não aponta, "Limpar" ou trocar o Status em vez de excluir a linha; e explicou a obrigatoriedade pelo Pareto do Fechamento, citando as causas da própria obra de exemplo (Falta de Mão de Obra e Falta de Material, 50% cada). Nenhum botão inventado.
- **Não validado nesta data:** o painel **no navegador, logado**, com uma dúvida de uso real e a tela enviada pelo painel (o `.env.local` segue no Supabase antigo); o custo real de uma dúvida numa obra com os três níveis cheios (o dossiê maior aumenta a escrita de cache); a leitura do manual por uma pessoa da obra, que é quem dirá se as seções estão claras.

## Validação (08/11/2026) — Claudia geral

- **Testes automatizados novos:** `tests/agent-global-tools.test.ts` (19: `resolveWork` por id, sigla, nome sem acento, fragmento e frase; ambíguo; vazio com e sem obra da tela; embrulho das ferramentas por obra com o prefixo e as obras lidas; propostas com a obra; período padrão do panorama; "todas" na terminalidade; obra indisponível; erro do carregador com `onError`), `tests/agent-module-reports.test.ts` (15: filtros sem acento, agrupamentos, datas, limite e aviso de corte, várias obras, números conferidos contra o `summarize` das duas telas), `tests/portfolio-compose.test.ts` (7: `composePortfolio` campo a campo contra a sequência do hook, mês por chave, últimas 4 semanas, quadros por acesso, fontes com erro, recorte de empreiteiro, `portfolioText` com uma linha por obra e dentro do limite com 90 obras), `tests/claudia-topics.test.ts` (16: assuntos, limite de 20, título, interrupção na recarga, histórico com a tela, leitura e gravação validadas, cota cheia), `tests/agent-global-chat.test.ts` (4: onde o custo é gravado, teto que vale, bloco de contexto e prompt) e `tests/markdown-render.test.ts` (3: a tabela simples que o renderizador das respostas passou a desenhar).
- **Sequência do `ci.yml`, rodada localmente em 08/11/2026:** `typecheck` sem erros; `lint` com 0 erros (34 avisos; os dois da janela são do mesmo padrão de leitura do navegador num efeito, aceito no projeto); `format:check` limpo; `npm test` com **1.196 testes passando** (antes da tabela do renderizador; com ela, 1.199); `validate:migrations` OK com a 0041 no PGlite; bootstrap regerado e validado (42 migrações); `build` OK, com `/api/agente/geral` na saída; `test:e2e` com 8 de 8.
- **API real da Anthropic, em 08/11/2026**, com `node --import tsx scripts/agent-smoke.ts --apenas geral` (Sonnet 5.5, obra de exemplo com carregador falso, tela "Dashboard geral", pergunta "Compare o PPC das obras nas últimas 4 semanas. Na obra pior, o que do plano do mês está atrasado e quantas pendências de terminalidade estão abertas?"): **6,6 s, 3 idas, US$ 0,05**; ferramentas `panorama_obras` → `listar_tarefas_mes` → `consultar_terminalidade`; selos "Panorama das obras", "Médio prazo · Residencial Horizonte", "Terminalidade · Residencial Horizonte"; custo atribuído à única obra lida. Ela disse que só há uma obra liberada (era o caso), citou a tarefa vencida com datas e percentual e informou que a terminalidade estava indisponível (o carregador falso devolve nulo), sem inventar número. Notou sozinha que o panorama contava 2 atrasadas e a lista do mês 1 (ver Próximas etapas).
- **Navegador, sem banco** (receita de QA: `next dev` na porta 3102, Supabase falso com perfil admin, Playwright respondendo `/api/planning`, `/api/planning/commands` com os comandos reais e `/api/agente/geral` com respostas simuladas): botão "Claudia ⌘J" na lista de obras; Ctrl+J abriu a janela sobre a página, sem fundo escuro; contexto "Lista de obras" e POST com `screen: "obras"`; resposta com os selos e a tabela; clique num cartão de obra (navegação do cliente) manteve a conversa, o contexto virou "Residencial Horizonte · Dashboard", apareceu o marcador e o histórico foi com "[Tela: Lista de obras] …"; proposta de outra tela aplicada pelo `execute` real (1 comando gravado, chip "Aplicada", aviso com a obra); "Ampliar"; lista de assuntos; "Minimizar" em pílula; recarregar a página voltou com a pílula e as duas perguntas; Esc fechou; celular (400 px) em tela cheia com a seta. Sem erro no console. Achado e corrigido no QA: o renderizador das respostas não desenhava tabela de markdown (aparecia com as barras); passou a desenhar.
- **Não validado nesta data:** o uso **logado em produção** com dados reais (tempo e custo do panorama com a terminalidade de todas as obras, a resposta com várias obras de verdade, o custo gravado no livro-razão); a migração 0041 aplicada; o tour (o passo do botão foi reescrito, mas não há passos dentro da janela, porque ela só existe aberta).

## Divergências entre documentação e código encontradas em 29/10/2026

Ao escrever o manual a partir do código, os agentes encontraram afirmações da documentação e dos tours que o código não confirma. O manual seguiu o código. O que era só texto foi corrigido no `README.md` em 29/10/2026 (marcado "corrigido aqui"); o resto fica aqui como pendência:

- **README, curto prazo:** dizia "lista fechada de 17 itens" de causas; `NON_FULFILLMENT_CAUSES` tem 21 (entraram "Mudança de Planejamento", "Mudança do método executivo", "Causa não informada" e, em 28/10, "Falha de Gestão da Construtora"). Corrigido. Dizia que a ordem padrão da planilha agrupa por empresa; o código usa a ordem de inclusão, e "Organizar por empresa" é um botão. Corrigido.
- **README, Prevision:** dizia que atividades que atravessam períodos não são cortadas; o código divide em fatias proporcionais aos dias de cada vagão ("Adicionar N fatias"). Corrigido.
- **README, Funcionalidades:** "Lançamento datado de percentual executado" — o comando `record_progress` existe no servidor e grava `progress_entries`, mas **nenhuma tela o chama**: o progresso da atividade do vagão é alterado por "Editar" → "Atualizar atividade" (`update_activity`), sem lançamento datado. O mesmo vale para `link_activities`/`unlink_activities`, `set_activity_note` e `assign_team`: existem como comandos, sem botão em tela nenhuma. O manual não os cita. **Pendência de produto:** decidir se esses comandos ganham tela ou saem da lista de funcionalidades.
- **docs/planejamento-tres-niveis.md, 08/10:** dizia que `record_fulfillment` é recusado em semana encerrada; a seção de 09/10 e o código dizem que apontar é livre. O manual segue o código.
- **docs/login-google.md:** fala em botão "Entrar com Google" e tela "Acesso ao sistema"; a tela mostra "Continuar com o Google" e "Entrar no Obra 360". Lista a mensagem "Perfil não provisionado. Contate o gestor", que não existe no código atual. Pendência de documentação.
- **README e tour da lista de obras:** "Abrir uma obra leva à aba 1"; no código, admin (e `DEVELOPER_EMAILS`) abre na aba 1 e todos os demais na aba 4, mesmo com outros módulos liberados. O tour de Configurações diz "Takt por obra — só quem desenvolve vê", mas todo admin vê (`hasDeveloperAccess`).
- **Tours do curto prazo:** títulos de passos ainda dizem "Levar p/ próxima" e "Limpar apontamento"; na tela são "Levar ›", "Levar de novo" e "Limpar" (26/10). A faixa da semana anterior ainda diz "Levar p/ próxima" no próprio código. O cartão do celular não tem a alça de arrastar que o tour cita de forma genérica.
- **docs/planejamento-tres-niveis.md, 08/10, PDF do curto prazo:** dizia que o PDF ignora os filtros; a janela pré-seleciona os empreiteiros a partir do filtro da coluna Empresa.
- **Tour da federação:** "cada disciplina tem uma cor fixa, a mesma em qualquer versão ou composição"; a cor vem do id do modelo e colisões são resolvidas pelo próximo tom livre, então pode variar entre composições. A busca de elementos também casa pavimento e nome do modelo, não só nome, classe e GlobalId. `docs/ifc-federacao.md` fala em "Recarregar conjunto"; o botão é "Carregar conjunto". A ajuda da tela de IFC diz que o federado reúne "a versão atual" de cada modelo; qualquer versão pode ser escolhida.
- **Tour dos vagões:** "Vagão anterior" lista o último vagão de cada sequência da obra, e escolher um de outra sequência dá "O período deve começar após o predecessor da mesma sequência". Qualquer alteração de atividade em vagão terminal (não só redução de progresso) exige gestor/admin e justificativa de reabertura.
- **Lista de obras:** não há botão para desativar, excluir ou pesquisar obra (`Work.active` existe, sempre `true` no cadastro). O pedido de acesso não manda e-mail a ninguém.
- **Longo prazo, texto da própria tela:** a ajuda "?" da Linha de Balanço dos vagões (`line-of-balance.tsx`) diz "subsolo embaixo, cobertura em cima", mas o código desenha o local mais baixo no alto e é "Inverter locais" que põe a cobertura em cima (o tour está certo). **Pendência:** corrigir a `HelpNote`. O botão "Criar pendência para esta tarefa", no diálogo da barra, cria uma **restrição** (vai para o módulo de restrições), com o nome anterior à troca de vocabulário de 25/09. O Planejador e a visão de vagões têm **duas** linhas de base distintas (fotos dos serviços do plano × fotos dos vagões e atividades da obra); README e tour falavam em "linhas de base" sem distinguir. A data mínima de um serviço é empurrada por mudança em predecessoras, faixa de pavimentos, duração, durações por pavimento e ritmo (o tour cita só predecessoras).
- **Médio prazo:** `docs/planejamento-tres-niveis.md` (etapa 4) diz "Inserir tarefa acima da selecionada" e "linha verde de hoje"; o código insere **abaixo** (desde 14/10) e a linha de hoje é âmbar. A seção "Linha de base" sem base diz na tela 'Use "Criar linha de base"', mas o botão se chama "Definir linha de base". **Pendência:** corrigir esse texto da tela. O indicador de restrição tem três tons (semiflexível azul, inflexível vermelho, "O mais tarde possível" cinza), não só vermelho como diz o tour. Não há campo na tela para o `activityId` da linha do plano que o README cita, nem botão para excluir plano (`delete_plan`) ou linha de base. O botão "Novo cronograma do mês" aparece para o perfil de consulta quando a obra não tem cronograma; só o servidor recusa.
- **Terminalidade:** tours e doc falam em "quem edita" e "quem só acompanha"; no código a única distinção é consulta × todos os demais (planejador, gestor e admin têm os mesmos poderes). O tour da aba 5 diz que "Reabrir" pede confirmação; no modo de campo ele enfileira direto. A regra do servidor "Reabra a pendência antes de apagar a última foto da correção" nunca é acionada pela tela, porque as fotos da correção não têm botão de excluir. O limite é 10 fotos por pendência (problema mais correção), com uma vaga reservada à correção enquanto aberta; o tour não cita. "Salvar e cadastrar outra" mantém também apartamento e terceiro (não só local, tipo, data e responsáveis) e guarda pavimento, apartamento, tipo e terceiro no navegador para a próxima abertura. Não há tempo/clima no PDF da terminalidade (só nos do curto prazo).

## Divergências entre documentação e código encontradas em 08/11/2026

Anotadas pelos agentes ao montar a Claudia geral; nenhuma foi corrigida no código, exceto onde dito:

- **`listar_servicos_macro`** se descreve como "plano de longo prazo (Linha de Balanço)", mas lê o documento do Planejador; desde 04/11 a visão padrão "Linha de Balanço" da aba 1 é a de serviço por local, que só `consultar_lob` (Claudia geral) lê. O dossiê (`buildBriefing`) tem o mesmo título. Na Claudia geral a descrição foi esclarecida; na da obra ficou a antiga. ~~**Pendência:** a Claudia da obra ler a Linha de Balanço nova.~~ Resolvida em 01/12/2026: ver "Longo prazo pela Linha de Balanço (01/12/2026)".
- **PPC arredondado para baixo no Dashboard geral:** a página calcula `(cumpridos / previstos) × 100`, e 23/40 dá 57,4999…, que vira 57% em vez de 58%. Já é assim em produção, e o panorama repete o número. A correção seria `cumpridos × 100 / previstos` em `aggregate.ts`/`period-views.ts`.
- **`docs/dashboard.md`** diz que longo prazo e terminalidade ficam escondidos quando a rota responde 403; a rota só dá 403 sem perfil, e sem o módulo responde 200 com `longTermAccess: false` ou sem terminalidade.
- **Tipos de segurança no panorama:** a página guarda só os 6 primeiros (`SAFETY_TYPES_SHOWN`); o texto do panorama também.
- **Terminalidade sem "média de dias para resolver" nem "abertas há mais de 7 dias" na tela:** o relatório da Claudia mostra os dois, com a conta do quadro da aba 0 e da aba 6, para os módulos ficarem comparáveis.
- **"TST" da segurança é quem lançou** (`createdBy`), não uma coluna: admins também lançam. O relatório diz o nome do perfil, como o "Apontado por" da tela.
- **Curto prazo sem conferência de nível nas ferramentas (corrigido em 08/11/2026):** `listar_semana`, `propor_levar`, `propor_criar_linhas` e `propor_apontar` liam e propunham linhas da planilha sem olhar `levels`, porque o curto prazo era aberto a todos. No mesmo dia ele passou a ser liberado por pessoa, e a revisão do trabalho simultâneo achou a brecha: quem não tinha o módulo ainda leria a planilha pelo painel da Claudia. `runAgentTool` (`agent-tools.ts`) agora recusa as quatro sem o nível `curto` ("O curto prazo não está liberado para esta pessoa."), como já fazia com o médio e o longo prazo; o dossiê já respeitava o nível. A Claudia geral não muda: é só do admin, que tem todos os níveis. Teste em `tests/agent-tools.test.ts`.
- **Manual:** o índice está com 13.801 de 14.000 caracteres do teste; a próxima seção nova exige encurtar resumos. Os textos do manual que diziam que a assistente só abre dentro da obra (`dashboard-geral.ts`, `geral.ts`, `acesso-configuracoes.ts`) foram corrigidos em 08/11/2026, e a ajuda de Configurações → Agente de IA ganhou o parágrafo "Geral (várias obras)".

## Sugestão de vínculo dos custos (16/11/2026)

Primeiro uso da Claudia fora do chat com resposta estruturada: na visão Custos do longo prazo, "Sugerir com a Claudia" propõe o pacote de serviço de cada item do orçamento sem pacote. Segue o mesmo desenho das propostas do chat: o modelo não grava, a sugestão entra no rascunho da tela e só o "Salvar" do engenheiro grava.

- Rota `POST /api/lob/costs/suggest` (até 300 itens por chamada; a tela manda os lotes em sequência). Entram só id, código e descrição; o valor em reais nunca é enviado.
- `suggestCostLinks` em `src/infrastructure/agent/chat.ts`: saída estruturada (`output_config.format` com esquema JSON), `effort` baixo, lista de pacotes no prompt do sistema com cache. `parseCostLinks` valida a resposta (índices fora da lista são descartados, confiança desconhecida vira baixa, item ligado a dois pacotes fica sem pacote).
- Teto: mesma conferência da Claudia da obra (`loadLedger`, `budgetState` e `budgetDecision`, agora em `src/infrastructure/agent/budget.ts`); o uso é gravado como `pergunta`, inclusive quando a resposta veio e não serviu. Sem migração.
- Medido em 16/11/2026 com dados fictícios (24 itens, 12 pacotes): US$ 0,008 e 3,5 s no Sonnet 5.5, com os vínculos corretos. Com o orçamento real de uma obra ainda não foi medido.

## Custo estimado

Preços por milhão de tokens (`MODEL_PRICES`) e custo por chamada, estimado para o tamanho típico do dossiê de uma obra mais as ferramentas:

| Modelo | Entrada | Saída | Leitura da obra | Pergunta com edição |
| --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` (padrão) | US$ 2 | US$ 10 | ~US$ 0,05 (medido US$ 0,02 na obra de exemplo) | ~US$ 0,06 (medido US$ 0,03) |
| `claude-opus-5-5` | US$ 4 | US$ 20 | ~US$ 0,10 | ~US$ 0,12 |
| `claude-haiku-5-5` | US$ 0,10 | US$ 0,50 | bem abaixo do Sonnet; não medido | não medido |

Escrita de cache custa 1,25× a entrada e leitura de cache 10% (US$ 0,20 no Sonnet e no Opus). O cache de prompt no bloco do dossiê é o que mantém a pergunta perto do custo da leitura.

**Efeito do manual (29/10/2026):** o prefixo em cache da pergunta (prompt do sistema com o índice, sete ferramentas e o dossiê) passou de cerca de 4,7 mil para **9,6 mil tokens** na obra de exemplo. Escrevê-lo no cache custa US$ 0,024 (uma vez a cada 5 minutos de conversa sobre a mesma obra); relê-lo, US$ 0,002 por ida. Uma dúvida de uso mediu **US$ 0,04** (duas idas, uma consulta ao manual); a pergunta com edição deve subir de US$ 0,03 para perto de US$ 0,04 "a frio". Na conta do orçamento, 60 perguntas por mês a US$ 0,04 são US$ 2,40 em vez de US$ 3,60 estimados antes com folga; o total segue perto de US$ 10 por mês. `ESTIMATED_CALL_USD.pergunta` (0,08) continua acima do medido.

**Conta do orçamento no Sonnet 5.5:** 6 obras × 22 leituras por mês (uma por dia útil, só quando os dados mudam) × US$ 0,05 = US$ 6,60; 60 perguntas por mês (dez por obra) × US$ 0,06 = US$ 3,60; **total perto de US$ 10/mês**, metade do teto de US$ 20. No Opus o mesmo uso dobra e chega ao teto. A reserva conferida antes de cada chamada (US$ 0,10 por leitura, US$ 0,08 por pergunta) é propositalmente maior que a estimativa. O teste de fumaça (`scripts/agent-smoke.ts`, cerca de US$ 0,05 por execução) é o jeito de medir de novo depois de trocar de modelo.

Os limites por padrão, com seis obras ativas: teto US$ 20,00; parte de cada obra US$ 5,00; limite por pessoa sem valor.

## Panorama: último lançamento e descrição completa (23/11/2026)

**O problema.** Um administrador perguntou à Claudia geral "qual foi a última vez que cada obra preencheu o histograma?" e ela respondeu que nenhuma ferramenta lia o histograma. O dado existia: `HeadcountBlock.lastDay` (o último dia lançado até o fim do período, lido do banco por obra) já chegava ao servidor da Claudia desde 12/11/2026. Duas falhas somadas escondiam isso:

1. `portfolioText` (`headcountText` e `productionText`) não escrevia `lastDay`;
2. a descrição de `panorama_obras`, o prompt do sistema (`globalSystemText`) e a seção `agente-claudia-geral` do manual ainda listavam só os seis quadros de 08/11/2026, sem Linha de Balanço/legalização, Quadro de Restrições, histograma, produtividade e checklist, que o texto do panorama já trazia. O modelo concluiu que não tinha a leitura e não chamou a ferramenta.

**O que mudou.**

- `src/modules/dashboard/portfolio/portfolio-text.ts`: histograma e produtividade ganham "último lançamento em DD/MM/AAAA", também na versão curta (a obra parada é a que tem zero dia no período, e é dela que se pergunta).
- `src/application/use-cases/agent-global-tools.ts`: a descrição de `panorama_obras` cita os cinco quadros de controles, diz que ela é a única ferramenta que lê histograma, produtividade, checklist e legalização, e que serve também para uma obra só.
- `src/infrastructure/agent/chat.ts`: o prompt da Claudia geral lista esses módulos, explica o que o panorama traz deles e manda dar o número do panorama e apontar a aba quando pedirem o detalhe linha a linha.
- Manual: `agente-claudia-geral` (o que ela lê, exemplos e palavras-chave), `histograma-visao-geral` e a seção da produtividade (onde ver o último lançamento de cada obra).
- Teste: `tests/dashboard-portfolio-extras.test.ts` confere a data no texto.

**Validação.** `npm test`, `tsc`, ESLint e Prettier (ver o commit). **Não validado:** a mesma pergunta refeita em produção, logado, com a API real.

**Limite conhecido.** `lastDay` é o último lançamento **até o fim do período** pedido; no padrão (até hoje) é o último lançamento da obra. Obra que nunca lançou sai como "sem dado".

### Levantamento: o que a base da Claudia ainda não cobre (23/11/2026)

Conferido no código nesta data. A tabela é o retrato de antes da segunda entrega, descrita logo abaixo.

**Dados que o sistema tem e nenhuma ferramenta entrega**

| Módulo | O que ela lê hoje | O que falta |
| --- | --- | --- |
| Histograma (2.2) | Panorama: efetivo médio, dias lançados, dias que faltaram, pico, % empreiteiros, último lançamento | Efetivo de um dia, por empresa e por função. As 5 maiores empresas já vêm no bloco (`companies`) e não são escritas |
| Produtividade (2.3) | Panorama: dias lançados, % medido, homens-dia, último lançamento; serviços em mais de uma obra | Serviços de uma obra só (o bloco traz até 12 em `services`, não escritos) e as linhas do dia |
| Checklist de equipamentos (3.2) | Panorama: vencidos hoje, inspeções e não conformidades do período | Quais equipamentos estão vencidos (`pendingList`, não escrito), as não conformidades item a item e a tratativa do TST |
| Quadro de Restrições (1.4) | Panorama: em aberto, vencidos, começo atrasado, concluídos/criados; responsáveis somando as obras | A lista de cards (título, responsável, entrega, conversa, checklists). `consultar_vagoes` lê as restrições **dos vagões**, que são outro cadastro; por coluna e por responsável da obra já vêm no bloco (`byStatus`, `byResponsible`) e não são escritos |
| Legalização (1.1) | Panorama: marcos feitos, tarefas atrasadas, próximo marco | Entrega contratual × prevista e dias de atraso (`deliveryDate`, `forecast`, `lateDays`, não escritos) e as tarefas do Gantt |
| Médio prazo (1.2) | `listar_tarefas_mes`: tarefas folha do plano vivo | Escolher entre os vários cronogramas do mesmo mês (16/11), recursos extras da tarefa (17/11), Curva S e Gantt de controle (23/11) |
| Acessos | Nada (declarado no manual) | Quem entrou, em quais módulos e por quanto tempo (aba "Acessos" do Dashboard geral, só admin) |

**Manual** (as duas primeiras lacunas foram fechadas na segunda entrega)

- **Entrada pelo Portal Inteligência** (login único da ATR, 21/11/2026): a seção de login só descreve "Continuar com o Google". Falta dizer que quem vem do Portal entra sem escolher a conta.
- **Claudia da obra** (não admin): o prompt e o manual dela não mudaram; ela continua sem ler os controles (histograma, produtividade, checklist, Quadro de Restrições), e o manual não lista esses quatro entre o que ela não lê.
- As demais entregas de 12 a 23/11/2026 (menu numerado, Quadro de Restrições, contas externas, liberação "Concluir apontamentos", aba Acessos, médio prazo de 16 a 23/11, checklist de 16 a 23/11, quadro de segurança do Dashboard geral, retorno do Jorge) têm texto no manual; a conferência foi por palavra-chave de cada entrega, não por leitura integral das seções.

**Regra de trabalho (pedido do usuário em 23/11/2026).** Toda mudança no sistema atualiza, no mesmo commit, o manual (`src/modules/agente/manual/`), as descrições das ferramentas e o texto que elas entregam.

### Segunda entrega do levantamento: detalhe no panorama e lacunas do manual (23/11/2026)

**Detalhe dos controles com até três obras.** `portfolioText` passou a escrever o que os blocos já traziam e ficava de fora, quando o comparativo tem até `DETAIL_MAX_WORKS` (3) obras e o texto sai na versão completa:

- histograma: homens-dia do período e as 5 empresas com mais homens-dia (média nos dias em que esteve; marca "própria");
- produtividade: até 8 serviços medidos com mais homens-dia, com a produção por homem-dia, a quantidade e a unidade;
- checklist de equipamentos: inspeções com não conformidade e os equipamentos que faltam hoje (até 6, como o bloco entrega), com a frequência e o checklist;
- Quadro de Restrições: cards por coluna (A fazer, Fazendo, Pausado), cancelados no período e os responsáveis com mais cards em aberto;
- legalização: tarefas concluídas e a entrega contratual × prevista, com os dias úteis de atraso ou folga.

Com mais de três obras o detalhe não sai: ele empurraria o comparativo de todas as obras para além dos 10 mil caracteres e o texto cairia na versão curta, perdendo o que já tinha. A descrição de `panorama_obras` e o prompt dizem isso ao modelo ("para perguntas de detalhe, chame só com as obras em questão"); um teste amarra o "até 3 obras" da descrição à constante. Continua sem valor em reais.

**Manual.**

- `acesso-entrar-sair`: seção "Entrar pelo Portal Inteligência" (entra direto, mesmas regras de cadastro, link de poucos minutos e de uso único, outra conta aberta no navegador). `acesso-erros-pedido`: tabela com as oito mensagens da entrada pelo Portal (`MENSAGENS_PORTAL`). Escrito a partir do código do Obra 360; a tela do Portal em si não foi vista, então o manual não descreve onde clicar lá.
- `agente` (Claudia da obra): lista o que ela não lê, agora com Quadro de Restrições, histograma, produtividade, checklist, legalização e a Linha de Balanço por serviço × local.
- `agente-claudia-geral`, `histograma-visao-geral` e produtividade: o que vem a mais com até três obras.

**Validação.** `tests/dashboard-portfolio-extras.test.ts` (uma obra: empresas, equipamento vencido e colunas no texto; quatro obras: sem o detalhe, com o último lançamento), mais a sequência do CI. **Não validado:** pergunta real em produção, logado; o tamanho do texto com três obras reais cheias (se passar de 10 mil caracteres, cai na versão curta, sem o detalhe).

**Continua em aberto do levantamento:** lista de cards do Quadro de Restrições, efetivo por dia e por função, itens e tratativa das inspeções do checklist, tarefas do Gantt de legalização, os vários cronogramas do mês no médio prazo e a aba Acessos.

## Restrições pelo chat (24/11/2026)

Pedido do usuário: "quero que a Claudia consiga cadastrar restrições com base no chat direto do curto, médio ou longo prazo. Ela deve, antes de cadastrar, consultar se existe algo, para evitar duplicadas."

**Comportamento entregue.** Na conversa da Claudia (gaveta da obra e janela geral do admin), em qualquer tela, a pessoa relata o que trava um serviço e pede a restrição. A Claudia consulta o Quadro de Restrições (aba 1.4), responde "já existe" quando há card em aberto do mesmo assunto, e só então monta uma proposta com o chip "Restrição". O clique em "Aplicar" cria os cards em "A fazer".

- **Ferramentas novas** (`src/application/use-cases/agent-restriction-tools.ts`): `listar_restricoes` (cards em aberto ou todos, com `busca` por assunto; apelidos `r:…`) e `propor_restricoes` (até 20 itens: título, descrição, tarefa do plano do mês `t:…` ou serviço da Linha de Balanço pelo nome, entrega, tempo de execução, responsável). Entram na Claudia da obra e, com `obra`, na Claudia geral.
- **Duplicadas, em duas camadas.** O prompt manda chamar `listar_restricoes` antes de propor. E a própria `propor_restricoes` confere de novo, sem depender do modelo: título igual ao de um card em aberto (sem acento, caixa e artigos) fica sempre de fora; título parecido (`titleSimilarity` ≥ 0,6: radicais em comum, com número diferente contando como outro lugar) só entra com `criar_mesmo_parecida`, que o prompt reserva para depois de a pessoa confirmar; mesma tarefa ou serviço de origem com título próximo também conta como parecido; itens repetidos na mesma proposta são barrados. Card concluído ou cancelado não bloqueia.
- **Ela continua sem gravar.** A proposta leva `pendingCommands` (comandos `create_card` do quadro) e `commands` vazio. A tela manda cada um a `POST /api/pendencias/commands`, a mesma rota do botão "Nova restrição": módulo liberado, responsável com acesso à obra, origem existente, entrega recalculada da origem, linha "criou a pendência" e e-mail ao responsável. Não há "Desfazer": o card se exclui no quadro.
- **Ligação.** Tarefa do plano vivo mais recente do mês (não aceita tarefa-resumo) ou serviço da Linha de Balanço com bloco lançado: a entrega é a véspera útil do início. Sem ligação, a restrição é avulsa e exige a data; se a pessoa não disser, a Claudia pergunta. Responsável padrão: quem pediu. Tempo de execução padrão: 0.
- **Acesso.** O quadro é lido só quando uma das duas ferramentas é chamada (`src/infrastructure/agent/restrictions.ts`), e só para quem tem o módulo `restricoes`; sem ele, a ferramenta responde que o quadro não está liberado. Perfil de consulta também aplica esta proposta, como no quadro (regra 1 da lista de pendência).
- **Tela.** `ProposalCardView` ganhou o chip "Restrição"; `runProposalStep` grava os passos da proposta (planejamento e quadro); aplicar dispara `obra360:restricoes-mudaram`, e a tela do quadro, se aberta, relê.

**Decisões.** Sem tipo de origem novo: restrição vinda do curto prazo nasce avulsa, com a linha da semana citada na descrição (o quadro só liga a médio e longo prazo, e mudar isso pediria migração). A Claudia só cria; mover, editar, comentar e concluir ficam no quadro. Sem migração.

**Validação (24/11/2026).** `tests/agent-restriction-tools.test.ts` (12 testes: listagem, busca, acesso, avulsa, ligada, duplicada igual e parecida, confirmação, repetição na proposta, responsável ambíguo, limite, e o comando passando pelo `planPendingCommand` real). Sequência do CI verde. Teste real com o modelo (`node --import tsx scripts/agent-smoke.ts --apenas restricao`, Sonnet 5.5, quadro de mentira): na restrição repetida ela chamou `listar_restricoes`, mostrou o card existente e não propôs; na nova, chamou `listar_restricoes` e depois `propor_restricoes`, com o comando correto. Custo: US$ 0,02 a 0,05 por pergunta.

**Não verificado.** O clique em "Aplicar" no navegador com o banco real (a gravação usa a rota do quadro, já em produção, mas o caminho da tela não foi exercitado logado) e o e-mail ao responsável a partir de uma proposta.

## Manual: entrada só pelo Portal (01/12/2026)

Com a saída do login próprio ([Entrada só pelo Portal Inteligência](login-portal.md)), o manual mudou junto:

- `acesso-entrar-sair`: entrar é pelo cartão do Obra 360 no Portal; a volta para a página pedida; o primeiro acesso como consulta sem obra (caminho B), que aparece em "Aguardando liberação"; "Sair do sistema" volta ao Portal; senha e liberação são do Portal.
- `acesso-erros-pedido`: virou "Mensagens de erro na entrada e como pedir acesso". Saíram as mensagens do Google e o formulário "Solicitar acesso"; ficou a tabela da página "Não foi possível entrar no Obra 360" e o pedido pelo Portal.
- `configuracoes-usuarios-acessos`: "Pedidos de acesso" deu lugar a "Aguardando liberação"; o cadastro avisa que a pessoa entra pelo Portal; excluir o perfil não tira o acesso se o Portal continuar liberando.
- `geral`: endereço oficial (`obra360.atrincorporadora.com.br`) e a entrada pelo Portal.
- Tour de Configurações: os passos dos pedidos de acesso viraram um passo "Aguardando liberação".

## Longo prazo pela Linha de Balanço (01/12/2026)

**O problema.** Pedido do usuário depois de uma conversa no Tauá: a Claudia foi cadastrar a restrição "Contratar mão de obra de elétrica" e respondeu que "a obra não tem plano de longo prazo, então não há serviço de instalações elétricas na Linha de Balanço". O Tauá tem a Linha de Balanço do Prevision (58 serviços, 590 blocos, gravada em 23/11/2026), com o primeiro serviço de elétrica, "ELE - Infra de teto", começando em 22/06/2027. Duas leituras levavam ao erro:

1. `listar_servicos_macro` lia só o documento do Planejador (`long_term_plans`), vazio no Tauá, e respondia "A obra não tem plano de longo prazo preenchido".
2. O dossiê (`buildBriefing`), que vai no prompt, dizia "Sem plano de longo prazo preenchido no sistema" e punha no radar o achado "Sem plano de longo prazo", olhando também só o Planejador.

A Claudia geral tinha `consultar_lob`, mas a lista de serviços que serve para ligar uma restrição não saía em nenhuma ferramenta: o modelo só a via na mensagem de erro de `propor_restricoes`.

**O que mudou** (sem migração):

- `src/domain/lob-agent-summary.ts` (novo, puro): `lobAgentSummary(lob, hoje)` resume a Linha de Balanço: serviços com bloco, pelo início do primeiro bloco (a mesma ordem e o mesmo início que o formulário do Quadro de Restrições usa, `pendingSourceOptions`), com equipe, quantidade de blocos, início, fim (último dia útil pelo calendário da obra), local do primeiro bloco, medido (medição fechada mais recente até hoje), previsto para hoje e blocos atrasados; avanço da obra no peso da aba (custo ou duração, `lobWeights`), última medição fechada, medição aberta e os serviços cadastrados sem bloco.
- `listar_servicos_macro` (`agent-tools.ts`): pelo laço do modelo (`runAgentToolAsync`), lê a Linha de Balanço pelo carregador `ToolContext.lob` e devolve primeiro a tabela "serviço | equipe | locais | início | fim | 1º local | medido | previsto hoje | situação", com a frase "use em `servico` o nome exatamente como abaixo", e depois o Planejador (ou "não preenchido nesta obra"). Só diz "A obra não tem longo prazo lançado" quando não há bloco nem Planejador. Se a leitura falhar, responde com erro "não foi possível ler agora" e manda não concluir que a obra não tem o serviço. O caminho síncrono (`runAgentTool`) continua só com o Planejador. A descrição da ferramenta manda usá-la antes de dizer que a obra não tem longo prazo ou que um serviço não existe nele.
- Dossiê (`agent-briefing.ts`): `BriefingInput` ganhou `lob` e `lobUnread`. O título do longo prazo virou "Longo prazo (Linha de Balanço, plano do Planejador e vagões)"; entra uma linha com a Linha de Balanço (serviços, locais, blocos, período, medido × previsto, última medição, blocos atrasados) e o Planejador vem identificado como tal. O achado "Sem plano de longo prazo" só sai quando não há bloco na Linha de Balanço nem Planejador; se a leitura falhou, o dossiê diz que não leu, sem o achado.
- Rota da Claudia da obra (`/api/agente`): `loadContext` lê a Linha de Balanço (`loadLob`) junto com o snapshot, só para quem tem o longo prazo liberado (tabelas ausentes = `null`; outra falha é registrada e o dossiê segue sem ela), e entrega a mesma leitura à ferramenta. Isso acrescenta a leitura das tabelas `lob_*` ao abrir o painel.
- Claudia geral (`global-data.ts`): o carregador da Linha de Balanço (`lobOf`, o mesmo recorte de acesso de `consultar_lob`) passou a servir também o `ToolContext.lob` de cada obra (lido só quando `listar_servicos_macro` pede) e o dossiê de `resumo_obra`. A nota da ferramenta na geral (`MACRO_NOTE`) agora manda ao `consultar_lob` só para IDP, atrasos com motivo, medições e histórico; a descrição de `consultar_lob` aponta para `listar_servicos_macro` quando o que se quer é a lista de serviços com datas.
- Restrições: a descrição de `propor_restricoes` e do campo `servico` pedem o nome exato de `listar_servicos_macro`; quando a pessoa não diz o que a restrição trava, mas o assunto aponta para um serviço (contratação de elétrica, compra de esquadrias), a Claudia procura o primeiro serviço ou tarefa do assunto (as siglas ajudam: ELE, HID, ESQ, ALV) e sugere a ligação, com a entrega que resulta dela, antes de propor. O prompt da Claudia da obra diz o mesmo. O prompt da geral (`globalSystemText`) não foi mexido, porque o trabalho da FVS ainda sem publicar altera as mesmas linhas; a geral recebe a orientação pelas descrições das ferramentas, que são as mesmas.
- Manual (`agente`): "O que ela lê" passou a citar a Linha de Balanço; a conversa ganhou o exemplo "Quando começa o primeiro serviço de elétrica na Linha de Balanço?"; a ligação de restrições explica a sugestão do primeiro serviço do assunto.

**Validação.** Testes novos em `tests/agent-tools.test.ts` (tabela da Linha de Balanço, ordem por início, serviço sem bloco, obra só com Linha de Balanço, sem nada, indisponível, falha de leitura, recusa sem o longo prazo sem ler), `tests/agent-briefing.test.ts` (dossiê com Linha de Balanço sem o achado, leitura falha, sem bloco nem Planejador, nível não liberado) e `tests/agent-global-tools.test.ts` (a lista na geral, prefixada pela obra). Conferido com os dados reais do Tauá (leitura só): 58 serviços, 37 locais, 590 blocos, de 22/06/2026 a 09/05/2029, medição nº 1 de 23/11/2026; "ELE - Infra de teto" com início em 22/06/2027 no Mezanino Subsolo; a lista tem cerca de 6 mil caracteres.

**Em produção:** publicado como **V1.8.3** em `067ead944b72` (01/12/2026), CI e imagem com sucesso, sem migração.

**Pendências.** Conferir logado, no Tauá, a conversa da contratação de elétrica. O quadro "avanço físico do longo prazo" do Dashboard geral e o panorama seguem lendo o Planejador e dizem "Sem plano de longo prazo nesta obra" para obra só com Linha de Balanço (a Linha de Balanço aparece lá no quadro do IDP); não foi mexido aqui.

## Lista de presença na Claudia geral (03/12/2026)

**Situação:** publicado em 04/12/2026 na V1.17.1 (`f21eb27c7311`), com a migração 0066 aplicada. Ainda sem uso logado.

Pela premissa de 01/12/2026 (todo dado que existe vai aos dashboards, ao PDF e à Claudia), a lista de presença do Histograma (aba 2.2, hoje 3.2; migração 0066) entrou na Claudia geral junto com os dashboards. As regras e as contas estão em `docs/dashboard.md`, seção "Lista de presença nos dashboards, no PDF e na Claudia". Não há migração nova e nada disso grava.

- **Ferramenta `consultar_lista_presenca`** (`src/application/use-cases/agent-presence-report.ts`, despachada em `agent-global-tools.ts` pelo `runModuleTool`, como a FVS). Recebe `obra` (nome, sigla, id ou "todas"), `de` e `ate` (AAAA-MM-DD). Sem período, valem as 4 últimas semanas (da segunda-feira de 3 semanas atrás até hoje). O máximo é 366 dias, e o período é conferido antes de ler.
  - Uma obra sai com tudo: listas por dia e turno, dias úteis sem lista, presentes por dia, marcas por dia e por empresa, quem trabalhou bloqueado (com os dias e o motivo), marcas trocadas à mão (de/para, motivo, quem marcou), contagem por almoxarife, listas do grupo e pessoas a conferir, rascunhos e e-mails à SST.
  - Se o texto passar de 11.500 caracteres, as listas são cortadas em 80, 40, 20, 10 e 5 linhas. Se nem assim couber, sai só o resumo, com o pedido de um período menor.
  - Com "todas", sai a linha de resumo de cada obra e a soma, sem nomes.
  - As contas são as mesmas da aba 0 e do Dashboard geral (`buildPresenceBlock`). Não há CPF, porque os dados não têm.
- **Carregador** (`presence`, em `global-data.ts`): lê só obra a que a pessoa tem acesso (`guard`) e só se o histograma estiver liberado para ela (`hasSectionAccess('histograma')`). Sem o histograma, devolve `null` e a resposta é "Lista de presença ainda não está disponível no sistema", o mesmo texto do módulo fora do ar. Assim, os nomes só saem para quem vê o histograma da obra. Sem a migração 0066, o módulo fica indisponível (`PresenceDashboardUnavailableError`).
- **Panorama**: `readDashboardExtras` passa `includePresence: true`, e o texto ganha a linha da lista de presença de cada obra e a soma (`presenceText` e `listsText` em `portfolio-text.ts`). A descrição do panorama cita a lista. A célula é opcional: só a rota do dashboard e a Claudia a pedem, e o resumo semanal por e-mail não a lê.
- **Prompt** (`chat.ts`): uma linha nova antes de "Limites:" manda à ferramenta nova as perguntas sobre presença, bloqueados e marcas à mão.
- **Manual**: estas seções passaram a citar a lista de presença:
  - "O que ela lê" (`agente`);
  - os quadros de controles e o PDF (`dashboard`);
  - as seções equivalentes do Dashboard geral (`dashboard-geral`).

  Entraram palavras-chave novas e os resumos ficaram iguais. O índice ficou em 20.696 de 21.000 caracteres, sem mexer no teto.

**Validação.**
- `tests/dashboard-presence.test.ts`: período padrão e limite, uma obra com tudo, todas as obras sem nomes, corte por tamanho.
- `tests/agent-global-tools.test.ts`: a lista de ferramentas.

Não houve teste logado nem pergunta real.

**Pendências.** Conferir logado, numa obra com lista copiada, a pergunta "quem trabalhou bloqueado esta semana?" e comparar com o quadro 2.2 (hoje 3.2) da aba 0.

## Central de compras na Claudia (09/12/2026)

> **15/12/2026: a central de compras foi substituída pelo [Cronograma de suprimentos](cronograma-suprimentos.md).**
> Pela regra 15, a ferramenta `listar_compras_previstas` deu lugar a **`consultar_suprimentos`**
> (`src/application/use-cases/agent-supply-report.ts`). A nova lê a mesma conta da aba Suprimentos
> (`readSupplyPortfolio` → `computeSupplyRows`): as contratações por obra, insumo e frente, com a situação, o
> "começar até" e o "cotar junto". Ela não grava nada e não fala mais de pacotes de compra.
>
> Nas ferramentas de restrição (`propor_restricoes`, `listar_restricoes`) saíram o campo `pacote`, o pacote
> obrigatório e a lead time sugerida pelo pacote. A descrição de `listar_restricoes` diz agora que o quadro é só da
> obra e que as contratações de material e equipamento de todas as obras são do cronograma de suprimentos
> (Dashboard geral › Suprimentos), e não cards do quadro. A etiqueta EQP continua.
>
> O texto abaixo é o registro de 09/12 e não vale mais para pacote, "Ligar serviços" nem `listar_compras_previstas`
> como estava.

Fase 1 da central de compras (proposta da Giovanna / Suprimentos de 08/12/2026, modelo "Central de compras · fase 1" aprovado em 09/12/2026, regras 12 e 14): a Claudia geral passa a ler as compras previstas da aba "Compras" do Dashboard geral, e as restrições pelo chat ganham a etiqueta EQP e o pacote de compra.

**Comportamento entregue.**

- **`listar_compras_previstas`** (Claudia geral, `agent-purchases-report.ts` + despachante em `agent-global-tools.ts`). Lê o mesmo dado da aba Compras, por `readPurchasesPortfolio` (carregador `purchases` em `global-data.ts`: `null` quando a pessoa não tem o módulo Compras; `canCreateCards` = Quadro de Restrições, `canEdit` = Compras; todas as obras liberadas ao perfil). Entradas: `obra` (opcional; **sem ela ou "todas", todas as obras ativas liberadas, mesmo com uma obra da tela aberta**, porque a aba lista todas; para a obra da tela, passa-se o nome), `pacote` (nome, sem acento/caixa, parte do nome), `status` (`atrasada|urgente|proximos|programada|andamento|concluida|iniciado|todas`; padrão = as visíveis na aba, sem concluídas e serviços iniciados; aceita a chave ou o rótulo da tela) e `dias` (0–730: "começar até" até hoje + N dias, com as já atrasadas). Saída compacta: cabeçalho com a data e as obras lidas; **os quatro números da aba sobre o recorte da obra, antes dos filtros** (previstas no horizonte de 12 meses, atrasadas, urgentes em 30 dias, sem card) e o rodapé "fora da lista" (concluídas, serviço iniciado); a lista em ordem de "começar até", **uma linha por compra** (até 60, depois "e mais N (peça um filtro, uma obra ou um pacote)"); o bloco **"Por pacote"** (pacotes com compra prevista em mais de uma obra nos 12 meses: o que dá para cotar junto; só sem recorte de obra); e os avisos: cadastro de pacotes vazio, obras sem Linha de Balanço (não entram), serviços com bloco e sem pacote ligado por obra ("TAU 9, ATM 2"), obras que não puderam ser lidas. `consulted` = "Compras previstas" (ou "Compras previstas · Tauá"); `workIds` = obras lidas, sem as que falharam. Sem carregador (código antigo): "A central de compras (…) ainda não está disponível no sistema."; sem módulo: erro "A aba Compras (central de compras) não está liberada para esta pessoa: um administrador libera o módulo Compras…"; sem a migração: a mensagem de `PurchasesPortfolioResponse.available: false`; falha de leitura: "Não foi possível ler as compras previstas agora." Obra inativa ou fora da leitura: "A obra X não entrou na central de compras: ela lê só as obras ativas liberadas à pessoa."

  Exemplo (teste `tests/agent-purchases.test.ts`, hoje 09/12/2026):

  ```
  Compras previstas (aba Compras do Dashboard geral) · hoje 09/12/2026 · 3 obras lidas (TAU, ATM, BIO).
  Previstas (serviço começa até 09/12/2027): 4 · Atrasadas: 1 · Urgentes (começar até em 30 dias): 1 · Sem card: 2. Fora da lista: 1 concluída, 1 com o serviço já iniciado.
  Sem filtro: as compras visíveis na aba (sem as concluídas e as de serviço iniciado). Lista (5 compras, por "começar até"):
  17/11/2026 · Atrasada · TAU · Grua / cremalheira (EQP) · Estrutura: torre, início 12/02/2027 (entrega 11/02/2027) · lead 60 d.u. · sem card
  16/12/2026 · Urgente · ATM · Concreto usinado (MAT) · Concretagem dos blocos, início 18/01/2027 (entrega 15/01/2027) · lead 20 d.u. · card Pausado, Rafael S. (motivo: Aguardando orçamento) · card antigo sem pacote (escolha o pacote no card)
  18/12/2026 · Em andamento · TAU · Aço CA-50/60 (MAT) · Armação dos blocos, início 11/01/2027 (entrega 08/01/2027) · lead 14 d.u. (ajustado na ligação) · card Fazendo, Carla M.
  …
  Por pacote (compra prevista em mais de uma obra nos próximos 12 meses: o que dá para cotar junto):
  - Concreto usinado (MAT): ATM, TAU · próximo começar até 16/12/2026 · 2 previstas, 0 atrasadas, 0 sem card
  Sem Linha de Balanço lançada (não entram): Bioma.
  Serviços com bloco lançado e sem pacote ligado, que não viram compra prevista (…): TAU 9, ATM 2.
  ```

- **Restrições pelo chat com EQP e pacote de compra** (`agent-restriction-tools.ts`). A etiqueta **EQP** entra nas opções de `propor_restricoes` e no filtro de `listar_restricoes` ("equipamento" vira `eqp`, e não mais etiqueta inválida); o guia das etiquetas separa material de equipamento comprado ou locado. `propor_restricoes` ganha o item opcional **`pacote`** (nome do pacote, sem acento nem caixa, ou parte única do nome). Regra, só na restrição MAT ou EQP: com `pacote`, o pacote é procurado entre os **ativos da etiqueta** (nome de pacote de outra etiqueta explica a recusa: "o pacote "Grua / cremalheira" é EQP, e a restrição é MAT"); sem `pacote` e ligada a um serviço da Linha de Balanço, **o único pacote ligado ao serviço** daquela etiqueta é usado sozinho; **vários ligados** → fica de fora listando-os e pedindo `pacote`; **nenhum ligado** mas há pacote da etiqueta cadastrado → fica de fora pedindo `pacote` com as opções (é a mesma exigência do planejador do quadro, antecipada para a proposta não sair recusada no Aplicar); sem pacote cadastrado da etiqueta → segue sem pacote. `pacote` em MO/SST/Método → fora ("pacote de compra só vale na restrição MAT ou EQP"). O **lead time é sugerido** quando `tempo_execucao` não vem: o da ligação do serviço ao pacote, senão o padrão do pacote (regra 12). O comando leva `packageId`, e a linha da proposta (e o cartão, que mostra as linhas) traz `· pacote de compra "Aço CA-50"`. `listar_restricoes` mostra o pacote depois da etiqueta ("MAT · Aço CA-50"; "pacote excluído" se sumiu). O snapshot de restrições (`infrastructure/agent/restrictions.ts`) lê pacotes e ligações por `loadBoardPackages`, que devolve `null` sem a migração 0071 — aí a Claudia se comporta como antes.
- **Prompts** (`chat.ts`): a Claudia da obra e a geral sabem da EQP e do pacote (usa o único ligado; vários ou nenhum → opções e repetir com `pacote`); a geral tem o parágrafo "Compras previstas" (quando usar a ferramenta, o que ela não faz: cadastrar pacote, ligar serviço, criar card) e a ferramenta na lista de leitura.
- **Manual** (`modules/agente/manual/`): tela nova **`compras`** (rótulo "Compras (aba do Dashboard geral; central de compras, módulo Compras)", entre o Dashboard geral e a aba 1.1) com três seções: `compras-visao-geral` (o que é, quem vê, a conta das datas, os status, os cartões, onde mais aparece), `compras-lista-cards-e-por-pacote` (filtros, colunas, "Criar card", card antigo sem pacote, "Por pacote", o que não mostra, dúvidas) e `compras-pacotes-e-ligar-servicos` (cadastro em Configurações › Pacotes de compra, "Ligar serviços" e painel do bloco, "Não precisa de compra", sugestão que nunca liga sozinha, histórico, o que fica fora da fase 1). Seções atualizadas: `dashboard-geral-visao-geral` (abas Obras/Estoque/Compras/Acessos), `dashboard-geral-controles-e-sst` (EQP e "começo atrasado" na dica de Cards vencidos), `dashboard-geral-pdf` (folha "Compras previstas"), `longo-prazo-bloco-linhas-restricoes-detalhes` ("Pacotes de compra no painel"), `vagoes-lista-de-pendencia` e `restricoes-etiqueta-filtro` (EQP, campo "Pacote de compra", lead time sugerido, chip e filtro "Pacote", Claudia pedindo o pacote), `acesso-perfis-modulos` e `configuracoes-usuarios-acessos` (módulo Compras, tela "Compras (Dashboard geral)" na aba Acessos), `resumo-semanal-email` (compras atrasadas e sem card), `agente-claudia-geral` (o que ela lê, exemplos, edições), `geral` e `medio-prazo` (EQP nas listas de etiqueta). `claudia-topics.ts` trata `/dashboard/compras` como a tela do Dashboard geral; o teto do índice do manual subiu de 21.500 para 22.000 caracteres.

**Decisões.** (1) O relatório de compras fica num arquivo próprio (`agent-purchases-report.ts`), no padrão dos relatórios de FVS e lista de presença, para `agent-global-tools.ts` não crescer. (2) `obra` ausente = todas as obras, e não a obra da tela: a pergunta típica do Suprimentos é sobre o conjunto, e a aba é assim; a descrição da ferramenta diz isso ao modelo. (3) Os quatro números são do recorte da obra **antes** dos filtros de pacote/status/dias, para a resposta bater com os cartões da aba; os filtros só enxugam a lista. (4) Cada linha traz também a entrega (véspera útil do início), além do que o modelo aprovado mostrava, porque é o número que a engenharia confere no card. (5) A ferramenta é só leitura; "Criar card" continua na tela (o card nasce pelo mesmo comando do quadro, que a Claudia já propõe por `propor_restricoes`).

**Validação (09/12/2026).** `npx tsc --noEmit` sem erro nos arquivos da Claudia; `eslint` e `prettier --write` nos arquivos alterados; `node --import tsx --test tests/agent-*.test.ts tests/claudia-topics.test.ts` verde, com os testes novos `tests/agent-purchases.test.ts` (especificação, parse, sem carregador/módulo/migração, relatório completo, recorte por obra, filtros, obra que falhou, "e mais N") e o teste do pacote em `tests/agent-restriction-tools.test.ts`; `tests/agent-manual.test.ts` cobre a tela `compras` e as seções vizinhas. Não houve teste logado nem pergunta real.

**Pendências.** Uso real logado: perguntar "o que o Suprimentos precisa comprar nos próximos 30 dias?" e conferir com a aba Compras; pedir uma restrição MAT ligada a um serviço com pacote e ver o chip do pacote no card criado. Quando houver obra com pacotes ligados de verdade, conferir os avisos de "sem pacote ligado" contra "Ligar serviços".

## Manual e respostas: classes de usuário (20/12/2026)

Com as [classes de usuário](classes-usuario.md) (regra 15: o manual e as respostas sobre liberação falam de classes; a Claudia não muda classes), o manual mudou junto. Código sem commit, não publicado.

- Seção nova `configuracoes-classes-usuario` (tela `configuracoes-gerais`): o que é uma classe, o que continua por pessoa (papel, obras, avisos), o quadro "Classes de usuário" (pendente até "Salvar alterações", impacto, renomear, duplicar, excluir só sem membros, "+ Nova classe"), as 8 classes semeadas, as visões "Classes" e "Acesso final", a última classe que não sai, "Sem classe", "Acesso anterior" com "Aplicar", lote, cadastro com classe e a frase de que a Claudia não mexe em classes.
- `acesso-perfis-modulos`: "Módulos: abertos a todos e liberados pela classe de usuário"; tabela dos papéis, TST e "Concluir apontamentos" pela classe; a troca sem ganho nem perda e o "acesso anterior".
- `configuracoes-usuarios-acessos`: blocos da tela, "Aguardando liberação" sem obra ou sem classe, cadastro com classe (e a recusa "Escolha ao menos uma classe para a pessoa."), visões "Obras" / "Classes" / "Acesso final" com os quatro avisos, lote com Obras, Classes e Avisos, filtro de classe. O módulo "Suprimentos (desde 09/12/2026, com o nome Compras até 15/12)" e o "Aviso de divergência de nota", que `tests/agent-manual.test.ts` confere, continuam no texto.
- `acesso-entrar-sair` e `acesso-erros-pedido`: primeiro acesso sem obra e sem classe; o "Módulo não liberado para você." explicado como módulo fora das classes da pessoa (a frase da recusa, `RESTRICTED_MODULE_MESSAGE`, não mudou).
- Nas telas (`agente`, `apoio-bim`, `checklist`, `curto-prazo`, `custos`, `dashboard`, `dashboard-geral`, `diario`, `estoque`, `geral`, `histograma`, `longo-prazo`, `medio-prazo`, `produtividade`, `seguranca`, `suprimentos`, `terminalidade`, `vagoes`): "liberado por pessoa em Configurações → Usuários → Módulos" virou "liberado pela classe de usuário (Configurações → Classes de usuário)", e os avisos por e-mail apontam para a visão "Classes".
- Recusas das ferramentas: `agent-global-tools.ts` (cronograma de suprimentos) e `agent-restriction-tools.ts` (Quadro de Restrições) agora dizem que um administrador dá à pessoa uma classe de usuário com o módulo.

**Validação (20/12/2026).** `node --import tsx --test tests/agent*.test.ts tests/app-version.test.ts` verde (184 testes). Tetos do manual respeitados: a maior seção mexida ficou com 8.973 caracteres (`checklist-equipamentos`, teto 9.000) e o índice com 24.935 (teto 25.000, sem folga para outra seção sem enxugar resumos). Não houve pergunta real à Claudia.

## Próximas etapas

- **Ferramentas de detalhe dos controles** (levantamento de 23/11/2026): ferramentas próprias para a lista de cards do Quadro de Restrições, o histograma por dia e por função, as inspeções do checklist e as tarefas da legalização; `listar_tarefas_mes` com escolha do cronograma do mês; leitura da aba Acessos.

- **Conferir a 0035 e as variáveis na Vercel** no primeiro uso logado (o usuário informou que fez os dois em 27/10/2026; ver a seção da migração). Até lá, em produção, só o radar funciona. Trocar o `.env.local` para o `takt-hub` se quiser testar o painel localmente.
- **Testar no navegador, logado**, numa obra com os três níveis preenchidos: leitura, pergunta, as três propostas aplicadas e desfeitas, 429 ao estourar um teto, a tela do admin com limite e corte. Registrar aqui o custo real de uma leitura e de uma pergunta numa obra de verdade (o livro-razão já guarda), e ajustar `ESTIMATED_CALL_USD` e a tabela acima se a conta não bater.
- **Propostas para o médio e o longo prazo.** Hoje o modelo só propõe edições na planilha da semana (curto prazo); mover tarefa do plano do mês, mudar percentual ou lançar medição no macro são próxima etapa, com os comandos já existentes.
- **Persistir conversas.** Na Claudia da obra o histórico some ao fechar o painel ou trocar de obra. Na Claudia geral (admin, 08/11/2026) os assuntos ficam no navegador; guardar no banco, para seguir a pessoa em outro aparelho, foi a alternativa não escolhida no modelo.
- **Claudia geral (08/11/2026): validar logado em produção** — abrir a janela em Obras, Dashboard geral e numa obra; Ctrl+J; perguntar com e sem obra citada; comparar o panorama com o Dashboard geral no mesmo período; aplicar uma proposta de outra obra a partir do Dashboard geral; recarregar com resposta pendente; conferir em Configurações → Agente de IA onde o custo foi gravado. Medir o custo real de uma pergunta que cruza obras (o panorama lê a terminalidade de todas as obras, quatro por vez) e ajustar `ESTIMATED_GLOBAL_QUESTION_USD` e a estimativa de US$ 0,04 a 0,10.
- **Aplicar a migração 0041** quando o usuário pedir (até lá a linha "Geral (várias obras)" não aparece).
- **Atrasadas do plano do mês: duas contas.** No teste de fumaça de 08/11/2026 o panorama (quadro do médio prazo do Dashboard) contou 2 tarefas atrasadas e `listar_tarefas_mes` com filtro `atrasadas`, 1, e a própria Claudia apontou a diferença. As definições não são iguais (o quadro tira o retrato no sábado final do período e tem regras próprias; a ferramenta conta folhas vencidas antes de hoje). Decidir se a ferramenta passa a usar a regra do quadro.
- **Leitura automática agendada**: gerar a leitura fora do horário (por exemplo, de madrugada, só para as obras cujo hash mudou), para o painel abrir já com ela. Hoje a leitura é pedida pela tela.
- **Nomes em `AGENT`.** Centralizar na constante o que ainda estiver escrito à mão (textos do painel, do tour e das mensagens de orçamento que citam o agente) e, se o usuário quiser, levar tagline e persona para variáveis de ambiente.
- **Manual: manter junto com as telas.** Toda mudança de tela deve mudar a seção correspondente em `src/modules/agente/manual/` no mesmo commit (o teste de cobertura só garante que a tela tem seção, não que ela está atualizada). Vale ler as 59 seções no navegador com uma pessoa da obra e cortar o que não ajuda.
- **Manual: as pendências de produto da seção "Divergências"** (comandos sem tela: lançamento datado de progresso, vínculos entre atividades, notas, equipe da atividade; textos de tour e de `docs/login-google.md` desatualizados).
- **Manual na interface.** Hoje só o modelo lê o manual. Mostrar a seção da tela num painel "Ajuda" (ou dentro do "Como funciona") reaproveitaria o mesmo texto sem custo de IA.
- **Mais testes de busca** com perguntas reais recolhidas do uso (o livro-razão não guarda o texto das perguntas; persistir conversas é próxima etapa).
- **Regerar o bootstrap** (`npm run bootstrap:sql` e `node scripts/validate-bootstrap-sql.mjs`) para incluir a 0035, quando o próximo projeto vazio precisar dela. Não é necessário para o `takt-hub`, que recebe as migrações uma a uma.
