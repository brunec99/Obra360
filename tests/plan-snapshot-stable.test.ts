import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DEFAULT_CALENDAR, isWorking, planSnapshot, type WorkCalendar } from '../src/domain/plan-schedule';
import type { MediumTermPlan, PlanDependency, PlanTask, PlanningData } from '../src/domain/entities';
import { stored } from '../src/modules/medio-prazo/schedule-sheet';

// Retrato do cronograma (`planSnapshot`) e leitura do plano (`stored`) depois da otimização de 22/12/2026.
// O servidor compara o retrato caractere a caractere antes de gravar (`save_plan_revision`): uma diferença,
// mesmo de ordem, vira o falso "Outra pessoa alterou o cronograma". Aqui a saída fica presa de dois jeitos:
// contra a implementação anterior, copiada abaixo como estava, e contra a impressão digital que essa
// implementação anterior produziu para o plano de exemplo.

const STAMP = { createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-02T09:30:00.000Z' };
const plan = (id: string, workId: string, extra: Partial<MediumTermPlan> = {}): MediumTermPlan => ({
  id,
  ...STAMP,
  workId,
  month: '2026-12',
  name: `Cronograma ${id}`,
  createdBy: 'user-1',
  ...extra,
});
const task = (id: string, planId: string, order: number, level: number, extra: Partial<PlanTask> = {}): PlanTask => ({
  id,
  ...STAMP,
  planId,
  name: `Tarefa ${id}`,
  plannedStart: '2026-12-01',
  plannedEnd: '2026-12-04',
  progress: 0,
  order,
  level,
  ...extra,
});
const link = (id: string, predecessorId: string, successorId: string, extra: Partial<PlanDependency> = {}): PlanDependency => ({
  id,
  ...STAMP,
  predecessorId,
  successorId,
  type: 'TI',
  lagDays: 0,
  lagBusiness: true,
  ...extra,
});

/** Duas obras, três cronogramas (o do mês de cada obra e uma linha de base da primeira), resumos, vínculos
 * dentro do plano, entre planos, repetidos e órfãos, tudo fora de ordem como chega do banco. */
function sample(): { plans: MediumTermPlan[]; tasks: PlanTask[]; links: PlanDependency[] } {
  const calendar: WorkCalendar = { ...DEFAULT_CALENDAR, holidays: ['2026-12-25', '2027-01-01'], projectStart: '2026-12-01' };
  const plans = [
    plan('plano-a', 'obra-1', { calendar, version: 7, copiedFromPlanId: 'plano-antigo' }),
    plan('plano-b', 'obra-2', { name: 'Cronograma da obra 2' }),
    plan('base-a', 'obra-1', { baselineOf: 'plano-a', frozenAt: '2026-12-03T10:00:00.000Z', name: 'Base 03/12/2026' }),
  ];
  const tasks = [
    task('t-09', 'plano-a', 4, 1, { duration: { value: 3, unit: 'd' }, teamId: 'eq-2', extraTeamIds: ['eq-3'], progress: 40 }),
    task('b-02', 'plano-b', 2, 1, { duration: { value: 0, unit: 'd' }, plannedEnd: '2026-12-01' }),
    task('t-01', 'plano-a', 1, 0, { name: 'Estrutura (resumo)', localId: 'local-4', timeline: true }),
    task('T-10', 'plano-a', 5, 0, { name: 'Marco: laje concluída', duration: { value: 0, unit: 'd' }, deadline: '2026-12-20' }),
    task('base-t-02', 'base-a', 2, 1, { sourceTaskId: 't-02' }),
    task('t-02', 'plano-a', 2, 1, {
      name: 'Fôrma e armação',
      duration: { value: 10, unit: 'dd' },
      constraintType: 'SNET',
      constraintDate: '2026-12-02',
      actualStart: '2026-12-02',
      progress: 25,
      notes: 'Aguardando aço\n• conferir romaneio',
    }),
    task('b-01', 'plano-b', 1, 0, { name: 'Fundação' }),
    task('t-03', 'plano-a', 3, 1, { anchorStart: '2026-12-08', version: 3, lobServiceId: 'servico-1' }),
    task('base-t-01', 'base-a', 1, 0, { sourceTaskId: 't-01' }),
    task('á-11', 'plano-a', 6, 0, { name: 'Acabamento', activityId: 'atividade-9' }),
  ];
  const links = [
    link('l-07', 't-02', 't-09', { type: 'II', lagDays: 2, lagBusiness: false }),
    link('l-01', 't-02', 't-03'),
    link('L-03', 't-09', 'T-10', { type: 'TT', lagDays: -1 }),
    link('l-b1', 'b-01', 'b-02'),
    // Predecessora de outro plano: entra pelo plano da sucessora.
    link('l-05', 'b-01', 't-03', { type: 'IT' }),
    // Sucessora de outro plano: fica de fora do plano A.
    link('l-06', 't-03', 'b-02'),
    // Sucessora que não existe em plano nenhum.
    link('l-09', 't-03', 'fantasma'),
    // Mesmo par duas vezes, com ids diferentes.
    link('l-02', 't-02', 't-03', { lagDays: 1 }),
    link('l-base', 'base-t-01', 'base-t-02'),
    link('é-04', 't-01', 'á-11'),
  ];
  return { plans, tasks, links };
}
const dataOf = ({ plans, tasks, links }: ReturnType<typeof sample>) =>
  ({ plans, planTasks: tasks, planDependencies: links }) as unknown as PlanningData;

// ——— Implementação anterior, copiada como estava em 22/12/2026 (src/domain/plan-schedule.ts e
// src/modules/medio-prazo/schedule-sheet.tsx), antes de os filtros passarem a usar um conjunto de ids. ———
function legacySnapshot(plan: MediumTermPlan, tasks: PlanTask[], links: PlanDependency[]) {
  return JSON.stringify({
    plan,
    tasks: tasks.filter(t => t.planId === plan.id).sort((a, b) => a.id.localeCompare(b.id)),
    links: links.filter(l => tasks.some(t => t.planId === plan.id && t.id === l.successorId)).sort((a, b) => a.id.localeCompare(b.id)),
  });
}
const legacyStored = (data: PlanningData, plan: MediumTermPlan) => ({
  tasks: data.planTasks.filter(t => t.planId === plan.id).sort((a, b) => a.order - b.order),
  links: data.planDependencies.filter(l => data.planTasks.some(t => t.planId === plan.id && t.id === l.successorId)),
  calendar: structuredClone(plan.calendar ?? DEFAULT_CALENDAR),
});
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

/** Impressões digitais geradas com o código anterior à otimização (22/12/2026), para o plano de exemplo. */
const FROZEN: Record<string, { snapshot: string; stored: string }> = {
  'plano-a': {
    snapshot: 'd952bd52b3eb6a4493e4f5626720d55b5dde141b0d3ccd8ad65890c46e673e8d',
    stored: 'a55e2983694b84394980613b2e82bac270a09232856c7ab31d5f7c2eeb22d18f',
  },
  'plano-b': {
    snapshot: 'cbc6d95eec4693def6804bf4fee4a9f67e9429c584e9747a7835a28dab6ddab2',
    stored: '98edab52b2b4b6ab84c207a09b80b2e89a6289e55b51a936ed989c1d3acb50e9',
  },
  'base-a': {
    snapshot: '6e3fe0f3e2661ebf545795161ae6703b363a6811ef04a78d3cddc05ebe471d22',
    stored: '2913d79414b1979879b0d4e53f642c240e4e736c9ba76aea199bcb6c6a9af5ce',
  },
};

test('planSnapshot: a mesma string da implementação anterior, em cada plano', () => {
  for (const id of Object.keys(FROZEN)) {
    const { plans, tasks, links } = sample();
    const target = plans.find(p => p.id === id)!;
    const expected = legacySnapshot(target, sample().tasks, sample().links);
    const actual = planSnapshot(target, tasks, links);
    assert.equal(actual, expected, `retrato de ${id}`);
    assert.equal(sha(actual), FROZEN[id].snapshot, `impressão digital do retrato de ${id}`);
  }
});

test('planSnapshot: tarefas e vínculos em ordem de id, só os do plano, e as listas de entrada intactas', () => {
  const { plans, tasks, links } = sample();
  const before = { tasks: tasks.map(t => t.id), links: links.map(l => l.id) };
  const parsed = JSON.parse(planSnapshot(plans[0], tasks, links)) as { tasks: PlanTask[]; links: PlanDependency[] };
  const sorted = (ids: string[]) => [...ids].sort((a, b) => a.localeCompare(b));
  const taskIds = parsed.tasks.map(t => t.id);
  assert.deepEqual(taskIds, sorted(['t-09', 't-01', 'T-10', 't-02', 't-03', 'á-11']));
  // Entram os vínculos cuja sucessora é do plano, venha a predecessora de onde vier; os repetidos ficam os dois.
  assert.deepEqual(
    parsed.links.map(l => l.id),
    sorted(['l-07', 'l-01', 'L-03', 'l-05', 'l-02', 'é-04']),
  );
  assert.deepEqual(
    { tasks: tasks.map(t => t.id), links: links.map(l => l.id) },
    before,
    'planSnapshot não pode reordenar as listas recebidas',
  );
});

test('planSnapshot: plano sem tarefa não leva vínculo nenhum', () => {
  const { tasks, links } = sample();
  const empty = plan('plano-vazio', 'obra-3');
  assert.equal(planSnapshot(empty, tasks, links), legacySnapshot(empty, tasks, links));
  assert.deepEqual(JSON.parse(planSnapshot(empty, tasks, links)).links, []);
});

test('stored: o mesmo rascunho da implementação anterior, em cada plano', () => {
  for (const id of Object.keys(FROZEN)) {
    const base = sample();
    const target = base.plans.find(p => p.id === id)!;
    const expected = JSON.stringify(legacyStored(dataOf(sample()), target));
    const actual = JSON.stringify(stored(dataOf(base), target));
    assert.equal(actual, expected, `rascunho de ${id}`);
    assert.equal(sha(actual), FROZEN[id].stored, `impressão digital do rascunho de ${id}`);
  }
});

test('stored: tarefas na ordem da grade, vínculos na ordem em que chegaram e calendário copiado', () => {
  const base = sample();
  const draft = stored(dataOf(base), base.plans[0]);
  assert.deepEqual(
    draft.tasks.map(t => t.id),
    ['t-01', 't-02', 't-03', 't-09', 'T-10', 'á-11'],
  );
  assert.deepEqual(
    draft.links.map(l => l.id),
    ['l-07', 'l-01', 'L-03', 'l-05', 'l-02', 'é-04'],
  );
  assert.deepEqual(draft.calendar, base.plans[0].calendar);
  assert.notEqual(draft.calendar, base.plans[0].calendar, 'o calendário do rascunho é uma cópia');
  // Plano sem calendário gravado usa o padrão, também copiado.
  const other = stored(dataOf(base), base.plans[1]);
  assert.deepEqual(other.calendar, DEFAULT_CALENDAR);
  assert.notEqual(other.calendar, DEFAULT_CALENDAR);
});

test('isWorking: lista longa de feriados responde igual à busca direta, mesmo depois de a lista crescer', () => {
  const direct = (date: string, c: WorkCalendar) =>
    c.weekdays.includes(new Date(date + 'T00:00:00Z').getUTCDay()) && !c.holidays.includes(date);
  const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
  for (const size of [0, 1, 7, 8, 9, 40, 400]) {
    // Um feriado a cada três dias, a partir de 01/01/2026.
    const calendar: WorkCalendar = {
      ...DEFAULT_CALENDAR,
      weekdays: [1, 2, 3, 4, 5, 6],
      holidays: Array.from({ length: size }, (_, i) => day(i * 3)),
    };
    for (let n = -5; n < 60; n++) assert.equal(isWorking(day(n), calendar), direct(day(n), calendar), `${size} feriados, ${day(n)}`);
    // A mesma lista recebe mais um dia (ninguém faz isso hoje; a resposta não pode ficar presa à lista antiga).
    calendar.holidays.push(day(1));
    assert.equal(isWorking(day(1), calendar), false, `${size} feriados + 1`);
    calendar.holidays.pop();
    assert.equal(isWorking(day(1), calendar), direct(day(1), calendar), `${size} feriados, de volta`);
  }
});
