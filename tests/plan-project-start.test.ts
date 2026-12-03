import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMspdi } from '../src/domain/mspdi';
import { DEFAULT_CALENDAR, analyzeSchedule, endFor, parseDuration, validateCalendar, type WorkCalendar } from '../src/domain/plan-schedule';
import type { LinkType, MediumTermPlan, PlanDependency, PlanTask } from '../src/domain/entities';

/** Data de início do projeto no médio prazo (02/12/2026, pedido do Daniel no Blentt: definir o início como
 * em "Informações sobre o projeto" do Project, e todas as tarefas sem predecessora começam nessa data). */

const stamp = { createdAt: '2026-11-01T12:00:00Z', updatedAt: '2026-11-01T12:00:00Z' };
const task = (id: string, order: number, start: string, duration = '2d', extra: Partial<PlanTask> = {}): PlanTask => ({
  id,
  ...stamp,
  planId: 'p',
  name: id,
  plannedStart: start,
  plannedEnd: endFor(start, parseDuration(duration), DEFAULT_CALENDAR).end,
  duration: parseDuration(duration),
  level: 0,
  order,
  progress: 0,
  ...extra,
});
const link = (predecessorId: string, successorId: string, type: LinkType = 'TI', lagDays = 0): PlanDependency => ({
  id: `${predecessorId}>${successorId}`,
  ...stamp,
  predecessorId,
  successorId,
  type,
  lagDays,
  lagBusiness: true,
});
const withStart = (projectStart: string): WorkCalendar => ({ ...DEFAULT_CALENDAR, projectStart });
const dates = (analysis: ReturnType<typeof analyzeSchedule>) =>
  Object.fromEntries(analysis.tasks.map(t => [t.id, `${t.plannedStart}→${t.plannedEnd} ${analysis.info.get(t.id)!.drivenBy}`]));

test('sem data de início do projeto, nada muda: a tarefa solta fica no início guardado', () => {
  const rows = [task('a', 1, '2026-11-23'), task('b', 2, '2026-12-10')];
  const analysis = analyzeSchedule(rows, [], DEFAULT_CALENDAR);
  assert.deepEqual(dates(analysis), {
    a: '2026-11-23→2026-11-24 stored',
    b: '2026-12-10→2026-12-11 stored',
  });
  assert.equal(analysis.projectStart, '2026-11-23');
});

test('com data de início, toda tarefa sem predecessora começa nela e a rede segue dali', () => {
  // a e b soltas (uma antes, outra depois da data); c depende de a.
  const rows = [task('a', 1, '2026-11-23'), task('b', 2, '2026-12-10'), task('c', 3, '2026-11-25', '3d')];
  const analysis = analyzeSchedule(rows, [link('a', 'c')], withStart('2026-12-01'));
  assert.deepEqual(dates(analysis), {
    a: '2026-12-01→2026-12-02 project',
    b: '2026-12-01→2026-12-02 project',
    c: '2026-12-03→2026-12-07 network',
  });
  assert.equal(analysis.projectStart, '2026-12-01');
});

test('"Não iniciar antes de" depois da data segura a tarefa; antes dela, não (como no Project)', () => {
  const rows = [
    task('depois', 1, '2026-12-10', '1d', { constraintType: 'SNET', constraintDate: '2026-12-10' }),
    task('antes', 2, '2026-11-23', '1d', { constraintType: 'SNET', constraintDate: '2026-11-23' }),
    task('fnet', 3, '2026-11-23', '1d', { constraintType: 'FNET', constraintDate: '2026-11-23' }),
  ];
  assert.deepEqual(dates(analyzeSchedule(rows, [], withStart('2026-12-01'))), {
    depois: '2026-12-10→2026-12-10 constraint',
    antes: '2026-12-01→2026-12-01 project',
    fnet: '2026-12-01→2026-12-01 project',
  });
});

test('data num fim de semana: a tarefa começa no dia útil seguinte', () => {
  const analysis = analyzeSchedule([task('a', 1, '2026-11-23')], [], withStart('2026-12-05'));
  assert.equal(analysis.tasks[0].plannedStart, '2026-12-07');
  assert.equal(analysis.projectStart, '2026-12-05');
});

test('o que prende a data vale mesmo antes do início do projeto: real, "Deve iniciar em" e "Não iniciar depois de"', () => {
  const rows = [
    task('real', 1, '2026-11-23', '3d', { actualStart: '2026-11-23', progress: 30 }),
    task('mso', 2, '2026-11-24', '1d', { constraintType: 'MSO', constraintDate: '2026-11-24' }),
    task('snlt', 3, '2026-11-25', '1d', { constraintType: 'SNLT', constraintDate: '2026-11-25' }),
  ];
  const analysis = analyzeSchedule(rows, [], withStart('2026-12-01'));
  assert.deepEqual(dates(analysis), {
    real: '2026-11-23→2026-11-25 actual',
    mso: '2026-11-24→2026-11-24 constraint',
    snlt: '2026-11-25→2026-11-25 constraint',
  });
  // O início do projeto mostrado é o mais cedo entre a data e o que começou antes dela.
  assert.equal(analysis.projectStart, '2026-11-23');
});

test('TT não puxa a sucessora para antes da data de início do projeto', () => {
  // b (4 dias) termina junto com a (2 dias); sem o piso, começaria dois dias antes de a.
  const rows = [task('a', 1, '2026-12-01'), task('b', 2, '2026-12-01', '4d')];
  const analysis = analyzeSchedule(rows, [link('a', 'b', 'TT')], withStart('2026-12-01'));
  assert.equal(analysis.tasks[1].plannedStart, '2026-12-01');
  assert.equal(analysis.tasks[1].plannedEnd, '2026-12-04');
});

test('data de início inválida é recusada', () => {
  assert.throws(() => validateCalendar({ ...DEFAULT_CALENDAR, projectStart: '2026-13-01' }));
  assert.doesNotThrow(() => validateCalendar(withStart('2026-12-01')));
});

test('a exportação para o Project grava a data como <StartDate>', () => {
  const plan: MediumTermPlan = { id: 'p', ...stamp, workId: 'w', month: '2026-12', name: 'Dezembro', createdBy: 'u' };
  const rows = [task('a', 1, '2026-11-23'), task('b', 2, '2026-12-10')];
  const calendar = withStart('2026-12-01');
  const xml = buildMspdi({ plan, tasks: rows, links: [], calendar, analysis: analyzeSchedule(rows, [], calendar) });
  const header = xml.slice(0, xml.indexOf('<Calendars>'));
  assert.equal(header.match(/<StartDate>([^<]*)<\/StartDate>/)?.[1], '2026-12-01T08:00:00');
});
