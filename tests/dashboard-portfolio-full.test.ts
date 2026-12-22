import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PortfolioModule } from '../src/modules/dashboard/model';
import { PORTFOLIO_MODULES } from '../src/modules/dashboard/model';
import { resolvePeriod, type PeriodContext } from '../src/modules/dashboard/period';
import type {
  ChecklistBlock,
  CostBlock,
  DailyBlock,
  DashboardExtrasResponse,
  HeadcountBlock,
  ProductionBlock,
  WorkdayCoverage,
} from '../src/modules/dashboard/extras/types';
import { aggregatePortfolio } from '../src/modules/dashboard/portfolio/aggregate';
import { extractRow, workState, type PortfolioWorkInput } from '../src/modules/dashboard/portfolio/extract';
import { extraSources, LONG_LIST_SHOWN, type ExtrasState } from '../src/modules/dashboard/portfolio/extras';
import {
  CostRows,
  CrewRankTable,
  CrewSeriesChart,
  DailyCrewRows,
  DailyCrewTable,
  DailyRows,
  DailyWorksTable,
  PillarsTable,
  WeatherRows,
  crewRankColumns,
  paperRowHeights,
} from '../src/modules/dashboard/portfolio/extras-charts';
import { ComparisonTable } from '../src/modules/dashboard/portfolio/portfolio-charts';
import { controlFlowItems, flowSheets, pillarFlowItems } from '../src/modules/dashboard/portfolio/portfolio-print';
import { portfolioText } from '../src/modules/dashboard/portfolio/portfolio-text';
import type { PortfolioBalance, PortfolioRow, PortfolioWork } from '../src/modules/dashboard/portfolio/types';

/** Dashboard geral com todos os campos (01/12/2026, premissa do usuário "adicione ao dashboard geral TODOS os campos
 * que existam") e o pedido "prazo, custo, qualidade e SST": Diário de Obra (3.4), listas completas do histograma e
 * da produtividade, custo (1.1) e o quadro dos pilares. Obras fictícias Horizonte e Mirante, outubro de 2026. */

const ctx: PeriodContext = { currentWeek: '2026-11-02', since: '2026-08-03', anchorWeek: '2026-10-26' };
const october = resolvePeriod({ scale: 'mes', key: '2026-10' }, ctx);
const ALL = new Set<PortfolioModule>(PORTFOLIO_MODULES.map(m => m.id));
const horizonte: PortfolioWork = { id: 'h', name: 'Horizonte', code: 'HRZ' };
const mirante: PortfolioWork = { id: 'm', name: 'Mirante', code: 'MRT' };
const render = (element: ReturnType<typeof createElement>) => renderToStaticMarkup(element);

const coverage = (launched: number, expected = 22): WorkdayCoverage => ({
  expected,
  launched,
  missing: launched < expected ? ['2026-10-29'] : [],
  missingCount: expected - launched,
});
const rank = (name: string, manDays: number, peak: number, own = false) => ({
  name,
  manDays,
  daysPresent: 20,
  averagePresent: manDays / 20,
  peak,
  own,
});
const headcount = (over: Partial<HeadcountBlock> = {}): HeadcountBlock => ({
  manDays: 1000,
  dailyAverage: 50,
  peak: 70,
  contractorShare: 0.6,
  coverage: coverage(22),
  lastDay: '2026-10-30',
  series: [
    { key: '2026-10-05', label: '05/10', value: 40 },
    { key: '2026-10-12', label: '12/10', value: 50 },
  ],
  seriesGrain: 'semana',
  companies: [rank('ATR', 400, 25, true), rank('Alfa Estruturas', 600, 35)],
  roles: [rank('Pedreiro', 700, 40)],
  notes: 3,
  ...over,
});
const production = (over: Partial<ProductionBlock> = {}): ProductionBlock => ({
  entries: 40,
  measured: 30,
  pending: 10,
  manDays: 200,
  measuredShare: 0.75,
  coverage: coverage(20),
  lastDay: '2026-10-30',
  services: [
    { key: 'reboco', name: 'Reboco', unit: 'm²', quantity: 500, manDays: 50, perManDay: 10, measured: 10, best: 14, worst: 6 },
    { key: 'alvenaria', name: 'Alvenaria', unit: 'm²', quantity: 300, manDays: 60, perManDay: 5, measured: 12, best: 7, worst: 3 },
  ],
  professionals: 140,
  helpers: 60,
  contractors: [{ key: 'alfa estruturas', name: 'Alfa Estruturas', entries: 20, measured: 15, manDays: 100, services: 2 }],
  unmeasured: [{ key: 'contrapiso', name: 'Contrapiso', entries: 4, manDays: 16 }],
  notes: 2,
  ...over,
});
const daily = (over: Partial<DailyBlock> = {}): DailyBlock => ({
  reports: 20,
  sent: 17,
  drafts: 3,
  failed: 1,
  coverage: coverage(20),
  lastDay: '2026-10-30',
  lastSentDay: '2026-10-29',
  weather: { fine: 14, light_rain: 3, heavy_rain: 2, unworkable: 1 },
  shifts: { morning: 20, afternoon: 19, night: 0 },
  rainfall: 32.5,
  rainfallDays: 5,
  tasks: 50,
  tasksFromPlan: 35,
  events: 3,
  eventTypes: [
    { label: 'Acidente', count: 1 },
    { label: 'Visita técnica', count: 2 },
  ],
  equipment: { in_use: 100, idle: 20, out_of_order: 3 },
  equipmentTypes: [{ label: 'Betoneira', quantity: 40, outOfOrder: 2 }],
  photos: 80,
  photosPending: 4,
  ...over,
});
const checklist: ChecklistBlock = {
  equipment: 10,
  due: 12,
  pending: 2,
  pendingList: [],
  runsInPeriod: 40,
  runsWithNonConformity: 1,
  nonConformities: 2,
};
const cost = (over: Partial<CostBlock> = {}): CostBlock => ({
  services: 10,
  servicesWithCost: 0,
  unassignedItems: 241,
  weighting: 'duration',
  real: 41,
  planned: 44,
  measurementDate: '2026-10-28',
  measurementNumber: 7,
  siengeLinked: true,
  money: { budget: 0, unassigned: 48_400_000 },
  ...over,
});

const hidden = { status: 'hidden' } as const;
const ready = <T>(data: T | undefined) => (data === undefined ? ({ status: 'absent' } as const) : ({ status: 'ready', data } as const));
function row(
  work: PortfolioWork,
  blocks: {
    headcount?: HeadcountBlock;
    production?: ProductionBlock;
    daily?: DailyBlock;
    cost?: CostBlock;
    checklist?: ChecklistBlock;
    balance?: PortfolioBalance;
  },
): PortfolioRow {
  const input: PortfolioWorkInput = {
    work,
    commitments: [],
    teams: [],
    short: hidden,
    longTerm: hidden,
    wagons: hidden,
    medium: hidden,
    terminality: hidden,
    headcount: ready(blocks.headcount),
    production: ready(blocks.production),
    daily: ready(blocks.daily),
    cost: ready(blocks.cost),
    checklist: ready(blocks.checklist),
    ...(blocks.balance ? { balance: ready(blocks.balance) } : {}),
  };
  return extractRow(input, october);
}
const rows = () => [
  row(horizonte, { headcount: headcount(), production: production(), daily: daily(), cost: cost(), checklist }),
  row(mirante, {
    headcount: headcount({
      dailyAverage: 30,
      manDays: 600,
      companies: [rank('ALFA ESTRUTURAS', 300, 50), rank('Beta Pinturas', 300, 12)],
      roles: [rank('pedreiro', 200, 15), rank('Servente', 400, 22)],
      series: [
        { key: '2026-10-05', label: '05/10', value: 20 },
        { key: '2026-10-12', label: '12/10', value: 35 },
      ],
    }),
    production: production({
      services: [{ key: 'reboco', name: 'Reboco', unit: 'm²', quantity: 100, manDays: 20, perManDay: 5, measured: 4, best: 6, worst: 4 }],
      contractors: [{ key: 'alfa estruturas', name: 'ALFA ESTRUTURAS', entries: 5, measured: 2, manDays: 30, services: 1 }],
      unmeasured: [],
    }),
    daily: daily({
      coverage: coverage(10),
      eventTypes: [{ label: 'VISITA TÉCNICA', count: 4 }],
      equipmentTypes: [],
      equipment: { in_use: 0, idle: 0, out_of_order: 0 },
    }),
    cost: cost({ real: 30, planned: 45, money: { budget: 0, unassigned: 18_200_000 } }),
  }),
];

test('Diário de Obra: vem da rota dos quadros novos, soma entre as obras e puxa o estado para "Atenção" abaixo de 70%', () => {
  const response: DashboardExtrasResponse = {
    range: { start: october.start, end: october.end, today: '2026-11-04' },
    works: [{ workId: 'h', daily: { kind: 'ready', data: daily() }, cost: { kind: 'unavailable' } }],
  };
  const state: ExtrasState = { status: 'ready', data: response };
  const sources = extraSources({ state, entry: response.works[0], inPeriod: true, shown: ALL });
  assert.equal(sources.daily.status, 'ready');
  assert.deepEqual(sources.cost, { status: 'absent' });
  assert.match(sources.reasons.custo ?? '', /não está disponível/);

  const data = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  const t = data.totals.daily;
  assert.deepEqual([t.works, t.reports, t.sent, t.failed, t.launched, t.expected], [2, 40, 34, 2, 30, 44]);
  assert.deepEqual(t.weather, { fine: 28, light_rain: 6, heavy_rain: 4, unworkable: 2 });
  assert.equal(t.rainfall, 65);
  // Mirante: 10 de 22 dias com diário (45%): atenção, nunca crítico.
  assert.equal(workState({ daily: daily({ coverage: coverage(10) }) }).state, 'warn');
  assert.equal(workState({ daily: daily() }).state, 'good');
  // Ocorrências pareadas pela descrição sem acento nem caixa, todas; equipamentos por tipo.
  assert.deepEqual(
    data.dailyEvents.rows.map(r => [r.label, r.total, r.byWork.map(c => c.work.code).join(',')]),
    [
      ['VISITA TÉCNICA', 6, 'MRT,HRZ'],
      ['Acidente', 1, 'HRZ'],
    ],
  );
  assert.deepEqual(
    data.dailyEquipment.rows.map(r => [r.label, r.quantity, r.outOfOrder]),
    [['Betoneira', 40, 2]],
  );
});

test('histograma: empresas e funções somando as obras (todas), média = soma das médias, maior pico numa obra; série empilhada', () => {
  const data = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  const alfa = data.crewCompanies.rows[0];
  assert.equal(alfa.name, 'Alfa Estruturas'); // a grafia com mais homens-dia
  assert.deepEqual([alfa.manDays, alfa.averagePresent, alfa.peak, alfa.peakWork.code], [900, 45, 50, 'MRT']);
  assert.deepEqual(
    data.crewCompanies.rows.map(r => [r.name, r.own]),
    [
      ['Alfa Estruturas', false],
      ['ATR', true],
      ['Beta Pinturas', false],
    ],
  );
  assert.deepEqual(
    data.crewRoles.rows.map(r => [r.name, r.manDays, r.byWork.length]),
    [
      ['Pedreiro', 900, 2],
      ['Servente', 400, 1],
    ],
  );
  assert.equal(data.totals.headcount.notes, 6);
  assert.deepEqual(
    data.crewSeries.points.map(p => [p.label, p.total, p.byWork.h, p.byWork.m]),
    [
      ['05/10', 60, 40, 20],
      ['12/10', 85, 50, 35],
    ],
  );
  const chart = render(createElement(CrewSeriesChart, { series: data.crewSeries, variant: 'screen' }));
  assert.match(chart, />85</);
  assert.match(chart, /Horizonte, 12\/10: 50 por dia útil/);

  // Na tela, as dez primeiras e "Ver todas (N)"; no papel, todas.
  const many = Array.from({ length: 14 }, (_, i) => ({
    key: `e${i}`,
    name: `Empresa ${i}`,
    own: false,
    manDays: 100 - i,
    averagePresent: 5,
    peak: 8,
    peakWork: horizonte,
    byWork: [{ work: horizonte, manDays: 100 - i, daysPresent: 20, averagePresent: 5, peak: 8 }],
  }));
  const screen = render(createElement(CrewRankTable, { kind: 'empresa', rows: many, limit: LONG_LIST_SHOWN }));
  assert.match(screen, /Ver todas \(14\)/);
  assert.ok(screen.includes('Empresa 9') && !screen.includes('Empresa 10<'));
  const paper = render(createElement(CrewRankTable, { kind: 'empresa', rows: many, paper: true }));
  assert.ok(paper.includes('Empresa 13') && !paper.includes('Ver todas'));
  assert.match(paper, /<colgroup>/);
  // Altura no papel: uma linha a mais quando o nome quebra na coluna de largura fixa.
  const [short, long] = paperRowHeights(crewRankColumns('empresa'), [many[0], { ...many[0], name: 'x'.repeat(200) }], 1025);
  assert.ok(long > short);
});

test('produtividade: serviços medidos (todos, por serviço e obra), empreiteiros somando, a medir, profissionais × ajudantes', () => {
  const data = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  assert.deepEqual(
    data.serviceList.rows.map(r => `${r.name} ${r.work.code} ${r.best}/${r.worst}`),
    ['Alvenaria HRZ 7/3', 'Reboco HRZ 14/6', 'Reboco MRT 6/4'],
  );
  assert.deepEqual(
    data.contractors.rows.map(r => [r.name, r.entries, r.measured, r.manDays, r.services]),
    [['Alfa Estruturas', 25, 17, 130, 3]],
  );
  assert.deepEqual(
    data.unmeasured.rows.map(r => [r.name, r.work.code]),
    [['Contrapiso', 'HRZ']],
  );
  assert.deepEqual([data.totals.production.professionals, data.totals.production.helpers, data.totals.production.notes], [280, 120, 4]);
});

test('custo: orçamento carregado e % apropriado com os reais; sem os reais (consulta), só percentuais e contagens', () => {
  const data = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  const t = data.totals.cost;
  assert.deepEqual([t.works, t.withMoney, t.budget, t.unassigned, t.withEarned, t.behind], [2, 2, 0, 66_600_000, 0, 2]);
  assert.deepEqual(
    t.withoutCost.map(w => w.code),
    ['HRZ', 'MRT'],
  );
  const html = render(createElement(CostRows, { rows: data.rows, total: t }));
  assert.match(html, /Orçamento carregado R\$\s48\.400\.000 · 0% apropriado aos pacotes/);
  assert.match(html, /O valor agregado aparece quando o orçamento for apropriado/);
  assert.match(html, /dsh-tag warn[^>]*>−3 p\.p\./);
  assert.match(html, /dsh-tag bad[^>]*>−15 p\.p\./);

  // Com orçamento apropriado e medição: VA × VP e o desvio em reais.
  const earned = aggregatePortfolio({
    period: october,
    rows: [
      row(horizonte, {
        cost: cost({
          servicesWithCost: 10,
          weighting: 'cost',
          money: { budget: 1_000_000, unassigned: 0, earned: 410_000, plannedValue: 440_000 },
        }),
      }),
    ],
    shown: ALL,
  });
  assert.match(
    render(createElement(CostRows, { rows: earned.rows, total: earned.totals.cost })),
    /VA <b>R\$\s410\.000<\/b> × VP R\$\s440\.000/,
  );
  const cmp = render(createElement(ComparisonTable, { data: earned, modules: new Set<PortfolioModule>(['custo']), variant: 'screen' }));
  assert.match(cmp, /−R\$ 30 mil/);

  // Papel consulta: nenhum valor em reais em lugar nenhum.
  const viewerRows = [row(horizonte, { cost: cost({ money: undefined }) })];
  const viewer = aggregatePortfolio({ period: october, rows: viewerRows, shown: ALL });
  const out = [
    render(createElement(CostRows, { rows: viewer.rows, total: viewer.totals.cost })),
    render(createElement(PillarsTable, { pillars: viewer.pillars })),
    render(createElement(ComparisonTable, { data: viewer, modules: new Set<PortfolioModule>(['custo']), variant: 'screen' })),
    portfolioText(viewer),
  ].join('\n');
  assert.doesNotMatch(out, /R\$/);
  assert.match(out, /0\/10/);
});

test('custo e IDP (22/12/2026): obra sem linha de base manual fica sem IDP e sem real × planejado, com o motivo', () => {
  // Sem linha de base manual o domínio não dá ponto: o custo vem sem real, planejado e medição, e o IDP sem número.
  const noBaseline = row(horizonte, {
    cost: cost({
      status: 'no-baseline',
      servicesWithCost: 10,
      weighting: 'cost',
      real: undefined,
      planned: undefined,
      measurementDate: undefined,
      measurementNumber: undefined,
      money: { budget: 1_000_000, unassigned: 0 },
    }),
    balance: { lob: { status: 'no-baseline', weighting: 'cost' } },
  });
  const data = aggregatePortfolio({ period: october, rows: [noBaseline], shown: ALL });
  assert.equal(data.totals.balance.withIdp, 0);
  const costRows = render(createElement(CostRows, { rows: data.rows, total: data.totals.cost }));
  assert.match(costRows, /<span class="muted">sem linha de base<\/span>/);
  assert.doesNotMatch(costRows, /sem medição fechada/);
  const table = render(
    createElement(ComparisonTable, { data, modules: new Set<PortfolioModule>(['balanco', 'custo']), variant: 'screen' }),
  );
  assert.match(table, /Sem linha de base manual: o IDP compara o real com a linha de base\./);
  assert.match(table, /Sem linha de base manual: o planejado sai da linha de base\./);
  assert.match(render(createElement(PillarsTable, { pillars: data.pillars })), />sem linha de base</);
  const said = portfolioText(data);
  assert.match(said, /IDP — \(sem linha de base\)/);
  assert.match(said, /sem linha de base \(sem planejado\)/);
  assert.doesNotMatch(said, /cronograma atual/);
});

test('Prazo · Custo · Qualidade · SST: um tom por pilar, pelas faixas de origem; "—" sem dado; pilar sem módulo some', () => {
  const data = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  assert.deepEqual(data.pillars.pillars, ['custo', 'sst']);
  const h = data.pillars.rows.find(r => r.work.id === 'h')!.cells;
  assert.equal(h.custo?.main, '−3 p.p. no físico');
  assert.equal(h.custo?.tone, 'warn');
  assert.deepEqual(h.custo?.details, ['0% apropriado aos pacotes', 'orçamento R$ 48,4 mi']);
  assert.equal(h.sst?.main, '2 checklists vencidos hoje');
  assert.equal(h.sst?.tone, 'bad');
  const m = data.pillars.rows.find(r => r.work.id === 'm')!.cells;
  assert.equal(m.custo?.tone, 'bad');
  assert.equal(m.sst, undefined);
  const html = render(createElement(PillarsTable, { pillars: data.pillars }));
  assert.match(html, /Todas as obras/);
  assert.match(html, /Sem dado de sst nesta obra/);
  assert.match(html, /pf-state bad[^>]*><span aria-hidden="true">!<\/span> crítico/);
  // Quadros desmarcados: o pilar some.
  const only = aggregatePortfolio({ period: october, rows: rows(), shown: new Set<PortfolioModule>(['custo']) });
  assert.deepEqual(only.pillars.pillars, ['custo']);
});

test('quadro do diário na tela: diários, faixa dos dias com diário, clima e a tabela por obra com "Todas"', () => {
  const data = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  const t = data.totals.daily;
  const rowsHtml = render(createElement(DailyRows, { rows: data.rows, total: t }));
  assert.match(rowsHtml, /<b>20<\/b> diários/);
  assert.match(rowsHtml, /dsh-tag good[^>]*>20\/22 dias · em dia/);
  assert.match(rowsHtml, /dsh-tag bad[^>]*>10\/22 dias · abaixo de 70%/);
  assert.match(rowsHtml, /3 rascunhos \(1 recusado pelo Sienge\)/);
  assert.match(rowsHtml, /último enviado 29\/10/);
  const weather = render(createElement(WeatherRows, { rows: data.rows, total: t }));
  assert.match(weather, /Chuva forte/);
  assert.match(weather, /<b>65,0 mm<\/b> em 10 diários/);
  const table = render(createElement(DailyWorksTable, { rows: data.rows, total: t }));
  assert.match(table, /Todas as obras/);
  assert.match(table, /35 do curto prazo/);
  assert.match(table, /4 pendentes/);
  const cmp = render(createElement(ComparisonTable, { data, modules: new Set<PortfolioModule>(['diario']), variant: 'screen' }));
  assert.match(cmp, /Dias com diário/);
  assert.match(cmp, />30\/44</);
});

test('responsáveis pelo lembrete do diário (20/12/2026): coluna, aviso, soma, PDF e texto da Claudia', () => {
  const withResponsibles = () => {
    const m = rows()[1];
    return [
      row(horizonte, {
        headcount: headcount(),
        production: production(),
        daily: daily({ responsibles: { names: ['Ana Lima', 'Caio Souza'], blocked: 1, siengeLinked: true } }),
        cost: cost(),
        checklist,
      }),
      { ...m, daily: m.daily && { ...m.daily, responsibles: { names: [], blocked: 0, siengeLinked: true } } },
      row({ id: 'p', name: 'Pérola', code: 'PRL' }, { daily: daily({ responsibles: { names: [], blocked: 0, siengeLinked: false } }) }),
    ];
  };
  const data = aggregatePortfolio({ period: october, rows: withResponsibles(), shown: ALL });
  const t = data.totals.daily;
  // Pérola não está ligada ao Sienge: não tem lembrete, então não conta como "sem responsável".
  assert.equal(t.responsibles.known, 3);
  assert.deepEqual(
    t.responsibles.without.map(work => work.code),
    ['MRT'],
  );

  const rowsHtml = render(createElement(DailyRows, { rows: data.rows, total: t }));
  assert.equal(rowsHtml.match(/<span class="t-warn">sem responsável<\/span>/g)?.length, 1);

  const table = render(createElement(DailyWorksTable, { rows: data.rows, total: t }));
  assert.match(table, /<th scope="col" class="rs"[^>]*><span class="grp">Lembrete<\/span>Responsáveis<\/th>/);
  assert.match(
    table,
    /<td class="rs" title="Responsáveis pelo Diário de Obra: Ana Lima e Caio Souza · 1 marcado não recebe">Ana Lima, Caio Souza<span class="s t-mut">1 marcado não recebe<\/span><\/td>/,
  );
  assert.match(table, /<td class="rs" title="[^"]*"><span class="t-warn">sem responsável<\/span><\/td>/);
  assert.match(table, /<span class="t-mut">sem lembrete<\/span>/);
  assert.match(table, /<td class="rs"><span class="t-warn">1 obra sem responsável<\/span><\/td>/);
  // Sem a informação em nenhuma obra (banco sem a migração 0082), a coluna não aparece.
  const before = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  assert.equal(before.totals.daily.responsibles.known, 0);
  assert.doesNotMatch(render(createElement(DailyWorksTable, { rows: before.rows, total: before.totals.daily })), /Responsáveis/);

  // PDF: a tabela por obra diz o que é a coluna e as faixas continuam dentro da folha.
  const items = controlFlowItems(data, new Set<PortfolioModule>(['diario']), module => module === 'diario');
  assert.match(items.find(item => item.key === 'daily-works')?.desc ?? '', /^Responsáveis pelo lembrete do diário \(hoje\)/);
  for (const sheet of flowSheets(items)) for (const band of sheet) assert.ok(band.reduce((sum, panel) => sum + panel.span, 0) <= 3);

  // Claudia: por obra e somando as obras.
  const said = portfolioText(data);
  assert.match(said, /responsáveis pelo lembrete às 10h e às 15h: Ana Lima e Caio Souza · 1 marcado não recebe/);
  assert.match(said, /responsáveis pelo lembrete às 10h e às 15h: sem responsável/);
  assert.match(said, /responsáveis pelo lembrete às 10h e às 15h: nenhum · sem lembrete: obra sem ligação com o Sienge/);
  assert.match(said, /Obras ligadas ao Sienge sem responsável pelo lembrete às 10h e às 15h do diário \(1\): MRT\./);
  const all = aggregatePortfolio({ period: october, rows: withResponsibles().slice(0, 1), shown: ALL });
  assert.match(portfolioText(all), /Toda obra ligada ao Sienge tem responsável pelo lembrete às 10h e às 15h do diário\./);
  assert.doesNotMatch(portfolioText(before), /responsáve(l|is) pelo lembrete/);
});

test('PDF: as listas se dividem em pedaços que cabem na folha e nenhuma faixa passa da altura útil', () => {
  const base = rows();
  // Uma obra com 70 empresas e 60 serviços medidos força vários pedaços.
  const big = row(horizonte, {
    headcount: headcount({ companies: Array.from({ length: 70 }, (_, i) => rank(`Empresa ${i}`, 500 - i, 10)) }),
    production: production({
      services: Array.from({ length: 60 }, (_, i) => ({
        key: `s${i}`,
        name: `Serviço ${i}`,
        unit: 'm²',
        quantity: 10,
        manDays: 2,
        perManDay: 5,
        measured: 1,
        best: 6,
        worst: 4,
      })),
    }),
    daily: daily(),
    cost: cost(),
    checklist,
  });
  const data = aggregatePortfolio({ period: october, rows: [big, base[1]], shown: ALL });
  const columns = new Set<PortfolioModule>(['histograma', 'produtividade', 'diario', 'custo', 'checklist']);
  const items = controlFlowItems(data, columns, () => true);
  assert.ok(items.some(item => item.key === 'daily-works') && items.some(item => item.key === 'daily-events'));
  const sheets = flowSheets(items);
  assert.ok(sheets.length >= 3);
  const panels = sheets.flat(2);
  assert.ok(panels.some(panel => /Empresas, somando as obras \(1 de \d\)/.test(panel.title)));
  for (const sheet of sheets) {
    const height = sheet.reduce((sum, band, index) => sum + Math.max(...band.map(panel => panel.height)) + (index ? 9 : 0), 0);
    assert.ok(height <= 595, `folha com ${height} px`);
    for (const band of sheet) assert.ok(band.reduce((sum, panel) => sum + panel.span, 0) <= 3);
  }
  // Lista vazia não ocupa painel no papel (ocorrências e equipamentos zerados em produção).
  const empty = aggregatePortfolio({
    period: october,
    rows: [row(horizonte, { daily: daily({ eventTypes: [], equipmentTypes: [] }) })],
    shown: ALL,
  });
  const keys = controlFlowItems(empty, new Set<PortfolioModule>(['diario']), module => module === 'diario').map(item => item.key);
  assert.deepEqual(keys, ['cmp', 'daily', 'daily-weather', 'daily-works']);
  assert.deepEqual(
    pillarFlowItems(data, () => true).map(item => item.key),
    // 19/12/2026: o controle de custos (2.1) sai mesmo sem obra com foto, com o estado vazio.
    ['pillars', 'cost-control', 'cost'],
  );
});

// ─── Mão de obra no Sienge (14/12/2026) ─────────────────────────────────────────────────────────────

/** Horizonte = o caso do Blentt depois do coringa (24 na lista, todos no Sienge, 5 no coringa); Mirante com 5 de fora. */
const crewRows = () => [
  row(horizonte, {
    daily: daily({
      crew: {
        reports: 1,
        listed: 24,
        toSienge: 24,
        wildcard: 5,
        excluded: 0,
        share: 100,
        excludedCompanies: [],
        wildcardCompanies: [
          { name: 'LIMA', personDays: 3 },
          { name: 'IMPERMAD', personDays: 2 },
        ],
        unlinkedCompanies: 2,
      },
    }),
  }),
  row(mirante, {
    daily: daily({
      crew: {
        reports: 2,
        listed: 28,
        toSienge: 23,
        wildcard: 1,
        excluded: 5,
        share: 82.1,
        excludedCompanies: [
          { name: 'ESS Pinturas LTDA', personDays: 4 },
          { name: 'Lima', personDays: 1 },
        ],
        wildcardCompanies: [{ name: 'lima', personDays: 1 }],
        unlinkedCompanies: null,
      },
    }),
  }),
];

test('mão de obra no Sienge: soma entre as obras, empresas pareadas pelo nome e a contagem sem ligação só das obras que sabem', () => {
  const data = aggregatePortfolio({ period: october, rows: crewRows(), shown: ALL });
  assert.deepEqual(data.totals.daily.crew, {
    works: 2,
    reports: 3,
    listed: 52,
    toSienge: 47,
    wildcard: 6,
    excluded: 5,
    unlinked: 2,
    unlinkedWorks: 1,
    unlinkedKnown: 1,
  });
  assert.deepEqual(
    data.dailyCrew.wildcard.map(r => [r.name, r.personDays, r.byWork.map(c => `${c.work.code} ${c.personDays}`).join(',')]),
    [
      ['LIMA', 4, 'HRZ 3,MRT 1'],
      ['IMPERMAD', 2, 'HRZ 2'],
    ],
  );
  assert.deepEqual(
    data.dailyCrew.excluded.map(r => [r.name, r.personDays]),
    [
      ['ESS Pinturas LTDA', 4],
      ['Lima', 1],
    ],
  );
  // Sem obra com a seção, tudo zerado e as listas vazias.
  const none = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  assert.equal(none.totals.daily.crew.works, 0);
  assert.deepEqual(none.dailyCrew, { excluded: [], wildcard: [] });
});

test('mão de obra no Sienge na tela, no PDF e no texto da Claudia', () => {
  const data = aggregatePortfolio({ period: october, rows: crewRows(), shown: ALL });
  const t = data.totals.daily;
  const html = render(createElement(DailyCrewRows, { rows: data.rows, total: t }));
  assert.match(html, /<b>24 de 24<\/b> <span class="dsh-tag good">100%<\/span>/);
  assert.match(html, /<b>23 de 28<\/b> <span class="dsh-tag warn">82%<\/span>/);
  assert.match(html, /<span class="t-warn">2 empresas sem ligação com o Sienge<\/span>/);
  assert.match(html, /<b>47 de 52<\/b> <span class="dsh-tag warn">90%<\/span>/);
  assert.match(html, /2 empresas sem ligação em 1 obra/);
  assert.match(html, /coringa/);
  const table = render(createElement(DailyCrewTable, { rows: data.dailyCrew.excluded, kind: 'excluded', limit: 10 }));
  assert.match(table, /ESS Pinturas LTDA/);
  assert.match(table, /MRT 4/);
  assert.match(
    render(createElement(DailyCrewTable, { rows: [], kind: 'excluded' })),
    /Ninguém ficou de fora do Sienge nos diários enviados desde 14\/12\/2026 no período/,
  );

  // PDF: o quadro por obra e as duas listas, só com alguma obra com a seção.
  const keys = controlFlowItems(data, new Set<PortfolioModule>(['diario']), module => module === 'diario').map(item => item.key);
  assert.deepEqual(keys.slice(-3), ['daily-crew', 'daily-crew-out', 'daily-crew-wildcard']);
  for (const sheet of flowSheets(controlFlowItems(data, new Set<PortfolioModule>(['diario']), module => module === 'diario')))
    for (const band of sheet) assert.ok(band.reduce((sum, panel) => sum + panel.span, 0) <= 3);

  // Claudia: por obra e somando as obras, com as duas listas.
  const said = portfolioText(data);
  assert.match(
    said,
    /mão de obra no Sienge \(pessoas·dia nos diários enviados desde 14\/12\/2026, 1 diário\) 24 de 24 \(100%\) · 5 no coringa · 0 de fora/,
  );
  assert.match(said, /empresas sem ligação com o Sienge hoje 2/);
  assert.match(
    said,
    /Mão de obra no Sienge somando as obras \(pessoas·dia nos diários enviados desde 14\/12\/2026, 3 diários em 2 obras\): 47 de 52 \(90%\) · 6 no coringa · 5 de fora; empresas sem ligação com o Sienge hoje 2 em 1 obra\./,
  );
  assert.match(
    said,
    /Empresas de fora do Sienge nos diários enviados \(pessoas·dia\) \(2\): ESS Pinturas LTDA 4 \(MRT\); Lima 1 \(MRT\)\./,
  );
  assert.match(said, /Empresas no coringa do Sienge nos diários enviados \(pessoas·dia\) \(2\): LIMA 4 \(HRZ, MRT\); IMPERMAD 2 \(HRZ\)\./);
  // Com até 3 obras, o detalhe traz as empresas de cada obra.
  assert.match(said, /de fora do Sienge \(2\): ESS Pinturas LTDA 4; Lima 1/);
  assert.match(said, /no coringa \(2\): LIMA 3; IMPERMAD 2/);
  // Sem a seção, o texto não fala da mão de obra no Sienge.
  assert.doesNotMatch(portfolioText(aggregatePortfolio({ period: october, rows: rows(), shown: ALL })), /mão de obra no Sienge/i);
});

test('texto da Claudia: diário, custo, pilares e as listas somando as obras, dentro do limite', () => {
  const data = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  const said = portfolioText(data);
  assert.match(said, /Diário de Obra: 20 diários \(17 enviados ao Sienge, 3 rascunhos, 1 recusado pelo Sienge\), dias com diário 20\/22/);
  assert.match(said, /Custo: físico real × plan\. 41% × 44% \(−3 p\.p\., peso por duração\)/);
  assert.match(said, /orçamento carregado R\$ 48,4 mi \(0% apropriado aos pacotes\)/);
  assert.match(said, /Prazo · Custo · Qualidade · SST, todas as obras: Custo: /);
  assert.match(said, /Empresas do histograma somando as obras, por homens-dia \(3\):\n- Alfa Estruturas \(empreiteiro\): 900 Hd/);
  assert.match(said, /Funções do histograma/);
  assert.match(said, /Serviços medidos em todas as obras/);
  assert.match(said, /Empreiteiros da produtividade/);
  assert.match(said, /Serviços a medir/);
  assert.match(said, /Diário de Obra somando as obras: 40 diários/);
  assert.match(said, /Ocorrências dos diários por tipo \(2\): VISITA TÉCNICA 6; Acidente 1\./);
  assert.ok(said.length <= 10_000);
});
