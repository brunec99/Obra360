import test from 'node:test';
import assert from 'node:assert/strict';
import type { LobActivity, LobData, LobMeasurement, LobMeasurementItem } from '../src/domain/lob';
import { buildWeeklyReport } from '../src/domain/weekly-report';
import { buildWeeklySummary } from '../src/domain/weekly-summary';
import { milestonesLegendParts, milestoneCountsText } from '../src/modules/dashboard/extras/lob-milestones';
import { buildLobBlock } from '../src/modules/dashboard/extras/blocks';
import type { ExtrasRange } from '../src/modules/dashboard/extras/types';
import type { PortfolioData, PortfolioRow } from '../src/modules/dashboard/portfolio/types';
import { milestoneFlowItems } from '../src/modules/dashboard/portfolio/portfolio-print';

/** Próximos marcos nos dashboards, nos PDFs e no resumo de sábado (16/12/2026, pedido da Giovanna, regra 20 do
 * modelo). Semana de 14/12 (segunda) a 19/12/2026 (sábado). */
const AT = '2026-12-01T12:00:00.000Z';
const stamp = { workId: 'w', createdAt: AT, updatedAt: AT };
const WEEK: ExtrasRange = { start: '2026-12-14', end: '2026-12-19', today: '2026-12-19' };

const block = (
  id: string,
  serviceId: string,
  localId: string | null,
  start: string,
  durationDays: number,
  extra: Partial<LobActivity> = {},
) => ({ id, serviceId, localId, start, durationDays, ...stamp, ...extra }) as LobActivity;
const measurement = (id: string, number: number, date: string): LobMeasurement => ({
  id,
  workId: 'w',
  number,
  date,
  status: 'closed',
  createdBy: 'u',
  createdAt: AT,
  updatedAt: AT,
});
const item = (measurementId: string, activityId: string, value: number): LobMeasurementItem => ({
  id: `${measurementId}-${activityId}`,
  measurementId,
  workId: 'w',
  activityId,
  value,
  previousValue: 0,
  createdBy: 'u',
  createdAt: AT,
  updatedAt: AT,
});

function lob(): LobData {
  return {
    locals: [
      { id: 'L1', name: '1º pav', orderIndex: 0, ...stamp },
      { id: 'L2', name: '2º pav', orderIndex: 1, ...stamp },
    ],
    services: [
      { id: 'EST', name: 'Estrutura', color: '#000000', orderIndex: 0, ...stamp },
      { id: 'FIM', name: 'Fim da estrutura', color: '#000000', orderIndex: 1, milestone: true, ...stamp },
      { id: 'VIS', name: 'Vistoria de liberação', color: '#000000', orderIndex: 2, milestone: true, ...stamp },
    ],
    activities: [
      block('e1', 'EST', 'L1', '2026-12-01', 10),
      block('e2', 'EST', 'L2', '2026-12-15', 10),
      // Cumprido na semana (a medição de 18/12 deu 100%, com a data real 16/12).
      block('v1', 'VIS', 'L1', '2026-12-16', 0, { actualStart: '2026-12-16', actualFinish: '2026-12-16' }),
      // Em aberto, dia 30/12, prazo 23/12: 4 dias úteis além (24, 28, 29 e 30; o 25 é feriado).
      block('v2', 'VIS', 'L2', '2026-12-30', 0, { deadline: '2026-12-23' }),
      // Obra inteira, sem prazo, em janeiro.
      block('fim', 'FIM', null, '2027-01-08', 0),
    ],
    dependencies: [],
    baselines: [],
    measurements: [measurement('m1', 1, '2026-12-18')],
    items: [item('m1', 'e1', 100), item('m1', 'v1', 100)],
    costs: [],
    calendar: { weekdays: [1, 2, 3, 4, 5], holidays: ['2026-12-25'] },
  } as unknown as LobData;
}

test('buildLobBlock: os marcos da obra, os próximos em aberto, os atrasados e os cumpridos no período', () => {
  const data = lob();
  const lobBlock = buildLobBlock(data, WEEK)!;
  const summary = lobBlock.milestones!;
  assert.equal(summary.total, 3);
  assert.equal(summary.met, 1);
  assert.equal(summary.late, 1);
  assert.deepEqual(
    summary.next.map(l => [l.activityId, l.local, l.beyondDeadline]),
    [
      ['v2', '2º pav', 4],
      ['fim', null, 0],
    ],
  );
  assert.deepEqual(
    summary.lateLines.map(l => l.activityId),
    ['v2'],
  );
  assert.deepEqual(
    summary.metInPeriod!.map(l => [l.activityId, l.metDate]),
    [['v1', '2026-12-16']],
  );
  assert.equal(milestoneCountsText(summary), '3 marcos · 1 cumprido · 1 atrasado');
  // O marco não pesa: o real e o planejado são os da estrutura (e1 medido 100%, e2 ainda não medido).
  const withoutMilestones = buildLobBlock({ ...data, activities: data.activities.filter(a => a.durationDays > 0) }, WEEK)!;
  assert.equal(lobBlock.real, withoutMilestones.real);
  assert.equal(lobBlock.planned, withoutMilestones.planned);
  assert.equal(withoutMilestones.milestones, undefined);
});

test('buildLobBlock: período antigo vê os marcos daquela data; a obra sem marco não tem a lista', () => {
  // Na semana anterior, a medição de 18/12 ainda não existia: nada cumprido, v1 no futuro.
  const before = buildLobBlock(lob(), { start: '2026-12-07', end: '2026-12-12', today: '2026-12-19' })!.milestones!;
  assert.equal(before.met, 0);
  assert.deepEqual(
    before.next.map(l => l.activityId),
    ['v1', 'v2', 'fim'],
  );
  assert.deepEqual(before.metInPeriod, []);
  // Sem os locais (respostas e testes antigos), o marco de um local sai com "?" e o da obra inteira continua nulo.
  const { locals: _locals, ...noLocals } = lob();
  void _locals;
  const lines = buildLobBlock(noLocals, WEEK)!.milestones!.next;
  assert.deepEqual(
    lines.map(l => l.local),
    ['?', null],
  );
});

test('legenda dos marcos: "e mais N" e os cumpridos no período, até cinco com o nome', () => {
  const summary = buildLobBlock(lob(), WEEK)!.milestones!;
  assert.deepEqual(milestonesLegendParts(summary, 'na semana'), ['Cumpridos na semana: Vistoria de liberação · 1º pav (16/12).']);
  assert.deepEqual(milestonesLegendParts(summary), []);
  const many = { ...summary, more: 2, metInPeriod: Array.from({ length: 7 }, () => summary.metInPeriod![0]) };
  const parts = milestonesLegendParts(many, 'no período');
  assert.equal(parts[0], 'e mais 2 marcos em aberto');
  assert.match(
    parts[1],
    /^Cumpridos no período: (Vistoria de liberação · 1º pav \(16\/12\); ){4}Vistoria de liberação · 1º pav \(16\/12\) e mais 2\.$/,
  );
});

const portfolioOf = (rows: PortfolioRow[]) => ({ rows }) as unknown as PortfolioData;
const WORK = { id: 'atm', name: 'Atmos', code: 'ATM' };

test('PDF do Dashboard geral: um quadro de marcos por obra com marco, de uma coluna', () => {
  const lobBlock = buildLobBlock(lob(), WEEK)!;
  const rows = [
    { work: WORK, balance: { lob: lobBlock } },
    { work: { id: 'brz', name: 'Brizz', code: 'BRZ' }, balance: { lob: { ...lobBlock, milestones: undefined } } },
  ] as unknown as PortfolioRow[];
  const items = milestoneFlowItems(portfolioOf(rows));
  assert.deepEqual(
    items.map(i => [i.key, i.span, i.title, i.desc, i.rows.length, i.newBand]),
    [['marcos-atm', 1, 'Atmos (ATM)', '3 marcos · 1 cumprido · 1 atrasado', 2, true]],
  );
});

test('resumo de sábado: nota dos marcos no Prazo, com os cumpridos na semana e os atrasados', () => {
  const lobBlock = buildLobBlock(lob(), WEEK)!;
  const summary = buildWeeklySummary({ week: WEEK.start, works: [{ work: WORK, lines: [{ fulfilled: true }] }] });
  const report = buildWeeklyReport({
    week: WEEK.start,
    today: '2026-12-19',
    current: {
      summary,
      portfolio: portfolioOf([{ work: WORK, balance: { lob: lobBlock } } as unknown as PortfolioRow]),
      diary: {},
      stock: {},
    },
  });
  const prazo = report.sections.find(s => s.key === 'prazo')!;
  assert.ok(
    prazo.footnotes.includes(
      'Marcos da Linha de Balanço: Atmos, cumpridos na semana: Vistoria de liberação · 1º pav (16/12); atrasado: Vistoria de liberação · 2º pav (4 d.u. além do prazo).',
    ),
    prazo.footnotes.join('\n'),
  );
  // Sem marco, sem a nota.
  const plain = buildWeeklyReport({
    week: WEEK.start,
    today: '2026-12-19',
    current: {
      summary,
      portfolio: portfolioOf([{ work: WORK, balance: { lob: { ...lobBlock, milestones: undefined } } } as unknown as PortfolioRow]),
      diary: {},
      stock: {},
    },
  });
  assert.ok(!(plain.sections.find(s => s.key === 'prazo')?.footnotes ?? []).some(note => note.startsWith('Marcos')));
});
