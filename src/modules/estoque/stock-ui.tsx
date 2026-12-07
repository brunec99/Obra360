'use client';
import { useCallback, useState } from 'react';
import {
  STOCK_STATUS_LABEL,
  daysBetween,
  formatStockMoney,
  formatStockQuantity,
  stockDay,
  type StockLocal,
  type StockMovement,
  type StockMovementKind,
  type StockStatus,
} from '@/domain/stock';
import { useToast } from '@/modules/layout/toast';
import { formatDate } from '@/shared/format';
import type { StockExecute, StockView } from './api';

/** Peças comuns às visões da aba 2.5, Estoque: o alternador, o selo de situação, a leitura de números
 * digitados em pt-BR, os textos de uma movimentação e o `run()` que grava e avisa. Nenhuma conta de
 * estoque mora aqui: saldo, custo médio e análises vêm de `@/domain/stock`. */

export interface StockViewProps {
  workId: string;
  data: StockView;
  execute: StockExecute;
  /** Hoje no fuso da obra (AAAA-MM-DD). */
  today: string;
  /** Nome de quem registrou, pelo cadastro de pessoas do planejamento. */
  userName: (profileId: string) => string;
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  tourId,
}: {
  label: string;
  value: T | null;
  /** `tour`: o `data-tour` do botão da opção, para o passo do tour que aponta uma visão só. */
  options: readonly { id: T; label: string; tour?: string }[];
  onChange: (value: T) => void;
  tourId?: string;
}) {
  return (
    <div role="group" aria-label={label} data-tour={tourId} className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
      {options.map(option => (
        <button
          key={option.id}
          type="button"
          data-tour={option.tour}
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors ${value === option.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

const BADGE = 'inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums';
export const BADGE_TONE = {
  good: `${BADGE} border-success-ring bg-success-soft text-emerald-700`,
  warning: `${BADGE} border-warning-ring bg-warning-soft text-amber-800`,
  danger: `${BADGE} border-danger-ring bg-danger-soft text-rose-800`,
  neutral: `${BADGE} border-slate-200 bg-slate-100 text-slate-600`,
} as const;
const STATUS_TONE: Record<StockStatus, keyof typeof BADGE_TONE> = { ok: 'good', low: 'warning', zero: 'danger', negative: 'danger' };

/** A situação do insumo: o texto diz tudo, a cor só reforça. */
export function StockStatusBadge({ status }: { status: StockStatus }) {
  return <span className={BADGE_TONE[STATUS_TONE[status]]}>{STOCK_STATUS_LABEL[status]}</span>;
}

/** Número digitado como no Brasil ("1.234,5", "0,75", "12"). Vazio devolve `null`; texto que não é
 * número devolve `NaN`. Sem vírgula, o ponto só é milhar quando separa grupos de três ("1.234"). */
export function parseStockNumber(text: string): number | null {
  const clean = text.replace(/\s/g, '');
  if (!clean) return null;
  if (!/^-?[\d.,]+$/.test(clean)) return Number.NaN;
  const normalized = clean.includes(',')
    ? clean.replace(/\./g, '').replace(',', '.')
    : /^-?\d{1,3}(\.\d{3})+$/.test(clean)
      ? clean.replace(/\./g, '')
      : clean;
  return Number(normalized);
}

export const KIND_LABEL: Record<StockMovementKind, string> = { in: 'Entrada', out: 'Saída', adjust: 'Ajuste' };
export const KIND_TONE: Record<StockMovementKind, string> = { in: 'text-emerald-700', out: 'text-amber-800', adjust: 'text-slate-600' };

/** Quantidade de uma movimentação: positiva na entrada e na saída; com sinal no ajuste. */
export const movementQuantity = (move: StockMovement) =>
  move.kind === 'adjust'
    ? `${move.quantity > 0 ? '+' : move.quantity < 0 ? '−' : ''}${formatStockQuantity(Math.abs(move.quantity))}`
    : formatStockQuantity(move.quantity);

const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
/** "hoje 09:12", "ontem 15:30", "27/11 10:05"; com o ano quando não é o corrente. */
export function formatStockWhen(iso: string, today: string): string {
  const day = stockDay(iso);
  const distance = daysBetween(day, today);
  const label =
    distance === 0
      ? 'hoje'
      : distance === 1
        ? 'ontem'
        : day.slice(0, 4) === today.slice(0, 4)
          ? `${day.slice(8, 10)}/${day.slice(5, 7)}`
          : formatDate(day);
  return `${label} ${TIME.format(new Date(iso))}`;
}
export const stockTime = (iso: string) => TIME.format(new Date(iso));

/** Quando foi a movimentação. O Sienge informa só a data: movimento de lá sai sem hora ("hoje", "27/11"). */
export function movementWhen(move: StockMovement, today: string): string {
  if (move.source !== 'sienge') return formatStockWhen(move.movedAt, today);
  const day = stockDay(move.movedAt);
  const distance = daysBetween(day, today);
  if (distance === 0) return 'hoje';
  if (distance === 1) return 'ontem';
  return day.slice(0, 4) === today.slice(0, 4) ? `${day.slice(8, 10)}/${day.slice(5, 7)}` : formatDate(day);
}

/** "às 14:05" quando foi hoje; "ontem 14:05" ou "27/11 14:05" quando não. Para "Lido do Sienge …". */
export const stockReadWhen = (iso: string, today: string) =>
  stockDay(iso) === today ? `às ${stockTime(iso)}` : `em ${formatStockWhen(iso, today)}`;

/** O detalhe de uma movimentação numa frase. Do Sienge: o tipo de movimento, o documento com o fornecedor
 * e o detalhe do insumo. Bipada: quem retirou e onde, na saída; nota e preço, na entrada; a observação,
 * sempre que houver. */
export function movementDetail(move: StockMovement, locals: readonly StockLocal[]): string {
  if (move.source === 'sienge') return [move.typeLabel, move.document, move.note].filter(Boolean).join(' · ') || 'Sem detalhe no Sienge';
  const parts: string[] = [];
  if (move.kind === 'out') {
    parts.push(move.contractor ? `Retirou: ${move.contractor}` : 'Sem empreiteiro');
    const local = move.localId ? locals.find(l => l.id === move.localId)?.name : undefined;
    if (local) parts.push(local);
  } else if (move.kind === 'in') {
    if (move.document) parts.push(move.document);
    parts.push(move.unitPrice !== null ? `${formatStockMoney(move.unitPrice)} por unidade` : 'Sem preço');
  } else {
    parts.push('Contagem do almoxarifado');
    if (move.unitPrice !== null) parts.push(`custo médio definido em ${formatStockMoney(move.unitPrice)}`);
  }
  if (move.note) parts.push(move.note);
  return parts.join(' · ');
}

/** Grava e avisa: devolve `true` quando deu certo. O erro do servidor já vem em frase pronta. */
export function useStockRun() {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (action: () => Promise<unknown>, done?: string) => {
      setBusy(true);
      try {
        await action();
        if (done) toast({ title: done });
        return true;
      } catch (error) {
        toast({ title: 'Não foi possível gravar', description: error instanceof Error ? error.message : undefined, tone: 'danger' });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return { busy, run };
}

export const FIELD_LABEL = 'mb-1 block text-xs font-semibold text-slate-500';
