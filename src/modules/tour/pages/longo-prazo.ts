import type { TourStep } from '../tours';

/** Tour da aba 1. A tela tem várias visões (`?visao=`): os passos das visões fechadas são pulados
 * sozinhos, porque os alvos delas não estão na tela. Os passos seguem a ordem visual: primeiro o comum
 * a todas, depois Linha de Balanço, Custos (11/11/2026, o peso do IDP), Fluxos de serviços e Medições
 * (04/11/2026), a Curva S (23/11/2026), o Gantt de legalização (04/11/2026), o Planejador e, por fim, "Vagões" (o quadro de
 * restrições saiu daqui em 10/11/2026: virou a "Lista de pendência" da aba 2). Em 25/11/2026 entraram a chave
 * "Arrastar: Pacote | Bloco", o botão "Editar o pacote" (só aparece com um bloco selecionado e as datas liberadas;
 * sem ele na tela o passo é pulado, e o passo do painel cita o botão) e o "Histórico". Em 15/12/2026, com o cronograma
 * de suprimentos, entraram o aviso "Faltam atividades do macrofluxo padrão" (só aparece quando falta algo), a aba
 * "Suprimentos" do painel do bloco (no lugar dos pacotes de compra da central de 09/12) e a coluna "Atividade padrão"
 * do editor de fluxo. */
export const steps: TourStep[] = [
  {
    title: 'Aba 1.1 · Cronograma de longo prazo',
    body: 'O macro da obra: a Linha de Balanço no estilo do Prevision (um bloco por serviço e local), os Fluxos de serviços que alimentam o lançamento, as Medições com fotos, a Curva S do avanço, o Gantt de legalização dos 12 meses até a entrega, "Vagões" e o Planejador anterior. As pendências da obra ficam na aba 1.4, o Quadro de Restrições; o Planejamento de vagão abre pelo botão "Planejamento de vagão" desta aba.',
  },
  {
    target: 'work-nav',
    title: 'As abas da obra',
    body: 'O menu é dividido em grupos numerados. Em "1 · Prazo", as abas seguem o planejamento do macro para a semana: longo prazo (1.1), médio prazo (1.2) e curto prazo (1.3), mais o Quadro de Restrições (1.4). Depois vêm "2 · Custo" (2.1), "3 · Controles de obra" (3.1 a 3.6) e "4 · SST" (4.1 e 4.2). Abaixo deles, em Apoio, ficam o modelo federado, os arquivos IFC, as dívidas, as integrações e as configurações da obra.',
  },
  {
    target: 'modo-reuniao',
    title: 'Modo reunião',
    body: 'Aumenta um degrau o texto do sistema inteiro, para ler no projetor da sala. A escolha fica guardada neste navegador; clique de novo para voltar ao tamanho normal.',
  },
  {
    target: 'tab-ajuda',
    title: 'Como funciona a aba',
    body: 'O ? ao lado da descrição explica como a Linha de Balanço, os fluxos, as medições, o Gantt de legalização, os vagões e o Planejador se encaixam.',
  },
  {
    target: 'longo-visoes',
    title: 'As visões da aba',
    body: 'Linha de Balanço (padrão) é o cronograma; Fluxos de serviços guarda as sequências padrão da empresa; Medições registra o realizado com fotos; Curva S compara linha de base, previsto e realizado mês a mês; o Gantt de legalização mostra os 12 meses até a entrega, com o caminho crítico da obra e a legalização. "Vagões" mostra as atividades dos vagões, a curva de avanço e as linhas de base, e o Planejador é a ferramenta anterior, que ainda gera os vagões. O tour explica a visão que estiver aberta.',
  },
  {
    target: 'longo-vagoes-link',
    title: 'Planejamento de vagão',
    body: 'Abre a tela dos períodos de takt (os vagões), com atividades, terminalidade e liberações. Ela não tem item no menu: o caminho é este botão. Só aparece para quem tem o módulo Vagões liberado.',
  },

  // ─── Linha de Balanço ─────────────────────────────────────────────────────────
  {
    target: 'lob-aviso-macrofluxo',
    title: 'Faltam atividades do macrofluxo padrão',
    body: 'Só aparece quando falta algo para o cronograma de suprimentos desta obra: atividades do macrofluxo padrão sem serviço ou sem blocos lançados, compras que por isso ficam sem data, serviços sem ligação ao macrofluxo e obra sem calendário. "Ver o que falta" abre a lista por etapa, com os insumos que cada atividade daria data. O que não faz parte da obra, marque "Não se aplica nesta obra" ("Voltar a valer" desfaz).',
  },
  {
    target: 'longo-lob-indicadores',
    title: 'Indicadores da obra',
    body: 'Duração da linha de base e duração do planejamento, em meses (com a diferença entre as duas), término previsto (com a diferença para a linha de base escolhida) e avanço físico real pelas medições salvas, com o previsto até hoje pelo cronograma atual, a linha de base até hoje (o que a linha de base esperava para hoje e a diferença do real), quantos blocos estão atrasados e o peso que vale (por custo ou por duração).',
  },
  {
    target: 'longo-lob-idp',
    title: 'IDP · desempenho de prazo',
    body: 'Avanço real ÷ planejado da linha de base na última medição fechada (a aberta não conta): a escolhida no filtro ou, sem escolha, a referência dos indicadores (a do cadeado em Linhas de base). Obra sem linha de base manual fica sem IDP, e o bloco que não está na linha de base fica fora dele. 1,00 ou mais é verde (em dia), de 0,90 a 0,99 amarelo (atenção) e abaixo de 0,90 vermelho (atrasado). O peso vem do orçamento dos pacotes; obra sem orçamento pesa pela duração. Pacote sem orçamento próprio pesa só a parte do indireto, e o cartão diz quantos são.',
  },
  {
    target: 'longo-lob-filtros',
    title: 'Filtros',
    body: 'No cabeçalho do gráfico: escolha os serviços (com a cor de cada um e busca pelo nome), os locais e o período que aparecem, e uma linha de base para sobrepor em cinza. Os indicadores e a contagem de atrasos continuam sendo da obra inteira.',
  },
  {
    target: 'longo-lob-zoom',
    title: 'Zoom do tempo',
    body: 'Semana, Mês, Trimestre ou a obra inteira na largura da tela; cada escala tem o seu cabeçalho de tempo. Os botões − e + fazem o ajuste fino, e Ctrl + roda do mouse sobre o gráfico também. "Hoje" (ou a tecla H) leva o gráfico até hoje.',
  },
  {
    target: 'longo-lob-grafico',
    title: 'Linha de Balanço',
    body: 'Locais de baixo para cima e o tempo na horizontal. Cada bloco é um serviço num local: a parte cheia é o que já foi medido, a clara o que falta, e o contorno vermelho marca atraso. Com as datas liberadas no cadeado, arraste um bloco para mudar a data (o pacote inteiro ou só o bloco, conforme a chave "Arrastar"): as sucessoras são empurradas quando preciso, e nada entra antes das predecessoras. Com um bloco selecionado, as setas movem um dia útil.',
  },
  {
    target: 'longo-lob-critico',
    title: 'Caminho crítico',
    body: 'Destaca os blocos sem folga: os que, se atrasarem, empurram o término da obra pelas dependências cadastradas. Os demais ficam esmaecidos, e a dica de cada bloco mostra a folga em dias úteis.',
  },
  {
    target: 'longo-lob-remover-folgas',
    title: 'Remover folgas',
    body: 'Recalcula o cronograma: cada bloco não iniciado com predecessora passa a começar logo depois dela. Antes, a tela mostra quantos blocos mudam e o novo término, e o sistema guarda uma linha de base automática. Ctrl+Z desfaz.',
  },
  {
    target: 'longo-lob-trava',
    title: 'Datas travadas',
    body: 'A tela abre com as datas travadas, para ninguém reprogramar sem querer: arrastar, as setas e as datas e predecessoras da janela da tarefa não mudam nada. Clique no cadeado para liberar a edição e de novo para travar. A escolha fica guardada neste navegador.',
  },
  {
    target: 'lob-drag-mode',
    title: 'Arrastar: Pacote | Bloco',
    body: 'Diz o que anda quando você arrasta um bloco. Em Pacote (o padrão), clicar num bloco destaca o serviço em todos os locais, e arrastar qualquer bloco dele move todos os blocos não iniciados do serviço o mesmo número de dias úteis, sem mudar o ritmo entre os locais; as setas ← → fazem o mesmo (com Shift, uma semana). Para trás, o pacote para na primeira predecessora de outro serviço, e o aviso diz qual. Em Bloco, ou com Alt + arrastar, só aquele bloco anda. A escolha fica guardada neste navegador, para cada pessoa.',
  },
  {
    target: 'longo-lob-painel',
    title: 'Informações da tarefa',
    body: 'Clique num bloco (no gráfico ou na Tabela) para abrir a janela "Informações da tarefa", como no médio prazo. Geral: início, duração e término (mudar o término refaz a duração em dias úteis), linha de base, equipe e unidade. Predecessoras: a tabela com a espera de cada uma, para mudar ou retirar, e o campo de busca para acrescentar outra; embaixo, as sucessoras. Medição: situação, datas reais e fotos. Restrições: os cards do serviço no Quadro de Restrições. Suprimentos: a atividade do macrofluxo padrão e as compras do serviço. Anotações: a observação. O OK grava tudo de uma vez e um Ctrl+Z desfaz. No rodapé, "Criar pendência" (card no Quadro de Restrições ligado ao serviço), "Editar o pacote" (com as datas liberadas, muda todos os locais do serviço) e "Excluir bloco". Fechada a janela, este quadro resume o bloco selecionado e reabre a janela.',
  },
  {
    target: 'lob-bloco-suprimentos',
    title: 'Suprimentos do serviço',
    body: 'Na aba "Suprimentos" da janela: a atividade do macrofluxo padrão a que o serviço está ligado (pelo fluxo lançado, por esta obra ou só uma sugestão pelo nome, que vale depois de "Confirmar"), "Fora do padrão" quando o serviço não leva compra, e os insumos da atividade nesta obra com a situação, o "começar até" e a etapa da contratação de cada um. "Tirar desta obra" e "Acrescentar insumo só nesta obra…" mudam só esta obra. Grava na hora, fora do OK. Quem acompanha as contratações é a aba Suprimentos do Dashboard geral.',
  },
  {
    target: 'longo-lob-desfazer',
    title: 'Desfazer e Refazer',
    body: 'Desfazer volta o último passo e diz qual é: arraste do bloco ou do pacote, lançamento de fluxo, nova tarefa, exclusão de blocos, ligação ou espera, edição da tarefa ou do pacote, remoção das folgas, mudança do calendário, atualização pelo fluxo ou restauração de linha de base. Refazer, ao lado, repete o que foi desfeito. Ctrl+Z desfaz e Ctrl+Shift+Z (ou Ctrl+Y) refaz, fora de um campo; até 50 passos de cada lado, enquanto a tela estiver aberta. Bloco já medido não sai, e o que outra pessoa mudou depois é recusado com o motivo. Medições, custos, importar do Planejador e excluir local ou pacote esvaziam as duas listas.',
  },
  {
    target: 'longo-lob-tabela',
    title: 'Tabela',
    body: 'Troca o gráfico por uma lista ordenável com local, serviço, datas, duração, previsto, medido, situação e datas reais.',
  },
  {
    target: 'longo-lob-imprimir',
    title: 'Imprimir',
    body: 'Imprime a Linha de Balanço em A3 deitada, como está na tela: período, serviços e locais dos filtros, linha de base escolhida e caminho crítico. No topo vão os cartões e, à direita, o quadro dos pacotes; acima de 40 locais, a folha seguinte repete o cabeçalho. Ctrl+P também abre. Para PDF, escolha "Salvar como PDF" no destino.',
  },
  {
    target: 'longo-lob-atrasos',
    title: 'Atrasos',
    body: 'Os blocos em que o previsto até hoje passa do medido, com o atraso em dias úteis. Clique num deles para selecioná-lo no gráfico.',
  },
  {
    target: 'longo-lob-calendario',
    title: 'Calendário da obra',
    body: 'Os dias da semana trabalhados e os dias sem trabalho (feriados e recessos) desta obra. Antes de gravar, a prévia mostra quantos blocos mudam de data. No gráfico, os dias sem trabalho aparecem grifados em cinza nos zooms Semana e Mês.',
  },
  {
    target: 'lob-history',
    title: 'Histórico',
    body: 'As últimas 100 alterações da Linha de Balanço: quando, quem, o que mudou e quantos blocos. Conta a partir de 25/11/2026 (antes disso o sistema não guardava o autor). As medições não entram, porque já têm o autor delas, e as mudanças de custo aparecem só como contagem, sem valores.',
  },
  {
    target: 'longo-lob-linha-base',
    title: 'Linhas de base',
    body: 'Guarde uma foto das datas, compare com o atual ou restaure. Antes de cada lançamento de fluxo o sistema grava uma automaticamente. Com uma linha de base escolhida no gráfico, o tracejado mostra onde cada bloco estava, e a dica e o selo no bloco mostram o desvio em dias úteis. A Tabela e a janela "Informações da tarefa" mostram sempre o início e o término na linha de base e o desvio: da escolhida ou, sem escolha, da referência dos indicadores (a do cadeado).',
  },
  {
    target: 'longo-lob-custos',
    title: 'Custos',
    body: 'Abre a visão Custos, onde o custo de cada pacote de serviço é apropriado. O selo mostra quantos pacotes com blocos já têm custo: com todos, o avanço físico, o previsto, as Medições e o IDP passam juntos a pesar pelo custo.',
  },
  {
    target: 'longo-lob-cenarios',
    title: 'Cronograma: oficial ou cenário',
    body: 'Em "Novo cenário", o sistema copia o oficial de agora para testar outra sequência sem mexer nele. No cenário valem datas, durações, ligações, lançamentos, marcos e o calendário; medição, custos, locais e linhas de base ficam no oficial. "Comparar com o oficial" desenha o tracejado onde cada bloco está no oficial, e a barra mostra o término e os marcos que mudaram. "Adotar como oficial" leva tudo ao oficial numa gravação só, depois de uma linha de base automática; bloco medido nunca é excluído. Indicadores, dashboards, PDF e Claudia seguem sempre o oficial.',
  },
  {
    target: 'longo-lob-lancar',
    title: 'Lançar fluxo',
    body: 'Escolha um fluxo de serviços, os locais, o início, o sentido e o ritmo. O início é uma data ou "Depois de um serviço da obra": em cada local, o primeiro serviço do fluxo começa quando aquele serviço termina no mesmo local (ou até 3 locais abaixo ou acima), com a espera informada e, se quiser, uma data "Não antes de". A prévia mostra quantos blocos entram, quais já existiam e são mantidos e, local a local, quem define o início. Ctrl+Z desfaz o lançamento.',
  },
  {
    target: 'longo-lob-nova-tarefa',
    title: 'Nova tarefa',
    body: 'Cria um bloco à mão, sem lançar um fluxo: serviço (existente ou novo), local, início, duração e predecessora. Útil nos pavimentos que não se repetem. Duplo clique numa área vazia do gráfico abre a mesma janela com o local e o dia.',
  },
  {
    target: 'longo-lob-mais',
    title: 'Mais ações',
    body: 'Locais da obra (cadastrar, renomear e reordenar), Importar do Planejador (converte o plano antigo em blocos, com a Linha de Balanço vazia) e Exportar CSV.',
  },

  // ─── Custos (11/11/2026) ──────────────────────────────────────────────────────
  {
    target: 'longo-custos-resumo',
    title: 'Resumo dos custos',
    body: 'Quantos pacotes com blocos já têm custo, o total apropriado e o peso que vale na aba. Com orçamento na obra, o avanço físico, as Medições e o IDP pesam pelo custo, e o pacote sem orçamento próprio pesa só a parte do indireto; obra sem orçamento apropriado pesa pela duração.',
  },
  {
    target: 'longo-custos-pacotes',
    title: 'Custo por pacote de serviço',
    body: 'Uma linha por pacote: o custo (digitado direto na linha ou somado dos itens apropriados a ele), a fatia no peso da obra e o IDP do pacote na última medição fechada. O custo do pacote se reparte entre os blocos dele pela duração, e um valor zero conta como informado. O perfil de consulta vê as porcentagens, não os valores.',
  },
  {
    target: 'longo-custos-itens',
    title: 'Itens do orçamento',
    body: 'Os itens do orçamento da obra, cada um ligado a um pacote. Para um custo direto, basta um item só no pacote.',
  },
  {
    target: 'longo-custos-colar',
    title: 'Colar do orçamento',
    body: 'Cole as linhas copiadas do Excel (código, descrição e valor). Uma célula com o nome de um pacote já apropria o item a ele; linhas sem valor, como o cabeçalho, ficam de fora com o motivo.',
  },
  {
    target: 'longo-custos-nao-apropriados',
    title: 'Não apropriados',
    body: 'Itens ainda sem pacote. Eles não entram no peso: aproprie cada um a um pacote ou deixe de fora o que não é serviço da Linha de Balanço.',
  },

  // ─── Fluxos de serviços ───────────────────────────────────────────────────────
  {
    target: 'longo-fluxos-lista',
    title: 'Fluxos da empresa',
    body: 'Cada fluxo é um molde, com as obras em que já foi lançado. Depois de lançado, mudar o fluxo não mexe na obra.',
  },
  {
    target: 'longo-fluxos-novo',
    title: 'Novo fluxo',
    body: 'Cria um fluxo com dois serviços de exemplo encadeados, para ajustar.',
  },
  {
    target: 'longo-fluxos-rede',
    title: 'Rede do fluxo',
    body: 'Desenhada sozinha a partir da coluna "Depois de": cada cartão é um serviço e as setas são as dependências, com a espera em dias úteis. O serviço inicial tem contorno azul.',
  },
  {
    target: 'longo-fluxos-tabela',
    title: 'Serviços do fluxo',
    body: 'Nome, cor, duração por local em dias úteis, equipe, unidade e as predecessoras com espera (negativa antecipa). A coluna "Atividade padrão" liga cada serviço a uma atividade do macrofluxo padrão: a obra lançada por este fluxo já nasce com essa ligação, que dá data às compras no cronograma de suprimentos (mudar só a atividade não pede para atualizar a Linha de Balanço). Tudo é salvo sozinho um segundo depois.',
  },
  {
    target: 'longo-fluxos-lancar',
    title: 'Lançar na Linha de Balanço',
    body: 'Abre o lançamento já com este fluxo. Fica desabilitado, com o motivo, se o fluxo tem um serviço só, mais de um serviço inicial ou um ciclo. Se o fluxo mudar depois de lançado, a Linha de Balanço da obra pergunta se atualiza.',
  },

  // ─── Medições ─────────────────────────────────────────────────────────────────
  {
    target: 'longo-medicoes-nova',
    title: 'Nova medição',
    body: 'Abre uma rodada com data (passada ou hoje, nunca futura). Só pode haver uma em aberto.',
  },
  {
    target: 'longo-medicoes-rodadas',
    title: 'Rodadas',
    body: 'A medição em aberto e as salvas, com blocos, fotos e autor. Só a última pode ser corrigida ou excluída. Embaixo, o avanço físico da obra.',
  },
  {
    target: 'longo-medicoes-idp',
    title: 'IDP por medição',
    body: 'Real ÷ planejado na data de cada medição salva, da mais nova para a mais antiga, com a cor da faixa. O planejado vem da linha de base de referência (a do cadeado); obra sem linha de base manual fica sem IDP. O peso é o mesmo do avanço físico. Embaixo de cada medição vem o IDP sobre o previsto (real ÷ cronograma atual). A medição aberta não entra.',
  },
  {
    target: 'longo-medicoes-abas',
    title: 'Atuais, futuras e concluídas',
    body: 'Atuais são os blocos que já começaram e não chegaram a 100%; futuras começam nos próximos 12 meses.',
  },
  {
    target: 'longo-medicoes-tabela',
    title: 'Lançar o realizado',
    body: 'Digite o acumulado de cada bloco (nunca abaixo da medição anterior) ou use "= previsto" e "100%". Todo avanço precisa de foto; o ícone da câmera fica âmbar enquanto falta. Atrasado pede o motivo, da mesma lista de causas do curto prazo.',
  },
  {
    target: 'longo-medicoes-salvar',
    title: 'Salvar medição',
    body: 'Fecha a rodada e preenche as datas reais. Fica desabilitado enquanto houver avanço sem foto.',
  },

  // ─── Curva S (23/11/2026) ─────────────────────────────────────────────────────
  {
    target: 'longo-curva-linha-base',
    title: 'Linha de base da curva',
    body: 'Escolha com qual linha de base comparar. A tela abre na referência dos indicadores (a do cadeado), a mesma que o IDP usa; obra sem linha de base mostra só o previsto e o realizado.',
  },
  {
    target: 'longo-curva-resumo',
    title: 'Na última medição',
    body: 'O realizado da última medição salva e, na mesma data, o previsto pelo cronograma atual e pela linha de base, com a diferença em pontos percentuais.',
  },
  {
    target: 'longo-curva-peso',
    title: 'Peso do avanço',
    body: 'Diz se o avanço está ponderado pelo custo dos pacotes ou pela duração (quando a obra não tem orçamento apropriado) e quantos pacotes estão sem orçamento próprio. É o mesmo peso dos cartões "Avanço físico" e "IDP".',
  },
  {
    target: 'longo-curva-grafico',
    title: 'Curva S · avanço acumulado',
    body: 'O avanço físico acumulado no fim de cada mês: linha de base tracejada em cinza, previsto pelo cronograma atual e realizado, com um ponto em cada mês que teve medição. A linha âmbar marca hoje. Passe o mouse (ou use as setas do teclado) para ver os valores do mês e o desvio entre realizado e previsto.',
  },
  {
    target: 'longo-curva-mensal',
    title: 'Progresso mensal',
    body: 'O ganho de cada mês em cada série: o acumulado do mês menos o do mês anterior. Mês sem medição nova fica sem barra de realizado.',
  },
  {
    target: 'longo-curva-tabela',
    title: 'Mês a mês',
    body: 'Os mesmos números dos dois gráficos em tabela: acumulados, desvio e ganhos de cada mês, com o mês atual destacado.',
  },

  // ─── Gantt de legalização ─────────────────────────────────────────────────────
  {
    target: 'longo-legal-criar',
    title: 'Criar Gantt de legalização',
    body: 'Informe a entrega contratual (vira o prazo final do marco "Entrega das chaves") e escolha o modelo ATR, com o caminho crítico da obra e a legalização por órgão montados de trás para frente, ou em branco. A prévia mostra a entrega prevista antes de criar; com "Trazer também os serviços da Linha de Balanço" marcado, a lista abre logo em seguida. Um Gantt por obra.',
  },
  {
    target: 'longo-legal-gantt',
    title: 'Gantt de legalização',
    body: 'O mesmo cronograma do médio prazo (tabela e Gantt do Project, predecessoras, restrições, linha de base, exportação .xml), com a janela de 12 meses até a entrega sombreada. Crítica é a tarefa com folga total ≤ 0; a coluna Folga total já vem à mostra. Cada alteração é salva sozinha; o histórico fica na linha de base.',
  },
  {
    target: 'longo-legal-resumo',
    title: 'Resumo da entrega',
    body: 'Entrega contratual, entrega prevista, tarefas críticas, marcos de legalização cumpridos e o próximo marco. Quando a entrega prevista passa do prazo, o aviso vermelho mostra a cadeia de tarefas que a empurra.',
  },
  {
    target: 'longo-legal-entrega',
    title: 'Alterar entrega',
    body: 'Troca a data contratual e grava na hora: a janela de 12 meses anda junto, e o prazo final do marco da entrega passa para a data nova. As tarefas não mudam de data. Com rascunho aberto, salve ou descarte antes.',
  },
  {
    target: 'longo-legal-trazer-lb',
    title: 'Trazer da Linha de Balanço',
    body: 'Uma linha por serviço da Linha de Balanço, com início do primeiro local, término do último e % medido, no grupo "Caminho crítico da obra" com o indicador LB. Entra no rascunho; trazer de novo atualiza só essas linhas.',
  },
  {
    // O botão é o da tela do médio prazo, que o Gantt de legalização reusa: a marcação é a mesma.
    target: 'medio-criar-pendencia',
    title: 'Criar pendência',
    body: 'Cria um card no Quadro de Restrições (aba 1.4) ligado à linha selecionada do Gantt de legalização. Você informa só o título, o tempo de execução em dias úteis e o responsável: a entrega é o dia útil anterior ao início da linha e acompanha a reprogramação. Não vale para tarefa-resumo, e linha nova ou alterada espera o cronograma salvar. O mesmo botão está no rodapé de "Informações da tarefa". Só aparece para quem tem a aba 1.4 liberada.',
  },

  // ─── Planejador ───────────────────────────────────────────────────────────────
  {
    target: 'longo-planejador-titulo',
    title: 'Planejador de longo prazo',
    body: 'Aqui se monta a sequência de serviços da obra. O ? ao lado do subtítulo resume o método: duração por pavimento, ritmo, predecessoras, salvamento automático e geração dos vagões.',
  },
  {
    target: 'longo-salvamento',
    title: 'Situação do salvamento',
    body: 'O plano é salvo sozinho cerca de um segundo depois de cada alteração; aqui aparece "Salvando…", "Salvo" ou o erro. Se outra pessoa salvou antes, a tela fica "Somente leitura" até você recarregar o plano, para um não sobrescrever o outro.',
  },
  {
    target: 'longo-planejador-acoes',
    title: 'Ações do plano',
    body: 'Os botões que alteram o plano (Novo serviço, Recalcular, Gerar vagões e Importar) só aparecem para quem pode editar. No perfil de consulta, ou com a tela em somente leitura, ficam Linhas de base, Medições, Pavimentos e Exportar, para consultar.',
  },
  {
    target: 'longo-novo-servico',
    title: 'Novo serviço',
    body: 'Abre o cadastro: nome, cor, pavimento inicial e final, início no primeiro pavimento, duração por pavimento (dias corridos) e ritmo, os dias entre o início de um pavimento e o do seguinte (0 = todos juntos). Um pavimento pode ter duração própria.',
  },
  {
    target: 'longo-novo-servico',
    title: 'Predecessoras do serviço',
    body: 'No mesmo cadastro, as predecessoras empurram o início: no cruzamento automático, o serviço só entra em cada pavimento depois que a predecessora sai; ou escolha um pavimento de referência. A espera pode ser negativa (antecipação). O início nunca fica antes do mínimo.',
  },
  {
    target: 'longo-recalcular',
    title: 'Recalcular',
    body: 'Ao editar, as predecessoras só empurram as datas para frente. Recalcular puxa cada serviço com predecessora para a data mínima, tirando as folgas dadas à mão; serviço sem predecessora não muda. Fica desabilitado enquanto nenhum serviço tem predecessora.',
  },
  {
    target: 'longo-gerar-vagoes',
    title: 'Gerar vagões',
    body: 'Leva o plano salvo para os vagões: cada serviço vira uma atividade por pavimento, fatiada nos vagões que atravessa. Escolha a sequência (ou crie uma, com takt e calendário) e confira a prévia antes de gerar. Vagões já liberados nunca mudam.',
  },
  {
    target: 'longo-plano-linhas-base',
    title: 'Linhas de base do plano',
    body: 'Fotos do plano com nome; o número mostra quantas existem. "Comparar" desenha as datas da foto em cinza na Linha de Balanço e mostra o desvio do prazo; "Restaurar" troca os serviços atuais pela foto. Salve uma antes de uma grande mudança.',
  },
  {
    target: 'longo-medicoes',
    title: 'Medições físicas',
    body: 'Registra uma rodada: a data e o valor acumulado de cada serviço que tem unidade de medição, definida no cadastro do serviço e travada depois da primeira medição. O histórico mostra a curva do avanço físico e permite excluir uma rodada.',
  },
  {
    target: 'longo-pavimentos',
    title: 'Pavimentos da obra',
    body: 'Define quantos pavimentos a obra tem (o 1 é o mais baixo) e o nome de cada um: digite, use os locais importados do Prevision ou preencha uma sequência como "Térreo, 1º pavimento…". Diminuir o número corta a faixa dos serviços que passavam do topo.',
  },
  {
    target: 'longo-exportar',
    title: 'Exportar o plano',
    body: 'Baixa um arquivo .plp.json com o plano inteiro (serviços, pavimentos, linhas de base e medições), para guardar uma cópia ou levar a outra obra pelo Importar.',
  },
  {
    target: 'longo-importar',
    title: 'Importar um arquivo',
    body: 'Carrega um arquivo exportado aqui ou o .plp.json da ferramenta antiga do App-ATR. Se o plano já tem serviços, pede confirmação antes de substituir tudo: salve uma linha de base antes se quiser guardar o atual.',
  },
  {
    target: 'longo-situacao-vagoes',
    title: 'Vagões em dia?',
    body: 'Diz se os vagões refletem o plano: em dia (com a data da última geração), desatualizados porque o plano mudou depois, ou ainda não gerados. O link ao lado abre o "Gerar vagões".',
  },
  {
    target: 'longo-plano-vazio',
    title: 'Começar por um exemplo',
    body: 'Com o plano vazio, cadastre o primeiro serviço, importe um arquivo ou use "comece por um exemplo de edifício": entra uma sequência típica de serviços já encadeados por predecessoras, a partir da próxima segunda-feira, para ajustar.',
  },
  {
    target: 'longo-indicadores',
    title: 'Indicadores do plano',
    body: 'Serviços visíveis no gráfico, pavimentos da obra com a faixa ocupada, prazo planejado do primeiro início ao último término e avanço físico pelas medições. Comparando com uma linha de base, o prazo mostra também o desvio do término.',
  },
  {
    target: 'longo-comparacao',
    title: 'Comparando com a base',
    body: 'Aparece enquanto uma linha de base do plano está em comparação: as datas dela ficam em retângulos cinza na Linha de Balanço. "Parar de comparar" volta a mostrar só o plano atual.',
  },
  {
    target: 'longo-planejador-canvas',
    title: 'Fluxograma e Linha de Balanço',
    body: 'No fluxograma, cada cartão é um serviço e as setas são as predecessoras, com a espera e o pavimento de referência escritos nelas. Na Linha de Balanço, arraste um serviço (ou use as setas do teclado; com Shift, 7 dias) para reprogramá-lo, nunca antes do que as predecessoras permitem.',
  },
  {
    target: 'longo-canvas-modo',
    title: 'Trocar a visualização',
    body: 'Alterna entre o fluxograma e a Linha de Balanço da obra inteira, e os pavimentos de cada serviço voam de um desenho para o outro. "Expandir em Linha de Balanço" e "Recolher em fluxograma" fazem o mesmo.',
  },
  {
    target: 'longo-canvas-legenda',
    title: 'Legenda dos serviços',
    body: 'Cada nome tem a cor do serviço no desenho. Passe o mouse para destacar o serviço e as setas dele; clique para abrir o cadastro. Com uma linha de base em comparação, o nome dela aparece aqui também.',
  },
  {
    target: 'longo-canvas-zoom',
    title: 'Zoom do tempo',
    body: 'Só na Linha de Balanço: estica ou encolhe o eixo do tempo, de 0,25× a 6×, sem mudar a altura dos pavimentos. Use os valores prontos ou o − e o +, de 0,25 em 0,25.',
  },
  {
    target: 'longo-servico-cartao',
    title: 'Cartão do serviço',
    body: 'Mostra início → término, a faixa de pavimentos, a duração por pavimento, o ritmo, as equipes e o % medido. A seta do canto expande os pavimentos com as datas de cada um; clicar no cartão abre o cadastro para editar, duplicar ou excluir.',
  },
  {
    target: 'longo-resumo',
    title: 'Resumo dos serviços',
    body: 'A mesma lista em tabela, por data de início: predecessoras, pavimentos, datas, duração por pavimento (* quando algum pavimento tem duração própria), ritmo, total e equipes. Clique na linha para editar; a seta da esquerda abre as datas de cada pavimento.',
  },
  {
    target: 'longo-resumo-visibilidade',
    title: 'Ocultar do gráfico',
    body: 'O olho tira o serviço do fluxograma, da Linha de Balanço e da contagem de serviços, sem excluí-lo do plano; na tabela ele segue, marcado "(oculto)". Clique de novo para mostrar.',
  },
  {
    target: 'longo-alocacao',
    title: 'Alocação de equipes',
    body: 'Pico diário de pessoas por equipe em cada semana, somando os serviços que usam a mesma equipe no mesmo dia. As cores comparam cada semana com o pico da própria equipe. As equipes vêm do cadastro de cada serviço.',
  },

  // ─── Vagões ───────────────────────────────────────────────────────────────────
  {
    target: 'longo-lob',
    title: 'Linha de Balanço dos vagões',
    body: 'Cada linha é um local, na ordem de altura da obra, e cada barra é uma atividade de vagão, colorida e rotulada pelo serviço. Aqui é só leitura: as datas mudam pelo Planejador. O ? ao lado do título explica a leitura completa.',
  },
  {
    target: 'longo-lob-linha-base',
    title: 'Comparar com linha de base',
    body: 'Escolha uma linha de base dos vagões para ver o fim dela como linha pontilhada cinza e, ao abrir uma barra, as datas de base e o desvio no término. Só aparece quando já existe linha de base salva.',
  },
  {
    target: 'longo-lob-inverter',
    title: 'Inverter locais',
    body: 'Por padrão as linhas começam, no alto, pelo local mais baixo da obra. Marcado, a ordem se inverte e a cobertura vai para o alto, como num corte do prédio.',
  },
  {
    target: 'longo-lob-escala',
    title: 'Escala do tempo',
    body: 'Mês deixa a obra inteira mais compacta; Semana alarga cada dia e numera o início de cada semana no cabeçalho.',
  },
  {
    target: 'longo-lob-tabela',
    title: 'Gráfico ou tabela',
    body: 'Troca o gráfico por uma tabela com serviço, local, início e término previstos e % executado de cada atividade. "Ver gráfico" volta ao desenho.',
  },
  {
    target: 'longo-lob-grafico',
    title: 'Barras das atividades',
    body: 'Clique numa barra para ver início, término, duração e % executado; com linha de base escolhida, também as datas de base e o desvio. A linha tracejada âmbar é hoje.',
  },
  {
    target: 'longo-curva-s',
    title: 'Curva de avanço',
    body: 'O acumulado da obra no tempo, planejado (tracejado) contra executado (contínuo): responde se a obra está adiantada ou atrasada, e a Linha de Balanço responde onde. O executado sai dos lançamentos datados e por isso para em hoje.',
  },
  {
    target: 'longo-curva-referencia',
    title: 'De onde vem o planejado',
    body: 'Por padrão, o planejado vem da linha de base mais recente: comparar o executado com um plano já reprogramado esconderia o atraso. "Planejamento atual" usa as datas de hoje. Sem linha de base salva, só existe o atual.',
  },
  {
    target: 'longo-curva-periodo',
    title: 'Período da curva',
    body: '"De" e "até" recortam o intervalo desenhado; por padrão ele vai do primeiro início ao último término, incluindo hoje. "Período padrão" desfaz o recorte.',
  },
  {
    target: 'longo-curva-indicadores',
    title: 'Leitura de hoje',
    body: 'Planejado e executado até hoje, o desvio em pontos percentuais e, quando dá para calcular, o atraso ou avanço em dias: a distância até a data em que o planejado marcava o avanço de hoje. A frase abaixo resume se a obra está em dia.',
  },
  {
    target: 'longo-curva-tabela',
    title: 'Pontos em tabela',
    body: 'Abre a lista de datas com o planejado e o executado de cada ponto da curva, para conferir os números.',
  },
  {
    target: 'longo-baselines-definir',
    title: 'Definir linha de base',
    body: 'Salva, com um nome, as datas atuais de todos os vagões e atividades. Cada acionamento cria um registro novo e preserva os anteriores; são estas as linhas de base usadas na Linha de Balanço e na curva acima.',
  },
  {
    target: 'longo-baselines',
    title: 'Linhas de base salvas',
    body: 'Cada linha mostra quando e por quem a base foi salva, quantos vagões e atividades ela guardou e o período coberto. Reprogramar o planejamento atual nunca altera uma linha de base salva.',
  },
];
