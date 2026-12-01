import { cleanStockCode, cleanStockText, roundQuantity, STOCK_LABEL_PREFIX, STOCK_LIMITS, type StockId } from '../../domain/stock';
import {
  stockExitLineKey,
  type StockAppropriationOption,
  type StockExitLine,
  type StockExitRequest,
  type StockExitRequestLine,
} from '../../domain/stock-exit';

/** Tela de bipar da aba 2.5, Estoque: o lote de SAÍDA em montagem, antes de virar o pedido de
 * `POST /api/estoque/saida` (que lança o movimento no Sienge). Puro, sem React: a tela guarda um
 * `ScanBatch` e troca por outro a cada bipada. A quantidade fica como TEXTO, do jeito que a pessoa digitou
 * ("2,5"), e só vira número na hora de registrar; assim o campo não briga com quem está no meio da
 * digitação.
 *
 * Só existe saída: a entrada chega ao estoque pela nota fiscal, no Sienge. Cada linha do lote leva, além
 * da quantidade, de qual linha do estoque do Sienge ela sai (detalhe e marca, `lineKey`) e a apropriação
 * (item do orçamento), que a tela sugere e a pessoa pode trocar. */

export interface ScanLine {
  itemId: StockId;
  /** Texto do campo de quantidade. */
  quantity: string;
  /** Último código lido para este insumo; vazio quando foi escolhido pelo nome. */
  code: string;
  /** A linha do estoque do Sienge de onde sai (`stockExitLineKey`). Nulo: o insumo tem mais de uma linha
   * com saldo e a pessoa ainda não escolheu, ou não tem nenhuma. */
  lineKey: string | null;
  /** `undefined`: ainda não decidida; `null`: sem apropriação, por escolha (obra que apropria no nível da
   * obra); senão, o item do orçamento. */
  appropriation: StockAppropriationOption | null | undefined;
}

export interface ScanBatch {
  /** Chave do lote, gerada na tela: é por ela que o servidor não lança o mesmo lote duas vezes. */
  batchId: string;
  /** Tipo de movimento de saída do Sienge (`movementTypeId`); nulo enquanto a obra não tem tipo. */
  typeId: number | null;
  /** A última bipada fica no alto. */
  lines: ScanLine[];
  /** Quem retirou (empreiteiro da obra). */
  contractor: string;
  /** Local de aplicação. */
  localId: string;
  note: string;
}

export const emptyScanBatch = (batchId: string, typeId: number | null = null): ScanBatch => ({
  batchId,
  typeId,
  lines: [],
  contractor: '',
  localId: '',
  note: '',
});

// ----- Números digitados -----

/** Lê um número como o almoxarife digita. Vírgula é a casa decimal ("2,5"; com vírgula, ponto é milhar:
 * "1.234,5"). Sem vírgula, "1.500" e "12.000.000" são milhar, como no Brasil; qualquer outro ponto é casa
 * decimal ("2.5"), para o teclado numérico do computador. Devolve nulo para vazio ou texto que não é número. */
export function parseScanNumber(text: string): number | null {
  const raw = text.replace(/\s+/g, '').replace(/^R\$/i, '');
  if (!raw) return null;
  let normal: string;
  if (raw.includes(',')) {
    if (raw.indexOf(',') !== raw.lastIndexOf(',')) return null;
    normal = raw.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) normal = raw.replace(/\./g, '');
  else normal = raw;
  if (!/^(\d+\.?\d*|\.\d+)$/.test(normal)) return null;
  const value = Number(normal);
  return Number.isFinite(value) ? value : null;
}

/** Número de volta para o campo: vírgula decimal, sem ponto de milhar. */
export const scanNumberText = (value: number) => String(roundQuantity(value)).replace('.', ',');

/** Quantidade da linha como número (até 3 casas), ou nulo se o campo não tem um número maior que zero. */
export function scanQuantity(line: ScanLine): number | null {
  const value = parseScanNumber(line.quantity);
  if (value === null) return null;
  const rounded = roundQuantity(value);
  return rounded > 0 ? rounded : null;
}

// ----- Linhas -----

/** As linhas do estoque do Sienge (detalhe e marca) com saldo de um insumo. */
export const stockLinesOf = (lines: readonly StockExitLine[], itemId: StockId) =>
  lines.filter(line => line.itemId === itemId && line.quantity > 0);

/** A linha do estoque que vai sozinha: a única com saldo. Com mais de uma (ou nenhuma), nulo. */
const onlyLineKey = (stock: readonly StockExitLine[]) => (stock.length === 1 ? stockExitLineKey(stock[0]) : null);

/** A linha do estoque escolhida para a linha do lote, ou nulo. */
export const scanStockLine = (line: ScanLine, stock: readonly StockExitLine[]): StockExitLine | null =>
  line.lineKey === null ? null : (stock.find(entry => stockExitLineKey(entry) === line.lineKey) ?? null);

/** Uma bipada: soma 1 na linha do insumo (ou cria com 1) e leva a linha para o alto. `code` é o código
 * lido; vazio quando o insumo foi escolhido pelo nome (aí a linha mantém o código que já tinha). Campo de
 * quantidade apagado ou inválido conta como zero: a bipada deixa 1. `stock` são as linhas do estoque do
 * Sienge do insumo: com uma só, ela já fica escolhida. */
export function addScan(batch: ScanBatch, itemId: StockId, code = '', stock: readonly StockExitLine[] = []): ScanBatch {
  const current = batch.lines.find(line => line.itemId === itemId);
  const line: ScanLine = current
    ? { ...current, quantity: scanNumberText((scanQuantity(current) ?? 0) + 1), code: code || current.code }
    : { itemId, quantity: '1', code, lineKey: onlyLineKey(stock), appropriation: undefined };
  return { ...batch, lines: [line, ...batch.lines.filter(other => other.itemId !== itemId)] };
}

const patchLine = (batch: ScanBatch, itemId: StockId, patch: Partial<ScanLine>): ScanBatch => ({
  ...batch,
  lines: batch.lines.map(line => (line.itemId === itemId ? { ...line, ...patch } : line)),
});

/** Só o que cabe num campo de número: algarismos, vírgula e ponto. */
const numberTyped = (text: string) => text.replace(/[^\d.,]/g, '').slice(0, 14);

/** Quantidade digitada na linha (não muda a ordem). */
export const setScanQuantity = (batch: ScanBatch, itemId: StockId, text: string) =>
  patchLine(batch, itemId, { quantity: numberTyped(text) });

/** Botões − e +. Não deixa chegar a zero: para tirar o insumo do lote existe o "Tirar". */
export function stepScanQuantity(batch: ScanBatch, itemId: StockId, delta: number): ScanBatch {
  const line = batch.lines.find(other => other.itemId === itemId);
  if (!line) return batch;
  const next = roundQuantity((scanQuantity(line) ?? 0) + delta);
  return next > 0 ? patchLine(batch, itemId, { quantity: scanNumberText(next) }) : batch;
}

export const removeScanLine = (batch: ScanBatch, itemId: StockId): ScanBatch => ({
  ...batch,
  lines: batch.lines.filter(line => line.itemId !== itemId),
});

/** De qual linha do estoque (detalhe e marca) o insumo sai. */
export const setScanLineKey = (batch: ScanBatch, itemId: StockId, lineKey: string | null) => patchLine(batch, itemId, { lineKey });

// ----- Apropriação -----

/** A apropriação escolhida pela pessoa para um insumo (`null` = sem apropriação). */
export const setScanAppropriation = (batch: ScanBatch, itemId: StockId, appropriation: StockAppropriationOption | null) =>
  patchLine(batch, itemId, { appropriation });

/** A sugestão do Sienge só entra onde a pessoa ainda não decidiu: nunca troca uma escolha feita. */
export function suggestScanAppropriation(batch: ScanBatch, itemId: StockId, suggestion: StockAppropriationOption): ScanBatch {
  const line = batch.lines.find(other => other.itemId === itemId);
  return line && line.appropriation === undefined ? patchLine(batch, itemId, { appropriation: suggestion }) : batch;
}

/** "Aplicar a todos": a apropriação de um insumo vale para todos os insumos do lote. */
export function applyScanAppropriationToAll(batch: ScanBatch, itemId: StockId): ScanBatch {
  const source = batch.lines.find(line => line.itemId === itemId);
  if (!source || source.appropriation === undefined) return batch;
  return { ...batch, lines: batch.lines.map(line => ({ ...line, appropriation: source.appropriation })) };
}

// ----- Conferência e pedido -----

/** Problema de uma linha, pronto para mostrar ao lado dela; nulo se está certa. `stock`: as linhas do
 * estoque do Sienge do insumo (com saldo). */
export function scanLineProblem(line: ScanLine, stock: readonly StockExitLine[]): string | null {
  const quantity = scanQuantity(line);
  if (quantity === null) return 'Informe uma quantidade maior que zero.';
  if (quantity > STOCK_LIMITS.quantity) return 'Quantidade alta demais: confira o número.';
  if (!stock.length) return 'Sem saldo no Sienge na última leitura: a saída não pode ser lançada. Tire da lista.';
  if (!scanStockLine(line, stock)) return 'Escolha de qual detalhe ou marca do estoque este insumo sai.';
  if (line.appropriation === undefined) return 'Escolha a apropriação (item do orçamento).';
  return null;
}

/** A quantidade passa do saldo lido da linha do estoque escolhida? Só avisa: quem decide é o Sienge. */
export function scanOverdraw(line: ScanLine, stock: readonly StockExitLine[]): number | null {
  const chosen = scanStockLine(line, stock);
  return chosen && (scanQuantity(line) ?? 0) > chosen.quantity ? chosen.quantity : null;
}

export type ScanRequestResult =
  | { ok: true; request: StockExitRequest }
  /** `itemId`: a linha com problema, quando o problema é de uma linha. */
  | { ok: false; message: string; itemId?: StockId };

/** Monta o pedido de `POST /api/estoque/saida`. Confere antes o que o servidor recusaria, para a mensagem
 * citar o insumo pelo nome (`nameOf`). Campo opcional vazio não vai no pedido. */
export function buildScanRequest(
  batch: ScanBatch,
  stock: readonly StockExitLine[],
  nameOf: (itemId: StockId) => string = () => 'insumo',
): ScanRequestResult {
  if (!batch.lines.length) return { ok: false, message: 'Bipe pelo menos um insumo antes de registrar.' };
  if (batch.lines.length > STOCK_LIMITS.lines)
    return { ok: false, message: `Um lote aceita até ${STOCK_LIMITS.lines} insumos. Registre em partes.` };
  if (batch.typeId === null) return { ok: false, message: 'Escolha o tipo de saída.' };
  const lines: StockExitRequestLine[] = [];
  for (const line of batch.lines) {
    const own = stockLinesOf(stock, line.itemId);
    const problem = scanLineProblem(line, own);
    const chosen = scanStockLine(line, own);
    if (problem || !chosen || line.appropriation === undefined)
      return { ok: false, message: `${nameOf(line.itemId)}: ${problem ?? 'confira a linha.'}`, itemId: line.itemId };
    lines.push({
      itemId: line.itemId,
      detailId: chosen.detailId,
      trademarkId: chosen.trademarkId,
      quantity: scanQuantity(line) ?? 0,
      appropriation: line.appropriation
        ? { buildingUnitId: line.appropriation.buildingUnitId, sheetItemId: line.appropriation.sheetItemId }
        : null,
    });
  }
  const note = cleanStockText(batch.note);
  if (note.length > STOCK_LIMITS.text) return { ok: false, message: `Observação: até ${STOCK_LIMITS.text} caracteres.` };
  const request: StockExitRequest = { batchId: batch.batchId, movementTypeId: batch.typeId, lines };
  if (batch.contractor) request.contractor = batch.contractor;
  if (batch.localId) request.localId = batch.localId;
  if (note) request.note = note;
  return { ok: true, request };
}

// ----- O que foi digitado no campo: código ou nome? -----

/** Como tratar o texto do campo "Código ou nome do insumo":
 * - `code`: é código (só algarismos, 6 ou mais, ou etiqueta do sistema): procurar o código;
 * - `name`: é nome (tem espaço, é só letras, ou é código do Sienge "02.049.001"): buscar no cadastro;
 * - `either`: pode ser os dois ("CP32", "AB-123", endereço de um QR): procurar o código e, se não achar,
 *   buscar pelo nome. */
export type ScanText =
  { kind: 'empty' } | { kind: 'code'; code: string } | { kind: 'name'; query: string } | { kind: 'either'; code: string; query: string };

export function classifyScanText(raw: string): ScanText {
  const query = cleanStockText(raw);
  if (!query) return { kind: 'empty' };
  if (query.includes(' ')) return { kind: 'name', query };
  const code = cleanStockCode(query);
  if (code.startsWith(STOCK_LABEL_PREFIX) || /^\d{6,}$/.test(code)) return { kind: 'code', code };
  if (/^\p{L}+$/u.test(query) || /^\d+(\.\d+)+$/.test(query)) return { kind: 'name', query };
  return { kind: 'either', code, query };
}

/** Texto da coluna "Código" de uma linha. */
export const scanCodeLabel = (code: string) => (!code ? 'Pelo nome' : code.startsWith(STOCK_LABEL_PREFIX) ? 'Etiqueta do sistema' : code);
