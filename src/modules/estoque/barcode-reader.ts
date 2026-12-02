import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatOneDReader,
  QRCodeReader,
  RGBLuminanceSource,
} from '@zxing/library';

/** Leitura de código pela câmera onde o navegador NÃO tem `BarcodeDetector` (Safari do iPhone, Firefox),
 * 02/12/2026. Pedido do almoxarife do Blentt: no iPhone a câmera não abria na tela de bipar. Usa a
 * `@zxing/library` (JavaScript puro, sem WebAssembly e sem baixar nada de fora), e `camera-scanner.tsx` só a
 * carrega (import dinâmico) quando a pessoa liga a câmera num aparelho sem o leitor nativo: no Chrome do
 * Android nada muda.
 *
 * Lê só a faixa do vídeo que aparece na tela (o vídeo é `object-cover` numa caixa larga e baixa), que é onde
 * a pessoa mira, e reduzida a no máximo 800 px no lado maior: cada quadro custa pouco no celular. A
 * biblioteca não gira a imagem: código de barras na vertical precisa do celular virado.
 *
 * Usa o leitor de QR e o de códigos lineares direto, e não o `MultiFormatReader`: na 0.23.0 ele escreve um
 * `console.warn` com a pilha a cada quadro sem código (o "não achei" da biblioteca deixou de ser
 * `ReaderException`), cerca de 12 por segundo com a câmera ligada. */

/** Os mesmos formatos da leitura nativa. */
const FORMATS: Array<[BarcodeFormat, string]> = [
  [BarcodeFormat.EAN_13, 'ean_13'],
  [BarcodeFormat.EAN_8, 'ean_8'],
  [BarcodeFormat.UPC_A, 'upc_a'],
  [BarcodeFormat.UPC_E, 'upc_e'],
  [BarcodeFormat.CODE_128, 'code_128'],
  [BarcodeFormat.CODE_39, 'code_39'],
  [BarcodeFormat.ITF, 'itf'],
  [BarcodeFormat.QR_CODE, 'qr_code'],
];
const FORMAT_NAME = new Map(FORMATS);
const MAX_SIDE = 800;
/** Numa caixa mais larga que 2,5:1 (a do computador chega a 7:1), a faixa visível é fina demais para caber um
 * QR inteiro: lê uma área mais alta que a mostrada, centrada nela. No celular (cerca de 2,2:1) não muda. */
const MAX_READ_RATIO = 2.5;

export interface ReadBarcode {
  rawValue: string;
  format: string;
}

/** Um leitor para quadros RGBA (o `data` de um `ImageData`). Devolve nulo quando o quadro não tem código
 * legível. Os leitores são criados uma vez e servem a todos os quadros. QR primeiro (as etiquetas do Obra
 * 360), depois os lineares (as embalagens). */
export function createRgbaBarcodeReader(): (rgba: Uint8ClampedArray, width: number, height: number) => ReadBarcode | null {
  const hints = new Map<DecodeHintType, unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, FORMATS.map(([format]) => format)],
    [DecodeHintType.TRY_HARDER, true],
  ]);
  const readers = [new QRCodeReader(), new MultiFormatOneDReader(hints)];
  return (rgba, width, height) => {
    const luminance = new Uint8ClampedArray(width * height);
    for (let pixel = 0, byte = 0; pixel < luminance.length; pixel += 1, byte += 4) {
      luminance[pixel] = (rgba[byte] * 299 + rgba[byte + 1] * 587 + rgba[byte + 2] * 114) / 1000;
    }
    const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luminance, width, height, width, height, 0, 0)));
    for (const reader of readers) {
      try {
        const result = reader.decode(bitmap, hints);
        return { rawValue: result.getText(), format: FORMAT_NAME.get(result.getBarcodeFormat()) ?? 'desconhecido' };
      } catch {
        // Sem código deste tipo no quadro (o caso comum), ou código cortado ou com dígito verificador errado:
        // tenta o próximo leitor, e o próximo quadro tenta de novo.
      } finally {
        reader.reset();
      }
    }
    return null;
  };
}

/** A parte da imagem da câmera a ler: o centro, com a proporção da caixa `object-cover` (o que a pessoa vê),
 * limitada a `MAX_READ_RATIO`. */
export function visibleVideoArea(videoWidth: number, videoHeight: number, boxWidth: number, boxHeight: number) {
  if (!boxWidth || !boxHeight) return { x: 0, y: 0, width: videoWidth, height: videoHeight };
  const boxRatio = Math.min(boxWidth / boxHeight, MAX_READ_RATIO);
  const width = videoWidth / videoHeight > boxRatio ? videoHeight * boxRatio : videoWidth;
  const height = videoWidth / videoHeight > boxRatio ? videoHeight : videoWidth / boxRatio;
  return { x: (videoWidth - width) / 2, y: (videoHeight - height) / 2, width, height };
}

/** O substituto do `BarcodeDetector` para a câmera: lê o quadro atual do vídeo. Só no navegador. */
export function createVideoBarcodeReader(): { detect(video: HTMLVideoElement): Promise<ReadBarcode[]> } {
  const read = createRgbaBarcodeReader();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return {
    async detect(video) {
      if (!context || !video.videoWidth || !video.videoHeight) return [];
      const area = visibleVideoArea(video.videoWidth, video.videoHeight, video.clientWidth, video.clientHeight);
      const scale = Math.min(1, MAX_SIDE / Math.max(area.width, area.height));
      const width = Math.max(1, Math.round(area.width * scale));
      const height = Math.max(1, Math.round(area.height * scale));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      context.drawImage(video, area.x, area.y, area.width, area.height, 0, 0, width, height);
      const found = read(context.getImageData(0, 0, width, height).data, width, height);
      return found ? [found] : [];
    },
  };
}
