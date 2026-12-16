import test from 'node:test';
import assert from 'node:assert/strict';
import type { LobActivity, LobData, LobDependency, LobMeasurement, LobMeasurementItem } from '../src/domain/lob';
import {
  linkTypesText,
  lobMilestones,
  lobMilestoneSummary,
  milestoneLineText,
  milestoneStatus,
  milestoneStatusText,
  milestoneTone,
  nonTiLinkLines,
} from '../src/domain/lob-milestone-report';

/** Marcos da Linha de Balanço fora da aba 1.1 (16/12/2026, regra 20). Dezembro de 2026: 14/12 é segunda-feira. */
const AT = '2026-12-01T12:00:00.000Z';
const stamp = { workId: 'w', createdAt: AT, updatedAt: AT };
const block = (
  id: string,
  serviceId: string,
  localId: string | null,
  start: string,
  durationDays: number,
  extra: Partial<LobActivity> = {},
) => ({ id, serviceId, localId, start, durationDays, ...stamp, ...extra }) as LobActivity;
const measurement = (id: string, number: number, date: string, status: LobMeasurement['status'] = 'closed'): LobMeasurement => ({
  id,
  workId: 'w',
  number,
  date,
  status,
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
function lob(over: Partial<LobData> = {}): LobData {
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
      block('e1', 'EST', 'L1', '2026-12-01', 5),
      // Obra inteira, com prazo na sexta 18/12: o dia dele é a quarta 23/12, três dias úteis além.
      block('fim', 'FIM', null, '2026-12-23', 0, { deadline: '2026-12-18' }),
      // Vistoria do 1º: cumprida na medição de 11/12 com a data real 10/12, prazo 09/12 (um dia útil além).
      block('v1', 'VIS', 'L1', '2026-12-08', 0, { deadline: '2026-12-09', actualStart: '2026-12-10', actualFinish: '2026-12-10' }),
      // Vistoria do 2º: o dia (10/12) passou e ela não foi cumprida; prazo 22/12, ainda dentro.
      block('v2', 'VIS', 'L2', '2026-12-10', 0, { deadline: '2026-12-22' }),
    ],
    dependencies: [],
    baselines: [],
    launches: [],
    measurements: [measurement('m1', 1, '2026-12-11'), measurement('m2', 2, '2026-12-18', 'open')],
    items: [item('m1', 'v1', 100), item('m1', 'e1', 100), item('m2', 'v2', 100)],
    photos: [],
    costs: [],
    ...over,
  };
}
const TODAY = '2026-12-16';

test('marcos da obra: cumprido pela medição, atrasado, além do prazo e na obra inteira, em ordem de data', () => {
  const lines = lobMilestones(lob(), TODAY);
  assert.deepEqual(
    lines.map(l => [l.activityId, l.local, milestoneStatus(l), milestoneStatusText(l)]),
    [
      ['v1', '1º pav', 'met', 'cumprido em 10/12, 1 d.u. além do prazo'],
      // A medição aberta (m2) não conta: a vistoria do 2º segue em aberto, com o dia passado.
      ['v2', '2º pav', 'overdue', 'atrasado 4 d.u.'],
      ['fim', null, 'late', '3 d.u. além do prazo'],
    ],
  );
  assert.equal(milestoneLineText(lines[2]), '23/12 · Fim da estrutura · Obra inteira · prazo 18/12 · 3 d.u. além do prazo');
  assert.deepEqual(lines.map(milestoneTone), ['bad', 'bad', 'bad']);
  // Bloco comum não entra.
  assert.ok(lines.every(l => l.activityId !== 'e1'));
});

test('marco sem prazo, dentro do prazo e cumprido só pela medição (sem data real)', () => {
  const data = lob({
    activities: [
      block('a', 'VIS', 'L1', '2026-12-21', 0),
      block('b', 'VIS', 'L2', '2026-12-21', 0, { deadline: '2026-12-22' }),
      block('c', 'FIM', null, '2026-12-14', 0),
    ],
    items: [item('m1', 'c', 100)],
    measurements: [measurement('m1', 1, '2026-12-15')],
  });
  const lines = lobMilestones(data, TODAY);
  assert.deepEqual(
    lines.map(l => [l.activityId, milestoneStatusText(l), milestoneTone(l)]),
    [
      ['c', 'cumprido em 15/12', 'good'],
      ['a', 'sem prazo', 'neutral'],
      ['b', 'dentro do prazo', 'good'],
    ],
  );
  // O marco que não saiu até hoje passa do prazo contando por hoje: o mesmo `b` visto em 28/12.
  const later = lobMilestones(data, '2026-12-28').find(l => l.activityId === 'b')!;
  assert.equal(milestoneStatusText(later), '4 d.u. além do prazo');
});

test('resumo: os próximos em aberto até o limite, "e mais N" e os cumpridos no período', () => {
  const activities = [
    ...Array.from({ length: 7 }, (_, i) => block(`v${i}`, 'VIS', i % 2 ? 'L2' : 'L1', `2026-12-${String(17 + i).padStart(2, '0')}`, 0)),
    block('done', 'FIM', null, '2026-12-14', 0, { actualFinish: '2026-12-15' }),
  ];
  const lines = lobMilestones(lob({ activities, items: [] }), TODAY);
  const summary = lobMilestoneSummary(lines, { period: { start: '2026-12-14', end: '2026-12-18' } })!;
  assert.equal(summary.total, 8);
  assert.equal(summary.met, 1);
  assert.equal(summary.next.length, 5);
  assert.equal(summary.more, 2);
  assert.deepEqual(
    summary.metInPeriod!.map(l => l.activityId),
    ['done'],
  );
  assert.equal(lobMilestoneSummary([]), undefined);
  // Sem período, sem a lista dos cumpridos.
  assert.equal(lobMilestoneSummary(lines, { limit: 2 })!.metInPeriod, undefined);
});

test('tipos de ligação em texto e as que não são TI com os nomes dos blocos', () => {
  const dep = (id: string, p: string, s: string, type?: LobDependency['type'], lagDays = 0): LobDependency => ({
    id,
    workId: 'w',
    predecessorId: p,
    successorId: s,
    lagDays,
    kind: 'fs',
    ...(type ? { type } : {}),
    createdAt: AT,
  });
  const data = lob({ dependencies: [dep('1', 'e1', 'v1'), dep('2', 'e1', 'fim', 'TT', 2), dep('3', 'v1', 'v2', 'II', -1)] });
  assert.equal(linkTypesText(data.dependencies), '3 ligações: 1 TI, 1 II, 1 TT');
  assert.equal(linkTypesText([dep('1', 'a', 'b', 'TI')]), '1 ligação, TI (término → início)');
  assert.equal(linkTypesText([]), '');
  const others = nonTiLinkLines(data, 10);
  assert.equal(others.total, 2);
  assert.deepEqual(others.lines, [
    'Estrutura › 1º pav → Fim da estrutura › Obra inteira: TT+2',
    'Vistoria de liberação › 1º pav → Vistoria de liberação › 2º pav: II−1',
  ]);
});
