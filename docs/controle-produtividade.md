# Controle de produtividade (aba 8)

Entregue em 11/11/2026, a pedido do usuário. Substitui a planilha "ATR - Controle da produção" (aba
"Controle de produção": Obra, Serviço, Empreiteiro, Data, Qtd profissionais, Qtd ajudantes, Produção,
Unid., Obs.), que as obras preenchiam uma linha por serviço × empreiteiro × dia.

**Situação:** código, testes e migração prontos e validados localmente. **A migração 0046 ainda não foi
aplicada no Supabase e o histórico da planilha ainda não foi importado.** Sem a 0046 a aba responde
"indisponível" e as demais seguem normais.

**Atualização de 11/11/2026 (noite):** a migração foi aplicada no `takt-hub` pela CLI do Supabase, a pedido do usuário, e conferida no catálogo (tabela, RLS ligada, grant para `service_role`, sem acesso de `anon`). O histórico da planilha foi importado: 6.593 linhas (MZN 2.540, ESZ 2.066, ATM 886, BLT 862, TAU 205, BRZ 34), 4.052 sem produção medida. Ficaram de fora LUMMI (223) e MY SUNSET (916). A tela ainda não foi aberta logada em produção.

## O que a tela faz

`/obras/{obraId}/produtividade`, grupo **Controles de obra** do menu.

- **Cartões:** último dia lançado (com aviso quando há mais de um dia útil sem lançar), lançamentos e
  homens-dia do período, quantos estão sem produção medida e quantos serviços e empreiteiros.
- **Folha do dia:** os lançamentos do dia. Formulário com serviço, empreiteiro, profissionais, ajudantes,
  produção, unidade e observação. **Serviço** e **Empreiteiro** abrem como lista suspensa (ver "Serviço e
  Empreiteiro em lista suspensa", abaixo). A produção se digita direto na linha; o lápis leva a linha ao formulário
  e a lixeira exclui. Num dia vazio, "Repetir o último dia" copia as equipes, sem produção nem observação.
- **Produtividade por serviço:** produção total, homens-dia, produção por homem-dia, faixa (pior e melhor
  linha) e medições do período (30 dias, 90 dias, 6 meses, 12 meses ou tudo). Clicar no serviço abre os
  empreiteiros.

## Decisões

1. **Produção em branco é "a medir", não zero.** Na planilha, vazio e "0,00" queriam dizer a mesma coisa e
   são mais da metade das linhas. Aqui `quantity` é nula até a medição; zero é recusado.
2. **Produção por homem-dia ponderada.** No quadro por serviço é produção total ÷ homens-dia do período,
   só com as linhas medidas, para o dia de equipe grande pesar mais que o de uma pessoa. É o índice que a
   planilha chamava de "PRODUÇÃO/homem*dia" (não é a RUP em Hh por unidade).
3. **Sete unidades:** m², m³, m, kg, un, vb e t. As 34 grafias da planilha caem nelas (`normalizeUnit`).
   Produção preenchida exige unidade; serviço lançado em duas unidades aparece em duas linhas.
4. **A grafia que a obra já usa vence** para serviço e empreiteiro; nome novo é aceito, com aviso. Não há
   cadastro de serviços: a lista de serviços e a unidade usual saem do que já foi lançado na obra. A lista
   de empreiteiros soma o que já foi lançado ao cadastro "Empreiteiros e equipes" da obra (desde 12/12/2026).
5. **Sem unicidade por dia.** O mesmo serviço e empreiteiro pode ter duas frentes no dia (trechos na
   observação), diferente do histograma.
6. **Acesso:** módulo liberado por pessoa (`produtividade` em `RESTRICTED_SECTIONS`; desde 20/12/2026, pelas [classes de usuário](classes-usuario.md)). Quem tem o módulo e
   a obra lança, edita e exclui; o papel consulta só visualiza (`canWriteProduction`).
7. **Fora do snapshot do planejamento**, com rotas próprias em `/api/produtividade`; o POST devolve só o
   que mudou e a tela aplica a mesma mutação (`applyProductionMutation`).

## Serviço e Empreiteiro em lista suspensa (12/12/2026, V1.33.2)

Pedidos do usuário: "no módulo de produtividade o serviço deve abrir como lista suspensa. Caso não exista, o
usuário pode colocar manualmente" e, em seguida, "faça o mesmo no empreiteiro". Antes os dois campos eram
texto com `<datalist>`, e as sugestões só apareciam depois de começar a digitar.

Comportamento entregue (um componente para os dois campos, hoje `NameCombo` em
`src/modules/layout/name-combo.tsx`, compartilhado com o histograma desde a V1.33.4; lista em `nameOptions` de
`src/domain/headcount.ts`, com `serviceChoices` e `contractorChoices` de `src/domain/production.ts`):

1. Clicar no campo ou na seta à direita (ou ↓ / Alt+↓ no teclado) abre a lista inteira, em ordem
   alfabética pt-BR, com o valor atual marcado:
   - **Serviço:** os serviços já lançados na obra, cada um com a unidade que costuma ter.
   - **Empreiteiro:** os empreiteiros já lançados na obra **e os do cadastro "Empreiteiros e equipes"** das
     Configurações da obra (o mesmo que a Empresa do histograma usa), para o cadastrado aparecer antes do
     primeiro lançamento. Nome nos dois aparece uma vez, na grafia lançada.
2. Digitar filtra a lista, sem acento nem caixa ("aco" acha "Aço"). Se o texto não é nenhum nome da obra, a
   última linha é **Usar "…" como serviço novo** (ou **empreiteiro novo**); o campo continua aceitando o
   texto livre, e os avisos "Serviço novo nesta obra." e "Empreiteiro novo nesta obra." seguem embaixo
   (empreiteiro do cadastro não é "novo"). Se o texto é um nome da obra com outra grafia, ele vem primeiro e
   não há linha de novo.
3. Escolher um serviço preenche a unidade usual quando a unidade está vazia (como antes).
4. Setas percorrem, Enter escolhe (com a lista aberta o Enter não lança), Esc fecha. O foco que volta ao
   Serviço depois de **Lançar** ou do lápis da linha não abre a lista, para não cobrir a tabela.
5. Obra sem nenhum nome: a lista diz para digitar.

Decisões: ordem alfabética, e não por uso, pelo mesmo motivo do histograma (pedido do Jorge, 24/11/2026:
lista longa se lê em ordem alfabética). Somar o cadastro ao Empreiteiro foi decisão minha, para a
produtividade escrever o mesmo nome que o histograma e o médio prazo. Os rótulos ficam fora dos campos
(`label htmlFor`), senão o clique numa opção virava clique no campo e reabria a lista. A gravação não mudou:
o servidor continua aceitando qualquer nome e mantendo a grafia já lançada. Sem migração e sem mudança no
servidor.

Validações: `tests/production.test.ts` (testes "lista suspensa do serviço" e "lista suspensa do
empreiteiro") e `tests/headcount.test.ts` ("lista suspensa de nomes"), a sequência da CI e a tela num `next dev` com Supabase falso e APIs simuladas pelo
Playwright, em 1440 px e 390 px (64 verificações): abrir, ordem, escolher com mouse e teclado, filtrar sem
acento, empreiteiro do cadastro, nomes novos gravados no `save_entry`, Esc e a seta. **Publicado em
12/12/2026 como V1.33.2, commit `360685429dca`** (anterior no ar: `1c92acd38ab0`, V1.33.1). Falta o uso real
logado em produção.

## Onde está

| Parte | Arquivo |
| --- | --- |
| Tipos, unidades e as contas da tela | `src/domain/production.ts` |
| Regras dos comandos (`save_entry`, `delete_entry`, `copy_day`) | `src/application/use-cases/production-commands.ts` |
| Leitura e gravação | `src/infrastructure/repositories/supabase/production-repository.ts` |
| Rotas | `src/app/api/produtividade/route.ts` e `commands/route.ts` |
| Tela e cliente | `src/modules/produtividade/production-overview.tsx` e `api.ts` |
| Campos Serviço e Empreiteiro (lista suspensa) | `src/modules/layout/name-combo.tsx` (compartilhado com o histograma) |
| Importação da planilha | `src/application/use-cases/import-production.ts` e `scripts/import-produtividade.ts` |
| Banco | `supabase/migrations/0046_production.sql` (tabela `production_entries`) |
| Manual da assistente e tour | `src/modules/agente/manual/produtividade.ts`, `src/modules/tour/pages/produtividade.ts` |

Grafia, datas e a busca da obra pelo código são as do histograma (`src/domain/headcount.ts`,
`import-headcount.ts`).

## Importar o histórico

1. Aplicar a migração 0046 no Supabase.
2. Exportar a aba "Controle de produção" em CSV.
3. Simular: `node --import tsx scripts/import-produtividade.ts producao.csv --actor-email <admin> --env-file <arquivo>`.
4. Conferir o relatório e rodar de novo com `--apply`.

O id de cada linha importada é a linha da planilha: rodar de novo não duplica nem sobrescreve, **desde que
ninguém insira ou reordene linhas no meio da planilha entre duas importações**. O ideal é importar uma vez,
no dia em que a obra passar a lançar no sistema.

Simulação de 11/11/2026 com a planilha do dia (sem banco, obras BLT, MZN, ESZ, ATM, BRZ e TAU): 7.773
linhas lidas; ficam de fora 2 sem data válida, 11 sem serviço, 28 sem equipe e 1.139 de obras que o
sistema não tem (LUMMI e MY SUNSET). Entram 6.593 linhas — MZN 2.540, ESZ 2.066, ATM 886, BLT 862, TAU 205
e BRZ 34 —, das quais 4.052 sem produção ("a medir"); 9 delas tinham produção com unidade irreconhecível,
e o número foi para a observação.

## Validações feitas

- `tests/production.test.ts` (16 testes desde 12/12/2026): contas da tela, comandos, permissão,
  importação e as listas suspensas de serviço e empreiteiro.
- `npm test` inteiro (1.344), `tsc`, `eslint` sem erros, `next build`.
- `npm run validate:migrations` com a 0046, e a exclusão de obra levando os lançamentos junto.
- **Não validado:** a tela no navegador e a gravação num Supabase real.

## Pendências

- Aplicar a 0046 e importar o histórico.
- Liberar o módulo para quem lança em cada obra.
- Sem lista geral com filtros nem exportação em CSV; sem PDF. Desde 12/11/2026 entra na aba 0 e no Dashboard geral (publicado em 12/11/2026); ver `docs/dashboard.md`.
- Meta de produtividade por serviço (para comparar com o realizado) não existe ainda.
- Leva de otimização de 22–23/12/2026 (pacote [P9](otimizacao/P9.md), no ar desde 23/12/2026 como `V2.4.1`): a aba 3.3 abre pela base do planejamento (`usePlanningBase()`: obras, usuários e equipes), sem esperar a carga completa. Nenhuma mudança de tela nem de dado; validado só por teste de unidade (`production`, 16), sem conferência logada.
