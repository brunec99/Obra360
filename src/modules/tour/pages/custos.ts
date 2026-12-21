import type { TourStep } from '../tours';

/** Tour da aba 2.1, Controle de custos (19/12/2026, modelo "Controle de custos (2.1) · Tauá"). Os alvos ficam na tela
 * (`src/modules/custos/`): o botão "Atualizar do Sienge" (`custos-atualizar`), a linha de quando foi lido
 * (`custos-leitura`), os avisos (`custos-avisos`), os cartões (`custos-resumo`), a tabela dos pacotes
 * (`custos-pacotes`), os indiretos (`custos-indiretos`), a foto semana a semana (`custos-semanal`) e o "Gerar PDF"
 * (`custos-pdf`); desde a V1.40.1, o botão das visões (`custos-visao`) e, na visão por orçamento, a árvore
 * (`custos-orcamento`) e a busca com os filtros (`custos-orcamento-filtros`). Obra sem Sienge ligado ou sem leitura ainda mostra só o aviso (`custos-sem-ligacao`,
 * `custos-sem-leitura`); os passos com alvo fora da tela são pulados sozinhos. Textos curtos: o cartão do tour é
 * posicionado contando com um alvo baixo (QA do estoque, 30/11/2026). */
export const steps: TourStep[] = [
  {
    title: 'Aba 2.1 · Controle de custos',
    body: 'O custo da obra por pacote de serviço da Linha de Balanço: o orçado, o realizado e o comprometido, lidos do Sienge, e a tendência pelo quanto já foi medido. Não confunda com a visão Custos da aba 1.1, que liga o orçamento aos pacotes.',
  },
  {
    target: 'work-nav',
    title: 'Onde fica no menu',
    body: 'No grupo "2 · Custo", logo abaixo de "1 · Prazo". A aba é liberada por pessoa: quem não a vê pede o módulo "Controle de custos" a um administrador.',
  },
  {
    target: 'custos-sem-ligacao',
    title: 'Obra sem Sienge',
    body: 'A obra ainda não está ligada a um empreendimento do Sienge. A ligação é feita em Configurações da obra.',
  },
  {
    target: 'custos-sem-leitura',
    title: 'Primeira leitura',
    body: 'Ainda não há leitura do Sienge nesta obra. "Atualizar do Sienge" lê o orçamento e as parcelas do contas a pagar e grava a primeira foto.',
  },
  {
    target: 'custos-atualizar',
    title: 'Atualizar do Sienge',
    body: 'Lê o Sienge de novo e grava a foto do dia, no máximo uma vez por hora. Toda segunda às 7h o sistema faz a leitura sozinho e manda o resumo por e-mail.',
  },
  {
    target: 'custos-leitura',
    title: 'De quando é a leitura',
    body: 'A hora da última leitura do Sienge, quando a próxima fica liberada e a data de corte: a última medição fechada da Linha de Balanço.',
  },
  {
    target: 'custos-avisos',
    title: 'Avisos',
    body: 'Medição com mais de 7 dias, orçamento sem pacote (ligação desatualizada) e gasto baixo dos indiretos aparecem aqui.',
  },
  {
    target: 'custos-resumo',
    title: 'Resumo',
    body: 'Orçado, realizado até o corte e até hoje, comprometido, IDC dos pacotes diretos, tendência com o desvio e quantos pacotes têm aviso.',
  },
  {
    target: 'custos-visao',
    title: 'Por pacote ou por linha do orçamento',
    body: 'O botão troca a tabela: os pacotes da Linha de Balanço ou a árvore da EAP do orçamento do Sienge. A tela abre na última visão usada.',
  },
  {
    target: 'custos-pacotes',
    title: 'Pacotes de serviço',
    body: 'Uma linha por pacote, na ordem da Linha de Balanço. Clique na linha para ver os itens do orçamento e os documentos do Sienge que somam o realizado e o comprometido.',
  },
  {
    target: 'custos-orcamento',
    title: 'Linhas do orçamento',
    body: 'A EAP do Sienge com orçado, realizado, comprometido, saldo do comprometido, saldo, % físico, % financeiro, a diferença entre eles e a tendência de cada linha.',
  },
  {
    target: 'custos-orcamento-filtros',
    title: 'Busca e filtros',
    body: 'Busque por código ou descrição, abra a árvore até um nível ou fique só com o que tem lançamento ou passou do orçado.',
  },
  {
    target: 'custos-indiretos',
    title: 'Indiretos',
    body: 'Itens repartidos entre 10 ou mais pacotes. A tendência é pelo tempo: o gasto médio por mês vezes os meses até o fim do cronograma.',
  },
  {
    target: 'custos-semanal',
    title: 'Semana a semana',
    body: 'Cada leitura grava uma foto. Com duas ou mais, o gráfico mostra o orçado e a tendência ao longo das semanas.',
  },
  {
    target: 'custos-pdf',
    title: 'Gerar PDF',
    body: 'O relatório da visão aberta em A4 deitado: resumo, pacotes, indiretos e blocos de fora, ou as linhas do orçamento com os itens acima do orçado.',
  },
];
