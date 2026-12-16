import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  emptyLobData,
  type LobActivity,
  type LobData,
  type LobLocal,
  type LobMeasurement,
  type LobMeasurementItem,
  type LobPhoto,
  type LobService,
} from '../src/domain/lob';
import { MeasurementPrint } from '../src/modules/longo-prazo/lob/measurement-print';
import { measurementReport, milestoneStatus } from '../src/modules/longo-prazo/lob/measurement-report';
import { buildSheet } from '../src/modules/longo-prazo/lob/measurement-sheet';
import { WHOLE_WORK_NAME } from '../src/modules/longo-prazo/lob/lob-model';

/** Marco na medição (16/12/2026, pedido da Giovanna, regra 20 do modelo). Obra com Térreo e P2, Estrutura de 10
 * dias úteis em cada um, o marco "Laje do P2" no P2 em 13/11 e o marco da obra inteira "Vistoria" em 18/11. M1
 * (20/11) mede a estrutura do térreo em 100% e marca a laje como cumprida (com foto e sem data real); a vistoria
 * passou do dia sem ser cumprida. M2 (27/11) fica em aberto. */

const NOW = '2026-11-01T12:00:00.000Z';
const W = 'obra-1';
const local = (id: string, name: string, orderIndex: number): LobLocal => ({
  id,
  workId: W,
  name,
  orderIndex,
  createdAt: NOW,
  updatedAt: NOW,
});
const service = (id: string, name: string, orderIndex: number, milestone = false): LobService => ({
  id,
  workId: W,
  name,
  color: '#1a719f',
  orderIndex,
  ...(milestone ? { milestone: true } : {}),
  createdAt: NOW,
  updatedAt: NOW,
});
const act = (
  id: string,
  serviceId: string,
  localId: string | null,
  start: string,
  durationDays: number,
  extra: Partial<LobActivity> = {},
): LobActivity => ({
  id,
  workId: W,
  serviceId,
  localId,
  start,
  durationDays,
  createdAt: NOW,
  updatedAt: NOW,
  ...extra,
});
const round = (id: string, number: number, date: string, status: LobMeasurement['status'] = 'closed'): LobMeasurement => ({
  id,
  workId: W,
  number,
  date,
  status,
  createdBy: 'u1',
  ...(status === 'closed' ? { closedBy: 'u2', closedAt: `${date}T18:00:00.000Z` } : {}),
  createdAt: NOW,
  updatedAt: NOW,
});
const item = (measurementId: string, activityId: string, value: number, previousValue: number): LobMeasurementItem => ({
  id: `${measurementId}-${activityId}`,
  measurementId,
  workId: W,
  activityId,
  value,
  previousValue,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
const photo = (id: string, measurementId: string, activityId: string): LobPhoto => ({
  id,
  itemId: `${measurementId}-${activityId}`,
  measurementId,
  workId: W,
  activityId,
  storagePath: `${id}.jpg`,
  thumbPath: `${id}-t.jpg`,
  createdBy: 'u1',
  createdAt: '2026-11-20T14:00:00.000Z',
  url: `https://fotos/${id}.jpg`,
});

const BLOCKS = [act('est-t', 'est', 't', '2026-11-02', 10), act('est-p2', 'est', 'p2', '2026-11-16', 10)];
const MILESTONES = [act('laje', 'mar', 'p2', '2026-11-13', 0), act('vist', 'mar', null, '2026-11-18', 0)];
function data(withMilestones = true): LobData {
  return {
    ...emptyLobData(),
    locals: [local('t', 'Térreo', 1), local('p2', 'P2', 2)],
    services: [service('est', 'Estrutura', 1), ...(withMilestones ? [service('mar', 'Marcos', 2, true)] : [])],
    activities: withMilestones ? [...BLOCKS, ...MILESTONES] : BLOCKS,
    measurements: [round('m1', 1, '2026-11-20'), round('m2', 2, '2026-11-27', 'open')],
    items: [item('m1', 'est-t', 100, 0), ...(withMilestones ? [item('m1', 'laje', 100, 0)] : [])],
    photos: withMilestones ? [photo('f1', 'm1', 'laje')] : [],
  };
}
const report = (id: string, d = data()) =>
  measurementReport({ data: d, measurement: d.measurements.find(m => m.id === id)!, authorName: () => 'Jonatan' });

test('folha: o marco vem marcado como marco e o da obra inteira entra no grupo "Obra inteira", no topo', () => {
  const d = data();
  const sheet = buildSheet(d, d.measurements[1]);
  const all = [...sheet.current, ...sheet.future, ...sheet.done];
  const vist = all.find(r => r.activity.id === 'vist')!;
  assert.equal(vist.milestone, true);
  assert.equal(vist.local.name, WHOLE_WORK_NAME);
  // Passou do dia sem ser cumprido: atrasado, na aba atual.
  assert.equal(vist.late, true);
  assert.ok(sheet.current.includes(vist));
  assert.equal(sheet.current[0], vist);
  // A laje foi cumprida na M1: vai para os concluídos.
  assert.ok(sheet.done.some(r => r.activity.id === 'laje' && r.milestone && r.previous === 100));
  assert.equal(all.find(r => r.activity.id === 'est-p2')!.milestone, false);
});

test('relatório: marco sai "Cumprido em" com a data da medição (sem data real) ou "não cumprido"', () => {
  const r = report('m1');
  assert.equal(r.groups[0].local, WHOLE_WORK_NAME);
  const rows = r.groups.flatMap(g => g.rows);
  const laje = rows.find(row => row.id === 'laje')!;
  assert.equal(laje.milestone, true);
  assert.equal(laje.metOn, '2026-11-20');
  assert.equal(laje.status, 'Cumprido em 20/11');
  assert.equal(laje.remark, '');
  const vist = rows.find(row => row.id === 'vist')!;
  assert.equal(vist.status, 'não cumprido');
  assert.equal(vist.metOn, undefined);
  // A legenda da foto do marco diz a situação, sem percentual.
  assert.equal(r.photoGroups.find(g => g.id === 'laje')!.caption, 'Marco · Cumprido em 20/11');
  // As linhas de bloco seguem sem os campos do marco.
  assert.equal(rows.find(row => row.id === 'est-t')!.milestone, undefined);
});

test('relatório: com data real, "Cumprido em" usa a data real', () => {
  const d = data();
  d.activities = d.activities.map(a => (a.id === 'laje' ? { ...a, actualStart: '2026-11-12', actualFinish: '2026-11-12' } : a));
  const laje = report('m1', d)
    .groups.flatMap(g => g.rows)
    .find(row => row.id === 'laje')!;
  assert.equal(laje.status, 'Cumprido em 12/11');
  assert.equal(milestoneStatus(undefined, false), 'a cumprir');
});

test('relatório: o marco não muda o avanço físico, o previsto nem o IDP da medição', () => {
  const withM = report('m1');
  const without = report('m1', data(false));
  assert.deepEqual(
    withM.series.map(p => [p.real, p.planned, p.idp]),
    without.series.map(p => [p.real, p.planned, p.idp]),
  );
  assert.equal(withM.cards[0].value, without.cards[0].value);
  assert.equal(withM.cards[2].value, without.cards[2].value);
});

test('folha impressa: a linha do marco mostra a situação no lugar dos percentuais', () => {
  const html = renderToStaticMarkup(createElement(MeasurementPrint, { report: report('m1'), printedAt: '2026-11-20T18:00:00.000Z' }));
  assert.ok(html.includes('Cumprido em 20/11'), 'sem "Cumprido em"');
  assert.ok(html.includes('não cumprido'), 'sem "não cumprido"');
  assert.ok(html.includes('(marco)'), 'sem a marca do marco');
});
