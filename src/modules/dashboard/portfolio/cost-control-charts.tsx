'use client';
import { formatDate } from '@/shared/format';
import { dayMonth, plural } from '../model';
import {
  COST_SOURCE_NOTE,
  costCommittedBalanceFull,
  costCommittedBalanceShort,
  costCpiText,
  costCpiTone,
  costMoneyFull,
  costMoneyShort,
  costSignedMoney,
  costStaleText,
  costVarianceShare,
  costVarianceTone,
  type CostControlPortfolio,
} from '../cost-control-block';
import type { PortfolioRow } from './types';

/** Dashboard geral, grupo "2 · Custo" (19/12/2026, módulo 2.1 · Controle de custos): uma linha por obra com a última
 * foto semanal até o fim do período (orçado, realizado até o corte, comprometido, tendência, desvio, IDC, data de corte
 * e data da foto; desde a V1.40.1, os itens do orçamento acima do orçado, "—" na foto de antes), e a soma quando há
 * mais de uma obra. A foto, e não a leitura inteira do Sienge, porque o geral abre todas as obras de uma vez (a
 * leitura passa de 1 MB por obra). A célula só vem da rota para quem tem o módulo `custos` naquela obra; sem nenhuma
 * obra com foto, o quadro mostra o estado vazio (hoje só o Tauá tem). 20/12/2026: a coluna "Saldo do comprometido"
 * ao lado do Comprometido (comprometido − realizado até a leitura; "—" quando dá zero ou menos). Cada obra faz a conta
 * com os próprios números, e a linha da soma com a soma do comprometido e do realizado (não soma os saldos). A mesma
 * tabela vai ao PDF do Dashboard geral. */

/** Célula do saldo do comprometido: o valor, ou "—" apagado quando dá zero ou menos. */
function BalanceCell({ m }: { m: { actual: number; committed: number } }) {
  const text = costCommittedBalanceShort(m);
  return text === '—' ? (
    <td className="t-mut" title="Comprometido − realizado até a leitura dá zero ou menos">
      —
    </td>
  ) : (
    <td title={costCommittedBalanceFull(m)}>{text}</td>
  );
}

const TONE_TEXT: Record<string, string> = { good: 't-good', warn: 't-warn', bad: 't-bad' };
const toneText = (tone: string) => TONE_TEXT[tone] ?? '';
/** Itens do orçamento acima do orçado: o número, ou "—" na foto de antes da V1.40.1 (sem a contagem). */
const overBudgetCell = (count: number | null) => (count === null ? '—' : count.toLocaleString('pt-BR'));

export function CostControlRows({
  rows,
  total,
  withTotal = true,
}: {
  rows: readonly PortfolioRow[];
  total: CostControlPortfolio;
  withTotal?: boolean;
}) {
  const list = rows.filter(row => row.costControl);
  if (!list.length)
    return (
      <p className="dsh-empty">
        Nenhuma obra com foto do controle de custos até o fim do período. A foto sai da leitura do Sienge (toda segunda às 7h ou pelo botão
        &quot;Atualizar do Sienge&quot; da aba 2.1), só nas obras ligadas a um empreendimento do Sienge.
      </p>
    );
  const totalShare = costVarianceShare(total.variance, total.budget);
  return (
    <>
      <div className="pf-xscroll">
        <table className="pf-cmp pf-sstt">
          <caption className="sr-only">Controle de custos por obra, na última foto até o fim do período</caption>
          <thead>
            <tr>
              <th scope="col">Obra</th>
              <th scope="col" title="Orçamento atual do Sienge">
                Orçado
              </th>
              <th scope="col" title="Títulos emitidos até a data de corte; embaixo, até a leitura">
                Realizado
              </th>
              <th scope="col" title="Saldo de contratos e pedidos ainda não faturado">
                Comprometido
              </th>
              <th scope="col" title="Comprometido − realizado até a leitura; — quando dá zero ou menos">
                Saldo do comprometido
              </th>
              <th scope="col" title="Quanto a obra deve custar no fim, pela regra de cada pacote">
                Tendência
              </th>
              <th scope="col" title="Tendência − orçado; positivo = estouro">
                Desvio
              </th>
              <th scope="col" title="Índice de desempenho de custo dos diretos: agregado ÷ realizado até o corte">
                IDC
              </th>
              <th
                scope="col"
                title="Itens do orçamento com realizado + comprometido acima do orçado (5% de folga), da visão por linha do orçamento"
              >
                Acima do orçado
              </th>
              <th scope="col" title="Última medição fechada da Linha de Balanço">
                Corte
              </th>
              <th scope="col" title="Dia da foto (leitura do Sienge)">
                Foto
              </th>
            </tr>
          </thead>
          <tbody>
            {list.map(row => {
              const c = row.costControl!;
              const t = c.totals;
              const share = costVarianceShare(t.variance, t.budget);
              const stale = costStaleText(c);
              const age = c.measurementStale && c.measurementAgeDays !== null ? `medição velha, ${c.measurementAgeDays} dias` : null;
              return (
                <tr key={row.work.id}>
                  <td className="ob">
                    <b>{row.work.name}</b>
                    <small>{[row.work.code, plural(c.packages, 'pacote', 'pacotes')].filter(Boolean).join(' · ')}</small>
                  </td>
                  <td title={costMoneyFull(t.budget)}>{costMoneyShort(t.budget)}</td>
                  <td title={`Até o corte ${costMoneyFull(t.actualAtCut)} · até a leitura ${costMoneyFull(t.actual)}`}>
                    {costMoneyShort(c.cutDate ? t.actualAtCut : t.actual)}
                    <span className="s t-mut">{c.cutDate ? `${costMoneyShort(t.actual)} até a leitura` : 'sem corte'}</span>
                  </td>
                  <td title={costMoneyFull(t.committed)}>{costMoneyShort(t.committed)}</td>
                  <BalanceCell m={t} />
                  <td title={costMoneyFull(t.forecast)}>
                    {costMoneyShort(t.forecast)}
                    {c.previous && (
                      <span className="s t-mut">
                        {costSignedMoney(t.forecast - c.previous.forecast)} desde {dayMonth(c.previous.takenOn)}
                      </span>
                    )}
                  </td>
                  <td className={toneText(costVarianceTone(t.variance))}>
                    {costSignedMoney(t.variance)}
                    {share && <span className="s">{share}</span>}
                  </td>
                  <td className={toneText(costCpiTone(t.cpi))}>{costCpiText(t.cpi)}</td>
                  <td
                    className={c.overBudgetItems ? 't-warn' : c.overBudgetItems === null ? 't-mut' : undefined}
                    title={c.overBudgetItems === null ? 'Foto de antes da visão por linha do orçamento (V1.40.1)' : undefined}
                  >
                    {overBudgetCell(c.overBudgetItems)}
                  </td>
                  <td title={stale ?? undefined}>
                    {c.cutDate ? formatDate(c.cutDate) : '—'}
                    <span className={`s ${age ? 't-warn' : 't-mut'}`}>
                      {age ?? (c.measurementNumber !== null ? `medição ${c.measurementNumber}` : 'sem medição fechada')}
                    </span>
                  </td>
                  <td>
                    {formatDate(c.takenOn)}
                    <span className="s t-mut">{c.source === 'manual' ? 'pelo botão' : 'semanal'}</span>
                  </td>
                </tr>
              );
            })}
            {withTotal && total.works > 1 && (
              <tr className="total">
                <td className="ob">
                  <b>Todas as obras</b>
                  <small>{plural(total.works, 'obra', 'obras')}</small>
                </td>
                <td>{costMoneyShort(total.budget)}</td>
                <td>
                  {costMoneyShort(total.actualAtCut)}
                  <span className="s t-mut">{costMoneyShort(total.actual)} até a leitura</span>
                </td>
                <td>{costMoneyShort(total.committed)}</td>
                <BalanceCell m={total} />
                <td>{costMoneyShort(total.forecast)}</td>
                <td className={toneText(costVarianceTone(total.variance))}>
                  {costSignedMoney(total.variance)}
                  {totalShare && <span className="s">{totalShare}</span>}
                </td>
                <td className="t-mut" title="O IDC não se soma entre obras.">
                  —
                </td>
                <td className={total.overBudgetItems ? 't-warn' : total.overBudgetItems === null ? 't-mut' : undefined}>
                  {overBudgetCell(total.overBudgetItems)}
                </td>
                <td colSpan={2} className="t-mut">
                  {total.stale.length ? `medição velha: ${total.stale.map(work => work.name).join(', ')}` : '—'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="pf-nodata">{COST_SOURCE_NOTE}</p>
    </>
  );
}
