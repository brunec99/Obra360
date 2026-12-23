# Menu numerado em grupos e três módulos novos nas liberações (12/11/2026)

> **20/12/2026:** desde as [classes de usuário](classes-usuario.md), os módulos deste documento (inclusive os três que passaram a ser liberados por pessoa aqui) não se liberam mais pessoa a pessoa na visão "Módulos": vêm da classe da pessoa, definida em Configurações → "Classes de usuário". O que segue é o registro de 12/11/2026 e das atualizações seguintes. Código sem commit e migração 0083 criada, não aplicada, nesta data.

**Pedido do usuário:** "vamos ajustar esses menus": 1 Prazo (1.1 longo, 1.2 médio, 1.3 curto, 1.4 Quadro de Restrições), 2 Controles de obra (2.1 terminalidade, 2.2 histograma, 2.3 produtividade), 3 SST (3.1 vistoria de segurança, 3.2 checklist de equipamentos); e "confira qual destes itens não está em configuração nas liberações".

**Situação:** **a migração `0049_restrictions_sst_access.sql` foi aplicada no `takt-hub` em 12/11/2026**, a pedido do usuário, numa transação (pelo pooler), com a contagem lida antes e depois: dos 30 perfis não-admin, 0 tinham os módulos novos e 19 tinham Vagões; depois, 30 com `seguranca`, 30 com `checklist` e 19 com `restricoes`; os 3 admins não foram tocados; o total de módulos foi de 248 para 327 (30 + 30 + 19). **O código foi enviado ao `main` no mesmo dia, junto com este documento**, depois da migração (a ordem importa: o código novo sem a 0049 tiraria as três telas de todos os não-admins). Não rodar a 0049 de novo: ela devolveria os módulos a quem o admin já tiver revogado.

## Decisões (respostas do usuário em 12/11/2026)

1. **"1.4 Quadro de Restrições" é o Kanban** que nasceu em 10/11 como "Lista de pendência", dentro da antiga aba 2. Só o nome do quadro mudou; os cards continuam "pendências".
2. **O Planejamento de vagão sai do menu** e abre pelo botão "Planejamento de vagão" no cabeçalho do longo prazo (1.1), para quem tem o módulo Vagões. Não tem número próprio: o cabeçalho dele mostra "Aba 1.1" e o item aceso no menu é o longo prazo.
3. **A numeração nova vale em tudo o que o usuário vê:** menu, faixa do celular, cabeçalho das telas ("Aba 1.3"), dashboards, tour e manual da Claudia. Comentários de código e documentos anteriores a esta data seguem com os números antigos.
4. **Quadro de Restrições, Vistoria de segurança e Checklist de equipamentos passam a ser liberados por pessoa.** Eram os três itens da lista sem coluna em Configurações → Usuários → Módulos: os dois de SST eram abertos a todos para consulta e o quadro ia junto com "Vagões".

## Correspondência

| Antes (até 11/11/2026) | Agora | Seção na URL |
| --- | --- | --- |
| aba 0, Dashboard da obra | 0 (igual) | `dashboard` |
| aba 1, longo prazo | 1.1 | `longo-prazo` |
| aba 2, Planejamento de vagão | sem número, abre pela 1.1 | `vagoes` |
| aba 2, visão Lista de pendência | 1.4, Quadro de Restrições | `restricoes` (nova) |
| aba 3, médio prazo | 1.2 | `medio-prazo` |
| aba 4, curto prazo | 1.3 | `curto-prazo` |
| aba 5, terminalidade | 2.1 | `terminalidade` |
| aba 7, histograma | 2.2 | `histograma` |
| aba 8, produtividade | 2.3 | `produtividade` |
| (não existia; criado em 24/11/2026) Diário de Obra | 2.4 | `diario` |
| (não existia; criado em 30/11/2026) Estoque | 2.5 | `estoque` |
| (não existia; criado em 09/12/2026) Compras, central de compras; **Suprimentos desde 15/12/2026** (cronograma de suprimentos) | sem número: aba "Suprimentos" do Dashboard geral (antes "Compras"), não é tela da obra | `compras` |
| aba 6, segurança do trabalho | 3.1 | `seguranca` |
| aba 9, checklist de equipamentos | 3.2 | `checklist` |

## O que mudou no código

- **Menu** (`src/modules/layout/work-nav.tsx`): `WORK_TABS[].number` virou o código em texto ("1.3"); `WORK_GROUPS` ganhou o número do grupo ("1 · Prazo"); o vagão tem `menu: false`. `tab-header.tsx` e `dashboard/model.ts` usam o mesmo código.
- **Quadro de Restrições:** página nova `/obras/{obraId}/restricoes`. O endereço antigo `vagoes?visao=pendencias` (com `&card=`, que está nos e-mails já enviados) é desviado no proxy, antes da conferência do módulo `vagoes`, e de novo na página. `pendingPath` e o link do e-mail (`takt-outbox.ts`) apontam para o endereço novo. O seletor "Vagões | Lista de pendência" deixou de existir.
- **Liberações** (`src/application/module-access.ts`): `restricoes`, `seguranca` e `checklist` entraram em `RESTRICTED_SECTIONS` e viraram colunas da grade; `/api/seguranca` e `/api/checklist` entraram nas APIs restritas; `/api/pendencias` passou de `vagoes` para `restricoes` (os botões "Criar pendência" do médio e do longo prazo também). Abertos a todos ficam só `dashboard` e `configuracoes`. O link do operador do checklist (`/checklist/<token>`, `/api/publico/`) não depende de módulo.
- **Efeitos:** quem não tem o módulo não vê o item, é levado ao Dashboard da obra e recebe 403 nas APIs; o quadro de segurança do Dashboard geral e o modo de campo da segurança seguem a mesma regra. **O TST precisa do módulo:** marcar alguém como TST não libera a tela sozinho; o admin libera "Segurança do trabalho" e "Checklist de equipamentos" na grade.
- **Migração 0049** (só dados, como a 0042): todo não-admin ganha `seguranca` e `checklist`; quem tinha `vagoes` ganha `restricoes`. Rodar uma vez.
- **Tour:** arquivo novo `tour/pages/restricoes.ts`; passo do botão do vagão no longo prazo. **Manual da Claudia:** renumerado, com a tabela de correspondência em `geral.ts` e as palavras-chave antigas mantidas; a tela `restricoes` entrou no índice (teto do índice de 14.500 para 15.000 caracteres).

## Validação

- Tipos, lint (sem erro), Prettier, 1.362 testes (regras novas em `tests/module-access.test.ts`) e validação das migrações.
- Navegador (`next dev` local com APIs simuladas, perfil admin): menu com os três grupos numerados, cabeçalho "Aba 3.2", vagão acendendo o 1.1, botão "Planejamento de vagão" no longo prazo, endereço antigo do quadro redirecionando com o card, faixa do celular com os códigos.
- **Não validado:** perfil não-admin em produção depois da 0049 (quem perde ou mantém cada tela) e um e-mail real com o link novo.

## Pendente

- Revogar na grade (Configurações → Usuários → Módulos) quem não deve ter segurança, checklist ou o quadro: hoje todos os não-admins têm os dois de SST. *Desde 20/12/2026 isso se resolve pela classe de usuário: tirar o módulo da classe, ou dar à pessoa outra classe ([Classes de usuário](classes-usuario.md)).*
- Conferir, com um usuário não-admin real, o menu e o desvio para o Dashboard de quem não tem o módulo.
- Dúvidas de texto que ficaram como estavam: o cartão "Restrições vencidas" dos dashboards fala das restrições impeditivas dos vagões (não do Quadro de Restrições) e pode confundir; o botão "Criar pendência" e os cards seguem chamados de "pendência".

## Atualização de 24/11/2026: item 2.4, Diário de Obra

O grupo **2 · Controles de obra** ganhou o item **2.4 · Diário de Obra** (`/obras/{obraId}/diario`, com modo de campo em `/campo/diario`), liberado por pessoa desde o nascimento: `diario` em `RESTRICTED_SECTIONS`, `/api/diario` nas APIs restritas e coluna "Diário de Obra" em Configurações → Usuários → Módulos, entre Produtividade e Checklist de equipamentos. Nenhuma migração de liberação: o módulo nasce sem ninguém marcado, fora os administradores. Publicado em 24/11/2026 (`5d1a24c`), com a migração do módulo (`0059_daily_report.sql`) aplicada e o módulo liberado para 20 engenheiros.sql`) foi **aplicada** em 24/11/2026. Ver [Diário de Obra](diario-de-obra.md).

## Atualização de 30/11/2026: item 2.5, Estoque

O grupo **2 · Controles de obra** ganhou o item **2.5 · Estoque** (`/obras/{obraId}/estoque`, sem modo de campo), liberado por pessoa desde o nascimento: `estoque` em `RESTRICTED_SECTIONS`, `/api/estoque` nas APIs restritas e coluna "Estoque" em Configurações → Usuários → Módulos, entre Diário de Obra e Checklist de equipamentos. A folha de etiquetas (`/imprimir/estoque/{obraId}`) segue a mesma liberação, e a aba "Estoque" do Dashboard geral (`/dashboard/estoque`) aparece para quem tem o módulo. Nenhuma migração de liberação: o módulo nasce sem ninguém marcado, fora os administradores. Publicado em 30/11/2026 (`9e9bf3c`), com a migração do módulo (`0061_stock.sql`) aplicada. No mesmo dia o rumo foi corrigido (a posição do estoque vem sempre do Sienge; bipagem desligada): esse código ainda não foi publicado e a migração `0062_stock_sienge_resource.sql` foi criada, não aplicada. Ver [Estoque](estoque.md).

## Atualização de 09/12/2026: módulo Compras (central de compras, não é tela da obra)

A grade de Configurações → Usuários → Módulos ganhou a coluna **"Compras"** (`compras` em `RESTRICTED_SECTIONS`,
`/api/compras` nas APIs restritas; dica "Central de compras no Dashboard geral: compras previstas pela Linha de
Balanço, pacotes e ligações"), entre "Aviso de divergência de nota" e "Checklist de equipamentos". **Não é tela da
obra**: o menu da obra não mudou; quem tem o módulo vê a aba **"Compras" do Dashboard geral** (`/dashboard/compras`,
entre Estoque e Acessos) e edita o cadastro de pacotes de compra em Configurações. `/api/compras/servicos` também é
de quem tem o **Longo prazo**, porque a ligação serviço × pacote se faz no painel do bloco da 1.1 (quem é do papel
consulta só lê). Criar card pela aba exige o módulo Quadro de Restrições. Nenhuma migração de liberação: o módulo
nasce sem ninguém marcado, fora os administradores. **Código na branch `central-compras`, sem commit nem
publicação; a migração do módulo (`0071_purchase_packages.sql`) foi criada em 09/12/2026 e ainda não aplicada.**
Ver [Central de compras](central-compras.md).

## Atualização de 15/12/2026: o módulo Compras passa a se chamar Suprimentos

A central de compras foi substituída pelo [Cronograma de suprimentos](cronograma-suprimentos.md). A **chave do
módulo continua `compras`**: quem já tinha o módulo continua com ele, e nenhuma migração de liberação foi feita. O
que mudou é isto:

- **Rótulo.** A coluna da grade de Configurações → Usuários → Módulos agora se chama **"Suprimentos"**, com a dica
  "Cronograma de suprimentos no Dashboard geral: contratações pela Linha de Balanço, insumos, lead times e
  macrofluxo padrão".
- **Aba.** A aba do Dashboard geral é **"Suprimentos"** (`/dashboard/suprimentos`). O endereço antigo
  `/dashboard/compras` redireciona para ela.
- **APIs.** O prefixo restrito passou de `/api/compras` para **`/api/suprimentos`**, e as rotas `/api/compras/*` não
  existem mais. O módulo `longo-prazo` deixou de dar `/api/compras/servicos` e passou a dar
  **`/api/suprimentos/obra`** (com `/obra/de-para`, `/obra/excecao` e `/obra/nao-se-aplica`). É o que alimenta o
  aviso e a aba "Suprimentos" do painel do bloco da Linha de Balanço.
- **Acessos ao Obra 360.** `/dashboard/suprimentos` e o antigo `/dashboard/compras` contam como a tela
  "Suprimentos (Dashboard geral)".
- **Quadro de Restrições.** Criar card não tem mais relação com o módulo, porque o card não tem mais pacote de
  compra.

**Pendente:** `/api/suprimentos/catalogo` aceita Longo prazo na rota, mas o proxy ainda não a libera para quem tem
só Longo prazo. Ver [Rotas e acessos](cronograma-suprimentos.md#rotas-e-acessos).

## Atualização de 19/12/2026: grupo Custo e menu renumerado

Entrou o grupo **2 · Custo**, logo abaixo de Prazo, com o item **2.1 · Controle de custos** (`/obras/{obraId}/custos`),
liberado por pessoa ([Controle de custos](controle-custos.md)). Para ele entrar nessa posição, os grupos seguintes
andaram uma casa; o grupo 1 · Prazo não mudou:

| De 12/11 a 18/12/2026 | Desde 19/12/2026 |
| --- | --- |
| 2 · Controles de obra | 3 · Controles de obra |
| 2.1 terminalidade | 3.1 |
| 2.2 histograma | 3.2 |
| 2.3 produtividade | 3.3 |
| 2.4 Diário de Obra | 3.4 |
| 2.5 Estoque | 3.5 |
| 2.6 FVS | 3.6 |
| 3 · SST | 4 · SST |
| 3.1 vistoria de segurança | 4.1 |
| 3.2 checklist de equipamentos | 4.2 |

Os números novos valem no menu, nos cabeçalhos das telas, nos dashboards, no resumo semanal, no tour e no manual da
Claudia. As seções acima deste registro ficam com os números da época.
