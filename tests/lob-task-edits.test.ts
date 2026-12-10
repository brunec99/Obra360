import test from 'node:test';
import assert from 'node:assert/strict';
import type { LobActivity, LobDependency } from '../src/domain/lob';
import {
  durationToFinish,
  earliestStart,
  lobTaskCommands,
  lobTaskValues,
  parseLag,
  taskFinish,
  type LobTaskValues,
} from '../src/modules/longo-prazo/lob/lob-task-edits';

/** Janela "Informações da tarefa" da Linha de Balanço (10/12/2026): o OK vira a lista de comandos, em
 * ordem; as datas seguem o calendário da obra (sem calendário, segunda a sexta). */

const W = 'w';
const NOW = '2026-12-10T12:00:00.000Z';
const TODAY = '2026-12-10';
const block = (id: string, start: string, durationDays: number, extra: Partial<LobActivity> = {}): LobActivity => ({
  id,
  workId: W,
  serviceId: `s-${id}`,
  localId: 'l1',
  start,
  durationDays,
  createdAt: NOW,
  updatedAt: NOW,
  ...extra,
});
const link = (id: string, predecessorId: string, successorId: string, lagDays = 0): LobDependency => ({
  id,
  workId: W,
  predecessorId,
  successorId,
  lagDays,
  kind: 'fs',
  createdAt: NOW,
});

const target = block('b', '2026-12-14', 5, { notes: 'antes' });
const deps = [link('d1', 'a', 'b', 0), link('d2', 'c', 'b', 2), link('d3', 'b', 'z', 0)];
const initial = (): LobTaskValues => lobTaskValues(target, deps, { team: 'Equipe 1', unit: 'm²' });

test('ao abrir, a janela traz só as ligações que entram no bloco, as datas e o serviço', () => {
  const values = initial();
  assert.deepEqual(
    values.predecessors.map(r => [r.dependencyId, r.predecessorId, r.lag]),
    [
      ['d1', 'a', '0'],
      ['d2', 'c', '2'],
    ],
  );
  assert.equal(values.start, '2026-12-14');
  assert.equal(values.duration, '5');
  assert.equal(values.notes, 'antes');
  assert.equal(values.team, 'Equipe 1');
  assert.equal(values.actualStart, '');
});

test('sem mudança, o OK não manda nada', () => {
  assert.deepEqual(lobTaskCommands(target, initial(), initial(), TODAY), []);
});

test('início e duração vão num update_activity só, com os campos que mudaram', () => {
  const after = { ...initial(), start: '2026-12-16', duration: '7' };
  assert.deepEqual(lobTaskCommands(target, initial(), after, TODAY), [
    { type: 'update_activity', activityId: 'b', start: '2026-12-16', durationDays: 7 },
  ]);
});

test('ordem dos comandos: retiradas, esperas, novas, o bloco e o serviço', () => {
  const before = initial();
  const after: LobTaskValues = {
    ...before,
    predecessors: [
      { ...before.predecessors[1], lag: '-1' },
      { predecessorId: 'e', kind: 'fs', lag: '3' },
    ],
    duration: '4',
    notes: '   ',
    unit: 'apartamento',
  };
  assert.deepEqual(lobTaskCommands(target, before, after, TODAY), [
    { type: 'remove_dependency', dependencyId: 'd1' },
    { type: 'update_dependency', dependencyId: 'd2', lagDays: -1 },
    { type: 'add_dependency', workId: W, predecessorId: 'e', successorId: 'b', lagDays: 3, kind: 'fs' },
    { type: 'update_activity', activityId: 'b', durationDays: 4, notes: null },
    { type: 'update_service', serviceId: 's-b', unit: 'apartamento' },
  ]);
});

test('espaço a mais na observação, na equipe ou na unidade não conta como mudança', () => {
  const after = { ...initial(), notes: ' antes ', team: 'Equipe 1 ' };
  assert.deepEqual(lobTaskCommands(target, initial(), after, TODAY), []);
});

test('datas reais: limpar manda nulo; futuro e término antes do início são recusados', () => {
  const before = { ...initial(), actualStart: '2026-12-01' };
  assert.deepEqual(lobTaskCommands(target, before, { ...before, actualStart: '' }, TODAY), [
    { type: 'update_activity', activityId: 'b', actualStart: null },
  ]);
  assert.throws(() => lobTaskCommands(target, before, { ...before, actualFinish: '2026-12-11' }, TODAY), /futuro/);
  assert.throws(() => lobTaskCommands(target, before, { ...before, actualFinish: '2026-11-30' }, TODAY), /antes do início real/);
});

test('recusas: duração fora do limite, espera inválida, predecessora repetida ou sem tarefa', () => {
  const before = initial();
  assert.throws(() => lobTaskCommands(target, before, { ...before, duration: '0' }, TODAY), /Duração inválida/);
  assert.throws(() => lobTaskCommands(target, before, { ...before, duration: '2,5' }, TODAY), /Duração inválida/);
  assert.throws(
    () => lobTaskCommands(target, before, { ...before, predecessors: [{ ...before.predecessors[0], lag: '1.5' }] }, TODAY),
    /espera/,
  );
  assert.throws(
    () =>
      lobTaskCommands(
        target,
        before,
        { ...before, predecessors: [...before.predecessors, { predecessorId: 'a', kind: 'fs', lag: '0' }] },
        TODAY,
      ),
    /duas vezes/,
  );
  assert.throws(
    () => lobTaskCommands(target, before, { ...before, predecessors: [{ predecessorId: '', kind: 'fs', lag: '0' }] }, TODAY),
    /escolha a tarefa/,
  );
  assert.throws(() => lobTaskCommands(target, before, { ...before, start: '' }, TODAY), /data de início/);
});

test('espera: vazio é zero, sinal e vírgula aceitos, fração recusada', () => {
  assert.equal(parseLag(''), 0);
  assert.equal(parseLag('-3'), -3);
  assert.equal(parseLag('2,0'), 2);
  assert.equal(parseLag('1,5'), undefined);
  assert.equal(parseLag('400'), undefined);
});

test('término e duração pelos dias úteis: sexta + 3 dias termina na terça; o término refaz a duração', () => {
  // 11/12/2026 é sexta: sexta, segunda, terça.
  assert.equal(taskFinish('2026-12-11', '3'), '2026-12-15');
  assert.equal(durationToFinish('2026-12-11', '2026-12-15'), 3);
  // Início no sábado conta a partir da segunda.
  assert.equal(taskFinish('2026-12-12', '1'), '2026-12-14');
  assert.equal(durationToFinish('2026-12-12', '2026-12-18'), 5);
  // Término antes do início: zero (a janela recusa).
  assert.equal(durationToFinish('2026-12-14', '2026-12-11'), 0);
  assert.equal(taskFinish('2026-12-11', 'x'), '');
});

test('início mínimo pelas predecessoras: fim da mais tardia mais a espera, em dias úteis', () => {
  const activities = new Map([
    ['a', block('a', '2026-12-07', 5)], // termina sex 11/12; livre seg 14/12
    ['c', block('c', '2026-12-01', 3)], // termina qui 03/12
  ]);
  assert.equal(
    earliestStart(
      [
        { predecessorId: 'a', kind: 'fs', lag: '2' },
        { predecessorId: 'c', kind: 'fs', lag: '0' },
      ],
      activities,
    ),
    '2026-12-16',
  );
  assert.equal(earliestStart([{ predecessorId: 'x', kind: 'fs', lag: '0' }], activities), undefined);
});
