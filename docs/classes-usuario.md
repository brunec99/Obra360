# Classes de usuário (20/12/2026)

**Estado:** **publicado em 22/12/2026 como V2.2.1**, commit `55399578b06d` (anterior no ar: `dd1000779dcf`, V2.1.5). Migração `supabase/migrations/0083_user_classes.sql` **aplicada no `takt-hub` em 22/12/2026**, antes da publicação. Falta a conferência logada e o administrador resolver os 20 com "acesso anterior" (ver Pendências).

## O pedido

O usuário, em 20/12/2026: "a gestão de liberações está difícil. Vamos revolucionar a tela módulos. Permita criar classes de usuário e em módulos atrelar ao menos uma dessas classes por usuário. A ideia é ter pré-definido o que cada classe pode acessar ou não para facilitar a gestão dessas liberações."

Antes de codar, como pede o combinado de UX (modelo publicado com formato real, dados de exemplo e regras numeradas), foram mostrados três quadros: o quadro "Classes de usuário" em Configurações, a grade de usuários na visão Classes e a página das 16 regras, cada uma com a recomendação e a alternativa. Resposta: "aprovado, pode implementar". Valeram todas as recomendações; nenhuma alternativa foi escolhida.

## O que muda para quem usa

Até aqui o administrador liberava cada módulo pessoa a pessoa, na visão "Módulos" da grade de usuários (Configurações → Usuários). Desde as classes:

- **Quadro "Classes de usuário"** em Configurações (só admin), acima da grade de usuários. Cada coluna é uma classe, com o número de pessoas que a têm; cada linha é um módulo do menu (mais as permissões que não são tela, como "Concluir apontamentos"). O Dashboard da obra e as Configurações da obra continuam abertos a todos e não entram. Marcar ou desmarcar deixa a célula **pendente** (tracejada) até **"Salvar alterações"** ("Descartar" desfaz); antes de salvar, a barra diz quem ganha e quem perde cada módulo, descontando quem continua com ele por outra classe. Salvo, vale na hora para todos da classe.
- **Cada classe** se renomeia, ganha descrição, se duplica e se exclui pelo nome da coluna. Excluir só sem membros: com membros, o aviso diz quantos são. **"+ Nova classe"** e **"Duplicar classe"** criam outra.
- **Grade de usuários** com três visões: **"Obras"** (sem mudança), **"Classes"** (uma coluna por classe para dar ou tirar a classe da pessoa, e, nas quatro últimas colunas, os avisos por e-mail por pessoa) e **"Acesso final"** (só leitura: a grade de módulos de antes, dizendo de qual classe veio cada marca; a do acesso anterior em âmbar).
- **Quem tem duas classes recebe a soma.** A última classe de quem não é admin não sai com um clique.
- **Sem classe** (quem chega pelo Portal) não abre módulo e aparece em "Aguardando liberação" até ter obra e classe. **Acesso anterior** (quem não bateu com nenhuma classe na troca) mantém a lista de módulos de antes, sem edição por célula, e ganha uma sugestão de classe com o que ganharia e o botão **"Aplicar"**. Filtro novo: "Todas as classes", cada classe, "Sem classe" e "Acesso anterior (a conferir)".
- **Lote:** a barra de seleção leva **Obras, Classes e Avisos** (no lugar de Obras e Módulos). Liberar e Revogar contam só quem muda; a revogação nunca tira a única classe de alguém.
- **"Cadastrar usuário"** pede o papel e ao menos uma classe (para Admin não pede).
- **Papel, obras e avisos continuam por pessoa.** Admin vê tudo e não precisa de classe; os avisos valem para ele só se marcados.
- **A Claudia não muda classes.** O manual dela e as respostas sobre liberação passaram a falar de classes.

## As 16 regras (decisões aprovadas)

1. **O que é uma classe.** Um conjunto de módulos e permissões definido uma vez. Só o admin cria, renomeia, duplica e exclui, em Configurações, no quadro "Classes de usuário".
2. **Ao menos uma classe por pessoa, podendo ter várias.** Com duas ou mais, a pessoa recebe a soma. (Alternativa não escolhida: uma classe só por pessoa.)
3. **Sem ajuste individual de módulo.** O acesso vem só das classes; caso fora do padrão vira classe complementar, como "Concluir apontamentos". (Não escolhida: módulo a mais numa pessoa, em amarelo.)
4. **O papel continua por pessoa.** A classe diz quais telas a pessoa abre; o papel, se ela edita. (Não escolhida: papel dentro da classe.)
5. **Obras continuam por pessoa.** A classe vale em todas as obras liberadas para a pessoa.
6. **Avisos por e-mail ficam fora das classes.** Lista de presença, embargo do checklist, divergência de nota e empresa sem ligação com o Sienge ficam em 4 colunas da visão Classes, por pessoa, e entram no lote. (Não escolhida: avisos dentro das classes.)
7. **Admin vê tudo e não precisa de classe.** Células de classe do admin em cinza, sem clique; os avisos do admin continuam marcáveis.
8. **Editar uma classe pede Salvar.** Célula pendente (tracejada) até "Salvar alterações"; a barra diz antes quem ganha e quem perde; salvo, vale na hora para todos da classe.
9. **Excluir classe só quando ninguém a tem.** Com membros, o aviso diz quantos são e o filtro "Por classe" mostra quem. (Não escolhida: excluir passando os membros para outra classe.)
10. **A última classe não sai com um clique.** Para trocar, dê a nova e retire a antiga; para cortar o acesso, retire as obras ou exclua o usuário.
11. **Quem chega pelo Portal entra sem classe** e aparece em "Aguardando liberação" até ter obra e classe. O cadastro manual pede papel e classe.
12. **Lote com obras, classes e avisos.** Liberar e Revogar contam só quem muda; a revogação nunca tira a única classe de alguém.
13. **Visão "Acesso final" para conferir.** A grade de módulos de antes, só leitura, com a origem de cada marca; a do acesso anterior em amarelo (âmbar na tela).
14. **Migração em duas etapas.** Na publicação, quem bate já sai com a classe; os demais ficam com o "acesso anterior" e uma sugestão, que o admin aplica quando quiser, uma a uma ou em lote. (Não escolhida: dar a classe mais próxima a todos na publicação.)
15. **Claudia e manual.** O manual e as respostas sobre liberação falam de classes; a Claudia não muda classes.
16. **Nomes das classes.** Os 8 nomes são sugestões tiradas do uso de 20/12/2026; dá para renomear e ajustar as marcas depois da publicação, e quem tem a classe acompanha.

## As 8 classes semeadas

Montadas a partir das liberações de 20/12/2026 dos 49 usuários que não são admin. "Pessoas previstas" é quem bate exatamente com a classe na leitura de 20/12/2026; a contagem real sai na aplicação da 0083.

| Classe | Módulos | Pessoas previstas |
| --- | --- | --- |
| Engenharia da obra | longo prazo, vagões, médio prazo, curto prazo, Quadro de Restrições, Controle de custos, terminalidade, segurança do trabalho, histograma, produtividade, Diário de Obra, Estoque, checklist, modelo federado, arquivos IFC, dívidas, integrações (17) | 17 |
| Coordenação de obras | médio prazo, curto prazo, Controle de custos, terminalidade, segurança do trabalho, Diário de Obra, Estoque, checklist, modelo federado, arquivos IFC (10) | 2 |
| Planejamento corporativo | longo prazo, médio prazo, curto prazo, Quadro de Restrições, Controle de custos, segurança do trabalho, produtividade, Estoque, modelo federado, arquivos IFC, dívidas, integrações (12) | 1 |
| Suprimentos | longo prazo, vagões, médio prazo, curto prazo, Estoque, Suprimentos (6) | 1 |
| Administrativo de obra | histograma, produtividade, Diário de Obra, Estoque (4) | 2 |
| Segurança do trabalho | segurança do trabalho, checklist (2) | 8 |
| Diretoria | longo prazo, médio prazo, curto prazo, Quadro de Restrições, terminalidade (5) | 1 |
| Concluir apontamentos (complementar) | a permissão "Concluir apontamentos" (1) | 2, somada a outra classe |

## Desenho técnico

- **Banco (0083):** tabela `user_classes` (`id` texto, `name` único sem diferença de caixa, `description`, `modules text[]` com seções e permissões, nunca avisos, `position` da coluna, `created_at`, `updated_at`, `updated_by`), RLS ligada sem política e `grant` explícito para `service_role` (no `takt-hub` a exposição automática de tabela nova está desligada). Coluna `profiles.class_ids text[] not null default '{}'`: vazia = sem classe.
- **A lista que o sistema lê não mudou.** `profiles.module_access` (`User.modules`) continua sendo o que o proxy, as rotas, os e-mails (`.contains('module_access', …)`) e os agendadores leem. Ela passa a ser **materializada**: classes da pessoa + avisos marcados nela (`effectiveModules`). Quem não tem classe fica com a lista que tinha (o "acesso anterior").
- **Quem recalcula:** `src/infrastructure/repositories/supabase/user-class-repository.ts`. Toda gravação que muda as classes de alguém (dar, tirar, "Aplicar", lote) ou o que uma classe acessa (salvar a classe) regrava `class_ids` e `module_access` só de quem muda. Não mexe em `profiles.updated_at`, como a marca de TST.
- **Regras puras:** `src/application/user-classes.ts`, usadas pela rota, pela tela e pelos testes: catálogo das classes (`CLASS_MODULES`: o que se libera por pessoa, menos os avisos e os abertos), avisos (`NOTICE_MODULES`), `effectiveModules`, situação da pessoa (`classStatus`: admin, com classe, acesso anterior ou sem classe), origem de cada marca (`moduleSources`, visão Acesso final), última classe (`isLastClass`), lote (`classBatchChange`), impacto de salvar (`classEditImpact`), sugestão (`suggestClasses`: menor perda e, empatando, menor ganho; com duas classes, a segunda só se tiver até 2 módulos), validação de nome e descrição e id a partir do nome.
- **Fora do snapshot.** `class_ids` não entra no `commit_planning`, que não conhece a coluna e não a altera (como `tst`, da 0040). O mapeador (`mappers.ts`) lê `class_ids` em `User.classIds`, quando a coluna existe.
- **Rota `/api/admin/classes`** (só admin): `GET` lista as classes (sem a 0083, responde `unavailable: true` e a tela mostra o aviso); `POST` com `action` `create` (com `copyFrom` para duplicar), `update`, `delete` (só sem membros), `assign` (célula; a última classe não sai), `replace` ("Aplicar" a sugestão) e `batch` (lote). Recusa de regra volta 400 com a frase para a tela; sem a 0083, 503.
- **Comandos `set_module_access` e `set_access_batch`** passaram a aceitar **só os avisos** por pessoa; módulo ou permissão (inclusive "Concluir apontamentos") é recusado com `CLASS_MODULES_MESSAGE` ("Os módulos agora vêm das classes de usuário…"). No lote, para o admin contam só os avisos (`accessBatchChange`).
- **Cadastro manual:** `/api/admin/invite` aceita `classIds` e grava `class_ids` e `module_access` da pessoa nova (`classesForNewProfile`). Quem não é admin precisa de ao menos uma classe quando há classes cadastradas ("Escolha ao menos uma classe para a pessoa."). Sem a 0083, o cadastro segue como antes, sem módulo.
- **Registro de migrações:** `MIGRATION_CHECKS` ganhou `0083_user_classes` (sonda a tabela `user_classes`, não crítica). Sem ela: "O quadro 'Classes de usuário' e a visão Classes da grade de usuários ficam indisponíveis. Os acessos de hoje continuam valendo, mas não dá para mudá-los."
- **Tela:** gancho `src/modules/configuracoes/use-user-classes.ts`: lê e grava pela rota, e a rota devolve as pessoas regravadas (classes e módulos), que ficam por cima do planejamento carregado (`mergeUsers`) até a próxima recarga dele. O planejamento do admin passa de 15 MB e não desce de novo a cada clique; da sobreposição valem só os módulos das classes, e os avisos seguem os do planejamento (marcar um aviso logo depois de dar a classe aparece na hora). Quadro das classes em `user-classes.tsx` (linhas na ordem do menu, 1.1 a 4.2, com "Concluir apontamentos" logo depois do 4.1, as telas de apoio e Suprimentos no fim; "complementar" marca a classe que só leva permissões), grade de usuários em `users-table.tsx`, tour de Configurações (`src/modules/tour/pages/configuracoes.ts`).
- **Claudia:** manual em `src/modules/agente/manual/` (seção nova `configuracoes-classes-usuario`; `acesso-perfis-modulos`, `configuracoes-usuarios-acessos` e as frases de liberação das demais telas reescritas) e as recusas de `agent-global-tools.ts` (Suprimentos) e `agent-restriction-tools.ts` (Quadro de Restrições), que agora mandam pedir uma classe com o módulo. Nenhuma ferramenta da Claudia grava classe.

## Plano de migração

1. **Aplicar a 0083 antes de publicar** o código. Ela só acrescenta: vale com a versão no ar (que não lê nada dela) e com a nova. Sem ela, a versão nova recusa liberar módulo por pessoa e não tem as classes, ou seja, o admin ficaria sem como mudar acesso.
2. Na aplicação, a 0083 cria as 8 classes e dá a classe a quem bate **exatamente** com uma classe ou com uma classe somada a uma complementar de até 2 módulos (avisos fora da comparação; empate vai para a classe sozinha e, depois, para a coluna mais à esquerda). Admin não recebe classe. Pode ser rodada de novo: não recria classe existente e só atribui a quem ainda não tem.
3. **No dia, ninguém ganha nem perde acesso.** Na leitura de 20/12/2026: 49 usuários não admin, **32 batem** com uma classe e saem com ela, **17 ficam com o "acesso anterior"** (combinações avulsas, de liberações em datas diferentes). Nenhum dos 17 perderia acesso indo para a classe mais próxima; todos ganhariam de 1 a 13 módulos. Os 3 admins não precisam de classe. Numa segunda leitura no mesmo dia, com liberações mexidas em outra frente, deu 28 e 20: a contagem real é a do dia da aplicação.
4. Depois, o admin resolve os 17 na grade (filtro "Acesso anterior (a conferir)"), com "Aplicar" na sugestão ou outra classe, uma a uma ou em lote.

## Validações

Feitas em 21/12/2026, na pasta de trabalho `Obra360-classes` (ramo `classes-usuario`, a partir do `origin/main` de 20/12/2026), sem commit:

- **Sequência do CI** com as variáveis do `ci.yml`: `verify:portal-kit` (26 arquivos conferidos, pasta intacta), `typecheck` limpo, `lint` sem erro (36 avisos, nenhum novo de erro), `format:check` limpo, `npm test` **3.050 de 3.050** (inclui `tests/user-classes.test.ts` com 8, `tests/user-list-classes.test.ts` com 6, `tests/module-access.test.ts` reescrito para a recusa de módulo por pessoa e `tests/tour-targets.test.ts` com os alvos novos do quadro), `validate:migrations` OK e `next build` OK. E2E de fumaça com `CI=1`: 12 de 12.
- **0083 em PGlite** (cópia das tabelas e dos perfis lidos do `takt-hub` em 20/12/2026, só leitura): cria as 8 classes, dá a classe a quem bate e, rodada de novo, não muda nada (8 classes, `module_access` igual). A contagem variou entre as leituras do mesmo dia porque as liberações estavam sendo mexidas em outra frente (Controle de custos e vagões de alguns engenheiros): na primeira, 32 com classe e 17 com acesso anterior; na segunda, 28 e 20. A lógica foi conferida nas duas; o número de verdade é o do dia em que a 0083 for aplicada, e nenhum caso perde acesso na aplicação.
- **Tela em prévia com APIs simuladas** (`next dev` com banco falso e o Playwright respondendo `/api/*`, 8 pessoas de exemplo: admin, 5 com classe, 1 com acesso anterior e 1 sem classe), em 1440 px e 390 px:
  - Quadro: retirar 3.5 Estoque da Coordenação de obras deixa a célula âmbar tracejada, o rodapé "10 → 9" e a barra "1 alteração não salva em Coordenação de obras: retirar 3.5 Estoque. Ao salvar, 1 pessoa perde o 3.5 Estoque; nenhuma o mantém por outra classe."; marcar e desmarcar de novo some com a alteração; "Salvar alterações" grava uma vez (`update`) e a pessoa da classe fica sem o Estoque, com o aviso dela preservado.
  - Classe: abrir pelo nome mostra o editor com "Excluir" travado (1 pessoa tem a classe); "Duplicar" propõe "Cópia de …" e cria com os módulos da original; nome repetido sem diferença de acento ("diretória") é recusado com "Já existe uma classe com esse nome."; a classe nova, sem ninguém, exclui depois da confirmação.
  - Grade: visões Obras, Classes e Acesso final; admin em cinza; "Acesso anterior · 12 módulos" com a sugestão e "Aplicar" (grava `replace` e a pessoa passa a ter a classe); "Sem classe" em quem não tem; Acesso final com as marcas do acesso anterior em âmbar.
  - Sem a 0083 (`unavailable`): o quadro mostra o aviso da migração e a grade segue com o acesso anterior.
  - Nenhum erro no console além do 400 esperado do nome repetido; documento sem rolagem perdida (`scrollTop` 0).
- Manual e versão: `node --import tsx --test tests/agent*.test.ts tests/app-version.test.ts` verde em 20/12/2026 (184 testes), com o manual dentro dos tetos (seção até 9.000 caracteres, índice até 25.000; o índice está em 24.935, quase no teto).

## Publicação (22/12/2026)

O usuário, em 22/12/2026: "eu acho que não foi para frente aquele menu que permite criar tipos de usuário […] se isso não foi para frente, isso tem que ir" e, depois, "pode aplicar a 0083 e publicar a V2.2.1".

- O ramo foi trazido para o `origin/main` de 22/12/2026 (`a1307fe`, V2.1.5); o único conflito foi `src/domain/app-version.ts` (V2.2.1 no topo com a data 22/12, commit `dd1000779dcf` preenchido na V2.1.5).
- Sequência do CI refeita na pasta de trabalho: `verify:portal-kit`, `typecheck`, `lint` (0 erros, 36 avisos), `format:check`, `npm test` **3.066 de 3.066**, `validate:migrations`, `next build` e a fumaça no navegador 12 de 12. `npm audit` sem alerta alto. No GitHub, CI e Imagem do `55399578b06d` com `success`.
- **0083 no `takt-hub`:** primeiro um ensaio numa transação com rollback, depois a aplicação de verdade, com o mesmo resultado: 8 classes criadas; dos 48 perfis que não são admin, **28 saíram com classe** (Engenharia da obra 13, Segurança do trabalho 8, Coordenação de obras 2, Administrativo de obra 2, Planejamento corporativo 1, Suprimentos 1, Diretoria 1; 2 deles com "Concluir apontamentos" somada) e **20 ficaram com o "acesso anterior"**; nenhum admin recebeu classe; `module_access` de todos os perfis idêntico antes e depois (ninguém ganhou nem perdeu acesso); RLS ligada e `grant` para `service_role`.
- Publicado com `ssh atr-publicar obra360 publicar 55399578b06d`; o `ver` seguinte mostra `NO_AR_COMMIT=55399578b06d`.

## Pendências

- **Conferir logado** em produção: salvar uma classe e ver o impacto, dar e tirar classe, a última classe recusada, "Aplicar" a sugestão, o lote, o cadastro com classe, o "Aguardando liberação" com quem está sem classe, a visão Acesso final e um módulo aparecendo e sumindo no menu de quem tem a classe.
- **Resolver os 20 com "acesso anterior"**: tarefa do administrador, na tela.
- **A Claudia não gerencia classes** (decisão da regra 15): se um dia for pedido, entra como proposta a aplicar, como as demais.
- Os nomes e as marcas das 8 classes podem ser ajustados pelo admin depois da publicação (regra 16).
