# Histograma de mão de obra (aba 7)

Entregue em 11/11/2026, a pedido do usuário, junto com o menu em grupos. Substitui a planilha
"ATR Histograma - Todas as obras" (aba Geral: Obra, Data, Empresa, Função, Número de funcionários,
Observação), que as obras preenchiam uma linha por empresa × função × dia.

**Situação:** código, testes e migração prontos e validados localmente. **A migração 0045 ainda não foi
aplicada no Supabase e o histórico da planilha ainda não foi importado.** Sem a 0045 a aba responde
"indisponível" e as demais seguem normais.

**Atualização de 11/11/2026 (noite):** a migração foi aplicada no `takt-hub` pela CLI do Supabase, a pedido do usuário, e conferida no catálogo (tabela, RLS ligada, grant para `service_role`, sem acesso de `anon`). O histórico da planilha foi importado: 28.789 linhas (BLT 10.432, ESZ 6.954, MZN 6.724, ATM 2.948, BRZ 924, TAU 807), 50.010 homens-dia. Ficaram de fora LMM (465), MYS (2.977) e AMA (190), que não existem como obra no sistema. Desde então o Histograma do SGI (App-ATR) lê `works` e `headcount_entries` deste banco, pela API REST, no lugar da planilha. A tela ainda não foi aberta logada em produção.

## Lista de presença: turno padrão, marcações guardadas e sessão vencida (22–23/12/2026)

**Situação: implementado, no ar desde 23/12/2026 como `V2.4.1`.** Sem migração e sem mudança no contrato do servidor: o
que a tela envia a `/api/histograma/presenca` é o mesmo de antes. Publicado no commit `0dd6c728c668`; as validações e o que falta conferir logado estão no [índice da leva](otimizacao/README.md).
**Nada foi conferido logado, com banco, nem num celular de verdade.**

**Pedido do usuário** (22/12/2026): "deixar tudo mais rápido para os operadores". Na lista de presença, a auditoria
apontou o turno que abria sempre na Manhã e as marcações que se perdiam quando a página recarregava ou a sessão
vencia. **A mudança de fluxo foi aprovada pelo usuário.** Notas dos pacotes: [D6](otimizacao/D6.md) (lista de
presença), [P5](otimizacao/P5.md) (leituras da rota em paralelo) e [P9](otimizacao/P9.md) (a aba abre pela base);
índice em [docs/otimizacao](otimizacao/README.md).

### O que muda para a pessoa

1. **Turno "Tarde" por padrão depois do meio-dia.** A lista de hoje abre na Tarde a partir das 12h00 de Brasília e na
   Manhã antes disso. Lista de outro dia abre na Manhã, como antes. Quando a pessoa clica num turno, vale a escolha
   dela dali em diante, também ao trocar de dia. O padrão é calculado ao abrir a tela e a cada troca de dia, nunca no
   meio da marcação (lista aberta às 11h50 não vira Tarde sozinha ao meio-dia).
2. **O que foi marcado fica guardado no aparelho até gravar.** Cada marcação vai na hora para o armazenamento do
   navegador e sai quando a gravação volta com sucesso. Se a página recarregar, o celular descartar a aba ou a
   gravação falhar, ao reabrir a lista as marcações voltam com o aviso "Há marcações não gravadas nesta lista,
   recuperadas deste aparelho (de dd/mm às hh:mm). Confira e grave.", com **Gravar agora** e **Descartar**. Ao lado do
   total aparece "marcações não gravadas".
3. **Sessão vencida não perde nada.** Quando a gravação, a cópia ou o descarte volta 401, aparece "Sua sessão expirou.
   O que foi marcado continua guardado neste aparelho. …", com **Entrar de novo** (abre a entrada em outra aba) e
   **Gravar agora**. Ao voltar para a aba antiga depois de entrar, a lista grava sozinha. Se a lista nem chegou a
   abrir, a tela mostra "Sua sessão expirou. Entre de novo para abrir a lista de presença" e relê sozinha quando a
   pessoa volta para a aba.

### Regras que protegem a lista gravada

- A chave do que fica guardado é por **obra + dia + turno**. Rascunho de ontem nunca aparece na lista de hoje.
- As marcações só voltam sozinhas para a tela quando a lista gravada no servidor é a mesma de quando a pessoa marcava
  (mesmo `updatedAt`) e quem está abrindo é a mesma pessoa que marcou. Mesmo assim, não são gravadas sozinhas.
- Se a lista foi gravada depois (por outra pessoa, outro aparelho ou outra aba), ou as marcações são de outra pessoa
  no mesmo aparelho, a tela mostra a lista gravada e **só oferece**: "Este aparelho guarda marcações desta lista que
  não foram gravadas: N pessoas, de dd/mm às hh:mm. …", com **Usar as marcações do aparelho** e **Descartar**.
- Guardado igual ao que o servidor já tem (a gravação chegou e a resposta se perdeu) sai sem perguntar. Guardado há
  mais de 7 dias, ou ilegível, sai do aparelho ao abrir a tela.
- Marcações guardadas em outro dia ou turno da mesma obra aparecem como atalho no alto: "Este aparelho guarda
  marcações não gravadas de outra lista: 22/12 · Manhã. Abra para conferir e gravar."
- Quem só consulta não recebe nada de volta.

### Como funciona

- `src/modules/histograma/presence-api.ts`: `defaultPresenceShift` (hora de Brasília), `presenceDraftKey`,
  `recoverPresenceDraft` (devolve `none`, `discard`, `restore` ou `ask`), `PresenceSessionExpiredError` (401 ou
  resposta desviada para `/login`, como no Diário). Em `usePresenceDraft`, cada alteração escreve a chave no
  `localStorage` antes de esperar os 600 ms; a gravação confirmada apaga a chave. Gravação que falhou tenta de novo
  sozinha quando a pessoa volta para a aba ou o sinal volta. Todo acesso ao `localStorage` está em `try/catch`: com o
  armazenamento bloqueado ou cheio, tudo funciona como antes, e os textos não prometem que ficou guardado.
- `src/modules/histograma/presence-view.tsx`: turno inicial, atalho das outras listas, os três avisos acima das
  colunas e a pergunta ao trocar de dia ou turno com gravação falhando, que passou a dizer que a mudança "continua
  guardada neste aparelho e volta quando você abrir esta lista de novo".
- **Rota** (P5, `/api/histograma/presenca`): no `GET`, a lista do dia, a anterior, as funções e os dias recentes saem
  junto com a leitura da obra; no `POST`, a obra e a lista do dia saem juntas. A obra continua conferida primeiro.
- **A aba 3.2 abre pela base** (P9): `HeadcountOverview` lê só obras, usuários e equipes do planejamento, sem esperar
  a carga completa.

### Decisões

- **"Entrar de novo" em outra aba** (`target="_blank"`), como pedido; o Diário abre na mesma aba porque o rascunho
  dele mora no IndexedDB. Se a preferência for a mesma aba, basta tirar o `target`: as marcações voltam do aparelho do
  mesmo jeito.
- **Marcações recuperadas nunca são gravadas sozinhas**, e as de outra pessoa ou de uma lista que mudou depois só são
  oferecidas.
- **"Usar as marcações do aparelho" troca a lista inteira**, sem mescla: é escolha explícita, com o aviso na tela.

### Validação

- `tests/presence-draft.test.ts` (23, novo): turno padrão pela hora de Brasília (inclusive com o fuso do processo em
  Tóquio), chave, formato guardado, as decisões de `recoverPresenceDraft`, 401 como sessão vencida, 409 como conflito
  e o corpo da gravação igual ao de antes. Demais testes da presença verdes (`presence-view` 10, `presence` 10,
  `presence-server` 8, `dashboard-presence` 9). `tsc --noEmit`, ESLint e Prettier limpos.
- **Tela exercitada fora do repositório:** a `PresenceView` real empacotada com esbuild numa página de teste (sem
  `next dev` nem build do projeto), no Chromium do Playwright, com a rota simulada e relógio fixo. 15 roteiros, todos
  passaram, sem erro de console.
- **Não validado:** a aparência com o CSS do sistema (a página de teste não carrega o Tailwind); tela logada com
  banco; celular real; a ida e volta de verdade pelo Portal; a sequência completa da CI, o build e os e2e.

### Pendências

- **Conferir logado e no celular** pelo roteiro de nove passos da nota D6: turno antes e depois do meio-dia,
  recarregar com marcação por gravar, sessão vencida com ida e volta pelo Portal, o celular que recarrega a aba, dois
  aparelhos na mesma lista e a cópia da mensagem depois de recuperar marcações.
- **Nomes de funcionários no aparelho:** enquanto a gravação não volta, a lista (nome, empresa, função, marca; sem
  CPF) fica no `localStorage` daquele navegador, por até 7 dias se nunca gravar. Em aparelho dividido, quem abre a
  mesma lista vê a oferta com o nome de quem marcou. O botão de sair do sistema não limpa essas chaves.
- **A oferta só vive em memória depois de a pessoa mexer na lista:** se ela ignora a oferta e marca, a chave passa a
  guardar as marcações novas, e a oferta antiga não sobrevive a recarregar a página.
- **Relógio do aparelho muito errado** pode abrir no turno errado; a escolha à mão resolve.
- **Manual da Claudia e tour** (`src/modules/agente/manual/histograma.ts`, `src/modules/tour/pages/histograma.ts`):
  atualizados em 23/12/2026 ([nota I1](otimizacao/I1.md)).

## Empresa e Função em lista suspensa (12/12/2026, V1.33.4)

Pedido do usuário: "faça o mesmo no histograma", logo depois de o Serviço e o Empreiteiro da produtividade
virarem lista suspensa (V1.33.2): "o serviço deve abrir como lista suspensa; caso não exista, o usuário pode
colocar manualmente". No histograma, desde 04/12/2026, empresa e função só se digitam na lista de presença, em
três campos, e os três eram texto com `<datalist>`, com sugestões só depois de começar a digitar:

1. **Avulso → Empresa:** a lista traz ATR, o cadastro "Empreiteiros e equipes" da obra, as empresas do portal e
   as da lista do turno (a mesma origem de antes).
2. **Avulso → Função:** as funções do histograma da obra, do portal e da lista.
3. **Função de cada pessoa na lista do turno:** a mesma lista do item 2. Escolher na lista grava na hora; digitar
   e sair do campo, ou Enter, grava como antes.

Os três abrem com um clique no campo ou na seta (ou ↓), em ordem alfabética, com o valor atual marcado. Digitar
filtra sem acento nem caixa, e o que não está na lista entra pela última linha, **Usar "…" como empresa nova /
função nova**. Na linha da lista, perto da borda direita (celular), a lista suspensa abre alinhada pela direita
do campo, para não sair da tela. A gravação não mudou: o servidor continua aceitando qualquer nome.

O campo é o mesmo da produtividade, levado para `src/modules/layout/name-combo.tsx` (`NameCombo`), e a lista sai
de `nameOptions` em `src/domain/headcount.ts`. Textos dos campos em `COMPANY_TEXTS` e `ROLE_TEXTS`
(`src/modules/histograma/presence-parts.tsx`). Sem migração.

Validações: `tests/headcount.test.ts` ("lista suspensa de nomes"), a sequência da CI e a tela num `next dev`
com Supabase falso e as APIs da lista de presença simuladas pelo Playwright, em 1440 px e 390 px (30
verificações): abrir, ordem, escolher a função da linha e ver o rascunho gravado, função nova com Enter, digitar
e sair do campo, empresa e função do avulso gravadas na lista, empresa nova, a lista dentro da tela no celular.
**Publicado em 12/12/2026 como V1.33.4, commit `e7e36c0af356`** (anterior no ar: `360685429dca`, V1.33.2), levando junto a V1.33.3 (`aa4cffa3ce4d`, ATR ENG fora do PPC, de outra sessão). Falta o uso real logado em produção.

## Efetivo só pela lista de presença, página única e guia (04/12/2026)

Pedido do usuário em 04/12/2026: "retirar a opção de lançar o efetivo em massa. Deixe apenas a opção de lançar pelo
sistema com a opção de lançar funcionários avulsos. Mantenha na mesma página os gráficos que existem hoje, faça um guia
explicando como funciona e de onde vêm os dados. Aproveita para ligar ao diário de obra o histograma, obrigando a
importação por lá." Depois disso vem o comunicado por e-mail aos engenheiros, à Renata (SST) e aos almoxarifes.

**Situação:** V1.18.1, no ar desde 04/12/2026 dentro da V1.19.1 (`c3f30b4a66e0`), que outra sessão publicou por cima do commit da V1.18.1 (`c2dc38fe06c8`); sem migração. Comunicado assinado pela Claudia enviado em 04/12/2026 aos engenheiros, à Renata e aos almoxarifes (30 pessoas em cópia oculta). Ainda sem uso logado.

### O que mudou

1. **Sem lançamento à mão.** Saíram da tela o formulário Empresa/Função/Qtd., o "Repetir o último dia", a edição da
   quantidade na linha e a lixeira. No servidor, `POST /api/histograma/commands` só aceita `unify_company`;
   `save_entry`, `delete_entry` e `copy_day` voltam 400 com "O efetivo agora é lançado só pela lista de presença…"
   (para uma aba aberta antes da publicação). O tipo `HeadcountCommand`, o planejador e os testes ficaram só com a
   unificação; `findHeadcountWorkId` saiu do repositório.
2. **Uma página só**, de cima para baixo: o cabeçalho, o **guia** ("Como funciona o Histograma e de onde vêm os
   dados", `headcount-guide.tsx`), a **lista de presença** (dia, turno, portal, lista e cópia), o título "Efetivo da
   obra", os **cartões**, o **Efetivo do dia** (só leitura), o **histograma**, os **rankings** por empresa e função e a
   **ligação com o cadastro**. O seletor "Efetivo | Lista de presença" saiu; `?visao=presenca` dos links antigos cai na
   mesma página. O dia é da página: o escolhido na barra da lista vale para o "Efetivo do dia", e `?dia=AAAA-MM-DD`
   abre a página já no dia (link do Diário de Obra e do e-mail de aviso).
3. **A lista copiada define o dia inteiro.** `planHeadcountFill` agora apaga toda linha do dia que a lista não tem,
   de qualquer origem (antes só as de origem `lista`; as lançadas à mão ficavam). Continua valendo: a lista da manhã
   define o dia; a da tarde só quando o dia não tem lista da manhã copiada; bloqueados contam.
4. **Guia** no alto: seis passos (montar a lista, marcas do portal, copiar e colar, a lista vira o efetivo, para onde o
   efetivo vai, conferência do grupo e e-mail) e a tabela "De onde vem cada dado" (portal de documentação, cadastro de
   empreiteiros, função, avulso, grupo do WhatsApp, efetivo anterior). Aberto na primeira visita; fechado fica
   guardado no navegador (`obra360.histograma.guia`). O mesmo texto está no manual da Claudia
   (`manual/histograma.ts`) e no "Como funciona" do cabeçalho.
5. **Diário de Obra (2.4)**: a mão de obra vem do histograma e é só leitura no diário, e o envio ao Sienge exige o
   efetivo do dia. Detalhes em [Diário de Obra](diario-de-obra.md).
6. Textos: a janela "Mensagem pronta" diz que o efetivo do dia agora é a lista e que o e-mail foi para quem está em
   "Aviso da lista de presença"; o link do e-mail de aviso e o "Abrir aba" do Dashboard abrem a página única
   (o e-mail, já no dia da lista); o tour da aba ganhou o passo do guia e perdeu os do seletor e do formulário.

### Decisões (04/12/2026)

- "Lançar em massa" foi lido como o lançamento por quantidade (empresa × função × número de pessoas) da antiga Folha
  do dia, inclusive o "Repetir o último dia". "Repetir a lista" da lista de presença fica: repete pessoas, que saem com
  a marca lida do portal na hora.
- A unificação de empresa (quadro "Ligação com o cadastro") fica, porque corrige nome no histórico e não lança gente.
- O efetivo de antes da mudança (planilha e lançamentos à mão) continua nos gráficos; copiar uma lista de um desses
  dias substitui as linhas dele.
- Sem migração: a origem `app` continua aceita no banco para as linhas antigas.
- Produtividade (2.3) tem a sua própria Folha do dia e não mudou.

### Onde está

- Tela: `src/modules/histograma/headcount-overview.tsx` (página, `DayHeadcount`), `headcount-guide.tsx` (guia),
  `presence-view.tsx` (o dia virou propriedade da página: `day`/`onDayChange`).
- Regras: `src/application/use-cases/headcount-commands.ts`, `src/domain/headcount.ts`
  (`HEADCOUNT_LIST_ONLY_MESSAGE`), `src/application/use-cases/presence-commands.ts` (`planHeadcountFill`).
- Rota: `src/app/api/histograma/commands/route.ts`.
- Textos: `src/modules/tour/pages/histograma.ts`, `src/modules/agente/manual/histograma.ts`,
  `src/infrastructure/email/presence-email.ts` (link), `src/modules/dashboard/dashboard-overview.tsx` (link).

### Validações feitas

- `tests/headcount.test.ts`: lançar à mão é recusado com a explicação; unificação e aplicação da mutação seguem.
- `tests/presence-server.test.ts`: a lista copiada tira do dia a linha à mão que ela não tem; link do e-mail com
  `?dia=`.
- Diário: `tests/daily-report.test.ts` e `tests/daily-report-model.test.ts` (fila antiga com `crews` grava sem tocar o
  histograma; envio recusado sem equipe e aceito com equipe). A leitura do diário passou a ler só o efetivo do dia, e
  as sugestões de empresa e função saíram do apoio do diário (`DailySupport.companies`/`roles`).
- Sequência do CI no worktree em 04/12/2026: `verify:portal-kit` ok; `typecheck` sem erro (com
  `NODE_OPTIONS=--max-old-space-size=6144`); `lint` com os 33 avisos de antes e nenhum novo; `format:check` ok;
  `npm test` 2.238 de 2.238; `validate:migrations` ok; `build` com as variáveis do CI ok; `test:e2e` 12 de 12.

### Pendências

- Uso real logado e no celular (o guia no celular foi corrigido depois das capturas e não foi fotografado de novo).
- Ninguém marcado em "Aviso da lista de presença" (04/12): sem isso, a troca de marca à mão e a conferência do grupo
  não mandam e-mail.
- Quem posta a lista no grupo sem poder montar pela tela: Genilson (Atmos) e Tito (Mozine) sem conta; Pedro Henrique
  (Blentt) com login e sem perfil; João Victor (Brizz) no papel consulta e sem o Histograma.
- Visto nas capturas e anterior a esta mudança (não mexido): datas do eixo do gráfico cortadas no celular; campo da
  função mais estreito na linha com marca à mão; empresas da lista do turno na ordem em que foram marcadas.

## Lista de presença com a documentação (03/12/2026)

Pedido do usuário em 03/12/2026: o almoxarife monta, de manhã e à tarde, a lista de quem está na obra, e cada pessoa
aparece com a marca da documentação do portal (app SST do Supabase "ATR Hub Engenharia", o mesmo da FVS). O número
do robô de WhatsApp foi bloqueado no mesmo dia, então a **fase 1** não posta nada: o almoxarife **copia** a mensagem
pronta e cola no grupo da obra. Modelo aprovado com as decisões A a D (artefato "Lista de presença com documentação",
13 regras).

**Situação (04/12/2026):** publicada como **V1.17.1** em `f21eb27c7311`. A migração **0066 foi aplicada** no
`takt-hub` antes da publicação (transação pelo pooler; conferidos as cinco tabelas com RLS, `anon` e `authenticated`
só com os privilégios padrão do banco, como as demais tabelas, a função executável por `anon` e `service_role` e não
por `authenticated`, os seis grupos e a origem `lista`). A chave da VM foi gerada (só o hash está em
`presence_vm_keys`) e o encaminhador foi instalado na VM, com o temporizador ligado. A leitura dos funcionários do
portal usa a consulta `sst_colaboradores_obra`, pedida ao Thiago em 03/12/2026, e **já responde**: as 9 listas das
últimas 24 horas que a VM mandou no primeiro uso foram conferidas contra o portal (ATM 7 avisos, BLT 32, BRZ 25, ESZ 2,
MZN 15, TAU 4, somando pessoas não liberadas escritas como liberadas, nomes não achados e ambíguos). Nenhum e-mail saiu,
porque ainda ninguém tem "Aviso da lista de presença".

### O que a tela faz

- Na aba 3.2 (Histograma de mão de obra), a visão **Lista de presença** (`?visao=presenca`): dia (hoje ou anterior, nunca futuro) e
  turno **Manhã** ou **Tarde**.
  *Leva de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`):* a lista de hoje abre na Tarde a partir das 12h00 de
  Brasília; lista de outro dia abre na Manhã; a escolha à mão vale dali em diante ([Lista de presença: turno padrão,
  marcações guardadas e sessão vencida
  (22–23/12/2026)](#lista-de-presença-turno-padrão-marcações-guardadas-e-sessão-vencida-2223122026)).
- O seletor **Efetivo | Lista de presença** fica no topo do Histograma; a visão Efetivo segue igual, com a etiqueta
  "da lista de presença" nas linhas que a lista preencheu.
- Marca quem está na obra entre os funcionários alocados na obra no portal (coluna da esquerda, com busca sem acento
  e chips por empresa, ATR primeiro), ou acrescenta um **avulso** (nome, empresa e função; se o nome existe no
  portal, a tela sugere "Marcar do portal"). A função de cada pessoa vem da última lista dela (60 dias) e se troca na
  linha. "Repetir a lista da manhã / de ontem / de dd/mm" traz a lista anterior com as marcas relidas no portal; a
  **marca à mão não passa** de uma lista para outra (o motivo vale para aquele turno). A tarde não copia a manhã
  sozinha: mostra o aviso com "Repetir a lista da manhã".
- Cada pessoa mostra a marca do portal: ✅ liberado, ⭕ liberado com ressalva, ❌ bloqueado ou sem cadastro,
  🟡 falta a integração nesta obra, com o motivo ("Vacina pendente; NR 35 com ressalva vencida em 08/10/2026;
  integração pendente"). Regra, a mesma conferida com as correções da Renata em 11/11/2026:
  1. ❌ se o pior documento fora a integração está vencido, ausente ou indeterminado, ou há reprovado, ou ressalva
     vencida;
  2. senão 🟡 se não fez a integração desta obra;
  3. senão ⭕ se há ressalva;
  4. senão ✅;
  5. o avulso entra como ❌ "sem cadastro".
- O almoxarife pode trocar a marca **à mão**, sempre com motivo; a mensagem mostra "✋ marcado à mão: motivo".
- **Copiar a lista**: relê o portal na hora, monta a mensagem e a guarda no registro. A mensagem traz cabeçalho com a
  obra, dia, turno e quem montou; os totais; as pessoas por empresa (ATR primeiro) com função, marca e motivo; a
  legenda; a hora da leitura do portal; e o código da lista (`MZN-0312-M` = obra, dia/mês, turno). Copiar de novo
  depois de corrigir gera a "Lista de presença corrigida" com a linha "Mudou: …".
- A mensagem vai direto para a área de transferência e fica aberta no diálogo "Mensagem pronta" (com "Copiar" e,
  no celular, "Compartilhar"), que diz se saiu e-mail e se a Folha do dia foi preenchida.
- Rascunho é gravado 600 ms depois da última alteração (com conferência de versão: duas pessoas na mesma lista
  recebem aviso e a tela recarrega a versão gravada); rascunho nunca copiado pode ser descartado; lista copiada fica
  no registro, com o histórico das cópias e das listas vistas no grupo. Lista alterada depois da cópia avisa que
  sairá como corrigida.
  *Leva de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`):* cada marcação passa a ser escrita no aparelho antes
  da espera dos 600 ms e só sai quando a gravação volta com sucesso; se a página recarregar ou a gravação falhar, as
  marcações voltam com aviso ([Lista de presença: turno padrão, marcações guardadas e sessão vencida
  (22–23/12/2026)](#lista-de-presença-turno-padrão-marcações-guardadas-e-sessão-vencida-2223122026)).
- Quem só consulta vê a lista e a última mensagem ("Ver a mensagem"), sem a coluna do portal e sem copiar.

### Decisões (03/12/2026)

- **E-mail só quando alguém não liberado aparece como liberado** (decisão B): só a troca à mão de ❌, 🟡 ou "sem
  cadastro" para ✅ ou ⭕ manda e-mail, uma vez por troca (copiar de novo sem mudar não repete). Vai à Renata, ao
  engenheiro da obra, ao usuário e a quem montou a lista, um e-mail por pessoa pela fila do Takt Hub
  (`takt.email_enqueue`, modelo `obra360.html`), com "Enviado para" no corpo.
  **Desde a V1.37.2 (16/12/2026)** este e-mail sai pela caixa aplicativo@atrincorporadora.com.br ("ATR · Obra 360 (não responda)"), pela fila própria do Obra 360 (`outbound_emails`, migração 0076) e o n8n da ATR, e não mais pela fila do Takt Hub. Ver [E-mail pela caixa aplicativo@](email.md).
- **Quem recebe** é marcado na grade de acessos pela permissão nova **"Aviso da lista de presença"**
  (`presenca-aviso`, logo depois do Histograma), por pessoa e por obra (decisão C: o usuário marca). Quem montou a
  lista sempre recebe.
- **A lista copiada preenche a Folha do dia sozinha** (decisão A): uma linha por empresa × função com o número de
  pessoas, origem `lista`. A lista da manhã manda; a da tarde só preenche se a manhã não foi copiada. Copiar de novo
  refaz as linhas da lista (as que saíram da lista somem). Linha da lista editada à mão vira `app` e deixa de ser
  refeita. **Os bloqueados contam** no efetivo. A empresa vem da razão social do portal ajustada ao cadastro de
  empreiteiros da obra ("ATR …" vira "ATR"). Erro nesse preenchimento nunca impede a cópia.
- **Conferência da lista colada no grupo** (decisão D, fase 1): a VM do agente de WhatsApp lê os grupos das seis
  obras (MZN, BLT, TAU, ATM, ESZ, BRZ) e entrega cada mensagem com cara de lista à função
  `presence_report_group_post` (chave própria da VM; o banco guarda só o hash). O servidor do Obra 360 confere a
  cada 2 minutos: com o código, compara com a cópia (pega quem foi editado no WhatsApp para ✅ ou ⭕); sem o código,
  compara com o portal. Quem aparece liberado sem estar gera e-mail ("lista do grupo com N pessoas a conferir"), e
  nome não encontrado ou ambíguo entra como "conferir". Desliga com `PRESENCE_GROUP_DISABLED=1`.
- Marcas sempre refeitas no servidor pela leitura do portal: a tela não consegue gravar marca do portal. Funcionário
  desalocado no portal depois de entrar na lista passa a "sem cadastro". Com o portal fora, a lista guardada fica e
  só o avulso entra.
- Sem CPF em lugar nenhum; nomes não vão a log.

### Onde está

- Regras puras, mensagem, conferência do grupo e contrato da API: `src/domain/presence.ts`.
- Comandos e preenchimento da Folha do dia: `src/application/use-cases/presence-commands.ts`.
- Cópia e conferência do grupo: `src/infrastructure/presence-service.ts`; temporizador:
  `src/infrastructure/presence-group-scheduler.ts` (iniciado em `src/instrumentation.ts`).
- Leitura do portal: `src/infrastructure/integrations/fvs/sst-workers.ts` (mesma função e chave da FVS,
  `FVS_OBRA360_TOKEN`; cache de 2 minutos, a cópia relê).
- Banco: `src/infrastructure/repositories/supabase/presence-repository.ts`; e-mail:
  `src/infrastructure/email/presence-email.ts`.
- API: `GET/POST /api/histograma/presenca`; tela: `src/modules/histograma/presence-*`.
- Migração `0066_presence_lists.sql`: `presence_lists`, `presence_copies`, `presence_groups` (os seis grupos),
  `presence_group_posts`, `presence_vm_keys`, a função `presence_report_group_post` (chamável por `anon` só com a
  chave da VM) e a origem `lista` em `headcount_entries`. Sem ela a visão responde "indisponível" e o resto do
  Histograma segue normal.
- VM: `~/Applications/Whatsapp/agente/presenca.py` (fora deste repositório; repete o filtro
  `looksLikePresenceList`, e as duas cópias mudam juntas).
- Formatos lidos no grupo: o do Obra 360, o numerado digitado à mão ("1 - Nome (função) ✅", empresa em negrito) e
  o do Tauá, sem número e com ☑️ (este só na mensagem que diz "lista de presença", para que recado com ✅ não vire
  lista). Edição feita no WhatsApp chega cifrada à VM e não é conferida; lista **repostada** é.

### Validações feitas

- `tests/presence.test.ts`, `tests/presence-server.test.ts` e `tests/presence-view.test.ts` (nomes fictícios): marcas, motivos, empresa, nomes
  parecidos, leitura do formato que o Tito usa, mensagem exata, ida e volta pelo código, edição no WhatsApp, lista
  corrigida, e-mail uma vez só, Folha do dia, portal fora e temporizador.
- Dado real (fora do repositório): a lista da Mozine de 03/12/2026 (42 linhas, montada pelo Tito à mão) conferida
  contra o portal deu 15 avisos, 9 de pessoas não liberadas escritas como liberadas e o resto "conferir" (nome não
  achado ou ambíguo).
- `tests/presence-migration.test.ts` (PostgreSQL em memória com todas as migrações): a função da VM recusa chave
  errada ou curta, não aceita `authenticated`, devolve `ok`, `repetida`, `grupo_fora_da_lista` e `texto_invalido`;
  `anon` não lê nem grava nenhuma tabela da lista; a Folha do dia aceita a origem `lista`. O teste de exclusão de
  obra cobre as tabelas novas.
- A consulta pedida ao Thiago foi testada só de leitura no Hub.
- Tela conferida no navegador com APIs simuladas (26 funcionários fictícios), no computador (1360 px) e no celular
  (390 px, sem rolagem lateral, com o menu ⋯, o avulso e a mensagem abertos), inclusive papel consulta, portal fora e
  conflito de versão.
- Encaminhador da VM testado no Mac (HTTP falso); na VM, só leitura: o filtro acha listas nos seis grupos nos
  últimos 30 dias. O formato do Tauá foi conferido pela forma das linhas, com as letras mascaradas.

### Pendências

- Marcar Renata, engenheiros e o usuário em "Aviso da lista de presença" (até lá a conferência roda, mas nenhum
  e-mail sai).
- Perguntar à Renata se vacina "ausente" é ❌ ou ⭕ (em 02/12 ela marcou ⭕ dois casos que a regra dá ❌).
- Fase 2, quando houver número novo do robô: postar no grupo sem copiar e colar.
- Uso real logado e no celular do almoxarife.

## Ligação com o cadastro de empreiteiros da obra (30/11/2026)

**Estado:** implementado, sem migração; ver "Validações" e "Pendências" desta seção.

**O problema.** Um usuário da Atmos não achou a Redil no campo Empresa da Folha do dia, embora ela estivesse
cadastrada em Configurações da obra ("REDIL ALUGUEL DE ANDAIMES"). O campo só sugeria nomes já lançados no
histograma; não lia o cadastro "Empreiteiros e equipes" (`teams.company`), que o médio prazo usa como recurso
e o curto prazo usa na coluna Empresa. Sem o mesmo nome nos dois lados, o efetivo não cruza com o
planejamento. Medido no banco em 30/11/2026 (leitura), a parcela dos homens-dia lançados em empresa cujo
nome bate com o cadastro era: ATM 15%, ESZ 24%, MZN 25%, BRZ 44%, TAU 51%, BLT 53%. Boa parte é o mesmo
empreiteiro com dois nomes ("JPM INSTALAÇÕES" × "JPM", "GOBO GRUAS" × "GOBBO GRUAS") e "ATR", que é mão de
obra própria e não está no cadastro.

**O que foi entregue.**

1. **Sugestões:** o campo Empresa lista os empreiteiros do cadastro da obra somados aos já lançados
   (`headcountCatalog(entries, registered)`). A empresa cadastrada aparece antes do primeiro lançamento.
2. **Grafia:** empresa ainda não lançada é gravada na grafia do cadastro (`registeredCompanies`: uma por
   empreiteiro, a grafia mais usada entre as equipes). A grafia já lançada continua vencendo, como antes.
3. **Aviso:** "Empresa fora do cadastro da obra" (ou "Empresa nova, fora do cadastro da obra"), com o atalho
   "Cadastrar" para as Configurações. Não bloqueia o lançamento. ATR e Takt contam como ligadas.
4. **Quadro "Ligação com o cadastro da obra"** (fim da página, some se não houver empresa de fora): o
   percentual dos homens-dia da obra inteira em empresa do cadastro e a lista das empresas de fora
   (`registryCoverage`), com o gesto **Unificar**.
5. **Comando `unify_company`** (`{ workId, from, to }`): leva todos os lançamentos de `from` para `to`, que
   precisa estar no cadastro. Mesma função no mesmo dia nas duas: soma numa linha, junta as observações e
   apaga a outra. Recusa mão de obra própria, empresa que já está no cadastro, destino fora do cadastro e
   soma acima de 500 numa linha. Permissão: a mesma de lançar.

6. **Diário de Obra (2.4):** a mão de obra do diário grava no mesmo histograma, então as sugestões de
   empresa (`DailySupport.companies`) e a grafia (`DailyReportPlanData.registeredCompanies`) seguem a mesma
   regra.

**Decisões.**

- A ligação é **pelo nome** (chave sem acento, caixa nem espaço sobrando), não por id: o cadastro não tem a
  entidade "empresa", só o texto `company` de cada equipe, e o curto prazo já compara assim. Sem migração.
- **Não bloquear** nome fora do cadastro: quem lança no campo não pode ficar parado por falta de cadastro.
- O quadro olha a **obra inteira**, e não o período da tela, porque o que ficou para trás também precisa
  ser ligado.
- A unificação **não tem desfazer** e não grava histórico (o histograma não tem trilha de auditoria).
- O servidor lê o cadastro só nos comandos que gravam nome de empresa (`loadRegisteredCompanies`); a tela
  usa as equipes que já vêm no planejamento carregado.

**Arquivos.** `src/domain/headcount.ts`, `src/application/use-cases/headcount-commands.ts`,
`src/infrastructure/repositories/supabase/headcount-repository.ts`, `src/app/api/histograma/commands/route.ts`,
`src/modules/histograma/headcount-overview.tsx`, manual da Claudia (`src/modules/agente/manual/histograma.ts`),
tour (`src/modules/tour/pages/histograma.ts`) e `tests/headcount.test.ts` (4 testes novos).

**Validações (30/11/2026).**

- `tests/headcount.test.ts`: 22 testes (4 novos: cadastro e sugestões, cobertura, grafia do cadastro no
  `save_entry`, `unify_company` com soma e recusas). `npm test` inteiro: 1.884, todos passando.
- `npm run typecheck`, `npm run lint` (sem erros), `npm run format:check`, `npm run validate:migrations`,
  `npm run verify:portal-kit` e `npm run build`.
- Tela no navegador com `next dev`, login simulado e APIs respondidas pelo domínio real (sem banco): a
  Redil do cadastro aparece na lista sem lançamento; "Redil" avisa "Empresa nova, fora do cadastro da obra";
  o nome do cadastro em minúsculas é gravado como "REDIL ALUGUEL DE ANDAIMES"; unificar "JPM INSTALAÇÕES"
  com "JPM" tirou a linha do quadro, levou a ligação de 60% para 94% e manteve o total de homens-dia.
- **Não validado:** o Diário de Obra no navegador e o uso logado.
- **Publicado em 30/11/2026** no commit `9e9bf3c` (junto com o Estoque), depois que o `npm audit` ficou sem
  alerta alto com `zod` 4.6.7 e `source-map-js` fixado em 1.2.4 por `overrides`. O e2e passou antes da
  publicação. O Thiago respondeu em 01/12 ao pedido de exceção: não abre exceção aos 7 dias; depois de
  06/12 o `overrides` sai e o `source-map-js` sobe para 1.3.0, com nova publicação.

**Pendências.**

- Confirmar com as obras as unificações decididas por evidência (ver "Histórico ligado ao cadastro").
  O aviso aos usuários (assinado pela Claudia) foi enviado em 01/12/2026 aos 29 com histograma ou Diário
  liberado, pedindo que respondam se alguma unificação ou recurso novo estiver errado.
- Depois de 06/12/2026: tirar o `overrides` do `source-map-js` e subir para 1.3.0.
- Os dashboards, o resumo semanal e a Claudia ainda não usam a ligação (por exemplo, efetivo real ×
  equipes planejadas por empreiteiro). É o próximo passo natural.
- O Controle de produtividade (2.3) tem o mesmo campo livre de empreiteiro e não foi mexido.

### Histórico ligado ao cadastro (dados, 30/11/2026)

A pedido do usuário, o histórico das seis obras com efetivo foi ligado ao cadastro direto no `takt-hub`,
numa transação única com as tabelas `headcount_entries` e `teams` travadas para escrita, usando o próprio
`planHeadcountCommand` (`unify_company`) para planejar cada unificação.

| Obra | Ligado antes | Recursos criados | Unificações | Linhas alteradas | Linhas somadas |
| ---- | ------------ | ---------------- | ----------- | ---------------- | -------------- |
| ATM  | 50%          | 11               | 13          | 850              | 0              |
| BLT  | 53%          | 34               | 36          | 3.285            | 290            |
| BRZ  | 64%          | 4                | 1           | 95               | 0              |
| ESZ  | 54%          | 32               | 16          | 1.217            | 0              |
| MZN  | 50%          | 28               | 29          | 2.414            | 0              |
| TAU  | 52%          | 5                | 2           | 15               | 0              |

"Ligado antes" já conta ATR e Takt como ligadas (regra da tela). Depois: 100% nas seis, com o total de
homens-dia de cada obra conferido igual dentro da transação. NVS e SPT não têm efetivo lançado.

- **Critério:** nome diferente do mesmo empreiteiro foi unificado com o do cadastro; empresa que só existia
  no histograma virou recurso novo (`teams`, equipe com o mesmo nome da empresa, capacidade 1).
- **Unificações decididas por evidência, a confirmar com as obras:** "AWA ESTRU" → "AFONSO" e "AWA ALV" →
  "AFONSO ALV" (ATM e BLT: os compromissos de estrutura do AFONSO no curto prazo cobrem o mesmo período do
  efetivo da AWA); "CLAUDINEI DIAS", "RAFAEL GOUVEIA", "GGP RAFAEL" e "GGP - CLAUDINEI DIAS CONSTRUÇÕES" →
  "GGP" (no BLT, 290 linhas do mesmo dia e função foram somadas); "BREDA" → "DL TERRAPLENAGEM" (ATM, equipe
  "Breda"); "EMERSON MONTAGEM" → "MONT ART"; "(sem empresa)" → "A definir".
- **Não unificado por falta de evidência:** no TAU, "CJK" virou recurso próprio em vez de ir para "CJK HCM"
  ou "CJK Tir"; AWA em MZN e TAU virou "AWA ESTRU" (essas obras não têm AFONSO no cadastro).
- **Cópia de segurança** das 30.431 linhas como estavam, o de-para completo e o plano aplicado: pasta
  `~/Applications/Obra360-backups/` (fora do repositório), arquivos com data `2026-11-30`.
- `planning_meta.version` foi incrementada para as telas abertas recarregarem o cadastro.
- **01/12/2026:** a única empresa nova fora do cadastro desde a ligação, "JC INSTALAÇÃO" (Atmos, 1 linha de
  27/11, 2 homens-dia, lançada pela tela 16 minutos depois de a equipe "JC INSTALADORA · CAMERAS" ser
  cadastrada), foi unificada com "JC INSTALADORA" direto no banco. As seis obras voltaram a 100%.

**Publicação (30/11/2026): publicado no commit `9e9bf3c`**, junto com o módulo de Estoque. Antes disso o
roteiro do `PUBLICAR.md` tinha parado no item 5 (`npm audit` com alertas altos em `zod` e `source-map-js`);
a correção foi `zod` 4.6.7 e `source-map-js` fixado em 1.2.4 por `overrides` no `package.json`, porque a
1.3.0 ainda não tinha 7 dias. Falta o uso real logado.

## Ajustes pedidos pelo Jorge (24/11/2026)

Pedido do Jorge Lucas (Atmos) no e-mail "Feedback Obra 360" de 24/11/2026, depois de usar a aba:

1. **Sugestões de Empresa e Função em ordem alfabética.** Antes vinham da mais usada para a menos
   (`headcountCatalog`). Agora saem em ordem alfabética do português (`Intl.Collator('pt-BR')`): acento e
   maiúscula não mudam a posição e números contam pelo valor ("Equipe 2" antes de "Equipe 10"). O Jorge
   pediu só a Função; a Empresa foi junto por coerência (decisão minha, pelo mesmo motivo: lista longa se
   procura em ordem). Digitar continua filtrando a lista do navegador.
2. **Setas da data andam um dia de calendário.** Antes, ‹ e › só pulavam para o dia lançado anterior ou
   seguinte; ir para um dia ainda vazio (o comum ao pôr o mês em dia) só pelo calendário. Agora cada seta
   anda um dia, com ou sem lançamento, e a da direita fica apagada em hoje, porque não se lança data futura.
   "Repetir o último dia" continua copiando do último dia **lançado** antes do dia da folha, então o
   caminho para preencher dias seguidos é: › e "Repetir o último dia", depois ajustar as quantidades.

Sem migração e sem mudança nas rotas. Ajustados também o texto de ajuda da aba, o tour e o manual da
Claudia (`src/modules/agente/manual/histograma.ts`).

**Validado** numa cópia limpa do `main` só com esta mudança: `verify:portal-kit`, `typecheck`, `lint`
(0 erros), `format:check`, `npm test` (1.722 de 1.723; o que falhou foi o teste de desempenho do arrasto
da Linha de Balanço, que mede tempo, estourou com a suíte inteira em paralelo e passou sozinho, em 3 s),
`validate:migrations`, `build` e `test:e2e` (10). `tests/headcount.test.ts` tem 18 testes, um novo para a
ordem das sugestões. **Não validado:** a tela no navegador e o uso real logado.

**Fica igual de propósito:** a aba 2.3 (Controle de produtividade) tem as mesmas setas por dia lançado e
não foi mexida, porque o pedido foi só do histograma.

## O que a tela faz

`/obras/{obraId}/histograma`, grupo **Controles de obra** do menu.

- **Cartões:** efetivo no último dia lançado (com aviso quando há mais de um dia útil sem lançar), média
  por dia útil, pico do período e parcela de empreiteiros nos homens-dia.
- **Folha do dia:** as empresas do dia, cada uma com funções e quantidades. As setas ao lado da data
  andam um dia de cada vez. É onde se lança: empresa, função (sugestões em ordem alfabética), quantidade e
  observação. A quantidade se edita na própria linha; a lixeira exclui. Num dia vazio,
  "Repetir o último dia" copia as equipes do último dia lançado antes dele (sem as observações).
- **Histograma:** barras empilhadas por dia, semana ou mês; empilha por próprio × empreiteiro, empresa ou
  função; período de 30 dias, 90 dias, 6 meses, 12 meses ou tudo.
- **Por empresa** e **Por função:** homens-dia, média da equipe nos dias em que esteve na obra e dias com
  presença.

## Decisões

1. **Uma linha por obra, dia, empresa e função.** A planilha deixava a mesma linha entrar duas vezes
   (735 casos em 33 mil linhas). Aqui o banco tem unicidade e o comando recusa, pedindo para editar a
   linha. Na importação, as repetidas entram somadas, como na tabela dinâmica da planilha.
2. **A grafia que a obra já usa vence.** "ATR " é gravado como "ATR" e "pedreiro" como "Pedreiro"; nome
   que não existe na obra é aceito, com aviso na tela antes de lançar. Não há cadastro de empresas e
   funções: a lista sai do que já foi lançado na obra.
3. **Próprio é ATR e Takt** (`isOwnCompany`); o resto é empreiteiro.
4. **Semana e mês mostram a média por dia útil lançado.** Sábado e domingo têm equipe reduzida e ficam
   fora da média; se o período só tiver fim de semana, valem os dias que houver. No grão "dia" o valor é a
   soma do dia.
5. **Acesso:** módulo liberado por pessoa (`histograma` em `RESTRICTED_SECTIONS`; desde 20/12/2026, pelas [classes de usuário](classes-usuario.md)). Quem tem o módulo e a
   obra lança, edita e exclui; o papel consulta só visualiza (`canWriteHeadcount`).
6. **Fora do snapshot do planejamento**, como a terminalidade e a segurança: rotas próprias em
   `/api/histograma`. Uma obra de dois anos passa de dez mil linhas, então o POST devolve só o que mudou
   e a tela aplica a mesma mutação no que já tem (`applyHeadcountMutation`), em vez de reler a obra.
7. **Sem data futura, sem quantidade zero, no máximo 500 pessoas por linha.**

## Onde está

| Parte | Arquivo |
| --- | --- |
| Tipos, grafia, datas e as contas da tela | `src/domain/headcount.ts` |
| Regras dos comandos (`save_entry`, `delete_entry`, `copy_day`) | `src/application/use-cases/headcount-commands.ts` |
| Leitura e gravação | `src/infrastructure/repositories/supabase/headcount-repository.ts` |
| Rotas | `src/app/api/histograma/route.ts` e `commands/route.ts` |
| Tela e cliente | `src/modules/histograma/headcount-overview.tsx` e `api.ts` |
| Importação da planilha | `src/application/use-cases/import-headcount.ts` e `scripts/import-histograma.ts` |
| Banco | `supabase/migrations/0045_headcount.sql` (tabela `headcount_entries`) |
| Manual da assistente e tour | `src/modules/agente/manual/histograma.ts`, `src/modules/tour/pages/histograma.ts` |

## Importar o histórico

1. Aplicar a migração 0045 no Supabase.
2. Exportar a aba Geral da planilha em CSV.
3. Simular: `node --import tsx scripts/import-histograma.ts geral.csv --actor-email <admin> --env-file <arquivo>`.
4. Conferir o relatório e rodar de novo com `--apply`.

A obra é achada pelo código (BLT, MZN…) ou pelo nome; `--obras '{"MYS":"<id>"}'` aponta as que não baterem.
Rodar de novo não duplica e não sobrescreve linha já gravada nem dia, empresa e função lançados na tela.

Simulação de 11/11/2026 com a planilha do dia (sem banco, obras BLT, MZN, ESZ, ATM, BRZ e TAU):
33.392 linhas lidas; ficam de fora 6 sem obra, 11 com data impossível ("22/0/2026", BRZ), 2 sem
quantidade válida, 268 com zero e 3.632 de obras que o sistema não tem (LMM, MYS, AMA); 684 repetidas
somadas. Entram 28.789 linhas: BLT 10.432, ESZ 6.954, MZN 6.724, ATM 2.948, BRZ 924 e TAU 807.

## Validações feitas

- `tests/headcount.test.ts` (17 testes): contas da tela, comandos, permissão e importação.
- `npm test` inteiro (1.344 com a aba 8), `tsc`, `eslint` sem erros, `next build`.
- `npm run validate:migrations` com a 0045, e a exclusão de obra levando o efetivo junto
  (`tests/delete-work.test.ts`).
- **Não validado:** a tela no navegador e a gravação num Supabase real.

## Pendências

- Aplicar a 0045 e importar o histórico.
- Liberar o módulo para quem lança em cada obra (Configurações → Usuários).
- Desde 12/11/2026 o histograma entra na aba 0 e no Dashboard geral (publicado em 12/11/2026); ver `docs/dashboard.md`.
- **Lista de presença (22–23/12/2026):** turno padrão, marcações guardadas no aparelho e sessão vencida aguardando
  publicação como `V2.4.1`; falta a conferência logada e no celular (seção [Lista de presença: turno padrão, marcações
  guardadas e sessão vencida
  (22–23/12/2026)](#lista-de-presença-turno-padrão-marcações-guardadas-e-sessão-vencida-2223122026)).
- Sem PDF e sem modo de campo offline.
