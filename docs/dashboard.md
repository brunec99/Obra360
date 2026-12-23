# Dashboard da obra (aba 0) e Dashboard geral (04/11/2026)

Continuidade entre os modelos de IA que trabalham no repositório. Descreve o que a aba 0 entrega, as decisões do modelo aprovado, os arquivos, as regras de cálculo de cada quadro, a validação e as pendências. O que está marcado como pendência **não** está feito.

O documento tem duas partes. A primeira (até a seção "Pendências" logo abaixo) é a **aba 0**, o primeiro modelo aprovado em 04/11/2026. A segunda, "[Dashboard geral e escalas de tempo (04/11/2026)](#dashboard-geral-e-escalas-de-tempo-04112026)", é o segundo modelo aprovado no mesmo dia: a página que compara as obras e as escalas de tempo, que também mudaram a aba 0. O texto da primeira parte foi mantido como histórico; onde a segunda parte o mudou, o trecho ganhou a marca *Atualizado em 04/11/2026 pelas escalas de tempo:* e a explicação ao lado. A última seção, "[Segurança do trabalho no Dashboard geral (06/11/2026)](#segurança-do-trabalho-no-dashboard-geral-06112026)", é o terceiro modelo aprovado: o quadro da aba 6 no Dashboard geral (só no geral; a aba 0 continua sem ele). Onde ela mudou a segunda parte, o trecho ganhou a marca *Atualizado em 06/11/2026:*.

## O que o usuário pediu

Em 04/11/2026 o usuário pediu um **campo 0, "DASHBOARD"**, no topo das abas de cada obra: uma página que compile o curto prazo, o médio prazo, o longo prazo, a terminalidade e os vagões, com filtros e geração de PDF, mostrando **só os módulos liberados** para quem está olhando. Junto veio um segundo pedido: a planilha com o histórico do curto prazo ("Dados compilados", uma aba por obra) tem os dados do passado, e o dashboard precisa considerá-los; a planilha continua sendo preenchida pelas equipes depois da carga de 28/10/2026 (em 04/11, a Atmos estava na semana 64 e a Mozine na 119).

Seguindo o combinado de 30/10/2026 (modelo de UX antes do código), o modelo foi publicado com o visual real, dados de exemplo e as regras numeradas, e o usuário o aprovou em 04/11/2026. As 15 regras abaixo são o que foi aprovado e valem como especificação.

## Decisões (modelo aprovado em 04/11/2026)

1. **Aba "0 · Dashboard"** no topo da lista de abas de toda obra (chip 0), rota `/obras/{obra}/dashboard`. Abrir uma obra na lista de obras passa a cair nela, e não mais no curto prazo.
2. **Quadros só dos módulos que a pessoa pode abrir e que têm dado nesta obra.** Abertos a todos: curto prazo e terminalidade; os demais, os liberados pelo admin para a pessoa (admin e desenvolvedor veem todos). *Atualizado em 08/11/2026:* curto prazo e terminalidade passaram a ser liberados por pessoa, como os demais; a aba 0 continua aberta a todos e é para onde vai quem abre uma aba sem o módulo. *Atualizado em 20/12/2026:* os módulos liberados vêm das [classes de usuário](classes-usuario.md) da pessoa. Módulo sem dado não ocupa espaço; a linha abaixo dos filtros diz "Módulos sem dados nesta obra: …".
3. **"Semana analisada" é a data de referência de tudo.** Padrão: a semana atual. Cada quadro conta só até o **sábado** dela, nada depois (pendência resolvida depois conta como aberta; medição posterior não entra), como o painel do PDF do fechamento, para o PDF de uma semana antiga sair igual depois.
   *Atualizado em 04/11/2026 pelas escalas de tempo:* a data de referência passou a ser o sábado da **última semana do período** escolhido (escala + período, regras 4 a 9 da segunda parte). Na escala semanal, que continua sendo a padrão da aba 0, é exatamente o que está acima.
4. **Filtros:** Semana analisada (seletor), Empreiteiro (seletor múltiplo), Pavimento (seletor múltiplo) e Quadros (quais módulos entram na tela e no PDF). *Atualizado em 04/11/2026 pelas escalas de tempo:* o seletor "Semana analisada" foi substituído por **Escala** (Semanal, Mensal, Trimestral, Anual, Personalizado) e **Período** (lista com setas ‹ ›; no personalizado, "de", "até" e "Agrupar por"); o link antigo com `semana=` continua abrindo na escala semanal. Empreiteiro, Pavimento e Quadros não mudaram. Empreiteiro vale no curto prazo (coluna Empresa), na terminalidade (Responsável terceiro), no médio prazo (empresa da equipe) e nos vagões (empresa das equipes das atividades). Pavimento vale na terminalidade e no longo prazo, pareado pelo nome sem acento; no longo prazo a medição é por serviço, então o medido não se divide por pavimento. O ranking das obras e o avanço físico nunca seguem o recorte, e o quadro diz isso.
5. **Curto prazo:** série das 12 semanas até a analisada, média simples das apuradas (alerta âmbar abaixo de 70%), PPC geral e ranking das obras (os mesmos números do PDF do fechamento), causas da semana e Pareto da obra; e o quadro **"Histórico desde a semana 1"**: PPC de cada mês desde a primeira semana da obra, PPC geral por ano, melhor e pior mês. *Atualizado em 04/11/2026 pelas escalas de tempo:* fora da escala semanal, o quadro mostra o PPC do período (soma das semanas apuradas), a série por mês, trimestre ou ano (regra 8) e as causas do período. O passado vem das planilhas já importadas (Blentt em 08/10/2026; Atmos, Tauá, Brizz, Essenza e Mozine em 28/10/2026, da planilha "Dados compilados") e entra sozinho.
6. **Longo prazo:** avanço físico medido (última medição até a data) contra o planejado na data (dias-pavimento do plano, linear em cada pavimento, pela linha de base mais recente; sem ela, pelo plano vivo), desvio em p.p.; curva S (planejado contínuo, medições como pontos); os 5 serviços com maior desvio; prazo planejado contra a linha de base. Sem medição: só o planejado e o aviso.
7. **Vagões:** vagões por status (não iniciado, em produção, com restrição, terminal), takt vencido, dívidas abertas, progresso dos vagões em produção (os 3 de maior progresso) e o quadro de restrições por coluna, com as vencidas destacadas.
8. **Médio prazo:** o plano vivo do mês da semana analisada (sem ele, o mais recente; *Atualizado em 04/11/2026 pelas escalas de tempo:* no código, o mês é o do **sábado** da semana de referência, e o substituto é o plano vivo mais recente até aquele mês, ou o mais recente de todos): tarefas concluídas, em andamento e não iniciadas; atrasadas na data (término previsto antes dela e < 100%); variação contra a linha de base congelada mais recente, em dias úteis; caminho crítico; equipes superalocadas na semana; marcos dos próximos 30 dias.
9. **Terminalidade:** abertas, resolvidas e % até a data, tempo médio em aberto, abertas por responsável terceiro e por pavimento (os 6 maiores), por tipo em rosca, evolução das 12 semanas (abertas × resolvidas por semana e saldo). *Atualizado em 04/11/2026 pelas escalas de tempo:* fora da escala semanal, abertas e resolvidas no período, em aberto no sábado final contra a véspera, tempo médio das resolvidas no período e a evolução por balde.
10. **Resumo no topo:** uma frase (com os números arredondados, nunca contradizendo os cartões) e até 6 cartões (PPC da semana, avanço físico, takt vencido, tarefas atrasadas, pendências abertas, restrições vencidas), cada um dizendo de que aba vem; estado sempre com cor **e** texto. *Atualizado em 04/11/2026 pelas escalas de tempo:* fora da escala semanal, o cartão do PPC vira "PPC do mês" (do trimestre, do ano, do período) e cada cartão diz se é "no período" ou "em 31/10" (regra 9).
11. **PDF:** o botão "Gerar PDF" abre a página de impressão numa aba nova com os filtros na URL (`/imprimir/dashboard/{obra}?semana=&empreiteiro=&pavimento=&quadros=`; *Atualizado em 04/11/2026 pelas escalas de tempo:* fora da escala semanal, `escala=` com `periodo=` ou `de=`/`ate=`/`agrupar=` no lugar de `semana=`, e o cabeçalho mostra a escala e o período, regra 14) e chama o "Salvar como PDF" do navegador, como os PDFs de hoje. A4 paisagem, cabeçalho igual ao do fechamento (logos ATR e Takt, "DASHBOARD DA OBRA <NOME>", semana analisada e atual). Folha 1: resumo e curto prazo; depois uma folha por módulo presente: longo prazo e vagões juntos; médio prazo; terminalidade. Rodapé com a data de referência, os filtros ativos, quem gerou e quando, "Folha N de M".
12. **Dados:** o dashboard lê o planejamento que a obra já carrega (vagões, plano do mês, compromissos, restrições) e as rotas que já existem (`GET /api/long-term-plan`, `GET /api/terminalidade`, `GET /api/curto-prazo/ranking`). Cada quadro aparece quando o dado dele chega; uma falha deixa só aquele quadro como "indisponível". **Nenhuma migração, nenhuma tabela nova.**
13. **Acesso:** aberta a todo papel com a obra liberada, inclusive Consulta; nada se edita; "Abrir aba N →" leva à aba de origem. Está no catálogo de módulos como aberta a todos.
14. **Celular:** a mesma página com os quadros em uma coluna e a aba 0 na faixa sob o cabeçalho; o PDF sai pelo computador.
15. **Planilha "Dados compilados":** continua sendo preenchida depois da carga de 28/10; o dashboard mostra o que está no sistema. Recomendação registrada: nova rodada do importador (idempotente) e decisão de onde cada obra preenche. **Isso é pendência, não está feito** (ver Pendências).

## Arquitetura

Tudo em `src/modules/dashboard/`, sem migração e sem tabela nova. Os cálculos ficam em arquivos puros (sem React), um por quadro, testados isoladamente; a tela e o PDF só montam o que eles devolvem.

| Peça | Arquivo |
| --- | --- |
| Contrato comum (módulos, filtros, data de referência, cartões, estado de carga, URL da impressão, rótulos) | `src/modules/dashboard/model.ts` |
| Estilos da tela e do papel (A4 paisagem, 7 mm de margem, folha de 732 px) | `src/modules/dashboard/styles.ts` |
| Gráficos em SVG (série, curva S, barras, rosca) | `src/modules/dashboard/charts.tsx` |
| Quadros, cálculo puro | `src/modules/dashboard/short-term-panel.ts`, `long-term-panel.ts`, `wagons-panel.ts`, `medium-term-panel.ts`, `terminality-panel.ts` |
| Quadros, componentes | `src/modules/dashboard/panels/*.tsx` |
| Carga dos dados (planejamento já carregado + rotas existentes), um estado por quadro | `src/modules/dashboard/use-dashboard-data.ts` |
| Frase de resumo e cartões | `src/modules/dashboard/summary.ts` |
| Tela da aba 0 | `src/modules/dashboard/dashboard-overview.tsx` |
| Página de impressão (folhas) | `src/modules/dashboard/dashboard-print.tsx` |
| Rota da aba | `src/app/(app)/obras/[obraId]/dashboard/page.tsx` |
| Rota da impressão | `src/app/imprimir/dashboard/[obraId]/page.tsx` |
| Tour "Como usar esta tela" (15 passos próprios + os 2 comuns) | `src/modules/tour/pages/dashboard.ts`, registrado em `tours.ts` (`TourKey` `dashboard`, `resolveTourKey` para `/obras/x/dashboard`) |
| Manual da assistente de IA (6 seções, `screen: 'dashboard'`) | `src/modules/agente/manual/dashboard.ts`, registrado em `manual/index.ts` (`SCREEN_LABEL` e `MANUAL_SECTIONS`) |
| Testes | `tests/dashboard-*.test.ts`, um por quadro |

*Atualizado em 04/11/2026 pelas escalas de tempo:* entraram `period.ts`, `period-views.ts`, `period-picker.tsx` e a pasta `portfolio/` (tabela da segunda parte); o tour da aba 0 passou a ter 16 passos próprios (`dash-semana` virou `dash-escala` e `dash-periodo`); a rota da aba lê o período da URL.

**O que mudou fora do módulo:**

- `src/modules/layout/work-nav.tsx`: `WORK_TABS` ganhou `number` explícito (o dashboard é 0; as outras abas continuam 1 a 5), em vez de numerar pela posição.
- `src/modules/layout/tab-header.tsx`: usa `tab.number`, para o cabeçalho mostrar o 0.
- `src/application/module-access.ts`: `MODULES` ganhou `dashboard` como módulo **aberto a todos** (não entra em `RESTRICTED_SECTIONS`).
- `src/modules/obras/works-overview.tsx` e `top-bar.tsx`: abrir a obra cai no dashboard.
- `src/modules/tour/tours.ts` e `src/modules/agente/manual/index.ts`: registro do tour e do manual.

**Modelo de dados do módulo (`model.ts`):** `DashboardModule` (`longo-prazo`, `vagoes`, `medio-prazo`, `curto-prazo`, `terminalidade`, com o número da aba de origem), `DashboardFilters` (`week` = segunda-feira da semana analisada; `companies`, `floors` e `modules` como conjuntos, ausente = sem recorte), `DashboardReference` (`week`, `weekEnd` = sábado, `weekNumber`, `currentWeek`, `today`, `firstWeek`), `KpiCard`/`PanelSummary` (o cartão e os trechos da frase que cada quadro entrega) e `PanelState` (`loading`, `error`, `absent`, `ready`). Empreiteiro e pavimento são comparados por `textKey` (sem acento nem caixa), porque o nome é digitado à mão no curto prazo e na terminalidade. Os filtros viajam na URL da impressão por `dashboardSearchParams`/`parseDashboardParams` (`semana`, `empreiteiro` repetido, `pavimento` repetido, `quadros` separados por vírgula; semana inválida vira a atual, lista vazia de quadros vale "todos").

*Atualizado em 04/11/2026 pelas escalas de tempo:* `DashboardFilters` ganhou `selection` (`PeriodSelection`, a escala e o período escolhidos) e `DashboardReference` ganhou `period` (`DashboardPeriod`); `week`/`weekEnd` passaram a ser a última semana do período e o sábado dela. `referenceOf(week, today, firstWeek, period?)`: sem `period`, o período é a semana `week` (o comportamento antigo, usado pelos testes dos quadros). `periodName` dá "semana 64" na escala semanal e o rótulo do período nas demais; `isWeekly` diz se a escala é a semanal. Na URL, fora da escala semanal, `escala`, `periodo`, `de`, `ate` e `agrupar` substituem `semana`.

## Regras de cálculo por quadro

### Comum a todos: data de referência e filtros

- **Data de referência** = o sábado da semana analisada (`weekEnd`). Todo quadro ignora o que tem data depois dela. *Atualizado em 04/11/2026 pelas escalas de tempo:* = o sábado da última semana do período (`period.end`). É a mesma regra do painel da primeira página do PDF do fechamento (30/10/2026), e o motivo é o mesmo: o PDF de uma semana antiga precisa sair igual quando for gerado de novo.
- **Semana 1** = a definida em Configurações da obra; sem ela, a primeira semana com linha no curto prazo. O número da semana segue a planilha.
- **Empreiteiro:** sem recorte, tudo passa; com recorte, linha, pendência, tarefa ou vagão **sem** empresa fica fora. A comparação é pelo nome normalizado.
- **Pavimento:** pareado pelo nome normalizado entre a terminalidade (cadastro de pavimentos) e o longo prazo (pavimentos do plano).
- **Presença de módulo:** `absent` quando a pessoa não pode abrir o módulo ou a obra não tem dado dele; esse quadro não aparece e o módulo é citado só na linha "Módulos sem dados nesta obra". `error` deixa só aquele quadro como "indisponível".

### Curto prazo (aba 4)

Lê as linhas da planilha (`weekly_commitments`) da obra com semana ≤ semana analisada, mais a resposta de `GET /api/curto-prazo/ranking?semana=&obra=`.

- **PPC da semana:** linhas com Sim ÷ total de linhas da semana analisada; linha sem Status conta como não cumprida, e a semana é marcada "em aberto".
- **Série:** as 12 semanas com linha até a analisada; semana em aberto sai hachurada e fora da média; a analisada ganha a faixa âmbar.
- **Média:** média simples dos PPCs das semanas **apuradas** (todas as linhas com Status) da série; âmbar abaixo de 70% (`AVERAGE_ALERT`, o mesmo da tela Fechamento).
- **PPC geral:** cumpridos ÷ assumidos de todas as semanas apuradas até a analisada, somando linhas (não a média dos percentuais).
- **Ranking:** o de `src/domain/closing-ranking.ts`, com a linha da própria obra trocada pelo cálculo local (`withLocalWork`), para quadro e ranking nunca divergirem; obra com menos de 4 semanas apuradas fica "em início", sem posição; **sempre a obra inteira**, mesmo com empreiteiro filtrado.
- **Causas da semana** e **Pareto da obra:** `causePareto` de `src/domain/rules.ts` sobre as linhas com Não até a semana; as causas que somam 80% em vermelho; as demais em "Outras N causas".
- **Histórico desde a semana 1:** por mês (a semana pertence ao mês da sua segunda-feira), cumpridos ÷ assumidos das semanas apuradas do mês; mês sem semana apurada fica sem valor. PPC geral por ano com a mesma soma. Melhor e pior mês entre os meses com valor.
- **Filtro de empreiteiro:** recorta PPC, série, média, PPC geral, causas, Pareto e histórico pela coluna Empresa; o ranking não.

### Longo prazo (aba 1)

Lê o plano de `GET /api/long-term-plan` (serviços, pavimentos, datas por pavimento, linhas de base e medições).

- **Planejado na data:** cada serviço × pavimento é um trecho com início e término; o avanço planejado em cada trecho é linear entre os dois, e o total é ponderado pelos dias-pavimento do plano. A fonte das datas é a **linha de base mais recente**; sem linha de base, o plano vivo, e o quadro avisa.
- **Medido:** a última medição com data ≤ sábado; medição posterior não entra. Sem nenhuma medição: só o planejado e o aviso.
- **Desvio:** medido − planejado, em pontos percentuais.
- **Curva S:** planejado como linha contínua até a data; cada medição como um ponto.
- **5 serviços com maior desvio:** por serviço, medido − planejado na data, os 5 mais negativos.
- **Prazo planejado:** último término do plano vivo contra o da linha de base, em dias.
- **Filtros:** pavimento recorta o planejado (só os trechos dos pavimentos escolhidos); o medido é por serviço e não se divide, e o quadro diz isso. Empreiteiro não se aplica.

### Vagões (aba 2)

Lê os vagões, atividades, restrições e dívidas do planejamento já carregado.

- **Status** pelo `wagonStatus` de `src/domain/rules.ts`, avaliado na data: não iniciado, em produção, com restrição, terminal.
- **Takt vencido:** período encerrado até o sábado sem o vagão ser terminal.
- **Dívidas abertas:** dívidas de terminalidade não resolvidas na data.
- **Progresso:** os 3 vagões em produção com maior percentual.
- **Restrições por coluna:** Identificada, Em tratativa, Resolvida; **vencidas** = limite de resolução (início previsto da atividade − lead time, ou o prazo digitado) antes do sábado e ainda não resolvidas.
- **Filtro de empreiteiro:** pela empresa das equipes das atividades do vagão.

### Médio prazo (aba 3)

Lê os planos do mês do planejamento já carregado.

- **Plano:** o plano vivo cujo mês contém a semana analisada; sem ele, o mais recente, e o quadro diz qual. (*Atualizado em 04/11/2026 pelas escalas de tempo:* o código escolhe pelo mês do sábado de referência, `ref.weekEnd`, e o substituto é o plano vivo mais recente até aquele mês, ou o mais recente de todos.)
- **Tarefas:** concluídas (100%), em andamento (> 0% e < 100%) e não iniciadas, só nas folhas (resumos não contam duas vezes).
- **Atrasadas na data:** término previsto < sábado e % < 100.
- **Variação:** término do plano vivo − término da linha de base congelada mais recente, em dias úteis, pareando por `sourceTaskId`; sem linha de base, não aparece.
- **Caminho crítico:** tarefas sem folga total pelo motor de `src/domain/plan-schedule.ts`.
- **Equipes superalocadas:** carga da semana analisada acima da capacidade cadastrada.
- **Marcos:** tarefas de 0 dias com data entre o sábado e 30 dias depois.
- **Filtro de empreiteiro:** pela empresa da equipe (recurso) da tarefa.

### Terminalidade (aba 5)

Lê `GET /api/terminalidade` da obra.

- **Entra** a pendência com data de observação ≤ sábado. **Conta como resolvida** só se a data da correção ≤ sábado; resolvida depois conta como aberta.
- **Abertas, resolvidas, %:** abertas + resolvidas = total; % = resolvidas ÷ total.
- **Tempo médio em aberto:** abertas, dias da observação ao sábado; resolvidas, dias da observação à correção.
- **Por responsável terceiro e por pavimento:** as 6 maiores contagens de abertas.
- **Por tipo:** rosca das abertas, até 6 fatias e "Outros", como a aba 5 (`donutSlices`).
- **Evolução das 12 semanas:** por semana até a analisada, abertas (observação na semana), resolvidas (correção na semana) e saldo de abertas ao fim da semana. (*Atualizado em 04/11/2026 pelas escalas de tempo:* fora da escala semanal, por mês, trimestre ou ano; ver "Regras de cálculo no período" na segunda parte.)
- **Filtros:** empreiteiro pelo Responsável terceiro; pavimento pelo Local.

### Resumo e cartões

- Cada quadro `ready` devolve um `PanelSummary`: o `KpiCard` (módulo, rótulo, valor, etiqueta com `Tone` e texto, dica) e os trechos da frase.
- A frase é montada a partir dos valores **já arredondados** dos cartões, para nunca contradizer um cartão.
- O cartão do PPC é o `main` quando o curto prazo está presente. Módulo ausente, com erro ou desmarcado em "Quadros" não deixa cartão vazio: a grade se ajusta a 4, 5 ou 6 cartões.

## Tour e manual da assistente

- **Tour** (`src/modules/tour/pages/dashboard.ts`): 15 passos, na ordem da tela (introdução sem alvo, cabeçalho, "Como funciona", filtros, semana, empreiteiro, pavimento, quadros, linha de escopo, frase, cartões, primeiro quadro, primeiro "Abrir aba", "Gerar PDF", nota final), mais os 2 comuns acrescentados por `tours.ts` (agente e "Sempre que precisar"). Alvos `data-tour`: `tab-header`, `tab-ajuda`, `dash-filtros`, `dash-semana`, `dash-empreiteiro`, `dash-pavimento`, `dash-quadros`, `dash-escopo`, `dash-resumo`, `dash-cartoes`, `dash-quadro`, `dash-abrir-aba`, `dash-pdf`, `dash-rodape`. *Atualizado em 04/11/2026 pelas escalas de tempo:* 16 passos próprios: o passo `dash-semana` saiu e entraram `dash-escala` (os botões de escala) e `dash-periodo` (a lista com setas, ou "de"/"até" e "Agrupar por"); os textos que falavam da "semana analisada" passaram a falar do período. `tests/tour-targets.test.ts` confere que cada alvo existe em alguma marcação do código e que a rota tem tour.
- **Manual** (`src/modules/agente/manual/dashboard.ts`), 6 seções com `screen: 'dashboard'`: `dashboard-visao-geral` (o que é, quem vê, a frase e os cartões), `dashboard-filtros-semana-analisada` (*Atualizado em 04/11/2026 pelas escalas de tempo:* título "Filtros: escala e período, empreiteiro, pavimento e quadros"; o id ficou o mesmo, para não quebrar referências), `dashboard-quadro-curto-prazo`, `dashboard-quadros-longo-vagoes-medio-terminalidade`, `dashboard-pdf` e `dashboard-duvidas-comuns` (módulo que não aparece, número diferente da aba, dados antigos da planilha, "indisponível", semana em aberto, só o planejado, nada se edita, celular). O texto é para quem usa a tela: sem caminhos de código nem rotas.

## Validação (preenchido pelo coordenador ao fim da implementação)

Rodada de 04/11/2026, ao fim da implementação, com outra sessão construindo o módulo LOB do longo prazo (`src/modules/longo-prazo/lob/*`, `/api/lob`, migração 0038) no mesmo repositório ao mesmo tempo:

- **Testes:** `tests/dashboard-long-term.test.ts` (11), `dashboard-wagons` (14), `dashboard-medium-term` (10), `dashboard-short-term` (10) e `dashboard-terminality` (14) passam, 59 ao todo; `tests/tour-targets.test.ts` e `tests/agent-manual.test.ts` passam com a aba 0 registrada. `npm test`: 832 de 833; a única falha é `delete_work apaga a obra…` ("a semente não cobre lob_locals"), causada pela tabela nova da migração 0038 do LOB, que ainda não entrou na função `delete_work`, e não pelo dashboard.
- **`npx tsc --noEmit`:** sem erro nos arquivos do dashboard; os três erros restantes são importações de `@/modules/longo-prazo/lob/*` em `longo-prazo/page.tsx`, do trabalho paralelo.
- **`npm run lint`:** 0 erros (30 avisos, todos anteriores, do tipo `set-state-in-effect` em telas antigas). **Prettier:** conforme em todos os arquivos do dashboard e nos compartilhados alterados; os 8 arquivos fora do padrão são do LOB.
- **`npm run validate:migrations`:** OK (nenhuma migração nova do dashboard).
- **`npm run build`:** falha só nos três módulos ausentes do LOB; as páginas `obras/[obraId]/dashboard` e `imprimir/dashboard/[obraId]` compilam no typecheck.
- **Renderização fora do navegador:** os cinco quadros, nas variantes de tela e de papel, mais os cartões e a frase do resumo, foram renderizados com `react-dom/server` a partir dos construtores puros, com o mock do planejamento (longo prazo, vagões, terminalidade) e com a fixture do agente (curto prazo com ranking, médio prazo com plano e linha de base), inclusive com recorte de empreiteiro e de pavimento sem resultado. Nenhum erro de execução; a frase e os cartões saíram coerentes ("A semana 9 ainda está em aberto…", "No plano de outubro, 2 tarefas terminariam até a data e não terminaram.").
- **Não validado:** a tela logada em produção (o login exige Google), o PDF gerado pelo botão num navegador real, o celular, e os tempos de carga com o volume das obras reais. Estão nas pendências abaixo.

## Pendências

- **Reimportação da planilha "Dados compilados" (regra 15, não feito).** A planilha segue sendo preenchida depois da carga de 28/10/2026 (04/11: Atmos na semana 64, Mozine na 119), e as semanas de 26/10 e 02/11 entraram sem apontamento. O importador (`scripts/import-curto-prazo.ts`) é idempotente para linhas iguais, mas **campo editado na tela nunca é sobrescrito** e a Blentt não pode ser reimportada enquanto a equipe lançar nos dois lugares (duplicaria). Decisão pendente com o usuário: em que lugar cada obra passa a preencher, e quando rodar a nova rodada. Até lá, o dashboard mostra semanas recentes hachuradas ou sem linha nessas obras, e o manual explica o motivo.
- **Validação logada em produção:** abrir a aba 0 das obras reais (Blentt com ~6 mil linhas; Mozine com ~7,9 mil e terminalidade importada), conferir o tempo de carga de cada quadro e comparar os números com as abas de origem na mesma semana (o curto prazo deve bater com o painel do PDF do fechamento; a tela Fechamento conta também as semanas posteriores e o dashboard não).
- **PDF no navegador real:** gerar pelo botão, em Chromium e Safari, conferir que cada seção ocupa uma folha sem corte (a folha tem altura fixa de 732 px), que o "Salvar como PDF" é chamado depois de os quadros chegarem e que o rodapé mostra os filtros, quem gerou e "Folha N de M". Testar também uma obra em que só o curto prazo e a terminalidade têm dado (PDF de duas folhas) e uma obra sem nenhum módulo com dado.
- **Pareamento de pavimento por nome (regra 4):** a terminalidade cadastra nomes ("2° pavto", "Térreo") e o Planejador do longo prazo numera os pavimentos; se o plano não tiver nome por pavimento igual ao da terminalidade, o filtro recorta a terminalidade e deixa o planejado do longo prazo inteiro. Conferir numa obra real e, se não parear, decidir com o usuário (nomear os pavimentos do plano ou parear por número).
- **Acesso ao longo prazo:** `GET /api/long-term-plan` é rota restrita (`RESTRICTED_API_PREFIXES`); o dashboard só deve chamá-la quando a pessoa tem o módulo, senão o quadro apareceria como "indisponível" (erro 403) em vez de ausente. Conferir com um perfil sem o módulo.
- **Semanas anteriores à semana 1:** a Essenza tem 171 linhas importadas antes da semana 1 gravada (semanas −1 a 15 da planilha, pela data). Decidir se "Histórico desde a semana 1" começa na primeira semana com linha (como escrito) ou na semana 1 configurada; hoje o manual diz "primeira semana da obra".
- **"Causa não informada" no Pareto:** 276 linhas importadas receberam essa causa; em obras com muito histórico ela pode aparecer entre as que somam 80%. O manual avisa; decidir com o usuário se o Pareto do dashboard a exclui ou a mantém.
- **Celular:** a aba 0 e os filtros no telefone não foram testados num aparelho real; o PDF é só pelo computador (regra 14).
- **Custo do ranking:** a rota lê as linhas de todas as obras até a semana a cada abertura do dashboard; se ficar lenta com o volume real, a saída já anotada em 30/10 é uma função SQL agregada por obra e semana (exigiria migração).
- **Sem commit e não publicado** até o coordenador fechar a bateria do CI e registrar a validação acima. (*Atualizado em 04/11/2026 pelas escalas de tempo:* a aba 0 entrou no commit 982a192. As escalas de tempo e o Dashboard geral, da segunda parte, ainda não têm commit.)

---

# Dashboard geral e escalas de tempo (04/11/2026)

Segunda parte do documento. Descreve o pedido, as 16 regras do modelo aprovado (a especificação), a arquitetura, as regras de cálculo no período, a URL, o tour e o manual. **Estado em 04/11/2026:** implementação em curso por vários agentes ao mesmo tempo, sem commit; o que foi conferido de fato fica na subseção "Validação", preenchida pelo coordenador. **Nenhuma migração e nenhuma tabela nova** (regra 15).

## O pedido

Em 04/11/2026, com a aba 0 pronta, o usuário pediu um **dashboard geral, fora das obras**, no menu inicial, com os quadros do dashboard para todas as obras lado a lado, e **escalas de tempo** (semanal, mensal, trimestral, anual ou um intervalo escolhido) que valessem tanto nessa página quanto na aba 0 de cada obra.

Seguindo o combinado de 30/10/2026 (modelo de UX antes do código), o modelo "Dashboard geral e escalas de tempo" foi publicado com o formato real, dados de exemplo (seis obras fictícias: Horizonte, Mirante, Jardins, Aurora, Vista Mar e Parque, com empreiteiros inventados), o seletor de escala funcionando sobre os dados semana a semana, a aba 0 com o mesmo seletor, a folha 1 do PDF e as regras numeradas. O usuário o aprovou em 04/11/2026. As 16 regras abaixo valem como especificação; cada uma traz a recomendação aprovada, e a alternativa recusada fica registrada entre parênteses.

## Regras aprovadas (especificação)

### Onde fica e quem vê

1. **Item "Dashboard geral" no menu, fora das obras.** Novo item em Empreendimentos, logo abaixo de Obras (dica "Todas as obras · Comparativos"), com rota própria `/dashboard`, mais um botão **"Comparar obras"** no topo da lista de obras. A lista de obras continua sendo a página inicial. (Alternativas recusadas: só o botão; abrir o sistema direto no Dashboard geral.)
2. **Só as obras liberadas para a pessoa.** Cada pessoa vê as mesmas obras da lista de obras. O item aparece para quem tem **duas ou mais obras** (com uma só não há o que comparar) e **sempre para admin e desenvolvedor**. Quadros e colunas seguem os módulos liberados, como na aba 0: curto prazo e terminalidade para todos, os demais para quem o admin liberou. Consulta também vê. Nada se edita. (Recusada: o PPC de todas as obras para todos, como o ranking do PDF do fechamento.)
3. **Filtros: escala, período, obras e quadros.** "Obras" é um seletor múltiplo (padrão: todas). Empreiteiro e pavimento ficam só na aba 0, porque os nomes mudam de obra para obra; a comparação por empresa fica no quadro "Empreiteiros em mais de uma obra". (Recusada no modelo: filtro de empreiteiro também no geral, pareando pelo nome sem acento.) *Atualizado em 05/11/2026 a pedido do usuário:* o geral ganhou o filtro de empreiteiro; ver "Filtro de empreiteiro no Dashboard geral (05/11/2026)", abaixo.

### Escalas de tempo (valem nas duas telas)

4. **Semanal, Mensal, Trimestral, Anual e Personalizado.** Um seletor de escala e, ao lado, o período: lista com os períodos, setas ‹ › para andar um período e, no Personalizado, "de" e "até". Escala e período vão para a URL, então o link e o PDF reproduzem a mesma visão. Na aba 0 o seletor **substitui "Semana analisada"**, e os links antigos com `semana=` continuam abrindo na escala semanal. (Recusada: aba 0 só semanal, escala só no geral.)
5. **O período é sempre feito de semanas inteiras.** A semana pertence ao período da **sua segunda-feira**, a mesma regra do "Histórico desde a semana 1": outubro de 2026 vai da semana de 05/10 à de 26/10 (a de 28/09 começa em setembro e fica em setembro) e tudo conta até o sábado 31/10. Trimestres e ano são os do calendário. No Personalizado, "de" recua para a segunda e "até" avança para o sábado. A regra 3 da aba 0 continua: nada depois do sábado final entra. (Recusada: datas exatas do calendário, que cortariam semanas da planilha ao meio e fariam o PPC deixar de bater com a aba 4.)
6. **Período em andamento e período inicial.** O período atual aparece como "parcial, N de M semanas apuradas", e a semana em aberto fica fora do PPC, hachurada, como hoje. O Dashboard geral abre em **Mensal**, no mês mais recente com alguma semana apurada (em 04/11/2026, outubro). A aba 0 abre como antes, em Semanal na semana atual. Vindo do Dashboard geral, a aba 0 abre na mesma escala e no mesmo período. (Recusadas: abrir o geral no mês atual mesmo sem semana apurada; abrir o geral em Semanal.)
7. **PPC do período é soma, não média.** Cumpridos ÷ assumidos de todas as semanas apuradas do período, o mesmo cálculo do PPC geral. O consolidado das obras também soma as linhas, então a obra com mais compromissos pesa mais. A seta compara com o período anterior da mesma escala; no Personalizado, com o intervalo de mesmo tamanho imediatamente antes. (Recusadas: média simples dos PPCs semanais; consolidado como média das obras.)
8. **Séries e agrupamento.** As séries mostram 12 semanas no Semanal, 12 meses no Mensal, 8 trimestres no Trimestral e todos os anos no Anual. O Personalizado agrupa sozinho: até 16 semanas, por semana; até 24 meses, por mês; acima disso, por trimestre; "Agrupar por" deixa trocar. Vale para a série do curto prazo, a evolução da terminalidade e a curva S da aba 0. A linha da média da série continua sendo a média simples dos períodos mostrados. (Recusada: 12 colunas fixas em toda escala.)
9. **Fluxo dentro do período, retrato no sábado final.** Somado no período: compromissos e PPC, causas, pendências abertas e resolvidas, e o avanço físico do período (medido no fim menos medido no início, contra o planejado no mesmo intervalo). Retrato no sábado final: avanço acumulado medido × planejado, status dos vagões, takt vencido, restrições vencidas, tarefas do plano do mês desse sábado, pendências em aberto e tempo médio. Cada cartão e cada coluna diz qual dos dois é ("no período" ou "em 31/10"). (Recusada: tudo como retrato.)

### O que a tela mostra

10. **Comparativo das obras: uma linha por obra.** Uma coluna por indicador, com cor e texto em cada célula, e a última linha com o consolidado. Clicar no título ordena; clicar na obra abre a aba 0 dela no mesmo período. Obra sem dado do módulo mostra "—", com o motivo ao passar o mouse. O estado da obra é o pior entre os indicadores, como no cartão da lista de obras. Obra que só começou depois do período sai da tabela e é citada na linha de escopo. (Recusada: um cartão por obra.)
11. **Curto prazo comparado.** Barras do PPC do período por obra, com a linha dos 70% e a do consolidado; mapa de calor obra × período; Pareto das causas somando as obras, com a obra que mais contribui com cada causa; e "Empreiteiros em mais de uma obra", com o PPC de cada empresa em cada obra. Obra com menos de 4 semanas apuradas fica "em início", sem posição (a regra do ranking). Faixas de cor do PPC: 80% ou mais em verde, abaixo de 70% em âmbar, abaixo de 60% em vermelho. (Recusada: linhas sobrepostas no lugar do mapa de calor.)
12. **Longo prazo, vagões, médio prazo e terminalidade comparados.** Longo prazo: medido × planejado por obra, desvio em p.p., avanço no período e prazo contra a linha de base (faixas da aba 0: atrás do planejado em âmbar, mais de 10 p.p. em vermelho). Vagões: barra de status, takt vencido e restrições vencidas. Médio prazo: tarefas por situação, atrasadas, variação contra a linha de base e equipes superalocadas. Terminalidade: abertas × resolvidas no período, em aberto no fim, % resolvidas e tempo médio; e os responsáveis terceiros com mais pendências somando as obras. Cada quadro lista embaixo as obras sem dado dele. (Recusada: só a tabela.)
13. **Frase e seis cartões no topo.** Uma frase com os números já arredondados dos cartões (nunca os contradiz) e até seis cartões consolidados: PPC das obras, obras abaixo de 70%, obras atrás no físico, takt vencido, restrições vencidas e pendências em aberto. Cada cartão diz de que aba vem e quantas obras entram na conta. (Recusada: sem frase.) *Atualizado em 06/11/2026:* com a segurança do trabalho, o geral pode ter até **sete** cartões; o sétimo é "Apontamentos de segurança em aberto" (aba 6), e a frase ganha uma oração sobre a segurança. A aba 0 continua com até seis. Ver "[Segurança do trabalho no Dashboard geral (06/11/2026)](#segurança-do-trabalho-no-dashboard-geral-06112026)", regra 8.

### PDF, dados e celular

14. **PDF de quatro folhas, no padrão do fechamento.** A4 paisagem, cabeçalho "DASHBOARD GERAL DAS OBRAS" com escala e período. Folha 1: resumo, cartões, comparativo e PPC por obra; folha 2: curto prazo (mapa de calor, causas, empreiteiros); folha 3: longo prazo e vagões; folha 4: médio prazo e terminalidade. Saem só as folhas dos quadros presentes. Rodapé com período, obras, quem gerou e quando, e "Folha N de M". O PDF da aba 0 passa a mostrar a escala e o período no cabeçalho. (Recusada: uma folha só.) *Atualizado em 06/11/2026:* com o quadro de segurança marcado, sai uma **folha 5**, "Segurança do trabalho", no fim (seis números e os três blocos da tela); a folha 1 ganha as três colunas de segurança no comparativo e os sete cartões. Ver regra 11 da segurança.
15. **Dados: uma leitura única para longo prazo e terminalidade.** Curto prazo, vagões e médio prazo vêm do planejamento que já carrega todas as obras da pessoa. Longo prazo e terminalidade ganham uma rota de leitura que devolve as obras de uma vez, **sem as fotos**. Nenhuma tabela nova e nenhuma migração. Cada quadro aparece quando o dado dele chega; uma falha deixa só aquele quadro indisponível. (Recusada: as rotas atuais, uma chamada por obra.) *Atualizado em 06/11/2026:* a leitura única passa a trazer também os **apontamentos de segurança** de todas as obras, sem as fotos, e a lista única de tipos, uma vez; continua sem tabela nova e sem migração nova (usa a 0040, já aplicada). Ver regra 12 da segurança.
16. **Celular.** Mesmos quadros, em uma coluna; a tabela comparativa rola de lado com a coluna da obra fixa; o seletor de escala quebra em duas linhas. O PDF sai pelo computador. (Recusada: no celular, só cartões e tabela.)

### O que muda em cada quadro da aba 0 com a escala (do modelo)

| Quadro | Conta | Com a escala |
| --- | --- | --- |
| Curto prazo | PPC do período | soma das semanas apuradas; série de 12 semanas, 12 meses, 8 trimestres ou todos os anos; causas do período (com a posição no Pareto da obra) |
| Longo prazo | em 31/10 | medido × planejado no sábado final; curva S por mês, trimestre ou ano; avanço no período |
| Vagões | em 31/10 | status, takt vencido, dívidas e restrições no sábado final |
| Médio prazo | em 31/10 | plano do mês do sábado final; atrasadas no sábado final |
| Terminalidade | no período | abertas e resolvidas no período; em aberto no sábado final; evolução por mês, trimestre ou ano |

Na escala semanal a aba 0 mostra o que mostrava antes; os números de fluxo (`period-views.ts`) só aparecem fora dela.

## Próximas etapas (fora desta entrega, registradas no modelo)

- Meta de PPC por obra (hoje a referência é a mesma para todas: 70% e 80%).
- Exportar o comparativo para planilha.
- Comparar uma obra com a média das outras dentro da aba 0.

## Arquitetura

Tudo em `src/modules/dashboard/`, reaproveitando os quadros da aba 0. O cálculo do período é puro e testado; a tela e o PDF só montam o que ele devolve.

| Peça | Arquivo |
| --- | --- |
| Escalas e períodos, puro (regras 4 a 8): `DashboardScale`, `PeriodBucket`, `DashboardPeriod`, `PeriodSelection`, `PeriodContext`; `resolvePeriod`, `customPeriod`, `weekPeriod`, `periodOptions`, `switchScale`, `stepPeriod`, `selectionOf`, `autoGrouping`, `SERIES_LENGTH`, URL (`periodSearchEntries`/`parsePeriodParams`) | `src/modules/dashboard/period.ts` |
| Tipos dos fluxos por período que cada quadro preenche (regra 9): `BucketPpc`, `ShortTermPeriodView`, `LongTermPeriodView`, `WagonsPeriodView`, `TerminalityPeriodView` | `src/modules/dashboard/period-views.ts` |
| Seletor de escala e período, o mesmo nas duas telas: `ScaleButtons` e `PeriodControl` (duas peças, para cada tela marcar o tour em cada uma) | `src/modules/dashboard/period-picker.tsx` |
| Contrato da aba 0 com o período (`DashboardFilters.selection`, `DashboardReference.period`, `periodName`, `isWeekly`, URL da impressão) | `src/modules/dashboard/model.ts` |
| Quadros por período (preenchem as visões de `period-views.ts`) | `src/modules/dashboard/short-term-panel.ts`, `long-term-panel.ts`, `wagons-panel.ts`, `medium-term-panel.ts`, `terminality-panel.ts` e `panels/*.tsx` |
| Aba 0: carga com o período, tela, impressão e rota (lê `escala`/`periodo`/`de`/`ate`/`agrupar` ou o antigo `semana`) | `use-dashboard-data.ts`, `dashboard-overview.tsx`, `dashboard-print.tsx`, `src/app/(app)/obras/[obraId]/dashboard/page.tsx` |
| Dashboard geral, contrato (só tipos): `PortfolioRow`, `PortfolioTotals`, `PortfolioData`, `PortfolioState`, `PortfolioSourcesResponse` | `src/modules/dashboard/portfolio/types.ts` |
| URL do geral: `portfolioSearchParams`, `parsePortfolioParams`, `PORTFOLIO_PATH`, `portfolioPath`, `printPortfolioPath` | `src/modules/dashboard/portfolio/params.ts` |
| Extração por obra (uma linha do comparativo a partir dos quadros) | `src/modules/dashboard/portfolio/extract.ts` |
| Consolidação (totais, cartões, frase, mapa de calor, Pareto, empreiteiros, responsáveis, obras sem dado) | `src/modules/dashboard/portfolio/aggregate.ts` |
| Carga (planejamento já carregado + rota única), um estado por módulo | `src/modules/dashboard/portfolio/use-portfolio-data.ts` |
| Ajudantes da carga, comuns ao hook e ao servidor (movidos do hook em 08/11/2026, sem mudança) | `src/modules/dashboard/portfolio/sources.ts` |
| Composição no servidor, com as mesmas etapas do hook, e o texto para a Claudia geral (08/11/2026) | `src/modules/dashboard/portfolio/compose.ts` (`composePortfolio`), `src/modules/dashboard/portfolio/portfolio-text.ts` (`portfolioText`) |
| Tela do Dashboard geral | `src/modules/dashboard/portfolio/portfolio-overview.tsx` |
| Página de impressão (até 4 folhas) | `src/modules/dashboard/portfolio/portfolio-print.tsx` |
| Rota da página (`/dashboard`) | `src/app/(app)/dashboard/page.tsx` |
| Rota da impressão (`/imprimir/dashboard-geral`) | `src/app/imprimir/dashboard-geral/page.tsx` |
| Rota de leitura (`GET /api/dashboard/obras`): longo prazo (só com o módulo) e terminalidade sem fotos, para todas as obras liberadas | `src/app/api/dashboard/obras/route.ts`; desde 08/11/2026 os leitores ficam em `src/infrastructure/repositories/supabase/portfolio-sources.ts` (`readPortfolioSources`), que a Claudia geral também usa |
| Menu: `PortfolioLink` e `canComparePortfolio` (2+ obras, admin ou desenvolvedor) | `src/modules/layout/work-nav.tsx`, usado em `src/app/(app)/layout.tsx` |
| Migalha "Obras › Dashboard geral" | `src/modules/layout/top-bar.tsx` |
| Botão "Comparar obras" (`data-tour="obras-comparar"`) | `src/modules/obras/works-overview.tsx` |
| Tour da página (`steps`, `TourKey` `dashboardGeral`, `resolveTourKey('/dashboard')`) | `src/modules/tour/pages/dashboard-geral.ts`, registrado em `src/modules/tour/tours.ts` |
| Manual da assistente (`sections`, `screen: 'dashboard-geral'`) | `src/modules/agente/manual/dashboard-geral.ts`, registrado em `manual/index.ts` (`MANUAL_SECTIONS`, `SCREEN_LABEL`, nomes de busca) |
| Testes | `tests/dashboard-period.test.ts` e os testes dos quadros e do geral (ver "Validação") |

**Rotas:** `/dashboard` (a página, dentro do layout do sistema), `/imprimir/dashboard-geral` (a impressão, fora do layout, como a da aba 0) e `GET /api/dashboard/obras` (a leitura única).

**`GET /api/dashboard/obras`:** exige login; as obras são as liberadas para a pessoa. O longo prazo vem numa consulta só, e só para quem pode abrir o módulo (obra sem plano = sem dado; erro de banco = aviso em todas as obras). A terminalidade vem obra a obra, no máximo 4 ao mesmo tempo, sem fotos; sem a migração da terminalidade aplicada, nenhuma obra traz pendências. Erro numa obra fica só nela. O tempo de cada fase sai no cabeçalho `Server-Timing`. A resposta da rota (`PortfolioSourcesResponse`) traz `longTermAccess` (a pessoa pode abrir o longo prazo; senão nenhuma obra traz `longTerm`), `terminalityAvailable` (migração da terminalidade aplicada) e, por obra, `longTerm` (`null` = obra sem plano salvo; ausente = sem acesso ou erro, com `longTermError`) e `terminality` (pendências com `photos` vazio; ausente = indisponível ou erro, com `terminalityError`). *Atualizado em 06/11/2026:* a resposta ganhou `safetyAvailable` (migração 0040 aplicada), `safetyTypes` (a lista única de tipos, uma vez) e, por obra, `safety` (apontamentos só com as colunas do cálculo, sem descrição, local nem fotos; ausente = indisponível ou erro, com `safetyError`), numa leitura paginada de `safety_items` para todas as obras.

**Estados por módulo e por obra (`PortfolioCellStatus`):** `ready`, `absent` (sem dado, com o motivo do "—"), `loading`, `error` e `hidden` (a pessoa não pode abrir o módulo ou desmarcou o quadro).

## Regras de cálculo no período

### Comum: o período (`period.ts`)

- **Baldes.** Semana = a segunda-feira (`2026-10-26`); mês = `2026-10`; trimestre = `2026-T4`; ano = `2026`. Uma semana pertence ao balde da sua segunda-feira (`bucketKey`). Os baldes só têm as semanas até a atual; `nominalWeeks` conta as do calendário inteiro (o "M" de "N de M semanas").
- **Período (`DashboardPeriod`).** `weeks` (as segundas), `start` (segunda inicial), `end` (sábado da última semana), `lastWeek`, `partial` (contém a semana atual), `label`/`short` ("outubro de 2026"/"out/26"; "26/10 a 31/10/2026"/"26/10"; "4º trimestre de 2026 (out–dez)"/"4T26"), `of` ("do mês"), `series` e `previous`.
- **Referência.** `lastWeek` e `end` viram a semana e o sábado de referência dos quadros (`DashboardReference.week`/`weekEnd`): os retratos são tirados no sábado final, os fluxos somam as semanas de `weeks`.
- **Limites (`PeriodContext`).** `currentWeek` (segunda de hoje), `since` (primeira semana com dado: na aba 0, a primeira semana oferecida pela obra; no geral, a mais antiga entre as obras escolhidas) e `anchorWeek` (o balde padrão: na aba 0, a semana atual; no geral, a última semana antes da atual em que alguma obra escolhida tem todas as linhas com Status, regra 6). Chave ausente, inválida ou fora dos limites cai no balde de `anchorWeek`.
- **Lista de períodos (`periodOptions`).** Do balde atual ao de `since`, do mais novo ao mais antigo, só baldes com alguma semana até a atual; o atual leva " · parcial".
- **Setas (`stepPeriod`).** Um balde para trás ou para frente; no personalizado, o mesmo número de semanas. Ausente (botão desabilitado) quando sairia dos limites.
- **Troca de escala (`switchScale`).** Mantém o lugar: o balde da nova escala que contém a última semana do período; para o personalizado, o intervalo do período atual com agrupamento automático.
- **Personalizado (`customPeriod`).** De e até invertidos se preciso; "de" recua para a segunda, "até" vai ao sábado e não passa da semana atual. Sem datas na URL: as 12 semanas até a atual (`DEFAULT_CUSTOM_WEEKS`). O anterior é o intervalo de mesmo número de semanas imediatamente antes.
- **Série (`SERIES_LENGTH`).** 12 semanas, 12 meses, 8 trimestres, todos os anos, terminando no período e sem recuar antes de `since`. Personalizado: `autoGrouping` agrupa por semana até 16 semanas, por mês até **104 semanas** (os "24 meses" da regra 8) e por trimestre acima; "Agrupar por" oferece automático, semana, mês e trimestre. No personalizado, o primeiro e o último balde da série são cortados nas bordas do intervalo, mantendo o rótulo do balde.
- **Anterior.** O balde anterior da mesma escala; ausente antes da primeira semana com dado.
- **Véspera do período** = o domingo antes da segunda-feira inicial. Medição datada nesse domingo conta no início; a da segunda já é do período.

### Curto prazo (aba 4)

- **Semana apurada** = todas as linhas com Status. **Fluxo, `BucketPpc` por balde** (o período, o anterior e cada coluna da série): `planned`/`fulfilled` das semanas apuradas, `closedWeeks`, `openWeeks`, `pending` (linhas sem Status nas semanas em aberto) e `percent` = Σ cumpridos ÷ Σ assumidos das semanas apuradas, ausente sem semana apurada (regra 7). A semana em aberto fica fora do PPC e é contada à parte.
- **Série e média (`ShortTermPeriodView`):** os baldes da série; `average` = média simples dos baldes com PPC (regra 8); causas do período = as linhas com Não de todas as semanas do período, **inclusive as em aberto** (como "Causas na semana" já fazia), com a posição de cada causa no Pareto da obra.
- **Na aba 0, fora da escala semanal:** o cartão "PPC do mês" (do trimestre, do ano, do período), com a etiqueta "parcial · N de M semanas apuradas" no período em andamento e a dica "30 de 40 compromissos · ▲ 5 p.p. vs set/26". A frase: "Em outubro de 2026 a obra cumpriu 75% do que assumiu (30 de 40 compromissos em 3 semanas apuradas; 1 semana em aberto fica fora), 5 p.p. acima de setembro." (período parcial acrescenta "até agora"; com recorte, "o recorte de empreiteiro cumpriu"). O quadro vira "PPC do mês e dos anteriores", com três números ("PPC do mês", "vs anterior", "Semanas apuradas"), as barras por balde (faixa âmbar no analisado, hachura no balde só com semana em aberto, tracejado da média) e "Causas do mês". O Pareto da obra, o histórico e o ranking não mudam. No PDF, o quadro fora da escala semanal não traz as causas do período (como a semanal, que no papel também não traz as da semana).
- **Retrato até o fim do período:** PPC geral (`overall`) desde a primeira semana até o sábado final, somando linhas.
- **No geral (`PortfolioShort`):** `delta` = diferença entre os valores **arredondados** do período e do anterior; `early` = menos de 4 semanas apuradas até o fim do período ("em início", sem posição, regra 11); `position` = posição pelo PPC do período entre as obras com PPC e fora de "em início"; `companies` = linhas das semanas apuradas do período por empresa (coluna Empresa, `key` sem acento nem caixa).
- **Semana 1 de cada obra no geral** = a primeira semana com linha no curto prazo (`PortfolioRow.firstWeek`). Obra cuja primeira semana é posterior ao sábado final vai para `notStarted` e é citada na linha de escopo (regra 10). Na aba 0 a semana 1 continua sendo a das Configurações da obra (sem ela, a primeira com linha).
- **Faixas do PPC no geral:** 80% ou mais, bom; abaixo de 70%, atenção; abaixo de 60%, crítico; entre 70% e 80%, neutro. As faixas se aplicam ao **valor arredondado** que aparece na tela: 69,6% aparece como 70% e não conta como abaixo de 70%.
- **Posição:** empate exato divide a posição (1º, 1º, 3º).

### Longo prazo (aba 1)

- **Retrato no sábado final:** medido = última medição até o sábado; planejado no sábado pela linha de base mais recente (sem ela, plano vivo; `plannedSource`); desvio = medido − planejado em p.p.; prazo (`slip`) = término do plano vivo contra o da linha de base, em dias (positivo = atraso). Faixas: atrás do planejado, atenção; mais de 10 p.p. atrás, crítico.
- **Fluxo (`LongTermPeriodView`):** `measuredAtStart` = medido na véspera; `plannedAtStart`; `measuredGain` = medido no fim − medido no início e `plannedGain` = planejado no fim − planejado no início, **sobre os valores arredondados**; sem medição antes do período, o ganho é o medido no fim; ausente sem medição até o fim.
- **Na aba 0, fora da escala semanal:** a curva S marca a data como "31/10" e ganha a faixa "Período analisado"; o quadro mostra o cartão "Avanço no mês" (no trimestre, no ano, no período).

### Vagões (aba 2)

- **Retrato no sábado final:** status (`byStatus`), takt vencido, restrições vencidas e dívidas abertas, como na aba 0.
- **Fluxo (`WagonsPeriodView`):** restrições resolvidas (status Resolvida com data de resolução entre a segunda inicial e o sábado final) e criadas no mesmo intervalo, ambas com o recorte de empreiteiro.
- **Na aba 0, fora da escala semanal:** os retratos dizem "em 31/10"; aparece "Restrições resolvidas no mês: N"; a dica do cartão de restrições troca "prazo pelo lead time" pelas resolvidas no período.

### Médio prazo (aba 3)

- **Só retrato:** o plano vivo do mês do **sábado final** (sem ele, o mais recente até aquele mês, ou o mais recente de todos). Exemplo: o 3º trimestre de 2026 termina na semana de 28/09 (que começa em setembro), cujo sábado é 03/10, então lê o plano de outubro. Tarefas concluídas, em andamento e não iniciadas (só folhas); atrasadas (término previsto < sábado e % < 100); variação do término contra a linha de base congelada mais recente, em dias úteis (ausente sem linha de base); equipes superalocadas na última semana do período.
- **Na aba 0, fora da escala semanal:** "em 31/10 · plano de outubro", "Atrasadas em 31/10" e a superalocação "na última semana".

### Terminalidade (aba 5)

- **Fluxo (`TerminalityPeriodView`):** `opened` (observadas no período), `resolved` (corrigidas no período), `averageDaysToResolve` = média de dias da observação à correção das resolvidas no período, **sem arredondar no cálculo** (a tela arredonda; correção datada antes da observação conta 0 dia).
- **Retrato:** `openAtStart` (abertas na véspera) e em aberto no sábado final; a conta fecha: **em aberto no início + abertas − resolvidas = em aberto no fim**. `percentLabel` = % resolvidas desde a primeira pendência até o sábado final, como a aba 5. `openByContractor` = abertas no sábado final por responsável terceiro, todas (o geral soma as obras e mostra até 6).
- **Série (`buckets`):** cada balde vai da segunda-feira até o domingo antes do balde seguinte (o último para no sábado final), com abertas, resolvidas e o saldo em aberto no fim dele; por isso o saldo do balde anterior é igual ao em aberto no início do seguinte. Na escala semanal os baldes são idênticos às 12 semanas de antes.
- **Na aba 0, fora da escala semanal:** "Abertas no mês", "Resolvidas no mês", "Em aberto em 31/10 (eram N em …)" e a evolução por balde.
- **Sem fotos no geral:** a rota única devolve as pendências com `photos` vazio (regra 15).

### Consolidado do geral (`PortfolioTotals`)

- **Curto prazo:** soma das linhas de todas as obras (PPC e PPC geral); o anterior soma as obras que têm período anterior; `delta` sobre valores arredondados; `withPpc` = obras com PPC no período; `below70` = as obras abaixo de 70% (pelo valor arredondado).
- **Longo prazo:** obras com medição, obras atrás (`delta` < 0) e a pior.
- **Vagões:** takt vencido e restrições vencidas somados, com quantas obras têm cada um; restrições resolvidas no período somadas.
- **Médio prazo:** atrasadas somadas e quantas obras têm atrasadas.
- **Terminalidade:** em aberto, em aberto na véspera, abertas e resolvidas somadas; tempo médio **ponderado pelas resolvidas** de cada obra.
- **Estado da obra:** o pior tom entre os indicadores dos módulos **presentes e visíveis** da linha (em dia, atenção, crítico), como no selo do cartão da lista de obras; sempre com o texto (`stateLabel`). Módulo escondido em "Quadros" ou sem acesso não puxa o estado; a terminalidade não tem faixa e não muda o estado; "Sem apuração" só quando a obra não tem nenhum indicador. Isso difere do modelo HTML, que ignorava os quadros escondidos só na tela. *Atualizado em 06/11/2026:* a segurança do trabalho também não muda o estado (regra 9 da segurança).
- **Mapa de calor (`PortfolioHeat`):** só as obras que têm curto prazo; célula vazia quando a obra não tem linha no balde; a linha "Todas" soma as linhas das obras; no personalizado nenhum balde fica marcado como o analisado.
- **Empresas e responsáveis:** pareados pelo nome sem acento nem caixa; o nome exibido é a grafia com mais linhas (ou pendências); as pendências sem responsável terceiro ficam num item só, "Sem responsável".
- **Cartões (regra 13):** os dois do curto prazo (PPC das obras, obras abaixo de 70%) aparecem sempre que o módulo está visível, com "—" sem semana apurada; os demais só quando alguma obra tem dado do módulo. Sem curto prazo, o primeiro cartão que sobra vira o principal. *Atualizado em 06/11/2026:* o sétimo cartão, "Apontamentos de segurança em aberto", segue a mesma regra dos demais (ver a seção da segurança).
- **Frase:** o PPC das obras e a comparação com o anterior, a melhor e a pior, as obras em início, o físico e a terminalidade (vagões não entram na frase). Período parcial: "(parcial: N de M semanas encerradas)", em que N conta as semanas do calendário que já terminaram (o modelo dizia "apuradas"; trocado em 04/11/2026 porque a frase podia dizer "9 de 13 semanas apuradas" e logo depois "nenhuma obra tem semana apurada"); na escala semanal, "(semana em andamento)". *Atualizado em 06/11/2026:* a frase ganha, no fim, a oração da segurança do trabalho (ver a seção da segurança).

### Carga do geral (`use-portfolio-data.ts`)

*08/11/2026:* a Claudia geral (admin) repete estas etapas no servidor com `composePortfolio` (`portfolio/compose.ts`), sobre as mesmas funções puras e os mesmos leitores, para o panorama dela ter os números desta página. Os ajudantes que viviam no hook foram para `portfolio/sources.ts` sem mudança; o hook só trocou os imports.

- **Âncora (regra 6):** a última semana antes da atual em que alguma das obras escolhidas tem todas as linhas com Status; o geral abre no balde dela (em Mensal, o mês).
- **Primeira semana (`since`):** a mais antiga entre as obras escolhidas.
- **Seleção de obras:** uma seleção na URL sem nenhuma obra válida (não liberada, inexistente) volta para todas.
- **Obra que começa depois do período:** não monta quadros; vai para `notStarted` e é citada na linha de escopo.
- **Rota:** se `GET /api/dashboard/obras` responder 403, longo prazo e terminalidade ficam escondidos; sem a migração da terminalidade, aparece o aviso "A terminalidade não está disponível neste ambiente."; erro numa obra aparece só naquela célula e no aviso de indisponível. *Atualizado em 06/11/2026:* sem a migração 0040, o motivo do "—" de segurança é "A segurança do trabalho não está disponível neste ambiente."; falha na leitura da segurança deixa só o quadro de segurança indisponível.

## URL

- **Aba 0** (`/obras/{obra}/dashboard` e `/imprimir/dashboard/{obra}`):
  - semanal: `semana=AAAA-MM-DD` (o formato dos links que já existiam, que continua valendo; qualquer dia vira a segunda);
  - mensal, trimestral e anual: `escala=mes&periodo=2026-10`, `escala=trimestre&periodo=2026-T4`, `escala=ano&periodo=2026`;
  - personalizado: `escala=personalizado&de=AAAA-MM-DD&ate=AAAA-MM-DD`, mais `agrupar=semana|mes|trimestre` quando não é o automático;
  - também valem `escala=semana&periodo=…` e `escala=semana&semana=…`; chave inválida ou fora dos limites cai no padrão;
  - na tela, trocar escala ou período atualiza o endereço sem recarregar (só escala e período); na impressão seguem também `empreiteiro` (repetido), `pavimento` (repetido) e `quadros` (separados por vírgula).
- **Geral** (`/dashboard` e `/imprimir/dashboard-geral`): os mesmos parâmetros de período, mais `obra=` repetido (as obras escolhidas; ausente = todas as liberadas) e `quadros=` separados por vírgula (ausente = todos os que a pessoa pode abrir). A tela e a impressão leem os mesmos parâmetros (`parsePortfolioParams`), para o PDF sair igual à tela. *Atualizado em 06/11/2026:* `quadros=` aceita também `seguranca` (`isPortfolioModule`); a aba 0 continua aceitando só os cinco quadros dela.
- **Do geral para a aba 0:** clicar numa obra abre `/obras/{obra}/dashboard` com os parâmetros de período do geral (regra 6).

## Tour e manual da assistente

- **Tour do Dashboard geral** (`src/modules/tour/pages/dashboard-geral.ts`, export `steps`, `TourKey` `dashboardGeral`): 18 passos próprios na ordem da tela (introdução sem alvo, cabeçalho, "Como funciona", filtros, escala, período, obras, quadros, linha de escopo, frase, cartões, comparativo, PPC por obra, mapa de calor e causas, empreiteiros, outros quadros, "Gerar PDF", nota final), mais os 2 comuns de `tours.ts` (o da assistente é pulado, porque a assistente não abre fora das obras). Alvos `data-tour`: `geral-cabecalho`, `geral-ajuda`, `geral-filtros`, `geral-escala`, `geral-periodo`, `geral-obras`, `geral-quadros`, `geral-escopo`, `geral-resumo`, `geral-cartoes`, `geral-comparativo`, `geral-curto`, `geral-mapa`, `geral-empreiteiros`, `geral-modulos`, `geral-pdf`, `geral-rodape`. *Atualizado em 06/11/2026:* 20 passos próprios: o passo "Empreiteiro" (`geral-empreiteiro`, 05/11/2026) e o passo "Segurança do trabalho" (`geral-seguranca`), logo depois de `geral-modulos`; os passos da frase, dos cartões, dos quadros e do PDF citam a segurança.
- **Tour da aba 0:** `dash-semana` virou `dash-escala` e `dash-periodo` (16 passos próprios); os passos do quadro e do PDF citam o período, o "Avanço no mês" e a faixa "Período analisado".
- **Tour da lista de obras** (`obras.ts`): passo novo "Comparar obras" (`obras-comparar`), logo depois da introdução; o passo "Abrir a obra" foi corrigido para a aba 0 (dizia "cronograma de curto prazo", anterior à aba 0).
- **Manual** (`src/modules/agente/manual/dashboard-geral.ts`, export `sections`, `screen: 'dashboard-geral'`, rótulo "Dashboard geral (todas as obras)"), 7 seções: `dashboard-geral-visao-geral` (o que é, onde fica, quem vê, a página de cima para baixo, a assistente só dentro da obra), `dashboard-geral-escalas-e-periodo` (vale também para a aba 0), `dashboard-geral-comparativo-das-obras` (frase, cartões, tabela, estado, "—"), `dashboard-geral-curto-prazo-comparado` (barras, em início, faixas, mapa de calor, causas, empreiteiros), `dashboard-geral-outros-quadros` (fluxo × retrato por módulo), `dashboard-geral-pdf` e `dashboard-geral-duvidas-comuns` (número diferente da aba 0, obra que não aparece, item do menu, "—", parcial, soma e não média, filtro de empreiteiro, o que fica para depois). Como a assistente só abre dentro de uma obra, estas seções respondem a quem pergunta de lá. *Atualizado em 06/11/2026:* a segurança do trabalho entrou nas seções existentes, sem seção nova (ver a seção da segurança).
- **Manual da aba 0** (`dashboard.ts`): a seção `dashboard-filtros-semana-analisada` (mesmo id) passou a explicar escala e período e o "somado no período × retrato no sábado final"; as demais trocaram "semana analisada" por "período" onde mudou; as dúvidas comuns ganharam "Onde foi parar a Semana analisada?", "Por que o PPC do mês não é a média das semanas?" e "O número é diferente do Dashboard geral".

## Filtro de empreiteiro no Dashboard geral (05/11/2026)

Pedido do usuário logo depois da publicação: "além de filtrar por obra, permita que a gente filtre por empreiteiro". Era a alternativa recusada da regra 3; foi implementada sem novo modelo, com o comportamento do mesmo filtro na aba 0.

- **Seletor "Empreiteiro"** ao lado de "Obras" (`data-tour="geral-empreiteiro"`), com as empresas de todas as obras escolhidas: coluna Empresa do curto prazo (`shortTermCompanies`), responsável terceiro da terminalidade (`terminalityCompanies`, quando a rota responde) e empresa das equipes. Grafias equivalentes (sem acento nem caixa, `companyKey`) viram uma opção só, somando as contagens.
- **Recorte:** os nomes vão a `filters.companies` de cada construtor, como na aba 0: curto prazo pela coluna Empresa, vagões e médio prazo pela empresa da equipe, terminalidade pelo responsável terceiro. Longo prazo não se aplica (medição por serviço). PPC geral e "em início" continuam da obra inteira (`whole.overall`), como o ranking da aba 0.
- **Obras sem o empreiteiro:** com recorte, a obra escolhida onde nenhuma das empresas aparece (em nenhuma das três fontes) sai das linhas (`PortfolioReady.withoutCompany`); a linha de escopo e o rodapé do PDF dizem quais. Enquanto a rota não responde, a presença é decidida só pelo curto prazo e pelas equipes.
- **"Empreiteiros em mais de uma obra"** mostra só as empresas escolhidas (continua exigindo duas obras ou mais).
- **URL:** `empreiteiro=` repetido, o mesmo nome do parâmetro da aba 0. Clicar numa obra abre a aba 0 no mesmo período e com o mesmo recorte (a página da aba 0 passou a ler `empreiteiro=` como recorte inicial, e o seletor acende a opção de grafia equivalente). O PDF sai com o recorte.
- **Arquivos:** `portfolio/types.ts` (`PortfolioInput.companies`, `PortfolioReady.companyOptions` e `withoutCompany`), `portfolio/params.ts`, `portfolio/use-portfolio-data.ts`, `portfolio/portfolio-overview.tsx`, `portfolio/portfolio-print.tsx`, `dashboard-overview.tsx` e a página da aba 0; tour (passo "Empreiteiro") e manual (dúvida "Dá para filtrar por empreiteiro aqui?").

## Validação

Rodada de 04/11/2026, ao fim da implementação (seis agentes em paralelo, por posse de arquivo, e o coordenador nos arquivos compartilhados):

- **Sequência do CI, toda verde:** `npm run typecheck` sem erro; `npm run lint` com 0 erros (29 avisos, todos anteriores, nenhum nos arquivos novos ou alterados); `npm run format:check` conforme; `npm test` com 968 de 968; `npm run validate:migrations` OK (nenhuma migração nova); `npm run build` com as variáveis do CI, com as rotas `/dashboard`, `/imprimir/dashboard-geral` e `/api/dashboard/obras` no resultado; `npm run test:e2e` com 8 de 8.
- **Testes novos ou ampliados:** `tests/dashboard-period.test.ts` (11, o modelo do período, a URL e a compatibilidade de `referenceOf`); `dashboard-short-term` (16, 6 novos), `dashboard-long-term` (15, 4 novos), `dashboard-terminality` (21, 7 novos), `dashboard-wagons` (19, 5 novos), `dashboard-medium-term` (13, 3 novos), `dashboard-portfolio` (17, cálculo do geral) e `dashboard-portfolio-route` (7, partes puras da rota). Os testes antigos da aba 0 passam sem nenhuma mudança de expectativa.
- **Escala semanal igual a antes:** os agentes renderizaram, fora do navegador (`react-dom/server`), os quadros de curto prazo, vagões e médio prazo nas variantes de tela e papel, com os mesmos dados, no código novo e no do commit `982a192`: o HTML saiu idêntico.
- **Fora do navegador:** os quadros nas seis situações de escala, nas duas variantes, sem erro de execução; o gráfico de barras por período e o comparativo/mapa de calor do geral foram convertidos em imagem e conferidos com dados inventados, no computador e na largura de celular. O cálculo do geral rodou de ponta a ponta sobre os dados de demonstração do repositório nas cinco escalas, sem erro (os dados de demonstração só têm a semana atual em aberto, então a frase diz que nenhuma obra tem semana apurada).
- **Correção feita na revisão:** a frase do geral dizia "parcial: 9 de 13 semanas apuradas" contando semanas do calendário; passou a "semanas encerradas" (ver "Frase", acima). Também: a semana atual na lista da aba 0 deixou de sair com duas marcas ("(atual) · parcial"), e o item do menu e o botão "Comparar obras" passaram a contar as obras da mesma forma.
- **Não validado:** nenhuma das duas telas foi aberta logada (o login exige Google); o PDF do geral e o da aba 0 fora da escala semanal não foram gerados num navegador real; o tempo da rota `GET /api/dashboard/obras` com o volume real (Blentt e Mozine com milhares de linhas, terminalidade importada) não foi medido; o celular não foi testado num aparelho.

## Pendências

- **Publicado em 04/11/2026** (commit `de1b449`, deploy conferido pela troca dos arquivos da página de login; CI do GitHub verde). O filtro de empreiteiro do geral (05/11/2026) entra no commit seguinte. *Atualizado em 06/11/2026:* o filtro de empreiteiro entrou no commit `e700ad2`.
- **Validação logada em produção:** abrir o Dashboard geral com as obras reais e conferir, num mesmo período, que a linha de cada obra bate com a aba 0 dela (o clique na obra leva ao mesmo período); conferir o padrão "Mensal, mês mais recente com semana apurada" e o item do menu para quem tem uma obra só.
- **PDF no navegador real:** gerar o do geral (até 4 folhas) e o da aba 0 em escala mensal e personalizada, em Chromium e Safari; a descrição do quadro do curto prazo no papel pode ocupar 2 ou 3 linhas na folha de 732 px.
- **Tempo da rota do geral:** medir pelo `Server-Timing` (fases `auth`, `longTerm`, `terminality`); o cálculo de todas as obras roda no navegador a cada troca de período.
- **Divergências conhecidas, registradas para o usuário decidir se quiser:** o tempo médio da terminalidade no geral é das resolvidas no período (fluxo), enquanto a regra 9 o listava como retrato; as faixas do PPC no geral (80/70/60 sobre o período) diferem das do cartão da lista de obras (80/60 sobre a última semana apurada); a lista de períodos traz todo balde entre a primeira semana com dado e hoje, inclusive meses sem linha; a semana 1 de cada obra no geral é a primeira semana com linha (não a das Configurações), então "em início" pode diferir da aba 0 numa obra como a Essenza.

- **Leitura da terminalidade sem fotos (anotado durante a implementação):** o repositório da terminalidade ainda lê a tabela de fotos, e a rota `GET /api/dashboard/obras` só as descarta antes de responder. Se o tempo pesar com o volume real (ver o `Server-Timing`), criar no repositório uma leitura sem fotos.

---

## Segurança do trabalho no Dashboard geral (06/11/2026)

Terceiro modelo aprovado sobre o dashboard: a vistoria dos TSTs (aba 6, ver [Segurança do trabalho](seguranca-trabalho.md)) entra no Dashboard geral, comparando as obras. **Só no geral nesta etapa:** a aba 0 de cada obra continua com os cinco quadros dela. **Nenhuma migração nova e nenhuma tabela nova:** os dados vêm das tabelas da 0040, já aplicada no `takt-hub` em 05/11/2026.

**Estado em 06/11/2026:** implementado e publicado no commit "Dashboard geral: quadro de segurança do trabalho". Feito por posse de arquivo: o coordenador nos dados, na rota e nos testes; um agente na tela e no PDF; outro na documentação, no manual da assistente e no tour. O que foi conferido de fato está na subseção "Validação".

### O pedido

Em 06/11/2026 o usuário pediu: "adicione no dashboard geral os dados de segurança do trabalho também". Seguindo o combinado de 30/10/2026 (modelo de UX antes do código), o modelo "Segurança no Dashboard geral" foi publicado (<https://claude.ai/artifact/CWtDKjWJW88FmGpVMaoPwU>) com a tela (filtros, frase, sete cartões, comparativo e o quadro novo), a folha 5 do PDF e as 12 regras numeradas, com dados de exemplo (as seis obras fictícias do modelo do geral, Horizonte, Mirante, Jardins, Aurora, Vista Mar e Parque, em Mensal, outubro de 2026). O usuário respondeu "aprovado, pode seguir e commitar". As 12 regras abaixo valem como especificação; cada uma traz a recomendação aprovada, e a alternativa recusada fica registrada entre parênteses.

### Regras aprovadas (especificação)

1. **Onde a segurança entra e quem vê.** Um cartão no topo, uma frase no resumo, três colunas no comparativo, o quadro "Segurança do trabalho" (número 6) depois da terminalidade, a chave "Segurança" no seletor "Quadros" e a folha 5 do PDF. Quem tem a obra liberada vê, como na aba 6, que é aberta a todos (no catálogo de módulos, `seguranca` é `open: true`). (Recusada: mostrar só para administradores e TSTs.)
2. **Só no Dashboard geral nesta etapa.** Foi o pedido. A aba 0 de cada obra fica como está: clicar numa obra no comparativo continua abrindo a aba 0 dela, ainda sem o quadro de segurança. (Recusada: também na aba 0, com o mesmo período, as roscas da aba 6 e o quadro mês a mês por tipo.)
3. **Que data conta.** **Feitos** contam pela data do apontamento dentro do período (a mesma data do filtro de período da aba 6). **Finalizados** contam pela data de correção dentro do período. **Em aberto** e **abertos há mais de 7 dias** são o retrato no sábado final: apontado até ele e não corrigido até ele. É a mesma divisão da terminalidade: fluxo no período, retrato no fim. (Recusada: tudo como retrato no sábado final.)
4. **Período em semanas inteiras, como o resto do geral.** Outubro de 2026 vai da semana de 05/10 à de 26/10 e conta até o sábado 31/10, igual ao curto prazo e à terminalidade, para as colunas da mesma linha falarem do mesmo intervalo. (Recusada: datas exatas do calendário só para a segurança, 01/10 a 31/10, diferente dos outros quadros.)
5. **O histórico da planilha conta igual.** Os 3.261 apontamentos importados da "SST - Controle geral" (origem `planilha`) são as vistorias reais de antes do sistema e entram nas contas como os lançados no sistema, para dar para ver meses e trimestres passados. (Recusada: contar só o lançado no sistema; o quadro ficaria quase vazio até novembro de 2026.)
6. **Três colunas no comparativo, no grupo "Segurança".** "Em aberto" (no sábado final, com a variação no período embaixo), "Feitos / finaliz." (no período) e "> 7 dias" (no sábado final, em vermelho quando há algum). Clicar no título ordena, como nas outras colunas; a última linha soma as obras. (Recusada: uma coluna só, "Em aberto".)
7. **Três blocos no quadro.** Feitos × finalizados por obra, com em aberto (e a variação), abertos há mais de 7 dias e média de dias para resolver; risco dos feitos por obra, numa barra pela consequência, com os graves (Morte + Severa) e uma linha "Todas"; e os tipos com mais apontamentos, somando as obras, já que a lista de tipos é a mesma em todas. Embaixo, as obras sem apontamento. (Recusada: trocar o bloco de tipos por um mapa de calor obra × mês com a quantidade de apontamentos feitos.)
8. **Sete cartões no topo.** Entra o cartão "Apontamentos de segurança em aberto", com a seta da variação no período e a dica "N feitos e N finalizados no período · N obras". O topo passa de até seis para até sete cartões (numa linha no computador, um pouco mais estreitos), e a folha 1 do PDF passa a ter sete colunas de cartões. (Recusada: manter seis cartões e citar a segurança só na frase do resumo.)
9. **O estado da obra não muda.** A coluna "Estado" (Em dia, Atenção, Crítico) continua vindo do curto prazo, do longo prazo, dos vagões e do médio prazo. A terminalidade também não entra nela. (Recusada: apontamento aberto há mais de 7 dias deixa a obra pelo menos em "Atenção".)
10. **Filtro de empreiteiro.** A vistoria não registra a empresa responsável. Com um empreiteiro escolhido, o quadro mostra a vistoria inteira das obras que continuam na tela e avisa no subtítulo: "sem recorte de empreiteiro". (Recusada: esconder o quadro, as colunas e o cartão de segurança enquanto houver empreiteiro escolhido.)
11. **Folha própria no PDF.** A folha 5, "Segurança do trabalho", sai no fim, só quando o quadro está marcado, com seis números e os três blocos da tela. (Recusada: pôr a segurança na folha 4, junto do médio prazo e da terminalidade, mais apertada.)
12. **De onde vêm os dados.** A mesma leitura que o geral já faz de uma vez para todas as obras (`GET /api/dashboard/obras`) passa a trazer também os apontamentos de segurança, sem as fotos. Nenhuma tabela nova e nenhuma migração. Se essa parte falhar, só o quadro de segurança fica indisponível e o resto da página abre normalmente. (Recusada: uma chamada separada por obra, mais lenta com muitas obras.)

### O que a pessoa vê (textos do modelo)

- **Frase do resumo**, no fim: "A segurança do trabalho fecha o período com N apontamentos em aberto, X a mais/menos que no início, Y há mais de 7 dias."
- **Cartão** "Apontamentos de segurança em aberto" (aba 6): o valor é o em aberto no sábado final, somando as obras; a etiqueta é a seta da variação contra a véspera do período; a dica, "N feitos e N finalizados no período · N obras".
- **Comparativo:** as três colunas da regra 6, com "—" na obra sem dado.
- **Quadro 6, "Segurança do trabalho"** (`data-tour="geral-seguranca"`): subtítulo com o período e o em aberto no sábado final ("outubro de 2026 · 32 em aberto em 31/10" no modelo), mais "sem recorte de empreiteiro" quando há empreiteiro escolhido. Blocos: "Apontamentos feitos × finalizados no período" (duas barras por obra; à direita, em aberto e a variação, "> 7 d" e a média de dias); "Risco dos apontamentos feitos no período" (barra empilhada pela "Risco: consequência", da mais grave para a mais leve, com as cores dos chips da aba 6; à direita, os graves e a parte deles nos feitos da obra; última linha "Todas"); "Tipos com mais apontamentos no período, somando as obras" (até 6 tipos, o total e a contagem por obra pelo código). Embaixo, as obras sem apontamento.
- **Folha 5 do PDF:** faixa "Folha 5 · Segurança do trabalho (aba 6)"; seis números (em aberto no sábado final com a variação e o número do início; abertos há mais de 7 dias, "em N obras"; feitos no período; finalizados no período; média de dias para resolver; graves, com a parte nos feitos); os três blocos; rodapé com o período, as obras e as obras sem apontamentos.

### Arquitetura

| Peça | Arquivo |
| --- | --- |
| Contrato: `PortfolioModule` (`DashboardModule` mais `seguranca`), `PORTFOLIO_MODULES` (os cinco da aba 0 mais `{ id: 'seguranca', number: 6, label: 'Segurança do trabalho' }`), `isPortfolioModule`, `moduleInfo` para os dois tipos, `KpiCard.module` aceitando `seguranca`. `DASHBOARD_MODULES` (aba 0) continua com cinco | `src/modules/dashboard/model.ts` |
| Tipos do geral: `PortfolioSafety` (o bloco da obra), `PortfolioTotals.safety`, `PortfolioSafetyTypes` e `PortfolioData.safetyTypes`; `status`, `noData`, `access`, `loading` e `unavailable` passam a ser por `PortfolioModule`; `PortfolioSourcesResponse` com `safetyAvailable`, `safetyTypes` e, por obra, `safety`/`safetyError` | `src/modules/dashboard/portfolio/types.ts` |
| Cálculo da obra, puro: `buildSafetyBlock(items, types, { start, end }, today)`; devolve `undefined` quando não há apontamento até o sábado final | `src/modules/dashboard/portfolio/safety.ts` |
| Linha do comparativo: `PortfolioWorkInput.safety` (ausente = escondido), `ABSENT_REASON.seguranca`; a segurança não entra em `workState` (regra 9) | `src/modules/dashboard/portfolio/extract.ts` |
| URL: `quadros=seguranca` (`parsePortfolioParams` filtra por `isPortfolioModule`) | `src/modules/dashboard/portfolio/params.ts` |
| Consolidado, cartão, frase, tipos somando as obras e obras sem dado | `src/modules/dashboard/portfolio/aggregate.ts` |
| Carga: o bloco de cada obra a partir da resposta da rota, com o período do geral | `src/modules/dashboard/portfolio/use-portfolio-data.ts` |
| Leitura no banco: `loadSafetyOverview(workIds)`, a lista única de tipos e os apontamentos de várias obras numa leitura paginada, só com as colunas do cálculo (obra, tipo, consequência, data do apontamento, situação e data de correção; sem descrição, local nem fotos); sem a 0040, `SafetyUnavailableError` | `src/infrastructure/repositories/supabase/safety-repository.ts` |
| Rota de leitura: `safetyAvailable`, `safetyTypes` e, por obra, `safety` (`PortfolioSafetyItem[]`) ou `safetyError` ("Não foi possível carregar os apontamentos de segurança."); a aba 6 é aberta a todos, então não há conferência de módulo | `src/app/api/dashboard/obras/route.ts` |
| Tela: chave "Segurança" em "Quadros", colunas, cartão e quadro 6 | `src/modules/dashboard/portfolio/portfolio-overview.tsx` (e os gráficos e estilos do geral, se preciso) |
| PDF: folha 5, colunas e sete cartões na folha 1 | `src/modules/dashboard/portfolio/portfolio-print.tsx` |
| Tour: passo "Segurança do trabalho" (`geral-seguranca`), logo depois de `geral-modulos`; frase, cartões, quadros e PDF citam a segurança | `src/modules/tour/pages/dashboard-geral.ts` |
| Manual da assistente: a segurança nas sete seções existentes, sem seção nova | `src/modules/agente/manual/dashboard-geral.ts` |

Os testes são `tests/dashboard-portfolio-safety.test.ts` (novo, 10 testes) e `tests/dashboard-portfolio.test.ts` (as linhas de teste ganharam o estado `seguranca`); a tela e o PDF tocam também `portfolio-charts.tsx` e `portfolio-styles.ts`.

Reaproveitado da aba 6, sem cópia: `SAFETY_CONSEQUENCES` (ordem da consequência, de `src/domain/safety.ts`), `OPEN_OVER_DAYS` (7), `NONE` e `NO_TYPE_LABEL` ("Sem tipo"), de `src/modules/seguranca/safety-view.ts`.

### Regras de cálculo (`safety.ts`)

- **Período:** `start` = a segunda-feira inicial e `end` = o sábado final do período do geral (semanas inteiras, regra 4). **Véspera** = o domingo antes de `start`.
- **Corrigido até um dia:** situação finalizado **e** data de correção até aquele dia. **Em aberto num dia:** apontado até ele e não corrigido até ele.
- **Feitos:** data do apontamento entre `start` e `end`. **Finalizados:** finalizado com data de correção entre `start` e `end`.
- **Em aberto** no sábado final e **em aberto na véspera**. A conta fecha: em aberto na véspera + feitos − finalizados = em aberto no fim.
- **Abertos há mais de 7 dias:** em aberto no sábado final com **mais de 7 dias** (`OPEN_OVER_DAYS`, o mesmo da aba 6) da data do apontamento até o sábado final, ou até **hoje** se o período ainda está em andamento: não conta dias que ainda não passaram. Na aba 6 os dias contam sempre até hoje; num período passado os números podem diferir.
- **Média de dias para resolver:** dos finalizados no período, da data do apontamento à de correção, **sem arredondar no cálculo** (a tela arredonda). O consolidado pondera a média de cada obra pelos finalizados dela, como o tempo médio da terminalidade.
- **Risco:** os feitos no período por consequência, na ordem Morte, Severa, Significativa, Leve, Nenhuma, Autuação/Multa. **Graves** = Morte + Severa, e a parte deles nos feitos da obra. A linha "Todas" soma as obras.
- **Tipos:** os feitos no período por tipo, do mais frequente para o menos (empate pela ordem do cadastro e pelo nome; "Sem tipo" por último). A lista de tipos é única para todas as obras, então o geral soma pelo id do tipo e mostra até 6, com a contagem em cada obra.
- **Histórico:** o importado da planilha conta igual ao lançado no sistema (regra 5).
- **Obra sem dado:** sem nenhum apontamento até o sábado final, a obra fica sem bloco: "—" nas três colunas, com o motivo "Sem apontamentos de segurança até o fim do período.", e é citada embaixo do quadro. Uma obra com apontamentos antigos e nenhum feito no período **tem** bloco: fluxo zerado e o retrato do sábado final.
- **Sem a 0040 no ambiente:** o motivo do "—" é "A segurança do trabalho não está disponível neste ambiente.". Falha na leitura da segurança deixa só o quadro de segurança indisponível.
- **Empreiteiro (regra 10):** sem recorte. As obras do quadro são as que continuam na tela depois do recorte (decidido pelas outras fontes, como na seção "Filtro de empreiteiro no Dashboard geral"); o subtítulo diz "sem recorte de empreiteiro".
- **Estado da obra (regra 9):** não muda.
- **Sem fotos:** a rota não traz fotos de segurança, nem descrição e local; só as colunas do cálculo. Fotos e detalhes ficam na aba 6.

### Validação

Feita em 06/11/2026, antes do commit:

- **CI inteiro na máquina:** tipos, lint (0 erros), Prettier, 1.106 testes, migrações no PostgreSQL isolado, build e e2e (8 de 8).
- **Testes novos** (`tests/dashboard-portfolio-safety.test.ts`): o bloco da obra (feitos, finalizados, véspera, fim, "> 7 dias", média, consequências e tipos, com a conta véspera + feitos − finalizados = fim), a obra sem dado, os "> 7 dias" do período em andamento contando até hoje, os totais com média ponderada, o cartão e a frase com os mesmos números, o quadro escondido, o ranking de tipos (até 6), a lista de quadros (aba 0 com cinco) e a montagem da rota (por obra, sem `workId`, obra não liberada fora, 0040 ausente, falha e chamada antiga).
- **No navegador, com dados simulados** (duas obras, 270 apontamentos gerados, rota do geral respondida pelo Playwright, `next dev` sem banco): cartão no topo, frase, as três colunas no comparativo, a chave "Segurança do trabalho" em "Quadros", o quadro com os três blocos em Mensal (novembro parcial) e num intervalo de agosto a novembro, o quadro sumindo com `quadros` sem a segurança, a folha "Segurança do trabalho" no PDF com os seis números e os três blocos, e nenhuma rolagem lateral no computador (1440 px) e no celular (390 px). As contas fecham na tela e no PDF: 7 em aberto na véspera + 263 feitos − 231 finalizados = 39 em aberto no fim, e o mesmo por obra.
- **Banco:** as colunas lidas por `loadSafetyOverview` conferidas contra a migração 0040. A leitura de conferência dos números reais de outubro no banco de produção foi bloqueada pelo modo automático e não foi feita.
- **Diferenças da tela e do PDF em relação ao modelo** (decididas na implementação):
  - A chave em "Quadros" diz "Segurança do trabalho", o nome do módulo, e não "Segurança".
  - O quadro só fica em três colunas com pelo menos 1.100 px de largura. De 820 a 1.100 px são duas colunas, com os tipos embaixo, e abaixo disso uma coluna. Em colunas mais estreitas as barras quase sumiriam ao lado dos números.
  - As colunas de segurança do comparativo não têm fundo próprio; no modelo, o fundo era só o destaque de "novo".
  - Na barra de risco, a linha pequena diz "HRZ · 38 feitos", com o código da obra, porque reaproveita o nome da obra das outras linhas.
  - Com empreiteiro escolhido, a linha de escopo e o rodapé do PDF dizem que a segurança considera a obra inteira; a folha de segurança diz "Sem recorte de empreiteiro".
  - Os cartões do topo usam uma grade que mede a própria largura: sete numa linha a partir de 1.000 px de conteúdo, 4 + 3 entre 520 e 1.000 px e dois por linha abaixo disso. No papel, sempre sete colunas.
  - A cor do número do 7º cartão (`tone`) não aparece na tela, só a etiqueta ▲/▼, porque a regra de estilo dos cartões, compartilhada com a aba 0, sobrepõe a cor; o mesmo já valia para o cartão de pendências. Na folha de segurança os números têm cor.

### Pendências

- **Aba 0 sem o quadro de segurança (regra 2):** próxima etapa, se o usuário pedir. A alternativa registrada é o mesmo período da aba 0, as roscas da aba 6 e o quadro mês a mês por tipo.
- **Validação logada em produção:** abrir o Dashboard geral com as seis obras que têm vistoria importada (Atmos, Blentt, Brizz, Essenza, Mozine e Tauá) e conferir, num mesmo intervalo, os números contra a aba 6 de cada obra com o filtro de período (lembrando que a aba 6 filtra por datas exatas e conta os "> 7 dias" até hoje).
- **PDF no navegador real:** gerar com o quadro marcado e conferir a folha 5 e os sete cartões na folha 1 (se cabem numa linha da folha de 732 px), em Chromium e Safari.
- **Tempo da rota:** a rota ganhou mais uma leitura, paginada, de `safety_items` de todas as obras (3.261 apontamentos em 05/11/2026, crescendo); medir pelo `Server-Timing` junto com as outras fases.
- **Divergência com o texto do modelo:** a linha embaixo do quadro, no modelo, dizia "Sem apontamentos de segurança no período"; o código considera sem dado só a obra sem nenhum apontamento até o sábado final (obra com histórico e sem apontamento no período aparece com o fluxo zerado).
- **Cor do número nos cartões:** se o usuário quiser o número do cartão em vermelho/verde (e não só a etiqueta), ajustar a regra `.dsh-stat .v` de `styles.ts`, que vale também para a aba 0.

### Quadro redesenhado em 23/11/2026 (pedido da equipe de SST)

**Pedido** (e-mail da responsável de SST em 23/11/2026, com a imagem do quadro): "Visualização de indicador geral não está muito claro e didático [...] o que sugiro é usarmos um modelo como tínhamos no DASHBOARD GERAL com colunas e gráfico de pizza, bem como termos a facilidade de visualizar os dias de risco de morte no geral e não somente no campo da obra."

**O que mudou.** Os três blocos da regra 7 (barras deitadas com os números numa linha só de texto, "3 em aberto (−6) · 3 > 7 d · 7,6 d") saíram. O quadro agora tem, de cima para baixo:

1. **Seis cartões** somando as obras, com o nome de cada número por extenso: feitos no período, finalizados no período, em aberto no sábado final (com ▲/▼ e o número do início), abertos há mais de 7 dias (em N obras), média de dias para resolver e **Risco de morte em aberto**. São os mesmos na tela e na folha do PDF (na folha, o cartão "Graves (Morte + Severa)" deu lugar ao do risco de morte; os graves seguem embaixo da pizza e na tabela).
2. **Colunas** de feitos (laranja) × finalizados (azul) por obra, com o valor em cima de cada coluna.
3. **Pizza por consequência** (a rosca da aba 3.1, hoje 4.1) dos feitos no período, somando as obras, com a cor de cada consequência e, embaixo, os graves.
4. **Pizza por tipo** dos feitos no período, somando as obras: até 6 tipos cabem inteiros; com mais, os 5 maiores e "Outros (N tipos)". A dica de cada tipo na legenda traz a contagem por obra (antes era uma coluna da lista de tipos).
5. **Tabela "Por obra"**, uma linha por obra e a linha "Todas as obras", com título em cada coluna, em três grupos: no período (feitos, finalizados, dias para resolver, graves), no sábado final (em aberto, variação, há mais de 7 dias) e risco de morte (em aberto, mais antigo, finalizados, dias para resolver).

**Risco de morte (regra nova).** Apontamentos de consequência "Morte". Segue a regra 3 (fluxo no período, retrato no sábado final): `death.open` = em aberto no sábado final; `death.oldestOpenDays` = dias do mais antigo deles, contados como os "abertos há mais de 7 dias" (até o sábado final, ou até hoje no período em andamento); `death.resolved` e `death.averageDaysToResolve` = finalizados no período e a média de dias. No consolidado: soma dos abertos, obras com algum aberto, o mais antigo entre todas (com a obra; empate pelo nome) e a média ponderada pelos finalizados de cada obra. É diferente do cartão da aba 4.1, que conta até hoje e segue os filtros da tela.

**Decisões minhas (Claude), não revistas antes pelo usuário:** o desenho acima; "pizza" feita com a rosca que a aba 3.1 já usa, para os dois lugares falarem a mesma língua; o risco de morte no retrato do sábado final, como o resto do quadro; a lista de tipos com a contagem por obra virou pizza com a contagem na dica. Não houve modelo de UX publicado antes: o usuário pediu "faça as correções necessárias" a partir do e-mail.

**Arquitetura.** Componentes novos em `portfolio/safety-charts.tsx` (`SafetyKpis`, `SafetyColumns`, `SafetyConsequencePie`, `SafetyTypePie`, `SafetyWorksTable`, e as funções puras `deathHint` e `safetyTypeSlices`), usados pela tela e pela folha do PDF; `SafetyRows`, `SafetyRiskRows` e `SafetyTypesList` saíram de `portfolio-charts.tsx`. `PortfolioSafety` ganhou `death` (calculado em `buildSafetyBlock`, que também serve à aba 0), `PortfolioTotals.safety` ganhou `death` e `PortfolioSafetyTypes` ganhou `kinds` (quantos tipos tiveram apontamento). O `DonutRing` aceita `colors` para a cor da consequência. O texto que a Claudia lê cita o risco de morte em aberto da obra, quando existe. **Sem migração** e sem mudança de rota: a rota já entregava a consequência de cada apontamento.

**Validação (23/11/2026).** Testes em `tests/dashboard-portfolio-safety.test.ts` (risco de morte por obra e no consolidado, texto do cartão, fatias da pizza por tipo). Conferido em imagem, com dados de exemplo e o estilo real, o quadro em 1240, 900 e 390 px de largura e a folha do PDF (sem estouro da folha de 732 px com seis obras); a página inteira logada **não** foi aberta.

**Pendências.** Uso real logado e PDF real; confirmar com a equipe de SST se o desenho atende; a aba 0 de cada obra não ganhou o risco de morte no quadro de segurança (o dado já vem no bloco); com muitas obras (mais de 12), as colunas ficam estreitas e a tabela pode passar da folha do PDF.

### Média de dias para resolver risco de morte (09/12/2026)

**Pedido** do usuário: "adicione ao Obra 360 no Dashboard geral item 3.1 a informação Média de dias para resolver pendências com risco de morte". Entrou como V1.23.3 (commit `402425a25716`, enviado ao main em 09/12/2026) e foi ao ar no mesmo dia dentro da V1.24.1 (`40f878875557`, Central de compras), publicada por outra sessão minutos depois com o CI e a imagem verdes; a entrada da V1.23.3 recebeu o commit nessa publicação.

**O que mudou.** O quadro "3.1 Segurança do trabalho" (hoje 4.1) ganhou o sétimo cartão, **"Média de dias para resolver risco de morte"**, depois de "Risco de morte em aberto": a média de dias entre o apontamento e a correção dos apontamentos de consequência "Morte" finalizados no período, somando as obras (cada obra pesa pelos finalizados dela), com uma casa decimal. A linha de baixo diz quantos finalizados entraram na conta ("dos 4 finalizados no período", "do único finalizado no período"); sem nenhum, o valor fica "—" e a linha diz "nenhum finalizado no período". O número já era calculado desde 23/11/2026 (`death.averageDaysToResolve`, ponderado em `aggregatePortfolio`) e só aparecia na coluna "Dias para resolver" do grupo "Risco de morte" da tabela por obra e, quando não havia nenhum em aberto, na linha de baixo do cartão "Risco de morte em aberto". Essa linha perdeu a média ("nenhum aberto · 2 finalizados no período"), para o mesmo número não sair duas vezes lado a lado. Nenhuma regra de cálculo mudou; sem migração e sem mudança de rota.

**Onde mais.** A folha do PDF usa o mesmo `SafetyKpis`, então sai com os sete cartões. O texto que a Claudia lê de cada obra (`safetyText`, só na versão completa, como o tempo médio geral) ganhou "risco de morte finalizados N (tempo médio N dias)". O e-mail de sábado (`deathColumn` em `weekly-report.ts`) traz no detalhe da coluna "Risco de morte em aberto" os finalizados na semana e a média ("2 finalizados em 3,5 dias em média"), junto do "mais antigo há N dias" quando há aberto, separados por " · ". Manual da Claudia (`dashboard-geral.ts`), tour, README e [Segurança do trabalho](seguranca-trabalho.md) atualizados.

**Leiaute.** `.pf-sst-kpis` passou de 2 / 3 / 6 cartões por linha para 2 / 4 / 7, com a linha única a partir de 1000 px de quadro (antes 1100). Na folha do PDF os cartões não ficam dentro de `.pf-sst-box`, e a regra geral `.dsh-paper .dsh-kpis` dava seis colunas (o sétimo ia sozinho para a segunda linha): entrou `.dsh-paper .pf-sst-kpis` com sete colunas e cartões um pouco mais compactos (recuo 5/8/6 px, rótulo 8 px, valor 20 px), porque o rótulo novo ocupa três linhas e a fila crescia 10 px; com isso a fila fica nos mesmos 81 px de antes e a tabela por obra termina na mesma altura.

**Decisões minhas (Claude), não revistas antes pelo usuário:** cartão próprio, sempre visível, no fim da fila (e não só a linha de baixo do cartão de risco de morte, que só mostrava a média sem nenhum aberto); a média segue a regra 3 (finalizados no período pela data de correção, semanas inteiras), igual à coluna da tabela, e não "todos os finalizados até hoje"; "pendências" do pedido lido como os apontamentos da vistoria (pendência no sistema é a terminalidade); a aba 0 de cada obra continua sem o risco de morte (pendência de 23/11), porque o pedido foi o Dashboard geral e o quadro da aba 0 tem três mini-cartões numa coluna estreita do PDF; versão de correção e melhoria (V1.23.2), e não de funcionalidade nova, porque é um número já calculado ganhando lugar.

**Validação (09/12/2026).** Testes: `deathHint` e `deathAverageHint` em `tests/dashboard-portfolio-safety.test.ts`, o detalhe da coluna do e-mail em `tests/weekly-report.test.ts`; `npm test` inteiro (2.426), tipos, lint, Prettier, build e fumaça no navegador passaram. Em imagem, com os componentes reais e o estilo real (react-dom/server + Chromium): os sete cartões em 1240, 1000, 900, 600 e 390 px de quadro (sete, quatro, quatro, quatro e dois por linha) e a folha inteira de segurança do PDF com oito obras de exemplo, antes e depois: com seis cartões a tabela terminava a 707 px dos 732 da folha (rodapé a 716); com sete sem compactar passava a 717, encostando no rodapé; com os cartões compactados no papel voltou a 707. A página logada e o PDF real **não** foram abertos.

**Pendências.** Uso real logado e PDF real (conferir a folha de segurança com as obras de verdade); a aba 0 segue sem o risco de morte (*atualizado em 09/12/2026:* resolvido, ver abaixo).

### Risco de morte na aba 0 (09/12/2026)

**Pedido** do usuário, logo depois do cartão acima: "adicione também na aba 0 o risco de morte". Publicado em produção em 09/12/2026 como **V1.26.1** (`e1bfd629c48f`), junto da reabertura com justificativa ([Segurança do trabalho](seguranca-trabalho.md#09122026--reabrir-com-justificativa-e-e-mail-aos-tsts)).

**O que mudou.** O quadro "3.1 Segurança do trabalho" (hoje 4.1) do Dashboard da obra (`SafetyPanel` em `src/modules/dashboard/extras/panels.tsx`) ganhou dois mini-cartões, embaixo da barra "Por consequência": **"Risco de morte em aberto em dd/mm"** (no fim do período, vermelho quando há algum; linha de baixo "nenhum aberto", "aberto hoje", "há N dias" ou "o mais antigo há N dias") e **"Risco de morte: dias para resolver"** (média dos finalizados no período, uma casa decimal; "—" e "nenhum finalizado no período" sem nenhum). Os números vêm de `data.death`, o mesmo cálculo do Dashboard geral para uma obra só; nenhuma regra mudou, sem migração e sem rota nova. Helpers `deathOpenHint` e `deathAverageHint` exportados.

**Por que embaixo da barra e não junto dos outros mini-cartões:** no PDF da aba 0 o quadro fica numa célula de uma folha 2 × 2 e o primeiro bloco (quatro mini-cartões) não comporta mais uma linha; com os dois cartões no bloco "Por consequência" os três blocos ficaram com 30, 31 e 142 px livres embaixo, conferidos em imagem (react-dom/server + Chromium) na tela e na folha simulada.

**Diferença possível para o cartão da aba 4.1:** o cartão da aba 0 segue o período do dashboard (semanas inteiras até o sábado final); o da aba 4.1 segue o período da própria aba (calendário, "Tudo" por padrão). O manual da Claudia (`dashboard.ts`) explica.

**Validação.** `tests/dashboard-extras-panels.test.ts` (render com nenhum aberto, dois abertos e média de três finalizados; os dois helpers); tipos, lint e Prettier. A tela logada e o PDF real não foram abertos.

---

# Dashboards com todos os módulos (12/11/2026)

Quarta parte do documento. Em 12/11/2026 o usuário pediu que a aba 0 de cada obra e o Dashboard geral mostrassem "tudo o que existe hoje de dados sendo gerados", e um e-mail semanal aos sábados. O modelo "Dashboards completos e resumo semanal" foi publicado com 20 regras e aprovado sem mudança no mesmo dia. As regras 1 a 11 (dashboards) estão aqui; as regras 12 a 20 (e-mail) estão em [Resumo semanal por e-mail](resumo-semanal.md).

**Estado em 12/11/2026:** implementado, CI inteiro verde na máquina e enviado ao `main` no mesmo dia, a pedido do usuário. Nenhuma migração para os dashboards (a 0050 é só do resumo semanal e foi aplicada em 12/11/2026).

## O que entrou

Seis quadros novos, os mesmos nas duas telas (o geral já tinha a segurança), na ordem do menu (numeração de 12/11/2026; desde 19/12/2026 o 2.x é 3.x e o 3.x é 4.x):

| Módulo (`DashboardModule`) | Menu | Conteúdo | Tempo |
| --- | --- | --- | --- |
| `balanco` | 1.1 | IDP da Linha de Balanço (última medição fechada até o fim do período, peso por custo ou duração, nunca em reais) e Gantt de legalização (marcos, atrasadas, próximo marco, entrega prevista × contratual) | retrato |
| `restricoes` | 1.4 | Cards em aberto (a fazer, fazendo, pausado), vencidos, começo atrasado, concluídos/criados no período, por responsável | retrato + fluxo |
| `histograma` | 2.2 | Efetivo médio por dia útil lançado, pico, parcela de empreiteiros, dias lançados sobre dias úteis, série e maiores equipes | fluxo |
| `produtividade` | 2.3 | Lançamentos, homens-dia, parcela com produção medida, dias lançados, serviços com mais homens-dia e a produção por homem-dia | fluxo |
| `seguranca` | 3.1 | O bloco que o geral já tinha, agora também na aba 0 | fluxo + retrato |
| `checklist` | 3.2 | Equipamentos ativos, checklists em dia e vencidos **hoje**, inspeções e não conformidades do período | hoje + fluxo |

`DASHBOARD_MODULES` tem agora onze módulos, cada um com `section` (o módulo de `module-access` que libera o quadro; `balanco` segue `longo-prazo`) e `path` (a tela de origem). `PortfolioModule` passou a ser igual a `DashboardModule`. O acesso é sempre por `section`, nunca por `id`.

## Regras aprovadas (1 a 11)

1. Entram os seis quadros nas duas telas, na ordem do menu.
2. Cada quadro só para quem tem o módulo; módulo sem dado na obra não ocupa espaço.
3. Mesmas escalas e período: fluxo somado no período, retrato no sábado final.
4. Histograma com as contas da aba 2.2; no geral o efetivo das obras é somado.
5. Produtividade; no geral, o índice só é comparado em "Serviços medidos em mais de uma obra", pareando nome (sem acento) e unidade.
6. Quadro de Restrições: vencido = passou da entrega sem concluir; pausado conta como aberto.
7. IDP e legalização num quadro próprio, sem reais; o quadro de longo prazo (medido × planejado) não mudou.
8. Checklist: "vencido" é o da aba 3.2.
9. Até nove cartões no topo: entram "Efetivo médio", "Cards vencidos" e, na aba 0, "Segurança em aberto"; a frase ganha a oração do efetivo.
10. PDF com a folha "Controles de obra e SST".
11. Sem migração.

## Arquitetura

| Peça | Arquivo |
| --- | --- |
| Contrato dos blocos e da rota (só tipos) | `src/modules/dashboard/extras/types.ts` |
| Cálculo puro de cada bloco e `dashboardExtrasPath` | `src/modules/dashboard/extras/blocks.ts` |
| Legalização a partir do planejamento carregado (cliente e servidor) | `src/modules/dashboard/extras/legalization.ts` |
| Feriados nacionais e dias úteis | `src/domain/holidays.ts` |
| Leitor (`readDashboardExtras`) | `src/infrastructure/repositories/supabase/dashboard-extras.ts` |
| Rota `GET /api/dashboard/extras?de=&ate=[&obra=][&seguranca=1]` | `src/app/api/dashboard/extras/route.ts` |
| Aba 0: quadros (tela e papel), cartões e orações | `src/modules/dashboard/extras/panels.tsx`, `extras-summary.ts`; integração em `use-dashboard-data.ts`, `summary.ts`, `dashboard-overview.tsx`, `dashboard-print.tsx` |
| Geral: extração, totais e quadros comparativos | `src/modules/dashboard/portfolio/extras.ts`, `extras-charts.tsx`; integração em `types.ts`, `extract.ts`, `aggregate.ts`, `use-portfolio-data.ts`, `compose.ts`, `portfolio-text.ts`, `portfolio-overview.tsx`, `portfolio-print.tsx` |
| Claudia geral (panorama com os módulos novos) | `src/infrastructure/agent/global-data.ts` |
| Testes | `tests/holidays.test.ts`, `dashboard-extras-blocks`, `dashboard-extras-route`, `dashboard-legalization`, `dashboard-extras-panels`, `dashboard-portfolio-extras` |

**Os blocos vêm calculados do servidor**, para o intervalo pedido: uma obra de dois anos passa de dez mil linhas de efetivo, que não precisam ir ao navegador. A aba 0 pede a própria obra (com `seguranca=1`); o geral pede todas as liberadas e continua lendo a segurança em `GET /api/dashboard/obras`. Célula ausente = pessoa sem o módulo; `absent` = obra sem dado; `unavailable` = migração do módulo ausente; `error` = só aquele quadro indisponível. A legalização é calculada no navegador com o planejamento já carregado.

## Regras de cálculo que não são óbvias

- **Dias lançados:** dias úteis são segunda a sexta, fora feriado nacional (1/1, Sexta-feira Santa, 21/4, 1/5, 7/9, 12/10, 2/11, 15/11, 20/11 e 25/12; Carnaval e Corpus Christi não são feriados nacionais e contam como dia útil). Os dias esperados vão até o menor entre o fim do período e a **véspera de hoje**: o dia de hoje ainda pode ser lançado. Faixas: 90% ou mais verde, 70% a 89% âmbar, abaixo vermelho.
- **Obra que parou de lançar:** se já lançou alguma vez e não tem nada no período, o quadro aparece com zeros e todas as faltas. Só a obra que nunca lançou fica sem o quadro.
- **Quadro de Restrições:** o retrato é no menor entre o fim do período e hoje. O card fechado depois dessa data conta como aberto, em "fazendo", porque a coluna em que estava não se reconstrói. Vencido e começo atrasado são excludentes.
- **IDP:** só medições fechadas com data até o fim do período; obra com blocos e sem medição mostra o aviso, sem número.
- **Legalização:** o avanço é sempre o atual (o cronograma não guarda histórico de percentual).
- **Checklist:** o quadro de vencidos é o de hoje em qualquer período.
- **Recortes:** os quadros novos não seguem o filtro de empreiteiro nem o de pavimento, e dizem isso quando há recorte.
- **Estado da obra no geral:** cards vencidos e dias lançados abaixo de 70% contam como "Atenção", não "Crítico" (senão toda obra que não lança produtividade ficaria vermelha).

## Diferenças em relação ao modelo

- O modelo falava em "sete quadros na aba 0 e seis no geral" contando IDP e legalização separados; os dois ficaram num quadro só, como o desenho do modelo mostrava: seis na aba 0, cinco novos no geral.
- PDF: restrições e balanço saem numa **folha própria** nas duas telas (não cabiam na folha do longo prazo e vagões). No geral, as sete colunas novas do comparativo saem numa segunda tabela, na folha "Controles de obra e SST".
- No papel, de sete a nove cartões saem numa linha só, mais estreitos; na tela, em duas linhas.

## Validação (12/11/2026)

- **CI inteiro na máquina:** tipos, lint (0 erros), Prettier, 1.420 testes, migrações no PostgreSQL isolado (com a 0050), build e e2e (10 de 10).
- **No navegador, com dados simulados** (`next dev` sem banco, duas obras, rota extras respondida pelo Playwright com os construtores reais do histograma e da produtividade): aba 0, Dashboard geral e os dois PDFs abriram sem erro, no computador e a 400 px. Dois defeitos achados e corrigidos: um cartão do histograma cortava 13 px no PDF da aba 0, e os três quadros estreitos da folha "Controles de obra e SST" do geral cortavam os números (passaram a descer para a linha de baixo, classe `pf-narrow`).
- **Não validado:** a rota `GET /api/dashboard/extras` e as três leituras novas contra o Supabase real (sessão, paginação, tempo com o volume de produção); as telas logadas em produção; o PDF salvo de fato pelo navegador; um aparelho real.

## Pendências

- Medir o tempo da rota extras em produção (`Server-Timing`): o Quadro de Restrições e a Linha de Balanço ainda carregam todos os cards e o `loadLob` inteiro por obra.
- Conferir os números com as abas de origem numa obra real (histograma e produtividade têm histórico importado em seis obras).
- "Responsáveis com mais cards vencidos" no geral usa os cinco com mais cards abertos de cada obra; pode deixar alguém de fora.
- Meta de produtividade por serviço não existe; a tabela "Serviços medidos em mais de uma obra" não tem cor de bom ou ruim.

# Aba "Acessos" no Dashboard geral (15/11/2026)

O Dashboard geral passou a ter duas abas para admin: "Obras" (tudo o que está acima, sem mudança) e "Acessos" (`/dashboard/acessos`), com quem entrou no Obra 360, em quais módulos e por quanto tempo. As abas ficam logo abaixo do cabeçalho, também enquanto a aba Obras carrega e no erro; para quem não é admin a tela segue sem abas. Regras, arquitetura, migração 0051 e pendências em [Acessos ao Obra 360](acessos.md).

# Dashboards com todos os dados e os quatro pilares (01/12/2026)

Quinta parte do documento. Em 01/12/2026 o usuário pediu: "adicione ao dashboard geral TODOS os campos que existam e considere isso como premissa. Não tem nada de histograma e produtividade" e, na mesma conversa, "junto a esses pontos, adicione prazo, custo, qualidade e sst". Depois: "siga e publique quando terminar". Não houve modelo de UX antes: o pedido foi de implementar e publicar direto.

**Premissa (vale daqui para a frente):** todo campo que existe no Obra 360 aparece no Dashboard geral, e também na aba 0, que tem os mesmos quadros, no PDF dos dois e no texto que a Claudia lê do geral. Módulo ou campo novo já entra nos dashboards no mesmo trabalho.

## O que se viu antes de mexer

Os quadros de histograma (2.2, hoje 3.2) e produtividade (2.3, hoje 3.3) existiam no geral desde 12/11/2026, mas resumidos: o efetivo médio por obra, os dias lançados e a parcela medida. A rota `GET /api/dashboard/extras` devolvia só as 5 empresas e os 12 serviços com mais homens-dia, sem funções nem empreiteiros. Abrindo o geral local contra o banco de produção (só leitura, `next dev` com o perfil do usuário), os dois quadros ficavam em "Carregando…" até a rota responder (cerca de 9 s para 10 obras, mais os 5 s do planejamento). O Diário de Obra (2.4) não entrava em nenhum dashboard, e não havia custo.

## O que mudou no contrato (`src/modules/dashboard/extras/types.ts` e `model.ts`)

- **Histograma (`HeadcountBlock`):** `companies` traz TODAS as empresas do período (antes, 5), com `daysPresent` e `peak`; `roles` (novo) traz todas as funções; `notes` conta as linhas com "Observação".
- **Produtividade (`ProductionBlock`):** `services` traz TODOS os serviços medidos (antes, 12), com `best`/`worst` (maior e menor produção por homem-dia num lançamento); entram `professionals` e `helpers` (somam os homens-dia), `contractors` (todo empreiteiro com lançamento: lançamentos, medidos, homens-dia, serviços), `unmeasured` (serviços com lançamento a medir) e `notes`.
- **Diário de Obra (`DailyBlock`, módulo `diario`, 2.4, hoje 3.4):** diários do período (enviados, rascunhos, recusados pelo Sienge), dias úteis com diário sobre os esperados (mesma regra do histograma), último diário e último enviado, clima do dia (o pior entre os turnos), turnos, chuva acumulada, atividades (quantas do curto prazo), ocorrências por tipo, equipamentos por situação e por tipo, fotos e quantas faltam ir ao Sienge.
- **Custo (`CostBlock`, módulo `custo`, 1.1):** pacotes com blocos e com custo, itens do orçamento sem pacote, peso do avanço (custo ou duração), % físico real e planejado na última medição fechada, ligação com o Sienge e, só para quem não é do papel consulta (`viewer`, a regra da visão Custos), os reais: orçamento apropriado, valor sem pacote, valor agregado e valor planejado.

Listas inteiras, ordenadas por homens-dia (decrescente) e depois pelo nome; listas de ocorrências e equipamentos, pela contagem.

## Servidor

| Peça | Arquivo |
| --- | --- |
| Construtores (`buildHeadcountBlock`, `buildProductionBlock`, `buildDailyBlock`, `buildCostBlock`) | `src/modules/dashboard/extras/blocks.ts` |
| Leitura do diário por intervalo (`loadDailyRange`: diários do intervalo paginados, fotos só com `report_id` e `sienge_status`, último dia e último enviado em consultas de uma linha) | `src/infrastructure/repositories/supabase/daily-report-repository.ts` |
| Células `daily` e `cost`; uma leitura da Linha de Balanço com custos (`loadLobWithCosts`) serve o IDP e o custo; `WORK_CONCURRENCY` de 3 para 5 | `src/infrastructure/repositories/supabase/dashboard-extras.ts` |
| Rota: `money: profile.role !== 'viewer'` (os reais nunca vêm de parâmetro da URL) | `src/app/api/dashboard/extras/route.ts` |

Decisões do servidor:

- **Orçamento do custo** = custo dos pacotes com blocos (`lobWeights().totalCost`), a mesma base do peso por custo e do IDP; item de pacote sem bloco não entra, para não inflar o valor agregado. Valor agregado = orçamento × % real; planejado = orçamento × % planejado; só saem com medição fechada até o fim do período e peso por custo.
- **Clima:** diário sem turno não entra na contagem por clima, então a soma pode ser menor que o número de diários. Tipos de ocorrência ou equipamento sem nome aparecem como "Tipo N do Sienge".
- **Sem `money`** (Claudia geral e resumo semanal não passam o campo), o bloco de custo vem sem reais.

Medido contra produção (só leitura, 10 obras, 02/11 a 05/12/2026): o leitor `readDashboardExtras` passou a 0,9–1,0 s com a concorrência 5 (antes 1,4–1,8 s, com picos de rede de 15 s numa rodada); a resposta foi de 16 KB para 52 KB. Os 9 s vistos na tela vêm em boa parte de fora do leitor (sessão, rede).

## Estado dos dados em produção (01/12/2026)

- **Diário:** 5 obras com diário no período (Atmos, Blentt, Brizz, Essenza, Mozine); só a Mozine tem diário enviado ao Sienge. Ocorrências, equipamentos e índice pluviométrico estão zerados em todas.
- **Custo:** nenhuma obra tem orçamento apropriado a pacote. O orçamento do Sienge está carregado e todo "sem pacote" em sete obras; Tauá não está ligada ao Sienge. (Valores por obra retirados em 19/12/2026: o repositório é público.) Por isso o peso segue a duração e ainda não há valor agregado: ele aparece quando o orçamento for apropriado na visão Custos (aba 1.1).
- **Qualidade:** o Obra 360 tem a terminalidade. A FVS (fichas, não conformidades, PQT) é um sistema à parte; a leitura dela pela Claudia existe em outro ramo (`fvs-claudia`) e espera a variável `FVS_OBRA360_TOKEN` no servidor. Os números da FVS entram nos dashboards quando essa leitura estiver no ar.

## Telas

**Dashboard geral** (`src/modules/dashboard/portfolio/`; novo `pillars.ts`):

- **"Prazo · Custo · Qualidade · SST"**, logo abaixo dos cartões e antes do Comparativo: uma linha por obra e "Todas", uma coluna por pilar com até três números e o tom (bom, atenção, crítico), pelas faixas dos quadros de origem. Prazo = PPC do período, IDP, cards vencidos e atraso da entrega da legalização; Custo = VA − VP em reais (ou real − planejado em pontos, sem reais ou sem orçamento apropriado), % apropriado aos pacotes e orçamento carregado; Qualidade = pendências da terminalidade (abertas e resolvidas no período); SST = apontamentos em aberto, há mais de 7 dias, risco de morte e checklists vencidos hoje. O número em destaque é o que dá a cor. Pilar sem dado na obra mostra "—"; pilar sem módulo mostrado some. A FVS não tem marcador na tela.
- **Cabeçalhos de grupo:** Prazo (1.1 a 1.4), Custo, Controles de obra (3.2 a 3.4), Qualidade (3.1) e SST (4.1, 4.2).
- **Custo:** por obra, físico real × planejado, orçamento carregado, % apropriado, pacotes com custo, itens sem pacote, ligação ao Sienge; VA × VP quando houver; "Todas" e as obras sem custo apropriado com o aviso.
- **Histograma, produtividade e Diário:** um quadro por linha, em largura total, com tudo da seção "O que mudou no contrato"; tabelas longas mostram 10 linhas e "Ver todas (N)".
- **Comparativo:** colunas "Dias com diário", "VA − VP" e "Apropriado". **Estado da obra:** diário abaixo de 70% conta como "Atenção"; o custo não entra.
- **PDF:** folhas "Prazo · Custo · Qualidade · SST" depois do resumo; "Controles de obra e SST" em quantas folhas precisar, com listas divididas em "(1 de 2)". Com 8 obras, cerca de 14 folhas.
- **Claudia:** `portfolio-text.ts` leva os pilares, o diário, o custo (reais só com `money`) e as listas somando as obras; a Claudia geral lê com `money: profile.role !== 'viewer'` (`global-data.ts`). A descrição de `panorama_obras` cita os dados novos.

**Aba 0** (`src/modules/dashboard/extras/panels.tsx`, `use-dashboard-data.ts`, `dashboard-overview.tsx`, `dashboard-print.tsx`): os mesmos grupos; quadros Custo e 3.4 Diário de Obra; histograma com Empresas e Funções inteiras e produtividade com serviços, empreiteiros, a medir e profissionais × ajudantes (5 linhas e "Ver todas" na tela); no PDF, o Custo na folha da Linha de Balanço, a folha "Diário de Obra" e as folhas "Listas completas". Nenhum cartão novo no topo nas duas telas.

Tours (`src/modules/tour/pages/dashboard.ts`, `dashboard-geral.ts`) e o manual da Claudia (`src/modules/agente/manual/dashboard.ts`, `dashboard-geral.ts`) atualizados.

## Validação (01/12/2026)

- **CI na máquina:** tipos sem erro, lint sem erro (só avisos antigos), Prettier, 2.023 testes; build e e2e antes do commit publicado.
- **Na tela, local contra o banco de produção** (só leitura, perfil do usuário, registro de acesso bloqueado): o Dashboard geral abriu sem erro de console, com os cinco grupos, os treze quadros e os números reais; o histograma ficou pronto em 5 a 7,5 s (antes, cerca de 15 s). Três textos acertados depois de ver a tela: o número em destaque do pilar passou a ser o que dá a cor, "0 p.p." sem sinal e "1 aberta e 76 resolvidas no período".
- **PDF:** medido no Chromium pelos agentes com dados fictícios (1 a 12 obras, listas de até 47 empresas e 61 serviços), sem corte. Não impresso de verdade.

## Pendências

- Uso real logado em produção, PDF salvo de fato e um celular real.
- Apropriar o orçamento aos pacotes na visão Custos (aba 1.1) para o custo ganhar valor agregado e o peso por custo.
- Qualidade da FVS (fichas, NCs, PQT) nos pilares quando a leitura da FVS estiver no servidor.
- Corte antigo de cerca de 21 px no quadro 2.2 (hoje 3.2) do PDF da aba 0 (folha "Controles de obra e SST"), que já existia antes desta mudança.
- "Serviços medidos em mais de uma obra" pode cortar no PDF com mais de umas 17 obras.

# Duração da linha de base e do planejamento nos dashboards (02/12/2026)

Sexta parte do documento. Em 02/12/2026 o usuário pediu que, na aba 1.1 (Linha de Balanço), os cartões "Serviços" e "Locais" virassem "Duração da linha de base" e "Duração do planejamento", em meses. Pela premissa de 01/12/2026 (todo dado que aparece no sistema entra nos dashboards, nos PDFs e na Claudia no mesmo trabalho), as duas durações entraram também aqui. Os cartões da aba 1.1 estão descritos em `docs/planejamento-tres-niveis.md`.

## Regras

- **Conta** (`src/domain/lob.ts`): meses corridos com uma casa, do menor início ao último dia trabalhado, contando os dois dias (`monthsBetween`: dias corridos ÷ 30,4375). Não usa o calendário de dias úteis.
- **Planejamento**: o plano atual da Linha de Balanço, pelos blocos (`lobSpan`). É o plano de hoje, não o do fim do período, porque a Linha de Balanço não guarda versões.
- **Linha de base**: a mesma do IDP (`performanceBaseline`: a manual mais recente; os dashboards não escolhem outra), pela foto (`baselineSpan`). Sem linha de base manual, ou com a foto vazia, não há duração da linha de base.
- **Diferença**: planejamento − linha de base, com uma casa ("+1,2 mês", "−0,8 mês", "igual à linha de base").
- **Frase** (`lobDurationsText` em `src/domain/lob-agent-summary.ts`), a mesma em todo lugar: "Duração da linha de base 24,5 meses ("Nome") · planejamento 25,7 meses (+1,2 mês)"; sem linha de base, "Duração do planejamento 25,7 meses (sem linha de base)". A versão curta (`planDurationText`), para subtítulo e célula: "planejamento 25,7 meses (+1,2 mês vs linha de base)".
- Nenhum valor em reais. As durações aparecem também na obra ainda sem medição fechada (não dependem do IDP).

## Contrato

`LobBlock` (`src/modules/dashboard/extras/types.ts`) ganhou `planDuration` e `baselineDuration` (início, término, meses e, na linha de base, o nome), opcionais: resposta antiga, sem os campos, desenha como antes. `buildLobBlock` (`extras/blocks.ts`) os preenche por `lobDurations`, com a linha de base do IDP. A rota `GET /api/dashboard/extras` não mudou: a leitura da Linha de Balanço já trazia as fotos das linhas de base.

## Onde aparece

- **Aba 0, tela** (`extras/panels.tsx`, `dashboard-overview.tsx`): no quadro "Linha de Balanço e legalização", o bloco passou a "Linha de Balanço: IDP e duração", com dois cartões abaixo dos do IDP, "Duração da linha de base" (meses, nome e datas; sem ela, "sem linha de base manual") e "Duração do planejamento" (meses, diferença e datas). O subtítulo do quadro traz a versão curta.
- **Aba 0, PDF** (`dashboard-print.tsx`, pelo mesmo `BalancePanel`): a frase numa linha, no lugar da legenda "O IDP só muda quando…" (a descrição do painel já diz que vale a última medição fechada até a data). Medido no Chromium em A4, com Custo e Quadro de Restrições na mesma folha: as duas juntas passavam 18 px do painel; com a troca, sobram 15 px, como antes.
- **Dashboard geral, tela** (`portfolio/extras-charts.tsx`, `portfolio-charts.tsx`, `portfolio-overview.tsx`): no quadro "IDP da Linha de Balanço", a linha de baixo de cada obra passou a "Medição N de dd/mm/aaaa · Duração da linha de base … · planejamento …" (o nome da linha de base vem na frase e não se repete; sem linha de base, "sem linha de base, pelo cronograma atual · Duração do planejamento N meses"); obra sem IDP ganha a linha com a frase. Na tabela do comparativo, a dica da coluna IDP traz a frase.
- **Dashboard geral, PDF** (`portfolio-print.tsx`): o mesmo quadro. Na meia folha (ao lado do Quadro de Restrições) a linha de baixo quebra em duas; medido no Chromium, dez linhas (obras com Linha de Balanço mais obras com Gantt de legalização) cabem e onze passam. Por isso entrou `BALANCE_SIDE_MAX = 10`: acima disso, a Linha de Balanço vai para a folha inteira, onde a linha não quebra, como já acontecia com mais de cinco obras no Quadro de Restrições.
- **Claudia:** `panorama_obras` (`portfolio-text.ts`) diz a frase depois do IDP de cada obra (na versão curta do texto, só o planejamento); `consultar_lob` (`lobReport` em `agent-global-tools.ts`) traz a frase depois do "Esperado pela linha de base"; o dossiê da obra (`agent-briefing.ts`, por `lobAgentSummary`) a diz na linha da Linha de Balanço. As descrições de `panorama_obras` e `consultar_lob` e o manual (`src/modules/agente/manual/dashboard.ts`, `dashboard-geral.ts`) foram atualizados.
- **Relatório semanal por e-mail** (`src/domain/weekly-report.ts`): a célula "Físico (Linha de Balanço)" traz a versão curta no detalhe, só quando o físico vem da Linha de Balanço.

## Validação (02/12/2026)

- Testes novos ou estendidos: `tests/lob-agent-summary.test.ts` (novo: conta, linha de base escolhida, automática ignorada, foto vazia, frases), `dashboard-extras-blocks`, `dashboard-extras-panels`, `dashboard-portfolio-extras`, `weekly-report`, `agent-briefing` e `agent-global-tools`.
- PDF medido no Chromium (Playwright) com dados fictícios: a folha da aba 0 com Custo e Quadro de Restrições e o quadro do geral de 4 a 12 obras, na meia folha e na folha inteira. Não impresso de verdade nem visto logado.

## Pendências

- Ver logado na tela e num PDF salvo de fato, com as obras reais.
- Corte antigo no PDF do geral: na folha inteira, mais de doze linhas (por exemplo, sete obras com Linha de Balanço e sete com Gantt de legalização) passam do painel, com ou sem as durações.
- Os cartões da aba 1.1 (`lob-view.tsx`) usam as mesmas `lobDurations` e `durationGap`, então a tela e os dashboards dão o mesmo número com a mesma linha de base. O manual geral da Claudia (`agente.ts`) cita as durações entre os quadros que o panorama lê.

# Lista de presença nos dashboards, no PDF e na Claudia (03/12/2026)

**Situação:** publicado em 04/12/2026 na V1.17.1 (`f21eb27c7311`), com a migração 0066 aplicada. Ainda sem uso logado.

Sétima parte do documento. A lista de presença do Histograma (2.2, hoje 3.2; visão "Lista de presença", migração 0066; módulo descrito em `docs/histograma.md`) entrou nos dashboards no mesmo trabalho, pela premissa de 01/12/2026 (todo dado que existe vai ao Dashboard geral, à aba 0, aos PDFs e à Claudia). Não houve modelo de UX antes: o pedido foi implementar seguindo o padrão dos quadros de controles.

## Regras

1. **Vale a última cópia** de cada lista (a mensagem que foi para o grupo). Lista nunca copiada é **rascunho**: fica fora de todas as contas e aparece à parte ("Rascunhos não copiados", com dia e turno). Lista copiada mais de uma vez conta como "corrigida".
2. **Presentes por dia**: a lista copiada da manhã ou, sem ela, a da tarde (a mesma regra que preenche o histograma). As marcas por dia e por empresa contam essa lista, em pessoas-dia.
3. **❌ junta bloqueado e sem cadastro** no portal, como a mensagem (`presenceTotals`). A marca que conta é `entryMark` (a à mão, quando houver).
4. **Quem trabalhou bloqueado**: pessoa com ❌ ou 🟡 em qualquer lista copiada do período (manhã ou tarde), com os dias, em quantas listas e os motivos (o da marca à mão ou o do portal). A mesma pessoa em listas diferentes: pelo id do portal, ou pelo nome sem acento (avulso).
5. **Marcas trocadas à mão**: uma linha por pessoa, dia e troca (a mesma troca na manhã e na tarde vira uma linha com os dois turnos), com motivo e quem marcou; "liberou" = de ❌/🟡 para ✅/⭕, o caso que manda e-mail à SST. Também somadas por almoxarife.
6. **Listas vistas no grupo**: as que a VM leu nos grupos do WhatsApp com data (Brasília) no período; "com código" = geradas pelo módulo, "sem código" = digitadas à mão; as pessoas a conferir são as `flags` da conferência. Lista ainda não conferida conta como "aguardando conferência", sem código nem flags.
7. **E-mails**: os que as cópias (`presence_copies.emailed`) e as listas do grupo (`presence_group_posts.emailed`) puseram na fila, no período.
8. **Dias sem lista**: dias úteis (segunda a sexta, fora feriado nacional, até ontem) sem nenhuma lista copiada; mesmas cores dos dias lançados (90% verde, 70–89% âmbar).
9. **Acesso e nomes**: a célula segue a seção `histograma`; os nomes só chegam a quem tem o histograma, e só das obras liberadas. Não há CPF nos dados nem nos textos.
10. A lista **não entra** no estado da obra, no Comparativo nem nos cartões do topo.

## Contrato e servidor

| Peça | Arquivo |
| --- | --- |
| Contas puras (`buildPresenceBlock`, `presencePortfolioOf`) e textos comuns (resumo, detalhe, soma) | `src/modules/dashboard/presence-panel.ts` |
| Leitura só de consulta, cliente de serviço: listas do intervalo, cópias (sem a mensagem), pessoas só da última cópia, listas do grupo sem o texto, último dia copiado; páginas de mil e `in` em lotes de cem | `src/infrastructure/repositories/supabase/presence-dashboard-repository.ts` |
| Célula `presence` (`WorkExtras.presence`), seção `histograma`, só quando a leitura pede (`includePresence`; a rota e o panorama da Claudia pedem, o resumo semanal por e-mail não) | `src/infrastructure/repositories/supabase/dashboard-extras.ts`, `src/app/api/dashboard/extras/route.ts`, `src/modules/dashboard/extras/types.ts` |
| Quadro novo `presenca` (3.2, "Lista de presença", seção `histograma`, abre `?visao=presenca`) | `src/modules/dashboard/model.ts` |

Sem a migração 0066, a célula vem "indisponível" (`PresenceDashboardUnavailableError`) e o geral diz "A lista de presença não está disponível neste ambiente."

## Onde aparece

- **Aba 0, tela** (`extras/presence-panels.tsx`, `use-dashboard-data.ts`, `dashboard-overview.tsx`): quadro "3.2 · Lista de presença" em Controles de obra, depois do histograma. Três blocos de resumo (listas copiadas por turno, dias com lista, corrigidas, rascunhos; presentes por dia, pico e a barra das marcas ✅ ⭕ ❌ 🟡; trabalharam bloqueados, marcas à mão e quantas liberaram, listas do grupo com e sem código, pessoas a conferir, e-mails à SST) e todas as tabelas com 5 linhas e "Ver todas (N)": presentes por dia, marcas por empresa, quem trabalhou bloqueado, marcas trocadas à mão, por almoxarife, listas vistas no grupo, pessoas a conferir e rascunhos. Ajuda ("?") com um parágrafo novo.
- **Aba 0, PDF** (`dashboard-print.tsx`): depois das listas completas dos controles, a folha "Lista de presença" (o resumo, os 12 últimos dias com lista e as 6 maiores empresas) e as folhas "Lista de presença · listas completas", **uma coluna larga por folha** (`PRESENCE_DETAIL_FLOW`), com todas as tabelas. Como as linhas dessas folhas têm altura fixa (17 px, a conta de `flowColumns`), nome, empresa, dias e motivo longos quebram em **linhas de continuação** da própria tabela (`wrapText`, larguras fixas no papel), sem reticências.
- **Dashboard geral, tela** (`portfolio/presence-charts.tsx`, `portfolio-overview.tsx`): quadro "3.2 · Lista de presença" em Controles de obra: resumo das obras em cartões e barra das marcas; tabela por obra (listas M/T, dias com lista, presentes por dia, pico, marcas, bloqueados, à mão com as que liberaram, grupo, sem código, a conferir, e-mails, rascunhos, última lista; linha "Todas"); presentes por dia com as obras lado a lado (T = só a lista da tarde); empresas somando as obras; e, com a obra, bloqueados, marcas à mão, por almoxarife, rascunhos, listas do grupo e pessoas a conferir (10 linhas e "Ver todas").
- **Dashboard geral, PDF** (`portfolio-print.tsx`): na folha "Controles de obra e SST", depois do histograma, os mesmos painéis, todos inteiros, quebrados em "(1 de N)" pela altura estimada (`paperRowHeights`, com as colunas exportadas de `presence-charts.tsx`).
- **Claudia geral**: ferramenta nova `consultar_lista_presenca` (`src/application/use-cases/agent-presence-report.ts`; obra ou "todas", `de`/`ate`, padrão as 4 últimas semanas, até 366 dias). Uma obra = tudo, com nomes e motivos, cortando cada lista em "e mais N" só se passar de 11.500 caracteres; "todas" = a linha de resumo de cada obra e a soma, sem nomes. O carregador (`global-data.ts`) só lê para quem tem o histograma. O panorama (`portfolio-text.ts`) traz a linha de resumo de cada obra (na versão curta, só o essencial; com até 3 obras, os primeiros bloqueados) e, no fim, a soma das obras sem nomes. Descrição de `panorama_obras`, prompt (`chat.ts`) e manual (`dashboard.ts`, `dashboard-geral.ts`, `agente.ts`) atualizados, sem subir o teto do índice do manual (20.696 de 21.000).

## Validação (03/12/2026)

- `npx tsc --noEmit -p .` sem erro; ESLint e Prettier nos arquivos tocados.
- Testes novos em `tests/dashboard-presence.test.ts` (dados fictícios): regras 1 a 8, empresas, bloqueados, marcas à mão juntando turnos, fuso de Brasília nas listas do grupo, soma das obras, linhas por obra e pessoas a conferir, quebra de linha do PDF sem perder palavra, quadro na tela e no papel, célula só quando pedida e com o histograma, ferramenta da Claudia (período, uma obra, todas sem nomes, limite de tamanho) e nenhum CPF. Ajustados os testes que contam os quadros (13 → 14) e a lista de ferramentas.
- Não visto logado nem impresso de verdade; o PDF não foi medido no Chromium.

## Pendências

- Ver logado com listas reais e um PDF salvo de fato (as alturas do resumo e das tabelas no PDF do geral são estimativas).
- Coluna da lista de presença no Comparativo das obras e cartão no topo: ficaram de fora (a lista não entra no estado da obra).
- Resumo semanal por e-mail: não lê a lista (a célula só vem com `includePresence`).
- Tours da aba 0 e do geral não ganharam passo para o quadro novo.

# Clique no vencido do checklist leva ao preenchimento (09/12/2026)

Sexta parte do documento. **Pedido** (e-mail da responsável de SST de 09/12/2026, na conversa "Obra360: liberar o QR do checklist de equipamentos no Cloudflare Access", com a imagem do quadro): "Fazer o ajuste no Dashboard Geral no item 3.2 Checklist onde consigo clicar no campo em vermelho direcionando para o preenchimento pendente." O usuário mandou "veja o email da renata, corrija e responda". Não houve modelo de UX antes: é uma ligação entre telas que já existem, sem campo novo.

## O que mudou

- **Dashboard geral, quadro 3.2, hoje 4.2 (tela):** em cada obra, a **barra vermelha** e o **"N vencidos"** em vermelho viram link para a aba 3.2 daquela obra (`/obras/{obraId}/checklist`), que abre em "Checklists de hoje", com "A fazer" à esquerda. Na linha "vencidos hoje: Betoneira 02 (diário), …", **cada checklist** é um link que abre direto o **formulário de preenchimento** daquele equipamento e modelo (`?preencher=<equipamento>&checklist=<modelo>`); o "e mais N" leva à aba. A legenda ganhou a frase "clique no vermelho para abrir a aba 3.2 da obra, e no checklist vencido para preenchê-lo" quando há vencido. A linha "Todas" soma as obras e segue sem link. Com zero vencidos, nada muda.
- **Aba 0, quadro 3.2 (tela):** no cartão "Checklists em dia hoje", o "N vencidos hoje" abre a aba 3.2; em "Vencidos hoje", cada equipamento abre o preenchimento dele, e o "E mais N" leva a Checklists de hoje. A descrição do bloco diz "Clique num deles para preencher".
- **Aba 3.2:** passou a ler `preencher` e `checklist` do endereço e abrir o formulário; regras e avisos em [Checklist de equipamentos](checklist-equipamentos.md), seção de 09/12/2026.
- **PDF dos dois dashboards, Claudia e resumo semanal:** não mudam (no papel não há link; os textos não citam os ids).

## Arquitetura

| Peça | Arquivo |
| --- | --- |
| `ChecklistBlock.pendingList` com `equipmentId` e `modelId` (o contrato da rota `GET /api/dashboard/extras` só cresce) | `src/modules/dashboard/extras/types.ts`, `src/modules/dashboard/extras/blocks.ts` |
| `checklistFillPath(workId, equipmentId, modelId)` | `src/shared/format.ts` |
| `ChecklistRows` com `variant` (`paper` por padrão: a impressão e os testes antigos não mudam; o geral passa `screen`) | `src/modules/dashboard/portfolio/extras-charts.tsx`, `portfolio-overview.tsx` |
| `ChecklistPanel` com `workId` opcional (a aba 0 passa; o PDF da aba 0 não) | `src/modules/dashboard/extras/panels.tsx`, `dashboard-overview.tsx` |
| Estilo dos links (`.pf-stackb a`, `.pf-rowx a.pf-link`, `.dsh-grid a.txt`, `.dsh-mini .h a`) | `portfolio/portfolio-styles.ts`, `styles.ts` |
| Aba 4.2 lendo o endereço | `src/modules/checklist/checklist-overview.tsx` |
| Tour do geral e manual da Claudia (geral, aba 0 e checklist) | `src/modules/tour/pages/dashboard-geral.ts`, `src/modules/agente/manual/{dashboard-geral,dashboard,checklist}.ts` |

Decisões: o link do "N vencidos" vai à aba, e não a um checklist, porque a obra pode ter vários vencidos e a lista do quadro mostra até 6; o formulário aberto pelo link é valor derivado (sem `useEffect` com `setState`, que a regra `react-hooks/set-state-in-effect` recusa), dispensado quando a pessoa fecha o formulário.

## Validação (09/12/2026)

- **Publicado em produção em 09/12/2026 como V1.23.2** (`a371712627e1`, CI e Imagem verdes), em cima da V1.23.1 (`f5a5fc836a27`), que já estava no ar. Sem migração. A resposta foi enviada à responsável de SST na mesma conversa, com os passos e os avisos.

- `npx tsc --noEmit`, ESLint (sem aviso nos arquivos tocados), Prettier, `npm test` (2.426 testes; os novos: ids em `pendingList`; `ChecklistRows` na tela com os três links e sem link no papel e na linha "Todas"; `ChecklistPanel` com `workId` na tela, sem link no papel e sem `workId`), `validate:migrations`, `verify:portal-kit`, `next build` e os 12 e2e de fumaça: tudo verde.
- Navegador (`next dev` na porta 3102 com Supabase falso, `DEV_AUTH_BYPASS_PROFILE_ID` e o Playwright respondendo `/api/planning`, `/api/checklist`, `/api/checklist/commands`, `/api/dashboard/obras` e `/api/dashboard/extras` com dados fictícios; 1.440 px e 390 px): o link `?preencher=e2&checklist=m-dia` abriu o formulário "Betoneira — diário · Betoneira 02" no topo da aba 3.2; "Fechar" fechou sem reabrir; de novo pelo link, "Marcar os demais como conforme" + gravar fechou o formulário, tirou o checklist de "A fazer" (3 → 2) e não disparou o aviso de "já foi feito" (um defeito visto na primeira rodada e corrigido: o aviso só sai se o link não abriu nada); checklist já feito, ids desconhecidos e modo de consulta mostraram cada um o seu aviso, sem formulário. No Dashboard geral, o quadro 3.2 mostrou os quatro links da obra com vencidos (barra, "2 vencidos" e os dois checklists, com os textos ao passar o mouse) e nenhum na obra sem vencido; o clique em "Betoneira 02 (semanal)" caiu na aba 3.2 com o formulário "Betoneira — semanal · Betoneira 02" aberto. Na aba 0, "2 vencidos hoje" e os dois itens de "Vencidos hoje" com os mesmos endereços. Sem rolagem horizontal no celular e sem erro no console além dos 403 das rotas que a conferência não respondeu.

## Pendências

- Uso real logado por quem pediu (a responsável de SST): o link sai do Dashboard geral e cai no formulário da obra certa.
- O comparativo das obras (coluna "Vencidos" do checklist) e o quadro "Prazo · Custo · Qualidade · SST" continuam abrindo a aba 0 da obra, como as outras colunas.

---

# Aba "Compras" no Dashboard geral (09/12/2026)

> **15/12/2026: a aba Compras virou "Suprimentos"** (`/dashboard/suprimentos`; `/dashboard/compras` redireciona),
> com o cronograma de suprimentos. Regras, conta, rotas, telas e pendências estão em
> [Cronograma de suprimentos](cronograma-suprimentos.md). O que mudou:
>
> - **A aba.** As contratações de todas as obras vêm de `GET /api/suprimentos/geral`. Há quatro cartões (atrasadas,
>   começar em até 30 dias, próximos 90 dias, sem data) e os filtros de obra, tipo, janela e serviços já iniciados.
>   A visão é Cronograma (por insumo, com as etapas da contratação) ou Lista, e cada contratação tem a janela de
>   etapa, responsável e próxima ação.
> - **O que saiu.** A lista "Compras previstas", a tela "Ligar serviços", o bloco "Por pacote" e o "Criar card".
> - **PDF.** A folha "Compras previstas" (`purchases-print.tsx`) deu lugar à folha "SUPRIMENTOS"
>   (`supply-print.tsx`).
> - **Aba Acessos.** A tela conta como "Suprimentos (Dashboard geral)".
>
> A dica de "Cards vencidos" (começo atrasado) e a etiqueta EQP nos quadros por etiqueta, descritas abaixo,
> continuam valendo. O resto desta seção é o registro de 09/12.

Central de compras, fase 1, pedida pelo Suprimentos (proposta da Giovanna de Brida Santi, 08/12/2026) e aprovada
pelo usuário em 09/12/2026 no modelo "Central de compras · fase 1". **Barra de abas, leitura, tela, folha do PDF e dica
implementadas nesta versão (V1.24.1), conferidas por tipos, lint e testes, sem uso real logado; a migração
`0071_purchase_packages.sql` vai ao `takt-hub` antes da publicação.** Regras, banco, rotas, cálculo e
pendências em [Central de compras](central-compras.md).

- **Abas:** Obras, Estoque, **Compras** (`/dashboard/compras`) e Acessos, nessa ordem
  (`src/modules/dashboard/dashboard-tabs.tsx`). "Compras" aparece para quem tem o módulo `compras` (administrador
  e quem desenvolve sempre têm); "Estoque" segue do módulo `estoque` e "Acessos" só do admin. Quem não tem
  nenhuma das três vê a tela sem abas, como antes.
- **O que a aba mostra** (`src/modules/dashboard/compras/`, detalhes tela a tela em [Central de compras](central-compras.md#o-que-a-fase-1-entrega-tela-a-tela)): as compras previstas de todas as obras ativas liberadas à
  pessoa, lidas de `GET /api/compras/geral` numa leitura só, como a aba Estoque: cartões Previstas (12 meses),
  Atrasadas, Urgentes (30 dias) e Sem card, que filtram a lista; filtros de obra, pacote, etiqueta (MAT, EQP),
  status, responsável e busca, guardados na URL; tabela ordenada por "começar até"; bloco "Por pacote" (pacotes
  com compra prevista em mais de uma obra); "Ligar serviços" por obra; "Criar card" na linha sem card, que abre o
  formulário do Quadro de Restrições já preenchido e grava pela rota do quadro (exige o módulo Quadro de
  Restrições). Sem a 0071 a aba diz "indisponível" e o resto do Dashboard geral segue.
- **Dica de "Cards vencidos" na aba Obras (regra 14):** a coluna conta os cards com a **entrega vencida**; o
  Quadro de Restrições chama de Atrasada também o card cujo **"começar até" já passou** ("começo atrasado"). A
  dica da célula e a do total (`startOverdueTitle` em `portfolio-charts.tsx`) dizem "N com o começo atrasado
  (ainda em A fazer, com o "começar até" passado e a entrega não; o quadro soma esses aos vencidos no que chama de
  Atrasada)", e o cartão "Cards vencidos" da aba 0, do Dashboard geral e da Claudia (`extras.ts`) ganha "· N com
  o começo atrasado (Atrasada no quadro)" quando N > 0, para a aba e o quadro não parecerem em desacordo (foi o
  que o Suprimentos leu como erro). O bloco do quadro já tinha os dois (`overdue` e começo atrasado,
  excludentes); a conta não mudou.
- **Etiqueta EQP nos quadros por etiqueta:** o bloco do Quadro de Restrições (`byTag`), a aba 0, o Dashboard
  geral, os PDFs, o panorama da Claudia e o relatório semanal saem com as **cinco** etiquetas (MAT, EQP, MO, SST,
  Método), EQP zerada onde não há card; testes ajustados em `tests/dashboard-extras-blocks.test.ts`,
  `tests/dashboard-extras-panels.test.ts` e `tests/dashboard-portfolio-extras.test.ts`.
- **PDF do Dashboard geral (regra 14, `src/modules/dashboard/portfolio/purchases-print.tsx`):** folha **"Compras
  previstas"** logo depois da do Quadro de Restrições/Linha de Balanço, só para quem tem o módulo `compras`, com a
  migração aplicada e alguma compra visível (`usePurchasesForPrint` lê `GET /api/compras/geral` junto com o
  resto; 403 e `available: false` só omitem a folha). Quatro cartões (Previstas · 12 meses, Atrasadas, Urgentes,
  Sem card), tabela Começar até | Status | Obra | Pacote | Serviço | Lead time | Card | Responsável limitada a 12
  compras com "E mais N compras previstas (T no total) na aba Compras…", e o bloco "Por pacote" limitado a 5
  pacotes; a faixa diz "N de M obras com compra prevista · retrato de hoje, dd/mm/aaaa".
- **Aba Acessos:** o uso da aba Compras conta à parte, como a tela "Compras (Dashboard geral)" (`/dashboard/compras`, `src/domain/access-usage.ts`), do mesmo jeito que a aba Estoque.
- **Não validado:** nenhuma tela aberta no navegador nem PDF gerado nesta etapa; uso real logado pendente.

# 12/12/2026 — IDP sobre o previsto

Pedido do usuário: "o IDP deve calcular sempre em cima da linha de base; até seria legal ter um IDP em relação ao previsto". O IDP da Linha de Balanço continua real ÷ planejado pela linha de base. Entrou um segundo índice, **IDP sobre o previsto** = real ÷ previsto pelo **cronograma atual** na mesma data (a última medição fechada até o fim do período), com os mesmos blocos e o mesmo peso (domínio em `src/domain/lob-performance.ts`: `current` e `idpCurrent` em cada ponto; rótulo e explicação em `IDP_CURRENT_LABEL` e `IDP_CURRENT_HINT`). Pela premissa de 01/12/2026, entrou no mesmo trabalho na aba 0, no Dashboard geral, nos PDFs dos dois, no texto da Claudia e no e-mail semanal. **Implementado e conferido por tipos, lint, testes e medição no Chromium; sem commit, sem publicação e sem uso real logado.**

## Regras

- **Só com linha de base manual** (a mesma do IDP). Sem ela o planejado já é o cronograma atual e o segundo número seria o IDP repetido, então não aparece. Também não aparece sem IDP (sem medição fechada, ou nada planejado pela linha de base até a data).
- **Secundário:** duas casas (`formatIdp`) e a etiqueta da faixa onde cabe, sem pintar nada. A cor dos quadros, as faixas, a ordenação da coluna IDP, o "pior IDP" e a contagem de obras com IDP abaixo de 1,00 nos pilares, o desvio do e-mail e os pontos de atenção seguem só o IDP da linha de base.
- O cronograma atual é o de hoje (a Linha de Balanço não guarda versões): nas medições antigas, já reprogramadas, o segundo índice tende a 1.

## Contrato

`LobBlock` (`src/modules/dashboard/extras/types.ts`) ganhou `current` (% previsto pelo cronograma atual na data da medição) e `idpCurrent`, opcionais, preenchidos por `buildLobBlock` (`extras/blocks.ts`) só quando há linha de base manual. Resposta antiga, sem eles, desenha como antes. A rota `GET /api/dashboard/extras` não mudou. Os textos comuns ficam em `extras/extras-summary.ts` (`idpCurrentView`, `idpCurrentText`).

## Onde aparece (exemplo: IDP 0,93 pela linha de base, 41% real × 39,8% previsto)

- **Aba 0, tela** (`extras/panels.tsx`): quarto cartão "IDP sobre o previsto" no bloco "Linha de Balanço: IDP e duração", com "1,03" (número menor e sem cor) e a etiqueta "em dia", e a dica "real × previsto 41% × 40%". A legenda ganha "IDP sobre o previsto: real ÷ previsto pelo cronograma atual, na mesma data e no mesmo peso; o IDP principal continua sendo o da linha de base." O subtítulo do quadro (`dashboard-overview.tsx`): "em 05/12 · IDP 0,93 (atenção) · IDP sobre o previsto 1,03 (em dia) · planejamento …".
- **Aba 0, PDF** (o mesmo `BalancePanel`): o mesmo cartão com a dica curta "previsto 40%", na vaga ao lado de "Medição" (no papel o `.dsh-mini` tem duas colunas), sem a legenda do índice. Medido no Chromium em A4 na folha com Custo e Quadro de Restrições: o quadro não cresce, com e sem durações, com e sem Gantt de legalização (os cartões seguem com 77 px).
- **Dashboard geral, tela e PDF** (`portfolio/extras-charts.tsx`, `IdpRows`): a linha de baixo da obra passa a "Medição 7 de 28/10/2026 · IDP sobre o previsto 1,03 · Duração da linha de base …", sem a faixa por extenso; a dica da linha traz "IDP sobre o previsto 1,03 · em dia: real 41% × previsto 40% (real ÷ previsto pelo cronograma atual, na mesma data e no mesmo peso)"; a legenda ganha "IDP sobre o previsto: real ÷ previsto pelo cronograma atual, na mesma data e no mesmo peso" só quando alguma obra o tem. Medido no Chromium: com a linha de base "Prevision — linha de base ativa (12/12/2026)" a linha de baixo continua em duas linhas na meia folha (com a faixa por extenso passaria a três) e a legenda cabe na mesma linha, então `BALANCE_SIDE_MAX = 10` segue valendo; passa a três linhas só com nome de linha de base a partir de uns 55 caracteres. Na tabela do comparativo (`portfolio-charts.tsx`) a coluna IDP continua só com o IDP; o segundo vai na dica ("IDP sobre o previsto 1,03 · em dia (real 41% × previsto 40% pelo cronograma atual)") e no texto do leitor de tela ("(atenção; IDP sobre o previsto 1,03 · em dia)").
- **Claudia** (`panorama_obras`, `portfolio/portfolio-text.ts`): logo depois do IDP da obra, "IDP sobre o previsto 1,03 (em dia), real × previsto 41% × 40%"; na versão curta do texto, só "IDP sobre o previsto 1,03 (em dia)".
- **E-mail semanal:** ver [Resumo semanal](resumo-semanal.md#12122026--idp-sobre-o-previsto).

## Validação (12/12/2026)

- Testes novos: `tests/dashboard-extras-blocks.test.ts` (linha de base diferente do cronograma: IDP 0,49 e IDP sobre o previsto 0,94; sem linha de base e sem medição, os campos não vêm), `tests/dashboard-extras-panels.test.ts` (quarto cartão na tela e no papel, legenda, sem linha de base nada aparece), `tests/dashboard-portfolio-extras.test.ts` (linha, dica, legenda, coluna do comparativo, texto da Claudia completo e curto; uma obra com IDP sobre o previsto 0,50 não muda o pior IDP, as obras atrasadas nem a ordenação) e `tests/weekly-report.test.ts`.
- `npx tsc --noEmit`, ESLint e Prettier nos arquivos tocados. PDF medido no Chromium (Playwright) com dados fictícios; não impresso de verdade nem visto logado.

## Pendências

- Ver logado e num PDF salvo de fato, com as obras que têm linha de base manual (Brizz, Atmos, Tauá e Essenza, pela linha de base ativa do Prevision).
- O selo "IDP" da obra no quadro "Prazo · Custo · Qualidade · SST" (`portfolio/pillars.ts`) não traz o segundo índice; ficou de fora de propósito, para não misturar com a regra do pior IDP.

## ATR ENG fora do PPC nos dois dashboards (12/12/2026)

- **Pedido do usuário:** "em todos os dados de PPC (Dashboards e emails) o planejamento deve desconsiderar ATR ENG (equipes de escritório)".
- **Aba 0:** `buildShortTermPanel` filtra as linhas por `ppcLines` (`src/domain/ppc-scope.ts`) antes de tudo: PPC da semana e do período, série, histórico desde a semana 1, PPC geral, ranking, causas, Pareto e NCs da FVS saem sem a ATR ENG, e uma linha dela sem Status não deixa a semana em aberto. Obra só com linha da ATR ENG fica sem o quadro do curto prazo. O seletor de empreiteiros não oferece a ATR ENG pelo curto prazo (`shortTermCompanies`).
- **Dashboard geral:** `composePortfolio` (servidor: e-mail e Claudia) e `usePortfolio` (página) tiram a ATR ENG das linhas de cada obra antes da âncora do período; `periodCompanies` também. A semana 1 de cada obra continua sendo a primeira com qualquer linha.
- Regras, grafias aceitas ("ATR" sozinho continua contando), validação e pendências na seção [Curto prazo: ATR ENG fora de todo PPC](planejamento-tres-niveis.md#curto-prazo-atr-eng-fora-de-todo-ppc-12122026).

# Mão de obra no Sienge nos dashboards (14/12/2026)

Pedido da engenharia depois do caso do Blentt (de 02 a 14/12/2026 os diários saíram com 18 a 25 pessoas a menos no Sienge que na lista de presença): conferir "efetivo na lista × efetivo no Sienge". O envio do diário passou a guardar a foto da mão de obra (`daily_reports.sent_crews`, migração 0077; módulo descrito em `docs/diario-de-obra.md`), e, pela premissa de 01/12/2026, os números entraram no mesmo trabalho na aba 0, no Dashboard geral, nos dois PDFs e na Claudia. **Implementado e conferido por tipos, lint e testes; sem commit, sem publicação, sem uso real logado e PDF não medido no Chromium.**

## Regras

1. Só os diários **enviados** do período **com a foto do envio** entram: os enviados antes de 14/12/2026 não a têm, e toda tela diz "nos diários enviados desde 14/12/2026". Rascunho (ou diário reaberto) não conta, mesmo com foto antiga.
2. Tudo em **pessoas·dia** (as pessoas de cada diário, somadas): na lista no envio (todas as linhas da foto), ao Sienge (ligação feita à mão, nome igual ou coringa), no coringa e de fora (`via` de `SiengeCrewLine`). Na lista = ao Sienge + de fora. Quantidade inválida conta zero.
3. **%** = ao Sienge ÷ na lista; com alguém de fora nunca mostra 100% (`crewShareLabel`). Cor: verde quando ninguém ficou de fora, âmbar quando alguém ficou.
4. **Empresas de fora** e **no coringa**: todas, pareadas pelo nome sem acento nem caixa (`headcountKey`), da que tem mais pessoas·dia para a que tem menos; no geral, com a parte de cada obra e a grafia de mais pessoas·dia.
5. **Empresas sem ligação**: a contagem de `sienge_unlinked_companies` da obra (`countUnlinkedForWork`), retrato de **hoje** (o agendador olha os últimos 30 dias; o coringa não conta como ligação), em âmbar quando passa de zero. Sem a tabela ou com erro, nula: o cartão some e a célula do diário nunca falha por ela.
6. Sem diário com a foto no período e com a contagem nula ou zero, a seção não vem e o quadro fica como antes. Com só empresas sem ligação, vem o aviso "Nenhum diário enviado … (o registro começou em 14/12/2026)" e o cartão.

## Contrato e servidor

- `DailyBlock.crew?: DailyCrewBlock` (`src/modules/dashboard/extras/types.ts`): `reports`, `listed`, `toSienge`, `wildcard`, `excluded`, `share?`, `excludedCompanies`, `wildcardCompanies` e `unlinkedCompanies`. Montado por `buildDailyCrew` (`extras/blocks.ts`), chamado por `buildDailyBlock` com `options.sentCrews` e `options.unlinkedCompanies`.
- `readDashboardExtras` (`src/infrastructure/repositories/supabase/dashboard-extras.ts`) passa o `sentCrews` de `loadDailyRange` e a contagem de `countUnlinkedForWork` (em paralelo, com `.catch(() => null)`). Uma consulta curta a mais por obra.
- Geral: `PortfolioTotals.daily.crew` (`PortfolioDailyCrewTotals`: obras, diários, pessoas·dia e empresas sem ligação somando só as obras cuja contagem se sabe) em `extraTotalsOf`, e `PortfolioData.dailyCrew` (`dailyCrewOf`, `portfolio/extras.ts`).
- Textos comuns em `extras/extras-summary.ts`: `CREW_SCOPE`, `crewSummaryText` ("47 de 52 (90%) · 5 no coringa · 0 de fora"), `crewShareLabel`, `crewTone`.

## Onde aparece

- **Aba 0, tela** (`extras/panels.tsx`, `CrewBlocks`): terceira faixa do quadro 3.4 com "Mão de obra no Sienge" (cartões "Foram ao Sienge" com o %, "No coringa", "De fora" em vermelho quando há, "Empresas sem ligação" em âmbar), "De fora do Sienge" e "No coringa" (5 linhas e "Ver todas (N)"). `Frame` ganhou a faixa opcional `extra`.
- **Aba 0, PDF** (`dashboard-print.tsx`, pelo mesmo `DailyPanel`): sexto bloco do painel da folha "Diário de Obra", com os cartões e as empresas de fora e no coringa numa tabela só, até `CREW_PAPER_ROWS = 4` linhas; passando disso, as duas listas inteiras nas folhas "Listas completas" (`controlDetailItems`, chaves `sienge-de-fora` e `sienge-coringa`).
- **Dashboard geral, tela** (`portfolio/extras-charts.tsx`, `portfolio-overview.tsx`): no quadro do Diário de Obra, só com alguma obra com a seção, "Mão de obra no Sienge, por obra" (`DailyCrewRows`: barra ligação ou nome igual × coringa × de fora, "N de M" com o %, coringa, de fora e as empresas sem ligação hoje; linha "Todas") e as tabelas "De fora do Sienge" e "No coringa" somando as obras (`DailyCrewTable`, 10 linhas e "Ver todas").
- **Dashboard geral, PDF** (`portfolio-print.tsx`, `controlFlowItems`): os painéis `daily-crew`, `daily-crew-out` e `daily-crew-wildcard`, depois dos equipamentos; as listas inteiras, quebradas em "(1 de N)", e somem vazias.
- **Claudia** (`panorama_obras`, `portfolio/portfolio-text.ts`): cada obra diz "mão de obra no Sienge (pessoas·dia nos diários enviados desde 14/12/2026, N diários) 47 de 52 (90%) · 5 no coringa · 0 de fora" e as empresas sem ligação hoje (versão curta sem o escopo; com até 3 obras, as empresas de fora e no coringa); o fim do texto traz a soma das obras e as duas listas. Descrição de `panorama_obras` (`agent-global-tools.ts`) e manual (`dashboard.ts`, seção de dúvidas comuns, e `dashboard-geral.ts`) atualizados. O índice do manual não mudou (nenhuma seção nova); a seção `dashboard-quadros-controles-sst` está em 8.971 de 9.000 caracteres, então a explicação da aba 0 ficou em `dashboard-duvidas-comuns`.

## Validação (14/12/2026)

- Testes novos: `tests/dashboard-extras-blocks.test.ts` (o caso do Blentt: ATR 13 por nome, GMO 6 por ligação, IMPERMAD 2 e LIMA 3 no coringa → 24 na lista, 24 no Sienge, 5 no coringa, 0 de fora; de fora somado por empresa entre diários, fora do período, sem foto e rascunho ignorados; seção ausente sem foto e sem empresa sem ligação), `tests/dashboard-extras-panels.test.ts` (textos, tela, papel, corte em 4 e listas completas) e `tests/dashboard-portfolio-full.test.ts` (soma, pareamento, tela, painéis do PDF e texto da Claudia).
- `npm run typecheck`, ESLint e Prettier nos arquivos tocados; `npm test` inteiro verde.

## Pendências

- Medir no Chromium a folha "Diário de Obra" da aba 0 com 8 ocorrências, 8 equipamentos e a mão de obra (o bloco novo divide a segunda fileira e foi dimensionado por estimativa) e ver logado com os diários do Blentt a partir de 14/12/2026.
- Resumo semanal por e-mail: não fala da mão de obra no Sienge.
- Coluna no Comparativo das obras e cartão no topo: ficaram de fora (não entra no estado da obra).
- **Leva de otimização de 22–23/12/2026** (no ar desde 23/12/2026 como `V2.4.1`; índice em [docs/otimizacao](otimizacao/README.md)). Nenhum quadro, número ou PDF mudou; mudou o que cada dashboard lê:
  - **Linha de Balanço enxuta para os quadros** ([P6](otimizacao/P6.md)): `dashboard-extras.ts` passou de `loadLobWithCosts` para `loadLobIndicators`, que não lê dependências, lançamentos de fluxo, fotos nem as linhas de base automáticas (oito leituras no lugar de onze). O IDP não muda: `performanceBaseline` escolhe a referência ou, sem ela, a manual mais recente, e as duas estão sempre entre as lidas. Banco sem a coluna `reference` (0080) cai na leitura de antes. **Se a regra do IDP passar a aceitar outra linha de base, este leitor precisa mudar junto.**
  - **Terminalidade sem as fotos no Dashboard geral** ([P5](otimizacao/P5.md)): `portfolio-sources.ts` chama `loadTerminality(workId, { photos: false })`; a resposta é a mesma, com uma consulta paginada a menos por obra.
  - **O Dashboard geral só calcula com a carga completa do planejamento** ([D1](otimizacao/D1.md)): dentro de uma obra a tela guarda só a fatia daquela obra; ao ir para `/dashboard`, a carga completa é baixada e os quadros esperam por ela. As abas `/dashboard/<aba>` que não leem o planejamento não baixam nada. A aba 0 da obra usa a fatia da obra.
  - **Validação:** comparação antes × depois do P6 com PostgREST e Storage falsos (71 pedidos, mesmas respostas, incluindo os quadros com referência manual, automática, sem linha de base e banco sem a 0080) e os testes `dashboard-portfolio*` e `dashboard-extras-*`. **Não conferido** contra o banco real nem logado: antes de publicar, abrir a aba 0 e o Dashboard geral e comparar IDP, custo e terminalidade com produção.
