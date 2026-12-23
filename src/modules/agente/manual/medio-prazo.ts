import type { ManualSection } from './types';

/** Manual da aba 1.2, Cronograma de médio prazo (29/10/2026): o cronograma do mês no padrão do MS Project,
 * as seções de apoio à reunião, as regras do agendamento e as visões de recursos. Escrito a partir do
 * código da tela e do tour; quando os dois divergem, vale o código. */
export const sections: ManualSection[] = [
  {
    id: 'medio-prazo-visao-geral',
    title: 'Aba 1.2 (médio prazo): para que serve e como está organizada',
    summary: 'O que é o cronograma de médio prazo (aba 1.2, antiga aba 3), quem vê e edita, as sete seções da aba e os modos de exibição.',
    keywords: [
      'médio prazo',
      'medio prazo',
      'aba 3',
      'aba 1.2',
      '1.2',
      'cronograma do mês',
      'plano do mês',
      'project',
      'seções',
      'próximos 90 dias',
      'janela',
      'equipes',
      'cobertura',
      'histórico',
      'modo de exibição',
      'gantt de controle',
      'gantt de acompanhamento',
      'tracking gantt',
      'tracking',
      'quem pode',
      'não aparece',
      'tela cheia',
      'tela inteira',
    ],
    screen: 'medio-prazo',
    body: `## Para que serve

A aba 1.2, "Cronograma de médio prazo" (aba 3 até 12/11/2026; grupo "1 · Prazo" do menu; endereço /obras/<obra>/medio-prazo), é o cronograma do mês da obra no padrão do MS Project: tabela à esquerda, Gantt à direita e datas calculadas pela rede de predecessoras. Cada cronograma é de um mês, com **horizonte de três meses** (do dia 1 do mês ao último dia do segundo mês seguinte). Desde 16/11/2026 o **mesmo mês pode ter mais de um cronograma** (por exemplo, uma nova versão importada do Project): todos aparecem no seletor "Mês" como "Mmm/aa · nome", do mais recente ao mais antigo, e a tela abre no **mais recente**: o do último mês criado e, nele, o criado por último (desde 16/11/2026; antes abria no mês corrente mesmo com o mês seguinte já criado). O primeiro nasce em branco; cada mês seguinte nasce como cópia do anterior, que fica guardado como estava. Em volta dele ficam seções de apoio à reunião de médio prazo.

O "Gantt de legalização" (os 12 meses até a entrega da obra) usa este mesmo cronograma, com tabela, Gantt, cálculo, linha de base e exportação, mas fica na aba 1.1 (longo prazo): não aparece na lista de cronogramas do mês nem nas seções desta aba.

## Quem vê e quem edita

- É um **módulo liberado pela classe de usuário**: só aparece para administradores, para quem desenvolve o sistema e para quem tem o módulo "Médio prazo" numa das suas classes (Configurações → Classes de usuário). Quem não tem acesso é levado ao Dashboard da obra (aba 0).
- É preciso ter acesso à obra ("Você não tem acesso a esta obra.").
- Perfil **consulta** só lê: vê a grade, as visões e as seções, mas não libera a edição, não salva, não cria cronograma nem define linha de base. **Planejador, gestor e admin** fazem tudo isso. Se consulta tentar gravar, recebe "Seu perfil permite apenas consulta."

## As sete seções

A barra de seções fica no cabeçalho da aba. A seção vai no endereço da página: um link compartilhado abre a mesma seção para quem o recebe.

- **"Cronograma"**: o plano do mês (grade, Gantt, visões de recursos, Linha do Tempo). Abre por padrão.
- **"Próximos 90 dias"**: as atividades dos vagões (Planejamento de vagão) que tocam a janela móvel de hoje a 90 dias, em ordem de início, com vagão, local, período previsto, equipe e percentual. Cartões "Atividades na janela", "Atividades sem equipe", "Equipes em sobrecarga" e "Progresso ponderado da janela". A caixa "Somente sem equipe" deixa só o que a reunião precisa resolver.
- **"Equipes"**: "Carga das equipes na janela". Por equipe, quantas atividades dos vagões e linhas do plano do mês caem nos 90 dias contra a capacidade semanal; "Situação" diz "Dentro da capacidade" ou "Sobrecarga · N além da capacidade". "Gerenciar equipes" leva às Configurações da obra.
- **"Cobertura"**: duas conferências. "Da janela para o mês" lista frentes da janela que caem no mês e não têm linha no plano; "Do mês para a semana" lista linhas do plano que não aparecem na planilha de nenhuma semana do período delas. "Plano conferido" escolhe o plano. O pareamento é **pelo nome** (sem acento, caixa nem espaço repetido): é sugestão, nada bloqueia nem cria linha sozinho, e erra quando o nome muda de um nível para outro. Resumos ficam de fora.
- **"Histórico"**: os 20 lançamentos de percentual executado mais recentes das atividades da obra. O histórico completo fica no detalhe do vagão.
- **"Recursos"**: carga semanal de cada equipe contra a capacidade, com superalocação.
- **"Linha de base"**: variação de cada tarefa do plano vivo contra uma linha de base congelada.

## Dentro do Cronograma

- **"Modo de exibição"** (lista na barra de ferramentas e ícones na barra de status): "Gantt de controle", "Planejador de Equipe", "Uso dos Recursos" e "Planilha de Recursos". O nome da visão fica em pé na borda esquerda, e a escolha fica salva.
- **"Gantt de controle"** é a visão em que a tela abre e é o Gantt de controle do Project em português (Gantt de acompanhamento, Tracking Gantt): tabela e Gantt com a barra cinza da linha de base, o % concluída e o início e o término reais. Até 23/11/2026 a tela a chamava de "Gráfico de Gantt". Sem linha de base definida a barra cinza não aparece: use "Definir linha de base". É dela que sai o botão "Levar para o curto prazo".
- **"Linha do tempo"** (caixa): mostra ou esconde a faixa acima da visão. Vem ligada.
- **"Tela cheia"** (botão ao lado de "Linha do tempo", desde 04/12/2026, pedido do Jorge): o cronograma inteiro (barras, Linha do Tempo, tabela, Gantt e barra de status) passa a ocupar a tela toda, sem a lateral, a barra de cima e as bordas do navegador. O botão vira "Sair da tela cheia"; o Esc também sai (no iPad, onde o navegador não entra em tela cheia, a página fica coberta do mesmo jeito e sai pelo botão). Edição, calendário, lista de predecessoras, Informações da tarefa e avisos continuam funcionando. Não fica salvo: recarregar a página volta ao normal. As seções de apoio abaixo do cronograma (como "Detalhes da tarefa") ficam escondidas enquanto isso.
- **Barra de status**: "Pronto", "Editando", "Alterações não salvas" ou "Salvando…"; "Novas tarefas: Agendadas automaticamente"; contagem de tarefas, vínculos e críticas; "Fim do projeto"; atalhos das visões, apresentação e zoom.
- **"Configurar recursos"** (cabeçalho) leva às Configurações da obra, onde se cadastram empreiteiros, equipes e capacidades.
- O **"?"** ao lado da descrição ("Como funciona: médio prazo") resume as regras.
- Há dois **"Modo reunião"**: o do topo da tela só aumenta o texto para projetar; o da barra do cronograma acrescenta "Anterior", "Próxima" e "Revisado nesta reunião" ao painel de detalhes da tarefa.`,
  },
  {
    id: 'medio-prazo-criar-salvar-exportar',
    title: 'Criar o cronograma do mês, salvamento automático e exportar',
    summary:
      'Novo cronograma (em branco, cópia ou importado do MS Project), cadeado, salvamento automático, lembrete da linha de base, conflito de versão e .xml.',
    keywords: [
      'salvamento automático',
      'salvar sozinho',
      'não salvo',
      'tentar salvar de novo',
      'lembrete linha de base',
      'criar cronograma',
      'novo cronograma do mês',
      'dois cronogramas no mesmo mês',
      'mais de um cronograma',
      'copiar mês anterior',
      'em branco',
      'importar do project',
      'importar xml',
      'subir arquivo do project',
      'mpp',
      'liberar edição',
      'cadeado',
      'bloqueado',
      'rascunho',
      'rascunho automático',
      'fechei sem salvar',
      'perdi as alterações',
      'rascunho recuperado',
      'revisar e salvar',
      'motivo',
      'não salvo',
      'descartar',
      'outra pessoa alterou',
      'exportar',
      'xml',
    ],
    screen: 'medio-prazo',
    body: `## Criar o cronograma de um mês

- Sem nenhum cronograma, a seção "Cronograma" mostra só o botão "Novo cronograma do mês". Depois, ele fica no rodapé, para planejador, gestor e admin, e só sem alteração pendente.
- Campos: "Mês" (vem sugerido o mês seguinte ao último criado), "Partir de" ("Cópia de Mmm/aa · nome", "Em branco" ou "Importar do MS Project (.xml)") e "Nome (opcional)" (sem nome, fica "Plano de AAAA-MM"). "Criar cronograma" grava na hora e abre o mês novo.
- **Mais de um cronograma no mesmo mês** (16/11/2026): escolher um mês que já tem cronograma é permitido. A gaveta avisa ("Nov/26 já tem o cronograma “…”. O novo entra ao lado, como “…”") e o nome repetido no mesmo mês ganha " (2)", " (3)"… para os dois se distinguirem no seletor. A cópia pode partir de outro cronograma do mesmo mês. Onde só um cronograma aparece (abertura da tela, quadro do médio prazo no Dashboard, resumo da Claudia, cobertura e pendências), vale o criado por último no mês; a seção Recursos e a carga das equipes somam todos os cronogramas vivos, como já faziam.
- A **cópia** leva tarefas, vínculos, recursos, anotações, % concluída, datas reais e o calendário. Ficam de fora as tarefas 100% concluídas que terminaram antes do novo horizonte e os resumos que ficaram sem subitens. Tarefa que perdeu a predecessora ganha "Não iniciar antes de" na data em que estava, para não pular. O mês de origem não muda.
- Recusas: "O plano de origem deve ser do mesmo mês ou de um mês anterior ao novo plano." e "Copie de um plano vivo, não de uma linha de base." Até 16/11/2026 havia também "Esta obra já tem um plano para este mês.", que deixou de existir.
- Não há botão para excluir um cronograma na tela.

## Importar do MS Project

- Em "Partir de", escolha "Importar do MS Project (.xml)" e o arquivo. O sistema lê o **.xml** que o próprio Project grava: no Project, Arquivo › Salvar como › tipo "Formato XML (*.xml)". O .mpp é recusado com essa explicação.
- Antes de gravar, a gaveta mostra a **conferência**: linhas, resumos, vínculos, concluídas e em andamento, a linha de base do Project, o calendário (dias úteis, horas por dia, dias sem trabalho), quantas tarefas ficam fora do horizonte e os avisos do que mudou.
- **Recursos → equipes**: cada recurso do Project é ligado à equipe da obra de mesmo nome (sem diferenciar acento e maiúscula, também "EMPRESA - NOME"); sem equipe correspondente, a sugestão é criar uma com o nome do Project e a empresa antes do " - ". Dá para trocar cada um por outra equipe ou "Sem recurso". As equipes criadas ficam com capacidade 1 e aparecem também no curto prazo.
- **Datas**: o sistema refaz a rede como o Project. A gaveta lista as tarefas cuja data ficaria diferente do arquivo, antes de criar.
- Entra tudo do arquivo: níveis, durações, % concluída, início e término reais, restrições, prazo final, anotações e vínculos nos quatro tipos com defasagem. Tarefa manual vira automática com "Não iniciar antes de" na data dela; inativa e linha em branco não entram; vínculo com tarefa-resumo entra no próprio resumo, como no arquivo (desde 16/11/2026; o que liga o resumo às próprias subtarefas e o TT ou IT que chega a um resumo são descartados com aviso); defasagem em horas ou % vira dias.
- A linha de base do Project vira a linha de base "Linha de base do Project", já exibida no Gantt.
- Quem pode: quem cria cronograma do mês (planejador, gestor ou admin com o módulo de médio prazo). Um plano vivo por mês continua valendo.

## Trocar de mês

O seletor "Mês" troca entre os meses criados, do mais recente ao mais antigo; a tela abre no mais recente. À esquerda ficam "Horizonte de três meses: X a Y" e "copiado de Mmm/aa". Com alteração não salva, a troca fica travada: salve ou descarte antes.

## A grade abre bloqueada

A grade abre com cadeado, contra alteração acidental em reunião. "Liberar edição" destrava as células; "Bloquear" trava de novo. Consulta não consegue liberar. As setas ao lado desfazem e refazem (Ctrl+Z e Ctrl+Y) e valem na tela inteira, inclusive no Gantt e no Planejador.

## Salvamento automático (desde 17/11/2026)

- **Não existe mais "Revisar e salvar" nem motivo.** Toda edição (célula, Gantt, Planejador, Informações da tarefa, calendário, Linha do Tempo, exclusão) é gravada no sistema sozinha, cerca de um segundo depois da última alteração. Ao lado do seletor de mês aparece "Salvando…" e depois "Tudo salvo". A edição não espera a gravação, e Ctrl+Z e Ctrl+Y continuam valendo depois de salvo (desfazer também é gravado).
- **O histórico de versões é a linha de base.** Enquanto o cronograma não tiver nenhuma, um aviso azul lembra: "Este cronograma ainda não tem linha de base", com o botão "Definir linha de base agora". Defina uma ao fechar o planejamento e outra a cada replanejamento; as anotações da tarefa servem para registrar o porquê de uma mudança.
- O "Histórico da tarefa" (painel de detalhes) continua mostrando data, autor e cada campo de antes para depois, com o motivo "Salvamento automático".
- **Se o servidor recusar** (por exemplo "Linha N: tarefa-resumo não recebe restrição nem prazo final", "Datas divergentes do cálculo" ou queda da internet): aparece "Não salvo: (motivo)" em vermelho e o botão "Tentar salvar de novo". Corrigir a tarefa ou fazer outra alteração tenta de novo sozinho. "Descartar alterações não salvas" (rodapé) volta ao que está gravado.
- **Se outra pessoa salvou antes** (ou você em outra aba ou computador): aparece "Não salvo: o cronograma mudou no sistema" e um aviso âmbar com "Usar sobre a versão atual" (grava as suas alterações por cima do que está lá) e "Descartar alterações" (fica com a versão do sistema). Não há junção das duas versões.
- **Cópia de segurança no navegador:** o que ainda não chegou ao sistema (internet caiu, a aba foi fechada no segundo da gravação) fica guardado só no navegador em que foi feito e é gravado sozinho quando o cronograma é reaberto ali. Em outro computador ela não aparece. Perfil consulta e linha de base não editam nem guardam nada.
- Sair da tela com gravação pendente pergunta "Sair antes de terminar de salvar?"; fechar a aba também avisa. Espere "Tudo salvo".
- Aviso azul ao abrir ("N tarefas foram ajustadas à regra do Project ao abrir"): um plano antigo foi acertado às regras atuais; o ajuste é gravado junto com a próxima alteração.

## Exportar para o Project

"Exportar para o Project (.xml)" (rodapé) baixa o cronograma como está na tela, inclusive o que ainda estiver salvando, com restrições, prazos finais, folgas, caminho crítico e a linha de base exibida. O arquivo tem o nome do plano e abre no MS Project com as mesmas datas (o Project recalcula ao abrir). Limitação: os nomes dos recursos não vão no arquivo; a coluna chega vazia no Project. Disponível a todos os perfis; desligado com cronograma vazio.`,
  },
  {
    id: 'medio-prazo-colunas-indicadores-gantt',
    title: 'Colunas da tabela, indicadores e o Gantt',
    summary:
      'O que cada coluna mostra, como mostrar, ocultar e arrastar colunas, a linha 0, os indicadores, a legenda do Gantt e a impressão.',
    keywords: [
      'imprimir',
      'imprimir cronograma',
      'impressão',
      'pdf do cronograma',
      'salvar como pdf',
      'a3',
      'ctrl+p',
      'colunas',
      'ocultar coluna',
      'mostrar coluna',
      'arrastar coluna',
      'restaurar padrão',
      'indicadores',
      'ícone',
      'linha 0',
      'gantt',
      'mostrar até',
      'nível',
      'níveis',
      'recolher',
      'barra',
      'cores',
      'zoom',
      'filtro',
      'buscar',
      'detalhes da tarefa',
    ],
    screen: 'medio-prazo',
    body: `## Colunas

Padrão, as do Gantt de controle do Project e o local: "Id", "Indicadores", "% concluída", "Nome da tarefa", "Local" (desde 11/12/2026, veja "Local das tarefas"), "Duração", "Início real", "Término real", "Início", "Término", "Início da linha de base", "Término da linha de base", "Predecessoras" e "Nomes dos recursos".

Ocultas por padrão, ligam-se no menu "Colunas": "Início tardio", "Término tardio", "Folga total", "Folga livre", "Crítica", "Tipo de restrição", "Data da restrição", "Prazo final", "Anotações", "Decorrido / total", "% alvo", "Desvio (pp)" e "Variação (dias)".

- "Id" é a **posição** da linha (1, 2, 3…), como no Project, e é o número usado nas predecessoras. O número hierárquico (1.2, 1.2.1) aparece em cinza antes do nome.
- "Nome da tarefa" não se oculta. Resumo tem a seta para recolher e abrir.
- Datas no formato "Seg 24/08/26"; "ND" é sem data. Ao digitar, aceita dd/mm/aa, dd/mm/aaaa, AAAA-MM-DD ou o texto copiado do Project.
- Arraste o cabeçalho para mudar a ordem (ou Alt+← e Alt+→ com o foco nele) e a borda do cabeçalho para a largura. "Id" e "Indicadores" ficam presas no começo. "Restaurar padrão" devolve colunas, ordem e larguras. As escolhas ficam salvas no navegador, por pessoa e por plano, junto com visão, zoom e apresentação.
- Só leitura: Id, Indicadores, tardias, folgas, Crítica, linha de base, Decorrido, % alvo, Desvio e Variação. Nas linhas de **resumo**, duração, datas, %, restrição e prazo também são calculadas ("Resumo calculado das subtarefas"); as **predecessoras** do resumo se editam desde 16/11/2026.

## Linha 0

A primeira linha resume o plano inteiro, como a tarefa de resumo do projeto no Project: início e término, datas reais, linha de base e % concluída ponderada pela duração das tarefas. Não se edita.

## Indicadores (passe o mouse para ler)

- Visto verde: "Tarefa concluída".
- Calendário: a restrição da tarefa, com a data; azul semiflexível, vermelho inflexível, cinza em "O mais tarde possível"; acrescenta "segurando a data" quando é ela, e não a rede, que prende a tarefa.
- Triângulo vermelho: "Prazo final perdido: termina depois de X".
- Corrente partida: "Vínculo desrespeitado: a restrição ou a data real prendem a tarefa antes do que a predecessora permite".
- Círculo âmbar: "Fora do horizonte de três meses". Um aviso amarelo acima da grade conta quantas; o filtro "Fora do horizonte" mostra quais. É sinal, não bloqueio.
- Nota: "Tem anotações".

## Gantt

- Barra azul é o previsto, com o avanço em tom escuro; **vermelha** quando crítica ("Caminho crítico", ligado por padrão); barra cinza embaixo é a linha de base exibida.
- Colchete preto é resumo; losango é marco (0 dias), com a data ao lado; setas com cotovelo são os vínculos.
- Escala de tempo ("Dias", "Semanas", "Meses"): veja a seção "Semana a semana, escala e realce".
- Linha âmbar vertical é hoje; as tracejadas limitam o horizonte; o fundo acinzentado marca o que fica fora dele e os dias não úteis.
- Borda tracejada é vínculo desrespeitado; traço vertical na barra é o início real; tarefa interrompida aparece em dois trechos ligados por pontilhado; a seta no topo da linha é o prazo final (verde cumprido, vermelha perdido).
- "Folga" desenha uma linha fina depois da barra até o término tardio. "Recursos nas barras" escreve a equipe ao lado. Passe o mouse na barra para ler tudo em texto.
- Clique na barra para selecionar a linha. "Rolar até a tarefa" (Ctrl+Shift+F5) leva o Gantt até a barra selecionada.
- Na barra de status: "Tabela e Gantt", "Somente tabela" (indicado no celular) ou "Somente Gantt"; arraste a faixa entre tabela e Gantt para dividir o espaço; o botão "Dividir ao meio" (ao lado dos três modos) ou um duplo clique na faixa volta para tabela e Gantt lado a lado, cada um com metade da tela (tabela à esquerda, Gantt à direita); o zoom "Meses", "Semanas" e "Dias" vale também para o Planejador de Equipe e o Uso dos Recursos.

## Buscar, filtrar e detalhes

- A busca procura no nome, no recurso e nas anotações. Filtros por situação: "Não iniciadas", "Em andamento", "Concluídas", "Atrasadas", "Críticas", "Com vínculo desrespeitado", "Prazo final perdido", "Fora do horizonte", "Alteradas no rascunho", "Com anotações"; e por recurso, com as equipes em ordem alfabética e a opção "Sem recurso" (desde 30/11/2026), que deixa só as tarefas sem nenhuma equipe, para achar o que falta atribuir. **Filtro de data** (23/11/2026): os campos "De" e "até", na mesma barra, deixam só as tarefas com algum dia dentro do intervalo (a tarefa que começa antes e termina dentro, ou que atravessa o intervalo, também aparece); dá para preencher só um dos dois ("De" sozinho = dali em diante), "Limpar datas" tira o filtro e ele se combina com a busca, a situação e o recurso. Vale também no Gantt de legalização e sai escrito no cabeçalho da impressão. Com filtro ativo, cada resultado aparece com os resumos acima dele, e inserir, recuar, vincular e excluir ficam desligados. "Expandir" e "Recolher" abrem ou fecham todos os resumos.
- "Esta semana" e as setas da semana, e a lista "Realçar" (caminho crítico em amarelo na tabela): veja a seção "Semana a semana, escala e realce".
- **"Mostrar até"** (ao lado de "Expandir" e "Recolher", como "Mostrar subtarefas" do Project): escolha "Nível 1", "Nível 2"… para deixar à vista as linhas até aquele nível da estrutura (o nível é a profundidade do número hierárquico: 1 é nível 1, 1.2 é nível 2), ou "Todos" para abrir tudo. Depois a seta de cada resumo continua valendo, e a lista passa a dizer "Personalizado". Fica desligada com busca ou filtro ativo e em cronograma sem resumos. A escolha fica guardada no navegador, por pessoa e cronograma, e vale na impressão.
- Abaixo da grade, **Detalhes da tarefa** resume a linha selecionada (datas, duração, avanço, predecessoras, tardias, folgas, restrição, prazo final e "Predecessoras determinantes"), com "Detalhes em tela cheia", "Anotações e encaminhamentos" (editável com a edição liberada; "Transformar linhas em tópicos") e "Histórico da tarefa". O "Modo reunião" do cronograma acrescenta "Anterior", "Próxima" e "Revisado nesta reunião" (marca só desta tela; some ao recarregar).
- **Linha do Tempo** (faixa acima da visão): as tarefas marcadas, com "Início" e "Término" do projeto nas pontas e os marcos embaixo. A moldura é o trecho que o Gantt mostra: arraste-a para rolar o Gantt. Clique numa tarefa para selecioná-la; duplo clique rola até ela; botão direito ou Delete a tira da faixa.

## Imprimir

"Imprimir" (rodapé, ao lado do .xml) ou **Ctrl+P** (Cmd+P no Mac) na tela do cronograma abre a impressão do navegador com folhas **A3 deitadas**; para PDF, escolha "Salvar como PDF" (o nome sugerido é "Médio prazo ATM - Novembro 2026"; com dois cronogramas no mês, o nome do cronograma vai junto). Imprimir pelo menu do navegador sai igual. Cada folha traz:
- faixa com os logos da ATR e da Takt, a obra, o cronograma, a janela de três meses, a linha de base escolhida e "Impresso em dd/mm/aaaa às hh:mm por (nome)";
- uma linha com tarefas, avanço do plano, críticas, início e término, e à direita o filtro ativo e os grupos recolhidos;
- a tabela com colunas fixas (Id, Nome da tarefa, Duração, Início, Término, % concluída e Recursos; desde 11/12/2026 também "Local", depois do nome, quando alguma linha impressa tem local), em 45% da largura, e o Gantt dos três meses (meses em cima, semanas embaixo) nos outros 55%;
- rodapé com a legenda e "Folha n de m".
Regras: sai o que está na tela — filtro (inclusive o de local, escrito no cabeçalho como "local 4º pavimento"), busca e grupos recolhidos valem, a linha de base é a escolhida, a crítica sai em vermelho só com "Caminho crítico" ligado e o nome da equipe ao lado da barra só com "Nomes dos recursos" ligado. Com rascunho não salvo, uma faixa amarela avisa quantas tarefas ainda não estão no sistema e as linhas alteradas ganham uma faixa amarela à esquerda. Cabem cerca de 40 linhas por folha; as seguintes repetem cabeçalho, títulos da tabela e régua de datas, sem cortar linha. Barras fora da janela de três meses são cortadas na borda. Não saem as setas dos vínculos, folgas, prazo final nem o caminho da tarefa. No Gantt de legalização da aba 1 o botão é o mesmo, com os 12 meses em escala de meses.`,
  },
  {
    id: 'medio-prazo-semana-escala-realce',
    title: 'Semana a semana, escala do Gantt e realce do caminho crítico',
    summary:
      'Ver o cronograma por semana ("Esta semana" e setas), a escala Dias, Semanas e Meses do Gantt e a lista "Realçar" (caminho crítico em amarelo).',
    keywords: [
      'por semana',
      'visualização por semana',
      'semana a semana',
      'esta semana',
      'próxima semana',
      'semana anterior',
      'escala',
      'escala de tempo',
      'dias',
      'semanas',
      'meses',
      'zoom',
      'realçar',
      'realce',
      'realçar caminho crítico',
      'caminho crítico na tabela',
      'amarelo',
    ],
    screen: 'medio-prazo',
    body: `## Escala do Gantt

- **Escala** (01/12/2026): os botões "Dias", "Semanas" e "Meses", na barra de cima (grupo "Exibir", com o Gantt à vista), trocam a escala de tempo, como o zoom da barra de status. Em "Dias", a faixa de cima mostra as semanas, de segunda a domingo ("30/11 a 06/12"), e a de baixo os dias, como o Gantt do Project; em "Semanas", os meses em cima e o dia da segunda-feira de cada semana embaixo; em "Meses", o ano em cima.
- O zoom deslizante da barra de status (− e +) faz o mesmo e vale também para o Planejador de Equipe e o Uso dos Recursos. A escala fica guardada no navegador, por pessoa e cronograma.

## Semana a semana

- Desde 01/12/2026 (pedido do Gabriel Andrade): ao lado de "De" e "até", o botão "Esta semana" deixa só as tarefas com algum dia na semana atual, de segunda a domingo (a mesma semana do curto prazo), e as setas ◀ e ▶ andam uma semana para trás ou para a frente, levando o Gantt até a segunda-feira. O botão passa a dizer "Semana 30/11 a 06/12" e os campos "De" e "até" mostram as pontas; "Ver todas as semanas" tira o filtro. Sem semana escolhida, ▶ vai para a próxima e ◀ para a anterior à de hoje (ou à do "De" preenchido). Para ver a semana dia a dia, use a escala "Dias".

## Realçar

- Desde 01/12/2026 (pedido do Gabriel Andrade): a lista "Realçar", ao lado do filtro de situação, pinta de amarelo na tabela as tarefas da situação escolhida, sem esconder as outras (o filtro esconde). As opções são as do filtro, com "Caminho crítico" no lugar de "Críticas"; "Nada" tira o realce. Ao lado aparece quantas tarefas foram realçadas. Só tarefas são realçadas, não resumos: "Caminho crítico" realça as mesmas que a barra de status conta como críticas. A linha selecionada fica com a cor da seleção. A escolha fica guardada no navegador, por pessoa e cronograma. Vale também no Gantt de legalização. A impressão sai com as mesmas linhas em amarelo e escreve o realce no cabeçalho ("realce em amarelo: caminho crítico").
- Para ver o caminho crítico só no Gantt, use o botão "Caminho crítico" (barras vermelhas); para deixar só as críticas na tabela, o filtro "Críticas".

## Dúvidas comuns

- "Como vejo só o que acontece nesta semana?": "Esta semana", ao lado de "De" e "até"; as setas vão para a semana seguinte ou anterior. Com a escala "Dias", o Gantt mostra a semana dia a dia.
- "Onde muda o Gantt para semanas?": botão "Semanas" do grupo "Escala", na barra de cima, ou o zoom do rodapé.
- "Como destaco o caminho crítico na tabela?": "Realçar: Caminho crítico".`,
  },
  {
    id: 'medio-prazo-editar-grade-teclado',
    title: 'Editar a grade: inserir, item e subitem, excluir, vincular, atalhos e Informações da tarefa',
    summary:
      'Como criar, recuar, excluir e vincular tarefas, os atalhos de teclado, copiar e colar, o diálogo Informações e a edição pelas barras.',
    keywords: [
      'inserir tarefa',
      'nova tarefa',
      'subitem',
      'recuar',
      'diminuir recuo',
      'excluir tarefa',
      'excluir várias tarefas',
      'vincular',
      'desvincular',
      'atalhos',
      'teclado',
      'insert',
      'copiar',
      'colar',
      'informações da tarefa',
      'arrastar barra',
    ],
    screen: 'medio-prazo',
    body: `## Editar uma célula

Com a edição liberada ("Liberar edição"), a grade funciona como planilha: clique seleciona; Shift+setas ou Shift+clique seleciona um intervalo; duplo clique, F2, Enter ou digitar direto começa a edição; Esc cancela; Tab anda de célula. Enter grava e desce uma linha; **na última linha, Enter grava e já cria a tarefa seguinte**, para digitar uma atrás da outra. "Nomes dos recursos", "Local" e "Tipo de restrição" abrem uma lista. Erro na célula aparece na faixa vermelha acima da grade, e o cursor fica na célula para corrigir.

**Calendário nas datas** (16/11/2026): Início real, Término real, Início, Término, Data da restrição e Prazo final mostram um ícone de calendário ao passar o mouse (e na célula ativa); um clique nele abre o calendário sob a célula. Duplo clique, F2 ou Enter numa dessas células também abrem o editor já com o calendário; quem começa digitando não vê o calendário, e Alt+↓ abre e fecha. O calendário marca a data da célula, contorna o dia de hoje e esmaece fins de semana e feriados do calendário do cronograma, mas deixa escolhê-los. Tem as setas de mês, "Hoje" e, nas colunas que aceitam vazio (Início real, Término real, Data da restrição, Prazo final), "Limpar". Escolher um dia grava na hora, com as mesmas regras de digitar a data. Digitar continua valendo com o calendário aberto, e Esc cancela. Nos campos de data das Informações da tarefa, em "Referência do % alvo" e no "Mês" do novo cronograma, clicar em qualquer ponto do campo abre o calendário do navegador.

**Copiar e colar** (Ctrl+C e Ctrl+V, revisto em 16/11/2026): toda célula copia, inclusive as calculadas, e todo intervalo aceita colar — do próprio cronograma, do Excel ou do Project. Como se cola:
- O bloco entra a partir da célula de cima à esquerda da seleção. Se a seleção for múltipla exata do bloco, ele se repete até cobri-la: copiar uma célula e colar numa coluna selecionada preenche a coluna inteira.
- **Célula que não recebe valor fica como estava, sem barrar as outras**: as calculadas (Id, Indicadores, tardias, folgas, Crítica, linha de base, Decorrido, % alvo, Desvio, Variação), as de resumo que vêm das subtarefas (Duração, datas, %, Predecessoras, restrição, Prazo final) e as presas ao andamento real (Início de tarefa já iniciada; Término e Duração de tarefa concluída — corrija pelas datas reais). Um aviso "Colagem aplicada" diz quantas ficaram. Se nenhuma recebe: "Nada foi colado: a célula de destino é calculada…".
- Célula que já mostra o mesmo texto não é regravada — colar a mesma data no Início não cria restrição.
- **Passou da última linha: vira tarefa nova no fim**, no nível e na data da última linha visível (com filtro ligado, isso é recusado: limpe o filtro). O que passa da última coluna visível fica de fora, e o aviso conta.
- Valor inválido cancela a colagem inteira e diz onde está, por exemplo "Linha 3 · Duração: Use duração como…".
- Com a grade bloqueada: "Libere a edição da grade para colar." Área de transferência sem texto (uma imagem) não apaga nada.

Ctrl+D copia a primeira linha da seleção para as de baixo, com as mesmas regras (com uma linha só, copia a de cima, como no Excel); Ctrl+Home e Ctrl+End vão à primeira e à última linha; Ctrl+Z e Ctrl+Y desfazem e refazem (a colagem inteira é um passo só). Até 1000 células por operação.

## Inserir tarefa

"Inserir tarefa" (Insert) cria "Nova tarefa" **abaixo da linha selecionada**, no mesmo nível, com 1 dia a partir do início da linha de cima, e já abre o nome para digitar. Abaixo de um resumo, vira a primeira subtarefa dele. Sem linha selecionada, entra no fim. Nome é obrigatório. Grade sem nenhuma linha: "Cronograma vazio. Libere a edição e use “Inserir tarefa”."

## Item e subitem (recuo)

- "Recuar" (Alt+Shift+→ ou Cmd+Alt+→) torna as linhas selecionadas subitens da linha de cima, que vira **resumo**. "Diminuir recuo" (Alt+Shift+← ou Cmd+Alt+←) faz o inverso. Com um intervalo selecionado, os dois agem em todas as linhas dele e levam as subtarefas junto (inclusive recolhidas), numa só entrada do desfazer.
- Resumo não tem datas próprias: início, término, duração e % vêm dos subitens. Ao virar resumo, a linha **perde datas reais, restrição e prazo final**; informe-os nas subtarefas.
- Recusas: "A primeira linha selecionada não pode recuar." e "Há linha no nível 0 na seleção." (não dá para diminuir o recuo de quem já está no nível 0).
- No Mac, Cmd+Alt+setas pode ser capturado pelo Chrome (troca de aba); Alt+Shift+setas sempre funciona.

## Excluir

O botão de lixeira ("Excluir tarefa e subitens") pergunta "Excluir X e N subitens?". A exclusão leva os subitens e os vínculos da tarefa, é salva sozinha em seguida e se desfaz com Ctrl+Z.

**Várias tarefas de uma vez** (16/11/2026): selecione as linhas com Shift+clique ou Shift+setas (em qualquer coluna) e use a lixeira, que passa a dizer "Excluir as N tarefas selecionadas". A pergunta é uma só, "Excluir N tarefas e M subitens?", com a lista das linhas (Id · nome, até 8 e "e mais N"). Cada linha leva os subitens, inclusive recolhidos; a subtarefa selecionada junto com o resumo dela não conta duas vezes. Saem também todos os vínculos que tocam qualquer tarefa excluída, e as sucessoras são reagendadas. É um passo só do Ctrl+Z.

**Tecla Delete** (ou o Backspace do Mac) com a seleção no **Id** ou no **Nome da tarefa** faz o mesmo que a lixeira, como no Project, sempre perguntando antes. Nas outras colunas a tecla não faz nada. Depois de excluir, a seleção fica na linha que subiu para o lugar, e o teclado continua na grade. Com filtro ou busca ativos e com a grade bloqueada, excluir não funciona (limpe o filtro ou libere a edição). Linhas que não ficam juntas na grade: exclua em mais de uma vez.

## Vincular e desvincular

"Vincular" (Ctrl+F2) liga em sequência, Término-Início, as tarefas do intervalo selecionado; resumos ficam de fora. Com menos de duas: "Selecione duas ou mais tarefas (Shift+setas) para vincular." "Desvincular" (Ctrl+Shift+F2) numa tarefa só tira todos os vínculos dela; num intervalo, só os vínculos entre as tarefas dele. Vínculos também se digitam na coluna "Predecessoras".

## Informações da tarefa

"Informações" (Shift+F2; ou duplo clique na barra do Gantt, num bloco do Planejador ou numa célula que não se edita: Id, Indicadores, calculadas ou grade bloqueada) abre o diálogo do Project com as abas "Geral" (Nome, Duração, % concluída, Início, Término, "Exibir na Linha do Tempo"), "Predecessoras" (Id, Nome da tarefa, Tipo e Defasagem em dias ou corridos; "Adicionar predecessora"), "Recursos", "Avançado" ("Prazo final", "Tipo de restrição", "Data da restrição") e "Anotações". "OK" aplica tudo de uma vez no rascunho, num passo só do desfazer, com as mesmas validações da grade. Com a grade bloqueada, o diálogo só mostra ("Somente leitura: libere a edição da grade para alterar.").

## Criar pendência a partir de uma tarefa

"Criar pendência", na barra de ferramentas (ao lado de "Informações") e no rodapé de "Informações da tarefa", cria um card no "Quadro de Restrições" (aba 1.4) ligado à tarefa selecionada. Você informa só o título, a etiqueta (MAT, EQP, MO, SST ou Método, obrigatória), o tempo de execução em dias úteis e o responsável: a **entrega é o dia útil anterior ao início da tarefa** e acompanha a reprogramação (mudou a data da tarefa, muda a entrega do card). Funciona com a grade bloqueada e não altera o cronograma.

O botão fica desabilitado, com o motivo ao passar o mouse, em tarefa-resumo, em linha de base e em tarefa nova ou com alteração ainda não salva ("Espere o cronograma salvar antes de criar a pendência"). No diálogo, com algo digitado e ainda não aplicado, ele também espera o "OK". Só aparece para quem tem o Quadro de Restrições (aba 1.4) liberado. Desde 19/11/2026 o mesmo botão existe no Gantt de legalização da aba 1.1 (veja "Gantt de legalização").

## Editar pelas barras e pelo Planejador

No Gantt, com a edição liberada: arrastar a barra muda o início (cria "Não iniciar antes de"; tarefa em dias úteis cai sempre em dia útil), esticar a ponta direita muda a duração, puxar o avanço dentro da barra muda o % concluída e arrastar de uma barra até outra cria um vínculo Término-Início. Tarefa iniciada não se arrasta ("Tarefa iniciada: o início real não se arrasta."); resumo não se arrasta nem se estica. No "Planejador de Equipe", arrastar o bloco para outra equipe reatribui, para "Tarefas não atribuídas" tira a equipe e para os lados muda o início; "Atribuir a" faz o mesmo pelo teclado; Esc cancela.

## Linha do Tempo

"Adicionar à Linha do Tempo" põe as tarefas selecionadas na faixa (resumos e marcos também); vira "Remover da Linha do Tempo" quando a tarefa ativa já está nela. É salvo sozinho e desfaz com Ctrl+Z.`,
  },
  {
    id: 'medio-prazo-mover-ordenar-linhas',
    title: 'Mover linhas (arrastar pelo Id, subir e descer) e ordenar por início',
    summary: 'Como arrastar a linha pela coluna Id, subir e descer com Alt+Shift+↑/↓ e pôr cada grupo em ordem de início.',
    keywords: [
      'arrastar linha',
      'arrastar linhas',
      'arrastar tarefa',
      'mover linha',
      'mover tarefa',
      'mudar a ordem',
      'reordenar',
      'subir linha',
      'descer linha',
      'ordenar',
      'ordenar por início',
      'ordem cronológica',
      'classificar',
      'organizar',
      'sequência',
    ],
    screen: 'medio-prazo',
    body: `## Arrastar a linha

Desde 02/12/2026 (pedido do Daniel, no Blentt), com a edição liberada e sem filtro: pegue a linha pela **coluna Id** (o cursor vira a mãozinha e aparece a alça ⋮⋮ ao passar o mouse) e solte sobre outra linha. Um filete azul mostra onde ela vai cair: na metade de cima da linha de destino, fica acima dela; na metade de baixo, abaixo. A linha levada fica esmaecida durante o arrasto.

- Com várias linhas selecionadas (Shift+clique ou Shift+setas), pegar o Id de uma delas leva o intervalo inteiro. Pegar uma linha fora da seleção leva só ela.
- O resumo vai com todas as subtarefas, mesmo recolhidas.
- A linha entra no **nível da linha de destino**, como irmã dela: soltar entre as tarefas do 3º pavimento põe a linha dentro do 3º pavimento. Soltar abaixo de um resumo aberto faz dela a primeira subtarefa; abaixo de um recolhido, ela vai depois do grupo inteiro. Para ajustar o nível depois, use Recuar e Diminuir recuo.
- Mover não muda datas por si: as datas continuam vindo da rede. Os vínculos seguem as tarefas, e o número das predecessoras se renumera sozinho (o Id é a posição na lista). Só sai o vínculo que passaria a ligar um resumo às próprias subtarefas, com o aviso "1 vínculo saiu".
- O resumo que perde a última subtarefa volta a ser tarefa comum.
- A seleção que começa dentro de um resumo e termina fora dele é recusada: "Para mover várias linhas juntas, comece a seleção pela de nível mais alto…".
- É salvo sozinho em seguida e se desfaz com Ctrl+Z.

## Subir e descer

As setas ↑ e ↓ da barra (ao lado de Recuar) ou **Alt+Shift+↑/↓** (também Cmd/Ctrl+Alt+↑/↓) andam com as linhas selecionadas uma posição. Entre irmãs, trocam de lugar; na ponta de um grupo, saem dele (para cima do resumo, subindo; para logo depois dele, descendo); ao encontrar um grupo vizinho, entram nele (no fim do grupo de cima ou no começo do grupo aberto de baixo).

## Ordenar por início

O botão "Ordenar por início" põe as linhas de **cada grupo** em ordem de data de início (no empate, a que termina antes vem primeiro), como o "Classificar por Data de início" do Project com "Manter a estrutura de tópicos". Os grupos, as datas e os vínculos não mudam; só a posição das linhas e o Id. Pergunta antes ("Ordenar as tarefas por início?"), é salvo sozinho e se desfaz com Ctrl+Z. Se já estiver em ordem, avisa "As tarefas já estão em ordem de início".

Nada disso funciona com a grade bloqueada, com filtro ou busca ativos ou com uma célula em edição. Vale também no Gantt de legalização.`,
  },
  {
    id: 'medio-prazo-informacoes-projeto',
    title: 'Informações do projeto: data de início do cronograma',
    summary: 'Como definir a data de início do projeto (botão "Projeto"), para onde vão as tarefas sem predecessora e o que não muda.',
    keywords: [
      'informações do projeto',
      'informações sobre o projeto',
      'data de início do projeto',
      'início do projeto',
      'data de início',
      'começar o cronograma',
      'tarefas sem predecessora',
      'agendar a partir de',
      'botão projeto',
    ],
    screen: 'medio-prazo',
    body: `## Onde fica

Desde 02/12/2026 (pedido do Daniel, no Blentt), o botão **"Projeto"** da barra do cronograma, ao lado de "Informações", abre a janela "Informações do projeto", como Projeto › Informações sobre o projeto do MS Project. "Informações" continua sendo da tarefa selecionada; "Projeto" vale para o cronograma inteiro e não precisa de linha selecionada. Com uma data definida, a barra de status (embaixo) mostra "Início do projeto: dd/mm/aa", e clicar nela abre a mesma janela.

## O que a janela mostra

- **Data de início**: o campo que se edita (com "Limpar" para tirar a data). Vazio, vale o que já era antes: cada tarefa sem predecessora fica no início que tem.
- **Data de término**: calculada pelo cronograma (não se digita, como no Project com "Agendar a partir da data de início").
- **Início do cronograma**, **Data atual** e o **Calendário** (dias úteis, horas por dia e dias sem trabalho; muda em "Calendário de trabalho", no fim da página).
- No rodapé, antes de aplicar: "Ao aplicar, N tarefas mudam de data e o término vai para …". Nada muda até "Aplicar"; Cancelar, o X ou Esc fecham sem mudar. Sem a edição liberada, a janela só mostra.

## Como a data vale (regras do Project)

1. Toda tarefa **sem predecessora que ainda não começou** passa a começar na data de início (num sábado, domingo ou dia sem trabalho, no dia útil seguinte).
2. As predecessoras continuam mandando: se a rede exigir data posterior, ela prevalece.
3. "Não iniciar antes de" e "Não terminar antes de" **depois** da data seguram a tarefa na data delas; **antes** da data, a tarefa vai para a data de início. Como digitar o "Início" cria "Não iniciar antes de", uma tarefa digitada para depois da data fica onde foi digitada.
4. Data real (tarefa iniciada ou concluída), "Deve iniciar em", "Deve terminar em", "Não iniciar depois de" e "Não terminar depois de" não mudam, mesmo antes da data.
5. Término-Término não puxa tarefa para antes da data de início; Término-Início, Início-Início e Início-Término com antecipação puxam, como no Project.
6. Limpar a data não volta nada para trás: cada tarefa solta fica onde está e passa a valer o início dela.

Aplicar reagenda tudo de uma vez (um passo só no Desfazer, Ctrl+Z) e é salvo sozinho. No painel da tarefa (abaixo da grade), a tarefa posicionada pela data mostra "Começa na data de início do projeto". A exportação para o Project (.xml) leva a data como início do projeto. A data fica gravada no calendário do cronograma (sem migração) e vale também no Gantt de legalização. Importar um .xml do Project não preenche a data sozinho: defina no botão "Projeto" depois de importar.`,
  },
  {
    id: 'medio-prazo-predecessoras-agendamento',
    title: 'Predecessoras, duração e agendamento automático',
    summary:
      'A sintaxe das predecessoras (12; 27TI+6 dias), os quatro tipos de vínculo, durações e marcos, e como a rede empurra as datas.',
    keywords: [
      'predecessora',
      'predecessoras',
      'vínculo',
      'ti',
      'ii',
      'tt',
      'it',
      'defasagem',
      'dias corridos',
      'duração',
      'marco',
      'agendamento automático',
      'empurra',
      'ciclo',
      'calendário de trabalho',
      'dias sem trabalho',
      'feriados',
      'recesso',
      'vínculo com resumo',
      'vincular grupo',
      'lista de predecessoras',
      'menu suspenso',
      'escolher predecessora',
    ],
    screen: 'medio-prazo',
    body: `## Como escrever predecessoras

Na coluna "Predecessoras" (ou na aba "Predecessoras" das Informações), use o **Id da linha**: o número da coluna "Id", a posição da tarefa na tabela, e não o número hierárquico 1.2. Formatos, como no Project:

- "12": a tarefa começa depois que a linha 12 termina (Término-Início, o padrão).
- "12;14": duas predecessoras, separadas por ";" (vírgula também é aceita).
- "27TI+6 dias": Término-Início com 6 dias úteis de espera.
- "12II+2 dias corridos": Início-Início com 2 dias corridos de espera.
- "5TT-1 dia": Término-Término com 1 dia de antecipação (defasagem negativa).
- Formas curtas: "2d" é dias úteis e "2dd" é dias corridos ("27TI+2d").

Sem tipo, vale TI; sem unidade, a defasagem é em **dias úteis** do calendário do plano. Célula vazia apaga todas as predecessoras da linha.

## Escolher na lista (sem procurar o Id na tabela)

Desde 04/12/2026 (pedido do Jorge, para não ter que rolar o cronograma atrás do número), ao editar a célula "Predecessoras" (duplo clique, F2, digitar direto, a seta que aparece na célula ou Alt+↓) abre embaixo dela a **lista das tarefas**, com Id e nome, recuada como a grade e com os resumos em negrito:
- A lista abre na altura da própria tarefa (marcada "esta tarefa"), porque as predecessoras costumam estar logo acima.
- Digitar filtra: algarismos acham o Id que começa por eles (1 acha 1, 10 a 19, 100…); palavras acham o nome, sem acento e sem diferença de maiúscula. A busca é o trecho depois do último ";".
- Um clique **inclui** a tarefa no texto da célula; clicar numa já marcada (com o visto) **tira**. A lista fica aberta para escolher mais de uma.
- **"Tipo do vínculo"**, no topo da lista: TI (padrão), II, TT ou IT, aplicado às próximas escolhas. Numa linha de resumo, TT e IT ficam desabilitados.
- Teclado: ↑ e ↓ percorrem a lista e o Enter escolhe a tarefa marcada; sem tarefa marcada, o Enter grava a célula como sempre. Esc cancela a edição.
- A defasagem continua digitada depois do número ("5II+2 dias"). Ficam fora da lista a própria tarefa, as subtarefas dela e os resumos acima dela (vínculos que o cronograma recusa). Nada é gravado até sair da célula (Enter, Tab ou clique fora), com as mesmas validações de antes.

## Os quatro tipos

- **TI (Término-a-início)**: a sucessora começa no dia útil seguinte ao término da predecessora.
- **II (Início-a-início)**: a sucessora começa quando a predecessora começa.
- **TT (Término-a-término)**: a sucessora termina quando a predecessora termina.
- **IT (Início-a-término)**: a sucessora termina quando a predecessora começa (no dia útil anterior).

## Vínculo com resumo (grupo)

Desde 16/11/2026 um resumo também é predecessora e sucessora, como no Project:
- **Resumo como sucessora**: o vínculo vale para **todas as subtarefas** dele, em qualquer nível. Com "12" na coluna Predecessoras do resumo, nenhuma subtarefa começa antes de a linha 12 terminar. Subtarefa com predecessora própria mais tarde segue a mais tarde. Só entram **Término-Início e Início-Início**; TT ou IT chegando a um resumo é recusado: "Resumo como sucessora aceita só Término-Início ou Início-Início, como no Project."
- **Resumo como predecessora**: vale o **envelope** do grupo — Término-Início e Término-Término usam o término da última subtarefa; Início-Início e Início-Término, o início da primeira. Qualquer tipo é aceito. Na passada inversa, todas as subtarefas ficam limitadas pela sucessora do resumo (a que segura o término fica crítica; as mais curtas ganham folga).
- Resumo e as próprias subtarefas não se vinculam: "Um resumo não se vincula às próprias subtarefas." Ciclo através de resumos é recusado como os outros: "Essa ligação criaria um ciclo entre as linhas."
- Onde se faz: coluna Predecessoras da linha do resumo, aba Predecessoras das Informações da tarefa (o resumo aparece com "(resumo)" na lista), botão Vincular (o resumo entra na seleção quando nenhuma subtarefa dele está junto; se estiver, quem se liga são as subtarefas) e arrastando a barra do resumo para fora da linha no Gantt (a barra do resumo continua sem mover nem esticar).
- Ao recuar, a linha que vira resumo **mantém os vínculos**; saem só os que passam a ligar o resumo às próprias subtarefas e os TT ou IT que chegam nele, com o aviso "N vínculos saíram".
- Indicadores: quando uma subtarefa ainda não iniciada fica presa antes da predecessora do resumo (por "Deve iniciar em", por exemplo), o "vínculo desrespeitado" acende **no resumo** e a folga negativa aparece na subtarefa. Subtarefa já iniciada não conta como conflito: o restante dela espera a predecessora.
- A exportação .xml leva o vínculo no resumo, como o Project grava.

## Cuidado com o Id

Como o número é a posição, inserir ou excluir uma linha acima renumera as de baixo. Os vínculos já gravados acompanham sozinhos (a coluna é reescrita com os números novos); só muda o que você digita daí em diante.

## Recusas

- "Predecessora inválida: X": texto fora dos formatos.
- "Linha N não existe.": Id maior que o número de linhas.
- "A tarefa não pode ser predecessora dela mesma."
- "Essa ligação criaria um ciclo entre as linhas.": A depende de B, que depende de A. A ligação é recusada e nada muda; o mesmo vale ao ligar barras no Gantt.

## Duração

Aceita "10 dias" (úteis), "10 dias corridos", "8h", "1 mês" (converte pelos "Dias por mês" do calendário), "0 dias" e as formas curtas "10d", "10dd", "1mês" e "1md" (mês corrido). **"0 dias" é marco**: início e término no mesmo dia e losango no Gantt; ligado por TI, fica no dia em que a predecessora termina. Em tarefa concluída, a duração vem das datas reais ("Tarefa concluída: a duração vem do início e do término reais."). Mensagem de formato: "Use duração como 0 (marco), 8h, 10d, 10 dias, 10dd, 10 dias corridos, 1mês ou 1md."

## Agendamento automático

- "Início" e "Término" vêm da rede de predecessoras e das durações, no calendário do plano. Mudar a duração ou uma predecessora **empurra as sucessoras** na hora, ainda no rascunho; o servidor refaz a conta ao salvar.
- **Digitar o "Início"** cria a restrição "Não iniciar antes de" nessa data: a tarefa não começa antes, mas a rede ainda pode empurrá-la para depois. **Digitar o "Término"** cria "Não terminar antes de" e refaz a duração até ele.
- **Apagar o "Início"** de uma tarefa com predecessora devolve a data à rede ("O mais breve possível"). Sem predecessora, a data é obrigatória: "Informe o início."
- Tarefa nova sem predecessora nasce na data da linha de cima (ou no início do horizonte, se for a primeira); com data de início do projeto definida (botão "Projeto"), nasce nela. Ver "Informações do projeto".
- "Período sem dia de trabalho.": o término digitado não deixa nenhum dia útil.
- Tarefa com data real não se move pela rede (ver "Avanço, datas reais, % alvo e linha de base").

## Calendário de trabalho

Em "Calendário de trabalho" (abaixo do cronograma; edita-se com a edição liberada): dias úteis da semana (padrão segunda a sexta), "Horas por dia" (padrão 8), "Dias por mês" (padrão 20) e o botão "Dias sem trabalho", com o resumo ao lado ("3 dias no período: 20/11, 24/12, 25/12"). Horas e dias por mês convertem durações em "h" e em meses. Mudar o calendário reagenda todas as tarefas e é salvo sozinho.

### Dias sem trabalho (feriados, pontos facultativos e recessos)

Desde 16/11/2026 os feriados não se digitam mais: o botão "Dias sem trabalho" abre um calendário com três meses lado a lado, a partir do início do cronograma (setas trocam o mês; "Voltar ao início" volta).
- Clique num dia marca ou desmarca (vermelho = sem trabalho). Arrastar com o mouse, ou clicar num dia e dar Shift+clique em outro, marca o período inteiro, como o recesso de fim de ano. No celular, um dia por toque.
- Fins de semana fora dos "dias úteis da semana" aparecem cinza e não se marcam: já não são trabalhados. Num período, só entram os dias úteis da semana.
- Feriado nacional tem um ponto laranja e o nome na dica; Carnaval e Corpus Christi, um ponto cinza (ponto facultativo, não marcado sozinho). O botão "Marcar N feriados nacionais destes meses" marca os nacionais dos três meses à vista que caem em dia útil.
- À direita, a lista de todos os dias marcados (inclusive fora dos meses à vista), com o nome do feriado, "novo" nos marcados agora e um X para desmarcar; clicar na data leva o calendário até ela. "Desmarcar todos" limpa a lista.
- Nada muda até "Aplicar", que reagenda as tarefas de uma vez (um passo só no Desfazer). Cancelar, o X ou Esc fecham sem mudar. Sem a edição liberada, o calendário só mostra.
- Teclado: setas andam um dia ou uma semana, PageUp/PageDown um mês, Enter ou espaço marca.
- Vale também no Gantt de legalização, que usa o mesmo cronograma.`,
  },
  {
    id: 'medio-prazo-restricoes-prazo-critico',
    title: 'Restrições, prazo final, caminho crítico e folgas',
    summary:
      'As oito restrições e suas siglas, o prazo final, tarefa crítica, folga total e livre, vínculo desrespeitado e Caminho da tarefa.',
    keywords: [
      'restrição',
      'tipo de restrição',
      'niad',
      'nidd',
      'die',
      'não iniciar antes de',
      'deve iniciar em',
      'prazo final',
      'caminho crítico',
      'realçar caminho crítico',
      'crítica',
      'vermelho',
      'folga',
      'término tardio',
      'vínculo desrespeitado',
      'caminho da tarefa',
    ],
    screen: 'medio-prazo',
    body: `## As oito restrições

As colunas "Tipo de restrição" e "Data da restrição" (ocultas por padrão; ligue em "Colunas") e a aba "Avançado" das Informações aceitam os oito tipos do Project, pelo nome ou pela sigla:

- "O mais breve possível" (OMBP): o padrão; é não ter restrição, só a rede manda.
- "O mais tarde possível" (OMTP): agenda a tarefa nas datas tardias; não leva data.
- "Não iniciar antes de" (NIAD) e "Não terminar antes de" (NTAD): semiflexíveis, só empurram para a frente; a rede ainda pode atrasar a tarefa.
- "Não iniciar depois de" (NIDD) e "Não terminar depois de" (NTDD): semiflexíveis no outro sentido; a data vira teto e prende a tarefa mesmo contra a rede.
- "Deve iniciar em" (DIE) e "Deve terminar em" (DTE): inflexíveis; a data manda, mesmo contra a rede.

Regras: digitar o "Início" cria NIAD e o "Término" cria NTAD. Digitar uma "Data da restrição" numa tarefa sem restrição vira NIAD; apagar a data volta a "O mais breve possível". Escolher um tipo com data sem informar a data usa o início (ou o término) atual. Resumo não recebe restrição nem prazo final. Mensagem de formato: "Tipo de restrição: use o nome do Project ou a sigla (NIAD, NIDD, NTAD, NTDD, DIE, DTE, OMBP, OMTP)."

## Vínculo desrespeitado

Quando NIDD, NTDD, DIE, DTE ou uma data real prendem a tarefa antes do que a predecessora permite, a tarefa fica no lugar e o indicador de corrente partida acende ("Vínculo desrespeitado"); no Gantt a barra ganha borda tracejada; o filtro "Com vínculo desrespeitado" lista todas. O sistema não corrige sozinho: mova a data, troque a restrição ou revise o vínculo. O indicador de calendário mostra a restrição (azul semiflexível, vermelho inflexível) e diz "segurando a data" quando é ela que prende a tarefa.

## Prazo final

"Prazo final" (coluna oculta por padrão, ou aba "Avançado") **não move a tarefa**: reduz a folga (que pode ficar negativa) e, quando o término passa dele, acende o triângulo vermelho "Prazo final perdido" e entra no filtro de mesmo nome. No Gantt, a seta no topo da linha fica verde enquanto o prazo é cumprido e vermelha quando é perdido. Célula vazia apaga o prazo.

## Caminho crítico e folgas

- "Caminho crítico" (ligado por padrão) pinta de vermelho, no Gantt, as tarefas sem folga total: se atrasarem, atrasam o fim do plano. Para ver o caminho crítico na **tabela**, escolha "Realçar: Caminho crítico" (as linhas críticas ficam amarelas) ou o filtro "Críticas" (só elas ficam). A coluna "Crítica" diz "Sim" quando a tarefa não está concluída e não tem folga; o filtro "Críticas" lista; a barra de status conta "N críticas" e mostra "Fim do projeto". Resumo é crítico quando alguma subtarefa é. Tarefa concluída nunca é crítica.
- "Folga total" é quanto a tarefa pode atrasar sem mover o fim do plano; "Folga livre", sem mover nenhuma sucessora. Em dias úteis (tarefa em dias corridos conta em dias de 24 horas). Folga negativa quer dizer que uma restrição ou um prazo final não cabe na rede.
- "Início tardio" e "Término tardio": o mais tarde que a tarefa pode começar e terminar sem atrasar o fim do plano.
- "Folga" (botão) desenha a linha fina depois de cada barra até o término tardio.
- Tudo isso é calculado a cada edição; não se digita.

## Caminho da tarefa

"Caminho da tarefa" realça no Gantt as predecessoras e as sucessoras da tarefa selecionada, em cores diferentes, e apaga as demais. As **determinantes** (as que de fato seguram a data) ficam no tom mais forte, e o vínculo determinante fica mais grosso; passe o mouse para ler "Predecessora determinante", "Predecessora", "Sucessora determinada" ou "Sucessora". O painel de detalhes lista "Predecessoras determinantes: 3; 5". Com NIAD, DIE ou DTE segurando a data, a restrição toma o lugar da rede.

## Dúvidas comuns

- "Mudei a predecessora e a data não mexeu": a tarefa tem data real, restrição inflexível ou um "Não iniciar antes de" depois do que a rede pede. Veja o indicador de calendário.
- "Por que a tarefa está vermelha?": está no caminho crítico. Desligue "Caminho crítico" para ver só o azul.
- "A folga está negativa": um prazo final ou uma restrição de teto não cabe; a predecessora que a segura também aparece com folga negativa.`,
  },
  {
    id: 'medio-prazo-avanco-linha-de-base',
    title: 'Avanço, datas reais, % alvo e linha de base',
    summary:
      '% concluída e Início/Término real, % alvo e desvio, "Definir linha de base", Variação (dias) e a seção Linha de base com os atrasos.',
    keywords: [
      '% concluída',
      'percentual',
      'avanço',
      'início real',
      'término real',
      'data real',
      '% alvo',
      'desvio',
      'atrasadas',
      'linha de base',
      'definir linha de base',
      'congelar',
      'variação',
      'atraso',
      'dias úteis',
    ],
    screen: 'medio-prazo',
    body: `## % concluída e datas reais

- Lançar "% concluída" acima de 0 preenche o "Início real" com o início previsto (se não havia); 100% preenche também o "Término real" com o término previsto; voltar a 0% apaga as datas reais; baixar de 100% reabre a tarefa (apaga o término real). Nos resumos, o % vem dos subitens e não se edita.
- "Início real" e "Término real" se digitam direto (dd/mm/aa; vazio apaga). Digitar o término real conclui a tarefa em 100% e refaz a duração pelo que de fato durou. Apagar o início real desfaz o andamento (0%, sem término). Para limpar o término real de tarefa a 100%: "Reduza o % concluído para limpar o término real."
- **Data real prende a tarefa**: a rede não a move mais, "Início" e "Término" passam a ser as datas reais, e a barra não se arrasta ("A tarefa já começou: corrija o Início real."). Tarefa em andamento empurrada pela rede aparece dividida no Gantt (trecho feito e restante). Puxar o avanço dentro da barra também muda o %.
- Recusas: "% concluída deve ficar entre 0 e 100.", "Início real não pode ser depois do término real.", "Término real não pode ser antes do início real.", "Tarefa concluída: corrija o Término real."
- A barra de status diz "Sem avanço lançado ainda" enquanto nenhuma tarefa tem %.

## % alvo, desvio e atrasadas

Colunas ocultas por padrão: "% alvo" é quanto da tarefa já deveria estar feito pelo tempo decorrido até a "Referência do % alvo" (campo que aparece com a coluna ligada; abre em hoje); "Desvio (pp)" é o % concluída menos o % alvo, em pontos percentuais; "Decorrido / total" mostra os dias. É leitura de tempo, não medição física. O filtro "Atrasadas" lista tarefas não concluídas cujo término já passou da referência.

## Definir linha de base

- "Definir linha de base" (rodapé; planejador, gestor e admin, só sem alteração pendente) congela as datas gravadas do plano com um nome ("Nome da linha de base", sugerido "Base dd/mm/aaaa"; botão "Salvar linha de base"). Cada vez cria uma linha de base nova e guarda as anteriores; a nova passa a ser a exibida. Linha de base é um retrato e não aceita edição. Plano vazio: "Preencha o plano antes de definir a linha de base." Não há botão para excluir linha de base na tela.
- O seletor "Linha de base" (grupo "Exibir" do Gantt) escolhe qual entra na comparação: abre na mais recente; "Nenhuma" esconde. Ela aparece nas colunas "Início da linha de base" e "Término da linha de base", como barra cinza sob a barra azul do Gantt, na linha 0 e na exportação .xml.
- "Variação (dias)" (coluna oculta) é a diferença, em **dias corridos**, entre o término atual e o da linha de base exibida; positivo é atraso. O painel de detalhes mostra "Variação contra a base N dias".

## Seção "Linha de base" (atrasos)

A seção "Linha de base" da aba compara o plano vivo com uma linha de base congelada, tarefa a tarefa, em **dias úteis** do calendário do plano; positivo é atraso.

- Seletores "Plano" e "Linha de base"; abre no plano mais recente e na base mais recente dele.
- Cartões: "Atividades atrasadas", "Maior atraso (dias úteis)" (com a média), "Variação do término do plano" e "Novas / removidas".
- Barras das até 15 tarefas mais atrasadas: a vermelha é a data atual e a fina cinza embaixo, a linha de base.
- Tabela: "Início base", "Início atual", "Δ início", "Término base", "Término atual", "Δ término" e "Status" ("atrasada", "adiantada", "no prazo", "nova" quando não existia na base, "removida" quando saiu do plano). O status segue o término; tarefa que começou atrasada e termina no prazo fica "no prazo", mas o Δ início aparece. Resumos ficam de fora.
- Sem linha de base, a seção pede para defini-la na seção "Cronograma" (o texto da tela fala em "Criar linha de base"; o botão se chama "Definir linha de base").`,
  },
  {
    id: 'medio-prazo-levar-curto-prazo',
    title: 'Levar tarefas do cronograma para o curto prazo',
    summary: 'Botão do Gantt de controle que cria linhas na planilha da semana a partir das tarefas do mês.',
    keywords: [
      'levar para o curto prazo',
      'curto prazo',
      'planilha da semana',
      'criar linhas',
      'programação semanal',
      'semana de destino',
      'já está na planilha',
      'gantt de controle',
    ],
    screen: 'medio-prazo',
    body: `## Para que serve

"Levar para o curto prazo" (23/11/2026) fica na barra de ferramentas do cronograma do mês, no modo de exibição "Gantt de controle", ao lado de "Criar pendência". Ele cria linhas na planilha da semana (aba 1.3) a partir das tarefas do cronograma, sem redigitar.

## Quem vê o botão

Quem edita a obra (planejador, gestor ou admin) **e** tem o módulo "Curto prazo" liberado. Consulta não vê. Não existe no Gantt de legalização da aba 1.1.

## Como usar

1. Selecione as tarefas na grade (Shift+clique ou Shift+setas). Só tarefas viram linha: um resumo selecionado vale pelas tarefas debaixo dele.
2. Clique em "Levar para o curto prazo" e escolha a **semana de destino**: "Atual" (padrão) ou "Próxima".
3. Em "Tarefas", escolha entre as selecionadas e "Todas as previstas na semana" (o padrão quando só uma linha está selecionada).
4. Confira a lista e clique em "Criar N linhas".

## O que a lista mostra

- "Linha nova": vem marcada. A coluna "Na semana" mostra os dias que a linha vai ter: os dias da tarefa dentro da semana, do primeiro ao último dia útil do calendário do cronograma (fim de semana e feriado ficam de fora).
- "Já está na planilha": a semana já tem linha com o mesmo nome (sem diferenciar acento nem maiúscula). Vem desmarcada; marque se quiser repetir.
- "Concluída no cronograma": vem desmarcada.
- "Sem dia nesta semana" ou "Só cai em dia sem trabalho nesta semana": não pode ser marcada.

## O que é criado

Uma linha por tarefa, com o nome da tarefa, a empresa e a equipe do primeiro recurso dela, o local dela (o próprio ou o herdado do resumo, desde 11/12/2026, na coluna Local da planilha) e os dias recortados; o responsável é quem clicou. A linha entra no fim da planilha, sem apontamento. **Não fica ligada à tarefa**: mudar o cronograma depois não muda a linha, e apontar a linha não lança % na tarefa. Para desfazer, exclua a linha na planilha.

## Avisos

- Semana encerrada (depois da terça-feira seguinte) só aceita linha de admin; a atual e a próxima estão sempre abertas.
- Se o sistema recusar uma linha, o diálogo diz em qual parou e quantas já foram criadas; as criadas passam a aparecer como "Já está na planilha".
- No fim aparece o link "Abrir a planilha da semana". A planilha abre na semana atual: para ver as linhas levadas para a próxima, troque a semana lá.
- A assistente faz o mesmo por conversa: peça para criar na semana as linhas das tarefas do mês.`,
  },
  {
    id: 'medio-prazo-local',
    title: 'Local das tarefas: coluna Local, herança do resumo, filtro e impressão por local',
    summary: 'Coluna Local do cronograma (Locais da obra), herdada do resumo, filtro por local na barra e na impressão.',
    keywords: [
      'local',
      'locais',
      'coluna local',
      'locais da obra',
      'pavimento',
      'por pavimento',
      'filtrar por local',
      'filtro de local',
      'sem local',
      'todos os locais',
      'imprimir por local',
      'herdado',
      'do resumo',
      'vínculo com local',
    ],
    screen: 'medio-prazo',
    body: `## Para que serve

Desde 11/12/2026 (proposta do Daniel: "o médio prazo é o único planejamento que ainda não tem vínculo com local"), cada tarefa do cronograma do mês pode ter um **local**, da mesma lista "Locais da obra" usada na Linha de Balanço (aba 1.1) e na coluna Local do curto prazo. Com o local, dá para filtrar o cronograma por pavimento e imprimir só um local.

## Onde cadastrar os locais

Em **Configurações da obra → Locais da obra** ("Cadastrar locais"), aberta a todos que têm a obra (menos Consulta). Obra sem locais: a coluna fica travada, com a dica "Cadastre os locais em Configurações da obra (Locais da obra)", e o filtro de local não aparece. Os locais da Linha de Balanço já valem aqui.

## Coluna Local

- Fica logo depois de "Nome da tarefa" (quem já tinha a ordem das colunas guardada ganha a coluna no mesmo lugar). Oculta-se e move-se como as demais, pelo menu "Colunas".
- Com a edição liberada, duplo clique, F2, Enter ou digitar abre a lista com os locais de cima para baixo, como o prédio; a escolha grava na hora. "Sem local" tira o local.
- Também se escolhe no campo "Local" da aba Geral das Informações da tarefa (Shift+F2).
- Colar ou digitar texto vale pelo nome do local, sem diferenciar acento nem maiúscula; nome fora da lista é recusado ("Local “X” não está cadastrado na obra."). Ctrl+D e a colagem em várias linhas funcionam como nas outras colunas.

## Herança do resumo

O resumo também recebe local. **A tarefa sem local próprio herda o do resumo mais próximo acima dela**: pôr "4º pavimento" no resumo "4º PAVIMENTO" liga todas as tarefas dele ao 4º pavimento. O local herdado aparece em cinza e itálico, com "Herdado do resumo “…”" na dica da célula, e a lista da célula mostra "Do resumo (4º pavimento)" no lugar de "Sem local". A tarefa com local próprio fica com o dela. Local que foi apagado da lista conta como sem local (a tarefa volta a herdar o do resumo, se houver).

## Filtro por local

Na barra, ao lado do filtro de recurso: "Todos os locais", "Sem local" e cada local. O filtro olha as tarefas, com o local herdado valendo (filtrar "4º pavimento" traz as tarefas do resumo "4º PAVIMENTO"), e mostra os resumos acima delas, como os outros filtros. "Sem local" mostra só as tarefas sem local nenhum. A busca também acha pelo nome do local.

## Impressão

A impressão sai com o filtro da tela: com o filtro de local, só as tarefas daquele local, e o cabeçalho escreve "local 4º pavimento". Quando alguma linha impressa tem local, a tabela ganha a coluna "Local" depois do nome.

## Outros lugares

- "Levar para o curto prazo" leva o local da tarefa para a coluna Local da planilha da semana.
- A linha de base e o cronograma do mês seguinte (cópia do anterior) guardam o local; o histórico da tarefa registra a troca de local.
- A assistente lista o local de cada tarefa do mês ("do resumo" quando herdado).
- Não existe no Gantt de legalização da aba 1.1, nem no arquivo .xml exportado para o Project.`,
  },
  {
    id: 'medio-prazo-recursos-equipes',
    title: 'Recursos são as equipes: visões de recursos, carga semanal e superalocação',
    summary:
      'Como cadastrar e atribuir equipes, as visões Planejador de Equipe, Uso dos Recursos e Planilha de Recursos, e a seção Recursos.',
    keywords: [
      'recurso',
      'recursos',
      'mais de um recurso',
      'dois recursos',
      'várias equipes',
      'equipe',
      'empreiteiro',
      'capacidade semanal',
      'superalocação',
      'superalocada',
      'sobrecarga',
      'nomes dos recursos',
      'planejador de equipe',
      'uso dos recursos',
      'planilha de recursos',
      'tarefas não atribuídas',
      'sem equipe',
      'atribuir',
    ],
    screen: 'medio-prazo',
    body: `## Equipes como recursos

Os recursos do cronograma são as **equipes cadastradas na obra**, em Configurações da obra (botão "Configurar recursos" no cabeçalho da aba). Cada equipe pertence a um empreiteiro (empresa) e tem uma **capacidade semanal**: o número de atividades simultâneas que ela atende, não pessoas nem horas. Consulta só lê o cadastro; os demais perfis alteram. A mesma equipe serve ao médio e ao curto prazo.

## Atribuir

Na coluna "Nomes dos recursos", escolha na lista "empresa · equipe" ("Sem recurso" tira a equipe). A lista vem em ordem alfabética, abre junto com o duplo clique na célula e a escolha é gravada na hora, sem precisar de Enter (desde 30/11/2026). **Mais de um recurso (desde 17/11/2026):** a opção "Mais de um recurso…" da lista abre a aba "Recursos" das Informações da tarefa, com uma caixa de marcar por equipe; a coluna mostra todas, separadas por ponto e vírgula. Ao colar ou digitar texto, vale o nome da equipe ou da empresa, com ponto e vírgula entre várias ("Elétrica;Revestimentos"); fora do cadastro: "Recurso “X” não está cadastrado na obra." A tarefa com várias equipes aparece na linha de cada uma no Planejador de Equipe e no Uso dos Recursos e conta inteira na carga de cada uma (pode superalocar cada equipe). Arrastar no Planejador troca só a equipe da linha de onde a tarefa saiu. O filtro por recurso acha a tarefa por qualquer das equipes. A opção "Sem recurso" do filtro mostra só as tarefas sem equipe. Também dá para atribuir pelo seletor "Atribuir a" (troca o primeiro recurso). Resumo não recebe recurso. O recurso alimenta o filtro por recurso, "Recursos nas barras" e as visões abaixo.

## Planejador de Equipe

Uma linha por equipe, com as tarefas dela em blocos no tempo; embaixo, a barra "Tarefas não atribuídas: N" (arraste-a, ou use as setas com o foco nela, para dar altura à faixa). Equipe **superalocada** (mais tarefas ao mesmo tempo do que a capacidade) fica com o nome em vermelho, a linha se abre em subfaixas e os blocos em conflito ganham contorno vermelho. Marco não conta na carga; tarefa interrompida libera a equipe nos dias parados. Com a edição liberada: arraste o bloco para outra equipe, para a faixa de baixo (tira a equipe) ou para os lados (muda o início, gravando "Não iniciar antes de"); Shift+↑ e Shift+↓ trocam de equipe, Shift+← e Shift+→ andam um dia útil; Esc cancela; duplo clique ou Enter abre as Informações. Tarefa iniciada ou concluída troca de equipe, mas não de data.

## Uso dos Recursos

Cada equipe em negrito, com as tarefas embaixo e o "Trabalho" em horas (dias úteis da tarefa vezes as "Horas por dia" do calendário), por dia (zoom "Dias") ou por semana. "Sem alocação" junta as tarefas sem equipe, com trabalho zero. Célula vermelha é período em que a equipe passa da capacidade. É leitura: a seleção é a mesma da tabela, e o duplo clique abre as Informações.

## Planilha de Recursos

As equipes como recursos do Project: "Id", "Indicadores" (aviso de superalocado), "Nome do recurso", "Tipo" (Trabalho), "Iniciais", "Grupo" (a empresa), "Unid. máximas" (capacidade vezes 100%: capacidade 2 é 200%), "Pico" (maior número de tarefas no mesmo dia, também em %), "Trabalho" (horas) e "Tarefas". Clique no cabeçalho para ordenar. Só leitura: equipes e capacidades se ajustam em Configurações da obra.

## Seção "Recursos": carga semana a semana

"Alocação de recursos e superalocação" soma, por equipe e por semana, as linhas do plano do mês vivo e as atividades dos vagões, contra a capacidade semanal. Linha de base e item de resumo não contam.

- "Período": "Plano de <mês>" ou "Próximas 12 semanas".
- Cartões: "Equipes superalocadas", "Semanas com superalocação", "Pico de carga semanal" e "Itens sem equipe no período".
- Mapa: cada célula é carga/capacidade; verde abaixo, âmbar "no limite", vermelho "acima". Clique na célula para listar os itens da semana; clique no nome da equipe para vê-la no histograma, que traz a linha tracejada da capacidade. A linha "Sem equipe" é só informativa.
- É análise, não bloqueio: o plano aceita qualquer alocação. Saídas: "desloque uma das linhas no plano do mês, passe-a para outra equipe ou revise a capacidade cadastrada" ("Ajustar equipes e capacidades").
- Diferença entre as leituras: o Planejador e o Uso dos Recursos olham o **dia**, dentro do plano aberto; a seção "Recursos" e a seção "Equipes" olham a **semana**, somando plano do mês e atividades dos vagões.

## Avisos comuns

- "Nenhuma equipe cadastrada nesta obra.": cadastre empreiteiros e equipes em Configurações da obra.
- "Equipe deve pertencer à obra.": o recurso é de outra obra; escolha de novo na lista.
- Equipe com tarefas no plano, ou em linha de base congelada, não pode ser excluída do cadastro.`,
  },
];
