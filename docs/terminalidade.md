# Aba 5 — Terminalidade (08/10/2026)

Este documento registra a continuidade entre os modelos de IA que trabalham no repositório. Ele descreve o comportamento entregue, as decisões, os arquivos, a migração, a validação e as pendências. Não registre intenção como se fosse funcionalidade pronta.

## O que é

A aba 5 é a "Lista de pendências" da obra. Ela substitui a planilha do Sheets usada até 08/10/2026 e mantém as mesmas colunas:

- Local (pavimento)
- Apto
- Descrição da pendência
- Tipo
- Data observação
- Data correção
- Responsável ATR
- Responsável Terceiro (empreiteiro)
- Foto
- Resolvido?
- Foto da correção

A aba ficou **aberta a todos os usuários** do primeiro dia até 08/11/2026, como o curto prazo. **Desde 08/11/2026 ela é liberada por pessoa** (está em `RESTRICTED_SECTIONS`, `src/application/module-access.ts`): o admin marca "Terminalidade" em Configurações → Usuários → Módulos (desde 20/12/2026, o módulo vem das [classes de usuário](classes-usuario.md)). Quem já usava foi mantido pela migração 0042. Sem o módulo, a aba some, o endereço desvia para o Dashboard da obra, e `/api/terminalidade/*` responde 403, inclusive para o modo de campo e o PDF. Veja [Curto prazo e terminalidade liberados por pessoa](go-live-curto-prazo.md#curto-prazo-e-terminalidade-liberados-por-pessoa-08112026).

## Decisões do usuário (08/10/2026)

- **Colunas e classificação:** seguem a planilha atual. O usuário enviou um print com as colunas acima e os tipos A/C, RI e PINTURA.
- **Locais:** **cadastro por obra**. Pavimentos e, dentro de cada um, unidades (apartamentos ou áreas comuns), escolhidos em lista.
- **Tipos:** lista **editável por obra**, que nasce com os da planilha.
- **Responsável ATR:** **lista de nomes por obra**. Inclui pessoas que não usam o sistema, como mestre de obras e estagiário.
- **Responsável Terceiro:** empresa do mesmo cadastro de empresas e equipes do curto prazo (`teams.company`), guardada como texto.
- **Fotos:** **antes e depois**. A foto da correção é **obrigatória** para marcar a pendência como resolvida, junto com a data da correção.
- **Custo das fotos:** a imagem é comprimida no navegador para cerca de 1600 px e 300 KB, com uma miniatura de cerca de 320 px.
  - Uma obra de 300 apartamentos, com 5 pendências e 2 fotos por pendência, ocupa cerca de 1 GB.
  - O plano Pro da organização ATR inclui 100 GB de armazenamento. Acima disso, o custo é de US$ 0,021 por GB por mês.

## Arquitetura

A aba fica **fora do snapshot do planejamento e do `commit_planning`**, como `long_term_plans` e `work_settings`. As pendências e as fotos crescem com a obra, e cada gravação do planejamento envia o snapshot inteiro. Por isso a aba tem leitura e gravação próprias. Sem a migração, só a aba 5 para de funcionar.

| Camada | Arquivo |
| --- | --- |
| Migração | `supabase/migrations/0028_terminality.sql` |
| Tipos e contrato | `src/domain/terminality.ts` |
| Regras dos comandos (puras) | `src/application/use-cases/terminality-commands.ts`, com testes em `tests/terminality-commands.test.ts` |
| Repositório | `src/infrastructure/repositories/supabase/terminality-repository.ts` |
| API | `src/app/api/terminalidade/route.ts` (GET), `commands/route.ts` (POST) e `upload-url/route.ts` (POST) |
| Cliente | `src/modules/terminalidade/api.ts` (`useTerminality`, `uploadTerminalityPhoto`) |
| Tela | `src/modules/terminalidade/terminality-overview.tsx`, `terminality-view.ts`, `photo-viewer.tsx`, `item-dialog.tsx`, `resolve-dialog.tsx`, `photo-input.tsx` e `compress-image.ts` |
| Cadastros | `src/modules/configuracoes/terminality-catalogs.tsx` e `terminality-generator.ts`, com testes em `tests/terminality-generator.test.ts` |
| Rota da página | `src/app/(app)/obras/[obraId]/terminalidade/page.tsx`. A aba está em `WORK_TABS` em `work-nav.tsx`. |

### Banco (0028)

- **Tabelas:**
  - `terminality_floors` e `terminality_units`: o cadastro de locais;
  - `terminality_types` e `terminality_people`: as listas da obra. Itens dessas listas são desativados, nunca apagados;
  - `terminality_items`: as pendências. Uma restrição garante que `status = 'resolved'` ande junto com `corrected_on` preenchido;
  - `terminality_photos`: as fotos. Usam `on delete cascade` a partir da pendência.
- **Segurança:** RLS ligada sem nenhuma política. Os grants para `service_role` são **explícitos**, porque o `takt-hub` não expõe tabelas novas automaticamente.
- **Bucket `terminalidade`:** privado. No Supabase real, ele recusa arquivos acima de 2 MB ou que não sejam JPEG. O bloco `do $$` só age onde essas colunas existem, para a validação local em PGlite continuar rodando.
- **Caminhos das fotos:** `<obra>/<pendência>/<foto>.jpg` e `<foto>-thumb.jpg` (`terminalityPhotoPaths`).
- A migração pode ser rodada de novo. Ela **não** reescreve o `commit_planning`.

### Fluxo das fotos

1. O navegador gera o id da pendência (UUID) e envia `create_item`.
2. Para cada foto, o navegador comprime a imagem e pede `POST /api/terminalidade/upload-url`, que devolve duas URLs assinadas: uma para a imagem e outra para a miniatura.
3. O navegador envia a imagem e a miniatura direto ao Storage, por `PUT` nessas URLs.
4. O navegador envia `add_photo`. O servidor confere se os caminhos batem com o padrão.

A leitura devolve URLs assinadas válidas por 1 hora.

*Leva de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`):* no diálogo da pendência, no computador, os arquivos passaram a subir até três de cada vez; o `add_photo` continua em série, na ordem em que as fotos foram escolhidas, e a lista é atualizada uma vez só, no fim. As janelas de resolver e de "Foto da pendência" continuam enviando uma foto de cada vez (ver ["Otimização para os operadores"](#otimização-para-os-operadores-2223122026)).

### Comandos e regras

Todos os comandos passam por `POST /api/terminalidade/commands`. Na leva de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`), a tela do computador acrescenta `?lean=1` e recebe só as pendências em que o comando mexeu; sem o parâmetro (modo de campo, aba aberta de antes da publicação) a resposta é a obra inteira, como sempre (ver ["Otimização para os operadores"](#otimização-para-os-operadores-2223122026)). Antes de executar, o servidor confere três coisas: o perfil, o acesso à obra (alvo do comando ou dona do registro) e se o perfil não é de consulta.

- **Nomes:** recebem `trim`. Nomes repetidos são recusados ignorando acento e maiúsculas, inclusive contra itens inativos. Nesse caso, a mensagem sugere reativar o item.
- **Exclusões:** um pavimento só sai sem unidades e sem pendências. Uma unidade só sai sem pendências.
- **Datas:** a data de observação não pode estar no futuro. O "hoje" é o de São Paulo (`commandContext`).
- **Resolver:** exige ao menos uma foto de correção e a data da correção, que precisa ficar entre a observação e hoje. Reabrir limpa a resolução e mantém as fotos. A última foto de correção de uma pendência resolvida não pode ser apagada.
- **Excluir pendência:** apaga a linha (as fotos saem em cascata) e depois os arquivos no Storage.
- **Respostas HTTP:**
  - 400: recusa da regra;
  - 404: registro sumiu;
  - 409: conflito;
  - 503: migração ausente;
  - 502: falha inesperada.

## Validação (08/10/2026)

- `npm run validate:migrations`: OK.
- `node scripts/validate-bootstrap-sql.mjs`: OK. O bootstrap tem 28 migrações e a `conferencia.sql` dá 64 de 64. O script testa a coerência entre status e data da correção, as fotos em cascata e a aba fora do snapshot.
- **Testes:** 336 de 336 no total. Os novos são:
  - 27 das regras dos comandos;
  - 11 do gerador de pavimentos e unidades;
  - 15 dos filtros e contagens da tela;
  - 8 da matemática de compressão.
- **Checagens:** TypeScript sem erros, ESLint sem erros e `npm run build` concluído (rota da aba e as três rotas da API).
- **Detalhes de comportamento:**
  - O limite de 10 fotos vale para a pendência inteira. Enquanto ela está aberta, a tela reserva uma vaga para a foto da correção.
  - Se uma foto falhar depois de a pendência ser criada, o formulário vira edição daquela pendência e oferece "Tentar de novo" só para o que faltou.
- **Não validado:** a aba no navegador, logado, e o envio real de fotos ao Storage. Isso depende de aplicar a 0028 no `takt-hub` e publicar.

## Pendências

- **0028 aplicada no `takt-hub` em 08/10/2026.** As 6 tabelas respondem, e o bucket `terminalidade` é privado, com limite de 2 MB e só JPEG. Falta testar a aba logado, no celular.
- **Fotos órfãs:** se o navegador fechar entre o envio e o `add_photo`, o arquivo fica sem pendência. Ainda não há limpeza automática.
- **Edição simultânea:** não há trava de versão. Se duas pessoas editarem a mesma pendência ao mesmo tempo, vale a última gravação.
- **Importação:** a Mozine foi importada da planilha em 21/10/2026 (seção "Importação da planilha" no fim). As demais obras que ainda usam o Sheets podem passar pelo mesmo script.

## Correções de 09/10/2026

- `add_photo` só grava se os dois arquivos (imagem e miniatura) já estiverem no bucket; antes, uma pendência podia ser resolvida com uma "foto" inexistente.
- As URLs assinadas das fotos valem 1 h: a aba recarrega em silêncio ao voltar ao foco depois de 45 min e refaz a URL uma vez quando uma imagem falha (`photo-refresh.ts`).
- Os cadastros recarregam sozinhos ao receber 409 (dados alterados por outra pessoa).
- Envio de foto: o PUT que falha é repetido uma vez com o mesmo ticket; se falhar de novo, `DELETE /api/terminalidade/upload-url` apaga o que subiu (só sem linha registrada). Ainda falta uma limpeza periódica de arquivos órfãos.

## Modo de campo: celular e sem sinal (14/10/2026)

O usuário pediu que a terminalidade funcionasse no celular e sem sinal, seguindo a lógica da vistoria da **Obra do Mês** no App-ATR (`~/Applications/App-ATR`: `src/lib/vistoria-offline.ts`, `public/sw.js`, `src/app/vistoria/`). O desenho é o mesmo, com uma diferença: aqui a fila também guarda **fotos**.

### Como funciona

- **Tela própria**, `/campo/terminalidade` (`src/app/campo/terminalidade/page.tsx` + `src/modules/terminalidade/field-app.tsx`). É uma **casca estática**, sem sessão nem banco na renderização, para o service worker guardá-la e abri-la sem sinal. O proxy deixa `/campo/` e `/campo-sw.js` passarem sem sessão; os dados vêm só das APIs, que continuam exigindo login. A aba 5 tem o atalho "Usar no celular, sem sinal" (abre direto na obra, `?obra=`).
- **Baixar a obra** (única etapa que exige rede): `GET /api/terminalidade/campo?workId=` devolve o pacote — pavimentos, unidades, tipos, responsáveis, pendências com URLs das fotos e as empresas do cadastro de equipes. As miniaturas das pendências abertas (até 300) são baixadas junto, porque as URLs assinadas vencem em 1 h. Sem `workId`, a rota devolve quem é a pessoa e as obras dela, guardadas para a lista abrir sem sinal.
- **Dono do rascunho é o aparelho** (`offline-store.ts`, IndexedDB `obra360-terminalidade`): pacote por obra, fila de saída e as fotos (imagem e miniatura já comprimidas, como Blob). Tudo é gravado na hora.
- **Mesmas regras do servidor, no celular** (`offline-model.ts`): a tela mostra o pacote com a fila aplicada por cima por `planTerminalityCommand`, a mesma função que a rota usa. Sem sinal, o aparelho já recusa o que o servidor recusaria (resolver sem foto da correção, data no futuro, mais de 10 fotos).
- **Envio**: a fila sobe sozinha ao abrir com sinal, ao voltar o sinal (evento `online`) e logo depois de cada lançamento com sinal; há também o botão de enviar no cabeçalho. Sobe na ordem em que foi lançada, uma operação por vez: o que sobe sai da fila na hora. Foto = pedir URL, enviar imagem e miniatura (com uma nova tentativa), registrar `add_photo`. "Já foi registrada" conta como enviado (a resposta anterior se perdeu). Recusa de regra (4xx) para a fila naquela operação e aparece na tela com "Descartar" (descartar uma pendência leva junto as fotos e a resolução dela). Sessão vencida mostra "Entrar de novo" e não perde nada. Depois de enviar, a obra é baixada de novo. *Leva de 22–23/12/2026:* a fila ganhou tempo limite por requisição, nova tentativa a cada 30 s com a tela à vista, um envio de cada vez, e o corpo do comando aceito deixou de ser baixado (["Otimização para os operadores"](#otimização-para-os-operadores-2223122026)).
- **Service worker** (`public/campo-sw.js`, escopo `/campo/`): rede primeiro na navegação, com cópia da tela como reserva; cache primeiro em `/_next/static`; APIs nunca do cache. O resto do sistema não passa por ele. *Leva de 22–23/12/2026:* a navegação das telas de campo virou uma corrida entre a rede e 3 s (passou disso e há cópia, a cópia abre e a tela se atualiza por trás), e a versão do cache subiu para `obra360-campo-v3` levando o que estava guardado (["Otimização para os operadores"](#otimização-para-os-operadores-2223122026)).
- **O que dá para fazer em campo**: lançar pendência (pavimento, apto, descrição, tipo, data, responsável ATR, terceiro e fotos pela câmera), juntar fotos, resolver com foto da correção e reabrir. *Leva de 22–23/12/2026:* as fotos também podem vir da galeria (botão "Galeria" ao lado de "Câmera"). Filtros por situação, pavimento, unidade e busca. Cadastros, edição e exclusão de pendência ficam na aba 5.

### Validação (14/10/2026)

- `tests/terminality-offline.test.ts` (6 testes): fila aplicada sobre o pacote, recusa sem sinal pelas regras do servidor, operação que já não vale vai para as recusadas sem derrubar as outras, pendência já enviada não duplica, aplicação pura da mutação e "hoje" de São Paulo.
- **Navegador (Playwright, iPhone 13 simulado), servidor de desenvolvimento**, na "Obra - Teste": baixou a obra; com a rede cortada lançou pendência com foto (selo "no aparelho", "2 alterações guardadas"); "Resolver" travado sem foto da correção; resolveu com foto; com a rede de volta a fila subiu sozinha em ~4 s, e o servidor mostrou a pendência resolvida com as duas fotos.
- **Build de produção, sem rede**: depois de uma visita com sinal (service worker no controle) e com o pacote no aparelho, a página **recarregou sem rede** e abriu a obra, a lista de obras abriu, uma pendência com foto entrou na fila, e a fila continuou lá ao fechar e abrir o app de novo. Em modo de desenvolvimento a página não hidrata sem rede (o servidor de desenvolvimento serve os scripts de outro jeito), então o teste sem rede vale para o build de produção.
- Os registros de teste na "Obra - Teste" foram apagados; o tipo "PINTURA" ficou desativado (tipos não se apagam).

### Pendências

- Não testado num celular de verdade, logado em produção, nem com câmera real (Android e iPhone). No iPhone, o Safari só mantém o IndexedDB de sites usados com frequência; vale adicionar à tela inicial.
- Edição e exclusão de pendência, e cadastros, não estão no modo de campo.
- Sem limpeza automática de fotos órfãs no bucket (a mesma pendência da aba 5).

## Edição em lote na lista (14/10/2026)

O usuário pediu para editar várias pendências de uma vez na tela da aba 5, escolhendo tipo (classificação) e responsáveis.

- **Seleção:** caixa de marcar em cada linha da tabela e em cada cartão do celular, e "marcar todas" no cabeçalho (todas as da lista filtrada). Quem é só consulta não vê as caixas. A seleção vale para o que está na lista: ao filtrar, as marcadas que saem de vista deixam de contar.
- **Barra de marcadas:** "N pendências marcadas · Editar em lote · Desmarcar" acima da lista (fixa no rodapé no celular).
- **Diálogo** (`bulk-edit-dialog.tsx`): Tipo, Responsável ATR e Responsável terceiro, cada um abrindo em "Manter como está". Tipo e responsável ATR listam só os ativos e têm "Sem …" para limpar; o terceiro tem "Trocar por…" (com as empresas do cadastro de equipes e os nomes já usados como sugestão) e "Sem responsável terceiro". Embaixo de cada campo, o valor atual das marcadas ("Hoje: PINTURA", "vazio" ou "valores diferentes"). "Aplicar a N" só libera quando algo muda.
- **Comando** `update_items` (`{ workId, itemIds, typeId?, atrPersonId?, contractor? }`; ausente = manter, `null` = limpar), numa só gravação. Regras: ao menos uma pendência e no máximo 500 (`maxBulkItems`), todas da obra, tipo e responsável ativos e da obra, nome do terceiro até 80 caracteres, e ao menos um campo a mudar. Descrição, local, datas, situação e fotos não mudam.
- **Testes:** 2 novos em `tests/terminality-commands.test.ts`. **Navegador** (servidor de desenvolvimento, "Obra - Teste"): duas pendências marcadas com "marcar todas" receberam tipo, responsável ATR e terceiro de uma vez; depois, uma só teve o terceiro limpo e manteve o resto. Os registros de teste foram apagados (o tipo e o responsável de teste ficaram desativados, porque não se apagam).
- O modo de campo no celular não tem edição em lote; ela fica na aba 5.

## "Como foi corrigido" ao resolver (15/10/2026)

O usuário pediu um campo de texto para quem resolve descrever a correção.

- No diálogo "Resolver pendência" (aba 5) e no "Resolver" do modo de campo, campo opcional **"Como foi corrigido"**, até 1000 caracteres, abaixo da data da correção.
- O texto aparece na pendência resolvida: no diálogo da pendência ("Como foi corrigido"), no cartão do celular ("Correção: …"), na dica do "Resolvido?" da tabela e no modo de campo. Reabrir limpa o texto junto com a data da correção.
- **Banco:** coluna `terminality_items.resolution_note` (migração **0034, aplicada em 15/10/2026**). A coluna só entra na gravação quando há texto a gravar ou a limpar: sem a migração, a terminalidade continua funcionando, e só resolver **com** o texto falha. A tela de migrações avisa (sonda `terminality_items.resolution_note`).
- Testes: regra (texto opcional, limite, reabrir limpa) em `tests/terminality-commands.test.ts`; gravação segura em `tests/terminality-repository-note.test.ts`. Na tela, o campo foi conferido no diálogo de uma pendência aberta da Blentt, sem resolver.
- No caminho: `scripts/validate-bootstrap-sql.mjs` esperava 38 tabelas e falhava desde a 0032 (`access_requests`); passou a esperar 39, e o bootstrap foi regerado com 34 migrações.

## Classificação por coluna e PDF da lista (20/10/2026)

**Pedidos do usuário:**
- PDFs das pendências por pavimento e por empreiteiro, com as fotos e os responsáveis;
- no início do PDF, três gráficos de rosca: por tipo, por pavimento e por responsável terceiro;
- na lista, classificar por qualquer coluna, como no Excel.

### Classificação por coluna (aba 5)

- **No computador**, cada um dos onze cabeçalhos de dados da tabela é um botão (`SortHeader` em `terminality-overview.tsx`):
  - o primeiro clique classifica em ordem crescente, o segundo em decrescente e o terceiro volta à ordem padrão (pavimento, apto, data);
  - a seta mostra a coluna ativa, e o `<th>` tem `aria-sort`.
- **No celular**, o seletor "Classificar por", acima dos cartões, e um botão que alterna entre crescente e decrescente.
- **Regras** (`sortItems`, `nextSort` e `SORT_COLUMNS` em `terminality-view.ts`):
  - célula vazia fica no fim nos dois sentidos, e o empate cai na ordem padrão;
  - "Local" segue a ordem cadastrada dos pavimentos, e não a alfabética ("Térreo" antes de "2° pavto");
  - "Apto" e os textos usam ordem natural ("402" antes de "1001");
  - as colunas de foto classificam pela quantidade de fotos;
  - "Resolvido?" põe as abertas primeiro.
- **Na tela:** ao lado de "Mostrando X de Y", aparece "Classificada por … (crescente)" com "Voltar à ordem padrão". "Limpar filtros" não desfaz a classificação.

### PDF da lista

- **Onde:**
  - **Botão:** "Gerar PDF", ao lado de "Usar no celular, sem sinal", visível também para quem só consulta.
  - **Janela de opções** (`print-dialog.tsx`):
    - agrupar por pavimento, por responsável terceiro ou por tipo. Abre em empreiteiro quando a lista está filtrada por um, e em tipo quando está filtrada só por tipo;
    - com ou sem fotos;
    - cada grupo em folha nova (ligado por padrão).
  - **Página de impressão:** `/imprimir/terminalidade/<obra>` (`src/app/imprimir/terminalidade/[obraId]/page.tsx` e `print-list.tsx`), numa aba própria, como os PDFs do curto prazo.
- **O que entra:** o que a lista mostra no momento, com os mesmos filtros (situação, pavimento, apto, tipo, responsáveis, busca) e a mesma classificação, aplicada dentro de cada grupo. As opções vão pela URL (`print-options.ts`, testado em `tests/terminality-print-options.test.ts`).
- **Primeira folha:**
  - **Cabeçalho:** os logos da ATR e da Takt, o título "LISTA DE PENDÊNCIAS <OBRA>", o agrupamento, a situação e a data. Abaixo, os filtros e a ordem aplicados.
  - **Cartões:** com abertas e resolvidas juntas, mostram o total, as abertas, as resolvidas e a % resolvida. Com uma só situação, "0 resolvidas" enganaria, então mostram o total, os pavimentos com pendência, os empreiteiros com pendência e as pendências sem responsável terceiro.
  - **Três roscas** (`donutSlices`): por tipo, por pavimento e por responsável terceiro, com o total no centro e a legenda ao lado (cor, nome, quantidade e %).
- **Regras das roscas** (guia de gráficos do projeto):
  - no máximo 6 fatias: passando disso, as 5 maiores ficam e o resto vira "Outros (N …)", em cinza;
  - espaço branco entre fatias;
  - a cor nunca é a única leitura, porque a legenda traz os números;
  - paleta categórica de referência validada pelo script do guia: os pares vizinhos, a emenda (última fatia com a primeira) e o cinza de "Outros" contra os dois vizinhos. Três cores têm contraste abaixo de 3:1 no branco, e a legenda com números atende à exigência de rótulo visível.
- **Grupos:**
  - **Ordem:** pavimentos na ordem da obra; empreiteiros em ordem alfabética, juntando grafias equivalentes, com "Sem responsável terceiro" no fim (`groupItems`).
  - **Título:** fica no cabeçalho da tabela, para repetir em cada folha do grupo.
  - **Colunas:** Nº (contínuo no documento), Local (some quando se agrupa por pavimento), Apto, Descrição, Tipo, Data observação, Responsável ATR, Responsável terceiro (some quando se agrupa por empreiteiro), Situação (Aberta ou "Resolvida em …", com "Correção: …" quando houver), Foto e Foto da correção.
  - **Fotos:** até duas por célula, lado a lado, e "+N" para o resto. São as miniaturas de ~320 px, que bastam para o tamanho impresso e deixam o PDF leve.
- **Impressão:**
  - a página espera as fotos carregarem (no máximo 20 s) antes de abrir o diálogo do navegador;
  - o nome do arquivo sai do título, por exemplo "Pendências BLT - Por empreiteiro - 20-10-2026";
  - A4 paisagem.
- **Dados:** vêm de `GET /api/terminalidade/campo?workId=`, a rota do modo de campo, que traz a obra e as pendências com as URLs das fotos sem baixar o planejamento inteiro, e que confere o acesso à obra. As URLs valem 1 h, mais do que o tempo de gerar o PDF.

### Roscas no topo da aba (20/10/2026)

A pedido do usuário, as mesmas três roscas do PDF ficam também no topo da aba 5, abaixo dos cartões de totais e acima dos quadros "Abertas por responsável terceiro" e "Abertas por pavimento", que continuam.

- **Desenho compartilhado:** `donut-chart.tsx` (`DonutRing`, paleta e cor de "Outros"), usado pela aba e pelo PDF.
- **O que contam:** seguem a situação escolhida (Abertas, Resolvidas, Todas) e os demais filtros. Cada rosca ignora o próprio filtro, como os quadros, para continuar mostrando as alternativas: com um tipo filtrado, a rosca de tipo segue com todos os tipos e o escolhido em destaque.
- **Clique na legenda:** filtra a lista por aquele tipo, pavimento ou empreiteiro, e um segundo clique desfaz. "Outros" não filtra. Passando o mouse numa fatia, aparece o nome, a quantidade e a %.

### Agrupar por tipo e escolher os grupos (20/10/2026)

A pedido do usuário, a janela do PDF ganhou o agrupamento por **tipo**, e em todos os agrupamentos dá para escolher quais grupos entram, imprimindo só o esperado.

- **Agrupamentos:** Pavimento, Responsável terceiro e Tipo (`GROUPINGS` e `groupOf` em `terminality-view.ts`). Os tipos seguem a ordem cadastrada, e "Sem tipo" vai para o fim. Com o agrupamento por tipo, a coluna Tipo sai da tabela.
- **Escolha dos grupos:** a janela lista os grupos do agrupamento escolhido, a partir do que a lista mostra, com a quantidade de pendências de cada um. Dá para marcar e desmarcar, pesquisar, usar "Selecionar tudo" e "Limpar", como na janela do PDF do curto prazo. Cada agrupamento guarda a própria escolha enquanto a janela está aberta, e o rodapé mostra quantas pendências vão para o PDF.
- **Na URL:** vai a lista do que entra (`grupo`, repetido), e não a do que sai, para uma pendência nova de outro grupo não aparecer sem ter sido pedida. Com tudo marcado, a lista não vai.
- **No PDF:** só os grupos escolhidos. Os cartões e as três roscas da primeira folha contam esse mesmo recorte, e uma linha diz "Só os escolhidos: 3 de 8 tipos: …" (os nomes aparecem até 8 grupos).
- **Conferido no navegador**, com dados de teste:
  - a janela, montada numa página de prévia temporária que depois foi apagada;
  - o PDF por tipo, só com três tipos.

### Validação (20/10/2026)

- **Testes:** os de `tests/terminality-view.test.ts` cobrem classificação, ciclo do cabeçalho, grupos e fatias, e os de `tests/terminality-print-options.test.ts` cobrem as opções na URL.
- **Checagens:** typecheck, lint e Prettier.
- **PDF no navegador:** a página de impressão foi aberta no `next dev`, com o acesso local sem login e a rota da API respondida pelo Playwright com uma obra de teste (9 pavimentos, 37 pendências, fotos simuladas). Saíram os dois agrupamentos, com e sem quebra de folha e com a classificação por data, sem erro no console, e a impressão só foi chamada depois de as fotos carregarem.
- **Não conferido no navegador:**
  - a tela da aba 5 com as roscas, os cabeçalhos classificáveis, o seletor do celular e o botão "Gerar PDF". O layout do sistema lê o perfil no banco, e não havia banco local;
  - o PDF com dados e fotos reais em produção, e a saída num celular.

## Tour guiado (20/10/2026)

A aba 5 (27 passos) e o modo de campo (39 passos) ganharam tour "Como usar". No modo de campo, que fica fora do layout do sistema, `FieldTerminality` passou a envolver o app com `TourProvider` e `TourOverlay`, com o "?" no cabeçalho e outro em cada folha (Nova pendência, Resolver, Foto). O "?" da folha explica só os campos dela (`data-tour-scope`). Tudo é componente estático, então o tour abre sem sinal. Detalhes em [tour-guiado.md](tour-guiado.md).

## Importação da planilha (21/10/2026)

O usuário pediu para atualizar à mão a terminalidade da **Mozine** a partir da planilha PCP-MZN (aba "Terminalidades", "Lista de pendências Mozine"), com os dados e as fotos. A Mozine ainda não existia no Obra 360, e o usuário escolheu cadastrá-la como **"Mozine", código MZN**.

### Como funciona

1. **Exportar** a planilha em .xlsx. Com o link aberto a quem tem o link, basta `https://docs.google.com/spreadsheets/d/<id>/export?format=xlsx`; senão, Arquivo → Fazer download → Microsoft Excel.
2. **Extrair** com `python3 -I scripts/terminalidade/extrair-planilha.py <planilha.xlsx> <pasta>`, que usa só a biblioteca padrão e gera `pendencias.json` e `fotos/<sha1>.<ext>`.
   - As colunas são achadas pelo nome do cabeçalho ("Descrição da pendência", "Data observação" etc.), não pela posição.
   - O Sheets exporta a imagem colocada na célula como desenho ancorado nela. A âncora na coluna "Foto" vira foto do problema; na "Foto da correção", foto da correção. Imagem fora dessas colunas (o logotipo, uma imagem solta abaixo da lista) é relatada e ignorada.
   - O cadastro vem das listas suspensas da aba "Apoio", no bloco "LISTAS SUSPENSAS TERMINALIDADES": Local, Apto, Responsável 3°, Responsável ATR e Tipo.
3. **Simular e gravar** com `node --import tsx scripts/import-terminalidade.ts <pasta> --work-code MZN --actor-email <e-mail> [--work-name Mozine --create-work] [--ajustes ajustes.json] [--env-file …] [--apply]`. Sem `--apply`, só simula e imprime o relatório. O ator precisa ser admin.

### Regras (`src/application/use-cases/import-terminality.ts`)

- **Cada linha passa pelos comandos da aba 5** (`planTerminalityCommand`): `create_floors`, `create_units`, `create_type`, `create_person`, `create_item`, `add_photo` e `resolve_item`. O que a tela recusaria, a importação também recusa.
- **Obra nova** sai pelo `create_work` da tela, numa transação do planejamento, e o ator ganha acesso a ela.
- **Cadastro:**
  - pavimentos em ordem vertical: subsolos, térreo, pavimentos-tipo, topo (Ático, Barrilete) e o resto (Geral, Fachada) no fim;
  - apto da lista vai para o pavimento do número ("801 ATC" no 8°), e apto usado numa linha vai para o pavimento daquela linha (o "801 ATC" também no Ático);
  - "N.A" é pendência sem unidade;
  - tipos e responsáveis ATR da lista mais os que só as linhas usam.
- **Responsável terceiro:** grafia da lista quando só muda a pontuação ("ATR - Obra" vira "ATR Obra"). O resto vai como está.
- **Observação:** a planilha tem a coluna e a aba não; o texto vai para o fim da descrição ("… — Obs.: …").
- **Datas:**
  - célula de data ou texto DD/MM/AAAA;
  - texto sem a segunda barra ("08/102026") é lido com aviso;
  - data ilegível é erro da linha;
  - ano muito anterior às demais (mais de 180 dias antes da mediana) é aviso;
  - o arquivo `--ajustes` corrige uma linha sem mexer na planilha: `{ "250": { "observado": "2026-10-08" } }`, ou `{ "ignorar": true }`.
- **Resolução:** "SIM" com data e foto da correção grava resolvida. Sem a foto, fica **aberta**, com aviso, porque a foto da correção é obrigatória desde 08/10. A pendência nova já nasce resolvida, sem gravação extra.
- **Fotos:** comprimidas no script com o sharp (vem com o Next), na mesma escada do navegador (`IMAGE_LADDER`/`THUMB_LADDER` de `compress-image.ts`): até 1600 px e miniatura de 320 px, em JPEG. Depois vão ao bucket nos caminhos de `terminalityPhotoPaths`, e só então a gravação registra as linhas.
- **Idempotência:** o id da pendência sai da linha (local, apto, descrição, data e a primeira foto, mais a ocorrência, para linhas idênticas como "Buraco no drywall" repetido), e o da foto sai da pendência e do arquivo. Rodar de novo só acrescenta pendência nova, foto nova e resolução nova. **Campo de pendência já gravada nunca é sobrescrito**, porque a equipe pode ter corrigido na tela. Pendência aberta na planilha e resolvida no sistema continua resolvida, com aviso. Linha editada na planilha depois da importação (descrição, data, local ou primeira foto) vira pendência nova.

### Resultado na Mozine (21/10/2026)

- **Obra criada:** Mozine (MZN), id `c9832b53-a279-4fe6-a259-d365bff92fb5`.
- **Cadastro:** 15 pavimentos (SS2, SS1, Térreo, 2° a 8° pavto, Ático, Barrilete, GERAL, FACHADA, Escada - 7°/6°), 31 unidades, 54 tipos (os 53 da lista e BITBOX, que só as linhas usam) e 2 responsáveis ATR (Ana, Yulli).
- **Pendências:** 280, das quais 41 resolvidas, com 320 fotos (279 do problema e 41 da correção).
- **Avisos da importação:**
  - linha 250: observação digitada em 2025 e corrigida para 08/10/2026 pelo arquivo de ajustes. A coluna Observação dessa linha foi para a descrição;
  - linha 252: "08/102026" lida como 08/10/2026;
  - linha 104 ("Reparo de massa corrida e selador", 305): "SIM" com correção em 16/10, mas sem foto da correção, então ficou aberta;
  - linha 227: "ATR - Obra" gravado como "ATR Obra";
  - linha 255: sem foto do problema na planilha.
- **Conferência:**
  - rodar de novo deu 0 novidades;
  - as 320 fotos têm URL assinada, e amostras abriram como JPEG (imagem e miniatura);
  - a pendência "Massa corrida no nicho" (201) bate com a planilha em local, tipo, datas, responsáveis, situação e fotos.
- **Testes:** `tests/terminality-import.test.ts` cobre a ordem dos pavimentos, as datas, o cadastro, a resolução dobrada na inserção, a resolução sem foto, a idempotência, as linhas idênticas e os ajustes.

### Pendências

- **Acesso:** só o ator (admin) recebeu acesso à Mozine. Quem usa a obra (Ana, Yulli e o resto da equipe) precisa ser liberado em Configurações.
- **Telas de planejamento:** a Mozine não tem curto prazo, vagões nem médio prazo no Obra 360. A aba "Curto prazo" da PCP-MZN não foi importada (`scripts/import-curto-prazo.ts` serve para isso, se pedido).
- **Planilha e sistema:** enquanto a equipe lançar nas duas, rodar a importação de novo traz só o que é novo na planilha. O que for editado na tela não volta para a planilha.
- **Não conferido:** a aba 5 da Mozine aberta no navegador, logado.

## Otimização para os operadores (22–23/12/2026)

**Pedido do usuário** (22/12/2026): "deixar tudo mais rápido para os operadores". A Terminalidade (3.1) entrou em cinco pacotes da leva, cada um com a sua nota: [P5](otimizacao/P5.md) (servidor), [P8](otimizacao/P8.md) (campo com rede fraca), [P9](otimizacao/P9.md) (a aba abre sem esperar o planejamento inteiro), [D3](otimizacao/D3.md) (comandos com resposta enxuta e fotos em paralelo) e [D8](otimizacao/D8.md) (atalhos de formulário e abertura com sinal fraco). O índice da leva está em [docs/otimizacao](otimizacao/README.md).

**Situação: implementado, no ar desde 23/12/2026 como `V2.4.1`.** Publicado no commit `0dd6c728c668`; as validações e o que falta conferir logado estão no [índice da leva](otimizacao/README.md). A migração `0084_planning_indexes.sql`, que traz o índice `terminality_photos (work_id)`, foi **criada e aplicada** no banco de produção em 22/12/2026; não há outra migração. **Nada foi exercitado num navegador logado, num celular, no Supabase nem no Storage de verdade.**

### Comportamento entregue: computador (aba 3.1)

- **A aba abre pela base** (P9): `TerminalityOverview` lê só obras, usuários e equipes do planejamento (`usePlanningBase()`), e não espera mais a carga completa.
- **Resposta enxuta dos comandos** (D3): a tela manda `POST /api/terminalidade/commands?lean=1`. O comando de pendência ou de foto responde `{ available: true, lean: true, itemIds, items, photos }`: as pendências em que mexeu, como ficaram, e todas as fotos delas, assinadas. A pendência que está em `itemIds` e não volta em `items` foi excluída. A segunda leitura da obra e a assinatura de todas as fotos deixam de acontecer. A resposta é montada do que a rota leu antes de gravar mais o que o planejador mandou gravar (`terminalityLeanResult`), pelo mesmo mapeador da leitura, sem consulta nova. A tela encaixa (`mergeTerminalityLean`): o que continua fica no mesmo lugar, o que não voltou sai, e a pendência nova entra na posição que a leitura inteira daria (por `created_at` em microssegundos e, no empate, por id).
- **Continuam com a obra inteira**, mesmo com o pedido: os comandos de cadastro (pavimentos, unidades, tipos, responsáveis), a edição em lote com mais de 20 pendências (`LEAN_MAX_ITEMS`) e a repetição que não grava nada. Sem `lean=1` a rota responde exatamente como antes.
- **Fotos em paralelo no diálogo da pendência** (D3, `sendPendingPhotos` em `src/modules/terminalidade/api.ts`): os arquivos sobem até 3 de cada vez (`PHOTO_UPLOAD_CONCURRENCY`); o `add_photo` continua em série, na ordem em que as fotos foram escolhidas; a lista é atualizada uma vez só, no fim. **As janelas de resolver e de "Foto da pendência" continuam enviando uma foto de cada vez** (usam `uploadPendingPhotos`, de `photo-input.tsx`); já respondem enxuto.
- **Falha parcial:** a foto cujo arquivo não subiu fica na fila do diálogo e as outras seguem; a primeira falha do registro para os registros seguintes. O que já subiu fica guardado, e "Tentar de novo" só registra, com o mesmo id de foto. A mensagem diz quantas: "A foto 2 de 3 não foi enviada." ou "2 das 3 fotos não foram enviadas.".
- **Servidor** (P5): as rotas `/api/terminalidade`, `/api/terminalidade/campo` e `/api/terminalidade/upload-url` usam o perfil que a conferência de acesso já devolve (uma leitura de `profiles` a menos); o Dashboard geral lê a terminalidade sem as fotos (`loadTerminality(workId, { photos: false })`), uma consulta paginada a menos por obra, com a mesma resposta.

### Comportamento entregue: modo de campo (`/campo/terminalidade`)

- **O formulário lembra o último lançamento, por obra** (D8): pavimento, apto ou área, tipo, responsável ATR e responsável terceiro, guardados no `localStorage` do aparelho (`obra360-terminalidade-campo-ultimo:<obra>`). Só é proposto o que ainda existe: pavimento excluído não volta (nem o apto dele); tipo e responsável ATR desativados ou excluídos não voltam; o terceiro (texto livre) só volta se ainda é empresa das equipes da obra ou de alguma pendência dela. O pavimento do filtro da lista vale antes do lembrado. Descrição, data e fotos não são lembradas.
- **"Lançar e abrir outra"** (D8): segundo botão do formulário. Depois de a pendência e as fotos entrarem na fila, abre outro formulário, com outro id, no local da pendência recém-lançada.
- **Botão "Galeria"** (D8) ao lado de "Câmera", na nova pendência, no resolver e no juntar foto. **Teto de 10 fotos no seletor:** o que passa de 10 não é comprimido, e aparece "Cabem só mais N fotos nesta pendência." ou "Limite de 10 fotos por pendência.". O limite de verdade, que conta as fotos que a pendência já tem, continua sendo o da fila.
- **O id da pendência nasce com o formulário** (P8). Antes era sorteado a cada toque: se a pendência entrava na fila e uma foto era recusada, o segundo toque lançava outra pendência igual. Agora, com a pendência já na fila, os campos travam e o segundo toque só guarda as fotos que faltam. Há também trava contra dois toques seguidos no botão.
- **Tempo limite nas requisições da fila** (P8): 20 s para o comando e para o pedido das URLs da foto; 60 s mais 250 ms por KB para o envio do arquivo; 30 s para a releitura começar e 180 s para o corpo. O estouro vira a mesma falha passageira de uma queda de sinal: a operação fica na fila.
- **Nova tentativa a cada 30 s** com sinal, fila pendente e a tela à vista, e na hora em que a tela volta a ser vista. Não insiste quando a primeira operação da fila tem recusa marcada.
- **Um envio de cada vez** (P8): `synchronize()` não roda mais duas drenagens juntas.
- **O corpo do comando aceito não é mais baixado** (P8); a releitura do fim continua sendo a única leitura da obra.
- **Foto que ficava presa** (P8): quando os arquivos chegavam ao Storage e o registro não, a nova tentativa voltava 502 para sempre e a fila inteira ficava atrás dessa foto. Agora a fila tenta o registro direto; se o servidor disser que falta arquivo, pede o descarte do que subiu e recomeça do zero na tentativa seguinte.
- **Resolver repetido deixa de ser recusa** (D3): `resolve_item` do que a mesma pessoa já resolveu, com a mesma data de correção e o mesmo "como foi corrigido", responde sucesso sem gravar nada. **`reopen_item` repetido continua recusado** ("A pendência já está aberta."): a pendência não guarda quem reabriu nem quando, e não há como separar o reenvio de outra pessoa reabrindo.
- **Três correções da fila** (P8): leitura e gravação da fila numa transação só (um lançamento feito durante o envio podia sumir); resposta cortada no meio não é mais gravada por cima do pacote bom; e, se a releitura do fim falha, o que acabou de subir é aplicado na base guardada até a próxima leitura.

### Service worker e atalhos do ícone (D8)

Valem para as três telas de campo (Segurança, Terminalidade e Diário), que dividem `public/campo-sw.js`:

- **Corrida entre a rede e 3 s** (`PRAZO_REDE`), só na navegação das três telas conhecidas. Se a rede responde ou falha antes de 3 s, tudo como antes ("rede primeiro"). Se passa de 3 s e há cópia da própria tela, a cópia abre na hora. Sem cópia, espera a rede.
- **Atualização por trás, inteira ou nada:** quando a cópia abriu e a resposta da rede chega depois, a tela nova só troca a guardada depois que todos os arquivos que ela cita estão no cache. Guardar só o HTML novo deixaria o aparelho com tela nova e arquivos antigos, e a abertura seguinte **sem sinal** ficaria em branco.
- **Nunca vira tela guardada:** resposta que não é 200, desvio (login), resposta opaca e página 200 que não cita arquivo nenhum do sistema (portal de Wi-Fi). `/api/` e o que não é GET continuam fora de qualquer cache.
- **A versão do cache subiu para `obra360-campo-v3` levando o que estava guardado:** na instalação, antes de a ativação apagar o cache anterior, as telas e os arquivos que elas citam são copiados para o novo, sem usar a rede. Na subida anterior (v1 para v2) todo mundo precisou abrir a tela de novo com sinal.
- **Atalhos do ícone** (`src/app/manifest.ts`, `shortcuts`): no Android, segurar o dedo no ícone instalado mostra "Segurança", "Terminalidade" e "Diário". O iPhone não mostra atalhos.

### Decisões

- **Resposta enxuta só com o pedido explícito** (`lean=1`), para o modo de campo e as abas abertas de antes da publicação seguirem recebendo a obra inteira.
- **Registro das fotos em série**, mesmo com os arquivos em paralelo: o limite de fotos e a ordem na tela não podem depender de qual envio termina primeiro.
- **Atualização do service worker inteira ou nada** e **troca de versão levando o cache junto**: mais código no service worker, mas a alternativa simples quebrava a abertura sem sinal depois de cada publicação.
- **Chave de memória do campo separada da do computador**, e **a data não acompanha o "Lançar e abrir outra"** (o formulário novo abre em hoje).
- **409, 408 e 429 continuam recusa de regra na fila da Terminalidade** (na Segurança são falha passageira). Mantido como estava.

### Validação

- Testes de unidade de cada pacote, verdes: `lean-commands` (8; onze comandos em sequência por aba, com a tela comparada à releitura de um banco de mentira), `photo-batch` (5), `terminality-commands` (31), `terminality-offline` (6), `terminality-view` (22), `field-form-memory` (6), `campo-sw` (13) e `manifest-shortcuts` (3). `tsc --noEmit`, ESLint e Prettier limpos nos arquivos dos pacotes.
- Simulação da fila do campo fora do repositório (P8): IndexedDB em memória, servidor falso com as regras reais do planejador e relógio acelerado, 18 cenários, todos verdes. Ela virou teste do repositório em 23/12/2026 ([nota I3](otimizacao/I3.md)): `tests/field-offline-store.test.ts`, 20 cenários em cada módulo. Com a fila antiga, 6 de 60 lançamentos feitos durante um envio se perdiam; com a nova, 60 de 60.
- **Não validado:** a sequência completa da CI, o build e os e2e; a rota enxuta contra o banco e o Storage reais; o envio em paralelo num navegador; o service worker no Safari e no Chrome de verdade; qualquer coisa num celular.

### Pendências

- **Ressalvas da resposta enxuta** (D3): o que outra pessoa grava em **outras** pendências só aparece na próxima leitura inteira (voltar à aba com leitura velha, foto vencida, 409, recarregar); antes vinha a cada comando. Nas linhas gravadas pelo próprio comando, os carimbos de data vêm no texto do servidor até a próxima leitura inteira (o mesmo instante). As URLs das fotos das outras pendências não são mais renovadas a cada comando.
- **Conferir logado e no celular** antes de publicar, pelos roteiros das notas D3, P8 e D8: lançar com 3 fotos e ver os `POST …?lean=1` responderem com poucos KB; falha parcial com "Tentar de novo"; modo de campo com sinal ruim e queda no meio da foto; "Lançar e abrir outra" três vezes seguidas sem pendência em dobro; abrir a tela com sinal fraco e sem sinal logo depois de uma publicação; Android e iPhone.
- **Telas de campo na versão anterior logo depois da publicação**, com sinal ruim, até os arquivos novos baixarem. E, se o servidor responde 5xx (reiniciando numa publicação), o erro chega à tela mesmo havendo cópia boa: servir a cópia nesse caso ficou como sugestão.
- **Próximos ganhos:** ler só a pendência e as fotos dela nos comandos de um item (hoje cada foto registrada ainda lê a obra inteira uma vez no servidor; pede função nova em `terminality-repository.ts`); as janelas de resolver e de "Foto da pendência" ganharem o envio em paralelo (`photo-input.tsx`); a rota de comandos usar o perfil do "gate" em vez de `getRouteProfile()`.
- **Não mudou e vale olhar:** nos formulários "Resolver" e "Foto da pendência" do campo, uma falha no meio ainda pode guardar a mesma foto duas vezes na nova tentativa; uma operação descartada durante um envio em curso ainda pode ser enviada; arquivo órfão no Storage quando a pessoa desiste depois de uma falha passageira do registro (agora pode ser mais de um por tentativa).
- **Manual da Claudia e tour do campo** (`src/modules/agente/manual/terminalidade.ts`, `src/modules/tour/pages/campo.ts`): atualizados em 23/12/2026 com a "Galeria", o "Lançar e abrir outra", a memória do último lançamento, as fotos em paralelo e a nova tentativa a cada 30 s ([nota I1](otimizacao/I1.md)).
- **Pendência lançada no campo com 10 fotos não tem vaga para a foto da correção** (achado da nota I1): o seletor do campo deixa escolher até 10 fotos numa pendência nova e o servidor aceita 10 no total, enquanto a janela do computador reserva uma vaga para a correção (9 do problema). Já era possível antes, tirando uma a uma; a galeria só torna mais fácil. Não corrigido.
