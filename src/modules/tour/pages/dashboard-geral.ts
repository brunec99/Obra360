import type { TourStep } from '../tours';

/** Tour do Dashboard geral (04/11/2026, modelo aprovado "Dashboard geral e escalas de tempo"), a página fora das
 * obras com as obras liberadas para a pessoa lado a lado. Os alvos ficam em
 * `dashboard/portfolio/portfolio-overview.tsx`; os quadros que se repetem por módulo marcam só o primeiro
 * (`geral-modulos`), e o quadro da segurança do trabalho (06/11/2026) tem o próprio alvo (`geral-seguranca`).
 * Desde 12/11/2026 (modelo "Dashboards completos e resumo semanal"): Linha de Balanço e Quadro de Restrições
 * entram em `geral-modulos`; histograma e produtividade têm o alvo `geral-controles` e o checklist de
 * equipamentos, `geral-checklist`.
 * Desde 01/12/2026 (pedidos "todo dado no Dashboard geral" e "prazo, custo, qualidade e SST"): o quadro dos pilares
 * (`geral-pilares`), o custo (`geral-custo`), o Diário de Obra (`geral-diario`) e a terminalidade num grupo próprio,
 * Qualidade (`geral-qualidade`); os quadros ficam sob os cabeçalhos Prazo, Custo, Controles de obra, Qualidade e SST.
 * Desde 15/11/2026 há abas no topo: Obras (esta página), Estoque (30/11, módulo Estoque), Suprimentos (15/12/2026, no
 * lugar da aba Compras de 09/12; módulo Suprimentos, tour próprio em `pages/suprimentos-geral.ts`) e Acessos (só admin, tour próprio, `pages/acessos.ts`); o alvo
 * `acessos-abas` é o mesmo nos tours e, para quem só tem a aba Obras, não existe e o passo é pulado.
 * A página só lê: nenhum passo descreve edição. Passo cujo alvo não está na tela (quadro escondido, módulo sem
 * acesso, celular) é pulado sozinho. A assistente de IA não abre aqui, então o passo comum dela é pulado. */
export const steps: TourStep[] = [
  {
    title: 'Dashboard geral',
    body: 'As obras liberadas para você, lado a lado, no período escolhido: os mesmos quadros da aba 0 de cada obra, agora comparando as obras. Só entram os módulos que você pode abrir. Aqui nada se edita: clicar numa obra abre a aba 0 dela no mesmo período.',
  },
  {
    target: 'geral-cabecalho',
    title: 'Cabeçalho',
    body: 'O título e uma linha do que a página responde. Ela fica fora das obras, no menu em Empreendimentos, logo abaixo de Obras, e também abre pelo botão “Comparar obras” da lista de obras. Aparece para quem tem duas obras ou mais, e sempre para admin e desenvolvedor.',
  },
  {
    target: 'acessos-abas',
    title: 'As abas do Dashboard geral',
    body: '“Obras” é esta comparação das obras. “Estoque” (módulo Estoque) põe o almoxarifado das obras lado a lado. “Suprimentos” (módulo Suprimentos) é o cronograma de suprimentos: quando começar cada contratação de material e equipamento de todas as obras, contada da Linha de Balanço, com a etapa, o responsável e a próxima ação de cada uma. “Acessos” (só administradores) mostra quem entrou no Obra 360, em quais módulos e por quanto tempo. Quem só tem a aba Obras não vê as abas.',
  },
  {
    target: 'geral-ajuda',
    title: 'Como funciona',
    body: 'Abre a explicação da página: como o período é montado com semanas inteiras, por que o PPC do período é uma soma e não uma média, o que é contado dentro do período e o que é o retrato do sábado final, e por que uma obra pode mostrar “—”.',
  },
  {
    target: 'geral-filtros',
    title: 'Filtros',
    body: 'Quatro filtros, que valem para a tela e para o PDF: “Escala” e “Período” escolhem o intervalo analisado, “Obras” escolhe quem entra na comparação e “Quadros” escolhe os módulos. Tudo vai para o endereço da página, então o link copiado e o PDF reproduzem a mesma visão.',
  },
  {
    target: 'geral-escala',
    title: 'Escala',
    body: 'Semanal, Mensal, Trimestral, Anual ou Personalizado, o mesmo seletor da aba 0 de cada obra. A página abre em Mensal, no mês mais recente com alguma semana apurada. Trocar a escala mantém o lugar: de outubro em Mensal, o Trimestral abre no 4º trimestre.',
  },
  {
    target: 'geral-periodo',
    title: 'Período',
    body: 'A lista dos períodos, com as setas ‹ › para andar um de cada vez; o período em andamento aparece como “parcial”. O período é sempre feito de semanas inteiras: a semana conta no mês da sua segunda-feira e tudo vale até o sábado da última semana. No Personalizado, escolha “de” e “até” e, se quiser, “Agrupar por” semana, mês ou trimestre.',
  },
  {
    target: 'geral-obras',
    title: 'Obras',
    body: 'Seletor múltiplo com as obras liberadas para você (as mesmas da lista de obras). Abre com todas marcadas; desmarque as que não interessam à comparação. Pavimento fica só na aba 0 de cada obra.',
  },
  {
    target: 'geral-empreiteiro',
    title: 'Empreiteiro',
    body: 'As empresas de todas as obras escolhidas, com o nome comparado sem acento nem maiúscula. Com um recorte, saem as obras onde nenhuma delas aparece, e os quadros passam a contar só as linhas, tarefas e pendências dessas empresas. Longo prazo, PPC geral, segurança, Linha de Balanço, custo, Quadro de Restrições, histograma, produtividade, Diário de Obra e checklist continuam considerando a obra inteira.',
  },
  {
    target: 'geral-quadros',
    title: 'Quadros',
    body: 'Escolhe quais módulos entram na tela e no PDF: as colunas da tabela, os cartões e os quadros de cada módulo seguem a escolha. São treze, na ordem do menu (1.1 a 4.2), e só aparecem os módulos que você pode abrir: todos dependem da liberação do admin (a Linha de Balanço, a legalização e o custo seguem o longo prazo).',
  },
  {
    target: 'geral-escopo',
    title: 'O que entra na conta',
    body: 'Quantas obras estão no período, quais semanas ele cobre, o sábado até o qual tudo conta e se o período ainda é parcial. No Personalizado diz também como a série está agrupada. Obra que só começou depois do período sai da tabela e é citada aqui.',
  },
  {
    target: 'geral-resumo',
    title: 'Resumo em uma frase',
    body: 'O PPC das obras no período e a comparação com o período anterior, a melhor e a pior obra, as obras atrás no físico, as pendências em aberto, os apontamentos de segurança em aberto e o efetivo médio somado das obras, escritos com os números já arredondados dos cartões: a frase nunca contradiz um cartão.',
  },
  {
    target: 'geral-cartoes',
    title: 'Cartões',
    body: 'Até nove números consolidados, em duas linhas: PPC das obras, obras abaixo de 70%, obras atrás no físico, takt vencido, restrições vencidas, pendências em aberto, apontamentos de segurança em aberto, efetivo médio (a soma das obras, com quantas lançaram todos os dias úteis) e cards vencidos do Quadro de Restrições. Cada cartão diz de que aba vem, quantas obras entram na conta e se é o que aconteceu no período ou o retrato do sábado final.',
  },
  {
    target: 'geral-pilares',
    title: 'Prazo · Custo · Qualidade · SST',
    body: 'Uma linha por obra e a linha “Todas”, com os quatro pilares lado a lado e o tom de cada um (em dia, atenção ou crítico, sempre escrito): prazo (PPC do período, IDP, cards vencidos e atraso da entrega da legalização), custo (valor agregado − valor planejado, ou o físico real − planejado, e quanto do orçamento está apropriado aos pacotes), qualidade (pendências da terminalidade) e SST (apontamentos em aberto, há mais de 7 dias, risco de morte e checklists vencidos hoje). “—” é obra sem dado do pilar; valores em reais só para quem pode vê-los.',
  },
  {
    target: 'geral-comparativo',
    title: 'Comparativo das obras',
    body: 'Uma linha por obra e uma coluna por indicador, com cor e texto em cada célula; a última linha é o consolidado, que soma as obras. Clique no título de uma coluna para ordenar e numa obra para abrir a aba 0 dela no mesmo período. “—” é obra sem dado daquele módulo; o motivo aparece ao passar o mouse. As colunas novas mostram o efetivo médio, os dias lançados no histograma e na produtividade e os dias com Diário de Obra (90% ou mais em verde, 70% a 89% em âmbar, abaixo em vermelho), a produção medida, os cards vencidos, o IDP, o custo (VA − VP e o orçamento apropriado) e os checklists vencidos. O estado é o pior entre os indicadores da obra.',
  },
  {
    target: 'geral-curto',
    title: 'Curto prazo: PPC do período por obra',
    body: 'Uma barra por obra com o PPC do período (cumpridos ÷ assumidos das semanas apuradas), a linha de alerta dos 70% e a do consolidado. Verde a partir de 80%, âmbar abaixo de 70%, vermelho abaixo de 60%. Obra com menos de 4 semanas apuradas fica no fim, “em início”, sem posição.',
  },
  {
    target: 'geral-mapa',
    title: 'Evolução do PPC',
    body: 'Mapa de calor: uma linha por obra e uma coluna por período da série (12 semanas, 12 meses, 8 trimestres ou todos os anos), com a linha “Todas” somando as obras; quanto mais escuro, maior o PPC. Coluna hachurada é período em aberto. Em seguida vêm as causas do período somando as obras, com a obra que mais contribui com cada uma.',
  },
  {
    target: 'geral-empreiteiros',
    title: 'Empreiteiros em mais de uma obra',
    body: 'As empresas que aparecem na planilha da semana de duas obras ou mais no período, com o PPC de cada uma em cada obra e no total. O nome é comparado pela coluna Empresa, sem acento nem maiúscula.',
  },
  {
    target: 'geral-modulos',
    title: 'Prazo: longo prazo, balanço, vagões, médio prazo e restrições',
    body: 'Sob o cabeçalho Prazo, um quadro por módulo comparando as obras: medido × planejado e o avanço no período; o IDP da Linha de Balanço e o Gantt de legalização (marcos, atrasadas e próximo marco, sem valores em reais); vagões por status, takt e restrições vencidas; tarefas do plano do mês e atrasadas; os cards do Quadro de Restrições (em aberto, vencidos, começo atrasado) e os responsáveis com mais vencidos. Cada quadro aparece quando o dado dele chega e lista embaixo as obras sem dado dele.',
  },
  {
    target: 'geral-custo',
    title: 'Custo',
    body: 'A visão Custos da Linha de Balanço (aba 1.1) comparando as obras: o físico real × planejado na última medição fechada, no peso vigente; para quem pode ver valores, o orçamento carregado, a parte apropriada aos pacotes e, quando houver orçamento apropriado, valor agregado × valor planejado e o desvio; para os demais, pacotes com custo e itens sem pacote. A linha “Todas” soma os reais, e embaixo saem as obras sem custo apropriado.',
  },
  {
    target: 'geral-controles',
    title: 'Controles de obra: histograma e produtividade',
    body: 'No histograma (aba 3.2), o efetivo médio por dia útil lançado de cada obra, próprio × empreiteiros, homens-dia, pico, observações e os dias úteis com lançamento sobre os esperados; o efetivo ao longo do período empilhado por obra; e todas as empresas e funções somando as obras. Na produtividade (aba 3.3), lançamentos medidos × a medir, homens-dia de profissionais × ajudantes, “Serviços medidos em mais de uma obra”, todos os serviços medidos (com o melhor e o pior lançamento), os empreiteiros e os serviços a medir. Tabela longa mostra as dez primeiras linhas e “Ver todas”. Dia útil é de segunda a sexta, fora feriado nacional, e o dia de hoje ainda não conta como falta.',
  },
  {
    target: 'geral-diario',
    title: 'Diário de Obra',
    body: 'O Diário de Obra (aba 3.4) comparando as obras: diários enviados ao Sienge × rascunhos (os recusados pelo Sienge em vermelho), os dias úteis com diário sobre os esperados, o último diário e o último enviado; o clima de cada obra e a chuva acumulada; a tabela por obra com turnos, atividades (quantas vieram do curto prazo), ocorrências, equipamentos por situação, fotos pendentes no Sienge e chuva; e as ocorrências e os equipamentos por tipo, somando as obras.',
  },
  {
    target: 'geral-qualidade',
    title: 'Qualidade: terminalidade',
    body: 'Sob o cabeçalho Qualidade, a terminalidade (aba 3.1): pendências abertas × resolvidas no período, o em aberto no sábado final e os responsáveis terceiros com mais pendências.',
  },
  {
    target: 'geral-seguranca',
    title: 'Segurança do trabalho',
    body: 'A vistoria dos TSTs (aba 4.1) comparando as obras. Em cima, sete cartões somando as obras, os dois últimos do risco de morte: em aberto (com há quantos dias o mais antigo espera) e a média de dias para resolver os finalizados no período. Depois, colunas de feitos × finalizados por obra e duas pizzas dos feitos no período: por consequência (graves = Morte + Severa) e por tipo. Embaixo, a tabela por obra, com o risco de morte de cada uma. Feitos contam pela data do apontamento e finalizados pela data de correção; em aberto, abertos há mais de 7 dias e risco de morte em aberto são o retrato do sábado final. A vistoria não registra empresa, então o filtro de empreiteiro não recorta este quadro.',
  },
  {
    target: 'geral-checklist',
    title: 'Checklist de equipamentos',
    body: 'O checklist da aba 4.2 comparando as obras: equipamentos ativos, checklists em dia × vencidos e os itens não conformes das inspeções do período. Em dia e vencidos são sempre os de hoje (diário de hoje, semanal desta semana, mensal deste mês), como na aba; o período escolhido só muda as inspeções e as não conformidades. Clique no vermelho de uma obra (a barra ou “N vencidos”) para abrir a aba 4.2 dela em Checklists de hoje, e no nome de um checklist vencido para abrir o preenchimento dele.',
  },
  {
    target: 'geral-pdf',
    title: 'Gerar PDF',
    body: 'Abre a impressão numa aba nova, com escala, período, obras e quadros de agora, e chama o “Salvar como PDF” do navegador. A4 paisagem: resumo e comparativo; prazo, custo, qualidade e SST (com o quadro do custo); curto prazo; longo prazo e vagões; Quadro de Restrições e Linha de Balanço; médio prazo e terminalidade; controles de obra e SST (histograma, produtividade, Diário de Obra e checklist, com a segunda tabela do comparativo e todas as listas, em quantas folhas precisar); segurança do trabalho. Só saem as folhas dos quadros presentes, e nada é cortado. O PDF sai pelo computador.',
  },
  {
    target: 'geral-rodape',
    title: 'Nota final',
    body: 'Lembra que clicar numa obra abre a aba 0 dela no mesmo período e na mesma escala, onde entram os filtros de empreiteiro e pavimento, e que nesta página nada se edita.',
  },
];
