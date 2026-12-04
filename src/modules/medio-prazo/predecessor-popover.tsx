'use client';

import {
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import type { LinkType } from '@/domain/entities';
import { filterLinkOptions, linkedNumbers, linkQuery, toggleLink, type LinkOption } from './predecessor-list';

const WIDTH = 340;
/** Altura aproximada (tipo do vínculo + lista + rodapé), para decidir se abre embaixo ou em cima. */
const HEIGHT = 340;
const TYPES: { type: LinkType; title: string }[] = [
  { type: 'TI', title: 'Término-Início: começa depois que a predecessora termina (padrão)' },
  { type: 'II', title: 'Início-Início: começa junto com a predecessora' },
  { type: 'TT', title: 'Término-Término: termina junto com a predecessora' },
  { type: 'IT', title: 'Início-Término: termina quando a predecessora começa' },
];
// A lista vai para o body; eventos de portal sobem pela árvore React e não podem chegar à grade.
const stop = (event: SyntheticEvent) => event.stopPropagation();

/** O que a grade repassa da tecla apertada no campo da célula: `true` quando a lista tratou. */
export interface PredecessorPopoverHandle {
  key: (event: KeyboardEvent) => boolean;
}

/**
 * Lista suspensa que abre sob a célula Predecessoras da grade do médio prazo (04/12/2026, pedido do
 * Jorge). Como o calendário das datas, o foco fica no campo de texto da célula (o mousedown aqui é
 * cancelado): digitar filtra a lista pelo Id ou pelo nome, e o Esc, o Enter e o Tab da grade seguem
 * iguais. Um clique numa tarefa inclui o Id dela no texto, com o tipo de vínculo escolhido no topo;
 * clicar numa já marcada tira. ↑ e ↓ percorrem a lista e o Enter sobre uma tarefa marcada pelas setas
 * escolhe; sem tarefa marcada, o Enter grava a célula. A lista abre rolada até a linha acima da tarefa,
 * onde costumam estar as predecessoras.
 */
export function PredecessorPopover({
  ref,
  anchor,
  text,
  seeded,
  options,
  self,
  summary,
  label,
  onChange,
}: {
  ref?: Ref<PredecessorPopoverHandle>;
  anchor: RefObject<HTMLElement | null>;
  /** O texto do campo da célula. */
  text: string;
  /** O editor abriu com uma tecla digitada: ela já é busca. */
  seeded?: boolean;
  /** As tarefas que podem ser predecessoras desta (sem ela, as subtarefas dela e os resumos acima). */
  options: LinkOption[];
  /** O Id da própria tarefa, marcado na lista como referência. */
  self: number;
  /** A tarefa é um resumo: TT e IT chegariam ao término dela, o que o cronograma recusa. */
  summary?: boolean;
  label: string;
  onChange: (text: string) => void;
}) {
  const [quiet, setQuiet] = useState<string | null>(seeded ? null : text);
  const [type, setType] = useState<LinkType>('TI');
  const [active, setActive] = useState(-1);
  const query = linkQuery(text, quiet);
  const matches = useMemo(() => filterLinkOptions(options, query), [options, query]);
  const linked = linkedNumbers(text, query);
  const listRef = useRef<HTMLUListElement>(null);
  // A busca mudou: nenhuma tarefa fica marcada pelas setas (ajuste durante o render, sem efeito).
  const [seenQuery, setSeenQuery] = useState(query);
  if (query !== seenQuery) {
    setSeenQuery(query);
    setActive(-1);
  }

  const pick = (option: LinkOption) => {
    const next = toggleLink(text, option.number, summary && type[1] === 'T' ? 'TI' : type, query);
    setQuiet(next);
    setActive(-1);
    onChange(next);
  };
  const move = (to: number) => {
    setActive(to);
    listRef.current?.querySelector(`[data-index="${to}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  useImperativeHandle(ref, () => ({
    key(event) {
      if (event.altKey || event.ctrlKey || event.metaKey) return false;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (matches.length) {
          const step = event.key === 'ArrowDown' ? 1 : -1;
          move(active < 0 ? (step > 0 ? 0 : matches.length - 1) : (active + step + matches.length) % matches.length);
        }
        return true;
      }
      if (event.key === 'Enter' && active >= 0 && matches[active]) {
        event.preventDefault();
        pick(matches[active]);
        return true;
      }
      return false;
    },
  }));

  // Sem busca, a lista abre na altura da tarefa: as predecessoras costumam estar logo acima dela.
  const searching = query !== '';
  const [box, setBox] = useState<CSSProperties | null>(null);
  // A lista só existe depois que a posição é medida (`box`): a rolagem espera por ela.
  const shown = box !== null;
  useLayoutEffect(() => {
    if (searching || !shown) return;
    const list = listRef.current;
    const above = list?.querySelector<HTMLElement>('[data-self]')?.previousElementSibling as HTMLElement | null;
    if (list && above) list.scrollTop = Math.max(0, above.offsetTop - list.clientHeight / 2);
    // Só ao abrir e ao limpar a busca; escolher não pode fazer a lista pular.
  }, [searching, shown]);

  useLayoutEffect(() => {
    const place = () => {
      const rect = anchor.current?.getBoundingClientRect();
      if (!rect) return;
      const below = innerHeight - rect.bottom - 8,
        above = rect.top - 8;
      const up = below < HEIGHT && above > below;
      setBox({
        position: 'fixed',
        left: Math.max(8, Math.min(rect.left, innerWidth - WIDTH - 8)),
        width: WIDTH,
        ...(up ? { bottom: innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      });
    };
    place();
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
    return () => {
      removeEventListener('resize', place);
      removeEventListener('scroll', place, true);
    };
  }, [anchor]);
  if (!box) return null;

  // A própria tarefa aparece no lugar dela, sem clique, para situar a lista (só sem busca).
  const rows: (LinkOption | 'self')[] = [];
  let placed = !!query;
  matches.forEach(option => {
    if (!placed && option.number > self) {
      rows.push('self');
      placed = true;
    }
    rows.push(option);
  });
  if (!placed) rows.push('self');

  return createPortal(
    <div
      role="dialog"
      aria-label={label}
      data-predecessor-popover=""
      style={box}
      // Mantém o foco no campo da célula: sem isso, o clique aqui tiraria o foco e gravaria a célula antes da escolha.
      onMouseDown={e => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      onKeyDown={stop}
      className="z-50 flex select-none flex-col rounded-xl border border-slate-200 bg-white text-xs font-normal text-slate-700 shadow-lg"
    >
      <div className="flex items-center gap-1 border-b border-slate-100 px-2 py-1.5">
        <span className="mr-1 text-[11px] font-semibold text-slate-500">Tipo do vínculo</span>
        {TYPES.map(option => {
          const blocked = !!summary && option.type[1] === 'T';
          return (
            <button
              key={option.type}
              type="button"
              tabIndex={-1}
              aria-pressed={type === option.type}
              disabled={blocked}
              title={blocked ? 'Num resumo só entram Término-Início e Início-Início' : option.title}
              onClick={() => setType(option.type)}
              className={`h-6 rounded-md px-1.5 font-semibold disabled:opacity-30 ${type === option.type ? 'bg-primary text-white' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              {option.type}
            </button>
          );
        })}
      </div>
      <ul ref={listRef} role="listbox" aria-multiselectable aria-label="Tarefas" className="relative max-h-64 overflow-y-auto py-1">
        {rows.map(row => {
          if (row === 'self')
            return (
              <li key="self" data-self="" className="flex items-center gap-2 px-2 py-1 italic text-slate-400">
                <span className="w-8 shrink-0 text-right tabular-nums">{self}</span>
                <span>esta tarefa</span>
              </li>
            );
          const index = matches.indexOf(row);
          const on = linked.has(row.number);
          return (
            <li
              key={row.number}
              role="option"
              aria-selected={on}
              data-index={index}
              onClick={() => pick(row)}
              title={on ? 'Clique para tirar esta predecessora' : `Clique para incluir como predecessora (${type})`}
              className={`flex cursor-pointer items-center gap-2 px-2 py-1 ${index === active ? 'bg-primary-soft' : 'hover:bg-slate-50'}`}
            >
              <span className="w-8 shrink-0 text-right tabular-nums text-slate-400">{row.number}</span>
              <span
                className={`min-w-0 flex-1 truncate ${row.summary ? 'font-semibold text-slate-900' : ''}`}
                style={{ paddingLeft: row.level * 10 }}
              >
                {row.name}
              </span>
              {on && <Check size={13} aria-hidden className="shrink-0 text-primary" />}
            </li>
          );
        })}
        {!matches.length && <li className="px-3 py-2 text-slate-500">Nenhuma tarefa com “{query}”.</li>}
      </ul>
      <p className="border-t border-slate-100 px-2 py-1.5 text-[11px] leading-4 text-slate-500">
        Clique inclui ou tira · digite o Id ou parte do nome para filtrar · ↑ ↓ e Enter escolhem · defasagem: escreva depois do número
        (5II+2 dias)
      </p>
    </div>,
    document.body,
  );
}
