'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { addDays } from '@/domain/validation';
import { formatDate } from '@/shared/format';
import { DASHBOARD_STYLE } from './styles';
import { scaleLabel } from './period';
import {
  dayMonth,
  isWeekly,
  moduleInfo,
  monthLong,
  pct,
  plural,
  weekNumberOf,
  type DashboardFilters,
  type DashboardModule,
  type KpiCard,
} from './model';
import { useDashboard, type DashboardReady } from './use-dashboard-data';
import { extrasContext, KpiCards, Text } from './dashboard-overview';
import { LongTermPanel } from './panels/long-term';
import { WagonsPanel } from './panels/wagons';
import { MediumTermPanel } from './panels/medium-term';
import { ShortTermPanel } from './panels/short-term';
import { TerminalityPanel } from './panels/terminality';
import {
  BalancePanel,
  ChecklistPanel,
  controlDetailItems,
  CostPanel,
  DailyPanel,
  DetailColumn,
  detailFlowItem,
  HeadcountPanel,
  LobMilestonesPanel,
  ProductionPanel,
  RestrictionsPanel,
  SafetyPanel,
} from './extras/panels';
import { flowSheets } from './extras/extras-summary';
import { PRESENCE_DETAIL_FLOW, presenceDetailItems, PresencePanel } from './extras/presence-panels';
import { stockEntryDetailItems, StockEntryPanel } from './extras/stock-entry-panel';
import { CostControlPanel } from './extras/cost-control-panel';
import { supplyDetailItems, SupplyPanel, useSupplyPanel } from './panels/supply-panel';

/** O PDF da aba 0 (regra 11 do modelo aprovado): A4 paisagem, cabeçalho igual ao do painel do fechamento
 * (logos, nome da obra, semana analisada e atual; fora da escala semanal, a escala e o período — escalas de
 * tempo, 04/11/2026, regra 14). Folha 1: resumo e curto prazo; depois uma folha por
 * módulo presente: longo prazo e vagões juntos, médio prazo, terminalidade. Abre numa aba própria, fora do
 * layout do sistema, com os filtros na URL, e chama a impressão do navegador ("Salvar como PDF") quando os
 * quadros terminam de chegar, ou passado o limite de espera, saindo com o que houver.
 *
 * 12/11/2026 (modelo "Dashboards completos e resumo semanal", regra 10): duas folhas a mais, só quando há o que
 * mostrar. "Linha de Balanço e Quadro de Restrições" vem logo depois da folha do longo prazo e dos vagões (os
 * dois quadros não cabem naquela folha, de altura fixa, sem cortar nada); "Controles de obra e SST" (histograma,
 * produtividade, segurança e checklist) vem depois da terminalidade. A folha 1 leva até nove cartões numa linha só.
 *
 * 01/12/2026 (premissa do usuário: todo dado que existe aparece): depois de "Controles de obra e SST", a folha
 * "Diário de Obra" (quadro 3.4) e as folhas "Listas completas", com as listas inteiras do histograma, da
 * produtividade e, quando longas, do diário, em duas colunas por folha e quantas folhas forem precisas
 * (`controlDetailItems` + `flowSheets`). Os quadros da folha "Controles de obra e SST" ficam do tamanho de antes.
 * No mesmo dia (pedido "prazo, custo, qualidade e SST"), o quadro Custo entra na folha da Linha de Balanço e do
 * Quadro de Restrições.
 *
 * 03/12/2026: depois das listas completas dos controles, a folha "Lista de presença" (quadro 3.2 da lista, para quem
 * tem o histograma) e as folhas "Lista de presença · listas completas", com TODAS as tabelas dela em uma coluna larga
 * por folha (`presenceDetailItems` + `PRESENCE_DETAIL_FLOW`); o texto longo quebra em linhas, sem corte.
 *
 * 07/12/2026 (regra 15 da entrada de nota): por último, a folha "Entradas de nota" (quadro 3.5, para quem tem o
 * Estoque e só com entrada no período) e, quando as listas passam do que a folha mostra, as folhas "Entradas de nota ·
 * listas completas", com TODOS os fornecedores com divergência e TODAS as entradas do período, em duas colunas
 * (`stockEntryDetailItems` + `flowSheets`). A impressão espera também por esse quadro.
 *
 * 15/12/2026 (cronograma de suprimentos, regra 15): logo depois da folha da Linha de Balanço e do Quadro de
 * Restrições, a folha "Suprimentos da obra" (o retrato de hoje do cronograma de suprimentos da obra, para quem tem o
 * módulo Suprimentos ou o Longo prazo e só na obra que está no cronograma) e, quando as listas passam do que a folha
 * mostra, as folhas "Suprimentos da obra · listas completas" (`supplyDetailItems` + `flowSheets`). A impressão espera
 * também por esse quadro.
 *
 * 16/12/2026 (marcos da Linha de Balanço, regra 20 do modelo da Giovanna): logo depois da folha da Linha de Balanço, a
 * folha "Linha de Balanço · próximos marcos", só na obra com marco (`LobMilestonesPanel`).
 *
 * 19/12/2026 (módulo 2.1 · Controle de custos): logo depois da folha da Linha de Balanço, do Custo e do Quadro de
 * Restrições, a folha "Controle de custos" (`CostControlPanel`), só para quem tem o módulo `custos` e só na obra com
 * leitura do Sienge. O quadro traz os totais e os 5 pacotes de maior estouro, então cabe numa folha sempre; a lista
 * inteira dos pacotes é o PDF da própria tela 2.1. */

/** Espera máxima pelos quadros (plano de longo prazo, terminalidade, ranking) antes de imprimir assim mesmo. */
const PANELS_TIMEOUT_MS = 10000;

function Head({ dash, title, filters }: { dash: DashboardReady; title: string; filters: string }) {
  const { ref, work } = dash;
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
      <div className="title">DASHBOARD DA OBRA {work.name.toUpperCase()}</div>
      <div className="week">
        {isWeekly(ref) ? (
          <span>
            Semana analisada: <span className="pill">{ref.weekNumber}</span>
            <br />
            Semana atual: {weekNumberOf(ref, ref.currentWeek)}
          </span>
        ) : (
          <span>
            {scaleLabel(ref.period.scale)}: <span className="pill">{ref.period.short}</span>
            <br />
            Semanas {weekNumberOf(ref, ref.period.weeks[0])} a {ref.weekNumber}
            {ref.period.partial ? ' · parcial' : ''}
          </span>
        )}
      </div>
      <div className="sub">
        <span>
          <b>{title}</b> · {dayMonth(ref.period.start)} a {formatDate(ref.weekEnd)}
        </span>
        <span>{filters}</span>
      </div>
    </div>
  );
}

function Foot({ dash, page, total, generated }: { dash: DashboardReady; page: number; total: number; generated: string }) {
  return (
    <div className="dsh-foot">
      <span>
        Todos os quadros contam até sáb {formatDate(dash.ref.weekEnd)}; nada depois{' '}
        {isWeekly(dash.ref) ? 'da semana analisada' : `do período (${dash.ref.period.label})`}. Ranking das obras e avanço físico consideram
        a obra inteira, assim como os quadros 1.1 (Linha de Balanço e Custo), 1.4, 3.2, 3.3, 3.4, 3.5, 4.1 e 4.2. Gerado em {generated}
        {dash.actorName ? ` por ${dash.actorName}` : ''}.
      </span>
      <span>
        Folha {page} de {total} · Obra 360
      </span>
    </div>
  );
}

function Sheet({ children }: { children: ReactNode }) {
  return <section className="dsh-sheet">{children}</section>;
}

function kpi(module: DashboardModule, label: string, value: string, hint: string, main = false): KpiCard {
  return { module, label, value, hint, main };
}

/** Os filtros ativos, como o rodapé e o cabeçalho os descrevem. */
function filtersText(filters: DashboardFilters): string {
  const parts: string[] = [];
  parts.push(filters.companies ? `empreiteiros: ${[...filters.companies].join(', ')}` : 'todos os empreiteiros');
  parts.push(filters.floors ? `${plural(filters.floors.size, 'pavimento', 'pavimentos')}` : 'todos os pavimentos');
  if (filters.modules) parts.push(`quadros: ${[...filters.modules].map(m => moduleInfo(m).label.toLowerCase()).join(', ')}`);
  return `Filtros: ${parts.join(' · ')}`;
}

export function DashboardPrint({ workId, filters }: { workId: string; filters: Partial<DashboardFilters> }) {
  const dash = useDashboard({
    workId,
    week: filters.week,
    selection: filters.selection,
    companies: filters.companies,
    floors: filters.floors,
    modules: filters.modules,
  });
  const supply = useSupplyPanel(workId);
  const printed = useRef(false);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), PANELS_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);
  // As entradas de nota (07/12/2026) e os suprimentos da obra (15/12/2026) ficam fora de `loading` (não são um
  // `DashboardModule`): a espera conta com eles.
  const ready =
    dash.status === 'ready' &&
    dash.settingsReady &&
    (expired || (dash.loading.length === 0 && dash.stockEntries.status !== 'loading' && supply.status !== 'loading'));
  const title =
    dash.status === 'ready'
      ? `Dashboard ${dash.work.code || dash.work.name} - ${isWeekly(dash.ref) ? `Semana ${dash.ref.weekNumber}` : dash.ref.period.label}`
      : 'Dashboard da obra';
  useEffect(() => {
    if (!ready || printed.current) return;
    printed.current = true;
    document.title = title;
    // Um respiro para as fontes e o layout assentarem antes do diálogo de impressão.
    const timer = setTimeout(() => window.print(), 400);
    return () => clearTimeout(timer);
  }, [ready, title]);

  if (dash.status === 'error') return <p className="p-6 text-sm text-danger">{dash.message}</p>;
  if (dash.status === 'missing') return <p className="p-6 text-sm text-slate-500">Obra não encontrada ou sem acesso.</p>;
  if (!ready) return <p className="p-6 text-sm text-slate-500">Preparando o PDF…</p>;

  const { panels, summary, ref } = dash;
  const longTerm = panels.longTerm.status === 'ready' ? panels.longTerm.data : undefined;
  const wagons = panels.wagons.status === 'ready' ? panels.wagons.data : undefined;
  const medium = panels.medium.status === 'ready' ? panels.medium.data : undefined;
  const short = panels.short.status === 'ready' ? panels.short.data : undefined;
  const terminality = panels.terminality.status === 'ready' ? panels.terminality.data : undefined;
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
  const balance = panels.balance.status === 'ready' ? panels.balance.data : undefined;
  const restrictions = panels.restrictions.status === 'ready' ? panels.restrictions.data : undefined;
  const cost = panels.cost.status === 'ready' ? panels.cost.data : undefined;
  const costControl = panels.costControl.status === 'ready' ? panels.costControl.data : undefined;
  const headcount = panels.headcount.status === 'ready' ? panels.headcount.data : undefined;
  const production = panels.production.status === 'ready' ? panels.production.data : undefined;
  const daily = panels.daily.status === 'ready' ? panels.daily.data : undefined;
  const presence = panels.presence.status === 'ready' ? panels.presence.data : undefined;
  const safety = panels.safety.status === 'ready' ? panels.safety.data : undefined;
  const checklist = panels.checklist.status === 'ready' ? panels.checklist.data : undefined;
  const stockEntries = dash.stockEntries.status === 'ready' ? dash.stockEntries.data : undefined;
  const ctx = extrasContext(dash);
  const unavailableEntries = [
    ...(dash.stockEntries.status === 'error' ? ['entradas de nota'] : []),
    ...(supply.status === 'error' ? ['suprimentos da obra'] : []),
  ];
  const supplyData = supply.status === 'ready' ? supply.data : undefined;
  const filtersLine = filtersText(dash.filters);
  const unavailable = [...dash.unavailable.map(m => moduleInfo(m).label.toLowerCase()), ...unavailableEntries];

  // As folhas presentes, na ordem: resumo (+ curto prazo), longo prazo e vagões, Linha de Balanço e Quadro de
  // Restrições, médio prazo, terminalidade, controles de obra e SST, Diário de Obra e listas completas.
  const sheets: ((page: number, total: number) => ReactNode)[] = [];
  sheets.push((page, total) => (
    <Sheet key="resumo">
      <Head dash={dash} title={short ? 'RESUMO DA OBRA E CURTO PRAZO' : 'RESUMO DA OBRA'} filters={filtersLine} />
      <p className="dsh-summary">
        <Text segments={summary.sentence} />
        {unavailable.length > 0 && ` Quadros indisponíveis no momento: ${unavailable.join(', ')}.`}
      </p>
      {summary.kpis.length > 0 && (
        <div
          className={`dsh-kpis${summary.kpis.length <= 4 ? ' k4' : summary.kpis.length === 5 ? ' k5' : summary.kpis.length > 6 ? ' kw' : ''}`}
          // Sete a nove cartões (12/11/2026) cabem numa linha só, mais estreitos, para o curto prazo manter a altura.
          style={summary.kpis.length > 6 ? { gridTemplateColumns: `repeat(${summary.kpis.length}, minmax(0, 1fr))` } : undefined}
        >
          <KpiCards kpis={summary.kpis} paper />
        </div>
      )}
      {short ? (
        <div className="dsh-row" style={{ gridTemplateColumns: '1.35fr 1fr', gridTemplateRows: 'minmax(0, 1fr) 182px' }}>
          <ShortTermPanel data={short} variant="paper" workId={workId} />
        </div>
      ) : (
        <div className="dsh-row" style={{ gridTemplateColumns: '1fr' }}>
          <div className="dsh-panel">
            <h3>Curto prazo</h3>
            <p className="dsh-desc">Sem compromissos registrados nesta obra até o fim do período, ou módulo fora do PDF.</p>
          </div>
        </div>
      )}
      <Foot dash={dash} page={page} total={total} generated={generated} />
    </Sheet>
  ));
  if (longTerm || wagons) {
    const kpis: KpiCard[] = [];
    if (longTerm) {
      kpis.push(
        kpi(
          'longo-prazo',
          'Avanço físico medido',
          longTerm.measured === undefined ? '—' : pct(longTerm.measured),
          longTerm.measurementCount
            ? `medição nº ${longTerm.measurementCount}${longTerm.lastMeasurement ? ` · ${formatDate(longTerm.lastMeasurement)}` : ''}`
            : 'sem medição até a data',
          true,
        ),
        kpi(
          'longo-prazo',
          'Planejado na data',
          pct(longTerm.planned),
          `${longTerm.plannedSource === 'baseline' ? `linha de base ${longTerm.baselineName ?? ''}` : 'plano vivo, sem linha de base'}${
            longTerm.delta === undefined ? '' : ` · desvio ${longTerm.delta > 0 ? '+' : ''}${Math.round(longTerm.delta)} p.p.`
          }`,
        ),
      );
      if (longTerm.span)
        kpis.push(
          kpi(
            'longo-prazo',
            'Prazo planejado',
            plural(longTerm.span.months, 'mês', 'meses'),
            `${dayMonth(longTerm.span.start)}/${longTerm.span.start.slice(2, 4)} → ${dayMonth(longTerm.span.finish)}/${longTerm.span.finish.slice(2, 4)}${
              longTerm.span.slip === undefined ? '' : ` · ${longTerm.span.slip > 0 ? '+' : ''}${longTerm.span.slip} dias vs linha de base`
            }`,
          ),
        );
    }
    if (wagons)
      kpis.push(kpi('vagoes', 'Vagões', String(wagons.total), wagons.byStatus.map(s => `${s.value} ${s.label.toLowerCase()}`).join(' · ')));
    sheets.push((page, total) => (
      <Sheet key="longo-vagoes">
        <Head dash={dash} title={longTerm && wagons ? 'LONGO PRAZO E VAGÕES' : longTerm ? 'LONGO PRAZO' : 'VAGÕES'} filters={filtersLine} />
        <div className={`dsh-kpis${kpis.length <= 4 ? ' k4' : ' k5'}`}>
          <KpiCards kpis={kpis} paper />
        </div>
        <div className="dsh-row" style={{ gridTemplateColumns: longTerm && wagons ? '1.25fr 1fr 1fr' : wagons ? '1fr 1fr' : '1fr' }}>
          {longTerm && <LongTermPanel data={longTerm} variant="paper" workId={workId} />}
          {wagons && <WagonsPanel data={wagons} variant="paper" workId={workId} />}
        </div>
        <Foot dash={dash} page={page} total={total} generated={generated} />
      </Sheet>
    ));
  }
  if (balance || restrictions || cost) {
    // 01/12/2026: o Custo entra nesta folha (mesma origem do IDP, a Linha de Balanço). Com os três, Custo ocupa a
    // linha de baixo inteira; com dois ou um, ficam lado a lado.
    const count = [balance, restrictions, cost].filter(Boolean).length;
    const names = [balance ? 'LINHA DE BALANÇO E LEGALIZAÇÃO' : '', cost ? 'CUSTO' : '', restrictions ? 'QUADRO DE RESTRIÇÕES' : ''].filter(
      Boolean,
    );
    sheets.push((page, total) => (
      <Sheet key="balanco-restricoes">
        <Head
          dash={dash}
          title={names.length > 1 ? `${names.slice(0, -1).join(', ')} E ${names.at(-1)}` : names[0]}
          filters={filtersLine}
        />
        <div
          className="dsh-row"
          style={
            count === 3
              ? { gridTemplateColumns: '1fr 1fr', gridTemplateRows: 'minmax(0, 1fr) minmax(0, 1fr)' }
              : { gridTemplateColumns: count === 2 ? '1fr 1fr' : '1fr' }
          }
        >
          {balance && <BalancePanel data={balance} variant="paper" ctx={ctx} />}
          {restrictions && <RestrictionsPanel data={restrictions} variant="paper" ctx={ctx} />}
          {cost && (
            <div style={{ display: 'grid', minHeight: 0, minWidth: 0, ...(count === 3 ? { gridColumn: '1 / -1' } : {}) }}>
              <CostPanel data={cost} variant="paper" ctx={ctx} />
            </div>
          )}
        </div>
        <Foot dash={dash} page={page} total={total} generated={generated} />
      </Sheet>
    ));
  }
  if (costControl)
    sheets.push((page, total) => (
      <Sheet key="controle-custos">
        <Head dash={dash} title="CONTROLE DE CUSTOS" filters={filtersLine} />
        <div className="dsh-row" style={{ gridTemplateColumns: '1fr' }}>
          <CostControlPanel data={costControl} variant="paper" ctx={ctx} workId={workId} />
        </div>
        <Foot dash={dash} page={page} total={total} generated={generated} />
      </Sheet>
    ));
  // Próximos marcos da Linha de Balanço (16/12/2026, pedido da Giovanna, regra 20 do modelo): folha própria, só na obra
  // com marco, porque a folha de cima tem altura fixa e o quadro da Linha de Balanço já a enche. A lista é curta (até
  // cinco marcos, "e mais N" e os cumpridos no período), então cabe numa folha sempre.
  const lobWithMilestones = balance?.lob?.milestones ? balance.lob : undefined;
  if (lobWithMilestones)
    sheets.push((page, total) => (
      <Sheet key="marcos">
        <Head dash={dash} title="LINHA DE BALANÇO · PRÓXIMOS MARCOS" filters={filtersLine} />
        <div className="dsh-row" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
          <LobMilestonesPanel lob={lobWithMilestones} ctx={ctx} />
        </div>
        <Foot dash={dash} page={page} total={total} generated={generated} />
      </Sheet>
    ));
  if (supplyData) {
    sheets.push((page, total) => (
      <Sheet key="suprimentos">
        <Head dash={dash} title="SUPRIMENTOS DA OBRA" filters={filtersLine} />
        <div className="dsh-row" style={{ gridTemplateColumns: '1fr' }}>
          <SupplyPanel data={supplyData} variant="paper" ctx={ctx} />
        </div>
        <Foot dash={dash} page={page} total={total} generated={generated} />
      </Sheet>
    ));
    const supplyDetails = supplyDetailItems(supplyData);
    const supplySheets = flowSheets(supplyDetails.map(detailFlowItem));
    supplySheets.forEach((columns, index) => {
      sheets.push((page, total) => (
        <Sheet key={`suprimentos-listas-${index}`}>
          <Head
            dash={dash}
            title={`SUPRIMENTOS DA OBRA · LISTAS COMPLETAS${supplySheets.length > 1 ? ` (${index + 1} DE ${supplySheets.length})` : ''}`}
            filters={filtersLine}
          />
          <div className="dsh-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
            {columns.map((pieces, column) => (
              <DetailColumn key={column} items={supplyDetails} pieces={pieces} />
            ))}
          </div>
          <Foot dash={dash} page={page} total={total} generated={generated} />
        </Sheet>
      ));
    });
  }
  if (medium) {
    const kpis: KpiCard[] = [
      kpi(
        'medio-prazo',
        'Tarefas atrasadas na data',
        String(medium.late.count),
        `de ${medium.plan.taskCount} · término previsto antes de ${dayMonth(ref.weekEnd)} e < 100%`,
        true,
      ),
      kpi(
        'medio-prazo',
        'Contra a linha de base',
        medium.baseline ? `${medium.baseline.late} atrasadas` : '—',
        medium.baseline
          ? `${medium.baseline.early} adiantadas · ${medium.baseline.onTime} no prazo · linha de base de ${dayMonth(medium.baseline.frozenAt.slice(0, 10))}`
          : 'sem linha de base congelada',
      ),
      kpi(
        'medio-prazo',
        'Caminho crítico',
        medium.critical ? plural(medium.critical.count, 'tarefa', 'tarefas') : '—',
        medium.critical
          ? `folga zero${medium.critical.planFinish ? ` · término do plano em ${formatDate(medium.critical.planFinish)}` : ''}`
          : 'não calculado',
      ),
      kpi(
        'medio-prazo',
        'Equipes superalocadas',
        String(medium.overloaded.count),
        medium.overloaded.names.length
          ? `${medium.overloaded.names.join(', ')} na semana ${ref.weekNumber}`
          : `nenhuma na semana ${ref.weekNumber}`,
      ),
    ];
    sheets.push((page, total) => (
      <Sheet key="medio">
        <Head dash={dash} title={`MÉDIO PRAZO · PLANO DE ${monthLong(medium.plan.month).toUpperCase()}`} filters={filtersLine} />
        <div className="dsh-kpis k4">
          <KpiCards kpis={kpis} paper />
        </div>
        <div className="dsh-row" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
          <MediumTermPanel data={medium} variant="paper" workId={workId} />
        </div>
        <Foot dash={dash} page={page} total={total} generated={generated} />
      </Sheet>
    ));
  }
  if (terminality) {
    const flow = terminality.period;
    const kpis: KpiCard[] = !isWeekly(ref)
      ? [
          kpi(
            'terminalidade',
            `Em aberto em ${dayMonth(ref.weekEnd)}`,
            String(terminality.open),
            `${flow.openAtStart} no início do período · ${terminality.olderThan30} há mais de 30 dias`,
            true,
          ),
          kpi(
            'terminalidade',
            `Abertas ${ref.period.of}`,
            String(flow.opened),
            `observadas de ${dayMonth(ref.period.start)} a ${dayMonth(ref.weekEnd)}`,
          ),
          kpi(
            'terminalidade',
            `Resolvidas ${ref.period.of}`,
            String(flow.resolved),
            `${terminality.percentLabel} resolvido desde a primeira pendência`,
          ),
          kpi(
            'terminalidade',
            'Tempo médio até a correção',
            flow.averageDaysToResolve === undefined ? '—' : plural(Math.round(flow.averageDaysToResolve), 'dia', 'dias'),
            `das ${flow.resolved} resolvidas no período`,
          ),
        ]
      : [
          kpi('terminalidade', 'Pendências abertas', String(terminality.open), `${terminality.olderThan30} há mais de 30 dias`, true),
          kpi('terminalidade', 'Resolvidas', String(terminality.resolved), `de ${terminality.total} registradas até a data`),
          kpi(
            'terminalidade',
            'Resolvido',
            terminality.percentLabel,
            `pendência resolvida depois de ${dayMonth(ref.weekEnd)} conta como aberta`,
          ),
          kpi(
            'terminalidade',
            'Tempo médio em aberto',
            terminality.averageOpenDays === undefined ? '—' : plural(terminality.averageOpenDays, 'dia', 'dias'),
            `das ${terminality.open} abertas, desde a data de observação`,
          ),
        ];
    sheets.push((page, total) => (
      <Sheet key="terminalidade">
        <Head dash={dash} title="TERMINALIDADE" filters={filtersLine} />
        <div className="dsh-kpis k4">
          <KpiCards kpis={kpis} paper />
        </div>
        <div className="dsh-row" style={{ gridTemplateColumns: '1.3fr 1fr 1fr' }}>
          <TerminalityPanel data={terminality} variant="paper" workId={workId} />
        </div>
        <Foot dash={dash} page={page} total={total} generated={generated} />
      </Sheet>
    ));
  }
  const controls = [headcount, production, safety, checklist].filter(Boolean).length;
  if (controls) {
    sheets.push((page, total) => (
      <Sheet key="controles-sst">
        <Head dash={dash} title="CONTROLES DE OBRA E SST" filters={filtersLine} />
        <div
          className="dsh-row"
          // Um ou dois quadros dividem a folha em colunas; três ou quatro, em duas linhas de duas colunas.
          style={
            controls <= 2
              ? { gridTemplateColumns: controls === 2 ? '1fr 1fr' : '1fr' }
              : { gridTemplateColumns: '1fr 1fr', gridTemplateRows: 'minmax(0, 1fr) minmax(0, 1fr)' }
          }
        >
          {headcount && <HeadcountPanel data={headcount} variant="paper" ctx={ctx} />}
          {production && <ProductionPanel data={production} variant="paper" ctx={ctx} />}
          {safety && <SafetyPanel data={safety} variant="paper" ctx={ctx} />}
          {checklist && <ChecklistPanel data={checklist} variant="paper" ctx={ctx} />}
        </div>
        <Foot dash={dash} page={page} total={total} generated={generated} />
      </Sheet>
    ));
  }
  if (daily) {
    sheets.push((page, total) => (
      <Sheet key="diario">
        <Head dash={dash} title="DIÁRIO DE OBRA" filters={filtersLine} />
        <div className="dsh-row" style={{ gridTemplateColumns: '1fr' }}>
          <DailyPanel data={daily} variant="paper" ctx={ctx} />
        </div>
        <Foot dash={dash} page={page} total={total} generated={generated} />
      </Sheet>
    ));
  }
  // As listas inteiras quebram entre colunas e folhas por altura fixa de linha; a coluna da última folha pode ficar
  // sozinha, na mesma largura, para as tabelas não mudarem de forma.
  const details = controlDetailItems({ headcount, production, daily }, ctx);
  const detailSheets = flowSheets(details.map(detailFlowItem));
  detailSheets.forEach((columns, index) => {
    sheets.push((page, total) => (
      <Sheet key={`listas-${index}`}>
        <Head
          dash={dash}
          title={`CONTROLES DE OBRA · LISTAS COMPLETAS${detailSheets.length > 1 ? ` (${index + 1} DE ${detailSheets.length})` : ''}`}
          filters={filtersLine}
        />
        <div className="dsh-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
          {columns.map((pieces, column) => (
            <DetailColumn key={column} items={details} pieces={pieces} />
          ))}
        </div>
        <Foot dash={dash} page={page} total={total} generated={generated} />
      </Sheet>
    ));
  });
  if (presence) {
    sheets.push((page, total) => (
      <Sheet key="presenca">
        <Head dash={dash} title="LISTA DE PRESENÇA" filters={filtersLine} />
        <div className="dsh-row" style={{ gridTemplateColumns: '1fr' }}>
          <PresencePanel data={presence} variant="paper" ctx={ctx} />
        </div>
        <Foot dash={dash} page={page} total={total} generated={generated} />
      </Sheet>
    ));
    const presenceDetails = presenceDetailItems(presence, ctx);
    const presenceSheets = flowSheets(presenceDetails.map(detailFlowItem), PRESENCE_DETAIL_FLOW);
    presenceSheets.forEach((columns, index) => {
      sheets.push((page, total) => (
        <Sheet key={`presenca-listas-${index}`}>
          <Head
            dash={dash}
            title={`LISTA DE PRESENÇA · LISTAS COMPLETAS${presenceSheets.length > 1 ? ` (${index + 1} DE ${presenceSheets.length})` : ''}`}
            filters={filtersLine}
          />
          <div className="dsh-row" style={{ gridTemplateColumns: '1fr' }}>
            {columns.map((pieces, column) => (
              <DetailColumn key={column} items={presenceDetails} pieces={pieces} />
            ))}
          </div>
          <Foot dash={dash} page={page} total={total} generated={generated} />
        </Sheet>
      ));
    });
  }

  if (stockEntries) {
    sheets.push((page, total) => (
      <Sheet key="entradas">
        <Head dash={dash} title="ENTRADAS DE NOTA" filters={filtersLine} />
        <div className="dsh-row" style={{ gridTemplateColumns: '1fr' }}>
          <StockEntryPanel data={stockEntries} variant="paper" ctx={ctx} />
        </div>
        <Foot dash={dash} page={page} total={total} generated={generated} />
      </Sheet>
    ));
    const entryDetails = stockEntryDetailItems(stockEntries, ctx);
    const entrySheets = flowSheets(entryDetails.map(detailFlowItem));
    entrySheets.forEach((columns, index) => {
      sheets.push((page, total) => (
        <Sheet key={`entradas-listas-${index}`}>
          <Head
            dash={dash}
            title={`ENTRADAS DE NOTA · LISTAS COMPLETAS${entrySheets.length > 1 ? ` (${index + 1} DE ${entrySheets.length})` : ''}`}
            filters={filtersLine}
          />
          <div className="dsh-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
            {columns.map((pieces, column) => (
              <DetailColumn key={column} items={entryDetails} pieces={pieces} />
            ))}
          </div>
          <Foot dash={dash} page={page} total={total} generated={generated} />
        </Sheet>
      ));
    });
  }

  return (
    <div className="dsh-paper">
      <style>{DASHBOARD_STYLE}</style>
      <style>{`@page { size: A4 landscape; margin: 7mm; }`}</style>
      <div className="dsh-toolbar">
        <button type="button" className="button" onClick={() => window.print()}>
          Imprimir / Salvar PDF
        </button>
        <span style={{ color: '#59738a' }}>
          No diálogo, escolha &quot;Salvar como PDF&quot; e o modo paisagem. {plural(sheets.length, 'folha', 'folhas')},{' '}
          {isWeekly(ref) ? `semana ${ref.weekNumber} (${dayMonth(ref.week)} a ${dayMonth(addDays(ref.week, 5))})` : ref.period.label}.{' '}
          {filtersLine}.
        </span>
      </div>
      {sheets.map((sheet, index) => sheet(index + 1, sheets.length))}
    </div>
  );
}
