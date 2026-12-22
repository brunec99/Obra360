import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWeeklyReport, diaryCell, formatPp, SUPPLY_REPORT_ROWS, supplyOverview, weeklyPdfLink } from '../src/domain/weekly-report';
import { renderWeeklyReport } from '../src/domain/weekly-report-render';
import type { SupplyPortfolioResponse, SupplyRow, SupplyWorkSummary } from '../src/domain/supply';
import { buildWeeklySummary, type WeeklyLine, type WeeklyWorkInput } from '../src/domain/weekly-summary';
import type {
  DiaryWeek,
  ReportSection,
  StockWeek,
  UsageWeek,
  WeeklyReportSources,
  WeeklyReportWeek,
} from '../src/domain/weekly-report-types';
import type { BucketPpc } from '../src/modules/dashboard/period-views';
import type {
  ChecklistBlock,
  ExtrasCell,
  HeadcountBlock,
  LegalizationBlock,
  LobBlock,
  ProductionBlock,
  RestrictionsBlock,
  WorkdayCoverage,
  WorkExtras,
} from '../src/modules/dashboard/extras/types';
import type {
  PortfolioData,
  PortfolioMedium,
  PortfolioRow,
  PortfolioSafety,
  PortfolioShort,
  PortfolioTerminality,
} from '../src/modules/dashboard/portfolio/types';

// Relatório semanal por e-mail (01/12/2026): modelo aprovado "Relatório semanal do Obra 360", 13 regras.
const WEEK = '2026-11-23'; // segunda-feira
const WED = '2026-11-25';
const THU = '2026-11-26';

// ─── Fábricas (só os campos que o relatório lê) ─────────────────────────────────────────────────────

const lines = (yes: number, no: number, open = 0, cause = 'Falta de Material'): WeeklyLine[] => [
  ...Array.from({ length: yes }, () => ({ fulfilled: true })),
  ...Array.from({ length: no }, () => ({ fulfilled: false, cause })),
  ...Array.from({ length: open }, () => ({})),
];
const coverage = (missing: string[] = [], expected = 5): WorkdayCoverage => ({
  expected,
  launched: expected - missing.length,
  missing,
  missingCount: missing.length,
});
const headcountBlock = (dailyAverage: number, extra: Partial<HeadcountBlock> = {}): HeadcountBlock => ({
  manDays: dailyAverage * 5,
  dailyAverage,
  peak: Math.round(dailyAverage * 1.08),
  contractorShare: 0.7,
  coverage: coverage(),
  series: [],
  seriesGrain: 'semana',
  companies: [],
  roles: [],
  notes: 0,
  ...extra,
});
const productionBlock = (measuredShare: number | undefined, extra: Partial<ProductionBlock> = {}): ProductionBlock => ({
  entries: 30,
  measured: 18,
  pending: 12,
  manDays: 120,
  ...(measuredShare !== undefined ? { measuredShare } : {}),
  coverage: coverage(),
  services: [],
  professionals: 80,
  helpers: 40,
  contractors: [],
  unmeasured: [],
  notes: 0,
  ...extra,
});
const ready = <T>(data: T): ExtrasCell<T> => ({ kind: 'ready', data });
const extrasOf = (id: string, headcount?: HeadcountBlock, production?: ProductionBlock): WorkExtras => ({
  workId: id,
  headcount: headcount ? ready(headcount) : { kind: 'absent' },
  production: production ? ready(production) : { kind: 'absent' },
});
const bucket = (key: string, planned: number, fulfilled: number, extra: Partial<BucketPpc> = {}): BucketPpc => ({
  key,
  label: key,
  short: key,
  start: key,
  end: key,
  planned,
  fulfilled,
  closedWeeks: planned ? 1 : 0,
  openWeeks: 0,
  pending: 0,
  ...(planned ? { percent: (fulfilled / planned) * 100 } : {}),
  ...extra,
});
const shortOf = (series: BucketPpc[], causes: { cause: string; total: number }[] = []): PortfolioShort =>
  ({ current: series[series.length - 1], series, causes }) as unknown as PortfolioShort;
// Desde 22/12/2026 todo IDP sai contra uma linha de base manual (sem ela, `no-baseline`).
const lob = (real: number, planned: number, measurementDate = '2026-11-27'): LobBlock => ({
  status: 'ok',
  idp: real / planned,
  real,
  planned,
  measurementDate,
  measurementNumber: 3,
  weighting: 'cost',
  baselineName: 'LB março',
});
const medium = (late: number, finishVariance?: number): PortfolioMedium =>
  ({ late, ...(finishVariance !== undefined ? { finishVariance } : {}) }) as PortfolioMedium;
const restrictions = (overdue: number, open: number): RestrictionsBlock => ({ overdue, open }) as RestrictionsBlock;
const terminality = (open: number, openAtStart: number, resolved: number, percentLabel: string): PortfolioTerminality =>
  ({ open, openAtStart, resolved, percentLabel }) as PortfolioTerminality;
const safety = (
  open: number,
  openAtStart: number,
  openOver7: number,
  opened: number,
  resolved: number,
  deathOpen = 0,
  deathResolved: { resolved: number; averageDaysToResolve: number } = { resolved: 0, averageDaysToResolve: 0 },
): PortfolioSafety =>
  ({
    open,
    openAtStart,
    openOver7,
    opened,
    resolved,
    byConsequence: [],
    byType: [],
    death: {
      open: deathOpen,
      resolved: deathResolved.resolved,
      ...(deathResolved.resolved ? { averageDaysToResolve: deathResolved.averageDaysToResolve } : {}),
      ...(deathOpen ? { oldestOpenDays: 12 } : {}),
    },
  }) as PortfolioSafety;
const checklist = (runsInPeriod: number, runsWithNonConformity: number, pending = 0): ChecklistBlock =>
  ({ runsInPeriod, runsWithNonConformity, pending }) as ChecklistBlock;
const legalization = (done: number, total: number, lateDays: number): LegalizationBlock => ({
  milestones: { done, total },
  late: 0,
  tasks: { done: 0, total: 0 },
  deliveryDate: '2027-06-30',
  forecast: '2027-07-05',
  lateDays,
});
const row = (work: { id: string; name: string }, extra: Partial<PortfolioRow> = {}): PortfolioRow =>
  ({ work: { ...work, code: work.id.toUpperCase() }, ...extra }) as PortfolioRow;
const portfolio = (rows: PortfolioRow[]): PortfolioData => ({ rows }) as unknown as PortfolioData;
const diaryReady = (missing: string[] = [], expected = 5): DiaryWeek => ({ kind: 'ready', coverage: coverage(missing, expected) });

const BRZ = { id: 'brz', name: 'Brizz', code: 'BRZ' };
const TAU = { id: 'tau', name: 'Tauá', code: 'TAU' };
const ATM = { id: 'atm', name: 'Atmos', code: 'ATM' };
const ESS = { id: 'ess', name: 'Essenza', code: 'ESS' };
const BIO = { id: 'bio', name: 'Bioma', code: 'BIO' };

/** A semana do relatório: Brizz cumpre tudo; Tauá cumpre sem usar o diário; Atmos não apura; Essenza fica
 * parcial; Bioma não tem nada de prazo nem de controles. */
function currentWeek(): WeeklyReportWeek {
  const inputs: WeeklyWorkInput[] = [
    { work: BRZ, lines: lines(22, 2), extras: extrasOf('brz', headcountBlock(41), productionBlock(0.71)) },
    { work: TAU, lines: lines(12, 2), extras: extrasOf('tau', headcountBlock(29), productionBlock(0.62)) },
    { work: ATM, lines: lines(10, 2, 5), extras: extrasOf('atm', headcountBlock(96), productionBlock(0.64)) },
    {
      work: ESS,
      lines: lines(45, 16, 0, 'Falta de Mão de Obra'),
      extras: extrasOf('ess', headcountBlock(57), productionBlock(0.49, { coverage: coverage(['2026-11-27']) })),
    },
    { work: BIO, lines: [], extras: extrasOf('bio') },
  ];
  const summary = buildWeeklySummary({ week: WEEK, works: inputs });
  const rows = [
    row(BRZ, {
      short: shortOf(
        [
          bucket('2026-10-26', 24, 10),
          bucket('2026-11-02', 24, 21),
          bucket('2026-11-09', 24, 20),
          bucket('2026-11-16', 24, 22),
          bucket('2026-11-23', 24, 22),
        ],
        [{ cause: 'Falta de Material', total: 2 }],
      ),
      balance: { lob: lob(54.0, 55.2, '2026-11-20'), legalization: legalization(10, 11, 0) },
      medium: medium(0, -1),
      restrictions: restrictions(1, 4),
      terminality: terminality(22, 25, 8, '90%'),
      headcount: headcountBlock(41, { peak: 45, contractorShare: 0.66 }),
      production: productionBlock(0.71, {
        services: [
          {
            key: 'contrapiso',
            name: 'Contrapiso',
            unit: 'm²',
            quantity: 0,
            manDays: 0,
            perManDay: 18.2,
            measured: 0,
            best: 18.2,
            worst: 18.2,
          },
        ],
      }),
      safety: safety(4, 3, 0, 6, 7, 0, { resolved: 2, averageDaysToResolve: 3.5 }),
      checklist: checklist(8, 1),
    }),
    row(TAU, {
      short: shortOf([bucket('2026-11-23', 14, 12)]),
      balance: { lob: lob(88.1, 86.0) },
      headcount: headcountBlock(29, { peak: 31, contractorShare: 0.58 }),
      production: productionBlock(0.62),
    }),
    row(ATM, {
      short: shortOf(
        [
          bucket('2026-11-02', 20, 12),
          bucket('2026-11-09', 20, 13),
          bucket('2026-11-16', 20, 13),
          bucket('2026-11-23', 0, 0, { openWeeks: 1, pending: 5 }),
        ],
        [{ cause: 'Falta de Material', total: 2 }],
      ),
      balance: { lob: lob(38.2, 43.0), legalization: legalization(7, 12, 3) },
      medium: medium(6, 5),
      restrictions: restrictions(3, 12),
      terminality: terminality(58, 70, 12, '81%'),
      headcount: headcountBlock(96, { peak: 104, contractorShare: 0.71 }),
      production: productionBlock(0.64, {
        services: [
          {
            key: 'alvenaria',
            name: 'Alvenaria',
            unit: 'm²',
            quantity: 0,
            manDays: 0,
            perManDay: 9.38,
            measured: 0,
            best: 9.38,
            worst: 9.38,
          },
        ],
      }),
      safety: safety(9, 8, 2, 14, 11, 1),
      checklist: checklist(18, 1, 1),
    }),
    row(ESS, {
      short: shortOf([bucket('2026-11-23', 61, 45)], [{ cause: 'Falta de Mão de Obra', total: 16 }]),
      balance: { lob: lob(72.3, 74.9) },
      medium: medium(2, 2),
      restrictions: restrictions(2, 9),
      headcount: headcountBlock(57),
      production: productionBlock(0.49, { coverage: coverage(['2026-11-27']) }),
      safety: safety(6, 4, 1, 9, 5),
    }),
    row(BIO),
  ];
  const stock: Record<string, StockWeek> = {
    brz: { kind: 'ready', exits: 6, belowMinimum: 0 },
    atm: { kind: 'ready', exits: 14, belowMinimum: 2, belowMinimumItems: ['Cimento', 'Areia'] },
    tau: { kind: 'absent' },
  };
  return {
    summary,
    portfolio: portfolio(rows),
    diary: {
      brz: diaryReady(),
      tau: { kind: 'absent' },
      atm: diaryReady([WED, THU]),
      ess: diaryReady(),
      bio: diaryReady(['a', 'b', 'c', 'd', 'e']),
    },
    stock,
  };
}

/** A semana anterior: 1 cumpriu tudo, PPC 78%, 3 obras com físico atrás, 4 restrições vencidas, 3 checklists com
 * não conformidade. */
function previousWeek(): WeeklyReportWeek {
  const summary = buildWeeklySummary({
    week: '2026-11-16',
    works: [
      { work: TAU, lines: lines(10, 0) },
      { work: BRZ, lines: lines(68, 22) },
    ],
  });
  return {
    summary,
    portfolio: portfolio([
      row(ATM, { balance: { lob: lob(37, 42) }, restrictions: restrictions(4, 10) }),
      row(BRZ, { balance: { lob: lob(53, 54) }, checklist: checklist(7, 3) }),
      row(ESS, { balance: { lob: lob(71, 73) } }),
    ]),
    diary: {},
    stock: {},
  };
}

const usage: UsageWeek = {
  byWork: [
    { workId: 'brz', people: 4, seconds: 18_000, topScreens: ['Médio prazo', 'Curto prazo'] },
    { workId: 'atm', people: 9, seconds: 50_400, topScreens: ['Curto prazo', 'Linha de Balanço'] },
    { workId: 'ess', people: 5, seconds: 21_600, topScreens: ['Curto prazo', 'Histograma'] },
    { workId: 'tau', people: 3, seconds: 7_200, topScreens: [] },
    { workId: 'bio', people: 1, seconds: 1_200, topScreens: ['Diário de obra'] },
    { workId: 'fora', people: 2, seconds: 90_000, topScreens: ['Curto prazo'] },
  ],
  agent: { conversations: 42, costUsd: 3.1, monthlyBudgetUsd: 20 },
};

const sources = (extra: Partial<WeeklyReportSources> = {}): WeeklyReportSources => ({
  week: WEEK,
  today: '2026-11-28',
  current: currentWeek(),
  previous: previousWeek(),
  usage,
  ...extra,
});
const section = (sections: ReportSection[], key: ReportSection['key']) => sections.find(item => item.key === key);
const cells = (target: ReportSection | undefined, work: string) => target?.rows.find(item => item.work === work)?.cells;

// ─── Testes ─────────────────────────────────────────────────────────────────────────────────────────

test('diário de obra: Não usa, Indisponível, Não lançou, faltou e cumpriu (regra 5)', () => {
  assert.deepEqual(diaryCell(undefined).verdict, 'u');
  assert.deepEqual(diaryCell({ kind: 'absent' }).verdict, 'u');
  assert.deepEqual(diaryCell({ kind: 'unavailable' }).verdict, 'i');
  assert.deepEqual(diaryCell(diaryReady([], 0)), { verdict: 'c', detail: 'semana sem dia útil' });
  assert.deepEqual(diaryCell(diaryReady(['a', 'b', 'c', 'd', 'e'])), { verdict: 'z', detail: '0 de 5 enviados' });
  assert.deepEqual(diaryCell(diaryReady([WED, THU])), { verdict: 'n', detail: 'faltou qua e qui' });
  assert.deepEqual(diaryCell(diaryReady()), { verdict: 'c', detail: '5 de 5 enviados' });
});

test('quem cumpriu a semana: ordem, diário no "tudo" e placar', () => {
  const report = buildWeeklyReport(sources());
  assert.equal(report.week, WEEK);
  assert.equal(report.friday, '2026-11-27');
  assert.equal(report.saturday, '2026-11-28');
  assert.deepEqual(
    report.routine.rows.map(item => [item.work, item.all, item.diary.verdict]),
    [
      ['Brizz', true, 'c'],
      ['Tauá', true, 'u'],
      ['Atmos', false, 'n'],
      ['Essenza', false, 'c'],
      ['Bioma', false, 'z'],
    ],
  );
  assert.deepEqual(report.routine.score, { ok: 2, of: 5 });
  // Diário faltando reprova mesmo com o resto cumprido.
  const solo = buildWeeklyReport(
    sources({
      previous: undefined,
      current: {
        summary: buildWeeklySummary({ week: WEEK, works: [{ work: BRZ, lines: lines(10, 0) }] }),
        portfolio: portfolio([]),
        diary: { brz: diaryReady([WED]) },
        stock: {},
      },
    }),
  );
  assert.deepEqual(solo.routine.score, { ok: 0, of: 1 });
  assert.equal(solo.routine.rows[0].diary.detail, 'faltou qua');
});

test('oito cartões, com setas contra a semana anterior (regras 4 e 6)', () => {
  const report = buildWeeklyReport(sources());
  assert.deepEqual(
    report.cards.map(card => [card.label, card.value, card.detail, card.delta?.text, card.delta?.good]),
    [
      ['Cumpriram tudo', '2 de 5', 'planejamento e lançamentos', '▲ 1', true],
      ['PPC das obras', '80%', '79 de 99 · 3 obras', '▲ 2 p.p.', true],
      // Físico: 3 atrás nas duas semanas, sem seta.
      ['Físico atrás', '3 de 4', 'pior: Atmos, −4,8 p.p.', undefined, undefined],
      // Menor é melhor: subir é ruim, cair é bom.
      ['Restrições vencidas', '6', 'de 25 em aberto', '▲ 2', false],
      ['Terminalidade', '80', 'em aberto no sábado', '▼ 15', true],
      ['Segurança', '19', 'em aberto · 3 há mais de 7 dias', '▲ 4', false],
      ['Checklists', '2', 'com não conformidade · de 26', '▼ 1', true],
      ['Efetivo médio', '223', 'pessoas por dia · 4 obras', undefined, undefined],
    ],
  );
});

test('sem a semana anterior, só terminalidade e segurança têm seta (contra a véspera da semana)', () => {
  const report = buildWeeklyReport(sources({ previous: undefined }));
  const withDelta = report.cards.filter(card => card.delta).map(card => card.label);
  assert.deepEqual(withDelta, ['Terminalidade', 'Segurança']);
});

test('físico (02/12/2026): com as durações da Linha de Balanço, o planejamento contra a linha de base no detalhe', () => {
  const current = currentWeek();
  const atmos = current.portfolio.rows.find(item => item.work.name === 'Atmos')!;
  atmos.balance = {
    ...atmos.balance!,
    lob: {
      ...atmos.balance!.lob!,
      planDuration: { start: '2025-06-02', finish: '2027-07-22', months: 25.7 },
      baselineDuration: { name: 'LB março', start: '2025-06-02', finish: '2027-06-15', months: 24.5 },
    },
  };
  const tau = current.portfolio.rows.find(item => item.work.name === 'Tauá')!;
  tau.balance = {
    ...tau.balance!,
    lob: { ...tau.balance!.lob!, planDuration: { start: '2025-06-02', finish: '2027-06-15', months: 24.5 } },
  };
  const prazo = section(buildWeeklyReport(sources({ current })).sections, 'prazo');
  assert.deepEqual(cells(prazo, 'Atmos')?.[1], {
    main: '−4,8 p.p.',
    detail: '38,2% de 43,0% · IDP 0,89 · med. 27/11 · planejamento 25,7 meses (+1,2 mês vs linha de base)',
    tone: 'warn',
  });
  assert.deepEqual(cells(prazo, 'Tauá')?.[1], {
    main: '+2,1 p.p.',
    detail: '88,1% de 86,0% · IDP 1,02 · med. 27/11 · planejamento 24,5 meses (sem linha de base)',
    tone: 'ok',
  });
});

test('físico (12/12/2026): o IDP sobre o previsto no detalhe e no ponto de atenção; bloco sem ele, não sai', () => {
  const current = currentWeek();
  const atmos = current.portfolio.rows.find(item => item.work.name === 'Atmos')!;
  // Planejado 43,0% pela linha de base (IDP 0,89) e 39,4% pelo cronograma atual (0,97).
  atmos.balance = {
    ...atmos.balance!,
    lob: { ...atmos.balance!.lob!, current: 39.4, idpCurrent: 38.2 / 39.4 },
  };
  const report = buildWeeklyReport(sources({ current }));
  const prazo = section(report.sections, 'prazo');
  assert.deepEqual(cells(prazo, 'Atmos')?.[1], {
    main: '−4,8 p.p.',
    detail: '38,2% de 43,0% · IDP 0,89 · IDP sobre o previsto 0,97 · med. 27/11',
    tone: 'warn',
  });
  // O desvio, a cor e a obra mais atrasada seguem a linha de base; o segundo índice só acompanha.
  assert.ok(
    report.attention.includes(
      'Atmos: 4,8 p.p. atrás no físico (IDP 0,89; IDP sobre o previsto 0,97) e 6 tarefas atrasadas no médio prazo.',
    ),
  );
  // As outras obras vêm sem o segundo índice no bloco (resposta antiga): nada muda.
  assert.deepEqual(cells(prazo, 'Brizz')?.[1], { main: '−1,2 p.p.', detail: '54,0% de 55,2% · IDP 0,98 · med. 20/11', tone: 'warn' });
  assert.doesNotMatch(JSON.stringify(cells(prazo, 'Tauá')), /IDP sobre o previsto/);
});

test('cartão de módulo sem dado em nenhuma obra sai', () => {
  const report = buildWeeklyReport({
    week: WEEK,
    today: '2026-11-28',
    current: {
      summary: buildWeeklySummary({ week: WEEK, works: [{ work: BRZ, lines: lines(9, 1) }] }),
      portfolio: portfolio([row(BRZ)]),
      diary: {},
      stock: {},
    },
  });
  assert.deepEqual(
    report.cards.map(card => card.label),
    ['Cumpriram tudo', 'PPC das obras'],
  );
  // Nenhuma obra apurada, mas com linhas: o cartão do PPC fica, com "—".
  const open = buildWeeklyReport({
    week: WEEK,
    today: '2026-11-28',
    current: {
      summary: buildWeeklySummary({ week: WEEK, works: [{ work: BRZ, lines: lines(9, 1, 1) }] }),
      portfolio: portfolio([]),
      diary: {},
      stock: {},
    },
  });
  assert.deepEqual(
    open.cards.map(card => [card.label, card.value, card.detail]),
    [
      ['Cumpriram tudo', '0 de 1', 'planejamento e lançamentos'],
      ['PPC das obras', '—', 'nenhuma obra apurou'],
    ],
  );
});

test('físico (22/12/2026): Linha de Balanço sem linha de base manual não tem IDP e a célula diz "sem linha de base"', () => {
  const current = currentWeek();
  const brizz = current.portfolio.rows.find(item => item.work.name === 'Brizz')!;
  brizz.balance = { ...brizz.balance!, lob: { status: 'no-baseline', weighting: 'cost' } };
  const report = buildWeeklyReport(sources({ current }));
  assert.deepEqual(cells(section(report.sections, 'prazo'), 'Brizz')?.[1], { main: '—', detail: 'sem linha de base' });
  assert.ok(!report.attention.some(line => line.startsWith('Brizz:') && line.includes('físico')), report.attention.join('\n'));
});

test('seção Prazo: células, cores, legalização e "Sem dado de prazo"', () => {
  const prazo = section(buildWeeklyReport(sources()).sections, 'prazo');
  assert.ok(prazo);
  assert.equal(prazo.title, '1 · Prazo');
  assert.equal(prazo.note, 'fluxo na semana, retrato no sábado');
  assert.deepEqual(prazo.columns, ['Curto prazo', 'Físico (Linha de Balanço)', 'Médio prazo', 'Restrições']);
  assert.deepEqual(
    prazo.rows.map(item => item.work),
    ['Atmos', 'Brizz', 'Essenza', 'Tauá'],
  );
  assert.deepEqual(cells(prazo, 'Atmos'), [
    { main: 'não apurou', detail: '3 sem.: 63%' },
    { main: '−4,8 p.p.', detail: '38,2% de 43,0% · IDP 0,89 · med. 27/11', tone: 'warn' },
    { main: '6 atrasadas', detail: '+5 d.u. contra a linha de base', tone: 'bad' },
    { main: '3 vencidas', detail: 'de 12 em aberto', tone: 'bad' },
  ]);
  // As 4 últimas semanas apuradas, somando linhas: 85 de 96 = 89%.
  assert.deepEqual(cells(prazo, 'Brizz'), [
    { main: '92%', detail: '4 sem.: 89% · causa: Falta de Material' },
    { main: '−1,2 p.p.', detail: '54,0% de 55,2% · IDP 0,98 · med. 20/11', tone: 'warn' },
    { main: '0 atrasadas', detail: '−1 d.u. contra a linha de base' },
    { main: '1 vencida', detail: 'de 4 em aberto', tone: 'bad' },
  ]);
  assert.deepEqual(cells(prazo, 'Essenza')?.slice(0, 3), [
    { main: '74%', detail: '1 sem.: 74% · causa: Falta de Mão de Obra', tone: 'warn' },
    { main: '−2,6 p.p.', detail: '72,3% de 74,9% · IDP 0,97 · med. 27/11', tone: 'warn' },
    { main: '2 atrasadas', detail: '+2 d.u. contra a linha de base', tone: 'warn' },
  ]);
  assert.deepEqual(cells(prazo, 'Tauá'), [
    { main: '86%', detail: '1 sem.: 86%' },
    { main: '+2,1 p.p.', detail: '88,1% de 86,0% · IDP 1,02 · med. 27/11', tone: 'ok' },
    { main: '—' },
    { main: '—' },
  ]);
  assert.deepEqual(prazo.footnotes, [
    'Legalização: Atmos 7 de 12 marcos, previsão 3 d.u. depois da entrega; Brizz 10 de 11, no prazo.',
    'Sem dado de prazo: Bioma.',
  ]);
});

test('seção Controles de obra: terminalidade, histograma, produtividade e estoque', () => {
  const controles = section(buildWeeklyReport(sources()).sections, 'controles');
  assert.ok(controles);
  assert.deepEqual(controles.columns, ['Terminalidade', 'Histograma', 'Produtividade', 'Estoque']);
  assert.deepEqual(cells(controles, 'Atmos'), [
    { main: '58 em aberto', detail: '12 resolvidas · 81% do total' },
    { main: '96 por dia', detail: 'pico 104 · 71% empreiteiro' },
    { main: '64% medido', detail: 'Alvenaria 9,4 m²/homem-dia' },
    { main: '14 saídas', detail: '2 itens abaixo do mínimo', detailTone: 'bad' },
  ]);
  assert.deepEqual(cells(controles, 'Brizz')?.[3], { main: '6 saídas', detail: 'nenhum abaixo do mínimo' });
  // Produtividade abaixo de 50% em âmbar; dia faltando no lugar do serviço, em vermelho.
  assert.deepEqual(cells(controles, 'Essenza')?.slice(1, 3), [
    { main: '57 por dia', detail: 'pico 62 · 70% empreiteiro' },
    { main: '49% medido', detail: '4 de 5 dias lançados', tone: 'warn', detailTone: 'bad' },
  ]);
  assert.deepEqual(cells(controles, 'Tauá')?.[0], { main: '—' });
  assert.deepEqual(controles.footnotes, ['Sem dado de controles: Bioma.']);
});

test('seção SST: em aberto, feitos/finalizados, risco de morte e checklists', () => {
  const sst = section(buildWeeklyReport(sources()).sections, 'sst');
  assert.ok(sst);
  assert.deepEqual(sst.columns, ['Segurança em aberto', 'Feitos / finalizados', 'Risco de morte em aberto', 'Checklists']);
  assert.deepEqual(
    sst.rows.map(item => item.work),
    ['Atmos', 'Brizz', 'Essenza'],
  );
  assert.deepEqual(cells(sst, 'Atmos'), [
    { main: '9', detail: '2 há mais de 7 dias', detailTone: 'bad' },
    { main: '14 / 11' },
    { main: '1', detail: 'mais antigo há 12 dias', tone: 'bad' },
    { main: '18 inspeções', detail: '1 com não conformidade · 1 pendente hoje', detailTone: 'bad' },
  ]);
  assert.deepEqual(cells(sst, 'Essenza')?.[3], { main: '—' });
  // Risco de morte sem aberto, com finalizados na semana: a média de dias deles (cartão novo de 09/12/2026).
  assert.deepEqual(cells(sst, 'Brizz')?.[2], { main: '0', detail: '2 finalizados em 3,5 dias em média' });
  assert.deepEqual(sst.footnotes, ['Sem apontamento nem checklist: Bioma, Tauá.']);
});

test('seção Uso do sistema: as cinco obras com mais horas e a Claudia (regra 8)', () => {
  const report = buildWeeklyReport(sources());
  const uso = section(report.sections, 'uso');
  assert.ok(uso);
  assert.equal(uso.note, 'pessoas e horas na semana');
  assert.deepEqual(
    uso.rows.map(item => [item.work, ...item.cells.map(cell => cell.main)]),
    [
      ['Atmos', '9', '14 h', 'Curto prazo, Linha de Balanço'],
      ['Essenza', '5', '6 h', 'Curto prazo, Histograma'],
      ['Brizz', '4', '5 h', 'Médio prazo, Curto prazo'],
      ['Tauá', '3', '2 h', '—'],
      ['Bioma', '1', '20 min', 'Diário de obra'],
    ],
  );
  assert.deepEqual(uso.footnotes, ['Claudia: 42 perguntas, US$ 3,10 na semana (teto de US$ 20 por mês).']);
  assert.deepEqual(
    report.sections.map(item => item.key),
    ['prazo', 'controles', 'sst', 'uso'],
  );
  // Sem a leitura do uso, a seção sai.
  assert.equal(section(buildWeeklyReport(sources({ usage: undefined })).sections, 'uso'), undefined);
  // Mais de cinco obras: as outras viram nota.
  const many = Array.from({ length: 7 }, (_, at) => ({ id: `w${at}`, name: `Obra ${at + 1}`, code: `W${at}` }));
  const crowded = buildWeeklyReport({
    week: WEEK,
    today: '2026-11-28',
    current: {
      summary: buildWeeklySummary({ week: WEEK, works: many.map(work => ({ work, lines: [] })) }),
      portfolio: portfolio([]),
      diary: {},
      stock: {},
    },
    usage: {
      byWork: many.map((work, at) => ({ workId: work.id, people: 1, seconds: (10 - at) * 3600, topScreens: [] })),
    },
  });
  const crowdedUse = section(crowded.sections, 'uso');
  assert.deepEqual(
    crowdedUse?.rows.map(item => item.work),
    ['Obra 1', 'Obra 2', 'Obra 3', 'Obra 4', 'Obra 5'],
  );
  assert.deepEqual(crowdedUse?.footnotes, ['E mais 2 obras com menos de 6 h.']);
});

test('coluna sem dado em nenhuma obra some (regra 3)', () => {
  const report = buildWeeklyReport({
    week: WEEK,
    today: '2026-11-28',
    current: {
      summary: buildWeeklySummary({
        week: WEEK,
        works: [
          { work: BRZ, lines: lines(9, 1) },
          { work: TAU, lines: lines(8, 2) },
        ],
      }),
      portfolio: portfolio([row(BRZ, { restrictions: restrictions(0, 3) }), row(TAU)]),
      diary: {},
      stock: {},
    },
  });
  const prazo = section(report.sections, 'prazo');
  assert.deepEqual(prazo?.columns, ['Curto prazo', 'Restrições']);
  assert.deepEqual(cells(prazo, 'Tauá'), [{ main: '80%' }, { main: '—' }]);
  assert.deepEqual(cells(prazo, 'Brizz')?.[1], { main: '0 vencidas', detail: 'de 3 em aberto' });
  // Sem nenhum dado de controles nem de SST, as duas seções saem.
  assert.deepEqual(
    report.sections.map(item => item.key),
    ['prazo'],
  );
});

test('etiquetas da restrição (01/12/2026): a célula lista as etiquetas com card aberto, e a atenção as dos vencidos', () => {
  const tag = (label: string, open: number, overdue: number) => ({
    tag: ({ MAT: 'mat', EQP: 'eqp', MO: 'mo', SST: 'sst', Método: 'metodo' } as const)[label as 'MAT'] ?? null,
    label,
    open,
    overdue,
  });
  const tagged = (overdue: number, open: number, byTag: RestrictionsBlock['byTag']) => ({ overdue, open, byTag }) as RestrictionsBlock;
  const report = buildWeeklyReport({
    week: WEEK,
    today: '2026-11-28',
    current: {
      summary: buildWeeklySummary({
        week: WEEK,
        works: [
          { work: BRZ, lines: lines(9, 1) },
          { work: ATM, lines: lines(8, 2) },
        ],
      }),
      portfolio: portfolio([
        row(ATM, { restrictions: tagged(3, 12, [tag('MAT', 5, 2), tag('MO', 0, 0), tag('SST', 0, 0), tag('Método', 7, 1)]) }),
        row(BRZ, {
          restrictions: tagged(2, 4, [tag('MAT', 1, 0), tag('MO', 0, 0), tag('SST', 2, 1), tag('Método', 0, 0), tag('Sem etiqueta', 1, 1)]),
        }),
      ]),
      diary: {},
      stock: {},
    },
  });
  const prazo = section(report.sections, 'prazo');
  // As etiquetas zeradas ficam de fora da célula, para caber.
  assert.deepEqual(cells(prazo, 'Atmos')?.at(-1), {
    main: '3 vencidas',
    detail: 'de 12 em aberto: MAT 5 (2 vencidas), Método 7 (1 vencida)',
    tone: 'bad',
  });
  assert.deepEqual(cells(prazo, 'Brizz')?.at(-1), {
    main: '2 vencidas',
    detail: 'de 4 em aberto: MAT 1, SST 2 (1 vencida), Sem etiqueta 1 (1 vencida)',
    tone: 'bad',
  });
  assert.ok(report.attention.includes('5 restrições vencidas (MAT 2, SST 1, Método 1, Sem etiqueta 1); Atmos tem 3.'));
});

test('pontos de atenção na ordem da regra 9, até oito', () => {
  const report = buildWeeklyReport(sources());
  const current = currentWeek();
  assert.equal(report.attention.length, 8);
  assert.deepEqual(report.attention, [
    current.summary.attention[0],
    'Atmos não apurou a semana: 5 linhas sem Status; sem programação no curto prazo: Bioma.',
    'Atmos: 4,8 p.p. atrás no físico (IDP 0,89) e 6 tarefas atrasadas no médio prazo.',
    '6 restrições vencidas; Atmos tem 3.',
    '3 apontamentos de segurança abertos há mais de 7 dias (Atmos 2, Essenza 1); 1 com risco de morte em aberto (Atmos).',
    '2 checklists com não conformidade: Atmos e Brizz.',
    'Diário de obra: nenhum diário enviado ao Sienge na semana em Bioma; Atmos não enviou na quarta e na quinta.',
    'Estoque: 2 itens da obra Atmos abaixo do mínimo (Cimento e Areia).',
  ]);
  assert.match(report.attention[0], /^Essenza: PPC de 74%; principal causa, Falta de Mão de Obra/);
});

test('frase com os números dos cartões e assunto', () => {
  const report = buildWeeklyReport(sources());
  assert.equal(
    report.sentence,
    'Na semana de 23/11 a 27/11, 2 de 5 obras cumpriram tudo. O PPC das 3 obras apuradas foi de 80%, acima dos 78% da semana anterior. ' +
      'Atmos não apurou a semana. O físico está atrás do planejado em 3 de 4 obras, e há 6 restrições vencidas e 3 apontamentos de ' +
      'segurança abertos há mais de 7 dias.',
  );
  const card = (label: string) => report.cards.find(item => item.label === label)!;
  assert.ok(report.sentence.includes(`, ${card('Cumpriram tudo').value} obras cumpriram tudo`));
  assert.ok(report.sentence.includes(`foi de ${card('PPC das obras').value}`));
  assert.ok(report.sentence.includes(`em ${card('Físico atrás').value} obras`));
  assert.ok(report.sentence.includes(`há ${card('Restrições vencidas').value} restrições vencidas`));
  assert.ok(card('Segurança').detail.includes('3 há mais de 7 dias') && report.sentence.includes('e 3 apontamentos'));
  assert.equal(report.subject, 'Relatório da semana 23/11 a 27/11: 2 de 5 obras cumpriram tudo · PPC 80%');
});

test('frase e assunto no singular, sem PPC e com zeros', () => {
  const one = buildWeeklyReport({
    week: WEEK,
    today: '2026-11-28',
    current: {
      summary: buildWeeklySummary({ week: WEEK, works: [{ work: BRZ, lines: lines(10, 0) }] }),
      portfolio: portfolio([row(BRZ, { restrictions: restrictions(0, 2), safety: safety(1, 1, 0, 1, 1) })]),
      diary: {},
      stock: {},
    },
  });
  assert.equal(
    one.sentence,
    'Na semana de 23/11 a 27/11, 1 de 1 obra cumpriu tudo. O PPC da única obra apurada foi de 100%. ' +
      'Não há restrição vencida nem apontamento de segurança aberto há mais de 7 dias.',
  );
  assert.equal(one.subject, 'Relatório da semana 23/11 a 27/11: 1 de 1 obra cumpriu tudo · PPC 100%');
  assert.deepEqual(one.attention, []);

  const none = buildWeeklyReport({
    week: '2026-11-25', // qualquer dia da semana vira a segunda
    today: '2026-11-28',
    current: {
      summary: buildWeeklySummary({
        week: WEEK,
        works: [
          { work: BRZ, lines: [] },
          { work: TAU, lines: [] },
        ],
      }),
      portfolio: portfolio([]),
      diary: {},
      stock: {},
    },
  });
  assert.equal(none.week, WEEK);
  assert.equal(none.subject, 'Relatório da semana 23/11 a 27/11: 0 de 2 obras cumpriram tudo');
  assert.equal(none.sentence, 'Na semana de 23/11 a 27/11, 0 de 2 obras cumpriram tudo.');
  assert.deepEqual(none.attention, ['Sem programação no curto prazo: Brizz e Tauá.']);
});

test('formatos e link do PDF (só https)', () => {
  assert.equal(formatPp(-4.84), '−4,8 p.p.');
  assert.equal(formatPp(1.35), '+1,4 p.p.');
  assert.equal(formatPp(-0.04), '0,0 p.p.');
  assert.equal(
    weeklyPdfLink('https://planejamento.exemplo.com.br/qualquer', WEEK),
    'https://planejamento.exemplo.com.br/imprimir/dashboard-geral?escala=semana&periodo=2026-11-23',
  );
  assert.equal(weeklyPdfLink('http://localhost:3000', WEEK), undefined);
  assert.equal(weeklyPdfLink('', WEEK), undefined);
  assert.equal(weeklyPdfLink(undefined, WEEK), undefined);
  assert.equal(weeklyPdfLink('não é endereço', WEEK), undefined);
});

// ─── Suprimentos (cronograma de suprimentos, 15/12/2026, regra 15 do modelo) ───────────────────────

/** Uma contratação já calculada (a conta é testada nos testes do domínio `supply`); só os campos que o e-mail lê. */
const supplyRow = (over: Partial<SupplyRow> & Pick<SupplyRow, 'key' | 'workId' | 'situation'>): SupplyRow => ({
  workCode: 'TAU',
  workName: 'Tauá',
  itemId: 'aco',
  itemName: 'Aço CA-50',
  kind: 'mat',
  front: '',
  activities: [],
  missingActivities: [],
  hasDate: true,
  need: '2027-01-11',
  start: '2026-12-01',
  leadDays: 28,
  supplierConfirmed: true,
  daysToStart: 3,
  serviceStarted: false,
  step: 'nao_iniciada',
  together: [],
  ...over,
});
const supplyWork = (workId: string, name: string, code: string, inSchedule = true): SupplyWorkSummary => ({
  workId,
  code,
  name,
  lobAvailable: true,
  status: {
    workId,
    inSchedule,
    totalServices: 10,
    mappedServices: inSchedule ? 8 : 0,
    outsideServices: 0,
    unmappedServices: inSchedule ? 2 : 10,
    calendarMissing: false,
    missing: [],
    excluded: [],
  },
});
const contract = (step: SupplyRow['step'], responsible = 'Suprimentos', nextAction = 'Cotar com 3 fornecedores') => ({
  id: `k-${step}`,
  workId: 'tau',
  itemId: 'aco',
  front: '',
  step,
  responsible,
  nextAction,
  createdBy: 'u1',
  createdAt: '2026-12-01T10:00:00Z',
  updatedBy: 'u1',
  updatedAt: '2026-12-01T10:00:00Z',
});
const SUPPLY_ROWS: SupplyRow[] = [
  // Tauá: duas atrasadas (uma com a etapa vencida), uma de até 30 dias com "cotar junto", uma contratada, um serviço
  // iniciado (fora da conta), uma sem data e uma de mão de obra (fora: D8).
  supplyRow({ key: 'tau|aco|', workId: 'tau', situation: 'atrasada', start: '2026-11-20', daysToStart: -8 }),
  supplyRow({
    key: 'tau|grua|',
    workId: 'tau',
    itemId: 'grua',
    itemName: 'Grua',
    kind: 'eqp',
    situation: 'atrasada',
    step: 'cotacao',
    stepDue: '2026-11-25',
    start: '2026-11-02',
    contract: contract('cotacao'),
  }),
  supplyRow({
    key: 'tau|esq|Fachada',
    workId: 'tau',
    itemId: 'esq',
    itemName: 'Esquadrias',
    front: 'Fachada',
    situation: 'urgente',
    start: '2026-12-15',
    daysToStart: 17,
    together: [{ workId: 'brz', workCode: 'BRZ', workName: 'Brizz', start: '2027-01-10', front: '' }],
  }),
  supplyRow({ key: 'tau|conc|', workId: 'tau', itemId: 'conc', itemName: 'Concreto', situation: 'contratada', step: 'contratada' }),
  supplyRow({ key: 'tau|pis|', workId: 'tau', itemId: 'pis', itemName: 'Piso', situation: 'iniciado', serviceStarted: true }),
  supplyRow({
    key: 'tau|elev|',
    workId: 'tau',
    itemId: 'elev',
    itemName: 'Elevador',
    kind: 'eqp',
    situation: 'sem_data',
    hasDate: false,
    need: undefined,
    start: undefined,
    leadDays: undefined,
    daysToStart: undefined,
    missingActivities: [{ activityId: 'a-elev', activityName: 'Montagem do elevador' }],
  }),
  supplyRow({ key: 'tau|mo|', workId: 'tau', itemId: 'mo', itemName: 'Empreiteira de alvenaria', kind: 'mo', situation: 'urgente' }),
  // Brizz: uma programada com "cotar junto" de volta.
  supplyRow({
    key: 'brz|esq|',
    workId: 'brz',
    workCode: 'BRZ',
    workName: 'Brizz',
    itemId: 'esq',
    itemName: 'Esquadrias',
    situation: 'programada',
    start: '2027-01-10',
    daysToStart: 43,
    together: [{ workId: 'tau', workCode: 'TAU', workName: 'Tauá', start: '2026-12-15', front: 'Fachada' }],
  }),
];
const supplyResponse = (rows: SupplyRow[] = SUPPLY_ROWS): SupplyPortfolioResponse => ({
  available: true,
  today: '2026-11-28',
  catalog: { activities: [], items: [], recipe: [], overrides: [] },
  works: [supplyWork('tau', 'Tauá', 'TAU'), supplyWork('brz', 'Brizz', 'BRZ'), supplyWork('bio', 'Bioma', 'BIO', false)],
  rows,
  orphans: [],
  failedWorks: [],
  canEdit: false,
  people: {},
});

test('suprimentos: a aba sem filtro (material e equipamento, sem serviço iniciado); sem leitura ou sem a migração, nada', () => {
  const overview = supplyOverview(supplyResponse())!;
  assert.equal(overview.summary.total, 6, 'sem a mão de obra e sem o serviço iniciado');
  assert.equal(overview.summary.bySituation.atrasada, 2);
  assert.equal(overview.summary.bySituation.iniciado, 0);
  assert.equal(overview.summary.together, 2);
  assert.deepEqual(
    overview.summary.next.map(row => row.key),
    ['tau|grua|', 'tau|aco|', 'tau|esq|Fachada', 'brz|esq|'],
    'atrasadas, até 30 dias e programadas, por "começar até"; sem contratada nem sem data',
  );
  assert.equal(overview.worksInSchedule, 2);
  assert.deepEqual(overview.byWork('atrasada'), [{ name: 'Tauá', count: 2 }]);
  assert.equal(supplyOverview(undefined), undefined);
  assert.equal(supplyOverview({ available: false, message: 'sem migração' }), undefined);
});

test('seção "Suprimentos": uma linha por contratação, tons na situação, etapa com responsável, cotar junto e as notas', () => {
  const report = buildWeeklyReport(sources({ supply: supplyResponse() }));
  const suprimentos = section(report.sections, 'suprimentos')!;
  assert.equal(suprimentos.title, 'Suprimentos');
  assert.equal(suprimentos.note, 'próximas contratações, retrato de hoje');
  assert.deepEqual(suprimentos.columns, ['Começar até', 'Situação', 'Etapa', 'Cotar junto']);
  assert.deepEqual(
    suprimentos.rows.map(row => row.work),
    ['TAU · Grua', 'TAU · Aço CA-50', 'TAU · Esquadrias (Fachada)', 'BRZ · Esquadrias'],
  );
  assert.deepEqual(cells(suprimentos, 'TAU · Grua'), [
    { main: '02/11/2026', detail: 'necessidade 11/01/2027 · 28 d.u.' },
    { main: 'Atrasada', tone: 'bad', detail: 'etapa até 25/11/2026' },
    { main: 'Cotação', detail: 'Suprimentos · Cotar com 3 fornecedores' },
    { main: '—' },
  ]);
  assert.deepEqual(cells(suprimentos, 'TAU · Aço CA-50')?.[1], { main: 'Atrasada', tone: 'bad', detail: 'há 8 dias' });
  assert.deepEqual(cells(suprimentos, 'TAU · Esquadrias (Fachada)')?.slice(1), [
    { main: 'Começar em até 30 dias', tone: 'warn', detail: 'em 17 dias' },
    { main: 'Não iniciada' },
    { main: 'BRZ' },
  ]);
  assert.equal(
    suprimentos.footnotes[0],
    'Total: 6 contratações de material e equipamento em 2 obras do cronograma: 2 atrasadas, 1 a começar em até 30 dias, 1 programada, 1 contratada e 1 sem data.',
  );
  assert.equal(suprimentos.footnotes[1], 'Cotar junto: 2 contratações têm o mesmo insumo em outra obra com "começar até" a até 60 dias.');
  assert.equal(
    suprimentos.footnotes[2],
    'Sem data: 1 contratação (Tauá), por falta de atividade do macrofluxo padrão na Linha de Balanço.',
  );
  assert.match(suprimentos.footnotes.at(-1)!, /^"Começar até" = necessidade em obra/);
  // Vem depois dos controles (e das entradas de nota) e antes da SST (ordem do e-mail).
  const keys = report.sections.map(item => item.key);
  assert.ok(keys.indexOf('suprimentos') > keys.indexOf('controles'));
  assert.ok(keys.indexOf('suprimentos') < keys.indexOf('sst'));
  // Ponto de atenção: atrasadas e as de até 30 dias, com a obra.
  assert.ok(
    report.attention.includes('Suprimentos: 2 contratações atrasadas (Tauá); 1 a começar em até 30 dias (Tauá).'),
    report.attention.join('\n'),
  );
  // Sem leitura (ou sem a migração 0078) a parte some do e-mail, sem mexer no resto.
  for (const supply of [undefined, { available: false as const, message: 'Aplique a migração 0078.' }]) {
    const without = buildWeeklyReport(sources({ supply }));
    assert.equal(section(without.sections, 'suprimentos'), undefined);
    assert.ok(!without.attention.some(item => item.startsWith('Suprimentos')));
  }
  // Só contratada: a seção sai sem linhas, com as notas; nada atrasado nem de até 30 dias: sem ponto de atenção.
  const one = buildWeeklyReport(sources({ supply: supplyResponse([SUPPLY_ROWS[3]]) }));
  const only = section(one.sections, 'suprimentos')!;
  assert.deepEqual(only.rows, []);
  assert.match(only.footnotes[0], /^Total: 1 contratação de material e equipamento/);
  assert.ok(!one.attention.some(item => item.startsWith('Suprimentos')));
  // Nada no cronograma: a seção fica fora.
  assert.equal(section(buildWeeklyReport(sources({ supply: supplyResponse([]) })).sections, 'suprimentos'), undefined);
});

test('seção "Suprimentos": no máximo dez contratações, com "E mais N" nas notas', () => {
  const many = Array.from({ length: SUPPLY_REPORT_ROWS + 3 }, (_, index) =>
    supplyRow({ key: `tau|i${index}|`, workId: 'tau', itemId: `i${index}`, itemName: `Insumo ${index + 1}`, situation: 'programada' }),
  );
  const suprimentos = section(buildWeeklyReport(sources({ supply: supplyResponse(many) })).sections, 'suprimentos')!;
  assert.equal(suprimentos.rows.length, SUPPLY_REPORT_ROWS);
  assert.ok(suprimentos.footnotes.includes('E mais 3 contratações a fazer na aba Suprimentos do Dashboard geral.'));
});

test('e-mail: a seção de suprimentos sai inteira junto com as outras cinco (seis tabelas)', () => {
  const report = buildWeeklyReport(sources({ supply: supplyResponse() }));
  const email = renderWeeklyReport(report);
  assert.match(email.text, /SUPRIMENTOS \(próximas contratações, retrato de hoje\)/);
  assert.match(email.text, /- TAU · Grua: Começar até: 02\/11\/2026 \(necessidade 11\/01\/2027 · 28 d\.u\.\); Situação: Atrasada/);
  assert.match(email.html, /Suprimentos/);
  // A última tabela (uso do sistema) continua no e-mail: o teto de tabelas é seis.
  const uso = section(report.sections, 'uso');
  if (uso) assert.ok(email.text.includes(uso.title.toUpperCase()));
});
