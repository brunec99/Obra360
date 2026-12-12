'use client';
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { headcountKey, nameOptions, type NameChoice, type NameOption } from '@/domain/headcount';

/** Os textos de cada campo: o que a lista é e como se chama um nome novo nela. */
export interface NameComboTexts {
  /** Nome da lista, para o leitor de tela ("Serviços da obra"). */
  list: string;
  /** Rótulos da seta, fechada e aberta. */
  show: string;
  hide: string;
  /** Dica da seta: de onde vêm os nomes. */
  title: string;
  /** A linha do fim, para o texto digitado que não está na lista. */
  isNew: (name: string) => string;
  /** Rodapé com a lista vazia. */
  empty: string;
  /** Rodapé enquanto nada foi digitado: a obra não percebia que digitar cria um nome novo (lição do curto prazo,
   * 11/10/2026). */
  hint: string;
}

/** Campo de texto que abre como lista suspensa e continua aceitando um nome que não está na lista (12/12/2026,
 * pedidos do usuário: Serviço e Empreiteiro da produtividade, depois Empresa e Função da lista de presença do
 * histograma). Antes eram `<datalist>`, que só mostravam sugestões depois de começar a digitar.
 *
 * Clicar no campo ou na seta (ou ↓ / Alt+↓) mostra a lista inteira, em ordem alfabética, com o valor atual
 * marcado; digitar filtra, sem acento nem caixa, e oferece no fim "Usar … como … novo". Setas percorrem, Enter
 * escolhe, Esc fecha. Receber o foco sozinho (depois de um envio, por exemplo) não abre a lista, para não
 * cobrir a tela. Perto da borda direita (a função de cada linha da lista de presença, no celular), a lista
 * abre alinhada pela direita do campo.
 *
 * O campo não pode ficar dentro de um `<label>`: o clique numa opção viraria clique no campo (reabrindo a
 * lista) e o texto das opções entraria no nome do campo. Use `id` com `<label htmlFor>` ou `ariaLabel`. */
export function NameCombo({
  id,
  ariaLabel,
  value,
  choices,
  texts,
  onChange,
  onCommit,
  inputRef,
  placeholder,
  required,
  maxLength,
  size = 'md',
  className = '',
  inputClassName = '',
}: {
  id?: string;
  ariaLabel?: string;
  value: string;
  choices: readonly NameChoice[];
  texts: NameComboTexts;
  /** A cada tecla e ao escolher uma opção. */
  onChange: (value: string) => void;
  /** Para o campo que grava sozinho (a função da linha da lista de presença): chamado ao escolher uma opção,
   * ao sair do campo e no Enter com a lista fechada, com o valor do campo. Sem ele, o Enter com a lista
   * fechada segue para o envio do formulário. */
  onCommit?: (value: string) => void;
  /** Quem devolve o foco ao campo por fora (o formulário da produtividade, depois de Lançar). */
  inputRef?: RefObject<HTMLInputElement | null>;
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
  /** `sm`: o campo compacto dentro de uma linha de lista. */
  size?: 'md' | 'sm';
  /** Largura do campo (o contêiner). */
  className?: string;
  /** Acréscimo às classes do campo, para casar com os vizinhos (a altura do formulário do avulso). */
  inputClassName?: string;
}) {
  const ownRef = useRef<HTMLInputElement>(null);
  const field = inputRef ?? ownRef;
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  // Enquanto não digita, a lista é a inteira (como num select); depois de digitar, só o que combina.
  const [filtering, setFiltering] = useState(false);
  const [active, setActive] = useState(0);

  const query = filtering ? value : '';
  const items = nameOptions(choices, query);
  const current = Math.min(active, Math.max(items.length - 1, 0));
  const isCurrent = (item: NameOption) => !item.isNew && headcountKey(item.name) === headcountKey(value);
  const small = size === 'sm';

  useLayoutEffect(() => {
    if (open) (list.current?.children[current] as HTMLElement | undefined)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, current]);

  const reveal = () => {
    const rect = field.current?.getBoundingClientRect();
    // 256 px é a largura mínima da lista (min-w-64).
    setAlignRight(!!rect && rect.left + 256 > window.innerWidth - 8);
    setOpen(true);
  };
  const show = () => {
    setFiltering(false);
    setActive(Math.max(0, nameOptions(choices).findIndex(isCurrent)));
    reveal();
  };
  const close = () => {
    setOpen(false);
    setFiltering(false);
  };
  const choose = (item: NameOption) => {
    onChange(item.name);
    close();
    onCommit?.(item.name);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return show();
      if (items.length) setActive((current + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length);
    } else if (event.key === 'Enter' && open && items[current]) {
      // Com a lista aberta, o Enter escolhe; fechada, segue para o envio do formulário (ou grava, com onCommit).
      event.preventDefault();
      choose(items[current]);
    } else if (event.key === 'Enter' && onCommit) {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    }
  };

  return (
    <div className={`relative ${className}`}>
      <input
        ref={field}
        id={id}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && items[current] ? `${listId}-${current}` : undefined}
        className={`${small ? 'field py-1 pl-2 pr-7 text-xs' : 'field pr-9'} ${inputClassName}`}
        autoComplete="off"
        required={required}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        onClick={() => !open && show()}
        onBlur={() => {
          close();
          onCommit?.(value);
        }}
        onChange={event => {
          onChange(event.target.value);
          setFiltering(true);
          setActive(0);
          if (!open) reveal();
        }}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={open ? texts.hide : texts.show}
        title={texts.title}
        className={`absolute inset-y-0 right-0 flex items-center justify-center rounded-r-lg text-slate-400 hover:text-slate-700 ${small ? 'w-7' : 'w-9'}`}
        // mousedown, e não click: o campo não perde o foco e a lista não fecha e reabre.
        onMouseDown={event => {
          event.preventDefault();
          field.current?.focus();
          if (open) close();
          else show();
        }}
      >
        <ChevronDown size={small ? 14 : 16} aria-hidden className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div
          className={`absolute top-full z-30 mt-1 w-full min-w-64 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg ${
            alignRight ? 'right-0' : 'left-0'
          } ${small ? 'text-xs' : 'text-sm'}`}
        >
          <ul
            ref={list}
            id={listId}
            role="listbox"
            aria-label={texts.list}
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
                  {item.isNew ? texts.isNew(item.name) : item.name}
                </span>
                {item.hint && <span className="shrink-0 text-xs text-slate-400">{item.hint}</span>}
              </li>
            ))}
          </ul>
          {!choices.length && <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">{texts.empty}</p>}
          {choices.length > 0 && !query.trim() && (
            <p className="border-t border-slate-100 px-3 py-1.5 text-xs text-slate-500">{texts.hint}</p>
          )}
        </div>
      )}
    </div>
  );
}
