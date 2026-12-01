'use client';
import { useMemo, useState, type FormEvent } from 'react';
import {
  STOCK_NO_CATEGORY,
  STOCK_MOVEMENT_WINDOW_DAYS,
  STOCK_STATUS_LABEL,
  cleanStockCode,
  formatStockQuantity,
  stockKey,
  stockPosition,
  stockSummary,
  type StockPositionRow,
  type StockStatus,
} from '@/domain/stock';
import { Drawer } from '@/modules/layout/drawer';
import { Callout, Empty, StatCard } from '@/modules/planejamento/ui';
import type { StockExecute } from './api';
import {
  FIELD_LABEL,
  KIND_LABEL,
  KIND_TONE,
  StockStatusBadge,
  movementDetail,
  movementQuantity,
  movementWhen,
  parseStockNumber,
  useStockRun,
  type StockViewProps,
} from './stock-ui';

/** Visão Posição da aba 2.5 (modelo aprovado): os quatro cartões, a tabela de saldos com os filtros e as
 * últimas movimentações. O saldo de cada linha é o do Sienge (`stockPosition` chega à razão por
 * `stockLedgerOf`); por linha, quem tem o módulo define o mínimo da obra. Não existe "Ajustar contagem": a
 * API do Sienge não tem ajuste, e o acerto de contagem é lançado no Sienge. */

const STATUSES: StockStatus[] = ['ok', 'low', 'zero', 'negative'];
type Dialog = { kind: 'minimum'; itemId: string };

function MinimumForm({ row, execute, onDone }: { row: StockPositionRow; execute: StockExecute; onDone: () => void }) {
  const { busy, run } = useStockRun();
  const [text, setText] = useState(row.minQuantity === null ? '' : formatStockQuantity(row.minQuantity));
  const value = parseStockNumber(text);
  const valid = value === null || value > 0;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    const ok = await run(
      () => execute({ type: 'set_minimum', itemId: row.item.id, minQuantity: value }),
      value === null ? `Mínimo de ${row.item.name} retirado` : `Mínimo de ${row.item.name} gravado`,
    );
    if (ok) onDone();
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block">
        <span className={FIELD_LABEL}>Estoque mínimo nesta obra ({row.item.unit})</span>
        <input
          className="field tabular-nums"
          inputMode="decimal"
          autoComplete="off"
          placeholder="Em branco: sem mínimo"
          value={text}
          onChange={event => setText(event.target.value)}
        />
        {!valid && <span className="mt-1 block text-xs text-danger">Informe um número maior que zero, ou deixe em branco.</span>}
      </label>
      <p className="text-xs text-slate-500">
        Com saldo abaixo deste número, o insumo aparece como “Abaixo do mínimo”. Deixe em branco para tirar o mínimo.
      </p>
      <button type="submit" className="button w-full" disabled={busy || !valid}>
        {busy ? 'Gravando…' : value === null ? 'Tirar o mínimo' : 'Gravar mínimo'}
      </button>
    </form>
  );
}

export function PositionView({ data, execute, today, onOpenMovements }: StockViewProps & { onOpenMovements: () => void }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState<StockStatus | ''>('');
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const rows = useMemo(() => stockPosition(data), [data]);
  const summary = stockSummary(rows, data.movements, today);
  const categoryOf = (row: StockPositionRow) => row.item.category || STOCK_NO_CATEGORY;
  const categories = [...new Set(rows.map(categoryOf))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  const nameQuery = stockKey(search);
  const codeQuery = cleanStockCode(search);
  const shown = rows.filter(row => {
    if (category && categoryOf(row) !== category) return false;
    if (status && row.status !== status) return false;
    if (!nameQuery) return true;
    return (
      stockKey(row.item.name).includes(nameQuery) ||
      (row.item.siengeCode ?? '').toUpperCase().includes(codeQuery) ||
      data.codes.some(code => code.itemId === row.item.id && code.code.includes(codeQuery))
    );
  });
  const target = dialog ? rows.find(row => row.item.id === dialog.itemId) : undefined;
  const itemOf = new Map(data.items.map(item => [item.id, item]));
  const latest = [...data.movements]
    .sort((a, b) => b.movedAt.localeCompare(a.movedAt) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);
  const todayTotal = summary.todayIn + summary.todayOut;
  const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

  return (
    <>
      <div data-tour="stock-cards" className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Insumos com saldo"
          value={summary.withBalance}
          hint={`de ${plural(summary.registered, 'insumo', 'insumos')} desta obra · saldo do Sienge`}
        />
        <StatCard
          label="Abaixo do mínimo"
          value={summary.low}
          tone={summary.low ? 'warning' : 'default'}
          hint={summary.low ? 'pedir reposição' : 'nenhum insumo abaixo do mínimo'}
        />
        <StatCard
          label="Zerados"
          value={summary.zero}
          tone={summary.zero ? 'danger' : 'default'}
          hint={summary.zero ? 'sem nenhuma unidade' : 'nenhum insumo zerado'}
        />
        <StatCard
          label="Movimentações hoje"
          value={todayTotal}
          hint={`${plural(summary.todayIn, 'entrada', 'entradas')} · ${plural(summary.todayOut, 'saída', 'saídas')}`}
        />
      </div>

      {summary.negative > 0 && (
        <div className="mb-6">
          <Callout tone="warning" role="status">
            {summary.negative === 1
              ? '1 insumo está com saldo negativo no Sienge: saiu mais do que entrou.'
              : `${summary.negative} insumos estão com saldo negativo no Sienge: saiu mais do que entrou.`}{' '}
            Confira a prateleira e acerte a contagem no Sienge.
          </Callout>
        </div>
      )}

      <section data-tour="stock-table" className="panel mb-6" aria-label="Posição do estoque">
        <div data-tour="stock-filters" className="flex flex-wrap items-end gap-3 border-b border-slate-100 px-5 py-4">
          <label className="min-w-0 flex-[1_1_240px]">
            <span className={FIELD_LABEL}>Buscar insumo</span>
            <input
              type="search"
              className="field"
              placeholder="Nome ou código de barras"
              value={search}
              onChange={event => setSearch(event.target.value)}
            />
          </label>
          <label className="flex-[0_1_180px]">
            <span className={FIELD_LABEL}>Categoria</span>
            <select className="field" value={category} onChange={event => setCategory(event.target.value)}>
              <option value="">Todas</option>
              {categories.map(name => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex-[0_1_200px]">
            <span className={FIELD_LABEL}>Situação</span>
            <select className="field" value={status} onChange={event => setStatus(event.target.value as StockStatus | '')}>
              <option value="">Todas</option>
              {STATUSES.map(id => (
                <option key={id} value={id}>
                  {STOCK_STATUS_LABEL[id]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {rows.length === 0 ? (
          <div className="flex flex-wrap items-center gap-3 p-5">
            <Empty>
              O Sienge não tem nenhum insumo com saldo no centro de custo desta obra. O insumo aparece aqui quando a nota fiscal de compra
              dá entrada no estoque do Sienge; insumo com mínimo definido em “Insumos e etiquetas” aparece mesmo zerado.
            </Empty>
          </div>
        ) : shown.length === 0 ? (
          <div className="p-5">
            <Empty>Nenhum insumo com esses filtros. Limpe a busca ou escolha “Todas”.</Empty>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table min-w-[860px]">
              <thead>
                <tr>
                  <th scope="col">Insumo</th>
                  <th scope="col">Categoria</th>
                  <th scope="col">Unidade</th>
                  <th scope="col" className="text-right">
                    Saldo
                  </th>
                  <th scope="col" className="text-right">
                    Mínimo
                  </th>
                  <th scope="col">Situação</th>
                  <th scope="col">Última movimentação</th>
                  {data.canEdit && <th scope="col">Ações</th>}
                </tr>
              </thead>
              <tbody>
                {shown.map(row => (
                  <tr key={row.item.id}>
                    <th scope="row">
                      {row.item.name}
                      {!row.item.active && <span className="ml-2 text-xs font-medium text-slate-500">(inativo)</span>}
                    </th>
                    <td>{categoryOf(row)}</td>
                    <td>{row.item.unit}</td>
                    <td className="text-right font-semibold tabular-nums text-slate-900">{formatStockQuantity(row.balance)}</td>
                    <td className="text-right tabular-nums">{row.minQuantity === null ? '—' : formatStockQuantity(row.minQuantity)}</td>
                    <td>
                      <StockStatusBadge status={row.status} />
                    </td>
                    <td className="whitespace-nowrap">
                      {row.lastMovement
                        ? `${KIND_LABEL[row.lastMovement.kind]} de ${movementQuantity(row.lastMovement)} · ${movementWhen(row.lastMovement, today)}`
                        : data.movementsSince
                          ? `Nenhuma em ${STOCK_MOVEMENT_WINDOW_DAYS} dias`
                          : 'Sem movimentação'}
                    </td>
                    {data.canEdit && (
                      <td>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            className="button-ghost px-2.5 py-1 text-xs"
                            aria-label={`Definir o mínimo de ${row.item.name}`}
                            onClick={() => setDialog({ kind: 'minimum', itemId: row.item.id })}
                          >
                            Mínimo
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && (
          <p className="border-t border-slate-100 px-5 py-2.5 text-xs tabular-nums text-slate-500">
            {shown.length === rows.length ? plural(rows.length, 'insumo', 'insumos') : `${shown.length} de ${rows.length} insumos`}
          </p>
        )}
      </section>

      {latest.length > 0 && (
        <section className="panel p-5" aria-labelledby="stock-latest">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="stock-latest" className="text-base font-bold text-slate-900">
              Últimas movimentações
            </h2>
            <button type="button" className="text-link text-sm" onClick={onOpenMovements}>
              Ver todas ({data.movements.length})
            </button>
          </div>
          <ul className="divide-y divide-slate-100">
            {latest.map(move => {
              const item = itemOf.get(move.itemId);
              return (
                <li key={move.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2 text-sm">
                  <span className={`w-16 text-xs font-bold uppercase ${KIND_TONE[move.kind]}`}>{KIND_LABEL[move.kind]}</span>
                  <span className="w-24 font-semibold tabular-nums text-slate-900">
                    {movementQuantity(move)} {item?.unit}
                  </span>
                  <span className="min-w-0 flex-[1_1_220px] text-slate-800">{item?.name ?? 'Insumo fora do cadastro'}</span>
                  <span className="min-w-0 flex-[1_1_220px] text-slate-500">{movementDetail(move, data.locals)}</span>
                  <span className="whitespace-nowrap tabular-nums text-slate-500">{movementWhen(move, today)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <Drawer open={!!target} onClose={() => setDialog(null)} title="Estoque mínimo" description={target?.item.name}>
        {target && dialog?.kind === 'minimum' && (
          <MinimumForm key={target.item.id} row={target} execute={execute} onDone={() => setDialog(null)} />
        )}
      </Drawer>
    </>
  );
}
