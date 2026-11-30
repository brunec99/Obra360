'use client';
import { useEffect, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { stockLabelCode } from '@/domain/stock';
import { QrCode } from '@/modules/checklist/qr';
import { useStock } from './api';

/** Folha de etiquetas do estoque (30/11/2026): uma por insumo ativo da obra, com o QR do código do sistema
 * (`stockLabelCode`), o nome e a unidade. Três por linha no A4; a etiqueta não quebra entre páginas.
 * Para a etiqueta funcionar na bipagem, o código dela precisa estar ligado ao insumo: ao abrir a folha, o
 * que ainda não está ligado é ligado aqui (`link_code`), tolerando o "já está ligado" de outra obra. */

type Linking = { status: 'pending' } | { status: 'done'; failed: string[] };
const ALREADY_LINKED = /já está ligado a este insumo/i;

export function StockLabels({ workId, only }: { workId: string; only?: string }) {
  const { state, execute } = useStock(workId);
  const [linking, setLinking] = useState<Linking>({ status: 'pending' });
  const started = useRef(false);
  const ready = state.status === 'ready' ? state.data : undefined;

  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const linked = new Set(ready.codes.map(code => code.code));
    const missing = ready.items.filter(item => item.active && (!only || item.id === only) && !linked.has(stockLabelCode(item.id)));
    (async () => {
      const failed: string[] = [];
      for (const item of missing) {
        if (!ready.canEdit) {
          failed.push(item.id);
          continue;
        }
        try {
          await execute({ type: 'link_code', itemId: item.id, code: stockLabelCode(item.id) });
        } catch (error) {
          if (!(error instanceof Error && ALREADY_LINKED.test(error.message))) failed.push(item.id);
        }
      }
      setLinking({ status: 'done', failed });
    })();
  }, [ready, only, execute]);

  if (state.status === 'loading') return <p className="p-8 text-sm text-slate-500">Carregando as etiquetas…</p>;
  if (state.status === 'error')
    return (
      <p role="alert" className="p-8 text-sm text-danger">
        {state.message}
      </p>
    );
  if (state.status === 'unavailable')
    return (
      <p className="p-8 text-sm text-slate-600">
        O estoque está indisponível: aplique a migração 0062 no banco (e a 0061, se ainda faltar).
      </p>
    );

  const items = state.data.items
    .filter(item => item.active && (!only || item.id === only))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
  if (!items.length)
    return (
      <p className="p-8 text-sm text-slate-600">
        {only ? 'Insumo não encontrado nesta obra, ou inativo.' : 'Nenhum insumo ativo nesta obra para imprimir etiqueta.'}
      </p>
    );
  const failed = linking.status === 'done' ? new Set(linking.failed) : new Set<string>();

  return (
    <main className="mx-auto max-w-[210mm] bg-white p-6 print:p-0">
      <div className="mb-6 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">
            {items.length === 1 ? '1 etiqueta' : `${items.length} etiquetas`} · imprima, recorte e cole na prateleira ou na embalagem (de
            preferência plastificada). Na bipagem, aponte a câmera para o QR.
          </p>
          <button type="button" className="button" disabled={linking.status === 'pending'} onClick={() => window.print()}>
            <Printer size={15} aria-hidden />
            {linking.status === 'pending' ? 'Preparando…' : 'Imprimir'}
          </button>
        </div>
        {failed.size > 0 && (
          <p role="alert" className="callout callout-warning">
            {failed.size === 1 ? '1 etiqueta ainda não está ligada' : `${failed.size} etiquetas ainda não estão ligadas`} ao insumo e não
            {failed.size === 1 ? ' vai' : ' vão'} funcionar na bipagem (marcadas abaixo como “não ligada”).{' '}
            {state.data.canEdit
              ? 'Recarregue a página para tentar de novo.'
              : 'Quem só consulta não liga código: peça a quem movimenta o estoque para abrir esta página uma vez.'}
          </p>
        )}
      </div>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 print:grid-cols-3">
        {items.map(item => {
          const code = stockLabelCode(item.id);
          return (
            <li
              key={item.id}
              className="flex break-inside-avoid flex-col items-center gap-1.5 rounded-lg border border-slate-400 p-4 text-center text-black"
            >
              <span className="text-[11px] font-semibold uppercase tracking-wide">ATR · Estoque</span>
              <QrCode value={code} size={150} label={`QR da etiqueta de ${item.name}`} />
              <strong className="text-base leading-tight">{item.name}</strong>
              <span className="text-xs leading-snug">Unidade: {item.unit}</span>
              <span className="font-mono text-[10px] leading-snug">{code}</span>
              {failed.has(item.id) && <span className="text-[11px] font-semibold text-danger print:hidden">não ligada</span>}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
