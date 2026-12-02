import test from 'node:test';
import assert from 'node:assert/strict';
import { BarcodeFormat, EncodeHintType, MultiFormatWriter } from '@zxing/library';
import { createRgbaBarcodeReader, visibleVideoArea } from '../src/modules/estoque/barcode-reader';

// Leitor da câmera para navegador sem BarcodeDetector (Safari do iPhone), 02/12/2026: o mesmo leitor que roda
// no celular, sobre imagens RGBA montadas aqui (QR da etiqueta do Obra 360 e EAN-13 de embalagem).

type Image = { rgba: Uint8ClampedArray; width: number; height: number };

function paint(width: number, height: number, black: (x: number, y: number) => boolean): Image {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = black(x, y) ? 20 : 240;
      const at = (y * width + x) * 4;
      rgba[at] = rgba[at + 1] = rgba[at + 2] = value;
      rgba[at + 3] = 255;
    }
  }
  return { rgba, width, height };
}

function qr(text: string): Image {
  const matrix = new MultiFormatWriter().encode(text, BarcodeFormat.QR_CODE, 240, 240, new Map([[EncodeHintType.MARGIN, 4]]));
  return paint(matrix.getWidth(), matrix.getHeight(), (x, y) => matrix.get(x, y));
}

// EAN-13 pela tabela do padrão: a zxing-js não tem gerador de código de barras linear.
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLG', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

function ean13(code: string, module = 3): Image {
  const digits = [...code].map(Number);
  const left = digits
    .slice(1, 7)
    .map((digit, index) => (PARITY[digits[0]][index] === 'L' ? L : G)[digit])
    .join('');
  const right = digits
    .slice(7)
    .map(digit => R[digit])
    .join('');
  const bars = `${'0'.repeat(11)}101${left}01010${right}101${'0'.repeat(11)}`;
  return paint(bars.length * module, 90, (x, y) => y >= 10 && y < 80 && bars[Math.floor(x / module)] === '1');
}

test('lê o QR da etiqueta do Obra 360', () => {
  const image = qr('O360-7F3K9Q');
  const read = createRgbaBarcodeReader();
  assert.deepEqual(read(image.rgba, image.width, image.height), { rawValue: 'O360-7F3K9Q', format: 'qr_code' });
});

test('lê o EAN-13 da embalagem', () => {
  const image = ean13('7891000000137');
  const read = createRgbaBarcodeReader();
  assert.deepEqual(read(image.rgba, image.width, image.height), { rawValue: '7891000000137', format: 'ean_13' });
});

test('o mesmo leitor serve para vários quadros seguidos (leitura contínua)', () => {
  const read = createRgbaBarcodeReader();
  const blank = paint(200, 120, () => false);
  const label = qr('O360-AB12');
  const box = ean13('7891000000137');
  assert.equal(read(blank.rgba, blank.width, blank.height), null);
  assert.equal(read(label.rgba, label.width, label.height)?.rawValue, 'O360-AB12');
  assert.equal(read(box.rgba, box.width, box.height)?.rawValue, '7891000000137');
  assert.equal(read(blank.rgba, blank.width, blank.height), null);
});

test('quadro sem código não escreve nada no console (a câmera lê cerca de 6 quadros por segundo)', t => {
  const warn = t.mock.method(console, 'warn', () => undefined);
  const log = t.mock.method(console, 'log', () => undefined);
  const read = createRgbaBarcodeReader();
  const blank = paint(640, 256, () => false);
  for (let frame = 0; frame < 5; frame += 1) assert.equal(read(blank.rgba, blank.width, blank.height), null);
  assert.equal(warn.mock.callCount(), 0);
  assert.equal(log.mock.callCount(), 0);
});

test('quadro sem código ou com o código cortado não devolve nada', () => {
  const read = createRgbaBarcodeReader();
  const box = ean13('7891000000137');
  const half = box.width / 2;
  const cut = paint(box.width, box.height, (x, y) => x < half && box.rgba[(y * box.width + x) * 4] < 128);
  assert.equal(read(cut.rgba, cut.width, cut.height), null);
});

test('a área lida é a faixa do vídeo que a caixa da câmera mostra', () => {
  // Câmera deitada (640×480) na caixa larga e baixa do celular (358×160): corta em cima e embaixo.
  const wide = visibleVideoArea(640, 480, 358, 160);
  assert.equal(wide.x, 0);
  assert.equal(wide.width, 640);
  assert.ok(Math.abs(wide.height - 640 / (358 / 160)) < 1e-9);
  assert.ok(Math.abs(wide.y - (480 - wide.height) / 2) < 1e-9);
  // Câmera em pé (480×640), o caso do iPhone na vertical.
  const tall = visibleVideoArea(480, 640, 358, 160);
  assert.equal(tall.width, 480);
  assert.ok(Math.abs(tall.y + tall.height / 2 - 320) < 1e-9);
  // Caixa mais estreita que o vídeo: corta dos lados.
  const narrow = visibleVideoArea(1280, 720, 300, 300);
  assert.equal(narrow.height, 720);
  assert.equal(narrow.x, (1280 - 720) / 2);
  // Caixa muito larga (computador, 1120×160 = 7:1): lê uma faixa de 2,5:1, mais alta que a visível, para caber
  // um QR inteiro.
  const desktop = visibleVideoArea(640, 480, 1120, 160);
  assert.equal(desktop.width, 640);
  assert.equal(desktop.height, 256);
  assert.equal(desktop.y, 112);
  // Caixa ainda sem tamanho: lê o quadro inteiro.
  assert.deepEqual(visibleVideoArea(640, 480, 0, 0), { x: 0, y: 0, width: 640, height: 480 });
});
