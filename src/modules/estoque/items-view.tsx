'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { DownloadCloud, Printer, Search } from 'lucide-react';
import { STOCK_NO_CATEGORY, cleanStockCode, stockKey, type StockItem } from '@/domain/stock';
import { Drawer } from '@/modules/layout/drawer';
import { useToast } from '@/modules/layout/toast';
import { Callout, Empty } from '@/modules/planejamento/ui';
import { workPath } from '@/shared/format';
import { importStockFromSienge, searchStockItems, type StockExecute } from './api';
import { CodesPanel, EditItemForm } from './item-drawers';
import { BADGE_TONE, FIELD_LABEL, formatStockWhen, parseStockNumber, useStockRun, type StockViewProps } from './stock-ui';

/** "Insumos e etiquetas" da aba 2.5: os insumos da obra com seus códigos, a busca no cadastro da empresa
 * para trazer um insumo (definindo o mínimo), a leitura do Sienge e a folha de etiquetas com QR. */

const labelsPath = (workId: string, itemId?: string) =>
  `/imprimir/estoque/${encodeURIComponent(workId)}${itemId ? `?insumo=${encodeURIComponent(itemId)}` : ''}`;

/** Busca no cadastro único da empresa. Trazer um insumo para a obra é gravar o mínimo dele aqui. */
function CatalogSearch({ workId, present, execute }: { workId: string; present: Set<string>; execute: StockExecute }) {
  const { toast } = useToast();
  const { busy, run } = useStockRun();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<StockItem[] | null>(null);
  const [minimums, setMinimums] = useState<Record<string, string>>({});
  const search = async (event: FormEvent) => {
    event.preventDefault();
    setSearching(true);
    try {
      setResults((await searchStockItems(workId, query.trim())).items);
    } catch (error) {
      toast({ title: 'Não foi possível buscar', description: error instanceof Error ? error.message : undefined, tone: 'danger' });
    } finally {
      setSearching(false);
    }
  };
  const bring = (item: StockItem) => {
    const minimum = parseStockNumber(minimums[item.id] ?? '');
    if (minimum === null || !(minimum > 0)) {
      toast({ title: 'Informe o mínimo', description: 'Digite um número maior que zero para trazer o insumo.', tone: 'danger' });
      return;
    }
    void run(() => execute({ type: 'set_minimum', itemId: item.id, minQuantity: minimum }), `${item.name} agora está nesta obra`);
  };
  return (
    <section className="panel mb-6 p-5" aria-labelledby="stock-catalog">
      <h2 id="stock-catalog" className="text-base font-bold text-slate-900">
        Trazer insumo do cadastro da empresa
      </h2>
      <p className="mb-3 text-sm text-slate-500">
        O cadastro é um só para todas as obras. Busque o insumo, informe o estoque mínimo desta obra e ele passa a aparecer na Posição,
        mesmo sem saldo no Sienge.
      </p>
      <form onSubmit={search} className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-[1_1_260px]">
          <span className={FIELD_LABEL}>Nome ou código do Sienge</span>
          <input
            type="search"
            className="field"
            required
            minLength={2}
            placeholder="Ex.: cimento, 02.049.001"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        </label>
        <button type="submit" className="button-secondary" disabled={searching}>
          <Search size={15} aria-hidden />
          {searching ? 'Buscando…' : 'Buscar'}
        </button>
      </form>
      {results && (
        <div className="mt-4" role="status">
          {results.length === 0 ? (
            <Empty>
              Nenhum insumo com esse nome no cadastro. O insumo entra no cadastro sozinho quando tem saldo no Sienge; o administrador também
              pode trazer os do orçamento com “Buscar insumos do Sienge”.
            </Empty>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {results.map(item => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                  <span className="min-w-0 flex-[1_1_220px]">
                    <span className="block text-sm font-semibold text-slate-800">{item.name}</span>
                    <span className="block text-xs text-slate-500">
                      {item.unit} · {item.category || STOCK_NO_CATEGORY}
                      {item.siengeCode ? ` · Sienge ${item.siengeCode}` : ''}
                      {item.active ? '' : ' · inativo'}
                    </span>
                  </span>
                  {present.has(item.id) ? (
                    <span className={BADGE_TONE.neutral}>Já está nesta obra</span>
                  ) : item.active ? (
                    <span className="flex items-center gap-2">
                      <input
                        className="field w-28 tabular-nums"
                        inputMode="decimal"
                        aria-label={`Estoque mínimo de ${item.name} nesta obra, em ${item.unit}`}
                        placeholder="Mínimo"
                        value={minimums[item.id] ?? ''}
                        onChange={event => setMinimums(current => ({ ...current, [item.id]: event.target.value }))}
                      />
                      <button type="button" className="button-ghost whitespace-nowrap" disabled={busy} onClick={() => bring(item)}>
                        Trazer para a obra
                      </button>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function SiengeImport({ workId, today }: { workId: string; today: string }) {
  const [reading, setReading] = useState(false);
  const [result, setResult] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null);
  const read = async () => {
    setReading(true);
    setResult(null);
    try {
      const done = await importStockFromSienge(workId);
      setResult(
        done.nextReadAt
          ? {
              tone: 'warning',
              text: `O Sienge foi lido há pouco e nada foi alterado agora. Nova leitura liberada a partir de ${formatStockWhen(done.nextReadAt, today)}.`,
            }
          : {
              tone: 'success',
              text: `Leitura do Sienge concluída: ${done.imported === 1 ? '1 novo' : `${done.imported} novos`}, ${done.updated === 1 ? '1 atualizado' : `${done.updated} atualizados`} (${done.total} insumos lidos). Eles já aparecem na busca do cadastro.`,
            },
      );
    } catch (error) {
      setResult({ tone: 'danger', text: error instanceof Error ? error.message : 'Não foi possível ler o Sienge.' });
    } finally {
      setReading(false);
    }
  };
  return (
    <>
      <button type="button" className="button-ghost" disabled={reading} onClick={read}>
        <DownloadCloud size={15} aria-hidden />
        {reading ? 'Lendo o Sienge…' : 'Buscar insumos do Sienge'}
      </button>
      {result && (
        <div className="basis-full">
          <Callout tone={result.tone} role={result.tone === 'danger' ? 'alert' : 'status'}>
            {result.text}
          </Callout>
        </div>
      )}
    </>
  );
}

type Dialog = { kind: 'edit' | 'codes'; itemId: string };

export function ItemsView({ workId, data, execute, today }: StockViewProps) {
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const items = [...data.items].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const codesOf = (itemId: string) => data.codes.filter(code => code.itemId === itemId);
  const nameQuery = stockKey(search);
  const codeQuery = cleanStockCode(search);
  const shown = items.filter(
    item =>
      !nameQuery ||
      stockKey(item.name).includes(nameQuery) ||
      (item.siengeCode ?? '').toUpperCase().includes(codeQuery) ||
      codesOf(item.id).some(code => code.code.includes(codeQuery)),
  );
  const target = dialog ? data.items.find(item => item.id === dialog.itemId) : undefined;

  return (
    <>
      <section className="panel mb-6 p-5" aria-labelledby="stock-items-title" data-tour="stock-items-panel">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="stock-items-title" className="text-base font-bold text-slate-900">
              Insumos e etiquetas
            </h2>
            <p className="text-sm text-slate-500">
              Os insumos desta obra (os que o Sienge traz no estoque e os que têm mínimo aqui), os códigos de barras ligados a cada um e as
              etiquetas com QR para o que não tem código.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {items.some(item => item.active) && (
              <a className="button-ghost" href={labelsPath(workId)} target="_blank" rel="noreferrer">
                <Printer size={15} aria-hidden />
                Imprimir etiquetas
              </a>
            )}
            {data.canManage && data.siengeLinked && <SiengeImport workId={workId} today={today} />}
          </div>
        </div>
        {data.canManage && !data.siengeLinked && (
          <p className="mt-3 text-sm text-slate-500">
            Para buscar os insumos do Sienge, a obra precisa estar ligada a um empreendimento do Sienge. A ligação é feita em{' '}
            <Link className="text-link" href={workPath(workId, 'configuracoes')}>
              Configurações da obra
            </Link>
            .
          </p>
        )}
      </section>

      {data.canEdit && <CatalogSearch workId={workId} present={new Set(data.items.map(item => item.id))} execute={execute} />}

      <section className="panel" aria-label="Insumos desta obra">
        <div className="border-b border-slate-100 px-5 py-4">
          <label className="block max-w-md">
            <span className={FIELD_LABEL}>Buscar nos insumos desta obra</span>
            <input
              type="search"
              className="field"
              placeholder="Nome ou código de barras"
              value={search}
              onChange={event => setSearch(event.target.value)}
            />
          </label>
        </div>
        {items.length === 0 ? (
          <div className="p-5">
            <Empty>
              Esta obra ainda não tem insumos. Eles entram sozinhos quando o Sienge informa saldo ou movimento de estoque, ou pela busca no
              cadastro da empresa, acima.
            </Empty>
          </div>
        ) : shown.length === 0 ? (
          <div className="p-5">
            <Empty>Nenhum insumo com essa busca.</Empty>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table min-w-[820px]">
              <thead>
                <tr>
                  <th scope="col">Insumo</th>
                  <th scope="col">Unidade</th>
                  <th scope="col">Categoria</th>
                  <th scope="col">Códigos</th>
                  <th scope="col">Ações</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(item => {
                  const codes = codesOf(item.id);
                  return (
                    <tr key={item.id}>
                      <th scope="row">
                        {item.name}
                        {!item.active && <span className={`${BADGE_TONE.neutral} ml-2`}>Inativo</span>}
                        {item.siengeCode && <span className="block text-xs font-normal text-slate-500">Sienge {item.siengeCode}</span>}
                      </th>
                      <td>{item.unit}</td>
                      <td>{item.category || STOCK_NO_CATEGORY}</td>
                      <td>
                        {codes.length === 0 ? (
                          <span className="text-slate-500">Nenhum código</span>
                        ) : (
                          <span className="flex max-w-xs flex-wrap gap-1">
                            {codes.map(code => (
                              <span key={code.code} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
                                {code.code}
                              </span>
                            ))}
                          </span>
                        )}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            className="button-ghost px-2.5 py-1 text-xs"
                            aria-label={`Códigos de ${item.name}`}
                            onClick={() => setDialog({ kind: 'codes', itemId: item.id })}
                          >
                            Códigos
                          </button>
                          {item.active && (
                            <a
                              className="button-ghost px-2.5 py-1 text-xs"
                              href={labelsPath(workId, item.id)}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Imprimir a etiqueta de ${item.name}`}
                            >
                              Etiqueta
                            </a>
                          )}
                          {data.canManage && (
                            <button
                              type="button"
                              className="button-ghost px-2.5 py-1 text-xs"
                              aria-label={`Editar ${item.name}`}
                              onClick={() => setDialog({ kind: 'edit', itemId: item.id })}
                            >
                              Editar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={!!target}
        onClose={() => setDialog(null)}
        title={dialog?.kind === 'edit' ? 'Editar insumo' : 'Códigos do insumo'}
        description={target?.name}
      >
        {target && dialog?.kind === 'edit' && (
          <EditItemForm key={target.id} item={target} execute={execute} onDone={() => setDialog(null)} />
        )}
        {target && dialog?.kind === 'codes' && (
          <CodesPanel
            key={target.id}
            item={target}
            codes={codesOf(target.id)}
            execute={execute}
            canEdit={data.canEdit}
            canManage={data.canManage}
          />
        )}
      </Drawer>
    </>
  );
}
