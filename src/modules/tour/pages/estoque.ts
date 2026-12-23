import type { TourStep } from '../tours';

/** Tour da aba 3.5, Estoque (30/11/2026, modelo aprovado "Estoque"; reescrito no mesmo dia, quando a posição
 * passou a vir sempre do Sienge). Os alvos ficam na tela do estoque (`src/modules/estoque/`): o alternador das
 * visões (`stock-views`), a linha "Lido do Sienge às…" ou, quando a leitura falha, o aviso com o motivo
 * (`stock-source`, nos dois casos), os cartões (`stock-cards`), os filtros da tabela da posição
 * (`stock-filters`) e o botão do cadastro (`stock-items`). O passo da tabela aponta para os filtros, e não para
 * a tabela inteira, porque o cartão do tour é posicionado contando com um alvo baixo e um texto curto: com a
 * tabela inteira (mais alta que a tela) e um texto longo, o botão "Próximo" ficava fora da tela (QA de
 * 30/11/2026). Pelo mesmo motivo o texto dos cartões é curto: no celular eles empilham e o alvo fica alto.
 * Passo com alvo fora da tela (outra visão aberta, leitura do Sienge recusada, aviso de módulo indisponível) é
 * pulado sozinho. O passo "Bipar saída" aponta para o botão do cabeçalho (`stock-scan`), que só existe para
 * quem pode movimentar e com o Sienge lido: para os demais, é pulado.
 *
 * 07/12/2026, entrada de nota (modelo aprovado "Entrada de nota"): o passo do botão "Entrada de nota"
 * (`stock-entry`, no cabeçalho, ao lado de "Bipar saída", só para quem movimenta e na obra ligada ao Sienge: para os
 * demais, pulado) e o da visão "Entradas" (`stock-entries`, o botão "Entradas" do alternador das visões, que aparece
 * para todos que têm o módulo). Textos curtos pelo mesmo motivo dos cartões. */
export const steps: TourStep[] = [
  {
    title: 'Aba 3.5 · Estoque',
    body: 'O almoxarifado da obra, com a posição lida do Sienge: saldo e custo médio de cada insumo são os do centro de custo da obra, e o Obra 360 não guarda saldo próprio. A entrada é pela nota fiscal ("Entrada de nota") e a saída pode ser bipada ("Bipar saída"): as duas são lançadas no Sienge. Aqui ficam também o mínimo por obra, os códigos de barras e as análises.',
  },
  {
    target: 'stock-views',
    title: 'Visões',
    body: 'O alternador troca entre "Posição" (o saldo de cada insumo), "Movimentações" (entradas e saídas do Sienge nos últimos 90 dias, com filtros e planilha), "Análises" (valor, cobertura e curva ABC) e "Entradas" (as entradas de nota feitas aqui). "Insumos e etiquetas" (cadastro, códigos e etiquetas com QR) fica no botão do cabeçalho.',
  },
  {
    target: 'stock-source',
    title: 'De quando é a leitura',
    body: 'Mostra a hora em que o Sienge foi lido. A leitura vale 15 minutos, e "Atualizar" antes disso devolve a mesma; depois, a tela abre com a última leitura ("Posição das HH:MM, atualizando") e troca sozinha quando a nova chega. Se o Sienge não responder, a última leitura continua na tela, com o aviso e "Tentar de novo"; sem leitura nenhuma, o motivo aparece no lugar do saldo.',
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
    target: 'stock-entry',
    title: 'Entrada de nota',
    body: 'Bipe a chave da NF-e (os 44 números embaixo do código de barras da DANFE). A nota vem do Sienge, é ligada ao pedido de compra e conferida item a item. Bateu: "Salvar entrada" lança a nota de compra no Sienge e os insumos entram no estoque. Não bateu: nada é lançado e você avisa o Suprimentos.',
  },
  {
    target: 'stock-scan',
    title: 'Bipar saída',
    body: 'Bipe os insumos que saem (leitor, câmera ou nome), escolha o tipo de saída e a apropriação de cada um e registre: o movimento é lançado no Sienge e não pode ser desfeito pelo Obra 360. A lista bipada fica guardada no aparelho até registrar. A entrada é pelo botão "Entrada de nota".',
  },
  {
    target: 'stock-entries',
    title: 'Entradas',
    body: 'Abre as entradas de nota da obra e a situação de cada uma: Lançada no Sienge, Divergente (o Suprimentos foi avisado), Falha no lançamento (confira no Sienge; se a nota foi criada sem os itens, o Suprimentos a exclui lá) ou Excluída. Na lista, clique numa linha para ver o confronto e a resposta do Sienge; o selo "fora do estoque" marca o insumo que o Sienge não pôs no estoque. Para desfazer um lançamento, exclua a nota no Sienge e use "Excluir lançamento" no detalhe.',
  },
];
