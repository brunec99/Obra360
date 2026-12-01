import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StockItem, StockRead } from '../src/domain/stock';
import {
  agentWeek,
  belowMinimumOf,
  diaryWeeks,
  MissingRelationError,
  readAccessUsage,
  readDiaryRows,
  readPages,
  readStockBelowMinimum,
  readStockRows,
  reportWeeks,
  stockWeeks,
  usageByWork,
  weekRange,
  weekSelection,
  withTimeout,
  type AccessUsageRow,
  type DiaryRow,
  type StockExitRow,
} from '../src/infrastructure/email/weekly-report-sources';

// Semana do relatório: segunda 23/11/2026 a sábado 28/11 (sem feriado). Anterior: 16/11 a 21/11 (20/11 é feriado
// nacional, Consciência Negra). O relatório sai no sábado 28/11.
const WEEK = '2026-11-23';
const PREVIOUS = '2026-11-16';
const TODAY = '2026-11-28';
const range = weekRange(WEEK, TODAY);
const previousRange = weekRange(PREVIOUS, TODAY);

// ─── Semanas ─────────────────────────────────────────────────────────────────────────────────────────

test('semanas: qualquer dia vira a segunda; a anterior é 7 dias antes; seleção semanal e intervalo até sábado', () => {
  assert.deepEqual(reportWeeks('2026-11-25'), { current: WEEK, previous: PREVIOUS });
  assert.deepEqual(reportWeeks(WEEK), { current: WEEK, previous: PREVIOUS });
  assert.deepEqual(reportWeeks('2026-11-29'), { current: WEEK, previous: PREVIOUS }); // domingo é da semana que acabou
  assert.deepEqual(reportWeeks('2026-12-01'), { current: '2026-11-30', previous: WEEK });
  assert.deepEqual(weekSelection(WEEK), { scale: 'semana', key: WEEK });
  assert.deepEqual(weekSelection('2026-11-27'), { scale: 'semana', key: WEEK });
  assert.deepEqual(range, { start: WEEK, end: '2026-11-28', today: TODAY });
  assert.deepEqual(previousRange, { start: PREVIOUS, end: '2026-11-21', today: TODAY });
});

// ─── Diário de Obra ──────────────────────────────────────────────────────────────────────────────────

const diary = (work_id: string, report_date: string, status: 'sent' | 'draft' = 'sent'): DiaryRow => ({ work_id, report_date, status });

test('diário: obra sem nenhum diário sai "absent"; quem teve antes (usedBefore) sai pronta, mesmo sem envio na semana', () => {
  const result = diaryWeeks(['A', 'B'], [], new Set(['B']), range);
  assert.deepEqual(result.A, { kind: 'absent' });
  assert.deepEqual(result.B, {
    kind: 'ready',
    coverage: { expected: 5, launched: 0, missing: [WEEK, '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'], missingCount: 5 },
  });
});

test('diário: conta só os dias enviados dentro da semana; rascunho e outras semanas não contam', () => {
  const rows = [
    diary('A', '2026-11-23'),
    diary('A', '2026-11-24'),
    diary('A', '2026-11-25', 'draft'), // rascunho: usa o diário, mas não enviou
    diary('A', '2026-11-26'),
    diary('A', '2026-11-28'), // sábado: enviado, mas não é dia útil esperado
    diary('A', '2026-11-19'), // semana anterior
    diary('A', '2026-11-26'), // repetido não soma duas vezes
  ];
  const result = diaryWeeks(['A'], rows, new Set(), range);
  assert.equal(result.A.kind, 'ready');
  if (result.A.kind !== 'ready') return;
  assert.deepEqual(result.A.coverage, { expected: 5, launched: 3, missing: ['2026-11-25', '2026-11-27'], missingCount: 2 });
});

test('diário: na semana anterior, a obra que só começou depois sai "absent"; o feriado não é esperado', () => {
  const rows = [diary('A', '2026-11-24'), diary('B', '2026-11-17'), diary('B', '2026-11-18'), diary('B', '2026-11-24')];
  const previous = diaryWeeks(['A', 'B'], rows, new Set(), previousRange);
  assert.deepEqual(previous.A, { kind: 'absent' });
  assert.equal(previous.B.kind, 'ready');
  if (previous.B.kind !== 'ready') return;
  // 16 a 20/11 sem o feriado de 20/11: 4 dias esperados.
  assert.deepEqual(previous.B.coverage, { expected: 4, launched: 2, missing: ['2026-11-16', '2026-11-19'], missingCount: 2 });
  const current = diaryWeeks(['A', 'B'], rows, new Set(), range);
  assert.equal(current.A.kind, 'ready');
  assert.equal(current.B.kind, 'ready');
});

test('diário: no meio da semana, hoje e os dias seguintes não são cobrados', () => {
  const result = diaryWeeks(['A'], [diary('A', '2026-11-23')], new Set(), weekRange(WEEK, '2026-11-25'));
  assert.equal(result.A.kind, 'ready');
  if (result.A.kind !== 'ready') return;
  assert.deepEqual(result.A.coverage, { expected: 2, launched: 1, missing: ['2026-11-24'], missingCount: 1 });
});

// ─── Estoque ─────────────────────────────────────────────────────────────────────────────────────────

const exit = (work_id: string, movement_date: string, status = 'sent'): StockExitRow => ({ work_id, movement_date, status });

test('estoque: sem mínimo nem saída sai "absent"; saídas contam só as aceitas pelo Sienge dentro da semana', () => {
  const exits = [
    exit('A', '2026-11-23'),
    exit('A', '2026-11-28'), // sábado conta
    exit('A', '2026-11-24', 'refused'),
    exit('A', '2026-11-25', 'uncertain'),
    exit('A', '2026-11-25', 'sending'),
    exit('A', '2026-11-20'), // semana anterior
    exit('A', '2026-11-30'), // depois da semana
  ];
  const result = stockWeeks(['A', 'B', 'C'], { exits, minimums: [{ work_id: 'B' }] }, range);
  assert.deepEqual(result.A, { kind: 'ready', exits: 2 });
  assert.deepEqual(result.B, { kind: 'ready', exits: 0 });
  assert.deepEqual(result.C, { kind: 'absent' });
});

test('estoque: lote recusado também é uso; obra que só começou depois da semana sai "absent" nela', () => {
  const exits = [exit('A', '2026-11-18', 'refused'), exit('B', '2026-11-24')];
  const previous = stockWeeks(['A', 'B'], { exits, minimums: [] }, previousRange);
  assert.deepEqual(previous.A, { kind: 'ready', exits: 0 });
  assert.deepEqual(previous.B, { kind: 'absent' });
});

test('estoque: a posição lida entra como abaixo do mínimo, com até 3 nomes; sem posição, o campo não vem', () => {
  const positions = new Map([
    ['A', { count: 4, items: ['Areia', 'Cimento', 'Prego'] }],
    ['B', { count: 0, items: [] }],
  ]);
  const result = stockWeeks(
    ['A', 'B', 'C'],
    { exits: [], minimums: [{ work_id: 'A' }, { work_id: 'B' }, { work_id: 'C' }], positions },
    range,
  );
  assert.deepEqual(result.A, { kind: 'ready', exits: 0, belowMinimum: 4, belowMinimumItems: ['Areia', 'Cimento', 'Prego'] });
  assert.deepEqual(result.B, { kind: 'ready', exits: 0, belowMinimum: 0 });
  assert.deepEqual(result.C, { kind: 'ready', exits: 0 });
});

const item = (id: string, name: string): StockItem => ({
  id,
  name,
  unit: 'un',
  category: 'Geral',
  siengeCode: null,
  siengeResourceId: null,
  active: true,
  createdBy: 'x',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
});
const minimum = (itemId: string, minQuantity: number) => ({
  workId: 'A',
  itemId,
  minQuantity,
  updatedBy: 'x',
  updatedAt: '2026-11-01T00:00:00.000Z',
});
const okSienge = {
  status: 'ok' as const,
  costCenterId: 32,
  readAt: '2026-11-28T11:00:00Z',
  nextReadAt: '2026-11-28T11:15:00Z',
  movementsReadAt: null,
};

function stockRead(overrides: Partial<StockRead> = {}): StockRead {
  return {
    items: [item('i1', 'Cimento'), item('i2', 'Areia'), item('i3', 'Prego'), item('i4', 'Brita'), item('i5', 'Tijolo'), item('i6', 'Cal')],
    codes: [],
    minimums: [minimum('i1', 10), minimum('i2', 5), minimum('i3', 100), minimum('i4', 2), minimum('i5', 50)],
    movements: [],
    balances: [
      { itemId: 'i1', quantity: 3, averagePrice: 30 }, // abaixo
      { itemId: 'i3', quantity: -1, averagePrice: null }, // negativo, abaixo
      { itemId: 'i4', quantity: 2, averagePrice: 80 }, // igual ao mínimo: em dia
      { itemId: 'i5', quantity: 10, averagePrice: 1 }, // abaixo
      { itemId: 'i6', quantity: 0, averagePrice: null }, // zerado sem mínimo: não conta
    ],
    sienge: okSienge,
    ...overrides,
  };
}

test('estoque: abaixo do mínimo pela posição do Sienge inclui zerado e negativo, em ordem alfabética; sem leitura, undefined', () => {
  // Areia (sem linha de saldo = zerado, mínimo 5), Cimento, Prego, Tijolo.
  assert.deepEqual(belowMinimumOf(stockRead()), { count: 4, items: ['Areia', 'Cimento', 'Prego'] });
  assert.equal(belowMinimumOf(stockRead({ sienge: { status: 'denied' }, balances: undefined })), undefined);
  assert.equal(belowMinimumOf(stockRead({ sienge: { status: 'unlinked' } })), undefined);
  assert.equal(belowMinimumOf(stockRead({ balances: undefined })), undefined);
  assert.deepEqual(belowMinimumOf(stockRead({ minimums: [] })), { count: 0, items: [] });
});

test('estoque: a posição lê no máximo 2 obras ao mesmo tempo; falha e tempo esgotado ficam fora do mapa', async () => {
  let running = 0;
  let peak = 0;
  const read = async (workId: string): Promise<StockRead> => {
    running++;
    peak = Math.max(peak, running);
    try {
      await new Promise(resolve => setTimeout(resolve, workId === 'lenta' ? 200 : 5));
      if (workId === 'falha') throw new Error('Sienge fora do ar');
      if (workId === 'negado') return stockRead({ sienge: { status: 'denied' }, balances: undefined });
      return stockRead();
    } finally {
      running--;
    }
  };
  const original = console.error;
  const logged: string[] = [];
  console.error = (line: string) => logged.push(line);
  try {
    // A lenta por último: a leitura abandonada pelo tempo esgotado segue até o fim (não há como cancelar).
    const result = await readStockBelowMinimum(['A', 'falha', 'negado', 'B', 'lenta'], { actorId: 'agendador', read, timeoutMs: 50 });
    assert.deepEqual([...result.keys()].sort(), ['A', 'B']);
    assert.equal(result.get('A')?.count, 4);
    assert.equal(peak, 2);
  } finally {
    console.error = original;
  }
  // Falha e tempo esgotado vão para o log com o rótulo do resumo; "negado" é situação esperada, sem log.
  assert.equal(logged.length, 2);
  for (const line of logged) assert.equal(JSON.parse(line).route, 'resumo-semanal');
});

test('withTimeout: devolve o resultado a tempo e recusa depois do prazo', async () => {
  assert.equal(await withTimeout(Promise.resolve(7), 50, 'teste'), 7);
  await assert.rejects(withTimeout(new Promise(resolve => setTimeout(resolve, 100)), 10, 'teste'), /tempo esgotado/);
});

// ─── Uso do sistema e Claudia ────────────────────────────────────────────────────────────────────────

const access = (profile_id: string, work_id: string | null, screen: string, seconds: number | string): AccessUsageRow => ({
  profile_id,
  work_id,
  screen,
  seconds,
});

test('uso: pessoas distintas, segundos somados e as 2 telas com mais tempo, com o nome da aba Acessos', () => {
  const rows = [
    access('p1', 'A', 'curto-prazo', 600),
    access('p1', 'A', 'curto-prazo', 300),
    access('p2', 'A', 'longo-prazo', 800),
    access('p2', 'A', 'diario', '120'), // numeric do Postgres chega como texto
    access('p3', 'A', 'estoque', 0), // tempo zero não conta (nem a pessoa)
    access('p1', 'B', 'histograma', 50),
    access('p1', null, 'dashboard-geral', 900), // fora das obras
    access('p4', 'Z', 'curto-prazo', 5000), // obra fora das ativas
  ];
  assert.deepEqual(usageByWork(rows, new Set(['A', 'B'])), [
    { workId: 'A', people: 2, seconds: 1820, topScreens: ['Curto prazo', 'Longo prazo'] },
    { workId: 'B', people: 1, seconds: 50, topScreens: ['Histograma'] },
  ]);
});

test('uso: empate de tempo segue a ordem do menu; tela desconhecida aparece pelo nome cru', () => {
  const rows = [access('p1', 'A', 'estoque', 100), access('p1', 'A', 'curto-prazo', 100), access('p1', 'A', 'tela-antiga', 300)];
  assert.deepEqual(usageByWork(rows)[0].topScreens, ['tela-antiga', 'Curto prazo']);
  assert.deepEqual(usageByWork([access('p1', 'A', 'seguranca', 10)])[0].topScreens, ['Vistoria de segurança']);
});

test('Claudia: perguntas e custo de segunda a sábado de Brasília, com o teto do mês', () => {
  const rows = [
    { kind: 'pergunta', cost_usd: '0.081234', created_at: '2026-11-23T03:00:00+00:00' }, // segunda 00:00 em Brasília
    { kind: 'leitura', cost_usd: 0.05, created_at: '2026-11-25T15:00:00Z' },
    { kind: 'pergunta', cost_usd: 0.1, created_at: '2026-11-29T02:59:59Z' }, // sábado 23:59:59 em Brasília
    { kind: 'pergunta', cost_usd: 9, created_at: '2026-11-23T02:59:59Z' }, // domingo 22/11 em Brasília: fora
    { kind: 'pergunta', cost_usd: 9, created_at: '2026-11-29T03:00:00Z' }, // domingo 29/11: fora
  ];
  // A leitura entra no custo, mas não conta como pergunta.
  assert.deepEqual(agentWeek(rows, range, 20), { conversations: 2, costUsd: 0.231234, monthlyBudgetUsd: 20 });
  assert.deepEqual(agentWeek([], range, 35), { conversations: 0, costUsd: 0, monthlyBudgetUsd: 35 });
});

// ─── Leitores com um cliente falso ───────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;
/** Um cliente do Supabase de mentira: filtra as linhas da tabela como o PostgREST e corta em páginas. `errors`
 * faz a tabela responder com o código de erro. */
function fakeClient(tables: Record<string, Row[]>, errors: Record<string, string> = {}, log: string[] = []): SupabaseClient {
  return {
    from(table: string) {
      const filters: ((row: Row) => boolean)[] = [];
      let window: [number, number] | undefined;
      let limit: number | undefined;
      const cmp = (column: string, test: (a: string, b: string) => boolean, value: unknown) =>
        filters.push(row => row[column] !== null && row[column] !== undefined && test(String(row[column]), String(value)));
      const builder = {
        select: () => builder,
        order: () => builder,
        in: (column: string, values: unknown[]) => (filters.push(row => values.includes(row[column])), builder),
        eq: (column: string, value: unknown) => (filters.push(row => row[column] === value), builder),
        gte: (column: string, value: unknown) => (cmp(column, (a, b) => a >= b, value), builder),
        lte: (column: string, value: unknown) => (cmp(column, (a, b) => a <= b, value), builder),
        lt: (column: string, value: unknown) => (cmp(column, (a, b) => a < b, value), builder),
        gt: (column: string, value: number) => (filters.push(row => Number(row[column]) > value), builder),
        not: (column: string, op: string, value: unknown) => {
          if (op === 'is' && value === null) filters.push(row => row[column] !== null);
          return builder;
        },
        range: (from: number, to: number) => ((window = [from, to]), builder),
        limit: (n: number) => ((limit = n), builder),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
          log.push(table);
          if (errors[table]) return Promise.resolve({ data: null, error: { code: errors[table], message: 'erro' } }).then(resolve, reject);
          let rows = (tables[table] ?? []).filter(row => filters.every(filter => filter(row)));
          if (window) rows = rows.slice(window[0], window[1] + 1);
          if (limit !== undefined) rows = rows.slice(0, limit);
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;
}

test('readPages: lê todas as páginas de 1000 e para na incompleta; tabela ausente vira MissingRelationError', async () => {
  const rows = Array.from({ length: 2003 }, (_, i) => ({ id: i }));
  const log: string[] = [];
  const client = fakeClient({ t: rows }, {}, log);
  const read = await readPages<{ id: number }>('t', (from, to) => client.from('t').select('id').range(from, to));
  assert.equal(read.length, 2003);
  assert.equal(log.length, 3);
  const missing = fakeClient({}, { t: '42P01' });
  await assert.rejects(
    readPages('t', (from, to) => missing.from('t').select('id').range(from, to)),
    (error: unknown) => error instanceof MissingRelationError,
  );
  const broken = fakeClient({}, { t: '57014' });
  await assert.rejects(
    readPages('t', (from, to) => broken.from('t').select('id').range(from, to)),
    /Falha ao ler t \(57014\)/,
  );
});

test('readDiaryRows: traz as linhas do intervalo e quem já tinha diário antes dele', async () => {
  const client = fakeClient({
    daily_reports: [
      { id: '1', work_id: 'A', report_date: '2026-11-24', status: 'sent' },
      { id: '2', work_id: 'B', report_date: '2026-10-01', status: 'sent' },
      { id: '3', work_id: 'C', report_date: '2026-12-02', status: 'draft' },
      { id: '4', work_id: 'Z', report_date: '2026-11-24', status: 'sent' },
    ],
  });
  const { rows, usedBefore } = await readDiaryRows(client, ['A', 'B', 'C'], PREVIOUS, '2026-11-28');
  assert.deepEqual(
    rows.map(row => row.work_id),
    ['A'],
  );
  assert.deepEqual([...usedBefore], ['B']);
  const weeks = diaryWeeks(['A', 'B', 'C'], rows, usedBefore, range);
  assert.equal(weeks.A.kind, 'ready');
  assert.equal(weeks.B.kind, 'ready');
  assert.deepEqual(weeks.C, { kind: 'absent' });
  await assert.rejects(readDiaryRows(fakeClient({}, { daily_reports: 'PGRST205' }), ['A'], PREVIOUS, '2026-11-28'), MissingRelationError);
});

test('readStockRows: saídas até o sábado e mínimos das obras; tabela ausente conta como vazia', async () => {
  const client = fakeClient({
    stock_exits: [
      { batch_id: 'b1', work_id: 'A', movement_date: '2026-11-24', status: 'sent' },
      { batch_id: 'b2', work_id: 'A', movement_date: '2026-11-30', status: 'sent' },
      { batch_id: 'b3', work_id: 'Z', movement_date: '2026-11-24', status: 'sent' },
    ],
    stock_minimums: [
      { work_id: 'B', item_id: 'i1' },
      { work_id: 'Z', item_id: 'i1' },
    ],
  });
  const read = await readStockRows(client, ['A', 'B'], '2026-11-28');
  assert.deepEqual(
    read.exits.map(row => `${row.work_id} ${row.movement_date}`),
    ['A 2026-11-24'],
  );
  assert.deepEqual(read.minimums, [{ work_id: 'B', item_id: 'i1' }]);
  const without = await readStockRows(
    fakeClient({ stock_minimums: [{ work_id: 'B', item_id: 'i1' }] }, { stock_exits: '42P01' }),
    ['B'],
    '2026-11-28',
  );
  assert.deepEqual(without.exits, []);
  assert.equal(without.minimums.length, 1);
  await assert.rejects(readStockRows(fakeClient({}, { stock_exits: '57014' }), ['B'], '2026-11-28'), /Falha ao ler stock_exits/);
});

test('readAccessUsage: só os dias da semana, tempo positivo e telas de obra', async () => {
  const client = fakeClient({
    access_usage: [
      { id: '1', profile_id: 'p1', work_id: 'A', screen: 'curto-prazo', seconds: 60, day: '2026-11-23' },
      { id: '2', profile_id: 'p1', work_id: 'A', screen: 'curto-prazo', seconds: 0, day: '2026-11-23' },
      { id: '3', profile_id: 'p1', work_id: null, screen: 'obras', seconds: 60, day: '2026-11-24' },
      { id: '4', profile_id: 'p2', work_id: 'A', screen: 'diario', seconds: 30, day: '2026-11-29' },
      { id: '5', profile_id: 'p2', work_id: 'B', screen: 'diario', seconds: 30, day: '2026-11-28' },
    ],
  });
  const rows = await readAccessUsage(client, range);
  assert.deepEqual(
    rows.map(row => row.screen + ':' + row.work_id),
    ['curto-prazo:A', 'diario:B'],
  );
});
