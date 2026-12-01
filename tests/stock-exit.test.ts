import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appropriationLabel,
  appropriationOptions,
  buildStockExitPayload,
  describeAppropriations,
  normalizeStockAppropriations,
  parseStockExitRequest,
  searchAppropriationOptions,
  STOCK_EXIT_NOTES_MAX,
  stockExitNotes,
  stockExitRefusalMessage,
  stockExitTypes,
  type StockExitContext,
  type StockExitRequest,
} from '../src/domain/stock-exit';
import { STOCK_EXIT_VIA_SIENGE, STOCK_LIMITS } from '../src/domain/stock';
import { normalizeSheetItems } from '../src/domain/sienge-budget';
import {
  normalizeInventoryItems,
  normalizeInventoryMovements,
  StockInventoryReader,
} from '../src/infrastructure/integrations/sienge/stock-inventory';
import { stockExitLinesOf, stockExitSetup } from '../src/infrastructure/integrations/sienge/stock-read';
import { stockExitFromRow, stockExitToRow, type StockExitRecord } from '../src/infrastructure/repositories/supabase/stock-repository';

/** A saída bipada vira movimento de estoque no Sienge (30/11/2026). Tudo aqui é conta pura sobre amostras
 * copiadas da leitura real do Atmos (centro de custo 32) em 30/11/2026: linhas da posição, movimentos e a
 * consulta de apropriação. NENHUM teste chama o Sienge, e nenhum POST real foi feito. */

// ─── Amostras reais (sem valores de orçamento) ──────────────────────────────────

/** Linhas de `GET /stock-inventories/32/items`. */
const INVENTORY = [
  {
    resourceId: 130,
    resourceName: 'Cimento CP II',
    detailId: null,
    detailDescription: null,
    trademarkId: null,
    trademarkDescription: null,
    quantity: 1900,
    unitOfMeasure: 'kg',
    averagePrice: 0.6353,
  },
  {
    resourceId: 469,
    resourceName: 'Colete de Segurança Refletivo 4 Bolsos Amarelo',
    detailId: 1,
    detailDescription: 'Tamanho G',
    trademarkId: null,
    trademarkDescription: null,
    quantity: 19,
    unitOfMeasure: 'un',
    averagePrice: 12.9938,
  },
  {
    resourceId: 469,
    resourceName: 'Colete de Segurança Refletivo 4 Bolsos Amarelo',
    detailId: 2,
    detailDescription: 'Tamanho EG',
    trademarkId: null,
    trademarkDescription: null,
    quantity: 15,
    unitOfMeasure: 'un',
    averagePrice: 13.5,
  },
  {
    resourceId: 117,
    resourceName: 'Argamassa Chapisco Rolado/Colante',
    detailId: 2,
    detailDescription: 'Colante',
    trademarkId: null,
    trademarkDescription: null,
    quantity: 760,
    unitOfMeasure: 'kg',
    averagePrice: 1.6,
  },
  {
    resourceId: 117,
    resourceName: 'Argamassa Chapisco Rolado/Colante',
    detailId: null,
    detailDescription: null,
    trademarkId: null,
    trademarkDescription: null,
    quantity: 2000,
    unitOfMeasure: 'kg',
    averagePrice: 1.6,
  },
];

const move = (id: number, over: Record<string, unknown>) => ({
  id,
  documentId: 'REQ ',
  movementNumber: '1027',
  series: null,
  movementTypeId: 2,
  movementTypeDescription: 'Consumo',
  inputOutput: 'OUTPUT',
  movementDate: '2026-11-06',
  costCenterId: 32,
  resourceId: 130,
  resourceDescription: 'Cimento CP II',
  movementQuantity: 125,
  movementValue: 0.6353,
  baseUnitOfMeasureSymbol: 'kg',
  ...over,
});
/** Linhas de `GET /inventory-movements?costCenterId=32`: no Atmos só há Compra (entrada) e Consumo (saída). */
const MOVEMENTS = [
  move(90668, {}),
  move(90759, { resourceId: 469, resourceDescription: 'Colete de Segurança Refletivo 4 Bolsos Amarelo', movementQuantity: 5 }),
  move(92033, { resourceId: 117, movementNumber: '1058', movementDate: '2026-11-30' }),
  move(90113, {
    documentId: 'NFE ',
    movementNumber: '92466',
    series: '1',
    movementTypeId: 1,
    movementTypeDescription: 'Compra',
    inputOutput: 'INPUT',
    movementDate: '2026-10-30',
  }),
];

const ITEMS = [
  { id: 'i-cimento', name: 'Cimento CP II', active: true, siengeResourceId: 130 },
  { id: 'i-colete', name: 'Colete de Segurança Refletivo 4 Bolsos Amarelo', active: true, siengeResourceId: 469 },
  { id: 'i-argamassa', name: 'Argamassa Chapisco Rolado/Colante', active: true, siengeResourceId: 117 },
  { id: 'i-mao', name: 'Insumo criado à mão', active: true, siengeResourceId: null },
  { id: 'i-velho', name: 'Insumo inativo', active: false, siengeResourceId: 999 },
  { id: 'i-zerado', name: 'Areia média', active: true, siengeResourceId: 555 },
];
const ITEM_ID_OF = new Map(ITEMS.flatMap(item => (item.siengeResourceId === null ? [] : [[item.siengeResourceId, item.id] as const])));
const RESOURCES = normalizeInventoryItems(INVENTORY);
const MOVES = normalizeInventoryMovements(MOVEMENTS);

// ─── Leitura: linhas do estoque e tipos de saída ────────────────────────────────

test('a chave da saída está ligada', () => {
  assert.equal(STOCK_EXIT_VIA_SIENGE, true);
});

test('posição: cada insumo guarda as linhas de detalhe e marca que formam o saldo', () => {
  const colete = RESOURCES.find(resource => resource.resourceId === 469)!;
  assert.equal(colete.quantity, 34);
  assert.deepEqual(colete.lines, [
    { detailId: 1, trademarkId: null, label: 'Tamanho G', quantity: 19 },
    { detailId: 2, trademarkId: null, label: 'Tamanho EG', quantity: 15 },
  ]);
  assert.deepEqual(RESOURCES.find(resource => resource.resourceId === 130)!.lines, [
    { detailId: null, trademarkId: null, label: '', quantity: 1900 },
  ]);
  // A mesma combinação repetida soma numa linha só; detalhe e marca aparecem juntos no rótulo.
  const [twice] = normalizeInventoryItems([
    {
      resourceId: 7,
      resourceName: 'Tinta',
      detailId: 1,
      detailDescription: 'Branca',
      trademarkId: 9,
      trademarkDescription: 'ACME',
      quantity: 2,
    },
    {
      resourceId: 7,
      resourceName: 'Tinta',
      detailId: 1,
      detailDescription: 'Branca',
      trademarkId: 9,
      trademarkDescription: 'ACME',
      quantity: 3,
    },
  ]);
  assert.deepEqual(twice.lines, [{ detailId: 1, trademarkId: 9, label: 'Branca · ACME', quantity: 5 }]);
});

test('movimentos: guardam o tipo e o documento, sem o espaço que o Sienge manda no fim', () => {
  assert.deepEqual(
    MOVES.map(m => [m.id, m.kind, m.typeId, m.typeLabel, m.documentId]),
    [
      [90113, 'in', 1, 'Compra', 'NFE'],
      [90668, 'out', 2, 'Consumo', 'REQ'],
      [90759, 'out', 2, 'Consumo', 'REQ'],
      [92033, 'out', 2, 'Consumo', 'REQ'],
    ],
  );
});

test('tipos de saída: só os de saída, com o documento mais usado; o padrão é "Consumo"', () => {
  assert.deepEqual(stockExitTypes(MOVES), { types: [{ id: 2, label: 'Consumo', documentId: 'REQ', uses: 3 }], defaultTypeId: 2 });

  const out = (typeId: number | null, typeLabel: string, documentId: string) => ({ kind: 'out' as const, typeId, typeLabel, documentId });
  const mixed = stockExitTypes([
    out(7, 'Perda', 'AJU'),
    out(7, 'Perda', 'AJU'),
    out(7, 'Perda', 'REQ'),
    out(7, 'Perda', 'AJU'),
    out(2, 'CONSUMO', 'REQ'),
    out(null, 'Sem código', 'REQ'),
    out(9, 'Sem documento', ' '),
    { kind: 'in', typeId: 1, typeLabel: 'Compra', documentId: 'NFE' },
  ]);
  assert.deepEqual(mixed.types, [
    { id: 7, label: 'Perda', documentId: 'AJU', uses: 4 },
    { id: 2, label: 'CONSUMO', documentId: 'REQ', uses: 1 },
  ]);
  assert.equal(mixed.defaultTypeId, 2, '"Consumo" vence o mais frequente, em qualquer caixa');
  assert.equal(stockExitTypes([out(7, 'Perda', 'AJU'), out(8, 'Devolução', 'DEV'), out(8, 'Devolução', 'DEV')]).defaultTypeId, 8);
  assert.deepEqual(stockExitTypes([{ kind: 'in', typeId: 1, typeLabel: 'Compra', documentId: 'NFE' }]), { types: [], defaultTypeId: null });
});

test('o que a tela de bipar recebe: tipos e linhas com saldo; obra sem saída fica indisponível com explicação', () => {
  const setup = stockExitSetup({ resources: RESOURCES, movements: MOVES, movementsError: undefined, itemIdOf: ITEM_ID_OF });
  assert.ok(setup.available);
  assert.equal(setup.defaultTypeId, 2);
  assert.deepEqual(
    setup.lines.map(line => [line.itemId, line.detailId, line.label, line.quantity, line.unit]),
    [
      ['i-cimento', null, '', 1900, 'kg'],
      ['i-colete', 1, 'Tamanho G', 19, 'un'],
      ['i-colete', 2, 'Tamanho EG', 15, 'un'],
      ['i-argamassa', 2, 'Colante', 760, 'kg'],
      ['i-argamassa', null, '', 2000, 'kg'],
    ],
  );
  // Linha zerada ou negativa e insumo sem cadastro não são oferecidos.
  const odd = normalizeInventoryItems([
    { resourceId: 130, resourceName: 'Cimento CP II', quantity: -4, unitOfMeasure: 'kg' },
    { resourceId: 4242, resourceName: 'Sem cadastro', quantity: 3, unitOfMeasure: 'un' },
  ]);
  assert.deepEqual(stockExitLinesOf(odd, ITEM_ID_OF), []);

  const semSaida = stockExitSetup({
    resources: RESOURCES,
    movements: MOVES.filter(m => m.kind === 'in'),
    movementsError: undefined,
    itemIdOf: ITEM_ID_OF,
  });
  assert.ok(!semSaida.available);
  assert.match(semSaida.reason, /nenhuma saída de estoque no Sienge nos últimos 90 dias/);
  const semMovimentos = stockExitSetup({
    resources: RESOURCES,
    movements: null,
    movementsError: 'O Sienge recusou a leitura.',
    itemIdOf: ITEM_ID_OF,
  });
  assert.ok(!semMovimentos.available);
  assert.match(semMovimentos.reason, /precisa dos movimentos do Sienge.*O Sienge recusou a leitura\./);
});

test('depois de um lançamento a posição e os movimentos são relidos, sem esperar as janelas', async () => {
  const calls = { positions: 0, movements: 0 };
  const reader = new StockInventoryReader({
    readPosition: async () => {
      calls.positions += 1;
      return RESOURCES;
    },
    readMovements: async () => {
      calls.movements += 1;
      return MOVES;
    },
    now: () => Date.parse('2026-11-30T15:00:00.000Z'),
  });
  await reader.read(32, { movements: true });
  await reader.read(32, { movements: true });
  assert.deepEqual(calls, { positions: 1, movements: 1 }, 'dentro da janela, a leitura guardada');
  reader.invalidate(32);
  await reader.read(32, { movements: true });
  assert.deepEqual(calls, { positions: 2, movements: 2 });
  reader.invalidate(77);
  await reader.read(32, { movements: true });
  assert.deepEqual(calls, { positions: 2, movements: 2 }, 'invalidar outro centro de custo não mexe neste');
});

// ─── Pedido da tela ─────────────────────────────────────────────────────────────

const BATCH = '3f0e6c1a-7b1d-4a57-9f0c-2d6a8e41b001';

test('parse: aceita o pedido da tela e descarta o que não é dele', () => {
  assert.deepEqual(
    parseStockExitRequest({
      batchId: BATCH,
      movementTypeId: 2,
      lines: [
        { itemId: 'i-cimento', quantity: 50, appropriation: { buildingUnitId: 7, sheetItemId: 321, code: '03.001.001.014', extra: 1 } },
        { itemId: 'i-colete', detailId: 1, trademarkId: null, quantity: 2, appropriation: null },
      ],
      contractor: '',
      localId: null,
      note: 'laje',
      workId: 'outra-obra',
      movementNumber: '999',
    }),
    {
      batchId: BATCH,
      movementTypeId: 2,
      lines: [
        { itemId: 'i-cimento', detailId: null, trademarkId: null, quantity: 50, appropriation: { buildingUnitId: 7, sheetItemId: 321 } },
        { itemId: 'i-colete', detailId: 1, trademarkId: null, quantity: 2, appropriation: null },
      ],
      note: 'laje',
    },
  );
});

test('parse: recusa o que não tem a forma do pedido', () => {
  const base = { batchId: BATCH, movementTypeId: 2, lines: [{ itemId: 'i-cimento', quantity: 1, appropriation: null }] };
  assert.throws(() => parseStockExitRequest(null), /Pedido inválido/);
  assert.throws(() => parseStockExitRequest({ ...base, batchId: 'curto' }), /batchId/);
  assert.throws(() => parseStockExitRequest({ ...base, batchId: `${BATCH}'; drop` }), /batchId/);
  assert.throws(() => parseStockExitRequest({ ...base, movementTypeId: '2' }), /tipo de saída/);
  assert.throws(() => parseStockExitRequest({ ...base, lines: 'x' }), /lines/);
  assert.throws(() => parseStockExitRequest({ ...base, lines: [{ itemId: '', quantity: 1 }] }), /itemId/);
  assert.throws(() => parseStockExitRequest({ ...base, lines: [{ itemId: 'a', quantity: '1' }] }), /quantity/);
  assert.throws(() => parseStockExitRequest({ ...base, lines: [{ itemId: 'a', quantity: 1, detailId: 1.5 }] }), /detailId/);
  assert.throws(() => parseStockExitRequest({ ...base, lines: [{ itemId: 'a', quantity: 1, trademarkId: -1 }] }), /trademarkId/);
  assert.throws(() => parseStockExitRequest({ ...base, lines: [{ itemId: 'a', quantity: 1, appropriation: 'x' }] }), /appropriation/);
  assert.throws(
    () => parseStockExitRequest({ ...base, lines: [{ itemId: 'a', quantity: 1, appropriation: { buildingUnitId: 7 } }] }),
    /sheetItemId/,
  );
  assert.throws(() => parseStockExitRequest({ ...base, note: 7 }), /note/);
});

// ─── O corpo enviado ao Sienge ──────────────────────────────────────────────────

const context = (over: Partial<StockExitContext> = {}): StockExitContext => ({
  costCenterId: 32,
  movementDate: '2026-11-30',
  types: stockExitTypes(MOVES).types,
  items: ITEMS,
  lines: stockExitLinesOf(RESOURCES, ITEM_ID_OF),
  actorName: 'Maria Almoxarife',
  contractors: ['GGP', 'Hidrotec Instalações'],
  locals: [
    { id: 'loc-1', name: '6º Pavimento' },
    { id: 'loc-2', name: 'Térreo' },
  ],
  ...over,
});
const request = (over: Partial<StockExitRequest> = {}): StockExitRequest => ({
  batchId: BATCH,
  movementTypeId: 2,
  lines: [{ itemId: 'i-cimento', detailId: null, trademarkId: null, quantity: 50, appropriation: { buildingUnitId: 7, sheetItemId: 321 } }],
  ...over,
});
const refuses = (over: Partial<StockExitRequest>, message: RegExp, ctx: Partial<StockExitContext> = {}) =>
  assert.throws(() => buildStockExitPayload(request(over), context(ctx)), message);

test('corpo do POST /stock-movements: um movimento por lote, no formato da especificação', () => {
  const built = buildStockExitPayload(
    request({
      lines: [
        { itemId: 'i-cimento', detailId: null, trademarkId: null, quantity: 50, appropriation: { buildingUnitId: 7, sheetItemId: 321 } },
        { itemId: 'i-colete', detailId: 2, trademarkId: null, quantity: 3, appropriation: { buildingUnitId: 4, sheetItemId: 88 } },
        { itemId: 'i-argamassa', detailId: 2, trademarkId: null, quantity: 12.3456, appropriation: null },
      ],
      contractor: 'hidrotec instalacoes',
      localId: 'loc-1',
      note: '  concretagem   da laje ',
    }),
    context(),
  );
  assert.deepEqual(built.body, {
    documentId: 'REQ',
    movementDate: '2026-11-30',
    movementTypeId: 2,
    costCenterId: 32,
    notes:
      'Obra 360 · saída bipada por Maria Almoxarife · retirado por Hidrotec Instalações · local 6º Pavimento · concretagem da laje · lote 3f0e6c1a',
    items: [
      {
        resourceId: 130,
        quantity: 50,
        unitOfMeasure: 'kg',
        buildingAppropriations: [{ buildingUnitId: 7, sheetItemId: 321, percentage: 100 }],
      },
      {
        resourceId: 469,
        detailId: 2,
        quantity: 3,
        unitOfMeasure: 'un',
        buildingAppropriations: [{ buildingUnitId: 4, sheetItemId: 88, percentage: 100 }],
      },
      // Sem apropriação, o campo não vai (obra que apropria no nível da obra).
      { resourceId: 117, detailId: 2, quantity: 12.346, unitOfMeasure: 'kg' },
    ],
  });
  // O número do movimento é do Sienge, e a saída não leva preço.
  const sent = JSON.stringify(built.body);
  assert.ok(!sent.includes('movementNumber') && !sent.includes('unitPrice') && !sent.includes('trademarkId'));
  assert.deepEqual(
    [built.type.label, built.contractor, built.localId, built.note],
    ['Consumo', 'Hidrotec Instalações', 'loc-1', 'concretagem da laje'],
  );
  assert.deepEqual(built.warnings, []);
  // O registro do envio guarda o nome de cada insumo.
  assert.deepEqual(
    built.lines.map(line => [line.itemId, line.name.slice(0, 6), line.resourceId, line.detailId, line.quantity, line.unit]),
    [
      ['i-cimento', 'Ciment', 130, null, 50, 'kg'],
      ['i-colete', 'Colete', 469, 2, 3, 'un'],
      ['i-argamassa', 'Argama', 117, 2, 12.346, 'kg'],
    ],
  );
});

test('corpo: o mínimo, sem empreiteiro, local nem observação', () => {
  const built = buildStockExitPayload(request(), context());
  assert.equal(built.body.notes, 'Obra 360 · saída bipada por Maria Almoxarife · lote 3f0e6c1a');
  assert.deepEqual([built.contractor, built.localId, built.note], ['', null, '']);
});

test('quantidade acima do saldo lido não bloqueia: vira aviso, e o Sienge decide', () => {
  const built = buildStockExitPayload(
    request({ lines: [{ itemId: 'i-colete', detailId: 2, trademarkId: null, quantity: 16, appropriation: null }] }),
    context(),
  );
  assert.equal(built.body.items[0].quantity, 16);
  assert.deepEqual(built.warnings, [
    'Colete de Segurança Refletivo 4 Bolsos Amarelo: quantidade 16 acima do saldo lido no Sienge (15 un).',
  ]);
});

test('recusas antes de chamar o Sienge', () => {
  const line = (over: Partial<StockExitRequest['lines'][number]>) => ({
    itemId: 'i-cimento',
    detailId: null,
    trademarkId: null,
    quantity: 1,
    appropriation: null,
    ...over,
  });
  refuses({ lines: [] }, /Bipe pelo menos um insumo/);
  refuses({ lines: Array.from({ length: STOCK_LIMITS.lines + 1 }, () => line({})) }, /até 200 insumos/);
  refuses({ movementTypeId: 1 }, /não está entre os tipos de movimento de saída desta obra/);
  refuses({ contractor: 'Empreiteira de fora' }, /não está no cadastro da obra/);
  refuses({ localId: 'loc-9' }, /Local não encontrado/);
  refuses({ note: 'x'.repeat(STOCK_LIMITS.text + 1) }, /Observação: até 200/);
  refuses({ lines: [line({ itemId: 'i-sumiu' })] }, /Insumo não encontrado/);
  refuses({ lines: [line({ itemId: 'i-velho' })] }, /Insumo inativo está inativo/);
  refuses({ lines: [line({ itemId: 'i-mao' })] }, /não é um insumo do Sienge/);
  refuses({ lines: [line({}), line({ quantity: 2 })] }, /aparece duas vezes/);
  refuses({ lines: [line({ quantity: 0 })] }, /maior que zero/);
  refuses({ lines: [line({ quantity: STOCK_LIMITS.quantity + 1 })] }, /alta demais/);
  // Sem linha de saldo na leitura: o Obra 360 não sabe a unidade nem o detalhe, e não envia.
  refuses({ lines: [line({ itemId: 'i-zerado' })] }, /Areia média não tem saldo no Sienge na última leitura\. Atualize/);
  refuses({ lines: [line({ itemId: 'i-colete' })] }, /não tem saldo no Sienge na última leitura\. Atualize/);
  refuses({ lines: [line({ itemId: 'i-colete', detailId: 3 })] }, /para o detalhe ou a marca escolhidos/);
  // O mesmo insumo em dois detalhes é aceito: são duas linhas do estoque.
  const two = buildStockExitPayload(
    request({ lines: [line({ itemId: 'i-colete', detailId: 1 }), line({ itemId: 'i-colete', detailId: 2 })] }),
    context(),
  );
  assert.deepEqual(
    two.body.items.map(item => item.detailId),
    [1, 2],
  );
});

test('observações do movimento: identificam o Obra 360 e cabem no limite', () => {
  const notes = stockExitNotes({ actorName: '', contractor: 'GGP', local: '', note: 'y'.repeat(900), batchId: BATCH });
  assert.ok(notes.startsWith('Obra 360 · saída bipada por usuário do Obra 360 · retirado por GGP · yyy'));
  assert.equal(notes.length, STOCK_EXIT_NOTES_MAX);
});

test('recusa do Sienge: o texto dele, com a orientação quando fala de apropriação', () => {
  assert.equal(
    stockExitRefusalMessage('Quantidade indisponível em estoque.'),
    'O Sienge recusou a saída: Quantidade indisponível em estoque. Nada foi lançado: corrija e registre de novo.',
  );
  const level = stockExitRefusalMessage('Não é permitido informar apropriações para obra com nível de apropriação "obra".');
  assert.match(level, /^O Sienge recusou a saída: Não é permitido informar apropriações/);
  assert.match(level, /Nada foi lançado\. Se esta obra apropria no nível da obra.*escolha "Sem apropriação" em cada insumo/);
  assert.match(stockExitRefusalMessage(''), /^O Sienge recusou a gravação\. Nada foi lançado/);
  assert.match(stockExitRefusalMessage('O Sienge recusou a gravação.'), /^O Sienge recusou a gravação\. Nada foi lançado/);
});

// ─── Apropriação ────────────────────────────────────────────────────────────────

/** Itens de `GET /building-cost-estimations/32/sheets/7/items`: o `id` vem como texto. Valores inventados. */
const SHEET_ITEMS = [
  { id: '300', wbsCode: '03', workItemId: null, description: 'ESTRUTURA', totalPrice: null },
  { id: '301', wbsCode: '03.001', workItemId: null, description: 'FUNDAÇÃO - Materiais', totalPrice: null },
  { id: '321', wbsCode: '03.001.014', workItemId: 81950, description: 'Cimento CP II', unitOfMeasure: 'kg', quantity: 10, totalPrice: 100 },
  { id: '348', wbsCode: '03.001.023', workItemId: 81976, description: 'Desmoldante', unitOfMeasure: 'l', quantity: 1, totalPrice: 10 },
  { wbsCode: '03.001.030', workItemId: 81999, description: 'Sem id na resposta', unitOfMeasure: 'un', quantity: 1, totalPrice: 5 },
];
const SHEET = { id: 7, description: 'EDIFICAÇÃO' };

test('orçamento: a linha carrega o id numérico do item, que a apropriação exige', () => {
  const { lines } = normalizeSheetItems(SHEET, SHEET_ITEMS);
  assert.deepEqual(
    lines.map(line => [line.wbsCode, line.itemId]),
    [
      ['03.001.014', 321],
      ['03.001.023', 348],
      ['03.001.030', undefined],
    ],
  );
  assert.ok(!('itemId' in lines[2]), 'sem id na resposta, o campo não existe (a visão Custos não muda)');
});

test('itens do orçamento para apropriar: só os que têm id, sem valor em reais; busca por código ou descrição', () => {
  const { summary, lines } = normalizeSheetItems(SHEET, SHEET_ITEMS);
  const options = appropriationOptions({ sheets: [summary], lines });
  assert.deepEqual(options, [
    {
      buildingUnitId: 7,
      sheetItemId: 321,
      code: '03.001.014',
      description: 'FUNDAÇÃO - Materiais › Cimento CP II',
      unitName: 'EDIFICAÇÃO',
    },
    { buildingUnitId: 7, sheetItemId: 348, code: '03.001.023', description: 'FUNDAÇÃO - Materiais › Desmoldante', unitName: 'EDIFICAÇÃO' },
  ]);
  assert.ok(!JSON.stringify(options).includes('amount'));
  assert.equal(appropriationLabel(options[0]), '03.001.014 · FUNDAÇÃO - Materiais › Cimento CP II (EDIFICAÇÃO)');

  const ids = (q: string, limit?: number) => searchAppropriationOptions(options, q, limit).options.map(option => option.sheetItemId);
  assert.deepEqual(ids('cimento'), [321]);
  assert.deepEqual(ids('FUNDACAO desmol'), [348], 'todas as palavras, sem acento nem caixa');
  assert.deepEqual(ids('03.001.023'), [348]);
  assert.deepEqual(ids('edificacao'), [321, 348], 'o nome da unidade construtiva também casa');
  assert.deepEqual(ids('   '), []);
  assert.deepEqual(searchAppropriationOptions(options, 'materiais', 1), { options: [options[0]], total: 2 });
  // Quem começa pelo código digitado vem antes de quem só o cita.
  const cited = [{ ...options[1], code: '09.001', description: 'ver 03.001' }, options[0]];
  assert.deepEqual(
    searchAppropriationOptions(cited, '03.001').options.map(option => option.sheetItemId),
    [321, 348],
  );
});

test('sugestão: onde o saldo do insumo está apropriado, da maior quantidade para a menor', () => {
  // Resposta real de GET /stock-inventories/32/items/130/building-appropriation.
  const real = [{ buildingUnitId: 7, sheetItemId: 321, costEstimationItemReference: '03.001.001.014', quantity: 1900.0 }];
  assert.deepEqual(normalizeStockAppropriations(real), [{ buildingUnitId: 7, sheetItemId: 321, code: '03.001.001.014', quantity: 1900 }]);
  const many = normalizeStockAppropriations([
    { buildingUnitId: 7, sheetItemId: 10, costEstimationItemReference: '01', quantity: 5 },
    { buildingUnitId: 7, sheetItemId: 20, costEstimationItemReference: '02', quantity: 30 },
    { buildingUnitId: 7, sheetItemId: 10, costEstimationItemReference: '01', quantity: 40 },
    { buildingUnitId: 0, sheetItemId: 1 },
    { buildingUnitId: 7 },
    null,
  ]);
  assert.deepEqual(
    many.map(entry => [entry.sheetItemId, entry.quantity]),
    [
      [10, 45],
      [20, 30],
    ],
  );
  assert.deepEqual(normalizeStockAppropriations([]), []);

  // Sem o orçamento lido, só o código; com ele, a descrição e a unidade construtiva.
  const bare = describeAppropriations(normalizeStockAppropriations(real), null);
  assert.deepEqual(bare, [{ buildingUnitId: 7, sheetItemId: 321, code: '03.001.001.014', description: '', unitName: '' }]);
  assert.equal(appropriationLabel(bare[0]), '03.001.001.014 (unidade construtiva 7)');
  const { summary, lines } = normalizeSheetItems(SHEET, SHEET_ITEMS);
  const options = appropriationOptions({ sheets: [summary], lines });
  assert.deepEqual(describeAppropriations(normalizeStockAppropriations(real), options), [options[0]]);
  const unknown = describeAppropriations([{ buildingUnitId: 7, sheetItemId: 999, code: '99' }], options);
  assert.deepEqual(unknown, [{ buildingUnitId: 7, sheetItemId: 999, code: '99', description: '', unitName: 'EDIFICAÇÃO' }]);
});

// ─── Registro do envio ──────────────────────────────────────────────────────────

test('registro do envio: vai e volta do banco sem perder nada', () => {
  const built = buildStockExitPayload(request({ contractor: 'GGP', localId: 'loc-2', note: 'obs' }), context());
  const record: StockExitRecord = {
    batchId: BATCH,
    workId: 'w-1',
    costCenterId: 32,
    movementTypeId: built.type.id,
    movementTypeLabel: built.type.label,
    documentId: built.type.documentId,
    movementDate: built.body.movementDate,
    status: 'sending',
    contractor: built.contractor,
    localId: built.localId,
    note: built.note,
    payload: built.body,
    lines: built.lines,
    siengeStatus: null,
    error: '',
    createdBy: 'u-1',
    createdAt: '2026-11-30T15:00:00.000Z',
    updatedAt: '2026-11-30T15:00:00.000Z',
  };
  const row = stockExitToRow(record);
  assert.deepEqual([row.batch_id, row.cost_center_id, row.document_id, row.status, row.local_id], [BATCH, 32, 'REQ', 'sending', 'loc-2']);
  assert.deepEqual(
    stockExitFromRow({ ...row, created_at: '2026-11-30T15:00:00+00:00', updated_at: '2026-11-30T15:00:00.000000+00:00' }),
    record,
  );
});
