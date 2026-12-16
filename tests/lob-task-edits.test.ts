import test from 'node:test';
import assert from 'node:assert/strict';
import type { LobActivity, LobDependency, LobLinkType } from '../src/domain/lob';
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
const link = (id: string, predecessorId: string, successorId: string, lagDays = 0, extra: Partial<LobDependency> = {}): LobDependency => ({
  id,
  workId: W,
  predecessorId,
  successorId,
  lagDays,
  kind: 'fs',
  createdAt: NOW,
  ...extra,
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
      { predecessorId: 'e', kind: 'fs', type: 'TI', lag: '3' },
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
        { ...before, predecessors: [...before.predecessors, { predecessorId: 'a', kind: 'fs', type: 'TI', lag: '0' }] },
        TODAY,
      ),
    /duas vezes/,
  );
  assert.throws(
    () => lobTaskCommands(target, before, { ...before, predecessors: [{ predecessorId: '', kind: 'fs', type: 'TI', lag: '0' }] }, TODAY),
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
        { predecessorId: 'a', kind: 'fs', type: 'TI', lag: '2' },
        { predecessorId: 'c', kind: 'fs', type: 'TI', lag: '0' },
      ],
      activities,
    ),
    '2026-12-16',
  );
  assert.equal(earliestStart([{ predecessorId: 'x', kind: 'fs', type: 'TI', lag: '0' }], activities), undefined);
});

// ─── Tipos de ligação e marcos (16/12/2026, pedido da Giovanna, regras 17 a 23 do modelo) ─────────────

test('ao abrir, cada predecessora traz o tipo (sem tipo gravado = TI; equipe segue = TI)', () => {
  const values = lobTaskValues(
    target,
    [link('d1', 'a', 'b', 0, { type: 'II' }), link('d2', 'c', 'b', 2), link('d4', 'y', 'b', 0, { kind: 'crew' })],
    undefined,
  );
  assert.deepEqual(
    values.predecessors.map(r => [r.dependencyId, r.type]),
    [
      ['d1', 'II'],
      ['d2', 'TI'],
      ['d4', 'TI'],
    ],
  );
  assert.equal(values.milestone, false);
  assert.equal(values.deadline, '');
});

test('tipo mudado vai no update_dependency (com a espera só se ela mudou); ligação nova leva o tipo quando não é TI', () => {
  const before = initial();
  const after: LobTaskValues = {
    ...before,
    predecessors: [
      { ...before.predecessors[0], type: 'II' },
      { ...before.predecessors[1], type: 'TT', lag: '-1' },
      { predecessorId: 'e', kind: 'fs', type: 'IT', lag: '0' },
      { predecessorId: 'f', kind: 'fs', type: 'TI', lag: '1' },
    ],
  };
  assert.deepEqual(lobTaskCommands(target, before, after, TODAY), [
    { type: 'update_dependency', dependencyId: 'd1', linkType: 'II' },
    { type: 'update_dependency', dependencyId: 'd2', lagDays: -1, linkType: 'TT' },
    { type: 'add_dependency', workId: W, predecessorId: 'e', successorId: 'b', lagDays: 0, kind: 'fs', linkType: 'IT' },
    { type: 'add_dependency', workId: W, predecessorId: 'f', successorId: 'b', lagDays: 1, kind: 'fs' },
  ]);
  // "Equipe segue" é sempre TI (regra 21).
  const crew = { ...before, predecessors: [{ predecessorId: 'y', kind: 'crew' as const, type: 'II' as LobLinkType, lag: '0' }] };
  assert.throws(() => lobTaskCommands(target, before, crew, TODAY), /equipe segue/);
});

test('início mínimo pelo tipo: II conta do início, TT e IT pela duração do bloco, TI para o marco cai no último dia', () => {
  const activities = new Map([['a', block('a', '2026-12-07', 5)]]); // seg 07/12 a sex 11/12
  const row = (type: LobLinkType, lag = '0') => [{ predecessorId: 'a', kind: 'fs' as const, type, lag }];
  assert.equal(earliestStart(row('TI'), activities, undefined, 3), '2026-12-14');
  assert.equal(earliestStart(row('II', '2'), activities, undefined, 3), '2026-12-09');
  // TT: o bloco de 3 dias termina na sexta 11/12, junto com a predecessora; começa na quarta 09/12.
  assert.equal(earliestStart(row('TT'), activities, undefined, 3), '2026-12-09');
  // IT: termina no dia em que a predecessora começa (seg 07/12): bloco de 3 dias começa qui 03/12.
  assert.equal(earliestStart(row('IT'), activities, undefined, 3), '2026-12-03');
  // Marco (duração 0) ligado por TI: o último dia da predecessora (regra 18).
  assert.equal(earliestStart(row('TI'), activities, undefined, 0), '2026-12-11');
});

test('marco: a duração fica em zero e não vai; a data e o prazo (vazio = nulo) vão no update_activity', () => {
  const marco = block('m', '2026-12-11', 0, { deadline: '2026-12-15' });
  const before = lobTaskValues(marco, [], { milestone: true });
  assert.equal(before.milestone, true);
  assert.equal(before.duration, '0');
  assert.equal(before.deadline, '2026-12-15');
  assert.deepEqual(lobTaskCommands(marco, before, before, TODAY), []);
  assert.deepEqual(lobTaskCommands(marco, before, { ...before, start: '2026-12-14', duration: '5', deadline: '' }, TODAY), [
    { type: 'update_activity', activityId: 'm', start: '2026-12-14', deadline: null },
  ]);
  assert.deepEqual(lobTaskCommands(marco, before, { ...before, deadline: '2026-12-18' }, TODAY), [
    { type: 'update_activity', activityId: 'm', deadline: '2026-12-18' },
  ]);
  assert.throws(() => lobTaskCommands(marco, before, { ...before, start: '' }, TODAY), /data do marco/);
  assert.throws(() => lobTaskCommands(marco, before, { ...before, deadline: '2026-13-40' }, TODAY), /prazo inválida/);
  // Bloco comum não manda prazo, mesmo que o campo venha preenchido.
  assert.deepEqual(lobTaskCommands(target, initial(), { ...initial(), deadline: '2026-12-20' }, TODAY), []);
});
