'use client';
import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  formatStockMoney,
  formatStockQuantity,
  stockDay,
  STOCK_MOVEMENT_WINDOW_DAYS,
  stockKey,
  stockLedgerOf,
  type StockItem,
  type StockLedger,
  type StockLocal,
  type StockMovement,
  type StockMovementKind,
} from '@/domain/stock';
import { Empty } from '@/modules/planejamento/ui';
import { formatDate } from '@/shared/format';
import {
  FIELD_LABEL,
  KIND_LABEL,
  KIND_TONE,
  movementDetail,
  movementQuantity,
  movementWhen,
  stockTime,
  type StockViewProps,
} from './stock-ui';

/** Visão Movimentações da aba 2.5: os movimentos de estoque do Sienge nos últimos
 * `STOCK_MOVEMENT_WINDOW_DAYS` dias, do mais novo para o mais antigo, com filtro de período, tipo e busca,
 * de 100 em 100, e a planilha (.csv) do que está filtrado. O valor de cada linha é o da razão do domínio
 * (`stockLedgerOf().valueOf`), que para o Sienge é o valor que ele informa: a tela não refaz conta. O
 * Sienge informa só a data do movimento (sem hora) e não informa quem registrou. */

const PAGE = 100;
const KINDS: StockMovementKind[] = ['in', 'out', 'adjust'];

// Planilha para o Excel em pt-BR, como as outras do sistema: `;` separa, vírgula é o decimal, BOM no início.
const csvCell = (value: string): string => (/[;"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
const csvNumber = (value: number | null) => (value === null ? '' : String(value).replace('.', ','));

function movementsCsv(
  moves: readonly StockMovement[],
  itemOf: Map<string, StockItem>,
  ledger: StockLedger,
  locals: readonly StockLocal[],
  userName: (id: string) => string,
): string {
  const header = [
    'Data',
    'Hora',
    'Tipo',
    'Tipo de movimento',
    'Insumo',
    'Categoria',
    'Unidade',
    'Quantidade',
    'Preço unitário',
    'Valor',
    'Quem retirou',
    'Local',
    'Nota fiscal ou fornecedor',
    'Observação',
    'Registrado por',
  ];
  const lines = moves.map(move => {
    const item = itemOf.get(move.itemId);
    return [
      formatDate(stockDay(move.movedAt)),
      move.source === 'sienge' ? '' : stockTime(move.movedAt),
      KIND_LABEL[move.kind],
      move.typeLabel ?? '',
      item?.name ?? '',
      item?.category ?? '',
      item?.unit ?? '',
      csvNumber(move.quantity),
      csvNumber(move.unitPrice),
      csvNumber(ledger.valueOf.get(move.id) ?? null),
      move.contractor,
      (move.localId && locals.find(local => local.id === move.localId)?.name) || '',
      move.document,
      move.note,
      move.source === 'sienge' ? 'Sienge' : userName(move.createdBy),
    ]
      .map(csvCell)
      .join(';');
  });
  return '﻿' + [header.join(';'), ...lines].join('\r\n');
}

function download(text: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function MovementsView({ data, today, userName }: StockViewProps) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [kind, setKind] = useState<StockMovementKind | ''>('');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);

  const ledger = useMemo(() => stockLedgerOf(data), [data]);
  // Com a posição do Sienge não existe ajuste (o acerto de lá é uma entrada ou uma saída) nem autor.
  const fromSienge = data.balances !== undefined;
  const kinds = fromSienge ? KINDS.filter(id => id !== 'adjust') : KINDS;
  const sorted = useMemo(
    () => [...data.movements].sort((a, b) => b.movedAt.localeCompare(a.movedAt) || b.createdAt.localeCompare(a.createdAt)),
    [data.movements],
  );
  const itemOf = useMemo(() => new Map(data.items.map(item => [item.id, item])), [data.items]);

  const query = stockKey(search);
  const filtered = sorted.filter(move => {
    if (kind && move.kind !== kind) return false;
    const day = stockDay(move.movedAt);
    if (from && day < from) return false;
    if (to && day > to) return false;
    if (!query) return true;
    const item = itemOf.get(move.itemId);
    return [item?.name ?? '', move.contractor, move.document, move.note, move.typeLabel ?? ''].some(text => stockKey(text).includes(query));
  });
  const shown = filtered.slice(0, limit);
  const filtering = !!(from || to || kind || query);
  // Trocar o filtro volta à primeira página.
  const change =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setLimit(PAGE);
    };

  return (
    <section className="panel" aria-label="Movimentações do estoque" data-tour="stock-movements">
      <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 px-5 py-4">
        <label className="flex-[0_1_150px]">
          <span className={FIELD_LABEL}>De</span>
          <input
            type="date"
            className="field"
            value={from}
            min={data.movementsSince}
            max={to || today}
            onChange={event => change(setFrom)(event.target.value)}
          />
        </label>
        <label className="flex-[0_1_150px]">
          <span className={FIELD_LABEL}>Até</span>
          <input
            type="date"
            className="field"
            value={to}
            min={from || data.movementsSince}
            max={today}
            onChange={event => change(setTo)(event.target.value)}
          />
        </label>
        <label className="flex-[0_1_150px]">
          <span className={FIELD_LABEL}>Tipo</span>
          <select className="field" value={kind} onChange={event => change(setKind)(event.target.value as StockMovementKind | '')}>
            <option value="">Todos</option>
            {kinds.map(id => (
              <option key={id} value={id}>
                {KIND_LABEL[id]}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 flex-[1_1_220px]">
          <span className={FIELD_LABEL}>Buscar</span>
          <input
            type="search"
            className="field"
            placeholder="Insumo, tipo de movimento, documento ou fornecedor"
            value={search}
            onChange={event => change(setSearch)(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="button-ghost"
          disabled={!filtered.length}
          onClick={() => download(movementsCsv(filtered, itemOf, ledger, data.locals, userName), `estoque-movimentacoes-${today}.csv`)}
        >
          <Download size={15} aria-hidden />
          Baixar CSV
        </button>
      </div>

      {data.movements.length === 0 ? (
        <div className="p-5">
          <Empty>
            {data.sienge.status === 'ok' && data.sienge.movementsError
              ? 'Os movimentos de estoque não puderam ser lidos do Sienge.'
              : `O Sienge não tem movimento de estoque nesta obra nos últimos ${STOCK_MOVEMENT_WINDOW_DAYS} dias.`}
          </Empty>
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-5">
          <Empty>Nenhuma movimentação com esses filtros.</Empty>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="data-table min-w-[960px]">
            <thead>
              <tr>
                <th scope="col">Tipo</th>
                <th scope="col" className="text-right">
                  Quantidade
                </th>
                <th scope="col">Insumo</th>
                <th scope="col">Detalhe</th>
                <th scope="col" className="text-right">
                  Valor
                </th>
                <th scope="col">Quando</th>
                {!fromSienge && <th scope="col">Quem registrou</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map(move => {
                const item = itemOf.get(move.itemId);
                const value = ledger.valueOf.get(move.id) ?? null;
                return (
                  <tr key={move.id}>
                    <td>
                      <span className={`text-xs font-bold uppercase ${KIND_TONE[move.kind]}`}>{KIND_LABEL[move.kind]}</span>
                    </td>
                    <td className="whitespace-nowrap text-right font-semibold tabular-nums text-slate-900">
                      {movementQuantity(move)} {item?.unit}
                    </td>
                    <td className="font-semibold text-slate-800">{item?.name ?? 'Insumo fora do cadastro'}</td>
                    <td>{movementDetail(move, data.locals)}</td>
                    <td className="whitespace-nowrap text-right tabular-nums">
                      {value === null ? <span title="Movimento sem valor informado">Sem preço</span> : formatStockMoney(value)}
                    </td>
                    <td className="whitespace-nowrap tabular-nums">{movementWhen(move, today)}</td>
                    {!fromSienge && <td>{userName(move.createdBy)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {filtered.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
          <p className="text-xs tabular-nums text-slate-500" role="status">
            Mostrando {formatStockQuantity(shown.length)} de {formatStockQuantity(filtered.length)}{' '}
            {filtered.length === 1 ? 'movimentação' : 'movimentações'}
            {filtering ? ' com os filtros' : ''}
            {fromSienge ? ` · Sienge, últimos ${STOCK_MOVEMENT_WINDOW_DAYS} dias` : ''}
          </p>
          {filtered.length > shown.length && (
            <button type="button" className="button-ghost" onClick={() => setLimit(current => current + PAGE)}>
              Ver mais {Math.min(PAGE, filtered.length - shown.length)}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
