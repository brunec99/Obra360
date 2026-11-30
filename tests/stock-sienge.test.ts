import test from 'node:test';
import assert from 'node:assert/strict';
import { STOCK_LIMITS, stockKey, type StockCode, type StockItem } from '../src/domain/stock';
import {
  normalizeStockResources,
  planSiengeStockImport,
  STOCK_RESOURCES_MIN_INTERVAL_MS,
  StockResourceCache,
  type SiengeStockResource,
} from '../src/infrastructure/integrations/sienge/stock-resources';
import { itemDeConsumo, novoContador } from '../src/infrastructure/integrations/sienge/consumo';

/** Aba 2.5, Estoque (30/11/2026): importação dos insumos do Sienge para o cadastro — o que entra da
 * resposta do Sienge, o que a importação grava e a janela de 60 minutos entre leituras. Nada de rede. */

const NOW = '2026-11-30T15:00:00.000Z';
const EARLIER = '2026-11-02T15:00:00.000Z';
const context = () => {
  let seq = 0;
  return { actorId: 'admin-1', now: NOW, newId: () => `novo-${++seq}` };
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
const code = (value: string, itemId: string): StockCode => ({ code: value, itemId, createdBy: 'u-0', createdAt: EARLIER });
const resource = (
  siengeCode: string,
  name: string,
  unit = 'un',
  barcode: string | null = null,
  resourceId: number | null = null,
): SiengeStockResource => ({
  siengeCode,
  resourceId,
  name,
  unit,
  barcode,
});

test('resposta do Sienge: só material com código e descrição; texto limpo e nos limites do cadastro', () => {
  const resources = normalizeStockResources([
    {
      id: 1001,
      description: '  Cimento   Portland CP-II ',
      unitOfMeasure: ' kg ',
      category: 'MATERIAL',
      resourceCode: ' M1354 ',
      barcode: ' 7613033 174728 ',
      details: [{ id: 1, description: 'CP-320' }],
      trademarks: [],
    },
    { id: 1002, description: 'Pedreiro', unitOfMeasure: 'h', category: 'LABOR', resourceCode: 'L01' },
    { id: 1003, description: 'Betoneira', unitOfMeasure: 'h', category: 'EQUIPMENT', resourceCode: 'E01' },
    { id: 1004, description: 'Areia média', unitOfMeasure: 'm3', category: 'MATERIAL', resourceCode: '' },
    { id: 1005, description: 'Brita 1', unitOfMeasure: 'm3', category: 'MATERIAL' },
    { id: 1006, description: '   ', unitOfMeasure: 'un', category: 'MATERIAL', resourceCode: 'M9' },
    { id: 1007, description: 'Cimento repetido', unitOfMeasure: 'sc', category: 'MATERIAL', resourceCode: 'M1354' },
    { id: 1008, description: 'Prego 18x27', category: 'MATERIAL', resourceCode: 'M2', barcode: null },
    { id: 1009, description: 'x'.repeat(200), unitOfMeasure: 'unidade de medida longa', category: 'MATERIAL', resourceCode: 2001 },
    {
      id: 1010,
      description: 'Tinta',
      unitOfMeasure: 'l',
      category: 'MATERIAL',
      resourceCode: 'M3',
      barcode: '9'.repeat(STOCK_LIMITS.code + 1),
    },
    null,
    'texto solto',
  ]);
  assert.deepEqual(resources, [
    { siengeCode: 'M1354', resourceId: 1001, name: 'Cimento Portland CP-II', unit: 'kg', barcode: '7613033174728' },
    { siengeCode: 'M2', resourceId: 1008, name: 'Prego 18x27', unit: 'un', barcode: null },
    { siengeCode: '2001', resourceId: 1009, name: 'x'.repeat(STOCK_LIMITS.name), unit: 'unidade de m', barcode: null },
    { siengeCode: 'M3', resourceId: 1010, name: 'Tinta', unit: 'l', barcode: null },
  ]);
  assert.ok(resources.every(r => r.unit.length <= STOCK_LIMITS.unit && r.name.length <= STOCK_LIMITS.name));
  assert.deepEqual(normalizeStockResources([]), []);
});

test('importação: insumo novo entra pelo código do Sienge, com o código de barras que não tem dono', () => {
  const plan = planSiengeStockImport(
    [resource('M1', 'Cimento CP-II', 'kg', '789001'), resource('M2', 'Areia média', 'm3', '789002'), resource('M3', 'Brita 1', 'm3')],
    { items: [item('outro', 'Tinta acrílica')], codes: [code('789002', 'outro')] },
    context(),
  );
  assert.deepEqual(plan.insert, [
    item('novo-1', 'Cimento CP-II', { unit: 'kg', siengeCode: 'M1', createdBy: 'admin-1', createdAt: NOW, updatedAt: NOW }),
    item('novo-2', 'Areia média', { unit: 'm3', siengeCode: 'M2', createdBy: 'admin-1', createdAt: NOW, updatedAt: NOW }),
    item('novo-3', 'Brita 1', { unit: 'm3', siengeCode: 'M3', createdBy: 'admin-1', createdAt: NOW, updatedAt: NOW }),
  ]);
  assert.deepEqual(plan.codes, [{ code: '789001', itemId: 'novo-1', createdBy: 'admin-1', createdAt: NOW }], 'o 789002 já é da tinta');
  assert.deepEqual([plan.imported, plan.updated, plan.total, plan.update], [3, 0, 3, []]);
});

test('importação: quem já tem o código é atualizado no nome e na unidade; o resto fica como o admin deixou', () => {
  const cimento = item('i-cim', 'Cimento CP II', { unit: 'sc', category: 'Aglomerantes', siengeCode: 'M1', active: false });
  const areia = item('i-are', 'Areia média', { unit: 'm3', siengeCode: 'M2' });
  const plan = planSiengeStockImport(
    [resource('M1', 'Cimento CP-II 50kg', 'kg', '789001'), resource('M2', 'Areia média', 'm3')],
    { items: [cimento, areia], codes: [] },
    context(),
  );
  assert.deepEqual(plan.update, [{ ...cimento, name: 'Cimento CP-II 50kg', unit: 'kg', updatedAt: NOW }]);
  assert.equal(plan.update[0].active, false, 'inativo continua inativo');
  assert.equal(plan.update[0].category, 'Aglomerantes');
  assert.deepEqual(plan.insert, []);
  assert.deepEqual(
    plan.codes,
    [{ code: '789001', itemId: 'i-cim', createdBy: 'admin-1', createdAt: NOW }],
    'o código de barras vai para o insumo que já existe',
  );
  assert.deepEqual([plan.imported, plan.updated, plan.total], [0, 1, 2], 'a areia não mudou: não conta como atualizada');

  // Rodar de novo com o cadastro já atualizado não grava nada.
  const again = planSiengeStockImport(
    [resource('M1', 'Cimento CP-II 50kg', 'kg', '789001'), resource('M2', 'Areia média', 'm3')],
    { items: [plan.update[0], areia], codes: plan.codes },
    context(),
  );
  assert.deepEqual([again.insert, again.update, again.codes, again.imported, again.updated, again.total], [[], [], [], 0, 0, 2]);
});

test('importação: nome que já é de outro insumo ganha o código no fim, em vez de falhar', () => {
  const manual = item('i-man', 'Cimento CP-II', { unit: 'saco' });
  const plan = planSiengeStockImport(
    [resource('M1', 'CIMENTO cp-ii', 'kg'), resource('M7', 'Cimento CP-II', 'sc'), resource('M8', 'Prego'), resource('M9', 'prego')],
    { items: [manual], codes: [] },
    context(),
  );
  assert.deepEqual(
    plan.insert.map(i => [i.siengeCode, i.name]),
    [
      ['M1', 'CIMENTO cp-ii (M1)'],
      ['M7', 'Cimento CP-II (M7)'],
      ['M8', 'Prego'],
      ['M9', 'prego (M9)'],
    ],
    'colide com o insumo da bipagem e com outro insumo do mesmo lote',
  );
  assert.equal(new Set(plan.insert.map(i => stockKey(i.name))).size, 4, 'nenhuma chave de nome repetida');

  // De novo, com tudo gravado: o nome com código é o mesmo, então nada muda.
  const again = planSiengeStockImport(
    [resource('M1', 'CIMENTO cp-ii', 'kg'), resource('M7', 'Cimento CP-II', 'sc'), resource('M8', 'Prego'), resource('M9', 'prego')],
    { items: [manual, ...plan.insert], codes: [] },
    context(),
  );
  assert.deepEqual([again.imported, again.updated], [0, 0]);

  // O nome longo é cortado para o código caber no limite do cadastro.
  const long = 'y'.repeat(STOCK_LIMITS.name);
  const cut = planSiengeStockImport([resource('M100', long)], { items: [item('i-long', long)], codes: [] }, context());
  assert.equal(cut.insert[0].name.length, STOCK_LIMITS.name);
  assert.ok(cut.insert[0].name.endsWith(' (M100)'));

  // Até o nome com o código já existe: o insumo fica de fora e o resto entra.
  const skipped = planSiengeStockImport(
    [resource('M1', 'Cimento CP-II'), resource('M2', 'Areia')],
    { items: [manual, item('i-x', 'cimento cp-ii (m1)')], codes: [] },
    context(),
  );
  assert.deepEqual(
    skipped.insert.map(i => i.name),
    ['Areia'],
  );
  assert.deepEqual([skipped.imported, skipped.total], [1, 2]);
});

test('importação: renomear no Sienge libera o nome antigo; código de barras repetido no lote tem um dono só', () => {
  const a = item('i-a', 'Tubo PVC 100', { siengeCode: 'M1' });
  const plan = planSiengeStockImport(
    [resource('M1', 'Tubo PVC 100 mm', 'un', '789'), resource('M2', 'Tubo PVC 100', 'un', '789')],
    { items: [a], codes: [] },
    context(),
  );
  assert.deepEqual(
    plan.update.map(i => i.name),
    ['Tubo PVC 100 mm'],
  );
  assert.deepEqual(
    plan.insert.map(i => [i.siengeCode, i.name]),
    [['M2', 'Tubo PVC 100']],
    'o nome que o M1 deixou fica livre para o M2',
  );
  assert.deepEqual(
    plan.codes.map(c => [c.code, c.itemId]),
    [['789', 'i-a']],
  );
});

test('importação: grava o id do insumo no Sienge, que liga o cadastro à linha do estoque (migração 0062)', () => {
  // Importado antes da 0062: tem o código do orçamento e ainda não tem o id.
  const cimento = item('i-cim', 'Cimento CP-II', { unit: 'kg', siengeCode: 'M1' });
  const plan = planSiengeStockImport(
    [resource('M1', 'Cimento CP-II', 'kg', null, 1001), resource('M2', 'Areia média', 'm3', null, 1002)],
    { items: [cimento], codes: [] },
    context(),
  );
  assert.deepEqual(plan.update, [{ ...cimento, siengeResourceId: 1001, updatedAt: NOW }], 'só o id mudou, e já conta como atualizado');
  assert.deepEqual(
    plan.insert.map(i => [i.id, i.siengeCode, i.siengeResourceId]),
    [['novo-1', 'M2', 1002]],
  );
  // De novo, com tudo gravado: nada a fazer.
  const again = planSiengeStockImport(
    [resource('M1', 'Cimento CP-II', 'kg', null, 1001)],
    { items: [{ ...cimento, siengeResourceId: 1001 }], codes: [] },
    context(),
  );
  assert.deepEqual([again.insert, again.update], [[], []]);
});

test('importação: o insumo que a leitura da posição criou pelo id recebe o código do orçamento, sem nascer um segundo', () => {
  const daPosicao = item('i-pos', 'CIMENTO PORTLAND', { unit: 'kg', siengeResourceId: 1001 });
  const plan = planSiengeStockImport(
    [resource('M1', 'Cimento Portland CP-II', 'kg', '789001', 1001)],
    { items: [daPosicao], codes: [] },
    context(),
  );
  assert.deepEqual(plan.insert, []);
  assert.deepEqual(plan.update, [{ ...daPosicao, name: 'Cimento Portland CP-II', siengeCode: 'M1', updatedAt: NOW }]);
  assert.deepEqual(
    plan.codes.map(c => [c.code, c.itemId]),
    [['789001', 'i-pos']],
  );
});

test('importação: id que já é de outro insumo com outro código fica onde está (ele é único no cadastro)', () => {
  const dono = item('i-dono', 'Cimento a granel', { siengeCode: 'M9', siengeResourceId: 1001 });
  const plan = planSiengeStockImport([resource('M1', 'Cimento CP-II', 'kg', null, 1001)], { items: [dono], codes: [] }, context());
  assert.deepEqual(
    plan.insert.map(i => [i.siengeCode, i.siengeResourceId]),
    [['M1', null]],
  );
  assert.deepEqual(plan.update, []);
});

test('janela de 60 minutos: dentro dela o Sienge não é lido de novo e a resposta diz quando pode', async () => {
  let clock = Date.parse(NOW);
  let reads = 0;
  const cache = new StockResourceCache(
    async buildingId => {
      reads += 1;
      return [resource(`M${buildingId}-${reads}`, 'Cimento')];
    },
    () => clock,
  );
  assert.equal(STOCK_RESOURCES_MIN_INTERVAL_MS, 3_600_000);

  const first = await cache.get(32);
  assert.deepEqual([first.fresh, first.resources[0].siengeCode, first.nextReadAt], [true, 'M32-1', '2026-11-30T16:00:00.000Z']);

  clock += 59 * 60_000;
  const refused = await cache.get(32);
  assert.deepEqual([refused.fresh, refused.resources[0].siengeCode, refused.nextReadAt], [false, 'M32-1', '2026-11-30T16:00:00.000Z']);
  assert.equal(reads, 1, 'a recusa devolve a última leitura');

  // A janela é por empreendimento.
  assert.equal((await cache.get(40)).fresh, true);
  assert.equal(reads, 2);

  clock += 60_000;
  const second = await cache.get(32);
  assert.deepEqual([second.fresh, second.resources[0].siengeCode, second.nextReadAt], [true, 'M32-3', '2026-11-30T17:00:00.000Z']);
});

test('janela: dois pedidos ao mesmo tempo viram uma leitura só; erro não fica guardado', async () => {
  let reads = 0;
  let fail = true;
  const cache = new StockResourceCache(async () => {
    reads += 1;
    await new Promise(resolve => setTimeout(resolve, 5));
    if (fail) throw new Error('Sienge fora');
    return [resource('M1', 'Cimento')];
  });
  await assert.rejects(cache.get(32), /Sienge fora/);
  fail = false;
  const [a, b] = await Promise.all([cache.get(32), cache.get(32)]);
  assert.equal(reads, 2, 'uma leitura que falhou e uma que serviu aos dois pedidos');
  assert.deepEqual([a.fresh, b.fresh, a.resources, b.resources.length], [true, true, [resource('M1', 'Cimento')], 1]);
});

test('consumo: as chamadas da importação contam na origem estoque', () => {
  const contador = novoContador('estoque');
  for (let i = 0; i < 26; i++) contador.conta();
  const sent = itemDeConsumo(contador, new Date(NOW), 'abc12345');
  assert.deepEqual([sent.origem, sent.requisicoes, sent.chave], ['estoque', 26, 'obra360:sienge:estoque:2026-11-30T12.abc12345']);
});
