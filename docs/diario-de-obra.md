# Diário de Obra (aba 3.4)

Decidido com o usuário em 24/11/2026, a partir do modelo aprovado no mesmo dia. O diário do dia é
preenchido no Obra 360 e enviado ao Sienge pela API REST `construction-daily-report`, por um botão, no fim
do dia. A obra piloto é o Atmos (empreendimento 32 do Sienge), que já tem 368 diários lançados à mão no
Sienge.

**Situação (24/11/2026, noite):** **publicado** no `main` em `5d1a24c` (PR #10); a imagem foi gerada e o
servidor da ATR já serve arquivos desse build (conferido pela data de um arquivo estático público, 20:17 UTC).
**A migração `0059_daily_report.sql` foi aplicada no `takt-hub` em 24/11/2026**, numa transação, e conferida
(tabelas, RLS, grant para `service_role`, bucket `diario` privado, leitura pela API REST). **A integração com o
Sienge foi validada com gravações reais no Atmos** (diários de teste criados e excluídos em seguida; ver
"Testes reais no Sienge"). **O módulo foi liberado para 20 engenheiros** das obras ligadas ao Sienge
(`profiles.module_access` com `diario`, gravado direto no banco) e eles receberam por e-mail, em 24/11, o
passo a passo com o pedido de uso e de retorno. Ficaram de fora os engenheiros da Takt (o Tauá não está
ligado ao Sienge) e quem tem perfil de consulta.

## Fotos que sobem antes da descrição, local herdado e conflito (22–23/12/2026)

**Situação: implementado, no ar desde 23/12/2026 como `V2.4.1`.** Sem migração. O código está na pasta de trabalho, sem
commit. Conferido por testes automáticos (regras puras e a fila de ponta a ponta, com aparelho e servidor simulados).
**Nenhuma tela foi aberta no navegador nem no celular.**

**Pedido do usuário** (22/12/2026): "deixar tudo mais rápido para os operadores". No diário, a auditoria apontou a
foto que esperava a descrição para subir e o conflito que só oferecia descartar o que a pessoa tinha escrito. **A
mudança de fluxo foi aprovada pelo usuário.** Notas dos pacotes: [D4](otimizacao/D4.md) (fotos e conflito),
[P8](otimizacao/P8.md) (prazos das requisições), [P5](otimizacao/P5.md) (leitura do dia), [P9](otimizacao/P9.md) (a
aba abre pela base) e [D8](otimizacao/D8.md) (atalho do ícone e abertura com sinal fraco); índice em
[docs/otimizacao](otimizacao/README.md).

### O que muda para quem preenche

- **A foto sobe assim que é tirada.** Com sinal e o diário já salvo, o arquivo vai para o servidor sem esperar a
  descrição, e a etiqueta passa de "No aparelho · falta a descrição" para "Arquivo no servidor · falta a descrição".
  Descrever depois grava em um instante, sem novo envio do arquivo. **O que não muda:** enquanto não tem descrição, a
  foto não está no diário para mais ninguém e continua contando como pendência do dia (o "Enviar ao Sienge" espera,
  como antes). O aviso de pendências diz: "Foto sem descrição: o arquivo sobe assim que há sinal, e ela entra no
  diário quando ganhar a descrição."
- **A foto nova herda o local da anterior** (se o local ainda existe no cadastro da obra), já com "Mostrar no
  Relatório Fotográfico" marcada, como toda foto que ganha local. Fotos escolhidas de uma vez recebem o mesmo local. A
  pessoa troca se for outro lugar.
- **"Aplicar este local às N fotos sem local"**: enquanto houver foto sem local, cada foto com local mostra o botão.
  As que já têm local e as que já foram ao Sienge não mudam.
- **Conflito: "Trazer de volta o que escrevi".** Quando outra pessoa grava o mesmo diário antes, a tela trava como
  antes, com dois botões: **"Trazer de volta o que escrevi"** (principal) e "Recarregar e descartar as minhas
  alterações", que agora pede confirmação. Trazer de volta recarrega o diário gravado e recoloca nele o que só a
  pessoa tinha mudado. Onde as duas mexeram no mesmo ponto, fica o que a outra gravou, e o da pessoa aparece no quadro
  **"O que você tinha escrito"**, com "Usar o meu", "Juntar os dois" (só nas observações), "Tirar de novo" (quando ela
  tinha excluído), "Deixar como está" e "Dispensar tudo" (com confirmação). O quadro fica guardado no aparelho e volta
  ao reabrir a tela.
- **Resposta perdida não vira mais conflito falso.** Se o sinal cai bem na hora em que o diário está salvando e a
  pessoa continua escrevendo, o sistema reconhece que a gravação anterior era dela e segue salvando.
- **Quem está com rascunho na fila quando outra pessoa grava passa a ver o conflito**, em vez de gravar por cima sem
  aviso (ver "A versão em que o rascunho se apoia").
- **No Android, segurar o dedo no ícone instalado** mostra o atalho "Diário" (`/campo/diario`); com sinal fraco, a
  tela de campo abre em 3 s com o que está guardado. Detalhes do service worker em
  [Terminalidade](terminalidade.md#otimização-para-os-operadores-2223122026).

### Como funciona

- **Arquivo e registro separados** (`src/modules/diario/offline-store.ts`, `uploadFiles` e `sendPhoto`). O arquivo vai
  direto ao Storage por URL assinada (`/api/diario/upload-url`) e o registro é o comando `add_photo`, que **continua
  exigindo a descrição** no servidor. Depois de subir, a operação fica marcada (`uploaded`); o registro vai quando a
  foto tem descrição e não sobe o arquivo de novo. Os arquivos continuam no aparelho até o registro ser aceito. Vale
  também para a foto com descrição cujo registro falhou por sinal.
- **`uploadEarly`, no fim de cada rodada da fila**, sobe o arquivo das fotos sem descrição de um diário que já existe
  no servidor (`uploadable`, em `diary-model.ts`). É adiantamento: recusa aqui não aparece na tela nem segura o resto
  da fila.
- **409 no registro** ("os arquivos não chegaram ao servidor"): a marca sai, e o "Tentar de novo" sobe o arquivo outra
  vez. **Foto excluída depois de o arquivo subir**, sem nunca ter sido registrada: a fila pede ao servidor para apagar
  o arquivo (`DELETE /api/diario/upload-url`, que só apaga arquivo de foto sem registro).
- **Regra da mescla no conflito** (`conflictDiff`, `mergeConflict`): compara ponto a ponto (cada turno, o
  pluviométrico, as observações, cada atividade, equipamento e ocorrência) três versões: a da pessoa, a gravada e a
  que o aparelho tinha lido antes de ela mexer (a base).
  1. Volta sozinho, e é gravado, só o ponto que **apenas ela mudou**.
  2. Onde as duas pessoas mexeram, fica o gravado; o dela vai para o quadro.
  3. Exclusão nunca volta sozinha (linha tirada, turno desligado, texto apagado): é mostrada, com "Tirar de novo".
  4. Sem a base, nada volta sozinho: tudo o que difere é mostrado.
  5. Diário já enviado ao Sienge: nada é reaplicado; o quadro fica só para consulta.
  6. Lista no limite (60 atividades, 40 equipamentos, 30 ocorrências): a linha dela não entra e fica mostrada com o
     motivo.
  7. A mesma atividade do curto prazo trazida pelas duas pessoas não entra em dobro.
- **Prazos nas requisições do diário** (P8, `src/modules/diario/api.ts`): comando e pedido ou descarte das URLs com 20
  s mais 250 ms por KB enviado até a resposta começar, e 60 s para o corpo; envio do arquivo com 60 s mais 250 ms por
  KB (2 MB ≈ 9 min 30 s). O estouro vira a mesma falha passageira de uma queda de sinal. **Ficaram sem prazo, de
  propósito:** a leitura do dia (`fetchDiary`, que consulta o Sienge antes de responder), `set_sienge_user`, o envio
  ao Sienge e a reabertura.
- **Leitura do dia** (P5, `GET /api/diario`): o apoio do Sienge (`loadDailySupport`: listas, locais, ligações) começa
  junto com as leituras do banco, em vez de depois delas. A ordem das falhas é a de sempre.
- **A aba 3.4 abre pela base** (P9): `DiaryOverview` lê só obras e usuários do planejamento, sem esperar a carga
  completa.

### A versão em que o rascunho se apoia (complemento de 23/12/2026)

- **O defeito, que já existia:** `saveDraft` tirava a versão sempre do dia guardado em memória. Quando uma leitura do
  servidor trazia a versão da outra pessoa com um rascunho ainda na fila, a alteração seguinte passava a se apoiar na
  versão nova, e o envio gravava por cima do que a outra pessoa tinha feito, **sem conflito**.
- **A correção:** com rascunho na fila, a alteração seguinte mantém a versão do rascunho (`draftBaseVersion`). O
  servidor recusa, a tela trava no conflito e oferece "Trazer de volta o que escrevi".
- **Para não criar conflito falso depois de resposta perdida:** antes de mandar um rascunho, a fila anota o conteúdo
  que vai mandar (`unconfirmed`, até três). Diante da recusa por versão, se o servidor tem **exatamente** um conteúdo
  que este aparelho mandou, a versão nova é a gravação da própria pessoa: o rascunho passa a se apoiar nela e vai de
  novo. Qualquer diferença no servidor continua sendo conflito.
- **Limites:** se a aba fecha com o envio no ar antes de a anotação ser gravada no aparelho, ou se mais de três envios
  seguidos ficam sem resposta, ainda vira conflito falso. Nos dois casos o texto não se perde: "Trazer de volta o que
  escrevi" o recoloca.

### Decisões

- **A foto sem descrição não entra no diário.** O servidor exige a descrição no registro (o Sienge exige). Para a foto
  entrar sem descrição faltaria `add_photo` e `update_photo` aceitarem descrição vazia e a exigência ficar só no envio
  ao Sienge. Não foi feito.
- **Só volta sozinho o que apenas a pessoa mudou, e exclusão nunca volta sozinha:** reaplicar não pode apagar nada de
  ninguém.
- **Reconhecer a própria gravação só com conteúdo exatamente igual.** Se o servidor tem, sem tirar nem pôr, algo que
  já esteve na tela dela e sobre o qual ela seguiu escrevendo, gravar por cima não apaga nada de ninguém.
- **Operação guardada no aparelho antes desta versão** (sem `uploaded`, sem `unconfirmed`) é lida como sempre.

### Validação

- `tests/diary-photo-conflict.test.ts` (26, novo): herança de local, aplicar às fotos sem local, `uploadable`, a marca
  de arquivo enviado e a mescla em todos os casos; o resultado da mescla é passado ao planejador de verdade
  (`planDailyReportCommand`), que aceita.
- `tests/diary-offline-store.test.ts` (14, novo): a fila inteira com IndexedDB e servidor simulados em memória; o
  servidor de mentira usa as regras de verdade e recusa arquivo repetido no mesmo caminho, como o Storage. Conferido
  que o teste pega o erro: com o `saveDraft` antigo, 2 dos 14 falham; sem o reconhecimento da própria gravação, 1
  falha.
- Demais testes do diário verdes (`daily-report-model` 21, `daily-report` 17, `daily-report-previous` 9,
  `diary-coringa-ui` 9 e os do Sienge). `tsc --noEmit`, ESLint e Prettier limpos nos arquivos do pacote.
- **Não validado:** a tela no navegador e no celular; o Storage de produção; `npm test` inteiro, build e e2e.

### Pendências

- **Conferir em tela**, pelo roteiro de 17 passos da nota D4: fotos no celular (etiquetas, herança, "Aplicar este
  local", sem sinal, exclusão), conflito com duas abas e a versão do rascunho com rede lenta. Posição do botão em cada
  foto, quebra de texto no celular e o quadro com textos longos precisam de olho.
- **Storage e arquivo repetido:** o desenho supõe que o Storage recusa um segundo envio no mesmo caminho (URL assinada
  sem `upsert`). Não conferido no Supabase de produção; se ele aceitar, nada quebra.
- **Aba antiga aberta no mesmo aparelho** ignora a marca e tenta subir de novo o arquivo que a aba nova já subiu.
  Cruzamento não testado.
- **Conflito onde antes passava:** em obra com duas pessoas no mesmo diário, o conflito pode aparecer mais vezes
  (antes a segunda gravava por cima sem aviso).
- **Arquivo órfão:** foto excluída **sem sinal** depois de o arquivo subir deixa o arquivo no bucket (privado, sem
  aparecer em diário nenhum). Uma limpeza completa pede rotina no servidor.
- **Ponto resolvido à mão no quadro:** se a pessoa redigita igual em vez de clicar, o ponto some da lista, mas
  continua guardado e pode reaparecer até ela clicar em "Deixar como está".
- **`delete_photo` repetido** pela fila ainda aparece como recusa ("Foto não encontrada."), para descartar; nada é
  apagado em dobro.
- **`discardUploadOf`** faz o `DELETE` direto em `offline-store.ts`, sem o prazo que as outras chamadas ganharam; o
  lugar certo é uma função em `api.ts`.
- **Manual da Claudia e tour** (`src/modules/agente/manual/diario.ts`, `src/modules/tour/pages/diario.ts`):
  atualizados em 23/12/2026 com as fotos, o local herdado e o conflito ([nota I1](otimizacao/I1.md)).

## Responsáveis pelo diário e lembrete das 10h e das 15h (20/12/2026)

**Situação:** **V1.41.1 publicada em produção em 20/12/2026, no commit `3abf2cf30f96`** (CI e imagem verdes, rotas sem
login respondendo 401 depois da troca). A migração `0082_diario_responsaveis.sql` foi **aplicada no `takt-hub` em
20/12/2026**, antes da publicação, com o OK do usuário (tabela, RLS, chave, índice e grant conferidos no catálogo). Sem
ela a seção responderia "indisponível" e nenhum lembrete sairia; o resto do diário segue normal.

### De onde veio

Pedido do usuário em 20/12/2026: em Configurações da obra, um botão que diz que a pessoa é responsável pelo Diário de
Obra; quem é responsável recebe um e-mail às 10h e outro às 15h dizendo se o diário do dia foi ou não enviado ("é um
lembrete"). O modelo de UX (https://claude.ai/artifact/Dae4xbLonZShWQb1pUBX2r, com a seção e os dois e-mails) foi
aprovado sem mudança ("Aprovado").

### Regras aprovadas

1. **Onde fica e quem marca.** Seção "Responsáveis pelo Diário de Obra" em Configurações da obra, depois de
   "Empreendimento do Sienge". Marca e desmarca quem tem a obra e não é Consulta, como nos Locais da obra. O botão
   grava na hora; a tabela mostra quem marcou e quando.
2. **Quem aparece.** Todas as pessoas com a obra. Só se marca quem pode enviar o diário: tem o Diário de Obra (3.4)
   liberado (ou é administrador) e não é Consulta. As outras aparecem apagadas, com o motivo. Quem está marcado e
   perdeu a obra aparece com "Perdeu o acesso à obra" e o botão ligado, para alguém desmarcar; não recebe o lembrete.
3. **"Enviado" é o diário do dia aceito pelo Sienge.** O e-mail diz em qual das quatro situações o dia está: enviado
   (hora, quem enviou e número no Sienge), rascunho salvo e não enviado, envio recusado pelo Sienge (com a mensagem)
   ou não começado.
4. **Horários: 10h e 15h de Brasília**, só nos dias de trabalho da obra: os dias da semana do calendário da obra (o da
   Linha de Balanço, aba 1.1; sem calendário gravado, segunda a sexta), menos os dias sem trabalho dele e os feriados
   nacionais. O feriado nacional sai sempre, porque o calendário da obra pode não ter os feriados marcados.
5. **Os dois e-mails falam do diário de hoje.** Embaixo, os dois listam os dias de trabalho dos 7 dias anteriores que
   ficaram sem diário enviado, com o link de cada um (`?data=` abre o dia no Diário).
6. **O e-mail sai sempre, enviado ou não.** O assunto diz o resultado: "tudo enviado", "Blentt não enviado",
   "2 obras sem envio", "Blentt enviado · Mozine não enviado" ou, com mais de 3 obras, "3 de 5 obras sem envio".
7. **Um e-mail por pessoa e por horário**, com todas as obras de que ela é responsável. Obra inativa fica fora.
8. **Obra sem ligação com o Sienge não tem lembrete**, porque o envio está bloqueado nela. A seção mostra o aviso e
   não deixa marcar ninguém (desmarcar continua possível).
9. **Servidor fora do ar na hora.** O agendador tenta durante a hora do lembrete (até 10h59 e até 15h59). Passou
   disso, aquele lembrete não sai. A chave da fila (`obra360.diario_lembrete:<dia>:<10|15>:<pessoa>`) impede dois
   iguais no mesmo dia, mesmo com o servidor reiniciando.
10. **Onde mais aparece.** No alto do Diário de Obra (3.4): "Responsáveis: A e B · lembrete às 10h e às 15h · mudar
    em Configurações", ou, sem ninguém numa obra ligada ao Sienge, "Ninguém recebe o lembrete do diário". No
    Dashboard geral (coluna Responsáveis e "sem responsável"), no Dashboard da obra e nos PDFs dos dois. A Claudia
    responde quem é responsável e se o diário de hoje saiu.
11. **Remetente e banco.** Sai como "ATR · Obra 360 (não responda)", pela caixa aplicativo@, na fila `outbound_emails`
    (ver `docs/email.md`). A lista fica na tabela nova `daily_report_responsibles` (migração 0082).

### Como funciona

- **Banco (0082):** `daily_report_responsibles` (obra, perfil, quem marcou, quando), chave obra + perfil, RLS ligada
  sem política e grant explícito para `service_role`. Excluir a obra ou o perfil leva as linhas junto.
- **Regras puras:** `src/domain/daily-reminder.ts` (horários, dia de lembrete, situação do dia, dias sem envio, quem
  pode ser responsável, assunto, chave da fila) e `src/application/use-cases/daily-responsibles.ts` (a resposta da
  seção e a conferência do comando).
- **Rota:** `GET/POST /api/work-settings/diario-responsaveis`. Fica fora de `/api/diario`, que é do módulo 3.4,
  porque as Configurações da obra são abertas a todos que têm a obra. Repositório em
  `src/infrastructure/repositories/supabase/daily-responsible-repository.ts`; o calendário da obra vem de
  `loadLobCalendar` (`lob-repository.ts`).
- **Agendador:** `src/infrastructure/daily-reminder-scheduler.ts`, iniciado por `src/instrumentation.ts` como os
  outros: só em produção, a cada 5 minutos, e só age nas horas das 10h e das 15h. **Servidor sem nenhuma conta do
  Sienge não faz nada** (a homologação usa o mesmo banco; sem isso mandaria o e-mail com o endereço dela). O e-mail é
  montado em `src/infrastructure/email/daily-reminder-email.ts`.
- **Claudia:** ferramenta nova `consultar_diario` (`src/application/use-cases/agent-daily-report.ts`), com os
  responsáveis de cada obra e a situação do diário de hoje e dos 7 dias anteriores; manual atualizado na seção
  `diario-responsaveis-lembrete` e nas de Configurações, Dashboard geral, Dashboard da obra e da própria Claudia.
- **Sem variável nova** no servidor.

**Diferenças em relação ao modelo:** o aviso de obra sem Sienge leva a "Orçamento do Sienge" (`#sienge-title`), que é
onde a ligação se faz na tela; a tabela não mostra o e-mail embaixo de cada nome (só nome e perfil); o perfil sai pelo
tipo de usuário (Administrador, Engenheiro, Consulta...). **Limite dos dashboards:** obra sem nenhum diário no período
filtrado não tem bloco de diário, e por isso não mostra os responsáveis no Dashboard geral nem no da obra; a Claudia
responde por ela mesmo assim.

### Validação

- Testes novos: `tests/daily-reminder.test.ts` (7), `tests/daily-reminder-scheduler.test.ts` (15),
  `tests/daily-reminder-email.test.ts` (8), `tests/daily-responsibles.test.ts` (17) e
  `tests/agent-daily-report.test.ts` (6), além dos testes da Claudia, dos dashboards e da exclusão de obra
  (`tests/delete-work.test.ts` confere que os responsáveis saem com a obra).
- Sequência da CI completa no ramo: `verify:portal-kit`, `typecheck`, `lint` (0 erros), `format:check`, `npm test`
  (3030 de 3030), `validate:migrations`, `build` e `CI=1 npm run test:e2e` (12 de 12).
- Tela no navegador com dados simulados (Supabase falso e as rotas respondidas pelo domínio real), em 1440 px e
  390 px: a seção aparece depois do Sienge; ligar uma pessoa grava e mostra quem marcou e quando, e o contador sobe;
  quem não tem o 3.4 ou é Consulta fica apagado com o motivo; obra sem Sienge mostra o aviso e trava as marcações;
  perfil Consulta vê a nota e os botões travados; tabela indisponível (sem a 0082) mostra o aviso; em feriado a
  linha "Hoje" some. No alto do Diário aparecem "Responsáveis: ... · lembrete às 10h e às 15h · mudar em
  Configurações" e a variante "Ninguém recebe o lembrete do diário". Em 390 px a tabela rola na horizontal.
- **Não conferido:** tela logada com o banco real e o e-mail real na caixa (dependem da publicação).

### Pendências

- [x] Aplicar a 0082 no `takt-hub` (feito em 20/12/2026, com o OK do usuário).
- [ ] Marcar os responsáveis de cada obra (tarefa das equipes, na tela).
- [ ] Conferir o primeiro lembrete real das 10h e das 15h.

## Empresa sem ligação com o Sienge: sugerir, avisar e confirmar, com o coringa (14/12/2026)

**Situação:** publicado como **V1.35.1** em 15/12/2026, no ar em `1063f4853e17` junto com a V1.36.1 (custos, de
outra sessão; o commit da V1.35.1 sozinha, `7bf328f81952`, não foi ao ar porque um teste do agendador falhava no
CI). A migração `0077_diario_sem_ligacao.sql` foi **aplicada no `takt-hub` em 15/12/2026**, antes da publicação
(tabela com RLS e grant só para `service_role`, conferidos no catálogo). A permissão "Aviso de empresa sem ligação com o Sienge" foi marcada só para o usuário (Bruno), a pedido
dele. Ainda sem uso logado.

### De onde veio

E-mail do Gabriel Andrade (BLT, 14/12/2026): "em alguns dias o Sienge não está puxando o efetivo da obra". No
diário de 07/12 do Blentt (nº 537) o Obra 360 tinha 46 pessoas e o Sienge recebeu 22: 15 de empresas com nome
diferente do tipo de equipe (a lista de presença passou a trazer os nomes do portal: "GMO", "ESS Pinturas LTDA",
"L. L. S. CONSTRUCAO CIVIL LTDA (LLS)"), 5 de empresas sem tipo de equipe no Sienge (IMPERMAD, LIMA) e 4 que entraram
na lista da **manhã**, alterada às 15h49, depois do envio das 14h42. O mesmo em todos os diários de 02 a 14/12
(534 a 542, com 18 a 25 pessoas a menos). A tela só avisava e deixava enviar.

**Feito no banco em 14/12/2026, a pedido do usuário:** os 10 nomes ligados à mão em `sienge_crew_links` (conta
`atr`): GMO → 30 GMO CONSTRUÇÃO; ESS e ESS Pinturas LTDA → 25 ESS PINTURAS; L. L. S. … (LLS) → 54 LLS; RC → 26 RC
CONTRUÇÕES; ROSA CONSTRUTORA → 55 ROSA; JWS e JWS ENGENHARIA LTDA → 28 JWS ENGENHARIA; LF Furação → 12 LF FURAÇÕES;
HOTFLOOR SISTEMAS DE CLIMAT E AUTOM LTDA → 20 HOTFLOOR. Conferido com `resolveCrewLink`: de 01 a 14/12, de 87% a 94%
do efetivo do Blentt passaria a seguir; só IMPERMAD e LIMA ficam de fora (não há tipo de equipe delas). Os
diários já enviados não foram mexidos. Dois nomes no mesmo tipo somam numa linha só (o envio agrupa por código).

**15/12/2026:** mais duas ligações pelas sugestões, depois que alguém criou os tipos no Sienge: OLIVEIRA CAMPOS → 56
OLIVEIRA E CAMPOS e MRS - LIMPEZAS LTDA (Dois Irmãos) → 59 MRS LIMPEZA. IMPERMAD passou a seguir pelo nome igual (58
IMPERMAD). LIMA e FIORESE continuam sem tipo de equipe parecido: vão para o coringa quando ele existir.

O modelo de UX (página publicada em 14/12/2026, 14 regras numeradas) foi aprovado com o coringa: "em último caso
precisamos ter uma empresa coringa".

### O que muda

1. **Sugestão de ligação** (`suggestCrewTypes`, `src/domain/sienge-crew-match.ts`): em "Ligações com o Sienge",
   cada empresa (ou função) sem ligação mostra os tipos de equipe (ou insumos) parecidos, no máximo 3, com o motivo:
   sigla entre parênteses (… (LLS) → LLS), nome igual sem a razão social (ESS Pinturas LTDA → ESS PINTURAS), começo
   igual palavra a palavra (GMO → GMO CONSTRUÇÃO; ROSA CONSTRUTORA → ROSA) ou primeira palavra igual, de duas letras
   ou mais (LF Furação → LF FURAÇÕES). Nunca liga sozinha: "Confirmar" grava a ligação de sempre (`link_company`).
   Com os 10 nomes do Blentt, a sugestão dá exatamente as 8 ligações feitas à mão; IMPERMAD e LIMA não têm parecido
   (ROCHA IMPERMEABILIZAÇÕES é outra empresa). O coringa nunca é sugerido.
2. **Quem vale** (`resolveCrewRoute`, `src/domain/sienge-daily-report.ts`): 1º a ligação feita à mão; 2º o nome
   igual; 3º o coringa. Ligação inválida (insumo fora da lista de mão de obra, 08/12/2026) continua bloqueando e não
   cai no coringa.
3. **Coringa:** um tipo de equipe (na Dreamis, insumo de mão de obra) por conta do Sienge, escolhido pelo
   administrador no fim da seção Empresas. Fica em `sienge_crew_links` como uma ligação com a chave `*coringa`
   (`WILDCARD_CREW_KEY`): sem tabela nova, e a ligação de sempre (`link_company` com a empresa `*coringa`) grava e
   desfaz. Nenhum nome da lista de presença vira essa chave (a chave é o nome sem acento e minúsculo, e
   `resolveCrewLink` recusa a chave reservada). Coringa desativado no Sienge (ou, na Dreamis, fora do orçamento da
   obra) não vale: com a lista do Sienge carregada, `wildcardOption` diz `valid: false`, a mão de obra fica de fora e
   a conferência avisa. O envio soma no coringa e acrescenta às observações do diário
   `Mão de obra no coringa OUTRAS EMPRESAS: IMPERMAD 2, LIMA 3.` (`wildcardNotesLine`): a linha de mão de obra do
   Sienge só tem tipo, quantidade e vínculo, e sem isso ninguém saberia quem foi no coringa. **O Sienge da ATR não
   tinha tipo genérico ativo em 14/12/2026** (o 33 "EMPRESAS (MEI)" está inativo): a recomendação ao usuário foi criar
   lá "OUTRAS EMPRESAS" e escolher como coringa. A API que usamos só lê os tipos de equipe.
4. **Confirmação no envio:** `buildSiengeDailyReport` devolve também `lines` (cada empresa, o código e por onde vai:
   `link`, `name`, `wildcard`, `excluded`), `wildcard` e `excluded`. Com alguém de fora (sem ligação, sem nome igual
   e sem coringa), a rota `POST /api/diario/enviar` só envia com `confirmExcluded: true` ("Enviar mesmo assim, sem
   estas N pessoas" na conferência); sem a marca, responde 400 com `excludedConfirmMessage`. O diário não fica
   bloqueado. Os avisos de quem fica de fora passaram a trazer as pessoas ("IMPERMAD 2, LIMA 3").
5. **Aviso ao administrador:** `GET /api/diario` traz `unlinked` (as empresas dos últimos 30 dias,
   `UNLINKED_LOOKBACK_DAYS`, sem ligação nem nome igual; o coringa não conta como ligação, porque é provisório), só
   com a obra ligada a um empreendimento e a lista do Sienge carregada. O topo do Diário mostra o aviso ao
   administrador (empresa, desde quando, pessoas·dia e "Ligar agora") e, a quem envia sem ser administrador, que o
   administrador foi avisado. O agendador do servidor mantém `sienge_unlinked_companies` (0077), que dá o número no
   item 3.4 do menu do administrador (`GET /api/diario/sem-ligacao`) e o e-mail diário a quem tem a permissão
   "Aviso de empresa sem ligação com o Sienge". Ligar a empresa tira a linha na hora (`clearUnlinkedCompany`).
6. **Hora das listas:** `GET /api/diario` traz `presence` (lista da manhã e da tarde do dia, pessoas e hora da última
   mudança, de `presence_lists`), e a conferência mostra.
7. **Lista mexida depois do envio:** o envio grava em `daily_reports.sent_crews` (0077) a mão de obra como foi;
   `GET /api/diario` traz `sentCrews` e `crewsChangedAt` (a última mudança na Folha do dia). Quando a Folha mudou
   depois do envio, o diário enviado diz quando e quantas pessoas a mais ou a menos, e aponta o caminho que já existe
   (o administrador exclui no Sienge e o diário volta a rascunho). Nada é reenviado sozinho.

### Na tela (`src/modules/diario/`)

- **Conferência** (`conference` em `diary-model.ts`, `diary-send.tsx`): cada empresa diz por onde vai (`via`): pela
  ligação ou pelo nome, nada a mais; "(vai no coringa)"; ou "(não segue: sem tipo de equipe)" ("sem insumo no Sienge"
  na Dreamis). A caixa de quem fica de fora (`excludedNotice`) traz pessoas, empresas e o total que sai ("O diário
  sai com 47 de 52"); o mesmo aviso sai da lista de avisos (`excludedWarning`), para não repetir os nomes. A linha
  "Lista de presença" mostra manhã e tarde, com pessoas e "alterada às" (`presenceLines`).
- **Enviar mesmo assim:** a marcação fica no diálogo do envio e vale só para aquele grupo (a chave muda quando muda
  quem fica de fora); sem ela o botão não envia. A API recebe `confirmExcluded` (`sendDiaryToSienge`).
- **Ligações com o Sienge** (painel `diario-ligacoes`): cada empresa sem ligação tem as sugestões com o motivo e
  "Confirmar", a lista completa como antes e, no fim da seção Empresas (ou Funções), o seletor do coringa, com o
  aviso quando o escolhido não vale. "Ligar agora", no aviso do topo, abre o painel já na linha da empresa.
- **Topo do Diário:** ao administrador, as empresas sem ligação (desde quando e pessoas·dia, `unlinkedAdminTitle` e
  `unlinkedAdminLine`); a quem envia sem ser administrador, o aviso curto (`unlinkedEditorText`), sem botão. A
  ligação feita no aparelho tira a empresa do aviso sem esperar a próxima leitura (`pendingUnlinked`).
- **Depois do envio:** o diário enviado diz quando a Folha mudou e quantas pessoas a mais ou a menos
  (`crewsChangedNotice`); com o envio e a mudança em dias diferentes, vai também a data. Se a composição ficou
  igual, não há aviso.
- **Menu:** o item 3.4 do administrador ganha o número de empresas sem ligação (`work-nav.tsx`, na lateral e na
  faixa do celular, lido de `GET /api/diario/sem-ligacao` com 10 s de cache). Sem a 0077, nada aparece.

### Agendador e e-mail (`src/infrastructure/sienge-unlinked-scheduler.ts`)

- Só em produção, iniciado por `src/instrumentation.ts` como o do resumo semanal: primeira volta 3 minutos depois
  de subir e depois a cada 30 minutos, de segunda a sábado, das 07:00 às 20:00 de Brasília. Desliga com
  `SIENGE_UNLINKED_DISABLED=1`. Sem a tabela da 0077, para na primeira volta e não tenta de novo.
- Cada obra ativa ligada a um empreendimento: as empresas dos últimos 30 dias sem ligação vão para
  `sienge_unlinked_companies` (`replaceUnlinkedForWork`). Obra cujo Sienge não respondeu fica como estava; obra que
  deixou de enviar (inativa ou sem empreendimento) tem as linhas apagadas.
- **Correção de 15/12/2026 (V1.36.2):** a primeira volta da produção gravou 83 linhas às 15h04 e o e-mail saiu às
  15h05; às 15h09 a tabela estava vazia. A causa provável é a homologação, que segue a imagem mais nova, usa o mesmo
  banco e não tem o Sienge: ela tratava toda obra como "deixou de enviar" e apagava as linhas. Agora a decisão é
  `unlinkedWorkAction`: só apaga pelo que está no banco (obra inativa ou sem empreendimento); conta do Sienge sem as
  variáveis no servidor = pula, sem tocar. E servidor sem nenhuma conta do Sienge não roda o ciclo (nem apaga, nem
  manda o e-mail com o endereço dele). Publicada em `913435ecdac6`: a produção regravou a lista às 15h28 (81 linhas)
  e ela continuou lá depois da volta da homologação; o e-mail do dia saiu uma vez só. Como a lista foi refeita, as
  linhas perderam a marca de avisadas: o e-mail do dia seguinte repete essas empresas uma vez.
- **E-mail** (`src/infrastructure/email/sienge-unlinked-email.ts`; desde a V1.37.2, de 16/12/2026, pela fila própria
  `outbound_emails` e a caixa aplicativo@atrincorporadora.com.br, ver [docs/email.md](email.md); antes, pelo molde
  `obra360.html` do Takt Hub): no máximo um por pessoa e por dia (chave `obra360.sienge_sem_ligacao:{dia}:{pessoa}`;
  na fila do Takt Hub era `obra360.sienge-sem-ligacao:…`, porque a fila própria só aceita `_` no tipo), com as
  empresas novas de todas as obras
  dela, para quem tem a permissão `diario-sem-ligacao-aviso` ("Aviso de empresa sem ligação com o Sienge", grupo
  Planejamento, só aviso) **e** a obra. A empresa fica avisada quando pelo menos uma pessoa recebeu: quem ganhar a
  permissão depois, no mesmo dia, não recebe aquela empresa por e-mail (vê no menu e no Diário). Empresa sem
  ninguém com a permissão fica pendente e vai a log, sem nome de empresa nem de pessoa.

### Nos dashboards

O quadro do Diário (3.4) na aba 0, no Dashboard geral, nos dois PDFs e no panorama da Claudia mostra "efetivo na
lista × efetivo no Sienge" nos diários enviados desde 14/12/2026 (os que têm `sent_crews`): quantos foram, quantos no
coringa, quantos de fora, as listas por empresa e as empresas sem ligação de hoje. Detalhes em `docs/dashboard.md`,
seção "Mão de obra no Sienge nos dashboards (14/12/2026)". Sem diário com a foto e sem empresa sem ligação, o quadro
fica como antes.

### Migração 0077 e ordem de publicação

`0077_diario_sem_ligacao.sql` só acrescenta (coluna `daily_reports.sent_crews` e tabela
`sienge_unlinked_companies`, RLS ligada e grant para `service_role`). O código funciona sem ela: sem a coluna o
envio não grava a foto e o aviso de lista mexida não conta pessoas; sem a tabela não há número no menu nem e-mail, e
o aviso do topo do Diário (calculado na hora) continua. Pode ser aplicada antes do deploy. O número 0076 é da fila de
e-mail pela caixa aplicativo@ (outro ramo, já aplicada).

### Validação

- `tests/sienge-coringa.test.ts` (novo): sugestão com os 10 nomes reais do Blentt e os tipos de equipe do Sienge da
  ATR de 14/12; coringa nunca sugerido; chave reservada; ordem ligação → nome → coringa; coringa desativado; corpo do
  envio com coringa (soma, observações, avisos, `lines`) e sem coringa (`excluded` e a mensagem da confirmação);
  resumo das empresas sem ligação (primeiro dia, pessoas·dia, modo por função).
- `tests/sienge-daily-report*.test.ts`: os textos de quem fica de fora agora trazem as pessoas.
- `tests/diary-coringa-ui.test.ts` (novo) e `tests/daily-report-model.test.ts`: conferência com `via`, caixa de quem
  fica de fora, linha das listas, avisos do topo e aviso de lista mexida depois do envio.
- `tests/sienge-unlinked-scheduler.test.ts` e `tests/sienge-unlinked-email.test.ts` (novos): janela de horário,
  bloqueios do agendador, destinatários (permissão e obra), um e-mail por pessoa e por dia.
- `tests/daily-report-accounts-db.test.ts`: ligar a empresa apaga a linha dela em `sienge_unlinked_companies`;
  `tests/delete-work.test.ts`: a exclusão da obra leva as linhas junto (`on delete cascade`).
- `npm run validate:migrations`: OK com a 0077.
- Sequência do CI no worktree em 14/12/2026: portal-kit, typecheck, lint (0 erros; os avisos são de arquivos que não
  mudaram), Prettier, `npm test` 2668 de 2668, build e e2e 12 de 12. Não foi visto logado nem medido o PDF da aba 0.

### Pendências

- Criar no Sienge da ATR o tipo de equipe coringa (sugestão: "OUTRAS EMPRESAS") e escolhê-lo em "Ligações com o
  Sienge"; cadastrar IMPERMAD e LIMA, se quiserem o nome próprio.
- Uso real logado; medir no Chromium o bloco novo do PDF da aba 0; conferir o primeiro e-mail do aviso.
- Fora desta etapa: o resumo semanal por e-mail não traz estes números; nem coluna no Comparativo do geral.

## Tauá pelo Sienge da Dreamis (05/12/2026)

**Situação:** V1.21.1, **publicada em 05/12/2026** em `dc6cdaaa1f07` (PR #14), a pedido do usuário antes das
variáveis estarem no servidor: sem elas a ATR segue normal e o Tauá mostra "Sienge da Dreamis não configurado".
Migrações **aplicadas** no `takt-hub` em 05/12/2026: a `0067_sienge_accounts.sql` antes da publicação e a
`0068_sienge_account_keys.sql` depois que a versão entrou no ar (chaves conferidas no catálogo). As variáveis
`SIENGE_DREAMIS_*` estão só no `.env.local` desta máquina: pedidas ao Thiago por e-mail em 05/12/2026 (nomes e
finalidade; os valores vão pelo usuário, à parte). O Thiago confirmou as variáveis no servidor em 06/12/2026, e o
Tauá foi configurado no mesmo dia (ver "Configuração do Tauá" abaixo).

O Tauá (obra da Takt) fica no **Sienge da Dreamis** (subdomínio `dreamis`, empreendimento 1 "(TAUÁ) - ENG"),
outra base do Sienge, com outro usuário de API, outra cota e outros códigos. Por isso ele ficou de fora do
diário em 24/11. O usuário de API `dreamis-planejamento-atr` foi criado em 05/12/2026 no Painel de Integrações
da Dreamis (permissões em `.env.example`).

### O que muda

- **Conta do Sienge por obra.** `work_settings.sienge_account` ('atr' ou 'dreamis'), escolhida pelo
  administrador em Configurações da obra, junto com o empreendimento. Todas as obras existentes ficam 'atr'.
  O diário fala com o Sienge da conta da obra: credencial, ritmo de chamadas (`novoContador(origem, conta)`) e
  memória de leitura separados por conta (`siengeScopedKey`), porque o empreendimento 1 e o tipo 3 existem nas
  duas bases com significados diferentes. Chamadas à Dreamis não entram no painel de consumo do Portal (que é
  da cota da ATR).
- **Mão de obra e equipamento por insumo (modo `resource`).** O Sienge da Dreamis só tem os 6 tipos de
  ocorrência; equipe e equipamento vão como **insumo do orçamento da obra** (`resourceId`, origem
  "resource"), como nos 127 diários que a equipe já fez à mão no Tauá. Na ATR segue tudo como antes (modo
  `type`: `crewTypeId` por empresa, `equipmentTypeId`). O modo sai de `SIENGE_DAILY_MODE` em
  `src/domain/sienge-account.ts`.
  - A mão de obra vai **por função**, somando as empresas: cada função da lista de presença vira o insumo de
    mão de obra de mesmo nome (Pedreiro → 2, Carpinteiro → 3, Armador → 4, Engenheiro → 9). Função sem nome
    igual precisa da ligação do administrador ("Funções", em "Ligações com o Sienge"), guardada em
    `sienge_crew_links` com a conta 'dreamis' (`company_key` = função normalizada, `crew_type_id` = insumo).
  - Própria × terceira: ATR, Takt e Dreamis ("DREAMIS ALBERTO FOLLONI SPE") são mão de obra direta
    (`isDailyOwnCompany`, só no diário; a Dreamis não entrou em `isOwnCompany`, que a trocaria por "ATR" na
    lista de presença). Função que junta própria e terceira vai como terceira, a mesma regra da ATR.
  - **Listas do diário** (`listDailyResources`): o orçamento inteiro (`GET
    /building-cost-estimations/1/resources`, 3.526 insumos em 18 páginas, sem filtro por categoria na API) e
    os 8 diários mais recentes da obra. Cada lista traz primeiro os insumos já usados nos diários (os mais
    usados antes) e depois os da categoria (`LABOR` para mão de obra, `EQUIPMENT` para equipamento), porque a
    equipe usa insumos de outras categorias: "Operador de maquinário" e "Laboratorista" são `OTHER`, e
    "Perfuratriz para tirante" é `MATERIAL`. Nome repetido ("Ajudante" por hora, 38, e por dia, 5551) leva o
    código no rótulo e não casa sozinho. A lista vale 3 horas na memória; a primeira abertura do diário do
    Tauá em cada período faz cerca de 27 chamadas à Dreamis.
- **Login do Sienge por conta.** O da ATR continua em `profiles.sienge_user_code`; os das outras contas ficam
  em `profiles.sienge_user_codes` (`{"dreamis": "ALICE.TAKT"}`). A conferência do login (`usuario-sienge`
  com `workId`) procura no Sienge da obra aberta.
- **Conta gravada no diário.** O envio grava `daily_reports.sienge_account` antes de criar o diário no
  Sienge; as fotos e a reabertura usam a conta do diário, não a da obra (que pode mudar depois).

### Migrações 0067 e 0068 e ordem de publicação

Divididas como pede o PUBLICAR.md (migração que tira restrição vai numa segunda etapa):

- `0067_sienge_accounts.sql` **só acrescenta**: a conta (padrão 'atr') em `work_settings`, `daily_reports`,
  `sienge_crew_links` e `stock_items`, e `profiles.sienge_user_codes`. Vale com a versão no ar e com a nova:
  aplicada **antes** de publicar.
- `0068_sienge_account_keys.sql` **troca restrições**: a chave de `sienge_crew_links` passa a (conta, empresa)
  e as únicas do estoque a (conta, insumo) e (conta, código). A versão anterior grava o estoque por
  `on conflict (sienge_resource_id)`, que deixa de existir: aplicada **depois** que a versão nova estiver no ar.

O código novo funciona nos três estados do banco: sem a 0067, tudo é ATR e a Dreamis pede as migrações; com a
0067 e sem a 0068, a ATR grava pelas chaves antigas (o `on conflict` novo volta 42P10 e o código refaz pelo
antigo) e as gravações da Dreamis (ligação de função, cadastro de insumos) pedem a 0068; com as duas, tudo por
conta.

### Validação

- Formato confirmado com um **diário de teste no Tauá** em 05/12/2026 (nº 151, data 29/11, autorizado pelo
  usuário): o Sienge aceitou `crews[].resourceId` com `assignment` (Pedreiro direta, Carpinteiro terceira),
  `equipments[].resourceId` (7088 Perfuratriz), atividade com `siteId` 5 e foto com `locationId` 5 (o mesmo
  caminho de EXIF e Latin-1 da ATR). Excluído em seguida; conferido que a data ficou sem diário.
- Leituras na Dreamis (só GET): 127 diários do Tauá de junho a dezembro, feitos à mão por ALICE.TAKT e por
  `08062026`; nenhum dos 60 mais recentes repete o mesmo insumo de mão de obra; 5 locais; 40 usuários.
- Testes automáticos novos em `tests/sienge-daily-report-dreamis.test.ts` (corpo por insumo, ligação por
  função, mão de obra direta da Dreamis, listas com os usados primeiro e o código nos repetidos, chamadas e
  memória por conta, leitura única para pedidos simultâneos); os testes do diário da ATR passam sem mudança
  de comportamento.
- **Não validado:** a tela publicada no Tauá, o envio pela tela à Dreamis e o tempo da primeira abertura.

### Configuração do Tauá (06/12/2026)

- **Obra:** conta Dreamis, empreendimento 1 "(TAUÁ) - ENG", gravada direto no `work_settings` (a extensão do
  Chrome tinha caído; a tela grava o mesmo). Em produção, Configurações mostra "Ligada ao empreendimento 1 do
  Sienge da Dreamis", e o diário abre no modo insumo, com 329 insumos de mão de obra e os 5 locais do Sienge.
- **Locais** (`lob_locals.sienge_site_id`), **todos os 37 ligados**:
  - Contenção e Infra → 2 Infraestrutura; Subsolo 1 → 4 Subsolo 1; TA - Térreo, TB - Térreo e Térreo - Externo
    → 5 Térreo.
  - Os outros 32 não existiam no Sienge. A pedido do usuário, foram criados em 06/12/2026 na tela "Cadastro de
    Locais da Obra" do Sienge da Dreamis (Engenharia > Apoio > Locais, obra 1), com o mesmo nome do Obra 360.
    São os códigos 6 a 37, e "TB - Barrrilete" foi criado como "TB - Barrilete" (31). Depois foram ligados pelo
    nome.
  - A API pública do Sienge só lê locais (`GET /sites`): criar é pela tela.
  - Os locais 1 Demolição e 3 Subsolo 2 do Sienge não têm local correspondente no Obra 360.
- **Funções** (`sienge_crew_links`, conta dreamis, 22 ligações), pelos insumos que a equipe usa nos diários feitos
  à mão no Sienge da Dreamis:
  - Carpinteiro → 3; Operador e Operador de maquinas → 5502 Operador de maquinário; Engenheiro e Engenheiro civil
    → 9; Mestre e Mestre de obra → 11 Mestre Geral; Servente e Ajudante / Servente → 5529 Servente.
  - Almoxarife → 1151 Apontador / Almoxarife; Ajudante → 5551 Ajudante (dia: a maioria é terceiro, CJK);
    Armador → 4; Estagiário → 5716 Estagiaria; Encarregado → 1156 Encarregado Turma.
  - Bombista → 5550; Laboratorista → 5579; Auxiliar de bombista → 5581 Ajudante de Bombista; TST → 5603
    Técnico de Segurança; Engenheira de Segurança → 5604; Pedreiro → 2.
  - Operador de perfuratriz → 5582 Mão de obra para Furação dos Tirantes; Topógrafo → 5507.
  - Sem ligação: Aux Suprimentos e Gestora Suprimentos (3 lançamentos ao todo, sem insumo evidente). Aparecem
    como "não segue" se voltarem.
  - Os insumos 5579 e 5581 são de categoria OTHER e não entram na lista enquanto não forem usados nos diários
    recentes. A ligação vale assim mesmo, e o Sienge já os aceitou em diários feitos à mão.
- **Acesso:** Diário (2.4) e Estoque (2.5) liberados a Alice, Antoni e Gustavo pelo comando `set_access_batch`.
  O Gabriel da Takt (gabriel@taktengenharia.com.br) tem login, mas não tem perfil no Obra 360.
- **Estoque:** "Importar do Sienge" pela rota de produção em 06/12/2026 trouxe 1.675 materiais da Dreamis. A
  posição lê o centro de custo 1, com 145 saldos, e a saída usa o tipo "Consumo" (REQ).

### Pendências

- Cada pessoa liga o próprio login da Dreamis no aviso do diário. O sistema não deixa ligar o de outra pessoa.
  Logins vistos nos diários feitos à mão: ALICE.TAKT e 08062026; no cadastro: GUSTAVOTAKT, ENGENHARIA01 e
  ATR.GERAL.
- Primeiro envio real pela tela ao Sienge da Dreamis e primeira saída de estoque lançada lá.
- Local novo no Obra 360 precisa ser criado também no Sienge da Dreamis (pela tela) e ligado.
- E-mail com a novidade e o passo a passo enviado em 06/12/2026 a Gabriel, Antoni, Gustavo e Alice (Takt).
- Perfil e acesso do Gabriel da Takt, se o usuário quiser.

## Modo da mão de obra por obra: Brizz por função (08/12/2026)

**Situação:** implementado em 08/12/2026 (V1.23.1, commit `613e1ea3b712` no `main`; a data da versão passou a 09/12, dia
da publicação). A migração `0070_sienge_daily_mode.sql` foi **aplicada no `takt-hub` em 09/12/2026** (pooler, numa
transação, a pedido do usuário; coluna, check, grant de `service_role` e leitura REST conferidos). Publicação e
configuração do Brizz na seção "Validação e configuração" abaixo.

### De onde veio

Dois retornos no mesmo dia, 08/12/2026:

- **Tauá (Alice, Takt), no grupo da obra:** "O diário não foi enviado. O insumo Operador de maquinário não é do
  tipo esperado." É a `clientMessage` do Sienge, repassada pela tela. A função "Operador de maquinas" estava
  ligada ao insumo **5502 "Operador de maquinário"**, de categoria **OTHER** (grupo 04.001 Verbas): a tela do
  Sienge aceita qualquer insumo na mão de obra do diário (a equipe usava o 5502 à mão), mas **a API exige
  categoria LABOR em `crews[]`**. O Sienge não deixa mover um insumo para um grupo de outro tipo ("Nenhum
  registro encontrado"), então o usuário criou o insumo **7089 "Operador de maquinário"**, de mão de obra, no
  orçamento do Tauá. Os insumos 5579 Laboratorista e 5581 Ajudante de Bombista continuam OTHER (ligados a
  Laboratorista e Auxiliar de bombista) e vão dar o mesmo bloqueio se essas funções voltarem à lista.
- **Brizz (Wilmar, ATR), vídeo pelo WhatsApp:** o diário nº 119, enviado pelo Obra 360, saiu só com "ATR × 3"
  na mão de obra. A conta da ATR mandava a mão de obra por empresa (tipo de equipe), e Madri, Trento e
  Argailha não têm tipo de equipe nem ligação; já os diários que o Wilmar faz à mão (nº 107 a 118) vão **por
  insumo** do orçamento (Pessoal / Carpinteiro 1637, Pessoal / Servente I 1657, Pessoal / Mestre de Obra 1652,
  Pessoal / Almoxarife 1617, Pessoal / Mestre Geral 1653, Pessoal / Engenheiro Residente 1644, Serviço de
  Montagem de Armaduras 1563), com o equipamento por **tipo** (ESCAVADEIRA 2, MARTELETE 3, BOMBA DE SUCÇÃO 4).
  O orçamento do Brizz tem 415 insumos LABOR e nenhum EQUIPMENT. Opção escolhida pelo usuário: o modo da mão
  de obra passa a ser **por obra**, e o Brizz vai por função, como o Tauá.

### O que mudou

- **`work_settings.sienge_daily_mode`** (migração 0070): `'type'`, `'resource'` ou nulo = padrão da conta
  (`SIENGE_DAILY_MODE`: ATR `type`, Dreamis `resource`). Resolvido em `siengeCrewMode(conta, escolha)` e lido
  junto com a ligação da obra (`loadSiengeLink().crewMode`), com degraus para a coluna ausente (sem a 0070 o
  modo é o da conta; sem a 0067, ATR).
- **Só a mão de obra muda.** O equipamento segue o padrão da conta (`siengeEquipmentMode`): tipo de equipamento
  na ATR, insumo na Dreamis. `DailySupport` ganhou `equipmentMode` (opcional, para o pacote antigo guardado no
  aparelho, que então usa `dailyMode` para os dois, como era), e `buildSiengeDailyReport` monta `crews[]` por
  `dailyMode` e `equipments[]` por `equipmentMode`. A API aceita `crews[].resourceId` com
  `equipments[].equipmentTypeId` no mesmo diário: são listas independentes (é o que os diários do Wilmar têm).
- **Listas** (`loadSiengeLists`): obra da ATR por função lê os tipos (ocorrência e equipamento) **e** os insumos
  do orçamento (`listDailyResources`, 3 h de memória por conta e empreendimento); a rota de envio idem.
- **Configurações da obra → Orçamento do Sienge:** com a obra ligada, o administrador escolhe "Mão de obra no
  Diário de Obra (2.4)": padrão da conta, por empresa ou por função; todos veem o modo em vigor. Rota
  `PUT /api/work-settings` com `siengeDailyMode` (só admin; sem a 0070 responde a mensagem da migração).
- **Casamento pelo nome sem o grupo "Pessoal /"** (`crewOptionKey`): "Pedreiro" casa com "Pessoal / Pedreiro".
  Só esse prefixo, de propósito: tirar qualquer "grupo / " faria nomes de serviço casarem com função por
  acidente. Nome repetido continua levando o código e sem casar sozinho (os dois "Pessoal / Carpinteiro" do
  Brizz, 1637 e 1638).
- **Só LABOR na lista de mão de obra** (`normalizeDailyResources`): os insumos usados nos diários recentes
  continuam primeiro, mas só os que estão no orçamento com categoria LABOR. O 5502 sai da lista do Tauá. No
  equipamento nada mudou (os usados entram mesmo de outra categoria: a equipe do Tauá usa a Perfuratriz para
  tirante, que é MATERIAL, e a API aceitou insumo fora de EQUIPMENT no diário de teste nº 151).
- **Ligação inválida bloqueia** (`resolveCrewLink`): no modo por função, com a lista carregada, função ligada
  à mão a um código que não está na lista (insumo que não é de mão de obra ou que saiu do orçamento) **para o
  envio** com a frase "Função ligada a um insumo que o Sienge não aceita como mão de obra (…): Operador de
  maquinas → cód. 5502. O administrador troca a ligação em "Ligações com o Sienge", seção Funções." A seção
  Funções mostra a ligação marcada (opção "Cód. 5502 (não é mão de obra do orçamento: troque)", borda de aviso)
  e conta como pendente. Lista vazia (Sienge fora) não invalida nada; no modo por empresa nada mudou. Função
  sem ligação nenhuma continua só aviso, como antes.
- **As ligações função → insumo da ATR** ficam em `sienge_crew_links` com a conta `atr`, ao lado das ligações
  empresa → tipo de equipe. A chave é o nome normalizado; empresa e função com o mesmo nome na mesma conta
  seria o único conflito, e não acontece na prática. Uma ligação de função vale para todas as obras da ATR que
  forem por função: o insumo tem de estar no orçamento da obra, senão a ligação aparece como inválida lá.
- **Tauá:** as funções "Operador de maquinas" e "Operador" foram religadas ao **7089** pela tela do diário
  (`sienge_crew_links`, conta dreamis), em 08/12/2026, antes da publicação. O diário que falhou é o de **05/12**
  (sexta; a Alice tentou em 08/12), ainda rascunho com o erro gravado em `last_error`.

### Validação e configuração

- Testes: `tests/sienge-daily-mode.test.ts` (ligação da obra nos três estados do banco; listas da ATR por função,
  por empresa e da Dreamis), `tests/sienge-daily-report-dreamis.test.ts` (modo por obra, casamento sem o grupo,
  crews por insumo com equipamento por tipo, ligação inválida bloqueando e a lista só com LABOR) e
  `tests/sienge-accounts.test.ts` (rota de Configurações: gravar, ler, nulo, inválido, não admin, antes da 0070).
- **Publicada em 09/12/2026** como V1.23.1, commit `f5a5fc836a27` (CI e Imagem verdes; `ver` conferido antes: no ar
  4bde3e93baf6, ancestral do novo). A lateral mostrou "Versão V1.23.1, publicada em 09/12/2026" logo depois.
- **Brizz configurado em 09/12/2026**, logo após a publicação, pela tela publicada (conferência da tela nova):
  - Configurações da obra → Orçamento do Sienge → "Mão de obra no Diário de Obra (2.4)" = **Por função**; a tela
    passou a dizer "Diário de Obra: a mão de obra vai ao Sienge por função, com os insumos de mão de obra do
    orçamento da obra".
  - O diário de 08/12 abriu com a seção **Funções** e os 415 insumos de mão de obra do orçamento do Brizz (ATR), lidos
    pelo `listDailyResources` na conta ATR, com os tipos de equipamento da ATR nos equipamentos.
  - Ligações gravadas (`sienge_crew_links`, conta atr, pelo comando `link_company`): Carpinteiro → 1637 Pessoal /
    Carpinteiro; Servente e Ajudante / Servente → 1657 Pessoal / Servente I; Mestre e Encarregado → 1652 Pessoal / Mestre de Obra;
    Engenheiro e Engenheiro civil → 1644 Pessoal / Engenheiro Residente; Armador → 1563 Serviço de Montagem de
    Armaduras para Estacas e Fundações; Meio oficial → 1657 Servente I; Técnico em Edf → 1653 Pessoal / Mestre Geral.
    Pedreiro → 1655 e Almoxarife → 1617 casam sozinhos pelo nome sem o grupo.
  - As ligações seguem os 11 diários feitos à mão pelo Wilmar (nº 107 a 117, 23/11 a 04/12) comparados com a lista
    de presença dos mesmos dias: Trento Servente + Meio Oficial = "Servente I" (3 de 4 dias batem), o Mestre /
    Encarregado da Trento = "Mestre de Obra" (terceiro), o Técnico em Edf da ATR = "Mestre Geral" (próprio), a
    Madri inteira (Armador + Encarregado) = "Armaduras" (no Obra 360 o Encarregado da Madri vai como Mestre de
    Obra, por ser por função). O Encarregado tinha sido ligado primeiro ao 1643 Encarregado Obra, insumo que o
    Wilmar nunca usou, e foi trocado.
  - Trainee de produção civil → 1645 Pessoal / Estagiário de Engenharia (escolha do usuário, 09/12/2026).
  - **Sem ligação, de propósito:** Operador e Operador de maquinas (Argailha), que o Wilmar não lança como mão de
    obra (a perfuração da Argailha entra pelos equipamentos). Aparecem como "não segue" na conferência.
- **Diário nº 119 do Brizz refeito em 09/12/2026** (a pedido do usuário, pela tela publicada): "Excluir do Sienge e
  reabrir" tirou o 119 do Sienge e devolveu o rascunho com as 4 fotos pendentes; "Enviar ao Sienge" criou o
  **nº 120**, o primeiro envio real por função na conta da ATR. Conferido pela API do Sienge (`GET
  /construction-daily-report/40/120`): 8 linhas de mão de obra por `resourceId` (Pedreiro 1, Carpinteiro 3,
  Servente I 2, Mestre de Obra 2, Armaduras 2, Estagiário de Engenharia 1, Engenheiro Residente 1, Almoxarife 1 =
  13 pessoas; o Operador de maquinas da Argailha não foi, como previsto), 3 equipamentos por tipo (bomba de sucção,
  escavadeira, martelete) e 4 anexos, sem duplicata. Responsável BRUNOLS (quem reenviou).
- **Foto que falhou no envio:** a 4ª foto (Lastro de brita B15+16, 2 MB no máximo) voltou duas vezes com "Falha na
  comunicação com o servidor" (a tela enviando e depois "Enviar fotos pendentes"); isso é resposta que não é JSON
  da API, ou seja, veio do proxy (Cloudflare/servidor da ATR), não do Sienge. A terceira chamada a
  `POST /api/diario/enviar/foto`, feita direto, entrou em segundos e a foto ficou "No Sienge". Fica como ponto de
  atenção: se repetir com outras obras, ver o tempo do anexo no proxy (a rota tem `maxDuration` 120 s) e o log do
  servidor.
- E-mail enviado ao Wilmar em 09/12/2026 (conta do usuário): o que mudou, as ligações função → insumo, o Operador
  de propósito sem ligação, o 119 refeito como 120 (responsável BRUNOLS só nesse) e o que fazer quando aparecer
  função nova sem ligação.
- **Tauá, conferido em 09/12/2026:** a Alice não reenviou; o diário de 05/12 segue rascunho com o erro. Pela API
  da tela (`GET /api/diario`), as 9 funções da lista de presença do dia (10 pessoas) resolvem para insumos LABOR
  válidos da Dreamis (Operador de maquinas → 7089), ou seja, o reenvio passa. O usuário não pode reenviar por ela:
  o perfil dele não tem usuário do Sienge da Dreamis ligado ("Ligue seu usuário do Sienge" bloqueia o envio).
  Falta só a Alice clicar em "Enviar ao Sienge" no diário de 05/12.

## Mão de obra só da lista de presença (04/12/2026)

**Situação:** V1.18.1, no ar desde 04/12/2026 dentro da V1.19.1 (`c3f30b4a66e0`), que outra sessão publicou por cima do commit da V1.18.1 (`c2dc38fe06c8`), junto com a mudança do Histograma que tira o lançamento em massa do efetivo. Sem
migração. Comunicado enviado em 04/12/2026.

Pedido do usuário em 04/12/2026: "ligar ao diário de obra o histograma obrigando a importação por lá". Junto,
o Histograma (2.2, hoje 3.2) passou a aceitar efetivo **só pela lista de presença** copiada (com avulsos); a Folha do
dia virou leitura (ver `docs/histograma.md`).

**Comportamento entregue:**

1. A seção **Mão de obra** do diário (tela logada e modo de campo, que usam o mesmo `DiaryEditor`) é **só
   leitura**: mostra o efetivo do dia lido do histograma, por empresa e função, com os totais Próprio,
   Empreiteiros e Empresas. Saíram os campos de empresa, função e quantidade, o "+ Equipe", o remover e o
   "Repetir o último dia".
2. A seção traz o link **"Abrir a lista de presença de DD/MM"**, para `/obras/{obraId}/histograma?dia=AAAA-MM-DD`.
   Dia sem equipe mostra o aviso de que a lista do dia ainda não foi copiada e de que, sem mão de obra, o
   diário não vai ao Sienge. Dia aberto sem sinal e nunca lido mostra que a mão de obra aparece quando o
   sinal voltar.
3. **O envio ao Sienge exige mão de obra no dia.** `POST /api/diario/enviar` lê o histograma do dia antes de
   tudo e, sem equipe, responde 400 com "Monte e copie a lista de presença de DD/MM no Histograma (3.2) antes
   de enviar: a mão de obra do diário vem de lá." (`dailyCrewsBlocking` em `src/domain/daily-report.ts`). A
   tela usa o mesmo texto: ele entra primeiro nos bloqueios da conferência, com o link para a lista; o botão
   "Enviar ao Sienge" fica desabilitado, com o motivo também na barra de baixo (que aparece no celular, onde
   o painel da conferência fica escondido), e o atalho "Mão de obra" fica vermelho.
4. **O diário não grava mais no histograma.** O comando `save_report` não tem mais `crews`; um aparelho com
   fila anterior a 04/12 ainda pode mandar o campo, e a leitura do comando o descarta em silêncio, sem
   recusar (recusar perderia o texto do rascunho que vem junto). O planejador não monta mais acerto do
   histograma, `loadDailyPlanData` deixou de ler o histograma e o cadastro de empreiteiros, e
   `applyDailyMutation` não grava em `headcount_entries`. A gravação do rascunho devolve a mão de obra do dia
   como está no histograma (`loadHeadcountRange` do dia; se essa leitura falhar, a gravação vale e a
   resposta vem sem `crews`).
5. **Aparelho com rascunho antigo:** a operação `save` guardada no IndexedDB pode ter `crews`; ela é lida sem
   erro, o campo não entra no comando e a tela mostra sempre a mão de obra do histograma. O pacote de apoio
   do modo de campo não guarda mais o "último efetivo" (só servia para o "Repetir o último dia").
   `GET /api/diario` não manda mais `lastCrews`.

**Decisões:**

- A regra de bloqueio olha a mão de obra do histograma no dia, não se houve lista copiada: dias antigos,
  lançados na Folha do dia antes de 04/12, continuam podendo ser enviados.
- `DailySupport.companies` e `roles` (sugestões dos campos que saíram) continuam vindo de
  `src/infrastructure/daily-report-support.ts`, sem uso na tela; ficaram para não mexer fora do módulo nesta
  entrega.
- Nenhuma ferramenta da Claudia descrevia a mão de obra do diário como editável; o manual
  (`src/modules/agente/manual/diario.ts`), o tour e a ajuda "Como funciona" foram atualizados.

**Validações feitas (04/12/2026):** `tsc --noEmit` sem erro no projeto inteiro; ESLint e Prettier limpos nos
arquivos do diário; `node --import tsx --test` em `tests/daily-report.test.ts`,
`tests/daily-report-model.test.ts`, `tests/sienge-daily-report.test.ts` e
`tests/sienge-daily-report-client.test.ts`: 69 de 69. Testes novos: o comando com `crews` de fila antiga é
lido sem o campo e grava o rascunho sem tocar o histograma; operação antiga do aparelho com `crews` não leva
o campo ao comando e a tela mostra a mão de obra do histograma; a regra de envio recusa dia sem equipe (e
linha com zero pessoas) e passa com equipe; a conferência põe a falta de mão de obra em primeiro nos
bloqueios. A rota de envio em si não tem teste automático (depende do Supabase e do Sienge): ela usa a mesma
função testada.

**Pendências:** conferir na tela logada e no celular (diário sem lista copiada, link para a lista, botão
desabilitado, rascunho antigo no aparelho). As capturas com dados fictícios de 04/12 mostraram a seção só leitura,
o link e o botão desabilitado com o motivo.

## O que a tela faz

`/obras/{obraId}/diario`, grupo **3 · Controles de obra** do menu, item **3.4 · Diário de Obra**. O modo de
campo fica em `/campo/diario` e funciona sem sinal: o rascunho e as fotos ficam no aparelho e sobem para o
Obra 360 quando o sinal volta. Subir para o Obra 360 não é enviar ao Sienge.

- **Dia e situação:** um diário por obra e dia, em rascunho ou enviado (com o número do Sienge). A tela
  lista os diários dos 60 dias até a data.
- **Clima e jornada:** turnos manhã, tarde e noite, cada um com início, fim e clima (Aberto, Chuva leve,
  Chuva forte, Impraticável). O diário novo vem com manhã e tarde, na jornada do **último diário da obra**
  em cada turno (14/12/2026); sem diário anterior com o turno, vale a fixa: manhã 08:00–12:00, tarde
  13:00–17:00 e noite 18:00–22:00, a jornada que o Atmos lançava no Sienge. Índice pluviométrico em mm,
  opcional.
- **Atividades:** trazidas dos compromissos do curto prazo da semana ou avulsas, com local (Locais da
  obra), quantidade, unidade e observação.
- **Mão de obra:** as linhas do histograma do dia (empresa × função), só leitura desde 04/12/2026: vêm da
  lista de presença copiada no Histograma, com o link para a lista do dia.
- **Equipamentos:** tipo (lista do Sienge), quantidade e situação (Em uso, Parado, Quebrado). O botão
  **"Copiar anterior"** (14/12/2026) repete os equipamentos do último diário da obra que teve equipamento,
  com a quantidade e a situação.
- **Ocorrências:** tipo (lista do Sienge) e descrição.
- **Observações** e **fotos** com descrição e local. Foto que ganha local entra com **"Mostrar no
  Relatório Fotográfico"** marcada (14/12/2026); quem não quer a foto no relatório desmarca.
  *Leva de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`):* o arquivo da foto sobe antes da descrição, a foto
  nova herda o local da anterior e há o botão "Aplicar este local às fotos sem local"; a foto continua só entrando no
  diário depois de descrita ([Fotos que sobem antes da descrição, local herdado e conflito
  (22–23/12/2026)](#fotos-que-sobem-antes-da-descrição-local-herdado-e-conflito-2223122026)).
- **Conferência e envio:** a tela monta o mesmo corpo que o servidor vai enviar e mostra o que impede o
  envio e o que vai ficar de fora; o botão **"Enviar ao Sienge"** cria o diário e manda as fotos.
- **Ligações com o Sienge**, feitas na própria tela: o usuário do Sienge de quem preenche, o local da
  obra ↔ local do Sienge e a empresa do histograma ↔ tipo de equipe do Sienge.

## Decisões

1. **Envio por botão.** Nada sai sozinho para o Sienge: o diário fica em rascunho no Obra 360 até alguém
   clicar em "Enviar ao Sienge".
2. **Um diário por obra e dia** (`unique (work_id, report_date)`).
3. **A mão de obra é o histograma do dia.** O diário não guarda equipes: lê as mesmas linhas de
   `headcount_entries` da aba 2.2 (hoje 3.2). Até 03/12/2026 também gravava (um lançamento só, nas duas telas); desde
   04/12/2026 só lê, e o envio exige mão de obra no dia (ver "Mão de obra só da lista de presença").
4. **Ao Sienge a mão de obra vai por empresa**, somando as funções: uma linha por tipo de equipe do
   Sienge. A função fica só no Obra 360. ATR e Takt (`isOwnCompany`) vão como `DIRECT_LABOR`, as demais
   como `THIRD_PARTY`; um tipo que junte própria e terceira vai como terceira.
5. **Depois de enviado, o diário fica travado.** O Sienge não tem rota para corrigir clima, jornada,
   pluviométrico e observações. Corrigir é o administrador **excluir do Sienge e reabrir**: o diário volta
   a rascunho e, no novo envio, recebe outro número no Sienge.
6. **Foto nova pode entrar depois do envio**, porque o Sienge aceita anexo a qualquer momento. A foto que
   já foi ao Sienge não se edita.
7. **Foto sem local, ou com local ainda não ligado ao local do Sienge, não entra no Relatório Fotográfico
   do Sienge**: sobe como anexo comum. A tela avisa antes do envio.
8. **Acesso:** módulo liberado por pessoa (`diario` em `RESTRICTED_SECTIONS`; o admin marca em
   Configurações → Usuários → Módulos; desde 20/12/2026, pelas [classes de usuário](classes-usuario.md)). Quem tem o módulo e a obra preenche e envia; o papel consulta só
   lê (`canWriteDailyReport`); só o admin exclui do Sienge e reabre (`canAdminDailyReport`) e liga empresa
   a tipo de equipe.
9. **Ligações.** A obra precisa estar ligada ao empreendimento em Configurações da obra ("Orçamento do
   Sienge", já existente, migração 0057). O código de usuário do Sienge é de cada pessoa
   (`profiles.sienge_user_code`) e vai como responsável; **ligar é obrigatório para enviar** (ver a decisão
   13). O local da obra guarda o código do local do
   Sienge (`lob_locals.sienge_site_id`). A empresa ↔ tipo de equipe vale para todas as obras
   (`sienge_crew_links`) e é automática quando o nome é igual ao do tipo de equipe.
10. **Gravação com versão.** `version` sobe a cada gravação; o servidor recusa a de quem leu uma versão
    antiga, para duas pessoas no mesmo dia não se sobrescreverem.
11. **Fora do snapshot do planejamento**, como o histograma e a terminalidade: rotas próprias em
    `/api/diario`, e a falta das tabelas derruba só este módulo.
12. **O modo de campo fica fora do proxy** (`/campo/` é casca estática guardada pelo service worker, como
    o da terminalidade); quem autoriza são as APIs, que seguem o módulo.

13. **Cada pessoa liga o próprio usuário do Sienge, e sem ele não há envio** (pedido do usuário em
    24/11/2026, no modelo do sistema do Thiago, em que a pessoa liga o usuário do Sienge ao dela). A API
    pública do Sienge só aceita usuário de integração (criado no Painel de Integrações), então o Sienge
    registra esse usuário como quem cadastrou o diário ("SIENGEAPI") em todos os envios; o que identifica a
    pessoa é o **responsável** (`responsibleId`), que vai com o código ligado. Enquanto a pessoa não liga, o
    diário mostra no alto "Ligue seu usuário do Sienge", com "Sou eu: nome (código)" para os usuários ativos
    que parecem ser dela (`matchSiengeUsers`: o mesmo e-mail primeiro, depois o primeiro nome ou o e-mail). A
    conferência bloqueia o envio sem o código.
    **27/11/2026: o código é conferido no Sienge, como no formulário de compras** (pedido do Thiago). A pessoa
    digita, `POST /api/diario/usuario-sienge` procura o login em `GET /users` (`findSiengeUser`, lista inteira
    em duas páginas, uma hora em memória; não existe `GET /users/{id}`) e devolve se existe, se está ativo e o
    NOME do dono (`describeSiengeUser`). Só "Sim, sou eu" grava; o comando `set_sienge_user` confere de novo
    no servidor (ele pode ter ficado na fila do aparelho) e recusa login inexistente ou desativado. Não achar
    relê o Sienge (quem acabou de ganhar acesso), com trava de 60 s no processo; "Verificar de novo" força a
    releitura. O envio recusa o diário se o login ligado foi desativado depois. A lista de usuários não vai
    mais para a tela, e saiu a leitura dos diários do último ano (`listDailyResponsibles`, até 25 páginas).
    Contra varredura da lista: sem nome no cadastro, a confirmação mostra o e-mail mascarado ("y***@atr.com.br"),
    e cada pessoa faz no máximo 10 conferências a cada 10 minutos (memória do processo). Fazer o Sienge registrar a própria pessoa como quem cadastrou exigiria um usuário de integração
    por pessoa, criado pelo administrador do Sienge, com a senha de cada um guardada no Obra 360; não foi
    feito.

## Integração com o Sienge

Usa as mesmas variáveis do orçamento (`SIENGE_SUBDOMAIN`, `SIENGE_API_USER`, `SIENGE_API_PASSWORD`), que
passam a servir também para gravar. As chamadas contam no painel de consumo e as leituras de apoio ficam
10 minutos na memória do processo.

### Rotas usadas

| Chamada ao Sienge | Para quê | Situação em 24/11/2026 |
| --- | --- | --- |
| `GET /construction-daily-report` (lista, por empreendimento e datas) | achar o diário de um dia | liberada (leitura conferida) |
| `GET /construction-daily-report/{buildingId}/{id}` (detalhe) | usada nos testes; o código não a chama nesta etapa | liberada (leitura conferida) |
| `GET /construction-daily-report/types` | tipos de ocorrência (11), de equipe (57) e de equipamento (4) | liberada (leitura conferida) |
| `POST /construction-daily-report` | cria o diário, numa chamada | **liberada e validada** com gravação real no Atmos (o empreendimento de teste 1000 recusa por não estar "em andamento") |
| `POST /construction-daily-report/{buildingId}/{id}/attachments` (multipart, campo `file`) | uma foto por chamada | **liberada e validada**, com as duas correções descritas abaixo |
| `DELETE /construction-daily-report/{buildingId}/{id}` | excluir do Sienge antes de reabrir (admin) | **liberada e validada** |
| `GET /sites?buildingId=` | locais da obra no Sienge (lista nas ligações) | **liberada em 24/11/2026** (pedida ao Gabriel por e-mail no mesmo dia); o Atmos tem 21 locais |
| `GET /building-projects/.../tasks` | tarefas do planejamento do Sienge | **liberada em 24/11/2026**; não é usada nesta etapa |
| empreendimentos e orçamento | ligação da obra (já existente) | liberadas |

### Testes reais no Sienge (24/11/2026)

Autorizados pelo usuário. Seis diários de teste no **Atmos (empreendimento 32), na data de 22/11/2026**
(domingo, sem diário), criados pelo próprio código do módulo e **excluídos em seguida** (nº 370 a 375; a
consulta da data volta vazia depois de cada um). O Sienge não reaproveita o número: o próximo diário do
Atmos sai com o nº 376. O que ficou confirmado:

1. **Turno e clima em inglês** são aceitos e gravados em português: `Morning/Afternoon/Night` viram
   "Manhã/Tarde/Noite"; `Fine/Light rain/Heavy rain/Unworkable` viram "Aberto/Chuva leve/Chuva
   Forte/Impraticável".
2. Atividade avulsa com `siteId`, ocorrência, equipe por tipo (`crewTypeId`, origem "type") e equipamento
   por tipo entram como enviados.
3. **Sem `responsibleId`, o Sienge grava "SIENGEAPI"** (o usuário da integração) como responsável. Por isso
   ligar o usuário do Sienge passou a ser obrigatório (decisão 13).
4. **O local da foto vai em `locationId`.** A documentação diz `localId`, que o Sienge ignora em silêncio.
   Com `locationId=10` a foto ficou em "6º Pavimento", o mesmo código que as atividades usam em `siteId`:
   locais de atividade e de foto são o mesmo cadastro.
5. **JPEG sem EXIF é recusado** com local ou no Relatório Fotográfico (422 "Só é possível marcar para mostrar
   em relatório os tipos de arquivo: jpeg, jpg e png" e "Somente arquivos do tipo imagem podem ser salvos em
   um Local"). O Sienge reconhece a imagem pelos primeiros bytes: o JPEG que a compressão gera
   (`FF D8 FF DB`) é recusado com qualquer nome e qualquer tipo declarado; com o bloco EXIF (`FF D8 FF E1`)
   passa. O envio agora insere um bloco EXIF mínimo, sem recomprimir (`withExifHeader`); validado com o
   JPEG da compressão e com o do navegador (JFIF).
6. **A consulta do anexo é lida em Latin-1.** Com o percentual de UTF-8, "compressão" virou "compressÃ£o".
   A descrição agora vai em percentual de Latin-1 (`latin1QueryValue`) e o nome do arquivo sem acento;
   validado com "Concretagem da laje – 6º pavimento, ação" (o travessão vira hífen).

### Mapa de campos (Obra 360 × Sienge)

| Obra 360 | Sienge (`POST /construction-daily-report`) | Observação |
| --- | --- | --- |
| obra (`work_settings.sienge_building_id`) | `buildingId` | sem a ligação, o envio é impedido |
| data do diário | `date` (`yyyy-MM-dd`) | |
| código de usuário de quem envia (`profiles.sienge_user_code`) | `responsibleId` | obrigatório: sem ele o envio é bloqueado (o Sienge gravaria "SIENGEAPI") |
| índice pluviométrico (mm) | `rainfallIndex` | de 0 a menos de 9999,99; vazio não vai |
| observações | `notes` | até 4.000 caracteres; vazio não vai |
| turno (manhã, tarde, noite) | `shifts[].description` | em inglês (`Morning`, `Afternoon`, `Night`); confirmado |
| início e fim do turno | `shifts[].startTime`, `finishTime` (`HH:mm`) | fim depois do início; ao menos um turno |
| clima do turno | `shifts[].weatherCondition` | em inglês (`Fine`, `Light rain`, `Heavy rain`, `Unworkable`); confirmado |
| atividade (do curto prazo ou avulsa) | `detachedTasks[]`: `description`, `notes`, `quantity`, `unitOfMeasure`, `siteId` | descrição até 200; `siteId` só quando o local está ligado |
| ocorrência | `events[]`: `eventTypeId`, `description` | |
| mão de obra (histograma do dia, somada por empresa) | `crews[]`: `crewTypeId`, `quantity`, `assignment` | empresa sem tipo de equipe não segue (aviso); a função não vai |
| equipamento | `equipments[]`: `equipmentTypeId`, `quantity`, `status` (`IN_USE`, `IDLE`, `OUT_OF_ORDER`) | |
| foto (JPEG reduzido no aparelho) | anexo: `description`, `locationId`, `showInReports` | descrição obrigatória (vai em Latin-1); `locationId` e `showInReports` só com o local ligado; o JPEG recebe o bloco EXIF antes de subir |

### Ordem do envio

1. `POST /api/diario/enviar` confere a mão de obra do dia no histograma (sem equipe, 400, desde 04/12/2026),
   cria o diário no Sienge (se ainda não criou), marca-o como enviado e devolve
   as fotos que faltam.
2. A tela chama `POST /api/diario/enviar/foto` para cada foto, uma de cada vez. A que falhar fica com o
   erro e é reenviada sozinha, sem repetir o diário.
3. A recusa do Sienge fica em `daily_reports.last_error`, já no texto que a tela mostra, e o diário segue
   em rascunho.

## Onde está

| Parte | Arquivo |
| --- | --- |
| Contrato: tipos, limites, comandos e respostas | `src/domain/daily-report.ts` |
| Corpo do envio, bloqueios e avisos (puro, usado pela tela e pelo servidor) | `src/domain/sienge-daily-report.ts` |
| Regras dos comandos e permissões | `src/application/use-cases/daily-report-commands.ts` |
| Leitura e gravação | `src/infrastructure/repositories/supabase/daily-report-repository.ts` |
| Chamadas ao Sienge | `src/infrastructure/integrations/sienge/daily-report.ts` |
| Rotas | `src/app/api/diario/` (`route.ts`, `commands`, `upload-url`, `enviar`, `enviar/foto`, `reabrir`) |
| Tela e cliente | `src/modules/diario/` |
| Páginas | `src/app/(app)/obras/[obraId]/diario/page.tsx` e `src/app/campo/diario/page.tsx` |
| Banco | `supabase/migrations/0059_daily_report.sql` |
| Menu, liberação e contagem de acessos | `src/modules/layout/work-nav.tsx`, `src/application/module-access.ts`, `src/domain/access-usage.ts` |
| Manual da assistente e tour | `src/modules/agente/manual/diario.ts`, `src/modules/tour/pages/diario.ts` |
| Testes | `tests/daily-report*.test.ts`, `tests/sienge-daily-report*.test.ts`, e os casos do diário em `tests/module-access.test.ts` e `tests/access-usage.test.ts` |

### Banco (migração 0059, aplicada no `takt-hub` em 24/11/2026)

- `daily_reports`: um diário por obra e dia, com turnos, atividades, ocorrências e equipamentos em jsonb,
  a situação (`draft` ou `sent`), o empreendimento e o número do diário no Sienge, a última recusa e a
  versão.
- `daily_report_photos`: fotos do diário, com local, descrição e a situação do envio de cada uma.
- `sienge_crew_links`: empresa do histograma ↔ tipo de equipe do Sienge, para todas as obras.
- Colunas `lob_locals.sienge_site_id` e `profiles.sienge_user_code`.
- Bucket privado `diario` (a imagem e a miniatura, em `<obra>/<diário>/<foto>.jpg`).

Não reescreve `commit_planning` e pode ser rodada de novo.

### Tour

Os passos apontam para cinco marcações `data-tour` da tela: `diario-dia`, `diario-turnos`,
`diario-mao-de-obra`, `diario-fotos` e `diario-enviar`. `tests/tour-targets.test.ts` reprova enquanto a
tela não tiver as cinco.

## Validações feitas

Em 24/11/2026, no branch `diario-de-obra`:

- **Testes do módulo** (`node:test`): `tests/daily-report.test.ts` (19, regras dos comandos e acerto do
  histograma), `tests/sienge-daily-report.test.ts` (9, corpo enviado ao Sienge, bloqueios e avisos),
  `tests/sienge-daily-report-client.test.ts` (12, chamadas ao Sienge com `fetch` simulado: URL, método,
  corpo, gravação que não repete em 500 nem em erro de rede, `clientMessage` do Sienge na mensagem, 403 nos
  locais) e `tests/daily-report-model.test.ts` (21, fila do aparelho e situação do dia).
- **Sequência da CI inteira:** `verify:portal-kit`, `tsc`, `eslint` (0 erros; os 34 avisos já existem no
  `main`), Prettier, `npm test` (1.784 testes, todos passando), `validate:migrations` com a 0059,
  `next build` (as seis rotas `/api/diario/*`, a página e a casca estática `/campo/diario` no resultado) e o
  e2e de fumaça (10 de 10).
- **Tela no navegador** (Chromium, celular 390×844 com toque e computador 1440×900), com `next dev`,
  Supabase falso e as rotas `/api/diario/*` respondidas em memória pelas regras reais
  (`planDailyReportCommand`, `buildSiengeDailyReport`). Passaram os 11 passos do roteiro: abrir um dia sem
  diário, preencher todas as seções (com "Repetir o último dia" e duas fotos), salvar (o `save_report`
  chegou com o conteúdo e a mão de obra certos), ligações com o Sienge, conferência e envio com uma foto
  recusada e reenviada por "Tentar de novo", "Excluir do Sienge e reabrir", sem sinal (guardado no aparelho
  e sincronizado sozinho na volta), conflito de versão, troca de dia, modo de campo `/campo/diario` e
  perfil de consulta. Sem erro de React no console. Seis defeitos achados nessa conferência foram
  corrigidos antes do commit: tela cortada à direita no celular, conflito de versão tratado como recusa
  comum (agora a rota responde 409 e a tela trava e oferece recarregar), aviso de pendências piscando a
  cada tecla, rodapé cortado no celular, título do rodapé enganoso no perfil de consulta e texto cortado
  no campo de código do local.
- **Histograma (2.2):** o dia cujo diário já foi enviado mostra o aviso de que mudar o efetivo ali não
  altera o diário que está no Sienge (`sentDiaryDays` em `GET /api/histograma`; sem a 0059 a lista vem
  vazia e o histograma segue normal). Testes do histograma passando.
- **Migração 0059 aplicada no `takt-hub`** (pelo pooler, numa transação): antes, nada da 0059 existia; depois, as
  três tabelas com RLS ligada e todos os privilégios para `service_role`, as duas colunas novas, o bucket
  `diario` privado (2 MB, só JPEG) e leitura pela API REST com a chave de serviço (a chave pública recebe
  401). `anon` e `authenticated` ficaram só com REFERENCES, TRIGGER e TRUNCATE, como as demais tabelas.
- **Sienge real:** ver "Testes reais no Sienge".
- **Não validado:** a tela publicada gravando no Supabase real, o envio pela tela (os testes reais usaram
  as funções do módulo direto), o service
  worker abrindo `/campo/diario` sem sinal a frio, a câmera do celular, Safari/iPhone e uso no celular
  real.

## Pendências

- **Leva de 22–23/12/2026 (fotos, local herdado e conflito):** no ar desde 23/12/2026 como `V2.4.1`; nenhuma tela foi
  aberta no navegador. As pendências dessa entrega estão na seção [Fotos que sobem antes da descrição, local herdado e
  conflito (22–23/12/2026)](#fotos-que-sobem-antes-da-descrição-local-herdado-e-conflito-2223122026).
- **Primeiro diário de verdade pela tela**, no Atmos, com quem preenche hoje no Sienge.
- **Cada pessoa ligar o usuário do Sienge** na primeira vez que abrir o diário (o aviso no alto pede).
  **Atenção (01/12/2026):** o login do Sienge não é o prefixo do e-mail. A Jennefer (Atmos) tentou
  `jennefer.engenharia` (o e-mail) e estava ligada a `JENNEFER.ATRINCORPORADORA`, que não existe no
  Sienge; o login dela é `JENNEFER.SIATKOVSKI` (no `GET /users`, o registro ativo com o e-mail dela). Foi
  corrigido direto em `profiles.sienge_user_code`.
  **Conferência de todos os vínculos (01/12/2026)**, pelo mesmo critério (registro ativo do `GET /users` com
  o e-mail do Obra 360), nos 24 perfis com o Diário ou admin: 6 certos (Ana Beatriz, Bruno, Bruno Peruzzo,
  Jennefer, Maria Eduarda, Wilmar); 1 quebrado, o do Pedro (`PEDRO.ENGENHARIA`, inexistente), corrigido para
  `PEDROSOUZA` com autorização do usuário; 16 ainda sem vínculo, que a tela resolve com o "Sou eu" sugerido
  pelo e-mail. Exceções: o login do Daniel é numérico (`3347`), válido; o da Isadora
  (`ISADORA.FORTUNATO`) está **inativo** no Sienge, e ela só envia depois que o administrador do Sienge o
  reativar ou criar outro.
- **Envio real em produção:** o primeiro diário enviado pela tela foi o da Mozine de 30/11/2026, pela Ana
  Beatriz (Sienge id 587, às 14h22 de Brasília), o que confirma as variáveis do Sienge no servidor. Em
  01/12 a leitura direta mostrou 11 tipos de ocorrência, 4 de equipamento e 35 de equipe ativos no Sienge.
  A Jennefer relatou em 30/11, às 12h04, listas vazias e o aviso de configuração do servidor; a causa não
  foi reproduzida. Se voltar, pedir o print e conferir a hora.
- **Ligar os locais que faltam.** No Atmos, os 19 locais com correspondente claro no Sienge foram ligados
  direto no banco em 24/11/2026 (`lob_locals.sienge_site_id`: Subsolo 01 → 3 Subsolo, Térreo → 4,
  Mezanino → 5, 2º a 15º pavto → 6 a 19, Caixa de água → 20 Caixa d'água, Cobertura → 21). Os 29 restantes
  (halls, fachadas, equipamentos) não têm local igual no Sienge e ficam para a equipe da obra escolher no
  painel. As demais obras ligadas ao Sienge (Blentt, Brizz, Essenza, Mozine) têm locais com outras grafias
  e ainda não foram ligadas. Também falta ligar as empresas do histograma aos tipos de equipe (só admin).
- **Testar no celular real**, com e sem sinal.
- Conferir os textos do manual da assistente e do tour com a tela publicada (foram escritos junto com
  ela, a partir do contrato e do modelo).

**Fora desta etapa:**

- Atividades ligadas às tarefas do planejamento do Sienge.
- Correção parcial de um diário enviado, por PUT (`/tasks`, `/crews`, `/events`, `/equipments`).
- Sugestão automática do clima pela rota `/api/clima`.
- Ferramentas da assistente (Claudia) para ler ou preencher o diário: hoje ela só explica a tela pelo
  manual.
- O diário nos dashboards (aba 0 e Dashboard geral) e no resumo semanal.

## Copiar anterior, jornada do último diário e foto marcada (14/12/2026)

Sugestões de quem preenche o diário na obra, feitas sem migração:

1. **"Copiar anterior" nos equipamentos.** O botão fica ao lado de "+ Equipamento" com a data do diário de
   onde copia, por exemplo "Copiar anterior (12/12)". Ele traz o **último diário antes da data que teve
   equipamento**: um dia sem equipamento no meio, como um sábado, não esconde o anterior. Cada linha vem
   com tipo, quantidade e situação (Em uso, Parado, Quebrado). As linhas que o dia já tem, com o mesmo tipo
   e a mesma situação, não se repetem, e o botão fica desabilitado quando não há mais nada a copiar. Vale
   o limite de 40 linhas por diário. Regra em `copyPreviousEquipments`.
2. **Jornada do último diário.** Antes, o diário novo sempre vinha com manhã das 08:00 às 12:00 e tarde
   das 13:00 às 17:00. Esses horários são **fixos no Obra 360** (`DAILY_SHIFT_DEFAULT`) e **não vêm do
   Sienge**, e a obra que entra às 7h tinha de corrigir todo dia. Agora o diário novo sugere, em cada
   turno, o horário do **último diário da obra que teve aquele turno**: basta lançar 07:00 uma vez para os
   próximos dias já virem assim. Ligar um turno desligado (a noite, por exemplo) também sugere o último
   horário dele. A jornada fixa só vale quando a obra ainda não tem diário com o turno. Regra em
   `dailyPreviousOf`, `dailyShiftSuggestion` e `emptyDailyContent(shiftTimes)`.
3. **"Mostrar no Relatório Fotográfico" marcada.** A foto já nascia marcada, mas sem local o servidor
   grava a caixa desmarcada (foto sem local não vai ao relatório). Quando a pessoa digitava a descrição
   antes de escolher o local, a foto subia sem local, voltava desmarcada e continuava assim depois de
   escolhido o local, e a foto ficava fora do relatório sem ninguém notar. Agora, quando a foto **ganha um
   local**, a caixa é marcada. Trocar de um local para outro mantém a escolha da pessoa. As fotos já
   gravadas não mudam.

Como funciona: `GET /api/diario` passa a devolver `previous` (`DailyPrevious`), lido por
`loadDailyPrevious`, que olha os 20 diários anteriores à data. Uma falha nessa leitura é registrada no log e
devolve `previous` vazio, sem derrubar o diário. O dia guardado no aparelho antes desta versão e o dia
aberto sem sinal pelo pacote não têm `previous`: nesses casos não aparece o "Copiar anterior" e a jornada
sugerida é a fixa. Um diário do dia anterior que ainda está só na fila do aparelho também não conta, porque
o servidor ainda não o tem.

Validação: `tests/daily-report-previous.test.ts` (9 testes) e a tela conferida no navegador com dados
simulados. No teste da tela, o dia sem diário abriu às 07:00; o "Copiar anterior (12/12)" trouxe a
betoneira em uso, a grua quebrada e a escavadeira parada e depois ficou desabilitado; a foto sem local,
ao ganhar o local, ficou marcada também depois de gravada; desmarcada e trocada de local, continuou
desmarcada. **Publicado em 14/12/2026 como V1.34.1 (`27a489abdedb`)**, sobre a V1.33.4 (`e7e36c0af356`).
Falta o uso real logado.
