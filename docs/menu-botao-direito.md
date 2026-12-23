# Menu do botão direito (22/12/2026)

Continuidade entre os modelos de IA que trabalham no repositório. Descreve o comportamento entregue, as decisões, os arquivos, a validação e as pendências do menu do botão direito.

## Pedido do usuário

"É complexo fazer com que ao clicar com o botão direito do mouse abra opções do sistema ao invés das padrões? Quero aplicar isso em todas as telas."

Antes do código saiu o modelo "Menu do botão direito" (artefato privado no claude.ai, seis pranchas: menu geral, 1.2, 1.1, 1.3, 1.4 e as 16 regras numeradas). O usuário aprovou sem mudar nenhuma regra ("aprovado, pode implementar").

## O que a pessoa vê

- **Em toda tela logada, no computador**, o botão direito abre o menu do Obra 360 no lugar do menu do navegador.
- **Duas camadas:**
  - **Menu do item:** botão direito em cima de uma tarefa, bloco, linha da semana ou card abre os comandos daquele item.
  - **Menu geral:** num espaço vazio abre o menu geral, com o que vale para o ponto clicado no topo, por exemplo o pavimento e o dia na Linha de Balanço ou a coluna no Quadro de Restrições.
- **Menu geral:** Voltar, Atualizar a tela, Copiar o link desta tela, Abrir em nova aba, Gerar PDF (ou "Imprimir ou salvar em PDF"), Modo reunião, Perguntar à Claudia sobre esta tela e Como usar esta tela.
  - Gerar PDF abre o PDF próprio da aba onde ele existe: médio prazo e Linha de Balanço em A3, curto prazo, dashboard da obra e Dashboard geral. Nas outras telas vale a impressão do navegador.
  - Perguntar à Claudia só aparece para quem tem a Claudia na tela: a janela do admin, ou a gaveta da obra para quem não é admin.
  - Como usar esta tela só aparece onde a tela tem tour.
- **O menu do navegador continua** em:
  - campos de texto fora das planilhas;
  - texto selecionado;
  - links, fotos, vídeos, telas de desenho (canvas) e quadros incorporados;
  - janelas abertas, só para o menu geral (o menu de um item dentro da janela continua valendo).
- **Shift + botão direito** abre o menu do navegador em qualquer ponto, inclusive o corretor ortográfico dentro das planilhas.
- **No celular e no tablet nada muda.** Toque longo, caneta e tela sem mouse ficam com o navegador. As páginas fora da moldura logada também não mudam: impressão, telas de campo e checklist pelo QR.
- **Teclado:** a tecla de menu e Shift+F10 abrem o menu no item com foco. ↑ e ↓ andam entre os itens, → e ← entram e saem do submenu, Home e End vão ao primeiro e ao último, e Enter ou Espaço escolhem. Esc, clique fora, rolagem da roda, redimensionar a janela e trocar de janela fecham o menu.
- **Atalhos à vista:** cada item mostra o atalho que já existe. No Mac, Ctrl vira ⌘ e Alt vira ⌥.

## As 16 regras aprovadas

1. **Onde vale:** toda tela logada, no computador. No celular e no tablet, nas telas de campo, no checklist pelo QR e nas páginas de impressão nada muda.
2. **Duas camadas:** menu do item em cima de um item e menu geral no espaço vazio, com o contexto do ponto no topo.
3. **Menu do navegador onde faz falta:** campos de texto, texto selecionado, links e fotos; Shift + botão direito em qualquer ponto.
4. **Campos dentro das planilhas:** no médio e no curto prazo, clicar num campo da linha (Atividade, Justificativa, a célula em edição) abre o menu da linha com Recortar, Copiar e Colar no topo. O corretor fica no Shift + botão direito.
5. **Nenhuma regra nova de negócio:** cada item faz o mesmo que o botão ou o atalho de hoje, com a mesma confirmação e a mesma permissão.
6. **O que a pessoa não pode fazer não aparece:**
   - Papel Consulta, cadeado fechado, semana travada e card de outra pessoa tiram os itens que editam.
   - Com o cadeado fechado, o menu mostra "Liberar edição" (médio prazo) ou "Liberar datas" (LOB) no fim.
   - Exceção: "Vincular" com uma tarefa só aparece apagado, com "(marque 2 ou mais)".
7. **Seleção:** botão direito fora da seleção seleciona só aquele item. Dentro de uma seleção de vários, o menu vale para todos e diz quantos.
8. **Atalhos à vista,** e tecla de menu e Shift+F10 no item com foco.
9. **Abrir e fechar:** abre no ponto do clique e nunca sai da tela; perto da borda, abre para o outro lado.
10. **Nada sai das barras:** o menu é atalho, não o único caminho.
11. **Itens do menu geral:** os oito da lista acima.
12. **Perguntar à Claudia:**
    - Abre a Claudia com a pergunta já escrita e o item no assunto: a gaveta da obra, ou a janela do admin.
    - A pessoa revisa e envia; nada é gasto até enviar.
13. **Colar pelo menu:** na primeira vez o navegador pede permissão para ler a área de transferência. O Ctrl+V continua sem pedir.
14. **Duas coisas pequenas que entram junto:**
    - "Copiar o link do card" no Quadro de Restrições.
    - "Lançar medição do bloco" na Linha de Balanço, que abre a janela da tarefa na aba Medição.
    - O menu da Linha do Tempo do médio prazo passa para o componente novo, com os mesmos itens.
15. **Manual da Claudia:** seção "Menu do botão direito", tela por tela.
16. **Próximas telas:** o menu do item chega às outras abas uma a uma, cada uma com um modelo curto antes.

## Como funciona (para quem mexe no código)

- **`src/domain/context-menu.ts`** (puro, com teste):
  - `compactMenu` tira as linhas vazias e os separadores sobrando.
  - `placeMenu` e `placeSubmenu` fazem o posicionamento que nunca sai da tela.
  - `formatShortcut` escreve os atalhos: Mod é Ctrl no Windows e ⌘ no Mac.
  - `nextEnabled` faz a navegação por seta, pulando os itens apagados.
- **`src/modules/layout/context-menu.tsx`:**
  - `ContextMenuProvider` envolve a moldura logada em `src/app/(app)/layout.tsx`, dentro do `PlanningProvider`.
  - Um ouvinte de `contextmenu` na janela abre o menu geral.
  - As telas tratam o próprio `onContextMenu` do React antes desse ouvinte, chamam `open(event, fonte)` e marcam o evento como tratado. O ouvinte ignora evento já tratado.
  - A fonte pode ser uma função que só monta o menu na hora do clique. Quando ela devolve `null`, vale o menu geral.
  - `open` devolve `false`, sem tocar no evento, quando o ponto fica com o navegador. É o caso do campo de texto sem `fields: 'clipboard'`, do texto selecionado, do link, da foto, do Shift, do toque e da caneta.
  - `openAt(elemento, fonte)` serve a quem trata a tecla de menu por conta própria.
  - A tecla de menu e Shift+F10 disparam um `contextmenu` sintético no elemento com foco, no centro do elemento. A cópia que o Windows dispara logo depois é ignorada.
  - **Campos nas planilhas (regra 4):**
    - Com `fields: 'clipboard'`, o menu guarda o campo e a seleção na hora de abrir.
    - Recortar, Copiar e Colar devolvem o foco e a seleção ao campo antes de agir.
    - A colagem usa `insertText`, com o valor nativo e um evento `input` de reserva, para o React ver a mudança.
    - O menu não rouba o foco do campo.
  - **`useScreenPrint({ label, shortcut, run })`:** a aba diz o que é o "Gerar PDF" do menu geral, e vale o registro mais recente. Registram o médio prazo, a LOB, o curto prazo, o dashboard da obra e o Dashboard geral.
  - **`claudiaMenuItem(rótulo, pergunta)`** devolve o item "Perguntar à Claudia", ou `null` quando a pessoa não tem a Claudia.
  - **Tela cheia:** o menu se desenha dentro do elemento em tela cheia (`document.fullscreenElement`), senão ficaria invisível na tela cheia do médio prazo.
  - **Troca de tela:** o menu aberto não aparece na tela nova, porque guarda o endereço em que abriu.
- **`src/modules/agente/claudia-draft.ts`:**
  - Registro de quem recebe a pergunta pronta: a janela do admin (`claudia-window.tsx`) ou a gaveta da obra (`agent-panel.tsx`).
  - `sendDraftToClaudia(texto)` abre a Claudia com o texto no campo, sem enviar.
- **`src/modules/layout/meeting-mode.ts`:**
  - O Modo reunião virou um estado único, lido pelo botão do cabeçalho (`zoom-toggle.tsx`) e pelo menu.
  - A chave `obra360-zoom` do navegador é a mesma de antes.
- **Visualizador 3D (Modelo federado):** ele já bloqueia o menu do navegador para girar a câmera, e continua igual.

## Menus por tela (etapa 1: 1.1, 1.2, 1.3 e 1.4)

Cada tela monta as listas num arquivo sem tela, coberto por teste. O componente da tela só liga as ações que já tinha.

### 1.2 Médio prazo (`src/modules/medio-prazo/task-menu.ts`, `tests/medio-prazo-context-menu.test.ts`)

- **Linha da grade (qualquer célula), barra e marco do Gantt:** menu da tarefa, título "Id · Nome".
  - Informações da tarefa (Shift+F2), Copiar (Mod+C, o mesmo texto do Ctrl+C) e Colar (Mod+V, o mesmo `pasteGrid`; se o navegador recusar a leitura, o aviso manda usar o Ctrl+V).
  - Inserir tarefa abaixo, Recuar, Diminuir recuo, Vincular, Desvincular e Excluir: só com edição liberada e sem filtro, como os botões. É "abaixo" porque o Insert e o botão inserem abaixo da selecionada (regra 5).
  - Subir e Descer linha (Alt+Shift+↑/↓) só quando há para onde mover.
  - Criar pendência (`canPend`, sem bloqueio da tarefa), Levar para o curto prazo (`canCarry`), Adicionar à/Remover da Linha do Tempo, Rolar até a tarefa (Mod+Shift+F5, só com o Gantt à vista), Perguntar à Claudia (com o mês e o plano, ou o Gantt de legalização, na pergunta) e Excluir tarefa (Delete).
- **Várias linhas marcadas**, clique dentro da seleção: "N tarefas marcadas", com Copiar, Colar, Recuar, Diminuir recuo, Subir/Descer, Vincular em sequência, Desvincular, Linha do Tempo e "Excluir N tarefas".
- **Cadeado fechado, Consulta ou plano congelado:** Informações, Copiar, Rolar, Claudia e "Liberar edição" no fim (só com cadeado fechado, quem edita e plano não congelado). É o menu da prancha aprovada. Criar pendência e Levar para o curto prazo também saem, embora os botões deles funcionem com o cadeado fechado.
- **Célula em edição:** Recortar, Copiar e Colar do campo. O menu da linha não entra, porque montá-lo gravaria a célula.
- **Cabeçalho das colunas e espaço vazio da grade:** "Colunas…" (abre a escolha de colunas da barra) e "Restaurar padrão", com o menu geral.
- **Linha do Tempo:** o menu desenhado à mão saiu e entrou o componente comum, com os mesmos dois itens (regra 14).
- **PDF:** "Imprimir em A3" (Mod+P). O Gantt de legalização da 1.1 também registra: enquanto ele está na tela, é ele que vale, igual ao Ctrl+P.
- Planejador de Equipe, Uso dos Recursos e Planilha de Recursos ficam com o menu geral.

### 1.1 Linha de Balanço (`src/modules/longo-prazo/lob/lob-context-menu.ts`, `tests/lob-context-menu.test.ts`)

- **Bloco (barra, marco, tracejado da linha de base) e linha da visão Tabela:** seleciona o bloco sem abrir a janela.
  - Título "Serviço · Local · dd/mm a dd/mm" (no marco, "nome · Local · dd/mm").
  - Informações da tarefa (Enter) e Predecessoras (N), sempre.
  - Lançar medição do bloco, com a janela já na aba Medição; some para quem só consulta e no cenário adotado.
  - Editar o pacote (N blocos), Marcar/Desmarcar o bloco (Mod+clique, só no gráfico), Criar pendência, Perguntar à Claudia e Excluir bloco/marco.
  - Com as datas travadas, saem Editar o pacote e Excluir, e "Liberar datas" entra no fim.
- **Dois ou mais marcados, clique num deles:** "N blocos marcados", com "Excluir N blocos" (Delete; apagado quando ocupado ou quando nada pode sair, como o botão) e "Desmarcar".
- **Ponto vazio de uma linha do gráfico:** título "Local · dd/mm/aa".
  - Nova tarefa aqui (o mesmo do duplo clique) e Lançar fluxo, apagados durante uma gravação.
  - Ir para hoje (H), Aproximar e Afastar (apagados no limite do zoom).
  - O menu geral embaixo.
- **PDF:** "Imprimir em A3" (Mod+P), registrado só depois que a obra carrega.
- **Mac:** Ctrl+clique num bloco abre este menu, porque no Mac ele é o botão direito. Marcar continua no ⌘+clique.
- Custos, Medições e Curva S ficam com o menu geral.

### 1.3 Curto prazo (`src/modules/curto-prazo/row-menu.ts`, `tests/curto-prazo-context-menu.test.ts`)

- **Linha da semana** (com `fields: 'clipboard'`): título "Atividade · Empresa".
  - Apontar Sim e Apontar Não e escolher a causa: quem não é leitor. O Não grava pelo mesmo `setStatus` e abre a lista de Causas da linha.
  - Limpar o apontamento (Delete), com a confirmação de sempre. *Atualização de 23/12/2026 (leva de otimização, pacote [D7](otimizacao/D7.md), no ar desde 23/12/2026 como `V2.4.1`):* a confirmação saiu. "Limpar o apontamento" limpa na hora, com Desfazer no aviso "Apontamento limpo."; a janela só continua na linha com Não sem causa da lista (dado antigo), que o servidor se recusa a regravar.
  - Levar (ou Levar de novo) para a semana N e Gerar restrição: as mesmas condições dos botões da coluna Apontamento. Gerar restrição continua só para quem desenvolve.
  - Inserir linha acima e Subir/Descer uma posição: só na semana analisada, para quem a organiza.
  - Marcar/Desmarcar a linha, Perguntar à Claudia e Excluir linha.
  - Na semana anterior das Semanas vizinhas, ficam só apontar e levar. Na semana encerrada para quem não é admin, saem inserir, mover e excluir.
- **Linhas marcadas**, clique numa delas com mais de uma marcada: "N linhas marcadas".
  - Apontar Sim nas N: apagado quando não há nada a gravar, como o "Aplicar".
  - Apontar Não nas N e escolher a causa: põe a barra em Não e abre a Causa. Grava no "Aplicar a N".
  - **Levar N para a semana W** (23/12/2026, pacote [I3](otimizacao/I3.md), no ar desde 23/12/2026 como `V2.4.1`): fica entre o apontamento e o "Desmarcar", com a seta do "Levar" da linha. Faz o mesmo que o botão "Levar N" da barra de linhas marcadas (`carryMany`): as mesmas linhas de fora, sem janela e com um Desfazer só. O texto é o do botão mais o destino, que na barra fica na dica: "Levar 3 para a semana 52"; "Levar 3 de 5 para a semana 52" quando alguma marcada fica de fora; "Levar 3 para a semana seguinte de cada uma" quando a seleção atravessa semanas (Semanas vizinhas). Sem nada a levar entre as marcadas o item não aparece; com a barra gravando, fica travado.
  - Desmarcar e Excluir N linhas.
  - A barra não limpa apontamento em lote, então o menu também não.
- **Card de NC no painel "NCs da FVS":** Levar para a semana N e Marcar/Desmarcar a NC. Com outras marcadas, "Levar N para a semana W".
- **PDF:** "PDF do fechamento" quando a semana analisada já tem algum Sim ou Não gravado; antes, "PDF do planejamento".
- A alça de preencher passou a arrastar só com o botão principal: antes, o botão direito começava o preenchimento.

### 1.4 Quadro de Restrições (`src/modules/pendencias/pending-menu.ts`, `tests/pendencias-context-menu.test.ts`)

- **Card:** título do card.
  - Abrir o card (Enter).
  - Mover para ›: as cinco colunas, com motivo em Pausado e Cancelado e "Concluir assim mesmo" com checklist aberto.
  - Trocar o responsável: abre o card com o foco no campo Responsável, onde vale a confirmação de sempre.
  - Etiqueta › (MAT, EQP, MO, SST, Método), Copiar o link do card (o mesmo `?card=` dos e-mails) e Perguntar à Claudia.
  - Excluir card: só para quem criou o card ou para o admin, com a mesma pergunta do card aberto (`deleteCardConfirmation`).
- **Espaço vazio e cabeçalho da coluna:** "Coluna <nome>", com Nova pendência (só em A fazer), Limpar filtros (quando há filtro) e o menu geral.
- **Avisos novos no quadro:** "A etiqueta não foi gravada." e "O card não foi excluído.".
- **Ajuda da tela:** a ajuda do cabeçalho ganhou um parágrafo sobre o botão direito.

### Dashboards

O Dashboard da obra e o Dashboard geral registram "Gerar PDF do dashboard", o mesmo do botão Gerar PDF, com o recorte da tela.

## Validação (22/12/2026)

- **CI completa na worktree:**
  - portal-kit, typecheck, format:check, validate:migrations, build e e2e (12 de 12) passaram.
  - lint: 0 erros. Os avisos nos arquivos mexidos já existiam antes.
  - npm test: 3099 de 3099.
  - Testes novos sem tela:
    - `tests/context-menu.test.ts`: lista, posição, atalhos e setas;
    - `tests/medio-prazo-context-menu.test.ts`;
    - `tests/lob-context-menu.test.ts`;
    - `tests/curto-prazo-context-menu.test.ts`;
    - `tests/pendencias-context-menu.test.ts`.
- **QA no navegador**, sem banco: `next dev` com Supabase falso e login de desenvolvimento (admin), com o Playwright respondendo `/api/*` com dados de exemplo. 26 de 26 conferências passaram, sem erro na página:
  - **Menu geral:**
    - abre no espaço vazio, e Esc fecha;
    - Shift + botão direito fica com o navegador;
    - Modo reunião liga e desliga pelas setas e Enter;
    - Copiar o link copia o endereço;
    - "Perguntar à Claudia" escreve a pergunta na janela sem enviar;
    - campo de texto fica com o navegador;
    - perto do canto o menu abre para dentro da tela.
  - **Médio prazo:**
    - com o cadeado fechado, só leitura e "Liberar edição";
    - "Liberar edição" pelo menu abre o menu completo;
    - três linhas marcadas pelo Shift+clique dão "3 tarefas marcadas";
    - abre também na barra do Gantt e no cabeçalho ("Colunas…");
    - "Imprimir em A3" no menu geral;
    - Shift+F10 abre na célula com foco.
  - **LOB:**
    - menu do bloco com as datas travadas ("Liberar datas", sem Editar o pacote nem Excluir);
    - "Lançar medição" abre a janela na aba Medição;
    - ponto vazio com local e dia e "Nova tarefa aqui".
  - **Curto prazo:**
    - menu da linha com empresa no título;
    - campo da linha com Recortar, Copiar e Colar no topo;
    - "PDF do planejamento" no menu geral.
  - **Quadro de Restrições:**
    - menu do card e submenu "Mover para" com a coluna atual marcada;
    - Excluir no card de outra pessoa para o admin;
    - "Trocar o responsável" põe o foco no campo Responsável;
    - menu da coluna com "Nova pendência".
- **Achados do QA, corrigidos antes do commit:**
  - **Seleção de texto no médio prazo:** o Shift+clique na grade também pinta uma seleção de texto do navegador, e a regra 3 entregava o clique ao menu do navegador. O menu das linhas marcadas não abria. Veio a opção `selection: 'menu'` no `open`, usada pela grade, que tem a própria seleção e o próprio Copiar; as outras telas seguem a regra 3.
  - **Contorno de foco:** o contorno azul global de `button:focus-visible` (fora das camadas do Tailwind) aparecia no item ativo. Os itens agora mostram só o fundo cinza.
  - **Atalho no Mac:** "Mod+clique" aparecia "⌘clique" e agora sai "⌘+clique".
- **Não testado:** uso real logado, impressora, a permissão do Colar num navegador de verdade e a tecla de menu no Windows.

## Publicação

Publicado como **V2.3.1** em 22/12/2026, commit `4100d46dd6bd`, pelo roteiro do `PUBLICAR.md`. CI e Imagem passaram, sem migração, variável nova nem pacote novo. Antes estava no ar a V2.2.1 (`55399578b06d`).

## Pendências

- Uso real logado, com mouse, nas quatro telas e no menu geral.
- **Médio prazo com o cadeado fechado:** "Criar pendência" e "Levar para o curto prazo" saem, como na prancha aprovada, embora os botões funcionem com o cadeado fechado. Se fizer falta, é uma linha em `task-menu.ts`.
- No Windows, conferir que a tecla de menu do teclado abre o menu uma vez só.
- **"Levar N" no menu das linhas marcadas e "Limpar" sem confirmação (23/12/2026):** implementados, no ar desde 23/12/2026 como `V2.4.1`. Validado por teste de unidade (`tests/curto-prazo-context-menu.test.ts`: a ordem do menu das marcadas com o item novo, "N de M", Semanas vizinhas, item ausente, ação chamada e trava). **Não rodou num navegador.** Conferir à mão: marcar três linhas com Não, botão direito numa delas, "Levar 3 para a semana N", com o mesmo aviso e o mesmo Desfazer do botão da barra.
- Próximas telas (regra 16), cada uma com um modelo curto antes: 2.1 Custos, 3.4 Diário, 3.5 Estoque, 4.1 Segurança…
