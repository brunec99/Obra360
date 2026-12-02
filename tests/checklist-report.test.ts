import test from 'node:test';
import assert from 'node:assert/strict';
import type { ChecklistData, ChecklistEquipment, ChecklistModel, ChecklistRun } from '../src/domain/equipment-checklist';
import {
  CHECKLIST_REPORT_MAX_DAYS,
  defaultReportOptions,
  parseReportParams,
  reportAuthorIds,
  reportPresets,
  reportPrintPath,
  reportRangeDays,
  reportRangeError,
  reportRuns,
  reportSearchParams,
  type ChecklistReportOptions,
} from '../src/domain/checklist-report';
import { isRestrictedApi, restrictedSectionOf } from '../src/application/module-access';

const NOW = '2026-11-11T12:00:00.000Z';
const TODAY = '2026-12-01';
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
  workId: 'obra-1',
  name: 'Betoneira 01',
  equipmentType: 'Betoneira',
  active: true,
  publicToken: '',
  extraModelIds: [],
  hiddenModelIds: [],
  createdBy: 'tst-1',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});
const run = (over: Partial<ChecklistRun> = {}): ChecklistRun => ({
  id: 'r1',
  workId: 'obra-1',
  equipmentId: 'e1',
  modelId: 'm-dia',
  modelName: 'Betoneira — diário',
  frequency: 'daily',
  doneOn: '2026-11-10',
  location: '',
  answers: [
    { itemId: 'i1', text: 'Proteção das partes móveis', answer: 'c', note: '' },
    { itemId: 'i2', text: 'Aterramento', answer: 'c', note: '' },
  ],
  note: '',
  operatorName: 'José',
  operatorCompany: 'Construtora X',
  signaturePath: null,
  signedAt: null,
  photos: [],
  source: 'link',
  createdBy: 'qr',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});
const nc = (treated = false) => [
  {
    itemId: 'i1',
    text: 'Proteção das partes móveis',
    answer: 'nc' as const,
    note: 'Sem proteção',
    ...(treated ? { treatment: { text: 'Manutenção agendada', by: 'tst-uuid', byName: '', at: NOW } } : {}),
  },
  { itemId: 'i2', text: 'Aterramento', answer: 'nc' as const, note: '' },
];
const options = (over: Partial<ChecklistReportOptions> = {}): ChecklistReportOptions => ({
  from: '2026-11-01',
  to: '2026-11-30',
  onlyNc: false,
  photos: true,
  ...over,
});

test('relatório do checklist: o padrão é do dia 1º do mês até hoje, e os atalhos de período', () => {
  assert.deepEqual(defaultReportOptions(TODAY), { from: '2026-12-01', to: '2026-12-01', onlyNc: false, photos: true });
  assert.deepEqual(defaultReportOptions('2026-03-15'), { from: '2026-03-01', to: '2026-03-15', onlyNc: false, photos: true });
  assert.deepEqual(reportPresets('2026-03-15'), [
    { label: 'Este mês', from: '2026-03-01', to: '2026-03-15' },
    { label: 'Mês passado', from: '2026-02-01', to: '2026-02-28' },
    { label: 'Últimos 30 dias', from: '2026-02-14', to: '2026-03-15' },
  ]);
  // Virada do ano: o mês passado de janeiro é dezembro do ano anterior.
  assert.deepEqual(reportPresets('2027-01-10')[1], { label: 'Mês passado', from: '2026-12-01', to: '2026-12-31' });
  assert.equal(reportRangeDays('2026-11-01', '2026-11-30'), 30);
  assert.equal(reportRangeDays('2026-11-01', '2026-11-01'), 1);
});

test('relatório do checklist: validação do período (datas, ordem e até 366 dias)', () => {
  assert.equal(reportRangeError('2026-11-01', '2026-11-30'), null);
  assert.match(reportRangeError('', '2026-11-30') ?? '', /duas datas/);
  assert.match(reportRangeError('2026-02-30', '2026-03-10') ?? '', /inicial.*inválida/);
  assert.match(reportRangeError('2026-03-01', '2026-13-01') ?? '', /final.*inválida/);
  assert.match(reportRangeError('2026-11-30', '2026-11-01') ?? '', /depois da final/);
  assert.equal(reportRangeError('2025-12-01', '2026-12-01'), null); // 366 dias
  assert.equal(reportRangeDays('2025-12-01', '2026-12-01'), CHECKLIST_REPORT_MAX_DAYS);
  assert.match(reportRangeError('2025-11-30', '2026-12-01') ?? '', /366 dias/);
});

test('relatório do checklist: a URL vai e volta (página e rota), com padrões e erros', () => {
  const full = options({ equipmentId: 'e1', modelId: 'm-dia', onlyNc: true, photos: false });
  const params = reportSearchParams(full);
  assert.equal(params.toString(), 'de=2026-11-01&ate=2026-11-30&equipamento=e1&checklist=m-dia&nc=1&fotos=0');
  assert.deepEqual(parseReportParams(params, TODAY), { ok: true, options: full });
  // Sem filtros, a URL fica curta: fotos e "todos" são o padrão.
  assert.equal(reportSearchParams(options()).toString(), 'de=2026-11-01&ate=2026-11-30');
  assert.equal(reportPrintPath('obra 1', options()), '/imprimir/checklist/obra%201/relatorio?de=2026-11-01&ate=2026-11-30');
  // O objeto de `searchParams` da página (valor repetido: vale o primeiro).
  assert.deepEqual(parseReportParams({ de: ['2026-11-05', '2026-11-06'], ate: '2026-11-20', fotos: '1' }, TODAY), {
    ok: true,
    options: options({ from: '2026-11-05', to: '2026-11-20' }),
  });
  // Sem datas: do dia 1º do mês até hoje. Só com `ate`: do dia 1º do mês dele.
  assert.deepEqual(parseReportParams({}, TODAY), { ok: true, options: defaultReportOptions(TODAY) });
  assert.deepEqual(parseReportParams(new URLSearchParams('ate=2026-10-20'), TODAY), {
    ok: true,
    options: options({ from: '2026-10-01', to: '2026-10-20' }),
  });
  assert.deepEqual(parseReportParams({ de: '2026-11-30', ate: '2026-11-01' }, TODAY), {
    ok: false,
    error: 'A data inicial do período é depois da final.',
  });
  assert.equal(parseReportParams({ de: '01/11/2026' }, TODAY).ok, false);
  assert.equal(parseReportParams({ de: '2024-01-01', ate: '2026-11-01' }, TODAY).ok, false);
  assert.deepEqual(parseReportParams({ equipamento: 'e1/../x' }, TODAY), { ok: false, error: 'O equipamento escolhido é inválido.' });
  assert.deepEqual(parseReportParams({ checklist: 'a b' }, TODAY), { ok: false, error: 'O checklist escolhido é inválido.' });
});

const reportData = (): ChecklistData => ({
  models: [
    model(),
    model({ id: 'm-sem', name: 'Betoneira — semanal', frequency: 'weekly' }),
    model({ id: 'm-serra', name: 'Serra — diário', equipmentType: 'Serra' }),
  ],
  equipment: [
    equipment({ id: 'e10', name: 'Betoneira 10' }),
    equipment({ id: 'e2', name: 'Betoneira 2', active: false }),
    equipment({ id: 's1', name: 'Serra circular', equipmentType: 'Serra' }),
  ],
  runs: [
    run({ id: 'a', equipmentId: 'e10', doneOn: '2026-11-12' }),
    run({ id: 'b', equipmentId: 'e10', doneOn: '2026-11-03', answers: nc(true) }),
    run({ id: 'c', equipmentId: 'e10', modelId: 'm-sem', modelName: 'Betoneira — semanal', frequency: 'weekly', doneOn: '2026-11-02' }),
    // Mesmo dia, duas pessoas: vale a hora de gravação.
    run({ id: 'd2', equipmentId: 'e2', doneOn: '2026-11-05', createdAt: '2026-11-05T15:00:00.000Z' }),
    run({ id: 'd1', equipmentId: 'e2', doneOn: '2026-11-05', createdAt: '2026-11-05T09:00:00.000Z', answers: nc() }),
    // Marca "não se aplica" registrada pela tela.
    run({
      id: 'skip',
      equipmentId: 's1',
      modelId: 'm-serra',
      modelName: 'Serra — diário',
      doneOn: '2026-11-06',
      answers: [],
      note: 'Sem serviço no dia',
      source: 'app',
      createdBy: 'tst-uuid-2',
    }),
    // Fora do período.
    run({ id: 'out', equipmentId: 's1', modelId: 'm-serra', modelName: 'Serra — diário', doneOn: '2026-10-31' }),
  ],
});

test('relatório do checklist: agrupa por equipamento (números em ordem), depois checklist, dia e hora', () => {
  const report = reportRuns(reportData(), options());
  assert.deepEqual(
    report.groups.map(g => [g.equipment?.name, g.runs.map(r => r.id)]),
    [
      ['Betoneira 2', ['d1', 'd2']],
      ['Betoneira 10', ['b', 'a', 'c']],
      ['Serra circular', ['skip']],
    ],
  );
  assert.deepEqual(report.summary, { equipment: 3, inspections: 5, withNc: 2, ncItems: 4, ncTreated: 1, skipped: 1 });
});

test('relatório do checklist: filtros de equipamento, checklist e só não conformidade', () => {
  const data = reportData();
  assert.deepEqual(
    reportRuns(data, options({ equipmentId: 'e10' })).groups.flatMap(g => g.runs.map(r => r.id)),
    ['b', 'a', 'c'],
  );
  assert.deepEqual(
    reportRuns(data, options({ modelId: 'm-sem' })).groups.flatMap(g => g.runs.map(r => r.id)),
    ['c'],
  );
  const onlyNc = reportRuns(data, options({ onlyNc: true }));
  // A marca "não se aplica" sai junto com as inspeções conformes.
  assert.deepEqual(
    onlyNc.groups.map(g => [g.equipmentId, g.runs.map(r => r.id)]),
    [
      ['e2', ['d1']],
      ['e10', ['b']],
    ],
  );
  assert.deepEqual(onlyNc.summary, { equipment: 2, inspections: 2, withNc: 2, ncItems: 4, ncTreated: 1, skipped: 0 });
  // Período sem nada: nenhum grupo e tudo zerado.
  const empty = reportRuns(data, options({ from: '2026-11-20', to: '2026-11-30' }));
  assert.deepEqual(empty, { groups: [], summary: { equipment: 0, inspections: 0, withNc: 0, ncItems: 0, ncTreated: 0, skipped: 0 } });
});

test('relatório do checklist: ordena pelo nome atual do checklist; equipamento removido vai para o fim', () => {
  const data = reportData();
  data.models = data.models.map(m => (m.id === 'm-sem' ? { ...m, name: 'Antes de tudo — semanal' } : m));
  data.runs.push(run({ id: 'ghost', equipmentId: 'removido', doneOn: '2026-11-01' }));
  const report = reportRuns(data, options());
  assert.deepEqual(
    report.groups.find(g => g.equipmentId === 'e10')?.runs.map(r => r.id),
    ['c', 'b', 'a'],
  );
  const last = report.groups.at(-1);
  assert.equal(last?.equipmentId, 'removido');
  assert.equal(last?.equipment, null);
});

test('relatório do checklist: nomes só de quem registrou pela tela ou tratou; módulo exigido nos endereços novos', () => {
  const runs = reportData().runs;
  assert.deepEqual(reportAuthorIds(runs), ['tst-uuid', 'tst-uuid-2']);
  assert.deepEqual(reportAuthorIds([run({ source: 'app', createdBy: 'u-1' })]), ['u-1']);
  // A rota e a folha de impressão seguem a liberação do módulo da aba.
  assert.equal(isRestrictedApi('/api/checklist/relatorio'), true);
  assert.equal(restrictedSectionOf('/imprimir/checklist/obra-1/relatorio'), 'checklist');
});
