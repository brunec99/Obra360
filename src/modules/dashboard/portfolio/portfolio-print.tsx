'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatDate } from '@/shared/format';
import { DASHBOARD_STYLE } from '../styles';
import { MilestoneMarks, MilestonesLegend, milestoneCountsText, milestonesLegendParts, NoOpenMilestones } from '../extras/lob-milestones';
import { CREW_SCOPE, dailyWithoutResponsible } from '../extras/extras-summary';
import { KpiCards, Text } from '../dashboard-overview';
import { dayMonth, pct, plural, PORTFOLIO_MODULES, type PortfolioModule } from '../model';
import { GROUPING_NOUN, scaleLabel } from '../period';
import type { PortfolioParams } from './params';
import type { SupplyPortfolioResponse } from '@/domain/supply';
import type { PortfolioData, PortfolioReady, PortfolioRow } from './types';
import { usePortfolio, useSupplyForPrint } from './use-portfolio-data';
import { PORTFOLIO_STYLE } from './portfolio-styles';
import { supplyAside, supplyFlowItems, supplyPrintView } from './supply-print';
import {
  CausesPareto,
  ComparisonTable,
  CompaniesHeat,
  DEFAULT_SORT,
  HeatRamp,
  LongTermRows,
  MediumRows,
  NoDataNote,
  PpcByWorkBars,
  PpcHeat,
  ResponsiblesList,
  TerminalityRows,
  WagonRows,
  comparisonModules,
  extraColumnCount,
  hasExtraColumns,
  hasNoDataNote,
  moduleBoard,
  sortRows,
  type ModuleBoard,
} from './portfolio-charts';
import { SafetyColumns, SafetyConsequencePie, SafetyKpis, SafetyTypePie, SafetyWorksTable } from './safety-charts';
import { FvsNcsTable } from './fvs-ncs-table';
import { CostControlRows } from './cost-control-charts';
import {
  presenceAuthorColumns,
  PresenceAuthorsTable,
  presenceBlockedColumns,
  PresenceBlockedTable,
  PresenceCompaniesTable,
  presenceCompanyColumns,
  presenceDayColumns,
  PresenceDaysTable,
  presenceDraftColumns,
  PresenceDraftsTable,
  presenceFlagColumns,
  presenceFlagLines,
  PresenceFlagsTable,
  presenceManualColumns,
  PresenceManualTable,
  presencePostColumns,
  PresencePostsTable,
  PresenceSummary,
  presenceWorkColumns,
  presenceWorkLines,
  PresenceWorksTable,
} from './presence-charts';
import {
  CardOwnersList,
  ChecklistRows,
  contractorColumns,
  ContractorsTable,
  CostRows,
  CrewMixRows,
  crewRankColumns,
  CrewRankTable,
  CrewSeriesChart,
  dailyCrewColumns,
  DailyCrewRows,
  DailyCrewTable,
  DailyEquipmentStatusBar,
  dailyEquipmentColumns,
  DailyEquipmentTable,
  dailyEventColumns,
  DailyEventsTable,
  DailyRows,
  DailyWorksTable,
  HeadcountRows,
  IdpRows,
  LegalizationRows,
  paperRowHeights,
  PillarsTable,
  ProductionRows,
  responsiblesCellText,
  RestrictionRows,
  serviceListColumns,
  ServiceListTable,
  ServicesTable,
  unmeasuredColumns,
  UnmeasuredTable,
  WeatherRows,
} from './extras-charts';

/** O PDF do Dashboard geral (04/11/2026, regra 14 do modelo aprovado): A4 paisagem, no padrão do PDF da aba 0 e
 * do painel do fechamento (logos, faixa azul, rodapé). Cabeçalho "DASHBOARD GERAL DAS OBRAS" com a escala e o
 * período. Folha 1: frase, cartões (até sete, numa linha), comparativo (com as colunas de segurança) e PPC por
 * obra; folha 2: curto prazo (mapa de calor, causas, empreiteiros); folha 3: longo prazo e vagões; folha 4: médio
 * prazo e terminalidade; folha 5: segurança do trabalho (aba 6, modelo aprovado em 06/11/2026, regra 11: seis
 * números e os três blocos da tela). Desde 12/11/2026 (modelo "Dashboards completos e resumo semanal", regra 10):
 * a folha 1 leva até nove cartões em duas linhas e o comparativo só com as colunas de antes; "QUADRO DE RESTRIÇÕES
 * E LINHA DE BALANÇO" sai numa folha própria depois da do longo prazo e vagões (os quatro quadros não cabem numa
 * folha sem cortar); e a folha "CONTROLES DE OBRA E SST" traz a segunda tabela do comparativo (efetivo, dias
 * lançados, produção medida, cards vencidos, IDP e checklists vencidos), os serviços medidos em mais de uma obra e
 * os quadros de histograma, produtividade e checklist. Desde 01/12/2026 (premissa "todo dado no Dashboard geral") a
 * folha "Controles de obra e SST" leva também o Diário de Obra (3.4) e as listas completas (série do efetivo,
 * empresas, funções, serviços medidos, empreiteiros, serviços a medir, ocorrências e equipamentos) e continua em
 * quantas folhas precisar, sem cortar nada (`flowSheets`, no fim do arquivo). Desde 01/12/2026 (etiqueta da
 * restrição) cada obra do Quadro de Restrições tem a linha "Por etiqueta", e com mais de `RESTRICTIONS_SIDE_MAX` obras
 * o quadro sai em folha própria, com as obras em duas colunas. De 09/12/2026 a 14/12/2026 a folha "COMPRAS PREVISTAS"
 * (central de compras) saía depois da do Quadro de Restrições; desde 15/12/2026 (cronograma de suprimentos, regra 15) sai
 * ali a folha "SUPRIMENTOS", para quem tem o módulo Suprimentos (`supply-print.tsx`), em quantas folhas precisar. Saem
 * só as folhas dos quadros presentes. Abre numa aba própria com escala,
 * período, obras e quadros na URL (os mesmos parâmetros da tela) e chama a impressão do navegador quando os dados
 * chegam, ou passado o limite de espera. */

/** Espera máxima pelas leituras de longo prazo e terminalidade antes de imprimir assim mesmo. */
const SOURCES_TIMEOUT_MS = 10000;
/** Até quantas obras com Quadro de Restrições o quadro cabe ao lado da Linha de Balanço (01/12/2026, medido no
 * Chromium em A4 com a linha "Por etiqueta", a nota de obras sem dado e seis responsáveis: cinco obras cabem com
 * folga de uns 60 px, seis ficam no limite). Acima disso, folha própria com as obras em duas colunas (cabem doze). */
export const RESTRICTIONS_SIDE_MAX = 5;
/** Até quantas linhas (obras com Linha de Balanço mais obras com Gantt de legalização) o quadro da Linha de Balanço
 * cabe ao lado do Quadro de Restrições (02/12/2026, medido no Chromium em A4 com as durações na linha de baixo de cada
 * obra, que na meia folha quebra em duas: dez linhas cabem com folga de uns 15 px, onze passam). Acima disso, o
 * quadro vai para uma folha inteira, onde a linha das durações não quebra (cabem doze linhas). */
export const BALANCE_SIDE_MAX = 10;

interface SheetInfo {
  ready: PortfolioReady;
  title: string;
  /** "consolidado 78%" no cabeçalho; ausente sem o quadro do curto prazo. */
  consolidated?: string;
  /** Texto próprio da folha à direita da faixa clara, no lugar de "N obras · consolidado". */
  aside?: string;
  page: number;
  total: number;
  footer: string;
  generated: string;
}

function Head({ ready, title, consolidated, aside }: Pick<SheetInfo, 'ready' | 'title' | 'consolidated' | 'aside'>) {
  const { data } = ready;
  const period = data.period;
  const lastWeek = period.weeks.at(-1) ?? period.lastWeek;
  return (
    <div className="dsh-head">
      <div>
        <span className="logos">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-atr.png" alt="ATR Incorporadora" />
          <i aria-hidden />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-takt.png" alt="Takt Engenharia" />
        </span>
      </div>
      <div className="title">DASHBOARD GERAL DAS OBRAS</div>
      <div className="week">
        <span>
          Escala: <span className="pill">{scaleLabel(period.scale)}</span>
          <br />
          {period.label}
          {period.partial ? ' · parcial' : ''}
        </span>
      </div>
      <div className="sub">
        <span>
          <b>{title}</b> ·{' '}
          {period.weeks.length > 1 ? (
            <>
              semanas de <b>{dayMonth(period.weeks[0])}</b> a <b>{dayMonth(lastWeek)}</b>
            </>
          ) : (
            <>
              semana de <b>{dayMonth(lastWeek)}</b>
            </>
          )}
          , tudo até o sábado {formatDate(period.end)}
        </span>
        <span>
          {aside ?? (
            <>
              {plural(data.rows.length, 'obra', 'obras')}
              {consolidated ? ` · ${consolidated}` : ''}
            </>
          )}
        </span>
      </div>
    </div>
  );
}

function Foot({ ready, page, total, footer, generated }: Omit<SheetInfo, 'title' | 'consolidated' | 'aside'>) {
  return (
    <div className="dsh-foot">
      <span>
        {footer} Gerado {ready.actorName ? `por ${ready.actorName} ` : ''}em {generated}.
      </span>
      <span>
        Folha {page} de {total} · Obra 360
      </span>
    </div>
  );
}

function Sheet({ info, children }: { info: SheetInfo; children: ReactNode }) {
  return (
    <section className="dsh-sheet">
      <Head ready={info.ready} title={info.title} consolidated={info.consolidated} aside={info.aside} />
      {children}
      <Foot ready={info.ready} page={info.page} total={info.total} footer={info.footer} generated={info.generated} />
    </section>
  );
}

export function PortfolioPrint({ params }: { params: PortfolioParams }) {
  const state = usePortfolio({
    selection: params.selection,
    workIds: params.workIds,
    modules: params.modules,
    companies: params.companies,
  });
  // Suprimentos (15/12/2026): lidos junto com o resto; quem não tem o módulo recebe "ausente" e fica sem a folha.
  const supply = useSupplyForPrint();
  const printed = useRef(false);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), SOURCES_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);
  const ready = state.status === 'ready' && (expired || (state.loading.length === 0 && supply.status !== 'loading'));
  const title = state.status === 'ready' ? `Dashboard geral - ${state.data.period.label}` : 'Dashboard geral';
  useEffect(() => {
    if (!ready || printed.current) return;
    printed.current = true;
    document.title = title;
    // Um respiro para as fontes e o layout assentarem antes do diálogo de impressão.
    const timer = setTimeout(() => window.print(), 400);
    return () => clearTimeout(timer);
  }, [ready, title]);

  if (state.status === 'error')
    return (
      <div className="p-6 text-sm">
        <p className="text-danger">{state.message}</p>
        <button type="button" className="button-ghost mt-3" onClick={state.retry}>
          Tentar de novo
        </button>
      </div>
    );
  if (state.status !== 'ready' || !ready) return <p className="p-6 text-sm text-slate-500">Preparando o PDF…</p>;
  return <PortfolioSheets ready={state} params={params} supply={supply.status === 'ready' ? supply.data : undefined} />;
}

/** As folhas do PDF, já com os dados prontos (exportada para os testes conferirem o que sai no papel). `supply` é a
 * resposta de `GET /api/suprimentos/geral` para a folha "Suprimentos" (15/12/2026); ausente = sem o módulo Suprimentos
 * ou leitura falhou, e a folha não sai. */
export function PortfolioSheets({
  ready,
  params,
  supply,
}: {
  ready: PortfolioReady;
  params: PortfolioParams;
  supply?: SupplyPortfolioResponse;
}) {
  const { data, works, access } = ready;
  const period = data.period;
  const end = dayMonth(period.end);
  const available = PORTFOLIO_MODULES.filter(m => access[m.id]);
  const chosen = params.modules && available.some(m => params.modules!.has(m.id)) ? params.modules : undefined;
  const boards = Object.fromEntries(PORTFOLIO_MODULES.map(m => [m.id, moduleBoard(ready, chosen, m.id)])) as Record<
    PortfolioModule,
    ModuleBoard
  >;
  const shown = (module: PortfolioModule) => boards[module].kind === 'ready';
  const columns = comparisonModules(boards);

  const generated = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(new Date())
    .replace(', ', ' às ');
  const chosenWorks = params.workIds ? works.filter(work => params.workIds!.has(work.id)) : [];
  const worksText = chosenWorks.length ? `${chosenWorks.length} de ${works.length} escolhidas` : `todas as liberadas (${works.length})`;
  const shownModules = available.filter(m => !chosen || chosen.has(m.id));
  const modulesText = `${shownModules.length} de ${available.length}${chosen ? ` (${shownModules.map(m => m.label.toLowerCase()).join(', ')})` : ''}`;
  const unavailable = PORTFOLIO_MODULES.filter(m => boards[m.id].kind !== 'ready' && boards[m.id].kind !== 'hidden').map(m =>
    m.label.toLowerCase(),
  );
  const footer = `Escala ${scaleLabel(period.scale).toLowerCase()} · ${period.label}${period.partial ? ' (parcial)' : ''}${
    period.scale === 'personalizado' ? ` · agrupado por ${GROUPING_NOUN[period.grouping].one}` : ''
  } · Obras: ${worksText} · Quadros: ${modulesText}${
    params.companies
      ? ` · Empreiteiros: ${[...params.companies].join(', ')}${
          ready.withoutCompany.length ? ` (não aparecem em ${ready.withoutCompany.map(work => work.name).join(', ')})` : ''
        }; longo prazo, PPC geral${shown('seguranca') ? ', segurança do trabalho' : ''} e os quadros de controles consideram a obra inteira`
      : ''
  }.${
    data.notStarted.length
      ? ` ${data.notStarted.map(work => work.name).join(', ')} só começa${data.notStarted.length > 1 ? 'm' : ''} depois do período.`
      : ''
  }`;

  const consolidated =
    shown('curto-prazo') && data.totals.short.percent !== undefined ? `consolidado ${pct(data.totals.short.percent)}` : undefined;

  // As folhas presentes, na ordem: resumo; prazo · custo · qualidade · SST (01/12/2026, com o quadro do custo);
  // curto prazo; longo prazo e vagões; restrições e balanço; suprimentos (15/12/2026, só com o módulo Suprimentos);
  // médio prazo e terminalidade; controles de obra e SST; segurança.
  const sheets: { title: string; aside?: string; body: ReactNode }[] = [];
  sheets.push({
    title: 'RESUMO E COMPARATIVO DAS OBRAS',
    body: (
      <>
        <p className="dsh-summary">
          <Text segments={data.sentence} />
          {unavailable.length > 0 && ` Quadros indisponíveis no momento: ${unavailable.join(', ')}.`}
        </p>
        {data.kpis.length > 0 && (
          <div
            className={`dsh-kpis${
              data.kpis.length <= 4
                ? ' k4'
                : data.kpis.length === 5
                  ? ' k5'
                  : data.kpis.length >= 8
                    ? ' k9'
                    : data.kpis.length === 7
                      ? ' k7'
                      : ''
            }`}
          >
            <KpiCards kpis={data.kpis} paper />
          </div>
        )}
        <div className="dsh-row" style={{ gridTemplateColumns: shown('curto-prazo') ? 'minmax(0, 1fr) 262px' : '1fr' }}>
          <div className="dsh-panel">
            <h3>Comparativo das obras</h3>
            {data.rows.length ? (
              <ComparisonTable data={data} modules={columns} variant="paper" subset="base" />
            ) : (
              <p className="dsh-empty">Nenhuma obra no período.</p>
            )}
          </div>
          {shown('curto-prazo') && (
            <div className="dsh-panel">
              <h3>PPC do período por obra</h3>
              <p className="dsh-desc">Obra em início no fim, hachurada, sem posição.</p>
              <PpcByWorkBars rows={data.rows} consolidated={data.totals.short.percent} variant="paper" />
            </div>
          )}
        </div>
      </>
    ),
  });
  // Prazo · Custo · Qualidade · SST e o quadro do custo (01/12/2026), logo depois do resumo, em quantas folhas precisar.
  // O controle de custos (2.1, 19/12/2026) sai também sem obra com foto, com o estado vazio, para quem tem o módulo e
  // não o desmarcou, como na tela.
  const pillarItems = pillarFlowItems(data, module =>
    module === 'controle-custos' ? Boolean(access[module]) && (!chosen || chosen.has(module)) : shown(module),
  );
  if (pillarItems.length)
    flowSheets(pillarItems).forEach((bands, index) =>
      sheets.push({
        title: index === 0 ? 'PRAZO · CUSTO · QUALIDADE · SST' : 'PRAZO · CUSTO · QUALIDADE · SST (CONTINUAÇÃO)',
        aside: `fluxo no período, retrato em ${end}${params.companies ? ' · custo pela obra inteira' : ''}`,
        body: <FlowBody bands={bands} />,
      }),
    );
  if (shown('curto-prazo'))
    sheets.push({
      title: 'CURTO PRAZO · AS OBRAS COMPARADAS',
      body: (
        <div className="dsh-row" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gridTemplateRows: 'auto minmax(0, 1fr)' }}>
          <div className="dsh-panel" style={{ gridColumn: '1 / -1' }}>
            <h3>Evolução do PPC, obra × {GROUPING_NOUN[period.grouping].one}</h3>
            <p className="dsh-desc">
              {period.scale === 'personalizado'
                ? `Os períodos do intervalo, agrupados por ${GROUPING_NOUN[period.grouping].one}.`
                : 'O período analisado com a borda âmbar.'}{' '}
              Última linha: todas as obras somadas.
            </p>
            <PpcHeat heat={data.heat} />
            <HeatRamp />
          </div>
          <div className="dsh-panel">
            <h3>Causas no período, somando as obras</h3>
            <p className="dsh-desc">As causas que somam 80% dos não cumpridos em vermelho, com a obra que mais contribui com cada uma.</p>
            <CausesPareto pareto={data.pareto} limit={8} />
          </div>
          <div className="dsh-panel">
            <h3>Empreiteiros em mais de uma obra</h3>
            <p className="dsh-desc">PPC de cada empresa em cada obra no período (coluna Empresa, nome comparado sem acento).</p>
            <CompaniesHeat companies={data.companies} />
            <NoDataNote module="curto-prazo" data={data} />
          </div>
        </div>
      ),
    });
  // NCs da FVS no período e empreiteiros ligados ao Hub (10/12/2026, pendências C2 e C5): folha própria, porque a do
  // curto prazo já está cheia; a tabela tem uma linha por obra.
  if (shown('curto-prazo') && data.rows.length)
    sheets.push({
      title: 'CURTO PRAZO · NCS DA FVS E EMPREITEIROS LIGADOS AO HUB',
      aside: `NCs ${period.of} · empreiteiros ligados hoje`,
      body: (
        <div className="dsh-row" style={{ gridTemplateColumns: '1fr', gridTemplateRows: 'auto' }}>
          <div className="dsh-panel">
            <h3>NCs da FVS {period.of} e empreiteiros ligados ao Hub</h3>
            <p className="dsh-desc">
              Linhas da planilha levadas pelo painel &quot;NCs da FVS&quot;, em todas as semanas do período: programadas, Sim e Não (sem
              Status conta só em programadas). Empreiteiros ligados ao Hub: empresas do cadastro de equipes, sem mão de obra própria,
              ligadas ao empreiteiro do portal (Configurações da obra › Empreiteiros e equipes).
            </p>
            <FvsNcsTable data={data} />
          </div>
        </div>
      ),
    });
  if (shown('longo-prazo') || shown('vagoes')) {
    const both = shown('longo-prazo') && shown('vagoes');
    sheets.push({
      title: both ? 'LONGO PRAZO E VAGÕES' : shown('longo-prazo') ? 'LONGO PRAZO' : 'VAGÕES E RESTRIÇÕES',
      body: (
        <div className="dsh-row" style={{ gridTemplateColumns: both ? 'minmax(0, 1fr) minmax(0, 1fr)' : '1fr' }}>
          {shown('longo-prazo') && (
            <div className="dsh-panel">
              <h3>Longo prazo · avanço físico acumulado em {end}</h3>
              <p className="dsh-desc">
                Medido × planejado pela linha de base mais recente; embaixo, o que avançou dentro do período e o prazo contra a linha de
                base.
              </p>
              <LongTermRows rows={data.rows} end={end} />
              <NoDataNote module="longo-prazo" data={data} />
            </div>
          )}
          {shown('vagoes') && (
            <div className="dsh-panel">
              <h3>Vagões por status em {end}</h3>
              <p className="dsh-desc">À direita, takt vencido e restrições vencidas na mesma data.</p>
              <WagonRows rows={data.rows} end={end} />
              <NoDataNote module="vagoes" data={data} />
            </div>
          )}
        </div>
      ),
    });
  }
  if (shown('restricoes') || shown('balanco')) {
    const both = shown('restricoes') && shown('balanco');
    const aside = `retrato em ${end}${params.companies ? ' · obra inteira, sem recorte de empreiteiro' : ''}`;
    // 01/12/2026: com a linha "Por etiqueta", cada obra do Quadro de Restrições ocupa uma linha a mais. Acima de
    // RESTRICTIONS_SIDE_MAX obras o quadro não cabe numa coluna da folha (medido no Chromium em A4): ganha folha
    // própria, com as obras em duas colunas, e a Linha de Balanço fica sozinha na dela.
    // 02/12/2026: o mesmo quando a Linha de Balanço passa de BALANCE_SIDE_MAX linhas (as durações ocupam uma linha a
    // mais por obra na meia folha).
    const balanceLines = data.rows.filter(row => row.balance?.lob).length + data.rows.filter(row => row.balance?.legalization).length;
    const split =
      shown('restricoes') &&
      (data.rows.filter(row => row.restrictions).length > RESTRICTIONS_SIDE_MAX || (shown('balanco') && balanceLines > BALANCE_SIDE_MAX));
    const balance = shown('balanco') && (
      <div className="dsh-panel">
        <h3>Linha de Balanço · IDP na última medição fechada e duração</h3>
        <p className="dsh-desc">
          Real × planejado pela linha de base. 1,00 ou mais em dia; 0,90 a 0,99 atenção; abaixo atrasado. Embaixo, as durações em meses.
        </p>
        <IdpRows rows={data.rows} />
        <p className="dsh-desc" style={{ marginTop: 10, fontWeight: 700, color: '#1f2937' }}>
          Gantt de legalização · marcos, atrasadas em {end} e próximo marco
        </p>
        <LegalizationRows rows={data.rows} />
        <NoDataNote module="balanco" data={data} />
      </div>
    );
    const restrictions = shown('restricoes') && (
      <div className="dsh-panel">
        <h3>Quadro de Restrições · cards em aberto por coluna</h3>
        <p className="dsh-desc">
          Vencido = passou da entrega; pausado conta como aberto. Embaixo, o fluxo do período e os abertos por etiqueta (MAT material, EQP
          equipamento, MO mão de obra, SST segurança do trabalho; venc. = vencidos).
        </p>
        <RestrictionRows rows={data.rows} total={data.totals.restrictions} columns={split ? 2 : 1} />
        <NoDataNote module="restricoes" data={data} />
        <p className="dsh-desc" style={{ marginTop: 10, fontWeight: 700, color: '#1f2937' }}>
          Responsáveis com mais cards vencidos, somando as obras
        </p>
        <CardOwnersList owners={data.cardOwners} />
      </div>
    );
    if (split) {
      if (balance)
        sheets.push({
          title: 'LINHA DE BALANÇO E LEGALIZAÇÃO',
          aside,
          body: (
            <div className="dsh-row" style={{ gridTemplateColumns: '1fr' }}>
              {balance}
            </div>
          ),
        });
      sheets.push({
        title: 'QUADRO DE RESTRIÇÕES',
        aside,
        body: (
          <div className="dsh-row" style={{ gridTemplateColumns: '1fr' }}>
            {restrictions}
          </div>
        ),
      });
    } else
      sheets.push({
        title: both
          ? 'QUADRO DE RESTRIÇÕES E LINHA DE BALANÇO'
          : shown('restricoes')
            ? 'QUADRO DE RESTRIÇÕES'
            : 'LINHA DE BALANÇO E LEGALIZAÇÃO',
        aside,
        body: (
          <div className="dsh-row" style={{ gridTemplateColumns: both ? 'minmax(0, 1fr) minmax(0, 1fr)' : '1fr' }}>
            {balance}
            {restrictions}
          </div>
        ),
      });
  }
  // Próximos marcos da Linha de Balanço (16/12/2026, pedido da Giovanna, regra 20 do modelo): folha própria logo depois
  // da Linha de Balanço, só com alguma obra com marco, um quadro por obra, três por faixa, em quantas folhas precisar.
  // Fora da folha da Linha de Balanço porque ela já se divide pelo número de obras (`BALANCE_SIDE_MAX`).
  const milestoneItems = shown('balanco') ? milestoneFlowItems(data) : [];
  if (milestoneItems.length)
    flowSheets(milestoneItems).forEach((bands, index) =>
      sheets.push({
        title: index === 0 ? 'LINHA DE BALANÇO · PRÓXIMOS MARCOS' : 'LINHA DE BALANÇO · PRÓXIMOS MARCOS (CONTINUAÇÃO)',
        aside: `retrato em ${end} · cumpridos no período`,
        body: <FlowBody bands={bands} />,
      }),
    );
  // Suprimentos (cronograma de suprimentos, 15/12/2026, regra 15 do modelo): logo depois do Quadro de Restrições e da
  // Linha de Balanço, de onde a contratação nasce, no lugar das "Compras previstas" de 09/12. Só para quem tem o módulo
  // Suprimentos (a rota responde 403 aos demais e `supply` não vem), com a migração 0078 (`available`) e com alguma
  // contratação nas obras do PDF; senão a folha não sai. As listas continuam em quantas folhas precisar.
  const supplyView = supply
    ? supplyPrintView(supply, params.workIds, Object.fromEntries(works.map(work => [work.id, work.name])))
    : undefined;
  if (supplyView) {
    const aside = supplyAside(supplyView);
    flowSheets(supplyFlowItems(supplyView)).forEach((bands, index) =>
      sheets.push({ title: index === 0 ? 'SUPRIMENTOS' : 'SUPRIMENTOS (CONTINUAÇÃO)', aside, body: <FlowBody bands={bands} /> }),
    );
  }
  if (shown('medio-prazo') || shown('terminalidade')) {
    const both = shown('medio-prazo') && shown('terminalidade');
    sheets.push({
      title: both ? 'MÉDIO PRAZO E TERMINALIDADE' : shown('medio-prazo') ? 'MÉDIO PRAZO' : 'TERMINALIDADE',
      body: (
        <div className="dsh-row" style={{ gridTemplateColumns: both ? 'minmax(0, 1fr) minmax(0, 1fr)' : '1fr' }}>
          {shown('medio-prazo') && (
            <div className="dsh-panel">
              <h3>Médio prazo · tarefas do plano do mês em {end}</h3>
              <p className="dsh-desc">
                Só as folhas. À direita, atrasadas, variação contra a linha de base (dias úteis) e equipes superalocadas.
              </p>
              <MediumRows rows={data.rows} />
              <NoDataNote module="medio-prazo" data={data} />
            </div>
          )}
          {shown('terminalidade') && (
            <div className="dsh-panel">
              <h3>Terminalidade · pendências abertas × resolvidas no período</h3>
              <p className="dsh-desc">
                À direita, em aberto em {end} (e a diferença para o início), % resolvidas e tempo médio até a correção.
              </p>
              <TerminalityRows rows={data.rows} />
              <NoDataNote module="terminalidade" data={data} />
              <p className="dsh-desc" style={{ marginTop: 10, fontWeight: 700, color: '#1f2937' }}>
                Responsáveis terceiros com mais pendências em aberto, somando as obras
              </p>
              <ResponsiblesList responsibles={data.responsibles} />
            </div>
          )}
        </div>
      ),
    });
  }
  // Controles de obra e SST: desde 01/12/2026 (premissa "todo dado no Dashboard geral") com as listas completas,
  // distribuídas em quantas folhas precisar (`flowSheets`), sem cortar nada.
  const controlItems = controlFlowItems(data, columns, shown);
  if (controlItems.length) {
    const aside = `fluxo no período · checklists de hoje${params.companies ? ' · obra inteira, sem recorte de empreiteiro' : ''}`;
    flowSheets(controlItems).forEach((bands, index) =>
      sheets.push({
        title: index === 0 ? 'CONTROLES DE OBRA E SST' : 'CONTROLES DE OBRA E SST (CONTINUAÇÃO)',
        aside,
        body: <FlowBody bands={bands} />,
      }),
    );
  }
  if (shown('seguranca')) {
    const safety = data.totals.safety;
    sheets.push({
      title: 'SEGURANÇA DO TRABALHO',
      aside: `${safety.works} de ${plural(data.rows.length, 'obra', 'obras')} com apontamentos · fluxo no período, retrato em ${end}`,
      body: (
        <>
          <SafetyKpis total={safety} end={end} />
          <div className="dsh-row pf-sst-row">
            <div className="dsh-panel">
              <h3>Feitos × finalizados no período, por obra</h3>
              <p className="dsh-desc">
                Feitos pela data do apontamento; finalizados pela data de correção.
                {params.companies ? ' Sem recorte de empreiteiro: a vistoria não registra a empresa.' : ''}
              </p>
              <SafetyColumns rows={data.rows} />
            </div>
            <div className="dsh-panel">
              <h3>Feitos no período por consequência</h3>
              <p className="dsh-desc">Pela “Risco: consequência”, somando as obras.</p>
              <SafetyConsequencePie total={safety} />
            </div>
            <div className="dsh-panel">
              <h3>Feitos no período por tipo</h3>
              <p className="dsh-desc">Os tipos com mais apontamentos, somando as obras.</p>
              <SafetyTypePie types={data.safetyTypes} total={safety} />
            </div>
          </div>
          <div className="dsh-panel pf-sst-table">
            <h3>Por obra</h3>
            <p className="dsh-desc">
              O período, o retrato em {end} e o risco de morte: em aberto, há quantos dias o mais antigo espera e os finalizados no período.
            </p>
            <SafetyWorksTable rows={data.rows} total={safety} end={end} />
            <NoDataNote module="seguranca" data={data} />
          </div>
        </>
      ),
    });
  }

  return (
    <div className="dsh-paper">
      <style>{DASHBOARD_STYLE}</style>
      <style>{PORTFOLIO_STYLE}</style>
      <style>{`@page { size: A4 landscape; margin: 7mm; }`}</style>
      <div className="dsh-toolbar">
        <button type="button" className="button" onClick={() => window.print()}>
          Imprimir / Salvar PDF
        </button>
        <span style={{ color: '#59738a' }}>
          No diálogo, escolha &quot;Salvar como PDF&quot; e o modo paisagem. {plural(sheets.length, 'folha', 'folhas')}, {period.label}.
        </span>
      </div>
      {sheets.map((sheet, index) => (
        <Sheet
          key={`${index}-${sheet.title}`}
          info={{ ready, title: sheet.title, consolidated, aside: sheet.aside, page: index + 1, total: sheets.length, footer, generated }}
        >
          {sheet.body}
        </Sheet>
      ))}
    </div>
  );
}

// ─── Folhas "Controles de obra e SST" (01/12/2026): painéis em faixas, quantas folhas precisar ─────────────
//
// A folha tem altura fixa (A4 paisagem) e o painel esconde o que transborda, então as listas completas (todas as
// empresas, funções, serviços, empreiteiros, ocorrências e equipamentos) não podem confiar no navegador para
// quebrar a página. Cada painel declara a largura (uma, duas ou três das três colunas da folha) e a altura estimada
// de cada linha; o que não cabe numa folha vira pedaços "(1 de 2)", e os painéis se empilham em faixas, folha a
// folha. As alturas são estimativas generosas (no pior caso sobra espaço embaixo, nunca falta).

/** Altura útil das faixas numa folha, em px: 732 da folha − cabeçalho (69) − rodapé de até duas linhas (26) − os dois
 * espaços entre eles (18) = 619, com folga para a estimativa. */
const FLOW_HEIGHT = 595;
const FLOW_GAP = 9;
type FlowSpan = 1 | 2 | 3;
/** Largura útil de um painel que ocupa 1, 2 ou 3 colunas (folha de 1069 px, espaço de 9 px, 22 px de moldura). */
const FLOW_INNER: Record<FlowSpan, number> = { 1: 328, 2: 687, 3: 1025 };
// Alturas (px) no papel, medidas sobre o estilo de `portfolio-styles.ts` com folga.
const ROWX_BASE = 31; // nome em duas linhas + espaços de uma linha por obra
const SUB2_LINE = 11;
const ROWX_TOTAL = 44;
const LEGEND_LINE = 16;
const NODATA = 26;
const LIST_HEAD = 30;
const CMP_HEAD = 30;
const CMP_ROW = 31;
const HEAT_HEAD = 16;
const HEAT_ROW = 23;

interface FlowItem {
  key: string;
  span: FlowSpan;
  title: string;
  desc?: string;
  /** O que não se divide: cabeçalho da tabela, linha "Todas", legenda, gráfico. */
  base: number;
  /** A altura de cada linha que pode ir para o pedaço seguinte. */
  rows: readonly number[];
  /** O conteúdo de um pedaço, linhas `from` a `to` (exclusive); `last` = o último pedaço. */
  render: (from: number, to: number, last: boolean) => ReactNode;
  /** Começa numa faixa nova (o primeiro painel de cada módulo, para os pares do mesmo módulo ficarem juntos). */
  newBand?: boolean;
}
export interface FlowPanel {
  key: string;
  span: FlowSpan;
  title: string;
  desc?: string;
  /** Altura estimada do painel inteiro. */
  height: number;
  body: ReactNode;
}

const linesOf = (text: string, perLine: number) => Math.max(1, Math.ceil(text.length / Math.max(1, Math.floor(perLine))));
const total = (heights: readonly number[]) => heights.reduce((sum, height) => sum + height, 0);
/** Moldura do painel: bordas e respiro (17), título (15 por linha) e descrição (12 por linha). */
const chromeOf = (title: string, desc: string | undefined, span: FlowSpan) =>
  17 + 15 * linesOf(title, FLOW_INNER[span] / 7) + (desc ? 1 + 12 * linesOf(desc, FLOW_INNER[span] / 5) : 0);

/** As linhas em pedaços: o primeiro com `first` px de linhas, os seguintes com `room` px; as linhas entram em ordem. */
function pieceRanges(rows: readonly number[], first: number, room: number): [number, number][] {
  const pieces: [number, number][] = [];
  let from = 0;
  let used = 0;
  let limit = first;
  rows.forEach((height, index) => {
    if (index > from && used + height > limit) {
      pieces.push([from, index]);
      from = index;
      used = 0;
      limit = room;
    }
    used += height;
  });
  pieces.push([from, rows.length]);
  return pieces;
}

/** Os painéis de um item, um por pedaço; o título dos pedaços ganha "(1 de 2)" e só o primeiro leva a descrição. */
function panelsOf(item: FlowItem, first?: number): FlowPanel[] {
  const chrome = chromeOf(`${item.title} (1 de 2)`, item.desc, item.span);
  const room = FLOW_HEIGHT - chrome - item.base;
  let pieces = pieceRanges(item.rows, first ?? room, room);
  // Tabela estreita em mais de um pedaço: as linhas se dividem por igual em três pedaços por faixa, para a última
  // faixa não ficar com um pedaço sozinho.
  if (item.span === 1 && pieces.length > 1 && pieces.length % 3) {
    const count = Math.ceil(pieces.length / 3) * 3;
    // Com a maior linha de folga, o corte guloso nunca passa de `count` pedaços.
    const target = total(item.rows) / count + Math.max(...item.rows);
    if (target <= room) pieces = pieceRanges(item.rows, target, target);
  }
  return pieces.map(([start, end], index) => ({
    key: `${item.key}-${index}`,
    span: item.span,
    title: pieces.length > 1 ? `${item.title} (${index + 1} de ${pieces.length})` : item.title,
    ...(index === 0 && item.desc ? { desc: item.desc } : {}),
    height: chrome + item.base + total(item.rows.slice(start, end)),
    body: item.render(start, end, index === pieces.length - 1),
  }));
}

/** Os painéis em faixas (as três colunas da folha, na ordem dos itens) e as faixas em folhas. O item de largura
 * total começa no espaço que sobrou na folha (se couberem ao menos três linhas); os mais estreitos dividem a faixa
 * com os vizinhos, em pedaços de uma folha inteira. */
export function flowSheets(items: readonly FlowItem[]): FlowPanel[][][] {
  const sheets: FlowPanel[][][] = [];
  let sheet: FlowPanel[][] = [];
  let used = 0;
  let band: { panels: FlowPanel[]; height: number } | undefined;
  const left = () => FLOW_HEIGHT - used - (sheet.length ? FLOW_GAP : 0);
  const place = (panels: FlowPanel[], height: number) => {
    if (sheet.length && height > left()) {
      sheets.push(sheet);
      sheet = [];
      used = 0;
    }
    used += (sheet.length ? FLOW_GAP : 0) + height;
    sheet.push(panels);
  };
  const close = () => {
    if (band) place(band.panels, band.height);
    band = undefined;
  };
  for (const item of items) {
    if (item.span === 3) {
      close();
      const chrome = chromeOf(`${item.title} (1 de 2)`, item.desc, item.span);
      const first = left() - chrome - item.base;
      const needed = total(item.rows.slice(0, 3));
      // Só divide no fim da folha o que não caberia inteiro numa folha nova; o que cabe vai inteiro para a próxima.
      const whole = chrome + item.base + total(item.rows) <= FLOW_HEIGHT;
      for (const panel of panelsOf(item, sheet.length && !whole && first >= needed ? first : undefined)) place([panel], panel.height);
      continue;
    }
    if (item.newBand) close();
    for (const panel of panelsOf(item)) {
      const spans = band ? band.panels.reduce((sum, other) => sum + other.span, 0) : 3;
      if (!band || spans + panel.span > 3) {
        close();
        band = { panels: [panel], height: panel.height };
      } else {
        band.panels.push(panel);
        band.height = Math.max(band.height, panel.height);
      }
    }
  }
  close();
  if (sheet.length) sheets.push(sheet);
  return sheets;
}

function FlowBody({ bands }: { bands: FlowPanel[][] }) {
  return (
    <div className="pf-flow">
      {bands.map((band, index) => (
        <div key={index} className="pf-band">
          {band.map(panel => (
            <div key={panel.key} className="dsh-panel" style={{ gridColumn: `span ${panel.span}` }}>
              <h3>{panel.title}</h3>
              {panel.desc && <p className="dsh-desc">{panel.desc}</p>}
              {panel.body}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Altura de uma linha por obra (`.pf-rowx`) com a linha de baixo de `chars` caracteres numa coluna de `span`. */
const rowxRow = (chars: number, span: FlowSpan) =>
  ROWX_BASE + SUB2_LINE * Math.max(1, Math.ceil(chars / Math.floor((FLOW_INNER[span] - 134) / 4.7)));

const LIST_KEYS = new Set([
  'crew-companies',
  'crew-roles',
  'prod-services',
  'prod-contractors',
  'prod-unmeasured',
  'daily-events',
  'daily-equipment',
  'daily-crew-out',
  'daily-crew-wildcard',
  'presence-days',
  'presence-companies',
  'presence-blocked',
  'presence-manual',
  'presence-authors',
  'presence-drafts',
  'presence-posts',
  'presence-flags',
]);

/** Os painéis da folha "Controles de obra e SST", na ordem da tela: o comparativo dos controles e os serviços em
 * mais de uma obra; o histograma (por obra, série, empresas, funções); a produtividade (por obra, profissionais ×
 * ajudantes, serviços medidos, empreiteiros, a medir); o Diário de Obra (por obra, clima, tabela, ocorrências,
 * equipamentos e, desde 14/12/2026, a mão de obra no Sienge com as empresas de fora e no coringa); o checklist. Desde 03/12/2026, logo depois do histograma, a lista de presença: o resumo, por obra,
 * presentes por dia, empresas, quem trabalhou bloqueado, marcas à mão (e por almoxarife), rascunhos, listas do grupo e
 * pessoas a conferir, todas inteiras. */
export function controlFlowItems(
  data: PortfolioData,
  columns: ReadonlySet<PortfolioModule>,
  shown: (module: PortfolioModule) => boolean,
): FlowItem[] {
  const items: FlowItem[] = [];
  const t = data.totals;
  const note = (module: PortfolioModule) => (hasNoDataNote(module, data) ? NODATA : 0);
  const rowsWith = (field: (row: PortfolioRow) => unknown) => data.rows.filter(row => field(row) !== undefined);

  const table = hasExtraColumns(columns) && data.rows.length > 0;
  const services = shown('produtividade');
  // "Serviços medidos em mais de uma obra" precisa de uma coluna por obra: a largura decide quantas colunas da folha.
  const servicesWidth = 180 + (data.services.works.length + 1) * 52;
  const servicesSpan: FlowSpan = servicesWidth <= FLOW_INNER[1] ? 1 : servicesWidth <= FLOW_INNER[2] ? 2 : 3;
  if (table) {
    const ordered = sortRows(data.rows, DEFAULT_SORT);
    items.push({
      key: 'cmp',
      // A obra e uma coluna de uns 64 px por indicador: cabe em duas colunas da folha até umas oito colunas.
      span: services && servicesSpan === 1 && 140 + extraColumnCount(columns) * 64 <= FLOW_INNER[2] ? 2 : 3,
      title: 'Comparativo das obras · controles, restrições e balanço',
      desc: 'Dias lançados e dias com diário: dias úteis com lançamento sobre os esperados (90% ou mais em verde, 70% a 89% em âmbar, abaixo em vermelho).',
      base: CMP_HEAD + CMP_ROW,
      rows: ordered.map(() => CMP_ROW),
      render: (from, to) => (
        <ComparisonTable data={{ ...data, rows: ordered.slice(from, to) }} modules={columns} variant="paper" subset="extras" />
      ),
    });
  }
  if (services)
    items.push({
      key: 'svc',
      span: servicesSpan,
      title: 'Serviços medidos em mais de uma obra',
      desc: 'Produção por homem-dia no período; mesmo nome (sem acento) e mesma unidade.',
      base: HEAT_HEAD + (data.services.rows.length ? 0 : NODATA),
      rows: data.services.rows.map(() => HEAT_ROW),
      render: (from, to) => <ServicesTable services={{ ...data.services, rows: data.services.rows.slice(from, to) }} />,
    });

  if (shown('histograma')) {
    const list = rowsWith(row => row.headcount);
    const scale = Math.max(1, ...list.map(row => row.headcount!.dailyAverage));
    items.push({
      key: 'crew',
      newBand: true,
      span: 2,
      title: 'Histograma · efetivo médio por dia útil',
      desc: 'Próprio × empreiteiros. À direita, dias lançados; embaixo, homens-dia (Hd), pico, observações e os dias que faltaram.',
      base: ROWX_TOTAL + LEGEND_LINE + note('histograma'),
      rows: list.map(row => rowxRow(70 + 7 * Math.min(4, row.headcount!.coverage.missingCount), 2)),
      render: (from, to, last) => (
        <>
          <HeadcountRows rows={list.slice(from, to)} total={t.headcount} withTotal={last} scale={scale} />
          {last && <NoDataNote module="histograma" data={data} />}
        </>
      ),
    });
    items.push({
      key: 'crew-series',
      span: 1,
      title: 'Efetivo ao longo do período',
      desc: `Efetivo médio por dia útil de cada ${data.crewSeries.grain === 'semana' ? 'semana' : 'mês'}, empilhado por obra; em cima, o total.`,
      base: 180 + LEGEND_LINE * Math.max(1, Math.ceil(data.crewSeries.works.length / 6)),
      rows: [],
      render: () => <CrewSeriesChart series={data.crewSeries} variant="paper" />,
    });
    items.push({
      key: 'crew-companies',
      span: 3,
      title: 'Empresas, somando as obras',
      desc: 'Todas. Média por dia = soma das médias de cada obra; maior pico = o maior efetivo num dia numa obra só.',
      base: LIST_HEAD,
      rows: paperRowHeights(crewRankColumns('empresa'), data.crewCompanies.rows, FLOW_INNER[3]),
      render: (from, to) => <CrewRankTable kind="empresa" rows={data.crewCompanies.rows.slice(from, to)} paper />,
    });
    items.push({
      key: 'crew-roles',
      span: 3,
      title: 'Funções, somando as obras',
      desc: 'Todas as funções do período, com as mesmas contas das empresas.',
      base: LIST_HEAD,
      rows: paperRowHeights(crewRankColumns('funcao'), data.crewRoles.rows, FLOW_INNER[3]),
      render: (from, to) => <CrewRankTable kind="funcao" rows={data.crewRoles.rows.slice(from, to)} paper />,
    });
  }

  if (shown('presenca')) {
    const presence = data.presence;
    const lines = presenceWorkLines(data);
    const flags = presenceFlagLines(presence);
    // Presentes por dia: uma coluna por obra; até cinco obras cabem em duas colunas da folha.
    const daysSpan: FlowSpan = presence.dayWorks.length <= 5 ? 2 : 3;
    items.push({
      key: 'presence-summary',
      newBand: true,
      span: 3,
      title: 'Lista de presença · resumo das obras',
      desc: 'Vale a última cópia de cada lista; presentes do dia = a lista da manhã ou, sem ela, a da tarde. ❌ inclui sem cadastro.',
      // Oito cartões numa linha (com a ajuda em até três linhas) e a barra das marcas com a legenda.
      base: 170,
      rows: [],
      render: () => <PresenceSummary total={presence} />,
    });
    items.push({
      key: 'presence-works',
      span: 3,
      title: 'Lista de presença por obra',
      desc: 'Listas (M manhã, T tarde), dias úteis com lista, presentes por dia, marcas em pessoas-dia, bloqueados, marcas à mão (liberando), grupo, sem código, a conferir, e-mails, rascunhos e a última lista.',
      base: LIST_HEAD + note('presenca') + (lines.length ? 0 : NODATA),
      rows: paperRowHeights(presenceWorkColumns, lines, FLOW_INNER[3]),
      render: (from, to, last) => (
        <>
          <PresenceWorksTable lines={lines.slice(from, to)} paper />
          {last && <NoDataNote module="presenca" data={data} />}
        </>
      ),
    });
    items.push({
      key: 'presence-days',
      newBand: true,
      span: daysSpan,
      title: 'Presentes por dia, por obra',
      desc: 'Um dia por linha e as obras lado a lado; T = só havia a lista da tarde.',
      base: LIST_HEAD,
      rows: paperRowHeights(presenceDayColumns(presence.dayWorks), presence.days, FLOW_INNER[daysSpan]),
      render: (from, to) => <PresenceDaysTable total={{ ...presence, days: presence.days.slice(from, to) }} paper />,
    });
    items.push({
      key: 'presence-companies',
      span: 3,
      title: 'Lista de presença · empresas, somando as obras',
      desc: 'Todas as empresas das listas que valem, com as marcas em pessoas-dia e por obra.',
      base: LIST_HEAD,
      rows: paperRowHeights(presenceCompanyColumns, presence.companies, FLOW_INNER[3]),
      render: (from, to) => <PresenceCompaniesTable rows={presence.companies.slice(from, to)} paper />,
    });
    items.push({
      key: 'presence-blocked',
      span: 3,
      title: 'Lista de presença · quem trabalhou bloqueado',
      desc: 'Pessoas com ❌ (bloqueado ou sem cadastro) ou 🟡 (falta integração) em qualquer lista copiada, com os dias e o motivo.',
      base: LIST_HEAD,
      rows: paperRowHeights(presenceBlockedColumns, presence.blockedPeople, FLOW_INNER[3]),
      render: (from, to) => <PresenceBlockedTable rows={presence.blockedPeople.slice(from, to)} paper />,
    });
    items.push({
      key: 'presence-manual',
      span: 3,
      title: 'Lista de presença · marcas trocadas à mão',
      desc: 'Cada troca do almoxarife sobre a marca do portal, com o motivo e quem marcou; "liberou" = de ❌/🟡 para ✅/⭕ (e-mail à SST).',
      base: LIST_HEAD,
      rows: paperRowHeights(presenceManualColumns, presence.manualMarks, FLOW_INNER[3]),
      render: (from, to) => <PresenceManualTable rows={presence.manualMarks.slice(from, to)} paper />,
    });
    items.push({
      key: 'presence-authors',
      span: 1,
      title: 'Marcas à mão por almoxarife',
      desc: 'Marcas trocadas, quantas liberando e em quantos dias.',
      base: LIST_HEAD,
      rows: paperRowHeights(presenceAuthorColumns, presence.authors, FLOW_INNER[1]),
      render: (from, to) => <PresenceAuthorsTable rows={presence.authors.slice(from, to)} paper />,
    });
    items.push({
      key: 'presence-drafts',
      span: 1,
      title: 'Rascunhos não copiados',
      desc: 'Listas nunca copiadas para o grupo: fora das contas.',
      base: LIST_HEAD,
      rows: paperRowHeights(presenceDraftColumns, presence.draftList, FLOW_INNER[1]),
      render: (from, to) => <PresenceDraftsTable rows={presence.draftList.slice(from, to)} paper />,
    });
    items.push({
      key: 'presence-posts',
      span: 3,
      title: 'Lista de presença · listas vistas no grupo',
      desc: 'Com código = geradas pelo módulo; sem código = digitadas à mão; a conferir = pessoas apontadas pela conferência.',
      base: LIST_HEAD,
      rows: paperRowHeights(presencePostColumns, presence.postList, FLOW_INNER[3]),
      render: (from, to) => <PresencePostsTable rows={presence.postList.slice(from, to)} paper />,
    });
    items.push({
      key: 'presence-flags',
      span: 3,
      title: 'Lista de presença · pessoas a conferir',
      desc: 'Marcadas diferente do portal, não achadas no portal ou com nome repetido, nas listas do grupo.',
      base: LIST_HEAD,
      rows: paperRowHeights(presenceFlagColumns, flags, FLOW_INNER[3]),
      render: (from, to) => <PresenceFlagsTable rows={flags.slice(from, to)} paper />,
    });
  }

  if (shown('produtividade')) {
    const list = rowsWith(row => row.production);
    const scale = Math.max(1, ...list.map(row => row.production!.manDays));
    items.push({
      key: 'prod',
      newBand: true,
      span: 2,
      title: 'Produtividade · medido × a medir',
      desc: 'Lançamentos e homens-dia (Hd) do período. À direita, dias lançados; embaixo, observações e os dias que faltaram.',
      base: ROWX_TOTAL + LEGEND_LINE + note('produtividade'),
      rows: list.map(row => rowxRow(30 + 7 * Math.min(4, row.production!.coverage.missingCount), 2)),
      render: (from, to, last) => (
        <>
          <ProductionRows rows={list.slice(from, to)} total={t.production} withTotal={last} />
          {last && <NoDataNote module="produtividade" data={data} />}
        </>
      ),
    });
    items.push({
      key: 'prod-mix',
      span: 1,
      title: 'Homens-dia: profissionais × ajudantes',
      desc: 'Na mesma escala entre as obras.',
      base: ROWX_TOTAL + LEGEND_LINE,
      rows: list.map(() => ROWX_BASE + 2),
      render: (from, to, last) => <CrewMixRows rows={list.slice(from, to)} total={t.production} withTotal={last} scale={scale} />,
    });
    items.push({
      key: 'prod-services',
      span: 3,
      title: 'Serviços medidos',
      desc: 'Todos os serviços medidos no período, por serviço e obra. Melhor e pior: a maior e a menor produção por homem-dia num lançamento.',
      base: LIST_HEAD,
      rows: paperRowHeights(serviceListColumns, data.serviceList.rows, FLOW_INNER[3]),
      render: (from, to) => <ServiceListTable rows={data.serviceList.rows.slice(from, to)} paper />,
    });
    items.push({
      key: 'prod-contractors',
      span: 3,
      title: 'Empreiteiros, somando as obras',
      desc: 'Todos os empreiteiros com lançamento no período.',
      base: LIST_HEAD,
      rows: paperRowHeights(contractorColumns, data.contractors.rows, FLOW_INNER[3]),
      render: (from, to) => <ContractorsTable rows={data.contractors.rows.slice(from, to)} paper />,
    });
    items.push({
      key: 'prod-unmeasured',
      span: 1,
      title: 'Serviços a medir',
      desc: 'Todos os serviços com lançamento ainda sem produção medida.',
      base: LIST_HEAD,
      rows: paperRowHeights(unmeasuredColumns, data.unmeasured.rows, FLOW_INNER[1]),
      render: (from, to) => <UnmeasuredTable rows={data.unmeasured.rows.slice(from, to)} paper />,
    });
  }

  if (shown('diario')) {
    const list = rowsWith(row => row.daily);
    items.push({
      key: 'daily',
      newBand: true,
      span: 2,
      title: 'Diário de Obra · diários por obra',
      desc: 'Enviados ao Sienge × rascunhos (recusados em vermelho). À direita, dias úteis com diário sobre os esperados; embaixo, o último enviado, as faltas e a obra sem responsável pelo lembrete.',
      base: ROWX_TOTAL + LEGEND_LINE + note('diario'),
      // Desde 20/12/2026, " · sem responsável" na linha de baixo da obra ligada ao Sienge em que ninguém recebe o lembrete.
      rows: list.map(row =>
        rowxRow(95 + 7 * Math.min(4, row.daily!.coverage.missingCount) + (dailyWithoutResponsible(row.daily!.responsibles) ? 18 : 0), 2),
      ),
      render: (from, to, last) => (
        <>
          <DailyRows rows={list.slice(from, to)} total={t.daily} withTotal={last} />
          {last && <NoDataNote module="diario" data={data} />}
        </>
      ),
    });
    items.push({
      key: 'daily-weather',
      span: 1,
      title: 'Clima dos diários e chuva acumulada',
      desc: 'O pior turno do dia; à direita, o índice pluviométrico somado.',
      base: ROWX_TOTAL + LEGEND_LINE * 2,
      rows: list.map(() => ROWX_BASE + 2),
      render: (from, to, last) => <WeatherRows rows={list.slice(from, to)} total={t.daily} withTotal={last} />,
    });
    items.push({
      key: 'daily-works',
      span: 3,
      title: 'Diário de Obra por obra',
      desc: 'Responsáveis pelo lembrete do diário (hoje), diários, turnos, atividades (do curto prazo), ocorrências, equipamentos (quantidade × dias) por situação, fotos (pendentes no Sienge) e chuva do período.',
      base: CMP_HEAD + 4 + CMP_ROW,
      // A coluna "Responsáveis" (20/12/2026) quebra linha: uns 28 caracteres por linha nos 140 px do papel.
      rows: list.map(row => CMP_ROW + SUB2_LINE * Math.max(0, Math.ceil(responsiblesCellText(row.daily!.responsibles).length / 28) - 1)),
      render: (from, to, last) => <DailyWorksTable rows={list.slice(from, to)} total={t.daily} withTotal={last} />,
    });
    items.push({
      key: 'daily-events',
      span: 1,
      title: 'Ocorrências por tipo, somando as obras',
      desc: 'Todos os tipos lançados no período.',
      base: LIST_HEAD,
      rows: paperRowHeights(dailyEventColumns, data.dailyEvents.rows, FLOW_INNER[1]),
      render: (from, to) => <DailyEventsTable rows={data.dailyEvents.rows.slice(from, to)} paper />,
    });
    items.push({
      key: 'daily-equipment',
      span: 1,
      title: 'Equipamentos, somando as obras',
      desc: 'Quantidade × dias por situação e por tipo (todos), com os quebrados.',
      base: LIST_HEAD + 40,
      rows: paperRowHeights(dailyEquipmentColumns, data.dailyEquipment.rows, FLOW_INNER[1]),
      render: (from, to) => (
        <>
          {from === 0 && <DailyEquipmentStatusBar total={t.daily} />}
          <DailyEquipmentTable rows={data.dailyEquipment.rows.slice(from, to)} paper />
        </>
      ),
    });
    // Mão de obra no Sienge (14/12/2026): só com alguma obra com a seção (diário enviado com a foto do envio ou
    // empresa sem ligação); as duas listas inteiras, que somem vazias.
    if (t.daily.crew.works > 0) {
      const crewList = rowsWith(row => row.daily?.crew);
      items.push({
        key: 'daily-crew',
        newBand: true,
        span: 2,
        title: 'Diário de Obra · mão de obra no Sienge',
        desc: `Lista de presença no envio × Sienge, em pessoas·dia, ${CREW_SCOPE}: ligação ou nome igual, coringa e de fora; embaixo, as empresas sem ligação hoje.`,
        base: ROWX_TOTAL + LEGEND_LINE,
        rows: crewList.map(() => rowxRow(70, 2)),
        render: (from, to, last) => <DailyCrewRows rows={crewList.slice(from, to)} total={t.daily} withTotal={last} />,
      });
      items.push({
        key: 'daily-crew-out',
        span: 1,
        title: 'De fora do Sienge, somando as obras',
        desc: 'Todas as empresas da lista que não foram ao Sienge, por pessoas·dia.',
        base: LIST_HEAD,
        rows: paperRowHeights(dailyCrewColumns, data.dailyCrew.excluded, FLOW_INNER[1]),
        render: (from, to) => <DailyCrewTable rows={data.dailyCrew.excluded.slice(from, to)} kind="excluded" paper />,
      });
      items.push({
        key: 'daily-crew-wildcard',
        span: 1,
        title: 'No coringa, somando as obras',
        desc: 'Todas as empresas que foram ao Sienge no tipo coringa, por pessoas·dia.',
        base: LIST_HEAD,
        rows: paperRowHeights(dailyCrewColumns, data.dailyCrew.wildcard, FLOW_INNER[1]),
        render: (from, to) => <DailyCrewTable rows={data.dailyCrew.wildcard.slice(from, to)} kind="wildcard" paper />,
      });
    }
  }

  if (shown('checklist')) {
    const list = rowsWith(row => row.checklist);
    items.push({
      key: 'checklist',
      newBand: true,
      span: 2,
      title: 'Checklist de equipamentos · hoje e no período',
      desc: 'Em dia × vencidos hoje; inspeções e itens não conformes (NC) do período.',
      base: ROWX_TOTAL + LEGEND_LINE + note('checklist'),
      rows: list.map(row => rowxRow(60 + row.checklist!.pendingList.reduce((sum, item) => sum + item.equipment.length + 12, 0), 2)),
      render: (from, to, last) => (
        <>
          <ChecklistRows rows={list.slice(from, to)} total={t.checklist} withTotal={last} />
          {last && <NoDataNote module="checklist" data={data} />}
        </>
      ),
    });
  }
  // No papel, lista vazia não ocupa painel (a tela diz "nenhum no período"): em 01/12/2026 ocorrências e equipamentos
  // dos diários estavam zerados em todas as obras.
  return items.filter(item => !LIST_KEYS.has(item.key) || item.rows.length > 0);
}

/** Altura de uma linha do quadro "Prazo · Custo · Qualidade · SST" no papel: o número com o tom numa linha e os números
 * de apoio, que quebram em colunas de uns 215 px. */
function pillarRow(cells: readonly ({ main: string; details: string[] } | undefined)[]): number {
  const lines = Math.max(1, ...cells.map(cell => (cell?.details.length ? linesOf(cell.details.join(' · '), 50) : 0)));
  return 34 + 11 * (lines - 1) + (cells.some(cell => cell && cell.main.length > 26) ? 12 : 0);
}

/** Altura (px) de uma linha de marco no papel (`.dsh-marks` a 10,5 px, com o selo, a borda e o espaço), de cada linha
 * da legenda (o "e mais N" e os cumpridos, que quebram na coluna estreita, uns 55 caracteres por linha) e do aviso de
 * todos cumpridos. Estimativas com folga. */
const MARK_ROW = 26;
const MARK_LEGEND_LINE = 16;
const MARK_EMPTY = 24;

/** Os quadros da folha "Linha de Balanço · próximos marcos" (16/12/2026): um por obra com marco, de largura de uma
 * coluna, com os próximos marcos em aberto (até cinco), o "e mais N" e os cumpridos no período. */
export function milestoneFlowItems(data: PortfolioData): FlowItem[] {
  return data.rows.flatMap((row, index): FlowItem[] => {
    const summary = row.balance?.lob?.milestones;
    if (!summary) return [];
    const legend = milestonesLegendParts(summary, 'no período').reduce((sum, part) => sum + MARK_LEGEND_LINE * linesOf(part, 55), 0);
    return [
      {
        key: `marcos-${row.work.id}`,
        span: 1,
        title: row.work.code ? `${row.work.name} (${row.work.code})` : row.work.name,
        desc: milestoneCountsText(summary),
        base: 6 + (summary.next.length ? 0 : MARK_EMPTY) + (legend ? legend + 6 : 0),
        rows: summary.next.map(() => MARK_ROW),
        render: (from, to, last) => (
          <>
            {summary.next.length ? <MilestoneMarks lines={summary.next.slice(from, to)} /> : <NoOpenMilestones summary={summary} />}
            {last && <MilestonesLegend summary={summary} periodIn="no período" />}
          </>
        ),
        ...(index === 0 ? { newBand: true } : {}),
      },
    ];
  });
}

/** Os painéis da folha "Prazo · Custo · Qualidade · SST": o quadro dos pilares, o controle de custos (2.1, desde
 * 19/12/2026, a última foto de cada obra) e o custo por obra da visão Custos (1.1). */
export function pillarFlowItems(data: PortfolioData, shown: (module: PortfolioModule) => boolean): FlowItem[] {
  const items: FlowItem[] = [];
  const pillars = data.pillars;
  if (pillars.pillars.length) {
    const cellsOf = (cells: (typeof pillars.rows)[number]['cells']) => pillars.pillars.map(key => cells[key]);
    items.push({
      key: 'pillars',
      span: 3,
      title: 'Prazo · Custo · Qualidade · SST por obra',
      desc: 'Prazo: PPC do período, IDP, cards vencidos e atraso da entrega da legalização. Custo: VA − VP (ou físico real − planejado) e o orçamento apropriado aos pacotes. Qualidade: pendências da terminalidade. SST: apontamentos em aberto, há mais de 7 dias, risco de morte e checklists vencidos hoje. O tom segue as faixas dos quadros de origem.',
      base: 18 + (pillars.rows.length > 1 ? pillarRow(cellsOf(pillars.total)) : 0),
      rows: pillars.rows.map(row => pillarRow(cellsOf(row.cells))),
      render: (from, to, last) => <PillarsTable pillars={pillars} rows={pillars.rows.slice(from, to)} withTotal={last} />,
    });
  }
  if (shown('controle-custos')) {
    const list = data.rows.filter(row => row.costControl);
    items.push({
      key: 'cost-control',
      span: 3,
      title: 'Controle de custos (2.1) · orçado, realizado, comprometido e tendência por obra',
      desc: 'Da última foto semanal de cada obra até o sábado final. Realizado até a data de corte (a última medição fechada da Linha de Balanço); saldo do comprometido = comprometido − realizado até a leitura, "—" quando dá zero ou menos; desvio = tendência − orçado, positivo é estouro; IDC dos diretos nas faixas do IDP.',
      base: CMP_HEAD + (list.length > 1 ? CMP_ROW + 6 : 0) + LEGEND_LINE * 3 + NODATA * 2,
      rows: list.map(() => CMP_ROW + 6),
      render: (from, to, last) => (
        <>
          <CostControlRows rows={list.slice(from, to)} total={data.costControl} withTotal={last} />
          {last && <NoDataNote module="controle-custos" data={data} />}
        </>
      ),
    });
  }
  if (shown('custo')) {
    const list = data.rows.filter(row => row.cost);
    items.push({
      key: 'cost',
      span: 3,
      title: 'Custo · físico real × planejado e orçamento por obra',
      desc: 'Na última medição fechada até o sábado final, no peso vigente. Com os reais: orçamento carregado, parte apropriada aos pacotes e, com orçamento apropriado, valor agregado (VA) × valor planejado (VP).',
      base: ROWX_TOTAL + LEGEND_LINE + NODATA * 2,
      rows: list.map(() => rowxRow(150, 3)),
      render: (from, to, last) => (
        <>
          <CostRows rows={list.slice(from, to)} total={data.totals.cost} withTotal={last} />
          {last && <NoDataNote module="custo" data={data} />}
        </>
      ),
    });
  }
  return items;
}
