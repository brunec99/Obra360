'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ExternalLink, RefreshCw, ShoppingCart } from 'lucide-react';
import {
  isHiddenPurchaseStatus,
  PURCHASE_TAG_LABELS,
  PURCHASE_TAG_NAMES,
  PURCHASE_TAGS,
  purchasesByPackage,
  summarizePurchases,
  type PurchaseRow,
  type PurchaseStatus,
  type PurchaseTag,
  type PurchasesPortfolioResponse,
} from '@/domain/purchases';
import { PENDING_CHANGED_EVENT } from '@/modules/pendencias/api';
import { pendingPath, TAG_SOLID, TAG_TONE } from '@/modules/pendencias/parts';
import { Callout, LoadState } from '@/modules/planejamento/ui';
import { formatDate } from '@/shared/format';
import { DashboardTabs, type DashboardExtraTab } from '../dashboard-tabs';
import { errorText, fetchPurchasesPortfolio } from './api';
import { PurchaseCardDialog } from './purchase-card-dialog';
import {
  cardCell,
  failedWorkLabels,
  filterPurchaseRows,
  footerText,
  hasPurchaseFilters,
  kpiCards,
  leadTimeText,
  NO_PURCHASE_FILTERS,
  packageOptions,
  pickLinkWork,
  purchasesPath,
  responsibleOptions,
  serviceDetail,
  statusChipText,
  statusOptions,
  toggleItem,
  toggleKpi,
  unlinkedSummary,
  withShowHidden,
  workLabel,
  workOptions,
  worksWithoutLob,
  worksWithPurchases,
  type KpiCard,
  type PurchaseFilters,
  type PurchasesParams,
  type PurchasesScreen,
} from './purchases-view';
import { ServiceLinksView } from './service-links-view';

/** Aba "Compras" do Dashboard geral (central de compras, fase 1, 09/12/2026, modelo aprovado "Central de compras ·
 * fase 1"). De cima para baixo, como a Tela 1 do modelo: cabeçalho e abas iguais aos da aba Estoque, o alternador
 * "Compras previstas | Ligar serviços" (a Tela 3 mora no mesmo endereço), os quatro cartões que filtram a lista
 * (regra 9), os filtros (regra 10, todos na URL), a lista ordenada por "começar até", o rodapé com o que ficou de
 * fora (regra 8), o bloco "Por pacote" (regra 13) e "O que a aba não mostra". Toda conta vem de
 * `@/domain/purchases` e já chega pronta na resposta de /api/compras/geral; aqui só se filtra e desenha.
 *
 * "Criar card" (regra 11) abre `PurchaseCardDialog`, o formulário do quadro já preenchido; criado o card, a aba relê.
 * A aba também relê quando um card nasce fora dela na mesma janela (`PENDING_CHANGED_EVENT`: a Claudia). A URL
 * acompanha cada escolha com `history.replaceState`, como as abas Obras e Acessos: o link copiado reproduz a visão
 * sem que cada tecla da busca volte ao servidor. Obra sem Linha de Balanço e obra que falhou na leitura são avisadas
 * discretamente, sem derrubar as outras. */

type Ready = Extract<PurchasesPortfolioResponse, { available: true }>;
type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'unavailable'; message: string }
  | { status: 'ready'; data: Ready; readAt: Date };

const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const CONFIG_PATH = '/configuracoes';

function usePurchasesPortfolio() {
  const [state, setState] = useState<State>({ status: 'loading' });
  const version = useRef(0);
  const inFlight = useRef(false);
  /** Lê a aba. Em silêncio, a tela que já está pronta fica como está se a leitura falhar, e uma leitura em curso
   * não é repetida (o diálogo avisa a janela E pede a releitura: uma só basta). */
  const load = useCallback(async (silent: boolean) => {
    if (silent && inFlight.current) return;
    const seen = ++version.current;
    inFlight.current = true;
    try {
      const response = await fetchPurchasesPortfolio();
      if (version.current !== seen) return;
      setState(
        response.available ? { status: 'ready', data: response, readAt: new Date() } : { status: 'unavailable', message: response.message },
      );
    } catch (cause) {
      if (version.current !== seen) return;
      setState(previous =>
        silent && previous.status === 'ready'
          ? previous
          : { status: 'error', message: errorText(cause, 'Falha ao carregar as compras previstas.') },
      );
    } finally {
      if (version.current === seen) inFlight.current = false;
    }
  }, []);
  useEffect(() => {
    void load(true);
  }, [load]);
  useEffect(() => {
    const onChanged = () => void load(true);
    window.addEventListener(PENDING_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(PENDING_CHANGED_EVENT, onChanged);
  }, [load]);
  const retry = useCallback(() => {
    setState({ status: 'loading' });
    void load(false);
  }, [load]);
  const reload = useCallback(() => void load(true), [load]);
  return { state, retry, reload };
}

export function PurchasesPortfolio({ initial, tabs }: { initial: PurchasesParams; tabs: readonly DashboardExtraTab[] }) {
  const { state, retry, reload } = usePurchasesPortfolio();
  const [params, setParams] = useState<PurchasesParams>(initial);
  // A URL acompanha cada escolha, sem recarregar nem rolar (como nas abas Obras e Acessos).
  const update = (next: PurchasesParams) => {
    setParams(next);
    window.history.replaceState(null, '', purchasesPath(next));
  };
  return (
    <div>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          <span
            aria-hidden
            className="mt-1 hidden h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-800 text-white shadow-md shadow-brand-900/20 ring-1 ring-brand-900/10 sm:grid"
          >
            <ShoppingCart size={24} strokeWidth={2.2} />
          </span>
          <div className="min-w-0">
            <p className="eyebrow">Dashboard geral · Todas as obras</p>
            <h1 className="page-title">Compras previstas</h1>
            <p className="mt-1 text-sm text-slate-500">
              O que cada obra precisa comprar, pela Linha de Balanço: até quando começar a compra e se o card já está no Quadro de
              Restrições
            </p>
          </div>
        </div>
      </header>
      <DashboardTabs active="compras" tabs={tabs} />
      {state.status === 'loading' && <LoadState />}
      {state.status === 'error' && (
        <div className="panel p-6">
          <p role="alert" className="text-sm font-semibold text-slate-800">
            Não foi possível carregar as compras previstas.
          </p>
          <p className="mt-1 text-sm text-slate-500">{state.message || 'Verifique a conexão e tente de novo.'}</p>
          <button type="button" className="button-ghost mt-4" onClick={retry}>
            <RefreshCw size={15} aria-hidden />
            Tentar de novo
          </button>
        </div>
      )}
      {state.status === 'unavailable' && <Notice title="A central de compras ainda não está disponível.">{state.message}</Notice>}
      {state.status === 'ready' && <Ready data={state.data} readAt={state.readAt} params={params} update={update} reload={reload} />}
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

const SCREENS: { id: PurchasesScreen; label: string }[] = [
  { id: 'lista', label: 'Compras previstas' },
  { id: 'ligar', label: 'Ligar serviços' },
];

function Ready({
  data,
  readAt,
  params,
  update,
  reload,
}: {
  data: Ready;
  readAt: Date;
  params: PurchasesParams;
  update: (next: PurchasesParams) => void;
  reload: () => void;
}) {
  const noLob = useMemo(() => worksWithoutLob(data.works, data.failedWorks), [data.works, data.failedWorks]);
  const failed = useMemo(() => failedWorkLabels(data.works, data.failedWorks), [data.works, data.failedWorks]);
  const linkWorkId = pickLinkWork(data.works, params.linkWorkId);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Tela" data-tour="compras-telas" className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
          {SCREENS.map(screen => {
            const on = params.screen === screen.id;
            return (
              <button
                key={screen.id}
                type="button"
                aria-pressed={on}
                onClick={() => update({ ...params, screen: screen.id })}
                className={`rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors ${on ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                {screen.label}
              </button>
            );
          })}
        </div>
        {data.canEdit && (
          <Link href={CONFIG_PATH} className="text-link text-xs">
            Configurações › Pacotes de compra
          </Link>
        )}
      </div>
      {failed.length > 0 && (
        <div className="mb-4">
          <Callout tone="warning" role="status">
            Não foi possível ler {failed.join(', ')}: a lista segue sem {failed.length === 1 ? 'ela' : 'elas'}. Tente de novo em instantes.
          </Callout>
        </div>
      )}
      {params.screen === 'ligar' ? (
        <ServiceLinksView
          works={data.works}
          workId={linkWorkId}
          onPickWork={workId => update({ ...params, linkWorkId: workId })}
          onSaved={reload}
        />
      ) : (
        <PurchasesList
          data={data}
          readAt={readAt}
          noLob={noLob.map(workLabel)}
          filters={params.filters}
          setFilters={filters => update({ ...params, filters })}
          openLinks={() => update({ ...params, screen: 'ligar' })}
          reload={reload}
        />
      )}
    </>
  );
}

// ─── Tela 1: a lista ────────────────────────────────────────────────────────────────────────────────

const KPI_TONE: Record<KpiCard['tone'], { box: string; value: string }> = {
  main: { box: 'border-primary-ring bg-primary-soft', value: 'text-primary-strong' },
  bad: { box: 'border-slate-200 bg-white', value: 'text-danger' },
  warn: { box: 'border-slate-200 bg-white', value: 'text-warning' },
  sem: { box: 'border-slate-200 bg-white', value: 'text-amber-900' },
};
/** Cor do chip de status (regra 8): o texto diz, a cor só ajuda a achar. */
const STATUS_TONE: Record<PurchaseStatus, string> = {
  atrasada: 'bg-danger-soft text-rose-800 ring-danger-ring',
  urgente: 'bg-warning-soft text-amber-800 ring-warning-ring',
  proximos: 'bg-primary-soft text-primary-ink ring-primary-ring',
  programada: 'bg-slate-100 text-slate-600 ring-slate-200',
  andamento: 'bg-success-soft text-emerald-800 ring-success-ring',
  concluida: 'bg-white text-slate-500 ring-slate-200',
  iniciado: 'bg-white text-slate-500 ring-slate-200',
};
const CHIP = 'inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold leading-4 ring-1 ring-inset';
const TH = 'px-3 py-2.5 text-left text-xs font-semibold text-slate-500';
const FILTER_LABEL = 'flex flex-col gap-1 text-xs font-semibold text-slate-600';

function TagBadge({ tag }: { tag: PurchaseTag }) {
  return (
    <span className={`${CHIP} ${TAG_TONE[tag]}`} title={PURCHASE_TAG_NAMES[tag]}>
      {PURCHASE_TAG_LABELS[tag]}
    </span>
  );
}
function WorkBadge({ code, name }: { code: string; name: string }) {
  return (
    <span
      title={name}
      className="inline-block rounded-md border border-primary-ring bg-primary-soft px-1.5 py-px text-[11px] font-bold text-primary-ink"
    >
      {code || name}
    </span>
  );
}

function PurchasesList({
  data,
  readAt,
  noLob,
  filters,
  setFilters,
  openLinks,
  reload,
}: {
  data: Ready;
  readAt: Date;
  noLob: string[];
  filters: PurchaseFilters;
  setFilters: (filters: PurchaseFilters) => void;
  openLinks: () => void;
  reload: () => void;
}) {
  const { rows, today, works } = data;
  const [creating, setCreating] = useState<PurchaseRow>();
  const summary = useMemo(() => summarizePurchases(rows, today), [rows, today]);
  const shown = useMemo(() => filterPurchaseRows(rows, filters, today), [rows, filters, today]);
  const byPackage = useMemo(() => purchasesByPackage(rows, today), [rows, today]);
  const packages = useMemo(() => packageOptions(rows), [rows]);
  const responsibles = useMemo(() => responsibleOptions(rows), [rows]);
  const chips = useMemo(() => workOptions(works), [works]);
  const visible = rows.filter(r => !isHiddenPurchaseStatus(r.status)).length;
  const canCreate = new Map(works.map(w => [w.workId, w.canCreateCards]));
  const unlinked = unlinkedSummary(works);
  const patch = (next: Partial<PurchaseFilters>) => setFilters({ ...filters, ...next });
  // A linha que acabou de ganhar card some do diálogo: a releitura troca `rows` e o `creating` já não serve.
  const creatingRow = creating && rows.find(r => r.key === creating.key && !r.card) ? creating : undefined;

  const footer = footerText({
    shown: shown.length,
    visible,
    summary,
    showHidden: filters.showHidden,
    noLob,
    readAt: `${formatDate(today)} ${TIME.format(readAt)}`,
  });

  if (!rows.length)
    return (
      <>
        <div className="panel p-6" role="status">
          <p className="text-sm font-semibold text-slate-800">Nenhuma compra prevista ainda.</p>
          <p className="mt-1 text-sm text-slate-500">
            Uma compra nasce quando um serviço da Linha de Balanço é ligado a um pacote de compra (regras 3 e 5 do modelo).{' '}
            {data.packages.length
              ? 'Os pacotes já estão cadastrados: falta ligar os serviços de cada obra.'
              : 'Primeiro cadastre os pacotes em Configurações › Pacotes de compra; depois ligue os serviços de cada obra.'}
            {unlinked ? ` Hoje ${unlinked}.` : ''}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="button" onClick={openLinks}>
              Ligar serviços
            </button>
            {data.canEdit && (
              <Link href={CONFIG_PATH} className="button-ghost">
                Configurações › Pacotes de compra
              </Link>
            )}
          </div>
        </div>
        {noLob.length > 0 && <p className="mt-3 text-xs text-slate-500">Sem Linha de Balanço lançada: {noLob.join(', ')}.</p>}
      </>
    );

  return (
    <>
      <section aria-label="Resumo das compras" data-tour="compras-cartoes" className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpiCards(summary, worksWithPurchases(rows)).map(card => {
          const on = filters.kpi === card.id;
          const tone = KPI_TONE[card.tone];
          return (
            <button
              key={card.id}
              type="button"
              aria-pressed={on}
              title={on ? 'Clique para tirar o filtro' : 'Clique para filtrar a lista'}
              onClick={() => setFilters(toggleKpi(filters, card.id))}
              className={`grid gap-0.5 rounded-xl border px-4 py-3 text-left shadow-card transition-shadow ${tone.box} ${on ? 'ring-2 ring-primary' : 'hover:ring-2 hover:ring-primary-ring'}`}
            >
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{card.label}</span>
              <span className={`text-2xl font-bold leading-tight tabular-nums ${tone.value}`}>{card.value}</span>
              <span className="text-xs text-slate-500">{card.hint}</span>
            </button>
          );
        })}
      </section>

      <section aria-label="Compras previstas" data-tour="compras-lista" className="panel mb-4 flex flex-col">
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2.5 border-b border-slate-100 px-4 py-3.5">
          <div role="group" aria-label="Obra" className={FILTER_LABEL}>
            Obra
            <div className="flex flex-wrap gap-1">
              {chips.map(work => {
                const on = filters.works.includes(work.workId);
                return (
                  <button
                    key={work.workId}
                    type="button"
                    aria-pressed={on}
                    title={work.name}
                    onClick={() => patch({ works: toggleItem(filters.works, work.workId) })}
                    className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      on ? 'border-primary bg-primary text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300'
                    }`}
                  >
                    {workLabel(work)}
                  </button>
                );
              })}
            </div>
          </div>
          <label className={`${FILTER_LABEL} flex-[0_1_200px]`}>
            Pacote
            <select className="field" value={filters.packageId} onChange={event => patch({ packageId: event.target.value })}>
              <option value="">Todos</option>
              {packages.map(pkg => (
                <option key={pkg.id} value={pkg.id}>
                  {PURCHASE_TAG_LABELS[pkg.tag]} · {pkg.name}
                </option>
              ))}
            </select>
          </label>
          <div role="group" aria-label="Etiqueta" className={FILTER_LABEL}>
            Etiqueta
            <div className="flex gap-1">
              {PURCHASE_TAGS.map(tag => {
                const on = filters.tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={on}
                    title={PURCHASE_TAG_NAMES[tag]}
                    onClick={() => patch({ tags: toggleItem(filters.tags, tag) })}
                    className={`rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset transition-colors ${on ? TAG_SOLID[tag] : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'}`}
                  >
                    {PURCHASE_TAG_LABELS[tag]}
                  </button>
                );
              })}
            </div>
          </div>
          <label className={`${FILTER_LABEL} flex-[0_1_170px]`}>
            Status
            <select
              className="field"
              value={filters.status}
              onChange={event => patch({ status: event.target.value as PurchaseFilters['status'] })}
            >
              <option value="">Todos</option>
              {statusOptions(filters.showHidden).map(option => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className={`${FILTER_LABEL} flex-[0_1_180px]`}>
            Responsável
            <select className="field" value={filters.responsibleId} onChange={event => patch({ responsibleId: event.target.value })}>
              <option value="">Todos</option>
              {responsibles.map(person => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
          <label className={`${FILTER_LABEL} min-w-0 flex-[1_1_200px]`}>
            Buscar
            <input
              type="search"
              className="field"
              placeholder="pacote, serviço, obra"
              value={filters.query}
              onChange={event => patch({ query: event.target.value })}
            />
          </label>
          <label className="flex items-center gap-2 py-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="h-[18px] w-[18px]"
              checked={filters.showHidden}
              onChange={event => setFilters(withShowHidden(filters, event.target.checked))}
            />
            Mostrar concluídas e serviços já iniciados
          </label>
          {hasPurchaseFilters(filters) && (
            <button type="button" className="text-link py-2 text-xs" onClick={() => setFilters(NO_PURCHASE_FILTERS)}>
              Limpar filtros
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th scope="col" className={`${TH} pl-4`}>
                  Começar até
                </th>
                <th scope="col" className={TH}>
                  Status
                </th>
                <th scope="col" className={TH}>
                  Obra
                </th>
                <th scope="col" className={TH}>
                  Pacote
                </th>
                <th scope="col" className={TH}>
                  Serviço na Linha de Balanço
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  Lead time
                </th>
                <th scope="col" className={TH}>
                  Card no quadro
                </th>
                <th scope="col" className={TH}>
                  Responsável
                </th>
                <th scope="col" className={`${TH} pr-4`}>
                  <span className="sr-only">Ação</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-6 text-center text-sm text-slate-500">
                    Nenhuma compra com estes filtros.{' '}
                    <button type="button" className="text-link" onClick={() => setFilters(NO_PURCHASE_FILTERS)}>
                      Limpar filtros
                    </button>
                  </td>
                </tr>
              )}
              {shown.map(row => {
                const hidden = isHiddenPurchaseStatus(row.status);
                const card = cardCell(row);
                return (
                  <tr key={row.key} className={`border-t border-slate-100 align-top ${hidden ? 'text-slate-400' : 'text-slate-700'}`}>
                    <td className={`whitespace-nowrap py-2 pl-4 pr-3 font-bold tabular-nums ${hidden ? '' : 'text-slate-900'}`}>
                      {formatDate(row.startBy)}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`${CHIP} ${STATUS_TONE[row.status]}`}>{statusChipText(row, today)}</span>
                    </td>
                    <td className="px-3 py-2">
                      <WorkBadge code={row.workCode} name={row.workName} />
                    </td>
                    <td className="px-3 py-2">
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <TagBadge tag={row.tag} />
                        <span className={hidden ? '' : 'text-slate-900'}>{row.packageName}</span>
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span className={`block font-semibold ${hidden ? '' : 'text-slate-900'}`}>{row.serviceName}</span>
                      <small className="block text-xs text-slate-500">{serviceDetail(row)}</small>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                      {leadTimeText(row.leadTimeDays)}
                      {row.leadTimeOverridden && (
                        <span
                          title="Lead time ajustado na ligação do serviço (diferente do padrão do pacote)"
                          className="ml-0.5 text-slate-400"
                        >
                          *<span className="sr-only"> ajustado na ligação</span>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span className={card.missing ? 'font-bold text-amber-800' : `font-semibold ${hidden ? '' : 'text-slate-900'}`}>
                        {card.text}
                      </span>
                      {card.details.map(detail => (
                        <small key={detail} className={`block text-xs ${detail === 'pede o pacote' ? 'text-amber-800' : 'text-slate-500'}`}>
                          {detail}
                        </small>
                      ))}
                    </td>
                    <td className="px-3 py-2">{row.card ? row.card.responsibleName : <span className="text-slate-400">—</span>}</td>
                    <td className="whitespace-nowrap py-2 pl-3 pr-4 text-right">
                      {row.card ? (
                        <Link
                          href={pendingPath(row.workId, row.card.id)}
                          className="text-link inline-flex items-center gap-1 text-xs"
                          title="Abre o card no Quadro de Restrições da obra"
                        >
                          Abrir no quadro
                          <ExternalLink size={12} aria-hidden />
                        </Link>
                      ) : hidden ? (
                        <span className="text-xs text-slate-400">—</span>
                      ) : canCreate.get(row.workId) ? (
                        <button type="button" className="button-ghost px-2.5 py-1 text-xs" onClick={() => setCreating(row)}>
                          Criar card
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400" title="Criar card pede o módulo Quadro de Restrições nesta obra">
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
          <span>{footer}</span>
          {shown.some(r => r.leadTimeOverridden) && <span>* lead time ajustado na ligação do serviço</span>}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-label="Por pacote" data-tour="compras-por-pacote" className="panel">
          <div className="border-b border-slate-100 px-4 py-3.5">
            <h2 className="text-[15px] font-semibold text-slate-900">
              Por pacote <span className="text-xs font-normal text-slate-500">· bloco de apoio, só leitura</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Pacotes com compra prevista em mais de uma obra nos próximos 12 meses: é onde o Suprimentos vê o que dá para cotar junto.
              Embrião do Mapa (fase 2) e dos lotes (fase 3).
            </p>
          </div>
          {byPackage.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-sm" aria-label="Compras previstas por pacote">
                <thead>
                  <tr className="border-b border-slate-200">
                    <th scope="col" className={`${TH} pl-4`}>
                      Pacote
                    </th>
                    <th scope="col" className={TH}>
                      Obras
                    </th>
                    <th scope="col" className={TH}>
                      Próximo "começar até"
                    </th>
                    <th scope="col" className={`${TH} text-right`}>
                      Previstas
                    </th>
                    <th scope="col" className={`${TH} text-right`}>
                      Atrasadas
                    </th>
                    <th scope="col" className={`${TH} pr-4 text-right`}>
                      Sem card
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {byPackage.map(group => (
                    <tr key={group.packageId} className="border-t border-slate-100">
                      <th scope="row" className="py-2 pl-4 pr-3 text-left font-semibold text-slate-900">
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <TagBadge tag={group.tag} />
                          {group.packageName}
                        </span>
                      </th>
                      <td className="px-3 py-2">
                        <span className="inline-flex flex-wrap gap-1">
                          {group.works.map(work => (
                            <WorkBadge key={work.workId} code={work.workCode} name={work.workName} />
                          ))}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-bold tabular-nums text-slate-900">{formatDate(group.nextStartBy)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-900">{group.planned}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${group.late ? 'font-bold text-danger' : 'text-slate-400'}`}>
                        {group.late}
                      </td>
                      <td
                        className={`py-2 pl-3 pr-4 text-right tabular-nums ${group.withoutCard ? 'font-bold text-amber-800' : 'text-slate-400'}`}
                      >
                        {group.withoutCard}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p role="status" className="px-4 py-4 text-sm text-slate-500">
              Nenhum pacote com compra prevista em mais de uma obra nos próximos 12 meses.
            </p>
          )}
        </section>
        <section aria-label="O que a aba não mostra" className="panel p-4">
          <h2 className="text-[15px] font-semibold text-slate-900">O que a aba não mostra</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[13px] text-slate-600">
            <li>
              <b className="font-semibold text-slate-800">Serviço sem pacote ligado</b> não vira compra prevista. A tela "Ligar serviços"
              mostra quantos faltam por obra{unlinked ? `: ${unlinked}.` : '; hoje nenhum falta.'}{' '}
              <button type="button" className="text-link" onClick={openLinks}>
                Ligar serviços
              </button>
            </li>
            <li>
              <b className="font-semibold text-slate-800">Obra sem Linha de Balanço lançada</b> não entra.
              {noLob.length ? ` Hoje: ${noLob.join(', ')}.` : ' Hoje todas as suas obras têm.'}
            </li>
            <li>
              <b className="font-semibold text-slate-800">Serviço já iniciado</b> (primeiro bloco com início real) e{' '}
              <b className="font-semibold text-slate-800">compra com card Concluído</b> saem da lista e ficam no rodapé.
            </li>
            <li>
              Card <b className="font-semibold text-slate-800">Cancelado</b> não conta como card: a compra volta a "sem card".
            </li>
          </ul>
        </section>
      </div>

      {creatingRow && (
        <PurchaseCardDialog
          row={creatingRow}
          people={data.people[creatingRow.workId] ?? []}
          today={today}
          onClose={() => setCreating(undefined)}
          onCreated={reload}
        />
      )}
    </>
  );
}
