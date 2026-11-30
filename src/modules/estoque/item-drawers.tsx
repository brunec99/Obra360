'use client';
import { useState, type FormEvent } from 'react';
import { Link2, Unlink } from 'lucide-react';
import { STOCK_LIMITS, STOCK_UNITS, cleanStockCode, stockLabelCode, type StockCode, type StockItem } from '@/domain/stock';
import { useConfirm } from '@/modules/layout/confirm';
import type { StockExecute } from './api';
import { FIELD_LABEL, useStockRun } from './stock-ui';

/** Os dois painéis de "Insumos e etiquetas": editar o cadastro do insumo (só administrador) e os códigos
 * ligados a ele (quem movimenta liga; só administrador desliga). */

export function EditItemForm({ item, execute, onDone }: { item: StockItem; execute: StockExecute; onDone: () => void }) {
  const { busy, run } = useStockRun();
  const [form, setForm] = useState({ name: item.name, unit: item.unit, category: item.category, active: item.active });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await run(() => execute({ type: 'update_item', itemId: item.id, ...form }), 'Insumo atualizado');
    if (ok) onDone();
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block">
        <span className={FIELD_LABEL}>Nome</span>
        <input
          className="field"
          required
          maxLength={STOCK_LIMITS.name}
          value={form.name}
          onChange={event => setForm(current => ({ ...current, name: event.target.value }))}
        />
      </label>
      <label className="block">
        <span className={FIELD_LABEL}>Unidade</span>
        <input
          className="field"
          required
          list="stock-units"
          autoComplete="off"
          maxLength={STOCK_LIMITS.unit}
          value={form.unit}
          onChange={event => setForm(current => ({ ...current, unit: event.target.value }))}
        />
        <datalist id="stock-units">
          {STOCK_UNITS.map(unit => (
            <option key={unit} value={unit} />
          ))}
        </datalist>
      </label>
      <label className="block">
        <span className={FIELD_LABEL}>Categoria</span>
        <input
          className="field"
          maxLength={STOCK_LIMITS.category}
          placeholder="Ex.: Elétrica, Hidráulica, EPI"
          value={form.category}
          onChange={event => setForm(current => ({ ...current, category: event.target.value }))}
        />
      </label>
      <label className="flex items-start gap-2.5 text-sm text-slate-700">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4"
          checked={form.active}
          onChange={event => setForm(current => ({ ...current, active: event.target.checked }))}
        />
        <span>
          Insumo ativo
          <span className="block text-xs text-slate-500">
            Inativo não pode mais ser bipado e some da Posição quando o saldo zera. O histórico continua no extrato.
          </span>
        </span>
      </label>
      <p className="text-xs text-slate-500">O cadastro de insumos é um só para a empresa: a mudança vale em todas as obras.</p>
      <button type="submit" className="button w-full" disabled={busy}>
        {busy ? 'Gravando…' : 'Gravar'}
      </button>
    </form>
  );
}

export function CodesPanel({
  item,
  codes,
  execute,
  canEdit,
  canManage,
}: {
  item: StockItem;
  codes: StockCode[];
  execute: StockExecute;
  canEdit: boolean;
  canManage: boolean;
}) {
  const { busy, run } = useStockRun();
  const confirm = useConfirm();
  const [code, setCode] = useState('');
  const label = stockLabelCode(item.id);
  const link = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await run(() => execute({ type: 'link_code', itemId: item.id, code }), 'Código ligado ao insumo');
    if (ok) setCode('');
  };
  const unlink = async (target: string) => {
    const ok = await confirm({
      title: `Desligar o código ${target}?`,
      description: `Quem bipar este código não vai mais cair em ${item.name}. As movimentações já feitas não mudam.`,
      confirmLabel: 'Desligar',
      tone: 'danger',
    });
    if (ok) void run(() => execute({ type: 'unlink_code', code: target }), 'Código desligado');
  };
  return (
    <div className="space-y-4">
      {codes.length === 0 ? (
        <p className="text-sm text-slate-500">Nenhum código ligado a este insumo ainda.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {codes.map(entry => (
            <li key={entry.code} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="block break-all font-mono text-sm text-slate-900">{entry.code}</span>
                <span className="block text-xs text-slate-500">
                  {entry.code === label ? 'Etiqueta com QR do sistema' : 'Código de barras'}
                </span>
              </span>
              {canManage && (
                <button
                  type="button"
                  className="button-ghost whitespace-nowrap px-2.5 py-1 text-xs"
                  disabled={busy}
                  aria-label={`Desligar o código ${entry.code}`}
                  onClick={() => unlink(entry.code)}
                >
                  <Unlink size={13} aria-hidden />
                  Desligar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form onSubmit={link} className="space-y-2">
          <label className="block">
            <span className={FIELD_LABEL}>Ligar um código a este insumo</span>
            <input
              className="field font-mono"
              required
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={STOCK_LIMITS.code}
              placeholder="Digite ou leia com o leitor de código de barras"
              value={code}
              onChange={event => setCode(event.target.value)}
            />
          </label>
          <button type="submit" className="button-secondary w-full" disabled={busy || !cleanStockCode(code)}>
            <Link2 size={15} aria-hidden />
            Ligar código
          </button>
        </form>
      )}
      <p className="text-xs text-slate-500">
        Um insumo pode ter vários códigos (marcas e embalagens diferentes). Para o que não tem código de barras, imprima a etiqueta com QR:
        o código dela ({label}) é ligado sozinho quando a folha de etiquetas é aberta.
      </p>
    </div>
  );
}
