import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STOCK_ADMIN_ONLY_MESSAGE,
  STOCK_LIMITS,
  stockLedger,
  type StockCode,
  type StockCommand,
  type StockData,
  type StockItem,
  type StockMovement,
} from '../src/domain/stock';
import {
  applyStockMutation,
  canManageStock,
  canWriteStock,
  parseStockCommand,
  planStockCommand,
  stockApplied,
  stockCommandNeeds,
  type StockContext,
  type StockLookup,
} from '../src/application/use-cases/stock-commands';
import {
  stockItemFromRow,
  stockItemToRow,
  stockLikePattern,
  stockMinimumFromRow,
  stockMovementFromRow,
  stockMovementToRow,
  stockSearchFilter,
} from '../src/infrastructure/repositories/supabase/stock-repository';

/** Aba 2.5, Estoque (30/11/2026): forma e regras dos comandos, o que a tela aplica depois de gravar e a
 * conversão das linhas do banco. */

const W = 'obra-1';
const NOW = '2026-11-30T15:00:00.000Z';
const EARLIER = '2026-11-02T15:00:00.000Z';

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
const code = (value: string, itemId: string): StockCode => ({ code: value, itemId, createdBy: 'u-0', createdAt: EARLIER });
const entry = (id: string, itemId: string, quantity: number, unitPrice: number | null = null): StockMovement => ({
  id,
  workId: W,
  itemId,
  kind: 'in',
  quantity,
  unitPrice,
  batchId: `b-${id}`,
  contractor: '',
  localId: null,
  document: '',
  note: '',
  movedAt: EARLIER,
  createdBy: 'u-0',
  createdAt: EARLIER,
});

const CIM = item('cim', 'Cimento CP-II', { unit: 'saco', category: 'Aglomerantes', siengeCode: 'M100' });
const ACO = item('aco', 'Aço CA-50', { unit: 'barra' });
const OLD = item('old', 'Argamassa antiga', { active: false });
const LOOKUP: StockLookup = { items: [CIM, ACO, OLD], codes: [code('7891', 'cim'), code('7892', 'cim'), code('7893', 'aco')] };
const EMPTY: StockData = { items: [], codes: [], minimums: [], movements: [] };

const context = (over: Partial<StockContext> = {}): StockContext => {
  let seq = 0;
  return {
    actorId: 'u-1',
    now: NOW,
    newId: () => `id-${++seq}`,
    canManage: false,
    contractors: ['GGP', 'Hidrotec Instalações'],
    localIds: ['loc-1', 'loc-2'],
    ...over,
  };
};
const plan = (command: StockCommand, over: Partial<StockContext> = {}, data: StockData = EMPTY, lookup: StockLookup = LOOKUP) =>
  planStockCommand(data, lookup, command, context(over), W);
const refuses = (
  command: StockCommand,
  message: RegExp | string,
  over: Partial<StockContext> = {},
  data?: StockData,
  lookup?: StockLookup,
) =>
  assert.throws(
    () => plan(command, over, data, lookup),
    typeof message === 'string' ? (error: Error) => error.message === message : message,
  );

test('quem movimenta e quem administra', () => {
  assert.ok(canWriteStock({ role: 'manager' }));
  assert.ok(canWriteStock({ role: 'admin' }));
  assert.ok(!canWriteStock({ role: 'viewer' }));
  assert.ok(!canWriteStock(null));
  assert.ok(canManageStock({ role: 'admin' }));
  assert.ok(!canManageStock({ role: 'manager' }));
  assert.ok(!canManageStock(undefined));
});

test('parse: cada comando sai só com os campos dele, sem os opcionais em branco', () => {
  assert.deepEqual(
    parseStockCommand({
      type: 'register_batch',
      kind: 'in',
      lines: [
        { itemId: 'cim', quantity: 10, unitPrice: 30, extra: 'x' },
        { itemId: 'aco', quantity: 2, unitPrice: null },
      ],
      document: 'NF 123',
      contractor: null,
      workId: 'outra-obra',
    }),
    {
      type: 'register_batch',
      kind: 'in',
      lines: [
        { itemId: 'cim', quantity: 10, unitPrice: 30 },
        { itemId: 'aco', quantity: 2 },
      ],
      document: 'NF 123',
    },
  );
  assert.deepEqual(parseStockCommand({ type: 'adjust_item', itemId: 'cim', counted: 0 }), {
    type: 'adjust_item',
    itemId: 'cim',
    counted: 0,
  });
  assert.deepEqual(parseStockCommand({ type: 'adjust_item', itemId: 'cim', counted: 7, unitPrice: 31.5, note: 'contagem' }), {
    type: 'adjust_item',
    itemId: 'cim',
    counted: 7,
    unitPrice: 31.5,
    note: 'contagem',
  });
  assert.deepEqual(parseStockCommand({ type: 'create_item', name: 'Brita', unit: 'm³', code: '789' }), {
    type: 'create_item',
    name: 'Brita',
    unit: 'm³',
    code: '789',
  });
  assert.deepEqual(parseStockCommand({ type: 'update_item', itemId: 'cim', name: 'Cimento', unit: 'saco', category: '', active: false }), {
    type: 'update_item',
    itemId: 'cim',
    name: 'Cimento',
    unit: 'saco',
    category: '',
    active: false,
  });
  assert.deepEqual(parseStockCommand({ type: 'link_code', itemId: 'cim', code: '789' }), { type: 'link_code', itemId: 'cim', code: '789' });
  assert.deepEqual(parseStockCommand({ type: 'unlink_code', code: '789' }), { type: 'unlink_code', code: '789' });
  assert.deepEqual(parseStockCommand({ type: 'set_minimum', itemId: 'cim', minQuantity: 20 }), {
    type: 'set_minimum',
    itemId: 'cim',
    minQuantity: 20,
  });
  assert.deepEqual(parseStockCommand({ type: 'set_minimum', itemId: 'cim', minQuantity: null }), {
    type: 'set_minimum',
    itemId: 'cim',
    minQuantity: null,
  });
});

test('parse: recusa o que não tem a forma de um comando', () => {
  assert.throws(() => parseStockCommand(null), /Comando inválido/);
  assert.throws(() => parseStockCommand([]), /Comando inválido/);
  assert.throws(() => parseStockCommand({ type: 'delete_movement', id: 'x' }), /Comando desconhecido/);
  assert.throws(() => parseStockCommand({ type: 'register_batch', kind: 'adjust', lines: [] }), /kind/);
  assert.throws(() => parseStockCommand({ type: 'register_batch', kind: 'in', lines: 'cim' }), /lines/);
  assert.throws(() => parseStockCommand({ type: 'register_batch', kind: 'in', lines: ['cim'] }), /lines/);
  assert.throws(() => parseStockCommand({ type: 'register_batch', kind: 'in', lines: [{ itemId: 'cim', quantity: '10' }] }), /quantity/);
  assert.throws(() => parseStockCommand({ type: 'register_batch', kind: 'in', lines: [{ itemId: 'cim', quantity: NaN }] }), /quantity/);
  assert.throws(() => parseStockCommand({ type: 'register_batch', kind: 'out', lines: [], contractor: 7 }), /contractor/);
  assert.throws(() => parseStockCommand({ type: 'adjust_item', itemId: 'cim' }), /counted/);
  assert.throws(() => parseStockCommand({ type: 'adjust_item', itemId: 'cim', counted: Infinity }), /counted/);
  assert.throws(() => parseStockCommand({ type: 'create_item', name: 'Brita' }), /unit/);
  assert.throws(
    () => parseStockCommand({ type: 'update_item', itemId: 'cim', name: 'a', unit: 'un', category: '', active: 'sim' }),
    /active/,
  );
  assert.throws(() => parseStockCommand({ type: 'update_item', itemId: 'cim', name: 'a', unit: 'un', active: true }), /category/);
  assert.throws(() => parseStockCommand({ type: 'link_code', itemId: 'cim' }), /code/);
  assert.throws(() => parseStockCommand({ type: 'unlink_code' }), /code/);
  assert.throws(() => parseStockCommand({ type: 'set_minimum', itemId: 'cim' }), /minQuantity/);
});

test('o que buscar no cadastro para cada comando', () => {
  const needs = (command: StockCommand) => stockCommandNeeds(command);
  assert.deepEqual(
    needs({
      type: 'register_batch',
      kind: 'in',
      lines: [
        { itemId: 'cim', quantity: 1 },
        { itemId: 'aco', quantity: 1 },
        { itemId: 'cim', quantity: 2 },
      ],
    }),
    { itemIds: ['cim', 'aco'], nameKeys: [], codes: [] },
  );
  assert.deepEqual(needs({ type: 'adjust_item', itemId: 'cim', counted: 1 }), { itemIds: ['cim'], nameKeys: [], codes: [] });
  assert.deepEqual(needs({ type: 'set_minimum', itemId: 'cim', minQuantity: null }), { itemIds: ['cim'], nameKeys: [], codes: [] });
  assert.deepEqual(needs({ type: 'create_item', name: '  Aço  CA-60 ', unit: 'barra', code: ' 78 9a ' }), {
    itemIds: [],
    nameKeys: ['aco ca-60'],
    codes: ['789A'],
  });
  assert.deepEqual(needs({ type: 'create_item', name: 'Brita', unit: 'm³' }), { itemIds: [], nameKeys: ['brita'], codes: [] });
  assert.deepEqual(needs({ type: 'update_item', itemId: 'cim', name: 'Cimento', unit: 'saco', category: '', active: true }), {
    itemIds: ['cim'],
    nameKeys: ['cimento'],
    codes: [],
  });
  assert.deepEqual(needs({ type: 'link_code', itemId: 'cim', code: 'abc 1' }), { itemIds: ['cim'], nameKeys: [], codes: ['ABC1'] });
  assert.deepEqual(needs({ type: 'unlink_code', code: 'abc' }), { itemIds: [], nameKeys: [], codes: ['ABC'] });
});

test('entrada em lote: uma movimentação por insumo, o mesmo lote, e o insumo volta para a tela com os códigos', () => {
  const mutation = plan({
    type: 'register_batch',
    kind: 'in',
    lines: [
      { itemId: 'cim', quantity: 10, unitPrice: 30 },
      { itemId: 'aco', quantity: 2.5 },
    ],
    document: '  NF  123 ',
    note: 'chegou cedo',
  });
  assert.deepEqual(mutation.movements, [
    {
      id: 'id-2',
      workId: W,
      itemId: 'cim',
      kind: 'in',
      quantity: 10,
      unitPrice: 30,
      batchId: 'id-1',
      contractor: '',
      localId: null,
      document: 'NF 123',
      note: 'chegou cedo',
      movedAt: NOW,
      createdBy: 'u-1',
      createdAt: NOW,
    },
    {
      id: 'id-3',
      workId: W,
      itemId: 'aco',
      kind: 'in',
      quantity: 2.5,
      unitPrice: null,
      batchId: 'id-1',
      contractor: '',
      localId: null,
      document: 'NF 123',
      note: 'chegou cedo',
      movedAt: NOW,
      createdBy: 'u-1',
      createdAt: NOW,
    },
  ]);
  assert.deepEqual(mutation.touched.items, [CIM, ACO]);
  assert.deepEqual(
    mutation.touched.codes.map(c => c.code),
    ['7891', '7892', '7893'],
  );
  assert.deepEqual(
    [mutation.items, mutation.codes, mutation.minimums],
    [
      { insert: [], update: [] },
      { insert: [], delete: [] },
      { upsert: [], delete: [] },
    ],
  );
  assert.equal(mutation.workId, W);
});

test('lote: o mesmo insumo bipado em duas linhas soma numa movimentação; vale o último preço informado', () => {
  const summed = plan({
    type: 'register_batch',
    kind: 'in',
    lines: [
      { itemId: 'cim', quantity: 10, unitPrice: 30 },
      { itemId: 'aco', quantity: 1 },
      { itemId: 'cim', quantity: 5 },
      { itemId: 'cim', quantity: 0.125 },
    ],
  });
  assert.deepEqual(
    summed.movements.map(m => [m.itemId, m.quantity, m.unitPrice]),
    [
      ['cim', 15.125, 30],
      ['aco', 1, null],
    ],
    'a linha sem preço não apaga o preço já informado',
  );
  assert.equal(summed.touched.items.length, 2);
  const repriced = plan({
    type: 'register_batch',
    kind: 'in',
    lines: [
      { itemId: 'cim', quantity: 10, unitPrice: 30 },
      { itemId: 'cim', quantity: 5, unitPrice: 31.123456 },
    ],
  });
  assert.deepEqual(
    repriced.movements.map(m => [m.quantity, m.unitPrice]),
    [[15, 31.1235]],
    'o preço guarda quatro casas',
  );
  // A soma das linhas também respeita o teto da quantidade.
  refuses(
    {
      type: 'register_batch',
      kind: 'in',
      lines: [
        { itemId: 'cim', quantity: 600_000 },
        { itemId: 'cim', quantity: 600_000 },
      ],
    },
    /confira o número/,
  );
});

test('saída em lote: empreiteiro na grafia do cadastro da obra e local de aplicação', () => {
  const mutation = plan({
    type: 'register_batch',
    kind: 'out',
    lines: [{ itemId: 'cim', quantity: 4 }],
    contractor: ' hidrotec  instalacoes ',
    localId: 'loc-2',
    note: 'reboco',
  });
  assert.deepEqual(
    mutation.movements.map(m => [m.kind, m.quantity, m.unitPrice, m.contractor, m.localId, m.document, m.note]),
    [['out', 4, null, 'Hidrotec Instalações', 'loc-2', '', 'reboco']],
  );
  const anonymous = plan({ type: 'register_batch', kind: 'out', lines: [{ itemId: 'cim', quantity: 1 }], contractor: '  ', localId: '' });
  assert.deepEqual([anonymous.movements[0].contractor, anonymous.movements[0].localId], ['', null]);
  // A saída não confere o saldo: quem mostra o saldo negativo é a posição ("Conferir contagem").
  assert.equal(plan({ type: 'register_batch', kind: 'out', lines: [{ itemId: 'aco', quantity: 999 }] }).movements.length, 1);
});

test('lote: recusas', () => {
  const line = { itemId: 'cim', quantity: 1 };
  refuses({ type: 'register_batch', kind: 'in', lines: [] }, /Bipe pelo menos um insumo/);
  refuses({ type: 'register_batch', kind: 'in', lines: Array.from({ length: STOCK_LIMITS.lines + 1 }, () => line) }, /até 200 insumos/);
  refuses({ type: 'register_batch', kind: 'in', lines: [{ itemId: 'nao-existe', quantity: 1 }] }, /Insumo não encontrado/);
  refuses({ type: 'register_batch', kind: 'in', lines: [{ itemId: 'old', quantity: 1 }] }, /Argamassa antiga está inativo/);
  refuses(
    { type: 'register_batch', kind: 'in', lines: [{ itemId: 'cim', quantity: 0 }] },
    /Quantidade de Cimento CP-II: informe um número maior que zero/,
  );
  refuses({ type: 'register_batch', kind: 'in', lines: [{ itemId: 'cim', quantity: -3 }] }, /maior que zero/);
  refuses({ type: 'register_batch', kind: 'in', lines: [{ itemId: 'cim', quantity: 0.0004 }] }, /maior que zero/);
  refuses({ type: 'register_batch', kind: 'in', lines: [{ itemId: 'cim', quantity: STOCK_LIMITS.quantity + 1 }] }, /confira o número/);
  refuses({ type: 'register_batch', kind: 'in', lines: [{ itemId: 'cim', quantity: 1, unitPrice: 0 }] }, /Preço unitário/);
  refuses(
    { type: 'register_batch', kind: 'in', lines: [{ itemId: 'cim', quantity: 1, unitPrice: STOCK_LIMITS.price + 1 }] },
    /alto demais/,
  );
  refuses({ type: 'register_batch', kind: 'in', lines: [line], contractor: 'GGP' }, /Empreiteiro é informado só na saída/);
  refuses({ type: 'register_batch', kind: 'in', lines: [line], localId: 'loc-1' }, /Local de aplicação é informado só na saída/);
  refuses({ type: 'register_batch', kind: 'in', lines: [line], note: 'x'.repeat(STOCK_LIMITS.text + 1) }, /Observação: até 200/);
  refuses({ type: 'register_batch', kind: 'out', lines: [line], contractor: 'Empreiteira de fora' }, /não está no cadastro da obra/);
  refuses({ type: 'register_batch', kind: 'out', lines: [line], localId: 'loc-9' }, /Local não encontrado/);
  refuses({ type: 'register_batch', kind: 'out', lines: [line], document: 'NF 1' }, /Nota fiscal é informada só na entrada/);
  refuses(
    { type: 'register_batch', kind: 'out', lines: [{ itemId: 'cim', quantity: 1, unitPrice: 30 }] },
    /custo médio: não informe preço/,
  );
});

test('ajuste de contagem: grava a diferença para o saldo; só o preço também é ajuste', () => {
  const stocked: StockData = { ...EMPTY, movements: [entry('m1', 'cim', 10, 30)] };
  const down = plan({ type: 'adjust_item', itemId: 'cim', counted: 7, note: ' quebra ' }, {}, stocked);
  assert.deepEqual(
    down.movements.map(m => [m.id, m.batchId, m.kind, m.quantity, m.unitPrice, m.note, m.contractor, m.localId]),
    [['id-1', 'id-2', 'adjust', -3, null, 'quebra', '', null]],
  );
  assert.deepEqual(down.touched.items, [CIM]);
  assert.equal(plan({ type: 'adjust_item', itemId: 'cim', counted: 12.5 }, {}, stocked).movements[0].quantity, 2.5);
  assert.equal(plan({ type: 'adjust_item', itemId: 'cim', counted: 0 }, {}, stocked).movements[0].quantity, -10);
  // Sem movimentação o saldo é zero: a contagem inteira é a diferença.
  assert.equal(plan({ type: 'adjust_item', itemId: 'aco', counted: 4 }, {}, stocked).movements[0].quantity, 4);

  const priceOnly = plan({ type: 'adjust_item', itemId: 'cim', counted: 10, unitPrice: 32 }, {}, stocked);
  assert.deepEqual([priceOnly.movements[0].quantity, priceOnly.movements[0].unitPrice], [0, 32]);
  // O saldo depois do ajuste é o contado.
  const after = stockLedger([...stocked.movements, ...down.movements]).byItem.get('cim');
  assert.equal(after?.balance, 7);

  refuses({ type: 'adjust_item', itemId: 'cim', counted: 10 }, /A contagem bate com o saldo/, {}, stocked);
  refuses({ type: 'adjust_item', itemId: 'cim', counted: -1 }, /zero ou um número positivo/, {}, stocked);
  refuses({ type: 'adjust_item', itemId: 'cim', counted: STOCK_LIMITS.quantity + 1 }, /Contagem alta demais/, {}, stocked);
  refuses({ type: 'adjust_item', itemId: 'cim', counted: 5, unitPrice: -2 }, /Preço unitário/, {}, stocked);
  refuses({ type: 'adjust_item', itemId: 'nao-existe', counted: 5 }, /Insumo não encontrado/, {}, stocked);
});

test('cadastro rápido: quem movimenta cria o insumo e já liga o código lido', () => {
  const mutation = plan({ type: 'create_item', name: '  Brita   nº 1 ', unit: ' m³ ', category: ' Agregados ', code: ' 789 55a ' });
  assert.deepEqual(mutation.items.insert, [
    {
      id: 'id-1',
      name: 'Brita nº 1',
      unit: 'm³',
      category: 'Agregados',
      siengeCode: null,
      siengeResourceId: null,
      active: true,
      createdBy: 'u-1',
      createdAt: NOW,
      updatedAt: NOW,
    },
  ]);
  assert.deepEqual(mutation.codes.insert, [{ code: '78955A', itemId: 'id-1', createdBy: 'u-1', createdAt: NOW }]);
  assert.deepEqual(mutation.movements, []);
  const bare = plan({ type: 'create_item', name: 'Areia', unit: 'm³' });
  assert.deepEqual([bare.items.insert[0].category, bare.codes.insert], ['', []]);

  refuses({ type: 'create_item', name: ' cimento cp-ii', unit: 'saco' }, /Já existe o insumo "Cimento CP-II"/);
  refuses({ type: 'create_item', name: 'ACO CA-50', unit: 'barra' }, /Já existe o insumo "Aço CA-50"/);
  refuses({ type: 'create_item', name: '   ', unit: 'un' }, /Informe o nome/);
  refuses({ type: 'create_item', name: 'x'.repeat(STOCK_LIMITS.name + 1), unit: 'un' }, /Nome do insumo: até 120/);
  refuses({ type: 'create_item', name: 'Brita', unit: ' ' }, /Informe a unidade/);
  refuses({ type: 'create_item', name: 'Brita', unit: 'x'.repeat(STOCK_LIMITS.unit + 1) }, /Unidade: até 12/);
  refuses({ type: 'create_item', name: 'Brita', unit: 'm³', category: 'x'.repeat(STOCK_LIMITS.category + 1) }, /Categoria: até 40/);
  refuses({ type: 'create_item', name: 'Brita', unit: 'm³', code: '7891' }, /já está ligado a outro insumo/);
  refuses({ type: 'create_item', name: 'Brita', unit: 'm³', code: '  ' }, /Informe o código/);
  refuses({ type: 'create_item', name: 'Brita', unit: 'm³', code: '9'.repeat(STOCK_LIMITS.code + 1) }, /Código: até 64/);
});

test('alterar o cadastro: só admin; o nome não pode virar o de outro insumo', () => {
  const command: StockCommand = {
    type: 'update_item',
    itemId: 'cim',
    name: ' Cimento  CP-II 50kg ',
    unit: 'sc',
    category: '',
    active: false,
  };
  refuses(command, STOCK_ADMIN_ONLY_MESSAGE);
  const mutation = plan(command, { canManage: true });
  assert.deepEqual(mutation.items.update, [
    { ...CIM, name: 'Cimento CP-II 50kg', unit: 'sc', category: '', active: false, updatedAt: NOW },
  ]);
  assert.equal(mutation.items.update[0].siengeCode, 'M100', 'o código do Sienge não muda pela edição');
  assert.deepEqual([mutation.items.insert, mutation.movements, mutation.touched.items], [[], [], []]);
  // Só a grafia do próprio nome: não é colisão.
  assert.equal(
    plan({ type: 'update_item', itemId: 'cim', name: 'CIMENTO CP-II', unit: 'saco', category: '', active: true }, { canManage: true }).items
      .update[0].name,
    'CIMENTO CP-II',
  );
  refuses(
    { type: 'update_item', itemId: 'cim', name: 'aco ca-50', unit: 'saco', category: '', active: true },
    /Já existe outro insumo com o nome "Aço CA-50"/,
    {
      canManage: true,
    },
  );
  refuses({ type: 'update_item', itemId: 'x', name: 'Outro', unit: 'un', category: '', active: true }, /Insumo não encontrado/, {
    canManage: true,
  });
  refuses({ type: 'update_item', itemId: 'cim', name: '', unit: 'un', category: '', active: true }, /Informe o nome/, { canManage: true });
});

test('códigos: ligar é de quem movimenta, desligar é só do admin', () => {
  const linked = plan({ type: 'link_code', itemId: 'aco', code: ' abc 123 ' });
  assert.deepEqual(linked.codes.insert, [{ code: 'ABC123', itemId: 'aco', createdBy: 'u-1', createdAt: NOW }]);
  assert.deepEqual(linked.touched.items, [ACO]);
  refuses({ type: 'link_code', itemId: 'cim', code: '7891' }, /já está ligado a este insumo/);
  refuses({ type: 'link_code', itemId: 'aco', code: '7891' }, /já está ligado a "Cimento CP-II". Um administrador pode desligá-lo/);
  refuses({ type: 'link_code', itemId: 'aco', code: '5555' }, /já está ligado a outro insumo/, {}, EMPTY, {
    items: [ACO],
    codes: [code('5555', 'sumiu')],
  });
  refuses({ type: 'link_code', itemId: 'x', code: '1' }, /Insumo não encontrado/);
  refuses({ type: 'link_code', itemId: 'aco', code: ' ' }, /Informe o código/);

  refuses({ type: 'unlink_code', code: '7891' }, STOCK_ADMIN_ONLY_MESSAGE);
  refuses({ type: 'unlink_code', code: '0000' }, /Código não encontrado/, { canManage: true });
  const unlinked = plan({ type: 'unlink_code', code: ' 78 91 ' }, { canManage: true });
  assert.deepEqual(unlinked.codes, { insert: [], delete: ['7891'] });
});

test('estoque mínimo: grava por obra e insumo; nulo ou zero tira', () => {
  const set = plan({ type: 'set_minimum', itemId: 'cim', minQuantity: 20.0004 });
  assert.deepEqual(set.minimums, {
    upsert: [{ workId: W, itemId: 'cim', minQuantity: 20, updatedBy: 'u-1', updatedAt: NOW }],
    delete: [],
  });
  assert.deepEqual(set.touched.items, [CIM]);
  assert.deepEqual(plan({ type: 'set_minimum', itemId: 'cim', minQuantity: null }).minimums, { upsert: [], delete: ['cim'] });
  assert.deepEqual(plan({ type: 'set_minimum', itemId: 'cim', minQuantity: 0 }).minimums, { upsert: [], delete: ['cim'] });
  refuses({ type: 'set_minimum', itemId: 'cim', minQuantity: STOCK_LIMITS.quantity + 1 }, /Estoque mínimo acima de/);
  refuses({ type: 'set_minimum', itemId: 'x', minQuantity: 1 }, /Insumo não encontrado/);
});

test('a tela aplica o que a rota devolve: mesmo resultado que reler a obra', () => {
  const start: StockData = {
    items: [CIM],
    codes: [code('7891', 'cim')],
    minimums: [{ workId: W, itemId: 'cim', minQuantity: 5, updatedBy: 'u-0', updatedAt: EARLIER }],
    movements: [entry('m1', 'cim', 10, 30)],
  };
  // Primeira bipagem do aço na obra: o insumo e os códigos dele chegam junto com a movimentação.
  const batch = stockApplied(plan({ type: 'register_batch', kind: 'in', lines: [{ itemId: 'aco', quantity: 2 }] }, {}, start));
  assert.deepEqual(batch.items, [ACO]);
  let data = applyStockMutation(start, batch);
  assert.deepEqual(
    data.items.map(i => i.id),
    ['cim', 'aco'],
  );
  assert.deepEqual(data.codes.map(c => c.code).sort(), ['7891', '7893']);
  assert.deepEqual(
    data.movements.map(m => m.itemId),
    ['cim', 'aco'],
  );
  assert.equal(start.movements.length, 1, 'o estado anterior não é alterado');

  // Bipar de novo não duplica o insumo nem os códigos.
  data = applyStockMutation(
    data,
    stockApplied(plan({ type: 'register_batch', kind: 'out', lines: [{ itemId: 'aco', quantity: 1 }] }, {}, data)),
  );
  assert.deepEqual([data.items.length, data.codes.length, data.movements.length], [2, 2, 3]);

  data = applyStockMutation(data, stockApplied(plan({ type: 'set_minimum', itemId: 'cim', minQuantity: 20 }, {}, data)));
  assert.deepEqual(
    data.minimums.map(m => [m.itemId, m.minQuantity]),
    [['cim', 20]],
    'o mínimo é substituído, não somado',
  );
  data = applyStockMutation(data, stockApplied(plan({ type: 'set_minimum', itemId: 'cim', minQuantity: null }, {}, data)));
  assert.deepEqual(data.minimums, []);

  data = applyStockMutation(data, stockApplied(plan({ type: 'unlink_code', code: '7891' }, { canManage: true }, data)));
  // O 7892 chegou com o cimento quando o mínimo foi gravado (o comando devolve o insumo com os códigos dele).
  assert.deepEqual(data.codes.map(c => c.code).sort(), ['7892', '7893']);
  // O cadastro relido depois de desligar: o 7891 não é mais do cimento.
  const relido: StockLookup = { items: LOOKUP.items, codes: [code('7892', 'cim'), code('7893', 'aco')] };
  data = applyStockMutation(data, stockApplied(plan({ type: 'link_code', itemId: 'cim', code: 'novo1' }, {}, data, relido)));
  assert.deepEqual(data.codes.map(c => `${c.code}:${c.itemId}`).sort(), ['7892:cim', '7893:aco', 'NOVO1:cim'].sort());

  const renamed = stockApplied(
    plan(
      { type: 'update_item', itemId: 'cim', name: 'Cimento CP-III', unit: 'saco', category: 'Aglomerantes', active: true },
      { canManage: true },
      data,
    ),
  );
  data = applyStockMutation(data, renamed);
  assert.equal(data.items.find(i => i.id === 'cim')?.name, 'Cimento CP-III');
  assert.equal(data.items.length, 2);

  const created = stockApplied(plan({ type: 'create_item', name: 'Brita', unit: 'm³', code: '999' }, {}, data));
  data = applyStockMutation(data, created);
  assert.deepEqual(data.items.map(i => i.name).sort(), ['Aço CA-50', 'Brita', 'Cimento CP-III']);
  assert.ok(data.codes.some(c => c.code === '999' && c.itemId === created.items[0].id));
});

test('banco: numeric volta como texto e vira número; os instantes saem em UTC com Z', () => {
  const movement = stockMovementFromRow({
    id: 'm1',
    work_id: W,
    item_id: 'cim',
    kind: 'in',
    quantity: '12.500',
    unit_price: '31.1235',
    batch_id: 'b1',
    contractor: '',
    local_id: null,
    document: 'NF 1',
    note: '',
    moved_at: '2026-11-30T12:00:00.123456-03:00',
    created_by: 'u-1',
    created_at: '2026-11-30T15:00:00+00:00',
  });
  assert.deepEqual(
    [movement.quantity, movement.unitPrice, movement.movedAt, movement.createdAt],
    [12.5, 31.1235, '2026-11-30T15:00:00.123Z', '2026-11-30T15:00:00.000Z'],
  );
  assert.equal(stockMovementFromRow({ ...stockMovementToRow(movement), quantity: '-3.000', unit_price: null }).unitPrice, null);
  assert.deepEqual(stockMovementFromRow(stockMovementToRow(movement)), movement, 'ida e volta sem perda');
  assert.equal(
    stockMinimumFromRow({ work_id: W, item_id: 'cim', min_quantity: '20.000', updated_by: 'u-1', updated_at: EARLIER }).minQuantity,
    20,
  );
  const row = stockItemToRow(item('i1', '  Aço   CA-50 ', { siengeCode: 'M1' }));
  assert.equal(row.name_key, 'aco ca-50', 'a chave do nome sai sempre do nome');
  assert.deepEqual(stockItemFromRow(stockItemToRow(CIM)), CIM);
});

test('busca do cadastro: todas as palavras no nome sem acento, ou o código do Sienge; curingas escapados', () => {
  assert.equal(stockSearchFilter('   '), null);
  assert.equal(stockSearchFilter('Aço'), 'and(name_key.ilike."%aco%"),sienge_code.ilike."%Aço%"');
  assert.equal(stockSearchFilter(' cimento  CP '), 'and(name_key.ilike."%cimento%",name_key.ilike."%cp%"),sienge_code.ilike."%cimentoCP%"');
  assert.equal(stockLikePattern('100%_a'), '"%100\\\\%\\\\_a%"', 'o % e o _ digitados não viram curinga');
  assert.equal(stockLikePattern('a"b,c)'), '"%a\\"b,c)%"', 'aspas escapadas; vírgula e parêntese ficam dentro das aspas');
  assert.equal(stockLikePattern('2*4'), '"%2_4%"', 'o * não abre a busca');
});
