# Entrada só pelo Portal Inteligência (login único da ATR)

**01/12/2026, publicado como V1.6.1 (commit `84092baa1615`).** O Obra 360 deixou de ter login próprio. A única entrada é o Portal Inteligência
(`https://inteligencia.atrincorporadora.com.br`), como nos demais sistemas da ATR. O pedido veio do Thiago (AIRON Labs),
no documento "Padrão de login e acesso dos sistemas da ATR" (e-mail de 01/12/2026). O mesmo padrão foi aplicado no SGI.

## A regra: duas camadas

| Camada | Quem decide | O quê |
| --- | --- | --- |
| Entrada | Portal | Conta, senha ou Google, segundo fator, troca de senha, convite e pedido de acesso. O admin do Portal libera o Obra 360 por pessoa. |
| O que a pessoa faz lá dentro | Obra 360 | Papel, obras e módulos, editados pelo admin do Obra 360 em Configurações. |

O Portal não manda papel: o token traz só e-mail, nome e id. Estar liberado no Portal é condição para entrar, mas não
basta para ver nada.

## O que mudou no código

1. **Sem sessão, vai para o Portal** (`src/proxy.ts`). As rotas `/api/` continuam respondendo 401, agora com
   "Sessão expirada. Entre de novo pelo Portal Inteligência.". O desvio do `?code=` do Supabase para o
   `/auth/callback` saiu.
2. **Volta para a página em que a pessoa estava.** O Portal não leva parâmetro de volta, então o caminho pedido fica
   num cookie curto (`obra360_destino`, 15 minutos, `httpOnly`, `SameSite=Lax`, `Path=/portal-login`), gravado só em
   navegação de página (nunca em pré-carregamento nem em busca RSC). `/portal-login` lê o cookie depois da troca do
   token, confere que é caminho interno (`safeReturnPath`: recusa `//outro-site`, barra invertida, endereço absoluto,
   caractere de controle e os próprios endereços de entrada) e o apaga. Sem cookie, o destino é `/obras`. Código em
   `src/infrastructure/auth/portal-entry.ts`.
3. **Saiu o login próprio:** a tela `/login`, o início do login com Google (`/login/google`), o retorno do OAuth
   (`/auth/callback`, que também criava o perfil do admin inicial) e o cookie assinado do pedido de acesso
   (`access-request-token.ts`). O provedor Google **não** foi desligado no Supabase: o Auth é dividido com o Takt Hub,
   que continua usando.
4. **`/login` virou só um desvio** (`src/app/login/route.ts`): com sessão, segue para o `?redirect=`; sem sessão, vai ao
   Portal guardando o caminho. Fica para os links antigos continuarem funcionando: e-mails já enviados, o
   "Entrar de novo" das telas de campo (`/campo/diario`, `/campo/terminalidade`, vistoria de segurança) e a página de
   privacidade.
5. **Saiu o pedido de acesso próprio:** o formulário "Solicitar acesso", a ação que gravava em `access_requests`, as
   rotas `/api/admin/access-requests` e o painel "Pedidos de acesso" de Configurações. A tabela `access_requests`
   (migração 0032) fica no banco, sem uso; nenhuma migração nova. Quem não tem acesso pede pelo Portal, e o admin do
   Portal aprova em Solicitações.
6. **"Sair do sistema" volta ao Portal** (`src/app/(app)/sign-out.ts`). Continua encerrando só a sessão deste navegador
   (`scope: 'local'`), para não derrubar a mesma pessoa no Takt Hub.
7. **Falha na entrada** mostra a página "Não foi possível entrar no Obra 360", com a mensagem fixa (`MENSAGENS_PORTAL`)
   e o botão "Voltar ao Portal Inteligência". Antes ela ia para a tela de login com `?error=`.

## Primeiro acesso: caminho B (decisão do usuário)

O documento do Thiago deixou duas opções para quem chega pelo Portal sem perfil no Obra 360:

- A: o admin cadastra antes (comportamento de até então, sem o Google);
- B: quem chega sem perfil ganha conta e perfil sem obra e sem módulo, e o admin completa depois.

**O usuário escolheu B em 01/12/2026.** Como ficou (`src/infrastructure/auth/portal-login.ts`):

- Sem conta no Auth, o kit do Portal cria uma, com a marca `app_metadata.portal_kit = { app: 'obra360', v: 1 }` e o nome
  do Portal em `user_metadata.full_name`. **Efeito aceito pelo usuário:** como o Auth é dividido, essa conta passa a
  existir também no Takt Hub, que continua decidindo sozinho o que ela vê.
- Sem perfil, nasce um perfil `viewer`, `work_ids` vazio e sem módulo, com o nome do Portal (ou o começo do e-mail). A
  gravação é `upsert` com `ignoreDuplicates`: perfil que já exista (outra aba, cadastro do admin no mesmo instante)
  nunca é sobrescrito.
- Perfil existente não é tocado: papel, obras, módulos e nome continuam sendo do admin.
- Em Configurações, o painel **"Aguardando liberação"** lista quem não é admin e não tem obra liberada (nome e
  e-mail). Ele substitui os "Pedidos de acesso" e some quando não há ninguém. O filtro "Sem obra liberada" da grade já
  existia.
  *Desde 20/12/2026* ([classes de usuário](classes-usuario.md)) quem chega pelo Portal entra também sem classe, e o painel
  lista quem não é admin e está sem obra ou sem classe; o filtro "Sem classe" mostra essas pessoas.
- **Excluir um perfil não tira o acesso** se o Obra 360 continuar liberado no Portal: a pessoa volta como consulta sem
  obra. Para tirar de vez, revogar no Portal. Os textos da exclusão e do manual dizem isso.

O cadastro em Configurações continua existindo, para a pessoa já chegar com papel e obras.

## Marca do cadastro feito pelo admin (correção)

O kit do Portal só aproveita uma conta **existente** se a origem dela for comprovada (proteção contra conta criada por
terceiro com o e-mail do funcionário): marca do kit, convite, conta só com Google, criada antes do corte
(`CORTE_CONTA_EXISTENTE`, 21/11/2026) ou `app_metadata.origem` numa lista aceita. O cadastro em Configurações criava a
conta sem nada disso. Resultado: quem foi cadastrado depois de 21/11 era recusado pelo Portal com "Não foi possível
confirmar a sua conta", mesmo liberado. A consulta de 01/12/2026 achou dois perfis nessa situação (cadastrados em 23 e
24/11).

Correção, toda fora da pasta do kit:

- `/api/admin/invite` cria a conta com `app_metadata.origem = 'obra360-admin'` (`ORIGEM_CADASTRO_ADMIN`);
- `configDoReceptor` aceita essa origem (`origensConfiaveis: ['obra360-admin']`; antes, lista vazia);
- as duas contas existentes receberam a mesma marca no Auth em 01/12/2026, antes da publicação (só acrescenta a
  chave; `providers` conferido intacto; o Takt não lê essa origem). A consulta depois da gravação não achou mais
  nenhum perfil com conta sem origem comprovada.

Conta já existente (do Takt, por exemplo) que o admin cadastra não recebe a marca: ela vale pelo que já tem.

## Validações

- Testes: `tests/portal-login.test.ts` (conta nova criada com a marca do kit e perfil consulta sem obra; conta do Takt
  sem perfil ganha perfil sem conta nova; perfil existente não é gravado; cadastro do admin depois do corte entra com
  a marca e é recusado sem ela; pré-sequestro continua recusado), `tests/portal-entry.test.ts` (caminho de volta e
  cookie) e `tests/e2e/smoke.spec.ts` (`/login`, rota protegida e `/auth/callback` levam ao Portal, `/login/google`
  some, `/portal-login` sem token mostra o erro com o botão do Portal).
- `npm run verify:portal-kit`: a pasta do kit não mudou.

## Antes de publicar: quem precisa estar liberado no Portal

Levantamento do Thiago (01/12/2026): 40 perfis no Obra 360, 33 com o Obra 360 liberado no Portal. Sem liberação no
Portal, a pessoa deixa de entrar. O usuário ficou de liberar ele mesmo:

- já têm conta no Portal, falta liberar o Obra 360: Giovanna, Jennefer, Wilmar;
- sem conta no Portal, convidar: Tathiana, Flávia (SST), Kerolyne (SST), Luiz Surecki e as duas contas externas da
  Normatiza (decisão do usuário: continuam).

## Publicação (01/12/2026)

- Obra 360: `ssh atr-publicar obra360 publicar 84092baa1615`, sem migração, sem variável nova. Conferido de fora:
  `/obras`, `/login` e `/auth/callback` levam ao Portal (303); `/login/google` dá 404; `/api/planning` sem sessão dá
  401; `/portal-login` sem token mostra a página de erro (401).
- SGI: publicado junto, commit `cdd26783d7e3` (ver o PROJETO.md do SGI).
- E-mail de resposta ao Thiago enviado em 01/12/2026, com o que foi feito nos dois sistemas.

## Revisão do Thiago (01/12/2026, noite)

O Thiago revisou os commits do Obra 360 e do SGI (e-mail "Padrão de login único dos sistemas (Portal)", 01/12/2026
20h30). Feito no Obra 360, na V1.12.1:

1. **Desvio para outro site pelo destino (corrigido).** O `safeReturnPath` conferia o `//` no texto de entrada e
   devolvia o caminho já normalizado: `/a/..//site.com`, `/.//site.com` e `/%2e//site.com` viravam `//site.com`, e
   o `/login?redirect=` mandava quem já estava logado para fora do domínio. Agora: (a) o resultado normalizado que
   começa com `//` é recusado; (b) segunda trava, `internalRedirectUrl(caminho, origem)`, nos dois lugares que
   redirecionam (`/login` e o `paraDestino` do `/portal-login`): só segue se `new URL(destino, origem).origin` for a
   origem do Obra 360; senão, vai para `/obras`. Os três casos dele e mais dois (`%2E`, `%2e%2e`) estão no
   `tests/portal-entry.test.ts`.
2. **Conta que já existia sem a marca.** O cadastro em Configurações reaproveita a conta que já existe (criada
   pelo Takt, por exemplo). Não gravamos a marca `obra360-admin` nela (seria o próprio sistema se dando a prova de
   origem; o Thiago concordou). Agora o cadastro confere a conta com a mesma regra do kit
   (`contaEntraPeloPortal`, que chama `motivoContaConfiavel` com o corte e as origens do `configDoReceptor`) e, se
   o kit for recusá-la, a resposta leva `aviso` e a tela mostra "[e-mail] cadastrado, mas ainda não entra.", um
   aviso que fica até o admin fechar, dizendo para chamar o Thiago. O perfil é criado do mesmo jeito.
3. **Tabela `access_requests` apagada.** Ela guardava nome, e-mail e mensagem de quem pediu acesso e não tinha
   mais uso. Migração `0065_drop_access_requests.sql` (`drop table if exists`); a conferência da 0032 saiu do
   `migrations.ts`. A ordem em relação à publicação não importa: nenhum código usa a tabela desde a V1.6.1.
4. **Matcher do proxy.** O filtro por extensão (`.png`, `.svg`, `.wasm`...) agora vale só fora de `api/`:
   `/api/...png` passa pelo proxy como qualquer API. Nada vazava antes (as rotas conferem a sessão), é só para não
   depender disso.

A origem `obra360-admin` fica como está (resposta dele). No SGI, os pontos dele (sessões antigas do Google, comentário
do `empreiteiro-session.ts` e o `next` fixo) estão no PROJETO.md do SGI.

### Publicação da revisão (01/12/2026, noite)

- Obra 360: `ssh atr-publicar obra360 publicar da6c289311a1` (V1.12.1; antes estava `ff5aebb9a216`). Conferido de fora:
  `/login?redirect=/a/..//site.com` e `/login?redirect=/%2e//site.com` levam ao Portal sem gravar o cookie de volta;
  `/login?redirect=/obras/abc` grava; `/api/teste.png` responde 401 pelo proxy; `/api/planning` e `/portal-login` sem
  token, 401.
- Migração 0065 aplicada no `takt-hub` logo depois da publicação (28 pedidos apagados; `takt.access_requests` intacta).
- SGI: o commit `f518480ceb82` está no `master` com CI e Imagem verdes, mas `ssh atr-publicar sgi publicar` parou em
  "FALTA AUTH_GOOGLE_ID no .env": o script do servidor ainda confere a variável que o Thiago tirou. Pedido a ele, por
  e-mail, para tirá-la da conferência. Ele tirou em 02/12/2026, e o SGI foi publicado em `f518480ceb82` (antes
  `cdd26783d7e3`); `ver` enviado a ele.
- Respostas enviadas ao Thiago nas duas conversas (login único e FVS).

## Contas externas da Normatiza (04/12/2026)

Os TSTs da Normatiza (empresa terceirizada de SST, contas `obrasnormatiza@gmail.com` e `obras4normatiza@gmail.com`)
avisaram no grupo de SST do Brizz que o Portal mostrava "Esta conta não tem acesso ao portal". A recusa era do Portal:
o convite das duas contas, previsto na lista acima, não tinha sido feito.

- O Thiago liberou as duas contas na Central de Inteligência, com o Obra 360, a pedido do usuário (e-mail de 04/12/2026).
- As contas do Auth existem desde 13/11/2026 (Google e e-mail, sem marca de origem) e passam no kit pela regra
  `anterior_ao_corte` (criadas antes de `CORTE_CONTA_EXISTENTE`).
- **Nenhuma das duas tinha perfil no Obra 360**: o perfil de 13/11 tinha sumido. Não foi apurado quando nem por quê.
  Com a autorização do usuário, os perfis foram criados direto no banco, numa transação, iguais aos dos TSTs da ATR
  que têm uma obra só: papel consulta + `tst`, obra Brizz, módulos `seguranca` (3.1) e `checklist` (3.2). Nomes vindos do
  Google: "Consultoria Normatiza" e "Obras4 Normatiza". Sem código nem migração.
- Falta: confirmar que eles entram e lançam a vistoria. Se fizerem vistoria em outras obras, liberar em Configurações.

## Perfil repassado pelo proxy (23/12/2026)

**Implementado, no ar desde 23/12/2026 como `V2.4.1`** (leva de otimização de 22–23/12/2026, pacote D2; nota em
[otimizacao/D2.md](otimizacao/D2.md)). Mexe no caminho de segurança. Sem mudança de tela, sem migração e sem variável
de ambiente nova. Quem entra e quem é barrado não mudou; a entrada pelo Portal e o kit não foram tocados.

**O que mudou.** Nos endereços de módulo (quase todas as telas e APIs da obra), o proxy já lia a linha de `profiles`
da pessoa para decidir o acesso, e a rota lia a mesma linha de novo. Agora a rota usa a leitura do proxy: uma leitura
de `profiles` a menos por requisição (duas a menos na rota que pedia o perfil duas vezes). Endereço aberto
(`/api/planning`, `/obras`, dashboard, configurações), quem está em `DEVELOPER_EMAILS` e endereço fora do proxy
continuam com uma ida ao Auth e uma leitura na rota, como antes. A ida ao Supabase Auth (`getUser()` no proxy) não
mudou. O ganho em milissegundos não foi medido; o que está conferido é a contagem de leituras.

**Como funciona** (`src/proxy.ts`, `src/infrastructure/auth/trusted-user.ts`, `src/infrastructure/auth/supabase-server.ts`):

- Depois de liberar o endereço de módulo, o proxy escreve três cabeçalhos junto com os da identidade
  (`x-obra360-user-id`, `-user-email`, `-user-sig`), e só se a identidade também seguiu: `x-obra360-profile` (o perfil
  em JSON, em base64url), `x-obra360-profile-at` (a hora da leitura, em ms) e `x-obra360-profile-sig` (HMAC-SHA256 de
  `"obra360-profile-v1"`, id, hora e conteúdo, com o mesmo segredo da identidade). O prefixo impede que uma assinatura
  de identidade valha como de perfil e o contrário (`trustedProfileHeaders`).
- A rota (`loadProfile`) só aceita o perfil se, nesta ordem: a identidade assinada do proxy está presente e é da mesma
  pessoa; os três cabeçalhos existem, no formato; a assinatura confere, em tempo constante e antes do `JSON.parse`; a
  hora não está no futuro nem passou de **30 s** (`TRUSTED_PROFILE_MAX_AGE_MS`); o conteúdo é um perfil no **formato
  exato** (só as oito chaves conhecidas, id UUID, papel entre os quatro, obras e módulos como listas de texto); e o id
  de dentro é o da pessoa (`trustedProfileFrom`). Qualquer falha devolve nada, e a rota lê o banco, como antes.
- Teto de **4.096 caracteres** no conteúdo; acima disso o proxy não repassa. Medido: 15 obras e os 25 módulos = 1.543;
  64 obras = 4.091; 70 obras não cabem (a rota lê o banco).
- `profileFromRow` é a conversão da linha de `profiles`, usada pelos dois lados. O acesso local sem login
  (`DEV_AUTH_BYPASS_PROFILE_ID`) não consulta cabeçalho nenhum. `getAuthUser`, `getRouteAccess`, `requireModuleAccess`
  e `getRouteProfile` não mudaram de contrato.
- Nada fica guardado entre requisições: cada uma lê `profiles` no proxy. Papel rebaixado, obra ou módulo retirado
  valem na requisição seguinte.

**Decisões:**

- **Assinar o perfil, e não confiar no fato de o proxy ter rodado.** Nos endereços fora do `matcher` (`/campo/…`,
  `/checklist/…`, `/api/publico/…`, páginas com sufixo de imagem) a rota recebe os cabeçalhos do navegador intactos;
  ali vale só a assinatura. Nos endereços que passam pelo proxy, ele apaga todo `x-obra360-*` que veio do navegador e
  escreve os seus.
- **`getUser()` não foi trocado por `getClaims()`.** Dependeria de o Supabase assinar os tokens com chave assimétrica
  (o Auth é dividido com o Takt Hub e com o kit do Portal: é assunto para combinar com o Thiago) e de aceitar que
  sessão encerrada, conta banida ou apagada continue valendo até o token vencer.
- **Sem memo do perfil por requisição nas rotas.** O `cache()` do React não vale em Route Handler; a chave estável que
  existe é detalhe interno do Next, e o ganho ficou quase nulo depois de as rotas passarem a usar o perfil que o
  "gate" devolve.

**Validação:**

- `tests/trusted-user.test.ts` foi de 10 para 23 testes: sete de funções puras (aceito, adulterado, de outro usuário,
  vencido, vindo só do cliente, fora do formato, tamanho) e seis que rodam o `proxy()` de verdade, com o Supabase
  respondido dentro do teste. Conferido por mutação: sem a conferência da identidade, sem a validade, sem o id de
  dentro, sem a assinatura, sem o formato exato e sem a limpeza dos cabeçalhos no proxy, ao menos um teste falha em
  cada caso.
- Os 23 arquivos de teste que tocam acesso, rotas, portal e `module-access`: 269 de 269. `tsc --noEmit`, ESLint e
  Prettier limpos nos quatro arquivos do pacote.
- Conferência avulsa, fora do repositório, com o `proxy()` e as funções da rota de verdade: endereço de módulo com
  zero leituras na rota e perfil idêntico; conteúdo trocado para admin recusado; perfil rebaixado no banco valendo na
  requisição seguinte.
- **Revisão de segurança independente do D2 (23/12/2026): nenhum achado alto nem médio.** Dois pontos baixos: um foi
  corrigido no mesmo dia e o outro ficou como pendência (abaixo).
- **Não validado:** o sistema rodando (`next dev`, `next build`, e2e, navegador logado) e a suíte inteira da CI.

**Pontos baixos da revisão de segurança:**

- **Feito (23/12/2026): tamanho mínimo do segredo dedicado.** `OBRA360_TRUSTED_HEADER_SECRET` só vale com 32
  caracteres ou mais (`TRUSTED_HEADER_SECRET_MIN_LENGTH`, em `trustedHeaderSecret`); sem ele, ou com menos que isso, a
  assinatura usa a `SUPABASE_SERVICE_ROLE_KEY`, que é longa e já é exclusiva do servidor. Um valor curto deixaria
  calcular a assinatura de outra pessoa por tentativa (id e e-mail são conhecidos de quem está logado). O
  `.env.example` diz a regra. Entra na mesma publicação (`V2.4.1`); se o servidor tiver um segredo dedicado curto, ele
  passa a ser ignorado sem aviso.
- **Pendência: a assinatura da identidade repassada pelo proxy não tem validade.** `x-obra360-user-sig` é a mesma para
  a mesma pessoa enquanto o segredo não mudar. Já era assim antes deste trabalho; só o perfil tem os 30 s. O alcance é
  pequeno: num endereço que passa pelo proxy o cabeçalho do navegador é apagado, e o cabeçalho nunca vai ao navegador;
  num endereço fora do proxy, um cabeçalho copiado de dentro do servidor valeria até o segredo mudar. Recomendação:
  dar à identidade a mesma hora assinada do perfil, num pacote próprio.

**Outras pendências e riscos:**

- **Diferença de milissegundos:** um acesso retirado entre a leitura do proxy e a execução da rota deixa passar a
  requisição em andamento; a seguinte já vê o perfil novo.
- **Conferência repetida com o mesmo dado:** a rota continua repetindo a regra do módulo, mas sobre a leitura do
  proxy. Contra erro de regra ou de `matcher` as duas camadas continuam; contra uma leitura errada do proxy, não.
- **Campo novo no perfil:** quem acrescentar campo em `profileFromRow` precisa acrescentá-lo em `forwardableProfile` e
  `PROFILE_KEYS`. Se esquecer, o repasse para de acontecer (a rota volta a ler o banco) e o teste de ida e volta
  falha.
- Os testes de ponta a ponta dependem dos nomes internos do Next (`x-middleware-override-headers`) e do formato do
  cookie do `@supabase/ssr`; uma atualização pode exigir ajuste no teste, não no código.
- Achados fora do pacote, não corrigidos: o cliente do PostgREST repete sozinho a leitura quando recebe 503 (a leitura
  de `profiles` do proxy herda essa espera quando o banco está fora); e vale conferir no sistema rodando se o Next
  esconde `rsc` e `next-router-prefetch` do proxy, de que `isPageNavigation` depende.
- `src/app/api/terminalidade/commands/route.ts` ainda chama `getRouteProfile()` em vez de usar o perfil do "gate",
  como as outras rotas. É endereço de módulo: com este pacote já não lê o banco, e a segunda leitura só continua para
  quem está em `DEVELOPER_EMAILS`.

## Pendências

- O usuário libera no Portal as pessoas da lista acima (até lá, elas não entram). As duas contas da Normatiza
  foram liberadas em 04/12/2026 (seção acima).
- Conferir logado: entrada pelo Portal, volta para a página de um link de e-mail, "Sair do
  sistema" voltando ao Portal e o primeiro acesso de alguém sem perfil aparecendo em "Aguardando liberação".
- Perfil repassado pelo proxy (23/12/2026): publicar com a leva (`V2.4.1`), conferir logado e dar validade à
  assinatura da identidade repassada pelo proxy (seção acima).
- O texto da página de privacidade ainda é sobre o login com Google do Takt Hub e do BI (revisão jurídica pendente).
