'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CalendarRange, RefreshCw } from 'lucide-react';
import { filterSupplyRows, SUPPLY_KIND_LABELS, SUPPLY_KINDS, type SupplyPortfolioResponse } from '@/domain/supply';
import { LoadState } from '@/modules/planejamento/ui';
import { errorText, fetchSupplyPortfolio } from '@/modules/suprimentos/api';
import { formatDate } from '@/shared/format';
import { DashboardTabs, type DashboardExtraTab } from '../dashboard-tabs';
import { ContractDialog } from './contract-dialog';
import { SupplyGantt } from './supply-gantt';
import { SupplyList } from './supply-list';
import { SupplyNoDate } from './supply-no-date';
import {
  baseSupplyRows,
  bySituation,
  clearSupplyFilters,
  effectiveWorkIds,
  failedWorksText,
  FALLBACK_WORK_COLOR,
  footerText,
  ganttGroups,
  hasSupplyFilters,
  inRange,
  listRows,
  noDateRows,
  scheduledWorkIds,
  sortWorks,
  supplyKpis,
  supplyPath,
  supplyRange,
  toggleKind,
  toggleSituation,
  toggleWork,
  workColors,
  workLabel,
  worksWithoutMapping,
  type SupplyKpiCard,
  type SupplyParams,
  type SupplyView,
  type SupplyWindow,
} from './supply-view';

/** Aba "Suprimentos" do Dashboard geral (cronograma de suprimentos, 15/12/2026, modelo aprovado "Cronograma de
 * suprimentos", Tela 1; substitui a aba Compras da central de 09/12). De cima para baixo: cabeçalho e abas iguais aos
 * da aba Estoque; os quatro cartões que filtram pela situação (atrasadas, começar em até 30 dias, próximos 90 dias,
 * sem data), contados com os filtros ativos; os filtros (obras com a cor de cada uma, tipo, janela e "mostrar serviços
 * já iniciados", D7, D8 e regra 12) e o alternador Cronograma | Lista, tudo guardado na URL; o cronograma por insumo
 * com a seção "Sem data" embaixo, ou a lista; o rodapé com o que ficou de fora e de quando é a leitura. Clicar numa
 * contratação abre a janela dela (etapa, responsável e próxima ação, regra 11).
 *
 * Toda conta vem de `@/domain/supply` e chega pronta de /api/suprimentos/geral; aqui só se filtra e desenha. A URL
 * acompanha cada escolha com `history.replaceState`, como nas abas Obras e Compras: o link copiado reproduz a visão. */

type Ready = Extract<SupplyPortfolioResponse, { available: true }>;
type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'unavailable'; message: string }
  | { status: 'ready'; data: Ready; readAt: Date };

const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const CONFIG_PATH = '/configuracoes';

function useSupplyPortfolio() {
  const [state, setState] = useState<State>({ status: 'loading' });
  const version = useRef(0);
  /** Lê a aba. Em silêncio, a tela que já está pronta fica como está se a leitura falhar. */
  const load = useCallback(async (silent: boolean) => {
    const seen = ++version.current;
    try {
      const response = await fetchSupplyPortfolio();
      if (version.current !== seen) return;
      setState(
        response.available ? { status: 'ready', data: response, readAt: new Date() } : { status: 'unavailable', message: response.message },
      );
    } catch (cause) {
      if (version.current !== seen) return;
      setState(previous =>
        silent && previous.status === 'ready'
          ? previous
          : { status: 'error', message: errorText(cause, 'Falha ao carregar o cronograma de suprimentos.') },
      );
    }
  }, []);
  useEffect(() => {
    void load(true);
  }, [load]);
  const retry = useCallback(() => {
    setState({ status: 'loading' });
    void load(false);
  }, [load]);
  const reload = useCallback(() => void load(true), [load]);
  return { state, retry, reload };
}

export function SupplyPortfolio({ initial, tabs }: { initial: SupplyParams; tabs: readonly DashboardExtraTab[] }) {
  const { state, retry, reload } = useSupplyPortfolio();
  const [params, setParams] = useState<SupplyParams>(initial);
  // A URL acompanha cada escolha, sem recarregar nem rolar (como nas abas Obras e Acessos).
  const update = (next: SupplyParams) => {
    setParams(next);
    window.history.replaceState(null, '', supplyPath(next));
  };
  return (
    <div className="min-w-0">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          <span
            aria-hidden
            className="mt-1 hidden h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-800 text-white shadow-md shadow-brand-900/20 ring-1 ring-brand-900/10 sm:grid"
          >
            <CalendarRange size={24} strokeWidth={2.2} />
          </span>
          <div className="min-w-0">
            <p className="eyebrow">Dashboard geral · Todas as obras</p>
            <h1 className="page-title">Cronograma de suprimentos</h1>
            <p className="mt-1 text-sm text-slate-500">
              Até quando começar cada contratação, pela Linha de Balanço de cada obra: das etapas internas ao fornecedor, até a necessidade
              em obra
            </p>
          </div>
        </div>
      </header>
      <DashboardTabs active="suprimentos" tabs={tabs} />
      {state.status === 'loading' && <LoadState />}
      {state.status === 'error' && (
        <div className="panel p-6">
          <p role="alert" className="text-sm font-semibold text-slate-800">
            Não foi possível carregar o cronograma de suprimentos.
          </p>
          <p className="mt-1 text-sm text-slate-500">{state.message || 'Verifique a conexão e tente de novo.'}</p>
          <button type="button" className="button-ghost mt-4" onClick={retry}>
            <RefreshCw size={15} aria-hidden />
            Tentar de novo
          </button>
        </div>
      )}
      {state.status === 'unavailable' && (
        <div className="panel p-6" role="status">
          <p className="text-sm font-semibold text-slate-800">O cronograma de suprimentos ainda não está disponível.</p>
          <p className="mt-1 text-sm text-slate-500">{state.message}</p>
        </div>
      )}
      {state.status === 'ready' && <ReadyView data={state.data} readAt={state.readAt} params={params} update={update} reload={reload} />}
    </div>
  );
}

const KPI_TONE: Record<SupplyKpiCard['tone'], string> = {
  bad: 'text-danger',
  warn: 'text-warning',
  soon: 'text-[#1f5fae]',
  none: 'text-yellow-800',
};
const FILTER_LABEL = 'flex flex-col gap-1 text-xs font-semibold text-slate-600';
const VIEWS: { id: SupplyView; label: string }[] = [
  { id: 'cronograma', label: 'Cronograma' },
  { id: 'lista', label: 'Lista' },
];
const WINDOWS: { id: SupplyWindow; label: string }[] = [
  { id: '12', label: '12 meses' },
  { id: '24', label: '24 meses' },
  { id: 'tudo', label: 'Tudo' },
];

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
      {options.map(option => {
        const on = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(option.id)}
            className={`rounded-md px-3 py-1 text-sm font-semibold transition-colors ${on ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function chipClass(on: boolean) {
  return `inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${
    on ? 'border-primary bg-primary text-white' : 'border-slate-200 bg-white text-slate-700 enabled:hover:border-brand-300'
  }`;
}

function ReadyView({
  data,
  readAt,
  params,
  update,
  reload,
}: {
  data: Ready;
  readAt: Date;
  params: SupplyParams;
  update: (next: SupplyParams) => void;
  reload: () => void;
}) {
  const [openKey, setOpenKey] = useState<string>();
  const { rows, today, works, catalog } = data;
  const available = useMemo(() => scheduledWorkIds(works), [works]);
  const colors = useMemo(() => workColors(works), [works]);
  const chips = useMemo(() => sortWorks(works), [works]);
  const unmapped = useMemo(() => worksWithoutMapping(works), [works]);
  const selected = useMemo(() => effectiveWorkIds(params.works, available), [params.works, available]);

  const base = useMemo(() => baseSupplyRows(rows, params, available), [rows, params, available]);
  const range = useMemo(() => supplyRange(params.window, today, base), [params.window, today, base]);
  const inWindow = useMemo(() => base.filter(r => inRange(r, range)), [base, range]);
  const shown = useMemo(() => bySituation(inWindow, params.situation), [inWindow, params.situation]);
  const groups = useMemo(() => ganttGroups(shown, catalog), [shown, catalog]);
  const withoutDate = useMemo(() => noDateRows(shown), [shown]);
  const sortedList = useMemo(() => listRows(shown), [shown]);
  const ofWorks = useMemo(() => filterSupplyRows(rows, { workIds: selected, kinds: SUPPLY_KINDS, includeStarted: true }), [rows, selected]);
  const kpis = supplyKpis(inWindow, today);
  const failed = failedWorksText(data.failedWorks, works);
  const filtered = hasSupplyFilters(params);
  const clear = { label: 'Limpar filtros', onClick: () => update(clearSupplyFilters(params)) };
  const patch = (next: Partial<SupplyParams>) => update({ ...params, ...next });
  const openRow = openKey ? rows.find(r => r.key === openKey) : undefined;

  const footer = footerText({
    shown: shown.length,
    ofWorks,
    params,
    outsideWindow: base.length - inWindow.length,
    readAt: `${formatDate(today)} ${TIME.format(readAt)}`,
  });

  return (
    <>
      {failed && (
        <p role="status" className="callout callout-warning mb-4">
          {failed}
        </p>
      )}

      <section aria-label="Resumo das contratações" data-tour="suprimentos-kpis" className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map(card => {
          const on = params.situation === card.id;
          return (
            <button
              key={card.id}
              type="button"
              aria-pressed={on}
              title={on ? 'Clique para tirar o filtro' : 'Clique para filtrar'}
              onClick={() => patch({ situation: toggleSituation(params.situation, card.id) })}
              className={`grid min-w-0 gap-0.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-card transition-shadow ${on ? 'ring-2 ring-primary' : 'hover:ring-2 hover:ring-primary-ring'}`}
            >
              <span className="text-[11px] font-bold text-slate-500">{card.label}</span>
              <span className={`text-2xl font-bold leading-tight tabular-nums ${KPI_TONE[card.tone]}`}>{card.value}</span>
              <span className="text-xs text-slate-500">{card.hint}</span>
            </button>
          );
        })}
      </section>

      <section aria-label="Filtros e visão" className="panel mb-4 flex flex-wrap items-end gap-x-5 gap-y-3 px-4 py-3.5">
        <div data-tour="suprimentos-visao" className={FILTER_LABEL}>
          Visão
          <Segmented label="Visão" options={VIEWS} value={params.view} onChange={view => patch({ view })} />
        </div>
        <div data-tour="suprimentos-filtros" className="flex min-w-0 flex-wrap items-end gap-x-5 gap-y-3">
          <div role="group" aria-label="Obras" className={`${FILTER_LABEL} min-w-0`}>
            Obras
            <div className="flex flex-wrap gap-1">
              {chips.map(work => {
                const inSchedule = work.status.inSchedule;
                const on = inSchedule && selected.includes(work.workId);
                const why = !work.lobAvailable ? 'sem Linha de Balanço' : 'sem de-para';
                return (
                  <button
                    key={work.workId}
                    type="button"
                    aria-pressed={on}
                    disabled={!inSchedule}
                    title={inSchedule ? work.name : `${work.name}: ${why}`}
                    onClick={() => patch({ works: toggleWork(params.works, work.workId, available) })}
                    className={chipClass(on)}
                  >
                    <span
                      aria-hidden
                      className="inline-block h-2.5 w-2.5 rounded-full ring-1 ring-white/70"
                      style={{ backgroundColor: colors.get(work.workId) ?? FALLBACK_WORK_COLOR }}
                    />
                    {workLabel(work)}
                    {!inSchedule && <span className="font-normal">· {why}</span>}
                  </button>
                );
              })}
            </div>
          </div>
          <div role="group" aria-label="Tipo" className={FILTER_LABEL}>
            Tipo
            <div className="flex flex-wrap gap-1">
              {SUPPLY_KINDS.map(kind => {
                const on = params.kinds.includes(kind);
                return (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={on}
                    onClick={() => patch({ kinds: toggleKind(params.kinds, kind) })}
                    className={chipClass(on)}
                  >
                    {SUPPLY_KIND_LABELS[kind]}
                  </button>
                );
              })}
            </div>
          </div>
          <div className={FILTER_LABEL}>
            Janela
            <Segmented label="Janela" options={WINDOWS} value={params.window} onChange={value => patch({ window: value })} />
          </div>
          <label className="flex items-center gap-2 py-1.5 text-sm text-slate-700">
            <input
              type="checkbox"
              className="h-[18px] w-[18px]"
              checked={params.includeStarted}
              onChange={event => patch({ includeStarted: event.target.checked })}
            />
            Mostrar serviços já iniciados
          </label>
          {filtered && (
            <button type="button" className="text-link py-1.5 text-xs" onClick={clear.onClick}>
              Limpar filtros
            </button>
          )}
        </div>
        {unmapped.length > 0 && (
          <p className="basis-full text-xs text-slate-500">
            {unmapped.map(workLabel).join(', ')} {unmapped.length === 1 ? 'fica' : 'ficam'} fora do cronograma: a obra entra quando alguém
            fizer o de-para dos serviços da Linha de Balanço em{' '}
            <Link href={CONFIG_PATH} className="text-link">
              Configurações › Macrofluxo padrão
            </Link>
            .
          </p>
        )}
      </section>

      {!rows.length ? (
        <Empty title="Nenhuma contratação ainda.">
          As contratações nascem do de-para dos serviços da Linha de Balanço com o macrofluxo padrão (Configurações › Macrofluxo padrão) e
          dos insumos ligados a cada atividade (Configurações › Suprimentos).
        </Empty>
      ) : params.view === 'lista' ? (
        <SupplyList rows={sortedList} today={today} colors={colors} onOpen={setOpenKey} emptyAction={filtered ? clear : undefined} />
      ) : (
        <>
          {groups.length ? (
            <SupplyGantt groups={groups} range={range} today={today} colors={colors} onOpen={setOpenKey} />
          ) : (
            <div data-tour="suprimentos-gantt" className="panel p-6 text-sm text-slate-500" role="status">
              {params.situation === 'sem_data'
                ? 'As contratações sem data não entram no cronograma: estão na seção abaixo.'
                : 'Nenhuma contratação com data nestes filtros.'}{' '}
              {filtered && params.situation !== 'sem_data' && (
                <button type="button" className="text-link" onClick={clear.onClick}>
                  Limpar filtros
                </button>
              )}
            </div>
          )}
          <SupplyNoDate rows={withoutDate} colors={colors} onOpen={setOpenKey} />
        </>
      )}

      <div className="mt-3 grid gap-1 text-xs text-slate-600">
        <p>{footer}</p>
        {data.orphans.length > 0 && (
          <p className="text-slate-500">
            {data.orphans.length === 1
              ? '1 registro de etapa não casa mais com nenhuma contratação'
              : `${data.orphans.length} registros de etapa não casam mais com nenhuma contratação`}{' '}
            (a receita ou o de-para mudou).
          </p>
        )}
      </div>

      {openRow && (
        <ContractDialog
          key={openRow.key}
          row={openRow}
          color={colors.get(openRow.workId) ?? FALLBACK_WORK_COLOR}
          today={today}
          canEdit={data.canEdit}
          people={data.people}
          onClose={() => setOpenKey(undefined)}
          onSaved={reload}
        />
      )}
    </>
  );
}

function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="panel p-6" role="status">
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      <p className="mt-1 text-sm text-slate-500">{children}</p>
    </div>
  );
}
