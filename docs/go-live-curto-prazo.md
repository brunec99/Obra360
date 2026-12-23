# Go-live do curto prazo — 07/10/2026

Continuidade entre os modelos de IA. Este documento registra o que foi entregue para colocar **só o curto prazo** em produção num Supabase novo, o que foi validado e o que falta. A seção [Pendências](#pendências) separa o que está pronto em código do que ainda depende do usuário.

## Decisões do usuário (07/10/2026)

- **Banco novo** no Supabase pago da ATR. O banco antigo (`fanktscgrprylqqnwjje`) é **abandonado**, sem migração de dados. **Atualização de 08/10/2026:** para não pagar outro projeto, o banco é o **mesmo projeto `takt-hub`** (ref `guoipstyngcylfyfzoup`), dividido com o Takt Hub. Veja [Projeto compartilhado com o Takt Hub](#projeto-compartilhado-com-o-takt-hub-08102026).
- **Mesmo endereço** na Vercel (`obra360-atr.vercel.app`). A virada é feita trocando as três variáveis do Supabase.
- **Histórico do Sheets importado:** os planejamentos semanais de cada obra entram no sistema para que o passado não se perca. As planilhas são lidas pelo conector Google Drive.
- **Curto prazo aberto a todos.** Longo prazo, vagões, médio prazo e todo o grupo Apoio (federado, IFC, dívidas, integrações) ficam **restritos ao desenvolvedor**, e serão liberados em etapas, conforme ficarem prontos. *Atualizado em 08/11/2026:* curto prazo e terminalidade passaram a ser liberados por pessoa; veja [Curto prazo e terminalidade liberados por pessoa](#curto-prazo-e-terminalidade-liberados-por-pessoa-08112026).

## 1. Restrição dos módulos ao desenvolvedor

Ser desenvolvedor **não é um papel**. A condição se soma ao papel (consulta, planejador, gestor, admin) e às obras liberadas, que continuam valendo. Quem é desenvolvedor vem da variável `DEVELOPER_EMAILS` (e-mails separados por vírgula). Sem a variável, vale o admin inicial `bruno.engenharia@atrincorporadora.com.br`. O acesso local sem login (`DEV_AUTH_BYPASS_PROFILE_ID`) conta como desenvolvedor.

A regra está numa só função pura, `src/application/module-access.ts`, usada pelo proxy, pelas rotas e pelos testes (`tests/module-access.test.ts`). A proteção tem três camadas:

| Camada | O que faz com quem não é desenvolvedor |
| --- | --- |
| `src/proxy.ts` | Redireciona `longo-prazo`, `vagoes` (e `vagoes/<id>`), `medio-prazo`, `federacao`, `ifc`, `dividas` e `importar` para `/obras/<id>/curto-prazo`. Responde 403 em `/api/long-term-plan`, `/api/prevision`, `/api/ifc` e `/api/history`. |
| `POST /api/planning/commands` | Aceita só os comandos `create_commitment`, `update_commitment`, `delete_commitment` e `record_fulfillment`; os de equipe (`create_team`, `update_team`, `delete_team`); e os de administração (`set_role`, `grant_access`, `revoke_access`, `create_work`). Os demais recebem 403 "Módulo disponível apenas para desenvolvimento.". |
| Interface | A lateral e a faixa do celular mostram só a aba 4 e as Configurações da obra. O cartão da obra abre o curto prazo. O botão "Gerar restrição" do curto prazo é escondido, porque cria restrição em vagão. Os atalhos para o médio prazo nas equipes e o bloco "Takt por obra" das Configurações também ficam escondidos. |

O servidor obtém a condição de desenvolvedor por `getRouteAccess()` (`src/infrastructure/auth/supabase-server.ts`), com uma única leitura da sessão. O layout repassa o resultado ao `PlanningProvider`, e os componentes o leem com `useDeveloper()`. Esconder elementos na interface é só cosmético: a proteção real são o proxy e a conferência dos comandos.

Ficam abertos a todos, sujeitos às regras de papel já existentes: `/obras`, `/obras/<id>/curto-prazo`, `/obras/<id>/configuracoes` e `/configuracoes` (admin), além das APIs `/api/planning`, `/api/work-settings`, `/api/admin/*` e `/api/health`.

**Limite conhecido:** `GET /api/planning` continua devolvendo o snapshot inteiro a quem tem a obra, porque o curto prazo depende dele. Com o banco novo vazio, não há dados dos outros módulos a expor, exceto o que o desenvolvedor criar nas obras.

**Liberar um módulo depois:** basta tirá-lo de `RESTRICTED_SECTIONS`/`RESTRICTED_API_PREFIXES` e pôr os comandos dele em `NON_DEVELOPER_COMMANDS`.

## 2. Esquema do banco novo num arquivo só

- **`supabase/bootstrap/obra360-schema.sql`** (288 KB): as migrações 0001 a 0027, em ordem, mais uma seção de ajustes. É gerado por `npm run bootstrap:sql` (`scripts/build-bootstrap-sql.mjs`). Com `--check`, o script falha se o arquivo estiver desatualizado.
- **`supabase/bootstrap/conferencia.sql`**: consulta somente de leitura com 57 itens (tabelas, RLS, funções e privilégios, gatilhos de imutabilidade, bucket `ifc`). A última linha deve dizer "57 de 57 itens OK".
- **`scripts/validate-bootstrap-sql.mjs`**: aplica o arquivo num PGlite vazio que simula os papéis e privilégios padrão do Supabase. Em seguida grava obra, equipe e compromisso por `commit_planning`, lê tudo por `planning_snapshot` e roda as sondagens de `migrations.ts`, que dão 22 de 22.

O arquivo roda **uma vez**, num projeto vazio. O SQL Editor executa tudo numa transação: se falhar, nada fica aplicado. Rodar de novo falha com "already exists", porque a 0023 cria funções e gatilhos sem `or replace`.

### Falha de segurança encontrada nas migrações

A 0001 criou `commit_planning(bigint, jsonb)` com `security definer` e só tirou o EXECUTE de `public`. A partir da 0005, a função passou a ter três parâmetros. Como `create or replace` com outra assinatura cria uma função **nova**, a versão de dois parâmetros continuou existindo, com o corpo da 0002 (que grava `profiles`). No Supabase, os privilégios padrão dão EXECUTE direto a `anon` e `authenticated`, e a 0023 só revogou isso da versão de três parâmetros. Resultado: quem tivesse a chave anônima (pública, embutida no site) podia chamar a versão antiga pela API, inclusive para promover o próprio perfil.

- **Banco novo:** o arquivo de bootstrap remove essa versão (`drop function if exists public.commit_planning(bigint, jsonb)`). A aplicação sempre chama a de três parâmetros.
- **Banco antigo:** é provável que tenha a falha. Depois da virada, **pausar o projeto antigo** no painel do Supabase. Para conferir: `select has_function_privilege('anon','public.commit_planning(bigint,jsonb)','execute');`.

Os ajustes também dão à `service_role`, de forma explícita, acesso às tabelas e recarregam o esquema do PostgREST.

## 3. Importação do histórico do Sheets

- **Lógica pura** (sem banco, testável): `src/application/use-cases/import-commitments.ts`. Testes em `tests/import-commitments.test.ts` (11, um deles de ponta a ponta no repositório em memória).
- **Linha de comando:** `scripts/import-curto-prazo.ts`. Exemplo em `scripts/exemplo-curto-prazo.csv`.

```
node --import tsx scripts/import-curto-prazo.ts <arquivo.csv> --actor <id do perfil> [--work-id <id>] [--create-works] [--causes-map mapa.json] [--env-file .env.local] [--apply]
```

**Formato normalizado** (UTF-8, separador `;`, com cabeçalho, uma linha por linha da planilha):

`obra;empresa;semana;inicio;termino;atividade;equipe;status;causa;justificativa`

- **semana:** segunda-feira em ISO. Outra data é levada à segunda da mesma semana.
- **inicio/termino:** datas dentro da semana. Em branco, valem a segunda.
- **status:** `Sim`, `Não` ou em branco.
- **causa:** obrigatória com `Não`. Precisa estar na lista oficial de 17 causas (acento e caixa são ignorados) ou constar do `--causes-map`.
- **equipe:** reaproveita a equipe da obra com o mesmo nome e empresa, ou cria uma com capacidade 3.

**Funcionamento:**
- **Simulação:** sem `--apply`, o script só simula, aplicando tudo a uma cópia, e imprime o relatório por obra. O relatório mostra linhas, semanas, Sim/Não/sem registro, empresas, equipes a criar, amostra do PPC e erros com número de linha.
- **Gravação:** com `--apply`, nada é gravado se a simulação tiver erro. Cada obra é gravada numa única transação (`SupabasePlanningRepository.transaction`), com os mesmos comandos e validações da tela: `create_work`, `create_team`, `create_commitment` e `record_fulfillment`.
- **Reexecução:** rodar o mesmo CSV de novo não duplica. A chave natural é (obra, semana, início, término, atividade, empresa, equipe), e repetições legítimas na mesma semana continuam separadas. Uma linha corrigida no texto vira um compromisso novo. Nada é apagado.
- **Data do registro:** o `recordedAt` do cumprimento vai para o sábado da semana; o histórico de eventos guarda a hora real da importação.
- **Semanas passadas:** o domínio já aceitava semanas passadas, então nenhuma regra foi afrouxada.

O ator (`--actor`) precisa ser **admin** com acesso à obra: desde 08/10/2026 as semanas passadas ficam encerradas para os demais. No banco novo, esse perfil é o do admin inicial, criado no primeiro login com o Google.

## Projeto compartilhado com o Takt Hub (08/10/2026)

O Takt Hub (repositório `~/Applications/App-Takt`) foi desenhado desde a primeira migração para dividir o projeto com este sistema. Tudo dele mora nos schemas `takt` e `takt_private`, e o Obra 360 fica no `public`. Antes de colar o bootstrap, o usuário confirmou que o `public` do `takt-hub` estava vazio, ou seja, a consulta a `information_schema.tables` não devolveu linhas.

**O que não colide:**
- **Tabelas:** os dois sistemas têm `profiles`, mas em schemas diferentes.
- **Permissões:** o Takt revoga privilégios só no `takt`, e os ajustes do bootstrap só tocam o `public`.
- **Buckets:** os do Takt são `obra-capas`, `rh-fotos` e `rh-documents`; o nosso é `ifc`.
- **Gatilho de novos usuários:** o `takt.handle_new_user` só cria perfil do Takt quando o cadastro traz `app = 'takt-hub'`.

**O que é do projeto inteiro e passou a ser dividido:** o Auth (usuários, provedores, Site URL, Redirect URLs, modelos de e-mail, SMTP, cadastro aberto), a máquina e o backup. Restaurar o banco para um ponto anterior volta os dois sistemas juntos.

**Mudanças no Obra 360 por causa disso:**
- **Pré-cadastro em vez de convite** (`src/app/api/admin/invite/route.ts`). O Takt mantém "Allow new users to sign up" **desligado**, então um e-mail sem conta não consegue entrar pelo Google. Além disso, o modelo de e-mail de convite é o do Takt. Por isso o admin agora cadastra e-mail, papel e obras em Configurações → "Cadastrar usuário", e **nenhum e-mail é enviado**. A conta nasce confirmada (`admin.createUser` com `email_confirm: true`), e o Google vincula a identidade a ela no primeiro login pelo mesmo e-mail. Se a conta já existe, por exemplo no Takt, ela é reaproveitada e só o perfil do Obra 360 é criado.
- **Excluir usuário remove só o perfil do Obra 360** (`src/app/api/admin/users/[id]/route.ts`). Antes, a exclusão apagava a conta do Auth, o que tiraria a pessoa do Takt também.
- **Lista de e-mails das Configurações** (`src/app/api/admin/users/route.ts`): mostra só quem tem perfil no Obra 360, sem expor os usuários do Takt.

**Configuração no painel do `takt-hub`:**
1. **Authentication → Sign In / Providers → Google:** ativado em 08/10/2026 com o cliente OAuth `974597958612-ga8lt2kn…` ("Supabase takt-hub"), usado pelos dois sistemas. Ele foi criado no projeto Google Cloud "Site Engenharia ATR", da organização `atrincorporadora.com.br`, o mesmo do cliente do bi-atr. A tela de consentimento desse projeto é **Externa**: o Takt também oferece Google a clientes com contas de fora da ATR. Ela é compartilhada com o bi-atr, então não deve ser alterada sem conferir o BI. Se a marca do app não estiver verificada pelo Google, a tela de escolha de conta mostra o domínio `guoipstyngcylfyfzoup.supabase.co` no lugar do nome do app. É só cosmético, e se resolve depois com a verificação da marca ou um domínio próprio no Supabase.
2. **Authentication → URL Configuration:** **manter** o Site URL do Takt e **acrescentar** aos Redirect URLs `https://obra360-atr.vercel.app/**` e `http://127.0.0.1:3000/**`.
3. **Cadastro aberto** continua desligado.
4. **Primeiro acesso do admin:** `bruno.engenharia@atrincorporadora.com.br` já existe no Auth como admin do Takt. O primeiro login no Obra 360 pelo Google vincula a identidade a essa conta e cria o perfil admin do Obra 360 com todas as obras, pela regra de `BOOTSTRAP_ADMIN_EMAIL`.

**Regra para os dois sistemas:** nenhum deles pode apagar uma conta do Auth que o outro usa. Nenhum deles pode revogar privilégios "em todo o schema" fora do próprio schema. Os dois encerram sessões com `signOut({ scope: 'local' })`, inclusive no "Sair" do menu e nas recusas do callback. O escopo padrão (`global`) derrubaria a mesma pessoa no outro sistema.

**Migrações novas do Obra 360 neste projeto:** no `takt-hub`, a exposição automática de tabelas novas está desligada. Por isso, toda tabela nova precisa de `grant select, insert, update, delete on <tabela> to service_role`, e toda função chamada por RPC precisa de `grant execute ... to service_role`. Sem isso, o servidor não enxerga a tabela, e o snapshot derruba todas as telas. A `conferencia.sql` aponta tabela sem privilégio da `service_role`.

**Login Google (`src/app/auth/callback/route.ts`):** desde 08/10/2026 só entra quem tem perfil. A exceção é o primeiro acesso de `BOOTSTRAP_ADMIN_EMAIL`. A recusa do Supabase a um e-mail sem conta ("Signups not allowed", com o cadastro aberto desligado) vira a mensagem "Seu e-mail ainda não foi cadastrado no Obra 360". Antes, qualquer conta da ATR ganhava um perfil de Consulta sozinha. Num Auth dividido, isso incluiria contas do Takt e pessoas excluídas do Obra 360.

## Validação (07/10/2026)

- TypeScript sem erros. `npm test`: 275 de 275 testes aprovados.
- `npm run validate:migrations` e `node scripts/validate-bootstrap-sql.mjs`: OK.
- `npm run lint`: 0 erros.
- `npm run build` concluído.
- **Não validado:** a navegação logada com uma conta que não é de desenvolvedor, o bootstrap num Supabase real e a importação contra o banco real.

## Pendências

**Do usuário** (projeto `takt-hub`; ver a seção do projeto compartilhado):
1. **Google Cloud — feito em 08/10/2026.**
   - **O que foi feito:** cliente novo "Supabase takt-hub" (`974597958612-ga8lt2kn…`), criado no projeto da ATR com o redirect do takt-hub, e Google ativado no `takt-hub` com esse cliente.
   - **Conferido de fora:** o login do takt-hub manda para esse cliente, e o Google aceita o redirect.
   - **Público-alvo:** Externo, segundo o usuário. Isso é seguro nos três sistemas: o bi-atr tem trava própria (`App-ATR/src/auth.ts`: conta nova entra sem nenhuma seção liberada), o Obra 360 exige @atr e cadastro, e o Takt exige conta criada pela Takt e perfil ativo.
   - **Plano anterior:** um projeto novo, criado do zero pela conta @atr. Foi trocado pela alternativa mais curta descrita abaixo.
   - **Publicação: feita em 08/10/2026**, com o app "Sistemas ATR" agora "Em produção". Passos:
     - O Google exige, no Branding, o nome do app, o e-mail de suporte, a página inicial e a política de privacidade, as duas últimas em domínios autorizados.
     - O app estava em "Testando", com zero usuários de teste, ou seja, ninguém entrava pelo Google, nem no bi-atr.
     - Para isso foi criada a página pública `src/app/privacidade/page.tsx`, liberada no matcher de `src/proxy.ts`. O texto é factual sobre o login (nome, e-mail e foto, usados só para identificar e registrar autoria) e ainda precisa de **revisão jurídica**.
     - Branding: página inicial `https://obra360-atr.vercel.app` e política `https://obra360-atr.vercel.app/privacidade`.
     - Domínios autorizados: `bi-atr.vercel.app`, `obra360-atr.vercel.app` e `guoipstyngcylfyfzoup.supabase.co`. O `fanktscgrprylqqnwjje.supabase.co` sai. O cliente OAuth antigo ("Site engenharia", `974597958612-05ij…`, projeto Google Cloud "Site Engenharia ATR") deixa de ser usado pelo Obra 360. O projeto novo evita depender de saber em que conta ele estava, porque o dono não foi confirmado: os prints de 09/09 mostram só o avatar. **Atualização (08/10, print do usuário):** o projeto "Site Engenharia ATR" (`site-engenharia-atr`, nº 974597958612) fica na organização `atrincorporadora.com.br`, ou seja, é da empresa. Daí veio a alternativa mais curta, proposta ao usuário: criar só um **cliente novo** dentro dele, sem mexer em Branding nem em Público-alvo. Esses dois itens são compartilhados com o bi-atr, e trocar o público dele mudaria quem consegue entrar no BI.
   - **Não excluir o cliente antigo nem trocar o segredo principal dele:** o BI da ATR (`bi-atr.vercel.app`, NextAuth) usa esse cliente, como foi observado em 08/10/2026.
   - **Limpeza depois da virada:** remover desse cliente o redirect `https://fanktscgrprylqqnwjje.supabase.co/auth/v1/callback`.
   - **Limpeza depois da virada:** remover o segundo segredo, criado em 09/09 para o Supabase. Ele ficou em texto puro num histórico local de sessão do Claude. Antes, confirmar que o bi-atr usa o segredo de 11/05.
   - **Estado do projeto Supabase antigo:** `fanktscgrprylqqnwjje` dá NXDOMAIN desde, no máximo, 08/10/2026. Estava saudável em 30/09 e respondia em 01–02/10. Pode estar **excluído ou pausado**: o plano Free pausa após 7 dias sem uso, e o DNS não distingue um caso do outro. **A produção do Obra 360 ainda aponta para ele**, então o login em produção está fora do ar até a virada. Se estiver só pausado, o "Restore" no painel do Supabase devolve a produção antiga até lá.
   - Criar um cliente OAuth do tipo "Aplicativo da Web" com o redirect `https://guoipstyngcylfyfzoup.supabase.co/auth/v1/callback`.
   - Público **Externo**, com o app publicado (em produção). Escopos básicos: `openid`, `email` e `profile`.
   - Ativar o Google em Authentication → Providers do `takt-hub` com o Client ID e o segredo desse cliente.
   - Em URL Configuration, acrescentar `https://obra360-atr.vercel.app/**` e `http://127.0.0.1:3000/**`, mantendo o Site URL do Takt.
2. **Feito em 08/10/2026:** `obra360-schema.sql` aplicado no `takt-hub` pelo SQL Editor. A `conferencia.sql` deu **57 de 57 itens OK**, com uma assinatura só de `commit_planning` e nenhuma função SECURITY DEFINER executável por anon/authenticated. Daqui em diante, as migrações novas vão uma a uma, e não se roda o bootstrap de novo.
3. Reconectar o Google Drive e indicar as planilhas.
4. Na Vercel do Obra 360, trocar `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` pelas do `takt-hub`, opcionalmente definir `DEVELOPER_EMAILS`, e publicar.
5. Primeiro login com `bruno.engenharia@…`, que cria o admin do Obra 360. Depois, cadastrar a equipe e liberar as obras nas Configurações.
6. Pausar o projeto Supabase antigo.

**Do desenvolvimento:**
- Converter cada planilha para o CSV normalizado, montar o mapa de causas e rodar a simulação e depois a importação no banco novo.
- Como o banco novo é ao mesmo tempo produção e desenvolvimento, toda migração nova do médio/longo prazo precisa ser aplicada **antes** do deploy, porque o snapshot lê todas as tabelas. Depois, regenerar o bootstrap com `npm run bootstrap:sql`.

## Admins acessam os módulos em teste (08/10/2026)

A pedido do usuário, a condição de desenvolvedor passou a valer também para **todo perfil com papel admin**, além dos e-mails de `DEVELOPER_EMAILS`. A regra fica em `hasDeveloperAccess` (`src/application/module-access.ts`) e é usada em dois lugares:

- **Servidor:** `getRouteAccess` usa o papel do perfil já carregado.
- **Proxy:** conhece só o e-mail da sessão. Ele lê o papel em `profiles`, com a chave de serviço, **apenas** quando o e-mail não está na lista **e** o endereço é restrito. As demais requisições não fazem consulta extra. Se a leitura falhar, o endereço continua fechado.

Isso funciona porque o proxy roda em Node.js no Next 16.

## Importação do histórico da Blentt (08/10/2026)

**Origem:** `~/Downloads/PCP-BLT.xlsx`. Por decisão do usuário, entrou **só a aba "Curto prazo"**. As listas de pendências (geral e de personalização) e as demais abas, como plotagens, desperdício, SST e lista mestra, ficaram de fora.

**Conversão:** o .xlsx foi lido sem dependências, abrindo o zip e lendo o XML das células. Ele foi convertido para o CSV normalizado e gravado com `scripts/import-curto-prazo.ts`, em 6 lotes de 20 semanas, com `--env-file` apontando para o `.env.local` do App-Takt (projeto `takt-hub`).

**Resultado conferido no banco:**
- 5.993 compromissos, nas semanas 1 a 116 (29/07/2024 a 12/10/2026): 4.081 Sim, 1.456 Não e 456 não apurados;
- 205 equipes criadas;
- semana 1 da obra definida em 29/07/2024 (`work_settings`), para os números baterem com a planilha.

**Decisões do usuário sobre as causas:**
- "Mudança de Planejamento" e "Mudança do método executivo" **entraram na lista oficial** (`NON_FULFILLMENT_CAUSES`).
- "Documentação Empreiteiro pendente" virou "Falta de documentação".
- Os 386 "Não" sem causa entraram com a nova causa "Causa não informada", sem inventar uma causa.

**Ajustes automáticos nas datas:**
- 157 linhas sem data entraram na segunda-feira da semana.
- 37 linhas com data fora da semana indicada, ou com término antes do início, mantiveram a semana da linha, e a data foi trazida para dentro dela.

**Reexecução:** a mesma importação acusa "2 atualizadas". São pares de linhas idênticas na mesma semana, com resultados diferentes, que o pareamento pela chave natural pode trocar. As contagens totais batem, então **não reaplicar**.

## Importação do histórico das demais obras (28/10/2026)

**Origem:** `~/Downloads/Dados compilados.xlsx`, um arquivo com uma aba de curto prazo por obra (BRZ, AMA, ESZ, LMM, MYS, BLT, MZN, ATM, TAU), mais a aba "Dados combinados", que é só um resumo e foi ignorada. A conversão seguiu o caminho da Blentt: o .xlsx foi lido sem dependências, convertido para o CSV normalizado e gravado com `scripts/import-curto-prazo.ts`, em lotes de 20 semanas, com `--work-id` explícito e o `.env.local` do App-Takt.

**O que entrou, por decisão do usuário:**

| Obra | Situação antes | Compromissos | Sim / Não / sem apuração | Semanas | Equipes criadas | Semana 1 |
| --- | --- | --- | --- | --- | --- | --- |
| Atmos (ATM) | **criada** nesta data | 2.802 | 1.964 / 521 / 317 | 18/08/2025 a 26/10/2026 (61) | 85 | 18/08/2025 (gravada) |
| Tauá (TAU) | **criada** nesta data | 310 | 218 / 80 / 12 | 15/06/2026 a 26/10/2026 (20) | 0 | 15/06/2026 (gravada) |
| Brizz (BRZ) | existia, vazia | 306 | 205 / 72 / 29 | 22/06/2026 a 26/10/2026 (19) | 0 | 22/06/2026 (gravada) |
| Essenza (ESZ) | existia, com 26 equipes e nenhum compromisso | 4.752 | 3.441 / 1.242 / 69 | 26/08/2024 a 26/10/2026 (110) | 0 | 09/09/2024 (já estava) |
| Mozine (MZN) | existia (terminalidade), sem compromissos | 7.872 | 6.100 / 1.459 / 313 | 29/07/2024 a 02/11/2026 (114) | 206 | 29/07/2024 (gravada) |

As obras novas foram criadas pelo `create_work` da tela, com o código da planilha. Só o admin que importou (Bruno) tem acesso a elas, e o acesso das equipes ainda precisa ser liberado em Configurações → Usuários. Nas planilhas de Brizz, Essenza e Tauá a coluna de equipe está vazia, por isso nenhuma equipe foi criada nelas.

**Ficaram de fora:**
- **MYS** (My Sunset), obra entregue;
- **AMA** (Amariles) e **LMM** (Lummi), por decisão do usuário. A planilha da Lummi parou em 02/06/2025, e a da Amariles em 27/07/2026;
- **Blentt**: o histórico já estava no sistema (ver acima), e a equipe preenche a planilha e o sistema ao mesmo tempo (semana de 26/10: 103 linhas na planilha, 96 no sistema). Reimportar duplicaria linhas, então a obra não foi tocada (6.187 compromissos antes e depois).

**Regras da conversão:**
- **Semana:** vem do número da semana na planilha, contado a partir da semana 1 da obra, e não da data, como na Blentt. A semana 1 gravada em `work_settings` faz o número do sistema bater com o da planilha.
- **Essenza, semanas 1 a 17:** a planilha numerou essas semanas a partir de 26/08/2024 e depois passou a contar de 09/09/2024, que já era a semana 1 da obra no sistema. Essas 171 linhas entram pela data e aparecem como semanas −1 a 15.
- **Data fora da semana indicada:** é deslocada em semanas inteiras para dentro dela, mantendo o dia da semana. Isso afetou 27 linhas nas cinco obras.
- **Término:** término antes do início vira o início (49 linhas), e término depois do domingo vira o domingo.
- **Linhas sem início:** entram na segunda-feira da semana (20 linhas).
- **"Não" sem causa:** vira "Causa não informada" (276 linhas: 152 na Mozine, 110 na Atmos, 7 na Essenza, 4 na Brizz e 3 na Tauá).
- **Causa nova:** "Falha de Gestão da Construtora" **entrou na lista oficial** (`NON_FULFILLMENT_CAUSES`), por decisão do usuário. Ela aparece em 3 linhas da Atmos e distingue a falha da construtora da do empreiteiro.
- **"Sobreposição de tarefas":** a única linha com essa causa (Tauá) entrou como "Falha de Planejamento".
- **Linha sem atividade:** uma linha da Essenza tinha só espaços na atividade e ficou de fora.

**Conferência no banco:** as contagens por obra batem com as da planilha, linha a linha, nos totais de Sim, Não e sem apuração. A simulação repetida com cada arquivo inteiro acusa 0 novas, 0 atualizadas e todas as linhas como já existentes.

**Atenção:** a semana de 26/10/2026 (e a de 02/11 na Mozine) entrou sem apontamento. Se as equipes continuarem na planilha depois da carga, as obras repetem o caso da Blentt, com dados divergentes nos dois lugares.

## Varredura de segurança e robustez (09/10/2026)

- **Cadastrar usuário já cadastrado** sobrescrevia nome, papel e obras (um gestor voltaria a consulta sem obra). Agora responde 409 "Usuário já cadastrado. Altere o papel e as obras na lista abaixo." A conta que só existe no Takt, sem perfil, continua sendo cadastrada.
- **Segunda camada de bloqueio dos módulos:** além do proxy, cada página restrita (`longo-prazo`, `vagoes`, `medio-prazo`, `federacao`, `ifc`, `dividas`, `importar`) desvia para o curto prazo, e cada rota restrita (`/api/long-term-plan`, `/api/prevision`, `/api/ifc/*`, `/api/history`) responde 403 pelo `requireDeveloperAccess()`, na mesma leitura de sessão que dá o perfil.
- **Importador:** linhas de chave igual e apontamentos diferentes podiam trocar de apontamento numa reexecução (os "2 atualizadas" da Blentt). Agora casam primeiro pelo apontamento idêntico, e as linhas criadas recebem `createdAt` distinto, na ordem do CSV. Nenhuma reexecução foi feita em produção.

## Permissão de teste do médio prazo (14/10/2026)

A pedido do usuário, quem está testando o curto prazo pode receber acesso ao **médio prazo** (módulo em desenvolvimento) sem virar admin nem entrar em `DEVELOPER_EMAILS`. É um booleano no perfil (`profiles.test_access`, migração **0030, aplicada em 14/10/2026**), ligado e desligado pelo admin no botão "Permissão de teste" da lista de usuários em Configurações (comando `set_test_access`, só admin). A regra (`src/application/module-access.ts`) vale em três lugares, como a de desenvolvedor: o proxy (página `medio-prazo` e `/api/history`, que o médio prazo lê), a rota de comandos (os comandos do plano do mês, `TESTER_COMMANDS`) e a interface (aba 3 na navegação da obra; a página confere de novo). Longo prazo, vagões e o grupo Apoio continuam fechados para quem só tem a permissão de teste. O snapshot lê a coluna nova sozinho (`to_jsonb`); a gravação passa por `commit_planning`, que a 0030 reescreve por inteiro com a coluna a mais no upsert de `profiles`. Aplicada em 14/10/2026 (coluna conferida no banco, todos os perfis sem a permissão no início). Sem ela o botão não gravaria e a tela de migrações avisaria (sonda `profiles.test_access`, não crítica).

## Módulos liberados por usuário (14/10/2026)

> **20/12/2026:** desde as [classes de usuário](classes-usuario.md), módulos e permissões não se liberam mais por pessoa: vêm da classe da pessoa (Configurações → "Classes de usuário"), e `module_access` passou a ser recalculado a partir das classes. `set_module_access` aceita só os avisos por e-mail. Registro mantido como era.

No mesmo dia, o usuário pediu que a tela de usuários mostrasse **todas as funcionalidades** e deixasse liberar cada uma com um clique. A permissão de teste (só médio prazo) virou uma **lista de módulos por pessoa**:

- `profiles.module_access text[]` (migração **0031, aplicada em 14/10/2026**; coluna conferida no banco, todos os perfis começam sem módulos liberados): copia quem tinha `test_access` para `['medio-prazo']` e reescreve `commit_planning` com a coluna nova no upsert de `profiles`. A coluna `test_access` fica no banco, sem uso.
- Catálogo único em `MODULES` (`src/application/module-access.ts`), em dois grupos: Planejamento (longo prazo, vagões, médio prazo, curto prazo, terminalidade) e Apoio (modelo federado, arquivos IFC, dívidas, integrações, configurações da obra). Curto prazo, terminalidade e configurações são abertos a todos e aparecem marcados e travados.
- Em Configurações, cada usuário tem a linha "Obras" (como antes) e a linha "Módulos": clique libera ou bloqueia (comando `set_module_access`, só admin). Na linha de um admin tudo aparece marcado e travado, porque admin vê todos.
- A regra vale nas quatro camadas: proxy (`hasSectionAccess` para páginas, `hasApiAccess` para as APIs de cada módulo), páginas (cada página restrita confere a própria seção), APIs (`requireModuleAccess(...)`, que substituiu `requireDeveloperAccess`) e rota de comandos (`isCommandAllowed`, com os comandos de cada módulo em `SECTION_COMMANDS`; comando fora do mapa fica só com quem desenvolve). Geração de vagões pelo longo prazo continua só pela rota própria.
- Sem a 0031 aplicada nada quebra: a lista lê vazia, só admins e desenvolvedores veem os módulos em desenvolvimento, e a tela de migrações avisa (sonda `profiles.module_access`).

## Pedido de acesso na tela de login (14/10/2026)

Quem entra com o Google e não tem cadastro vê, abaixo do aviso, o botão **"Solicitar acesso"**. Ele abre um formulário curto com e-mail, nome e "obra e função" (opcional), e o pedido vai para a tabela `access_requests` (migração **0032, criada e não aplicada**; fora do snapshot, não reescreve `commit_planning`, lida e gravada só pelo servidor).

- **E-mail confirmado ou digitado.** Quando a pessoa já tem conta no Auth compartilhado (do Takt, por exemplo), o retorno do login sabe quem ela é: o e-mail vai num cookie assinado com a chave de serviço, válido por 30 minutos e só no caminho `/login`, e aparece travado como "confirmado pelo Google". Quando o Supabase recusa antes (sem conta no Auth, porque o cadastro aberto está desligado), o e-mail não chega ao sistema e a pessoa o digita; o pedido fica marcado "não confirmado" para o admin.
- **Regras** (`src/application/access-request.ts`): só `@atrincorporadora.com.br` (e `@taktengenharia.com.br` desde 28/10/2026, ver abaixo), nome até 120 caracteres, mensagem até 500. Um pedido por e-mail: repetir atualiza o mesmo; cliques seguidos em menos de um minuto não regravam; pedido digitado não sobrescreve um confirmado.
- **Admin, em Configurações → Usuários:** a lista "Pedidos de acesso" (só aparece com pedido pendente) mostra nome, e-mail, se foi confirmado e a mensagem. "Cadastrar" cria o usuário como consulta, sem obras, e o pedido sai da lista; as obras e os módulos se liberam logo abaixo. "Dispensar" só tira da lista. Cadastrar pelo formulário com o mesmo e-mail também aprova o pedido.
- Nenhum e-mail é enviado: a pessoa é avisada pelo admin e entra de novo com o Google.
- Sem a 0032 aplicada, o botão aparece mas o envio responde que não foi possível registrar, e a lista de pedidos não aparece; a tela de migrações avisa (sonda `access_requests`).

**Correção, 14/10/2026:** a 0032 foi aplicada, mas o pedido respondia "Não foi possível registrar o pedido agora". A causa era `permission denied for table access_requests`: no takt-hub as tabelas novas não ganham permissão automática para a chave de serviço (a 0028 já dava o `grant` explícito, e a 0032 esqueceu). A migração **0033_access_requests_grant** dá o `grant select, insert, update, delete` a `service_role`. Toda migração que criar tabela neste projeto precisa desse `grant`.

**Correção, 14/10/2026 — dados dos módulos liberados:** o Pedro tinha IFC liberado, criou 8 modelos e nenhum aparecia, então nunca pôde subir arquivo. A causa: `/api/planning` decidia o recorte só por "é desenvolvedor", e quem não é recebia o recorte do curto prazo, sem modelos IFC, planos do mês nem vagões, mesmo com o módulo liberado. A tela do médio prazo de quem só tinha o módulo liberado também abria vazia. Agora o recorte é `slimForModules(data, modules)` (`src/application/use-cases/scope-planning.ts`): IFC e modelo federado levam modelos, versões e regras de vínculo; longo prazo, vagões, dívidas e integrações levam vagões, atividades, restrições e afins; médio prazo leva os planos do mês e também os vagões, que a janela de três meses, a cobertura e o quadro de restrições leem. Sem módulo liberado, o recorte é o mesmo do go-live. Os modelos já criados passam a aparecer sem nenhuma ação no banco.

## Tela de usuários em grade (28/10/2026)

> **20/12/2026:** desde as [classes de usuário](classes-usuario.md), módulos e permissões não se liberam mais por pessoa: a grade tem as visões "Obras", "Classes" e "Acesso final" (só leitura) no lugar de "Obras" e "Módulos". Registro mantido como era.

**Pedido do usuário:** "São muitos usuários e está difícil de ajustar. Possibilite classificar por nome e monte uma visualização melhor." Com 18 pessoas, 7 obras e 10 módulos, a tela empilhava um cartão por pessoa, com um chip por obra e outro por módulo: mais de 300 chips numa coluna, na ordem do banco e sem busca. Além disso, cada clique esperava o servidor e depois a recarga do planejamento inteiro, que para o admin traz todas as obras (passou de 23 mil compromissos com a importação do mesmo dia).

**O que mudou (Configurações → Usuários e acessos):**
- **Grade:** uma linha por pessoa e uma coluna por obra, com uma célula de marcar em cada cruzamento. A troca **Obras / Módulos** põe nas colunas os 7 módulos em desenvolvimento. Os abertos a todos (curto prazo, terminalidade e configurações da obra) não aparecem, e o rodapé diz isso. Na linha de um admin, os módulos ficam marcados em cinza, sem clique.
- **Ordem:** por nome, de A a Z (padrão, sem diferença de acento nem de caixa), ou por papel, clicando no cabeçalho. Clicar de novo inverte a ordem, e o papel desempata pelo nome.
- **Pesquisa e filtros:** a pesquisa é por nome ou e-mail, e cada palavra digitada precisa aparecer. O filtro de papel e o de obra incluem "Sem obra liberada", que mostra quem foi cadastrado e ainda não vê nada (a linha também avisa). O contador mostra "N de M usuários".
- **Leitura da grade:** o cabeçalho de cada coluna mostra quantos dos usuários listados têm aquele acesso. A coluna do nome e o cabeçalho ficam presos ao rolar, e no celular a grade rola por dentro, sem rolar a página.
- **Clique imediato:** `grant_access`, `revoke_access`, `set_role` e `set_module_access` entraram na projeção local (`src/application/use-cases/local-apply.ts`). A célula muda no clique, e o servidor confirma por trás, sem baixar o planejamento quando a versão confirma a própria gravação. Se o servidor recusar, um aviso explica e a recarga devolve a célula. A mudança no **próprio** acesso não é projetada, porque muda o que `/api/planning` devolve, e continua esperando a recarga.
- **Erros:** o erro de papel ou de exclusão vai para um aviso (toast), porque não cabe embaixo de cada célula.

**Código:** `src/modules/configuracoes/users-table.tsx` (grade), `src/modules/configuracoes/user-list.ts` (pesquisa, filtros e ordem, puro) e `settings-manager.tsx`, que perdeu os chips. O tour ganhou os passos "Pesquisar e filtrar" e "Obras ou módulos", e a ajuda "Como funciona" foi reescrita.

**Validação:**
- Testes novos: `tests/user-list.test.ts` (ordem, pesquisa, filtros, cabeçalho) e dois casos em `tests/local-apply.test.ts` (projeção dos quatro comandos, entrada intacta, próprio acesso sem projeção).
- Tela aberta numa prévia temporária fora do proxy, com 18 usuários fictícios e as APIs respondidas pelo Playwright, a 1280 px e a 390 px. Foram conferidos: a ordem A–Z com acento, Z–A, ordem por papel, a pesquisa, os filtros "Sem obra liberada" e "Com acesso a Mozine", a célula marcada 100 ms após o clique (com o servidor simulado levando 600 ms), o módulo do admin travado e nenhuma rolagem horizontal da página no celular.
- **Não validado:** a tela logada em produção. A prévia foi apagada antes do commit.

## Liberação em lote na grade de usuários (08/11/2026)

> **20/12/2026:** desde as [classes de usuário](classes-usuario.md), módulos e permissões não se liberam mais por pessoa: a barra do lote leva Obras, Classes e Avisos; `set_access_batch` aceita só obras e avisos, e as classes em lote vão por `/api/admin/classes`. Registro mantido como era.

**Pedido do usuário:** "em configurações permita que eu faça um batch select para acelerar a liberação de permissões por usuários." Na grade, liberar uma obra nova para dez pessoas eram dez cliques, cada um uma ida ao servidor; liberar três módulos para cinco pessoas, quinze.

**O que mudou (Configurações → Usuários e acessos):**

1. **Seleção:** cada linha ganhou uma caixa ao lado do nome. A do cabeçalho "Usuário" marca ou desmarca todos os listados (com filtro, só os filtrados) e fica em estado intermediário quando parte está marcada. Shift+clique marca ou desmarca o intervalo entre a última caixa clicada e a atual, na ordem da lista. A linha marcada fica com o fundo azul-claro.
2. **Barra do lote:** aparece entre os filtros e a grade quando há alguém marcado. Ela mostra "N usuários selecionados", "Limpar seleção" e uma ficha por obra (código, com o nome no título), ou por módulo em desenvolvimento na visão Módulos, além de "Todas"/"Todos". Os botões são **"Liberar para N pessoas"** e **"Revogar de N pessoas"**.
3. **Contagem honesta:** o N de cada botão conta só quem muda de fato, pela mesma conta do servidor (`accessBatchChange`). Quem já tem a obra não conta para liberar, e quem não tem não conta para revogar. Botão sem ninguém a mudar fica desabilitado, e só quem muda vai no comando.
4. **Revogar pede confirmação** ("Revogar Mozine de 4 pessoas?"); liberar vale na hora, como o clique na célula. O resultado vai para um aviso ("Acesso liberado: Mozine para 4 pessoas.").
5. **A seleção sobrevive** à pesquisa, aos filtros, à ordem e à troca Obras/Módulos. Assim dá para montar a turma pesquisando nome a nome. Quem saiu da lista continua marcado e entra no lote, e a barra avisa ("8 estão fora da lista atual e também entram"). As fichas escolhidas voltam a zero ao trocar de visão, porque obras e módulos não se misturam.
6. **Admin no lote de módulos:** fica de fora, como na célula travada, porque admin vê todos os módulos. A barra avisa ("1 admin já vê todos os módulos e fica de fora"). No lote de obras, admin entra normalmente.
7. Papel e exclusão continuam linha a linha.

**Servidor:** o comando novo é `set_access_batch { userIds, workIds?, sections?, enabled }` (`src/application/use-cases/commands.ts`). É uma gravação só, tudo ou nada: se uma pessoa, obra ou módulo for inválido, o lote inteiro é recusado com a mensagem ("Usuário não encontrado.", "Obra não encontrada.", "Esse módulo não é liberado por pessoa.", "Selecione ao menos um usuário.", "Escolha ao menos uma obra ou um módulo."). Só admin pode usar. Quem já está como o lote pede não é regravado nem tem o carimbo trocado. O histórico registra o comando com a lista de pessoas. O comando entrou em `NON_DEVELOPER_COMMANDS`, como os outros de acesso, e usa o recorte completo da leitura, como `grant_access`.

**Tela imediata:** `set_access_batch` entrou na projeção local (`local-apply.ts`). As células das pessoas marcadas mudam no clique, e o servidor confirma por trás. Se o lote incluir o **próprio** acesso de quem está gravando, a projeção não acontece e a tela espera a recarga, mesmo critério do clique. Como só quem muda vai no comando, marcar a própria linha sem que ela mude não força a recarga.

**Sem migração:** o lote grava os mesmos campos de `profiles` (`work_ids`, `module_access`) que os comandos de célula.

**Código:** `src/application/module-access.ts` (`accessBatchChange`, pura), `commands.ts` (validação e gravação), `local-apply.ts` (projeção), `src/modules/configuracoes/users-table.tsx` (caixas, `BulkAccessBar`). Também foram atualizados o tour (passo "Várias pessoas de uma vez", alvo `config-users-select`), a ajuda "Como funciona" da página, o rodapé da grade e o manual da Claudia (seção `configuracoes-usuarios-acessos`).

**Validação:**

- Testes novos: em `tests/module-access.test.ts`, `accessBatchChange` (liberar, revogar, sem mudança, ordem do catálogo, admin) e `set_access_batch` (obras e módulos de várias pessoas, quem não muda fica com o carimbo, histórico, as oito recusas e a gravação em `module_access`). Em `tests/local-apply.test.ts`, a projeção (quem não muda mantém o mesmo objeto, próprio acesso e usuário desconhecido sem projeção, entrada intacta).
- Tela aberta com `next dev` local, Supabase falso e as APIs respondidas pelo Playwright com as regras reais (`applyCommand`), com 9 usuários e 3 obras, a 1280 px e a 390 px. Foram conferidos: Shift+clique marcando 4 pessoas; "Liberar para 4 pessoas" mandando **um** comando com os 4; a célula marcada 150 ms após o clique, com o servidor simulado levando 500 ms; o botão passando a "Revogar de 4 pessoas"; o diálogo de confirmação e a revogação; na visão Módulos, "Selecionar todos" com "Todos" dando "Liberar para 8 pessoas" e o admin de fora; a pesquisa mantendo a seleção com o aviso dos que estão fora da lista; e nenhuma rolagem horizontal da página no celular.
- **Não validado:** a tela logada em produção com o banco real.

### Obras e módulos no mesmo lote (12/11/2026)

**Pedido do usuário:** "permita que sejam feitas liberações em massa tanto no campo de obra quanto de módulos." Até aqui a barra mostrava um campo só, o da visão aberta (obras na visão Obras, módulos na visão Módulos), e a escolha voltava a zero ao trocar de visão. Liberar três obras e dois módulos para a mesma turma eram dois lotes.

**O que mudou:** a barra do lote traz sempre os **dois campos**, "Obras" (com "Todas") e "Módulos" (com "Todos"), em qualquer visão da grade. Isso substitui os itens 2, 5 (última frase) e 6 da lista acima.

1. O lote leva obras, módulos ou os dois, numa gravação só. A escolha dos dois campos continua ao trocar a visão Obras/Módulos.
2. Os botões continuam contando quem muda de fato: entra na conta quem muda em pelo menos um dos campos.
3. O aviso e o diálogo de revogação citam tudo por extenso até três itens ("Revogar Atmos, Mozine e Curto prazo de 4 pessoas?"); de quatro em diante, a contagem por campo ("3 obras e 2 módulos"), por `bulkTargetsLabel` em `src/modules/configuracoes/user-list.ts`.
4. **Admin:** no lote só de módulos, fica de fora, como antes. Com obras junto, entra e só as obras dele mudam; a barra avisa ("1 admin já vê todos os módulos; para ele só as obras mudam.").
5. Obra excluída com a barra aberta sai do lote sozinha, porque a escolha é lida contra as obras atuais.

**Servidor e banco:** nada mudou. `set_access_batch` já aceitava `workIds` e `sections` juntos, e a projeção local já fazia a mesma conta. Sem migração.

**Código:** `src/modules/configuracoes/users-table.tsx` (`BulkAccessBar`, sem a propriedade `view`), `user-list.ts` (`bulkTargetsLabel`), tour, ajuda "Como funciona", rodapé da grade e manual da Claudia.

**Validação:** testes novos em `tests/module-access.test.ts` (`accessBatchChange` com obras e módulos juntos, inclusive admin) e `tests/user-list.test.ts` (`bulkTargetsLabel`). Sequência do CI rodada localmente (tipos, lint, Prettier, 1.355 testes, migrações, build e e2e). Tela aberta com `next dev` local, Supabase falso e as APIs respondidas pelo Playwright com as regras reais (`applyCommand`), a 1280 px e a 390 px: os dois campos na barra; "Todas" as obras mais dois módulos dando "Liberar para 3 pessoas" e **um** comando com `workIds` e `sections`; o aviso do admin; a escolha mantida ao trocar para a visão Módulos; o diálogo "Revogar 2 obras e 2 módulos de 3 pessoas?"; e nenhuma rolagem horizontal da página no celular. **Não validado:** a tela logada em produção com o banco real.

## Curto prazo e terminalidade liberados por pessoa (08/11/2026)

> **20/12/2026:** desde as [classes de usuário](classes-usuario.md), módulos e permissões não se liberam mais por pessoa: curto prazo e terminalidade, como os demais módulos, vêm da classe de usuário da pessoa. Registro mantido como era.

**Pedido do usuário:** "coloque terminalidade e curto prazo no pool de funções que são liberadas apenas para pessoas selecionadas." Até aqui as abas 4 e 5 eram abertas a todos que tinham a obra liberada.

**Decisão do usuário sobre quem já usava:** "Manter quem já usa". A migração **0042** (`supabase/migrations/0042_short_term_terminality_access.sql`) marca curto prazo e terminalidade em `profiles.module_access` de todo perfil que não é admin. No deploy ninguém perdeu acesso; o admin revoga, na visão Módulos (célula ou lote), de quem não deve ter. Leitura feita antes de aplicar: 27 perfis, 2 admins e 25 não-admins (5 gestores, 16 planejadores, 3 consultas e 1 TST), nenhum com os dois módulos na lista. O TST também recebeu os dois, porque também via as duas abas. **Usuário cadastrado a partir de agora começa sem os dois módulos.**

**Regra nova (`src/application/module-access.ts`):**

| Abertos a todos que têm a obra | Liberados por pessoa (admin e desenvolvedor veem todos) |
| --- | --- |
| Lista de obras, aba 0 Dashboard (cada quadro segue o módulo de origem), aba 6 Segurança do trabalho (consulta; TST e admin gravam), Configurações da obra | Longo prazo, vagões, médio prazo, **curto prazo**, **terminalidade**, modelo federado, arquivos IFC, dívidas, integrações |

- `RESTRICTED_SECTIONS` ganhou `curto-prazo` e `terminalidade`; o catálogo `MODULES` perdeu o `open` dos dois, então a grade de Configurações → Usuários → Módulos ganhou as duas colunas, e a nota da grade lista como abertos Dashboard, Segurança do trabalho e Configurações da obra.
- **Páginas:** quem não tem o módulo é desviado para o **Dashboard da obra** (`/obras/<id>/dashboard`), e não mais para o curto prazo (que agora também pode estar fechado). Vale no proxy e na conferência repetida em cada página restrita. As folhas de impressão `/imprimir/curto-prazo/<obra>` e `/imprimir/terminalidade/<obra>` seguem a regra da aba de origem (`RESTRICTED_PRINT`).
- **APIs:** `/api/curto-prazo/*` (análise, locais, ranking) e `/api/terminalidade/*` (lista, comandos, fotos e `campo`) entraram em `RESTRICTED_API_PREFIXES`: o proxy responde 403 e cada handler confere de novo com `requireModuleAccess`. O modo de campo `/campo/terminalidade` continua fora do proxy (casca estática), mas lê tudo de `/api/terminalidade/campo`, que passou a exigir o módulo. `/api/work-locals` (Configurações) e `/api/planning` continuam abertos.
- **Comandos:** os da planilha semanal (`create_commitment`, `update_commitment`, `delete_commitment`, `reorder_commitments`, `record_fulfillment`, `record_fulfillments`, `clear_fulfillment`) saíram de `NON_DEVELOPER_COMMANDS` e foram para `SECTION_COMMANDS['curto-prazo']`. Ficam abertos só os de equipes e de administração.
- **Dados:** `slimForModules` só manda os compromissos (`commitments`) a quem tem o curto prazo ou o médio prazo (a janela de três meses esconde o que já está na planilha). Sem eles, o cartão da obra fica sem o PPC e Configurações da obra esconde o atalho "Curto prazo" e a contagem "N no curto". O Dashboard geral (`/api/dashboard/obras`) só lê a terminalidade das obras para quem tem o módulo.
- **Mensagem de recusa:** passou de "Módulo disponível apenas para desenvolvimento." para **"Módulo não liberado para você. Peça a liberação a um administrador."**, porque hoje o grupo inclui módulos em produção.
- Manual da Claudia e tours (Configurações e Dashboard geral) atualizados para a regra nova.
- **Claudia (corrigido no mesmo dia, na revisão do trabalho simultâneo):** as ferramentas do curto prazo da Claudia da obra (`listar_semana` e as três propostas) não conferiam o nível `curto` e ainda leriam a planilha de quem não tem o módulo. Agora recusam, como as do médio e do longo prazo. Detalhe em `docs/agente-ia.md`.

**Ordem de publicação:** a 0042 foi **aplicada no `takt-hub` em 08/11/2026, antes do push** (pooler, numa transação; 25 linhas atualizadas; conferido depois: os 25 não-admins com os dois módulos, os 2 admins sem mudança). O código novo sem ela tiraria as duas abas de todos os não-admins. Entre a aplicação e o fim do deploy, um clique de módulo feito pela tela antiga poderia limpar os dois módulos da pessoa clicada (o código antigo normaliza a lista sem eles); vale conferir a contagem de novo depois do deploy.

**Validação:** testes de `tests/module-access.test.ts` (desvio para o dashboard, folhas de impressão, APIs, comandos, catálogo, `set_module_access` e lote com os dois módulos) e `tests/scope-planning.test.ts` (compromissos só com curto ou médio prazo); a 0042 rodada duas vezes num PostgreSQL isolado (PGlite), sem duplicar nada e sem tocar admin. **Não validado:** a tela logada em produção com uma pessoa sem os módulos.

## Contas da Takt Engenharia (28/10/2026)

**Pedido do usuário:** a equipe da Takt Engenharia tem e-mail `@taktengenharia.com.br` e precisa ser cadastrada. O login, o cadastro pelo admin e o pedido de acesso só aceitavam `@atrincorporadora.com.br`: a tela de login respondia "Só contas @atrincorporadora.com.br podem pedir acesso", e o "Cadastrar usuário" em Configurações recusava o e-mail.

**O que mudou:**
- **Lista única de domínios:** `ACCESS_DOMAINS = ['atrincorporadora.com.br', 'taktengenharia.com.br']` e `isAllowedEmail` em `src/application/access-request.ts`. O domínio estava repetido em três lugares (retorno do login, `/api/admin/invite` e pedido de acesso), e os três passaram a usar a lista. A conferência é por `@domínio` no fim do e-mail, então subdomínio ou domínio parecido (`ana@obra.taktengenharia.com.br`, `ana@faketaktengenharia.com.br`) continuam recusados.
- **Escolha de conta no Google:** o parâmetro `hd` passou de `atrincorporadora.com.br` para `*` (`src/app/login/actions.ts`). Com o domínio fixo, o Google escondia as contas da Takt. Com `*`, ele mostra qualquer conta de empresa (Google Workspace) e esconde as contas pessoais. Quem decide é o servidor, no retorno.
- **Textos:** a tela de login diz "conta Google da ATR ou da Takt", e o campo de e-mail do pedido de acesso também. As mensagens de recusa citam os dois domínios.
- **O que não mudou:** estar no domínio não basta. Só entra quem tem perfil no Obra 360, criado por um admin (Configurações → Cadastrar usuário ou "Cadastrar" no pedido de acesso). Muitas pessoas da Takt já têm conta no Auth compartilhado por causa do Takt Hub. O cadastro reaproveita essa conta e cria só o perfil do Obra 360, sem mexer no acesso delas ao Takt.

**Para cadastrar alguém da Takt:** em Configurações, informe o e-mail `@taktengenharia.com.br`, o papel e as obras. Avise a pessoa para entrar com o Google usando a conta da Takt. A pessoa também pode clicar em "Solicitar acesso" na tela de login, e o pedido aparece para o admin.

**Validação:**
- `tests/access-request.test.ts` ganhou um caso: aceita ATR e Takt com qualquer caixa, recusa Gmail, subdomínio, domínio parecido e e-mail vazio, e a mensagem de recusa cita os dois domínios. Typecheck e lint dos arquivos alterados sem erros.
- **Não validado:** o login real de uma conta `@taktengenharia.com.br` em produção, que depende do deploy. A tela de consentimento do Google é **Externa** (ver "Projeto compartilhado com o Takt Hub"), então não deve barrar contas de fora da ATR. Se barrar, a correção é no Google Cloud, e não no código.
