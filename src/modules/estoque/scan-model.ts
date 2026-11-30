import {
  cleanStockCode,
  cleanStockText,
  roundMoney,
  roundQuantity,
  STOCK_LABEL_PREFIX,
  STOCK_LIMITS,
  type StockBatchLine,
  type StockCommand,
  type StockId,
} from '../../domain/stock';

/** Tela de bipar da aba 2.5, Estoque (30/11/2026): o lote em montagem, antes de virar `register_batch`.
 * Puro, sem React: a tela guarda um `ScanBatch` e troca por outro a cada bipada. Quantidade e preço ficam
 * como TEXTO, do jeito que a pessoa digitou ("2,5"), e só viram número na hora de registrar; assim o campo
 * não briga com quem está no meio da digitação. */

export type ScanKind = 'in' | 'out';

export interface ScanLine {
  itemId: StockId;
  /** Texto do campo de quantidade. */
  quantity: string;
  /** Texto do campo de preço unitário; só vale na entrada. Vazio = sem preço. */
  price: string;
  /** Último código lido para este insumo; vazio quando foi escolhido pelo nome. */
  code: string;
}

export interface ScanBatch {
  kind: ScanKind;
  /** A última bipada fica no alto. */
  lines: ScanLine[];
  /** Saída: quem retirou (empreiteiro da obra). */
  contractor: string;
  /** Saída: local de aplicação. */
  localId: string;
  /** Entrada: nota fiscal ou fornecedor. */
  document: string;
  note: string;
}

export const emptyScanBatch = (kind: ScanKind = 'in'): ScanBatch => ({
  kind,
  lines: [],
  contractor: '',
  localId: '',
  document: '',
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

/** Uma bipada: soma 1 na linha do insumo (ou cria com 1) e leva a linha para o alto. `code` é o código
 * lido; vazio quando o insumo foi escolhido pelo nome (aí a linha mantém o código que já tinha). Campo de
 * quantidade apagado ou inválido conta como zero: a bipada deixa 1. */
export function addScan(batch: ScanBatch, itemId: StockId, code = ''): ScanBatch {
  const current = batch.lines.find(line => line.itemId === itemId);
  const line: ScanLine = current
    ? { ...current, quantity: scanNumberText((scanQuantity(current) ?? 0) + 1), code: code || current.code }
    : { itemId, quantity: '1', price: '', code };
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

/** Preço unitário da linha, na entrada. */
export const setScanPrice = (batch: ScanBatch, itemId: StockId, text: string) => patchLine(batch, itemId, { price: numberTyped(text) });

export const removeScanLine = (batch: ScanBatch, itemId: StockId): ScanBatch => ({
  ...batch,
  lines: batch.lines.filter(line => line.itemId !== itemId),
});

// ----- Entrada ou saída -----

/** O que se perde ao trocar de modo: a entrada leva preço e nota; a saída, quem retirou e o local. */
export function scanKindLoss(batch: ScanBatch): string[] {
  const loss: string[] = [];
  if (batch.kind === 'in') {
    if (batch.lines.some(line => line.price.trim())) loss.push('os preços digitados');
    if (batch.document.trim()) loss.push('a nota fiscal ou fornecedor');
  } else {
    if (batch.contractor) loss.push('quem retirou');
    if (batch.localId) loss.push('o local de aplicação');
  }
  return loss;
}

/** Troca entre entrada e saída mantendo os insumos, as quantidades e a observação; limpa o que só existe
 * no modo anterior (`scanKindLoss`). */
export function setScanKind(batch: ScanBatch, kind: ScanKind): ScanBatch {
  if (batch.kind === kind) return batch;
  return {
    ...batch,
    kind,
    lines: batch.lines.map(line => ({ ...line, price: '' })),
    contractor: '',
    localId: '',
    document: '',
  };
}

// ----- Conferência e comando -----

/** Problema de uma linha, pronto para mostrar ao lado dela; nulo se está certa. */
export function scanLineProblem(line: ScanLine, kind: ScanKind): string | null {
  const quantity = scanQuantity(line);
  if (quantity === null) return 'Informe uma quantidade maior que zero.';
  if (quantity > STOCK_LIMITS.quantity) return 'Quantidade alta demais: confira o número.';
  if (kind === 'in' && line.price.trim()) {
    const price = parseScanNumber(line.price);
    if (price === null || !(price > 0)) return 'Preço: informe um valor maior que zero, ou deixe em branco.';
    if (price > STOCK_LIMITS.price) return 'Preço alto demais: confira o valor.';
  }
  return null;
}

/** Na saída, a quantidade passa do saldo de hoje? Só avisa: o registro não é bloqueado. */
export const scanOverdraw = (line: ScanLine, kind: ScanKind, balance: number) => kind === 'out' && (scanQuantity(line) ?? 0) > balance;

/** Soma de quantidade × preço das linhas com preço válido, na entrada; nulo se nenhuma tem preço. */
export function scanTotalValue(batch: ScanBatch): number | null {
  if (batch.kind !== 'in') return null;
  let total: number | null = null;
  for (const line of batch.lines) {
    const quantity = scanQuantity(line);
    const price = line.price.trim() ? parseScanNumber(line.price) : null;
    if (quantity === null || price === null || !(price > 0)) continue;
    total = (total ?? 0) + quantity * price;
  }
  return total === null ? null : roundMoney(total);
}

export type ScanCommandResult =
  | { ok: true; command: Extract<StockCommand, { type: 'register_batch' }> }
  /** `itemId`: a linha com problema, quando o problema é de uma linha. */
  | { ok: false; message: string; itemId?: StockId };

/** Monta o `register_batch` do lote. Confere antes o que o servidor recusaria, para a mensagem citar o
 * insumo pelo nome (`nameOf`). Campo opcional vazio não vai no comando. */
export function buildScanCommand(batch: ScanBatch, nameOf: (itemId: StockId) => string = () => 'insumo'): ScanCommandResult {
  if (!batch.lines.length) return { ok: false, message: 'Bipe pelo menos um insumo antes de registrar.' };
  if (batch.lines.length > STOCK_LIMITS.lines)
    return { ok: false, message: `Um lote aceita até ${STOCK_LIMITS.lines} insumos. Registre em partes.` };
  const lines: StockBatchLine[] = [];
  for (const line of batch.lines) {
    const problem = scanLineProblem(line, batch.kind);
    if (problem) return { ok: false, message: `${nameOf(line.itemId)}: ${problem}`, itemId: line.itemId };
    const entry: StockBatchLine = { itemId: line.itemId, quantity: scanQuantity(line) ?? 0 };
    const price = batch.kind === 'in' && line.price.trim() ? parseScanNumber(line.price) : null;
    if (price !== null) entry.unitPrice = price;
    lines.push(entry);
  }
  const command: Extract<StockCommand, { type: 'register_batch' }> = { type: 'register_batch', kind: batch.kind, lines };
  const document = cleanStockText(batch.document);
  const note = cleanStockText(batch.note);
  if (document.length > STOCK_LIMITS.text || note.length > STOCK_LIMITS.text)
    return {
      ok: false,
      message: `${note.length > STOCK_LIMITS.text ? 'Observação' : 'Nota fiscal ou fornecedor'}: até ${STOCK_LIMITS.text} caracteres.`,
    };
  if (batch.kind === 'in' && document) command.document = document;
  if (batch.kind === 'out' && batch.contractor) command.contractor = batch.contractor;
  if (batch.kind === 'out' && batch.localId) command.localId = batch.localId;
  if (note) command.note = note;
  return { ok: true, command };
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
