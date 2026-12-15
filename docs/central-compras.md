# Central de compras (fase 1): aba "Compras" do Dashboard geral

> **Substituída em 15/12/2026 pelo [Cronograma de suprimentos](cronograma-suprimentos.md)** (modelo aprovado em
> 15/12/2026, decisões D1 a D9 como recomendadas, migração 0078). A aba Compras virou **Suprimentos**
> (`/dashboard/suprimentos`; `/dashboard/compras` redireciona). A compra deixa de vir de "serviço ligado a pacote" e
> passa a sair do macrofluxo padrão: cada atividade leva os seus insumos, e cada insumo tem o seu lead time. O código
> desta central foi retirado:
>
> - as rotas `/api/compras/*`;
> - `src/domain/purchases.ts` e os repositórios;
> - a aba Compras e a tela "Ligar serviços";
> - o cadastro "Pacotes de compra" de Configurações;
> - a seção "Pacotes de compra" do painel do bloco;
> - a folha do PDF, a seção do resumo semanal e a ferramenta da Claudia, todas refeitas sobre a conta nova.
>
> O Quadro de Restrições voltou a ser só da obra: saiu o campo "Pacote de compra" do card e a obrigatoriedade dele,
> e a etiqueta EQP ficou. **As tabelas e colunas da 0071 ficam no banco, sem uso.** São elas: `purchase_packages`,
> com os 8 pacotes de 10/12; `lob_service_packages`, com as 6 ligações do Bioma; `lob_services.no_purchase`; e
> `pending_cards.package_id`, com os 2 cards do Bioma que têm pacote. O código não lê nem grava nenhuma delas, e nada
> foi apagado. O `eqp` no check da etiqueta do card, também da 0071, continua em uso. Os 8 pacotes viraram insumos
> com as mesmas antecedências, e as 6 ligações viraram insumos por atividade, no catálogo inicial da 0078. O texto
> abaixo é o registro histórico da fase 1 e não descreve mais o sistema.

Em uma frase: **a compra prevista nasce da Linha de Balanço** (serviço ligado a um pacote de compra), a data
"começar até" sai da mesma conta do Quadro de Restrições, e a aba mostra todas as obras numa lista só, dizendo se
já existe card e em que coluna ele está.

Este documento serve à continuidade entre os modelos de IA que trabalham no repositório: origem e decisões, o que
a fase 1 entrega, as regras do modelo aprovado como comportamento, banco, acessos, rotas, cálculo, validações e
pendências. O que está marcado como **próxima etapa** não está pronto; o que está marcado **(implementada)** ou
**[tela]** entrou nesta versão e foi conferido por tipos, lint e testes, ainda sem uso real logado.

## Situação (09/12/2026)

| Item                                                                                                             | Situação em 09/12/2026                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modelo "Central de compras · fase 1" (4 telas, 17 regras, 7 decisões)                                            | Publicado em 08/12/2026 e **aprovado pelo usuário em 09/12/2026**, com todas as recomendações                                                                                                                                                      |
| Base (contrato de domínio, migração, repositório, rotas `/api/compras/*`, módulo `compras`, aba na barra, card com pacote e etiqueta EQP) | **Publicada** na V1.24.1 (commit `40f878875557`, 09/12/2026)                                                                                                                                                                                       |
| Telas (aba Compras, Ligar serviços, Pacotes de compra em Configurações, quadro e painel do bloco, PDF, resumo semanal, Claudia) | **Implementadas** na mesma branch, em paralelo por cinco agentes a partir do mesmo modelo, e conferidas por tipos, lint e testes; descritas abaixo como ficaram                                                                                      |
| Migração `0071_purchase_packages.sql`                                                                            | **Aplicada no `takt-hub` em 09/12/2026 (15h08 de Brasília), antes da publicação**, pelo pooler numa transação, com o estado lido antes e depois (seção [Banco](#banco-migração-0071-criada-não-aplicada))                                             |
| Versão                                                                                                           | **V1.24.1 publicada em produção em 09/12/2026 (15h17 de Brasília) no commit `40f878875557`** (CI e Imagem verdes), em cima da V1.23.2 (`a371712627e1`) que estava no ar; levou junto a V1.23.3 (`402425a25716`), que estava no `main` sem publicação                                                                                                                 |
| Uso real logado                                                                                                  | Não feito                                                                                                                                                                                                                                          |
| Dados                                                                                                            | Nenhum pacote cadastrado e nenhum serviço ligado: a lista de pacotes vem do Suprimentos ([O que falta](#o-que-falta))                                                                                                                              |

## Origem e decisão

- **08/12/2026.** Giovanna de Brida Santi (Suprimentos) mandou por e-mail a proposta "Dashboard central de
  compras - Obra 360" (PDF): uma central para o Suprimentos enxergar as compras de todas as obras, com lead time
  por pacote, alerta do que precisa ser comprado, lotes de cotação e valor.
- **Posição do usuário (Bruno).** A central fica **fora da divisão por obra**, no **Dashboard geral**, e **ligada
  ao Kanban de restrições de materiais** (o Quadro de Restrições, aba 1.4): a compra prevista não é um cadastro
  novo, é o que a Linha de Balanço já diz que vai começar, cruzado com os cards que já existem.
- **Modelo aprovado em 09/12/2026.** O modelo "Central de compras · fase 1" (Telas 1 a 4, 17 regras numeradas,
  "Fora da fase 1", "Dependências" e "Decisões a tomar" com as recomendações) foi aprovado sem mudanças; as sete
  recomendações foram aceitas ([As 7 decisões](#as-7-decisões)).
- **Resposta à Giovanna em 09/12/2026.** A fase 1 (Visão) foi aprovada e começou. As três decisões que a
  afetam: lead time em **dias úteis**; pacote **obrigatório só no card MAT ou EQP ligado a um serviço da Linha de
  Balanço**; início do serviço = **primeiro bloco**. O que se pede a ela: a **lista de pacotes com etiqueta e lead
  time padrão**; a **ligação serviço × pacote por obra**, depois da publicação, com a sugestão automática; e **quem
  da equipe precisa de acesso**. O **lote** (fase 3: Suprimentos cria e fecha o lote, engenheiros das obras
  marcados no card com prazo para contestar) e o **R$** (custo do serviço como ordem de grandeza; separar só o
  material exige olhar o insumo no orçamento do Sienge) ficam para as fases seguintes.
- **A "correção" das vencidas que ela pediu não é erro.** A aba Obras do Dashboard geral conta os cards com a
  **entrega vencida**; o Quadro de Restrições chama de **Atrasada** também o card cujo **"começar até" já passou**
  ("começo atrasado"). São dois números diferentes do mesmo quadro. A dica de "Cards vencidos" da aba Obras passa
  a explicar os dois (regra 14).
- **Aviso da publicação à Giovanna em 09/12/2026 (tarde).** Enviado na mesma conversa de e-mail, com o OK do
  usuário, depois de a V1.24.1 entrar no ar: o que entrou (aba Compras, "Criar card", "Ligar serviços",
  Configurações › Pacotes de compra, etiqueta EQP e campo "Pacote de compra" no quadro), que cada pessoa precisa do
  módulo Compras e das obras liberadas, e os três passos dela: cadastrar os pacotes (ou mandar a lista), ligar os
  serviços obra a obra confirmando as sugestões, e mandar os nomes de quem precisa de acesso. Avisado também que os
  cards de material antigos vão pedir o pacote ao abrir, e que a dica de "Cards vencidos" passou a explicar o
  "começo atrasado". Aguarda a resposta dela.

## O que a fase 1 entrega, tela a tela

Cada item diz o que já existe no código ("base pronta") e o que está sendo feito pelo modelo aprovado.

### Tela 1 · Compras previstas (Dashboard geral › Compras, `/dashboard/compras`)

- **Base pronta:** a aba "Compras" entrou na barra do Dashboard geral entre "Estoque" e "Acessos"
  (`src/modules/dashboard/dashboard-tabs.tsx`), para quem tem o módulo `compras`; a rota `GET /api/compras/geral`
  devolve, numa leitura só, as compras previstas de todas as obras ativas liberadas à pessoa
  ([Rotas e contratos](#rotas-e-contratos)); a conta das linhas, dos status, dos cartões e do bloco "Por pacote"
  está em `src/domain/purchases.ts`.
- **Tela (implementada, `src/modules/dashboard/compras/purchases-portfolio.tsx` + `purchases-view.ts`):** cabeçalho
  e abas no formato da aba Estoque; alternador "Compras previstas | Ligar serviços" e, para quem edita, o link
  para Configurações › Pacotes de compra; quatro cartões no topo (Compras previstas · 12 meses, Atrasadas,
  Urgentes, Sem card lançado) que filtram a lista ao clicar e limpam ao clicar de novo (o primeiro recorta à
  janela de 12 meses); filtros de obra (chips, vários), pacote (só os que têm compra), etiqueta (MAT, EQP), status
  (Concluída e Serviço iniciado só com a caixa marcada; "Sem card"), responsável e busca sem acento em serviço,
  pacote, sigla e nome da obra; "Mostrar concluídas e serviços já iniciados" e "Limpar filtros". Os filtros e a
  tela ficam no endereço (`visao`, `ligar`, `obra`, `pacote`, `etiqueta`, `status`, `responsavel`, `busca`,
  `concluidas`, `cartao`), gravados com `history.replaceState` como nas abas Obras e Acessos, e a página lê o
  inicial no servidor. Tabela por "começar até": Começar até | Status (chip com cor; "Urgente · N d" e "N dias"
  nos próximos 90) | Obra | Pacote (com MAT/EQP) | Serviço (com "início … · entrega do card …") | Lead time ("N
  d.u.", com `*` quando ajustado na ligação) | Card no quadro (coluna, "sem card", motivo da pausa, "pede o
  pacote" no card casado só pela etiqueta) | Responsável | ação "Abrir no quadro" ou "Criar card" (só com o módulo
  Quadro de Restrições naquela obra). Rodapé: "N de M compras previstas · X concluídas e Y serviços já iniciados
  fora da lista · BIO sem Linha de Balanço · lido da Linha de Balanço agora, dd/mm/aaaa hh:mm". Blocos "Por
  pacote" (só leitura) e "O que a aba não mostra" (com os números reais: serviços sem pacote por obra, obras sem
  Linha de Balanço). Estados: carregando, erro com "Tentar de novo", sem a migração (mensagem da rota), lista
  vazia (orienta a ligar serviços e a cadastrar pacotes), obra que falhou na leitura (aviso discreto, a lista
  segue sem ela). A aba relê sozinha ao `PENDING_CHANGED_EVENT` e depois de criar um card. Tour próprio
  (`src/modules/tour/pages/compras-geral.ts`), e a aba conta na aba Acessos como tela "Compras (Dashboard geral)".

### Tela 3 · Ligar serviços (Dashboard geral › Compras › Ligar serviços)

- **Base pronta:** `GET /api/compras/servicos?workId=` devolve os serviços da obra na ordem da Linha de Balanço,
  com o início do primeiro bloco, se já começou, os pacotes ligados (com lead time próprio ou o padrão), a marca
  "não precisa de compra" e as **sugestões** (pelo nome do serviço e por um serviço de mesmo nome já ligado em
  outra obra que a pessoa vê); `POST /api/compras/servicos?workId=` grava os pacotes de um serviço e registra no
  histórico da obra.
- **Tela (implementada, `src/modules/dashboard/compras/service-links-view.tsx`):** uma aba por obra com Linha de
  Balanço e o badge "N sem pacote" (atualizado na hora pela resposta do POST); tabela Serviço (LOB) | Início do 1º
  bloco (ou "sem bloco lançado") | Pacote de compra (chip MAT/EQP, select para trocar, X para desligar; sugestões
  com o selo "Sugerido pelo nome" / "Sugerido: igual na BLT" e o botão "Confirmar"; select "Escolher pacote…" /
  "+ Ligar outro pacote…" com os ativos) | Lead time (um campo por ligação, placeholder = padrão do pacote, vazio =
  padrão, inválido marcado) | Situação ("Ligado", "Ligado · 2 pacotes", "sem pacote", "Não precisa de compra" com
  "Desfazer", "sem bloco lançado", "serviço iniciado"). Cada ação grava na hora pelo POST com a lista inteira do
  serviço; o lead time grava ao sair do campo ou no Enter. Sem `canEdit`, só leitura, com a nota de quem pode
  ligar. A sugestão nunca vira ligação sozinha.

### Tela 2 · Pacotes de compra (Configurações › Pacotes de compra)

- **Base pronta:** `GET` e `POST /api/compras/pacotes`, cadastro único para todas as obras: nome, etiqueta (MAT ou
  EQP), lead time padrão em dias úteis, palavras para a sugestão e ativo. Nome repetido é recusado (sem diferença
  de maiúsculas). Pacote não se exclui: desativa, e as ligações que já tem continuam valendo.
- **Tela (implementada, `src/modules/configuracoes/purchase-packages.tsx`):** seção "Pacotes de compra" em
  Configurações, entre "Usuários e acessos" e "Banco de dados" para o administrador; quem tem o módulo Compras sem
  ser administrador vê só essa seção (a rota nega aos demais e a seção não aparece). Tabela Pacote | Etiqueta
  (chip MAT/EQP, cores do quadro) | Lead time padrão ("N dias úteis", por extenso) | Palavras para a sugestão |
  Ativo (interruptor que grava na hora) | Editar; inclusão e edição na própria tabela (nome, etiqueta, lead time,
  palavras, ativo), gravando pelo POST e mostrando a mensagem da API. Pacote não se exclui: desativa, e o aviso
  explica que as ligações continuam. **Diferença do modelo:** a coluna "Serviços ligados" não entrou, porque
  `GET /api/compras/pacotes` não devolve a contagem de ligações (próxima etapa). O texto de ajuda da página de
  Configurações ganhou o parágrafo "Pacotes de compra".

### Tela 4 · Card da compra no Quadro de Restrições (1.4)

- **Base pronta:** o card ganhou a etiqueta **EQP** (equipamento comprado ou locado, cor própria) e o campo
  **`packageId`** (pacote de compra); `create_card` e `update_card` aceitam o pacote, com as regras de
  obrigatoriedade e de etiqueta em `planPendingCommand` ([Cruzamento com o quadro](#cruzamento-com-o-quadro-regra-7));
  o `GET /api/pendencias` devolve `packages` e `servicePackages` para o formulário; trocar o pacote gera linha na
  conversa do card. Detalhes em [Lista de pendência](lista-pendencia.md#etiqueta-eqp-e-pacote-de-compra-no-card-09122026).
- **Tela (implementada, `src/modules/pendencias/`):** o formulário "Nova pendência" ganha o campo "Pacote de
  compra" quando a etiqueta é MAT ou EQP e há pacote ativo da etiqueta; obrigatório (asterisco e validação na
  tela, com a mesma mensagem do servidor) exatamente quando `packageRequired` (origem Longo prazo, MAT/EQP,
  pacote ativo cadastrado); pré-seleciona o único pacote ligado ao serviço com a etiqueta (" · sugerido pelo
  serviço", sugeridos primeiro); o pacote escolhido pela pessoa fica enquanto casa com a etiqueta, o automático dá
  lugar à sugestão nova ao trocar serviço ou etiqueta; o lead time é sugerido (ligação do serviço, senão padrão do
  pacote) só se o campo está vazio ou veio de sugestão anterior, com a dica "Sugerido pelo pacote X; pode
  ajustar". No card aberto: chip do pacote no cabeçalho, linha "Pacote de compra" com select (troca grava na hora;
  "Sem pacote" só quando a regra deixa); card antigo que precisa de pacote destaca "Pacote de compra: escolha um ·
  sugerido “X”" com botão que aplica a sugestão; trocar a etiqueta para MAT/EQP com pacote cadastrado abre a caixa
  para escolher o pacote e grava etiqueta e pacote num envio só; sair de MAT/EQP com pacote confirma e grava
  `packageId: null`. No quadro: chip do pacote ao lado da etiqueta ("pacote excluído" quando saiu do cadastro),
  linha âmbar "Pacote de compra: escolha um no card." no card antigo, filtro "Pacote" (pacotes presentes nos cards
  + "Sem pacote"), e **todos os filtros passaram a ficar no endereço** (`responsavel`, `origem`, `etiqueta`,
  `pacote`, mais o `card` que já existia). "Criar card" na aba Compras usa um diálogo próprio
  (`src/modules/dashboard/compras/purchase-card-dialog.tsx`): título editável, etiqueta, pacote, origem, lead time,
  entrega e começar até **travados** (se o lead time fosse editável, a data do card divergiria da linha da aba),
  aviso "Já passou: o card nasce atrasado", só o responsável a escolher e descrição opcional; grava pelo
  `create_card` e avisa o quadro aberto em outra aba. O tour do quadro cita EQP, o campo e o filtro.

### Painel do bloco da Linha de Balanço (1.1)

- **Base pronta:** a mesma rota `GET`/`POST /api/compras/servicos` serve ao painel; quem tem o módulo Longo prazo
  (fora o papel consulta) pode ligar e desligar sem ter o módulo Compras.
- **Tela (implementada, `src/modules/longo-prazo/lob/service-packages.tsx` + `service-packages-model.ts`):**
  seção "Pacotes de compra" no painel do bloco (e no diálogo do duplo clique), logo acima de "Restrições do
  serviço": cada pacote ligado com chip MAT/EQP, lead time editável por ligação, "começar até" (vermelho quando
  passou; "serviço iniciado" e "sem bloco lançado" quando for o caso), sugestões com "Confirmar", "Ligar outro
  pacote…", "Não precisa de compra" (só sem pacote) e "Desfazer". Lê ao abrir, ao voltar à aba do navegador e após
  gravar; 403 ou `available: false` escondem a seção. A data usa o **início do primeiro bloco do serviço**, não o
  do bloco clicado: a compra é do serviço inteiro. **Diferença do modelo:** a linha do pacote não mostra o card nem
  "Criar card" (o botão "Criar pendência do serviço" continua logo abaixo); fica como evolução.

### PDF do Dashboard geral, resumo semanal e Claudia (regra 14)

- **Base pronta:** `readPurchasesPortfolio` (`src/infrastructure/repositories/supabase/purchases-portfolio.ts`) é
  a leitura comum à rota, ao PDF, ao resumo semanal e à Claudia.
- **Implementado:** o PDF do Dashboard geral ganha a folha "Compras previstas" (quatro cartões, até 12 compras
  com "E mais N", bloco "Por pacote" com até 5 pacotes) para quem tem o módulo, só com a migração aplicada e
  alguma compra visível ([Dashboard](dashboard.md#aba-compras-no-dashboard-geral-09122026)); o relatório semanal
  de sábado ganha a seção "Compras previstas" (uma linha por obra: atrasadas, sem card, urgentes, previstas) e o
  ponto de atenção das atrasadas e sem card
  ([Resumo semanal](resumo-semanal.md#compras-previstas-no-resumo-09122026)); a Claudia geral ganha a ferramenta
  `listar_compras_previstas` (obra, pacote, status, dias), as restrições propostas pelo chat levam a etiqueta EQP
  e o pacote de compra (o único ligado ao serviço entra sozinho; vários ou nenhum pedem o `pacote`), e o manual
  ganha a tela "compras" com três seções ([Agente de IA](agente-ia.md#central-de-compras-na-claudia-09122026));
  na aba Obras, a dica de "Cards vencidos" passa a dizer também os de "começo atrasado". Tours da aba Compras, do
  Dashboard geral, do quadro e da Linha de Balanço atualizados.

## As 17 regras, como ficaram

Reescritas como comportamento. **[base]** = contrato, rotas e banco; **[tela]** = a parte de tela, implementada
nesta versão.

1. **Onde fica e quem vê.** Aba "Compras" no Dashboard geral (`/dashboard/compras`), entre Estoque e Acessos
   **[base: barra de abas]**. Módulo novo `compras`, liberado por pessoa em Configurações › Usuários › Módulos
   (coluna "Compras"); administrador e quem desenvolve sempre têm **[base]**. A aba lista só as obras **ativas**
   liberadas à pessoa **[base: `loadPurchaseWorks`]**. Para o Suprimentos enxergar o negócio inteiro, o
   administrador libera todas as obras e os módulos Quadro de Restrições e Compras.
2. **Pacotes de compra são um cadastro único**, fora da obra (`purchase_packages`): nome, etiqueta MAT ou EQP,
   lead time padrão em dias úteis, palavras para a sugestão, ativo **[base: rota e tabela]**; tela em
   Configurações › Pacotes de compra **[tela]**. Pacote inativo não some das ligações que já tem e não é
   oferecido em ligação nova **[base]**.
3. **Ligação serviço × pacote é por obra** (`lob_service_packages`): nenhum, um ou vários pacotes por serviço,
   cada um com lead time próprio (ausente = o padrão do pacote) **[base]**. Feita em "Ligar serviços" ou no painel
   do bloco **[tela]**. "Não precisa de compra" (`lob_services.no_purchase`) tira o serviço da conta dos "sem
   pacote" e só vale sem pacote ligado **[base]**. Liga quem tem o módulo Compras e quem edita a Linha de Balanço
   da obra (módulo Longo prazo, fora o papel consulta) **[base: `canEditLinks`]**.
4. **Sugestão automática, nunca ligação automática.** `suggestPackages` propõe o pacote cujas palavras cadastradas
   aparecem no nome do serviço (sem acento nem maiúsculas; palavra com menos de 3 letras não sugere) e o pacote a
   que um serviço de **mesmo nome** já está ligado em outra obra que a pessoa vê, este primeiro; só pacotes
   ativos e ainda não ligados **[base]**. A sugestão aparece marcada e só vira ligação quando alguém confirma
   **[tela]**.
5. **A compra prevista nasce da Linha de Balanço.** Uma compra = uma ligação serviço × pacote numa obra com
   blocos lançados; serviço sem bloco não vira compra. O início do serviço é o **menor início planejado** entre
   os blocos do serviço. A aba lê a Linha de Balanço na hora: mudou o cronograma, mudou a data; não há cópia nem
   "atualizar" **[base: `computePurchaseRows`]**.
6. **A conta é a do Quadro de Restrições.** Entrega = véspera útil do início do serviço; começar até = entrega
   menos o lead time, em dias úteis, no calendário da obra (`lob_calendars`: dias de trabalho e feriados da Linha
   de Balanço; sem calendário, segunda a sexta) **[base: `purchaseDates`]**. Exemplo em
   [Cálculo das datas e dos status](#cálculo-das-datas-e-dos-status).
7. **Cruzamento com o quadro.** O card da compra é o card com origem Longo prazo, no mesmo serviço, com o mesmo
   pacote; card antigo sem pacote casa pelo serviço e pela etiqueta quando é o **único**; Cancelado não conta;
   Concluído = compra concluída **[base: `matchPurchaseCard`]**. O card aberto sem pacote pede o pacote **[tela]**.
8. **Status da compra, um por linha** **[base: `purchaseStatus`]**: Concluída (card Concluído); Em andamento
   (card em Fazendo ou Pausado, o motivo da pausa vai junto); Atrasada ("começar até" já passou sem card ou com
   card em A fazer, ou entrega vencida com card em Fazendo ou Pausado); Urgente (começar até em até 30 dias
   corridos); Próximos 90 dias; Programada (o resto). Serviço com o primeiro bloco já iniciado (início real
   lançado) vira "Serviço iniciado" e sai da lista principal, como a concluída.
9. **Cartões do topo** **[base: `summarizePurchases`]**: Previstas (compras cujo serviço começa nos próximos 12
   meses, sem as concluídas e as de serviço iniciado), Atrasadas, Urgentes e Sem card (sem card ou só com card
   cancelado). O rodapé conta concluídas e iniciadas. Clicar num cartão filtra a lista; clicar de novo limpa
   **[tela]**.
10. **Lista** ordenada por "começar até" (depois obra, pacote e serviço) **[base: `byStartBy`]**; filtros, URL,
    colunas e "Mostrar concluídas e serviços já iniciados" **[tela]**.
11. **Criar card pela aba.** O título é `Comprar: <pacote> · <serviço>` (`purchaseCardTitle`) **[base]**; o
    formulário vem preenchido e grava pelo mesmo `create_card` do quadro (`POST /api/pendencias/commands`), então
    o card entra na aba 1.4 da obra, no painel do bloco e no histórico, e responsável e marcados recebem o e-mail
    de sempre **[tela]**. Criar card pela aba exige o módulo Quadro de Restrições (`canCreateCards` na resposta)
    **[base]**.
12. **O card do quadro ganha três coisas** **[base e tela]**: etiqueta
    **EQP** (`PENDING_TAGS` = mat, eqp, mo, sst, metodo; chip em fúcsia); campo **Pacote de compra**, obrigatório
    quando a etiqueta é MAT ou EQP, a origem é um serviço da Linha de Balanço **e existe pacote ativo dessa
    etiqueta cadastrado** (sem cadastro, ou sem a migração 0071, o quadro segue como antes), opcional nos demais;
    ao escolher o pacote, o lead time é sugerido pelo pacote e continua editável **[tela]**; chip do pacote no
    card e filtro Pacote no quadro **[tela]**.
13. **Por pacote** **[base: `purchasesByPackage`]**: pacotes com compra prevista em **mais de uma obra** nos
    próximos 12 meses, com as obras, o próximo "começar até", previstas, atrasadas e sem card, do mais urgente ao
    menos. Bloco só leitura abaixo da lista **[tela]**. É a base do Mapa e dos lotes das fases seguintes.
14. **Dashboards, PDF, e-mail e Claudia no mesmo trabalho** **[tela]**: folha "Compras
    previstas" no PDF do Dashboard geral para quem tem o módulo; compras atrasadas e sem card no relatório
    semanal; `listar_compras_previstas` na Claudia geral e manual; dica de "Cards vencidos" da aba Obras com os
    "começo atrasado". A leitura é a mesma da aba (`readPurchasesPortfolio`) **[base]**.
15. **Leitura e acessos** **[base]**: `GET /api/compras/geral` lê a Linha de Balanço, as ligações, os cards e as
    pessoas de todas as obras liberadas numa leitura só (4 obras por vez), como a aba Estoque. Página e rotas
    conferem o módulo. Sem a migração 0071 a aba responde `available: false` com a mensagem "Aplique a migração
    0071_purchase_packages.sql no Supabase para usar a central de compras." e o resto do sistema segue.
16. **Banco** **[base: migração 0071 criada, não aplicada]**: `purchase_packages` (global), `lob_service_packages`
    (obra, serviço, pacote, lead time), `lob_services.no_purchase`, `pending_cards.package_id` e `eqp` no check da
    etiqueta. Fora do snapshot do planejamento; grant explícito como nas outras tabelas. O modelo falava em duas
    migrações; saiu **uma** com as duas partes.
17. **Histórico** **[base]**: ligar, trocar e desligar pacote de um serviço gera linha no histórico da obra
    (`history_events`, `entity_type = 'lob'`, ação `set_service_packages`), com quem fez e os nomes antes e depois
    ("Ligou do serviço X o pacote de compra Y", "Trocou os pacotes de compra do serviço X: de A para B", "Desligou
    os pacotes de compra do serviço X (A)", "Marcou que o serviço X não precisa de compra (saiu: A)"). Trocar o
    pacote de um card gera linha na conversa do card, como a etiqueta ("ligou ao pacote de compra Y", "trocou o
    pacote de compra de A para B", "tirou o pacote de compra A").

## As 7 decisões

Todas as recomendações do modelo foram aceitas pelo usuário em 09/12/2026.

| #   | Decisão                                 | Escolha                                                                                                                                                                                                               |
| --- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | EQP como etiqueta própria?              | **Sim.** Cinco etiquetas (MAT, EQP, MO, SST, Método), EQP com cor própria; equipamento comprado ou locado deixa de contar como MAT. Os quadros por etiqueta dos dashboards e o filtro passam a ter as cinco             |
| 2   | Pacote obrigatório no card?             | **Só quando a origem é um serviço da Linha de Balanço** (e a etiqueta é MAT ou EQP). Card avulso ("comprar extintor") fica livre. Na implementação, a obrigação só vale quando há pacote ativo dessa etiqueta cadastrado |
| 3   | Lead time em dias úteis                 | **Dias úteis**, a mesma conta do quadro; o cadastro do pacote diz "dias úteis" ao lado do número (`lead_time_days`)                                                                                                   |
| 4   | Janela de "Urgente"                     | **30 dias corridos**, fixo (`PURCHASE_URGENT_DAYS`); "Próximos 90 dias" (`PURCHASE_SOON_DAYS`)                                                                                                                        |
| 5   | Quem faz a ligação serviço × pacote     | **Os dois.** Suprimentos liga com a sugestão automática (módulo Compras); engenheiro confere no painel do bloco (módulo Longo prazo, fora o papel consulta)                                                            |
| 6   | Início do serviço = primeiro bloco      | **Primeiro bloco.** Parcelamento por etapa (cerâmica em 20 pavimentos) fica para quando houver pedido                                                                                                                 |
| 7   | Perguntas da Giovanna (lote e R$)       | **Fases 2 e 3**, e assim respondido a ela em 09/12/2026: o Suprimentos cria e fecha o lote, engenheiros marcados no card com prazo para contestar; o R$ entra como custo do serviço no orçamento, como ordem de grandeza |

## Banco (migração 0071, criada e aplicada em 09/12/2026)

`supabase/migrations/0071_purchase_packages.sql`, **criada em 09/12/2026 e ainda não aplicada no `takt-hub`**
(o usuário atualiza esta linha quando aplicar). Só acrescenta (tabelas, colunas com padrão ou nulas, índices) e
alarga o check da etiqueta, então vale com a versão no ar (que nunca grava `eqp` nem `package_id`) e com a nova.
Pode ser rodada de novo (`if not exists`, `drop constraint if exists`). Fica **fora do snapshot** e do
`commit_planning`, como as tabelas da 0038 e da 0043.

**Quando aplicar: antes da publicação da V1.24.1.** O código novo grava todas as colunas do card
(`pending_cards.package_id`), então sem a 0071 **qualquer gravação de card** (criar, editar, mover) responde
"Aplique as migrações 0064_pending_card_tag.sql e 0071_purchase_packages.sql no Supabase para gravar a etiqueta e
o pacote de compra das restrições." O quadro continua lendo, a aba Compras e o cadastro de pacotes respondem
"indisponível", e o resto do sistema segue. A sondagem de Configurações → Banco de dados conhece a 0071
(`src/infrastructure/repositories/supabase/migrations.ts`, sonda a tabela `purchase_packages`, não crítica).

| Objeto                                 | O que é                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `purchase_packages`                    | Cadastro único, sem obra: `id`, `name` (não vazio; único sem diferença de maiúsculas, índice `purchase_packages_name_idx` em `lower(name)`), `tag` (`mat` ou `eqp`), `lead_time_days` (0 a 999, padrão 0, em **dias úteis**), `keywords` (palavras separadas por vírgula), `active` (padrão true), `order_index`, criado/alterado por e quando |
| `lob_service_packages`                 | Ligação por obra: `work_id` (→ `works`, cascata), `service_id` (→ `lob_services`, cascata), `package_id` (→ `purchase_packages`), `lead_time_days` (0 a 999, **nulo = o padrão do pacote**), `created_by`, `created_at`; única por (serviço, pacote); índices por obra e por pacote                                      |
| `lob_services.no_purchase`             | Booleano, padrão false: "não precisa de compra"                                                                                                                                                                                                                                                                          |
| `pending_cards.package_id`             | Pacote do card (→ `purchase_packages`, `on delete set null`), nulo nos cards sem pacote; índice `pending_cards_package_idx`                                                                                                                                                                                              |
| `pending_cards_tag_check`              | Refeito só mais largo: `tag is null or tag in ('mat', 'mo', 'sst', 'metodo', 'eqp')`. Nenhuma linha existente deixa de valer                                                                                                                                                                                             |
| RLS e grants                           | RLS ligada sem política nas duas tabelas novas (acesso só pelo servidor); `grant select, insert, update, delete` em `purchase_packages` e `lob_service_packages` para `service_role`, repetido em `lob_services` e `pending_cards` para a migração valer sozinha num banco refeito; `notify pgrst, 'reload schema'` no fim |

Exclusão de obra: a cascata a partir de `works` leva as ligações junto no `delete_work` da 0037. Excluir um
serviço da Linha de Balanço leva as ligações dele. **O pacote não se exclui**: desativa, e as ligações que já tem
continuam valendo (regra 2).

## Acessos

- **Módulo `compras`** em `RESTRICTED_SECTIONS` (`src/application/module-access.ts`), liberado por pessoa na grade
  de Configurações › Usuários › Módulos, coluna **"Compras"** (dica: "Central de compras no Dashboard geral:
  compras previstas pela Linha de Balanço, pacotes e ligações"), entre "Aviso de divergência de nota" e "Checklist
  de equipamentos", no grupo "Planejamento" da grade (a grade só tem "Planejamento" e "Apoio"). **Não é tela da
  obra**: a liberação é a mesma, mas abre a aba do Dashboard geral. Administrador e quem desenvolve sempre têm.
  Nasce sem ninguém marcado além dos administradores; nenhuma migração de liberação.
- **`/api/compras`** em `RESTRICTED_API_PREFIXES` e em `SECTION_APIS.compras`: só quem tem o módulo. A exceção é
  **`/api/compras/servicos`**, que também entra em `SECTION_APIS['longo-prazo']`: quem tem o longo prazo lê a
  ligação no painel do bloco e, se não é do papel consulta, grava.
- **Criar card pela aba** exige o módulo **Quadro de Restrições** (`restricoes`): a resposta do geral traz
  `canCreateCards` por obra, e a gravação vai pela rota do quadro, que confere o módulo.
- **A aba lista só as obras liberadas à pessoa** (`profile.workIds`) e ativas; o administrador tem todas (regra
  da 0058).
- **Aba Acessos do Dashboard geral:** o uso da aba Compras conta à parte, como a tela **"Compras (Dashboard geral)"** (caminho `/dashboard/compras`, grupo do Dashboard geral, fora da obra; `src/domain/access-usage.ts`), como já acontece com a aba Estoque.
- Sem perfil provisionado, 403 "Perfil não provisionado. Contate o gestor.", como nas outras rotas.

## Rotas e contratos

Todas em `src/app/api/compras/`, `runtime = 'nodejs'`, `Cache-Control: no-store`. Tipos em `src/domain/purchases.ts`.

| Rota                                   | Quem                                       | Resposta                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/compras/geral`               | módulo `compras`                           | `PurchasesPortfolioResponse`: `available: true`, `today`, `works[]` (`workId`, `code`, `name`, `lobAvailable`, `servicesTotal` = serviços com bloco lançado, `servicesUnlinked` = com bloco, sem pacote e sem "não precisa de compra", `canCreateCards`), `packages[]` (todos, ativos e inativos), `rows[]` (`PurchaseRow`, ordenadas por começar até), `people` (pessoas com a obra, por obra), `canEdit` (sempre true: quem chegou tem o módulo), `failedWorks[]` (obras cuja leitura falhou; a lista segue sem elas). Sem a 0071: `{ available: false, message }`. Outra falha: 502 |
| `GET /api/compras/pacotes`             | módulo `compras`                           | `{ available, packages, canEdit, message? }`; sem a 0071, `available: false` com `packages: []`                                                                                                                                                                                                                                                                                                                                                                 |
| `POST /api/compras/pacotes`            | módulo `compras`                           | Corpo `{ id?, name, tag, leadTimeDays, keywords?, active? }` (`normalizePackageInput`): sem `id` cria, com `id` altera. 400 com a mensagem da validação ("Informe o nome do pacote.", "Escolha a etiqueta do pacote: MAT ou EQP.", "O lead time vai de 0 a 999 dias úteis."…); 409 nome repetido ("Já existe o pacote "X"."); 404 id desconhecido; 503 sem a 0071. Devolve o cadastro inteiro, como o GET. Limites: nome 120, palavras 600 caracteres                       |
| `GET /api/compras/servicos?workId=`    | módulo `compras` **ou** `longo-prazo`, e a obra | `ServicePackagesResponse`: `available: true`, `workId`, `services[]` (`id`, `name`, `start` = início do primeiro bloco (ausente = sem bloco, não vira compra), `started`, `noPurchase`, `links[]`, `suggestions[]` com `packageId`, `reason` `name` ou `elsewhere` e `workLabel`), `packages[]`, `calendar?`, `canEdit` (módulo Compras, ou Longo prazo sem ser consulta). 400 sem obra; 403 obra não liberada; sem a 0071, `available: false`            |
| `POST /api/compras/servicos?workId=`   | os mesmos, e `canEdit`                     | Corpo `ServicePackagesCommand` `{ serviceId, packages: [{ packageId, leadTimeDays? }], noPurchase }`: a lista **inteira** do serviço (vazia desliga tudo; pacote repetido é ignorado; `noPurchase` só vale sem pacote). 403 "Só quem tem o módulo Compras ou edita a Linha de Balanço liga pacotes aos serviços."; 404 serviço fora da obra; 400 pacote desconhecido ou inativo que não estava ligado; 409 conflito; 503 sem a 0071. Grava apagar → inserir → atualizar lead time → `no_purchase` (sem transação no PostgREST, sempre preso à obra), registra o histórico se algo mudou (a falha do histórico vira log, não derruba a gravação) e devolve a obra como o GET |

O **Quadro de Restrições** (`GET /api/pendencias` e `POST /api/pendencias/commands`) passou a devolver também
`packages` (os pacotes ativos e os que algum card da obra usa: `id`, `name`, `tag`, `leadTimeDays`, `active`) e
`servicePackages` (as ligações da obra: `serviceId`, `packageId`, `leadTimeDays?`), ausentes sem a 0071 ou em
falha de leitura (`loadBoardPackages` nunca derruba o quadro). `create_card` aceita `packageId`; `update_card`
aceita `packageId: string | null` (`null` tira).

## Cálculo das datas e dos status

`purchaseDates(start, leadTimeDays, calendar)` em `src/domain/purchases.ts`, com `previousWorkday` e
`addWorkdays` de `src/domain/lob.ts` (a mesma conta do quadro e da Linha de Balanço):

- **Entrega** = véspera útil do início do primeiro bloco do serviço: `previousWorkday(início − 1 dia)`.
- **Começar até** = `addWorkdays(entrega, −lead time)`; com lead time 0, a própria entrega.
- **Calendário da obra** = `lob_calendars` (migração 0056: dias da semana trabalhados e dias sem trabalho). Sem
  calendário gravado, segunda a sexta.

Exemplo (dezembro de 2026; 12 e 13 são sábado e domingo):

| Caso                                                          | Início do serviço | Lead time | Entrega             | Começar até         |
| ------------------------------------------------------------- | ----------------- | --------- | ------------------- | ------------------- |
| Padrão (segunda a sexta)                                      | 14/12/2026 (seg)  | 5 d.u.    | 11/12/2026 (sex)    | 04/12/2026 (sex)    |
| Início no sábado                                              | 12/12/2026 (sáb)  | 0         | 11/12/2026 (sex)    | 11/12/2026          |
| Feriado da obra em 11/12                                      | 14/12/2026        | 5 d.u.    | 10/12/2026 (qui)    | 03/12/2026 (qui)    |
| Obra que trabalha aos sábados                                 | 14/12/2026        | 1 d.u.    | 12/12/2026 (sáb)    | 11/12/2026 (sex)    |

Com **hoje = 09/12/2026**, a primeira linha (começar até 04/12) já **passou**: sem card, ou com card em A fazer,
a compra é **Atrasada**. Daí em diante, pelo "começar até": até 08/01/2027 (30 dias corridos) é **Urgente**; de
09/01 a 09/03/2027 (90 dias) é **Próximos 90 dias**; depois, **Programada**. A janela dos cartões "Previstas" e
do bloco "Por pacote" vai até 09/12/2027 (`horizonEnd`, 12 meses pelo dia do mês).

Status, na ordem em que `purchaseStatus` decide:

1. Primeiro bloco com início real → **Serviço iniciado** (sai da lista principal).
2. Card Concluído → **Concluída** (sai da lista principal).
3. Card em Fazendo ou Pausado → **Atrasada** se a entrega já passou, senão **Em andamento**.
4. Sem card, com card em A fazer ou só com card Cancelado: começar até já passou → **Atrasada**; senão Urgente,
   Próximos 90 dias ou Programada pela distância de hoje.

O lead time em vigor da linha é o da ligação; se a ligação não tem, o padrão do pacote (`leadTimeOverridden`
diz quando a ligação difere do padrão). O card casado traz as próprias `dueDate` e `leadTimeDays`, que podem
diferir das da linha se alguém editou o card.

## Cruzamento com o quadro (regra 7)

`matchPurchaseCard(cards, serviceId, packageId, tag)`:

1. Só cards com `origin = 'longo_prazo'`, `sourceId` = o serviço e status diferente de Cancelado.
2. Entre os que têm **o mesmo `packageId`**, o aberto vem antes do fechado e, no empate, o mais recente
   (`matchedBy: 'package'`).
3. Sem nenhum com o pacote, vale o **card antigo sem pacote** do mesmo serviço e com a **etiqueta do pacote**
   (MAT ou EQP), **só quando é o único** (`matchedBy: 'tag'`). Dois cards MAT sem pacote no mesmo serviço são
   ambíguos e nenhum casa: a compra aparece "sem card" até alguém escolher o pacote nos cards.
4. Card Cancelado não conta: a compra volta a "sem card".

**O caso do card antigo sem pacote.** Os cards criados antes de 09/12/2026 não têm pacote. Enquanto é o único
MAT (ou EQP) do serviço, a aba o mostra como o card da compra (`matchedBy: 'tag'`), e o card aberto pede o pacote
("Pacote de compra: escolha um", com a sugestão, conforme o modelo). Ao escolher, `update_card` com `packageId`
grava e registra "ligou ao pacote de compra X" na conversa; dali em diante o casamento é pelo pacote. No servidor
(`planPendingCommand`):

- Com pacote: precisa existir no cadastro ("Pacote de compra não encontrado. Recarregue a página.") e ter a
  **etiqueta do card** ("O pacote X é EQP: a etiqueta do card precisa ser a mesma."). Pacote inativo pode ser
  escolhido quando existe (o card antigo pode estar nele).
- Sem pacote: recusado ("Escolha o pacote de compra: restrição de material ou equipamento ligada a um serviço da
  Linha de Balanço precisa de um.") só no card de origem Longo prazo com etiqueta MAT ou EQP **quando há pacote
  ativo dessa etiqueta cadastrado**. Sem cadastro (ou sem a 0071) o quadro segue como antes. MO, SST e Método
  nunca levam pacote obrigatório; o avulso pode levar pacote, se quiser.
- `update_card` com `packageId: null` tira o pacote, menos no card obrigatório. Mudar a etiqueta de um card com
  pacote de outra etiqueta é recusado ("troque ou tire o pacote junto com a etiqueta"); etiqueta e pacote no
  mesmo comando passam, com duas linhas na conversa. Card MO ligado a serviço que vira MAT, com pacote MAT
  cadastrado, precisa escolher o pacote.

## Código

| Camada                                 | Arquivo                                                                                                                                                                                                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contrato e regras (puro)               | `src/domain/purchases.ts` (tipos, limites, `purchaseDates`, `firstBlocks`, `matchPurchaseCard`, `purchaseStatus`, `computePurchaseRows`, `summarizePurchases`, `purchasesByPackage`, `suggestPackages`, `normalizePackageInput`, `normalizeServicePackagesCommand`, `purchaseCardTitle`, tipos das respostas) |
| Card do quadro                         | `src/domain/pending-board.ts` (`PENDING_TAGS` com `eqp`, `isPurchaseCardTag`, `PendingCard.packageId`, `PendingPackage`, `PendingServicePackage`, `packages`/`servicePackages` na resposta, `packageId` nos comandos); `src/application/use-cases/pending-commands.ts` (`validPackage`, linhas da conversa); `src/modules/pendencias/parts.tsx` (cor da EQP) |
| Banco                                  | `supabase/migrations/0071_purchase_packages.sql`; `src/infrastructure/repositories/supabase/purchases-repository.ts` (pacotes, ligações, `replaceServicePackages`, `loadPurchaseLobSources`, `loadPurchaseWorks`, `loadBoardPackages`, histórico); `pending-repository.ts` (`package_id`, mensagem da migração); `migrations.ts` (sondagem) |
| Leitura de todas as obras              | `src/infrastructure/repositories/supabase/purchases-portfolio.ts` (`readPurchasesPortfolio`, 4 obras por vez; serve à rota, ao PDF, ao resumo semanal e à Claudia)                                                                                        |
| Rotas                                  | `src/app/api/compras/geral/route.ts`, `pacotes/route.ts`, `servicos/route.ts`; `src/app/api/pendencias/route.ts` e `commands/route.ts` (pacotes na resposta e no contexto do comando)                                                                     |
| Acesso                                 | `src/application/module-access.ts` (`compras`, `/api/compras`, `/api/compras/servicos` no longo prazo)                                                                                                                                                     |
| Aba na barra                           | `src/modules/dashboard/dashboard-tabs.tsx`                                                                                                                                                                                                                  |
| Histórico da obra                      | `src/application/use-cases/lob-history.ts` (ação `set_service_packages`, `changes.purchase`, texto em `describeLobHistory`)                                                                                                                                 |
| Versão                                 | `src/domain/app-version.ts` (V1.24.1)                                                                                                                                                                                                                       |
| Telas (em construção, outros agentes)  | aba Compras e Ligar serviços, Pacotes de compra em Configurações, formulário e filtro do quadro, painel do bloco, PDF, resumo semanal, Claudia e manual                                                                                                      |

## Validações feitas (09/12/2026)

- **Testes de domínio novos** em `tests/purchases.test.ts`: datas (véspera útil, lead time em dias úteis, feriado
  da obra, obra que trabalha aos sábados); primeiro bloco; os sete status com os limites de 30 e 90 dias e o card
  em cada coluna; o casamento com o card (pelo pacote, pela etiqueta só quando único, cancelado não conta, aberto
  antes do concluído, origem manual não casa); as linhas de várias ligações com o lead time próprio e o
  responsável; os cartões e o rodapé; "Por pacote" só com mais de uma obra; a sugestão (palavras sem acento,
  palavra curta não sugere, igual em outra obra primeiro, nem inativo nem já ligado); o cadastro do pacote e o
  comando de ligar serviços.
- **Testes do quadro** em `tests/pending-commands.test.ts`: pacote obrigatório só no MAT/EQP ligado à Linha de
  Balanço com pacote ativo cadastrado; sem cadastro o quadro segue como antes; pacote precisa existir e ter a
  etiqueta do card; `update_card` liga, troca e tira com as linhas da conversa; mudar a etiqueta com pacote de
  outra etiqueta. A mensagem da etiqueta obrigatória passou a "MAT, EQP, MO, SST ou Método".
- **Testes ajustados à quinta etiqueta**: `tests/pending-view.test.ts`, `tests/dashboard-extras-blocks.test.ts`,
  `tests/dashboard-extras-panels.test.ts`, `tests/dashboard-portfolio-extras.test.ts`, `tests/weekly-report.test.ts`
  e `tests/weekly-summary.test.ts` (as cinco etiquetas saem sempre nos quadros por etiqueta).
- **Testes das telas**: `tests/purchases-view.test.ts` (filtros ↔ URL, cartões, células, rodapé, rascunho de
  "Ligar serviços"), `tests/service-packages.test.ts` (painel do bloco: datas com calendário, comandos),
  `tests/pending-view.test.ts` (filtro de pacote, URL do quadro, obrigatoriedade e lead time sugerido),
  `tests/purchase-packages-settings.test.ts` (cadastro), `tests/dashboard-portfolio-purchases.test.ts` (folha do
  PDF), `tests/weekly-report.test.ts` (seção e ponto de atenção do e-mail), `tests/agent-purchases.test.ts` e
  `tests/agent-restriction-tools.test.ts` (Claudia), `tests/agent-manual.test.ts` (tela "compras" do manual),
  `tests/tour-targets.test.ts`, `tests/access-usage.test.ts` (tela "Compras (Dashboard geral)") e
  `tests/delete-work.test.ts` (a exclusão da obra leva `lob_service_packages`).
- **Sequência completa do `ci.yml` rodada na worktree em 09/12/2026**: `verify:portal-kit`, `typecheck`, `lint`
  (sem erro; só avisos pré-existentes), `format:check`, `test` (2.476 testes; o único que falhou na suíte inteira
  foi o de desempenho do arrasto na Linha de Balanço, por carga da máquina, e passa sozinho),
  `validate:migrations`, `build` e `test:e2e` (12 passam).
- **Nada rodou contra o banco real** e nenhuma tela foi aberta logada nesta etapa.

## O que falta

1. ~~Aplicar a 0071~~ **Feito em 09/12/2026.** Estado lido antes (nenhuma estrutura; check com quatro etiquetas;
   84 cards: 56 sem etiqueta, 16 MAT, 8 MO, 4 Método) e depois (as duas tabelas com RLS ligada e sem política,
   `service_role` com select/insert/update/delete, `anon` e `authenticated` só com os privilégios padrão sem
   leitura, como nas tabelas existentes; `lob_services.no_purchase` e `pending_cards.package_id` criadas; check
   com `eqp`; os 84 cards intactos). Pela API REST a chave anônima recebe 401 e a de serviço 200 em
   `purchase_packages`.
2. **Duas evoluções que o modelo previa e ficaram de fora:** a coluna "Serviços ligados" da Tela 2 (a rota
   `/api/compras/pacotes` não devolve a contagem) e o card ("sem card" + "Criar card") na linha do pacote do
   painel do bloco da Linha de Balanço.
3. ~~Publicar como V1.24.1~~ **Feito em 09/12/2026** (`40f878875557`, roteiro do `PUBLICAR.md`: audit sem alerta alto, sem variável nova, sem pacote novo, CI e Imagem verdes, `ver` logo antes, migração aplicada antes).
4. **QA logado** em produção: cadastrar um pacote, ligar um serviço, ver a compra na aba, criar o card pela aba e
   vê-lo na 1.4, trocar o pacote de um card antigo.
5. **Lista de pacotes do Suprimentos** (nome, etiqueta MAT/EQP, lead time padrão em dias úteis): pedida à Giovanna
   em 09/12/2026. Sem ela não existe compra prevista.
6. **Ligação serviço × pacote por obra**: as seis obras com Linha de Balanço lançada (Atmos, Blentt, Brizz,
   Essenza, Mozine e Tauá; entre 50 e 70 serviços cada) e feriados cadastrados. **Bioma** ainda não tem Linha de
   Balanço e não entra. Sugestão: o Suprimentos liga com a sugestão automática e o engenheiro da obra confere.
7. **Acessos**: Giovanna e equipe com todas as obras e os módulos Quadro de Restrições e Compras (a lista de quem
   foi pedida a ela em 09/12/2026, nos dois e-mails; ainda sem resposta).
8. **Classificar os cards antigos**: escolher o pacote nos cards MAT ligados a serviço da Linha de Balanço (o
   quadro pede ao abrir) e, onde couber, trocar MAT por EQP.

## Fora da fase 1 (próximas etapas, não implementado)

- **Mapa de necessidades pacote × período** (fase 2). O bloco "Por pacote" dá a leitura por enquanto.
- **Alerta por e-mail** de compra sem card dentro da janela (fase 2).
- **Lotes de cotação** (fase 3): sugestão automática, criar lote, exportar para Excel e fechar lote levando os
  cards a Concluído; Suprimentos cria e fecha, engenheiros das obras marcados com prazo para contestar.
- **Valor em R$ por pacote.** Dá para mostrar o custo do serviço na visão Custos da Linha de Balanço como ordem de
  grandeza; separar só o material exige olhar o insumo no orçamento do Sienge.
- **Solicitação de compra no Sienge** a partir do card. A confirmar na API.
- **Parcelamento da compra** de serviço longo por etapa (decisão 6): a data é a do primeiro bloco até haver pedido.
