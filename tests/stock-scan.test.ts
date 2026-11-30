import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addScan,
  buildScanCommand,
  classifyScanText,
  emptyScanBatch,
  parseScanNumber,
  removeScanLine,
  scanCodeLabel,
  scanKindLoss,
  scanLineProblem,
  scanNumberText,
  scanOverdraw,
  scanQuantity,
  scanTotalValue,
  setScanKind,
  setScanPrice,
  setScanQuantity,
  stepScanQuantity,
  type ScanBatch,
} from '../src/modules/estoque/scan-model';
import { parseStockCommand } from '../src/application/use-cases/stock-commands';
import { STOCK_LIMITS } from '../src/domain/stock';

const CIMENTO = 'item-cimento';
const CABO = 'item-cabo';
const LUVA = 'item-luva';
const quantities = (batch: ScanBatch) => batch.lines.map(line => `${line.itemId}=${line.quantity}`);

test('bipada cria a linha com 1, soma 1 na repetição e leva a última para o alto', () => {
  let batch = emptyScanBatch('in');
  batch = addScan(batch, CIMENTO, '7890000000017');
  batch = addScan(batch, CABO, '7890000000024');
  assert.deepEqual(quantities(batch), [`${CABO}=1`, `${CIMENTO}=1`]);
  batch = addScan(batch, CIMENTO, '7890000000017');
  batch = addScan(batch, CIMENTO, '7890000000017');
  assert.deepEqual(quantities(batch), [`${CIMENTO}=3`, `${CABO}=1`]);
  assert.equal(batch.lines.length, 2);
});

test('bipada soma sobre a quantidade digitada, inclusive decimal, e conta campo apagado como zero', () => {
  let batch = addScan(emptyScanBatch(), CIMENTO);
  batch = setScanQuantity(batch, CIMENTO, '2,5');
  batch = addScan(batch, CIMENTO);
  assert.equal(batch.lines[0].quantity, '3,5');
  batch = setScanQuantity(batch, CIMENTO, '');
  batch = addScan(batch, CIMENTO);
  assert.equal(batch.lines[0].quantity, '1');
});

test('bipada mantém o preço da linha e guarda o último código lido; pelo nome não apaga o código', () => {
  let batch = addScan(emptyScanBatch(), CIMENTO, 'AAA111');
  batch = setScanPrice(batch, CIMENTO, '38,90');
  batch = addScan(batch, CIMENTO, 'BBB222');
  assert.equal(batch.lines[0].price, '38,90');
  assert.equal(batch.lines[0].code, 'BBB222');
  batch = addScan(batch, CIMENTO);
  assert.equal(batch.lines[0].code, 'BBB222');
});

test('as funções não alteram o lote recebido', () => {
  const batch = addScan(emptyScanBatch(), CIMENTO);
  const frozen = JSON.stringify(batch);
  addScan(batch, CIMENTO);
  setScanQuantity(batch, CIMENTO, '9');
  stepScanQuantity(batch, CIMENTO, 1);
  removeScanLine(batch, CIMENTO);
  setScanKind(batch, 'out');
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

test('quantidade da linha: arredonda em 3 casas e recusa zero', () => {
  const line = (quantity: string) => ({ itemId: CIMENTO, quantity, price: '', code: '' });
  assert.equal(scanQuantity(line('2,5')), 2.5);
  assert.equal(scanQuantity(line('1,23456')), 1.235);
  assert.equal(scanQuantity(line('0')), null);
  assert.equal(scanQuantity(line('0,0001')), null);
  assert.equal(scanQuantity(line('')), null);
});

test('campo de quantidade e de preço só aceitam algarismos, vírgula e ponto', () => {
  let batch = addScan(emptyScanBatch(), CIMENTO);
  batch = setScanQuantity(batch, CIMENTO, '12 sacos');
  assert.equal(batch.lines[0].quantity, '12');
  batch = setScanPrice(batch, CIMENTO, 'R$ 38,90');
  assert.equal(batch.lines[0].price, '38,90');
});

test('botões − e +: somam e tiram 1 sem chegar a zero', () => {
  let batch = addScan(emptyScanBatch(), CIMENTO);
  batch = stepScanQuantity(batch, CIMENTO, 1);
  assert.equal(batch.lines[0].quantity, '2');
  batch = stepScanQuantity(batch, CIMENTO, -1);
  batch = stepScanQuantity(batch, CIMENTO, -1);
  assert.equal(batch.lines[0].quantity, '1');
  batch = setScanQuantity(batch, CIMENTO, '1,5');
  batch = stepScanQuantity(batch, CIMENTO, -1);
  assert.equal(batch.lines[0].quantity, '0,5');
  batch = stepScanQuantity(batch, CIMENTO, -1);
  assert.equal(batch.lines[0].quantity, '0,5');
  assert.equal(stepScanQuantity(batch, 'outro', 1), batch);
});

test('− e + não mudam a ordem; tirar remove só a linha pedida', () => {
  let batch = addScan(addScan(addScan(emptyScanBatch(), CIMENTO), CABO), LUVA);
  batch = stepScanQuantity(batch, CIMENTO, 5);
  assert.deepEqual(quantities(batch), [`${LUVA}=1`, `${CABO}=1`, `${CIMENTO}=6`]);
  batch = removeScanLine(batch, CABO);
  assert.deepEqual(quantities(batch), [`${LUVA}=1`, `${CIMENTO}=6`]);
});

test('trocar de entrada para saída mantém as linhas e limpa preço e nota', () => {
  let batch = addScan(emptyScanBatch('in'), CIMENTO);
  batch = setScanQuantity(batch, CIMENTO, '40');
  batch = setScanPrice(batch, CIMENTO, '38,90');
  batch = { ...batch, document: 'NF 1234', note: 'chegou cedo' };
  assert.deepEqual(scanKindLoss(batch), ['os preços digitados', 'a nota fiscal ou fornecedor']);
  const out = setScanKind(batch, 'out');
  assert.equal(out.kind, 'out');
  assert.deepEqual(quantities(out), [`${CIMENTO}=40`]);
  assert.equal(out.lines[0].price, '');
  assert.equal(out.document, '');
  assert.equal(out.note, 'chegou cedo');
  assert.equal(setScanKind(batch, 'in'), batch);
});

test('trocar de saída para entrada limpa quem retirou e o local', () => {
  const batch: ScanBatch = { ...addScan(emptyScanBatch('out'), CIMENTO), contractor: 'Alfa Elétrica', localId: 'local-1' };
  assert.deepEqual(scanKindLoss(batch), ['quem retirou', 'o local de aplicação']);
  const entry = setScanKind(batch, 'in');
  assert.equal(entry.contractor, '');
  assert.equal(entry.localId, '');
  assert.deepEqual(scanKindLoss(addScan(emptyScanBatch('out'), CIMENTO)), []);
});

test('comando de entrada: quantidades decimais, preço só onde foi digitado, nota e observação', () => {
  let batch = addScan(emptyScanBatch('in'), CIMENTO);
  batch = setScanQuantity(batch, CIMENTO, '40');
  batch = setScanPrice(batch, CIMENTO, '38,90');
  batch = addScan(batch, CABO);
  batch = setScanQuantity(batch, CABO, '2,5');
  batch = { ...batch, document: '  NF 1234   Votorantim ', note: ' ' };
  const result = buildScanCommand(batch);
  assert.deepEqual(result, {
    ok: true,
    command: {
      type: 'register_batch',
      kind: 'in',
      lines: [
        { itemId: CABO, quantity: 2.5 },
        { itemId: CIMENTO, quantity: 40, unitPrice: 38.9 },
      ],
      document: 'NF 1234 Votorantim',
    },
  });
  // O comando passa pela conferência de forma do servidor sem perder nada.
  assert.ok(result.ok);
  assert.deepEqual(parseStockCommand(JSON.parse(JSON.stringify(result.command))), result.command);
});

test('comando de saída: quem retirou e local; nunca leva preço nem nota', () => {
  let batch = addScan(emptyScanBatch('out'), CIMENTO);
  batch = { ...batch, contractor: 'Alfa Elétrica', localId: 'local-1', note: 'para a laje 3' };
  // Resto de estado que a tela não deixaria: o comando ignora.
  batch = { ...batch, document: 'NF perdida', lines: batch.lines.map(line => ({ ...line, price: '10' })) };
  assert.deepEqual(buildScanCommand(batch), {
    ok: true,
    command: {
      type: 'register_batch',
      kind: 'out',
      lines: [{ itemId: CIMENTO, quantity: 1 }],
      contractor: 'Alfa Elétrica',
      localId: 'local-1',
      note: 'para a laje 3',
    },
  });
  const bare = buildScanCommand(addScan(emptyScanBatch('out'), CIMENTO));
  assert.ok(bare.ok);
  assert.deepEqual(Object.keys(bare.command).sort(), ['kind', 'lines', 'type']);
});

test('comando recusado: lote vazio, quantidade ou preço inválidos, com o nome do insumo', () => {
  const nameOf = (id: string) => (id === CIMENTO ? 'Cimento CP II' : 'Cabo 2,5 mm²');
  assert.deepEqual(buildScanCommand(emptyScanBatch()), { ok: false, message: 'Bipe pelo menos um insumo antes de registrar.' });

  let batch = addScan(addScan(emptyScanBatch('in'), CIMENTO), CABO);
  batch = setScanQuantity(batch, CIMENTO, '');
  const noQuantity = buildScanCommand(batch, nameOf);
  assert.deepEqual(noQuantity, { ok: false, message: 'Cimento CP II: Informe uma quantidade maior que zero.', itemId: CIMENTO });

  batch = setScanQuantity(batch, CIMENTO, '3');
  batch = setScanPrice(batch, CABO, '0');
  const badPrice = buildScanCommand(batch, nameOf);
  assert.ok(!badPrice.ok);
  assert.equal(badPrice.itemId, CABO);
  assert.match(badPrice.message, /^Cabo 2,5 mm²: Preço/);

  batch = setScanPrice(batch, CABO, '');
  batch = setScanQuantity(batch, CABO, '7891234567895');
  const huge = buildScanCommand(batch, nameOf);
  assert.ok(!huge.ok);
  assert.match(huge.message, /Quantidade alta demais/);
});

test('comando recusado: lote acima do limite e texto longo demais', () => {
  let batch = emptyScanBatch('in');
  for (let index = 0; index <= STOCK_LIMITS.lines; index += 1) batch = addScan(batch, `item-${index}`);
  const tooMany = buildScanCommand(batch);
  assert.ok(!tooMany.ok);
  assert.match(tooMany.message, /até 200 insumos/);

  const long = buildScanCommand({ ...addScan(emptyScanBatch('in'), CIMENTO), note: 'x'.repeat(STOCK_LIMITS.text + 1) });
  assert.ok(!long.ok);
  assert.match(long.message, /^Observação/);
});

test('problema da linha: preço só é conferido na entrada', () => {
  const line = { itemId: CIMENTO, quantity: '2', price: 'abc', code: '' };
  assert.match(scanLineProblem({ ...line, price: '0' }, 'in') ?? '', /Preço/);
  assert.equal(scanLineProblem({ ...line, price: '0' }, 'out'), null);
  assert.equal(scanLineProblem({ ...line, price: '' }, 'in'), null);
  assert.equal(scanLineProblem({ ...line, price: '12,50' }, 'in'), null);
});

test('saída acima do saldo só avisa, e só na saída', () => {
  const line = { itemId: CABO, quantity: '10', price: '', code: '' };
  assert.equal(scanOverdraw(line, 'out', 9), true);
  assert.equal(scanOverdraw(line, 'out', 10), false);
  assert.equal(scanOverdraw(line, 'in', 9), false);
  assert.equal(scanOverdraw({ ...line, quantity: '' }, 'out', -2), true);
  assert.equal(buildScanCommand({ ...emptyScanBatch('out'), lines: [line] }).ok, true);
});

test('valor informado da entrada: soma só as linhas com preço', () => {
  let batch = addScan(addScan(emptyScanBatch('in'), CIMENTO), CABO);
  assert.equal(scanTotalValue(batch), null);
  batch = setScanQuantity(batch, CIMENTO, '40');
  batch = setScanPrice(batch, CIMENTO, '38,90');
  assert.equal(scanTotalValue(batch), 1556);
  assert.equal(scanTotalValue(setScanKind(batch, 'out')), null);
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
