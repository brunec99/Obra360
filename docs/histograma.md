# Histograma de mão de obra (aba 7)

Entregue em 11/11/2026, a pedido do usuário, junto com o menu em grupos. Substitui a planilha
"ATR Histograma - Todas as obras" (aba Geral: Obra, Data, Empresa, Função, Número de funcionários,
Observação), que as obras preenchiam uma linha por empresa × função × dia.

**Situação:** código, testes e migração prontos e validados localmente. **A migração 0045 ainda não foi
aplicada no Supabase e o histórico da planilha ainda não foi importado.** Sem a 0045 a aba responde
"indisponível" e as demais seguem normais.

**Atualização de 11/11/2026 (noite):** a migração foi aplicada no `takt-hub` pela CLI do Supabase, a pedido do usuário, e conferida no catálogo (tabela, RLS ligada, grant para `service_role`, sem acesso de `anon`). O histórico da planilha foi importado: 28.789 linhas (BLT 10.432, ESZ 6.954, MZN 6.724, ATM 2.948, BRZ 924, TAU 807), 50.010 homens-dia. Ficaram de fora LMM (465), MYS (2.977) e AMA (190), que não existem como obra no sistema. Desde então o Histograma do SGI (App-ATR) lê `works` e `headcount_entries` deste banco, pela API REST, no lugar da planilha. A tela ainda não foi aberta logada em produção.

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
5. **Acesso:** módulo liberado por pessoa (`histograma` em `RESTRICTED_SECTIONS`). Quem tem o módulo e a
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
- Sem PDF e sem modo de campo offline.
