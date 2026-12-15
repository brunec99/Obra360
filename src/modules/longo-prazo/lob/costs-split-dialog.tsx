'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Split } from 'lucide-react';
import { normalizeName, type LobId, type LobService } from '@/domain/lob';
import { formatMoney } from '@/domain/lob-performance';
import { Callout } from '@/modules/planejamento/ui';
import { SPLIT_BASIS_HINT, SPLIT_BASIS_LABEL, splitAmounts, splitWeights, type DraftCost, type SplitBasis } from './costs-model';

/** Diálogo "Ratear entre pacotes" da tela Custos (15/12/2026, pedido do Gabriel Andrade: "balancins, que
 * queremos dividir entre todos os itens de fachada"). A pessoa marca os pacotes (o filtro pelo nome ajuda a
 * achar "fachada" e marcar todos de uma vez), escolhe o critério e vê a parte de cada pacote antes de
 * aplicar. Cada item vira uma linha por pacote, com o mesmo código e descrição. Nada é gravado aqui: só o
 * "Salvar" da tela grava. */

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const pct = (value: number) => `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const BASES: SplitBasis[] = ['equal', 'duration', 'cost'];

export function CostsSplitDialog({
  items,
  draft,
  services,
  days,
  onApply,
  onClose,
}: {
  /** Os itens a ratear (um ou vários: cada um se reparte pelos mesmos pacotes e critério). */
  items: readonly DraftCost[];
  /** O rascunho inteiro, para o critério "pelo custo já apropriado". */
  draft: readonly DraftCost[];
  /** Todos os pacotes, na ordem da obra. */
  services: readonly LobService[];
  /** Dias úteis somados dos blocos de cada pacote (pacote sem blocos fica fora do mapa ou com zero). */
  days: ReadonlyMap<LobId, number>;
  onApply: (serviceIds: LobId[], basis: SplitBasis) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState('');
  // Um item só, já num pacote: esse pacote vem marcado (ratear "a partir dele").
  const [checked, setChecked] = useState<ReadonlySet<LobId>>(() => {
    const current = items.length === 1 ? items[0].serviceId : undefined;
    return new Set(current && services.some(s => s.id === current) ? [current] : []);
  });
  const [basis, setBasis] = useState<SplitBasis>('equal');
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  const close = () => dialog.current?.close();

  const total = items.reduce((sum, item) => sum + item.amount, 0);
  const words = normalizeName(filter).split(/\s+/).filter(Boolean);
  const shown = services.filter(s => {
    const name = normalizeName(s.name);
    return words.every(word => name.includes(word));
  });
  const chosen = services.filter(s => checked.has(s.id)).map(s => s.id);
  const itemIds = useMemo(() => items.map(item => item.id), [items]);
  const weights = useMemo(() => splitWeights(draft, itemIds, chosen, basis, days), [draft, itemIds, chosen, basis, days]);
  // A parte de cada pacote somando os itens, item por item, como a aplicação faz.
  const parts = useMemo(() => {
    const sums = chosen.map(() => 0);
    for (const item of items) splitAmounts(item.amount, weights).forEach((amount, index) => (sums[index] += amount));
    return sums.map(sum => Math.round(sum * 100) / 100);
  }, [items, weights, chosen]);
  const noWeight = basis !== 'equal' && chosen.length > 0 && weights.every(w => !(w > 0));
  const withoutBlocks = chosen.filter(id => !(days.get(id) ?? 0)).length;
  const serviceById = new Map(services.map(s => [s.id, s]));

  const toggle = (id: LobId) =>
    setChecked(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const shownAllChecked = shown.length > 0 && shown.every(s => checked.has(s.id));

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="lob-costs-split-title"
      className="m-auto max-h-[92vh] w-[min(60rem,94vw)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/55"
    >
      <form
        className="flex max-h-[92vh] flex-col"
        onSubmit={event => {
          event.preventDefault();
          if (!chosen.length) return;
          onApply(chosen, basis);
          close();
        }}
      >
        <header className="border-b border-slate-100 px-5 py-4">
          <p className="eyebrow">Custos</p>
          <h2 id="lob-costs-split-title" className="mt-1 text-base font-bold text-slate-900">
            Ratear entre pacotes
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Para a linha do orçamento que serve a vários pacotes, como os balancins entre os pacotes de fachada. Cada item vira uma linha
            por pacote marcado, com o mesmo código e a mesma descrição e a parte do valor de cada um. O “Buscar do Sienge” mantém a
            repartição.
          </p>
          <p className="mt-2 text-sm text-slate-800 tabular-nums">
            {items.length === 1 ? (
              <>
                {items[0].code && <span className="mr-1.5 text-xs text-slate-500">{items[0].code}</span>}
                <b>{items[0].description}</b> · {formatMoney(total)}
              </>
            ) : (
              <>
                <b>{plural(items.length, 'item', 'itens')}</b> · {formatMoney(total)}
              </>
            )}
          </p>
        </header>

        <div className="custom-scrollbar grid flex-1 gap-4 overflow-y-auto px-5 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="text-sm font-semibold text-slate-700">1. Pacotes que recebem o custo</legend>
            <input
              type="search"
              className="field mt-1.5"
              placeholder="Filtrar pelo nome (ex.: fachada)"
              aria-label="Filtrar os pacotes pelo nome"
              value={filter}
              autoFocus
              onChange={event => setFilter(event.target.value)}
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <button
                type="button"
                className="text-link"
                disabled={!shown.length}
                onClick={() =>
                  setChecked(current => {
                    const next = new Set(current);
                    for (const s of shown) {
                      if (shownAllChecked) next.delete(s.id);
                      else next.add(s.id);
                    }
                    return next;
                  })
                }
              >
                {shownAllChecked
                  ? `Desmarcar os ${shown.length.toLocaleString('pt-BR')} mostrados`
                  : `Marcar os ${shown.length.toLocaleString('pt-BR')} mostrados`}
              </button>
              {checked.size > 0 && (
                <button type="button" className="text-link" onClick={() => setChecked(new Set())}>
                  Desmarcar todos
                </button>
              )}
              <span className="text-slate-500" aria-live="polite">
                {plural(chosen.length, 'pacote marcado', 'pacotes marcados')}
              </span>
            </div>
            <ul
              className="custom-scrollbar mt-2 max-h-72 space-y-0.5 overflow-y-auto rounded-lg border border-slate-200 p-1.5"
              aria-label="Pacotes"
            >
              {shown.map(s => {
                const d = days.get(s.id) ?? 0;
                return (
                  <li key={s.id}>
                    <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-brand-50">
                      <input type="checkbox" className="accent-primary" checked={checked.has(s.id)} onChange={() => toggle(s.id)} />
                      <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                      <span className="min-w-0 flex-1 break-words text-slate-800">{s.name}</span>
                      <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">{d ? `${d} d úteis` : 'sem blocos'}</span>
                    </label>
                  </li>
                );
              })}
              {!shown.length && <li className="px-1.5 py-1 text-sm text-slate-500">Nenhum pacote com esse nome.</li>}
            </ul>
          </fieldset>

          <div className="min-w-0 space-y-4">
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="text-sm font-semibold text-slate-700">2. Critério</legend>
              <div className="mt-1.5 space-y-1.5">
                {BASES.map(b => (
                  <label key={b} className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
                    <input
                      type="radio"
                      name="lob-costs-split-basis"
                      className="mt-1 accent-primary"
                      checked={basis === b}
                      onChange={() => setBasis(b)}
                    />
                    <span>
                      <b>{SPLIT_BASIS_LABEL[b]}</b>
                      <span className="block text-xs text-slate-500">{SPLIT_BASIS_HINT[b]}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <p className="text-sm font-semibold text-slate-700">3. Parte de cada pacote</p>
              {!chosen.length ? (
                <p className="mt-1.5 text-sm text-slate-500">Marque ao menos um pacote.</p>
              ) : (
                <div className="custom-scrollbar mt-1.5 max-h-64 overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">Prévia do rateio</caption>
                    <thead className="sticky top-0 bg-brand-50 text-[11px] font-bold tracking-wider text-brand-800 uppercase">
                      <tr>
                        <th scope="col" className="px-3 py-2">
                          Pacote
                        </th>
                        <th scope="col" className="px-3 py-2 text-right">
                          Valor
                        </th>
                        <th scope="col" className="px-3 py-2 text-right">
                          %
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {chosen.map((id, index) => (
                        <tr key={id} className="border-t border-slate-100">
                          <td className="px-3 py-1.5 text-slate-800">{serviceById.get(id)?.name}</td>
                          <td className="px-3 py-1.5 text-right whitespace-nowrap tabular-nums">{formatMoney(parts[index])}</td>
                          <td className="px-3 py-1.5 text-right whitespace-nowrap text-slate-500 tabular-nums">
                            {total > 0 ? pct((100 * parts[index]) / total) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-200 font-semibold">
                        <td className="px-3 py-1.5">Total</td>
                        <td className="px-3 py-1.5 text-right whitespace-nowrap tabular-nums">{formatMoney(total)}</td>
                        <td className="px-3 py-1.5 text-right text-slate-500 tabular-nums">{total > 0 ? '100,0%' : '—'}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
              {noWeight && (
                <Callout tone="warning" role="status">
                  {basis === 'duration' ? 'Os pacotes marcados não têm blocos' : 'Os pacotes marcados ainda não têm custo'}: o rateio sai em
                  partes iguais.
                </Callout>
              )}
              {withoutBlocks > 0 && (
                <p className="mt-1.5 text-xs text-warning">
                  {plural(withoutBlocks, 'pacote marcado não tem', 'pacotes marcados não têm')} blocos: a parte dele não entra no IDP.
                </p>
              )}
            </div>
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3">
          <p className="text-xs text-slate-500">Ratear só põe as linhas na tela: nada é gravado até você clicar em Salvar.</p>
          <div className="flex gap-2">
            <button type="button" className="button-ghost" onClick={close}>
              Cancelar
            </button>
            <button type="submit" className="button" disabled={!chosen.length}>
              <Split size={15} aria-hidden />
              {chosen.length ? `Ratear em ${plural(chosen.length, 'pacote', 'pacotes')}` : 'Ratear'}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
