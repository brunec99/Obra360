import { COST_RULES } from '@/domain/cost-control-types';
import { percentRule as percent } from './cost-format';

/** "Como funciona" da aba 2.1 (19/12/2026): as regras numeradas do modelo aprovado, na ordem dele. Os números (10%, 5%,
 * 2%, 7 dias, 10 pacotes) vêm de `COST_RULES`, os mesmos que o domínio usa. A lista é longa: rola dentro da ajuda.
 * V1.40.1: a segunda lista, da visão "Por linha do orçamento". 20/12/2026: a regra do saldo do comprometido. */
export function CostHelp() {
  const rules = [
    'Esta tela fica no grupo 2 · Custo, logo abaixo de Prazo.',
    'Uma linha por pacote de serviço da Linha de Balanço. O dinheiro chega ao pacote pela ligação com o orçamento (a mesma da visão Custos da aba 1.1); item repartido entre pacotes entra pela fração de cada um.',
    'Orçado: o orçamento atual do Sienge, lido em cada atualização.',
    'Fonte do realizado e do comprometido: as parcelas do contas a pagar da obra no Sienge, com a apropriação por item do orçamento. Nota, fatura, recibo, guia ou medição de contrato = realizado. Previsão de contrato ou de pedido de compra = comprometido, pelo saldo: a parte já substituída por título ou cancelada sai, para não contar duas vezes.',
    'Saldo do comprometido = comprometido − realizado até hoje, só quando passa de zero; zero ou menos aparece como "—". Cada linha (pacote, item, grupo, total) faz a conta com os próprios números: o total não é a soma das linhas.',
    'Conta pela data de emissão do documento.',
    'Data de corte: a última medição fechada da Linha de Balanço. O IDC e a tendência usam o realizado até ela; "realizado até hoje" fica ao lado.',
    'Medido do pacote: média dos blocos dele na medição de corte, pesada pela duração. A medição aberta aparece embaixo, só para ver.',
    `Tendência: medido ${percent(COST_RULES.measuredMin)} ou mais → realizado ÷ medido; abaixo de ${percent(COST_RULES.measuredMin)} (ou medido sem nada realizado até o corte) → o maior entre orçado e realizado + comprometido; 100% medido → realizado + comprometido.`,
    'IDC = agregado (orçado × medido) ÷ realizado até o corte. Acima de 1, gastou menos do que mediu.',
    `Avisos do pacote: saldo maior que o que falta (comprometido acima do orçado que falta executar, com ${percent(COST_RULES.committedTolerance)} de folga); contratado acima do orçado (realizado + comprometido acima do orçado + ${percent(COST_RULES.committedTolerance)}); gasto sem medição (realizado acima de ${percent(COST_RULES.noMeasurementSpendMin)} do orçado sem nada medido).`,
    `Indiretos: item repartido entre ${COST_RULES.indirectMinPackages} ou mais pacotes. Bloco próprio, com tendência pelo tempo (média dos últimos ${COST_RULES.indirectAverageMonths} meses fechados) e o aviso de gasto baixo (abaixo da metade do orçado por mês).`,
    'Fora dos pacotes: item que a ligação deixou sem pacote. Sem pacote: gasto ou orçamento em item que a ligação não alcança.',
    'Clique no pacote abre os itens do orçamento e os documentos do Sienge que somam o realizado e o comprometido.',
    'Toda segunda às 7h o sistema lê o Sienge, grava a foto da semana e manda o resumo por e-mail a quem tem a 2.1 da obra. "Atualizar do Sienge" grava a foto do dia, no máximo uma vez por hora.',
    `Aviso de medição velha quando a última medição fechada tem mais de ${COST_RULES.staleMeasurementDays} dias.`,
    'Valores nominais, sem INCC, nesta versão.',
    'Liberada por pessoa. Entra também no Dashboard da obra, no Dashboard geral, no PDF e na Claudia.',
  ];
  const budgetRules = [
    'O botão "Por pacote | Por linha do orçamento" troca só a tabela. Cartões, avisos e "Semana a semana" são os mesmos; na visão por orçamento saem os indiretos, os fora dos pacotes e os sem pacote, porque a árvore já mostra todas as linhas. A tela abre na última visão usada neste navegador.',
    'A árvore é a EAP do orçamento do Sienge: unidade construtiva › grupos › item. "Abrir até" abre tudo num nível; o clique no grupo abre ou fecha; o clique no item mostra os documentos do Sienge apropriados a ele.',
    'Realizado: títulos emitidos até hoje. Saldo = orçado − realizado − comprometido (não é o saldo do comprometido, que é comprometido − realizado).',
    `"Acima do orçado": realizado + comprometido passa do orçado com ${percent(COST_RULES.committedTolerance)} de folga.`,
    'Pacote do item: o pacote da Linha de Balanço pela ligação da visão Custos; "indireto (N pacotes)" quando o item é repartido em 10 ou mais; "fora dos pacotes" quando a ligação não lhe deu pacote; "sem pacote" quando a ligação não o alcança.',
    '% físico do item: o medido dos pacotes que o recebem, na data de corte, pesado pela fração de cada um. Item indireto: o avanço físico da obra (agregado ÷ orçado dos pacotes diretos). Fora dos pacotes e sem pacote: sem % físico. Nos grupos, a média dos itens pesada pelo orçado.',
    `% financeiro = realizado até o corte ÷ orçado. Diferença = % financeiro − % físico, em pontos: mais de ${percent(COST_RULES.gapTolerance).replace('%', '')} pontos à frente em vermelho, mais de ${percent(COST_RULES.gapTolerance).replace('%', '')} pontos atrás em verde.`,
    'Tendência da linha: a mesma regra dos pacotes, com o % físico dela. Nos grupos, a soma das linhas. A soma pode diferir da tendência do cartão: lá cada pacote é uma conta só e os indiretos vão pelo tempo; aqui a linha ainda sem lançamento fica com o orçado.',
    'Item com orçado zero e com lançamento aparece no lugar dele; lançamento numa unidade construtiva fora do orçamento vai para "Sem linha no orçamento".',
    'Busca por código ou descrição e os filtros "Só com lançamento" e "Só acima do orçado" abrem o que acharam; os números dos grupos continuam os do grupo inteiro.',
    'O PDF imprime a visão aberta: na visão por orçamento, as unidades, o primeiro nível e os itens acima do orçado.',
  ];
  return (
    <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
      <ol className="list-decimal space-y-1.5 pl-5">
        {rules.map(rule => (
          <li key={rule}>{rule}</li>
        ))}
      </ol>
      <p className="font-semibold text-slate-900">Visão por linha do orçamento</p>
      <ol className="list-decimal space-y-1.5 pl-5">
        {budgetRules.map(rule => (
          <li key={rule}>{rule}</li>
        ))}
      </ol>
    </div>
  );
}
