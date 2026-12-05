'use client';
import { useState } from 'react';
import { ChevronDown, ChevronRight, Filter, Search } from 'lucide-react';

export interface FilterChoice {
  group: string;
  storey: string;
  text: string;
}

/**
 * Filtro por tipo de elemento nas disciplinas ligadas: grupo (Pilar, Parede, Tubulação…), pavimento e um texto
 * procurado no nome e no tipo ("circular", "bomba", "luva"). O resultado vira a seleção, com o resumo à direita;
 * com "Mostrar só o resultado", o resto do modelo some até limpar.
 */
export function FilterPanel({
  open,
  onToggle,
  groups,
  storeys,
  disabled,
  busy,
  onApply,
}: {
  open: boolean;
  onToggle: () => void;
  groups: [string, number][];
  storeys: string[];
  disabled: boolean;
  busy: boolean;
  onApply: (choice: FilterChoice, isolate: boolean) => void;
}) {
  const [choice, setChoice] = useState<FilterChoice>({ group: '', storey: '', text: '' });
  const [isolate, setIsolate] = useState(true);
  const empty = !choice.group && !choice.storey && !choice.text.trim();
  const apply = () => {
    if (!disabled && !busy) onApply({ ...choice, text: choice.text.trim() }, isolate);
  };
  return (
    <div className="f3d-painel f3d-filtro" data-tour="federado-filtro">
      <div className="f3d-linha-titulo">
        <button
          type="button"
          className="f3d-titulo"
          aria-expanded={open}
          onClick={onToggle}
          title="Procura elementos por grupo, pavimento ou texto no nome e no tipo, nas disciplinas ligadas"
        >
          {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
          <Filter size={13} aria-hidden />
          <strong>Filtrar elementos</strong>
        </button>
      </div>
      {open && (
        <form
          className="f3d-filtro-campos"
          onSubmit={event => {
            event.preventDefault();
            apply();
          }}
        >
          <label>
            <span>Grupo</span>
            <select value={choice.group} onChange={event => setChoice({ ...choice, group: event.target.value })} disabled={disabled}>
              <option value="">Todos</option>
              {groups.map(([name, total]) => (
                <option key={name} value={name}>
                  {name} ({total.toLocaleString('pt-BR')})
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Pavimento</span>
            <select value={choice.storey} onChange={event => setChoice({ ...choice, storey: event.target.value })} disabled={disabled}>
              <option value="">Todos</option>
              {storeys.map(name => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Nome ou tipo contém</span>
            <input
              type="search"
              value={choice.text}
              maxLength={80}
              placeholder="ex.: circular, bomba, luva"
              onChange={event => setChoice({ ...choice, text: event.target.value })}
              disabled={disabled}
            />
          </label>
          <label className="f3d-opcao">
            <input type="checkbox" checked={isolate} onChange={event => setIsolate(event.target.checked)} />
            <span>Mostrar só o resultado (o resto some até limpar)</span>
          </label>
          <div className="f3d-acoes">
            <button
              type="submit"
              disabled={disabled || busy}
              title={empty ? 'Sem critério: todos os elementos das disciplinas ligadas' : undefined}
            >
              <Search size={13} aria-hidden /> {busy ? 'Procurando…' : empty ? 'Todos os elementos' : 'Filtrar'}
            </button>
            <button type="button" disabled={empty} onClick={() => setChoice({ group: '', storey: '', text: '' })}>
              Limpar campos
            </button>
          </div>
          {disabled && <span className="f3d-meta f3d-dica">Ligue uma disciplina em Modelos para filtrar.</span>}
        </form>
      )}
    </div>
  );
}
