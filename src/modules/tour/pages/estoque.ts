import type { TourStep } from '../tours';

/** Tour da aba 2.5, Estoque (30/11/2026, modelo aprovado "Estoque"; reescrito no mesmo dia, quando a posição
 * passou a vir sempre do Sienge). Os alvos ficam na tela do estoque (`src/modules/estoque/`): o alternador das
 * visões (`stock-views`), a linha "Lido do Sienge às…" ou, quando a leitura falha, o aviso com o motivo
 * (`stock-source`, nos dois casos), os cartões (`stock-cards`), os filtros da tabela da posição
 * (`stock-filters`) e o botão do cadastro (`stock-items`). O passo da tabela aponta para os filtros, e não para
 * a tabela inteira, porque o cartão do tour é posicionado contando com um alvo baixo e um texto curto: com a
 * tabela inteira (mais alta que a tela) e um texto longo, o botão "Próximo" ficava fora da tela (QA de
 * 30/11/2026). Pelo mesmo motivo o texto dos cartões é curto: no celular eles empilham e o alvo fica alto.
 * Passo com alvo fora da tela (outra visão aberta, leitura do Sienge recusada, aviso de módulo indisponível) é
 * pulado sozinho. O passo "Bipar saída" aponta para o botão do cabeçalho (`stock-scan`), que só existe para
 * quem pode movimentar e com o Sienge lido: para os demais, é pulado. */
export const steps: TourStep[] = [
  {
    title: 'Aba 2.5 · Estoque',
    body: 'O almoxarifado da obra, com a posição lida do Sienge: saldo e custo médio de cada insumo são os do centro de custo da obra, e o Obra 360 não guarda saldo próprio. A entrada chega pela nota fiscal no Sienge; a saída pode ser bipada aqui e é lançada lá. Aqui ficam também o mínimo por obra, os códigos de barras e as análises.',
  },
  {
    target: 'stock-views',
    title: 'Visões',
    body: 'O alternador troca entre "Posição" (o saldo de cada insumo), "Movimentações" (entradas e saídas do Sienge nos últimos 90 dias, com filtros e planilha) e "Análises" (valor, cobertura e curva ABC). "Insumos e etiquetas" (cadastro, códigos e etiquetas com QR) fica no botão do cabeçalho.',
  },
  {
    target: 'stock-source',
    title: 'De quando é a leitura',
    body: 'Mostra a hora em que o Sienge foi lido e a partir de quando pode ser lido de novo: a leitura vale 15 minutos, e "Atualizar" antes disso devolve a mesma. Se o Sienge não puder ser lido, o motivo aparece aqui no lugar do saldo, com "Tentar de novo".',
  },
  {
    target: 'stock-cards',
    title: 'Cartões',
    body: 'O resumo de hoje: insumos com saldo, abaixo do mínimo, zerados e movimentações do dia.',
  },
  {
    target: 'stock-filters',
    title: 'Posição por insumo',
    body: 'Uma linha por insumo, com saldo, mínimo, situação e última movimentação. Filtre pela busca, pela categoria ou pela situação. Na linha, "Mínimo" define o estoque mínimo da obra: abaixo dele, o insumo aparece como "Abaixo do mínimo".',
  },
  {
    target: 'stock-items',
    title: 'Insumos e etiquetas',
    body: 'O cadastro de insumos é um só para a empresa e é ligado ao insumo do Sienge. Aqui você liga códigos de barras, imprime etiquetas com QR e traz um insumo do cadastro para acompanhar o mínimo nesta obra.',
  },
  {
    target: 'stock-scan',
    title: 'Bipar saída',
    body: 'Bipe os insumos que saem (leitor, câmera ou nome), escolha o tipo de saída e a apropriação de cada um e registre: o movimento é lançado no Sienge e não pode ser desfeito pelo Obra 360. A entrada não é bipada: chega pela nota fiscal, no Sienge.',
  },
];
