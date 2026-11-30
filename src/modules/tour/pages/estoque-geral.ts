import type { TourStep } from '../tours';

/** Tour da aba "Estoque" do Dashboard geral (30/11/2026, modelo aprovado "Estoque"), em /dashboard/estoque: o
 * estoque das obras liberadas para a pessoa, lado a lado. Aparece para quem tem o módulo Estoque. Os alvos foram
 * combinados com quem escreveu a tela: os cartões por obra (`stock-portfolio-cards`) e a matriz insumo × obra
 * (`stock-portfolio-table`). A aba só lê: nenhum passo descreve edição. Passo cujo alvo não está na tela (aviso
 * de módulo indisponível, nenhuma obra com estoque) é pulado sozinho. */
export const steps: TourStep[] = [
  {
    title: 'Estoque de todas as obras',
    body: 'O estoque das obras liberadas para você, lado a lado. Aparece para quem tem o módulo Estoque. Aqui nada se edita: para bipar, ajustar a contagem ou definir o mínimo, abra a aba 2.5 da obra.',
  },
  {
    target: 'stock-portfolio-cards',
    title: 'Uma obra por cartão',
    body: 'Cada cartão resume o almoxarifado de uma obra, com os alertas dela: insumos abaixo do mínimo, zerados e com contagem a conferir. Serve para ver de relance qual obra precisa de atenção.',
  },
  {
    target: 'stock-portfolio-table',
    title: 'Insumo × obra',
    body: 'Uma linha por insumo e uma coluna por obra, com o saldo de cada uma e o total. Como o cadastro de insumos é um só para a empresa, o mesmo material aparece na mesma linha em todas as obras: dá para ver onde sobra antes de comprar o que falta em outra.',
  },
];
