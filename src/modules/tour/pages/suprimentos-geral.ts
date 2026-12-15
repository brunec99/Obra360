import type { TourStep } from '../tours';

/** Tour da aba "Suprimentos" do Dashboard geral (cronograma de suprimentos, 15/12/2026, modelo aprovado "Cronograma de
 * suprimentos"), em /dashboard/suprimentos (o endereço antigo da aba Compras, /dashboard/compras, leva para ela).
 * Substitui o tour da central de compras de 09/12/2026. Aparece para quem tem o módulo Suprimentos. Os alvos foram
 * marcados na tela: os cartões (`suprimentos-kpis`), os filtros (`suprimentos-filtros`), o alternador Cronograma |
 * Lista (`suprimentos-visao`), o cronograma por insumo (`suprimentos-gantt`), a lista (`suprimentos-lista`), a seção
 * "Sem data" (`suprimentos-sem-data`) e a janela da contratação (`suprimentos-contratacao`). O que não está na tela
 * (a lista na visão Cronograma, a janela fechada) é pulado sozinho. */
export const steps: TourStep[] = [
  {
    title: 'Quando começar cada contratação',
    body: 'Cada linha é uma contratação: uma obra e um insumo (aço, concreto, grua…), uma por etapa da obra quando o insumo aparece em mais de uma. A necessidade em obra é o início do primeiro bloco dos serviços da Linha de Balanço ligados às atividades do macrofluxo padrão que levam o insumo. "Começar até" é a necessidade menos a antecedência (fluxo interno mais fornecedor), contada para trás em dias úteis do calendário da obra. A Linha de Balanço é lida na hora: mudou o cronograma, mudam as datas.',
  },
  {
    target: 'suprimentos-kpis',
    title: 'Os quatro cartões',
    body: 'Atrasadas (o "começar até" já passou sem etapa registrada, ou a etapa passou do prazo), Começar em até 30 dias, Próximos 90 dias e Sem data (falta na Linha de Balanço a atividade que leva o insumo). Contam com os filtros ligados; clicar num cartão filtra por ele, clicar de novo limpa.',
  },
  {
    target: 'suprimentos-filtros',
    title: 'Obras, tipo e janela',
    body: 'Escolha as obras (cada uma com a sua cor), o tipo (abre com material e equipamento; marque Mão de obra para ver as empreitadas), a janela do cronograma e "Mostrar serviços já iniciados", que ficam fora por padrão. Os filtros ficam no endereço: o link copiado abre a aba igual. A obra sem nenhum serviço ligado ao macrofluxo padrão fica fora, com o aviso e o link para Configurações › Macrofluxo padrão.',
  },
  {
    target: 'suprimentos-visao',
    title: 'Cronograma ou lista',
    body: 'Cronograma desenha cada contratação no tempo; Lista mostra uma linha por contratação, da mais urgente para a menos, com a situação, o começar até, a necessidade, a antecedência, a etapa registrada, o responsável e a próxima ação.',
  },
  {
    target: 'suprimentos-gantt',
    title: 'Cronograma por insumo',
    body: 'Um grupo por insumo, com a antecedência e o selo "cotar junto" (o mesmo insumo em outra obra com começar até a até 60 dias). Em cada faixa, as cinco etapas internas (EAP, 1ª alçada, Cotação, 2ª alçada, Contrato), o fornecedor da assinatura à necessidade (riscado quando o prazo é a confirmar), a marca da necessidade e o consumo até o último bloco. A linha âmbar é hoje. Clique numa faixa para abrir a contratação.',
  },
  {
    target: 'suprimentos-lista',
    title: 'A lista',
    body: 'As mesmas contratações, em tabela. Clique numa linha para abrir a contratação.',
  },
  {
    target: 'suprimentos-sem-data',
    title: 'Sem data',
    body: 'Contratações cujo insumo é de uma atividade que falta na Linha de Balanço da obra (ou está lá sem bloco). A data aparece sozinha quando a atividade entrar; o aviso amarelo da Linha de Balanço da obra diz o que falta. Equipamento é linha própria, no local "Equipamentos".',
  },
  {
    target: 'suprimentos-contratacao',
    title: 'A contratação',
    body: 'Em cima, o que a conta diz: a necessidade em obra, de onde ela vem, a antecedência com a fonte e as datas-limite de cada etapa. Embaixo, o registro: a etapa atual, o responsável (sugerido pela etapa) e a próxima ação, com a data. Cada troca fica no histórico da contratação.',
  },
];
