import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  SUPPLY_PANEL_PAPER_ROWS,
  supplyDetailItems,
  SupplyPanel,
  supplyPanelDays,
  supplyPanelScope,
  supplyPanelView,
} from '../src/modules/dashboard/panels/supply-panel';
import type { ExtrasPanelContext } from '../src/modules/dashboard/extras/panels';
import type { MissingStandardActivity, SupplyRow, SupplyWorkResponse, WorkStandardStatus } from '../src/domain/supply';

/** Quadro "Suprimentos da obra" da aba 0 (cronograma de suprimentos, 15/12/2026, regra 15): o recorte é o da aba
 * Suprimentos do Dashboard geral (material e equipamento, sem serviço iniciado), o quadro some fora do cronograma e
 * sem a migração, e o papel corta as listas em `SUPPLY_PANEL_PAPER_ROWS` com as listas completas à parte. A conta das
 * linhas é a do domínio (`supply.test.ts`); aqui elas vêm prontas. Hoje é terça 15/12/2026. */

const TODAY = '2026-12-15';
const row = (over: Partial<SupplyRow> & Pick<SupplyRow, 'key' | 'situation'>): SupplyRow => ({
  workId: 'w-tau',
  workCode: 'TAU',
  workName: 'Tauá',
  itemId: over.key,
  itemName: 'Aço CA-50',
  kind: 'mat',
  front: '',
  activities: [],
  missingActivities: [],
  hasDate: true,
  need: '2027-03-01',
  start: '2026-11-30',
  leadDays: 63,
  supplierConfirmed: true,
  daysToStart: -15,
  serviceStarted: false,
  step: 'nao_iniciada',
  together: [],
  ...over,
});
const ROWS: SupplyRow[] = [
  row({ key: 'aco', situation: 'atrasada' }),
  row({
    key: 'grua',
    itemName: 'Grua',
    kind: 'eqp',
    situation: 'andamento',
    step: 'cotacao',
    stepDue: '2026-12-29',
    start: '2026-10-16',
    daysToStart: -60,
    supplierConfirmed: false,
    contract: {
      id: 'k1',
      workId: 'w-tau',
      itemId: 'grua',
      front: '',
      step: 'cotacao',
      responsible: 'Suprimentos',
      nextAction: 'Cobrar 3 propostas',
      nextActionOn: '2026-12-20',
      createdBy: 'u1',
      createdAt: '2026-12-10T13:00:00Z',
      updatedBy: 'u1',
      updatedAt: '2026-12-10T13:00:00Z',
    },
  }),
  row({ key: 'esq', itemName: 'Esquadrias', front: 'Fachada', situation: 'urgente', start: '2027-01-04', daysToStart: 20 }),
  row({ key: 'conc', itemName: 'Concreto', situation: 'contratada', step: 'contratada' }),
  row({ key: 'tap', itemName: 'Tapume', situation: 'iniciado', serviceStarted: true }),
  row({ key: 'mo', itemName: 'Empreiteira de alvenaria', kind: 'mo', situation: 'programada', start: '2027-05-26', daysToStart: 162 }),
  row({
    key: 'elev',
    itemName: 'Elevador',
    kind: 'eqp',
    situation: 'sem_data',
    hasDate: false,
    need: undefined,
    start: undefined,
    leadDays: undefined,
    daysToStart: undefined,
    missingActivities: [{ activityId: 'a-ele', activityName: 'Elevadores' }],
  }),
];
const MISSING: MissingStandardActivity[] = [
  {
    activityId: 'a-ele',
    code: 'ELE',
    name: 'Elevadores',
    stage: 'Equipamentos',
    reason: 'sem_servico',
    items: [{ itemId: 'elev', itemName: 'Elevador', kind: 'eqp' }],
  },
  { activityId: 'a-pru', code: 'PRU', name: 'Prumadas', stage: 'Instalações', reason: 'sem_blocos', items: [] },
];
const status = (over: Partial<WorkStandardStatus> = {}): WorkStandardStatus => ({
  workId: 'w-tau',
  inSchedule: true,
  totalServices: 10,
  mappedServices: 8,
  outsideServices: 1,
  unmappedServices: 1,
  calendarMissing: false,
  missing: MISSING,
  excluded: [],
  ...over,
});
const response = (rows: SupplyRow[] = ROWS, over: Partial<WorkStandardStatus> = {}): SupplyWorkResponse => ({
  available: true,
  today: TODAY,
  catalog: { activities: [], items: [], recipe: [], overrides: [] },
  work: { workId: 'w-tau', code: 'TAU', name: 'Tauá', lobAvailable: true, status: status(over) },
  services: [],
  exceptions: [],
  rows,
  canEditWork: false,
  canEdit: false,
});
const ctx: ExtrasPanelContext = { periodIn: 'no mês', periodOf: 'do mês', end: '2026-12-12', filtered: false };

test('supplyPanelView: o recorte da aba (sem mão de obra e serviço iniciado), as próximas por urgência e o que falta', () => {
  const view = supplyPanelView(response())!;
  assert.equal(view.workId, 'w-tau');
  assert.equal(view.summary.total, 5);
  assert.equal(view.summary.bySituation.atrasada, 1);
  assert.equal(view.summary.bySituation.urgente, 1);
  assert.equal(view.summary.bySituation.andamento, 1);
  assert.equal(view.summary.bySituation.contratada, 1);
  assert.equal(view.summary.bySituation.sem_data, 1);
  assert.equal(view.summary.bySituation.iniciado, 0);
  // Próximas: com data, sem contratada nem iniciado, na ordem da tela.
  assert.deepEqual(
    view.next.map(r => r.key),
    ['aco', 'esq', 'grua'],
  );
  assert.equal(view.started, 1);
  assert.equal(view.labor, 1);
  assert.equal(view.undated, 1);
  assert.equal(view.missing.length, 2);
  assert.equal(supplyPanelScope(view), ' Ficam fora, como na aba: 1 contratação com o serviço já iniciado e 1 contratação de mão de obra.');
  // Fora do cronograma e sem a migração: o quadro some.
  assert.equal(supplyPanelView(response(ROWS, { inSchedule: false })), undefined);
  assert.equal(supplyPanelView({ available: false, message: 'Aplique a 0078.' }), undefined);
  assert.equal(supplyPanelDays(0), 'hoje');
  assert.equal(supplyPanelDays(-1), 'há 1 dia');
  assert.equal(supplyPanelDays(9), 'em 9 dias');
});

test('SupplyPanel no papel: números por situação, próximas contratações com etapa e o que falta na Linha de Balanço', () => {
  const view = supplyPanelView(response(ROWS, { calendarMissing: true }))!;
  const html = renderToStaticMarkup(createElement(SupplyPanel, { data: view, variant: 'paper', ctx }));
  assert.ok(html.includes('Suprimentos da obra'));
  assert.ok(html.includes('retrato de hoje (15/12/2026)'));
  for (const label of ['Atrasadas', 'Começar em até 30 dias', 'Próximos 90 dias', 'Programadas', 'Em andamento', 'Contratadas', 'Sem data'])
    assert.ok(html.includes(label), label);
  assert.ok(html.includes('Próximas contratações · 3 a fazer ou em andamento'));
  assert.ok(html.includes('<b>30/11/2026</b>'));
  assert.ok(html.includes('Esquadrias · Fachada'));
  assert.ok(html.includes('Cotação · Suprimentos · Cobrar 3 propostas (até 20/12/2026)'));
  assert.ok(html.includes('2 atividades faltam'));
  assert.ok(html.includes('(1 contratação sem data)'));
  assert.ok(html.includes('Elevadores, Prumadas'));
  assert.ok(html.includes('ELE Elevadores'));
  assert.ok(html.includes('Elevador (EQP)'));
  assert.ok(html.includes('sem bloco'));
  assert.ok(html.includes('Sem calendário gravado na Linha de Balanço'));
  assert.ok(!html.includes('Empreiteira de alvenaria'));
  assert.ok(!html.includes('Tapume'));
  // No papel não há links.
  assert.ok(!html.includes('<a '));
});

test('lista longa: o papel corta em SUPPLY_PANEL_PAPER_ROWS e as listas completas trazem todas', () => {
  const many = Array.from({ length: SUPPLY_PANEL_PAPER_ROWS + 4 }, (_, i) =>
    row({ key: `k${i}`, itemName: `Insumo ${i}`, situation: 'programada', start: '2027-06-01', daysToStart: 168 }),
  );
  const view = supplyPanelView(response(many, { missing: [] }))!;
  const html = renderToStaticMarkup(createElement(SupplyPanel, { data: view, variant: 'paper', ctx }));
  assert.ok(html.includes('E mais 4 nas listas completas, no fim do PDF.'));
  assert.ok(html.includes('Nenhuma atividade do macrofluxo padrão faltando na Linha de Balanço.'));
  const details = supplyDetailItems(view);
  assert.equal(details.length, 1);
  assert.equal(details[0].kind === 'table' && details[0].table.rows.length, SUPPLY_PANEL_PAPER_ROWS + 4);
  assert.deepEqual(supplyDetailItems(supplyPanelView(response())!), []);
});
