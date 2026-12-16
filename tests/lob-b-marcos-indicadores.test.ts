import test from 'node:test';
import assert from 'node:assert/strict';
import type { LobActivity, LobBaseline, LobCostItem, LobMeasurement, LobMeasurementItem, LobService } from '../src/domain/lob';
import { lobPerformance, lobWeights, servicePerformance, weightedProgress } from '../src/domain/lob-performance';
import { lobCurve } from '../src/domain/lob-curve';

/** Marco no peso (16/12/2026, pedido da Giovanna, regra 20 do modelo): o marco não pesa no avanço físico, no
 * previsto, no IDP nem na Curva S, nos dois modos de peso. A obra é a mesma do teste do IDP (pacote A com dois
 * blocos de 10 dias úteis, B com um de 20) mais o serviço de marcos M: "Fim da estrutura" na obra inteira e a
 * "Vistoria" num local, com prazo. Medir o marco como cumprido não muda nenhum número. */

const NOW = '2026-11-11T12:00:00.000Z';
const W = 'obra-1';
const service = (id: string, orderIndex: number, milestone = false): LobService => ({
  id,
  workId: W,
  name: `Pacote ${id}`,
  color: '#1a719f',
  orderIndex,
  ...(milestone ? { milestone: true } : {}),
  createdAt: NOW,
  updatedAt: NOW,
});
const act = (id: string, serviceId: string, start: string, durationDays: number, localId: string | null = `l-${id}`): LobActivity => ({
  id,
  workId: W,
  serviceId,
  localId,
  start,
  durationDays,
  createdAt: NOW,
  updatedAt: NOW,
});
const measurement = (id: string, number: number, date: string): LobMeasurement => ({
  id,
  workId: W,
  number,
  date,
  status: 'closed',
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
const item = (measurementId: string, activityId: string, value: number): LobMeasurementItem => ({
  id: `${measurementId}-${activityId}`,
  measurementId,
  workId: W,
  activityId,
  value,
  previousValue: 0,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
let seq = 0;
const cost = (serviceId: string | undefined, amount: number): LobCostItem => ({
  id: `c${++seq}`,
  workId: W,
  ...(serviceId ? { serviceId } : {}),
  description: 'Item',
  amount,
  orderIndex: seq,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});

const plainServices = [service('A', 0), service('B', 1)];
const plain = [act('a1', 'A', '2026-11-02', 10), act('a2', 'A', '2026-11-16', 10), act('b1', 'B', '2026-11-02', 20)];
// Marcos: um da obra inteira (sem local) e um num local, os dois antes da medição de 06/11.
const milestones = [act('fim', 'M', '2026-11-03', 0, null), { ...act('vist', 'M', '2026-11-04', 0), deadline: '2026-11-03' }];
const m1 = measurement('m1', 1, '2026-11-06');
const baseItems = [item('m1', 'a1', 50), item('m1', 'b1', 10)];
const baseline = (activities: LobActivity[]): LobBaseline => ({
  id: 'lb',
  workId: W,
  name: 'LB',
  automatic: false,
  createdBy: 'u1',
  createdAt: '2026-10-01T12:00:00.000Z',
  snapshot: activities.map(a => ({
    activityId: a.id,
    serviceId: a.serviceId,
    localId: a.localId,
    start: a.id === 'a1' ? '2026-10-26' : a.start,
    durationDays: a.durationDays,
  })),
});
const obra = (withMilestones: boolean, costs: LobCostItem[], met = false) => {
  const activities = withMilestones ? [...plain, ...milestones] : plain;
  return {
    services: withMilestones ? [...plainServices, service('M', 2, true)] : plainServices,
    activities,
    baselines: [baseline(activities)],
    measurements: [m1],
    items: met ? [...baseItems, item('m1', 'fim', 100), item('m1', 'vist', 100)] : baseItems,
    costs,
    calendar: undefined,
  };
};
const close = (actual: number | undefined, expected: number | undefined) => {
  assert.ok(actual !== undefined && expected !== undefined, 'valor ausente');
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);
};
/** Igual ao `close`, mas os dois ausentes também valem (mês sem realizado). */
const same = (actual: number | undefined, expected: number | undefined) =>
  actual === undefined || expected === undefined ? assert.equal(actual, expected) : close(actual, expected);

test('regra 20: marco pesa zero pela duração e não entra entre os pacotes com blocos', () => {
  const w = lobWeights(obra(true, []).services, obra(true, []).activities, []);
  assert.equal(w.mode, 'duration');
  assert.equal(w.weight.get('fim'), 0);
  assert.equal(w.weight.get('vist'), 0);
  assert.deepEqual(w.servicesWithBlocks, ['A', 'B']);
  assert.deepEqual(w.missingServiceIds, ['A', 'B']);
});

test('regra 20: no peso por custo o serviço de marcos não pede custo, não recebe indireto e pesa zero', () => {
  // Só A e B com custo, mais um indireto: sem a regra, o pacote M (sem custo) derrubaria o peso para a duração.
  const costs = [cost('A', 900), cost('B', 100), cost(undefined, 200)];
  const data = obra(true, costs);
  const w = lobWeights(data.services, data.activities, costs);
  assert.equal(w.mode, 'cost');
  assert.deepEqual(w.missingServiceIds, []);
  assert.equal(w.indirectShare, 100, 'o indireto se reparte só entre A e B');
  assert.equal(w.weight.get('fim'), 0);
  assert.equal(w.weight.get('vist'), 0);
  const without = lobWeights(obra(false, costs).services, obra(false, costs).activities, costs);
  for (const id of ['a1', 'a2', 'b1']) close(w.weight.get(id), without.weight.get(id));
  // A tela de custos vê o serviço de marcos como "sem blocos": sem fatia, sem indireto e sem IDP.
  const rows = servicePerformance(data, lobPerformance(data));
  const m = rows.find(r => r.serviceId === 'M')!;
  assert.equal(m.blocks, 0);
  assert.equal(m.share, undefined);
  assert.equal(m.indirect, undefined);
  assert.equal(m.idp, undefined);
});

test('regra 20: marco (cumprido ou não) não muda o avanço físico, o previsto nem o IDP', () => {
  for (const costs of [[], [cost('A', 900), cost('B', 100)]]) {
    const reference = lobPerformance(obra(false, costs));
    for (const met of [false, true]) {
      const data = obra(true, costs, met);
      const performance = lobPerformance(data);
      assert.equal(performance.weights.mode, reference.weights.mode);
      close(performance.point?.real, reference.point?.real);
      close(performance.point?.planned, reference.point?.planned);
      close(performance.point?.idp, reference.point?.idp);
      close(performance.point?.idpCurrent, reference.point?.idpCurrent);
      const progress = weightedProgress(data, '2026-11-20', performance.weights, data.baselines[0]);
      const before = weightedProgress(obra(false, costs), '2026-11-20', reference.weights, obra(false, costs).baselines[0]);
      close(progress.physical, before.physical);
      close(progress.planned, before.planned);
      close(progress.baselinePlanned, before.baselinePlanned);
    }
  }
});

test('regra 20: a Curva S com marcos é a mesma, mês a mês', () => {
  const reference = lobCurve(obra(false, []), { today: '2026-12-10' });
  const curve = lobCurve(obra(true, [], true), { today: '2026-12-10' });
  assert.equal(curve.status, 'ok');
  assert.deepEqual(
    curve.months.map(m => m.month),
    reference.months.map(m => m.month),
  );
  curve.months.forEach((m, i) => {
    same(m.planned, reference.months[i].planned);
    same(m.baseline, reference.months[i].baseline);
    same(m.real, reference.months[i].real);
  });
  // Obra só com marcos: nada para pesar, a curva fica vazia (como uma obra sem blocos).
  const onlyMilestones = { ...obra(true, []), activities: milestones, baselines: [] };
  assert.equal(lobCurve(onlyMilestones, { today: '2026-12-10' }).status, 'no-blocks');
});
