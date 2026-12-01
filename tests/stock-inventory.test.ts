import test from 'node:test';
import assert from 'node:assert/strict';
import { composeSiengeStock, planSiengeStockSync, siengeStockNames } from '../src/application/use-cases/stock-sienge';
import { STOCK_LIMITS, stockLedgerOf, stockPosition, stockSummary, type StockItem } from '../src/domain/stock';
import { SiengeError } from '../src/infrastructure/integrations/sienge/client';
import {
  normalizeInventoryItems,
  normalizeInventoryMovements,
  STOCK_DENIED_MEMO_MS,
  STOCK_MOVEMENTS_MIN_INTERVAL_MS,
  STOCK_POSITION_MIN_INTERVAL_MS,
  StockInventoryReader,
  type SiengeInventoryMovement,
  type SiengeInventoryResource,
} from '../src/infrastructure/integrations/sienge/stock-inventory';
import { stockSiengeFailure } from '../src/infrastructure/integrations/sienge/stock-read';

/** Aba 2.5, Estoque (30/11/2026, correção de rumo): a posição vem sempre do Sienge. Aqui, a leitura do
 * estoque do Sienge (`stock-inventories` e `inventory-movements`) e o adaptador que a põe no formato da
 * tela. As amostras foram montadas pelos campos da especificação `stock-inventories-v1`: em 30/11/2026 o
 * Sienge responde 403 nesses recursos para o usuário de API, então nenhuma resposta real foi vista. */

const NOW = '2026-11-30T15:00:00.000Z';
const EARLIER = '2026-11-02T15:00:00.000Z';
const context = () => {
  let seq = 0;
  return { actorId: 'u-leitor', now: NOW, newId: () => `novo-${++seq}` };
};
const item = (id: string, name: string, over: Partial<StockItem> = {}): StockItem => ({
  id,
  name,
  unit: 'un',
  category: '',
  siengeCode: null,
  siengeResourceId: null,
  active: true,
  createdBy: 'u-0',
  createdAt: EARLIER,
  updatedAt: EARLIER,
  ...over,
});

// ─── Resposta do Sienge ─────────────────────────────────────────────────────────

/** Linhas de `GET /stock-inventories/{costCenterId}/items` (StockInventoryItemDto). */
const INVENTORY = [
  {
    itemId: 1,
    resourceId: 1001,
    resourceDescription: '  Cimento   Portland ',
    detailId: 3,
    detailDescription: 'CP II-E-32',
    trademarkId: 42,
    trademarkDescription: 'ACME SA',
    quantity: 3000.2348,
    unitOfMeasure: 'kg',
    averagePrice: 0.44,
  },
  // O mesmo insumo com outro detalhe e outra marca: soma no insumo.
  {
    itemId: 2,
    resourceId: 1001,
    resourceDescription: 'Cimento Portland',
    detailId: 4,
    detailDescription: 'CP V',
    trademarkId: null,
    trademarkDescription: null,
    quantity: 1000,
    unitOfMeasure: 'kg',
    averagePrice: 0.6,
  },
  { itemId: 3, resourceId: 1002, resourceDescription: 'Areia média', quantity: 12, unitOfMeasure: 'm3', averagePrice: 0 },
  // Na resposta real o nome vem em `resourceName`.
  { itemId: 4, resourceId: 1003, resourceName: 'Prego 18x27', quantity: '7.5', averagePrice: '12.4' },
  { itemId: 5, resourceDescription: 'Sem código de insumo', quantity: 1, unitOfMeasure: 'un', averagePrice: 1 },
  { itemId: 6, resourceId: 1004, resourceDescription: 'Sem quantidade', unitOfMeasure: 'un', averagePrice: 1 },
  null,
  'texto solto',
];

test('posição do Sienge: detalhe e marca somam no insumo, com o custo médio ponderado pela quantidade', () => {
  const resources = normalizeInventoryItems(INVENTORY);
  assert.deepEqual(
    resources.map(r => [r.resourceId, r.name, r.unit, r.quantity]),
    [
      [1001, 'Cimento Portland', 'kg', 4000.2348],
      [1002, 'Areia média', 'm3', 12],
      [1003, 'Prego 18x27', 'un', 7.5],
    ],
  );
  // (3000,2348 × 0,44 + 1000 × 0,60) ÷ 4000,2348: saldo × custo médio devolve a soma do valor das linhas.
  const cimento = resources[0];
  assert.ok(Math.abs(cimento.quantity * cimento.averagePrice! - (3000.2348 * 0.44 + 1000 * 0.6)) < 1e-6);
  assert.equal(resources[1].averagePrice, null, 'custo médio zero no Sienge é "sem preço"');
  assert.equal(resources[2].averagePrice, 12.4);
  assert.deepEqual(normalizeInventoryItems([]), []);
});

/** Linhas de `GET /inventory-movements` (GetStockMovementDTO). */
const MOVEMENTS = [
  {
    id: 502,
    documentId: 'REQ',
    movementNumber: '88',
    movementTypeId: 7,
    movementTypeDescription: 'CONSUMO',
    inputOutput: 'OUTPUT',
    movementDate: '2026-11-28',
    costCenterId: 32,
    resourceId: 1001,
    resourceDescription: 'Cimento Portland',
    detailId: 3,
    detailDescription: 'CP II-E-32',
    trademarkDescription: 'ACME SA',
    movementQuantity: 100,
    originalQuantity: 2,
    movementValue: 0.44,
    unitOfMeasureSymbol: 'sc',
    baseUnitOfMeasureSymbol: 'kg',
  },
  {
    id: 501,
    documentId: 'NF',
    movementNumber: '1234',
    series: '1',
    movementTypeDescription: 'COMPRA',
    inputOutput: 'INPUT',
    movementDate: '2026-11-27',
    resourceId: 1001,
    resourceDescription: 'Cimento Portland',
    movementQuantity: 500,
    movementValue: 0.44,
    baseUnitOfMeasureSymbol: 'kg',
    supplierId: 5,
    supplierName: ' Cimentos  do Vale ',
  },
  // Mesmo id repetido (página lida duas vezes): entra uma vez só.
  { id: 501, inputOutput: 'INPUT', movementDate: '2026-11-27', resourceId: 1001, movementQuantity: 500 },
  // Saída que o Sienge mandasse com sinal: a quantidade e o valor ficam positivos.
  { id: 503, inputOutput: 'OUTPUT', movementDate: '2026-11-28T00:00:00', resourceId: 1002, movementQuantity: -3, movementValue: -90 },
  { id: 504, inputOutput: 'INPUT', movementDate: '2026-11-29', resourceId: 1003, movementQuantity: 10 },
  { id: 505, inputOutput: 'TRANSFERENCIA', movementDate: '2026-11-29', resourceId: 1003, movementQuantity: 1 },
  { id: 506, inputOutput: 'INPUT', movementDate: '29/11/2026', resourceId: 1003, movementQuantity: 1 },
  { id: 507, inputOutput: 'INPUT', movementDate: '2026-11-29', movementQuantity: 1 },
  { id: 508, inputOutput: 'INPUT', movementDate: '2026-11-29', resourceId: 1003, movementQuantity: 0 },
  null,
];

test('movimentos do Sienge: entrada e saída, valor = quantidade × preço unitário (movementValue), documento e fornecedor; fora o que não dá para ler', () => {
  const moves = normalizeInventoryMovements(MOVEMENTS);
  assert.deepEqual(
    moves.map(m => [m.id, m.kind, m.date, m.resourceId, m.quantity, m.value]),
    [
      [501, 'in', '2026-11-27', 1001, 500, 220],
      [502, 'out', '2026-11-28', 1001, 100, 44],
      [503, 'out', '2026-11-28', 1002, 3, 270],
      [504, 'in', '2026-11-29', 1003, 10, null],
    ],
    'em ordem de data e de id',
  );
  assert.deepEqual(
    [moves[0].typeLabel, moves[0].document, moves[0].supplier, moves[0].unit, moves[0].detail],
    ['COMPRA', 'NF 1234 série 1', 'Cimentos do Vale', 'kg', ''],
  );
  assert.deepEqual(
    [moves[1].typeLabel, moves[1].document, moves[1].unit, moves[1].detail],
    ['CONSUMO', 'REQ 88', 'kg', 'CP II-E-32 · ACME SA'],
  );
});

// ─── Leitura com memória ────────────────────────────────────────────────────────

const resources = (quantity: number): SiengeInventoryResource[] => [
  {
    resourceId: 1001,
    name: 'Cimento Portland',
    unit: 'kg',
    quantity,
    averagePrice: 0.44,
    lines: [{ detailId: null, trademarkId: null, label: '', quantity }],
  },
];
const movement = (id: number): SiengeInventoryMovement => ({
  id,
  resourceId: 1001,
  name: 'Cimento Portland',
  unit: 'kg',
  kind: 'out',
  date: '2026-11-28',
  quantity: 1,
  value: 0.44,
  typeLabel: 'CONSUMO',
  typeId: 2,
  documentId: 'REQ',
  document: '',
  supplier: '',
  detail: '',
});
const denied = () => new SiengeError('O usuário de API do Sienge não tem esta consulta liberada.', 502, 403);

function fakeSienge() {
  const state = {
    clock: Date.parse(NOW),
    positions: 0,
    movements: 0,
    windows: [] as string[],
    failPosition: null as Error | null,
    failMovements: null as Error | null,
  };
  const reader = new StockInventoryReader({
    now: () => state.clock,
    readPosition: async () => {
      state.positions += 1;
      if (state.failPosition) throw state.failPosition;
      return resources(state.positions);
    },
    readMovements: async (_costCenterId, startDate, endDate) => {
      state.movements += 1;
      state.windows.push(`${startDate}..${endDate}`);
      if (state.failMovements) throw state.failMovements;
      return [movement(state.movements)];
    },
  });
  return { state, reader };
}

test('leitura do Sienge: a posição vale 15 minutos e os movimentos 60; a resposta diz quando foi lido e quando pode ler de novo', async () => {
  const { state, reader } = fakeSienge();
  assert.deepEqual([STOCK_POSITION_MIN_INTERVAL_MS, STOCK_MOVEMENTS_MIN_INTERVAL_MS], [900_000, 3_600_000]);

  const first = await reader.read(32, { movements: true });
  assert.deepEqual(
    [first.costCenterId, first.resources[0].quantity, first.readAt, first.nextReadAt, first.movementsReadAt, first.movementsSince],
    [32, 1, NOW, '2026-11-30T15:15:00.000Z', NOW, '2026-09-02'],
  );
  // Os últimos 90 dias, contados em dias de Brasília, com hoje dentro.
  assert.deepEqual(state.windows, ['2026-09-02..2026-11-30']);

  state.clock += 14 * 60_000;
  const cached = await reader.read(32, { movements: true });
  assert.deepEqual(
    [cached.resources[0].quantity, cached.readAt, state.positions, state.movements],
    [1, NOW, 1, 1],
    'dentro da janela: a mesma leitura',
  );

  state.clock += 60_000;
  const second = await reader.read(32, { movements: true });
  assert.deepEqual([second.resources[0].quantity, second.readAt, second.movementsReadAt], [2, '2026-11-30T15:15:00.000Z', NOW]);
  assert.deepEqual([state.positions, state.movements], [2, 1], 'a posição foi lida de novo; os movimentos ainda valem');

  // Outro centro de custo tem a sua janela; sem pedir os movimentos, eles não são lidos (Dashboard geral).
  const other = await reader.read(40, { movements: false });
  assert.deepEqual(
    [other.movements, other.movementsSince, other.movementsReadAt, state.positions, state.movements],
    [null, null, null, 3, 1],
  );

  state.clock += 46 * 60_000;
  await reader.read(32, { movements: true });
  assert.equal(state.movements, 2, 'passados os 60 minutos, os movimentos são lidos de novo');
});

test('leitura do Sienge: pedidos simultâneos viram uma leitura só; erro não fica guardado', async () => {
  const { state, reader } = fakeSienge();
  const [a, b] = await Promise.all([reader.read(32, { movements: true }), reader.read(32, { movements: true })]);
  assert.deepEqual([state.positions, state.movements, a.readAt, b.readAt], [1, 1, NOW, NOW]);

  const { state: broken, reader: failing } = fakeSienge();
  broken.failPosition = new SiengeError('Não foi possível conectar ao Sienge. Tente novamente.', 502);
  await assert.rejects(failing.read(32, { movements: true }), /conectar ao Sienge/);
  assert.equal(broken.movements, 0, 'sem a posição, os movimentos nem são pedidos');
  broken.failPosition = null;
  assert.equal((await failing.read(32, { movements: true })).resources[0].quantity, 2, 'a falha de rede não segura a próxima tentativa');
});

test('403 do Sienge: é lançado, custa uma chamada e não é repetido por um minuto, em nenhuma obra', async () => {
  const { state, reader } = fakeSienge();
  state.failPosition = denied();
  await assert.rejects(reader.read(32, { movements: true }), (cause: unknown) => cause instanceof SiengeError && cause.upstream === 403);
  assert.deepEqual([state.positions, state.movements], [1, 0]);
  // Dashboard geral logo depois, com as outras obras: a recusa é do usuário de API, não da obra.
  await assert.rejects(reader.read(40, { movements: false }), (cause: unknown) => cause instanceof SiengeError && cause.upstream === 403);
  await assert.rejects(reader.read(32, { movements: true }));
  assert.equal(state.positions, 1, 'nenhuma chamada nova ao Sienge dentro do minuto');

  // Liberado no Sienge: passado o minuto, "Tentar de novo" lê.
  state.clock += STOCK_DENIED_MEMO_MS;
  state.failPosition = null;
  const read = await reader.read(32, { movements: true });
  assert.deepEqual([read.resources.length, read.movements?.length, state.positions], [1, 1, 2]);
});

test('só os movimentos recusados: a posição vale e a falha volta junto, sem derrubar a leitura', async () => {
  const { state, reader } = fakeSienge();
  state.failMovements = denied();
  const read = await reader.read(32, { movements: true });
  assert.deepEqual([read.resources.length, read.movements, read.movementsReadAt, read.movementsError?.upstream], [1, null, null, 403]);
});

test('situação da ligação: 403 é "denied"; 404 aponta o empreendimento ligado; o resto leva a mensagem', () => {
  assert.deepEqual(stockSiengeFailure(denied()), { status: 'denied' });
  const missing = stockSiengeFailure(new SiengeError('O Sienge não encontrou o que foi pedido.', 404, 404));
  assert.ok(missing.status === 'error' && /centro de custo desta obra/.test(missing.message));
  assert.deepEqual(
    stockSiengeFailure(new SiengeError('Limite de consultas ao Sienge atingido. Aguarde um minuto e tente de novo.', 429, 429)),
    {
      status: 'error',
      message: 'Limite de consultas ao Sienge atingido. Aguarde um minuto e tente de novo.',
    },
  );
  const unknown = stockSiengeFailure(new Error('segredo interno'));
  assert.ok(unknown.status === 'error' && !unknown.message.includes('segredo'));
});

// ─── Cadastro: o insumo do Sienge que ainda não existe ──────────────────────────

test('cadastro: insumo do Sienge sem cadastro entra com nome, unidade e id; quem já tem o id não muda', () => {
  const cimento = item('i-cim', 'Cimento (nome do admin)', { unit: 'saco', category: 'Aglomerantes', siengeResourceId: 1001 });
  const plan = planSiengeStockSync(
    [
      { resourceId: 1001, name: 'Cimento Portland', unit: 'kg' },
      { resourceId: 1002, name: '  Areia   média ', unit: ' m3 ' },
      { resourceId: 1002, name: 'Areia média (repetida no lote)', unit: 'm3' },
      { resourceId: 1003, name: '', unit: '' },
    ],
    [cimento],
    context(),
  );
  assert.deepEqual(plan.insert, [
    item('novo-1', 'Areia média', { unit: 'm3', siengeResourceId: 1002, createdBy: 'u-leitor', createdAt: NOW, updatedAt: NOW }),
    item('novo-2', 'Insumo 1003 do Sienge', { siengeResourceId: 1003, createdBy: 'u-leitor', createdAt: NOW, updatedAt: NOW }),
  ]);
  assert.deepEqual([plan.adopt, plan.skipped], [[], []]);
});

test('cadastro: nome igual ao de um insumo ainda sem id adota esse insumo; nome de outro insumo do Sienge ganha o código', () => {
  // Importado do orçamento antes da 0062 (tem `siengeCode`, falta o id) e outro criado à mão.
  const importado = item('i-imp', 'Cimento Portland', { siengeCode: '02.023.027' });
  const manual = item('i-man', 'AREIA MÉDIA');
  const ocupado = item('i-ocu', 'Prego 18x27', { siengeResourceId: 900 });
  const plan = planSiengeStockSync(
    [
      { resourceId: 1001, name: 'Cimento Portland', unit: 'kg' },
      { resourceId: 1002, name: 'Areia média', unit: 'm3' },
      { resourceId: 1003, name: 'Prego 18x27', unit: 'kg' },
      // Dois insumos do Sienge com a mesma descrição: o primeiro adota, o segundo ganha o código.
      { resourceId: 1004, name: 'Cimento Portland', unit: 'kg' },
    ],
    [importado, manual, ocupado],
    context(),
  );
  assert.deepEqual(plan.adopt, [
    { itemId: 'i-imp', siengeResourceId: 1001 },
    { itemId: 'i-man', siengeResourceId: 1002 },
  ]);
  assert.deepEqual(
    plan.insert.map(i => [i.name, i.siengeResourceId]),
    [
      ['Prego 18x27 (Sienge 1003)', 1003],
      ['Cimento Portland (Sienge 1004)', 1004],
    ],
  );
  assert.deepEqual(plan.skipped, []);
});

test('cadastro: o nome com o código respeita o limite; se até ele já tem dono, o insumo fica de fora e é contado', () => {
  const long = 'x'.repeat(200);
  const [name, withCode] = siengeStockNames({ resourceId: 123456, name: long, unit: 'un' });
  assert.deepEqual([name.length, withCode.length, withCode.endsWith(' (Sienge 123456)')], [STOCK_LIMITS.name, STOCK_LIMITS.name, true]);
  const plan = planSiengeStockSync(
    [{ resourceId: 7, name: 'Brita 1', unit: 'm3' }],
    [item('i-a', 'Brita 1', { siengeResourceId: 1 }), item('i-b', 'Brita 1 (Sienge 7)')],
    context(),
  );
  assert.deepEqual([plan.insert, plan.adopt, plan.skipped], [[], [], [7]]);
});

// ─── Adaptador: o Sienge no formato da tela ─────────────────────────────────────

test('adaptador: os saldos e os movimentos do Sienge viram o StockData da tela, e o valor em estoque é o de lá', () => {
  const cim = item('i-cim', 'Cimento Portland', { unit: 'kg', siengeResourceId: 1001 });
  const are = item('i-are', 'Areia média', { unit: 'm3', siengeResourceId: 1002 });
  const tub = item('i-tub', 'Tubo PVC 100', { unit: 'barra' });
  const { data, unmatched } = composeSiengeStock({
    workId: 'obra-1',
    items: [cim, are, tub],
    codes: [],
    minimums: [{ workId: 'obra-1', itemId: 'i-tub', minQuantity: 5, updatedBy: 'u-0', updatedAt: EARLIER }],
    itemIdOf: new Map([
      [1001, 'i-cim'],
      [1002, 'i-are'],
    ]),
    balances: normalizeInventoryItems(INVENTORY).filter(r => r.resourceId !== 1003),
    movements: normalizeInventoryMovements(MOVEMENTS).filter(m => m.resourceId !== 1003),
    movementsSince: '2026-09-02',
  });
  assert.equal(unmatched, 0);
  assert.equal(data.movementsSince, '2026-09-02');
  assert.deepEqual(
    data.movements.map(m => [
      m.id,
      m.itemId,
      m.kind,
      m.quantity,
      m.value,
      m.unitPrice,
      m.movedAt,
      m.source,
      m.typeLabel,
      m.document,
      m.note,
    ]),
    [
      [
        'sienge-501',
        'i-cim',
        'in',
        500,
        220,
        0.44,
        '2026-11-27T15:00:00.000Z',
        'sienge',
        'COMPRA',
        'NF 1234 série 1 · Cimentos do Vale',
        '',
      ],
      ['sienge-502', 'i-cim', 'out', 100, 44, 0.44, '2026-11-28T15:00:00.000Z', 'sienge', 'CONSUMO', 'REQ 88', 'CP II-E-32 · ACME SA'],
      ['sienge-503', 'i-are', 'out', 3, 270, 90, '2026-11-28T15:00:00.000Z', 'sienge', '', '', ''],
    ],
  );
  assert.ok(data.movements.every(m => m.workId === 'obra-1' && m.createdBy === '' && m.contractor === '' && m.localId === null));

  // A tela chega à razão pelo ponto único: saldo e valor são os do Sienge, não a soma dos movimentos.
  const rows = stockPosition(data, stockLedgerOf(data));
  assert.deepEqual(
    rows.map(row => [row.item.id, row.balance, row.value, row.status]),
    [
      ['i-are', 12, null, 'ok'],
      ['i-cim', 4000.2348, 1920.1, 'ok'],
      ['i-tub', 0, null, 'zero'],
    ],
  );
  assert.equal(stockSummary(rows, data.movements, '2026-11-30').totalValue, Math.round((3000.2348 * 0.44 + 1000 * 0.6) * 100) / 100);
});

test('adaptador: saldo ou movimento de insumo sem cadastro fica de fora e é contado, para a leitura virar falha', () => {
  const { data, unmatched } = composeSiengeStock({
    workId: 'obra-1',
    items: [],
    codes: [],
    minimums: [],
    itemIdOf: new Map([[1001, 'i-cim']]),
    balances: normalizeInventoryItems(INVENTORY),
    movements: normalizeInventoryMovements(MOVEMENTS),
    movementsSince: null,
  });
  assert.equal(unmatched, 2, 'os insumos 1002 e 1003, cada um contado uma vez');
  assert.deepEqual([data.balances?.length, data.movements.length, 'movementsSince' in data], [1, 2, false]);
});

test('posição do Sienge: custo médio 0,0001 é o insumo sem preço, e o nome vem de resourceName', () => {
  const [row] = normalizeInventoryItems([
    { resourceId: 61, resourceName: 'Luminária Tipo Espeto', quantity: 2, unitOfMeasure: 'un', averagePrice: 0.0001 },
  ]);
  assert.deepEqual([row.name, row.quantity, row.averagePrice], ['Luminária Tipo Espeto', 2, null]);
});
