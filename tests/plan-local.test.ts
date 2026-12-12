import test from 'node:test';
import assert from 'node:assert/strict';
import type { PlanTask } from '../src/domain/entities';
import { DEFAULT_CALENDAR, planSnapshot } from '../src/domain/plan-schedule';
import { createMockData } from '../src/mocks/planning';
import { applyCommand } from '../src/application/use-cases/commands';
import { planningDataToPayload, rowsToPlanningData, type Rows } from '../src/infrastructure/repositories/supabase/mappers';
import { hasApiAccess } from '../src/application/module-access';
import { PRINT_COLUMNS, PRINT_COLUMNS_WITH_LOCAL, TABLE_W, printColumns } from '../src/modules/medio-prazo/print-layout';
import { LOCALS_HINT, NO_LOCAL_FILTER, localFilterLabel, localFromText, matchesLocalFilter, taskLocals } from '../src/domain/plan-local';

/* Coluna Local do cronograma do mês (11/12/2026, proposta do Daniel): herança do resumo, filtro, texto colado,
 * impressão, gravação no servidor e a rota dos locais aberta ao médio prazo. */

const stamp = { createdAt: '2026-12-11T12:00:00Z', updatedAt: '2026-12-11T12:00:00Z' };
const task = (id: string, level: number, extra: Partial<PlanTask> = {}): PlanTask => ({
  id,
  ...stamp,
  planId: 'p',
  name: id,
  plannedStart: '2026-12-14',
  plannedEnd: '2026-12-18',
  duration: { value: 5, unit: 'd' },
  level,
  order: 1,
  progress: 0,
  ...extra,
});
const LOCALS = [
  { id: 'l5', name: '5º pavimento' },
  { id: 'l4', name: '4º pavimento' },
  { id: 'lt', name: 'Térreo' },
];
const known = new Set(LOCALS.map(l => l.id));

test('local: a subtarefa sem local próprio herda o do resumo mais próximo; a que tem o próprio fica com ele', () => {
  const tasks = [
    task('pav4', 0, { localId: 'l4' }),
    task('imper', 1),
    task('ceramica', 1, { localId: 'l5' }),
    task('grupo', 1),
    task('neta', 2),
    task('pav5', 0),
    task('salva', 1),
  ];
  const locals = taskLocals(tasks, known);
  assert.deepEqual(locals.get('pav4'), { localId: 'l4', inherited: false });
  assert.deepEqual(locals.get('imper'), { localId: 'l4', inherited: true, from: 'pav4' });
  assert.deepEqual(locals.get('ceramica'), { localId: 'l5', inherited: false });
  // Dois níveis abaixo, a origem continua sendo o resumo que tem o local.
  assert.deepEqual(locals.get('neta'), { localId: 'l4', inherited: true, from: 'pav4' });
  // O 5º pavimento sem local: nada a herdar.
  assert.equal(locals.has('pav5'), false);
  assert.equal(locals.has('salva'), false);
});

test('local: id fora da lista (local apagado) conta como sem local e a tarefa volta a herdar', () => {
  const tasks = [task('pav4', 0, { localId: 'l4' }), task('a', 1, { localId: 'apagado' }), task('b', 0, { localId: 'apagado' })];
  const locals = taskLocals(tasks, known);
  assert.deepEqual(locals.get('a'), { localId: 'l4', inherited: true, from: 'pav4' });
  assert.equal(locals.has('b'), false);
  // Lista ainda não carregada: ninguém tem local.
  assert.equal(taskLocals(tasks, new Set()).size, 0);
});

test('local: o texto da célula casa pelo nome (sem acento, maiúscula nem espaço a mais) ou pelo id', () => {
  assert.equal(localFromText('4º pavimento', LOCALS), 'l4');
  assert.equal(localFromText('  4º   PAVIMENTO ', LOCALS), 'l4');
  assert.equal(localFromText('terreo', LOCALS), 'lt');
  assert.equal(localFromText('l5', LOCALS), 'l5');
  // Vazio tira o local próprio.
  assert.equal(localFromText('', LOCALS), undefined);
  assert.equal(localFromText('   ', LOCALS), undefined);
  assert.throws(() => localFromText('Cobertura', LOCALS), /Local “Cobertura” não está cadastrado na obra/);
  assert.throws(() => localFromText('Térreo', []), new RegExp(LOCALS_HINT.replace(/[()]/g, '\\$&')));
});

test('local: o filtro olha a tarefa, com o herdado valendo, e "Sem local" pega só as tarefas sem nenhum', () => {
  const own = { localId: 'l4', inherited: false };
  const inherited = { localId: 'l4', inherited: true, from: 'pav4' };
  assert.equal(matchesLocalFilter('', undefined, false), true);
  assert.equal(matchesLocalFilter('', own, true), true);
  assert.equal(matchesLocalFilter('l4', own, false), true);
  assert.equal(matchesLocalFilter('l4', inherited, false), true);
  assert.equal(matchesLocalFilter('l5', inherited, false), false);
  // O resumo aparece pelas tarefas dele, não sozinho.
  assert.equal(matchesLocalFilter('l4', own, true), false);
  assert.equal(matchesLocalFilter(NO_LOCAL_FILTER, undefined, false), true);
  assert.equal(matchesLocalFilter(NO_LOCAL_FILTER, inherited, false), false);
  assert.equal(matchesLocalFilter(NO_LOCAL_FILTER, undefined, true), false);
  const nameOf = (id: string) => LOCALS.find(l => l.id === id)?.name ?? '';
  assert.equal(localFilterLabel('', nameOf), '');
  assert.equal(localFilterLabel(NO_LOCAL_FILTER, nameOf), 'sem local');
  assert.equal(localFilterLabel('l4', nameOf), 'local 4º pavimento');
  assert.equal(localFilterLabel('sumiu', nameOf), 'local (local excluído)');
});

test('local na impressão: a coluna entra depois do nome só quando alguma linha tem local, sem alargar a tabela', () => {
  assert.equal(printColumns(false), PRINT_COLUMNS);
  assert.equal(printColumns(true), PRINT_COLUMNS_WITH_LOCAL);
  assert.equal(
    PRINT_COLUMNS_WITH_LOCAL.reduce((n, c) => n + c.width, 0),
    TABLE_W,
  );
  assert.deepEqual(
    PRINT_COLUMNS_WITH_LOCAL.map(c => c.label),
    ['Id', 'Nome da tarefa', 'Local', 'Duração', 'Início', 'Término', '% concl.', 'Recursos'],
  );
});

test('local: o servidor grava, registra no histórico, tira com vazio, recusa formato inválido e o banco preserva', () => {
  const data = createMockData();
  let n = 0;
  const context = { actorId: 'user-2', today: '2026-12-11', now: '2026-12-11T12:00:00Z', newId: () => `novo-${++n}` };
  const planId = applyCommand(data, { type: 'create_plan', workId: 'obra-1', month: '2026-12', name: 'Dezembro' }, context);
  const plan = data.plans.find(p => p.id === planId)!;
  const save = (tasks: PlanTask[]) =>
    applyCommand(
      data,
      {
        type: 'save_plan_revision',
        planId,
        expectedSnapshot: planSnapshot(plan, data.planTasks, data.planDependencies),
        reason: 'Salvamento automático',
        tasks,
        links: [],
        calendar: DEFAULT_CALENDAR,
      },
      context,
    );
  const row = task('t1', 0, { planId, localId: 'l4' });
  save([row]);
  assert.equal(data.planTasks.find(t => t.id === 't1')!.localId, 'l4');
  const entry = data.history.find(h => h.action === 'plan_task_revision' && h.entityId === 't1');
  assert.deepEqual((entry?.changes as { fields: Record<string, unknown> }).fields.localId, { before: null, after: 'l4' });
  // Ida e volta pelo formato do banco: o local mora no schedule_meta, sem coluna nova.
  const payload = planningDataToPayload(data);
  assert.equal(payload.plan_tasks.find(t => t.id === 't1')!.schedule_meta?.localId, 'l4');
  assert.equal(rowsToPlanningData(payload as unknown as Rows).planTasks.find(t => t.id === 't1')!.localId, 'l4');
  // A linha de base congela o local junto.
  applyCommand(data, { type: 'freeze_plan_baseline', planId, name: 'LB' }, context);
  assert.equal(data.planTasks.find(t => t.sourceTaskId === 't1' && t.planId !== planId)?.localId, 'l4');
  // Sem o campo, a tarefa fica sem local (a tela manda a tarefa inteira).
  const { localId: _drop, ...without } = row;
  save([without]);
  assert.equal(data.planTasks.find(t => t.id === 't1')!.localId, undefined);
  assert.throws(() => save([{ ...row, localId: 42 as unknown as string }]), /Linha 1: local inválido/);
  assert.throws(() => save([{ ...row, localId: 'x'.repeat(65) }]), /Linha 1: local inválido/);
});

test('local: o plano do mês seguinte nasce com os locais do anterior', () => {
  const data = createMockData();
  let n = 0;
  const context = { actorId: 'user-2', today: '2026-12-11', now: '2026-12-11T12:00:00Z', newId: () => `id-${++n}` };
  const planId = applyCommand(data, { type: 'create_plan', workId: 'obra-1', month: '2026-12', name: 'Dezembro' }, context);
  const plan = data.plans.find(p => p.id === planId)!;
  applyCommand(
    data,
    {
      type: 'save_plan_revision',
      planId,
      expectedSnapshot: planSnapshot(plan, data.planTasks, data.planDependencies),
      reason: 'Salvamento automático',
      tasks: [task('t1', 0, { planId, localId: 'l4', plannedStart: '2027-01-11', plannedEnd: '2027-01-15' })],
      links: [],
      calendar: DEFAULT_CALENDAR,
    },
    context,
  );
  const next = applyCommand(data, { type: 'create_plan', workId: 'obra-1', month: '2027-01', name: 'Janeiro', copyFrom: planId }, context);
  assert.deepEqual(
    data.planTasks.filter(t => t.planId === next).map(t => t.localId),
    ['l4'],
  );
});

test('local: quem tem só o médio prazo lê a lista de locais, mas não as outras rotas do curto prazo', () => {
  const access = { developer: false, modules: ['medio-prazo'] };
  assert.equal(hasApiAccess('/api/curto-prazo/locais', access), true);
  assert.equal(hasApiAccess('/api/curto-prazo/ranking', access), false);
  assert.equal(hasApiAccess('/api/curto-prazo/locais', { developer: false, modules: ['curto-prazo'] }), true);
  assert.equal(hasApiAccess('/api/curto-prazo/locais', { developer: false, modules: ['histograma'] }), false);
});
