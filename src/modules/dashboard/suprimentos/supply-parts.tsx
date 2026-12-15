import type { CSSProperties } from 'react';
import {
  INTERNAL_STEP_LABELS,
  INTERNAL_STEPS,
  SUPPLY_KIND_LABELS,
  SUPPLY_KIND_TAGS,
  SUPPLY_SITUATION_LABELS,
  type InternalStep,
  type SupplyKind,
  type SupplySituation,
} from '@/domain/supply';
import { FALLBACK_WORK_COLOR } from './supply-view';

/** Peças pequenas da aba Suprimentos, usadas no cronograma, na lista e na janela da contratação: o chip da situação
 * (regra 12; o texto diz, a cor só ajuda a achar), a etiqueta do tipo, o selo "cotar junto", a sigla da obra na cor
 * dela e os tons das faixas. */

export const CHIP = 'inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold leading-4 ring-1 ring-inset';

const SITUATION_TONE: Record<SupplySituation, string> = {
  atrasada: 'bg-danger-soft text-rose-800 ring-danger-ring',
  urgente: 'bg-warning-soft text-amber-800 ring-warning-ring',
  proximos_90: 'bg-sky-50 text-[#1f5fae] ring-primary-ring',
  programada: 'bg-slate-100 text-slate-600 ring-slate-200',
  andamento: 'bg-primary-soft text-primary-ink ring-primary-ring',
  contratada: 'bg-success-soft text-emerald-800 ring-success-ring',
  iniciado: 'bg-white text-slate-500 ring-slate-200',
  sem_data: 'bg-yellow-100 text-yellow-800 ring-yellow-300',
};
export function SituationChip({ situation, text }: { situation: SupplySituation; text?: string }) {
  return <span className={`${CHIP} ${SITUATION_TONE[situation]}`}>{text ?? SUPPLY_SITUATION_LABELS[situation]}</span>;
}

const KIND_TONE: Record<SupplyKind, string> = {
  mat: 'bg-sky-50 text-sky-800 ring-sky-200',
  eqp: 'bg-yellow-100 text-yellow-900 ring-yellow-300',
  mo: 'bg-violet-50 text-violet-800 ring-violet-200',
};
export function KindTag({ kind }: { kind: SupplyKind }) {
  return (
    <span className={`${CHIP} ${KIND_TONE[kind]}`} title={SUPPLY_KIND_LABELS[kind]}>
      {SUPPLY_KIND_TAGS[kind]}
      <span className="sr-only"> ({SUPPLY_KIND_LABELS[kind]})</span>
    </span>
  );
}

export function TogetherBadge({ title }: { title?: string }) {
  return (
    <span className={`${CHIP} bg-primary-soft text-primary-ink ring-primary-ring`} title={title}>
      cotar junto
    </span>
  );
}

export function WorkChip({ code, name, color }: { code: string; name: string; color?: string }) {
  return (
    <span
      title={name}
      className="inline-block shrink-0 rounded-[5px] px-1.5 text-[11px] font-bold leading-[18px] text-white"
      style={{ backgroundColor: color ?? FALLBACK_WORK_COLOR }}
    >
      {code || name}
    </span>
  );
}

/** Tom de cada etapa interna: a cor da obra do mais escuro (EAP) ao mais claro (contrato), com um fio branco entre as
 * etapas. O fornecedor fica bem mais claro, com borda (riscado quando a confirmar), e o consumo é um traço fino. */
export const STEP_MIX: Record<InternalStep, number> = { eap: 100, alcada1: 84, cotacao: 68, alcada2: 54, contrato: 42 };
export const mix = (color: string, percent: number) => (percent >= 100 ? color : `color-mix(in srgb, ${color} ${percent}%, white)`);
export const stepStyle = (color: string, step: InternalStep): CSSProperties => ({ backgroundColor: mix(color, STEP_MIX[step]) });
export function supplierStyle(color: string, confirmed: boolean): CSSProperties {
  return confirmed
    ? { backgroundColor: mix(color, 30), borderColor: mix(color, 60) }
    : {
        backgroundColor: 'white',
        borderColor: mix(color, 60),
        backgroundImage: `repeating-linear-gradient(135deg, ${mix(color, 45)} 0 3px, white 3px 6px)`,
      };
}
export const consumptionStyle = (color: string): CSSProperties => ({ backgroundColor: mix(color, 55) });

/** Cor neutra das amostras da legenda (a legenda vale para todas as obras). */
export const LEGEND_COLOR = '#2f4a61';

export function GanttLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
      <span className="inline-flex items-center gap-2">
        <span aria-hidden className="inline-flex h-3 overflow-hidden rounded-l-[3px]">
          {INTERNAL_STEPS.map(step => (
            <span key={step} className="h-3 w-3 border-r border-white last:border-r-0" style={stepStyle(LEGEND_COLOR, step)} />
          ))}
        </span>
        Etapas internas: {INTERNAL_STEPS.map(step => INTERNAL_STEP_LABELS[step]).join(', ')}
      </span>
      <span className="inline-flex items-center gap-2">
        <span aria-hidden className="inline-block h-3 w-8 border" style={supplierStyle(LEGEND_COLOR, false)} />
        Fornecedor, da assinatura à necessidade (riscado = prazo a confirmar)
      </span>
      <span className="inline-flex items-center gap-2">
        <span
          aria-hidden
          className="inline-block h-2.5 w-2.5 rotate-45 border-2 border-white"
          style={{ backgroundColor: LEGEND_COLOR, boxShadow: `0 0 0 1px ${LEGEND_COLOR}` }}
        />
        Necessidade em obra
      </span>
      <span className="inline-flex items-center gap-2">
        <span aria-hidden className="inline-block h-[3px] w-8 rounded-sm" style={consumptionStyle(LEGEND_COLOR)} />
        Consumo, do 1º ao último bloco
      </span>
      <span className="inline-flex items-center gap-2">
        <span aria-hidden className="inline-block h-3 w-0.5 bg-amber-700" />
        Hoje
      </span>
    </div>
  );
}
