# Lista de pendência (aba 2)

> **12/11/2026:** o quadro passou a se chamar **Quadro de Restrições**, é a **aba 1.4** (`/obras/{obraId}/restricoes`, módulo próprio `restricoes`) e não é mais uma visão da aba 2; o texto abaixo descreve a entrega de 10/11 com os nomes da época. Ver [Menu numerado e liberações](menu-e-liberacoes-2026-11-12.md).

Entregue em 10/11/2026. A aba 2 passou a se chamar **Planejamento de vagão e lista de pendência** e tem duas visões: **Vagões** (a tela de sempre, sem mudança) e **Lista de pendência** (`/obras/{obraId}/vagoes?visao=pendencias`).

## Estado

| Item | Situação em 10/11/2026 |
| --- | --- |
| Código do Obra 360 (quadro, API, botões do médio e do longo prazo) | Commit `3382814`, enviado ao `main` em 10/11/2026; CI e a imagem Docker (`imagem.yml`, ghcr.io) verdes. O sistema não está mais na Vercel: o servidor da ATR busca a imagem nova sozinho (o status "Deployment was blocked" da Vercel nesses commits não significa nada) |
| Migração `0043_pending_board.sql` (este repositório) | **Aplicada no takt-hub em 10/11/2026** (4 tabelas, RLS e grants conferidos; leitura REST com a chave de serviço respondeu 200) |
| Migração `20261110090000_obra360_pendencia_email.sql` (repositório do Takt Hub) | **Aplicada no takt-hub em 10/11/2026** (`obra360.pendencia` nos dois CHECKs da fila) |
| Modelo de e-mail `obra360.pendencia` na Edge Function `email-dispatch` (Takt Hub) | Commit `137ce34` no takt-hub. **Edge Function publicada em 10/11/2026** (`npx supabase functions deploy email-dispatch --no-verify-jwt`, com o login do dono da conta). Falta um e-mail real de ponta a ponta |
| Uso real logado | Não feito |

Sem a 0043 a visão mostra "indisponível" e o resto do sistema segue normal. Sem a parte do Takt Hub o quadro funciona inteiro e só o e-mail não sai (a falha fica no log do servidor, o comando não é recusado).

## O que é

Quadro Kanban no estilo Trello/Pipefy com as pendências que precisam estar resolvidas antes de cada frente começar. O modelo de UX foi publicado e aprovado pelo usuário antes do código, com 11 regras numeradas; as respostas dele estão em "Decisões".

- Colunas: **A fazer, Fazendo, Pausado, Concluído, Cancelado**. Arrasta-se o card entre colunas e dentro da coluna; no celular e no teclado, a coluna muda pelo menu do card ou pelo seletor do card aberto.
- Pausar e cancelar pedem **motivo**, que aparece no card.
- Card: título, descrição, entrega, tempo de execução (dias úteis), responsável, checklists, conversa.
- Sinal do card (texto, nunca só cor): vermelho quando passou da entrega sem concluir ou passou do "começar até" ainda em A fazer; amarelo quando precisa começar em até 5 dias úteis; verde no prazo; cinza quando fechado. Pausado conta como aberto: o prazo não para.
- Filtros por responsável e por origem; os contadores do topo seguem os filtros.
- Conversa: mensagens e linhas de histórico (criação, mudança de coluna, de entrega e de responsável). `@` abre a lista de quem tem a obra liberada.
- Checklists: várias por card, com barra de progresso; concluir com item aberto pede confirmação e deixa.
- Excluir card: só quem criou ou um admin.

## As três formas de criar

1. **Na aba 2**, "+ Nova pendência": digita-se a data de término e o tempo de execução. Desde 10/11/2026 (pedido do usuário no mesmo dia), o campo **"Ligar a"** permite, em vez da data manual, prender o card a uma **tarefa do médio prazo** ou a um **serviço do longo prazo**, escolhidos numa lista com o início de cada um (busca pelo nome acima de 8 itens). O card nasce igual ao das formas 2 e 3 (mesma origem, mesma entrega viva). Tarefas oferecidas: as do plano vivo mais recente do médio prazo (o mensal de maior mês, sem linha de base nem legalização), na ordem do cronograma; tarefa-resumo aparece desabilitada, para manter a regra do botão do médio prazo. Serviços oferecidos: os que têm bloco lançado na Linha de Balanço, por início. A lista vem de `GET /api/pendencias/origens` (`pendingSourceOptions`), só leitura, mesma porta do quadro; a ligação é conferida de novo no `create_card`.
2. **No médio prazo**, botão "Criar pendência" na barra do cronograma (age na linha selecionada) e no rodapé de "Informações da tarefa". Desabilitado, com o motivo na dica, em tarefa-resumo, em linha de base, em tarefa ainda não salva e com edição em andamento. Desde 19/11/2026 o mesmo botão aparece no **Gantt de legalização** da aba 1.1 (ver "Gantt de legalização como origem", no fim).
3. **No longo prazo**, botão "Criar pendência do serviço" no painel do bloco selecionado da Linha de Balanço. A origem é o **serviço** do bloco, e o início é o menor início entre os blocos do serviço.

Em 2 e 3 só se digita o título, o lead time e o responsável. A entrega é o **dia útil anterior ao início** e acompanha a reprogramação: a API recalcula a cada leitura. Se a tarefa ou o serviço deixar de existir, o card fica com a última data gravada e avisa.

Os dois botões só aparecem para quem pode abrir a aba 2.

## Decisões do usuário (10/11/2026)

- **E-mail:** "pegue do sistema de takt". O Obra 360 usa o mesmo banco do Takt Hub, então enfileira na `takt.email_outbox` pela RPC `takt.email_enqueue`; quem envia é a Edge Function `email-dispatch` do Takt Hub, pelo SMTP do Google Workspace, a cada 5 minutos.
- **Desde a V1.37.2 (16/12/2026)** este e-mail sai pela caixa aplicativo@atrincorporadora.com.br ("ATR · Obra 360 (não responda)"), pela fila própria do Obra 360 (`outbound_emails`, migração 0076) e o n8n da ATR, e não mais pela fila do Takt Hub. O modelo `obra360.pendencia` passou a ser montado no Obra 360 (`src/infrastructure/email/pending-email.ts`, antigo `takt-outbox.ts`); o do Takt Hub ficou sem uso. Ver [E-mail pela caixa aplicativo@](email.md).
- **Quadro de restrições do longo prazo:** "tire do longo prazo e coloque ali". O quadro de três colunas saiu da aba 1 e a visão "Vagões e restrições" virou "Vagões".
- **Acesso:** "vou liberar depois". O quadro segue a liberação da seção `vagoes` (desenvolvedor, admin e quem tem o módulo liberado). Dentro do módulo, qualquer papel cria, move, comenta e marca.
- **Prazo em dias úteis** (segunda a sexta, sem feriados).
- **Entrega na véspera do início**, acompanhando a tarefa; **longo prazo usa o início do serviço** no primeiro bloco.
- Demais regras do modelo aceitas como propostas: motivo ao pausar e cancelar, e-mail só a quem é marcado e ao novo responsável, confirmação ao concluir com item aberto, histórico na conversa.

## Decisões de desenho

- **Fora do snapshot**, como a terminalidade (0028) e a segurança (0040): tabelas próprias, API própria, um comando por requisição, resposta com a obra atualizada. A 0043 não reescreve `commit_planning`.
- **O card não trava vagão.** As restrições impeditivas do vagão (`restrictions`, comandos `create_restriction`/`resolve_restriction`) continuam no detalhe do vagão, sem mudança. A 0043 **copia** as restrições existentes como cards de origem "Restrição" (id `restricao-<id>`, rodar de novo não duplica); as linhas originais ficam.
- **Tarefa do médio prazo muda de id a cada mês.** A cópia mensal (`copyPlanForward`) passou a gravar `sourceTaskId` com a tarefa do mês anterior, e o card segue esse elo até o plano mais recente. Para planos copiados antes de 10/11/2026 e para planos importados do Project, que não têm o elo, o par é procurado no mês seguinte pelo caminho de nomes (resumos acima + nome); tarefa renomeada ou movida de resumo nesses casos perde o par e o card fica na data do mês antigo.
- **E-mail nunca derruba o comando**: é enfileirado depois da gravação, e a falha vai para o log só com ids e código do erro. Chave de idempotência por mensagem e pessoa.
- **Lead time das restrições copiadas**: o número antigo (dias corridos) passa a ser lido em dias úteis.

## Arquitetura

| Camada | Arquivo |
| --- | --- |
| Contrato e regras de prazo | `src/domain/pending-board.ts` |
| Regras dos comandos e resolução da origem (puro) | `src/application/use-cases/pending-commands.ts` |
| Banco | `src/infrastructure/repositories/supabase/pending-repository.ts` |
| E-mail | `src/infrastructure/email/pending-email.ts` (até a V1.37.2, de 16/12/2026, `takt-outbox.ts`; montagem em `renderPendingEmail`, moldura em `obra360-frame.ts`) |
| API | `GET /api/pendencias?workId=`, `POST /api/pendencias/commands?workId=` |
| Tela | `src/modules/pendencias/` (`pending-board.tsx`, `card-dialog.tsx`, `create-pending-dialog.tsx`, `mention-input.tsx`, `pending-view.ts`) |
| Botões | `src/modules/medio-prazo/schedule-sheet.tsx`, `task-info-dialog.tsx`; `src/modules/longo-prazo/lob/lob-activity-panel.tsx` |
| Acesso | `src/application/module-access.ts` (`/api/pendencias` na seção `vagoes`) |

Tabelas da 0043: `pending_cards`, `pending_checklists`, `pending_checklist_items`, `pending_messages`, todas com `work_id ... on delete cascade` (excluir a obra leva tudo), RLS ligada sem política e grant para `service_role`.

No Takt Hub (`~/Applications/App-Takt`): `supabase/migrations/20261110090000_obra360_pendencia_email.sql` soma `obra360.pendencia` ao catálogo de `kind`/`template` da fila; `supabase/functions/_shared/email-templates.ts` ganhou o modelo (moldura própria "Obra 360", sem o logo do Takt Hub; link só `https`); teste em `tests/unit/obra360-pendencia.test.ts`.

## Para colocar no ar, nesta ordem

1. ~~Aplicar a `0043_pending_board.sql` no takt-hub.~~ Feito em 10/11/2026.
2. ~~Aplicar a `20261110090000_obra360_pendencia_email.sql` no takt-hub.~~ Feito em 10/11/2026.
3. ~~Publicar a Edge Function `email-dispatch` do Takt Hub (sem isso a linha da fila falha com `modelo_desconhecido`).~~ Feito em 10/11/2026.
4. ~~Publicar o Obra 360.~~ Feito em 10/11/2026 pelo `main` (imagem do servidor da ATR).

O código novo sem a 0043 não quebra nada (a visão fica indisponível). A cópia mensal que grava o elo não depende de migração.

## Validação (10/11/2026)

- `npm run typecheck`, `lint` (0 erros), `format:check`, `npm test` (1.250 testes), `validate:migrations`, `build` e `test:e2e`: todos passaram.
- Testes novos: `tests/pending-board.test.ts`, `tests/pending-commands.test.ts`, `tests/pending-view.test.ts`; ajustados `tests/delete-work.test.ts` (as tabelas novas caem com a obra), `tests/module-access.test.ts`, `tests/plan-monthly.test.ts` (o elo da cópia).
- Tela aberta no navegador com `next dev`, Supabase falso e API simulada pelas regras reais (`planPendingCommand`), em 1500 px e 400 px: quadro, arrastar entre colunas, motivo ao pausar, card aberto, menção com `@`, envio de mensagem e "Nova pendência", sem erro de página.
- No Takt Hub: `tsc` e os testes do modelo de e-mail passaram.

- **Ligar a tarefa ou serviço na aba 2 (10/11/2026):** a sequência do CI passou de novo (1.251 testes; teste novo de `pendingSourceOptions` em `tests/pending-commands.test.ts`). Formulário percorrido no navegador com API simulada pelas regras reais, em 1300 px e 400 px: alternar "Ligar a", buscar, escolher tarefa, erro ao enviar sem escolher, criar e ver o card com a origem "Médio prazo" e a entrega na véspera útil. A rota `/api/pendencias/origens` não rodou contra o banco real.

## Não verificado

- Nada rodou contra o banco real: rotas, repositório, a cópia das restrições e o enfileiramento do e-mail.
- O envio de um e-mail de ponta a ponta. O schema `takt` responde pela API com a chave de serviço (leitura de `takt.email_outbox` conferida em 10/11/2026), mas nenhuma linha foi enfileirada.
- Os botões do médio e do longo prazo abrindo o formulário em tela real.
- (Conferido em 10/11/2026: a tabela `restrictions` de produção estava vazia, então a 0043 não copiou nenhum card.)

## Pendências

- Conferir um e-mail real de menção de ponta a ponta (marcar alguém com @ num card e ver a mensagem chegar): a função e as migrações estão no ar, mas o envio real não foi testado.
- Liberar o módulo para as pessoas (decisão do usuário: depois).
- O Dashboard da obra ainda mostra "Restrições por coluna" com as três colunas antigas, e o comando `move_restriction` ficou sem tela.
- O botão "Gerar restrição" do curto prazo (só desenvolvedor) continua criando restrição de vagão, não card.
- Sem feriados no calendário de dias úteis; sem anexos no card; sem aviso por e-mail de prazo vencendo.
- Passeio guiado do quadro tem só três passos.
- **Leva de otimização de 22–23/12/2026** (pacote [D3](otimizacao/D3.md), no ar desde 23/12/2026 como `V2.4.1`, sem mudança de tela nem de contrato): em `POST /api/pendencias/commands`, os avisos por e-mail (`sendNotifications`, que não lança) passam a sair junto com a releitura que monta a resposta, e a rota espera os dois; antes vinham um depois do outro. A origem do card ligado a tarefa ou serviço (`resolveSourceForCreate`) passa a ser lida junto com os cards e as pessoas, em vez de depois. O formato da resposta é o mesmo, e a primeira leitura continua inteira (todo comando lê cards, checklists ou itens). **Ressalva:** com a origem lida em paralelo, se duas leituras falharem juntas, o erro que aparece pode ser o da outra. Validado só por teste de unidade (`pending-email` e os testes do quadro); nada rodou contra o banco real, e o e-mail de menção de ponta a ponta continua sem conferência.

## Retorno do Atmos (16/11/2026)

O coordenador de obras do Atmos testou o Quadro de Restrições (aba 1.4) e pediu quatro coisas; a quinta (anotações) veio junto. **No mesmo dia o gerente decidiu manter abertas a todos a restrição avulsa e a troca de responsável**: as duas travas por pessoa que chegaram a ser implementadas de manhã (avulsa só para admin; troca só por criador, responsável atual ou admin) foram desfeitas, e da troca ficou só a confirmação. O texto abaixo descreve o estado final. **Tudo está implementado no código, sem commit e sem publicação nesta data; nenhuma migração foi criada nem é necessária.** Onde este trecho contradiz o texto de 10/11 acima (por exemplo os rótulos "Manual" e "Restrição"), vale este.

### Comportamento entregue

1. **Rolagem só na área dos cards.** A partir de 640 px de largura, o quadro ganha a altura que falta até o pé da janela e cada coluna rola os próprios cards. O cabeçalho, os filtros, os contadores, o título de cada coluna e o "+ Nova pendência" do pé de A fazer ficam parados. Altura mínima de 24 rem: em janela baixa a página volta a rolar. Abaixo de 640 px nada mudou (a página inteira rola). A rolagem de lado da grade continua.
2. **Troca de responsável com confirmação.** O campo "Responsável" do card aberto não grava mais na hora: pergunta "Passar a responsabilidade de X para Y? Y recebe um e-mail avisando." e só grava com a confirmação (cancelar deixa como estava). Qualquer pessoa com o quadro continua podendo trocar; o servidor não mudou nesse ponto.
3. **Formulário abre ligado ao cronograma.** Em "+ Nova pendência", "Ligar a" abre em "Tarefa do médio prazo"; sem tarefas no cronograma do mês, em "Serviço do longo prazo"; sem nenhum dos dois, em "Sem ligação". A opção "Sem ligação" (card avulso, data digitada) continua para todos, agora como a última das três. O servidor aceita `create_card` de origem `manual` de qualquer pessoa, como antes.
4. **Filtro "Origem".** "Restrição" virou **"Restrição de vagão (antiga)"** e só é listada quando o quadro da obra tem algum card com essa origem (são cópias feitas uma única vez pela 0043; em produção não há nenhum). "Manual" virou **"Avulsa (sem ligação)"**. Os rótulos saem de `PENDING_ORIGIN_LABELS`, usado só pelo chip do card e pelo filtro; PDF, dashboards, e-mail e Claudia não mostram a origem do card (conferido por busca).
5. **Anotações do médio prazo no card.** Card criado com origem `medio_prazo` e sem descrição recebe as anotações da tarefa (`plan_tasks.notes`) como descrição, cortadas em 4.000 caracteres. Vale para o botão "Criar pendência" do cronograma (que não tem campo de descrição) e para o "+ Nova pendência" do quadro com a descrição em branco. O formulário mostra "As anotações da tarefa entram na descrição do card.".

### Decisões

- **Troca de responsável e avulsa abertas a todos (decisão do gerente, 16/11/2026).** A primeira versão do dia restringia as duas; o gerente preferiu não travar por pessoa. Foram removidos `canChangeResponsible`, `RESPONSIBLE_LOCKED` e `UNLINKED_REFUSED`, o campo desabilitado, o rótulo "Sem ligação (só administrador)" e o aviso de "nada a que ligar". A única trava por pessoa do quadro segue sendo a exclusão do card (criador ou admin).
- **O incentivo a ligar é só o padrão do formulário**: quem quer uma restrição avulsa precisa escolher "Sem ligação" de propósito.
- **A lista de origens é lida ao abrir o formulário** (antes, só quando a pessoa escolhia ligar): é ela que decide o padrão. Se a leitura falhar, o formulário fica em "Tarefa do médio prazo" com o erro e o "Tentar de novo"; "Sem ligação" continua clicável.
- **Anotações:** são as da tarefa escolhida (`sourceId`), lidas na criação. É cópia, não vínculo: editar a anotação depois não muda o card. Falha ao ler a anotação não derruba a criação (o card nasce sem descrição e a falha vai para o log). O serviço do longo prazo não tem anotação copiada.
- **Altura do quadro:** medida no navegador (`useFitHeight` em `pending-board.tsx`): altura visível do contêiner do layout que rola, menos o topo do quadro e o respiro de baixo. O layout (`src/app/(app)/layout.tsx`) não foi alterado. A linha da coluna usa `minmax(0,1fr)` para a coluna mais cheia não esticar o quadro.
- **Confirmação ao trocar para si mesmo** também é pedida, sem a frase do e-mail (quem pega para si não recebe aviso).

### Arquivos

`src/domain/pending-board.ts` (rótulos), `src/application/use-cases/pending-commands.ts` (cópia das anotações), `src/infrastructure/repositories/supabase/pending-repository.ts` (`resolveSourceForCreate` devolve `notes`), `src/modules/pendencias/pending-board.tsx`, `card-dialog.tsx`, `create-pending-dialog.tsx`, `pending-view.ts` (`filterOrigins`), manual da Claudia (`vagoes-lista-de-pendencia`) e passeio guiado (`tour/pages/restricoes.ts`). As props do `CreatePendingDialog` não mudaram: os botões do médio e do longo prazo seguem sem alteração.

### Validação (16/11/2026)

- `node --import tsx --test tests/pending-*.test.ts tests/agent-manual.test.ts tests/tour*.test.ts`: passou, depois da reversão. Testes novos em `tests/pending-commands.test.ts` (avulsa aceita de quem não é admin, troca de responsável por quem não criou nem é responsável, anotações copiadas e cortadas, rótulos) e em `tests/pending-view.test.ts` (`filterOrigins`).
- `npx eslint` e `npx prettier --check` nos arquivos alterados: sem erro.
- `npx tsc --noEmit -p .`: sem erros.

### Não verificado

- **Nada foi aberto no navegador.** A rolagem por coluna, a altura medida, o arrastar e soltar com a coluna rolada ou vazia, a confirmação da troca de responsável e o padrão do formulário não foram vistos em tela, nem em 1500 px nem no celular.
- Nada rodou contra o banco real: a leitura de `plan_tasks.notes` pela rota.
- `npm run build` e o e2e não foram rodados.

### Pendências e próximas etapas (não implementado)

- Conferir no navegador os cinco itens acima antes de publicar, em especial arrastar um card para o fim de uma coluna rolada.
- O texto de 10/11 deste documento e a tabela "Estado" não foram reescritos; continuam descrevendo a entrega original.
- Os cards avulsos antigos não foram convertidos nem marcados; se o coordenador quiser ligá-los a uma tarefa, não há ação de "ligar depois" no card.
- A descrição herdada não acompanha mudanças posteriores nas anotações da tarefa.

## Gantt de legalização como origem (19/11/2026)

Pedido do usuário em 19/11/2026: no Gantt de longo prazo (legalização), permitir criar restrições como na Linha de Balanço e no médio prazo.

### Comportamento entregue

- O botão **"Criar pendência"** (barra do cronograma e rodapé de "Informações da tarefa") passou a aparecer também no Gantt de legalização, que reusa a tela do médio prazo. Mesmas regras: só título, lead time e responsável são digitados; a entrega é o dia útil anterior ao início da linha e acompanha a reprogramação; desabilitado em tarefa-resumo e em linha nova ou ainda não salva; só aparece para quem abre o Quadro de Restrições (aba 1.4), qualquer que seja o perfil.
- No quadro, o card dessa origem aparece como **"Gantt de legalização · nome da linha"**, e o texto da entrega no card diz "a tarefa … do Gantt de legalização".
- As anotações da linha viram a descrição do card criado sem descrição, como no médio prazo.

### Decisões

- **Sem migração e sem origem nova no banco.** O card é gravado com `origin = 'medio_prazo'` e `source_id` = id da linha (`plan_tasks.id`), que o servidor já aceitava e resolvia (teste "o Gantt de legalização não entra na sucessão" de `tests/pending-commands.test.ts`): a linha do Gantt de legalização segue a si mesma, sem a sucessão mensal. O que mudou no servidor foi só a resposta: `resolvePendingSources` devolve `sourceLegalization: true` quando a tarefa achada é de um plano `kind: 'legalizacao'`. É campo só da resposta, como `sourceStart`; não vai ao banco.
- Consequência aceita: no filtro de origem do quadro, esses cards entram em "Médio prazo"; e, se a linha for excluída do Gantt (`sourceMissing`), o card volta a dizer "Médio prazo", porque sem a tarefa não há como saber de que plano ela era.

### Arquivos

`src/modules/medio-prazo/schedule-sheet.tsx` (saiu o `!variant` de `canPend`), `src/application/use-cases/pending-commands.ts` (`sourceLegalization` no resolvedor), `src/domain/pending-board.ts`, `src/modules/pendencias/pending-view.ts` (`originLabel`), `src/modules/pendencias/card-dialog.tsx`, tour e manual do longo e do médio prazo.

### Validação (19/11/2026)

Sequência do `ci.yml` rodada local, toda verde: `typecheck`, `lint` (sem erros; só os avisos que já existiam), `format:check`, `npm test` (1.554 testes, incluindo os novos casos de `tests/pending-commands.test.ts` e `tests/pending-view.test.ts` para `sourceLegalization` e o rótulo "Gantt de legalização · …"), `validate:migrations`, `build` e `test:e2e` (10 testes). Sem commit nem publicação.

### Não verificado

- Uso real logado: criar o card a partir de uma linha do Gantt de legalização numa obra de verdade e ver a entrega mudar ao reprogramar a linha. Nenhuma tela foi aberta no navegador nesta entrega.

### Próximas etapas (não implementado)

- Oferecer as linhas do Gantt de legalização no campo "Ligar a" do formulário "+ Nova pendência" do quadro (hoje só tarefas do plano do mês e serviços da Linha de Balanço).
- Filtro de origem próprio para "Gantt de legalização" no quadro.

## Criar pela Claudia (24/11/2026)

A Claudia cadastra cards pelo chat, de qualquer tela da obra: consulta o quadro, não duplica e devolve uma proposta que a pessoa aplica. Os comandos são `create_card` comuns, enviados a `POST /api/pendencias/commands`; nada mudou nas regras nem no banco. A tela do quadro relê quando uma proposta é aplicada (evento `obra360:restricoes-mudaram` em `src/modules/pendencias/api.ts`). Detalhes, decisões e validação em `docs/agente-ia.md`, seção "Restrições pelo chat (24/11/2026)".

## Etiqueta obrigatória e filtro por etiqueta (01/12/2026)

Pedido do usuário: "no quadro de restrições vamos adicionar a obrigatoriedade de colocar uma tag. crie a tag mat, mo, sst e método. permita filtrar por tags".

### Comportamento entregue

1. **Quatro etiquetas**, uma por card: **MAT** (material), **MO** (mão de obra), **SST** (segurança do trabalho) e **Método**. Cada uma tem cor própria no chip (azul, roxo, laranja e verde-azulado), longe das cores do prazo, e o nome por extenso na dica.
2. **Obrigatória ao criar.** O formulário "Nova pendência" ganhou o campo "Etiqueta" logo abaixo do título, sem valor padrão: "Criar pendência" sem etiqueta mostra "Escolha a etiqueta: MAT, MO, SST ou Método." O mesmo formulário serve ao "+ Nova pendência" do quadro, ao "Criar pendência" do médio prazo e do Gantt de legalização e ao "Criar pendência do serviço" da Linha de Balanço, então a regra vale nas quatro entradas. O servidor também recusa `create_card` sem etiqueta válida (regra em `planPendingCommand`), inclusive o que vem da Claudia.
3. **No card.** O chip da etiqueta é o primeiro do card no quadro e aparece também na lista "Restrições do serviço" do painel do bloco da Linha de Balanço. No card aberto, a linha "Etiqueta" troca com um toque e grava na hora, com linha no histórico ("mudou a etiqueta de MAT para Método"). Não há como tirar a etiqueta.
4. **Cards antigos.** Os criados antes desta entrega ficam **"Sem etiqueta"** (chip em itálico, cinza). No card aberto aparece "Card criado antes da etiqueta: escolha uma."; a primeira escolha grava ("colocou a etiqueta MO"). Editar outro campo de um card antigo não exige a etiqueta.
5. **Filtro "Etiqueta"** no topo do quadro, ao lado de Responsável e Origem: botões MAT, MO, SST e Método que ligam e desligam, **vários ao mesmo tempo** (nenhum ligado = todas). O número em cada botão é quantos cards daquela etiqueta passam pelos outros filtros. **"Sem etiqueta"** aparece enquanto houver card antigo sem etiqueta (ou se estiver ligado, para dar para desligar). "Limpar filtros" também limpa as etiquetas, e os contadores do topo seguem o filtro.
6. **Ajuda e tour** do quadro explicam a etiqueta e o filtro.
7. **Claudia.** `propor_restricoes` exige `etiqueta` (`mat`, `mo`, `sst`, `metodo`) em cada item; item sem etiqueta, ou com uma inválida, fica de fora da proposta com o pedido de perguntar à pessoa (ela só escolhe sozinha quando o relato deixa evidente). A leitura aceita o rótulo e o nome por extenso ("MAT", "mão de obra"). A linha da proposta começa pela etiqueta ("[MAT] Comprar esquadrias…"). `listar_restricoes` ganhou a coluna "etiqueta", o filtro opcional `etiqueta` (as quatro e `sem`) e, no cabeçalho, a contagem dos cards em aberto por etiqueta. Prompt da Claudia da obra e da geral (`src/infrastructure/agent/chat.ts`) e manual (`vagoes.ts`, seção nova `restricoes-etiqueta-filtro`, mais `agente.ts`, `geral.ts`, `medio-prazo.ts`, `longo-prazo.ts`) atualizados. Escolha da implementação: equipamento a comprar ou locar conta como MAT.
8. **Dashboards** (premissa de 01/12/2026: todo dado entra no Dashboard geral). O bloco do Quadro de Restrições ganhou `byTag`: em aberto e vencidos por etiqueta, no mesmo retrato (`asOf`) e com a mesma regra de vencido do bloco; as quatro etiquetas saem sempre, mesmo com zero, e "Sem etiqueta" só quando há card aberto sem ela. **Aba 0:** coluna "Em aberto por etiqueta" em barras na tela; no PDF, uma linha de texto acima dos responsáveis. **Dashboard geral:** linha "Por etiqueta: MAT 5 (2 venc.) · …" em cada obra e em "Todas", a tabela "Cards em aberto por etiqueta, somando as obras" (só na tela) e a quebra na dica da coluna "Cards vencidos" do comparativo. No **PDF do geral**, com mais de 5 obras com Quadro de Restrições, as restrições passam a ter folha própria (obras em duas colunas) e a Linha de Balanço fica sozinha na dela. **Panorama da Claudia** (`portfolio-text.ts`): totais por etiqueta e, no detalhe de até 3 obras, a quebra por obra. **Relatório semanal por e-mail** (`weekly-report.ts`): a célula "Restrições" lista as etiquetas com card aberto e o ponto de atenção das vencidas diz as etiquetas. Bloco sem `byTag` (resposta antiga) sai igual a antes.

### Decisões

- **Uma etiqueta por card**, lida de "colocar uma tag". Se o usuário quiser várias por card, a coluna vira lista (nova migração) e o filtro já aceita várias.
- **A obrigação fica na aplicação, não no banco.** A coluna `pending_cards.tag` aceita nulo porque não há como deduzir a etiqueta dos cards antigos; o `check` só barra valor fora da lista. Inventar uma etiqueta padrão para os antigos daria um número errado nos dashboards.
- **Chave gravada** `mat`, `mo`, `sst`, `metodo`; o texto da tela (`MAT`, `MO`, `SST`, `Método`) sai de `PENDING_TAG_LABELS` em `src/domain/pending-board.ts`. Valor desconhecido lido do banco vira "sem etiqueta", nunca erro.
- **Filtro na tela**, como os outros dois do quadro: o GET continua trazendo todos os cards da obra.
- **Sem a migração 0064 no banco** a leitura segue normal (é `select *`), mas qualquer gravação de card (criar, editar, mover) passa a responder "Aplique a migração 0064_pending_card_tag.sql…", porque o código grava todas as colunas. Por isso a 0064 vai ao banco **antes** da publicação; o código anterior convive com ela (não conhece a coluna e grava nulo).

### Arquivos

Claudia: `src/application/use-cases/agent-restriction-tools.ts`, `src/infrastructure/agent/chat.ts` e o manual. Dashboards: `src/modules/dashboard/extras/` (`types.ts`, `blocks.ts`, `panels.tsx`), `src/modules/dashboard/portfolio/` (`types.ts`, `extras.ts`, `extras-charts.tsx`, `portfolio-overview.tsx`, `portfolio-print.tsx`, `portfolio-charts.tsx`, `portfolio-styles.ts`, `portfolio-text.ts`), `src/domain/weekly-report.ts`, a descrição de `panorama_obras` em `agent-global-tools.ts` e as páginas `dashboard.ts`, `dashboard-geral.ts` e `resumo-semanal.ts` do manual. Quadro: contrato `src/domain/pending-board.ts` (`PENDING_TAGS`, rótulos, `PendingCard.tag`, `tag` em `create_card` e `update_card`); regras `src/application/use-cases/pending-commands.ts`; banco `supabase/migrations/0064_pending_card_tag.sql`, `src/infrastructure/repositories/supabase/pending-repository.ts` e a sondagem em `migrations.ts`; tela `src/modules/pendencias/` (`parts.tsx`: `TagChip`, `TagPicker`, `TAG_TONE`; `pending-view.ts`: filtro `tags`, `toggleTag`, `tagOptions`; `pending-board.tsx`, `pending-card.tsx`, `card-dialog.tsx`, `create-pending-dialog.tsx`), `src/modules/longo-prazo/lob/service-restrictions.tsx` e o tour `src/modules/tour/pages/restricoes.ts`.

### Validação (01/12/2026)

- Sequência do `ci.yml` no worktree limpo, refeita sobre o `origin/main` `de9668d` (V1.9.1); a V1.8.3 mexeu no prompt e nas ferramentas da Claudia (três conflitos resolvidos mantendo o texto novo e acrescentando a etiqueta): `typecheck` sem erro; `lint` sem erro (33 avisos, todos em arquivos não tocados); `format:check` ok; `npm test` com **2.085 testes, todos passando** (novos em `tests/pending-commands.test.ts`, `tests/pending-view.test.ts`, `tests/agent-restriction-tools.test.ts`, `tests/dashboard-extras-*.test.ts`, `tests/dashboard-portfolio-extras.test.ts` e `tests/weekly-report.test.ts`); `validate:migrations` ok; `build` ok; e2e com 12 de 12.
- 0064 conferida também à parte no PostgreSQL isolado (PGlite): roda duas vezes sem erro, aceita `mat` e nulo e recusa `MAT`.
- **Navegador** (`next dev` com Supabase falso e as rotas `/api/pendencias*` respondidas pelo `planPendingCommand` real, desktop e celular): o filtro mostra MAT 2, MO 1, SST 2, Método 1 e Sem etiqueta 1; MAT sozinho deixa 2 cards, MAT + SST deixa 4, Sem etiqueta deixa só o card antigo; "Criar pendência" sem etiqueta mostra o aviso e, com MAT, cria o card com `mat`; no card antigo, tocar em Método grava e registra "colocou a etiqueta Método", e o "Sem etiqueta" some do filtro; sem rolagem lateral no celular e sem erro no console. Depois da primeira rodada, o botão escolhido (seletor e filtro) passou de cor clara para cor cheia, porque o ligado quase não se distinguia do desligado.

### Não verificado

- Nada foi testado logado em produção. A 0064 foi **aplicada no `takt-hub` em 01/12/2026** (transação pelo pooler; antes, nenhuma coluna `tag`; depois, coluna nula, `pending_cards_tag_check` com as quatro chaves e `pending_cards_work_tag_idx`; a leitura REST com a chave de serviço devolve `tag`). Os **56 cards** que já existiam ficaram "Sem etiqueta".
- Os quadros dos dashboards (aba 0, geral e PDFs) e o e-mail semanal com a etiqueta não foram abertos na tela do sistema: o agente que os fez mediu o PDF em renderização estática no Chromium e os testes cobrem as contas e o texto.
- A Claudia não foi chamada de verdade (o smoke `scripts/agent-smoke.ts --apenas restricao` gasta API e não foi rodado).

### Pendências

- **Publicado em 01/12/2026** como **V1.10.1**, commit `9b7534c30779` (`ssh atr-publicar obra360 publicar`, OK; antes estava `067ead944b72`, V1.8.3, então a V1.9.1 do médio prazo subiu junto). CI e Imagem verdes; o site de produção já entrega o arquivo do build com o filtro de etiqueta. A 0064 foi aplicada antes. Falta o uso real logado: criar uma restrição, trocar a etiqueta e filtrar.
- Classificar os 56 cards antigos "Sem etiqueta" (o filtro ajuda a achá-los).
- Confirmar com o usuário: uma etiqueta por card (e não várias) e equipamento dentro de MAT.

## Etiqueta EQP e pacote de compra no card (09/12/2026)

> **15/12/2026: o pacote de compra saiu do card** (regra 14 do [Cronograma de suprimentos](cronograma-suprimentos.md#quadro-de-restrições-14-o-quadro-volta-a-ser-só-da-obra)).
> O Quadro de Restrições voltou a ser só da obra. Saíram estas partes:
>
> - o campo "Pacote de compra" do formulário, do card aberto e do card;
> - a obrigatoriedade no card MAT ou EQP ligado a serviço;
> - o filtro "Pacote" (`?pacote=` de links antigos é ignorado);
> - a lead time sugerida pelo pacote;
> - os pacotes da resposta de `GET /api/pendencias`;
> - o campo `pacote` das ferramentas de restrição da Claudia.
>
> `create_card` e `update_card` não aceitam mais `packageId`, e um valor que ainda chegue é ignorado. Trocar a
> etiqueta no card aberto voltou a gravar na hora. A coluna `pending_cards.package_id` fica no banco sem uso: o
> código não lê nem grava. Os 2 cards do Bioma que têm pacote continuam como estão, com o valor guardado e nada na
> tela. A mensagem de banco sem migração passou a ser "Aplique as migrações 0064_pending_card_tag.sql e
> 0071_purchase_packages.sql no Supabase para gravar a etiqueta das restrições (a EQP vem da 0071).".
> **A etiqueta EQP continua.** A antecedência das contratações de material e equipamento de todas as obras fica
> no cronograma de suprimentos (aba Suprimentos do Dashboard geral). O texto abaixo é o registro de 09/12: vale para
> a etiqueta EQP, e não vale mais para o pacote.

Regra 12 do modelo "Central de compras · fase 1", aprovado em 09/12/2026 ([Central de compras](central-compras.md)).
Resolve a dúvida deixada em 01/12 ("equipamento dentro de MAT"): **equipamento comprado ou locado passa a ter
etiqueta própria, EQP** (decisão 1 do modelo). **Contrato, regras, banco, rotas, formulário, card aberto, chip e
filtro do quadro implementados nesta versão (V1.24.1), conferidos por tipos, lint e testes, sem uso real logado;
a migração `0071_purchase_packages.sql` vai ao `takt-hub` antes da publicação (situação em
[Central de compras](central-compras.md#situação-09122026)).**

### Comportamento

1. **Cinco etiquetas:** MAT, **EQP**, MO, SST e Método (`PENDING_TAGS`, nessa ordem). EQP tem cor própria no chip
   (fúcsia, `TAG_TONE`/`TAG_SOLID` em `parts.tsx`), longe das de MAT e MO, e o nome por extenso "Equipamento". A
   mensagem da etiqueta obrigatória passou a "Escolha a etiqueta: MAT, EQP, MO, SST ou Método." Os quadros por
   etiqueta dos dashboards, do PDF, do panorama da Claudia e do relatório semanal saem com as cinco (EQP zerada
   onde não há card).
2. **Campo "Pacote de compra"** (`PendingCard.packageId` → `purchase_packages.id`). **Obrigatório** quando a
   etiqueta é MAT ou EQP, a origem é um **serviço da Linha de Balanço** e existe pacote **ativo** dessa etiqueta
   cadastrado; **opcional** nos demais (avulso, médio prazo, Gantt de legalização, MO/SST/Método). Sem pacote
   cadastrado, ou sem a 0071, o quadro segue como antes. O pacote precisa existir e ter a etiqueta do card; pacote
   inativo pode ser escolhido quando existe (o card antigo pode estar nele). Mensagens: "Escolha o pacote de
   compra: restrição de material ou equipamento ligada a um serviço da Linha de Balanço precisa de um.", "Pacote
   de compra não encontrado. Recarregue a página.", "O pacote X é EQP: a etiqueta do card precisa ser a mesma.".
3. **No formulário "Nova pendência" (`create-pending-dialog.tsx`):** o campo "Pacote de compra" aparece abaixo
   da etiqueta quando ela é MAT ou EQP e há pacote ativo da etiqueta; a lista traz os ativos da etiqueta, com os
   ligados ao serviço escolhido primeiro e marcados " · sugerido pelo serviço"; quando o serviço tem um só pacote
   da etiqueta, ele já vem escolhido. Obrigatório (asterisco e a mesma mensagem do servidor) exatamente quando a
   regra do comando exige. Ao escolher o pacote, o **lead time é sugerido** (o da ligação serviço × pacote, senão
   o padrão do pacote) só se o campo está vazio ou veio de sugestão anterior, com a dica "Sugerido pelo pacote X;
   pode ajustar". O pacote escolhido pela pessoa fica enquanto casa com a etiqueta; o automático dá lugar à
   sugestão nova ao trocar o serviço ou a etiqueta. "Criar card" na aba Compras do Dashboard geral usa um diálogo
   próprio (`src/modules/dashboard/compras/purchase-card-dialog.tsx`) com título editável, etiqueta, pacote,
   origem Longo prazo, lead time, entrega e começar até travados e só o responsável a escolher; grava pelo mesmo
   `create_card`.
4. **No card aberto:** trocar, ligar ou tirar o pacote grava na hora com linha na conversa ("ligou ao pacote de
   compra X", "trocou o pacote de compra de A para B", "tirou o pacote de compra A"). `update_card` com
   `packageId: null` tira, menos no card em que ele é obrigatório. **Mudar a etiqueta** de um card com pacote de
   outra etiqueta é recusado ("Este card tem o pacote X (MAT): troque ou tire o pacote junto com a etiqueta.");
   etiqueta e pacote no mesmo comando passam, com duas linhas na conversa. Card MO ligado a serviço que vira MAT,
   com pacote MAT cadastrado, precisa escolher o pacote.
5. **Cards antigos (sem pacote):** continuam valendo. No card MAT ou EQP ligado a serviço da Linha de Balanço, o
   card aberto mostra "Pacote de compra: escolha um", com a sugestão do pacote ligado ao serviço (conforme o
   modelo); a primeira escolha grava ("ligou ao pacote de compra X"). Na aba Compras, o card antigo casa com a
   compra pelo serviço e pela etiqueta enquanto é o único (ver [Cruzamento com o
   quadro](central-compras.md#cruzamento-com-o-quadro-regra-7)).
6. **Chip do pacote no card e filtro "Pacote"** no topo do quadro, ao lado de Responsável, Origem e Etiqueta
   (opções: os pacotes presentes nos cards da obra e "Sem pacote"; "pacote excluído" para o que saiu do cadastro).
   O card antigo MAT/EQP de origem Longo prazo sem pacote mostra a linha âmbar "Pacote de compra: escolha um no
   card." e, aberto, o botão que aplica o pacote sugerido pelo serviço. No card aberto a troca de etiqueta para
   MAT/EQP com pacote cadastrado pede o pacote no mesmo envio; sair de MAT/EQP com pacote confirma e tira o pacote.
   **Todos os filtros do quadro passaram a ficar no endereço** (`responsavel`, `origem`, `etiqueta` separadas por
   vírgula, `pacote`, além do `card` que já existia): o link copiado abre o quadro filtrado. Nada muda na conversa,
   nas menções nem nas checklists.
7. **Painel do bloco da Linha de Balanço (1.1):** seção "Pacotes de compra" com cada pacote ligado ao serviço, o
   lead time, o "começar até" e o card (coluna ou "sem card" com "Criar card"), mais "+ Ligar outro pacote"; a
   lista "Restrições do serviço" continua igual e o card criado pela compra aparece nela como os outros (conforme
   o modelo aprovado). A data usa o início do primeiro bloco do serviço, não o do bloco clicado.

### Contrato

- `GET /api/pendencias?workId=` e a resposta de cada comando trazem **`packages`** (os pacotes **ativos** e os
  que algum card da obra usa: `id`, `name`, `tag`, `leadTimeDays`, `active`) e **`servicePackages`** (as ligações
  serviço × pacote desta obra: `serviceId`, `packageId`, `leadTimeDays?`), para o formulário sugerir pacote e lead
  time. Os dois ficam **ausentes** sem a migração 0071 ou se a leitura falhar (`loadBoardPackages`, em
  `purchases-repository.ts`, nunca derruba o quadro; a falha vai para o log).
- `create_card` aceita `packageId?: string`; `update_card` aceita `packageId?: string | null`. A validação
  (`validPackage`, em `pending-commands.ts`) recebe os pacotes pelo contexto (`PendingContext.packages`), que a rota
  monta por `loadBoardPackages`; contexto sem pacotes = banco sem a 0071, e o quadro segue como antes.
- Banco: `pending_cards.package_id` (→ `purchase_packages`, `on delete set null`) e `pending_cards_tag_check`
  refeito com `eqp`. O repositório grava `package_id` em toda gravação de card, então **sem a 0071 qualquer
  gravação responde** "Aplique as migrações 0064_pending_card_tag.sql e 0071_purchase_packages.sql no Supabase
  para gravar a etiqueta e o pacote de compra das restrições." (a leitura segue). Por isso a 0071 vai ao banco
  **antes** da publicação, como a 0064.

### Validação (09/12/2026)

Testes novos em `tests/pending-commands.test.ts` (seção "Pacote de compra no card"): obrigatório só no MAT/EQP
ligado à Linha de Balanço com pacote ativo cadastrado; sem cadastro o quadro segue como antes; pacote precisa
existir e ter a etiqueta do card; `update_card` liga, troca e tira com as linhas da conversa; mudar a etiqueta com
pacote de outra etiqueta. `tests/pending-view.test.ts` e os testes dos dashboards e do relatório semanal
ajustados à quinta etiqueta. Nada rodou contra o banco real e nenhuma tela foi aberta nesta etapa.

### Pendências

- Aplicar a 0071 no `takt-hub` antes de publicar; publicar como V1.24.1; QA logado (criar card com pacote pela aba
  Compras e pelo quadro, trocar o pacote de um card antigo, filtrar por pacote).
- Classificar os cards antigos: escolher o pacote nos MAT ligados a serviço e, onde couber, trocar MAT por EQP.
- O lead time do card continua independente da ligação serviço × pacote: editar um não muda o outro.

## Quadro na altura da tela e o vazio embaixo (10/12/2026)

Pedido da Giovanna Santi (Suprimentos), e-mail "Sugestão de melhoria para quadro de restrições": colunas mais altas, "o quadro ocupar toda a altura disponível da tela, com as colunas indo até a base", parecido com o Pipefy, e rolagem dentro de cada coluna. **Publicado em 10/12/2026 como V1.28.1, commit `6a9dc78d120c`**, sem migração; resposta enviada à Giovanna no mesmo dia, no fio do e-mail dela. Falta ela conferir logada.

1. **Altura.** Até aqui o quadro terminava no pé da janela com a página no topo. Num notebook, o cabeçalho, os filtros e os contadores tomavam quase metade da altura, e cabiam dois cards por coluna. Agora o quadro (`useFitHeight` em `pending-board.tsx`) tem a altura da área que rola menos a barra fixa de cima (o `header` sticky do layout), um respiro de 8 px e o respiro de baixo do conteúdo. A página rola só o cabeçalho (222 px no teste) e, rolada até o quadro, ele ocupa a tela inteira, com as colunas até a base. O mínimo segue 24 rem. Abaixo de 640 px nada muda.
2. **O vazio embaixo do quadro (causa do print do Tauá).** Cada card tem textos para leitor de tela (`sr-only`, posição absoluta). Sem ancestral posicionado dentro da coluna, eles se prendiam à área que rola a página (`relative` desde 23/11/2026, ver o caso do checklist). Os dos cards escondidos no fim de uma coluna longa ficavam fora do recorte da coluna e esticavam a página: com 24 cards, a página rolava 1.399 px a mais, até uma área em branco. A lista de cards de cada coluna e a caixa do quadro passaram a ser `relative`, e esses textos ficam recortados por elas. Depois disso, a página rola só os 222 px do cabeçalho.
3. **Validação.** Chromium em 1440×760 (notebook) e 1920×1080, com 24 cards: no topo, o quadro começa logo abaixo dos contadores; rolado até o fim, vai de 73 px (abaixo da barra de 57 px) até 728 px (de 760), e as colunas rolam por dentro. Não verificado: tela real logada.
