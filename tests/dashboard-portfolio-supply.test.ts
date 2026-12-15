import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SupplyPortfolioResponse, SupplyRow, SupplyWorkSummary } from '../src/domain/supply';
import { flowSheets } from '../src/modules/dashboard/portfolio/portfolio-print';
import {
  supplyAside,
  supplyColumns,
  supplyFlowItems,
  SupplyKpis,
  supplyKpis,
  supplyPrintView,
  undatedColumns,
} from '../src/modules/dashboard/portfolio/supply-print';

// Folha "SUPRIMENTOS" do PDF do Dashboard geral (cronograma de suprimentos, 15/12/2026, regra 15 do modelo aprovado).
// As linhas chegam já calculadas (a conta é do domínio `supply`); aqui se confere o recorte, os números e o papel.
const TODAY = '2026-12-15';

const row = (over: Partial<SupplyRow> & Pick<SupplyRow, 'key' | 'situation'>): SupplyRow => ({
  workId: 'tau',
  workCode: 'TAU',
  workName: 'Tauá',
  itemId: 'aco',
  itemName: 'Aço CA-50',
  kind: 'mat',
  front: '',
  activities: [],
  missingActivities: [],
  hasDate: true,
  need: '2027-02-01',
  start: '2026-12-20',
  leadDays: 30,
  supplierConfirmed: true,
  daysToStart: 5,
  serviceStarted: false,
  step: 'nao_iniciada',
  together: [],
  ...over,
});
const work = (workId: string, name: string, code: string, inSchedule = true): SupplyWorkSummary => ({
  workId,
  code,
  name,
  lobAvailable: true,
  status: {
    workId,
    inSchedule,
    totalServices: 12,
    mappedServices: inSchedule ? 10 : 0,
    outsideServices: 0,
    unmappedServices: inSchedule ? 2 : 12,
    calendarMissing: false,
    missing: [],
    excluded: [],
  },
});
const stamp = { createdBy: 'u1', createdAt: '2026-12-10T10:00:00Z', updatedBy: 'u1', updatedAt: '2026-12-10T10:00:00Z' };

const ROWS: SupplyRow[] = [
  row({ key: 'tau|aco|', situation: 'atrasada', start: '2026-12-01', daysToStart: -14 }),
  row({
    key: 'tau|grua|',
    itemId: 'grua',
    itemName: 'Grua',
    kind: 'eqp',
    situation: 'andamento',
    step: 'cotacao',
    stepDue: '2026-12-30',
    leadDays: 90,
    leadFromWork: true,
    supplierConfirmed: false,
    contract: {
      id: 'c1',
      workId: 'tau',
      itemId: 'grua',
      front: '',
      step: 'cotacao',
      responsible: 'Suprimentos',
      nextAction: 'Cotar com três locadoras',
      nextActionOn: '2026-12-18',
      ...stamp,
    },
  }),
  row({
    key: 'tau|esq|Fachada',
    itemId: 'esq',
    itemName: 'Esquadrias de alumínio',
    front: 'Fachada',
    situation: 'urgente',
    start: '2026-12-28',
    together: [{ workId: 'brz', workCode: 'BRZ', workName: 'Brizz', start: '2027-01-20', front: '' }],
  }),
  row({ key: 'tau|conc|', itemId: 'conc', itemName: 'Concreto usinado', situation: 'contratada', step: 'contratada' }),
  row({ key: 'tau|pis|', itemId: 'pis', itemName: 'Piso', situation: 'iniciado', serviceStarted: true }),
  row({
    key: 'tau|elev|',
    itemId: 'elev',
    itemName: 'Elevador',
    kind: 'eqp',
    situation: 'sem_data',
    hasDate: false,
    need: undefined,
    start: undefined,
    leadDays: undefined,
    daysToStart: undefined,
    missingActivities: [
      { activityId: 'a1', activityName: 'Montagem do elevador' },
      { activityId: 'a2', activityName: 'Casa de máquinas' },
    ],
  }),
  row({ key: 'tau|mo|', itemId: 'mo', itemName: 'Empreiteira de alvenaria', kind: 'mo', situation: 'urgente' }),
  row({
    key: 'brz|esq|',
    workId: 'brz',
    workCode: 'BRZ',
    workName: 'Brizz',
    itemId: 'esq',
    itemName: 'Esquadrias de alumínio',
    situation: 'proximos_90',
    start: '2027-01-20',
    daysToStart: 36,
    together: [{ workId: 'tau', workCode: 'TAU', workName: 'Tauá', start: '2026-12-28', front: 'Fachada' }],
  }),
];
const response = (rows: SupplyRow[] = ROWS, over: Partial<Extract<SupplyPortfolioResponse, { available: true }>> = {}) =>
  ({
    available: true,
    today: TODAY,
    catalog: { activities: [], items: [], recipe: [], overrides: [] },
    // A obra cuja leitura falhou não vem em `works` (só em `failedWorks`).
    works: [work('tau', 'Tauá', 'TAU'), work('brz', 'Brizz', 'BRZ'), work('bio', 'Bioma', 'BIO', false)],
    rows,
    orphans: [],
    failedWorks: ['son'],
    canEdit: true,
    people: {},
    ...over,
  }) satisfies SupplyPortfolioResponse;

test('o recorte da folha: material e equipamento, sem serviço iniciado, os números por situação e as obras fora', () => {
  const view = supplyPrintView(response(), undefined, { son: 'Sonatta' })!;
  assert.equal(view.today, TODAY);
  assert.equal(view.summary.total, 6, 'sem a mão de obra (D8) e sem o serviço iniciado (regra 12)');
  assert.equal(view.started, 1);
  assert.deepEqual(
    { ...view.summary.bySituation },
    { atrasada: 1, urgente: 1, proximos_90: 1, programada: 0, andamento: 1, contratada: 1, iniciado: 0, sem_data: 1 },
  );
  assert.equal(view.summary.together, 2);
  // A fazer e em andamento: das atrasadas e das de até 30 dias para as demais (sem contratada nem sem data).
  assert.deepEqual(
    view.summary.next.map(item => item.key),
    ['tau|aco|', 'tau|esq|Fachada', 'brz|esq|', 'tau|grua|'],
  );
  assert.deepEqual(
    view.contracted.map(item => item.key),
    ['tau|conc|'],
  );
  assert.deepEqual(
    view.undated.map(item => item.key),
    ['tau|elev|'],
  );
  assert.equal(view.worksInSchedule, 2);
  assert.equal(view.worksTotal, 3);
  assert.deepEqual(view.outside, ['Bioma']);
  assert.deepEqual(view.failed, ['Sonatta']);
  assert.equal(supplyAside(view), '2 de 3 obras no cronograma · material e equipamento · retrato de hoje, 15/12/2026');
  // Obras escolhidas no PDF: só elas (a falha de outra obra não entra).
  const brz = supplyPrintView(response(), new Set(['brz']))!;
  assert.equal(brz.summary.total, 1);
  assert.deepEqual(brz.failed, []);
  assert.equal(brz.worksTotal, 1);
  // Sem a migração, ou sem contratação no recorte, não há folha.
  assert.equal(supplyPrintView({ available: false, message: 'Aplique a migração 0078.' }), undefined);
  assert.equal(supplyPrintView(response([])), undefined);
  assert.equal(supplyPrintView(response(), new Set(['bio'])), undefined);
});

test('no papel: oito cartões, colunas da lista, situação com cor e texto, antecedência, etapa, próxima ação e cotar junto', () => {
  const view = supplyPrintView(response())!;
  assert.deepEqual(
    supplyKpis(view).map(kpi => [kpi.label, kpi.value]),
    [
      ['Atrasada', 1],
      ['Começar em até 30 dias', 1],
      ['Próximos 90 dias', 1],
      ['Programada', 0],
      ['Em andamento', 1],
      ['Contratada', 1],
      ['Sem data', 1],
      ['Cotar junto', 2],
    ],
  );
  const kpis = renderToStaticMarkup(createElement(SupplyKpis, { view }));
  assert.match(kpis, /<div class="v t-bad">1<\/div>/);
  assert.match(kpis, /<div class="v t-warn">1<\/div>/);
  assert.match(kpis, /grid-template-columns:repeat\(8, minmax\(0, 1fr\)\)/);

  const items = supplyFlowItems(view);
  assert.deepEqual(
    items.map(item => [item.key, item.rows.length]),
    [
      ['supply-kpis', 0],
      ['supply-next', 4],
      ['supply-contracted', 1],
      ['supply-undated', 1],
    ],
  );
  assert.match(items[0].title, /^Contratações por situação · 6 contratações$/);
  assert.match(items[0].desc!, /1 contratação com serviço já iniciado fica fora/);
  assert.match(items[0].desc!, /fora do cronograma \(nenhum serviço ligado ao macrofluxo padrão\): Bioma/);
  const html = renderToStaticMarkup(createElement(Fragment, null, ...items.map(item => item.render(0, item.rows.length, true))));
  for (const column of supplyColumns.map(c => c.label)) assert.ok(html.includes(`>${column}</th>`), column);
  for (const column of undatedColumns.map(c => c.label)) assert.ok(html.includes(`>${column}</th>`), column);
  assert.match(html, /<b class="t-bad">01\/12\/2026<\/b>/, '"começar até" da atrasada em vermelho');
  assert.match(html, /<span class="t-bad">Atrasada<\/span>/);
  assert.match(html, /<span class="t-warn">Começar em até 30 dias<\/span>/);
  assert.match(html, /<span class="t-good">Contratada<\/span>/);
  assert.match(html, /Em andamento<\/span><span class="t-mut"> · etapa até 30\/12\/2026<\/span>/);
  assert.match(html, /90 d\.u\.\*<span class="t-mut"> a confirmar<\/span>/, 'fornecedor próprio da obra e a confirmar');
  assert.match(html, />30 d\.u\.</);
  assert.match(html, /<span class="t-mut" title="Equipamento">EQP<\/span> Grua/);
  assert.match(html, />Cotação</);
  assert.match(html, /Suprimentos/);
  assert.match(html, /Cotar com três locadoras \(até 18\/12\/2026\)/);
  assert.match(html, /<b title="Brizz">BRZ<\/b>/);
  assert.match(html, />Fachada</);
  assert.match(html, /Montagem do elevador, Casa de máquinas/);
  // Mão de obra e serviço iniciado não saem no papel.
  assert.ok(!html.includes('Empreiteira de alvenaria'));
  assert.ok(!html.includes('>Piso<'));
});

test('lista longa: continua em quantas folhas precisar, sem cortar nada', () => {
  const many = Array.from({ length: 70 }, (_, index) =>
    row({ key: `tau|i${index}|`, itemId: `i${index}`, itemName: `Insumo ${index + 1}`, situation: 'programada', daysToStart: 120 }),
  );
  const view = supplyPrintView(response(many))!;
  const sheets = flowSheets(supplyFlowItems(view));
  assert.ok(sheets.length >= 3, `${sheets.length} folhas`);
  const panels = sheets.flat(2);
  assert.equal(panels[0].key, 'supply-kpis-0');
  const pieces = panels.filter(panel => panel.key.startsWith('supply-next-'));
  assert.ok(pieces.length >= 2);
  assert.match(pieces[0].title, /^A fazer e em andamento · 70 contratações \(1 de \d+\)$/);
  // Todas as linhas saem, uma vez cada.
  const html = renderToStaticMarkup(createElement(Fragment, null, ...pieces.map(panel => panel.body)));
  for (let index = 1; index <= 70; index++) assert.ok(html.includes(`> Insumo ${index}<`), `Insumo ${index}`);
});
