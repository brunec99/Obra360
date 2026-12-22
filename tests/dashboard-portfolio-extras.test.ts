import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getPlanning } from '../src/application/use-cases/get-planning';
import { MockPlanningRepository } from '../src/infrastructure/repositories/mock/planning-repository';
import { createMockData } from '../src/mocks/planning';
import type { PortfolioModule, Segment } from '../src/modules/dashboard/model';
import { PORTFOLIO_MODULES } from '../src/modules/dashboard/model';
import { resolvePeriod, type PeriodContext } from '../src/modules/dashboard/period';
import type {
  ChecklistBlock,
  DashboardExtrasResponse,
  HeadcountBlock,
  LegalizationBlock,
  LobBlock,
  ProductionBlock,
  RestrictionsBlock,
  WorkdayCoverage,
} from '../src/modules/dashboard/extras/types';
import { aggregatePortfolio, KPIS_SHOWN } from '../src/modules/dashboard/portfolio/aggregate';
import { GLOBAL_TOOL_SPECS } from '../src/application/use-cases/agent-global-tools';
import { composePortfolio, portfolioRange, portfolioText } from '../src/modules/dashboard/portfolio/compose';
import { DETAIL_MAX_WORKS } from '../src/modules/dashboard/portfolio/portfolio-text';
import { extractRow, workState, type PortfolioWorkInput } from '../src/modules/dashboard/portfolio/extract';
import {
  cardOwnersOf,
  coverageTone,
  extraSources,
  extrasUrl,
  EXTRA_ROUTE_MODULES,
  missingText,
  restrictionTagsOf,
  servicesOf,
  type ExtrasState,
} from '../src/modules/dashboard/portfolio/extras';
import {
  CardOwnersList,
  CardTagsList,
  ChecklistRows,
  HeadcountRows,
  IdpRows,
  LegalizationRows,
  ProductionRows,
  RestrictionRows,
  ServicesTable,
} from '../src/modules/dashboard/portfolio/extras-charts';
import { parsePortfolioParams, portfolioSearchParams } from '../src/modules/dashboard/portfolio/params';
import { ComparisonTable, hasExtraColumns, sortRows } from '../src/modules/dashboard/portfolio/portfolio-charts';
import type { PortfolioRow, PortfolioWork } from '../src/modules/dashboard/portfolio/types';

/** Dashboard geral, quadros de 12/11/2026 (modelo aprovado "Dashboards completos e resumo semanal", regras 1 a
 * 11): Linha de Balanço e legalização, Quadro de Restrições, histograma, produtividade e checklist. Os blocos
 * chegam prontos da rota; aqui se confere o que o geral faz com eles. Os números são os do modelo (obras
 * fictícias Horizonte, Mirante, Jardins e Aurora, outubro de 2026, 22 dias úteis). */

const ctx: PeriodContext = { currentWeek: '2026-11-02', since: '2026-08-03', anchorWeek: '2026-10-26' };
const october = resolvePeriod({ scale: 'mes', key: '2026-10' }, ctx);
const ALL = new Set<PortfolioModule>(PORTFOLIO_MODULES.map(m => m.id));
const text = (segments: Segment[]) => segments.map(s => s.text).join('');
const work = (id: string, name: string, code: string): PortfolioWork => ({ id, name, code });
const horizonte = work('h', 'Horizonte', 'HRZ');
const mirante = work('m', 'Mirante', 'MRT');
const jardins = work('j', 'Jardins', 'JRD');
const aurora = work('a', 'Aurora', 'AUR');

const coverage = (launched: number, expected = 22, missing: string[] = []): WorkdayCoverage => ({
  expected,
  launched,
  missing,
  missingCount: expected - launched,
});
const headcount = (dailyAverage: number, launched: number, over: Partial<HeadcountBlock> = {}): HeadcountBlock => ({
  manDays: dailyAverage * launched,
  dailyAverage,
  peak: dailyAverage + 19,
  peakDay: '2026-10-21',
  contractorShare: 0.71,
  coverage: coverage(launched, 22, launched < 22 ? ['2026-10-29', '2026-10-30'].slice(0, 22 - launched) : []),
  lastDay: '2026-10-30',
  series: [],
  seriesGrain: 'semana',
  companies: [{ name: 'Alfa Estruturas', manDays: 440, daysPresent: 20, averagePresent: 22, peak: 30, own: false }],
  roles: [],
  notes: 0,
  ...over,
});
const production = (entries: number, measured: number, launched: number, over: Partial<ProductionBlock> = {}): ProductionBlock => ({
  entries,
  measured,
  pending: entries - measured,
  manDays: entries * 4,
  ...(entries ? { measuredShare: measured / entries } : {}),
  coverage: coverage(launched),
  services: [],
  professionals: entries * 3,
  helpers: entries,
  contractors: [],
  unmeasured: [],
  notes: 0,
  ...over,
});
/** Abertos e vencidos por etiqueta, na ordem do bloco: as cinco sempre, "Sem etiqueta" só quando passada. */
const tags = (
  counts: Partial<Record<'mat' | 'eqp' | 'mo' | 'sst' | 'metodo', [number, number]>>,
  untagged?: [number, number],
): RestrictionsBlock['byTag'] => [
  ...(['mat', 'eqp', 'mo', 'sst', 'metodo'] as const).map(tag => ({
    tag,
    label: { mat: 'MAT', eqp: 'EQP', mo: 'MO', sst: 'SST', metodo: 'Método' }[tag],
    open: counts[tag]?.[0] ?? 0,
    overdue: counts[tag]?.[1] ?? 0,
  })),
  ...(untagged ? [{ tag: null, label: 'Sem etiqueta', open: untagged[0], overdue: untagged[1] }] : []),
];
const restrictions = (open: number, overdue: number, over: Partial<RestrictionsBlock> = {}): RestrictionsBlock => ({
  asOf: '2026-10-31',
  open,
  byStatus: { todo: open - 2, doing: 1, paused: 1 },
  overdue,
  startOverdue: 3,
  doneInPeriod: 11,
  cancelledInPeriod: 0,
  createdInPeriod: 9,
  byResponsible: [],
  // Sem etiqueta informada, tudo em MAT (a quebra sempre soma os abertos e os vencidos).
  byTag: tags({ mat: [open, overdue] }),
  ...over,
});
const lob = (idp: number | undefined, over: Partial<LobBlock> = {}): LobBlock => ({
  status: idp === undefined ? 'no-measurement' : 'ok',
  ...(idp !== undefined ? { idp, real: 41, planned: 44, measurementDate: '2026-10-28', measurementNumber: 7 } : {}),
  weighting: 'cost',
  baselineName: 'LB março',
  ...over,
});
/** As durações de 02/12/2026: linha de base "LB março" com 24,5 meses e planejamento com 25,7. */
const DURATIONS: Partial<LobBlock> = {
  planDuration: { start: '2025-06-02', finish: '2027-07-22', months: 25.7 },
  baselineDuration: { name: 'LB março', start: '2025-06-02', finish: '2027-06-15', months: 24.5 },
};
const legalization: LegalizationBlock = {
  milestones: { done: 9, total: 31 },
  late: 2,
  tasks: { done: 20, total: 64 },
  next: { name: 'Vistoria do Corpo de Bombeiros', date: '2026-11-18' },
  deliveryDate: '2027-06-30',
  forecast: '2027-07-06',
  lateDays: 4,
};
const checklist = (pending: number, due: number, over: Partial<ChecklistBlock> = {}): ChecklistBlock => ({
  equipment: 14,
  due,
  pending,
  pendingList: pending
    ? [{ equipmentId: 'e2', modelId: 'm-dia', equipment: 'Betoneira 02', model: 'Betoneira diário', frequency: 'daily' }]
    : [],
  runsInPeriod: 96,
  runsWithNonConformity: 4,
  nonConformities: 6,
  ...over,
});

const hidden = { status: 'hidden' } as const;
const ready = <T>(data: T | undefined) => (data === undefined ? ({ status: 'absent' } as const) : ({ status: 'ready', data } as const));
interface Blocks {
  balance?: PortfolioRow['balance'];
  restrictions?: RestrictionsBlock;
  headcount?: HeadcountBlock;
  production?: ProductionBlock;
  checklist?: ChecklistBlock;
}
/** Uma linha só com os quadros novos (os de 04/11 e 06/11 ficam escondidos), pelo próprio `extractRow`. */
function row(w: PortfolioWork, blocks: Blocks): PortfolioRow {
  const input: PortfolioWorkInput = {
    work: w,
    commitments: [],
    teams: [],
    short: hidden,
    longTerm: hidden,
    wagons: hidden,
    medium: hidden,
    terminality: hidden,
    balance: ready(blocks.balance),
    restrictions: ready(blocks.restrictions),
    headcount: ready(blocks.headcount),
    production: ready(blocks.production),
    checklist: ready(blocks.checklist),
  };
  return extractRow(input, october);
}
/** As quatro obras da tabela "No Dashboard geral" do modelo. */
const rows = (): PortfolioRow[] => [
  row(horizonte, {
    headcount: headcount(84, 20),
    production: production(146, 91, 19, {
      services: [
        {
          key: 'alvenaria de vedacao',
          name: 'Alvenaria de vedação',
          unit: 'm²',
          quantity: 840,
          manDays: 100,
          perManDay: 8.4,
          measured: 20,
          best: 10,
          worst: 6,
        },
        {
          key: 'reboco interno',
          name: 'Reboco interno',
          unit: 'm²',
          quantity: 610,
          manDays: 50,
          perManDay: 12.2,
          measured: 9,
          best: 14,
          worst: 9,
        },
      ],
    }),
    restrictions: restrictions(23, 4, {
      byResponsible: [
        { name: 'Carla', open: 8, overdue: 3 },
        { name: 'Diego', open: 6, overdue: 1 },
      ],
      byTag: tags({ mat: [10, 2], mo: [6, 1], metodo: [4, 0] }, [3, 1]),
    }),
    balance: { lob: lob(0.93, DURATIONS), legalization },
    checklist: checklist(4, 21),
  }),
  row(mirante, {
    headcount: headcount(61, 22),
    production: production(50, 19, 12, {
      services: [
        {
          key: 'alvenaria de vedacao',
          name: 'ALVENARIA DE VEDAÇÃO',
          unit: 'm²',
          quantity: 300,
          manDays: 50,
          perManDay: 6,
          measured: 8,
          best: 7,
          worst: 5,
        },
        {
          key: 'reboco interno',
          name: 'Reboco interno',
          unit: 'm',
          quantity: 90,
          manDays: 30,
          perManDay: 3,
          measured: 4,
          best: 4,
          worst: 2,
        },
      ],
    }),
    restrictions: restrictions(5, 0),
    balance: { lob: lob(1.02) },
    checklist: checklist(0, 12),
  }),
  row(jardins, {
    headcount: headcount(47, 18),
    production: production(100, 71, 21),
    restrictions: restrictions(6, 1, { byResponsible: [{ name: 'CARLA', open: 2, overdue: 1 }], byTag: tags({ sst: [6, 1] }) }),
    checklist: checklist(1, 9),
  }),
  row(aurora, {
    headcount: headcount(112, 22),
    production: production(0, 0, 0),
    restrictions: restrictions(15, 7),
    balance: { lob: lob(0.81) },
  }),
];

test('faixas de "dias lançados": 90% ou mais em verde, 70% a 89% em âmbar, abaixo em vermelho', () => {
  assert.equal(coverageTone(coverage(22)), 'good');
  assert.equal(coverageTone(coverage(20)), 'good'); // 91%
  assert.equal(coverageTone(coverage(19)), 'warn'); // 86%
  assert.equal(coverageTone(coverage(16)), 'warn'); // 73%
  assert.equal(coverageTone(coverage(15)), 'bad'); // 68%
  assert.equal(coverageTone(coverage(0)), 'bad');
  // Período que ainda não teve dia útil: sem faixa.
  assert.equal(coverageTone(coverage(0, 0)), 'neutral');
  assert.equal(missingText(coverage(22)), 'nenhum dia útil sem lançamento');
  assert.equal(
    missingText({
      expected: 22,
      launched: 16,
      missing: ['2026-10-01', '2026-10-02', '2026-10-05', '2026-10-06', '2026-10-07'],
      missingCount: 6,
    }),
    'faltaram 01/10, 02/10, 05/10, 06/10 e mais 2',
  );
});

test('estado de cada quadro novo na obra: célula ausente esconde, sem dado vira "—", migração ausente explica', () => {
  const response: DashboardExtrasResponse = {
    range: { start: october.start, end: october.end, today: '2026-11-04' },
    works: [
      {
        workId: 'h',
        headcount: { kind: 'ready', data: headcount(84, 20) },
        production: { kind: 'absent' },
        restrictions: { kind: 'unavailable' },
        lob: { kind: 'error', message: 'Falhou.' },
        // sem `checklist`: a pessoa não tem o módulo
      },
    ],
  };
  const state: ExtrasState = { status: 'ready', data: response };
  const sources = extraSources({ state, entry: response.works[0], inPeriod: true, shown: ALL });
  assert.equal(sources.headcount.status, 'ready');
  assert.deepEqual(sources.production, { status: 'absent' });
  assert.deepEqual(sources.restrictions, { status: 'absent' });
  assert.match(sources.reasons.restricoes ?? '', /não está disponível neste ambiente/);
  assert.deepEqual(sources.balance, { status: 'error', message: 'Falhou.' });
  assert.deepEqual(sources.checklist, { status: 'hidden' });

  // A legalização vem do planejamento: o quadro existe mesmo com a Linha de Balanço falhando, negada ou sem blocos.
  const withLegalization = extraSources({ state, entry: response.works[0], inPeriod: true, shown: ALL, legalization });
  assert.deepEqual(withLegalization.balance, { status: 'ready', data: { legalization } });
  const noBlocks = extraSources({
    state,
    entry: { workId: 'h', lob: { kind: 'ready', data: lob(undefined, { status: 'no-blocks' }) } },
    inPeriod: true,
    shown: ALL,
  });
  assert.deepEqual(noBlocks.balance, { status: 'absent' });
  const denied = extraSources({ state: { status: 'absent' }, inPeriod: true, shown: ALL, legalization });
  assert.deepEqual(denied.balance, { status: 'ready', data: { legalization } });
  assert.deepEqual(denied.headcount, { status: 'hidden' });

  // Carregando, erro da rota, obra fora do período e quadro desmarcado.
  assert.deepEqual(extraSources({ state: { status: 'loading' }, inPeriod: true, shown: ALL, legalization }).balance, { status: 'loading' });
  assert.deepEqual(extraSources({ state: { status: 'error', message: 'Fora do ar.' }, inPeriod: true, shown: ALL }).headcount, {
    status: 'error',
    message: 'Fora do ar.',
  });
  assert.deepEqual(extraSources({ state, entry: response.works[0], inPeriod: false, shown: ALL }).headcount, { status: 'absent' });
  assert.deepEqual(extraSources({ state, entry: response.works[0], inPeriod: true, shown: new Set(['curto-prazo']) }).headcount, {
    status: 'hidden',
  });
  // A rota não devolveu a obra: sem dado.
  assert.deepEqual(extraSources({ state, inPeriod: true, shown: ALL }).headcount, { status: 'absent' });
  assert.deepEqual(EXTRA_ROUTE_MODULES, [
    'balanco',
    'custo',
    'controle-custos',
    'restricoes',
    'histograma',
    'presenca',
    'produtividade',
    'diario',
    'checklist',
  ]);
  assert.equal(extrasUrl(october), '/api/dashboard/extras?de=2026-10-05&ate=2026-10-31');
});

test('totais: efetivo somado, dias lançados Σ/Σ, parcela medida ponderada pelas linhas, IDP não se soma', () => {
  const data = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  const t = data.totals;
  assert.equal(t.headcount.works, 4);
  assert.equal(t.headcount.dailyAverage, 304);
  assert.deepEqual([t.headcount.launched, t.headcount.expected], [82, 88]);
  assert.equal(t.headcount.worksComplete, 2);
  assert.deepEqual([t.production.launched, t.production.expected], [52, 88]);
  // 181 medidas de 296 linhas = 61%, e não a média dos percentuais das obras.
  assert.equal(Math.round(t.production.measuredShare! * 100), 61);
  assert.equal(t.production.entries, 296);
  assert.deepEqual([t.restrictions.open, t.restrictions.overdue, t.restrictions.overdueWorks], [49, 12, 3]);
  // Etiquetas (01/12/2026): somadas entre as obras, as cinco sempre e "Sem etiqueta" porque Horizonte tem; cada
  // etiqueta com as obras que têm card aberto nela, da que tem mais vencidos para a que tem menos.
  assert.deepEqual(
    t.restrictions.byTag.map(item => [
      item.label,
      item.open,
      item.overdue,
      item.byWork.map(cell => `${cell.work.code} ${cell.overdue}/${cell.open}`),
    ]),
    [
      ['MAT', 30, 9, ['AUR 7/15', 'HRZ 2/10', 'MRT 0/5']],
      ['EQP', 0, 0, []],
      ['MO', 6, 1, ['HRZ 1/6']],
      ['SST', 6, 1, ['JRD 1/6']],
      ['Método', 4, 0, ['HRZ 0/4']],
      ['Sem etiqueta', 3, 1, ['HRZ 1/3']],
    ],
  );
  assert.equal(
    t.restrictions.byTag.reduce((total, item) => total + item.open, 0),
    t.restrictions.open,
  );
  // Sem card antigo em nenhuma obra, "Sem etiqueta" some; sem obra com o quadro, nada.
  const tagged = rows().map(r =>
    r.work.id === horizonte.id ? { ...r, restrictions: { ...r.restrictions!, byTag: tags({ mat: [10, 2] }) } } : r,
  );
  assert.deepEqual(
    restrictionTagsOf(tagged).map(item => item.label),
    ['MAT', 'EQP', 'MO', 'SST', 'Método'],
  );
  assert.deepEqual(restrictionTagsOf(rows().map(r => ({ ...r, restrictions: undefined }))), []);
  // Bloco antigo (sem a quebra) não soma, mas as cinco etiquetas aparecem zeradas.
  const old = rows().map(r => ({
    ...r,
    ...(r.restrictions ? { restrictions: { ...r.restrictions, byTag: undefined } as unknown as RestrictionsBlock } : {}),
  }));
  assert.deepEqual(
    restrictionTagsOf(old).map(item => [item.label, item.open]),
    [
      ['MAT', 0],
      ['EQP', 0],
      ['MO', 0],
      ['SST', 0],
      ['Método', 0],
    ],
  );
  assert.deepEqual([t.balance.withIdp, t.balance.behind, t.balance.worst?.work.code], [3, 2, 'AUR']);
  assert.deepEqual([t.balance.legalizationWorks, t.balance.legalizationLate], [1, 2]);
  assert.deepEqual([t.checklist.works, t.checklist.pending, t.checklist.due, t.checklist.pendingWorks], [3, 5, 42, 2]);
  // Sem dado do módulo: a obra aparece na nota embaixo do quadro.
  assert.deepEqual(
    data.noData.checklist.map(w => w.code),
    ['AUR'],
  );
  assert.deepEqual(
    data.noData.balanco.map(w => w.code),
    ['JRD'],
  );
  assert.equal(data.rows.find(r => r.work.id === 'a')!.status.checklist.kind, 'absent');
});

test('cartões e frase (regra 9): "Efetivo médio" e "Cards vencidos", até nove cartões', () => {
  const data = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  assert.equal(KPIS_SHOWN, 9);
  const crew = data.kpis.find(k => k.label === 'Efetivo médio')!;
  assert.equal(crew.value, '304');
  assert.equal(crew.module, 'histograma');
  assert.match(crew.hint, /somando 4 obras · 2 de 4 lançaram todos os dias úteis/);
  assert.deepEqual(crew.tag, { text: '82/88 dias', tone: 'warn' });
  const cards = data.kpis.find(k => k.label === 'Cards vencidos')!;
  assert.equal(cards.value, '12');
  assert.equal(cards.tone, 'bad');
  assert.match(cards.hint, /Em 3 de 4 obras · 49 em aberto, em 31\/10/);
  assert.match(
    text(data.sentence),
    /O efetivo médio somou 304 pessoas por dia útil em 4 obras, com o histograma lançado em 82 de 88 dias úteis\./,
  );

  // Quadro desmarcado: sem cartão e sem oração.
  const without = aggregatePortfolio({ period: october, rows: rows(), shown: new Set<PortfolioModule>(['produtividade']) });
  assert.equal(without.kpis.length, 0);
  assert.doesNotMatch(text(without.sentence), /efetivo/);
});

test('estado da obra: cards vencidos e dias lançados abaixo de 70% pedem atenção; quem não usa o módulo não é puxado', () => {
  assert.equal(workState({ headcount: headcount(84, 20), production: production(10, 5, 20) }).state, 'good');
  assert.equal(workState({ restrictions: restrictions(5, 1) }).state, 'warn');
  assert.equal(workState({ headcount: headcount(84, 15) }).state, 'warn');
  assert.equal(workState({ production: production(0, 0, 0) }).state, 'warn');
  // 16 de 22 = 73%: âmbar na célula, mas não puxa o estado.
  assert.equal(workState({ headcount: headcount(84, 16) }).state, 'good');
  assert.equal(workState({}).state, 'neutral');
  const list = rows();
  assert.equal(list.find(r => r.work.id === 'm')!.stateLabel, 'Atenção'); // produtividade 12/22
  assert.equal(list.find(r => r.work.id === 'a')!.stateLabel, 'Atenção'); // cards vencidos e produtividade 0/22
});

test('serviços medidos em mais de uma obra: mesmo nome sem acento e mesma unidade (regra 5)', () => {
  const services = servicesOf(rows());
  // Reboco interno está em m² numa obra e em m na outra: não pareia.
  assert.deepEqual(
    services.rows.map(r => [r.name, r.unit]),
    [['Alvenaria de vedação', 'm²']],
  );
  const alvenaria = services.rows[0];
  assert.equal(alvenaria.manDays, 150);
  assert.equal(alvenaria.perManDay, 1140 / 150);
  assert.deepEqual(
    services.works.map(w => w.code),
    ['HRZ', 'MRT'],
  );
  assert.equal(alvenaria.byWork.h.perManDay, 8.4);
});

test('responsáveis com mais cards vencidos, somando as obras pelo nome sem caixa', () => {
  const owners = cardOwnersOf(rows());
  assert.deepEqual(
    owners.rows.map(r => [r.name, r.overdue, r.open, r.byWork.map(c => `${c.work.code} ${c.overdue}/${c.open}`).join(' · ')]),
    [
      ['Carla', 4, 10, 'HRZ 3/8 · JRD 1/2'],
      ['Diego', 1, 6, 'HRZ 1/6'],
    ],
  );
});

test('URL: "quadros" aceita os onze módulos', () => {
  const parsed = parsePortfolioParams({ quadros: 'histograma,balanco,checklist,xyz,produtividade,restricoes' });
  assert.deepEqual([...(parsed.modules ?? [])], ['histograma', 'balanco', 'checklist', 'produtividade', 'restricoes']);
  assert.equal(portfolioSearchParams(parsed).get('quadros'), 'histograma,balanco,checklist,produtividade,restricoes');
});

const render = (element: ReturnType<typeof createElement>) => renderToStaticMarkup(element);

test('comparativo: as sete colunas novas na tela; no papel, a segunda tabela só com elas', () => {
  const data = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  const modules = new Set<PortfolioModule>(EXTRA_ROUTE_MODULES);
  assert.ok(hasExtraColumns(modules));
  assert.ok(!hasExtraColumns(new Set<PortfolioModule>(['curto-prazo', 'seguranca'])));

  const screen = render(createElement(ComparisonTable, { data, modules, variant: 'screen' }));
  for (const label of ['Efetivo médio', 'Dias lançados', 'Prod. medida', 'Cards vencidos', 'IDP', 'Vencidos'])
    assert.ok(screen.includes(label), label);
  // Horizonte: 20/22 em verde, 19/22 em âmbar, 62% medido, 4 cards vencidos, IDP 0,93 atenção, 4 checklists.
  assert.match(screen, /dsh-tag good[^>]*>20\/22/);
  assert.match(screen, /dsh-tag warn[^>]*>19\/22/);
  assert.match(screen, /dsh-tag bad[^>]*>0\/22/);
  assert.match(screen, /62%/);
  assert.match(screen, /dsh-tag warn[^>]*>0,93/);
  assert.match(screen, /dsh-tag bad[^>]*>0,81/);
  assert.match(screen, /dsh-tag good[^>]*>1,02/);
  // Sempre cor e texto: a faixa vai escrita para o leitor de tela.
  assert.match(screen, /\(faltam dias\)/);
  assert.match(screen, /\(atenção\)/);
  // Linha "Todas": 304, 82/88, 52/88, 61%, 12 de 49.
  assert.match(screen, /Consolidado/);
  assert.match(screen, />304</);
  assert.match(screen, /82\/88/);
  assert.match(screen, /52\/88/);
  assert.match(screen, /61%/);
  // "—" com o motivo onde a obra não usa o módulo.
  assert.match(screen, /A obra não tem equipamento no checklist\./);

  const paperBase = render(createElement(ComparisonTable, { data, modules, variant: 'paper', subset: 'base' }));
  assert.ok(!paperBase.includes('Efetivo médio'));
  assert.ok(paperBase.includes('Estado'));
  const paperExtras = render(createElement(ComparisonTable, { data, modules, variant: 'paper', subset: 'extras' }));
  assert.ok(paperExtras.includes('Efetivo médio') && paperExtras.includes('Cards vencidos'));
  assert.ok(!paperExtras.includes('Estado'));
  assert.ok(paperExtras.includes('Horizonte'));
});

test('quadros por módulo renderizam com os números de exemplo', () => {
  const data = aggregatePortfolio({ period: october, rows: rows(), shown: ALL });
  const t = data.totals;

  const crew = render(createElement(HeadcountRows, { rows: data.rows, total: t.headcount }));
  assert.match(crew, /Horizonte/);
  assert.match(crew, /<b>84<\/b> por dia/);
  assert.match(crew, /71% empreit\./);
  assert.match(crew, /20\/22 dias · em dia/);
  assert.match(crew, /18\/22 dias · faltam dias/);
  assert.match(crew, /faltaram 29\/10, 30\/10/);
  assert.match(crew, /<b>304<\/b> por dia/);
  assert.match(crew, /empreiteiros/);

  const prod = render(createElement(ProductionRows, { rows: data.rows, total: t.production }));
  assert.match(prod, /<b>62%<\/b> medido · 146 lanç\./);
  assert.match(prod, /nenhum lançamento no período/);
  assert.match(prod, /0\/22 dias · abaixo de 70%/);
  assert.match(prod, /<b>61%<\/b> medido · 296 lanç\./);

  const services = render(createElement(ServicesTable, { services: data.services }));
  assert.match(services, /Alvenaria de vedação/);
  assert.match(services, /m²\/Hd/);
  assert.match(services, /8,4/);
  assert.match(services, /6,0/);
  assert.match(services, /7,6/);
  assert.match(render(createElement(ServicesTable, { services: { works: [], rows: [] } })), /Nenhum serviço medido em mais de uma obra/);

  const cards = render(createElement(RestrictionRows, { rows: data.rows, total: t.restrictions }));
  assert.match(cards, /23 cards em aberto/);
  assert.match(cards, /<b>4<\/b> vencidos/);
  assert.match(cards, /<b>3<\/b> começo atrasado/);
  assert.match(cards, /11 concluídos, 9 criados/);
  assert.match(cards, /<b>12<\/b> vencidos/);
  // A linha "Por etiqueta" de cada obra e de "Todas" (01/12/2026): abertos e, em vermelho, os vencidos.
  assert.match(cards, /Por etiqueta: <span title="Material">MAT <b>10<\/b><span class="t-bad"> \(2 venc\.\)<\/span><\/span>/);
  assert.match(cards, / · <span class="muted">Sem etiqueta <b>3<\/b><span class="t-bad"> \(1 venc\.\)<\/span><\/span>/);
  assert.match(cards, / · <span title="Segurança do trabalho">SST <b>0<\/b><\/span>/);
  assert.match(cards, /title="Material">MAT <b>30<\/b><span class="t-bad"> \(9 venc\.\)/);
  assert.equal(cards.match(/Por etiqueta:/g)?.length, 5);
  assert.doesNotMatch(cards, /grid-template-columns/);
  // Em duas colunas (PDF com muitas obras), "Todas" ocupa a largura inteira.
  const twoColumns = render(createElement(RestrictionRows, { rows: data.rows, total: t.restrictions, columns: 2 }));
  assert.match(twoColumns, /class="pf-rows" style="grid-template-columns:repeat\(2, minmax\(0, 1fr\)\);column-gap:24px"/);
  assert.match(twoColumns, /class="pf-rowx total" style="grid-column:1 \/ -1"/);
  const owners = render(createElement(CardOwnersList, { owners: data.cardOwners }));
  assert.match(owners, /Carla/);
  assert.match(owners, /HRZ 3\/8 · JRD 1\/2/);
  const byTag = render(createElement(CardTagsList, { tags: t.restrictions.byTag }));
  assert.match(byTag, /title="Material">MAT<\/span><span class="num">30<\/span><span class="num t-bad">9<\/span>/);
  assert.match(byTag, /AUR 7\/15 · HRZ 2\/10 · MRT 0\/5/);
  assert.match(byTag, />Método<\/span><span class="num">4<\/span><span class="num t-good">0<\/span>/);
  assert.match(byTag, /class="txt muted"[^>]*>Sem etiqueta</);
  assert.match(render(createElement(CardTagsList, { tags: [] })), /Nenhuma obra com cards no Quadro de Restrições/);

  const idp = render(createElement(IdpRows, { rows: data.rows }));
  assert.match(idp, /<b>41%<\/b> × 44%/);
  assert.match(idp, /IDP 0,93 · atenção/);
  assert.match(idp, /IDP 0,81 · atrasado/);
  assert.match(idp, /IDP 1,02 · em dia/);
  assert.match(idp, /peso por custo/);
  assert.doesNotMatch(idp, /R\$/);
  // 02/12/2026: as durações na linha de baixo, depois da medição; o nome da linha de base vem nelas e não se repete. A
  // resposta antiga, sem as durações, continua com a linha de antes.
  assert.match(
    idp,
    /<span class="sub2">Medição 7 de 28\/10\/2026 · Duração da linha de base 24,5 meses \(“LB março”\) · planejamento 25,7 meses \(\+1,2 mês\)<\/span>/,
  );
  assert.equal(idp.match(/Duração da linha de base/g)?.length, 2, 'na linha e na dica, só na obra que tem');
  assert.match(idp, /title="[^"]*\nDuração da linha de base 24,5 meses/);
  assert.match(idp, /<span class="sub2">Medição 7 de 28\/10\/2026 · linha de base LB março<\/span>/);
  // Sem linha de base manual (22/12/2026, regra do usuário): sem IDP, com o motivo, e a duração do planejamento.
  const noBaseline = render(
    createElement(IdpRows, {
      rows: [
        {
          ...data.rows[0],
          balance: { lob: lob(undefined, { status: 'no-baseline', baselineName: undefined, planDuration: DURATIONS.planDuration }) },
        },
      ],
    }),
  );
  assert.match(noBaseline, /<span class="muted">sem linha de base: sem IDP<\/span>/);
  assert.match(noBaseline, /class="sub2">Duração do planejamento 25,7 meses \(sem linha de base\)</);
  assert.doesNotMatch(noBaseline, /cronograma atual|IDP \d/);
  // Obra ainda sem medição fechada: a duração aparece do mesmo jeito.
  const waiting = render(
    createElement(IdpRows, {
      rows: [{ ...data.rows[0], balance: { lob: lob(undefined, { planDuration: DURATIONS.planDuration }) } }],
    }),
  );
  assert.match(waiting, /sem medição fechada até o fim do período/);
  assert.match(waiting, /class="sub2">Duração do planejamento 25,7 meses \(sem linha de base\)</);
  const legal = render(createElement(LegalizationRows, { rows: data.rows }));
  assert.match(legal, /9\/31/);
  assert.match(legal, /<b>2<\/b> atrasadas/);
  assert.match(legal, /Próximo marco: Vistoria do Corpo de Bombeiros, 18\/11/);

  const check = render(createElement(ChecklistRows, { rows: data.rows, total: t.checklist }));
  assert.match(check, /14 equipamentos/);
  assert.match(check, /17\/21/);
  assert.match(check, /<b>4<\/b> vencidos/);
  assert.match(check, /<b>6<\/b> NC/);
  assert.match(check, /vencidos hoje: Betoneira 02 \(diário\) e mais 3/);
  assert.match(check, /<b>5<\/b> vencidos/);
  // Papel (o padrão): nada é link. Tela (09/12/2026, pedido da equipe de SST): o vermelho da obra abre a aba 4.2 dela
  // e cada checklist vencido abre o preenchimento, com os ids do equipamento e do modelo.
  assert.doesNotMatch(check, /<a /);
  const live = render(createElement(ChecklistRows, { rows: data.rows, total: t.checklist, variant: 'screen' }));
  assert.match(live, /<a [^>]*href="\/obras\/[a-z]\/checklist"[^>]*><b>4<\/b> vencidos<\/a>/);
  assert.match(live, /<a [^>]*href="\/obras\/[a-z]\/checklist\?preencher=e2&amp;checklist=m-dia"[^>]*>Betoneira 02 \(diário\)<\/a>/);
  assert.match(live, /vencidos hoje: <a [^>]*>Betoneira 02 \(diário\)<\/a> e <a [^>]*href="\/obras\/[a-z]\/checklist"[^>]*>mais 3<\/a>/);
  assert.match(live, /clique no vermelho para abrir a aba 4\.2 da obra/);
  // A linha "Todas" soma as obras e não aponta para nenhuma: segue sem link.
  assert.match(live, /<span class="t-bad"><b>5<\/b> vencidos<\/span>/);

  // Nenhuma obra com o módulo: o quadro diz isso em vez de ficar vazio.
  assert.match(render(createElement(HeadcountRows, { rows: [], total: t.headcount })), /Nenhuma obra com lançamento no histograma/);
  assert.match(render(createElement(ChecklistRows, { rows: [], total: t.checklist })), /Nenhuma obra com equipamento no checklist/);
});

test('IDP sobre o previsto (12/12/2026): na linha, na dica e no texto da Claudia; cor, ordem e pior IDP seguem a linha de base', () => {
  // Horizonte, com linha de base: 41% ÷ 44% = 0,93 pela linha de base e 41% ÷ 39,8% = 1,03 pelo cronograma atual.
  // Mirante: IDP 1,02 pela linha de base e 0,50 sobre o previsto, abaixo de todos os IDPs, para provar que o segundo
  // índice não entra no pior IDP, nas obras atrasadas nem na ordenação. Aurora fica sem o segundo índice (o cronograma
  // atual não previa nada até a data; desde 22/12/2026 todo IDP tem linha de base).
  const list = rows().map(r =>
    r.work.id === 'h'
      ? { ...r, balance: { ...r.balance!, lob: { ...r.balance!.lob!, current: 39.8, idpCurrent: 41 / 39.8 } } }
      : r.work.id === 'm'
        ? { ...r, balance: { ...r.balance!, lob: { ...r.balance!.lob!, current: 82, idpCurrent: 0.5 } } }
        : r,
  );
  const data = aggregatePortfolio({ period: october, rows: list, shown: ALL });
  assert.deepEqual([data.totals.balance.withIdp, data.totals.balance.behind, data.totals.balance.worst?.work.code], [3, 2, 'AUR']);
  assert.deepEqual(
    sortRows(data.rows, { column: 'idp', dir: 1 }).map(r => r.work.code),
    ['AUR', 'HRZ', 'MRT', 'JRD'],
  );

  const idp = render(createElement(IdpRows, { rows: data.rows }));
  assert.match(
    idp,
    /<span class="sub2">Medição 7 de 28\/10\/2026 · IDP sobre o previsto 1,03 · Duração da linha de base 24,5 meses \(“LB março”\)/,
  );
  assert.match(
    idp,
    /title="Horizonte[^"]*\nIDP sobre o previsto 1,03 · em dia: real 41% × previsto 40% \(real ÷ previsto pelo cronograma atual/,
  );
  // A etiqueta colorida continua sendo a do IDP da linha de base.
  assert.match(idp, /dsh-tag warn">IDP 0,93 · atenção/);
  assert.match(idp, /dsh-tag good">IDP 1,02 · em dia/);
  assert.match(idp, /IDP sobre o previsto 0,50/);
  assert.match(idp, /IDP sobre o previsto: real ÷ previsto pelo cronograma atual, na mesma data e no mesmo peso/);
  // Aurora, sem o segundo índice: a medição e a linha de base, como antes.
  assert.match(idp, /<span class="sub2">Medição 7 de 28\/10\/2026 · linha de base LB março<\/span>/);
  // Nenhuma obra com o segundo índice: a legenda não o explica.
  assert.doesNotMatch(render(createElement(IdpRows, { rows: rows() })), /sobre o previsto/);

  // Comparativo: a coluna IDP mostra só o IDP; o segundo índice vai na dica e no texto do leitor de tela.
  const table = render(createElement(ComparisonTable, { data, modules: new Set<PortfolioModule>(EXTRA_ROUTE_MODULES), variant: 'screen' }));
  assert.match(
    table,
    /class="dsh-tag warn" title="IDP 0,93 · atenção\nReal 41% × planejado 44%\nIDP sobre o previsto 1,03 · em dia \(real 41% × previsto 40% pelo cronograma atual\)/,
  );
  assert.match(table, /<span class="sr-only"> \(atenção; IDP sobre o previsto 1,03 · em dia\)<\/span>/);
  assert.match(table, /<span class="sr-only"> \(atrasado\)<\/span>/);

  // Texto da Claudia: logo depois do IDP; na versão curta, sem o real × previsto.
  const said = portfolioText(data);
  assert.match(
    said,
    /IDP 0,93 \(atenção\), real × plan\. 41% × 44%, medição de 28\/10\/2026, peso por custo; IDP sobre o previsto 1,03 \(em dia\), real × previsto 41% × 40%; duração da linha de base/,
  );
  assert.match(said, /IDP 1,02 \(em dia\)[^\n;]*; IDP sobre o previsto 0,50 \(atrasado\), real × previsto 41% × 82%/);
  assert.match(said, /IDP 0,81 \(atrasado\)[^\n;]*(;|\n)(?! IDP sobre)/);
  assert.equal(said.match(/IDP sobre o previsto/g)?.length, 2);
  const short = portfolioText(data, said.length - 1);
  assert.match(short, /IDP 0,93 \(atenção\)[^\n;]*; IDP sobre o previsto 1,03 \(em dia\); planejamento 25,7 meses/);
});

test('servidor (Claudia): composePortfolio com a resposta da rota dos quadros novos, e o texto', async () => {
  const planning = await getPlanning(new MockPlanningRepository(createMockData()), '2026-11-04');
  const works = planning.data.works;
  const access = { developer: true, modules: [] as string[] };
  const range = portfolioRange({ planning, works });
  assert.ok(range && range.start <= range.end && range.today === '2026-11-04');
  const extras: DashboardExtrasResponse = {
    range: range!,
    works: works.map((w, index) => ({
      workId: w.id,
      headcount: index === 0 ? { kind: 'ready', data: headcount(84, 20) } : { kind: 'absent' },
      production: index === 0 ? { kind: 'ready', data: production(146, 91, 19) } : { kind: 'absent' },
      restrictions: index === 0 ? { kind: 'ready', data: restrictions(23, 4) } : { kind: 'absent' },
      lob: index === 0 ? { kind: 'ready', data: lob(0.93, DURATIONS) } : { kind: 'absent' },
      checklist: index === 0 ? { kind: 'ready', data: checklist(4, 21) } : { kind: 'absent' },
    })),
  };
  const composed = composePortfolio({ planning, works, extras, ...access });
  const first = composed.rows.find(r => r.work.id === works[0].id)!;
  assert.equal(first.headcount?.dailyAverage, 84);
  assert.equal(first.balance?.lob?.idp, 0.93);
  assert.equal(first.status.checklist.kind, 'ready');
  assert.equal(composed.totals.restrictions.overdue, 4);
  const said = portfolioText(composed);
  assert.match(said, /Histograma: efetivo médio 84 por dia útil, dias lançados 20\/22/);
  assert.match(said, /Produtividade: dias lançados 19\/22, produção medida 62%/);
  // 23/11/2026: a data do último lançamento sai no texto (a Claudia respondia que não tinha esse dado).
  assert.match(said, /Histograma: [^·]*último lançamento em 30\/10\/2026/);
  assert.match(said, /Quadro de Restrições: em aberto 23, vencidos 4, começo atrasado 3/);
  // 01/12/2026: os cards por etiqueta somando as obras, com os vencidos e, na versão completa, cada obra.
  assert.match(said, /Cards em aberto por etiqueta no Quadro de Restrições, somando as obras/);
  assert.match(said, new RegExp(`- MAT: 23 em aberto, 4 vencidos \\(${works[0].code || works[0].name} 4/23\\)`));
  assert.match(said, /- SST: 0 em aberto, 0 vencidos\n/);
  assert.doesNotMatch(said, /- Sem etiqueta:/);
  assert.match(said, /IDP 0,93 \(atenção\)/);
  // 02/12/2026: as durações na mesma linha da Linha de Balanço, depois do IDP.
  assert.match(
    said,
    /IDP 0,93 \(atenção\)[^\n;]*; duração da linha de base 24,5 meses \(“LB março”\) · planejamento 25,7 meses \(\+1,2 mês\)/,
  );
  // Na versão curta (texto acima do limite), só o planejamento contra a linha de base.
  const short = portfolioText(composed, said.length - 1);
  assert.match(short, /IDP 0,93 \(atenção\)[^\n;]*; planejamento 25,7 meses \(\+1,2 mês vs linha de base\)/);
  assert.doesNotMatch(short, /duração da linha de base/);
  assert.match(said, /Checklist de equipamentos: vencidos hoje 4 de 21 \(17 em dia\)/);
  assert.doesNotMatch(said, /R\$/);

  // 23/11/2026: com até três obras, cada obra traz o detalhe que os blocos já têm; com mais, não.
  const one = portfolioText({ ...composed, rows: [first] });
  assert.match(one, /empresas com mais homens-dia: Alfa Estruturas 440 Hd \(média de 22 nos dias em que esteve\)/);
  assert.match(one, /faltam hoje \(1 de 4\): Betoneira 02 — Diário · Betoneira diário/);
  assert.match(one, /por coluna: A fazer 21, Fazendo 1, Pausado 1/);
  // 09/12/2026 (central de compras, regra 12): EQP entrou nas etiquetas, entre MAT e MO, na ordem de PENDING_TAGS.
  assert.match(one, /por etiqueta, em aberto \(vencidos\): MAT 23 \(4\); EQP 0 \(0\); MO 0 \(0\); SST 0 \(0\); Método 0 \(0\)/);
  assert.match(one, /MAT = material, EQP = equipamento comprado ou locado, MO = mão de obra/);
  // A dica de "Cards vencidos" diz também os "começo atrasado" (regra 14 do modelo da central de compras).
  assert.match(one, /Cards vencidos: 4 — Em 1 de 1 obra · 23 em aberto, em 07\/11 · 3 com o começo atrasado \(Atrasada no quadro\)/);
  // A descrição da ferramenta pode citar as etiquetas com ou sem EQP (o texto da Claudia é de outra frente de trabalho).
  assert.match(
    GLOBAL_TOOL_SPECS.find(spec => spec.name === 'panorama_obras')!.description,
    /por etiqueta \(MAT, (EQP, )?MO, SST, Método\)/,
  );
  assert.doesNotMatch(one, /R\$/);
  assert.ok(GLOBAL_TOOL_SPECS.find(spec => spec.name === 'panorama_obras')!.description.includes(`Com até ${DETAIL_MAX_WORKS} obras`));
  const four = portfolioText({ ...composed, rows: [first, first, first, first] });
  assert.doesNotMatch(four, /empresas com mais homens-dia|faltam hoje|por coluna|por etiqueta, em aberto/);
  assert.match(four, /último lançamento em 30\/10\/2026/);

  // Leitura falhou: os cinco quadros ficam indisponíveis, com a mensagem; sem leitura, somem.
  const failed = composePortfolio({ planning, works, extras: { error: 'Fora do ar.' }, ...access });
  assert.deepEqual(
    failed.unavailable.filter(item => EXTRA_ROUTE_MODULES.includes(item.module)).map(item => item.message),
    EXTRA_ROUTE_MODULES.map(() => 'Fora do ar.'),
  );
  const none = composePortfolio({ planning, works, ...access });
  assert.ok(none.rows.every(r => r.status.histograma.kind === 'hidden' && !r.headcount));
});
