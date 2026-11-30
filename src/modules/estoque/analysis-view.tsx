'use client';
import { useMemo, useState } from 'react';
import {
  STOCK_IDLE_DAYS,
  STOCK_MOVEMENT_WINDOW_DAYS,
  addStockDays,
  formatStockMoney,
  formatStockQuantity,
  stockAnalysis,
  type StockAnalysis,
} from '@/domain/stock';
import { Callout, Empty, StatCard } from '@/modules/planejamento/ui';
import { AbcBoard, Board, ValueBars, WeeksChart, WeeksLegend, weeksInThousands } from './analysis-charts';
import { BADGE_TONE, Segmented, type StockViewProps } from './stock-ui';

/** Visão Análises da aba 2.5 (modelo aprovado): quanto há, quanto vale e para onde está indo. Tudo vem de
 * `stockAnalysis` do domínio: posição, valor, curva ABC e parados são de hoje (saldo × custo médio do
 * Sienge); entradas, saídas e cobertura são do período escolhido, dentro dos `STOCK_MOVEMENT_WINDOW_DAYS`
 * dias de movimentos lidos. O Sienge não informa quem retirou: o quadro das saídas agrupa pelo tipo de
 * movimento (`takersByType`). */

type Period = '7' | '30' | '90';
const PERIODS: { id: Period; label: string }[] = [
  { id: '7', label: 'Últimos 7 dias' },
  { id: '30', label: 'Últimos 30 dias' },
  { id: '90', label: 'Últimos 90 dias' },
];
const COVERAGE_LIMIT = 10;
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function flagText(flag: StockAnalysis['flags'][number]): string {
  if (flag.kind === 'unpriced') return 'sem preço: fica fora do valor em estoque';
  if (flag.kind === 'negative') return 'saldo negativo: conferir contagem';
  const idle = flag.atLeast ? `sem movimento há mais de ${flag.days} dias` : `sem saída há ${flag.days} dias`;
  return flag.value ? `${idle} · ${formatStockMoney(flag.value)} parados` : idle;
}

function Coverage({ rows }: { rows: StockAnalysis['coverage'] }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <Empty>Nenhum insumo teve saída no período: sem consumo, não há cobertura a calcular.</Empty>;
  const shown = all ? rows : rows.slice(0, COVERAGE_LIMIT);
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-semibold text-slate-500">
              <th scope="col" className="py-1.5 pr-2">
                Insumo
              </th>
              <th scope="col" className="px-2 py-1.5 text-right">
                Consumo/dia
              </th>
              <th scope="col" className="py-1.5 pl-2 text-right">
                Cobertura
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map(row => (
              <tr key={row.item.id}>
                <th scope="row" className="py-2 pr-2 text-left font-semibold text-slate-800">
                  {row.item.name}
                </th>
                <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums text-slate-600">
                  {formatStockQuantity(row.dailyUse)} {row.item.unit}
                </td>
                <td className="py-2 pl-2 text-right">
                  <span className={BADGE_TONE[row.status === 'zero' ? 'danger' : row.status === 'short' ? 'warning' : 'neutral']}>
                    {row.days === null ? 'Zerado' : plural(row.days, 'dia', 'dias')}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > COVERAGE_LIMIT && (
        <button type="button" className="text-link mt-3 text-xs" onClick={() => setAll(value => !value)}>
          {all ? 'Mostrar só os mais curtos' : `Ver todos (${rows.length})`}
        </button>
      )}
    </>
  );
}

export function AnalysisView({ data, today }: StockViewProps) {
  const [period, setPeriod] = useState<Period>('30');
  const analysis = useMemo(
    () => stockAnalysis(data, { from: addStockDays(today, -(Number(period) - 1)), to: today }, today),
    [data, period, today],
  );

  if (data.movements.length === 0 && !data.balances?.length)
    return (
      <div className="panel p-5">
        <Empty>
          O Sienge não tem saldo nem movimento de estoque no centro de custo desta obra nos últimos {STOCK_MOVEMENT_WINDOW_DAYS} dias. As
          análises aparecem quando houver.
        </Empty>
      </div>
    );

  const { summary } = analysis;
  const noPrice = summary.totalValue === 0 && analysis.inValue === 0 && analysis.outValue === 0;
  const trend =
    analysis.inValue > analysis.outValue
      ? 'estoque cresceu'
      : analysis.inValue < analysis.outValue
        ? 'estoque diminuiu'
        : 'estoque estável';

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-end gap-2">
        <Segmented label="Período das análises" value={period} options={PERIODS} onChange={setPeriod} />
      </div>

      {noPrice && (
        <div className="mb-5">
          <Callout tone="info" role="status">
            O Sienge não informou custo médio nem valor de movimento para os insumos desta obra, por isso os valores em R$ estão zerados. A
            cobertura, que é por quantidade, funciona mesmo assim.
          </Callout>
        </div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Itens em estoque"
          value={plural(summary.withBalance, 'insumo', 'insumos')}
          hint={`de ${plural(summary.registered, 'cadastrado', 'cadastrados')} · ${plural(summary.zero, 'zerado', 'zerados')}`}
        />
        <StatCard
          label="Valor em estoque"
          value={formatStockMoney(summary.totalValue)}
          hint={
            summary.unpriced
              ? `saldo × custo médio do Sienge · ${plural(summary.unpriced, 'insumo ficou', 'insumos ficaram')} de fora, sem preço`
              : 'saldo × custo médio do Sienge'
          }
        />
        <StatCard
          label="Entrou no período"
          value={formatStockMoney(analysis.inValue)}
          hint={`saiu ${formatStockMoney(analysis.outValue)} · ${trend}`}
        />
        <StatCard
          label="Valor parado"
          value={formatStockMoney(analysis.idleValue)}
          tone={analysis.idleCount ? 'warning' : 'default'}
          hint={`${plural(analysis.idleCount, 'insumo', 'insumos')} sem saída há mais de ${STOCK_IDLE_DAYS} dias`}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2" data-tour="stock-analysis">
        <Board id="stock-by-category" title="Valor em estoque por categoria" hint="Onde o dinheiro está parado no almoxarifado">
          <ValueBars
            rows={analysis.byCategory.map(row => ({
              label: row.category,
              value: row.value,
              note: plural(row.items, 'insumo', 'insumos'),
            }))}
            empty="Nenhum insumo com saldo e custo médio no Sienge."
          />
        </Board>

        <Board
          id="stock-weeks"
          title="Entradas e saídas por semana"
          hint={weeksInThousands(analysis.weeks) ? 'Em R$ mil' : 'Em R$'}
          aside={<WeeksLegend />}
        >
          {analysis.inValue === 0 && analysis.outValue === 0 ? (
            <Empty>Nenhuma entrada ou saída com preço no período.</Empty>
          ) : (
            <WeeksChart weeks={analysis.weeks} />
          )}
        </Board>

        <Board
          id="stock-coverage"
          title="Cobertura: para quantos dias o estoque dá"
          hint="Saldo ÷ consumo médio por dia no período · os mais curtos primeiro"
        >
          <Coverage rows={analysis.coverage} />
        </Board>

        <Board
          id="stock-abc"
          title="Curva ABC do estoque"
          hint="A: os poucos insumos que somam 80% do valor · B: os 15% seguintes · C: o resto"
        >
          <AbcBoard abc={analysis.abc} />
        </Board>

        <Board
          id="stock-takers"
          title={analysis.takersByType ? 'Saídas do período por tipo de movimento' : 'Quem mais retirou no período'}
          hint={analysis.takersByType ? 'Valor das saídas, pelo tipo de movimento do Sienge' : 'Valor das saídas por empreiteiro'}
        >
          <ValueBars
            rows={analysis.takers.map(row => ({
              label: row.contractor || (analysis.takersByType ? 'Sem tipo informado' : 'Sem empreiteiro'),
              value: row.value,
              note: plural(row.movements, 'saída', 'saídas'),
            }))}
            empty="Nenhuma saída no período."
          />
        </Board>

        <Board id="stock-flags" title="Parados e sem preço" hint="O que pede uma olhada">
          {analysis.flags.length === 0 ? (
            <Empty>Nada parado, sem preço ou com contagem a conferir.</Empty>
          ) : (
            <ul className="divide-y divide-slate-100">
              {analysis.flags.map(flag => (
                <li
                  key={`${flag.item.id}:${flag.kind}`}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 text-sm"
                >
                  <span className="font-semibold text-slate-800">{flag.item.name}</span>
                  <span className="tabular-nums text-slate-600">{flagText(flag)}</span>
                </li>
              ))}
            </ul>
          )}
        </Board>
      </div>
    </>
  );
}
