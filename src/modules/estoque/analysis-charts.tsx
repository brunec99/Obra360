'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { formatStockMoney, type AbcClass, type StockAnalysis } from '@/domain/stock';
import { Empty } from '@/modules/planejamento/ui';
import { CHART, SERIES_COLORS } from '@/shared/palette';

/** Desenhos das Análises do estoque (modelo aprovado). Todos em HTML, sem biblioteca: cada gráfico traz o
 * número escrito ao lado da marca ou uma tabela "Ver os números", porque a cor nunca é a única pista. */

export function Board({
  id,
  title,
  hint,
  aside,
  children,
}: {
  id: string;
  title: string;
  hint: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel min-w-0 p-5" aria-labelledby={id}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id={id} className="text-base font-bold text-slate-900">
            {title}
          </h2>
          <p className="text-xs text-slate-500">{hint}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Barras horizontais de um tom só, do maior para o menor, com o valor em R$ escrito à direita. */
export function ValueBars({ rows, empty }: { rows: { label: string; value: number; note?: string }[]; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const peak = Math.max(1, ...rows.map(row => row.value));
  return (
    <ul className="space-y-2.5">
      {rows.map(row => (
        <li key={row.label} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_auto] items-center gap-2.5 text-sm">
          <span className="truncate text-slate-700" title={row.note ? `${row.label} · ${row.note}` : row.label}>
            {row.label}
          </span>
          <span aria-hidden className="block h-4">
            <span
              className="block h-4 rounded-r"
              style={{ width: `${Math.max(0.5, (row.value / peak) * 100)}%`, backgroundColor: CHART.link }}
            />
          </span>
          <span className="text-right font-semibold tabular-nums text-slate-900">{formatStockMoney(row.value)}</span>
        </li>
      ))}
    </ul>
  );
}

const IN_COLOR = SERIES_COLORS[0];
const OUT_COLOR = SERIES_COLORS[1];
const weekLabel = (weekStart: string) => `${weekStart.slice(8, 10)}/${weekStart.slice(5, 7)}`;

export function WeeksLegend() {
  return (
    <p className="flex gap-4 text-xs text-slate-600">
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: IN_COLOR }} />
        Entradas
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: OUT_COLOR }} />
        Saídas
      </span>
    </p>
  );
}

/** A escala dos rótulos das barras: em R$ mil quando o maior valor passa de mil reais. */
export const weeksInThousands = (weeks: StockAnalysis['weeks']) => Math.max(0, ...weeks.flatMap(w => [w.inValue, w.outValue])) >= 1000;

/** Barras agrupadas, duas por semana (entradas e saídas), com o valor em cima de cada uma. */
export function WeeksChart({ weeks }: { weeks: StockAnalysis['weeks'] }) {
  const peak = Math.max(1, ...weeks.flatMap(w => [w.inValue, w.outValue]));
  const thousands = weeksInThousands(weeks);
  // Em 90 dias o gráfico passa da largura do quadro e rola de lado: abre no fim, onde estão as semanas
  // mais recentes (as que a pessoa veio ver).
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollLeft = element.scrollWidth;
  }, [weeks.length]);
  const short = (value: number) =>
    thousands
      ? (value / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })
      : value.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
  const bar = (value: number, color: string) => (
    <span className="flex h-full w-5 flex-col items-center justify-end gap-0.5">
      <span className="text-[10px] tabular-nums leading-none text-slate-600">{short(value)}</span>
      <span
        className="block w-full rounded-t"
        style={{ height: value > 0 ? `max(2px, ${(value / peak) * 86}%)` : '0', backgroundColor: color }}
      />
    </span>
  );
  return (
    <>
      <div ref={scroller} className="overflow-x-auto">
        <div style={{ minWidth: `${weeks.length * 3.25}rem` }}>
          <div
            role="img"
            aria-label={`Entradas e saídas em reais por semana, ${weeks.length} ${weeks.length === 1 ? 'semana' : 'semanas'}. Os números estão na tabela abaixo.`}
            className="flex h-44 items-end gap-2 border-b px-1"
            style={{ borderColor: CHART.gridStrong }}
          >
            {weeks.map(week => (
              <div
                key={week.weekStart}
                className="flex h-full flex-1 items-end justify-center gap-0.5"
                title={`Semana de ${weekLabel(week.weekStart)}: entrou ${formatStockMoney(week.inValue)}, saiu ${formatStockMoney(week.outValue)}`}
              >
                {bar(week.inValue, IN_COLOR)}
                {bar(week.outValue, OUT_COLOR)}
              </div>
            ))}
          </div>
          <div aria-hidden className="flex gap-2 px-1 pt-1">
            {weeks.map(week => (
              <span key={week.weekStart} className="flex-1 text-center text-[11px] tabular-nums text-slate-500">
                {weekLabel(week.weekStart)}
              </span>
            ))}
          </div>
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="text-link cursor-pointer text-xs">Ver os números</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[320px] text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold text-slate-500">
                <th scope="col" className="py-1.5 pr-3">
                  Semana de
                </th>
                <th scope="col" className="py-1.5 pr-3 text-right">
                  Entradas
                </th>
                <th scope="col" className="py-1.5 text-right">
                  Saídas
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {weeks.map(week => (
                <tr key={week.weekStart}>
                  <th scope="row" className="py-1.5 pr-3 text-left font-medium tabular-nums text-slate-700">
                    {weekLabel(week.weekStart)}
                  </th>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{formatStockMoney(week.inValue)}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatStockMoney(week.outValue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

// Um tom só, do mais escuro (A) para o mais claro (C): a letra da classe vai escrita na tabela.
const ABC_TONE: Record<AbcClass, string> = { A: 'bg-brand-800', B: 'bg-brand-500', C: 'bg-brand-300' };
const percent = (share: number) => `${(share * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
function itemNames(names: string[]) {
  if (!names.length) return '—';
  const first = names.slice(0, 3).join(', ');
  return names.length > 3 ? `${first} e mais ${names.length - 3}` : first;
}

/** Curva ABC: a barra segmentada mostra a parte de cada classe; a tabela diz quais insumos e quanto. */
export function AbcBoard({ abc }: { abc: StockAnalysis['abc'] }) {
  if (!abc.some(group => group.items.length)) return <Empty>A curva aparece quando houver insumo com saldo e preço.</Empty>;
  return (
    <>
      <div aria-hidden className="mb-3 flex h-[18px] gap-0.5 overflow-hidden rounded">
        {abc.map(group =>
          group.share > 0 ? <div key={group.klass} className={ABC_TONE[group.klass]} style={{ width: `${group.share * 100}%` }} /> : null,
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-semibold text-slate-500">
              <th scope="col" className="py-1.5 pr-2">
                Classe
              </th>
              <th scope="col" className="px-2 py-1.5">
                Insumos
              </th>
              <th scope="col" className="px-2 py-1.5 text-right">
                Valor
              </th>
              <th scope="col" className="py-1.5 pl-2 text-right">
                Parte
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {abc.map(group => (
              <tr key={group.klass}>
                <th scope="row" className="py-2 pr-2 text-left">
                  <span className="inline-flex items-center gap-2 font-bold text-slate-900">
                    <span aria-hidden className={`h-2.5 w-2.5 rounded-sm ${ABC_TONE[group.klass]}`} />
                    {group.klass}
                  </span>
                </th>
                <td className="px-2 py-2 text-slate-700" title={group.items.map(item => item.name).join(', ')}>
                  <span className="tabular-nums text-slate-500">{group.items.length} · </span>
                  {itemNames(group.items.map(item => item.name))}
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums text-slate-900">
                  {formatStockMoney(group.value)}
                </td>
                <td className="py-2 pl-2 text-right tabular-nums text-slate-600">{percent(group.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
