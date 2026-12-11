import type { TourStep } from '../tours';

/** Tour da aba "Estoque" do Dashboard geral (30/11/2026, modelo aprovado "Estoque"), em /dashboard/estoque: o
 * estoque das obras liberadas para a pessoa, lado a lado. Aparece para quem tem o módulo Estoque. Os alvos foram
 * combinados com quem escreveu a tela: os cartões por obra (`stock-portfolio-cards`) e a matriz insumo × obra
 * (`stock-portfolio-table`). A aba só lê: nenhum passo descreve edição. A posição de cada obra vem do Sienge; a obra
 * que não pôde ser lida aparece com o motivo no cartão. Passo cujo alvo não está na tela (aviso
 * de módulo indisponível, nenhuma obra com estoque) é pulado sozinho.
 *
 * 07/12/2026, entrada de nota (regra 15 do modelo aprovado): o passo das entradas de nota das obras
 * (`stock-portfolio-entries`, as três tabelas dos últimos 90 dias). Sem a migração 0069 o quadro diz "indisponível"
 * e o passo continua apontando para ele. */
export const steps: TourStep[] = [
  {
    title: 'Estoque de todas as obras',
    body: 'O estoque das obras liberadas para você, lado a lado, com o saldo lido do Sienge. Aparece para quem tem o módulo Estoque. Aqui nada se edita: o mínimo de cada insumo é definido na aba 2.5 da obra, e entradas e saídas são lançadas no Sienge.',
  },
  {
    target: 'stock-portfolio-cards',
    title: 'Uma obra por cartão',
    body: 'Cada cartão resume o almoxarifado de uma obra: insumos abaixo do mínimo, zerados, valor em estoque (saldo × custo médio do Sienge) e a hora da leitura. A obra que o Sienge não deixou ler aparece como "Sem leitura do Sienge", com o motivo.',
  },
  {
    target: 'stock-portfolio-table',
    title: 'Insumo × obra',
    body: 'Uma linha por insumo e uma coluna por obra, com o saldo de cada uma e o total. Como o cadastro de insumos é um só para a empresa, o mesmo material aparece na mesma linha em todas as obras: dá para ver onde sobra antes de comprar o que falta em outra.',
  },
  {
    target: 'stock-portfolio-entries',
    title: 'Entradas de nota',
    body: 'As notas que entraram pela aba 2.5 nos últimos 90 dias: por obra, quantas foram lançadas no Sienge (e o valor, e quantas com insumo fora do estoque), quantas divergiram do pedido, quantas falharam, quantas foram excluídas e quantos dias passaram da emissão à entrada; os fornecedores com divergência, somando as obras; e as últimas entradas, com "Ver todas".',
  },
];
