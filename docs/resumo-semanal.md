# Resumo semanal por e-mail (12/11/2026)

Continuidade entre os modelos de IA que trabalham no repositório. Descreve o e-mail de sábado, as regras do
modelo aprovado, os arquivos nos dois repositórios, o que foi validado e o que falta para ele sair de verdade.

**Situação em 12/11/2026 (noite):** código enviado ao `main` nos dois repositórios. As duas migrações foram
**aplicadas no `takt-hub` em 12/11/2026**, a pedido do usuário, cada uma numa transação, com o estado lido antes
e depois: `20261112100000_obra360_resumo_semanal_email.sql` (Takt Hub: o modelo nos dois CHECKs da fila e fora
da central de notificações) e `0050_weekly_summary.sql` (coluna `profiles.weekly_summary`). A chave foi ligada
só para o usuário que pediu o resumo (1 perfil). **Falta:** publicar de novo a Edge Function `email-dispatch`
do Takt Hub (sem isso a linha do e-mail falha com `modelo_desconhecido`), definir `PUBLIC_SITE_URL` no servidor
da ATR (sem ela o e-mail sai sem o botão) e um e-mail real de ponta a ponta.

**Atualização de 12/11/2026 (mais tarde):** a Edge Function `email-dispatch` foi **publicada** no `takt-hub`
(`npx supabase functions deploy email-dispatch --no-verify-jwt`), a pedido do usuário. O endereço público que
ele informou (`https://planejamento-teste.aironlab.com.br`, atrás do Cloudflare Access) foi gravado na variável
`SITE_URL_PADRAO` do GitHub: a imagem Docker a recebe como padrão **só para os links de e-mail**
(`emailSiteOrigin`, em `src/infrastructure/public-origin.ts`); `PUBLIC_SITE_URL`, se o servidor a definir, tem
prioridade, e o retorno do login não usa o padrão. Falta só um e-mail real de ponta a ponta. Onde o texto abaixo disser "não
aplicada", vale esta atualização.

## Relatório semanal com todos os indicadores (01/12/2026, V1.7.1)

**Pedido:** em 01/12/2026, junto com o aviso de que os e-mails automáticos tinham parado, o usuário pediu
"receber um report semanal com todos os indicadores existentes". O modelo "Relatório semanal do Obra 360"
(https://claude.ai/artifact/C2FTFB9EALWYDbHDHw2GyJ) foi aprovado sem mudanças ("pode aplicar, adorei"), com as 13
recomendações. As regras 12 a 20 de 12/11 continuam valendo onde o modelo novo não diz outra coisa.

### Regras aprovadas (resumo)

1. Sábado às 08:00, cobrindo segunda a sexta, com o que estava lançado até a hora do envio.
2. Só admins com a chave "Resumo semanal" (hoje, só o usuário).
3. Entram todos os módulos que têm dado: longo prazo e legalização (1.1), médio prazo (1.2), curto prazo (1.3),
   Quadro de Restrições (1.4), terminalidade (2.1), histograma (2.2), produtividade (2.3), Diário de Obra (2.4),
   estoque (2.5), segurança (3.1), checklist (3.2) e o uso do sistema (números do menu de 01/12/2026; desde 19/12/2026 o 2.x é 3.x e o 3.x é 4.x). Vagões e FVS ficam de fora. Obra sem dado
   numa seção sai da tabela e entra em "Sem dado de…".
4. Ordem: frase, oito cartões, "Quem cumpriu a semana", Prazo, Controles de obra, SST, Uso do sistema, atenção.
   Uma tabela por grupo do menu, com até quatro indicadores.
5. "Cumpriu tudo" inclui o Diário de Obra (diário enviado ao Sienge em todos os dias úteis). "Não usa" não reprova.
6. Seta contra a semana anterior nos cartões; verde quando melhora, inclusive quando cair é melhorar.
7. Cores com texto: PPC com as faixas do resumo (80/70); físico com as do Dashboard geral (atrás em âmbar, mais de
   10 p.p. em vermelho).
8. Uso do sistema e Claudia.
9. Até oito pontos de atenção, sem IA.
10. Botões do Dashboard geral e do PDF da semana (sem anexo: a fila não anexa).
11. Situação do envio embaixo da chave, em Configurações → Usuários, e log ao subir.
12. Janela de envio de sábado 08:00 a segunda 07:59.
13. O Obra 360 monta o e-mail inteiro e o Takt Hub só entrega (modelo `obra360.html`, 64 KB).

> **Desde a V1.37.2 (16/12/2026)** este e-mail sai pela caixa aplicativo@atrincorporadora.com.br ("ATR · Obra 360 (não responda)"), pela fila própria do Obra 360 (`outbound_emails`, migração 0076) e o n8n da ATR, e não mais pela fila do Takt Hub. A "situação do envio" (regra 11) lê as duas filas: a do Obra 360 e, para o histórico, a do Takt. Ver [E-mail pela caixa aplicativo@](email.md).

### Como funciona agora

1. O agendador (`src/infrastructure/weekly-summary-scheduler.ts`) roda a cada 5 minutos. `weeklySendDue` abre a
   janela de sábado 08:00 a segunda 07:59 (Brasília), sempre para a semana que termina no sábado. Depois de uma
   falha, espera 30 minutos (`WEEKLY_RETRY_MS`) antes de montar de novo.
2. `sendWeeklySummary` (`src/infrastructure/email/weekly-summary.ts`) lê os destinatários e chama
   `composeWeeklyReport`: `composeWeeklyReportSources` (`src/infrastructure/email/weekly-report-sources.ts`) lê
   a semana e a anterior (resumo de 12/11, Dashboard geral composto no servidor, diário, estoque e uso), e
   `buildWeeklyReport` (`src/domain/weekly-report.ts`) monta o relatório. O contrato entre as partes está em
   `src/domain/weekly-report-types.ts`.
3. Para cada pessoa, `renderWeeklyReport` (`src/domain/weekly-report-render.ts`) desenha o HTML e o texto, e o
   e-mail vai para a fila própria do Obra 360 (`enqueueOutboundEmail`, tabela `outbound_emails`, tipo
   `obra360.resumo_semanal`; até 10/12/2026 era `takt.email_enqueue` com o modelo `obra360.html`). A chave de
   idempotência continua `obra360.resumo_semanal:<segunda>:<id>`, então nenhuma das trocas duplica.
4. O fluxo "Obra 360 · fila de e-mail" do n8n da ATR entrega pela caixa aplicativo@ (até 10/12/2026, a Edge
   Function `email-dispatch` do Takt Hub). Ver [E-mail pela caixa aplicativo@](email.md).
5. `GET /api/dashboard/resumo-semanal` devolve a situação do envio de cada admin com a chave
   (`loadWeeklyDelivery` lê as duas filas, a do Obra 360 e a `takt.email_outbox` para o histórico, pela chave de
   idempotência, com `loadOutboundRows`; a frase vem de
   `weeklyDeliveryStatus`, no domínio), mostrada embaixo da chave em `users-table.tsx`.

### Decisões onde o modelo era omisso (01/12/2026)

- **Físico:** com IDP na Linha de Balanço (`lob.status === 'ok'`), medido, planejado, data e IDP vêm dela; senão,
  de `longTerm`, sem IDP. A diferença tem uma casa decimal e decide "atrás" na célula, no cartão e na frase; por isso
  o cartão pode diferir do Dashboard geral, que conta pelo longo prazo com número inteiro.
- **"Graves em aberto"** virou **"Risco de morte em aberto"** (`death.open`, com "mais antigo há N dias"): o sistema
  não guarda as graves (Morte + Severa) em aberto, só as feitas no período. Desde 09/12/2026 o detalhe traz também
  os finalizados na semana com a média de dias que levaram ("2 finalizados em 3,5 dias em média"), o número do
  cartão novo do Dashboard geral; com aberto e finalizados na mesma semana, os dois detalhes vêm separados por " · ".
- **Tons:** médio prazo com 1 ou 2 atrasadas em âmbar, 3 ou mais em vermelho; produtividade abaixo de 50% medido em
  âmbar; "não apurou" e "sem programação" neutros, como no modelo.
- **"4 sem."** soma as 4 últimas semanas apuradas da série, com a semana do relatório; com menos, o rótulo diz
  quantas ("3 sem.: 63%"). A causa só aparece quando a própria semana foi apurada.
- **Efetivo médio** sem seta (mais gente não é melhor nem pior) e sem pico somado, porque os picos das obras caem
  em dias diferentes. Terminalidade e segurança comparam com o retrato da véspera do período (`openAtStart`).
- **Diário:** conta o dia com o diário enviado (`status = 'sent'`, o mesmo do "Enviado" da tela). "Não usa" = a obra
  não tinha diário nenhum até o sábado da semana (a mesma regra do histograma e da produtividade).
- **Estoque:** saídas com `status = 'sent'` e `movement_date` na semana; abaixo do mínimo só com a posição do
  Sienge lida (itens com mínimo e saldo menor, inclusive zero), na semana atual, até 20 s por obra e 2 por vez.
  Sem as variáveis do Sienge, a linha sai sem esse detalhe. A coluna some se nenhuma obra tem estoque.
- **Claudia:** "perguntas" = linhas `kind = 'pergunta'` de `agent_usage`; o custo soma todas as linhas.
- **Uso:** telas com o nome da aba Acessos (`ACCESS_SCREENS`; a 1.1 aparece como "Longo prazo"), dias de segunda a
  sábado.
- **Tamanho:** o e-mail com 10 obras tem cerca de 44 KB (teto de 60 KB). Acima disso, `renderWeeklyReport`
  encolhe nesta ordem: tira o uso do sistema, os detalhes das seções, corta a atenção em 3, tira os detalhes de "Quem
  cumpriu", troca os selos por texto e, por último, corta as linhas das tabelas. Um aviso em cinza diz o que saiu.
- **Celular:** a tabela "Quem cumpriu" pede cerca de 520 px; os apps do Gmail reduzem o e-mail para caber, como
  já acontecia no modelo. Uma regra de estilo para telas estreitas fica como melhoria possível.

**Publicação (01/12/2026):** V1.7.1 em produção no commit `a13b2a25c09d` (conferido em `ssh atr-publicar obra360
ver` e por um arquivo do build novo no site). O primeiro commit, `6c0306f`, tinha um teste que falhava só na CI
(passava `undefined` para "sem URL" e a variável da CI fazia valer o padrão); `a13b2a2` corrigiu o teste. Antes da
publicação, um e-mail de teste real (avulso, semana de 23/11) saiu pela fila às 13h10 e chegou na caixa do
usuário. **Falta:** o primeiro sábado real (05/12) e conferir a situação do envio em Configurações → Usuários.

### Validação (01/12/2026)

- Testes: `weekly-summary` (15), `weekly-report` (14), `weekly-report-render` (6), `weekly-report-sources` (18) e a
  suíte inteira (2.047), `tsc`, `eslint` e `prettier`.
- Rodada real, só leitura, contra o `takt-hub` para a semana de 23/11 (sem enfileirar): 6 s para montar, 43,8 KB,
  PPC 81% (184 de 228, 6 obras apuradas), igual à conferência feita direto no banco.
- Takt Hub: migração `20261201100000_obra360_html_email.sql` **aplicada** em 01/12/2026 (catálogo com
  `obra360.html`, limite de 64 KB só para ele, sino sem ele; estado conferido antes e depois) e `email-dispatch`
  **publicada** em 01/12/2026.

O payload antigo (`weeklyPayload`, modelo `obra360.resumo_semanal`) não é mais usado pelo envio; fica no domínio
com os testes, e o modelo antigo continua registrado no Takt Hub.

## Entradas de nota no resumo (07/12/2026; publicado como V1.22.1)

Regra 15 do modelo "Entrada de nota" da aba 2.5 (hoje 3.5; [Estoque](estoque.md#entrada-de-nota-07122026)): o resumo ganhou a
seção **"Entradas de nota (2.5)"**, em Controles de obra, só com as obras que tiveram entrada de nota na semana
(registro em `stock_entries`, pelo dia em que a entrada foi registrada). Colunas: Lançadas (o valor no detalhe),
Divergentes (os fornecedores no detalhe), Falhas (as recusadas pelo Sienge no detalhe) e Emissão → entrada (média de
dias, com "média · máximo" no detalhe). Com duas obras ou mais, sai uma nota com o total. Ponto de atenção novo:
"Entradas de nota: N notas divergentes (Obra n), de Fornecedor (n)…; N falhas no lançamento (Obra), a conferir no
Sienge." Sem a migração 0069 a seção some, sem derrubar o resto.

No contrato (`src/domain/weekly-report-types.ts`): `WeeklyReportWeek.entries?: Record<workId, StockEntryWeek>`, com
`launched`, `divergent`, `failed`, `refused`, `launchedValue`, `averageDays`, `maxDays` e `bySupplier`; a chave da
seção é `'entradas'`. As contas puras estão em `src/domain/stock-entry-report.ts`; a leitura, em
`weekly-report-sources.ts` (`listStockEntriesForWorks`). O limite de seções de Controles de obra passou de 4 para 5,
porque a nova não cabia. Não validado com e-mail real.

## Compras previstas no resumo (09/12/2026)

> **15/12/2026: substituída pela seção "Suprimentos"**, que vem do
> [Cronograma de suprimentos](cronograma-suprimentos.md#resumo-semanal-de-sábado), regra 15. A conta é a mesma da aba
> Suprimentos do Dashboard geral aberta sem filtro: material e equipamento, sem "serviço iniciado"
> (`supplyOverview`/`supplySection` em `src/domain/weekly-report.ts`, `SUPPLY_REPORT_ROWS = 10`). A seção traz:
>
> - as próximas contratações a começar;
> - a contagem por situação;
> - o "cotar junto";
> - as sem data por obra.
>
> Sem a migração 0078, a seção some. A leitura `readPurchasesPortfolio` e o arquivo `purchases-portfolio.ts` foram
> retirados. O texto abaixo é o registro de 09/12.

Regra 14 do modelo "Central de compras · fase 1", aprovado em 09/12/2026 ([Central de compras](central-compras.md)):
**o relatório de sábado cita as compras atrasadas e sem card**. A leitura é a mesma da aba "Compras" do Dashboard
geral (`readPurchasesPortfolio`, em `src/infrastructure/repositories/supabase/purchases-portfolio.ts`): uma compra
prevista é um serviço da Linha de Balanço ligado a um pacote de compra; "começar até" = véspera útil do início do
primeiro bloco menos o lead time, em dias úteis no calendário da obra; **atrasada** = começar até já passou sem
card (ou com card em A fazer) ou entrega vencida com card aberto; **sem card** = sem card no Quadro de Restrições
(ou só com card cancelado). Concluídas e serviços já iniciados ficam de fora. **Como ficou (`src/domain/weekly-report.ts`,
`purchasesSection` e `purchasesByWork`):** seção **"Compras previstas"** (nota "retrato de hoje, pela Linha de
Balanço"), uma linha por obra com compra, colunas Atrasadas | Sem card | Urgentes | Previstas · 12 meses, tons
de alerta nas duas primeiras, rodapé "Total: …" com duas ou mais obras e a legenda curta dos status; entra em
`sectionsOf` depois das entradas de nota e antes da SST. Ponto de atenção 4b, logo após as restrições vencidas:
"Compras previstas: N atrasadas (Obra…); M sem card no Quadro de Restrições (Obra…)." (só quando há atrasada ou
sem card). O teto de tabelas do e-mail subiu de 5 para 6 (`weekly-report-render.ts`), para a seção não expulsar
a de uso do sistema. A leitura entra em `composeWeeklyReportSources` (`src/infrastructure/email/weekly-report-sources.ts`)
junto com as outras fontes, com `canCreateCards` e `canEdit` falsos; falha de leitura vira ausente. Sem a
migração 0071 (`available: false`) ou sem leitura, a seção e o ponto de atenção somem, sem derrubar o resto, como
as outras seções opcionais. Testes em `tests/weekly-report.test.ts`.

A célula "Restrições" e o ponto de atenção das vencidas passaram a conhecer a quinta etiqueta, **EQP**
(`tests/weekly-report.test.ts` e `tests/weekly-summary.test.ts`); onde não há card EQP ela sai zerada ou some, pela
regra que já valia para as outras.

## 12/12/2026 — IDP sobre o previsto

O segundo índice da Linha de Balanço ([Dashboard](dashboard.md#12122026--idp-sobre-o-previsto)): real ÷ previsto pelo
cronograma atual na mesma data e no mesmo peso. Na seção Prazo, a célula "Físico (Linha de Balanço)" da obra com
linha de base manual traz, depois do IDP, "38,2% de 43,0% · IDP 0,89 · IDP sobre o previsto 0,97 · med. 27/11 ·
planejamento …", e o ponto de atenção do físico mais atrasado, "Atmos: 4,8 p.p. atrás no físico (IDP 0,89; IDP sobre
o previsto 0,97) e 6 tarefas atrasadas no médio prazo." Sem linha de base manual não sai (seria o IDP repetido). O
desvio em p.p., a cor da célula, a obra mais atrasada, o cartão e a frase continuam pelo planejado da linha de base.
O número vem do bloco da Linha de Balanço do Dashboard geral (`LobBlock.idpCurrent`), sem leitura nova; o código está
em `physicalOf`, `physicalColumn` e no ponto de atenção 3 de `src/domain/weekly-report.ts`. Teste em
`tests/weekly-report.test.ts`. Não validado com e-mail real.

## Incidente: o envio de sábado nunca ligou (corrigido em 01/12/2026, publicado na V1.7.1)

**O que se viu.** Em 01/12/2026 o usuário avisou que os e-mails automáticos tinham parado. Na fila
(`takt.email_outbox`, leitura só de consulta) havia **um único** `obra360.resumo_semanal`, o do botão (avulso),
em 23/11 às 23h34. Nenhum dos sábados 14, 21 e 28/11 enfileirou nada. A chave `weekly_summary` estava ligada
para o usuário, e os outros modelos do Obra 360 (`obra360.pendencia`, `obra360.checklist_nc`) e do Takt Hub
seguiam saindo. Os últimos tinham saído em 01/12 às 09h40. O `pg_cron` `takt-email-dispatch` estava ativo.

**Causa.** `weeklySchedulerEnabled(env)` exigia `env.NEXT_PUBLIC_SUPABASE_URL`, lida de um objeto (`process.env`
passado como parâmetro). O Next só troca `process.env.NEXT_PUBLIC_*` pelo valor quando o acesso é escrito por
extenso; leitura por variável fica para a hora de rodar (está na documentação do Next, em "environment-variables",
com este mesmo exemplo). O container do servidor da ATR recebe `NEXT_PUBLIC_SUPABASE_URL` só como argumento do
build (Dockerfile), não em execução. Por isso a condição dava falso, o agendador nunca ligava e não havia log
nenhum. O botão funcionava porque `getServiceClient` lê a variável por extenso. O código compilado de antes
mostrava `r.NEXT_PUBLIC_SUPABASE_URL&&…`; o de agora mostra a URL gravada como texto.

**Correção (`src/infrastructure/weekly-summary-scheduler.ts`).** A URL vem de
`const BUILT_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL` (por extenso), passada como parâmetro a
`weeklySchedulerBlocker(env, supabaseUrl)`, que devolve o motivo de não ligar ou `null`; `weeklySchedulerEnabled`
virou um atalho dela. Em produção, `startWeeklySummaryScheduler` agora registra no log, ao subir, "Agendador do
resumo semanal ligado…" ou "…desligado: <motivo>". Testes novos em `tests/weekly-summary.test.ts`: liga sem a
variável em execução quando o build gravou a URL; e o fonte mantém a leitura por extenso.

**Validado:** os 14 testes do resumo semanal, `tsc`, `eslint` e `prettier` nos arquivos tocados, `npm run build`
(exit 0) e o trecho compilado com a URL gravada. **Não validado:** o log de subida no servidor da ATR (só o
Thiago vê) e um sábado real. Ver nos registros a linha `route: "resumo-semanal"` depois da publicação.

**Situação em 01/12/2026:** publicada na V1.7.1 (`a13b2a25c09d`; ver "Publicação", acima). A pedido do usuário, foi publicado
também o modelo do relatório novo, com todos os indicadores, para aprovação
(https://claude.ai/artifact/C2FTFB9EALWYDbHDHw2GyJ, 13 regras). Ele ainda não respondeu. A regra 13 do modelo
propõe que o Obra 360 monte o HTML e que o Takt Hub ganhe um modelo só de entrega, com limite de 64 KB, porque o
conteúdo completo não cabe nos 4 KB atuais da fila.

## O pedido

Em 12/11/2026 o usuário pediu "um envio semanal para mim no sábado às 8h" com um overview da semana e quais
obras cumpriram o planejamento e os processos de histograma e de produtividade. O modelo "Dashboards completos
e resumo semanal" (https://claude.ai/artifact/PRST8sbKDvA8usyAEkjMJN) foi aprovado no mesmo dia, sem mudanças;
as regras 12 a 20 dele valem como especificação.

## Regras (modelo aprovado)

12. **Sábado, 08:00 de Brasília, cobrindo a semana que acabou (segunda a sexta).** Obra com alguma linha do
    curto prazo sem Status até a hora do envio sai "Não apurou" e conta como não cumprido.
13. **Planejamento:** semana apurada com PPC de 80% ou mais = "Cumpriu"; 70% a 79% = "Parcial"; abaixo = "Não
    cumpriu". PPC = Sim ÷ linhas da semana; o consolidado soma as linhas das obras apuradas (Σ/Σ).
14. **Histograma e produtividade:** "Cumpriu" = lançamento em todos os dias úteis da semana (feriado nacional
    não conta). Faltou dia = "Não cumpriu", com os dias ("faltou qua e sex"); nenhum dia = "Não lançou". A
    parcela de produção medida é só informação.
15. **Todas as obras.** Obra que nunca lançou num módulo sai "Não usa" e fica fora do placar dele.
16. **Conteúdo:** assunto "Resumo da semana DD/MM a DD/MM: N de M obras cumpriram tudo", frase de abertura,
    placar, tabela por obra, até 5 pontos de atenção e o botão do Dashboard geral.
17. **Sem IA:** o texto sai dos números.
18. **Destinatários:** admins com a chave "Resumo semanal" ligada (Configurações → Usuários).
19. **"Enviar o resumo agora para mim"** no Dashboard geral, só admin.
20. **Envio pela fila do Takt Hub**, com o relógio dentro do servidor do Obra 360.

## Decisões onde o modelo era omisso

- **Obra sem nenhuma linha na semana** sai "Sem programação" (não cumprido).
- **Entram as obras ativas** (`works.active`), como no ranking do fechamento; obra encerrada não é cobrada.
- **O corte de 80% e 70% é sobre o PPC arredondado**, o número que o e-mail e o dashboard mostram (79,6% aparece
  como 80% e cumpre).
- **"Cumpriram tudo"** = cumpriu o planejamento e todo processo que a obra usa; módulo "Não usa" ou
  "Indisponível" não reprova. O denominador é o total de obras.
- **Placar do histograma e da produtividade:** o denominador são as obras que usam o módulo.
- **Ordem da tabela:** quem cumpriu os três, depois por número de itens cumpridos, depois pelo nome.
- **Pontos de atenção, nesta ordem:** (1) o pior PPC apurado abaixo de 80%, com a causa principal
  (`causePareto`); (2) obras sem apuração e sem programação; (3) cards vencidos do Quadro de Restrições e a obra
  com mais; (4) apontamentos de segurança abertos há mais de 7 dias; (5) checklists de equipamento vencidos.
- **Semana do envio avulso:** no sábado e no domingo, a semana que acabou de terminar; de segunda a sexta, a
  anterior. Um pedido por minuto por pessoa (por processo do servidor).
- **O envio avulso não depende da chave nem da migração 0050**: vai para quem clicou.
- **Falha na leitura dos blocos** (histograma, produtividade etc.) não impede o e-mail: os itens saem
  "Indisponível" e ficam fora do placar.
- **Link do botão:** `<PUBLIC_SITE_URL>/dashboard?escala=semana&periodo=<segunda>`, só com endereço https; sem a
  variável, o e-mail sai sem botão.
- **Sem destinatário ou sem a 0050**, o agendador não marca a semana como enviada: se alguém ligar a chave
  ainda no sábado, o ciclo seguinte (até 5 minutos) envia.
- **Central de notificações do Takt Hub (o sino):** o modelo novo fica de fora, como `obra360.pendencia`; a
  migração do Takt Hub recria `takt_private.my_notification_rows` com ele na lista.

## Como funciona

1. `src/instrumentation.ts` roda quando o servidor sobe e chama `startWeeklySummaryScheduler`
   (`src/infrastructure/weekly-summary-scheduler.ts`). O temporizador só existe com `NODE_ENV=production`, no
   runtime Node, fora do build (chave de serviço `apenas-para-o-build`) e sem `WEEKLY_SUMMARY_DISABLED=1`.
2. A cada 5 minutos (o primeiro ciclo 30 s depois de subir), `weeklyTick` pergunta a `weeklySendDue` se é sábado
   entre 08:00 e 23:59 em America/Sao_Paulo. Se for e a semana ainda não foi enviada por este processo, chama
   `sendWeeklySummary`.
3. `sendWeeklySummary` (`src/infrastructure/email/weekly-summary.ts`) lê os admins com
   `profiles.weekly_summary`, as obras ativas, as linhas de `weekly_commitments` da semana e os blocos de
   `readDashboardExtras` (semana de segunda a sábado, acesso total, com segurança), monta o resumo com
   `buildWeeklySummary` (`src/domain/weekly-summary.ts`) e enfileira um e-mail por pessoa em
   `takt.email_enqueue`, modelo `obra360.resumo_semanal`.
4. A Edge Function `email-dispatch` do Takt Hub envia (a cada 5 minutos), desenhando o corpo com
   `renderObraResumoSemanal`.

Não duplica: a chave de idempotência do sábado é `obra360.resumo_semanal:<segunda>:<userId>`, e a fila devolve a
linha que já existe. Servidor fora do ar às 08:00 envia ao voltar, ainda no sábado; se passar o sábado inteiro
fora, aquela semana não sai (o botão do Dashboard geral cobre). Falha vai para o log (`route:
"resumo-semanal"`) e a tentativa se repete no ciclo seguinte.

## Payload do modelo `obra360.resumo_semanal`

Tipo `WeeklySummaryPayload` aqui e `PayloadObraResumoSemanal` no Takt Hub (mudou num, muda no outro):

```jsonc
{
  "semana": "2026-11-09",            // segunda-feira
  "primeiroNome": "Bruno",           // opcional
  "avulso": true,                    // só no envio pelo botão
  "frase": "Na semana de 09/11 a 13/11, 3 de 6 obras cumpriram o planejamento…",
  "placar": { "plan": [3, 6], "hist": [4, 6], "prod": [4, 6], "tudo": [2, 6] },  // [cumpriram, de quantas]
  "obras": [
    { "n": "Horizonte", "p": ["c", "PPC 86% · 25 de 29"], "h": ["c", "5 de 5 dias · efetivo 84"], "r": ["c", "5 de 5 dias · 62% medido"] }
  ],
  "atencao": ["Aurora: PPC de 58%; principal causa, Chuva (8 de 13 não cumpridos)."],
  "link": "https://…/dashboard?escala=semana&periodo=2026-11-09"   // opcional, só https
}
```

Situações (primeira posição de `p`, `h`, `r`): `c` Cumpriu · `p` Parcial · `n` Não cumpriu · `a` Não apurou ·
`s` Sem programação · `z` Não lançou · `u` Não usa · `i` Indisponível.

A fila aceita payload de até 4096 bytes. `weeklyPayload` mantém o JSON em até 3800 bytes: tira pontos de atenção
do último para o primeiro, depois encurta os nomes das obras e, por fim, os detalhes. O teste cobre 12 obras com
nomes de mais de 70 caracteres.

## Onde está

| Parte | Arquivo |
| --- | --- |
| Regras, placar, pontos de atenção, frase, assunto, payload e horário (puro) | `src/domain/weekly-summary.ts` |
| Leitura da semana, destinatários, chave do admin e enfileiramento | `src/infrastructure/email/weekly-summary.ts` |
| Temporizador (`weeklySchedulerEnabled`, `weeklyTick`, `startWeeklySummaryScheduler`) | `src/infrastructure/weekly-summary-scheduler.ts` |
| Início do temporizador quando o servidor sobe | `src/instrumentation.ts` |
| `POST /api/dashboard/resumo-semanal`: sem corpo envia agora para quem pediu; `{ userId, enabled }` grava a chave | `src/app/api/dashboard/resumo-semanal/route.ts` |
| Botão "Enviar o resumo agora para mim" (`WeeklySummaryButton`, `data-tour="geral-resumo-semanal"`) | `src/modules/dashboard/weekly/send-button.tsx` |
| Chave "Resumo semanal" nas linhas de admin (`WeeklySummaryToggle`, `data-tour="config-user-weekly"`) | `src/modules/configuracoes/users-table.tsx` |
| `User.weeklySummary`, leitura de `profiles.weekly_summary` | `src/domain/entities.ts`, `src/infrastructure/repositories/supabase/mappers.ts` |
| Coluna `profiles.weekly_summary` | `supabase/migrations/0050_weekly_summary.sql` |
| Sondagem da 0050 em `/api/health` | `src/infrastructure/repositories/supabase/migrations.ts` |
| Manual da Claudia (`resumo-semanal-email`, tela `dashboard-geral`) | `src/modules/agente/manual/resumo-semanal.ts`, registrado em `manual/index.ts` |
| Testes | `tests/weekly-summary.test.ts` |
| Takt Hub: catálogo da fila e sino | `supabase/migrations/20261112100000_obra360_resumo_semanal_email.sql` |
| Takt Hub: modelo do e-mail (`PayloadObraResumoSemanal`, `renderObraResumoSemanal`, assunto) | `supabase/functions/_shared/email-templates.ts` |
| Takt Hub: testes | `tests/unit/obra360-resumo-semanal.test.ts` (e a lista de exceções em `tests/unit/notificacoes.test.ts`) |

A chave fica fora do `commit_planning`, como a marca de TST (0040): a coluna é gravada só pela rota, e a lista de
usuários recarrega depois. A `0050` não mexe em função nem em snapshot.

## Passos para subir, nesta ordem

1. **Takt Hub:** aplicar `20261112100000_obra360_resumo_semanal_email.sql` no `takt-hub`.
2. **Takt Hub:** publicar a Edge Function: `npx supabase functions deploy email-dispatch --no-verify-jwt` (pede o
   login do dono da conta na CLI). Sem isso a linha da fila falha com `modelo_desconhecido`.
3. **Obra 360:** aplicar `0050_weekly_summary.sql` no `takt-hub`.
4. **Servidor da ATR:** definir `PUBLIC_SITE_URL` com o endereço público do Obra 360 (https). Sem ela o e-mail sai
   sem o botão. A mesma variável já corrige o link do e-mail do Quadro de Restrições.
5. **Obra 360:** publicar o código (push no `main`; o servidor busca a imagem nova).
6. Em Configurações → Usuários, marcar "Resumo semanal" na linha do usuário (ou
   `update profiles set weekly_summary = true where id = '<id>'`).
7. Testar pelo botão "Enviar o resumo agora para mim" no Dashboard geral, que já funciona depois dos passos 1,
   2 e 5.

Os passos 1 e 2 podem vir antes ou depois do 5: sem eles, o envio falha e fica no log, sem derrubar nada. A
ordem entre 1 e 2 importa pouco, mas os dois precisam estar feitos antes do primeiro envio.

## Validações feitas

- `tests/weekly-summary.test.ts` (11 testes): faixas do planejamento, cobertura de dias úteis, as seis obras do
  modelo (placar, ordem, frase, assunto, pontos de atenção), "Não usa" e "Indisponível", payload e teto de
  bytes com 12 obras, chaves de idempotência, horário de Brasília, semana do envio avulso, liga/desliga do
  agendador e o ciclo (uma vez por semana, repete após falha, não marca sem destinatário).
- `tests/agent-manual.test.ts` (o teto do índice subiu de 15000 para 15500), `tests/infrastructure.test.ts`,
  `tests/tour-targets.test.ts` e `tests/planning-repository.test.ts` passam.
- `npm run validate:migrations` com a 0050.
- `tsc`, `eslint` e `prettier` limpos nos arquivos desta entrega.
- Takt Hub: `tests/unit/obra360-resumo-semanal.test.ts` (4), `obra360-pendencia.test.ts` (3) e
  `notificacoes.test.ts` passam; `tsc` sem erro nos arquivos tocados.

## Não validado

- Nenhum e-mail real: a migração do Takt Hub não foi aplicada e a função não foi publicada.
- As duas migrações num banco real.
- O temporizador num servidor de produção (só o ciclo, em teste, com relógio simulado).
- A aparência do e-mail no Gmail e no Outlook (o HTML segue o padrão de tabelas e estilo inline dos outros
  modelos; a largura é 680 px para caber a tabela de quatro colunas).
- A chave e o botão no navegador.
- `npm run build` e e2e não foram rodados nesta parte (outros agentes editavam o repositório).

## Pendências

- Os sete passos acima.
- Tour: os alvos `config-user-weekly` e `geral-resumo-semanal` existem na marcação, mas nenhum passo de tour os
  usa ainda.
- Mais de um processo do servidor ao mesmo tempo não duplica o e-mail (a fila recusa), mas cada um monta o
  resumo; hoje o servidor da ATR roda um só.
- Feriado municipal e estadual não são conhecidos: o dia sem lançamento aparece como falta.

## ATR ENG fora do PPC do resumo e do relatório (12/12/2026)

- A pedido do usuário, as linhas da ATR ENG (equipes de escritório) não entram no placar "Planejamento", no PPC das obras nem nos pontos de atenção. `loadWeekLines` (`src/infrastructure/email/weekly-summary.ts`) passou a ler `supplier` e `team_id` e as equipes (`teams.id, company`) e descarta as linhas com `countsInPpc` falso (`src/domain/ppc-scope.ts`); o relatório usa esse resumo e o `composePortfolio`, que já filtra.
- Uma linha da ATR ENG sem Status não deixa mais a obra em "Não apurou".
- Não validado com e-mail real; o primeiro sábado depois da publicação é a conferência. Detalhes em [Planejamento em três níveis](planejamento-tres-niveis.md#curto-prazo-atr-eng-fora-de-todo-ppc-12122026).
