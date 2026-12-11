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
import { STOCK_ENTRY_STATUS_LABEL, type StockEntryStatus, type StockEntrySummary } from '@/domain/stock-entry';
import type { StockEntryListItem, StockPortfolioEntries } from '@/domain/stock-entry-report';
import { brasiliaClock } from '@/domain/weekly-summary';
import { fetchStockPortfolio } from '@/modules/estoque/api';
import { LoadState } from '@/modules/planejamento/ui';
import { formatDate, workPath } from '@/shared/format';
import { DashboardTabs, type DashboardExtraTab } from '../dashboard-tabs';

/** Aba "Estoque" do Dashboard geral (30/11/2026, modelo aprovado "Dashboard geral — estoque por obra"). De cima
 * para baixo, como no modelo: cabeçalho, as abas, um cartão por obra (abaixo do mínimo, zerados e valor em
 * estoque, com link para a aba 2.5 da obra) e a matriz insumo × obra com busca, categoria e "só com alerta".
 * Toda conta vem de `stockMatrix` (domain/stock.ts); aqui só se filtra e desenha. Nada se edita.
 *
 * A posição de cada obra vem do Sienge. A obra que não pôde ser lida (sem empreendimento ligado, estoque não
 * liberado para o usuário de API, outra falha) aparece com o motivo no cartão e "sem leitura" na coluna, sem
 * derrubar as outras e sem entrar em total nem em alerta. No celular, os cartões empilham e a tabela rola de lado.
 *
 * 07/12/2026 (regra 15 da entrada de nota): entre os cartões e a matriz, o quadro "Entradas de nota" dos últimos 90
 * dias (a aba não tem filtro de período): por obra, notas lançadas, valor lançado, divergentes, falhas, média e
 * máximo de dias da emissão à entrada e a última entrada; as divergências por fornecedor juntando as obras; e as
 * entradas do período, as 10 mais novas com "Ver todas (N)". As entradas vêm do banco do Obra 360 e aparecem mesmo
 * com a obra sem leitura do Sienge; sem a migração 0069 o quadro diz isso e o resto da aba segue. A aba não tem PDF.
 *
 * 11/12/2026 (primeiro lançamento real): a coluna "Excluídas" (a nota de compra foi excluída no Sienge e a exclusão
 * conferida no Obra 360; não conta como lançada nem soma valor) e, embaixo das lançadas, as lançadas com insumo fora
 * do estoque do Sienge. Na lista, a excluída diz quando, por quem e o motivo (resumido; inteiro ao passar o mouse) e a
 * lançada com insumo fora do estoque ganha o aviso com os insumos. */

type PortfolioWorks = StockPortfolioWork[];
const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'unavailable' }
  | { status: 'ready'; works: PortfolioWorks; entries?: StockPortfolioEntries };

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
      .then(
        response =>
          active &&
          setState(
            response.available
              ? { status: 'ready', works: response.works, ...(response.entries ? { entries: response.entries } : {}) }
              : { status: 'unavailable' },
          ),
      )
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
            <p className="mt-1 text-sm text-slate-500">
              O saldo de cada insumo em cada almoxarifado, lido do Sienge, lado a lado, e as entradas de nota dos últimos 90 dias
            </p>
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
      {state.status === 'ready' && <Ready works={state.works} entries={state.entries} />}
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

function Ready({ works, entries }: { works: PortfolioWorks; entries?: StockPortfolioEntries }) {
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
        <Entries works={works} entries={entries} />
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
      <Entries works={works} entries={entries} />
      <Table matrix={matrix} codes={codes} />
    </>
  );
}

// ─── Entradas de nota (regra 15, 07/12/2026) ────────────────────────────────────────────────────────

/** Linhas das listas antes de "Ver todas (N)". */
const ENTRY_ROWS = 10;
const DATE_TIME = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
});
const ONE_DECIMAL = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const dateTime = (iso: string) => DATE_TIME.format(new Date(iso)).replace(', ', ' ');
/** "2,5 dias", "1 dia". */
const daysText = (value: number) => `${ONE_DECIMAL.format(value)} ${value === 1 ? 'dia' : 'dias'}`;
/** Situação com cor e texto (o texto diz tudo; a cor só ajuda a achar). */
const ENTRY_TONE: Record<StockEntryStatus, string> = {
  launched: 'bg-emerald-50 text-emerald-800',
  divergent: 'bg-amber-50 text-amber-800',
  failed: 'bg-rose-50 text-rose-800',
  refused: 'bg-rose-50 text-rose-800',
  sending: 'bg-slate-100 text-slate-600',
  excluded: 'bg-slate-100 text-slate-600',
};
/** O motivo da exclusão na lista: resumido (o inteiro vai no `title`). */
const REASON_CHARS = 90;
const brief = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const TH = 'px-3 py-2.5 font-semibold';
const TD = 'px-3 py-2';

/** "Ver todas (N)" / "Ver só as 10 primeiras", que abre a lista inteira ali mesmo. */
function useExpand<T>(items: readonly T[]) {
  const [open, setOpen] = useState(false);
  const extra = items.length > ENTRY_ROWS;
  return { shown: open || !extra ? items : items.slice(0, ENTRY_ROWS), extra, open, toggle: () => setOpen(value => !value) };
}
function ExpandButton({ open, total, gender, onClick }: { open: boolean; total: number; gender: 'f' | 'm'; onClick: () => void }) {
  return (
    <button type="button" className="text-link px-4 py-3 text-sm font-semibold" aria-expanded={open} onClick={onClick}>
      {open
        ? `Ver só ${gender === 'f' ? 'as' : 'os'} ${ENTRY_ROWS} ${gender === 'f' ? 'primeiras' : 'primeiros'}`
        : `Ver ${gender === 'f' ? 'todas' : 'todos'} (${total})`}
    </button>
  );
}

/** As contas de uma linha da tabela por obra (ou do total). */
function SummaryCells({ summary }: { summary: StockEntrySummary | undefined }) {
  if (!summary)
    return (
      <td colSpan={7} className={`${TD} text-slate-400`}>
        —
      </td>
    );
  const muted = (value: number) => (value ? 'font-semibold text-slate-900' : 'text-slate-400');
  return (
    <>
      <td className={`${TD} text-right tabular-nums`}>
        <span className={muted(summary.launched)}>{summary.launched}</span>
        {summary.unstocked > 0 && (
          <small
            className="block text-xs text-amber-800"
            title="O Sienge lançou a nota e baixou o pedido sem dar entrada do insumo no estoque"
          >
            {summary.unstocked} com insumo fora do estoque
          </small>
        )}
      </td>
      <td className={`${TD} text-right tabular-nums ${summary.launchedValue ? 'text-slate-900' : 'text-slate-400'}`}>
        {summary.launchedValue ? formatStockMoney(summary.launchedValue) : '—'}
      </td>
      <td className={`${TD} text-right tabular-nums ${summary.divergent ? 'font-bold text-amber-800' : 'text-slate-400'}`}>
        {summary.divergent}
      </td>
      <td className={`${TD} text-right tabular-nums`}>
        <span className={summary.failed ? 'font-bold text-rose-800' : 'text-slate-400'}>{summary.failed}</span>
        {summary.refused > 0 && (
          <small className="block text-xs text-rose-800">
            +{summary.refused} {summary.refused === 1 ? 'recusada' : 'recusadas'} pelo Sienge
          </small>
        )}
      </td>
      <td className={`${TD} text-right tabular-nums ${summary.excluded ? 'font-semibold text-slate-600' : 'text-slate-400'}`}>
        {summary.excluded}
      </td>
      <td className={`${TD} text-right tabular-nums`}>
        {summary.averageDays === null ? (
          <span className="text-slate-400">—</span>
        ) : (
          <>
            <span className="font-semibold text-slate-900">{daysText(summary.averageDays)}</span>
            {summary.maxDays !== null && <small className="block text-xs text-slate-500">máx. {daysText(summary.maxDays)}</small>}
          </>
        )}
      </td>
      <td className={`${TD} whitespace-nowrap text-slate-600`}>{summary.lastAt ? dateTime(summary.lastAt) : '—'}</td>
    </>
  );
}

function Entries({ works, entries }: { works: PortfolioWorks; entries?: StockPortfolioEntries }) {
  const recent = useExpand(entries?.status === 'ready' ? entries.recent : []);
  const suppliers = useExpand(entries?.status === 'ready' ? entries.suppliers : []);
  if (!entries) return null;
  const header = (
    <div className="border-b border-slate-100 px-4 py-3.5">
      <h2 className="text-[15px] font-semibold text-slate-900">
        Entradas de nota
        {entries.status === 'ready' && (
          <span className="ml-2 text-xs font-normal text-slate-500">
            últimos 90 dias · {formatDate(entries.from).slice(0, 5)} a {formatDate(entries.to)}
          </span>
        )}
      </h2>
      <p className="mt-0.5 text-xs text-slate-500">
        Notas bipadas na aba 2.5: lançadas no Sienge, divergentes (avisadas ao Suprimentos), falhas no lançamento e excluídas (a nota de
        compra foi excluída no Sienge e a exclusão conferida aqui). Insumo fora do estoque = o Sienge lançou a nota e baixou o pedido sem
        dar entrada do insumo (regra do cadastro do insumo no Sienge). Dias = da emissão da nota ao registro da entrada.
      </p>
    </div>
  );
  if (entries.status !== 'ready')
    return (
      <section data-tour="stock-portfolio-entries" aria-label="Entradas de nota" className="panel mb-5">
        {header}
        <p role="status" className="px-4 py-4 text-sm text-slate-600">
          {entries.message}
        </p>
      </section>
    );
  const names = new Map(works.map(work => [work.workId, work]));
  const workLabel = (workId: string) => names.get(workId)?.code || names.get(workId)?.name || 'Obra';
  const none = !entries.recent.length;
  return (
    <section data-tour="stock-portfolio-entries" aria-label="Entradas de nota" className="panel mb-5 flex flex-col">
      {header}
      {none ? (
        <p role="status" className="px-4 py-4 text-sm text-slate-600">
          Nenhuma nota entrou pelo Obra 360 nos últimos 90 dias nas obras liberadas para você.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-sm" aria-label="Entradas de nota por obra">
              <thead>
                <tr className="text-xs text-slate-500">
                  <th scope="col" className={`${TH} px-4 text-left`}>
                    Obra
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    Lançadas
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    Valor lançado
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    Divergentes
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    Falhas
                  </th>
                  <th scope="col" className={`${TH} text-right`} title="Nota de compra excluída no Sienge e exclusão conferida no Obra 360">
                    Excluídas
                  </th>
                  <th scope="col" className={`${TH} text-right`} title="Média das lançadas, da emissão da nota ao registro da entrada">
                    Emissão → entrada
                  </th>
                  <th scope="col" className={`${TH} text-left`}>
                    Última entrada
                  </th>
                </tr>
              </thead>
              <tbody>
                {works.map(work => (
                  <tr key={work.workId} className="border-t border-slate-100">
                    <th scope="row" className="px-4 py-2 text-left font-semibold text-slate-900" title={work.name}>
                      <span className="text-xs font-bold tracking-wider text-primary-ink">{work.code || '—'}</span>{' '}
                      <span className="font-normal text-slate-600">{work.name}</span>
                    </th>
                    <SummaryCells summary={work.entries} />
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50/60">
                  <th scope="row" className="px-4 py-2 text-left font-bold text-slate-900">
                    Todas as obras
                  </th>
                  <SummaryCells summary={entries.total} />
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="border-t border-slate-100">
            <h3 className="px-4 pt-3.5 text-sm font-semibold text-slate-900">Divergências por fornecedor</h3>
            {entries.suppliers.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-sm" aria-label="Divergências por fornecedor">
                  <thead>
                    <tr className="text-xs text-slate-500">
                      <th scope="col" className={`${TH} px-4 text-left`}>
                        Fornecedor
                      </th>
                      <th scope="col" className={`${TH} text-right`}>
                        Divergentes
                      </th>
                      <th scope="col" className={`${TH} text-right`}>
                        Lançadas
                      </th>
                      <th scope="col" className={`${TH} text-left`}>
                        Obras com divergência
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {suppliers.shown.map(row => (
                      <tr key={row.supplier} className="border-t border-slate-100">
                        <th scope="row" className="px-4 py-2 text-left font-semibold text-slate-900">
                          {row.supplier}
                        </th>
                        <td className={`${TD} text-right font-bold tabular-nums text-amber-800`}>{row.divergent}</td>
                        <td className={`${TD} text-right tabular-nums text-slate-600`}>{row.launched}</td>
                        <td className={`${TD} text-slate-600`}>{row.workIds.map(workLabel).join(', ') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-4 pb-3.5 pt-1 text-sm text-slate-500">Nenhuma nota divergente nos últimos 90 dias.</p>
            )}
            {suppliers.extra && (
              <ExpandButton open={suppliers.open} total={entries.suppliers.length} gender="m" onClick={suppliers.toggle} />
            )}
          </div>
          <div className="border-t border-slate-100">
            <h3 className="px-4 pt-3.5 text-sm font-semibold text-slate-900">Últimas entradas</h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-sm" aria-label="Últimas entradas de nota">
                <thead>
                  <tr className="text-xs text-slate-500">
                    <th scope="col" className={`${TH} px-4 text-left`}>
                      Registrada em
                    </th>
                    <th scope="col" className={`${TH} text-left`}>
                      Obra
                    </th>
                    <th scope="col" className={`${TH} text-left`}>
                      Nota
                    </th>
                    <th scope="col" className={`${TH} text-left`}>
                      Fornecedor
                    </th>
                    <th scope="col" className={`${TH} text-right`}>
                      Valor
                    </th>
                    <th scope="col" className={`${TH} text-left`}>
                      Situação
                    </th>
                    <th scope="col" className={`${TH} text-right`}>
                      Emissão → entrada
                    </th>
                    <th scope="col" className={`${TH} text-left`}>
                      Por
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recent.shown.map(entry => (
                    <EntryRow key={entry.id} entry={entry} work={workLabel(entry.workId)} />
                  ))}
                </tbody>
              </table>
            </div>
            {recent.extra && <ExpandButton open={recent.open} total={entries.recent.length} gender="f" onClick={recent.toggle} />}
          </div>
        </>
      )}
    </section>
  );
}

function EntryRow({ entry, work }: { entry: StockEntryListItem; work: string }) {
  const excludedBy = [entry.excludedAt ? `em ${dateTime(entry.excludedAt)}` : '', entry.excludedByName ? `por ${entry.excludedByName}` : '']
    .filter(Boolean)
    .join(' ');
  const detail =
    entry.status === 'divergent'
      ? `${entry.failing} ${entry.failing === 1 ? 'linha' : 'linhas'} com erro`
      : entry.status === 'launched' && entry.invoiceSequential
        ? `nota de compra ${entry.invoiceSequential}`
        : entry.status === 'failed' && entry.invoiceSequential
          ? `excluir a nota ${entry.invoiceSequential} no Sienge`
          : entry.status === 'excluded'
            ? `excluída${excludedBy ? ` ${excludedBy}` : ''}`
            : '';
  // O motivo inteiro e os insumos fora do estoque ficam também no `title` da célula.
  const title = [entry.error, entry.exclusionReason, entry.unmoved.length ? `Fora do estoque no Sienge: ${entry.unmoved.join('; ')}` : '']
    .filter(Boolean)
    .join('\n');
  return (
    <tr className="border-t border-slate-100">
      <td className="whitespace-nowrap px-4 py-2 text-slate-600">{dateTime(entry.createdAt)}</td>
      <td className={`${TD} font-bold text-primary-ink`}>{work}</td>
      <td className={`${TD} whitespace-nowrap text-slate-900`}>
        {entry.nfeNumber}
        <span className="text-slate-500">/{entry.nfeSeries}</span>
        {entry.purchaseOrderIds.length > 0 && (
          <small className="block text-xs text-slate-500">
            {entry.purchaseOrderIds.length === 1 ? 'PP' : 'PPs'} {entry.purchaseOrderIds.join(', ')}
          </small>
        )}
      </td>
      <td className={`${TD} text-slate-900`}>{entry.supplier || '—'}</td>
      <td className={`${TD} text-right tabular-nums text-slate-900`}>{formatStockMoney(entry.total)}</td>
      <td className={`${TD} max-w-[280px]`} title={title || undefined}>
        <span className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${ENTRY_TONE[entry.status]}`}>
          {STOCK_ENTRY_STATUS_LABEL[entry.status]}
        </span>
        {detail && <small className="block text-xs text-slate-500">{detail}</small>}
        {entry.exclusionReason && (
          <small className="block text-xs italic text-slate-500">“{brief(entry.exclusionReason, REASON_CHARS)}”</small>
        )}
        {entry.unmoved.length > 0 && (
          <small className="block text-xs font-semibold text-amber-800">
            Fora do estoque no Sienge: {brief(entry.unmoved.join('; '), REASON_CHARS)}
          </small>
        )}
      </td>
      <td className={`${TD} text-right tabular-nums`}>
        {entry.days === null ? (
          <span className="text-slate-400">—</span>
        ) : (
          <>
            {daysText(entry.days)}
            {entry.issueDate && <small className="block text-xs text-slate-500">emitida em {formatDate(entry.issueDate)}</small>}
          </>
        )}
      </td>
      <td className={`${TD} text-slate-600`}>{entry.createdByName || '—'}</td>
    </tr>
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
