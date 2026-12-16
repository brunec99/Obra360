import test from 'node:test';
import assert from 'node:assert/strict';
import { deadlineDelay, type LobActivity, type LobBaseline, type LobLocal, type LobService } from '../src/domain/lob';
import {
  dragShifts,
  GEOMETRY,
  lobLayout,
  milestoneX,
  predecessorChoices,
  WHOLE_WORK_KEY,
  WHOLE_WORK_NAME,
  wholeWorkLabel,
} from '../src/modules/longo-prazo/lob/lob-model';
import {
  MILESTONE_STRIP_H,
  printChart,
  printPackages,
  printSummary,
  printWholeWorkLabel,
  ROWS_H,
  visibleActivities,
} from '../src/modules/longo-prazo/lob/lob-print-layout';

/** Marcos no desenho e na impressão (16/12/2026, pedido da Giovanna, regras 17 a 20 do modelo). Obra com L1 e L2,
 * Estrutura de 5 dias úteis em cada local e o serviço "Marcos": um marco no L1 no último dia da estrutura dele e um
 * marco da obra inteira (sem local) em 13/11, com prazo em 11/11 (passou 2 dias úteis). */

const NOW = '2026-11-11T12:00:00.000Z';
const local = (id: string, orderIndex: number): LobLocal => ({ id, workId: 'w', name: id, orderIndex, createdAt: NOW, updatedAt: NOW });
const EST: LobService = { id: 'EST', workId: 'w', name: 'Estrutura', color: '#2a78d6', orderIndex: 0, createdAt: NOW, updatedAt: NOW };
const MAR: LobService = {
  id: 'MAR',
  workId: 'w',
  name: 'Fim da estrutura',
  color: '#7c3aed',
  orderIndex: 1,
  milestone: true,
  createdAt: NOW,
  updatedAt: NOW,
};
const act = (
  id: string,
  serviceId: string,
  localId: string | null,
  start: string,
  durationDays: number,
  extra: Partial<LobActivity> = {},
): LobActivity => ({
  id,
  workId: 'w',
  serviceId,
  localId,
  start,
  durationDays,
  createdAt: NOW,
  updatedAt: NOW,
  ...extra,
});
const ACTIVITIES = [
  act('e1', 'EST', 'L1', '2026-11-02', 5),
  act('e2', 'EST', 'L2', '2026-11-09', 5),
  act('m1', 'MAR', 'L1', '2026-11-06', 0),
  act('w1', 'MAR', null, '2026-11-13', 0, { deadline: '2026-11-11' }),
];
const DATA = { locals: [local('L1', 0), local('L2', 1)], services: [EST, MAR], activities: ACTIVITIES };
const layoutOf = (extra: Partial<Parameters<typeof lobLayout>[0]> = {}) =>
  lobLayout({ data: DATA, zoom: 'semana', availableWidth: 1200, today: '2026-11-11', ...extra });

test('marco no local: losango no fim do dia, no meio da linha, sem repartir a linha em faixas', () => {
  const layout = layoutOf();
  const l1 = layout.rows.find(r => r.local.id === 'L1')!;
  // A estrutura do L1 termina no mesmo dia do marco: se o marco entrasse nas faixas, a linha viraria duas.
  assert.equal(l1.lanes, 1);
  assert.equal(l1.height, GEOMETRY.row);
  const m1 = layout.blockById.get('m1')!;
  assert.equal(m1.shape, 'diamond');
  assert.equal(m1.row, l1);
  assert.equal(m1.startX, milestoneX(layout.xOf, '2026-11-06'));
  assert.equal(m1.finishX, m1.startX);
  assert.equal(m1.cy, l1.y + l1.height / 2);
  // A caixa do clique tem 2 px de folga em volta do losango.
  assert.equal(m1.w, 2 * (GEOMETRY.milestone + 2));
  assert.equal(m1.x + m1.w / 2, m1.startX);
  // A barra continua com a linha inteira.
  const e1 = layout.blockById.get('e1')!;
  assert.equal(e1.shape, 'bar');
  assert.equal(e1.h, l1.height - 2 * GEOMETRY.blockPad);
  assert.equal(e1.finishX, e1.x + e1.w);
});

test('marco da obra inteira: linha na faixa de cima, sem linha de local, com o nome e o atraso do prazo', () => {
  const layout = layoutOf();
  assert.equal(layout.wholeWork.length, 1);
  const w1 = layout.wholeWork[0];
  assert.equal(w1.shape, 'line');
  assert.equal(w1.row, null);
  assert.equal(w1.local.id, WHOLE_WORK_KEY);
  assert.equal(w1.local.name, WHOLE_WORK_NAME);
  assert.equal(layout.blockById.get('w1'), w1);
  assert.equal(w1.startX, milestoneX(layout.xOf, '2026-11-13'));
  // A faixa fica entre o cabeçalho e os locais; os locais descem a altura dela.
  assert.equal(layout.stripY, GEOMETRY.top);
  assert.equal(layout.stripH, GEOMETRY.strip);
  assert.equal(layout.top, GEOMETRY.top + GEOMETRY.strip);
  assert.equal(Math.min(...layout.rows.map(r => r.y)), layout.top);
  assert.equal(layout.height, layout.top + layout.innerH + layout.bottom);
  // Prazo 11/11, marco 13/11: 2 dias úteis além do prazo, no selo e no texto da faixa.
  assert.equal(w1.overdue, deadlineDelay(ACTIVITIES[3]));
  assert.equal(w1.overdue, 2);
  assert.ok(w1.label?.endsWith('· +2 d.u.'), w1.label);
  assert.ok(w1.label?.startsWith('Fim da estrutura'), w1.label);
  // O marco sem prazo não tem atraso.
  assert.equal(layout.blockById.get('m1')!.overdue, 0);
});

test('marco da obra inteira aparece com qualquer filtro de local; sem ele, a faixa some', () => {
  const filtered = layoutOf({ visibleLocalIds: new Set(['L2']) });
  assert.deepEqual(
    filtered.rows.map(r => r.local.id),
    ['L2'],
  );
  assert.deepEqual(
    filtered.wholeWork.map(b => b.activity.id),
    ['w1'],
  );
  assert.equal(filtered.blockById.get('m1'), undefined);
  // Serviço escondido leva o marco junto; sem marco da obra, nada de faixa e os locais encostam no topo.
  const hidden = layoutOf({ hiddenServiceIds: new Set(['MAR']) });
  assert.equal(hidden.wholeWork.length, 0);
  assert.equal(hidden.stripH, 0);
  assert.equal(hidden.top, GEOMETRY.top);
});

test('texto do marco da obra: encolhe o nome e mantém o atraso; sem espaço, só o atraso ou nada', () => {
  assert.equal(wholeWorkLabel('Habite-se', '2027-04-30', 0, 400), 'Habite-se · 30/04');
  assert.equal(wholeWorkLabel('Habite-se', '2027-04-30', 3, 400), 'Habite-se · 30/04 · +3 d.u.');
  const short = wholeWorkLabel('Vistoria do Corpo de Bombeiros', '2027-04-30', 3, 100);
  assert.ok(short.endsWith('… · +3 d.u.'), short);
  assert.ok(short.length <= Math.floor(100 / 6.2), short);
  assert.equal(wholeWorkLabel('Habite-se', '2027-04-30', 0, 10), '');
  assert.equal(wholeWorkLabel('Habite-se', '2027-04-30', 3, 50), '+3 d.u.');
});

test('linha de base: o marco que mudou de dia ganha o losango (ou a linha) tracejado no dia antigo', () => {
  const baseline: LobBaseline = {
    id: 'b',
    workId: 'w',
    name: 'Contrato',
    automatic: false,
    createdBy: 'u',
    createdAt: NOW,
    snapshot: [
      { activityId: 'e1', serviceId: 'EST', localId: 'L1', start: '2026-11-02', durationDays: 5 },
      { activityId: 'm1', serviceId: 'MAR', localId: 'L1', start: '2026-11-04', durationDays: 0 },
      { activityId: 'w1', serviceId: 'MAR', localId: null, start: '2026-11-12', durationDays: 0 },
    ],
  };
  const layout = layoutOf({ baseline });
  // A estrutura não mudou: sem fantasma.
  assert.deepEqual(
    layout.ghosts.map(g => [g.activityId, g.shape]),
    [
      ['m1', 'diamond'],
      ['w1', 'line'],
    ],
  );
  const [m1, w1] = layout.ghosts;
  assert.equal(m1.finishX, milestoneX(layout.xOf, '2026-11-04'));
  assert.equal(m1.x + m1.w / 2, m1.finishX);
  assert.equal(m1.cy, layout.blockById.get('m1')!.cy);
  assert.equal(w1.finishX, milestoneX(layout.xOf, '2026-11-12'));
  assert.equal(w1.y, layout.top);
  assert.equal(w1.h, layout.innerH);
});

test('arrasto: o marco anda o mesmo que o dia dele e não muda de tamanho; o da obra fica na chave própria', () => {
  const layout = layoutOf();
  const moved = [
    { ...ACTIVITIES[2], start: '2026-11-10' },
    { ...ACTIVITIES[3], start: '2026-11-17' },
  ];
  const shifts = dragShifts(layout, moved);
  const m1 = shifts.get('L1')!.get('m1')!;
  assert.equal(m1.dx, Math.round((layout.xOf('2026-11-10') - layout.xOf('2026-11-06')) * 100) / 100);
  assert.equal(m1.w, layout.blockById.get('m1')!.w);
  const w1 = shifts.get(WHOLE_WORK_KEY)!.get('w1')!;
  assert.equal(w1.dx, Math.round((layout.xOf('2026-11-17') - layout.xOf('2026-11-13')) * 100) / 100);
  assert.equal(w1.start, '2026-11-17');
});

test('predecessora: o marco da obra entra na lista como "Obra inteira", depois do local mais alto', () => {
  const choices = predecessorChoices({ ...DATA, dependencies: [] }, 'e2');
  assert.deepEqual(
    choices.map(c => c.label),
    ['Estrutura · L1', 'Fim da estrutura · L1', `Fim da estrutura · ${WHOLE_WORK_NAME}`],
  );
});

// ─── Impressão ──────────────────────────────────────────────────────────────────

const PRINT = { ...DATA, calendar: undefined };
const percents = { e1: 100, m1: 100 };

test('impressão: losango no local, linha da obra inteira na faixa de cima e a faixa tira altura dos locais', () => {
  const chart = printChart({ data: PRINT, today: '2026-11-11', percents });
  assert.equal(chart.stripH, MILESTONE_STRIP_H);
  assert.equal(chart.rowHeight <= (ROWS_H - MILESTONE_STRIP_H) / 2, true);
  const rows = chart.sheets[0];
  // De cima para baixo: L2 e depois L1, abaixo da faixa.
  assert.deepEqual(
    rows.map(r => [r.local.id, r.y]),
    [
      ['L2', MILESTONE_STRIP_H],
      ['L1', MILESTONE_STRIP_H + chart.rowHeight],
    ],
  );
  const l1 = rows[1].blocks;
  assert.deepEqual(
    l1.map(b => [b.id, b.shape]),
    [
      ['e1', 'bar'],
      ['m1', 'diamond'],
    ],
  );
  const m1 = l1[1];
  // O losango é centrado no fim do dia dele, como na tela; cumprido = 100.
  const e1 = l1[0];
  assert.ok(Math.abs(m1.x + m1.width / 2 - (e1.x + e1.width)) < 1e-9, `${m1.x + m1.width / 2} ≠ ${e1.x + e1.width}`);
  assert.equal(m1.measured, 100);
  assert.equal(m1.late, false);
  // A barra não divide a linha com o marco: ocupa a altura toda (menos o respiro).
  assert.ok(e1.height > chart.rowHeight * 0.6);
  assert.equal(chart.wholeWork.length, 1);
  const [w1] = chart.wholeWork;
  assert.equal(w1.id, 'w1');
  assert.equal(w1.overdue, 2);
  assert.equal(w1.late, true);
  assert.ok(w1.label.endsWith('· +2 d.u.'), w1.label);
});

test('impressão: sem marco da obra não há faixa; filtro de local mantém o marco da obra', () => {
  const noWhole = printChart({ data: { ...PRINT, activities: ACTIVITIES.slice(0, 3) }, today: '2026-11-11', percents });
  assert.equal(noWhole.stripH, 0);
  assert.equal(noWhole.sheets[0][0].y, 0);
  assert.equal(noWhole.wholeWork.length, 0);
  assert.deepEqual(
    visibleActivities({ data: PRINT, visibleLocalIds: new Set(['L2']) }).map(a => a.id),
    ['e2', 'w1'],
  );
  assert.equal(printWholeWorkLabel('Habite-se', '2027-04-30', 1, 400), 'Habite-se · 30/04 · +1 d.u.');
});

test('impressão: o quadro de pacotes conta os marcos cumpridos e o resumo separa blocos e marcos', () => {
  const packages = printPackages([EST, MAR], ACTIVITIES, percents);
  const mar = packages.find(p => p.id === 'MAR')!;
  // Serviço só de marcos: 1 de 2 cumprido = 50%.
  assert.equal(mar.measured, 50);
  assert.equal(mar.start, '2026-11-06');
  assert.equal(mar.finish, '2026-11-13');
  // A estrutura segue pela duração: L1 inteiro (5 d.u.) e L2 nada = 50%.
  assert.equal(packages.find(p => p.id === 'EST')!.measured, 50);
  const chart = printChart({ data: PRINT, today: '2026-11-11', percents });
  const summary = printSummary(chart, packages);
  assert.ok(summary.includes('2 blocos'), summary);
  assert.ok(summary.includes('2 marcos'), summary);
  // Atrasados: o marco da obra (prazo estourado) e a estrutura do L2 (prevista em 60% e sem medição).
  assert.ok(summary.includes('2 atrasados'), summary);
});
