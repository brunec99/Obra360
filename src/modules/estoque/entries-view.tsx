'use client';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { RefreshCw } from 'lucide-react';
import { formatStockMoney, formatStockQuantity, stockDay } from '@/domain/stock';
import {
  canExcludeStockEntry,
  entryLineConversion,
  EXCLUSION_REASON_MAX,
  EXCLUSION_REASON_MIN,
  formatCnpj,
  PAIR_ORIGIN_LABEL,
  STOCK_ENTRY_MESSAGES,
  STOCK_ENTRY_STATUS_LABEL,
  UNIT_ORIGIN_LABEL,
  unmovedLinesOf,
  type StockEntryListResponse,
  type StockEntryRecord,
  type StockEntryStatus,
} from '@/domain/stock-entry';
import { Drawer } from '@/modules/layout/drawer';
import { Empty } from '@/modules/planejamento/ui';
import { formatDate } from '@/shared/format';
import { excludeStockEntry, listStockEntries } from './entry-api';
import { formatNfeKeyGroups } from './entry-view';
import { BADGE_TONE, formatStockWhen, stockTime } from './stock-ui';

/** Visão "Entradas" da aba 2.5 (07/12/2026, modelo aprovado, tela E): as entradas de nota da obra, como o
 * Obra 360 as gravou (tabela `stock_entries`), da mais nova para a mais antiga. O filtro mostra as situações
 * de quem acompanha, com a contagem de cada uma (Divergente, Falha no lançamento, Lançada no Sienge, Excluída),
 * e "Todas"; "Recusada pelo Sienge" e "Lançando" só aparecem em "Todas", porque não pedem ação de ninguém
 * (a recusa não criou nada no Sienge; "lançando" é passageiro ou um envio interrompido, que o detalhe explica).
 *
 * Cada linha abre o detalhe: a chave, o pedido, o confronto item a item com os erros, a resposta do Sienge e
 * quando o Suprimentos foi avisado. No computador, uma tabela; no celular, cartões empilhados com o mesmo
 * conteúdo. A cor dos selos só reforça: a situação vai sempre escrita.
 *
 * Desde 09/12/2026 (unidade de movimento), a linha convertida mostra a conta na unidade do pedido ("5 un = 25 l",
 * `entryLineConversion`) e de onde veio a unidade; a entrada gravada antes não tem a conversão e sai como antes.
 *
 * Desde 11/12/2026 (primeiro lançamento real, pedidos do Suprimentos):
 * - a lançada em que o Sienge baixou o pedido sem dar entrada de algum insumo no estoque (`stockUnmoved`, regra do
 *   Sienge por insumo) leva o selo "N insumos fora do estoque" na lista e, no detalhe, o aviso com os insumos.
 *   `stockUnmoved` nulo (entrada anterior, ou leitura que falhou) não mostra nada;
 * - "Excluir lançamento", no detalhe, para quem movimenta o estoque (`canMove`, a mesma liberação que a rota
 *   confere): a API do Sienge não exclui nota de compra, então a pessoa exclui lá e confirma aqui com o motivo; a
 *   rota confere que a nota sumiu do Sienge, marca a entrada "Excluída" e libera a chave da NF-e. A confirmação é
 *   a própria seção (os dois passos escritos, o motivo obrigatório e "Conferir e excluir"); a recusa do servidor
 *   (por exemplo, a nota ainda no Sienge) aparece na frase dele, sem fechar nada. */

type Filter = 'divergent' | 'failed' | 'launched' | 'excluded' | 'all';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'divergent', label: STOCK_ENTRY_STATUS_LABEL.divergent },
  { id: 'failed', label: STOCK_ENTRY_STATUS_LABEL.failed },
  { id: 'launched', label: STOCK_ENTRY_STATUS_LABEL.launched },
  { id: 'excluded', label: STOCK_ENTRY_STATUS_LABEL.excluded },
  { id: 'all', label: 'Todas' },
];
const STATUS_TONE: Record<StockEntryStatus, keyof typeof BADGE_TONE> = {
  divergent: 'danger',
  sending: 'neutral',
  launched: 'good',
  failed: 'warning',
  refused: 'danger',
  // Excluída já não pede ação: tom neutro, como "lançando".
  excluded: 'neutral',
};
const FILTER_TONE: Record<Filter, string> = {
  divergent: 'border-danger-ring bg-danger-soft text-rose-800',
  failed: 'border-warning-ring bg-warning-soft text-amber-800',
  launched: 'border-success-ring bg-success-soft text-emerald-700',
  excluded: 'border-slate-300 bg-white text-slate-600',
  all: 'border-slate-200 bg-slate-100 text-slate-700',
};

type ListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'unavailable' }
  | { status: 'ready'; entries: StockEntryRecord[] };

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Falha ao carregar as entradas.');
const money = formatStockMoney;
const quantity = formatStockQuantity;
const shorten = (text: string, size = 110) => (text.length > size ? `${text.slice(0, size - 1).trimEnd()}…` : text);
const orders = (ids: readonly number[]) => (ids.length ? ids.map(id => `PP ${id}`).join(', ') : '—');
const supplierOf = (entry: StockEntryRecord) => entry.supplierName || `CNPJ ${formatCnpj(entry.supplierCnpj)}`;
const items = (count: number) => (count === 1 ? '1 item' : `${quantity(count)} itens`);
/** Quantos insumos o Sienge deixou fora do estoque numa lançada; 0 quando não foi conferido ou tudo entrou. */
const unmovedCount = (entry: StockEntryRecord) => (entry.status === 'launched' ? (entry.stockUnmoved?.length ?? 0) : 0);
/** O motivo como a rota o grava (espaços juntados): é por ele que o mínimo e o máximo contam. */
const cleanReason = (text: string) => text.replace(/\s+/g, ' ').trim();
/** "07/12/2026 às 14:32", no fuso de Brasília. */
const fullWhen = (iso: string) => `${formatDate(stockDay(iso))} às ${stockTime(iso)}`;
const sortEntries = (entries: readonly StockEntryRecord[]) => [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** Quem excluiu: o nome gravado na entrada, ou o do cadastro. */
const excluderOf = (entry: StockEntryRecord, userName: (profileId: string) => string) =>
  entry.excludedByName || (entry.excludedBy ? userName(entry.excludedBy) : 'pessoa não registrada');

/** A linha de baixo da situação: o que dela importa para quem acompanha. */
function statusDetail(entry: StockEntryRecord, today: string, userName: (profileId: string) => string): string {
  switch (entry.status) {
    case 'launched':
      return entry.invoiceSequential ? `nota de compra ${entry.invoiceSequential}` : 'nota de compra sem número informado';
    case 'failed':
      // A frase do servidor já diz o número da nota criada sem os itens; sem frase, o número basta.
      return entry.error
        ? shorten(entry.error)
        : entry.invoiceSequential
          ? `nota de compra ${entry.invoiceSequential} criada sem os itens`
          : 'o Sienge não confirmou os itens';
    case 'refused':
      return shorten(entry.error || 'o Sienge recusou a nota');
    case 'divergent':
      return `${entry.failing === 1 ? '1 item' : `${quantity(entry.failing)} itens`} com diferença · ${
        entry.notifiedAt ? `Suprimentos avisado ${formatStockWhen(entry.notifiedAt, today)}` : 'Suprimentos não avisado'
      }`;
    case 'sending':
      return 'lançamento em andamento ou interrompido: confira no Sienge';
    case 'excluded':
      // "nota de compra 35451 excluída hoje 14:32 por Fabiana Mildemberg · lançada no pedido errado"
      return `${entry.invoiceSequential ? `nota de compra ${entry.invoiceSequential} ` : ''}excluída${
        entry.excludedAt ? ` ${formatStockWhen(entry.excludedAt, today)}` : ''
      } por ${excluderOf(entry, userName)}${entry.exclusionReason ? ` · ${shorten(entry.exclusionReason, 60)}` : ''}`;
  }
}

function StatusBadge({ status }: { status: StockEntryStatus }) {
  return <span className={BADGE_TONE[STATUS_TONE[status]]}>{STOCK_ENTRY_STATUS_LABEL[status]}</span>;
}

/** Selo da lançada com insumo que o Sienge deixou fora do estoque (some quando não há nenhum). */
function UnmovedBadge({ entry }: { entry: StockEntryRecord }) {
  const count = unmovedCount(entry);
  if (!count) return null;
  return (
    <span className={BADGE_TONE.warning}>{count === 1 ? '1 insumo fora do estoque' : `${quantity(count)} insumos fora do estoque`}</span>
  );
}

export function EntriesView({
  workId,
  today,
  userName,
  canMove,
}: {
  workId: string;
  today: string;
  userName: (profileId: string) => string;
  /** Pode movimentar o estoque da obra (`canEdit` de /api/estoque, a mesma regra da rota): mostra "Excluir lançamento". */
  canMove: boolean;
}) {
  const ids = useId();
  const [state, setState] = useState<ListState>({ status: 'loading' });
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  /** Falha ao atualizar com a lista já na tela: a lista fica, e o aviso vai em cima dela. */
  const [reloadError, setReloadError] = useState<string | null>(null);

  const apply = useCallback(
    (response: StockEntryListResponse) =>
      setState(response.available ? { status: 'ready', entries: sortEntries(response.entries) } : { status: 'unavailable' }),
    [],
  );
  useEffect(() => {
    let active = true;
    listStockEntries(workId)
      .then(response => active && apply(response))
      .catch(error => active && setState({ status: 'error', message: messageOf(error) }));
    return () => {
      active = false;
    };
  }, [apply, workId]);

  const reload = async () => {
    setReloading(true);
    setReloadError(null);
    try {
      apply(await listStockEntries(workId));
    } catch (error) {
      if (state.status === 'ready') setReloadError(messageOf(error));
      else setState({ status: 'error', message: messageOf(error) });
    } finally {
      setReloading(false);
    }
  };

  /** A entrada devolvida pela rota (por exemplo, a excluída) toma o lugar da que estava na lista. */
  const replace = useCallback(
    (next: StockEntryRecord) =>
      setState(current =>
        current.status === 'ready'
          ? { status: 'ready', entries: sortEntries(current.entries.map(entry => (entry.id === next.id ? next : entry))) }
          : current,
      ),
    [],
  );

  const entries = useMemo(() => (state.status === 'ready' ? state.entries : []), [state]);
  const counts = useMemo(
    () => ({
      divergent: entries.filter(entry => entry.status === 'divergent').length,
      failed: entries.filter(entry => entry.status === 'failed').length,
      launched: entries.filter(entry => entry.status === 'launched').length,
      excluded: entries.filter(entry => entry.status === 'excluded').length,
      all: entries.length,
    }),
    [entries],
  );
  const shown = filter === 'all' ? entries : entries.filter(entry => entry.status === filter);
  const selected = openId ? (entries.find(entry => entry.id === openId) ?? null) : null;
  const who = (entry: StockEntryRecord) => entry.createdByName || userName(entry.createdBy);

  const refresh = (
    <button type="button" className="button-ghost min-h-11" disabled={reloading} onClick={() => void reload()}>
      <RefreshCw size={15} aria-hidden className={reloading ? 'animate-spin' : ''} />
      {reloading ? 'Atualizando…' : state.status === 'error' ? 'Tentar de novo' : 'Atualizar'}
    </button>
  );

  if (state.status === 'loading')
    return (
      <section className="panel p-5" aria-label="Entradas de nota">
        <div role="status" aria-label="Carregando as entradas de nota" className="space-y-3">
          {[0, 1, 2, 3, 4].map(row => (
            <div key={row} aria-hidden className="skeleton h-5" style={{ width: `${72 + ((row * 11) % 28)}%` }} />
          ))}
        </div>
      </section>
    );
  if (state.status === 'error')
    return (
      <section className="panel space-y-4 p-6" aria-label="Entradas de nota">
        <p role="alert" className="callout callout-danger">
          Não foi possível carregar as entradas de nota. {state.message}
        </p>
        {refresh}
      </section>
    );
  if (state.status === 'unavailable')
    return (
      <p role="status" className="callout callout-warning">
        {STOCK_ENTRY_MESSAGES.migration}
      </p>
    );

  return (
    <section className="panel min-w-0" aria-labelledby={`${ids}title`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
        <h2 id={`${ids}title`} className="text-[15px] font-semibold text-slate-900">
          Entradas de nota da obra
        </h2>
        {refresh}
      </div>

      <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
        <div role="group" aria-label="Filtrar por situação" className="flex flex-wrap gap-2">
          {FILTERS.map(option => (
            <button
              key={option.id}
              type="button"
              aria-pressed={filter === option.id}
              onClick={() => setFilter(option.id)}
              className={`inline-flex min-h-11 items-center rounded-full border px-3.5 text-sm font-semibold tabular-nums transition-shadow ${FILTER_TONE[option.id]} ${
                filter === option.id ? 'ring-2 ring-primary ring-offset-1' : 'opacity-80 hover:opacity-100'
              }`}
            >
              {option.label} · {quantity(counts[option.id])}
            </button>
          ))}
        </div>
        {reloadError && (
          <p role="alert" className="callout callout-danger">
            Não foi possível atualizar a lista: {reloadError}
          </p>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="p-5">
          <Empty>
            Nenhuma entrada de nota nesta obra ainda. As notas bipadas em “Entrada de nota” aparecem aqui, com a situação de cada uma.
          </Empty>
        </div>
      ) : shown.length === 0 ? (
        <div className="p-5">
          <Empty>Nenhuma entrada com a situação “{FILTERS.find(option => option.id === filter)?.label}”.</Empty>
        </div>
      ) : (
        <>
          {/* Celular: cartões empilhados. */}
          <ul className="md:hidden">
            {shown.map(entry => (
              <li key={entry.id} className="border-t border-slate-100 first:border-t-0">
                <button
                  type="button"
                  onClick={() => setOpenId(entry.id)}
                  className="flex min-h-11 w-full flex-col gap-1.5 px-4 py-3 text-left hover:bg-brand-50/60"
                >
                  <span className="flex w-full flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={entry.status} />
                      <UnmovedBadge entry={entry} />
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">{formatStockWhen(entry.createdAt, today)}</span>
                  </span>
                  <span className="text-sm font-semibold text-slate-900 tabular-nums">
                    NF-e {entry.nfeNumber} · {supplierOf(entry)}
                  </span>
                  <span className="text-[13px] text-slate-600 tabular-nums">
                    {orders(entry.purchaseOrderIds)} · {money(entry.total)} · {items(entry.lines.length)} · {who(entry)}
                  </span>
                  <span className="text-xs text-slate-500">{statusDetail(entry, today, userName)}</span>
                  <span className="text-xs font-semibold text-brand-700">Ver detalhes</span>
                </button>
              </li>
            ))}
          </ul>

          {/* Computador: a tabela; clicar na linha (ou no número da nota) abre o detalhe. */}
          <div className="hidden overflow-x-auto md:block">
            <table className="data-table min-w-[860px]">
              <thead>
                <tr>
                  <th scope="col">Bipada em</th>
                  <th scope="col">Nota</th>
                  <th scope="col">Pedido</th>
                  <th scope="col" className="text-right">
                    Valor
                  </th>
                  <th scope="col">Quem bipou</th>
                  <th scope="col">Situação</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(entry => (
                  <tr key={entry.id} className="cursor-pointer" onClick={() => setOpenId(entry.id)}>
                    <td className="whitespace-nowrap tabular-nums">{formatStockWhen(entry.createdAt, today)}</td>
                    <td>
                      <button
                        type="button"
                        className="text-link text-left tabular-nums"
                        onClick={event => {
                          event.stopPropagation();
                          setOpenId(entry.id);
                        }}
                      >
                        NF-e {entry.nfeNumber}
                      </button>
                      <span className="block text-xs text-slate-500">
                        {supplierOf(entry)} · {items(entry.lines.length)}
                      </span>
                    </td>
                    <td className="tabular-nums">{orders(entry.purchaseOrderIds)}</td>
                    <td className="text-right whitespace-nowrap tabular-nums">{money(entry.total)}</td>
                    <td>{who(entry)}</td>
                    <td className="max-w-[320px]">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={entry.status} />
                        <UnmovedBadge entry={entry} />
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">{statusDetail(entry, today, userName)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500 sm:px-5" role="status">
            {shown.length === 1 ? '1 entrada' : `${quantity(shown.length)} entradas`}
            {filter === 'all' ? '' : ` com a situação “${FILTERS.find(option => option.id === filter)?.label}”`}. Abra uma para ver a chave,
            o confronto item a item e a resposta do Sienge.
          </p>
        </>
      )}

      <Drawer
        open={selected !== null}
        onClose={() => setOpenId(null)}
        title={selected ? `NF-e ${selected.nfeNumber} · série ${selected.nfeSeries}` : 'Entrada de nota'}
        description={selected ? supplierOf(selected) : undefined}
        width="lg"
      >
        {selected && (
          <EntryDetail
            key={selected.id}
            workId={workId}
            entry={selected}
            today={today}
            who={who(selected)}
            userName={userName}
            canMove={canMove}
            onChanged={replace}
          />
        )}
      </Drawer>
    </section>
  );
}

/** A entrada como foi gravada: chave, pedido, confronto item a item, resposta do Sienge e o aviso. Desde
 * 11/12/2026, o aviso do insumo fora do estoque, a exclusão (quando dá) e, na excluída, quando, quem e por quê. */
function EntryDetail({
  workId,
  entry,
  today,
  who,
  userName,
  canMove,
  onChanged,
}: {
  workId: string;
  entry: StockEntryRecord;
  today: string;
  who: string;
  userName: (profileId: string) => string;
  canMove: boolean;
  onChanged: (entry: StockEntryRecord) => void;
}) {
  const ids = useId();
  const unmoved = entry.status === 'launched' ? unmovedLinesOf(entry) : [];
  /** Acabou de ser excluída aqui: o foco vai para o aviso de "Excluída", porque a seção (e o botão) somem. */
  const [excludedNow, setExcludedNow] = useState(false);
  const excludedNotice = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (excludedNow && entry.status === 'excluded') excludedNotice.current?.focus();
  }, [excludedNow, entry.status]);
  const field = (label: string, value: string, extra?: string) => (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-slate-500">{label}</dt>
      <dd className="text-sm break-words text-slate-900 tabular-nums">{value}</dd>
      {extra && <dd className="text-xs break-words text-slate-500 tabular-nums">{extra}</dd>}
    </div>
  );
  const siengeTone =
    entry.status === 'refused'
      ? 'callout-danger'
      : entry.status === 'launched' || entry.status === 'excluded'
        ? 'callout-info'
        : 'callout-warning';
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <span className="self-start">
          <StatusBadge status={entry.status} />
        </span>
        <p className="text-sm text-slate-600">{statusDetail(entry, today, userName)}</p>
      </div>

      {entry.status === 'sending' && (
        <p role="status" className="callout callout-warning">
          {STOCK_ENTRY_MESSAGES.sending}
        </p>
      )}

      {entry.status === 'excluded' && (
        <p ref={excludedNotice} tabIndex={-1} role="status" className="callout callout-info focus:outline-none">
          {STOCK_ENTRY_MESSAGES.excluded}
        </p>
      )}

      {unmoved.length > 0 && (
        <div className="callout callout-warning flex flex-col gap-1.5">
          <p className="font-semibold">{unmoved.length === 1 ? 'Insumo fora do estoque' : 'Insumos fora do estoque'}</p>
          <p>{STOCK_ENTRY_MESSAGES.unmoved(unmoved.length)}</p>
          <ul className="list-disc pl-5">
            {unmoved.map(line => (
              <li key={line.resourceId} className="break-words">
                {line.description} <span className="text-amber-800/80 tabular-nums">(insumo {line.resourceId} no Sienge)</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <dl className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
        {field('Bipada em', fullWhen(entry.createdAt), `por ${who}`)}
        {field('Fornecedor', supplierOf(entry), entry.supplierName ? `CNPJ ${formatCnpj(entry.supplierCnpj)}` : undefined)}
        {field('Emitida em', entry.issueDate ? formatDate(entry.issueDate) : '—')}
        {field('Valor dos itens', money(entry.total))}
        {field(entry.purchaseOrderIds.length > 1 ? 'Pedidos' : 'Pedido', orders(entry.purchaseOrderIds))}
        {field(
          'Nota de compra no Sienge',
          entry.invoiceSequential ? String(entry.invoiceSequential) : '—',
          entry.status === 'excluded' && entry.invoiceSequential ? 'excluída no Sienge' : undefined,
        )}
        {entry.status === 'excluded' &&
          field('Excluída em', entry.excludedAt ? fullWhen(entry.excludedAt) : '—', `por ${excluderOf(entry, userName)}`)}
        {field('Aviso ao Suprimentos', entry.notifiedAt ? fullWhen(entry.notifiedAt) : entry.status === 'divergent' ? 'não enviado' : '—')}
        <div className="min-w-0 sm:col-span-2">
          <dt className="text-xs font-semibold text-slate-500">Chave de acesso</dt>
          <dd className="text-[13px] break-all text-slate-700 tabular-nums">{formatNfeKeyGroups(entry.nfeKey)}</dd>
        </div>
        {entry.status === 'excluded' && (
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-xs font-semibold text-slate-500">Motivo da exclusão</dt>
            <dd className="text-sm break-words whitespace-pre-line text-slate-900">{entry.exclusionReason || '—'}</dd>
          </div>
        )}
      </dl>

      {entry.error && (
        <div className={`callout ${siengeTone} flex flex-col gap-1`}>
          <p className="font-semibold">
            {entry.status === 'divergent' ? 'Observação' : 'Resposta do Sienge'}
            {entry.siengeStatus ? ` (código ${entry.siengeStatus})` : ''}
          </p>
          <p className="break-words">{entry.error}</p>
        </div>
      )}

      <section aria-labelledby={`${ids}lines`} className="flex flex-col gap-2">
        <h3 id={`${ids}lines`} className="text-sm font-semibold text-slate-900">
          Confronto item a item ·{' '}
          {entry.failing ? `${entry.failing === 1 ? '1 item' : `${quantity(entry.failing)} itens`} com diferença` : 'tudo bateu'}
        </h3>
        {entry.lines.length === 0 ? (
          <p className="text-sm text-slate-500">A entrada foi gravada sem as linhas do confronto.</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {entry.lines.map(line => {
              const conversion = entryLineConversion(line);
              return (
                <li
                  key={line.index}
                  className={`flex flex-col gap-1.5 rounded-xl border px-3 py-2.5 ${
                    line.issues.length ? 'border-danger-ring bg-danger-soft/40' : 'border-slate-200 bg-white'
                  }`}
                >
                  <p className="text-sm font-semibold break-words text-slate-900">
                    {line.index}. {line.description || 'Item sem descrição'}
                  </p>
                  <p className="text-xs text-slate-600 tabular-nums">
                    Nota: {quantity(line.quantity)} {line.unit} · unitário {money(line.unitNet)} · total {money(line.totalNet)}
                  </p>
                  <p className="text-xs break-words text-slate-600 tabular-nums">
                    {line.purchaseOrderId !== null
                      ? `Pedido: PP ${line.purchaseOrderId}, item ${line.itemNumber ?? '—'} · ${line.orderDescription || 'sem descrição'}${
                          line.orderUnit ? ` (${line.orderUnit})` : ''
                        }${line.orderNetPrice !== null ? ` · preço líquido ${money(line.orderNetPrice)}` : ''}${
                          line.open !== null ? ` · pendente ${quantity(line.open)}${line.orderUnit ? ` ${line.orderUnit}` : ''}` : ''
                        }`
                      : 'Pedido: sem item ligado'}
                    {line.pairOrigin ? ` · par ${PAIR_ORIGIN_LABEL[line.pairOrigin]}` : ''}
                  </p>
                  {conversion && (
                    <p className="text-xs break-words text-slate-600 tabular-nums">
                      Na unidade do pedido: <span className="font-semibold text-slate-900">{conversion}</span>
                      {line.unitOrigin ? ` · unidade: ${UNIT_ORIGIN_LABEL[line.unitOrigin]}` : ''}
                    </p>
                  )}
                  {line.issues.length ? (
                    <ul className="flex flex-col gap-1 text-[13px] leading-5 text-rose-800">
                      {line.issues.map((issue, at) => (
                        <li key={at} className="flex gap-1.5">
                          <span aria-hidden className="font-bold">
                            ✕
                          </span>
                          <span>{issue.message}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className={`${BADGE_TONE.good} self-start`}>Bateu</span>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {canMove && canExcludeStockEntry(entry) && (
        <ExcludeSection
          workId={workId}
          entry={entry}
          onExcluded={next => {
            setExcludedNow(true);
            onChanged(next);
          }}
        />
      )}
    </div>
  );
}

/** "Excluir lançamento" (11/12/2026). A API do Sienge não exclui nota de compra: a seção diz os dois passos
 * (excluir lá, confirmar aqui), pede o motivo e manda conferir. A própria seção é a confirmação: sem
 * `window.confirm`, e nada muda no Obra 360 enquanto a nota estiver no Sienge (a rota responde 409 com a frase,
 * que aparece aqui sem fechar o detalhe). */
function ExcludeSection({
  workId,
  entry,
  onExcluded,
}: {
  workId: string;
  entry: StockEntryRecord;
  onExcluded: (entry: StockEntryRecord) => void;
}) {
  const ids = useId();
  const reasonField = useRef<HTMLTextAreaElement>(null);
  const [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);
  /** Motivo curto demais ao confirmar: o campo fica marcado até a pessoa escrever o bastante. */
  const [tooShort, setTooShort] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const size = cleanReason(reason).length;
  const shortNow = tooShort && size < EXCLUSION_REASON_MIN;
  const sequential = entry.invoiceSequential;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending) return;
    setError(null);
    if (size < EXCLUSION_REASON_MIN) {
      setTooShort(true);
      reasonField.current?.focus();
      return;
    }
    setSending(true);
    try {
      const response = await excludeStockEntry(workId, { entryId: entry.id, key: entry.nfeKey, reason: cleanReason(reason) });
      onExcluded(response.entry);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível excluir o lançamento. Tente novamente.');
    } finally {
      setSending(false);
    }
  };

  return (
    <section aria-labelledby={`${ids}title`} className="flex flex-col gap-3 rounded-xl border border-danger-ring bg-white px-4 py-4">
      <h3 id={`${ids}title`} className="text-sm font-semibold text-slate-900">
        Excluir lançamento
      </h3>
      <p className="text-sm text-slate-600">
        A API do Sienge não exclui nota de compra. Por isso a exclusão tem dois passos, e o Obra 360 só marca a entrada depois de conferir
        no Sienge:
      </p>
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm text-slate-700">
        <li>
          Exclua no Sienge a nota de compra <span className="font-semibold tabular-nums">Nº {sequential}</span> (ou peça ao Suprimentos para
          excluí-la).
        </li>
        <li>
          Volte aqui, escreva o motivo e confirme. O Obra 360 confere no Sienge que a nota sumiu, marca a entrada como “Excluída” e libera a
          chave da NF-e para ser bipada de novo.
        </li>
      </ol>
      <form className="flex flex-col gap-3" onSubmit={event => void submit(event)} noValidate>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${ids}reason`} className="text-sm font-semibold text-slate-800">
            Motivo da exclusão <span className="font-normal text-slate-500">(obrigatório)</span>
          </label>
          <textarea
            ref={reasonField}
            id={`${ids}reason`}
            className="field min-h-24 resize-y"
            value={reason}
            onChange={event => setReason(event.target.value)}
            maxLength={EXCLUSION_REASON_MAX}
            disabled={sending}
            required
            aria-invalid={shortNow || undefined}
            aria-describedby={`${ids}count${shortNow ? ` ${ids}short` : ''}`}
            placeholder="Ex.: nota lançada no pedido errado; o Suprimentos excluiu no Sienge para lançar de novo."
          />
          <p id={`${ids}count`} className="text-xs text-slate-500 tabular-nums">
            {size} de {EXCLUSION_REASON_MAX} caracteres · mínimo {EXCLUSION_REASON_MIN}
          </p>
          {shortNow && (
            <p id={`${ids}short`} className="text-xs font-semibold text-rose-800">
              Escreva o motivo da exclusão (pelo menos {EXCLUSION_REASON_MIN} caracteres).
            </p>
          )}
        </div>
        {error && (
          <p role="alert" className="callout callout-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="button-danger min-h-11" disabled={sending}>
            {sending ? 'Conferindo no Sienge…' : 'Conferir e excluir'}
          </button>
          {sending && (
            <span role="status" className="text-xs text-slate-500">
              Conferindo se a nota de compra {sequential} ainda está no Sienge…
            </span>
          )}
        </div>
      </form>
    </section>
  );
}
