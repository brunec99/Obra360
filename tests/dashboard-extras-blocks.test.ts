import test from 'node:test';
import assert from 'node:assert/strict';
import type { DailyPhoto, DailyReport } from '../src/domain/daily-report';
import type { ChecklistData, ChecklistEquipment, ChecklistModel, ChecklistRun } from '../src/domain/equipment-checklist';
import type { HeadcountEntry } from '../src/domain/headcount';
import type { LobActivity, LobBaseline, LobCostItem, LobMeasurement, LobMeasurementItem, LobService } from '../src/domain/lob';
import type { PendingCard } from '../src/domain/pending-board';
import type { ProductionEntry } from '../src/domain/production';
import type { SiengeCrewLine } from '../src/domain/sienge-daily-report';
import {
  buildChecklistBlock,
  buildCostBlock,
  buildDailyBlock,
  buildDailyCrew,
  buildDailyResponsibles,
  buildHeadcountBlock,
  buildLobBlock,
  buildProductionBlock,
  buildRestrictionsBlock,
  dailyMarksByWork,
  dashboardExtrasPath,
  localDay,
  workdayCoverage,
} from '../src/modules/dashboard/extras/blocks';
import type { ExtrasRange } from '../src/modules/dashboard/extras/types';

/** Blocos dos quadros novos dos dashboards (12/11/2026). Semana de 09/11 (segunda) a 14/11/2026 (sábado). */

const NOW = '2026-11-11T12:00:00.000Z';
const W = 'obra-1';
const WEEK: ExtrasRange = { start: '2026-11-09', end: '2026-11-14', today: '2026-11-14' };

// ─── Cobertura de dias úteis ─────────────────────────────────────────────────────────────────────────

test('cobertura: no sábado a semana cobra os cinco dias úteis e lista os que faltaram', () => {
  const coverage = workdayCoverage(['2026-11-09', '2026-11-10', '2026-11-12', '2026-11-14'], WEEK);
  assert.deepEqual(coverage, { expected: 5, launched: 3, missing: ['2026-11-11', '2026-11-13'], missingCount: 2 });
});

test('cobertura: hoje não conta como falta, e o feriado nacional não é dia esperado', () => {
  // Quarta-feira: só segunda e terça são cobradas.
  assert.deepEqual(workdayCoverage(['2026-11-09'], { ...WEEK, today: '2026-11-11' }), {
    expected: 2,
    launched: 1,
    missing: ['2026-11-10'],
    missingCount: 1,
  });
  // Semana de 16/11: a sexta 20/11 é feriado, então são quatro dias.
  const holidayWeek = workdayCoverage([], { start: '2026-11-16', end: '2026-11-21', today: '2026-11-30' });
  assert.equal(holidayWeek.expected, 4);
  // Período futuro: nada esperado.
  assert.equal(workdayCoverage([], { start: '2026-12-07', end: '2026-12-12', today: '2026-11-14' }).expected, 0);
});

test('cobertura: a lista de faltas para em 31 dias e o total continua certo', () => {
  const year = workdayCoverage([], { start: '2026-01-05', end: '2026-06-27', today: '2026-11-14' });
  assert.equal(year.missing.length, 31);
  assert.ok(year.missingCount > 100);
  assert.equal(year.expected, year.missingCount);
});

// ─── Histograma ──────────────────────────────────────────────────────────────────────────────────────

let seq = 0;
const head = (workedOn: string, company: string, quantity: number, role = 'Pedreiro', note = ''): HeadcountEntry => ({
  id: `h${++seq}`,
  workId: W,
  workedOn,
  company,
  role,
  quantity,
  note,
  origin: 'app',
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});

test('histograma: média por dia útil lançado, pico, parcela de empreiteiros, série semanal e empresas', () => {
  const entries = [
    head('2026-11-06', 'ATR', 9), // semana anterior: fora do período
    head('2026-11-09', 'ATR', 10),
    head('2026-11-09', 'Alfa', 30),
    head('2026-11-10', 'ATR', 10),
    head('2026-11-10', 'Alfa', 40),
    head('2026-11-12', 'Alfa', 20),
  ];
  const block = buildHeadcountBlock(entries, WEEK)!;
  assert.equal(block.manDays, 110);
  assert.equal(Math.round(block.dailyAverage * 10) / 10, 36.7);
  assert.equal(block.peak, 50);
  assert.equal(block.peakDay, '2026-11-10');
  assert.equal(Math.round(block.contractorShare * 100), 82);
  assert.deepEqual(block.coverage, { expected: 5, launched: 3, missing: ['2026-11-11', '2026-11-13'], missingCount: 2 });
  assert.equal(block.lastDay, '2026-11-12');
  assert.equal(block.seriesGrain, 'semana');
  assert.deepEqual(block.series, [{ key: '2026-11-09', label: '09/11', value: 36.7 }]);
  assert.deepEqual(
    block.companies.map(c => [c.name, c.manDays, c.own]),
    [
      ['Alfa', 90, false],
      ['ATR', 20, true],
    ],
  );
  assert.deepEqual(block.roles, [{ name: 'Pedreiro', manDays: 110, daysPresent: 3, averagePresent: 110 / 3, peak: 50, own: false }]);
  assert.equal(block.notes, 0);
});

test('histograma (01/12/2026): todas as empresas e funções, com dias presentes e pico, e as observações do período', () => {
  const companies = ['Alfa', 'Beta', 'Gama', 'Delta', 'Épsilon', 'Zeta', 'Eta'];
  const entries = [
    ...companies.map((company, i) => head('2026-11-09', company, 10 - i, 'Pedreiro')),
    head('2026-11-10', 'Alfa', 4, 'Servente', 'Atestado de um'),
    head('2026-11-10', 'Alfa', 2, 'Pedreiro', '   '), // só espaço não é observação
    head('2026-11-11', 'ATR', 1, 'Engenheiro', 'Day off'),
    head('2026-11-06', 'Fora', 50, 'Pedreiro', 'fora do período'),
  ];
  const block = buildHeadcountBlock(entries, WEEK)!;
  // Sem o corte de cinco: as sete empreiteiras e a ATR, por homens-dia.
  assert.deepEqual(
    block.companies.map(c => c.name),
    ['Alfa', 'Beta', 'Gama', 'Delta', 'Épsilon', 'Zeta', 'Eta', 'ATR'],
  );
  assert.deepEqual(block.companies[0], { name: 'Alfa', manDays: 16, daysPresent: 2, averagePresent: 8, peak: 10, own: false });
  assert.deepEqual(block.companies.at(-1), { name: 'ATR', manDays: 1, daysPresent: 1, averagePresent: 1, peak: 1, own: true });
  assert.deepEqual(
    block.roles.map(r => [r.name, r.manDays, r.daysPresent, r.peak, r.own]),
    [
      ['Pedreiro', 51, 2, 49, false],
      ['Servente', 4, 1, 4, false],
      ['Engenheiro', 1, 1, 1, false],
    ],
  );
  assert.equal(block.notes, 2);
});

test('histograma: obra que já lançou mas parou sai com zeros e todas as faltas; obra que nunca lançou sai sem dado', () => {
  const stopped = buildHeadcountBlock([head('2026-10-30', 'ATR', 5)], WEEK)!;
  assert.equal(stopped.manDays, 0);
  assert.equal(stopped.coverage.launched, 0);
  assert.equal(stopped.coverage.missingCount, 5);
  assert.equal(stopped.lastDay, '2026-10-30');
  assert.equal(buildHeadcountBlock([], WEEK), undefined);
  // Lançamento só depois do período não conta.
  assert.equal(buildHeadcountBlock([head('2026-11-16', 'ATR', 5)], WEEK), undefined);
  // A leitura por intervalo informa o último dia à parte (as linhas são só as do período).
  assert.equal(buildHeadcountBlock([], WEEK, { lastDay: '2026-10-01' })!.lastDay, '2026-10-01');
  assert.equal(buildHeadcountBlock([head('2026-11-09', 'ATR', 5)], WEEK, { lastDay: null }), undefined);
});

test('histograma: acima de 16 semanas a série vira mensal', () => {
  const block = buildHeadcountBlock([head('2026-01-05', 'ATR', 10), head('2026-06-01', 'ATR', 20)], {
    start: '2026-01-05',
    end: '2026-06-27',
    today: '2026-11-14',
  })!;
  assert.equal(block.seriesGrain, 'mes');
  assert.deepEqual(
    block.series.map(p => [p.key, p.label, p.value]),
    [
      ['2026-01', 'jan/26', 10],
      ['2026-06', 'jun/26', 20],
    ],
  );
});

// ─── Produtividade ───────────────────────────────────────────────────────────────────────────────────

const prod = (
  workedOn: string,
  service: string,
  crew: number,
  quantity: number | null,
  unit: ProductionEntry['unit'] = 'm²',
  over: Partial<ProductionEntry> = {},
): ProductionEntry => ({
  id: `p${++seq}`,
  workId: W,
  workedOn,
  service,
  contractor: 'Alfa',
  professionals: crew,
  helpers: 0,
  quantity,
  unit: quantity === null ? '' : unit,
  note: '',
  origin: 'app',
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

test('produtividade: linhas, parcela medida, cobertura e serviços por homens-dia com o índice ponderado', () => {
  const entries = [
    prod('2026-11-09', 'Alvenaria', 4, 40),
    prod('2026-11-10', 'alvenaria', 6, 30),
    prod('2026-11-10', 'Reboco', 2, 50),
    prod('2026-11-11', 'Reboco', 3, null),
    prod('2026-11-03', 'Contrapiso', 5, 90), // fora do período
  ];
  const block = buildProductionBlock(entries, WEEK)!;
  assert.equal(block.entries, 4);
  assert.equal(block.measured, 3);
  assert.equal(block.pending, 1);
  assert.equal(block.manDays, 15);
  assert.equal(block.measuredShare, 0.75);
  assert.deepEqual(block.coverage.missing, ['2026-11-12', '2026-11-13']);
  assert.equal(block.lastDay, '2026-11-11');
  assert.deepEqual(
    block.services.map(s => [s.key, s.unit, s.quantity, s.manDays, s.perManDay, s.measured, s.best, s.worst]),
    [
      ['alvenaria', 'm²', 70, 10, 7, 2, 10, 5],
      ['reboco', 'm²', 50, 2, 25, 1, 25, 25],
    ],
  );
  assert.equal(block.professionals, 15);
  assert.equal(block.helpers, 0);
  assert.deepEqual(block.contractors, [{ key: 'alfa', name: 'Alfa', entries: 4, measured: 3, manDays: 15, services: 2 }]);
  assert.deepEqual(block.unmeasured, [{ key: 'reboco', name: 'Reboco', entries: 1, manDays: 3 }]);
  assert.equal(block.notes, 0);
});

test('produtividade (01/12/2026): todos os serviços, profissionais e ajudantes, empreiteiros, a medir e observações', () => {
  const services = Array.from({ length: 14 }, (_, i) => `Serviço ${String(i + 1).padStart(2, '0')}`);
  const entries = [
    // 14 serviços medidos, do maior para o menor em homens-dia: nenhum fica de fora (antes, só os 12 primeiros).
    ...services.map((service, i) => prod('2026-11-09', service, 20 - i, 100)),
    prod('2026-11-10', 'Pintura', 2, null, 'm²', { contractor: 'Beta', helpers: 1, note: 'Bloco B, 3º pavimento' }),
    prod('2026-11-11', 'pintura', 1, null, 'm²', { contractor: 'BETA', helpers: 1 }),
    // Produção zero conta como medida no resumo, mas fica fora do índice e é "a medir" no serviço.
    prod('2026-11-11', 'Contrapiso', 3, 0, 'm²', { contractor: 'Gama', note: 'Parou por chuva' }),
    prod('2026-11-12', 'Reboco', 4, 20, 'm²', { contractor: 'Gama', helpers: 2, note: '  ' }),
  ];
  const block = buildProductionBlock(entries, WEEK)!;
  assert.deepEqual(
    block.services.map(s => s.name),
    [...services, 'Reboco'],
  );
  assert.deepEqual(
    block.services.find(s => s.key === 'reboco'),
    {
      key: 'reboco',
      name: 'Reboco',
      unit: 'm²',
      quantity: 20,
      manDays: 6,
      perManDay: 20 / 6,
      measured: 1,
      best: 20 / 6,
      worst: 20 / 6,
    },
  );
  assert.equal(block.manDays, 203);
  assert.equal(block.helpers, 4);
  assert.equal(block.professionals + block.helpers, block.manDays);
  assert.deepEqual(block.contractors, [
    { key: 'alfa', name: 'Alfa', entries: 14, measured: 14, manDays: 189, services: 14 },
    { key: 'gama', name: 'Gama', entries: 2, measured: 2, manDays: 9, services: 2 },
    { key: 'beta', name: 'Beta', entries: 2, measured: 0, manDays: 5, services: 1 },
  ]);
  assert.deepEqual(block.unmeasured, [
    { key: 'pintura', name: 'Pintura', entries: 2, manDays: 5 },
    { key: 'contrapiso', name: 'Contrapiso', entries: 1, manDays: 3 },
  ]);
  assert.equal(block.notes, 2);
});

test('produtividade: sem linha no período não há parcela medida; sem linha nenhuma, sem dado', () => {
  const stopped = buildProductionBlock([prod('2026-10-01', 'Alvenaria', 4, 40)], WEEK)!;
  assert.equal(stopped.entries, 0);
  assert.equal(stopped.measuredShare, undefined);
  assert.deepEqual(stopped.services, []);
  assert.deepEqual(stopped.contractors, []);
  assert.deepEqual(stopped.unmeasured, []);
  assert.equal(stopped.professionals + stopped.helpers, 0);
  assert.equal(buildProductionBlock([], WEEK), undefined);
});

// ─── Diário de Obra (01/12/2026) ─────────────────────────────────────────────────────────────────────

const daily = (id: string, date: string, over: Partial<DailyReport> = {}): DailyReport => ({
  id,
  workId: W,
  date,
  status: 'draft',
  shifts: [],
  rainfall: null,
  notes: '',
  tasks: [],
  events: [],
  equipments: [],
  siengeBuildingId: null,
  siengeId: null,
  sentAt: null,
  sentBy: null,
  lastError: '',
  version: 1,
  createdBy: 'u1',
  createdAt: NOW,
  updatedBy: 'u1',
  updatedAt: NOW,
  ...over,
});
const shift = (key: 'morning' | 'afternoon' | 'night', weather: DailyReport['shifts'][number]['weather']) => ({
  key,
  startTime: '08:00',
  finishTime: '12:00',
  weather,
});
const task = (id: string, commitmentId: string | null = null) => ({
  id,
  description: id,
  quantity: null,
  unit: '',
  localId: null,
  notes: '',
  commitmentId,
});
const event = (id: string, typeLabel: string, typeId = 1) => ({ id, typeId, typeLabel, description: 'descrição' });
const machine = (id: string, typeLabel: string, quantity: number, status: 'in_use' | 'idle' | 'out_of_order') => ({
  id,
  typeId: 1,
  typeLabel,
  quantity,
  status,
});
const photo = (reportId: string, siengeStatus: DailyPhoto['siengeStatus']) => ({ reportId, siengeStatus });

test('diário: enviados, rascunhos e recusados, cobertura, clima do pior turno, turnos, chuva, atividades, ocorrências, equipamentos e fotos', () => {
  const reports = [
    daily('r0', '2026-11-06', { status: 'sent', shifts: [shift('morning', 'unworkable')], rainfall: 50 }), // fora do período
    daily('r1', '2026-11-09', {
      status: 'sent',
      shifts: [shift('morning', 'fine'), shift('afternoon', 'light_rain')],
      rainfall: 2.5,
      tasks: [task('t1', 'c1'), task('t2')],
      events: [event('e1', 'Visita técnica'), event('e2', 'Acidente')],
      equipments: [machine('q1', 'Betoneira', 2, 'in_use'), machine('q2', 'Grua', 1, 'out_of_order')],
    }),
    daily('r2', '2026-11-10', {
      lastError: 'O Sienge recusou: local sem código.',
      shifts: [shift('morning', 'heavy_rain'), shift('afternoon', 'fine'), shift('night', 'unworkable')],
      rainfall: 10.1,
      tasks: [task('t3')],
      events: [event('e3', 'visita  técnica ')],
      equipments: [machine('q3', 'Betoneira', 1, 'idle'), machine('q4', 'Grua', 2, 'out_of_order')],
    }),
    // Rascunho sem turno: não entra no clima. Ocorrência sem nome do tipo sai com o código do Sienge.
    daily('r3', '2026-11-11', { events: [event('e4', '', 7)] }),
    // Recusa só com espaço não conta; pluviométrico zero foi informado.
    daily('r4', '2026-11-12', { lastError: '   ', shifts: [shift('morning', 'fine')], rainfall: 0 }),
  ];
  const photos = [photo('r1', 'sent'), photo('r1', 'pending'), photo('r2', 'error'), photo('r0', 'pending'), photo('outro', 'pending')];
  const block = buildDailyBlock(reports, photos, WEEK)!;
  assert.equal(block.reports, 4);
  assert.equal(block.sent, 1);
  assert.equal(block.drafts, 3);
  assert.equal(block.failed, 1);
  assert.deepEqual(block.coverage, { expected: 5, launched: 4, missing: ['2026-11-13'], missingCount: 1 });
  assert.equal(block.lastDay, '2026-11-12');
  assert.equal(block.lastSentDay, '2026-11-09');
  assert.deepEqual(block.weather, { fine: 1, light_rain: 1, heavy_rain: 0, unworkable: 1 });
  assert.deepEqual(block.shifts, { morning: 3, afternoon: 2, night: 1 });
  assert.equal(block.rainfall, 12.6);
  assert.equal(block.rainfallDays, 3);
  assert.equal(block.tasks, 3);
  assert.equal(block.tasksFromPlan, 1);
  assert.equal(block.events, 4);
  assert.deepEqual(block.eventTypes, [
    { label: 'Visita técnica', count: 2 },
    { label: 'Acidente', count: 1 },
    { label: 'Tipo 7 do Sienge', count: 1 },
  ]);
  assert.deepEqual(block.equipment, { in_use: 2, idle: 1, out_of_order: 3 });
  assert.deepEqual(block.equipmentTypes, [
    { label: 'Betoneira', quantity: 3, outOfOrder: 0 },
    { label: 'Grua', quantity: 3, outOfOrder: 3 },
  ]);
  assert.equal(block.photos, 3);
  assert.equal(block.photosPending, 2);
});

test('diário: obra sem diário fica sem dado; a que parou sai com zeros e todas as faltas; a leitura informa os últimos dias', () => {
  assert.equal(buildDailyBlock([], [], WEEK), undefined);
  // Diário só depois do período não conta.
  assert.equal(buildDailyBlock([daily('r1', '2026-11-16')], [], WEEK), undefined);
  assert.equal(buildDailyBlock([daily('r1', '2026-11-09')], [], WEEK, { lastDay: null, lastSentDay: null }), undefined);
  const stopped = buildDailyBlock([], [], WEEK, { lastDay: '2026-10-30', lastSentDay: null })!;
  assert.equal(stopped.reports, 0);
  assert.equal(stopped.coverage.missingCount, 5);
  assert.equal(stopped.lastDay, '2026-10-30');
  assert.equal('lastSentDay' in stopped, false);
  assert.deepEqual(stopped.weather, { fine: 0, light_rain: 0, heavy_rain: 0, unworkable: 0 });
  assert.deepEqual(stopped.eventTypes, []);
  assert.equal(stopped.photos, 0);
  // Rascunho no período e o último envio antes dele, informado pela leitura.
  const late = buildDailyBlock([daily('r1', '2026-11-10')], [], WEEK, { lastDay: '2026-11-10', lastSentDay: '2026-10-28' })!;
  assert.equal(late.lastSentDay, '2026-10-28');
  assert.equal(late.sent, 0);
  // Hoje (quarta) não conta como falta, e o diário de hoje não entra na cobertura.
  const wednesday = buildDailyBlock([daily('r1', '2026-11-11')], [], { ...WEEK, today: '2026-11-11' })!;
  assert.deepEqual(wednesday.coverage, { expected: 2, launched: 0, missing: ['2026-11-09', '2026-11-10'], missingCount: 2 });
  assert.equal(wednesday.reports, 1);
});

// ─── Diário de Obra: mão de obra no Sienge (14/12/2026) ───────────────────────────────────────────────

const crewLine = (name: string, quantity: number, via: SiengeCrewLine['via'], id: number | null = via === 'excluded' ? null : 1) => ({
  name,
  quantity,
  id,
  via,
});

test('diário, mão de obra no Sienge: o caso do Blentt com o coringa (24 na lista, 24 no Sienge, 5 no coringa, 0 de fora)', () => {
  const reports = [daily('r1', '2026-11-09', { status: 'sent' })];
  const sentCrews = {
    r1: [crewLine('ATR', 13, 'name'), crewLine('GMO', 6, 'link'), crewLine('IMPERMAD', 2, 'wildcard'), crewLine('LIMA', 3, 'wildcard')],
  };
  const block = buildDailyBlock(reports, [], WEEK, { sentCrews, unlinkedCompanies: 2 })!;
  assert.deepEqual(block.crew, {
    reports: 1,
    listed: 24,
    toSienge: 24,
    wildcard: 5,
    excluded: 0,
    share: 100,
    excludedCompanies: [],
    wildcardCompanies: [
      { name: 'LIMA', personDays: 3 },
      { name: 'IMPERMAD', personDays: 2 },
    ],
    unlinkedCompanies: 2,
  });
});

test('diário, mão de obra no Sienge: de fora somado por empresa entre os diários, só enviados do período com a foto', () => {
  const reports = [
    daily('r0', '2026-11-06', { status: 'sent' }), // fora do período
    daily('r1', '2026-11-09', { status: 'sent' }),
    daily('r2', '2026-11-10', { status: 'sent' }),
    daily('r3', '2026-11-11', { status: 'sent' }), // enviado antes de 14/12/2026: sem a foto
    daily('r4', '2026-11-12'), // rascunho (reaberto) com foto antiga não conta
  ];
  const sentCrews = {
    r0: [crewLine('Fora', 50, 'excluded')],
    r1: [crewLine('ATR', 13, 'name'), crewLine('ESS Pinturas LTDA', 4, 'excluded'), crewLine('LLS', 2, 'wildcard')],
    r2: [
      crewLine('ATR', 12, 'name'),
      crewLine('ess pinturas ltda', 3, 'excluded'),
      crewLine('Rosa', 1, 'excluded'),
      crewLine('X', Number.NaN, 'link'),
    ],
    r4: [crewLine('Rascunho', 9, 'excluded')],
  };
  const block = buildDailyBlock(reports, [], WEEK, { sentCrews, unlinkedCompanies: null })!;
  assert.deepEqual(block.crew, {
    reports: 2,
    listed: 35,
    toSienge: 27,
    wildcard: 2,
    excluded: 8,
    share: 77.1,
    excludedCompanies: [
      { name: 'ESS Pinturas LTDA', personDays: 7 },
      { name: 'Rosa', personDays: 1 },
    ],
    wildcardCompanies: [{ name: 'LLS', personDays: 2 }],
    unlinkedCompanies: null,
  });
});

test('diário, mão de obra no Sienge: sem foto e sem empresa sem ligação o bloco fica como antes; só as sem ligação também valem', () => {
  const reports = [daily('r1', '2026-11-09', { status: 'sent' })];
  for (const unlinkedCompanies of [undefined, null, 0]) {
    const block = buildDailyBlock(reports, [], WEEK, { sentCrews: {}, unlinkedCompanies })!;
    assert.equal('crew' in block, false, String(unlinkedCompanies));
  }
  assert.equal('crew' in buildDailyBlock(reports, [], WEEK)!, false);
  // Sem diário enviado com a foto, mas com empresas sem ligação hoje: a seção vem, zerada, com a contagem.
  assert.deepEqual(buildDailyCrew(reports, {}, 3), {
    reports: 0,
    listed: 0,
    toSienge: 0,
    wildcard: 0,
    excluded: 0,
    excludedCompanies: [],
    wildcardCompanies: [],
    unlinkedCompanies: 3,
  });
  // Foto vazia (nenhuma pessoa na lista): conta o diário, sem %.
  const empty = buildDailyCrew(reports, { r1: [] }, 0)!;
  assert.equal(empty.reports, 1);
  assert.equal('share' in empty, false);
  assert.equal(empty.unlinkedCompanies, 0);
});

// ─── Diário de Obra: responsáveis pelo lembrete (20/12/2026) ─────────────────────────────────────────

const person = (id: string, name: string, over: Partial<{ role: string; workIds: string[]; modules: string[] }> = {}) => ({
  id,
  name,
  role: 'engineer',
  workIds: [W],
  modules: ['diario'],
  ...over,
});

test('diário, responsáveis: as marcações por obra, só das obras pedidas, com lista vazia na obra sem marcação', () => {
  const marks = [
    { workId: W, profileId: 'p1' },
    { workId: 'obra-2', profileId: 'p2' },
    { workId: 'fora', profileId: 'p3' },
    { workId: W, profileId: 'p4' },
  ];
  const byWork = dailyMarksByWork(marks, [W, 'obra-2', 'obra-3']);
  assert.deepEqual([...byWork.keys()], [W, 'obra-2', 'obra-3']);
  assert.deepEqual(byWork.get(W), [marks[0], marks[3]]);
  assert.deepEqual(byWork.get('obra-3'), []);
  assert.equal(byWork.has('fora'), false);
});

test('diário, responsáveis: quem recebe em ordem alfabética, marcados que não recebem contados, sem perfil fora', () => {
  const people = new Map(
    [
      person('p1', '  Zeca   Prado '),
      person('p2', 'Ana Lima', { role: 'admin', modules: [] }), // administrador vê todos os módulos
      person('p3', 'Caio Souza', { role: 'viewer' }), // Consulta não envia
      person('p4', 'Dora Melo', { modules: [] }), // sem o Diário de Obra liberado
      person('p5', 'Eva Rocha', { workIds: ['obra-2'] }), // perdeu a obra
      person('p6', ''),
    ].map(p => [p.id, p]),
  );
  const marks = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p1', 'apagado'].map(profileId => ({ workId: W, profileId }));
  marks.push({ workId: 'obra-2', profileId: 'p5' });
  assert.deepEqual(buildDailyResponsibles(W, marks, people, true), {
    names: ['Ana Lima', 'Pessoa sem nome', 'Zeca Prado'],
    blocked: 3,
    siengeLinked: true,
  });
  // A marcação de outra obra não entra; a ligação com o Sienge não lida fica nula.
  assert.deepEqual(buildDailyResponsibles('obra-2', marks, people, null), { names: ['Eva Rocha'], blocked: 0, siengeLinked: null });
  assert.deepEqual(buildDailyResponsibles('obra-3', marks, people, false), { names: [], blocked: 0, siengeLinked: false });
});

test('diário, responsáveis: entram no bloco só quando lidos; obra sem diário nenhum segue sem bloco', () => {
  const reports = [daily('r1', '2026-11-09', { status: 'sent' })];
  const responsibles = { names: ['Ana Lima'], blocked: 1, siengeLinked: true };
  assert.deepEqual(buildDailyBlock(reports, [], WEEK, { responsibles })!.responsibles, responsibles);
  assert.equal('responsibles' in buildDailyBlock(reports, [], WEEK)!, false);
  assert.equal(buildDailyBlock([], [], WEEK, { responsibles }), undefined);
});

// ─── Quadro de Restrições ────────────────────────────────────────────────────────────────────────────

const card = (id: string, over: Partial<PendingCard>): PendingCard => ({
  id,
  workId: W,
  title: id,
  status: 'todo',
  origin: 'manual',
  dueDate: '2026-11-30',
  leadTimeDays: 0,
  responsibleId: 'u1',
  orderIndex: 0,
  createdBy: 'u1',
  createdAt: '2026-11-02T12:00:00.000Z',
  updatedAt: NOW,
  ...over,
});
const PEOPLE = [
  { id: 'u1', name: 'Carla' },
  { id: 'u2', name: 'Diego' },
];

test('restrições: abertos, vencidos, começo atrasado e o fluxo do período', () => {
  const cards = [
    card('a', { status: 'doing', dueDate: '2026-11-12' }), // vencido
    card('b', { status: 'todo', dueDate: '2026-11-20', leadTimeDays: 10 }), // começo atrasado
    card('c', { status: 'paused', dueDate: '2026-11-30', responsibleId: 'u2', statusReason: 'aguardando' }),
    card('d', { status: 'done', closedAt: '2026-11-10T15:00:00.000Z' }), // concluído no período
    card('e', { status: 'cancelled', closedAt: '2026-11-03T15:00:00.000Z' }), // cancelado antes
    card('f', { status: 'todo', createdAt: '2026-11-10T12:00:00.000Z', responsibleId: 'fora' }), // criado no período
    card('g', { status: 'todo', createdAt: '2026-11-20T12:00:00.000Z' }), // criado depois: fora
  ];
  const block = buildRestrictionsBlock(cards, PEOPLE, WEEK)!;
  assert.equal(block.asOf, '2026-11-14');
  assert.equal(block.open, 4);
  assert.deepEqual(block.byStatus, { todo: 2, doing: 1, paused: 1 });
  assert.equal(block.overdue, 1);
  assert.equal(block.startOverdue, 1);
  assert.equal(block.doneInPeriod, 1);
  assert.equal(block.cancelledInPeriod, 0);
  assert.equal(block.createdInPeriod, 1);
  assert.deepEqual(block.byResponsible, [
    { name: 'Carla', open: 2, overdue: 1 },
    { name: 'Diego', open: 1, overdue: 0 },
    { name: 'Sem responsável na obra', open: 1, overdue: 0 },
  ]);
  // Nenhum card com etiqueta: as quatro aparecem zeradas e "Sem etiqueta" leva todos os abertos.
  assert.deepEqual(block.byTag, [
    { tag: 'mat', label: 'MAT', open: 0, overdue: 0 },
    { tag: 'eqp', label: 'EQP', open: 0, overdue: 0 },
    { tag: 'mo', label: 'MO', open: 0, overdue: 0 },
    { tag: 'sst', label: 'SST', open: 0, overdue: 0 },
    { tag: 'metodo', label: 'Método', open: 0, overdue: 0 },
    { tag: null, label: 'Sem etiqueta', open: 4, overdue: 1 },
  ]);
});

// 09/12/2026 (central de compras, regra 12): a etiqueta EQP entrou entre MAT e MO, e a quebra passou a ter cinco sempre.
test('restrições: abertos e vencidos por etiqueta, as cinco sempre e "Sem etiqueta" só quando houver', () => {
  const cards = [
    card('a', { tag: 'mat', dueDate: '2026-11-12' }), // MAT vencido
    card('b', { tag: 'mat', status: 'paused', statusReason: 'aguardando' }), // MAT aberto
    card('c', { tag: 'sst', status: 'doing', dueDate: '2026-11-13' }), // SST vencido
    card('d', { tag: 'metodo', status: 'done', closedAt: '2026-11-10T15:00:00.000Z' }), // fechado: fora
    card('e', { tag: 'mo', status: 'done', dueDate: '2026-11-05', closedAt: '2026-11-20T15:00:00.000Z' }), // fechado depois: aberto e vencido
    card('f', { tag: 'mat', createdAt: '2026-11-20T12:00:00.000Z' }), // criado depois do retrato: fora
  ];
  const block = buildRestrictionsBlock(cards, PEOPLE, WEEK)!;
  assert.equal(block.open, 4);
  assert.equal(block.overdue, 3);
  assert.deepEqual(block.byTag, [
    { tag: 'mat', label: 'MAT', open: 2, overdue: 1 },
    { tag: 'eqp', label: 'EQP', open: 0, overdue: 0 },
    { tag: 'mo', label: 'MO', open: 1, overdue: 1 },
    { tag: 'sst', label: 'SST', open: 1, overdue: 1 },
    { tag: 'metodo', label: 'Método', open: 0, overdue: 0 },
  ]);
  // A quebra soma os abertos e os vencidos do quadro.
  assert.equal(
    block.byTag.reduce((total, item) => total + item.open, 0),
    block.open,
  );
  assert.equal(
    block.byTag.reduce((total, item) => total + item.overdue, 0),
    block.overdue,
  );
  // Card antigo sem etiqueta (ou com valor fora da lista) entra em "Sem etiqueta", por último.
  const mixed = buildRestrictionsBlock(
    [...cards, card('g', {}), card('h', { tag: 'outra' as PendingCard['tag'], dueDate: '2026-11-10' })],
    PEOPLE,
    WEEK,
  )!;
  assert.deepEqual(mixed.byTag.at(-1), { tag: null, label: 'Sem etiqueta', open: 2, overdue: 1 });
  assert.deepEqual(
    mixed.byTag.map(item => item.label),
    ['MAT', 'EQP', 'MO', 'SST', 'Método', 'Sem etiqueta'],
  );
});

test('restrições: período passado conta como aberto o card fechado depois; período em andamento retrata hoje', () => {
  const cards = [card('a', { status: 'done', dueDate: '2026-11-05', closedAt: '2026-11-12T15:00:00.000Z' })];
  const past = buildRestrictionsBlock(cards, PEOPLE, { start: '2026-11-02', end: '2026-11-07', today: '2026-11-14' })!;
  assert.equal(past.asOf, '2026-11-07');
  assert.equal(past.open, 1);
  assert.deepEqual(past.byStatus, { todo: 0, doing: 1, paused: 0 });
  assert.equal(past.overdue, 1);
  assert.equal(past.doneInPeriod, 0);
  const running = buildRestrictionsBlock(cards, PEOPLE, { start: '2026-11-09', end: '2026-11-14', today: '2026-11-11' })!;
  assert.equal(running.asOf, '2026-11-11');
  assert.equal(running.open, 1);
  // Sem card criado até a data, sem dado.
  assert.equal(buildRestrictionsBlock(cards, PEOPLE, { start: '2026-10-19', end: '2026-10-24', today: '2026-11-14' }), undefined);
  assert.equal(buildRestrictionsBlock([], PEOPLE, WEEK), undefined);
});

test('localDay: o instante vira a data de Brasília', () => {
  assert.equal(localDay('2026-11-11T01:30:00.000Z'), '2026-11-10');
  assert.equal(localDay('2026-11-11'), '2026-11-11');
  assert.equal(localDay(undefined), undefined);
  assert.equal(localDay('xx'), undefined);
});

// ─── Linha de Balanço ────────────────────────────────────────────────────────────────────────────────

const service = (id: string, orderIndex: number): LobService => ({
  id,
  workId: W,
  name: `Pacote ${id}`,
  color: '#1a719f',
  orderIndex,
  createdAt: NOW,
  updatedAt: NOW,
});
const act = (id: string, serviceId: string, start: string, durationDays: number): LobActivity => ({
  id,
  workId: W,
  serviceId,
  localId: `l-${id}`,
  start,
  durationDays,
  createdAt: NOW,
  updatedAt: NOW,
});
const measurement = (id: string, number: number, date: string, status: LobMeasurement['status'] = 'closed'): LobMeasurement => ({
  id,
  workId: W,
  number,
  date,
  status,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
const item = (measurementId: string, activityId: string, value: number): LobMeasurementItem => ({
  id: `${measurementId}-${activityId}`,
  measurementId,
  workId: W,
  activityId,
  value,
  previousValue: 0,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
const cost = (serviceId: string, amount: number): LobCostItem => ({
  id: `c${++seq}`,
  workId: W,
  serviceId,
  description: 'Item',
  amount,
  orderIndex: seq,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
const LOB_ACTIVITIES = [act('a1', 'A', '2026-11-02', 10), act('a2', 'A', '2026-11-16', 10), act('b1', 'B', '2026-11-02', 20)];
/** Linha de base manual com as datas do cronograma atual (22/12/2026: sem linha de base manual não há IDP). Os testes
 * que não são sobre a linha de base usam esta, que dá o mesmo planejado de antes. */
const SAME_AS_PLAN: LobBaseline = {
  id: 'bl-plan',
  workId: W,
  name: 'LB do plano',
  automatic: false,
  createdBy: 'u1',
  createdAt: '2026-10-01T12:00:00Z',
  snapshot: LOB_ACTIVITIES.map(a => ({
    activityId: a.id,
    serviceId: a.serviceId,
    localId: a.localId,
    start: a.start,
    durationDays: a.durationDays,
  })),
};
// A obra do teste do IDP (`lob-performance.test.ts`): pelo custo, 23,5% real ÷ 25% planejado = 0,94 em 06/11.
const LOB = {
  services: [service('A', 0), service('B', 1)],
  activities: LOB_ACTIVITIES,
  baselines: [SAME_AS_PLAN],
  measurements: [measurement('m1', 1, '2026-11-06'), measurement('m2', 2, '2026-11-20')],
  items: [item('m1', 'a1', 50), item('m1', 'b1', 10), item('m2', 'a1', 100), item('m2', 'b1', 60)],
  costs: [cost('A', 900), cost('B', 100)],
};

test('Linha de Balanço: o IDP é o da última medição fechada até o fim do período, sem valor em reais', () => {
  const block = buildLobBlock(LOB, WEEK)!;
  assert.equal(block.status, 'ok');
  assert.equal(block.measurementDate, '2026-11-06');
  assert.equal(block.measurementNumber, 1);
  assert.equal(block.weighting, 'cost');
  assert.equal(Math.round(block.idp! * 100) / 100, 0.94);
  assert.equal(Math.round(block.real! * 10) / 10, 23.5);
  assert.equal(block.planned, 25);
  assert.equal(block.baselineName, 'LB do plano');
  assert.ok(!JSON.stringify(block).includes('900'));
  // Um período que alcança a segunda medição usa a segunda.
  assert.equal(buildLobBlock(LOB, { start: '2026-11-16', end: '2026-11-21', today: '2026-11-30' })!.measurementNumber, 2);
});

test('Linha de Balanço: sem medição até a data, sem custo e sem bloco', () => {
  const before = buildLobBlock(LOB, { start: '2026-10-26', end: '2026-10-31', today: '2026-11-14' })!;
  assert.equal(before.status, 'no-measurement');
  assert.equal(before.idp, undefined);
  assert.equal(buildLobBlock({ ...LOB, costs: [] }, WEEK)!.weighting, 'duration');
  assert.equal(buildLobBlock({ ...LOB, activities: [] }, WEEK), undefined);
});

test('Linha de Balanço (22/12/2026): sem linha de base manual não há IDP; a automática não conta', () => {
  for (const baselines of [[], [{ ...SAME_AS_PLAN, name: 'Antes do lançamento', automatic: true }]]) {
    const block = buildLobBlock({ ...LOB, baselines }, WEEK)!;
    assert.equal(block.status, 'no-baseline');
    // Nada do ponto: nem IDP, nem real × planejado, nem medição, nem o IDP sobre o previsto.
    for (const key of ['idp', 'real', 'planned', 'measurementDate', 'measurementNumber', 'baselineName', 'current', 'idpCurrent'])
      assert.ok(!(key in block), key);
    // O peso e a duração do planejamento continuam.
    assert.equal(block.weighting, 'cost');
    assert.ok(block.planDuration);
    assert.equal(block.baselineDuration, undefined);
  }
});

test('Linha de Balanço (02/12/2026): durações do planejamento e da linha de base do IDP, em meses', () => {
  // Sem linha de base: só o planejamento. De 02/11 a 27/11 (último dia útil de a2 e b1) são 26 dias corridos.
  const plain = buildLobBlock({ ...LOB, baselines: [] }, WEEK)!;
  assert.deepEqual(plain.planDuration, { start: '2026-11-02', finish: '2026-11-27', months: 0.9 });
  assert.equal(plain.baselineDuration, undefined);

  const baseline = (
    id: string,
    name: string,
    automatic: boolean,
    createdAt: string,
    shift: Record<string, [string, number]>,
  ): LobBaseline => ({
    id,
    workId: W,
    name,
    automatic,
    createdBy: 'u1',
    createdAt,
    snapshot: LOB.activities.map(a => ({
      activityId: a.id,
      serviceId: a.serviceId,
      localId: a.localId,
      start: shift[a.id]?.[0] ?? a.start,
      durationDays: shift[a.id]?.[1] ?? a.durationDays,
    })),
  });
  // A manual mais recente é a do IDP: nela a2 começava em 09/11 e b1 durava 10 dias, então a obra ia até 20/11
  // (19 dias corridos = 0,6 mês). A automática, mais nova, não conta; a manual mais antiga também não.
  const block = buildLobBlock(
    {
      ...LOB,
      baselines: [
        baseline('bl-old', 'LB outubro', false, '2026-10-01T12:00:00Z', {}),
        baseline('bl-new', 'LB novembro', false, '2026-10-20T12:00:00Z', { a2: ['2026-11-09', 10], b1: ['2026-11-02', 10] }),
        baseline('bl-auto', 'Antes do lançamento', true, '2026-10-30T12:00:00Z', { b1: ['2026-11-02', 40] }),
      ],
    },
    WEEK,
  )!;
  assert.equal(block.baselineName, 'LB novembro');
  assert.deepEqual(block.baselineDuration, { name: 'LB novembro', start: '2026-11-02', finish: '2026-11-20', months: 0.6 });
  assert.deepEqual(block.planDuration, plain.planDuration);
  assert.ok(!JSON.stringify(block).includes('900'));

  // Linha de base com a foto vazia: o nome segue (é a do IDP), a duração não.
  const empty = buildLobBlock(
    { ...LOB, baselines: [{ ...baseline('bl-0', 'Vazia', false, '2026-10-20T12:00:00Z', {}), snapshot: [] }] },
    WEEK,
  )!;
  assert.equal(empty.baselineName, 'Vazia');
  assert.equal(empty.baselineDuration, undefined);
});

test('Linha de Balanço (12/12/2026): IDP sobre o previsto ao lado do IDP, e o IDP segue o da linha de base', () => {
  // Na linha de base a1 começava em 26/10: em 06/11 estava toda prevista (10 dias úteis). Pelo custo, a linha de base
  // previa (450 × 100% + 100 × 25%) ÷ 1000 = 47,5% e o cronograma atual, 25% (o planejado de sempre deste LOB).
  const october: LobBaseline = {
    id: 'bl-1',
    workId: W,
    name: 'LB outubro',
    automatic: false,
    createdBy: 'u1',
    createdAt: '2026-10-20T12:00:00Z',
    snapshot: LOB.activities.map(a => ({
      activityId: a.id,
      serviceId: a.serviceId,
      localId: a.localId,
      start: a.id === 'a1' ? '2026-10-26' : a.start,
      durationDays: a.durationDays,
    })),
  };
  const withBaseline = buildLobBlock({ ...LOB, baselines: [october] }, WEEK)!;
  assert.equal(withBaseline.baselineName, 'LB outubro');
  assert.equal(withBaseline.planned, 47.5);
  assert.equal(Math.round(withBaseline.idp! * 100) / 100, 0.49);
  assert.equal(withBaseline.current, 25);
  assert.equal(Math.round(withBaseline.idpCurrent! * 100) / 100, 0.94);
  assert.ok(!JSON.stringify(withBaseline).includes('900'));

  // Linha de base com as datas do cronograma atual: os dois índices dão o mesmo número.
  const plain = buildLobBlock(LOB, WEEK)!;
  assert.equal(Math.round(plain.idp! * 100) / 100, 0.94);
  assert.equal(plain.current, plain.planned);
  assert.equal(plain.idpCurrent, plain.idp);
  // Sem linha de base manual (22/12/2026) não há IDP nem o segundo índice.
  const none = buildLobBlock({ ...LOB, baselines: [] }, WEEK)!;
  assert.ok(!('idp' in none) && !('current' in none) && !('idpCurrent' in none));
  // Com linha de base e sem medição fechada até o fim do período, também não.
  const before = buildLobBlock({ ...LOB, baselines: [october] }, { start: '2026-10-26', end: '2026-10-31', today: '2026-11-14' })!;
  assert.equal(before.status, 'no-measurement');
  assert.ok(!('current' in before) && !('idpCurrent' in before));
});

// ─── Custo (01/12/2026) ──────────────────────────────────────────────────────────────────────────────

/** Item do orçamento ainda sem pacote. */
const looseCost = (amount: number): LobCostItem => {
  const item = cost('A', amount);
  delete item.serviceId;
  return item;
};

test('custo: orçamento dos pacotes com blocos, itens sem pacote, valor agregado e planejado na medição do período', () => {
  // O pacote C não tem bloco: o item dele fica fora do orçamento e do agregado.
  const data = {
    ...LOB,
    services: [...LOB.services, service('C', 2)],
    costs: [...LOB.costs, cost('C', 70), looseCost(50), looseCost(25.5)],
  };
  const block = buildCostBlock(data, WEEK, { siengeLinked: true, money: true })!;
  assert.equal(block.services, 2);
  assert.equal(block.servicesWithCost, 2);
  assert.equal(block.unassignedItems, 2);
  assert.equal(block.weighting, 'cost');
  // Desde 15/12/2026 os 75,50 sem pacote são o custo indireto: 37,75 a mais em A e em B, base do peso 1.075,50.
  // Real (468,875×50% + 137,75×10%) ÷ 1.075,50 = 23,1%; planejado (468,875×50% + 137,75×25%) ÷ 1.075,50 = 25%.
  assert.equal(Math.round(block.real! * 10) / 10, 23.1);
  assert.ok(Math.abs(block.planned! - 25) < 1e-9);
  assert.equal(block.measurementDate, '2026-11-06');
  assert.equal(block.measurementNumber, 1);
  assert.equal(block.siengeLinked, true);
  // O orçamento continua sendo o apropriado aos pacotes; agregado e planejado contam o indireto.
  assert.deepEqual(block.money, { budget: 1000, unassigned: 75.5, earned: 248.21, plannedValue: 268.88 });
  // A medição seguinte só entra quando o período a alcança.
  const later = buildCostBlock(data, { start: '2026-11-16', end: '2026-11-21', today: '2026-11-30' }, { siengeLinked: true, money: true })!;
  assert.equal(later.measurementNumber, 2);
});

test('custo (22/12/2026): bloco fora da linha de base fica fora do IDP e do agregado', () => {
  // b1 (B, 100 de 1.000 no peso) não está na linha de base: o IDP fica só com a1 e a2 (450 cada). Em 06/11, a1 em 50%
  // medido e previsto: 25% ÷ 25%. Agregado e planejado saem dos 900 da linha de base.
  const outside = { ...SAME_AS_PLAN, snapshot: SAME_AS_PLAN.snapshot.filter(e => e.activityId !== 'b1') };
  const block = buildCostBlock({ ...LOB, baselines: [outside] }, WEEK, { siengeLinked: false, money: true })!;
  assert.equal(block.real, 25);
  assert.equal(block.planned, 25);
  assert.deepEqual(block.money, { budget: 1000, unassigned: 0, earned: 225, plannedValue: 225 });
  assert.equal(buildLobBlock({ ...LOB, baselines: [outside] }, WEEK)!.idp, 1);
});

test('custo: o papel consulta não recebe reais, só contagens e percentuais', () => {
  const block = buildCostBlock({ ...LOB, costs: [...LOB.costs, looseCost(50)] }, WEEK, { siengeLinked: false, money: false })!;
  assert.equal('money' in block, false);
  assert.equal(block.unassignedItems, 1);
  assert.equal(block.siengeLinked, false);
  assert.equal(block.planned, 25);
  for (const value of ['900', '1000', '235', '250']) assert.ok(!JSON.stringify(block).includes(value), value);
});

test('custo (22/12/2026): com orçamento parcial o peso é o custo, o pacote sem orçamento pesa só o indireto e o agregado sai', () => {
  // Só A tem orçamento e não há indireto: B pesa zero. Em 06/11, a1 em 50% (450 × 50%) ÷ 900 = 25% real e o mesmo
  // planejado (a1 prevista em 50%).
  const block = buildCostBlock({ ...LOB, costs: [cost('A', 900)] }, WEEK, { siengeLinked: false, money: true })!;
  assert.equal(block.status, 'ok');
  assert.equal(block.weighting, 'cost');
  assert.equal(block.services, 2);
  assert.equal(block.servicesWithCost, 1);
  assert.equal(block.real, 25);
  assert.equal(block.planned, 25);
  assert.deepEqual(block.money, { budget: 900, unassigned: 0, earned: 225, plannedValue: 225 });
  // Com 100 de indireto, 50 para cada pacote com blocos: A pesa 950 e B, só os 50 do indireto. Real (475 × 50% + 50 ×
  // 10%) ÷ 1.000 = 24,25%; planejado (475 × 50% + 50 × 25%) ÷ 1.000 = 25%.
  const shared = buildCostBlock({ ...LOB, costs: [cost('A', 900), looseCost(100)] }, WEEK, { siengeLinked: false, money: true })!;
  assert.equal(shared.weighting, 'cost');
  assert.equal(shared.servicesWithCost, 1);
  assert.equal(Math.round(shared.real! * 100) / 100, 24.25);
  assert.equal(Math.round(shared.planned! * 100) / 100, 25);
  assert.deepEqual(shared.money, { budget: 900, unassigned: 100, earned: 242.5, plannedValue: 250 });
  // Peso por custo, mas sem medição fechada até o fim do período: orçamento sem agregado.
  const before = buildCostBlock(
    LOB,
    { start: '2026-10-26', end: '2026-10-31', today: '2026-11-14' },
    { siengeLinked: false, money: true },
  )!;
  assert.equal(before.status, 'no-measurement');
  assert.equal(before.weighting, 'cost');
  assert.equal(before.real, undefined);
  assert.deepEqual(before.money, { budget: 1000, unassigned: 0 });
});

test('custo (22/12/2026): sem linha de base manual não há real × planejado nem valor agregado', () => {
  const block = buildCostBlock({ ...LOB, baselines: [] }, WEEK, { siengeLinked: true, money: true })!;
  assert.equal(block.status, 'no-baseline');
  assert.equal(block.weighting, 'cost');
  assert.equal(block.servicesWithCost, 2);
  for (const key of ['real', 'planned', 'measurementDate', 'measurementNumber']) assert.ok(!(key in block), key);
  assert.deepEqual(block.money, { budget: 1000, unassigned: 0 });
});

test('custo: sem bloco e sem item de custo, sem dado; só orçamento sem pacote ainda é bloco', () => {
  assert.equal(buildCostBlock({ ...LOB, activities: [], costs: [] }, WEEK, { siengeLinked: true, money: true }), undefined);
  const onlyBudget = buildCostBlock({ ...LOB, activities: [], measurements: [], items: [], costs: [looseCost(1200)] }, WEEK, {
    siengeLinked: true,
    money: true,
  })!;
  assert.equal(onlyBudget.services, 0);
  assert.equal(onlyBudget.servicesWithCost, 0);
  assert.equal(onlyBudget.unassignedItems, 1);
  assert.equal(onlyBudget.weighting, 'duration');
  assert.deepEqual(onlyBudget.money, { budget: 0, unassigned: 1200 });
  // Bloco sem nenhum custo ainda: aparece, com tudo pelo peso da duração.
  const noCost = buildCostBlock({ ...LOB, costs: [] }, WEEK, { siengeLinked: false, money: true })!;
  assert.equal(noCost.servicesWithCost, 0);
  assert.deepEqual(noCost.money, { budget: 0, unassigned: 0 });
});

// ─── Checklist de equipamentos ───────────────────────────────────────────────────────────────────────

const model = (over: Partial<ChecklistModel> = {}): ChecklistModel => ({
  id: 'm-dia',
  name: 'Betoneira — diário',
  equipmentType: 'Betoneira',
  frequency: 'daily',
  items: [
    { id: 'i1', text: 'Proteção das partes móveis' },
    { id: 'i2', text: 'Aterramento' },
  ],
  asksLocation: false,
  active: true,
  createdBy: 'tst-1',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});
const equipment = (over: Partial<ChecklistEquipment> = {}): ChecklistEquipment => ({
  id: 'e1',
  workId: W,
  name: 'Betoneira 01',
  equipmentType: 'Betoneira',
  active: true,
  publicToken: 'segredo-do-equipamento-e1-0123456789',
  extraModelIds: [],
  hiddenModelIds: [],
  createdBy: 'tst-1',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});
const run = (over: Partial<ChecklistRun> = {}): ChecklistRun => ({
  id: `r${++seq}`,
  workId: W,
  equipmentId: 'e1',
  modelId: 'm-dia',
  modelName: 'Betoneira — diário',
  frequency: 'daily',
  doneOn: '2026-11-11',
  location: '',
  answers: [
    { itemId: 'i1', text: 'Proteção das partes móveis', answer: 'c', note: '' },
    { itemId: 'i2', text: 'Aterramento', answer: 'c', note: '' },
  ],
  note: '',
  operatorName: '',
  operatorCompany: '',
  signaturePath: null,
  signedAt: null,
  photos: [],
  source: 'app',
  createdBy: 'tst-1',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});
const nc = (text: string) => ({ itemId: 'i1', text, answer: 'nc' as const, note: '' });

test('checklist: o quadro de vencidos é o de hoje; inspeções e não conformidades são as do período', () => {
  const data: ChecklistData = {
    models: [model(), model({ id: 'm-sem', name: 'Betoneira — semanal', frequency: 'weekly' })],
    equipment: [equipment(), equipment({ id: 'e2', name: 'Betoneira 02' }), equipment({ id: 'e3', name: 'Velha', active: false })],
    runs: [
      run({ doneOn: '2026-11-13' }), // diário de e1 feito hoje
      run({ modelId: 'm-sem', frequency: 'weekly', doneOn: '2026-11-10', answers: [nc('Proteção'), nc('Aterramento')] }),
      run({ equipmentId: 'e2', doneOn: '2026-11-09', answers: [nc('Proteção')] }),
      run({ equipmentId: 'e2', doneOn: '2026-11-04' }), // fora do período
    ],
  };
  const block = buildChecklistBlock(data, { start: '2026-11-09', end: '2026-11-14', today: '2026-11-13' })!;
  assert.equal(block.equipment, 2);
  assert.equal(block.due, 4);
  assert.equal(block.pending, 2);
  assert.deepEqual(block.pendingList, [
    { equipmentId: 'e2', modelId: 'm-dia', equipment: 'Betoneira 02', model: 'Betoneira — diário', frequency: 'daily' },
    { equipmentId: 'e2', modelId: 'm-sem', equipment: 'Betoneira 02', model: 'Betoneira — semanal', frequency: 'weekly' },
  ]);
  assert.equal(block.runsInPeriod, 3);
  assert.equal(block.runsWithNonConformity, 2);
  assert.equal(block.nonConformities, 3);
});

test('checklist: sem equipamento ativo e sem inspeção, sem dado', () => {
  assert.equal(buildChecklistBlock({ models: [model()], equipment: [], runs: [] }, WEEK), undefined);
  assert.equal(buildChecklistBlock({ models: [], equipment: [equipment({ active: false })], runs: [] }, WEEK), undefined);
  assert.equal(buildChecklistBlock({ models: [], equipment: [equipment()], runs: [] }, WEEK)!.due, 0);
});

test('endereço da rota: período, obra e segurança', () => {
  assert.equal(dashboardExtrasPath(WEEK), '/api/dashboard/extras?de=2026-11-09&ate=2026-11-14');
  assert.equal(
    dashboardExtrasPath(WEEK, { workId: 'obra 1', safety: true }),
    '/api/dashboard/extras?de=2026-11-09&ate=2026-11-14&obra=obra+1&seguranca=1',
  );
});
