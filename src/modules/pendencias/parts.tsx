'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { Package } from 'lucide-react';
import {
  NO_TAG_LABEL,
  PENDING_TAGS,
  PENDING_TAG_LABELS,
  PENDING_TAG_NAMES,
  type PendingCard,
  type PendingSignal,
  type PendingTag,
} from '@/domain/pending-board';
import type { LocalDate } from '@/domain/long-term-plan';
import { workPath } from '@/shared/format';
import { PACKAGE_MISSING_LABEL, initials, isLinked, originLabel, progressPercent, signalChip } from './pending-view';

/** "MAT, EQP, MO, SST ou Método": a lista das etiquetas nos textos de ajuda e de erro, na ordem do quadro. */
export const TAG_LIST_TEXT = `${PENDING_TAGS.slice(0, -1)
  .map(tag => PENDING_TAG_LABELS[tag])
  .join(', ')} ou ${PENDING_TAG_LABELS[PENDING_TAGS[PENDING_TAGS.length - 1]]}`;

/** Peças pequenas da lista de pendência, usadas no quadro, no card aberto e no formulário de criação. */

/** Endereço do Quadro de Restrições (aba 1.4 desde 12/11/2026; antes, `vagoes?visao=pendencias`, que ainda
 * redireciona para cá). Com `cardId`, já abre o card (é o link do e-mail). */
export const pendingPath = (workId: string, cardId?: string) =>
  `${workPath(workId, 'restricoes')}${cardId ? `?card=${encodeURIComponent(cardId)}` : ''}`;

const CHIP = 'inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 ring-1 ring-inset';
export const SIGNAL_TONE: Record<PendingSignal, string> = {
  late: 'bg-danger-soft text-rose-800 ring-danger-ring',
  soon: 'bg-warning-soft text-amber-800 ring-warning-ring',
  ok: 'bg-success-soft text-emerald-800 ring-success-ring',
  closed: 'bg-slate-100 text-slate-600 ring-slate-200',
};

export function Chip({ tone, title, children }: { tone: string; title?: string; children: ReactNode }) {
  return (
    <span title={title} className={`${CHIP} ${tone}`}>
      <span className="truncate">{children}</span>
    </span>
  );
}
/** Chip de prazo do card (regra 3): a cor reforça, o texto diz. */
export function SignalChip({ card, today }: { card: PendingCard; today: LocalDate }) {
  const chip = signalChip(card, today);
  return <Chip tone={SIGNAL_TONE[chip.signal]}>{chip.text}</Chip>;
}
/** De onde o card veio (regras 4 e 5). */
export function OriginChip({ card }: { card: PendingCard }) {
  const label = originLabel(card);
  return (
    <Chip
      tone={isLinked(card) ? 'bg-primary-soft text-primary-ink ring-primary-ring' : 'bg-slate-100 text-slate-600 ring-slate-200'}
      title={label}
    >
      {label}
    </Chip>
  );
}

/** Uma cor por etiqueta (01/12/2026), longe das cores do prazo (vermelho, amarelo, verde): a etiqueta diz
 * o tipo da restrição, não a urgência. O texto sempre acompanha a cor. */
export const TAG_TONE: Record<PendingTag, string> = {
  mat: 'bg-sky-50 text-sky-800 ring-sky-200',
  // 09/12/2026 (central de compras): equipamento, cor própria, longe das de MAT e MO.
  eqp: 'bg-fuchsia-50 text-fuchsia-800 ring-fuchsia-200',
  mo: 'bg-violet-50 text-violet-800 ring-violet-200',
  sst: 'bg-orange-50 text-orange-800 ring-orange-200',
  metodo: 'bg-teal-50 text-teal-800 ring-teal-200',
};
/** A mesma cor, cheia: o botão escolhido no seletor e o ligado no filtro (texto branco com contraste AA). */
export const TAG_SOLID: Record<PendingTag, string> = {
  mat: 'bg-sky-700 text-white ring-sky-700',
  eqp: 'bg-fuchsia-700 text-white ring-fuchsia-700',
  mo: 'bg-violet-700 text-white ring-violet-700',
  sst: 'bg-orange-700 text-white ring-orange-700',
  metodo: 'bg-teal-700 text-white ring-teal-700',
};
const NO_TAG_TONE = 'bg-white italic text-slate-500 ring-slate-300';

/** Etiqueta do card; o card antigo, sem ela, mostra "Sem etiqueta" para alguém escolher. */
export function TagChip({ tag }: { tag?: PendingTag }) {
  if (!tag)
    return (
      <Chip tone={NO_TAG_TONE} title={`Card criado antes da etiqueta: abra o card e escolha ${TAG_LIST_TEXT}`}>
        {NO_TAG_LABEL}
      </Chip>
    );
  return (
    <Chip tone={TAG_TONE[tag]} title={`Etiqueta: ${PENDING_TAG_NAMES[tag]}`}>
      {PENDING_TAG_LABELS[tag]}
    </Chip>
  );
}

/** Pacote de compra do card (09/12/2026, central de compras, regra 12): chip neutro ao lado da etiqueta, com
 * o nome do pacote; o que saiu do cadastro aparece como "pacote excluído". Sem pacote, nada. */
export function PackageChip({ name }: { name?: string }) {
  if (!name) return null;
  const missing = name === PACKAGE_MISSING_LABEL;
  return (
    <Chip
      tone={missing ? 'bg-white italic text-slate-500 ring-slate-300' : 'bg-slate-100 text-slate-700 ring-slate-300'}
      title={missing ? 'O pacote de compra deste card saiu do cadastro' : `Pacote de compra: ${name}`}
    >
      {/* O Chip embrulha o conteúdo num único span truncado: o ícone vai em linha, com respiro à direita. */}
      <Package size={11} aria-hidden className="mr-1 inline align-[-1px]" />
      <span className="sr-only">Pacote de compra: </span>
      {name}
    </Chip>
  );
}

/** Escolha da etiqueta (uma das cinco), no formulário de criação e no card aberto. Sem valor, nenhuma
 * fica marcada: no formulário a pessoa precisa escolher; no card antigo, a primeira escolha grava. */
export function TagPicker({
  value,
  onChange,
  disabled = false,
  label = 'Etiqueta',
}: {
  value?: PendingTag;
  onChange: (tag: PendingTag) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {PENDING_TAGS.map(tag => {
        const checked = value === tag;
        return (
          <button
            key={tag}
            type="button"
            role="radio"
            aria-checked={checked}
            title={PENDING_TAG_NAMES[tag]}
            disabled={disabled}
            onClick={() => {
              if (!checked) onChange(tag);
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition disabled:opacity-60 ${
              checked ? TAG_SOLID[tag] : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'
            }`}
          >
            {PENDING_TAG_LABELS[tag]}
            <span className="sr-only"> ({PENDING_TAG_NAMES[tag]})</span>
          </button>
        );
      })}
    </div>
  );
}

export function Avatar({ name, size = 'sm' }: { name: string; size?: 'sm' | 'md' }) {
  return (
    <span
      title={name}
      className={`inline-grid shrink-0 place-items-center rounded-full bg-primary-soft font-bold text-primary-strong ring-1 ring-primary-ring ${size === 'md' ? 'h-7 w-7 text-[11px]' : 'h-6 w-6 text-[10px]'}`}
    >
      <span aria-hidden>{initials(name)}</span>
      <span className="sr-only">{name}</span>
    </span>
  );
}

export function ProgressBar({ done, total, label }: { done: number; total: number; label: string }) {
  const percent = progressPercent(done, total);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1.5 overflow-hidden rounded-full bg-slate-100"
    >
      <div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${percent}%` }} />
    </div>
  );
}

const WIDTHS = { sm: 'w-[min(26rem,94vw)]', md: 'w-[min(34rem,94vw)]', xl: 'w-[min(68rem,96vw)]' } as const;

/** Diálogo modal nativo (`<dialog>`), como os das abas 5 e 6: foco preso, Esc fecha, fundo escurecido.
 * Existe enquanto está montado: quem abre monta, quem fecha desmonta. `busy` segura o Esc no meio de
 * uma gravação. */
export function Modal({
  onClose,
  labelledBy,
  busy = false,
  width = 'md',
  children,
}: {
  onClose: () => void;
  labelledBy: string;
  busy?: boolean;
  width?: keyof typeof WIDTHS;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      // O React repassa `cancel`/`close` de um <dialog> interno para estes handlers; só reage ao próprio.
      onCancel={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClose={event => {
        if (event.target === event.currentTarget) onClose();
      }}
      aria-labelledby={labelledBy}
      className={`custom-scrollbar m-auto max-h-[92dvh] ${WIDTHS[width]} overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/55`}
    >
      {children}
    </dialog>
  );
}
