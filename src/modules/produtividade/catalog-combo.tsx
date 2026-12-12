'use client';
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { headcountKey } from '@/domain/headcount';
import { catalogOptions, type CatalogItem, type CatalogOption } from '@/domain/production';

const TEXTS = {
  service: {
    list: 'Serviços da obra',
    show: 'Mostrar os serviços da obra',
    hide: 'Fechar a lista de serviços',
    title: 'Serviços já lançados nesta obra',
    placeholder: 'Escolha ou digite um serviço',
    emptyPlaceholder: 'Reboco, Alvenaria, Aço…',
    isNew: (name: string) => `Usar “${name}” como serviço novo`,
    empty: 'Nenhum serviço lançado nesta obra ainda: digite o nome do serviço.',
    hint: 'Não está na lista? Digite o nome do serviço novo.',
  },
  contractor: {
    list: 'Empreiteiros da obra',
    show: 'Mostrar os empreiteiros da obra',
    hide: 'Fechar a lista de empreiteiros',
    title: 'Empreiteiros já lançados ou cadastrados nesta obra',
    placeholder: 'Escolha ou digite',
    emptyPlaceholder: 'Nome do empreiteiro',
    isNew: (name: string) => `Usar “${name}” como empreiteiro novo`,
    empty: 'Nenhum empreiteiro lançado nem cadastrado nesta obra: digite o nome do empreiteiro.',
    hint: 'Não está na lista? Digite o nome do empreiteiro novo.',
  },
} as const;

/** Campos Serviço e Empreiteiro da Folha do dia (12/12/2026, pedido do usuário: "o serviço deve abrir como
 * lista suspensa; caso não exista, o usuário pode colocar manualmente", e depois "faça o mesmo no
 * empreiteiro"). Abre como lista suspensa com os nomes da obra, em ordem alfabética, e continua aceitando
 * digitar um nome que não está na lista. Clicar no campo ou na seta (ou ↓ / Alt+↓) mostra a lista inteira;
 * digitar filtra, sem acento nem caixa, e oferece no fim "Usar … como … novo". Setas percorrem, Enter
 * escolhe, Esc fecha. Receber o foco sozinho (depois de Lançar ou do lápis da linha) não abre a lista, para
 * não cobrir a tabela. Antes eram `<datalist>`, que só mostravam sugestões depois de começar a digitar. */
export function CatalogCombo({
  kind,
  id,
  value,
  items: names,
  onChange,
  inputRef,
}: {
  kind: keyof typeof TEXTS;
  /** Para o `<label htmlFor>`: o campo não pode ficar dentro do label, senão o clique numa opção da lista
   * vira clique no campo (reabre a lista) e o texto das opções entra no nome do campo. */
  id: string;
  value: string;
  /** Os nomes da obra: serviços com a unidade usual; empreiteiros lançados e cadastrados (`contractorItems`). */
  items: readonly CatalogItem[];
  onChange: (value: string) => void;
  /** O formulário devolve o foco ao Serviço depois de Lançar e do lápis da linha. */
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const text = TEXTS[kind];
  const ownRef = useRef<HTMLInputElement>(null);
  const field = inputRef ?? ownRef;
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  // Enquanto não digita, a lista é a inteira (como num select); depois de digitar, só o que combina.
  const [filtering, setFiltering] = useState(false);
  const [active, setActive] = useState(0);

  const query = filtering ? value : '';
  const items = catalogOptions(names, query);
  const current = Math.min(active, Math.max(items.length - 1, 0));
  const isCurrent = (item: CatalogOption) => !item.isNew && headcountKey(item.name) === headcountKey(value);

  useLayoutEffect(() => {
    if (open) (list.current?.children[current] as HTMLElement | undefined)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, current]);

  const show = () => {
    const all = catalogOptions(names);
    setFiltering(false);
    setActive(Math.max(0, all.findIndex(isCurrent)));
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setFiltering(false);
  };
  const choose = (item: CatalogOption) => {
    onChange(item.name);
    close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return show();
      if (items.length) setActive((current + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length);
    } else if (event.key === 'Enter' && open && items[current]) {
      // Com a lista aberta, o Enter escolhe; fechada, segue para o Lançar do formulário.
      event.preventDefault();
      choose(items[current]);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    }
  };

  return (
    <div className="relative">
      <input
        ref={field}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && items[current] ? `${listId}-${current}` : undefined}
        className="field pr-9"
        autoComplete="off"
        required
        placeholder={names.length ? text.placeholder : text.emptyPlaceholder}
        value={value}
        onClick={() => !open && show()}
        onBlur={close}
        onChange={event => {
          onChange(event.target.value);
          setFiltering(true);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={open ? text.hide : text.show}
        title={text.title}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-lg text-slate-400 hover:text-slate-700"
        // mousedown, e não click: o campo não perde o foco e a lista não fecha e reabre.
        onMouseDown={event => {
          event.preventDefault();
          field.current?.focus();
          if (open) close();
          else show();
        }}
      >
        <ChevronDown size={16} aria-hidden className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 w-full min-w-64 overflow-hidden rounded-lg border border-slate-200 bg-white text-sm shadow-lg">
          <ul
            ref={list}
            id={listId}
            role="listbox"
            aria-label={text.list}
            className={`max-h-72 overflow-auto overscroll-contain ${items.length ? 'py-1' : ''}`}
          >
            {items.map((item, index) => (
              <li
                key={`${item.isNew}:${item.name}`}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === current}
                className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 ${index === current ? 'bg-primary-soft' : ''} ${
                  item.isNew
                    ? `font-semibold text-primary ${index > 0 ? 'border-t border-slate-100' : ''}`
                    : index === current
                      ? 'text-slate-900'
                      : 'text-slate-700'
                }`}
                // mousedown, e não click: o campo perde o foco antes do click e a lista fecharia.
                onMouseDown={event => {
                  event.preventDefault();
                  choose(item);
                }}
                onMouseMove={() => index !== current && setActive(index)}
              >
                <span className="w-4 shrink-0 self-start pt-0.5">
                  {item.isNew ? (
                    <Plus size={14} aria-hidden />
                  ) : (
                    isCurrent(item) && <Check size={14} aria-hidden className="text-primary" />
                  )}
                </span>
                {/* O nome novo quebra a linha em vez de cortar: no celular "Usar … como … novo" não cabia. */}
                <span className={`min-w-0 flex-1 ${item.isNew ? 'break-words' : 'truncate'}`}>
                  {item.isNew ? text.isNew(item.name) : item.name}
                </span>
                {item.unit && <span className="shrink-0 text-xs text-slate-400">{item.unit}</span>}
              </li>
            ))}
          </ul>
          {!names.length && <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">{text.empty}</p>}
          {names.length > 0 && !query.trim() && <p className="border-t border-slate-100 px-3 py-1.5 text-xs text-slate-500">{text.hint}</p>}
        </div>
      )}
    </div>
  );
}
