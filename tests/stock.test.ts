import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addStockDays,
  cleanStockCode,
  siengeStockLedger,
  STOCK_SIENGE_MESSAGES,
  stockLedgerOf,
  stockSiengeMessage,
  daysBetween,
  STOCK_NO_CATEGORY,
  stockAnalysis,
  stockDay,
  stockKey,
  stockLabelCode,
  stockLedger,
  stockMatrix,
  stockPosition,
  stockStatus,
  stockSummary,
  stockWeekStart,
  type StockData,
  type StockItem,
  type StockMinimum,
  type StockMovement,
  type StockSiengeBalance,
} from '../src/domain/stock';

/** Aba 2.5, Estoque (30/11/2026): as contas do domínio — custo médio ponderado, posição, análises e a
 * matriz do Dashboard geral. */

const W = 'obra-1';
const TODAY = '2026-11-30';
/** Meio-dia em Brasília do dia dado. */
const at = (day: string) => `${day}T15:00:00.000Z`;

const item = (id: string, name: string, over: Partial<StockItem> = {}): StockItem => ({
  id,
  name,
  unit: 'un',
  category: '',
  siengeCode: null,
  siengeResourceId: null,
  active: true,
  createdBy: 'u-1',
  createdAt: at('2026-08-01'),
  updatedAt: at('2026-08-01'),
  ...over,
});
let seq = 0;
const move = (
  itemId: string,
  kind: StockMovement['kind'],
  quantity: number,
  day: string,
  unitPrice: number | null = null,
  over: Partial<StockMovement> = {},
): StockMovement => {
  const id = `m-${++seq}`;
  return {
    id,
    workId: W,
    itemId,
    kind,
    quantity,
    unitPrice,
    batchId: `b-${id}`,
    contractor: '',
    localId: null,
    document: '',
    note: '',
    movedAt: at(day),
    createdBy: 'u-1',
    createdAt: at(day),
    ...over,
  };
};
const minimum = (itemId: string, minQuantity: number): StockMinimum => ({
  workId: W,
  itemId,
  minQuantity,
  updatedBy: 'u-1',
  updatedAt: at('2026-11-01'),
});
const data = (items: StockItem[], movements: StockMovement[], minimums: StockMinimum[] = []): StockData => ({
  items,
  codes: [],
  minimums,
  movements,
});

test('grafia: chave do nome, código do leitor e etiqueta do sistema', () => {
  assert.equal(stockKey('  Aço   CA-50 '), 'aco ca-50');
  assert.equal(stockKey('CIMENTO cp-ii'), stockKey('Cimento CP-II'));
  assert.equal(cleanStockCode(' 789 1234\n56abc '), '789123456ABC');
  assert.equal(stockLabelCode('3f2a9c10-77aa-4b1e-9c00-aabbccddeeff'), 'O360-3F2A9C1077AA');
});

test('datas: o dia é o de Brasília; semana começa na segunda', () => {
  assert.equal(stockDay('2026-11-30T02:00:00.000Z'), '2026-11-29', '23h de domingo em Brasília');
  assert.equal(stockDay('2026-11-30T03:00:00.000Z'), '2026-11-30');
  assert.equal(daysBetween('2026-09-01', '2026-11-30'), 90);
  assert.equal(addStockDays('2026-12-30', 3), '2027-01-02');
  assert.equal(stockWeekStart('2026-11-01'), '2026-10-26', 'domingo pertence à semana da segunda anterior');
  assert.equal(stockWeekStart('2026-11-30'), '2026-11-30');
});

test('custo médio ponderado: a entrada com preço pondera, a saída sai pela média e não a muda', () => {
  const moves = [move('cim', 'in', 10, '2026-11-02', 20), move('cim', 'in', 30, '2026-11-03', 30), move('cim', 'out', 8, '2026-11-04')];
  const ledger = stockLedger(moves);
  const state = ledger.byItem.get('cim')!;
  assert.equal(state.averagePrice, 27.5, '(10 × 20 + 30 × 30) ÷ 40');
  assert.equal(state.balance, 32);
  assert.deepEqual(
    moves.map(m => ledger.valueOf.get(m.id)),
    [200, 900, 220],
  );
  assert.equal(state.firstInAt, at('2026-11-02'));
  assert.equal(state.lastOutAt, at('2026-11-04'));
  assert.equal(state.lastMovement?.id, moves[2].id);
});

test('custo médio: entrada sem preço entra pela média que houver e não a altera', () => {
  const moves = [move('cim', 'in', 10, '2026-11-02', 20), move('cim', 'in', 10, '2026-11-03')];
  const ledger = stockLedger(moves);
  assert.equal(ledger.byItem.get('cim')!.averagePrice, 20);
  assert.equal(ledger.byItem.get('cim')!.balance, 20);
  assert.equal(ledger.valueOf.get(moves[1].id), 200, 'vale 10 × a média de 20');
});

test('custo médio: insumo que nunca teve preço fica sem valor; o primeiro preço vira a média', () => {
  const moves = [move('pre', 'in', 5, '2026-11-02'), move('pre', 'out', 2, '2026-11-03')];
  const before = stockLedger(moves);
  assert.equal(before.byItem.get('pre')!.averagePrice, null);
  assert.deepEqual(
    moves.map(m => before.valueOf.get(m.id)),
    [null, null],
  );
  const priced = move('pre', 'in', 3, '2026-11-04', 12);
  const after = stockLedger([...moves, priced]);
  assert.equal(after.byItem.get('pre')!.averagePrice, 12, 'o que entrou sem preço passa a valer o primeiro preço informado');
  assert.equal(after.byItem.get('pre')!.balance, 6);
  assert.equal(after.valueOf.get(priced.id), 36);
});

test('custo médio: com saldo zerado ou negativo a média passa a ser o preço da entrada', () => {
  const zeroed = stockLedger([
    move('a', 'in', 10, '2026-11-02', 20),
    move('a', 'out', 10, '2026-11-03'),
    move('a', 'in', 4, '2026-11-04', 50),
  ]);
  assert.equal(zeroed.byItem.get('a')!.averagePrice, 50);
  assert.equal(zeroed.byItem.get('a')!.balance, 4);

  const negative = stockLedger([
    move('a', 'in', 10, '2026-11-02', 20),
    move('a', 'out', 15, '2026-11-03'),
    move('a', 'in', 10, '2026-11-04', 40),
  ]);
  assert.equal(negative.byItem.get('a')!.averagePrice, 40, 'o saldo negativo não entra na ponderação');
  assert.equal(negative.byItem.get('a')!.balance, 5);
});

test('ajuste: a quantidade tem sinal e não muda a média; o ajuste com preço redefine a média', () => {
  const count = move('a', 'adjust', -2, '2026-11-03');
  const onlyCount = stockLedger([move('a', 'in', 10, '2026-11-02', 20), count]);
  assert.equal(onlyCount.byItem.get('a')!.balance, 8);
  assert.equal(onlyCount.byItem.get('a')!.averagePrice, 20);
  assert.equal(onlyCount.valueOf.get(count.id), -40);

  const repriced = move('a', 'adjust', -2, '2026-11-03', 25);
  const priceOnly = move('a', 'adjust', 0, '2026-11-04', 30);
  const ledger = stockLedger([move('a', 'in', 10, '2026-11-02', 20), repriced, priceOnly]);
  assert.equal(ledger.valueOf.get(repriced.id), -50, 'o ajuste já sai pelo preço novo');
  assert.equal(ledger.valueOf.get(priceOnly.id), 0, 'ajuste só de preço não tem quantidade');
  assert.equal(ledger.byItem.get('a')!.averagePrice, 30);
  assert.equal(ledger.byItem.get('a')!.balance, 8);
  assert.equal(ledger.byItem.get('a')!.lastOutAt, null, 'ajuste não é saída');
});

test('razão: vale a ordem do instante, não a da lista; saldo arredonda em três casas', () => {
  const late = move('a', 'in', 30, '2026-11-03', 30);
  const early = move('a', 'in', 10, '2026-11-02', 20);
  assert.equal(stockLedger([late, early]).byItem.get('a')!.averagePrice, 27.5);
  // Mesmo instante: desempata por `createdAt`.
  const first = move('b', 'in', 1, '2026-11-02', 10, { createdAt: '2026-11-02T15:00:00.100Z' });
  const second = move('b', 'out', 1, '2026-11-02', null, { createdAt: '2026-11-02T15:00:00.200Z' });
  assert.equal(stockLedger([second, first]).valueOf.get(second.id), 10);
  const cents = stockLedger([move('c', 'in', 0.1, '2026-11-02'), move('c', 'in', 0.2, '2026-11-03')]);
  assert.equal(cents.byItem.get('c')!.balance, 0.3);
});

test('situação: negativo pede conferência, zerado, abaixo do mínimo e em dia', () => {
  assert.equal(stockStatus(-1, null), 'negative');
  assert.equal(stockStatus(0, 10), 'zero');
  assert.equal(stockStatus(5, 10), 'low');
  assert.equal(stockStatus(10, 10), 'ok', 'no mínimo ainda está em dia');
  assert.equal(stockStatus(5, null), 'ok');
});

test('posição: uma linha por insumo em ordem alfabética, com valor e situação; inativo só com saldo', () => {
  const stock = data(
    [
      item('tin', 'Tinta'),
      item('aco', 'Aço CA-50'),
      item('cim', 'Cimento CP-II'),
      item('lux', 'Luva'),
      item('pre', 'Prego'),
      item('old', 'Argamassa antiga', { active: false }),
      item('gone', 'Zinco fora de linha', { active: false }),
      item('novo', 'Brita'),
    ],
    [
      move('cim', 'in', 100, '2026-11-02', 30),
      move('cim', 'out', 90, '2026-11-10'),
      move('aco', 'in', 10, '2026-11-03', 500),
      move('lux', 'in', 2, '2026-11-03', 8),
      move('lux', 'out', 5, '2026-11-12'),
      move('pre', 'in', 5, '2026-11-20'),
      move('old', 'in', 3, '2026-10-01', 15),
      move('tin', 'in', 4, '2026-11-05', 10),
      move('tin', 'out', 4, '2026-11-06'),
    ],
    [minimum('cim', 20), minimum('aco', 5)],
  );
  const rows = stockPosition(stock);
  assert.deepEqual(
    rows.map(r => [r.item.id, r.balance, r.minQuantity, r.averagePrice, r.value, r.status]),
    [
      ['aco', 10, 5, 500, 5000, 'ok'],
      ['old', 3, null, 15, 45, 'ok'],
      ['novo', 0, null, null, null, 'zero'],
      ['cim', 10, 20, 30, 300, 'low'],
      ['lux', -3, null, 8, 0, 'negative'],
      ['pre', 5, null, null, null, 'ok'],
      ['tin', 0, null, 10, 0, 'zero'],
    ],
    'o inativo sem saldo (Zinco) não aparece; o inativo com saldo, sim',
  );

  const summary = stockSummary(rows, stock.movements, '2026-11-20');
  assert.deepEqual(summary, {
    registered: 7,
    withBalance: 4,
    low: 1,
    zero: 2,
    negative: 1,
    totalValue: 5345,
    unpriced: 1,
    todayIn: 1,
    todayOut: 0,
  });
});

/** Novembro de uma obra: dois insumos que giram, um parado desde setembro, um sem preço, um que saiu sem
 * ter entrado e um quase no fim. */
const NOVEMBER = { from: '2026-11-01', to: '2026-11-30' };
const analysed = () =>
  data(
    [
      item('aco', 'Aço CA-50', { category: 'Aço' }),
      item('cim', 'Cimento CP-II', { category: 'Aglomerantes' }),
      item('fit', 'Fita'),
      item('lux', 'Luva'),
      item('pre', 'Prego'),
      item('tin', 'Tinta'),
    ],
    [
      move('tin', 'in', 20, '2026-09-01', 20),
      move('cim', 'in', 100, '2026-11-02', 30),
      move('aco', 'in', 10, '2026-11-03', 500),
      move('cim', 'out', 40, '2026-11-10', null, { contractor: 'GGP' }),
      move('lux', 'out', 3, '2026-11-12'),
      move('cim', 'out', 20, '2026-11-17'),
      move('pre', 'in', 5, '2026-11-20'),
      move('fit', 'in', 34, '2026-11-20', 0.5),
      move('aco', 'out', 3, '2026-11-25', null, { contractor: 'GGP' }),
      move('fit', 'out', 30, '2026-11-26', null, { contractor: 'Hidrotec' }),
    ],
    [minimum('cim', 50)],
  );

test('análise: resumo, valor de entradas e saídas do período e valor por categoria', () => {
  const analysis = stockAnalysis(analysed(), NOVEMBER, TODAY);
  assert.deepEqual(analysis.summary, {
    registered: 6,
    withBalance: 5,
    low: 1,
    zero: 0,
    negative: 1,
    totalValue: 5102,
    unpriced: 1,
    todayIn: 0,
    todayOut: 0,
  });
  assert.equal(analysis.inValue, 8017, 'a entrada de setembro fica fora; a sem preço não soma');
  assert.equal(analysis.outValue, 3315);
  assert.deepEqual(analysis.byCategory, [
    { category: 'Aço', value: 3500, items: 1 },
    { category: 'Aglomerantes', value: 1200, items: 1 },
    { category: STOCK_NO_CATEGORY, value: 402, items: 2 },
  ]);
});

test('análise: semanas do período, de segunda a domingo, com entradas e saídas valorizadas', () => {
  const analysis = stockAnalysis(analysed(), NOVEMBER, TODAY);
  assert.deepEqual(analysis.weeks, [
    { weekStart: '2026-10-26', inValue: 0, outValue: 0 },
    { weekStart: '2026-11-02', inValue: 8000, outValue: 0 },
    { weekStart: '2026-11-09', inValue: 0, outValue: 1200 },
    { weekStart: '2026-11-16', inValue: 17, outValue: 600 },
    { weekStart: '2026-11-23', inValue: 0, outValue: 1515 },
    { weekStart: '2026-11-30', inValue: 0, outValue: 0 },
  ]);
});

test('análise: cobertura pelo consumo médio do período, do menor prazo para o maior', () => {
  const analysis = stockAnalysis(analysed(), NOVEMBER, TODAY);
  assert.deepEqual(
    analysis.coverage.map(c => [c.item.id, c.balance, c.dailyUse, c.days, c.status]),
    [
      ['lux', -3, 0.1, null, 'zero'],
      ['fit', 4, 1, 4, 'short'],
      ['cim', 40, 2, 20, 'ok'],
      ['aco', 7, 0.1, 70, 'ok'],
    ],
    'quem não teve saída no período (Prego, Tinta) não entra',
  );
  // Período que passa de hoje: o consumo médio divide só pelos dias já corridos.
  const ahead = stockAnalysis(analysed(), { from: '2026-11-01', to: '2026-12-31' }, TODAY);
  assert.equal(ahead.coverage.find(c => c.item.id === 'cim')?.dailyUse, 2);
  // Metade do mês: o mesmo saldo com o consumo só da quinzena.
  const half = stockAnalysis(analysed(), { from: '2026-11-16', to: '2026-11-30' }, TODAY);
  assert.deepEqual(
    half.coverage.map(c => [c.item.id, c.days]),
    [
      ['fit', 2],
      ['cim', 30],
      ['aco', 35],
    ],
  );
});

test('análise: curva ABC pelo valor em estoque (80% / 95%)', () => {
  const analysis = stockAnalysis(analysed(), NOVEMBER, TODAY);
  assert.deepEqual(
    analysis.abc.map(group => [group.klass, group.items.map(i => i.id), group.value]),
    [
      ['A', ['aco', 'cim'], 4700],
      ['B', ['tin'], 400],
      ['C', ['fit'], 2],
    ],
    'sem preço (Prego) e sem saldo (Luva) ficam fora da curva',
  );
  assert.equal(Math.round(analysis.abc[0].share * 1000), 921);
  assert.ok(Math.abs(analysis.abc.reduce((sum, group) => sum + group.share, 0) - 1) < 1e-9, 'as três faixas somam 100%');
  const empty = stockAnalysis(data([], []), NOVEMBER, TODAY);
  assert.deepEqual(
    empty.abc.map(group => [group.items.length, group.value, group.share]),
    [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
  );
});

test('análise: retiradas por empreiteiro e alertas (parado, sem preço, conferir contagem)', () => {
  const analysis = stockAnalysis(analysed(), NOVEMBER, TODAY);
  assert.deepEqual(analysis.takers, [
    { contractor: 'GGP', value: 2700, movements: 2 },
    { contractor: '', value: 600, movements: 2 },
    { contractor: 'Hidrotec', value: 15, movements: 1 },
  ]);
  assert.deepEqual(
    analysis.flags.map(flag => [flag.item.id, flag.kind, flag.days, flag.value]),
    [
      ['lux', 'negative', undefined, undefined],
      ['pre', 'unpriced', undefined, undefined],
      ['tin', 'idle', 90, 400],
    ],
  );
  assert.equal(analysis.idleCount, 1);
  assert.equal(analysis.idleValue, 400);
});

test('análise: parado conta da última saída; 60 dias exatos ainda não é parado', () => {
  const stock = data(
    [item('a', 'Areia'), item('b', 'Brita')],
    [
      move('a', 'in', 10, '2026-08-01', 5),
      move('a', 'out', 1, '2026-10-01'),
      move('b', 'in', 10, '2026-08-01', 5),
      move('b', 'out', 1, '2026-09-30'),
    ],
  );
  const flags = stockAnalysis(stock, NOVEMBER, TODAY).flags;
  assert.deepEqual(
    flags.map(flag => [flag.item.id, flag.kind, flag.days]),
    [['b', 'idle', 61]],
    'Areia saiu há 60 dias: ainda não entra',
  );
});

test('matriz do Dashboard geral: insumo × obra, total só do saldo positivo e alerta de qualquer obra', () => {
  const cim = item('cim', 'Cimento CP-II');
  const lux = item('lux', 'Luva');
  const are = item('are', 'Areia');
  const matrix = stockMatrix(
    [
      {
        workId: 'w1',
        code: 'ATM',
        name: 'Atmos',
        data: data([cim, lux], [move('cim', 'in', 10, '2026-11-30', 30), move('lux', 'out', 3, '2026-11-30')]),
      },
      {
        workId: 'w2',
        code: 'BLT',
        name: 'Blentt',
        data: data([cim, are], [move('cim', 'in', 5, '2026-11-02', 32), move('are', 'in', 2, '2026-11-02')], [minimum('cim', 8)]),
      },
    ],
    TODAY,
  );
  assert.deepEqual(
    matrix.rows.map(row => [row.item.id, row.cells, row.total, row.alert]),
    [
      ['are', [null, { balance: 2, status: 'ok' }], 2, false],
      [
        'cim',
        [
          { balance: 10, status: 'ok' },
          { balance: 5, status: 'low' },
        ],
        15,
        true,
      ],
      ['lux', [{ balance: -3, status: 'negative' }, null], 0, true],
    ],
  );
  assert.deepEqual(
    matrix.works.map(work => [work.code, work.summary.registered, work.summary.totalValue, work.summary.negative, work.summary.todayIn]),
    [
      ['ATM', 2, 300, 1, 1],
      ['BLT', 2, 160, 0, 0],
    ],
  );
});

// ─── Posição lida do Sienge (correção de rumo de 30/11/2026) ────────────────────

/** Um movimento como o adaptador do Sienge entrega: com o valor de lá, o tipo de movimento e sem autor. */
const siengeMove = (
  itemId: string,
  kind: 'in' | 'out',
  quantity: number,
  day: string,
  value: number | null,
  typeLabel = '',
): StockMovement =>
  move(itemId, kind, quantity, day, value !== null && quantity ? value / quantity : null, {
    source: 'sienge',
    value,
    typeLabel,
    createdBy: '',
  });
const balance = (itemId: string, quantity: number, averagePrice: number | null): StockSiengeBalance => ({ itemId, quantity, averagePrice });
const siengeData = (
  items: StockItem[],
  balances: StockSiengeBalance[],
  movements: StockMovement[] = [],
  minimums: StockMinimum[] = [],
): StockData => ({ items, codes: [], minimums, movements, balances, movementsSince: '2026-09-02' });

test('razão do Sienge: saldo e custo médio vêm prontos, nada é somado; o valor do movimento é o que o Sienge informa', () => {
  // As movimentações somariam 10 − 4 = 6 a R$ 30; o Sienge diz 250,5 a R$ 0,44. Vale o Sienge.
  const moves = [siengeMove('cim', 'in', 10, '2026-11-02', 300, 'COMPRA'), siengeMove('cim', 'out', 4, '2026-11-20', 123.456, 'CONSUMO')];
  const ledger = siengeStockLedger([balance('cim', 250.5, 0.44)], moves);
  const state = ledger.byItem.get('cim')!;
  assert.deepEqual([state.balance, state.averagePrice], [250.5, 0.44]);
  assert.deepEqual([state.firstInAt, state.lastOutAt, state.lastMovement?.id], [at('2026-11-02'), at('2026-11-20'), moves[1].id]);
  assert.deepEqual([ledger.valueOf.get(moves[0].id), ledger.valueOf.get(moves[1].id)], [300, 123.46]);
  // Movimento sem valor no Sienge fica sem valor: não é calculado pelo custo médio.
  const noValue = siengeMove('cim', 'out', 2, '2026-11-21', null);
  assert.equal(siengeStockLedger([balance('cim', 1, 9)], [noValue]).valueOf.get(noValue.id), null);
  // Insumo que só tem movimento na janela (zerou no Sienge, que não o devolve mais): saldo zero.
  const gone = siengeStockLedger([], [siengeMove('are', 'out', 3, '2026-11-10', 30)]).byItem.get('are')!;
  assert.deepEqual([gone.balance, gone.averagePrice, gone.lastOutAt], [0, null, at('2026-11-10')]);
});

test('ponto único: com saldos do Sienge a razão é a do Sienge; sem eles, a própria', () => {
  const moves = [move('cim', 'in', 10, '2026-11-02', 30)];
  assert.equal(stockLedgerOf({ movements: moves }).byItem.get('cim')!.balance, 10, 'sem `balances`: soma das movimentações');
  assert.equal(stockLedgerOf({ movements: moves, balances: [balance('cim', 77, 2)] }).byItem.get('cim')!.balance, 77);
  // Lista vazia é uma leitura do Sienge sem estoque, não "sem leitura": nada é somado.
  assert.equal(stockLedgerOf({ movements: moves, balances: [] }).byItem.get('cim')!.balance, 0);
});

test('posição do Sienge: o valor é exatamente saldo × custo médio de lá; o mínimo é o do Obra 360', () => {
  const cim = item('cim', 'Cimento CP II', { unit: 'kg' });
  const are = item('are', 'Areia média', { unit: 'm3' });
  const luv = item('luv', 'Luva de vaqueta', { unit: 'par' });
  const tub = item('tub', 'Tubo PVC 100', { unit: 'barra' });
  const stock = siengeData(
    [cim, are, luv, tub],
    [balance('cim', 3000.2348, 0.44), balance('are', 12, null), balance('luv', 4, 15)],
    // As movimentações não mexem no saldo: aqui dariam 500 de cimento.
    [siengeMove('cim', 'in', 500, '2026-11-28', 220, 'COMPRA')],
    [minimum('luv', 10), minimum('tub', 5)],
  );
  const rows = stockPosition(stock);
  assert.deepEqual(
    rows.map(row => [row.item.id, row.balance, row.averagePrice, row.value, row.status]),
    [
      ['are', 12, null, null, 'ok'],
      ['cim', 3000.2348, 0.44, 1320.1, 'ok'],
      ['luv', 4, 15, 60, 'low'],
      // Com mínimo e sem linha no Sienge (que não devolve insumo zerado): aparece zerado.
      ['tub', 0, null, null, 'zero'],
    ],
  );
  const summary = stockSummary(rows, stock.movements, TODAY);
  assert.deepEqual(
    [summary.registered, summary.withBalance, summary.low, summary.zero, summary.totalValue, summary.unpriced],
    [4, 3, 1, 1, 1380.1, 1],
  );
});

test('análise com o Sienge: valor dos movimentos de lá, saídas por tipo de movimento e parado além da janela lida', () => {
  const cim = item('cim', 'Cimento CP II');
  const are = item('are', 'Areia média');
  const pre = item('pre', 'Prego 18x27');
  const stock = siengeData(
    [cim, are, pre],
    [balance('cim', 100, 30), balance('are', 8, 90), balance('pre', 50, 2)],
    [
      siengeMove('cim', 'in', 40, '2026-11-10', 1200, 'COMPRA'),
      siengeMove('cim', 'out', 30, '2026-11-12', 900, 'CONSUMO'),
      siengeMove('cim', 'out', 5, '2026-11-20', 150, 'TRANSFERÊNCIA'),
      siengeMove('pre', 'out', 10, '2026-11-25', 20, 'CONSUMO'),
    ],
  );
  const analysis = stockAnalysis(stock, { from: '2026-11-01', to: TODAY }, TODAY);
  assert.deepEqual([analysis.inValue, analysis.outValue, analysis.summary.totalValue], [1200, 1070, 3820]);
  assert.equal(analysis.takersByType, true);
  assert.deepEqual(analysis.takers, [
    { contractor: 'CONSUMO', value: 920, movements: 2 },
    { contractor: 'TRANSFERÊNCIA', value: 150, movements: 1 },
  ]);
  // Cobertura pelo saldo do Sienge: 100 ÷ (35 ÷ 30 dias).
  assert.deepEqual(
    analysis.coverage.map(c => [c.item.id, c.balance, c.days]),
    [
      ['cim', 100, 85],
      ['pre', 50, 150],
    ],
  );
  // A areia tem saldo e nenhum movimento desde 02/09 (início da janela): parada há mais de 89 dias.
  assert.deepEqual(analysis.flags, [{ item: are, kind: 'idle', days: 89, value: 720, atLeast: true }]);
  assert.deepEqual([analysis.idleCount, analysis.idleValue], [1, 720]);
  // Razão própria (sem `balances`): agrupa por empreiteiro, como antes.
  assert.equal(
    stockAnalysis(data([cim], [move('cim', 'in', 1, '2026-11-02', 1)]), { from: '2026-11-01', to: TODAY }, TODAY).takersByType,
    false,
  );
});

test('ligação com o Sienge: cada situação fora do ok tem a sua frase', () => {
  assert.equal(stockSiengeMessage({ status: 'ok', costCenterId: 32, readAt: at(TODAY), nextReadAt: at(TODAY), movementsReadAt: null }), '');
  assert.equal(stockSiengeMessage({ status: 'denied' }), STOCK_SIENGE_MESSAGES.denied);
  assert.match(
    STOCK_SIENGE_MESSAGES.denied,
    /^O Sienge recusou a leitura do estoque: falta liberar os recursos de estoque para o usuário de API/,
  );
  assert.match(stockSiengeMessage({ status: 'unlinked' }), /Configurações da obra/);
  assert.match(stockSiengeMessage({ status: 'unconfigured' }), /variáveis/);
  assert.equal(stockSiengeMessage({ status: 'error', message: 'Limite de consultas atingido.' }), 'Limite de consultas atingido.');
});

test('matriz do Dashboard geral: a obra sem leitura do Sienge aparece com o motivo e não entra em total nem em alerta', () => {
  const cim = item('cim', 'Cimento CP II');
  const ok = { status: 'ok' as const, costCenterId: 32, readAt: at(TODAY), nextReadAt: at(TODAY), movementsReadAt: null };
  const matrix = stockMatrix(
    [
      { workId: 'w1', code: 'ATM', name: 'Atmos', data: siengeData([cim], [balance('cim', 10, 30)]), sienge: ok },
      // Só o cadastro e o mínimo vieram: sem leitura, o mínimo não pode virar "zerado".
      { workId: 'w2', code: 'BLT', name: 'Blentt', data: data([cim], [], [minimum('cim', 8)]), sienge: { status: 'denied' } },
      { workId: 'w3', code: 'TAU', name: 'Tauá', data: data([], []), sienge: { status: 'unlinked' } },
    ],
    TODAY,
  );
  assert.deepEqual(
    matrix.works.map(work => [work.code, work.failure, work.summary.registered, work.summary.zero, work.summary.totalValue]),
    [
      ['ATM', null, 1, 0, 300],
      ['BLT', STOCK_SIENGE_MESSAGES.denied, 0, 0, 0],
      ['TAU', STOCK_SIENGE_MESSAGES.unlinked, 0, 0, 0],
    ],
  );
  assert.deepEqual(
    matrix.rows.map(row => [row.item.id, row.cells, row.total, row.alert]),
    [['cim', [{ balance: 10, status: 'ok' }, null, null], 10, false]],
  );
});
