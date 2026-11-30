'use client';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Boxes, RefreshCw } from 'lucide-react';
import {
  STOCK_NO_CATEGORY,
  STOCK_STATUS_LABEL,
  formatStockMoney,
  formatStockQuantity,
  stockKey,
  stockMatrix,
  type StockMatrix,
  type StockPortfolioWork,
  type StockStatus,
} from '@/domain/stock';
import { brasiliaClock } from '@/domain/weekly-summary';
import { fetchStockPortfolio } from '@/modules/estoque/api';
import { LoadState } from '@/modules/planejamento/ui';
import { workPath } from '@/shared/format';
import { DashboardTabs, type DashboardExtraTab } from '../dashboard-tabs';

/** Aba "Estoque" do Dashboard geral (30/11/2026, modelo aprovado "Dashboard geral — estoque por obra"). De cima
 * para baixo, como no modelo: cabeçalho, as abas, um cartão por obra (abaixo do mínimo, zerados e valor em
 * estoque, com link para a aba 2.5 da obra) e a matriz insumo × obra com busca, categoria e "só com alerta".
 * Toda conta vem de `stockMatrix` (domain/stock.ts); aqui só se filtra e desenha. Nada se edita.
 *
 * A posição de cada obra vem do Sienge. A obra que não pôde ser lida (sem empreendimento ligado, estoque não
 * liberado para o usuário de API, outra falha) aparece com o motivo no cartão e "sem leitura" na coluna, sem
 * derrubar as outras e sem entrar em total nem em alerta. No celular, os cartões empilham e a tabela rola de lado. */

type PortfolioWorks = StockPortfolioWork[];
const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
type State =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'unavailable' } | { status: 'ready'; works: PortfolioWorks };

/** Cor + peso da célula: o alerta não depende só da cor. `null` = a obra não usa o insumo. */
const CELL_TONE: Record<StockStatus, string> = {
  ok: 'font-medium text-slate-900',
  low: 'bg-amber-50 font-bold text-amber-800',
  zero: 'bg-rose-50 font-bold text-rose-800',
  negative: 'bg-violet-50 font-bold text-violet-800 underline decoration-dotted',
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function useStockPortfolio() {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    fetchStockPortfolio()
      .then(response => active && setState(response.available ? { status: 'ready', works: response.works } : { status: 'unavailable' }))
      .catch(
        error => active && setState({ status: 'error', message: error instanceof Error ? error.message : 'Falha ao carregar o estoque.' }),
      );
    return () => {
      active = false;
    };
  }, [attempt]);
  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt(n => n + 1);
  }, []);
  return { state, retry };
}

export function StockPortfolio({ tabs }: { tabs: readonly DashboardExtraTab[] }) {
  const { state, retry } = useStockPortfolio();
  return (
    <div>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          <span
            aria-hidden
            className="mt-1 hidden h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-800 text-white shadow-md shadow-brand-900/20 ring-1 ring-brand-900/10 sm:grid"
          >
            <Boxes size={24} strokeWidth={2.2} />
          </span>
          <div className="min-w-0">
            <p className="eyebrow">Dashboard geral · Todas as obras</p>
            <h1 className="page-title">Estoque por obra</h1>
            <p className="mt-1 text-sm text-slate-500">O saldo de cada insumo em cada almoxarifado, lido do Sienge, lado a lado</p>
          </div>
        </div>
      </header>
      <DashboardTabs active="estoque" tabs={tabs} />
      {state.status === 'loading' && <LoadState />}
      {state.status === 'error' && (
        <div className="panel p-6">
          <p role="alert" className="text-sm font-semibold text-slate-800">
            Não foi possível carregar o estoque das obras.
          </p>
          <p className="mt-1 text-sm text-slate-500">{state.message || 'Verifique a conexão e tente de novo.'}</p>
          <button type="button" className="button-ghost mt-4" onClick={retry}>
            <RefreshCw size={15} aria-hidden />
            Tentar de novo
          </button>
        </div>
      )}
      {state.status === 'unavailable' && (
        <Notice title="O estoque ainda não está disponível.">
          Falta aplicar a migração 0062 no banco (e a 0061, se ainda faltar). Depois dela, esta aba mostra o saldo de cada obra.
        </Notice>
      )}
      {state.status === 'ready' && <Ready works={state.works} />}
    </div>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="panel p-6" role="status">
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      <p className="mt-1 text-sm text-slate-500">{children}</p>
    </div>
  );
}

function Ready({ works }: { works: PortfolioWorks }) {
  // "Hoje" é o dia de Brasília, o mesmo fuso de `stockDay`.
  const [today] = useState(() => brasiliaClock(new Date()).day);
  const matrix = useMemo(() => stockMatrix(works, today), [works, today]);
  /** Códigos de barras (de qualquer obra) e código do Sienge de cada insumo, para a busca. */
  const codes = useMemo(() => {
    const byItem = new Map<string, Set<string>>();
    for (const work of works)
      for (const code of work.data.codes) {
        const set = byItem.get(code.itemId) ?? new Set<string>();
        set.add(code.code);
        byItem.set(code.itemId, set);
      }
    return byItem;
  }, [works]);

  if (!works.length)
    return <Notice title="Nenhuma obra liberada para você.">Peça a um administrador para liberar as obras em Configurações.</Notice>;
  const readAt = new Map(works.map(work => [work.workId, work.sienge.status === 'ok' ? work.sienge.readAt : null]));
  if (!matrix.rows.length)
    return (
      <>
        <Cards matrix={matrix} readAt={readAt} />
        {matrix.works.every(work => work.failure) ? (
          <Notice title="Nenhuma obra pôde ser lida do Sienge.">
            O motivo de cada uma está no cartão acima. A posição do estoque vem sempre do Sienge: sem a leitura, não há saldo a mostrar.
          </Notice>
        ) : (
          <Notice title="Nenhuma obra com insumo em estoque no Sienge.">
            Quando o estoque de uma obra tiver saldo no Sienge, ele aparece aqui.
          </Notice>
        )}
      </>
    );
  return (
    <>
      <Cards matrix={matrix} readAt={readAt} />
      <Table matrix={matrix} codes={codes} />
    </>
  );
}

function Cards({ matrix, readAt }: { matrix: StockMatrix; readAt: Map<string, string | null> }) {
  return (
    <section
      data-tour="stock-portfolio-cards"
      aria-label="Alertas por obra"
      className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3"
    >
      {matrix.works.map(work => {
        const s = work.summary;
        const read = readAt.get(work.workId);
        if (work.failure)
          return (
            <Link
              key={work.workId}
              href={workPath(work.workId, 'estoque')}
              title={`Abrir o estoque de ${work.name}`}
              className="panel flex min-w-0 flex-col gap-1.5 border-dashed px-4 py-3.5 transition-colors hover:border-brand-400"
            >
              <span className="text-xs font-bold tracking-wider text-primary-ink">{work.code || '—'}</span>
              <span className="truncate text-[15px] font-semibold text-slate-900">{work.name}</span>
              <span className="text-[13px] font-semibold text-amber-800">Sem leitura do Sienge</span>
              <span className="text-xs text-slate-600">{work.failure}</span>
            </Link>
          );
        return (
          <Link
            key={work.workId}
            href={workPath(work.workId, 'estoque')}
            title={`Abrir o estoque de ${work.name}`}
            className="panel flex min-w-0 flex-col gap-1.5 px-4 py-3.5 transition-colors hover:border-brand-400"
          >
            <span className="text-xs font-bold tracking-wider text-primary-ink">{work.code || '—'}</span>
            <span className="truncate text-[15px] font-semibold text-slate-900">{work.name}</span>
            <span className={`text-[13px] ${s.low ? 'font-semibold text-amber-800' : 'text-slate-500'}`}>{s.low} abaixo do mínimo</span>
            <span className={`text-[13px] ${s.zero ? 'font-semibold text-rose-800' : 'text-slate-500'}`}>
              {plural(s.zero, 'zerado', 'zerados')}
            </span>
            {s.negative > 0 && <span className="text-[13px] font-semibold text-violet-800">{s.negative} a conferir</span>}
            <span className="mt-1 border-t border-slate-100 pt-1.5 text-[13px] text-slate-600">
              <b className="font-semibold tabular-nums text-slate-900">{formatStockMoney(s.totalValue)}</b> em estoque
              {s.unpriced > 0 && <small className="block text-xs text-slate-500">{s.unpriced} sem preço, fora do valor</small>}
            </span>
            {read && <span className="text-xs text-slate-500">Lido do Sienge às {TIME.format(new Date(read))}</span>}
          </Link>
        );
      })}
    </section>
  );
}

function Table({ matrix, codes }: { matrix: StockMatrix; codes: Map<string, Set<string>> }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const categoryOf = (row: StockMatrix['rows'][number]) => row.item.category || STOCK_NO_CATEGORY;
  const categories = useMemo(
    () => [...new Set(matrix.rows.map(row => row.item.category || STOCK_NO_CATEGORY))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [matrix],
  );
  const needle = stockKey(search);
  const rows = matrix.rows.filter(row => {
    if (onlyAlerts && !row.alert) return false;
    if (category && categoryOf(row) !== category) return false;
    if (!needle) return true;
    if (stockKey(row.item.name).includes(needle)) return true;
    if (row.item.siengeCode && stockKey(row.item.siengeCode).includes(needle)) return true;
    return [...(codes.get(row.item.id) ?? [])].some(code => stockKey(code).includes(needle));
  });

  return (
    <section data-tour="stock-portfolio-table" aria-label="Saldo por insumo e obra" className="panel flex flex-col">
      <div className="flex flex-wrap items-end gap-2.5 border-b border-slate-100 px-4 py-3.5">
        <label className="flex min-w-0 flex-[1_1_240px] flex-col gap-1 text-xs font-semibold text-slate-600">
          Buscar insumo
          <input
            type="search"
            className="field"
            placeholder="Nome ou código de barras"
            value={search}
            onChange={event => setSearch(event.target.value)}
          />
        </label>
        <label className="flex flex-[0_1_180px] flex-col gap-1 text-xs font-semibold text-slate-600">
          Categoria
          <select className="field" value={category} onChange={event => setCategory(event.target.value)}>
            <option value="">Todas</option>
            {categories.map(name => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 py-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="h-[18px] w-[18px]"
            checked={onlyAlerts}
            onChange={event => setOnlyAlerts(event.target.checked)}
          />
          Só insumos com alerta em alguma obra
        </label>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] border-collapse text-sm">
          <thead>
            <tr className="text-xs text-slate-500">
              <th scope="col" className="px-4 py-2.5 text-left font-semibold">
                Insumo
              </th>
              <th scope="col" className="px-3 py-2.5 text-left font-semibold">
                Unidade
              </th>
              {matrix.works.map(work => (
                <th key={work.workId} scope="col" title={work.name} className="px-3 py-2.5 text-right font-bold text-primary-ink">
                  {work.code || work.name}
                </th>
              ))}
              <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr className="border-t border-slate-100">
                <td colSpan={matrix.works.length + 3} className="px-4 py-6 text-center text-sm text-slate-500">
                  Nenhum insumo no filtro escolhido.
                </td>
              </tr>
            )}
            {rows.map(row => (
              <tr key={row.item.id} className="border-t border-slate-100">
                <th scope="row" className="px-4 py-2 text-left font-semibold text-slate-900">
                  {row.item.name}
                </th>
                <td className="px-3 py-2 text-slate-600">{row.item.unit}</td>
                {row.cells.map((cell, index) => {
                  const work = matrix.works[index];
                  return (
                    <td key={work.workId} className="px-2 py-1.5 text-right">
                      {work.failure ? (
                        <span className="inline-block min-w-14 px-2 py-1 text-xs text-slate-400" title={`${work.name}: ${work.failure}`}>
                          sem leitura
                        </span>
                      ) : cell ? (
                        <span
                          className={`inline-block min-w-14 rounded-md px-2 py-1 tabular-nums ${CELL_TONE[cell.status]}`}
                          title={cell.status === 'ok' ? undefined : `${work.name}: ${STOCK_STATUS_LABEL[cell.status].toLowerCase()}`}
                        >
                          {formatStockQuantity(cell.balance)}
                          {cell.status !== 'ok' && <span className="sr-only"> ({STOCK_STATUS_LABEL[cell.status].toLowerCase()})</span>}
                        </span>
                      ) : (
                        <span className="inline-block min-w-14 px-2 py-1 text-slate-400" title={`${work.name} não tem este insumo`}>
                          —
                        </span>
                      )}
                    </td>
                  );
                })}
                <td className="px-4 py-2 text-right font-bold tabular-nums text-slate-900">{formatStockQuantity(row.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
        <span>
          <span className={`inline-block rounded-md px-2 py-px ${CELL_TONE.low}`}>36</span> abaixo do mínimo da obra
        </span>
        <span>
          <span className={`inline-block rounded-md px-2 py-px ${CELL_TONE.zero}`}>0</span> zerado
        </span>
        <span>
          <span className={`inline-block rounded-md px-2 py-px ${CELL_TONE.negative}`}>-4</span> saldo negativo: conferir contagem
        </span>
        <span>
          <span className="text-slate-400">—</span> a obra não tem este insumo em estoque
        </span>
        <span>Total: soma dos saldos positivos das obras lidas</span>
        <span>Saldos do Sienge; mínimo cadastrado no Obra 360</span>
      </div>
    </section>
  );
}
