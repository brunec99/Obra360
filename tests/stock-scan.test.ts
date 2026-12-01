import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addScan,
  applyScanAppropriationToAll,
  buildScanRequest,
  classifyScanText,
  emptyScanBatch,
  parseScanNumber,
  removeScanLine,
  scanCodeLabel,
  scanLineProblem,
  scanNumberText,
  scanOverdraw,
  scanQuantity,
  scanStockLine,
  setScanAppropriation,
  setScanLineKey,
  setScanQuantity,
  stepScanQuantity,
  stockLinesOf,
  suggestScanAppropriation,
  type ScanBatch,
  type ScanLine,
} from '../src/modules/estoque/scan-model';
import { parseStockExitRequest, stockExitLineKey, type StockAppropriationOption, type StockExitLine } from '../src/domain/stock-exit';
import { STOCK_LIMITS } from '../src/domain/stock';

/** O lote de SAÍDA em montagem na tela de bipar. A saída é lançada no Sienge; aqui só o modelo puro. */

const CIMENTO = 'item-cimento';
const COLETE = 'item-colete';
const LUVA = 'item-luva';
const BATCH = 'lote-0001-aaaa';
const quantities = (batch: ScanBatch) => batch.lines.map(line => `${line.itemId}=${line.quantity}`);
const stockLine = (itemId: string, quantity: number, over: Partial<StockExitLine> = {}): StockExitLine => ({
  itemId,
  detailId: null,
  trademarkId: null,
  label: '',
  quantity,
  unit: 'un',
  ...over,
});
/** A posição lida: cimento numa linha só; colete em dois detalhes; a luva não tem saldo. */
const STOCK: StockExitLine[] = [
  stockLine(CIMENTO, 1900, { unit: 'kg' }),
  stockLine(COLETE, 19, { detailId: 1, label: 'Tamanho G' }),
  stockLine(COLETE, 15, { detailId: 2, label: 'Tamanho EG' }),
];
const ITEM_321: StockAppropriationOption = {
  buildingUnitId: 7,
  sheetItemId: 321,
  code: '03.001.001.014',
  description: 'Cimento',
  unitName: 'EDIFICAÇÃO',
};
const ITEM_900: StockAppropriationOption = { buildingUnitId: 4, sheetItemId: 900, code: '01.002', description: 'EPI', unitName: 'EQUIPE' };
const empty = () => emptyScanBatch(BATCH, 2);
const scan = (batch: ScanBatch, itemId: string, code = '') => addScan(batch, itemId, code, stockLinesOf(STOCK, itemId));

test('bipada cria a linha com 1, soma 1 na repetição e leva a última para o alto', () => {
  let batch = empty();
  batch = scan(batch, CIMENTO, '7890000000017');
  batch = scan(batch, COLETE, '7890000000024');
  assert.deepEqual(quantities(batch), [`${COLETE}=1`, `${CIMENTO}=1`]);
  batch = scan(batch, CIMENTO, '7890000000017');
  batch = scan(batch, CIMENTO, '7890000000017');
  assert.deepEqual(quantities(batch), [`${CIMENTO}=3`, `${COLETE}=1`]);
  assert.deepEqual([batch.batchId, batch.typeId, batch.lines.length], [BATCH, 2, 2]);
});

test('bipada soma sobre a quantidade digitada, inclusive decimal, e conta campo apagado como zero', () => {
  let batch = scan(empty(), CIMENTO);
  batch = setScanQuantity(batch, CIMENTO, '2,5');
  batch = scan(batch, CIMENTO);
  assert.equal(batch.lines[0].quantity, '3,5');
  batch = setScanQuantity(batch, CIMENTO, '');
  batch = scan(batch, CIMENTO);
  assert.equal(batch.lines[0].quantity, '1');
});

test('linha do estoque: com uma só vai automática; com mais de uma a pessoa escolhe; sem saldo fica sem', () => {
  let batch = scan(scan(scan(empty(), CIMENTO), COLETE), LUVA);
  const of = (itemId: string) => batch.lines.find(line => line.itemId === itemId)!;
  assert.equal(of(CIMENTO).lineKey, stockExitLineKey({ detailId: null, trademarkId: null }));
  assert.equal(of(COLETE).lineKey, null, 'dois detalhes com saldo: escolher');
  assert.equal(of(LUVA).lineKey, null);
  assert.match(scanLineProblem(of(COLETE), stockLinesOf(STOCK, COLETE)) ?? '', /detalhe ou marca/);
  assert.match(scanLineProblem(of(LUVA), stockLinesOf(STOCK, LUVA)) ?? '', /Sem saldo no Sienge/);

  batch = setScanLineKey(batch, COLETE, stockExitLineKey({ detailId: 2, trademarkId: null }));
  assert.equal(scanStockLine(of(COLETE), stockLinesOf(STOCK, COLETE))?.label, 'Tamanho EG');
  // Bipar de novo não desfaz a escolha.
  batch = scan(batch, COLETE);
  assert.equal(of(COLETE).lineKey, '2|');
  // Linha zerada não conta como linha com saldo.
  assert.deepEqual(stockLinesOf([...STOCK, stockLine(LUVA, 0)], LUVA), []);
});

test('apropriação: a sugestão não troca uma escolha; "aplicar a todos" copia a de um insumo', () => {
  let batch = scan(scan(empty(), CIMENTO), COLETE);
  const of = (itemId: string) => batch.lines.find(line => line.itemId === itemId)!;
  assert.equal(of(CIMENTO).appropriation, undefined);
  assert.match(scanLineProblem(of(CIMENTO), stockLinesOf(STOCK, CIMENTO)) ?? '', /apropriação/);

  batch = suggestScanAppropriation(batch, CIMENTO, ITEM_321);
  assert.equal(of(CIMENTO).appropriation, ITEM_321);
  batch = suggestScanAppropriation(batch, CIMENTO, ITEM_900);
  assert.equal(of(CIMENTO).appropriation, ITEM_321, 'a sugestão só entra onde ainda não há decisão');
  batch = setScanAppropriation(batch, COLETE, null);
  batch = suggestScanAppropriation(batch, COLETE, ITEM_900);
  assert.equal(of(COLETE).appropriation, null, '"sem apropriação" é uma decisão');
  assert.equal(suggestScanAppropriation(batch, 'fora-do-lote', ITEM_900), batch);

  batch = applyScanAppropriationToAll(batch, CIMENTO);
  assert.deepEqual(
    batch.lines.map(line => line.appropriation),
    [ITEM_321, ITEM_321],
  );
  // Insumo ainda sem decisão não tem o que aplicar.
  const undecided = scan(batch, LUVA);
  assert.equal(applyScanAppropriationToAll(undecided, LUVA), undecided);
});

test('as funções não alteram o lote recebido', () => {
  const batch = scan(empty(), CIMENTO);
  const frozen = JSON.stringify(batch);
  scan(batch, CIMENTO);
  setScanQuantity(batch, CIMENTO, '9');
  stepScanQuantity(batch, CIMENTO, 1);
  removeScanLine(batch, CIMENTO);
  setScanLineKey(batch, CIMENTO, null);
  setScanAppropriation(batch, CIMENTO, ITEM_321);
  applyScanAppropriationToAll(batch, CIMENTO);
  assert.equal(JSON.stringify(batch), frozen);
});

test('número digitado: vírgula decimal, ponto de milhar, ponto decimal e lixo', () => {
  assert.equal(parseScanNumber('2,5'), 2.5);
  assert.equal(parseScanNumber(' 40 '), 40);
  assert.equal(parseScanNumber('1.234,5'), 1234.5);
  assert.equal(parseScanNumber('1.500'), 1500);
  assert.equal(parseScanNumber('2.5'), 2.5);
  assert.equal(parseScanNumber('0,75'), 0.75);
  assert.equal(parseScanNumber(',5'), 0.5);
  assert.equal(parseScanNumber('R$ 38,90'), 38.9);
  assert.equal(parseScanNumber(''), null);
  assert.equal(parseScanNumber('abc'), null);
  assert.equal(parseScanNumber('1,2,3'), null);
  assert.equal(parseScanNumber('-3'), null);
  assert.equal(parseScanNumber(','), null);
  assert.equal(scanNumberText(2.5), '2,5');
  assert.equal(scanNumberText(1500), '1500');
});

const line = (over: Partial<ScanLine> = {}): ScanLine => ({
  itemId: CIMENTO,
  quantity: '2',
  code: '',
  lineKey: '|',
  appropriation: ITEM_321,
  ...over,
});

test('quantidade da linha: arredonda em 3 casas e recusa zero', () => {
  assert.equal(scanQuantity(line({ quantity: '2,5' })), 2.5);
  assert.equal(scanQuantity(line({ quantity: '1,23456' })), 1.235);
  assert.equal(scanQuantity(line({ quantity: '0' })), null);
  assert.equal(scanQuantity(line({ quantity: '0,0001' })), null);
  assert.equal(scanQuantity(line({ quantity: '' })), null);
});

test('campo de quantidade só aceita algarismos, vírgula e ponto', () => {
  const batch = setScanQuantity(scan(empty(), CIMENTO), CIMENTO, ' 1a2,5kg ');
  assert.equal(batch.lines[0].quantity, '12,5');
});

test('botões − e +: somam e tiram 1 sem chegar a zero; não mudam a ordem; tirar remove só a linha pedida', () => {
  let batch = scan(scan(empty(), CIMENTO), COLETE);
  batch = stepScanQuantity(batch, CIMENTO, 1);
  batch = stepScanQuantity(batch, CIMENTO, 1);
  assert.deepEqual(quantities(batch), [`${COLETE}=1`, `${CIMENTO}=3`]);
  batch = stepScanQuantity(batch, COLETE, -1);
  assert.deepEqual(quantities(batch), [`${COLETE}=1`, `${CIMENTO}=3`], 'não chega a zero');
  assert.equal(stepScanQuantity(batch, 'fora', 1), batch);
  assert.deepEqual(quantities(removeScanLine(batch, COLETE)), [`${CIMENTO}=3`]);
});

test('problema da linha, na ordem: quantidade, saldo no Sienge, detalhe, apropriação', () => {
  const own = stockLinesOf(STOCK, CIMENTO);
  assert.equal(scanLineProblem(line(), own), null);
  assert.equal(scanLineProblem(line({ appropriation: null }), own), null, 'sem apropriação por escolha passa');
  assert.match(scanLineProblem(line({ quantity: '' }), own) ?? '', /quantidade maior que zero/);
  assert.match(scanLineProblem(line({ quantity: String(STOCK_LIMITS.quantity + 1) }), own) ?? '', /alta demais/);
  assert.match(scanLineProblem(line(), []) ?? '', /Sem saldo no Sienge/);
  assert.match(scanLineProblem(line({ lineKey: '9|9' }), own) ?? '', /detalhe ou marca/);
  assert.match(scanLineProblem(line({ appropriation: undefined }), own) ?? '', /apropriação/);
});

test('quantidade acima do saldo lido da linha escolhida só avisa', () => {
  const own = stockLinesOf(STOCK, COLETE);
  const colete = line({ itemId: COLETE, quantity: '16', lineKey: '2|' });
  assert.equal(scanOverdraw(colete, own), 15);
  assert.equal(scanOverdraw({ ...colete, lineKey: '1|' }, own), null, 'o tamanho G tem 19');
  assert.equal(scanOverdraw({ ...colete, lineKey: null }, own), null, 'sem linha escolhida não há saldo a comparar');
  // Não bloqueia o pedido: o Sienge é quem decide.
  assert.equal(buildScanRequest({ ...empty(), lines: [colete] }, STOCK).ok, true);
});

test('pedido de saída: linha do estoque, quantidade decimal, apropriação enxuta e os opcionais só quando há', () => {
  let batch = scan(scan(empty(), CIMENTO), COLETE);
  batch = setScanQuantity(batch, CIMENTO, '12,5');
  batch = setScanLineKey(batch, COLETE, '1|');
  batch = setScanAppropriation(batch, CIMENTO, ITEM_321);
  batch = setScanAppropriation(batch, COLETE, null);
  const bare = buildScanRequest(batch, STOCK);
  assert.ok(bare.ok);
  assert.deepEqual(bare.request, {
    batchId: BATCH,
    movementTypeId: 2,
    lines: [
      { itemId: COLETE, detailId: 1, trademarkId: null, quantity: 1, appropriation: null },
      { itemId: CIMENTO, detailId: null, trademarkId: null, quantity: 12.5, appropriation: { buildingUnitId: 7, sheetItemId: 321 } },
    ],
  });
  // O que a tela monta é o que o servidor aceita.
  assert.deepEqual(parseStockExitRequest(JSON.parse(JSON.stringify(bare.request))), bare.request);

  const full = buildScanRequest({ ...batch, contractor: 'GGP', localId: 'loc-1', note: '  laje   do 3º  ' }, STOCK);
  assert.ok(full.ok);
  assert.deepEqual([full.request.contractor, full.request.localId, full.request.note], ['GGP', 'loc-1', 'laje do 3º']);
});

test('pedido recusado: lote vazio, sem tipo, linha com problema (com o nome do insumo), limite e texto longo', () => {
  const nameOf = (itemId: string) => (itemId === COLETE ? 'Colete refletivo' : 'Cimento CP II');
  const vazio = buildScanRequest(empty(), STOCK);
  assert.ok(!vazio.ok);
  assert.match(vazio.message, /Bipe pelo menos um insumo/);

  const ready = setScanAppropriation(scan(empty(), CIMENTO), CIMENTO, ITEM_321);
  const semTipo = buildScanRequest({ ...ready, typeId: null }, STOCK);
  assert.ok(!semTipo.ok);
  assert.match(semTipo.message, /tipo de saída/);

  const semDetalhe = buildScanRequest(setScanAppropriation(scan(ready, COLETE), COLETE, ITEM_900), STOCK, nameOf);
  assert.ok(!semDetalhe.ok);
  assert.deepEqual([semDetalhe.itemId, semDetalhe.message.startsWith('Colete refletivo: Escolha de qual detalhe')], [COLETE, true]);

  const semSaldo = buildScanRequest(scan(ready, LUVA), STOCK);
  assert.ok(!semSaldo.ok);
  assert.match(semSaldo.message, /Sem saldo no Sienge/);

  const semApropriacao = buildScanRequest(scan(empty(), CIMENTO), STOCK, nameOf);
  assert.ok(!semApropriacao.ok);
  assert.match(semApropriacao.message, /^Cimento CP II: Escolha a apropriação/);

  let many = empty();
  for (let index = 0; index <= STOCK_LIMITS.lines; index += 1) many = addScan(many, `item-${index}`);
  const tooMany = buildScanRequest(many, STOCK);
  assert.ok(!tooMany.ok);
  assert.match(tooMany.message, /até 200 insumos/);

  const long = buildScanRequest({ ...ready, note: 'x'.repeat(STOCK_LIMITS.text + 1) }, STOCK);
  assert.ok(!long.ok);
  assert.match(long.message, /^Observação/);
});

test('texto digitado: código, nome ou os dois', () => {
  assert.deepEqual(classifyScanText('   '), { kind: 'empty' });
  assert.deepEqual(classifyScanText('7891234567895'), { kind: 'code', code: '7891234567895' });
  assert.deepEqual(classifyScanText(' 78912345\n'), { kind: 'code', code: '78912345' });
  assert.deepEqual(classifyScanText('o360-1a2b3c4d5e6f'), { kind: 'code', code: 'O360-1A2B3C4D5E6F' });
  assert.deepEqual(classifyScanText('cimento'), { kind: 'name', query: 'cimento' });
  assert.deepEqual(classifyScanText('  cabo   2,5 mm '), { kind: 'name', query: 'cabo 2,5 mm' });
  assert.deepEqual(classifyScanText('ação'), { kind: 'name', query: 'ação' });
  assert.deepEqual(classifyScanText('02.049.001'), { kind: 'name', query: '02.049.001' });
  assert.deepEqual(classifyScanText('cp32'), { kind: 'either', code: 'CP32', query: 'cp32' });
  assert.deepEqual(classifyScanText('ab-123'), { kind: 'either', code: 'AB-123', query: 'ab-123' });
  assert.deepEqual(classifyScanText('12345'), { kind: 'either', code: '12345', query: '12345' });
  assert.deepEqual(classifyScanText('https://exemplo.com/p/9'), {
    kind: 'either',
    code: 'HTTPS://EXEMPLO.COM/P/9',
    query: 'https://exemplo.com/p/9',
  });
});

test('coluna Código: o código lido, a etiqueta do sistema ou a escolha pelo nome', () => {
  assert.equal(scanCodeLabel('7890000000017'), '7890000000017');
  assert.equal(scanCodeLabel('O360-1A2B3C4D5E6F'), 'Etiqueta do sistema');
  assert.equal(scanCodeLabel(''), 'Pelo nome');
});
