import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyScenarioWrite,
  checkScenarioCommand,
  compareScenario,
  newScenarioDocument,
  planScenarioAdoption,
  scenarioData,
  validScenarioName,
  type LobScenario,
  type ScenarioWrite,
} from '../src/domain/lob-scenario';
import { LOB_COLORS, type LobActivity, type LobData, type LobDependency } from '../src/domain/lob';

/** Cenários (16/12/2026, pedido da Giovanna, regras 1 a 8 do modelo). Segunda a sexta; 05/10/2026 é segunda. */

const W = 'obra-1';
const OLD = '2026-10-01T12:00:00.000Z';
const COPY = '2026-10-02T12:00:00.000Z';
const LATER = '2026-10-03T12:00:00.000Z';
const NOW = '2026-10-04T12:00:00.000Z';
const stamp = { createdAt: OLD, updatedAt: OLD };
const block = (
  id: string,
  serviceId: string,
  localId: string | null,
  start: string,
  durationDays: number,
  over: Partial<LobActivity> = {},
): LobActivity => ({
  id,
  workId: W,
  serviceId,
  localId,
  start,
  durationDays,
  ...stamp,
  ...over,
});
const link = (id: string, predecessorId: string, successorId: string, lagDays = 0, over: Partial<LobDependency> = {}): LobDependency => ({
  id,
  workId: W,
  predecessorId,
  successorId,
  lagDays,
  kind: 'fs',
  type: 'TI',
  createdAt: OLD,
  ...over,
});
function official(): LobData {
  return {
    locals: [
      { id: 'l1', workId: W, name: 'Térreo', orderIndex: 0, ...stamp },
      { id: 'l2', workId: W, name: '1º pavimento', orderIndex: 1, ...stamp },
    ],
    services: [
      { id: 's1', workId: W, name: 'Estrutura', color: LOB_COLORS[0], orderIndex: 0, ...stamp },
      { id: 's2', workId: W, name: 'Alvenaria', color: LOB_COLORS[1], orderIndex: 1, ...stamp },
    ],
    activities: [
      block('a1', 's1', 'l1', '2026-10-05', 5, { actualStart: '2026-10-05' }),
      block('a2', 's1', 'l2', '2026-10-12', 5),
      block('b1', 's2', 'l1', '2026-10-12', 5),
      block('b2', 's2', 'l2', '2026-10-19', 5),
    ],
    dependencies: [
      link('d1', 'a1', 'a2', 0, { kind: 'crew' }),
      link('d2', 'a1', 'b1'),
      link('d3', 'a2', 'b2'),
      link('d4', 'b1', 'b2', 0, { kind: 'crew' }),
    ],
    baselines: [],
    launches: [],
    measurements: [
      { id: 'm1', workId: W, number: 1, date: '2026-10-06', status: 'closed', createdBy: 'u1', closedAt: OLD, closedBy: 'u1', ...stamp },
    ],
    items: [{ id: 'i1', measurementId: 'm1', workId: W, activityId: 'a1', value: 30, previousValue: 0, createdBy: 'u1', ...stamp }],
    photos: [],
    costs: [],
  };
}
const scenarioOf = (data: LobData, over: Partial<LobScenario> = {}): LobScenario => ({
  id: 'c1',
  workId: W,
  name: 'Puxado',
  document: newScenarioDocument(data),
  revision: 1,
  createdBy: 'u1',
  createdAt: COPY,
  updatedAt: COPY,
  ...over,
});
const emptyWrite = (): ScenarioWrite => ({
  insert: { activities: [], dependencies: [], services: [], launches: [] },
  update: { activities: [], dependencies: [], services: [], launches: [] },
  delete: { activities: [], dependencies: [], services: [], launches: [] },
});

test('nome do cenário: obrigatório, até 120 caracteres, sem repetir um aberto da obra', () => {
  assert.equal(validScenarioName('  Puxado   com sábado ', []), 'Puxado com sábado');
  assert.throws(() => validScenarioName(' ', []), /Informe o nome/);
  assert.throws(() => validScenarioName('x'.repeat(121), []), /120 caracteres/);
  assert.throws(() => validScenarioName('puxado', [{ id: 'c1', name: 'Puxádo' }]), /Já existe/);
  // Adotado não conta, e o próprio cenário ao renomear também não.
  assert.equal(validScenarioName('Puxado', [{ id: 'c1', name: 'Puxado', adoptedAt: NOW }]), 'Puxado');
  assert.equal(validScenarioName('Puxado', [{ id: 'c1', name: 'Puxado' }], 'c1'), 'Puxado');
});

test('scenarioData: datas do cenário, real e medição do oficial, e sem blocos de local ou serviço excluídos depois', () => {
  const data = official();
  const scenario = scenarioOf(data);
  scenario.document.activities = scenario.document.activities.map(a =>
    a.id === 'b2' ? { ...a, start: '2026-10-26', actualStart: '2026-01-01' } : a,
  );
  scenario.document.calendar = { weekdays: [1, 2, 3, 4, 5, 6], holidays: [] };
  // O oficial mediu a2 depois da cópia: o cenário mostra a data real do oficial.
  data.activities = data.activities.map(a => (a.id === 'a2' ? { ...a, actualStart: '2026-10-12' } : a));
  const view = scenarioData(data, scenario);
  assert.equal(view.activities.find(a => a.id === 'b2')?.start, '2026-10-26');
  assert.equal(view.activities.find(a => a.id === 'b2')?.actualStart, undefined);
  assert.equal(view.activities.find(a => a.id === 'a2')?.actualStart, '2026-10-12');
  assert.deepEqual(view.items, data.items);
  assert.deepEqual(view.calendar?.weekdays, [1, 2, 3, 4, 5, 6]);

  const noLocal = { ...data, locals: data.locals.filter(l => l.id !== 'l2') };
  const reduced = scenarioData(noLocal, scenario);
  assert.deepEqual(
    reduced.activities.map(a => a.id),
    ['a1', 'b1'],
  );
  assert.deepEqual(
    reduced.dependencies.map(d => d.id),
    ['d2'],
  );
});

test('checkScenarioCommand: datas e lógica valem; medição, custos, locais, linhas de base e datas reais ficam no oficial', () => {
  checkScenarioCommand({ type: 'update_activity', activityId: 'a1', start: '2026-10-06' });
  checkScenarioCommand({ type: 'update_activity', activityId: 'a1', deadline: null });
  checkScenarioCommand({ type: 'set_calendar', workId: W, calendar: { weekdays: [1, 2, 3, 4, 5, 6], holidays: [] } });
  checkScenarioCommand({ type: 'add_dependency', workId: W, predecessorId: 'a1', successorId: 'b2', lagDays: 0, linkType: 'II' });
  assert.throws(() => checkScenarioCommand({ type: 'update_activity', activityId: 'a1', notes: 'x' }), /Datas reais e observações/);
  assert.throws(() => checkScenarioCommand({ type: 'update_activity', activityId: 'a1', actualStart: '2026-10-05' }), /Datas reais/);
  assert.throws(() => checkScenarioCommand({ type: 'close_measurement', measurementId: 'm1' }), /Medição e fotos/);
  assert.throws(() => checkScenarioCommand({ type: 'save_costs', workId: W, upsert: [], remove: [] }), /Custos/);
  assert.throws(() => checkScenarioCommand({ type: 'create_baseline', workId: W, name: 'x' }), /Linhas de base/);
  assert.throws(() => checkScenarioCommand({ type: 'create_locals', workId: W, names: ['x'] }), /locais/);
  assert.throws(() => checkScenarioCommand({ type: 'delete_service', serviceId: 's1' }), /só no oficial/);
  // Tipos de outras etapas entram pela lista extra.
  checkScenarioCommand({ type: 'delete_service', serviceId: 's1' }, ['delete_service']);
});

test('applyScenarioWrite: insere, atualiza e exclui no documento; ligações de bloco excluído saem; cadastro do oficial não muda', () => {
  const data = official();
  const doc = newScenarioDocument(data);
  const write = emptyWrite();
  write.update.activities.push({ ...doc.activities[1], start: '2026-10-13' });
  write.delete.activities.push('b2');
  write.insert.services.push({ id: 's9', workId: W, name: 'Vistoria', color: LOB_COLORS[2], orderIndex: 9, milestone: true, ...stamp });
  write.insert.activities.push(block('m1', 's9', null, '2026-10-30', 0));
  write.insert.dependencies.push(link('d9', 'a2', 'm1'));
  write.calendar = { weekdays: [1, 2, 3, 4, 5, 6], holidays: [] };
  const next = applyScenarioWrite(data, doc, write);
  assert.deepEqual(
    next.activities.map(a => a.id),
    ['a1', 'a2', 'b1', 'm1'],
  );
  assert.equal(next.activities[1].start, '2026-10-13');
  assert.deepEqual(
    next.dependencies.map(d => d.id),
    ['d1', 'd2', 'd9'],
  );
  assert.deepEqual(
    next.services.map(s => s.id),
    ['s9'],
  );
  assert.deepEqual(next.calendar?.weekdays, [1, 2, 3, 4, 5, 6]);
  // O documento anterior não muda.
  assert.equal(doc.activities.length, 4);

  const rename = emptyWrite();
  rename.update.services.push({ ...data.services[0], name: 'Outro' });
  assert.throws(() => applyScenarioWrite(data, doc, rename), /cadastro dos serviços/);
  const dropOfficial = emptyWrite();
  dropOfficial.delete.services.push('s1');
  assert.throws(() => applyScenarioWrite(data, doc, dropOfficial), /não se exclui no cenário/);
  const ghost = emptyWrite();
  ghost.update.activities.push(block('zz', 's1', 'l1', '2026-10-05', 1));
  assert.throws(() => applyScenarioWrite(data, doc, ghost), /não está no cenário/);
  // Desfazer um lançamento no cenário: sai o serviço criado nele.
  const undo = emptyWrite();
  undo.delete.services.push('s9');
  undo.delete.activities.push('m1');
  assert.deepEqual(applyScenarioWrite(data, next, undo).services, []);
});

test('compareScenario: término e diferença em dias úteis, blocos mudados, novos e excluídos, e marcos', () => {
  const data = official();
  data.services.push({ id: 's9', workId: W, name: 'Entrega', color: LOB_COLORS[2], orderIndex: 2, milestone: true, ...stamp });
  data.activities.push(block('m1', 's9', null, '2026-10-23', 0));
  const scenario = scenarioOf(data);
  scenario.document.activities = scenario.document.activities
    .filter(a => a.id !== 'b1')
    .map(a => (a.id === 'b2' ? { ...a, start: '2026-10-14' } : a.id === 'm1' ? { ...a, start: '2026-10-20' } : a));
  scenario.document.activities.push(block('x1', 's2', 'l1', '2026-10-26', 1));
  const result = compareScenario(data, scenarioData(data, scenario));
  assert.equal(result.officialFinish, '2026-10-23');
  assert.equal(result.scenarioFinish, '2026-10-26');
  assert.equal(result.finishDeltaDays, 1);
  assert.deepEqual([result.changed, result.added, result.removed], [2, 1, 1]);
  assert.deepEqual(result.milestones, [
    { activityId: 'm1', name: 'Entrega', localId: null, official: '2026-10-23', scenario: '2026-10-20', deltaDays: -3 },
  ]);
});

test('adotar: leva datas, blocos novos e excluídos; bloco medido e o que o oficial ganhou depois da cópia ficam', () => {
  const data = official();
  const scenario = scenarioOf(data);
  // No cenário: b2 puxado para 14/10 (saem a d3 e a "equipe segue" d4), a1 (medido) excluído, bloco novo n1 ligado a
  // b1 e um serviço novo.
  scenario.document.activities = scenario.document.activities
    .filter(a => a.id !== 'a1')
    .map(a => (a.id === 'b2' ? { ...a, start: '2026-10-14' } : a));
  scenario.document.dependencies = scenario.document.dependencies.filter(d => d.id !== 'd3' && d.id !== 'd4' && d.predecessorId !== 'a1');
  scenario.document.services.push({ id: 's9', workId: W, name: 'Impermeabilização', color: LOB_COLORS[3], orderIndex: 9, ...stamp });
  scenario.document.activities.push(block('n1', 's9', 'l1', '2026-10-19', 3, { createdAt: LATER, updatedAt: LATER }));
  scenario.document.dependencies.push(link('d9', 'b1', 'n1', 0, { createdAt: LATER }));
  // No oficial, depois da cópia: um bloco novo c1 e uma ligação nova a2 → c1.
  data.services.push({ id: 's3', workId: W, name: 'Reboco', color: LOB_COLORS[4], orderIndex: 3, ...stamp });
  data.activities.push(block('c1', 's3', 'l2', '2026-10-19', 2, { createdAt: LATER, updatedAt: LATER }));
  data.dependencies.push(link('d8', 'a2', 'c1', 0, { createdAt: LATER }));

  const plan = planScenarioAdoption(data, scenario, NOW);
  assert.deepEqual(
    plan.services.map(s => s.id),
    ['s9'],
  );
  assert.deepEqual(
    plan.insertActivities.map(a => [a.id, a.start]),
    [['n1', '2026-10-19']],
  );
  assert.deepEqual(
    plan.updateActivities.map(a => [a.id, a.start]),
    [['b2', '2026-10-14']],
  );
  assert.deepEqual(plan.deleteActivities, []);
  assert.deepEqual(
    plan.keptMeasured.map(a => a.id),
    ['a1'],
  );
  // A ligação crew d1 e a d2 tocam o bloco medido que fica: ficam. A d3 e a d4 o cenário tirou.
  assert.deepEqual(plan.deleteDependencies, ['d3', 'd4']);
  assert.deepEqual(
    plan.insertDependencies.map(d => d.id),
    ['d9'],
  );
  assert.equal(plan.keptOfficialAdded, 2);
  assert.equal(plan.skipped, 0);
  assert.equal(plan.calendar, undefined);
});

test('adotar: a cascata final empurra o que a ligação nova do oficial pede, e o calendário do cenário vai junto', () => {
  const data = official();
  const scenario = scenarioOf(data);
  scenario.document.activities = scenario.document.activities.map(a => (a.id === 'a2' ? { ...a, start: '2026-10-19' } : a));
  scenario.document.calendar = { weekdays: [1, 2, 3, 4, 5, 6], holidays: [] };
  const plan = planScenarioAdoption(data, scenario, NOW);
  const updated = new Map(plan.updateActivities.map(a => [a.id, a.start]));
  assert.equal(updated.get('a2'), '2026-10-19');
  // b2 vem depois de a2 (d3): no calendário de seis dias a2 termina na sexta 23/10 e b2 começa no sábado 24/10.
  assert.equal(updated.get('b2'), '2026-10-24');
  assert.deepEqual(plan.calendar?.weekdays, [1, 2, 3, 4, 5, 6]);

  // O mesmo serviço no mesmo local criado no oficial depois da cópia: o bloco do cenário não entra.
  const clash = official();
  const sc = scenarioOf(clash);
  clash.services.push({ id: 's3', workId: W, name: 'Reboco', color: LOB_COLORS[4], orderIndex: 3, ...stamp });
  clash.activities.push(block('c1', 's3', 'l1', '2026-10-19', 2, { createdAt: LATER, updatedAt: LATER }));
  sc.document.activities.push(block('c9', 's3', 'l1', '2026-10-20', 2, { createdAt: LATER, updatedAt: LATER }));
  const clashPlan = planScenarioAdoption(clash, sc, NOW);
  assert.equal(clashPlan.skipped, 1);
  assert.deepEqual(clashPlan.insertActivities, []);
});
