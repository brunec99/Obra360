import test from 'node:test';
import assert from 'node:assert/strict';
import type { LobActivity, LobLocal, LobMeasurement, LobMeasurementItem, LobService } from '../src/domain/lob';
import { lobPerformance } from '../src/domain/lob-performance';
import {
  attachPrevisionBaseline,
  baselineDatesEntry,
  buildPrevisionBaseline,
  previsionBaselineDates,
  type PrevisionBaselineRow,
} from '../src/domain/lob-prevision-baseline';
import type { PrevisionSchedule } from '../src/domain/lob-prevision-import';

/** Novembro de 2026: 02/11 é segunda-feira; 07 e 08/11, fim de semana. */
const NOW = '2026-12-09T12:00:00.000Z';
const W = 'obra-1';
const stamp = { workId: W, createdAt: NOW, updatedAt: NOW };
const service = (id: string, name: string, orderIndex: number): LobService => ({ id, name, color: '#1a719f', orderIndex, ...stamp });
const local = (id: string, name: string, orderIndex: number): LobLocal => ({ id, name, orderIndex, ...stamp });
const act = (id: string, serviceId: string, localId: string, start: string, durationDays: number): LobActivity => ({
  id,
  serviceId,
  localId,
  start,
  durationDays,
  ...stamp,
});
const measurement = (id: string, number: number, date: string): LobMeasurement => ({
  id,
  number,
  date,
  status: 'closed',
  createdBy: 'u1',
  ...stamp,
});
const item = (measurementId: string, activityId: string, value: number): LobMeasurementItem => ({
  id: `${measurementId}-${activityId}`,
  measurementId,
  activityId,
  value,
  previousValue: 0,
  createdBy: 'u1',
  ...stamp,
});
const row = (name: string, location: string, baselineStart?: string, baselineEnd?: string): PrevisionBaselineRow => ({
  name,
  location,
  baselineStart,
  baselineEnd,
});
const options = { id: 'b-prev', workId: W, name: 'Prevision — linha de base ativa (09/12/2026)', actorId: 'u1', now: NOW };

test('datas por bloco: nomes normalizados, atividade sem as duas datas fica fora e a primeira vence', () => {
  const dates = previsionBaselineDates([
    row('Alvenaria ', '2º PAV', '2026-11-03T00:00:00Z', '2026-11-14T23:59:59Z'),
    row('alvenaria', '2º pav', '2026-12-01', '2026-12-05'),
    row('Fiação', '2º PAV'),
    row('Pintura', '3º PAV', '2026-11-10', '2026-11-05'),
  ]);
  assert.equal(dates.size, 2);
  assert.deepEqual(dates.get('alvenaria|2º pav'), { start: '2026-11-03', finish: '2026-11-14' });
  // Término antes do início vale um dia só.
  assert.deepEqual(dates.get('pintura|3º pav'), { start: '2026-11-10', finish: '2026-11-10' });
});

test('conversão para o bloco da foto: início no sábado vai para segunda, término no domingo volta para sexta', () => {
  assert.deepEqual(baselineDatesEntry('2026-11-07', '2026-11-15'), { start: '2026-11-09', durationDays: 5, finish: '2026-11-13' });
  assert.deepEqual(baselineDatesEntry('2026-11-03', '2026-11-03'), { start: '2026-11-03', durationDays: 1, finish: '2026-11-03' });
});

test('carga pela API: os blocos ganham as datas da linha de base e a foto passa a sair por elas', () => {
  const schedule: PrevisionSchedule = {
    services: ['Alvenaria', 'Fiação'],
    locals: [{ name: '2º PAV', group: 'pavimento_tipo' }],
    blocks: [
      { serviceName: 'Alvenaria', localName: '2º PAV', start: '2026-11-09', finish: '2026-11-13', workDays: 5, percent: 0 },
      { serviceName: 'Fiação', localName: '2º PAV', start: '2026-11-16', finish: '2026-11-20', workDays: 5, percent: 0 },
    ],
    warnings: [],
  };
  const attached = attachPrevisionBaseline(schedule, [row('ALVENARIA', '2º PAV', '2026-11-03', '2026-11-06'), row('Fiação', '2º PAV')]);
  assert.equal(attached.withBase, 1);
  assert.equal(attached.without, 1);
  assert.equal(attached.schedule.baseDates, true);
  assert.equal(attached.schedule.blocks[0].baseStart, '2026-11-03');
  assert.equal(attached.schedule.blocks[0].baseFinish, '2026-11-06');
  assert.equal(attached.schedule.blocks[1].baseStart, undefined);
  // O cronograma original não muda.
  assert.equal(schedule.baseDates, undefined);
});

test('obra já carregada: linha de base manual pelo nome do serviço e do local; sem par e sem base ficam fora', () => {
  const data = {
    services: [service('s1', 'Alvenaria', 0), service('s2', 'Fiação', 1), service('s3', 'Pintura', 2)],
    locals: [local('l1', '2º PAV', 0), local('l2', '3º PAV', 1)],
    activities: [act('a1', 's1', 'l1', '2026-11-16', 5), act('a2', 's2', 'l1', '2026-11-16', 5), act('a3', 's3', 'l2', '2026-11-23', 5)],
  };
  const built = buildPrevisionBaseline(
    data,
    [row('Alvenaria', '2º PAV', '2026-11-02T00:00:00Z', '2026-11-06T23:59:59Z'), row('Fiação', '2º PAV')],
    options,
  );
  assert.equal(built.matched, 2);
  assert.equal(built.withBase, 1);
  assert.deepEqual(built.unmatched, ['Pintura › 3º PAV']);
  assert.equal(built.baseline.automatic, false);
  assert.equal(built.baseline.name, options.name);
  assert.deepEqual(built.baseline.snapshot, [
    { activityId: 'a1', serviceId: 's1', localId: 'l1', start: '2026-11-02', durationDays: 5, finish: '2026-11-06' },
  ]);

  // O IDP passa a sair contra a linha de base do Prevision: em 13/11 nada estava planejado pelo
  // cronograma atual (tudo começa em 16/11), mas a alvenaria já devia estar pronta pela linha de base.
  // Sem a linha de base não há IDP (22/12/2026: o planejado nunca sai do cronograma atual).
  const performance = {
    ...data,
    measurements: [measurement('m1', 1, '2026-11-13')],
    items: [item('m1', 'a1', 50)],
    costs: [],
  };
  assert.equal(lobPerformance({ ...performance, baselines: [] }).status, 'no-baseline');
  const withBase = lobPerformance({ ...performance, baselines: [built.baseline] });
  assert.equal(withBase.status, 'ok');
  assert.equal(withBase.baseline?.name, options.name);
  assert.ok(Math.abs(withBase.point!.idp! - 0.5) < 1e-9);
});
