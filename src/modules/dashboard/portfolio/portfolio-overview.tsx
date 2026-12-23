'use client';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { ChartColumn, FileDown, RefreshCw } from 'lucide-react';
import { HelpNote } from '@/modules/layout/help-note';
import { useScreenPrint } from '@/modules/layout/context-menu';
import { LoadState } from '@/modules/planejamento/ui';
import { FilterPicker } from '@/modules/curto-prazo/closing-filter';
import { formatDate, workPath } from '@/shared/format';
import { DASHBOARD_STYLE } from '../styles';
import { KpiCards, Text } from '../dashboard-overview';
import { companyKey, dayMonth, moduleInfo, pct, plural, PORTFOLIO_MODULES, type PortfolioModule } from '../model';
import { GROUPING_NOUN, periodSearchEntries, selectionOf, type PeriodSelection } from '../period';
import { PeriodControl, ScaleButtons } from '../period-picker';
import { portfolioPath, printPortfolioPath, type PortfolioParams } from './params';
import type { PortfolioReady, PortfolioRow, PortfolioWork } from './types';
import { usePortfolio } from './use-portfolio-data';
import { PORTFOLIO_STYLE } from './portfolio-styles';
import { SafetyColumns, SafetyConsequencePie, SafetyKpis, SafetyTypePie, SafetyWorksTable } from './safety-charts';
import { WeeklySummaryButton } from '../weekly/send-button';
import { CostControlRows } from './cost-control-charts';
import { DashboardTabs, type DashboardExtraTab } from '../dashboard-tabs';
import {
  CardOwnersList,
  CardTagsList,
  ChecklistRows,
  ContractorsTable,
  CostRows,
  CrewMixRows,
  CrewRankTable,
  CrewSeriesChart,
  DailyEquipmentStatusBar,
  DailyCrewRows,
  DailyCrewTable,
  DailyEquipmentTable,
  DailyEventsTable,
  DailyRows,
  DailyWorksTable,
  HeadcountRows,
  IdpRows,
  LegalizationRows,
  LobMilestoneRows,
  PillarsTable,
  ProductionRows,
  RestrictionRows,
  SERVICES_NOTE,
  ServiceListTable,
  ServicesTable,
  UnmeasuredTable,
  WeatherRows,
} from './extras-charts';
import { CREW_SCOPE } from '../extras/extras-summary';
import { coverageText, LONG_LIST_SHOWN } from './extras';
import { FvsNcsTable } from './fvs-ncs-table';
import {
  PresenceAuthorsTable,
  PresenceBlockedTable,
  PresenceCompaniesTable,
  PresenceDaysTable,
  PresenceDraftsTable,
  presenceFlagLines,
  PresenceFlagsTable,
  PresenceManualTable,
  PresencePostsTable,
  PresenceSummary,
  presenceWorkLines,
  PresenceWorksTable,
} from './presence-charts';
import {
  CausesPareto,
  ComparisonTable,
  CompaniesHeat,
  DEFAULT_SORT,
  HeatRamp,
  LongTermRows,
  MediumRows,
  NoDataNote,
  PpcBarsLegend,
  PpcByWorkBars,
  PpcHeat,
  ResponsiblesList,
  TerminalityRows,
  WagonRows,
  comparisonModules,
  hasNoDataNote,
  moduleBoard,
  type ComparisonSort,
  type ModuleBoard,
} from './portfolio-charts';

/** Dashboard geral (04/11/2026, modelo aprovado "Dashboard geral e escalas de tempo"): fora das obras, em
 * Empreendimentos, os quadros do dashboard para todas as obras liberadas para a pessoa, lado a lado, no período
 * escolhido. Filtros de escala, período, obras e quadros (regra 3), todos na URL para o link e o PDF
 * reproduzirem a visão (regra 4); a linha de escopo, a frase e os cartões (regra 13); o comparativo das obras
 * (regra 10) e um quadro por módulo (regras 11 e 12). Clicar numa obra abre a aba 0 dela no mesmo período.
 * Nada aqui se edita. No celular, uma coluna e a tabela rolando de lado com a obra fixa (regra 16).
 * Segurança do trabalho (aba 6, modelo aprovado em 06/11/2026): a chave no seletor "Quadros", o sétimo cartão
 * (regra 8, os sete numa linha no computador) e o quadro em largura total depois dos demais módulos (regra 7),
 * que avisa no subtítulo quando há empreiteiro escolhido (regra 10: a vistoria não registra empresa).
 * Quadros de 12/11/2026 (modelo "Dashboards completos e resumo semanal"): Linha de Balanço e legalização e Quadro
 * de Restrições entram junto dos demais módulos de prazo; histograma e produtividade lado a lado ("Controles de
 * obra"); o checklist de equipamentos depois da segurança. Até nove cartões, em duas linhas. Esses quadros não
 * seguem o recorte de empreiteiro, e o subtítulo de cada um diz isso. O botão do resumo semanal por e-mail fica ao
 * lado de "Gerar PDF" (ele mesmo se esconde para quem não é admin).
 * Desde 01/12/2026 (premissa do usuário: "adicione ao dashboard geral TODOS os campos que existam"): o grupo
 * "Controles de obra" tem histograma (3.2), produtividade (3.3) e o Diário de Obra (3.4), um quadro por linha em
 * largura total (as tabelas completas não cabem em meia tela), cada um com blocos dois a dois; as tabelas longas
 * mostram as dez primeiras linhas e o botão "Ver todas (N)". Nenhum cartão novo no topo.
 * Abas (15/11/2026, modelo "Aba Acessos no Dashboard geral"): para admin, "Obras" (esta tela) e "Acessos" logo
 * abaixo do cabeçalho, também enquanto carrega e no erro; `tabs` vem da página, que sabe o papel. Desde 30/11/2026
 * `tabs` é a lista das abas que a pessoa vê ("Estoque" para quem tem o módulo); vazia, a barra não aparece. */

const HELP = (
  <>
    <p>
      <strong>O período é feito de semanas inteiras.</strong> A semana pertence ao período da sua segunda-feira (outubro vai da semana de
      05/10 à de 26/10) e tudo conta até o sábado da última semana; nada depois entra. O período em andamento aparece como parcial, e a
      semana em aberto fica fora do PPC.
    </p>
    <p>
      <strong>Soma, não média.</strong> O PPC do período é cumpridos ÷ assumidos de todas as semanas apuradas, e o consolidado soma as
      linhas de todas as obras: a obra com mais compromissos pesa mais. A seta compara com o período anterior da mesma escala.
    </p>
    <p>
      <strong>Fluxo e retrato.</strong> Compromissos, causas, pendências abertas e resolvidas, apontamentos de segurança feitos e
      finalizados e o avanço do período somam o que aconteceu dentro dele. Status dos vagões, takt e restrições vencidas, atrasadas do médio
      prazo, pendências e apontamentos de segurança em aberto e o avanço acumulado são o retrato no sábado final.
    </p>
    <p>
      <strong>Segurança do trabalho (aba 4.1).</strong> Feitos contam pela data do apontamento e finalizados pela data de correção; o
      histórico importado da planilha conta igual. Em aberto, abertos há mais de 7 dias e risco de morte em aberto são o retrato no sábado
      final (no período em andamento, os dias contam até hoje). A vistoria não registra a empresa, então o quadro não tem recorte de
      empreiteiro.
    </p>
    <p>
      <strong>Controles de obra e SST.</strong> O efetivo médio é por dia útil lançado, e “dias lançados” conta os dias úteis do período
      (segunda a sexta, fora feriado nacional, até ontem) com lançamento no histograma e na produtividade, e com diário no Diário de Obra:
      90% ou mais em verde, 70% a 89% em âmbar, abaixo em vermelho. Histograma, produtividade e diário trazem tudo o que foi lançado no
      período: empresas, funções, serviços, empreiteiros, clima, ocorrências, equipamentos e fotos, somando as obras; tabela longa mostra as
      dez primeiras linhas e “Ver todas”. A lista de presença (3.2) soma as listas copiadas para o grupo (vale a última cópia; rascunho fica
      de fora), os dias sem lista, os presentes por dia (manhã, ou a tarde sem a manhã), as marcas ✅ ⭕ ❌ 🟡 por obra, dia e empresa, quem
      trabalhou bloqueado, as marcas trocadas à mão com o motivo, as listas vistas no grupo (com ou sem código e as pessoas a conferir) e os
      e-mails à SST; os nomes aparecem só para quem tem o histograma. Cards vencidos e o IDP da Linha de Balanço são o retrato no fim do
      período; os checklists vencidos são sempre os de hoje. Esses quadros mostram a obra inteira, mesmo com empreiteiro escolhido.
    </p>
    <p>
      <strong>Prazo · Custo · Qualidade · SST.</strong> Logo abaixo dos cartões, uma linha por obra com os quatro pilares e o tom de cada
      um, pelas faixas dos quadros de origem: prazo (PPC, IDP, cards vencidos e atraso da entrega da legalização), custo (valor agregado −
      valor planejado, ou o físico real − planejado, e quanto do orçamento está apropriado aos pacotes), qualidade (pendências da
      terminalidade) e SST (apontamentos em aberto, há mais de 7 dias, risco de morte e checklists vencidos hoje). Valores em reais só
      aparecem para quem pode vê-los na visão Custos.
    </p>
    <p>
      <strong>Só as obras liberadas para você</strong>, as mesmas da lista de obras, e só os módulos que você pode abrir. Obra que só começa
      depois do período sai da tabela e é citada na linha de escopo.
    </p>
    <p>
      <strong>Clique numa obra</strong> da tabela para abrir a aba 0 dela no mesmo período e na mesma escala. "Gerar PDF" imprime esta
      visão, com os filtros de agora.
    </p>
  </>
);

export function PortfolioOverview({ initial, tabs = [] }: { initial: PortfolioParams; tabs?: readonly DashboardExtraTab[] }) {
  const [params, setParams] = useState<PortfolioParams>(initial);
  const [sort, setSort] = useState<ComparisonSort>(DEFAULT_SORT);
  const state = usePortfolio({
    selection: params.selection,
    workIds: params.workIds,
    modules: params.modules,
    companies: params.companies,
  });
  // A URL acompanha cada escolha (regra 4), sem recarregar nem rolar a página: o link copiado reproduz a mesma
  // visão. O History API nativo conversa com o roteador do Next (como na aba 0) e evita ida ao servidor.
  const update = (next: PortfolioParams) => {
    setParams(next);
    window.history.replaceState(null, '', portfolioPath(next));
  };

  const tabBar = tabs.length ? <DashboardTabs active="obras" tabs={tabs} /> : null;
  if (state.status === 'loading')
    return (
      <>
        {tabBar}
        <LoadState />
      </>
    );
  if (state.status === 'error')
    return (
      <>
        {tabBar}
        <div className="panel p-6">
          <p role="alert" className="text-sm font-semibold text-slate-800">
            Não foi possível carregar o Dashboard geral.
          </p>
          <p className="mt-1 text-sm text-slate-500">{state.message || 'Verifique a conexão e tente de novo.'}</p>
          <button type="button" className="button-ghost mt-4" onClick={state.retry}>
            <RefreshCw size={15} aria-hidden />
            Tentar de novo
          </button>
        </div>
      </>
    );
  return <Ready state={state} params={params} update={update} sort={sort} onSort={setSort} tabBar={tabBar} />;
}

/** O nome de cada obra no seletor; nomes repetidos levam o código, para a escolha voltar ao id certo. */
/** Cabeçalho de um grupo de quadros (01/12/2026): Prazo, Custo, Controles de obra, Qualidade e SST, com os códigos
 * das telas do menu. */
function GroupHead({ id, title, range }: { id: string; title: string; range: string }) {
  return (
    <h2 id={`geral-grupo-${id}`} className="pf-group-h">
      {title}
      <small>{range}</small>
    </h2>
  );
}

const PILLARS_NOTE =
  'Prazo: PPC do período, IDP, cards vencidos e atraso da entrega da legalização. Custo: VA − VP (ou o físico real − planejado) e quanto do orçamento está apropriado aos pacotes. Qualidade: pendências da terminalidade. SST: apontamentos em aberto, há mais de 7 dias, risco de morte e checklists vencidos hoje. "—" = a obra não tem dado do pilar.';

/** "18/22 dias com diário" no subtítulo do Diário de Obra; sem dia útil esperado, só isso. */
const coverageLabel = (total: { launched: number; expected: number }) =>
  total.expected ? `${coverageText(total)} dias com diário` : 'sem dia útil no período';
/** " · 2 obras sem responsável" no subtítulo do Diário de Obra (20/12/2026, regra 10); nenhuma, nada. */
const noResponsibleLabel = (count: number) =>
  count ? ` · ${count} ${count === 1 ? 'obra sem responsável' : 'obras sem responsável'} pelo lembrete` : '';

function workLabels(works: readonly PortfolioWork[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const work of works) count.set(work.name, (count.get(work.name) ?? 0) + 1);
  return new Map(works.map(work => [work.id, (count.get(work.name) ?? 0) > 1 && work.code ? `${work.name} (${work.code})` : work.name]));
}

function Board({
  module,
  title,
  subtitle,
  board,
  children,
}: {
  module: PortfolioModule;
  title?: string;
  subtitle?: string;
  board: ModuleBoard;
  children: ReactNode;
}) {
  const info = moduleInfo(module);
  return (
    <section className="dsh-mod" aria-labelledby={`geral-${module}`}>
      <div className="dsh-mod-h">
        <h2 id={`geral-${module}`}>
          <span className="n" aria-hidden>
            {info.number}
          </span>
          {title ?? info.label}
          {subtitle && board.kind === 'ready' && <span className="sub">{subtitle}</span>}
        </h2>
      </div>
      {board.kind === 'loading' && (
        <div className="dsh-mod-b unavailable" role="status">
          Carregando…
        </div>
      )}
      {board.kind === 'unavailable' && (
        <div className="dsh-mod-b unavailable" role="alert">
          Quadro indisponível: {board.message}
        </div>
      )}
      {board.kind === 'ready' && children}
    </section>
  );
}

function Ready({
  state,
  params,
  update,
  sort,
  onSort,
  tabBar,
}: {
  state: PortfolioReady;
  params: PortfolioParams;
  update: (next: PortfolioParams) => void;
  sort: ComparisonSort;
  onSort: (sort: ComparisonSort) => void;
  tabBar: ReactNode;
}) {
  const router = useRouter();
  const { data, works, access, periodContext } = state;
  const period = data.period;
  const end = dayMonth(period.end);
  const available = PORTFOLIO_MODULES.filter(m => access[m.id]);
  // Quadros vindos da URL sem nenhum acessível valem como "todos".
  const chosen = params.modules && available.some(m => params.modules!.has(m.id)) ? params.modules : undefined;
  const boards = Object.fromEntries(PORTFOLIO_MODULES.map(m => [m.id, moduleBoard(state, chosen, m.id)])) as Record<
    PortfolioModule,
    ModuleBoard
  >;
  const columns = comparisonModules(boards);
  // Escolher obras ou quadros fixa o período que está na tela, para o filtro não mudar o período por baixo.
  const pinned: PeriodSelection = params.selection ?? selectionOf(period);

  const choosePeriod = (selection: PeriodSelection) => update({ ...params, selection });

  const labels = workLabels(works);
  const workOptions = works.map(work => ({ value: labels.get(work.id)! }));
  const chosenWorks = params.workIds ? works.filter(work => params.workIds!.has(work.id)) : undefined;
  const selectedLabels = chosenWorks?.length ? new Set(chosenWorks.map(work => labels.get(work.id)!)) : undefined;
  const chooseWorks = (next: Set<string> | undefined) => {
    const ids = next ? works.filter(work => next.has(labels.get(work.id)!)).map(work => work.id) : [];
    update({ ...params, selection: pinned, workIds: next && ids.length && ids.length < works.length ? new Set(ids) : undefined });
  };

  // Empreiteiro (05/11/2026): o seletor guarda os nomes como aparecem nas opções; a URL e o recorte comparam sem
  // acento nem caixa, então um nome vindo da URL com outra grafia acende a opção equivalente.
  const companyKeys = params.companies ? new Set([...params.companies].map(companyKey)) : undefined;
  const selectedCompanies = companyKeys
    ? new Set(state.companyOptions.filter(option => companyKeys.has(companyKey(option.value))).map(option => option.value))
    : undefined;
  const chooseCompanies = (next: Set<string> | undefined) =>
    update({ ...params, selection: pinned, companies: next && next.size < state.companyOptions.length ? next : undefined });

  const toggleModule = (id: PortfolioModule) => {
    const current = new Set(chosen ?? available.map(m => m.id));
    if (current.has(id)) current.delete(id);
    else current.add(id);
    const kept = available.filter(m => current.has(m.id)).map(m => m.id);
    // Todos marcados = sem recorte; nenhum marcado não é permitido (ficaria uma página vazia).
    if (!kept.length) return;
    update({ ...params, selection: pinned, modules: kept.length === available.length ? undefined : new Set(kept) });
  };
  const filtering = !!selectedLabels || !!chosen || !!params.companies;
  const clear = () => update({ selection: pinned });

  const generate = () =>
    window.open(
      printPortfolioPath({ selection: pinned, workIds: params.workIds, modules: chosen, companies: params.companies }),
      '_blank',
      'noopener',
    );
  // Menu do botão direito (22/12/2026): "Gerar PDF do dashboard" no lugar da impressão do navegador.
  useScreenPrint({ label: 'Gerar PDF do dashboard', run: generate });
  // A aba 0 abre no mesmo período e com o mesmo recorte de empreiteiro.
  const workQuery = new URLSearchParams([
    ...periodSearchEntries(selectionOf(period)),
    ...[...(params.companies ?? [])].map(company => ['empreiteiro', company] as [string, string]),
  ]).toString();
  const hrefOf = (row: PortfolioRow) => `${workPath(row.work.id, 'dashboard')}${workQuery ? `?${workQuery}` : ''}`;

  // Linha de escopo.
  const hiddenByChoice = chosen ? available.filter(m => !chosen.has(m.id)).map(m => m.label.toLowerCase()) : [];
  const loading = PORTFOLIO_MODULES.filter(m => boards[m.id].kind === 'loading').map(m => m.label.toLowerCase());
  const unavailable = PORTFOLIO_MODULES.filter(m => boards[m.id].kind === 'unavailable').map(m => m.label.toLowerCase());
  const lastWeek = period.weeks.at(-1);

  const totals = data.totals;
  const lowerBoards = (['longo-prazo', 'balanco', 'vagoes', 'medio-prazo', 'restricoes'] as const).filter(m => boards[m].kind !== 'hidden');
  // Cabeçalhos de grupo (01/12/2026, pedido "prazo, custo, qualidade e SST"): só os grupos com algum quadro.
  const prazoShown = boards['curto-prazo'].kind !== 'hidden' || lowerBoards.length > 0;
  // Controle de custos (2.1, 19/12/2026): quem tem o módulo e não o desmarcou vê o quadro mesmo sem obra com foto (o
  // estado vazio diz por quê), porque hoje só o Tauá tem leitura do Sienge; `moduleBoard` esconderia o quadro.
  const costControlAllowed = access['controle-custos'] && (!chosen || chosen.has('controle-custos'));
  const costControlBoard: ModuleBoard =
    boards['controle-custos'].kind === 'hidden' && costControlAllowed ? { kind: 'ready' } : boards['controle-custos'];
  const custoShown = boards.custo.kind !== 'hidden' || costControlBoard.kind !== 'hidden';
  const qualidadeShown = boards.terminalidade.kind !== 'hidden';
  const controlBoards = (['histograma', 'presenca', 'produtividade', 'diario'] as const).filter(m => boards[m].kind !== 'hidden');
  const extrasShown = (
    ['balanco', 'custo', 'controle-custos', 'restricoes', 'histograma', 'presenca', 'produtividade', 'diario', 'checklist'] as const
  ).some(m => boards[m].kind !== 'hidden');
  // Regra 3 do modelo de 12/11/2026: empreiteiro não recorta os quadros novos; cada um avisa no subtítulo.
  const whole = params.companies ? ' · obra inteira, sem recorte de empreiteiro' : '';
  const earlyWorks = data.rows.some(row => row.short?.early && row.short.current.percent !== undefined);
  const safetyShown = boards.seguranca.kind !== 'hidden';
  const sstShown = safetyShown || boards.checklist.kind !== 'hidden';

  return (
    <div className="dsh">
      <style>{DASHBOARD_STYLE}</style>
      <style>{PORTFOLIO_STYLE}</style>

      <header data-tour="geral-cabecalho" className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          <span
            aria-hidden
            className="mt-1 hidden h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-800 text-white shadow-md shadow-brand-900/20 ring-1 ring-brand-900/10 sm:grid"
          >
            <ChartColumn size={24} strokeWidth={2.2} />
          </span>
          <div className="min-w-0">
            <p className="eyebrow">Empreendimentos</p>
            <h1 className="page-title">Dashboard geral</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="text-sm text-slate-500">As obras liberadas para você, lado a lado, no período escolhido.</p>
              <span data-tour="geral-ajuda" className="inline-flex">
                <HelpNote title="Como funciona: dashboard geral" label="Como funciona">
                  {HELP}
                </HelpNote>
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <WeeklySummaryButton />
          <button type="button" className="button" data-tour="geral-pdf" onClick={generate}>
            <FileDown size={16} aria-hidden />
            Gerar PDF
          </button>
        </div>
      </header>
      {tabBar}

      <div
        data-tour="geral-filtros"
        role="group"
        aria-label="Filtros do Dashboard geral"
        className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-slate-600"
      >
        <span className="flex flex-wrap items-center gap-2">
          Escala
          <span data-tour="geral-escala" className="inline-flex">
            <ScaleButtons period={period} onChange={choosePeriod} />
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          Período
          <span data-tour="geral-periodo" className="inline-flex max-w-full">
            <PeriodControl period={period} context={periodContext} onChange={choosePeriod} idPrefix="geral-periodo" />
          </span>
        </span>
        <span data-tour="geral-obras" className="inline-flex">
          <FilterPicker label="Obras" values={workOptions} selected={selectedLabels} onChange={chooseWorks} />
        </span>
        <span data-tour="geral-empreiteiro" className="inline-flex">
          <FilterPicker label="Empreiteiro" values={state.companyOptions} selected={selectedCompanies} onChange={chooseCompanies} />
        </span>
        {available.length > 0 && (
          <span data-tour="geral-quadros" role="group" aria-label="Quadros" className="inline-flex flex-wrap items-center gap-1">
            <span className="text-slate-500">Quadros</span>
            {available.map(m => {
              const on = !chosen || chosen.has(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleModule(m.id)}
                  className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold transition-colors ${
                    on ? 'border-primary-ring bg-primary-soft text-primary-ink' : 'border-slate-200 bg-white text-slate-400 line-through'
                  }`}
                >
                  <span className="tabular-nums">{m.number}</span>
                  {m.label}
                </button>
              );
            })}
          </span>
        )}
        {filtering && (
          <button type="button" className="text-link text-xs" onClick={clear}>
            Limpar
          </button>
        )}
      </div>

      <p data-tour="geral-escopo" className="pf-scope mb-4 text-xs text-slate-500">
        {!period.weeks.length || !lastWeek ? (
          'O intervalo escolhido não tem semanas com dado.'
        ) : (
          <>
            <b className="font-semibold text-slate-700">{plural(data.rows.length, 'obra', 'obras')}</b> no período
            {selectedLabels ? ` (recorte: ${selectedLabels.size} de ${works.length})` : ''} ·{' '}
            {period.weeks.length === 1
              ? `semana de ${dayMonth(period.weeks[0])}`
              : `semanas de ${dayMonth(period.weeks[0])} a ${dayMonth(lastWeek)}`}
            , tudo até o sábado {formatDate(period.end)}
            {period.partial && (
              <>
                {' '}
                · <span className="dsh-tag here">parcial</span>
              </>
            )}
            {period.scale === 'personalizado' &&
              ` · agrupado por ${GROUPING_NOUN[period.grouping].one}${(period.groupingChoice ?? 'auto') === 'auto' ? ' (automático)' : ''}`}
            {params.companies && (
              <>
                {' '}
                · Recorte: {plural(params.companies.size, 'empreiteiro', 'empreiteiros')} ({[...params.companies].join(', ')})
                {state.withoutCompany.length > 0 &&
                  `; não ${state.withoutCompany.length === 1 ? 'aparece' : 'aparecem'} em ${state.withoutCompany.map(work => work.name).join(', ')}`}
                ; longo prazo, PPC geral{safetyShown ? ', segurança do trabalho' : ''}
                {extrasShown
                  ? ' e os quadros de balanço, custo, restrições, histograma, lista de presença, produtividade, diário e checklist'
                  : ''}{' '}
                consideram a obra inteira
              </>
            )}
            {data.notStarted.length > 0 &&
              ` · ${data.notStarted.map(work => work.name).join(', ')} ${data.notStarted.length === 1 ? 'começou' : 'começaram'} depois do período`}
            {hiddenByChoice.length > 0 && ` · fora por escolha: ${hiddenByChoice.join(', ')}`}
            {unavailable.length > 0 && ` · indisponível: ${unavailable.join(', ')}`}
            {loading.length > 0 && ` · carregando: ${loading.join(', ')}`}
          </>
        )}
      </p>

      {data.sentence.length > 0 && (
        <p data-tour="geral-resumo" className="dsh-summary">
          <Text segments={data.sentence} />
        </p>
      )}
      {data.kpis.length > 0 && (
        // Até nove cartões (regra 9 do modelo de 12/11/2026): com sete, `k7` os põe numa linha quando a área do
        // conteúdo é larga (consulta de contêiner em `.pf-kpis`); com oito ou nove, `k9` faz duas linhas (cinco por
        // linha); quatro ou três por linha abaixo disso e dois no celular.
        <div className="pf-kpis">
          <div data-tour="geral-cartoes" className={`dsh-kpis${data.kpis.length >= 8 ? ' k9' : data.kpis.length === 7 ? ' k7' : ''}`}>
            <KpiCards kpis={data.kpis} />
          </div>
        </div>
      )}

      <div className="dsh-mods">
        {data.pillars.pillars.length > 0 && (
          <section data-tour="geral-pilares" className="dsh-mod" aria-labelledby="geral-pilares-titulo">
            <div className="dsh-mod-h">
              <h2 id="geral-pilares-titulo">
                Prazo · Custo · Qualidade · SST
                <span className="sub">{period.label} · o tom de cada pilar segue as faixas dos quadros de origem</span>
              </h2>
            </div>
            <div className="dsh-mod-b">
              <PillarsTable pillars={data.pillars} />
              <p className="pf-nodata">{PILLARS_NOTE}</p>
            </div>
          </section>
        )}

        <section data-tour="geral-comparativo" className="dsh-mod" aria-labelledby="geral-comparativo-titulo">
          <div className="dsh-mod-h">
            <h2 id="geral-comparativo-titulo">
              Comparativo das obras
              <span className="sub">
                {period.label} · {data.rows.length > 1 ? 'clique no título para ordenar' : 'clique na obra para abrir a aba 0'}
              </span>
            </h2>
          </div>
          <div className="dsh-mod-b">
            {data.rows.length ? (
              <div className="pf-xscroll">
                <ComparisonTable
                  data={data}
                  modules={columns}
                  variant="screen"
                  sort={sort}
                  onSort={onSort}
                  hrefOf={hrefOf}
                  onOpen={row => router.push(hrefOf(row))}
                />
              </div>
            ) : (
              <p className="dsh-callout">
                Nenhuma obra no período
                {data.notStarted.length ? `: ${data.notStarted.map(work => work.name).join(', ')} só começa depois dele.` : '.'}
              </p>
            )}
          </div>
        </section>

        {prazoShown && <GroupHead id="prazo" title="Prazo" range="1.1 a 1.4" />}
        {boards['curto-prazo'].kind !== 'hidden' && (
          <div data-tour="geral-curto">
            <Board
              module="curto-prazo"
              title="Curto prazo · as obras comparadas"
              subtitle={`${period.label} · consolidado ${totals.short.percent === undefined ? '—' : pct(totals.short.percent)}`}
              board={boards['curto-prazo']}
            >
              <div className="dsh-mod-b dsh-cols-21">
                <div className="dsh-blk">
                  <h5>PPC do período por obra</h5>
                  <p className="dsh-d">
                    Cumpridos ÷ assumidos das semanas apuradas. Obra em início (menos de 4 semanas apuradas) fica no fim, sem posição.
                  </p>
                  <PpcByWorkBars rows={data.rows} consolidated={totals.short.percent} variant="screen" />
                  <PpcBarsLegend early={earlyWorks} />
                </div>
                <div className="dsh-blk" data-tour="geral-mapa">
                  <h5>Evolução do PPC, obra × {GROUPING_NOUN[period.grouping].one}</h5>
                  <p className="dsh-d">
                    {period.scale === 'personalizado'
                      ? `Os períodos do intervalo, agrupados por ${GROUPING_NOUN[period.grouping].one}.`
                      : `${plural(data.heat.buckets.length, GROUPING_NOUN[period.grouping].one, GROUPING_NOUN[period.grouping].many)} até o analisado, que tem a borda âmbar.`}{' '}
                    Última linha: todas as obras somadas.
                  </p>
                  <PpcHeat heat={data.heat} />
                  <HeatRamp />
                </div>
                <div className="dsh-blk">
                  <h5>Causas no período, somando as obras</h5>
                  <p className="dsh-d">
                    As causas que somam 80% dos não cumpridos em vermelho, com a obra que mais contribui com cada uma.
                  </p>
                  <CausesPareto pareto={data.pareto} />
                </div>
                <div className="dsh-blk" data-tour="geral-empreiteiros">
                  <h5>Empreiteiros em mais de uma obra</h5>
                  <p className="dsh-d">
                    PPC de cada empresa em cada obra no período, pela coluna Empresa da planilha (nome comparado sem acento).
                  </p>
                  <CompaniesHeat companies={data.companies} />
                </div>
                <div className="dsh-blk pf-span2">
                  <h5>NCs da FVS {period.of} e empreiteiros ligados ao Hub</h5>
                  <p className="dsh-d">
                    Linhas da planilha levadas pelo painel &quot;NCs da FVS&quot;, em todas as semanas do período: programadas, Sim e Não
                    (sem Status conta só em programadas). Empreiteiros ligados ao Hub: empresas do cadastro de equipes (sem mão de obra
                    própria) ligadas ao empreiteiro do portal em Configurações da obra › Empreiteiros e equipes, hoje.
                  </p>
                  <FvsNcsTable data={data} />
                </div>
              </div>
              {hasNoDataNote('curto-prazo', data) && (
                <div className="dsh-mod-b">
                  <NoDataNote module="curto-prazo" data={data} />
                </div>
              )}
            </Board>
          </div>
        )}

        {lowerBoards.length > 0 && (
          <div data-tour="geral-modulos" className="pf-mods-2">
            {boards['longo-prazo'].kind !== 'hidden' && (
              <Board
                module="longo-prazo"
                subtitle={`em ${end} · ${plural(totals.longTerm.withMeasurement, 'obra com medição', 'obras com medição')}`}
                board={boards['longo-prazo']}
              >
                <div className="dsh-mod-b">
                  <div className="dsh-blk">
                    <h5>Avanço físico acumulado: medido × planejado</h5>
                    <p className="dsh-d">
                      Última medição até o sábado final contra o planejado pela linha de base mais recente. Embaixo, o que avançou dentro do
                      período.
                    </p>
                    <LongTermRows rows={data.rows} end={end} />
                    <NoDataNote module="longo-prazo" data={data} />
                  </div>
                </div>
              </Board>
            )}
            {boards.balanco.kind !== 'hidden' && (
              <Board
                module="balanco"
                subtitle={`em ${end} · ${plural(totals.balance.withIdp, 'obra com IDP', 'obras com IDP')}${whole}`}
                board={boards.balanco}
              >
                <div className="dsh-mod-b">
                  <div className="dsh-blk">
                    <h5>IDP da Linha de Balanço: real × planejado e duração</h5>
                    <p className="dsh-d">
                      Na última medição fechada até o sábado final, contra a linha de base (obra sem linha de base manual fica sem IDP). IDP
                      de 1,00 ou mais em dia, de 0,90 a 0,99 atenção, abaixo atrasado. Embaixo, a duração da linha de base e a do
                      planejamento, em meses. Sem valores em reais.
                    </p>
                    <IdpRows rows={data.rows} />
                  </div>
                  <div className="dsh-blk">
                    <h5>Gantt de legalização</h5>
                    <p className="dsh-d">Marcos concluídos, tarefas atrasadas em {end} e o próximo marco de cada obra.</p>
                    <LegalizationRows rows={data.rows} />
                    <NoDataNote module="balanco" data={data} />
                  </div>
                  {/* Próximos marcos da Linha de Balanço (16/12/2026, pedido da Giovanna, regra 20 do modelo): só aparece
                      com alguma obra com marco, para o quadro não ganhar uma linha vazia nas obras de hoje. */}
                  {data.rows.some(row => row.balance?.lob?.milestones) && (
                    <div className="dsh-blk">
                      <h5>Próximos marcos da Linha de Balanço</h5>
                      <p className="dsh-d">
                        Até cinco marcos em aberto por obra em {end}, do mais cedo, com o local (ou a obra inteira), o prazo e a situação, e
                        os cumpridos no período. Marco não pesa no avanço nem no IDP.
                      </p>
                      <LobMilestoneRows rows={data.rows} periodIn="no período" />
                    </div>
                  )}
                </div>
              </Board>
            )}
            {boards.vagoes.kind !== 'hidden' && (
              <Board module="vagoes" title="Vagões e restrições" subtitle={`em ${end}`} board={boards.vagoes}>
                <div className="dsh-mod-b">
                  <div className="dsh-blk">
                    <h5>Vagões por status no sábado final</h5>
                    <p className="dsh-d">À direita, takt vencido e restrições vencidas na mesma data.</p>
                    <WagonRows rows={data.rows} end={end} />
                    <NoDataNote module="vagoes" data={data} />
                  </div>
                </div>
              </Board>
            )}
            {boards['medio-prazo'].kind !== 'hidden' && (
              <Board module="medio-prazo" subtitle={`em ${end}`} board={boards['medio-prazo']}>
                <div className="dsh-mod-b">
                  <div className="dsh-blk">
                    <h5>Tarefas do plano do mês no sábado final</h5>
                    <p className="dsh-d">
                      Só as folhas. À direita, atrasadas, variação contra a linha de base (dias úteis) e equipes superalocadas.
                    </p>
                    <MediumRows rows={data.rows} />
                    <NoDataNote module="medio-prazo" data={data} />
                  </div>
                </div>
              </Board>
            )}
            {boards.restricoes.kind !== 'hidden' && (
              <Board
                module="restricoes"
                subtitle={`${totals.restrictions.open} em aberto · ${totals.restrictions.overdue} ${
                  totals.restrictions.overdue === 1 ? 'vencido' : 'vencidos'
                }${whole}`}
                board={boards.restricoes}
              >
                <div className="dsh-mod-b">
                  <div className="dsh-blk">
                    <h5>Cards em aberto por coluna</h5>
                    <p className="dsh-d">
                      Retrato em {end} (ou hoje, no período em andamento). Vencido = passou da entrega sem concluir; pausado conta como
                      aberto. Embaixo, concluídos e criados no período e os abertos por etiqueta (venc. = vencidos).
                    </p>
                    <RestrictionRows rows={data.rows} total={totals.restrictions} />
                    <NoDataNote module="restricoes" data={data} />
                  </div>
                  <div className="dsh-blk">
                    <h5>Cards em aberto por etiqueta, somando as obras</h5>
                    <p className="dsh-d">
                      MAT = material, MO = mão de obra, SST = segurança do trabalho. Sem etiqueta = card criado antes de a etiqueta ser
                      obrigatória.
                    </p>
                    <CardTagsList tags={totals.restrictions.byTag} />
                  </div>
                  <div className="dsh-blk">
                    <h5>Responsáveis com mais cards vencidos, somando as obras</h5>
                    <CardOwnersList owners={data.cardOwners} />
                  </div>
                </div>
              </Board>
            )}
          </div>
        )}

        {custoShown && (
          <>
            <GroupHead
              id="custo"
              title="Custo"
              range={
                boards.custo.kind !== 'hidden' && costControlBoard.kind !== 'hidden'
                  ? '1.1, visão Custos da Linha de Balanço, e 2.1, Controle de custos'
                  : costControlBoard.kind !== 'hidden'
                    ? '2.1, Controle de custos'
                    : '1.1, visão Custos da Linha de Balanço'
              }
            />
            <div data-tour="geral-custo">
              {costControlBoard.kind !== 'hidden' && (
                <Board
                  module="controle-custos"
                  subtitle={`última foto até ${end} · ${plural(data.costControl.works, 'obra', 'obras')}${whole}`}
                  board={costControlBoard}
                >
                  <div className="dsh-mod-b">
                    <div className="dsh-blk">
                      <h5>Orçado, realizado, comprometido e tendência por obra</h5>
                      <p className="dsh-d">
                        Da última foto semanal de cada obra até o sábado final (a leitura do Sienge de segunda às 7h ou do botão
                        &quot;Atualizar do Sienge&quot;). Realizado até a data de corte, a última medição fechada da Linha de Balanço; saldo
                        do comprometido = comprometido − realizado até a leitura, &quot;—&quot; quando dá zero ou menos; desvio = tendência
                        − orçado, positivo em vermelho; IDC dos diretos nas faixas do IDP. Só as obras em que você tem a aba 2.1.
                      </p>
                      <CostControlRows rows={data.rows} total={data.costControl} />
                      <NoDataNote module="controle-custos" data={data} />
                    </div>
                  </div>
                </Board>
              )}
              {boards.custo.kind !== 'hidden' && (
                <Board
                  module="custo"
                  subtitle={`${totals.cost.withMeasurement ? `em ${end} · ` : ''}${plural(totals.cost.works, 'obra', 'obras')}${whole}`}
                  board={boards.custo}
                >
                  <div className="dsh-mod-b">
                    <div className="dsh-blk">
                      <h5>Físico real × planejado e orçamento por obra</h5>
                      <p className="dsh-d">
                        Na última medição fechada até o sábado final, contra a linha de base, no peso vigente (custo quando a obra tem
                        orçamento apropriado aos pacotes; sem orçamento, duração). Com os reais: orçamento carregado, a parte apropriada aos
                        pacotes e, quando houver orçamento apropriado, valor agregado (VA) × valor planejado (VP). Sem permissão para ver
                        valores, só percentuais e contagens.
                      </p>
                      <CostRows rows={data.rows} total={totals.cost} />
                      <NoDataNote module="custo" data={data} />
                    </div>
                  </div>
                </Board>
              )}
            </div>
          </>
        )}

        {controlBoards.length > 0 && <GroupHead id="controles" title="Controles de obra" range="3.2 a 3.4" />}
        {controlBoards.length > 0 && (
          <div data-tour="geral-controles" className="pf-ctrl">
            {boards.histograma.kind !== 'hidden' && (
              <Board
                module="histograma"
                title="Histograma de mão de obra"
                subtitle={`${period.label} · ${Math.round(totals.headcount.dailyAverage)} por dia útil${whole}`}
                board={boards.histograma}
              >
                <div className="dsh-mod-b dsh-cols-21">
                  <div className="dsh-blk">
                    <h5>Efetivo médio por obra</h5>
                    <p className="dsh-d">
                      Média de pessoas por dia útil lançado no período, próprio × empreiteiros. À direita, os dias úteis com lançamento
                      sobre os esperados; embaixo, homens-dia (Hd), pico, observações e os dias que faltaram.
                    </p>
                    <HeadcountRows rows={data.rows} total={totals.headcount} />
                    <NoDataNote module="histograma" data={data} />
                  </div>
                  <div className="dsh-blk">
                    <h5>Efetivo ao longo do período</h5>
                    <p className="dsh-d">
                      Efetivo médio por dia útil de cada {data.crewSeries.grain === 'semana' ? 'semana' : 'mês'}, empilhado por obra; em
                      cima, o total das obras.
                    </p>
                    <CrewSeriesChart series={data.crewSeries} variant="screen" />
                  </div>
                  <div className="dsh-blk">
                    <h5>Empresas, somando as obras</h5>
                    <p className="dsh-d">
                      Todas as empresas do período, pelo nome sem acento. Média por dia = soma das médias de cada obra nos dias em que
                      esteve; maior pico = o maior efetivo num dia numa obra só.
                    </p>
                    <CrewRankTable kind="empresa" rows={data.crewCompanies.rows} limit={LONG_LIST_SHOWN} />
                  </div>
                  <div className="dsh-blk">
                    <h5>Funções, somando as obras</h5>
                    <p className="dsh-d">Todas as funções do período (coluna Função da aba 3.2), com as mesmas contas das empresas.</p>
                    <CrewRankTable kind="funcao" rows={data.crewRoles.rows} limit={LONG_LIST_SHOWN} />
                  </div>
                </div>
              </Board>
            )}
            {boards.presenca.kind !== 'hidden' && (
              <Board
                module="presenca"
                subtitle={`${period.label} · ${plural(data.presence.lists, 'lista copiada', 'listas copiadas')} · ${plural(data.presence.blocked, 'pessoa trabalhou bloqueada', 'pessoas trabalharam bloqueadas')}${whole}`}
                board={boards.presenca}
              >
                <div className="dsh-mod-b dsh-cols-21">
                  <div className="dsh-blk pf-span2">
                    <h5>Resumo das obras</h5>
                    <p className="dsh-d">
                      Vale a última cópia de cada lista (o que foi para o grupo); rascunho nunca copiado fica fora das contas. Presentes do
                      dia = a lista da manhã ou, sem ela, a da tarde. ❌ inclui quem não tem cadastro no portal.
                    </p>
                    <PresenceSummary total={data.presence} />
                  </div>
                  <div className="dsh-blk pf-span2">
                    <h5>Por obra</h5>
                    <p className="dsh-d">
                      Listas copiadas (manhã e tarde), dias úteis com lista sobre os esperados, presentes por dia, marcas em pessoas-dia,
                      quem trabalhou bloqueado, marcas à mão (as que liberaram), listas do grupo, sem código, pessoas a conferir, e-mails e
                      rascunhos.
                    </p>
                    <PresenceWorksTable lines={presenceWorkLines(data)} />
                    <NoDataNote module="presenca" data={data} />
                  </div>
                  <div className="dsh-blk pf-span2">
                    <h5>Presentes por dia</h5>
                    <p className="dsh-d">Um dia por linha e as obras lado a lado; T = só havia a lista da tarde.</p>
                    <PresenceDaysTable total={data.presence} limit={LONG_LIST_SHOWN} />
                  </div>
                  <div className="dsh-blk pf-span2">
                    <h5>Empresas, somando as obras</h5>
                    <p className="dsh-d">Todas as empresas das listas que valem, pelo nome sem acento, com as marcas em pessoas-dia.</p>
                    <PresenceCompaniesTable rows={data.presence.companies} limit={LONG_LIST_SHOWN} />
                  </div>
                  <div className="dsh-blk pf-span2">
                    <h5>Quem trabalhou bloqueado</h5>
                    <p className="dsh-d">
                      Pessoas com ❌ (bloqueado ou sem cadastro) ou 🟡 (falta integração) em qualquer lista copiada, manhã ou tarde, com os
                      dias e o motivo (o da marca à mão ou o do portal).
                    </p>
                    <PresenceBlockedTable rows={data.presence.blockedPeople} limit={LONG_LIST_SHOWN} />
                  </div>
                  <div className="dsh-blk pf-span2">
                    <h5>Marcas trocadas à mão</h5>
                    <p className="dsh-d">
                      Cada troca do almoxarife sobre a marca do portal, com o motivo e quem marcou; &quot;liberou&quot; = de ❌/🟡 para
                      ✅/⭕, o caso que manda e-mail à SST.
                    </p>
                    <PresenceManualTable rows={data.presence.manualMarks} limit={LONG_LIST_SHOWN} />
                  </div>
                  <div className="dsh-blk">
                    <h5>Por almoxarife</h5>
                    <p className="dsh-d">Quantas marcas cada pessoa trocou, quantas liberando e em quantos dias.</p>
                    <PresenceAuthorsTable rows={data.presence.authors} limit={LONG_LIST_SHOWN} />
                  </div>
                  <div className="dsh-blk">
                    <h5>Rascunhos não copiados</h5>
                    <p className="dsh-d">Listas abertas e nunca copiadas para o grupo: ficam fora de todas as contas.</p>
                    <PresenceDraftsTable rows={data.presence.draftList} limit={LONG_LIST_SHOWN} />
                  </div>
                  <div className="dsh-blk pf-span2">
                    <h5>Listas vistas no grupo</h5>
                    <p className="dsh-d">
                      As listas que apareceram nos grupos do WhatsApp: com código = geradas pelo módulo; sem código = digitadas à mão.
                    </p>
                    <PresencePostsTable rows={data.presence.postList} limit={LONG_LIST_SHOWN} />
                  </div>
                  <div className="dsh-blk pf-span2">
                    <h5>Pessoas a conferir</h5>
                    <p className="dsh-d">
                      Quem a conferência das listas do grupo apontou: marcado diferente do portal, não achado no portal ou com nome
                      repetido.
                    </p>
                    <PresenceFlagsTable rows={presenceFlagLines(data.presence)} limit={LONG_LIST_SHOWN} />
                  </div>
                </div>
              </Board>
            )}
            {boards.produtividade.kind !== 'hidden' && (
              <Board
                module="produtividade"
                title="Controle de produtividade"
                subtitle={`${period.label} · ${totals.production.measuredShare === undefined ? '—' : pct(totals.production.measuredShare * 100)} medido${whole}`}
                board={boards.produtividade}
              >
                <div className="dsh-mod-b dsh-cols-21">
                  <div className="dsh-blk">
                    <h5>Lançamentos com produção medida × a medir</h5>
                    <p className="dsh-d">
                      Lançamentos e homens-dia (Hd) do período. À direita, os dias úteis com lançamento sobre os esperados; embaixo, as
                      observações e os dias que faltaram.
                    </p>
                    <ProductionRows rows={data.rows} total={totals.production} />
                    <NoDataNote module="produtividade" data={data} />
                  </div>
                  <div className="dsh-blk">
                    <h5>Homens-dia: profissionais × ajudantes</h5>
                    <p className="dsh-d">Os homens-dia do período de cada obra, na mesma escala entre as obras.</p>
                    <CrewMixRows rows={data.rows} total={totals.production} />
                  </div>
                  <div className="dsh-blk">
                    <h5>Serviços medidos em mais de uma obra</h5>
                    <p className="dsh-d">Produção por homem-dia de cada obra no período. {SERVICES_NOTE}</p>
                    <ServicesTable services={data.services} />
                  </div>
                  <div className="dsh-blk">
                    <h5>Empreiteiros, somando as obras</h5>
                    <p className="dsh-d">Todos os empreiteiros com lançamento no período, pelo nome sem acento.</p>
                    <ContractorsTable rows={data.contractors.rows} limit={LONG_LIST_SHOWN} />
                  </div>
                  <div className="dsh-blk pf-span2">
                    <h5>Serviços medidos</h5>
                    <p className="dsh-d">
                      Todos os serviços com produção medida no período, de todas as obras, por serviço e obra. Melhor e pior: a maior e a
                      menor produção por homem-dia num lançamento.
                    </p>
                    <ServiceListTable rows={data.serviceList.rows} limit={LONG_LIST_SHOWN} />
                  </div>
                  <div className="dsh-blk pf-span2">
                    <h5>Serviços a medir</h5>
                    <p className="dsh-d">
                      Todos os serviços com lançamento ainda sem produção medida no período, do que tem mais Hd para o que tem menos.
                    </p>
                    <UnmeasuredTable rows={data.unmeasured.rows} limit={LONG_LIST_SHOWN} />
                  </div>
                </div>
              </Board>
            )}
            {boards.diario.kind !== 'hidden' && (
              <div data-tour="geral-diario">
                <Board
                  module="diario"
                  subtitle={`${period.label} · ${totals.daily.reports} ${totals.daily.reports === 1 ? 'diário' : 'diários'} · ${coverageLabel(
                    totals.daily,
                  )}${noResponsibleLabel(totals.daily.responsibles.without.length)}${whole}`}
                  board={boards.diario}
                >
                  <div className="dsh-mod-b dsh-cols-21">
                    <div className="dsh-blk">
                      <h5>Diários por obra</h5>
                      <p className="dsh-d">
                        Enviados ao Sienge × rascunhos (recusados pelo Sienge em vermelho). À direita, os dias úteis com diário sobre os
                        esperados; embaixo, o último enviado, os dias que faltaram e, em âmbar, a obra sem responsável pelo lembrete.
                      </p>
                      <DailyRows rows={data.rows} total={totals.daily} />
                      <NoDataNote module="diario" data={data} />
                    </div>
                    <div className="dsh-blk">
                      <h5>Clima dos diários e chuva acumulada</h5>
                      <p className="dsh-d">O clima do dia é o pior entre os turnos; à direita, o índice pluviométrico somado.</p>
                      <WeatherRows rows={data.rows} total={totals.daily} />
                    </div>
                    <div className="dsh-blk pf-span2">
                      <h5>Por obra</h5>
                      <p className="dsh-d">
                        Responsáveis pelo lembrete do diário (quem está marcado hoje em Configurações da obra; &quot;sem responsável&quot; =
                        obra ligada ao Sienge em que ninguém recebe o lembrete), diários, turnos trabalhados, atividades (quantas vieram do
                        curto prazo), ocorrências, equipamentos (quantidade × dias) por situação, fotos (pendentes = ainda não foram ao
                        Sienge) e chuva do período.
                      </p>
                      <DailyWorksTable rows={data.rows} total={totals.daily} />
                    </div>
                    <div className="dsh-blk">
                      <h5>Ocorrências por tipo, somando as obras</h5>
                      <p className="dsh-d">Todos os tipos lançados no período, do mais frequente ao menos.</p>
                      <DailyEventsTable rows={data.dailyEvents.rows} limit={LONG_LIST_SHOWN} />
                    </div>
                    <div className="dsh-blk">
                      <h5>Equipamentos, somando as obras</h5>
                      <p className="dsh-d">Quantidade × dias por situação e por tipo (todos), com os quebrados.</p>
                      <DailyEquipmentStatusBar total={totals.daily} />
                      <DailyEquipmentTable rows={data.dailyEquipment.rows} limit={LONG_LIST_SHOWN} />
                    </div>
                    {totals.daily.crew.works > 0 && (
                      <>
                        <div className="dsh-blk pf-span2">
                          <h5>Mão de obra no Sienge, por obra</h5>
                          <p className="dsh-d">
                            Pessoas da lista de presença no envio × as que foram ao Sienge, em pessoas·dia, {CREW_SCOPE} (os enviados antes
                            não guardam a mão de obra): por ligação ou nome igual, no coringa e de fora. Embaixo, as empresas da obra sem
                            ligação com o Sienge hoje.
                          </p>
                          <DailyCrewRows rows={data.rows} total={totals.daily} />
                        </div>
                        <div className="dsh-blk">
                          <h5>De fora do Sienge, somando as obras</h5>
                          <p className="dsh-d">Empresas da lista que não foram ao Sienge (sem ligação, sem nome igual e sem coringa).</p>
                          <DailyCrewTable rows={data.dailyCrew.excluded} kind="excluded" limit={LONG_LIST_SHOWN} />
                        </div>
                        <div className="dsh-blk">
                          <h5>No coringa, somando as obras</h5>
                          <p className="dsh-d">
                            Empresas que foram ao Sienge no tipo coringa da conta, provisório até alguém fazer a ligação.
                          </p>
                          <DailyCrewTable rows={data.dailyCrew.wildcard} kind="wildcard" limit={LONG_LIST_SHOWN} />
                        </div>
                      </>
                    )}
                  </div>
                </Board>
              </div>
            )}
          </div>
        )}

        {qualidadeShown && (
          <>
            <GroupHead id="qualidade" title="Qualidade" range="3.1" />
            <div data-tour="geral-qualidade">
              {boards.terminalidade.kind !== 'hidden' && (
                <Board
                  module="terminalidade"
                  subtitle={`${period.label} · ${totals.terminality.open} em aberto`}
                  board={boards.terminalidade}
                >
                  <div className="dsh-mod-b dsh-cols-21">
                    <div className="dsh-blk">
                      <h5>Pendências abertas × resolvidas no período</h5>
                      <p className="dsh-d">
                        À direita, em aberto no sábado final (e a diferença para o início), % resolvidas desde a primeira pendência e tempo
                        médio até a correção.
                      </p>
                      <TerminalityRows rows={data.rows} />
                      <NoDataNote module="terminalidade" data={data} />
                    </div>
                    <div className="dsh-blk">
                      <h5>Responsáveis terceiros com mais pendências em aberto, somando as obras</h5>
                      <ResponsiblesList responsibles={data.responsibles} />
                    </div>
                  </div>
                </Board>
              )}
            </div>
          </>
        )}

        {sstShown && <GroupHead id="sst" title="SST" range="4.1 e 4.2" />}
        {safetyShown && (
          <div data-tour="geral-seguranca">
            <Board
              module="seguranca"
              title="Segurança do trabalho"
              subtitle={`${period.label} · ${totals.safety.open} em aberto em ${end}${params.companies ? ' · sem recorte de empreiteiro' : ''}`}
              board={boards.seguranca}
            >
              <div className="pf-sst-box">
                <div className="dsh-mod-b">
                  <SafetyKpis total={totals.safety} end={end} />
                </div>
                <div className="dsh-mod-b pf-sst-cols">
                  <div className="dsh-blk">
                    <h5>Feitos × finalizados no período, por obra</h5>
                    <p className="dsh-d">Feitos pela data do apontamento; finalizados pela data de correção.</p>
                    <SafetyColumns rows={data.rows} />
                  </div>
                  <div className="dsh-blk">
                    <h5>Feitos no período por consequência</h5>
                    <p className="dsh-d">Pela “Risco: consequência”, somando as obras.</p>
                    <SafetyConsequencePie total={totals.safety} />
                  </div>
                  <div className="dsh-blk">
                    <h5>Feitos no período por tipo</h5>
                    <p className="dsh-d">Os tipos com mais apontamentos, somando as obras.</p>
                    <SafetyTypePie types={data.safetyTypes} total={totals.safety} />
                  </div>
                </div>
                <div className="dsh-mod-b">
                  <div className="dsh-blk">
                    <h5>Por obra</h5>
                    <p className="dsh-d">
                      O que aconteceu no período, o que estava em aberto em {end} e os apontamentos com risco de morte: quantos estão em
                      aberto, há quantos dias o mais antigo espera e quanto tempo levaram os finalizados no período.
                    </p>
                    <SafetyWorksTable rows={data.rows} total={totals.safety} end={end} />
                  </div>
                </div>
                {hasNoDataNote('seguranca', data) && (
                  <div className="dsh-mod-b">
                    <NoDataNote module="seguranca" data={data} />
                  </div>
                )}
              </div>
            </Board>
          </div>
        )}

        {boards.checklist.kind !== 'hidden' && (
          <div data-tour="geral-checklist">
            <Board
              module="checklist"
              subtitle={`hoje: ${totals.checklist.pending} ${totals.checklist.pending === 1 ? 'vencido' : 'vencidos'} de ${totals.checklist.due}${whole}`}
              board={boards.checklist}
            >
              <div className="dsh-mod-b">
                <div className="dsh-blk">
                  <h5>Checklists de hoje e não conformidades do período</h5>
                  <p className="dsh-d">
                    Em dia × vencidos são os de hoje (diário de hoje, semanal desta semana, mensal deste mês), como na aba 4.2. Inspeções e
                    itens não conformes são os do período.
                  </p>
                  <ChecklistRows rows={data.rows} total={totals.checklist} variant="screen" />
                  <NoDataNote module="checklist" data={data} />
                </div>
              </div>
            </Board>
          </div>
        )}
      </div>

      <p data-tour="geral-rodape" className="dsh-foot-note">
        Clique numa obra da tabela para abrir a aba 0 dela no mesmo período e na mesma escala. Nada aqui se edita.{' '}
        {state.unavailable.length > 0 && (
          <button type="button" className="text-link inline-flex items-center gap-1" onClick={() => window.location.reload()}>
            <RefreshCw size={12} aria-hidden /> Recarregar a página
          </button>
        )}
      </p>
    </div>
  );
}
