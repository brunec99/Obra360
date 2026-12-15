import type { CSSProperties } from 'react';
import { INTERNAL_STEP_LABELS, SUPPLY_SITUATION_LABELS, type SupplyRow } from '@/domain/supply';
import type { LocalDate } from '@/domain/long-term-plan';
import { formatDate } from '@/shared/format';
import { consumptionStyle, GanttLegend, KindTag, SituationChip, stepStyle, supplierStyle, TogetherBadge, WorkChip } from './supply-parts';
import {
  daysText,
  FALLBACK_WORK_COLOR,
  GANTT_TIMELINE_MIN_PX,
  laneBars,
  monthTicks,
  rangePct,
  situationShort,
  type SupplyGroup,
  type SupplyRange,
} from './supply-view';

/** Cronograma de suprimentos por insumo (Tela 1 do modelo, visão "Cronograma"). Um grupo por insumo (nome, tipo,
 * "cotar junto" e antecedência) e, dentro dele, uma faixa por contratação: a sigla da obra na cor dela e a frente; as
 * cinco etapas internas em sequência (EAP, 1ª alçada, cotação, 2ª alçada, contrato), o fornecedor da assinatura à
 * necessidade (riscado quando o prazo é a confirmar), a marca da necessidade em obra e o consumo até o fim do último
 * bloco. A linha âmbar é hoje. O que sai da janela é recortado, com "‹" ou "›" na ponta.
 *
 * Cada faixa é um botão (clique, Enter ou espaço abrem a contratação). O quadro rola de lado dentro dele mesmo; a
 * coluna dos nomes fica presa à esquerda, então a página não ganha rolagem lateral no celular. */

const NAME_COL = '[--gantt-name:13rem] sm:[--gantt-name:16rem]';
const ROW_GRID = 'grid grid-cols-[var(--gantt-name)_minmax(0,1fr)]';
/** Posição horizontal na área das faixas, para o que mora no corpo inteiro (linha de hoje). */
const timelineLeft = (pct: number) => `calc(var(--gantt-name) + (100% - var(--gantt-name)) * ${pct / 100})`;

export function SupplyGantt({
  groups,
  range,
  today,
  colors,
  onOpen,
}: {
  groups: readonly SupplyGroup[];
  range: SupplyRange;
  today: LocalDate;
  colors: ReadonlyMap<string, string>;
  onOpen: (key: string) => void;
}) {
  const ticks = monthTicks(range);
  const todayPct = today >= range.from && today < range.to ? rangePct(range, today) : undefined;
  return (
    <div className="space-y-3">
      <div
        data-tour="suprimentos-gantt"
        role="region"
        aria-label="Cronograma por insumo"
        tabIndex={0}
        className="custom-scrollbar overflow-x-auto rounded-xl border border-slate-200 bg-white focus-visible:outline-2 focus-visible:outline-primary"
      >
        <div
          className={`relative isolate pr-8 ${NAME_COL}`}
          style={{ minWidth: `calc(var(--gantt-name) + ${GANTT_TIMELINE_MIN_PX}px + 2rem)` } as CSSProperties}
        >
          <div className={`${ROW_GRID} border-b border-slate-300`}>
            <span className="sticky left-0 z-20 flex items-end bg-white px-2.5 pb-1.5 text-[11px] font-bold text-slate-500">
              Insumo · obra · situação
            </span>
            <span aria-hidden className="relative block h-10">
              {ticks.map(tick => (
                <span
                  key={tick.date}
                  className={`absolute inset-y-0 border-l ${tick.january ? 'border-slate-300' : 'border-slate-100'}`}
                  style={{ left: `${tick.left}%`, width: `${tick.width}%` }}
                >
                  {tick.year && (
                    <span className="absolute left-px top-0.5 z-[1] whitespace-nowrap bg-white px-[3px] text-[11px] font-bold text-slate-700">
                      {tick.year}
                    </span>
                  )}
                  {tick.label && (
                    <span className="absolute bottom-1 left-px z-[1] whitespace-nowrap bg-white px-[3px] text-[11px] text-slate-500">
                      {tick.label}
                    </span>
                  )}
                </span>
              ))}
            </span>
          </div>
          <div className="relative">
            <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0" style={{ left: 'var(--gantt-name)' }}>
              {ticks.map(tick => (
                <span
                  key={tick.date}
                  className={`absolute inset-y-0 border-l ${tick.january ? 'border-slate-200' : 'border-slate-100'}`}
                  style={{ left: `${tick.left}%` }}
                />
              ))}
            </div>
            <div className={ROW_GRID} aria-hidden>
              <span className="sticky left-0 z-20 bg-white" />
              <span className="relative block h-5">
                {todayPct !== undefined && (
                  <span
                    className="absolute top-0.5 z-10 ml-1 whitespace-nowrap rounded bg-white px-1 text-[10.5px] font-bold text-amber-800"
                    style={{ left: `${todayPct}%` }}
                  >
                    hoje
                  </span>
                )}
              </span>
            </div>
            {groups.map(group => (
              <div key={group.itemId} role="group" aria-label={group.itemName}>
                <div className="border-t border-slate-100 px-2.5 pb-0.5 pt-2">
                  <span className="sticky left-2.5 z-20 inline-flex max-w-[calc(100vw-3rem)] flex-wrap items-center gap-1.5 rounded bg-white/90 pr-1">
                    <b className="text-[13px] font-semibold text-slate-900">{group.itemName}</b>
                    <KindTag kind={group.kind} />
                    {group.together && <TogetherBadge title="O mesmo insumo em outra obra com começar até a até 60 dias" />}
                    {group.leadText && <span className="text-[11.5px] text-slate-500">{group.leadText}</span>}
                  </span>
                </div>
                {group.rows.map(row => (
                  <Lane key={row.key} row={row} range={range} color={colors.get(row.workId) ?? FALLBACK_WORK_COLOR} onOpen={onOpen} />
                ))}
              </div>
            ))}
            {todayPct !== undefined && (
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-px bg-amber-700"
                style={{ left: timelineLeft(todayPct) }}
              />
            )}
          </div>
        </div>
      </div>
      <GanttLegend />
    </div>
  );
}

function Lane({ row, range, color, onOpen }: { row: SupplyRow; range: SupplyRange; color: string; onOpen: (key: string) => void }) {
  const bars = laneBars(row, range);
  const where = row.front || row.workName;
  const label = [
    row.itemName,
    row.front,
    row.workName,
    row.start ? `começar até ${formatDate(row.start)}${row.daysToStart !== undefined ? ` (${daysText(row.daysToStart)})` : ''}` : '',
    row.need ? `necessidade em obra ${formatDate(row.need)}` : '',
    SUPPLY_SITUATION_LABELS[row.situation],
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <button
      type="button"
      onClick={() => onOpen(row.key)}
      aria-label={`${label}. Abrir a contratação`}
      className={`group ${ROW_GRID} w-full cursor-pointer text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary`}
    >
      <span className="sticky left-0 z-20 flex min-w-0 items-center gap-1.5 bg-white py-1 pl-4 pr-2 text-xs group-hover:bg-slate-50">
        <WorkChip code={row.workCode} name={row.workName} color={color} />
        <span className="min-w-0 flex-1 truncate text-slate-600" title={where}>
          {where}
        </span>
        <SituationChip situation={row.situation} text={situationShort(row)} />
      </span>
      <span className="relative block h-[30px] group-hover:bg-sky-50/60">
        {bars.consumption && (
          <span
            className="absolute top-[14px] h-[3px] rounded-sm"
            title={`Consumo: ${formatDate(bars.consumption.from)} a ${formatDate(bars.consumption.to)}`}
            style={{ left: `${bars.consumption.left}%`, width: `${bars.consumption.width}%`, minWidth: 2, ...consumptionStyle(color) }}
          />
        )}
        {bars.steps.map((step, index) => (
          <span
            key={step.step}
            className={`absolute top-2 h-3.5 border-r border-white/85 ${index === 0 && !bars.clippedStart ? 'rounded-l-[3px]' : ''}`}
            title={`${INTERNAL_STEP_LABELS[step.step]}: ${formatDate(step.from)} a ${formatDate(step.to)} (${step.days} d.u.)`}
            style={{ left: `${step.left}%`, width: `${step.width}%`, minWidth: 2, ...stepStyle(color, step.step) }}
          />
        ))}
        {bars.supplier && (
          <span
            className="absolute top-2 h-3.5 border border-l-0"
            title={`Fornecedor: ${formatDate(bars.supplier.from)} a ${formatDate(bars.supplier.to)}${bars.supplier.confirmed ? '' : ' (prazo a confirmar)'}`}
            style={{
              left: `${bars.supplier.left}%`,
              width: `${bars.supplier.width}%`,
              minWidth: 2,
              ...supplierStyle(color, bars.supplier.confirmed),
            }}
          />
        )}
        {bars.need !== undefined && (
          <span
            className="absolute top-[9px] h-3 w-3 -translate-x-1.5 rotate-45 border-2 border-white"
            title={`Necessidade em obra: ${formatDate(row.need!)}`}
            style={{ left: `${bars.need}%`, backgroundColor: color, boxShadow: `0 0 0 1px ${color}` }}
          />
        )}
        {bars.clippedStart && (
          <span className="absolute left-0 top-1.5 rounded-r bg-white/90 px-0.5 text-xs font-bold leading-none text-slate-500">‹</span>
        )}
        {bars.clippedEnd && (
          <span className="absolute right-0 top-1.5 rounded-l bg-white/90 px-0.5 text-xs font-bold leading-none text-slate-500">›</span>
        )}
      </span>
    </button>
  );
}
