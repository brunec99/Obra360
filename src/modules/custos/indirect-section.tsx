'use client';
import { useState } from 'react';
import type { CostControlReport, CostIndirectBucket } from '@/domain/cost-control-types';
import { COST_RULES } from '@/domain/cost-control-types';
import type { LocalDate } from '@/domain/lob';
import {
  balanceMoneyShort,
  chartMonthLabel,
  indirectFormula,
  lowBurnText,
  moneyMonthly,
  moneyShort,
  monthlyPeriodLabel,
  monthYear,
  signedMoneyShort,
  thousands,
  varianceTone,
} from './cost-format';
import { DocumentsTable, ItemsTable, TONE_TEXT } from './cost-ui';

/** Bloco "Indiretos" da aba 2.1 (19/12/2026, regra 5): item do orçamento repartido entre 10 ou mais pacotes, com
 * tendência pelo tempo, o realizado por mês de emissão contra o orçado por mês e o aviso de gasto baixo. Em 20/12/2026, o
 * saldo do comprometido dos indiretos (comprometido − realizado até hoje, "—" quando dá zero ou menos). */

function Stat({ label, value, hint, hintClass = '' }: { label: string; value: string; hint?: string; hintClass?: string }) {
  return (
    <div>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">{value}</p>
      {hint && <p className={`mt-0.5 text-xs text-slate-500 ${hintClass}`}>{hint}</p>}
    </div>
  );
}

/** Barras do realizado por mês (a série inteira, do primeiro mês com gasto ao último), com o orçado por mês tracejado.
 * O valor de cada mês fica escrito embaixo da barra: a fileira de rótulos é a tabela do gráfico. Com muitos meses (ou no
 * celular) o gráfico rola na horizontal dentro da caixa, com pelo menos 36 px por mês. */
function MonthlyChart({ indirect, today }: { indirect: CostIndirectBucket; today: LocalDate }) {
  const months = indirect.monthly;
  if (!months.length) return <p className="text-sm text-slate-500">Nenhum realizado indireto ainda.</p>;
  const peak = Math.max(indirect.monthlyBudget, ...months.map(m => m.amount), 1);
  const current = today.slice(0, 7);
  const height = (value: number) => `${(Math.max(0, value) / peak) * 100}%`;
  const columns = { gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` };
  const summary = months.map(m => `${monthYear(m.month)} ${thousands(m.amount)} mil`).join(', ');
  return (
    <figure className="m-0 flex flex-col gap-1.5">
      <figcaption className="text-xs text-slate-500">
        Realizado dos indiretos por mês de emissão, {monthlyPeriodLabel(months)} (R$ mil). Linha tracejada: orçado por mês (
        {moneyMonthly(indirect.monthlyBudget)}).
      </figcaption>
      <div
        role="region"
        aria-label="Gráfico mensal dos indiretos"
        tabIndex={0}
        className="overflow-x-auto rounded outline-none focus-visible:ring-2 focus-visible:ring-primary-ring"
      >
        <div className="flex flex-col gap-1.5" style={{ minWidth: Math.max(600, months.length * 36) }}>
          <div
            role="img"
            aria-label={`Barras mensais: ${summary}, contra ${thousands(indirect.monthlyBudget)} mil reais orçados por mês`}
            className="relative h-[150px] border-b border-slate-300 pt-[18px]"
          >
            <div className="relative grid h-full items-end gap-1" style={{ ...columns, gridTemplateRows: 'minmax(0, 1fr)' }}>
              {indirect.monthlyBudget > 0 && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-rose-700"
                  style={{ bottom: height(indirect.monthlyBudget) }}
                />
              )}
              {months.map(m => (
                <div
                  key={m.month}
                  title={`${monthYear(m.month)}: R$ ${thousands(m.amount)} mil${m.month === current ? ' (mês parcial)' : ''}`}
                  className={`rounded-t ${m.month === current ? 'bg-brand-300' : 'bg-brand-600'}`}
                  style={{ height: height(m.amount), minHeight: m.amount > 0 ? 2 : 0 }}
                />
              ))}
            </div>
          </div>
          <div aria-hidden className="grid gap-1 text-center text-[11px] leading-tight text-slate-500" style={columns}>
            {months.map(m => (
              <span key={m.month}>
                {chartMonthLabel(m.month, today)}
                {m.month === current ? '*' : ''}
                <br />
                <span className="tabular-nums">{thousands(m.amount)}</span>
              </span>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
}

export function IndirectSection({ report, today }: { report: CostControlReport; today: LocalDate }) {
  const { indirect } = report;
  const [open, setOpen] = useState(false);
  const partial = indirect.monthly.some(m => m.month === today.slice(0, 7));
  const tone = varianceTone(indirect.variance);
  return (
    <section data-tour="custos-indiretos" aria-labelledby="custos-indiretos-titulo" className="panel space-y-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="custos-indiretos-titulo" className="text-base font-bold text-slate-900">
          Indiretos
        </h2>
        <p className="text-xs text-slate-500">
          itens repartidos entre {COST_RULES.indirectMinPackages} ou mais pacotes · tendência pelo tempo
        </p>
      </div>
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr))]">
        <Stat label="Orçado" value={moneyShort(indirect.budget)} />
        <Stat
          label={report.cutDate ? 'Realizado até o corte' : 'Realizado até hoje'}
          value={moneyShort(report.cutDate ? indirect.actualAtCut : indirect.actual)}
          hint={report.cutDate ? `até hoje ${moneyShort(indirect.actual)}` : undefined}
        />
        <Stat label="Comprometido" value={moneyShort(indirect.committed)} />
        <Stat label="Saldo do comprometido" value={balanceMoneyShort(indirect)} hint="comprometido − realizado até hoje" />
        <Stat
          label="Gasto por mês"
          value={moneyMonthly(indirect.monthlyAverage)}
          hint={`orçado por mês ${moneyMonthly(indirect.monthlyBudget)}`}
        />
        <Stat
          label="Tendência"
          value={moneyShort(indirect.forecast)}
          hint={`desvio ${signedMoneyShort(indirect.variance)}`}
          hintClass={TONE_TEXT[tone]}
        />
      </div>
      <MonthlyChart indirect={indirect} today={today} />
      <p className="text-[13px] leading-relaxed text-slate-700">
        {indirectFormula(report, today)}
        {partial && <span className="text-slate-500"> * mês parcial.</span>}
      </p>
      {indirect.lowBurn && (
        <div
          role="status"
          className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-[13px] leading-relaxed text-slate-800"
        >
          <strong className="text-amber-800">Gasto baixo:</strong> {lowBurnText(indirect)}
        </div>
      )}
      <div>
        <button
          type="button"
          className="text-link text-sm"
          aria-expanded={open}
          aria-controls={open ? 'custos-indiretos-detalhe' : undefined}
          onClick={() => setOpen(value => !value)}
        >
          {open ? 'Fechar itens e documentos dos indiretos' : 'Ver itens e documentos dos indiretos'}
        </button>
        {open && (
          <div
            id="custos-indiretos-detalhe"
            className="mt-3 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr))]"
          >
            <ItemsTable items={indirect.items} label="Itens do orçamento dos indiretos" />
            <DocumentsTable documents={indirect.documents} cutDate={report.cutDate} label="Documentos do Sienge dos indiretos" />
          </div>
        )}
      </div>
    </section>
  );
}
