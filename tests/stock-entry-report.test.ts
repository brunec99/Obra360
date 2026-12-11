import test from 'node:test';
import assert from 'node:assert/strict';
import { formatStockMoney } from '../src/domain/stock';
import type { StockEntryRecord } from '../src/domain/stock-entry';
import {
  buildStockEntryBlock,
  stockEntriesIn,
  stockEntryDays,
  stockEntryListItem,
  stockEntrySince,
  stockEntrySuppliers,
  stockEntryWeekOf,
  stockEntryWindow,
  stockPortfolioEntries,
} from '../src/domain/stock-entry-report';
import { buildWeeklyReport } from '../src/domain/weekly-report';
import { renderWeeklyReport } from '../src/domain/weekly-report-render';
import type { ReportSection, WeeklyReportSources } from '../src/domain/weekly-report-types';
import { buildWeeklySummary, type WeeklyLine } from '../src/domain/weekly-summary';
import { readStockEntries, stockEntryWeeks } from '../src/infrastructure/email/weekly-report-sources';
import {
  allowedExtras,
  EXTRAS_SECTIONS,
  parseExtrasQuery,
  stockEntryCells,
} from '../src/infrastructure/repositories/supabase/dashboard-extras';
import { StockEntryUnavailableError } from '../src/infrastructure/repositories/supabase/stock-entry-repository';
import { dashboardExtrasPath } from '../src/modules/dashboard/extras/blocks';
import type { PortfolioData } from '../src/modules/dashboard/portfolio/types';

// Regra 15 da entrada de nota (07/12/2026): os números no Dashboard geral (aba Estoque), na aba 0 e no resumo semanal.

const entry = (over: Partial<StockEntryRecord> = {}): StockEntryRecord => ({
  id: 'e-1',
  workId: 'atm',
  account: 'atr',
  costCenterId: 32,
  companyId: 1,
  nfeKey: 'K-A',
  nfeNumber: 12345,
  nfeSeries: 1,
  issueDate: '2026-12-01',
  supplierId: 77,
  supplierCnpj: '02821150000191',
  supplierName: 'Casa do Construtor',
  purchaseOrderIds: [31474],
  total: 100,
  status: 'launched',
  lines: [],
  failing: 0,
  invoiceSequential: 35000,
  payload: null,
  siengeStatus: 201,
  error: '',
  notifiedAt: null,
  stockUnmoved: null,
  excludedAt: null,
  excludedBy: null,
  excludedByName: '',
  exclusionReason: '',
  createdBy: 'u-1',
  createdByName: 'Silvio Tito',
  createdAt: '2026-12-03T15:00:00.000Z',
  updatedAt: '2026-12-03T15:00:00.000Z',
  ...over,
});

/** Atmos: uma lançada (2 dias) e a mesma nota divergente avisada duas vezes; Brizz: uma divergente do mesmo
 * fornecedor, uma falha e uma lançada no domingo (16 dias); uma de obra fora da lista e uma antiga. */
const RECORDS: StockEntryRecord[] = [
  entry({ id: 'a1' }),
  entry({
    id: 'a2',
    status: 'divergent',
    nfeKey: 'K1',
    supplierName: 'Strobel',
    failing: 2,
    invoiceSequential: null,
    createdAt: '2026-12-04T15:00:00.000Z',
  }),
  entry({
    id: 'a3',
    status: 'divergent',
    nfeKey: 'K1',
    supplierName: 'Strobel',
    failing: 2,
    invoiceSequential: null,
    createdAt: '2026-12-05T15:00:00.000Z',
  }),
  entry({
    id: 'b1',
    workId: 'brz',
    status: 'divergent',
    nfeKey: 'K2',
    supplierName: 'Strobel',
    invoiceSequential: null,
    createdAt: '2026-12-02T15:00:00.000Z',
  }),
  entry({
    id: 'b2',
    workId: 'brz',
    status: 'failed',
    nfeKey: 'K3',
    supplierName: 'Madebral',
    invoiceSequential: 35341,
    error: 'O Sienge recusou os itens.',
    createdAt: '2026-12-02T16:00:00.000Z',
  }),
  entry({ id: 'b3', workId: 'brz', nfeKey: 'K4', total: 50, issueDate: '2026-11-20', createdAt: '2026-12-06T15:00:00.000Z' }),
  entry({ id: 'x1', workId: 'fora', nfeKey: 'K5', createdAt: '2026-12-03T15:00:00.000Z' }),
  entry({ id: 'old', nfeKey: 'K6', createdAt: '2026-08-01T15:00:00.000Z' }),
];
const PERIOD = { from: '2026-11-30', to: '2026-12-07' };

test('janela: 90 dias corridos até hoje, hoje incluído; o instante é o começo do dia em Brasília', () => {
  assert.deepEqual(stockEntryWindow('2026-12-07'), { from: '2026-09-09', to: '2026-12-07' });
  assert.deepEqual(stockEntryWindow('2026-12-07', 7), { from: '2026-12-01', to: '2026-12-07' });
  assert.equal(stockEntrySince('2026-09-09'), '2026-09-09T00:00:00-03:00');
});

test('dias da emissão à entrada pelo dia de Brasília; nunca negativos; sem emissão, nulo', () => {
  assert.equal(stockEntryDays({ issueDate: '2026-12-04', createdAt: '2026-12-07T14:00:00.000Z' }), 3);
  // 01:00 UTC do dia 7 ainda é dia 6 em Brasília.
  assert.equal(stockEntryDays({ issueDate: '2026-12-04', createdAt: '2026-12-07T01:00:00.000Z' }), 2);
  assert.equal(stockEntryDays({ issueDate: '2026-12-08', createdAt: '2026-12-07T14:00:00.000Z' }), 0);
  assert.equal(stockEntryDays({ issueDate: null, createdAt: '2026-12-07T14:00:00.000Z' }), null);
});

test('linha da lista: enxuta, fornecedor pelo CNPJ quando sem nome, motivo só na falha e na recusa', () => {
  const item = stockEntryListItem(entry({ supplierName: '' }));
  assert.equal(item.supplier, '02.821.150/0001-91');
  assert.equal(item.days, 2);
  assert.ok(!('lines' in item) && !('payload' in item));
  assert.equal(stockEntryListItem(entry({ status: 'failed', error: 'recusou' })).error, 'recusou');
  assert.equal(stockEntryListItem(entry({ status: 'refused', error: 'recusou' })).error, 'recusou');
  assert.equal(stockEntryListItem(entry({ status: 'launched', error: 'resto' })).error, '');
  // Nas outras situações, nada de insumo fora do estoque nem de exclusão.
  assert.deepEqual([item.unmoved, item.excludedAt, item.excludedByName, item.exclusionReason], [[], null, '', '']);
});

/** 11/12/2026, primeiro lançamento real: a NF-e 71660 lançada (nota de compra 35451), excluída no Sienge e conferida;
 * bipada de novo como a 35452, em que o Sienge baixou o pedido sem dar entrada do detergente no estoque. */
const DETERGENTE = {
  index: 1,
  description: 'DETERGENTE NEUTRO 5L',
  unit: 'UN',
  quantity: 2,
  unitNet: 60,
  totalNet: 120,
  purchaseOrderId: 31700,
  itemNumber: 1,
  resourceId: 9801,
  orderDescription: 'Detergente neutro 5 l',
  orderUnit: 'un',
  orderNetPrice: 60,
  open: 2,
  pairOrigin: 'nota' as const,
  issues: [],
};
const EXCLUDED = entry({
  id: 'x-35451',
  nfeKey: 'K-71660',
  status: 'excluded',
  total: 120,
  lines: [DETERGENTE],
  invoiceSequential: 35451,
  stockUnmoved: [9801],
  excludedAt: '2026-12-04T18:20:00.000Z',
  excludedBy: 'u-2',
  excludedByName: 'Fabiana Mildemberg',
  exclusionReason: 'Nota lançada no pedido errado.',
  createdAt: '2026-12-04T13:00:00.000Z',
});
const UNSTOCKED = entry({
  id: 'l-35452',
  nfeKey: 'K-71660',
  total: 120,
  lines: [DETERGENTE],
  invoiceSequential: 35452,
  stockUnmoved: [9801],
  createdAt: '2026-12-04T19:00:00.000Z',
});

test('linha da lista (11/12/2026): insumos fora do estoque na lançada; quando, quem e o motivo na excluída', () => {
  const launched = stockEntryListItem(UNSTOCKED);
  assert.deepEqual(launched.unmoved, ['Detergente neutro 5 l']);
  assert.equal(launched.excludedAt, null);
  const excluded = stockEntryListItem(EXCLUDED);
  // A excluída não leva o aviso do estoque (a nota já não está no Sienge).
  assert.deepEqual(excluded.unmoved, []);
  assert.deepEqual(
    [excluded.status, excluded.excludedAt, excluded.excludedByName, excluded.exclusionReason],
    ['excluded', '2026-12-04T18:20:00.000Z', 'Fabiana Mildemberg', 'Nota lançada no pedido errado.'],
  );
  // Não conferido (nulo) ou tudo no estoque (vazio): nada a avisar.
  assert.deepEqual(stockEntryListItem(entry({ stockUnmoved: null })).unmoved, []);
  assert.deepEqual(stockEntryListItem(entry({ stockUnmoved: [] })).unmoved, []);
});

test('entradas do período da mais nova para a mais antiga; divergências por fornecedor com as obras', () => {
  assert.deepEqual(
    stockEntriesIn(RECORDS, PERIOD).map(record => record.id),
    ['b3', 'a3', 'a2', 'x1', 'a1', 'b2', 'b1'],
  );
  assert.equal(stockEntriesIn(RECORDS).length, RECORDS.length);
  assert.deepEqual(stockEntrySuppliers(RECORDS, PERIOD), [{ supplier: 'Strobel', launched: 0, divergent: 2, workIds: ['atm', 'brz'] }]);
});

test('Dashboard geral: números por obra, soma, fornecedores e todas as entradas; obra fora da lista não entra', () => {
  const { byWork, entries } = stockPortfolioEntries(RECORDS, ['atm', 'brz', 'tau'], PERIOD);
  assert.deepEqual(
    { ...byWork.atm, lastAt: byWork.atm.lastAt },
    {
      launched: 1,
      divergent: 1,
      failed: 0,
      refused: 0,
      excluded: 0,
      unstocked: 0,
      launchedValue: 100,
      averageDays: 2,
      maxDays: 2,
      bySupplier: [{ supplier: 'Strobel', launched: 0, divergent: 1 }],
      lastAt: '2026-12-05T15:00:00.000Z',
    },
  );
  assert.equal(byWork.brz.failed, 1);
  assert.equal(byWork.brz.averageDays, 16);
  assert.equal(byWork.tau.lastAt, null);
  assert.equal(entries.status, 'ready');
  assert.deepEqual([entries.from, entries.to], [PERIOD.from, PERIOD.to]);
  assert.equal(entries.total.launched, 2);
  assert.equal(entries.total.divergent, 2);
  assert.equal(entries.total.launchedValue, 150);
  assert.equal(entries.total.averageDays, 9);
  assert.equal(entries.total.maxDays, 16);
  assert.deepEqual(
    entries.recent.map(item => item.id),
    ['b3', 'a3', 'a2', 'a1', 'b2', 'b1'],
  );
  assert.deepEqual(entries.suppliers[0].workIds, ['atm', 'brz']);
});

test('aba 0: bloco da obra no período; sem entrada no período, nada', () => {
  const atmos = RECORDS.filter(record => record.workId === 'atm');
  const block = buildStockEntryBlock(atmos, PERIOD);
  assert.ok(block);
  assert.equal(block.summary.launched, 1);
  assert.equal(block.summary.divergent, 1);
  assert.deepEqual(
    block.entries.map(item => item.id),
    ['a3', 'a2', 'a1'],
  );
  assert.deepEqual(block.suppliers, [{ supplier: 'Strobel', launched: 0, divergent: 1 }]);
  assert.equal(buildStockEntryBlock(atmos, { from: '2026-12-06', to: '2026-12-07' }), undefined);
});

test('semana: os campos do resumo; só "lançando" ainda conta como uso; sem entrada, nada', () => {
  const brizz = RECORDS.filter(record => record.workId === 'brz');
  assert.deepEqual(stockEntryWeekOf(brizz, { from: '2026-11-30', to: '2026-12-05' }), {
    launched: 0,
    divergent: 1,
    failed: 1,
    refused: 0,
    excluded: 0,
    unstocked: 0,
    launchedValue: 0,
    averageDays: null,
    maxDays: null,
    bySupplier: [{ supplier: 'Strobel', launched: 0, divergent: 1 }],
  });
  assert.equal(stockEntryWeekOf([entry({ status: 'sending' })], PERIOD)?.launched, 0);
  assert.equal(stockEntryWeekOf(brizz, { from: '2026-11-01', to: '2026-11-28' }), undefined);
});

test('fontes do resumo: só as obras pedidas com entrada na semana; leitura tolerante', async () => {
  const weeks = stockEntryWeeks(['atm', 'brz', 'tau'], RECORDS, { start: '2026-11-30', end: '2026-12-05' });
  assert.deepEqual(Object.keys(weeks).sort(), ['atm', 'brz']);
  assert.equal(weeks.brz.launched, 0);

  let since = '';
  assert.deepEqual(
    await readStockEntries(['atm'], '2026-11-23', async (_ids, at) => {
      since = at;
      return [RECORDS[0]];
    }),
    [RECORDS[0]],
  );
  assert.equal(since, '2026-11-23T00:00:00-03:00');
  assert.deepEqual(
    await readStockEntries([], '2026-11-23', async () => {
      throw new Error('não deveria ler');
    }),
    [],
  );
  assert.equal(
    await readStockEntries(['atm'], '2026-11-23', async () => {
      throw new StockEntryUnavailableError();
    }),
    undefined,
  );
});

const WEEK = '2026-11-30';
const lines = (yes: number, no: number): WeeklyLine[] => [
  ...Array.from({ length: yes }, () => ({ fulfilled: true })),
  ...Array.from({ length: no }, () => ({ fulfilled: false, cause: 'Falta de Material' })),
];
const ATM = { id: 'atm', name: 'Atmos', code: 'ATM' };
const BRZ = { id: 'brz', name: 'Brizz', code: 'BRZ' };
const TAU = { id: 'tau', name: 'Tauá', code: 'TAU' };
function sources(withEntries: boolean): WeeklyReportSources {
  const summary = buildWeeklySummary({
    week: WEEK,
    works: [
      { work: ATM, lines: lines(8, 2) },
      { work: BRZ, lines: lines(5, 0) },
      { work: TAU, lines: lines(3, 0) },
    ],
  });
  return {
    week: WEEK,
    today: '2026-12-05',
    current: {
      summary,
      portfolio: { rows: [] } as unknown as PortfolioData,
      diary: {},
      stock: {},
      ...(withEntries ? { entries: stockEntryWeeks(['atm', 'brz', 'tau'], RECORDS, { start: WEEK, end: '2026-12-05' }) } : {}),
    },
  };
}
const sectionOf = (sections: ReportSection[], key: ReportSection['key']) => sections.find(section => section.key === key);

test('resumo semanal: seção "Entradas de nota (2.5)" depois de Controles, só com as obras que tiveram entrada', () => {
  const report = buildWeeklyReport(sources(true));
  const section = sectionOf(report.sections, 'entradas');
  assert.ok(section);
  assert.equal(section.title, 'Entradas de nota (2.5)');
  assert.deepEqual(section.columns, ['Lançadas', 'Divergentes', 'Falhas', 'Emissão → entrada']);
  assert.deepEqual(
    section.rows.map(row => row.work),
    ['Atmos', 'Brizz'],
  );
  assert.deepEqual(section.rows[0].cells, [
    { main: '1', detail: formatStockMoney(100) },
    { main: '1', tone: 'bad', detail: 'Strobel' },
    { main: '0' },
    { main: '2,0 dias', detail: 'média · máximo 2 dias' },
  ]);
  assert.deepEqual(section.rows[1].cells, [
    { main: '0' },
    { main: '1', tone: 'bad', detail: 'Strobel' },
    { main: '1', tone: 'bad' },
    { main: '—' },
  ]);
  assert.deepEqual(section.footnotes, [`Total: 1 nota lançada (${formatStockMoney(100)}), 2 divergentes, 1 falha no lançamento.`]);
  assert.ok(
    report.attention.includes(
      'Entradas de nota: 2 notas divergentes (Atmos 1, Brizz 1), de Strobel (2); 1 falha no lançamento (Brizz), a conferir no Sienge.',
    ),
  );
  // A ordem das seções: prazo, controles (sem dado aqui), entradas, sst, uso.
  const keys = report.sections.map(item => item.key);
  assert.ok(keys.indexOf('entradas') > keys.indexOf('prazo'));
});

test('resumo semanal (11/12/2026): lançadas com insumo fora do estoque e excluídas no detalhe, no total e na atenção', () => {
  const base = sources(true);
  const records = [...RECORDS, EXCLUDED, UNSTOCKED];
  const week = stockEntryWeeks(['atm', 'brz', 'tau'], records, { start: WEEK, end: '2026-12-05' });
  assert.deepEqual([week.atm.launched, week.atm.unstocked, week.atm.excluded, week.atm.launchedValue], [2, 1, 1, 220]);
  const report = buildWeeklyReport({ ...base, current: { ...base.current, entries: week } });
  const section = sectionOf(report.sections, 'entradas');
  assert.ok(section);
  assert.deepEqual(section.rows[0].cells[0], {
    main: '2',
    detail: `${formatStockMoney(220)} · 1 com insumo fora do estoque · 1 excluída`,
    detailTone: 'warn',
  });
  // Brizz não teve nenhuma das duas: a célula fica como era.
  assert.deepEqual(section.rows[1].cells[0], { main: '0' });
  assert.deepEqual(section.footnotes, [
    `Total: 2 notas lançadas (${formatStockMoney(220)}; 1 com insumo fora do estoque), 2 divergentes, 1 falha no lançamento, 1 excluída.`,
  ]);
  assert.ok(
    report.attention.includes(
      'Entradas de nota: 2 notas divergentes (Atmos 1, Brizz 1), de Strobel (2); 1 falha no lançamento (Brizz), a conferir no Sienge; 1 nota lançada com insumo fora do estoque do Sienge (Atmos), a conferir com o Suprimentos.',
    ),
  );
  const email = renderWeeklyReport(report);
  assert.ok(email.text.includes('1 com insumo fora do estoque · 1 excluída'));
  assert.ok(email.html.includes('1 com insumo fora do estoque'));
});

test('resumo semanal: sem a leitura das entradas, a seção e o ponto de atenção somem', () => {
  const report = buildWeeklyReport(sources(false));
  assert.equal(sectionOf(report.sections, 'entradas'), undefined);
  assert.ok(!report.attention.some(item => item.startsWith('Entradas de nota')));
});

test('e-mail: a seção sai no HTML e no texto, e cabem as cinco tabelas', () => {
  const report = buildWeeklyReport(sources(true));
  const email = renderWeeklyReport(report);
  assert.match(email.html, /Entradas de nota \(2\.5\)/);
  assert.match(email.text, /ENTRADAS DE NOTA \(2\.5\) \(notas registradas na semana\)/);
  const fake = (key: ReportSection['key'], title: string): ReportSection => ({
    key,
    title,
    columns: ['A'],
    rows: [{ work: 'Atmos', cells: [{ main: '1' }] }],
    footnotes: [],
  });
  const five = renderWeeklyReport({
    ...report,
    sections: [
      fake('prazo', '1 · Prazo'),
      fake('controles', '2 · Controles de obra'),
      fake('entradas', 'Entradas de nota (2.5)'),
      fake('sst', '3 · SST'),
      fake('uso', 'Uso do sistema'),
    ],
  });
  for (const title of ['1 · PRAZO', '2 · CONTROLES DE OBRA', 'ENTRADAS DE NOTA (2.5)', '3 · SST', 'USO DO SISTEMA'])
    assert.ok(five.text.includes(title), title);
});

test('aba 0: leitura dos quadros pede as entradas só com entradas=1, e só quem tem o Estoque recebe', () => {
  const range = { start: '2026-11-30', end: '2026-12-05' };
  assert.equal(
    dashboardExtrasPath(range, { workId: 'atm', stockEntries: true }),
    '/api/dashboard/extras?de=2026-11-30&ate=2026-12-05&obra=atm&entradas=1',
  );
  assert.equal(dashboardExtrasPath(range, { workId: 'atm' }), '/api/dashboard/extras?de=2026-11-30&ate=2026-12-05&obra=atm');
  assert.deepEqual(parseExtrasQuery(new URLSearchParams('de=2026-11-30&ate=2026-12-05&entradas=1')), {
    ok: true,
    start: '2026-11-30',
    end: '2026-12-05',
    includeSafety: false,
    includeStockEntries: true,
  });
  assert.deepEqual(parseExtrasQuery(new URLSearchParams('de=2026-11-30&ate=2026-12-05')), {
    ok: true,
    start: '2026-11-30',
    end: '2026-12-05',
    includeSafety: false,
  });
  assert.equal(EXTRAS_SECTIONS.stockEntries, 'estoque');
  const stock = { developer: false, modules: ['estoque'] };
  assert.deepEqual([...allowedExtras(stock, false)], []);
  assert.deepEqual([...allowedExtras(stock, false, false, true)], ['stockEntries']);
  assert.equal(allowedExtras({ developer: false, modules: ['histograma'] }, false, false, true).has('stockEntries'), false);
  assert.equal(allowedExtras('all', false).has('stockEntries'), false);
});

test('aba 0: célula de cada obra a partir da leitura única', () => {
  const range = { start: '2026-11-30', end: '2026-12-05' };
  const cells = stockEntryCells(['atm', 'brz', 'tau'], { kind: 'ready', records: RECORDS }, range);
  const atmos = cells.get('atm');
  assert.equal(atmos?.kind, 'ready');
  assert.equal(atmos?.kind === 'ready' ? atmos.data.entries.length : 0, 3);
  assert.deepEqual(cells.get('tau'), { kind: 'absent' });
  assert.ok(!cells.has('fora'));
  assert.deepEqual(stockEntryCells(['atm'], { kind: 'unavailable' }, range).get('atm'), { kind: 'unavailable' });
  assert.deepEqual(stockEntryCells(['atm'], { kind: 'error' }, range).get('atm'), {
    kind: 'error',
    message: 'Não foi possível carregar as entradas de nota.',
  });
});
