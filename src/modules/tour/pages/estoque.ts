import type { TourStep } from '../tours';

/** Tour da aba 2.5, Estoque (30/11/2026, modelo aprovado "Estoque"). Os alvos ficam na tela do estoque
 * (`src/modules/estoque/`) e foram combinados com quem escreveu a tela: o alternador das visões
 * (`stock-views`), os cartões (`stock-cards`), os filtros da tabela da posição (`stock-filters`) e o botão de
 * bipar (`stock-scan`). O passo da tabela aponta para os filtros, e não para a tabela inteira, porque o cartão do
 * tour é posicionado contando com um alvo baixo e um texto curto: com a tabela inteira (mais alta que a tela) e
 * um texto longo, o botão "Próximo" ficava fora da tela (QA de 30/11/2026). Pelo mesmo motivo o texto dos
 * cartões é curto: no celular eles empilham e o alvo fica alto. Passo com alvo fora da tela (papel consulta sem
 * o botão de bipar, outra visão aberta, aviso de módulo indisponível) é pulado sozinho. */
export const steps: TourStep[] = [
  {
    title: 'Aba 2.5 · Estoque',
    body: 'O almoxarifado da obra: o almoxarife bipa os insumos na chegada e na saída, e a aba mostra a posição, as movimentações e as análises. O cadastro de insumos é um só para a empresa; o saldo é de cada obra e sai da soma das movimentações, que nunca são alteradas nem apagadas.',
  },
  {
    target: 'stock-views',
    title: 'Visões',
    body: 'O alternador troca entre "Posição" (o saldo de cada insumo), "Movimentações" (entradas, saídas e ajustes, com filtros e planilha) e "Análises" (valor, cobertura e curva ABC). Bipar e "Insumos e etiquetas" (cadastro, códigos e etiquetas com QR) ficam nos botões do cabeçalho.',
  },
  {
    target: 'stock-cards',
    title: 'Cartões',
    body: 'O resumo de hoje: insumos com saldo, abaixo do mínimo, zerados e movimentações do dia.',
  },
  {
    target: 'stock-filters',
    title: 'Posição por insumo',
    body: 'Uma linha por insumo, com saldo, mínimo, situação e última movimentação. Filtre pela busca, pela categoria ou pela situação. Na linha, "Ajustar contagem" corrige o saldo e "Mínimo" define o estoque mínimo da obra.',
  },
  {
    target: 'stock-scan',
    title: 'Bipar entrada ou saída',
    body: 'Escolha Entrada ou Saída e bipe com um leitor de código de barras (ele digita como um teclado) ou com a câmera do celular. Cada bipada soma 1 na linha, e a quantidade pode ser digitada. Vários insumos entram no mesmo lote, com um "Registrar" no fim. Código ainda sem cadastro é ligado a um insumo ou vira um insumo novo na hora.',
  },
];
