import test from 'node:test';
import assert from 'node:assert/strict';
import type { LobActivity, LobBaseline, LobLocal, LobService } from '../src/domain/lob';
import {
  LOCALS_PER_SHEET,
  PLOT_W,
  ROW_MAX_H,
  ROWS_H,
  lobPrintFileName,
  packageRows,
  periodText,
  printCards,
  printChart,
  printFilters,
  printPackages,
  printRuler,
  printSummary,
  printWindow,
  visibleActivities,
} from '../src/modules/longo-prazo/lob/lob-print-layout';

/** Impressão da Linha de Balanço (03/12/2026, modelo aprovado com 12 regras). Obra com pavimentos P1..Pn,
 * Estrutura (10 dias úteis) e Alvenaria (10 dias úteis) começando em segundas; hoje é 03/12/2026. */

const TODAY = '2026-12-03';
const STAMP = { createdAt: '2026-11-01T12:00:00.000Z', updatedAt: '2026-11-01T12:00:00.000Z' };
const local = (n: number): LobLocal => ({ id: `p${n}`, workId: 'w', name: `P${n}`, orderIndex: n, ...STAMP });
const EST: LobService = { id: 's-est', workId: 'w', name: 'Estrutura', color: '#2a78d6', orderIndex: 1, ...STAMP };
const ALV: LobService = { id: 's-alv', workId: 'w', name: 'Alvenaria', color: '#eb6834', orderIndex: 2, ...STAMP };
const block = (id: string, service: LobService, localId: string, start: string, durationDays = 10): LobActivity => ({
  id,
  workId: 'w',
  serviceId: service.id,
  localId,
  start,
  durationDays,
  ...STAMP,
});

function data(locals: number, activities: LobActivity[] = []) {
  return { locals: Array.from({ length: locals }, (_, i) => local(i + 1)), services: [ALV, EST], activities, calendar: undefined };
}

test('regra 3: sem filtro de período, a folha vai do mês do primeiro início ao fim do mês do último término', () => {
  const window = printWindow(
    [
      { start: '2026-02-09', finish: '2026-03-20' },
      { start: '2026-05-04', finish: '2027-10-15' },
    ],
    undefined,
    TODAY,
  );
  assert.deepEqual(window, { start: '2026-02-01', end: '2027-10-31' });
  // O filtro da tela vale como está; sem bloco nenhum, o mês de hoje.
  assert.deepEqual(printWindow([], { start: '2026-12-03', end: '2027-03-03' }, TODAY), { start: '2026-12-03', end: '2027-03-03' });
  assert.deepEqual(printWindow([], undefined, TODAY), { start: '2026-12-01', end: '2026-12-31' });
  // Obra que terminou há pouco (ou começa logo): a folha vai até hoje, como a tela; longe de hoje, não.
  assert.deepEqual(printWindow([{ start: '2026-06-01', finish: '2026-09-02' }], undefined, TODAY), {
    start: '2026-06-01',
    end: '2026-12-31',
  });
  assert.deepEqual(printWindow([{ start: '2027-02-01', finish: '2027-09-30' }], undefined, TODAY), {
    start: '2026-12-01',
    end: '2027-09-30',
  });
  assert.deepEqual(printWindow([{ start: '2025-01-06', finish: '2025-06-30' }], undefined, TODAY), {
    start: '2025-01-01',
    end: '2025-06-30',
  });
  assert.equal(periodText({ start: '2026-02-01', end: '2027-10-31' }, false), 'período: obra inteira (02/2026 a 10/2027)');
  assert.equal(periodText({ start: '2026-12-03', end: '2027-03-03' }, true), 'período: 03/12/2026 a 03/03/2027');
});

test('regra 3: a régua cabe na largura da folha, em meses até 30 meses e em trimestres acima disso', () => {
  const months = printRuler({ start: '2026-02-01', end: '2027-10-31' });
  assert.equal(months.scale, 'month');
  assert.deepEqual(
    months.top.map(c => c.label),
    ['2026', '2027'],
  );
  assert.equal(months.bottom.length, 21);
  assert.equal(months.bottom[0].label, 'fev');
  const last = months.bottom.at(-1)!;
  assert.ok(Math.abs(last.x + last.width - PLOT_W) < 1e-6, 'o último mês fecha na borda da folha');
  // Linha forte só na virada do ano.
  assert.deepEqual(
    months.lines.filter(l => l.strong).map(l => Math.round(l.x)),
    [Math.round(months.top[1].x)],
  );

  const quarters = printRuler({ start: '2025-01-01', end: '2027-12-31' });
  assert.equal(quarters.scale, 'quarter');
  assert.deepEqual(
    quarters.bottom.map(c => c.label),
    ['T1', 'T2', 'T3', 'T4', 'T1', 'T2', 'T3', 'T4', 'T1', 'T2', 'T3', 'T4'],
  );
});

test('regras 4 e 5: só locais e serviços à vista, de cima para baixo, até 40 locais por folha', () => {
  const few = printChart({ data: data(3, [block('a', EST, 'p1', '2027-01-04')]), today: TODAY, percents: {} });
  assert.equal(few.sheets.length, 1);
  assert.deepEqual(
    few.sheets[0].map(r => r.local.name),
    ['P3', 'P2', 'P1'],
  );
  // Poucos locais não esticam a linha além do máximo.
  assert.equal(few.rowHeight, ROW_MAX_H);

  const many = printChart({ data: data(95), today: TODAY, percents: {} });
  assert.deepEqual(
    many.sheets.map(s => s.length),
    [LOCALS_PER_SHEET, LOCALS_PER_SHEET, 15],
  );
  assert.equal(many.sheets[0][0].local.name, 'P95');
  assert.equal(many.sheets[2].at(-1)!.local.name, 'P1');
  assert.ok(Math.abs(many.rowHeight * LOCALS_PER_SHEET - ROWS_H) < 1e-6, 'as 40 linhas ocupam a altura da folha');

  const d = data(4, [block('a', EST, 'p1', '2027-01-04'), block('b', ALV, 'p1', '2027-01-18'), block('c', EST, 'p4', '2027-02-01')]);
  const shown = visibleActivities({ data: d, hiddenServiceIds: new Set(['s-alv']), visibleLocalIds: new Set(['p1', 'p2']) });
  assert.deepEqual(
    shown.map(a => a.id),
    ['a'],
  );
  const filtered = printChart({
    data: d,
    today: TODAY,
    percents: {},
    hiddenServiceIds: new Set(['s-alv']),
    visibleLocalIds: new Set(['p1', 'p2']),
  });
  assert.deepEqual(
    filtered.sheets[0].map(r => r.local.id),
    ['p2', 'p1'],
  );
  assert.deepEqual(
    filtered.sheets.flat().flatMap(r => r.blocks.map(b => b.id)),
    ['a'],
  );
});

test('regras 6 a 8: medido, atraso, linha de base e caminho crítico em cada bloco', () => {
  const d = data(2, [
    block('done', EST, 'p1', '2026-11-02'),
    block('late', EST, 'p2', '2026-11-16'),
    block('next', ALV, 'p1', '2027-01-04'),
  ]);
  const baseline: LobBaseline = {
    id: 'lb',
    workId: 'w',
    name: 'LB contratual',
    automatic: false,
    createdBy: 'u1',
    createdAt: '2026-10-01T12:00:00.000Z',
    snapshot: [{ activityId: 'next', serviceId: 's-alv', localId: 'p1', start: '2026-12-14', durationDays: 10 }],
  };
  const chart = printChart({
    data: d,
    today: TODAY,
    percents: { done: 100, late: 20, next: 0 },
    baseline,
    criticalIds: new Set(['next']),
  });
  const blocks = new Map(chart.sheets.flat().flatMap(r => r.blocks.map(b => [b.id, b] as const)));
  assert.equal(blocks.get('done')!.measured, 100);
  assert.equal(blocks.get('done')!.late, false);
  assert.equal(blocks.get('late')!.late, true, 'previsto 100% até hoje e medido 20%');
  assert.equal(blocks.get('next')!.critical, true);
  assert.equal(blocks.get('done')!.critical, false);
  const next = blocks.get('next')!;
  assert.ok(next.baseline, 'bloco com linha de base ganha a barra fina');
  assert.ok(next.baseline!.x < next.x, 'a linha de base começava antes');
  assert.equal(blocks.get('done')!.baseline, undefined);
  // O nome cabe no bloco de 10 dias úteis em ~4 meses de folha; a cor é a do serviço.
  assert.equal(next.label, 'Alvenaria');
  assert.equal(next.color, ALV.color);
  // Hoje dentro do período: linha âmbar (regra 11).
  assert.ok(chart.todayX !== undefined && chart.todayX > 0 && chart.todayX < PLOT_W);
});

test('regra 6: bloco estreito numa obra longa fica sem nome; serviços simultâneos repartem a altura', () => {
  const long = data(1, [block('a', EST, 'p1', '2025-01-06', 3), block('z', EST, 'p1', '2027-12-06', 5)]);
  const chart = printChart({ data: { ...long, locals: long.locals }, today: TODAY, percents: {} });
  assert.equal(chart.sheets[0][0].blocks.find(b => b.id === 'a')!.label, '');

  const together = data(1, [block('a', EST, 'p1', '2027-01-04'), block('b', ALV, 'p1', '2027-01-06')]);
  const lanes = printChart({ data: together, today: TODAY, percents: {} }).sheets[0][0].blocks;
  assert.equal(lanes.length, 2);
  assert.notEqual(lanes[0].y, lanes[1].y);
  assert.ok(lanes[0].height < ROW_MAX_H / 2);
});

test('regra 11: marcas M1, M2 só dentro do período, em ordem de data', () => {
  const chart = printChart({
    data: data(1, [block('a', EST, 'p1', '2026-10-05')]),
    today: TODAY,
    percents: {},
    range: { start: '2026-10-01', end: '2026-10-31' },
    measurementDates: [
      { number: 2, date: '2026-10-26' },
      { number: 1, date: '2026-10-12' },
      { number: 3, date: '2026-11-09' },
    ],
  });
  assert.deepEqual(
    chart.measurements.map(m => m.label),
    ['M1', 'M2'],
  );
  assert.equal(chart.todayX, undefined, 'hoje fora do período não desenha a linha');
});

test('regra 10: pacotes na ordem do fluxo, com início, término e % medido pesado pela duração', () => {
  const acts = [block('a', EST, 'p1', '2027-01-04', 10), block('b', EST, 'p2', '2027-01-18', 30), block('c', ALV, 'p1', '2027-03-01', 10)];
  const rows = printPackages([ALV, EST], acts, { a: 100, b: 50 });
  assert.deepEqual(
    rows.map(r => r.name),
    ['Estrutura', 'Alvenaria'],
  );
  assert.equal(rows[0].start, '2027-01-04');
  assert.equal(rows[0].finish, '2027-02-26');
  assert.equal(rows[0].measured, (10 * 100 + 30 * 50) / 40);
  assert.equal(rows[1].measured, 0);
  // Serviço sem bloco à vista não entra.
  assert.equal(printPackages([ALV, EST], [acts[0]], {}).length, 1);

  assert.deepEqual(packageRows(5), { rowH: 22, shown: 5 });
  const crowded = packageRows(200);
  assert.equal(crowded.rowH, 13);
  assert.ok(crowded.shown < 200, 'o quadro corta e avisa "e mais N"');
});

test('regra 9: cartões do topo e o resumo da folha', () => {
  const cards = printCards({
    durations: {
      plan: { months: 20.5, start: '2026-02-02', finish: '2027-10-15' },
      baseline: { months: 19, start: '2026-02-02', finish: '2027-08-31' },
    },
    durationDiff: 1.5,
    planned: 42.25,
    physical: 38,
    lastMeasurement: { number: 7, date: '2026-11-30' },
    idp: { value: '0,90', label: 'atenção', alert: false },
  });
  assert.deepEqual(
    cards.map(c => c.label),
    ['Duração da linha de base', 'Duração do planejamento', 'Previsto até hoje', 'Medido', 'IDP · desempenho de prazo'],
  );
  assert.equal(cards[0].value, '19,0 meses');
  assert.equal(cards[0].hint, '02/02/2026 a 31/08/2027');
  assert.equal(cards[1].hint, '+1,5 mês');
  assert.equal(cards[1].alert, true);
  assert.equal(cards[2].value, '42,3%');
  assert.equal(cards[3].hint, 'medição nº 7 · 30/11/2026');
  assert.equal(cards[4].value, '0,90');
  assert.equal(cards[4].hint, 'atenção');

  // 12/12/2026: com linha de base, a dica do IDP traz o IDP sobre o previsto (cronograma atual).
  const withCurrent = printCards({ durations: {}, idp: { value: '0,96', label: 'atenção', alert: false, current: '1,02' } });
  assert.equal(withCurrent[4].value, '0,96');
  assert.equal(withCurrent[4].hint, 'atenção (linha de base) · sobre o previsto 1,02');

  const empty = printCards({ durations: {} });
  assert.deepEqual(
    empty.map(c => c.value),
    ['—', '—', '—', '—', '—'],
  );
  assert.equal(empty[0].hint, 'sem linha de base');
  assert.equal(empty[4].hint, 'sem medição para comparar');
  // 22/12/2026: sem IDP, o motivo do cartão da tela (sem linha de base manual não há IDP).
  const noBaseline = printCards({ durations: {}, physical: 38, idpReason: 'sem linha de base manual' });
  assert.equal(noBaseline[4].value, '—');
  assert.equal(noBaseline[4].hint, 'sem linha de base manual');

  const d = data(2, [block('a', EST, 'p1', '2026-11-02'), block('b', EST, 'p2', '2026-11-16')]);
  const chart = printChart({ data: d, today: TODAY, percents: { a: 100 } });
  const summary = printSummary(chart, printPackages(d.services, d.activities, { a: 100 }));
  assert.equal(summary, '1 serviço · 2 locais · 2 blocos · 1 atrasado · início 02/11/2026 · término 27/11/2026');
});

test('regras 4 e 12: filtros escritos no cabeçalho e nome do arquivo', () => {
  assert.equal(
    printFilters({ services: 12, visibleServices: 12, locals: 14, visibleLocals: 14, critical: false }),
    'Filtros: serviços todos · locais todos · caminho crítico desligado',
  );
  assert.equal(
    printFilters({ services: 12, visibleServices: 3, locals: 14, visibleLocals: 9, critical: true }),
    'Filtros: serviços 3 de 12 · locais 9 de 14 · caminho crítico ligado',
  );
  assert.equal(lobPrintFileName('EXE', TODAY), 'Linha de Balanço EXE - 03-12-2026');
  assert.equal(lobPrintFileName(undefined, TODAY), 'Linha de Balanço - 03-12-2026');
  assert.equal(lobPrintFileName('A/B', TODAY), 'Linha de Balanço A-B - 03-12-2026');
});
