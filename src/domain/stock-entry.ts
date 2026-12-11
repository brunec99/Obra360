import { daysBetween, formatStockMoney, formatStockQuantity, roundMoney, roundQuantity, stockDay, stockKey } from './stock';
import type { SiengeAccount } from './sienge-account';

/** Entrada de nota no estoque (aba 2.5), modelo aprovado em 07/12/2026.
 *
 * O almoxarife bipa a chave de acesso da NF-e; o Obra 360 traz a nota do Sienge (`GET /nfes/{chave}`), liga
 * cada item a um item de pedido de compra autorizado do mesmo fornecedor na obra e confronta quantidade, custo
 * unitário, custo total e frete. Batendo, "Salvar entrada" lança a nota de compra no Sienge em duas chamadas:
 * o cabeçalho (`POST /purchase-invoices`) e os itens a partir das entregas do pedido
 * (`POST /purchase-invoices/{n}/items/purchase-orders/delivery-schedules`). Essa ligação baixa o pedido; se o
 * insumo entra na posição do estoque quem decide é o Sienge, por insumo (`flagStockMovement` do item da nota de
 * compra: achado de 11/12/2026, no primeiro lançamento real, em que o detergente do Atmos não movimentou estoque,
 * como também não movimenta o aço CA-50 8 mm em notas lançadas à mão). Por isso, depois de lançar, a rota lê os
 * itens da nota criada e a tela avisa o insumo que ficou fora (`unmovedResourcesOf`). Não batendo, nada vai ao
 * Sienge: a tela diz o erro de cada linha e "Avisar o Suprimentos" grava a divergência e manda o e-mail.
 *
 * Excluir o lançamento (11/12/2026): a API do Sienge não exclui nota de compra. O Suprimentos exclui no Sienge e
 * "Excluir lançamento" confere que a nota sumiu de lá (`invoiceStillInSienge`) antes de marcar a entrada como
 * `excluded`, o que libera a chave da NF-e para ser bipada de novo (`canExcludeStockEntry`).
 *
 * Regras do modelo (numeração da seção "Entrada de nota" de `docs/estoque.md`):
 *   2  chave de 44 dígitos com o dígito verificador conferido, só modelo 55 (`parseNfeKey`);
 *   4  nota repetida para logo (no Obra 360 e no Sienge: `sameInvoice`);
 *   5  pedidos autorizados do fornecedor na obra com saldo em aberto (`isOpenPurchaseOrder`), o citado marcado;
 *   6  pareamento: número do item do pedido escrito na nota, senão descrição parecida com quantidade que cabe,
 *      senão o único que sobrou (do pedido citado, se citar); a pessoa pode trocar (`pairEntryItems`);
 *   7  quantidade da nota ≤ pendente (parcial pode), na unidade do pedido: a unidade de movimento converte
 *      (regras 1 a 8 do modelo de 09/12/2026, seção "Unidade de movimento" de `docs/estoque.md`);
 *   8  unitário igual ao preço líquido do pedido (folga R$ 0,01), total do item (folga R$ 0,05), frete igual;
 *   9  não bateu: nada é lançado (`confrontEntry().ok`);
 *   10 o corpo das duas gravações (`buildInvoiceHeader`, `buildInvoiceDeliveries`).
 *
 * Tudo aqui é puro: a rede fica em `infrastructure/integrations/sienge/stock-entry.ts`, o banco em
 * `stock-entry-repository.ts` e o fluxo em `/api/estoque/entrada`. */

/** Quem recebe, com a obra, o e-mail de "Avisar o Suprimentos" (regra 9): o Suprimentos e o engenheiro da obra.
 * Não abre tela: só entra na lista do e-mail (mesmo desenho do "Aviso de embargo"). */
export const STOCK_ENTRY_NOTICE_PERMISSION = 'estoque-divergencia';

/** Liga a gravação da nota de compra no Sienge. Desligada, a tela confere e avisa, mas não salva. */
export const STOCK_ENTRY_VIA_SIENGE = true as boolean;
export const STOCK_ENTRY_OFF_MESSAGE = 'O lançamento da nota no Sienge pelo Obra 360 está desligado. Lance a nota direto no Sienge.';

// ----- Chave de acesso -----

/** A chave de acesso decomposta. O CNPJ é o do emitente (o fornecedor). */
export interface NfeKey {
  key: string;
  /** Código da UF do emitente (cUF). */
  uf: number;
  /** Ano e mês da emissão, AAAA-MM. */
  yearMonth: string;
  cnpj: string;
  model: number;
  series: number;
  number: number;
  /** Forma de emissão (tpEmis): 1 normal, as demais são contingência. */
  emission: number;
}
export type NfeKeyResult = { ok: true; key: NfeKey } | { ok: false; error: string };

const UF_CODES = new Set([11, 12, 13, 14, 15, 16, 17, 21, 22, 23, 24, 25, 26, 27, 28, 29, 31, 32, 33, 35, 41, 42, 43, 50, 51, 52, 53]);
export const NFE_KEY_LENGTH = 44;
export const NFE_MODEL = 55;

/** Dígito verificador da chave (módulo 11, pesos de 2 a 9 da direita para a esquerda) sobre os 43 primeiros. */
export function nfeKeyDigit(first43: string): number {
  let sum = 0;
  let weight = 2;
  for (let index = first43.length - 1; index >= 0; index--) {
    sum += Number(first43[index]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

/** Lê a chave como o leitor de mão, a câmera ou a digitação a entregam: aceita espaços e pontos no meio e acha
 * 44 dígitos seguidos dentro de um texto maior (endereço de QR). Confere UF, mês, modelo e dígito verificador. */
export function parseNfeKey(raw: string): NfeKeyResult {
  const text = String(raw ?? '');
  // Primeiro a chave inteira dentro de um texto maior ("Nota 234089 <chave>", endereço de QR); depois a chave
  // digitada com espaços, pontos ou barras no meio.
  const whole = text.match(/(?<!\d)\d{44}(?!\d)/)?.[0];
  const joined = text.replace(/[\s.\-/]/g, '');
  const digits = whole ?? (/^\d+$/.test(joined) ? joined : (joined.match(/\d{44}/)?.[0] ?? joined.replace(/\D/g, '')));
  if (!digits) return { ok: false, error: 'Bipe ou digite a chave de acesso da nota: os 44 números embaixo do código de barras da DANFE.' };
  if (digits.length !== NFE_KEY_LENGTH)
    return {
      ok: false,
      error: `A chave de acesso tem 44 números; vieram ${digits.length}. Bipe o código de barras da DANFE de novo ou confira a digitação.`,
    };
  const uf = Number(digits.slice(0, 2));
  const month = Number(digits.slice(4, 6));
  const model = Number(digits.slice(20, 22));
  if (!UF_CODES.has(uf) || month < 1 || month > 12)
    return { ok: false, error: 'Esta sequência não é uma chave de acesso de nota fiscal. Bipe o código de barras da DANFE.' };
  if (nfeKeyDigit(digits.slice(0, 43)) !== Number(digits[43]))
    return { ok: false, error: 'A chave foi lida errada (o dígito verificador não confere). Bipe de novo ou confira a digitação.' };
  if (model !== NFE_MODEL)
    return {
      ok: false,
      error:
        model === 65
          ? 'Esta chave é de uma NFC-e (cupom, modelo 65). A entrada de nota aceita só NF-e de produto (modelo 55).'
          : `Esta chave é de um documento modelo ${model}. A entrada de nota aceita só NF-e de produto (modelo 55).`,
    };
  return {
    ok: true,
    key: {
      key: digits,
      uf,
      yearMonth: `20${digits.slice(2, 4)}-${digits.slice(4, 6)}`,
      cnpj: digits.slice(6, 20),
      model,
      series: Number(digits.slice(22, 25)),
      number: Number(digits.slice(25, 34)),
      emission: Number(digits[34]),
    },
  };
}

/** "02.821.150/0001-91". */
export const formatCnpj = (digits: string) =>
  digits.length === 14
    ? `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`
    : digits;
export const onlyDigits = (value: unknown) => String(value ?? '').replace(/\D/g, '');

// ----- Leitura tolerante do JSON do Sienge -----

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** O campo veio informado (o Sienge manda `null` para "não informado", e `null` não é zero). */
const given = (value: unknown) => value !== undefined && value !== null;
/** Quantidade da NF-e (qCom), que tem até 4 casas: arredondar a 3 mudaria o unitário líquido. */
const roundNfeQuantity = (value: number) => Math.round(value * 10_000) / 10_000;
const str = (value: unknown) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : typeof value === 'number' ? String(value) : '';
const num = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string' && value.trim()) {
    const clean = value.trim();
    // "1.234,56" (pt-BR) ou "1234.56".
    const parsed = clean.includes(',') ? Number(clean.replace(/\./g, '').replace(',', '.')) : Number(clean);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};
const int = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};
/** "25/12/2017" ou "2017-12-25[T…]" para AAAA-MM-DD; nulo quando não é data. */
export function siengeDate(value: unknown): string | null {
  const text = str(value);
  const br = text.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
}
/** O objeto de uma resposta que pode vir solta ou dentro de `results` (o Sienge usa as duas formas). */
export function firstRecord(body: unknown): Record<string, unknown> | null {
  if (isRecord(body) && Array.isArray(body.results)) return isRecord(body.results[0]) ? body.results[0] : null;
  if (Array.isArray(body)) return isRecord(body[0]) ? body[0] : null;
  return isRecord(body) ? body : null;
}
export const resultsOf = (body: unknown): unknown[] =>
  isRecord(body) && Array.isArray(body.results) ? body.results : Array.isArray(body) ? body : [];

// ----- A nota (NF-e), como o Sienge a devolve -----

export interface NfeItem {
  /** Posição na nota, a partir de 1. */
  index: number;
  /** Código do produto no fornecedor. */
  code: string;
  description: string;
  /** Unidade comercial da nota ("UN", "CX", "M"). */
  unit: string;
  /** NCM do produto, como o fornecedor escreveu (só para mostrar). */
  ncm?: string;
  quantity: number;
  /** Valor unitário de comercialização (bruto, antes do desconto do item). */
  unitPrice: number;
  /** Valor total bruto do item (quantidade × unitário). */
  total: number;
  discount: number;
  freight: number;
  insurance: number;
  otherExpenses: number;
  /** Pedido de compra que o fornecedor escreveu no item (xPed), quando escreveu. */
  purchaseOrderId: number | null;
  /** Item do pedido que o fornecedor escreveu (nItemPed). */
  purchaseOrderItem: number | null;
}

export interface NfeNote {
  key: string;
  number: number;
  series: number;
  issueDate: string | null;
  supplierCnpj: string;
  supplierName: string;
  /** Valor total da nota (com impostos e frete), quando o Sienge informar. */
  total: number | null;
  freight: number | null;
  /** Situação da autorização na SEFAZ, como o Sienge escreve ("Autorizado o uso da NF-e"). */
  authorization: string;
  /** Finalidade (1 normal, 2 complementar, 3 ajuste, 4 devolução), quando informada. */
  purpose: number | null;
  items: NfeItem[];
}

/** O pedido citado no item: os primeiros números de 3 a 9 dígitos do campo (o fornecedor escreve "PP 31474",
 * "31474/1", "OC31474"). */
export function citedPurchaseOrder(value: unknown): number | null {
  const match = str(value).match(/\d{3,9}/);
  return match ? Number(match[0]) : null;
}

/** Os itens de `GET /nfes/{chave}/itens`. O Sienge documenta o código como `codigoProdutoOuServico;` (com o
 * ponto e vírgula); os dois nomes são aceitos. */
export function normalizeNfeItems(body: unknown): NfeItem[] {
  return resultsOf(body)
    .filter(isRecord)
    .map((row, at) => {
      const quantity = roundNfeQuantity(num(row.quantidadeComercial));
      const unitPrice = num(row.valorUnitarioComercializacao);
      const total = given(row.valorTotalBrutoProdutosOuServicos)
        ? num(row.valorTotalBrutoProdutosOuServicos)
        : roundMoney(quantity * unitPrice);
      return {
        index: at + 1,
        code: str(row.codigoProdutoOuServico ?? row['codigoProdutoOuServico;']),
        description: str(row.descricaoProdutoOuServico),
        unit: str(row.unidadeComercial),
        ncm: str(row.codigoNcm),
        quantity,
        unitPrice,
        total: roundMoney(total),
        discount: roundMoney(num(row.valorDesconto)),
        freight: roundMoney(num(row.valorTotalFrete)),
        insurance: roundMoney(num(row.valorTotalSeguro)),
        otherExpenses: roundMoney(num(row.valorOutrasDespesas)),
        purchaseOrderId: citedPurchaseOrder(row.numeroPedido),
        purchaseOrderItem: int(row.numeroItemPedido),
      };
    });
}

/** O cabeçalho (`GET /nfes/{chave}`), o emitente (`/issuers-recipients`) e os totais (`/icms`) numa nota. A
 * chave lida vale sobre o que vier vazio: número e série saem dela quando o Sienge não informa. */
export function normalizeNfeNote(key: NfeKey, parts: { document: unknown; issuer: unknown; totals: unknown; items: unknown }): NfeNote {
  const doc = firstRecord(parts.document) ?? {};
  const issuer = firstRecord(parts.issuer) ?? {};
  const totals = firstRecord(parts.totals) ?? {};
  const issuerCnpj = onlyDigits(issuer.cnpjEmitente);
  const total = given(totals.totalNotaFiscal) ? roundMoney(num(totals.totalNotaFiscal)) : null;
  const freight = given(totals.totalFrete) ? roundMoney(num(totals.totalFrete)) : null;
  return {
    key: key.key,
    number: int(doc.numeroDocumentoFiscal) ?? key.number,
    series: (typeof doc.serieDocumentoFiscal === 'number' ? doc.serieDocumentoFiscal : int(doc.serieDocumentoFiscal)) ?? key.series,
    issueDate: siengeDate(doc.dataEmissaoDocumentoFiscal),
    supplierCnpj: issuerCnpj.length === 14 ? issuerCnpj : key.cnpj,
    supplierName: str(issuer.nomeEmitente),
    total,
    freight,
    authorization: str(doc.statusRespostaLote),
    purpose: int(doc.codigoFinalidadeDeEmissao),
    items: normalizeNfeItems(parts.items),
  };
}

/** Motivo de a nota não poder entrar por aqui, ou nulo. Só confere o que o Sienge informou. */
export function nfeNoteRefusal(note: NfeNote): string | null {
  if (!note.items.length) return 'O Sienge trouxe a nota sem nenhum item. Confira a nota no Sienge.';
  if (note.purpose === 4) return 'Esta é uma nota de devolução. Devolução não entra pela entrada de nota: fale com o Suprimentos.';
  if (note.purpose === 2 || note.purpose === 3)
    return 'Esta é uma nota complementar ou de ajuste. Ela não entra pela entrada de nota: fale com o Suprimentos.';
  if (/cancel|denega/i.test(note.authorization))
    return `A SEFAZ não autorizou esta nota (${note.authorization}). Não receba o material e fale com o Suprimentos.`;
  if (!note.issueDate) return 'O Sienge trouxe a nota sem a data de emissão. Confira a nota no Sienge antes de dar entrada.';
  return null;
}

// ----- Pedidos de compra -----

export type PurchaseOrderStatus = 'PENDING' | 'PARTIALLY_DELIVERED' | 'FULLY_DELIVERED' | 'CANCELED';
export const PURCHASE_ORDER_STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pendente',
  PARTIALLY_DELIVERED: 'Parcialmente entregue',
  FULLY_DELIVERED: 'Totalmente entregue',
  CANCELED: 'Cancelado',
};

export interface PurchaseOrderSummary {
  id: number;
  supplierId: number;
  buildingId: number | null;
  status: string;
  authorized: boolean;
  disapproved: boolean;
  date: string | null;
  totalAmount: number;
  /** Comprador no Sienge (login). */
  buyer: string;
}

export function normalizePurchaseOrders(body: unknown): PurchaseOrderSummary[] {
  return resultsOf(body)
    .filter(isRecord)
    .flatMap(row => {
      const id = int(row.id);
      const supplierId = int(row.supplierId);
      if (!id || !supplierId) return [];
      return [
        {
          id,
          supplierId,
          buildingId: int(row.buildingId),
          status: str(row.status).toUpperCase(),
          authorized: row.authorized === true,
          disapproved: row.disapproved === true,
          date: siengeDate(row.date),
          totalAmount: roundMoney(num(row.totalAmount)),
          buyer: str(row.buyerId),
        },
      ];
    });
}

/** Regra 5: autorizado, não reprovado e com algo a entregar. */
export const isOpenPurchaseOrder = (order: PurchaseOrderSummary) =>
  order.authorized && !order.disapproved && (order.status === 'PENDING' || order.status === 'PARTIALLY_DELIVERED');

export interface DeliverySchedule {
  number: number;
  date: string | null;
  scheduled: number;
  delivered: number;
  open: number;
}

/** Entregas de um item (`/purchase-orders/{id}/items/{n}/delivery-schedules`). O Sienge escreve "sheduled"
 * (sem o c); os dois nomes são aceitos. */
export function normalizeDeliverySchedules(body: unknown): DeliverySchedule[] {
  return resultsOf(body)
    .filter(isRecord)
    .flatMap(row => {
      const number = int(row.deliveryScheduleNumber);
      if (!number) return [];
      const scheduled = roundQuantity(num(row.sheduledQuantity ?? row.scheduledQuantity));
      const delivered = roundQuantity(num(row.deliveredQuantity));
      const open = given(row.openQuantity) ? roundQuantity(num(row.openQuantity)) : roundQuantity(Math.max(0, scheduled - delivered));
      return [{ number, date: siengeDate(row.sheduledDate ?? row.scheduledDate), scheduled, delivered, open: Math.max(0, open) }];
    })
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.number - b.number);
}

export interface PurchaseOrderItem {
  purchaseOrderId: number;
  itemNumber: number;
  resourceId: number;
  resourceCode: string;
  /** Descrição do insumo no Sienge, com detalhe e marca quando houver. */
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  /** Preço líquido (depois do desconto do item): é o que a nota tem de repetir (regra 8). */
  netPrice: number;
  freightUnitPrice: number;
  ipiPercent: number;
  schedules: DeliverySchedule[];
  /** Soma do que está em aberto nas entregas. */
  open: number;
  /** As unidades de movimento do insumo no cadastro do Sienge (`withUnits`). Ausente ou nulo: o cadastro não foi
   * lido, e a linha só bate com a mesma unidade da nota e do pedido, como antes de 09/12/2026. */
  units?: UnitOfMovement[] | null;
}

export const orderItemKey = (item: { purchaseOrderId: number; itemNumber: number }) => `${item.purchaseOrderId}-${item.itemNumber}`;

/** Os itens de um pedido (`/purchase-orders/{id}/items`), ainda sem as entregas. */
export function normalizePurchaseOrderItems(purchaseOrderId: number, body: unknown): Omit<PurchaseOrderItem, 'schedules' | 'open'>[] {
  return resultsOf(body)
    .filter(isRecord)
    .flatMap(row => {
      const itemNumber = int(row.itemNumber);
      const resourceId = int(row.resourceId);
      if (!itemNumber || !resourceId) return [];
      const extra = [str(row.detailDescription), str(row.trademarkDescription)].filter(Boolean).join(' · ');
      const unitPrice = num(row.unitPrice);
      return [
        {
          purchaseOrderId,
          itemNumber,
          resourceId,
          resourceCode: str(row.resourceCode),
          description: `${str(row.resourceDescription) || `Insumo ${resourceId}`}${extra ? ` · ${extra}` : ''}`,
          unit: str(row.unitOfMeasure),
          quantity: roundQuantity(num(row.quantity)),
          unitPrice,
          netPrice: given(row.netPrice) ? num(row.netPrice) : unitPrice,
          freightUnitPrice: num(row.freightUnitPrice),
          ipiPercent: num(row.ipiTaxPercentage),
        },
      ];
    })
    .sort((a, b) => a.itemNumber - b.itemNumber);
}

export const withSchedules = (item: Omit<PurchaseOrderItem, 'schedules' | 'open'>, schedules: DeliverySchedule[]): PurchaseOrderItem => ({
  ...item,
  schedules,
  open: roundQuantity(schedules.reduce((sum, schedule) => sum + schedule.open, 0)),
});

// ----- Unidades de movimento do insumo (modelo de 09/12/2026, regras 1 a 5) -----

/** Uma unidade de movimento do insumo na obra, do cadastro do Sienge
 * (`GET /building-cost-estimations/{obra}/resource-units-of-movement`, só as ativas de insumo ativo). `factor` é
 * quantas unidades padrão do insumo cabem em uma desta: no Desinfetante do Blentt (insumo 994, litro padrão),
 * 1 un = 5 l e 1 lt (lata) = 5 l. */
export interface UnitOfMovement {
  symbol: string;
  description: string;
  factor: number;
  isDefault: boolean;
}

/** Mesmo símbolo do Sienge, sem caixa nem espaço. Aqui não valem os sinônimos de `normalizeUnit`: no cadastro da
 * ATR "lt" é lata e "l" é litro, duas unidades com fatores próprios. */
export const sameUnitSymbol = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** As unidades de movimento da leitura, por insumo: a padrão primeiro, depois na ordem do Sienge; símbolo repetido
 * fica uma vez só. */
export function normalizeUnitsOfMovement(body: unknown): Map<number, UnitOfMovement[]> {
  const byResource = new Map<number, UnitOfMovement[]>();
  for (const row of resultsOf(body).filter(isRecord)) {
    const resourceId = int(row.resourceId);
    const symbol = str(row.unitOfMeasureSymbol);
    if (!resourceId || !symbol) continue;
    const list = byResource.get(resourceId) ?? [];
    if (list.some(unit => sameUnitSymbol(unit.symbol, symbol))) continue;
    list.push({
      symbol,
      description: str(row.unitOfMeasureDescription),
      factor: num(row.conversionFactor),
      isDefault: row.isDefault === true || row.isDefault === 'true',
    });
    byResource.set(resourceId, list);
  }
  for (const list of byResource.values()) list.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  return byResource;
}

/** Põe nos itens do pedido as unidades do insumo de cada um. `null` (leitura falhou) marca todos como não lidos;
 * insumo que a leitura não trouxe fica com a lista vazia. */
export const withUnits = (items: readonly PurchaseOrderItem[], byResource: ReadonlyMap<number, UnitOfMovement[]> | null) =>
  items.map(item => ({ ...item, units: byResource ? (byResource.get(item.resourceId) ?? []).map(unit => ({ ...unit })) : null }));

/** Uma unidade que a linha pode usar, com a razão para a unidade do pedido: 1 desta vale `ratio` da do pedido. */
export interface EntryUnitOption {
  unit: UnitOfMovement;
  ratio: number;
  isOrderUnit: boolean;
}
export interface EntryUnitOptions {
  options: EntryUnitOption[];
  /** O cadastro foi lido do Sienge. */
  read: boolean;
  /** Lido, mas a unidade do pedido não está nele, ou está com fator zerado (regra 5). */
  orderUnitMissing: boolean;
}

/** A unidade do cadastro com este símbolo; sem o símbolo igual, o único sinônimo ("UND" = "un"). */
function findUnitOption<T extends { unit: UnitOfMovement }>(options: readonly T[], symbol: string): T | null {
  if (!symbol.trim()) return null;
  const exact = options.find(option => sameUnitSymbol(option.unit.symbol, symbol));
  if (exact) return exact;
  const similar = options.filter(option => sameUnit(option.unit.symbol, symbol));
  return similar.length === 1 ? similar[0] : null;
}

/** As unidades da lista "Un. de movimento" do item do pedido (regras 2 e 5). Cadastro não lido: só a do pedido,
 * com razão 1. Lido e vazio: também (regra 5, "insumo com uma unidade só"). Lido sem a unidade do pedido, ou com
 * ela de fator zerado: nenhuma, e a linha trava. Unidades de fator zerado ficam fora. */
export function entryUnitOptions(order: PurchaseOrderItem): EntryUnitOptions {
  const own = (read: boolean): EntryUnitOptions => ({
    options: [{ unit: { symbol: order.unit, description: '', factor: 1, isDefault: true }, ratio: 1, isOrderUnit: true }],
    read,
    orderUnitMissing: false,
  });
  if (!order.units) return own(false);
  if (!order.units.length) return own(true);
  const all = order.units.map(unit => ({ unit }));
  const orderUnit = findUnitOption(all, order.unit)?.unit;
  if (!orderUnit || !(orderUnit.factor > 0)) return { options: [], read: true, orderUnitMissing: true };
  return {
    options: order.units
      .filter(unit => unit.factor > 0)
      .map(unit => ({ unit, ratio: unit.factor / orderUnit.factor, isOrderUnit: unit === orderUnit })),
    read: true,
    orderUnitMissing: false,
  };
}

/** De onde veio a unidade de movimento da linha (regra 3). */
export type UnitOrigin = 'manual' | 'preco' | 'nome' | 'pedido' | 'unica';
export const UNIT_ORIGIN_LABEL: Record<UnitOrigin, string> = {
  manual: 'escolhida na tela',
  preco: 'pelo preço',
  nome: 'pelo nome da nota',
  pedido: 'a do pedido',
  unica: 'única cadastrada',
};

/** Unitário líquido da nota: (total − desconto) ÷ quantidade. */
const netUnitOf = (item: NfeItem) => (item.quantity > 0 ? roundMoney(item.total - item.discount) / item.quantity : 0);
/** O custo da nota, nesta unidade, bate com o preço do pedido (folga da regra 8). */
const priceFits = (item: NfeItem, order: PurchaseOrderItem, option: EntryUnitOption) =>
  option.ratio > 0 && Math.abs(netUnitOf(item) / option.ratio - order.netPrice) <= UNIT_PRICE_TOLERANCE + 1e-9;

/** A unidade de movimento da linha (regra 3): a escolhida na tela, se estiver no cadastro; senão a única; senão
 * aquela em que o custo da nota bate com o preço do pedido (havendo mais de uma, a de mesmo nome da unidade da
 * nota, depois a do pedido); senão a de mesmo nome da unidade da nota; senão a do pedido. Sem cadastro lido, a do
 * pedido. Sem opção (regra 5), nenhuma. */
export function pickEntryUnit(
  item: NfeItem,
  order: PurchaseOrderItem,
  chosen: string | null = null,
): { option: EntryUnitOption | null; origin: UnitOrigin | null } {
  const { options, read } = entryUnitOptions(order);
  if (!options.length) return { option: null, origin: null };
  const orderOption = options.find(option => option.isOrderUnit) ?? options[0];
  if (!read) return { option: orderOption, origin: 'pedido' };
  const picked = chosen ? options.find(option => sameUnitSymbol(option.unit.symbol, chosen)) : undefined;
  if (picked) return { option: picked, origin: 'manual' };
  if (options.length === 1) return { option: options[0], origin: 'unica' };
  const priced = item.quantity > 0 ? options.filter(option => priceFits(item, order, option)) : [];
  if (priced.length)
    return {
      option: findUnitOption(priced, item.unit) ?? priced.find(option => option.isOrderUnit) ?? priced[0],
      origin: 'preco',
    };
  const byName = findUnitOption(options, item.unit);
  if (byName) return { option: byName, origin: 'nome' };
  return { option: orderOption, origin: 'pedido' };
}

/** "1 un = 5 l" (sobre a unidade padrão do insumo, como no cadastro do Sienge); a padrão diz que é a padrão. */
export function unitFactorLabel(unit: UnitOfMovement, units: readonly UnitOfMovement[] | null | undefined): string {
  const standard = units?.find(entry => entry.isDefault);
  if (!standard || unit.isDefault || sameUnitSymbol(unit.symbol, standard.symbol)) return 'padrão do insumo';
  return `1 ${unit.symbol} = ${formatStockQuantity(unit.factor)} ${standard.symbol}`;
}

// ----- Notas de compra já lançadas no Sienge (regra 4) -----

export interface SiengeInvoiceSummary {
  sequentialNumber: number;
  documentId: string;
  number: string;
  series: string;
  supplierId: number;
  companyId: number | null;
  createdBy: string;
  createdAt: string | null;
  issueDate: string | null;
  /** Lançada pela chave da NF-e (tem `eletronicInvoiceId`). */
  electronic: boolean;
}

export function normalizePurchaseInvoices(body: unknown): SiengeInvoiceSummary[] {
  return resultsOf(body)
    .filter(isRecord)
    .flatMap(row => {
      const sequentialNumber = int(row.sequentialNumber);
      const supplierId = int(row.supplierId);
      if (!sequentialNumber || !supplierId) return [];
      return [
        {
          sequentialNumber,
          documentId: str(row.documentId),
          number: str(row.number),
          series: str(row.series),
          supplierId,
          companyId: int(row.companyId),
          createdBy: str(row.createdBy),
          createdAt: str(row.createdAt) || null,
          issueDate: siengeDate(row.issueDate),
          electronic: row.eletronicInvoiceId !== null && row.eletronicInvoiceId !== undefined,
        },
      ];
    });
}

/** Mesmo número e mesma série (comparados como número quando os dois são números: "001" = "1"). */
const sameCode = (a: string, b: string | number) => {
  const left = a.trim();
  const right = String(b).trim();
  return /^\d+$/.test(left) && /^\d+$/.test(right) ? Number(left) === Number(right) : left.toUpperCase() === right.toUpperCase();
};
export const sameInvoice = (invoice: SiengeInvoiceSummary, note: { number: number; series: number; supplierIds: readonly number[] }) =>
  note.supplierIds.includes(invoice.supplierId) && sameCode(invoice.number, note.number) && sameCode(invoice.series || '0', note.series);

// ----- Pareamento (regra 6) -----

export type PairOrigin = 'manual' | 'nota' | 'preco' | 'descricao' | 'unico';
export const PAIR_ORIGIN_LABEL: Record<PairOrigin, string> = {
  manual: 'escolhido na tela',
  nota: 'citado na nota',
  preco: 'pelo preço',
  descricao: 'pela descrição',
  unico: 'único item pendente',
};

/** A escolha da tela para um item da nota: o item do pedido (`orderItemKey`, ou `null` para "sem par") e a unidade
 * de movimento (símbolo do Sienge). Sem `orderItem` (ausente), o par segue automático e só a unidade é da tela. */
export interface EntryPairChoice {
  nfeIndex: number;
  orderItem?: string | null;
  unit?: string | null;
}
export interface EntryPair {
  nfeIndex: number;
  /** `orderItemKey` do item do pedido; nulo quando ficou sem par. */
  orderItem: string | null;
  origin: PairOrigin | null;
  /** A unidade de movimento da linha (símbolo do Sienge, regra 3 de 09/12); nula sem par ou sem opção. */
  unit?: string | null;
  unitOrigin?: UnitOrigin | null;
}

const STOP_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'para', 'em', 'e', 'a', 'o', 'p', 'c']);
const tokens = (text: string) =>
  new Set(
    stockKey(text)
      .replace(/[^a-z0-9/,]+/g, ' ')
      .split(' ')
      .filter(word => word.length > 1 && !STOP_WORDS.has(word)),
  );
/** A palavra da nota vale pela do pedido: igual; ou, só de letras e com 3 ou mais, uma abreviando a outra ("hig" e
 * "higienico", "vassoura" e "vassouras"). Palavra com número só vale igual ("40x60" não é "40x60cm"). */
const sameWord = (nfeWord: string, orderWord: string) => {
  if (nfeWord === orderWord) return true;
  if (/\d/.test(nfeWord) || /\d/.test(orderWord)) return false;
  const [short, long] = nfeWord.length <= orderWord.length ? [nfeWord, orderWord] : [orderWord, nfeWord];
  return short.length >= 3 && long.startsWith(short);
};
/** Parecença da descrição da nota com a do item do pedido (regra 6 de 09/12/2026): as palavras do pedido que
 * aparecem na nota, sobre as palavras do pedido (0 a 1), sem acento nem caixa. O fornecedor escreve muito mais
 * (marca, medida, embalagem): "Desinfetante" está inteiro em "DESINFETANTE 05L LAVANDA - QUIMICPAR". */
export function descriptionSimilarity(nfeText: string, orderText: string): number {
  const nfeWords = [...tokens(nfeText)];
  const orderWords = [...tokens(orderText)];
  if (!nfeWords.length || !orderWords.length) return 0;
  const common = orderWords.filter(word => nfeWords.some(other => sameWord(other, word))).length;
  return common / orderWords.length;
}
/** A partir de quanto a descrição vale como par sozinha. */
export const DESCRIPTION_MATCH = 0.6;
const QUANTITY_EPS = 0.0001;

/** Liga cada item da nota a um item dos pedidos marcados. Ordem: a escolha da tela; o pedido e o item que o
 * fornecedor escreveu na nota; o preço convertido (regra 6 de 09/12/2026: o custo da nota, numa unidade de
 * movimento do insumo, igual ao preço de um único item do pedido, e vice-versa); a descrição parecida (≥ 0,6) com
 * quantidade que cabe no pendente, do par mais parecido para o menos, sem empate; por fim, sobrando um item da nota
 * e um item do pedido, os dois. Fora a escolha da tela, um item do pedido recebe no máximo um item da nota. Cada par
 * sai com a unidade de movimento (`pickEntryUnit`). */
export function pairEntryItems(
  items: readonly NfeItem[],
  orderItems: readonly PurchaseOrderItem[],
  choices: readonly EntryPairChoice[] = [],
): EntryPair[] {
  const byKey = new Map(orderItems.map(item => [orderItemKey(item), item]));
  const pairs = new Map<number, EntryPair>();
  const taken = new Set<string>();
  for (const choice of choices) {
    if (choice.orderItem === undefined) continue;
    if (!items.some(item => item.index === choice.nfeIndex)) continue;
    if (choice.orderItem !== null && !byKey.has(choice.orderItem)) continue;
    pairs.set(choice.nfeIndex, { nfeIndex: choice.nfeIndex, orderItem: choice.orderItem, origin: 'manual' });
    if (choice.orderItem) taken.add(choice.orderItem);
  }
  const free = () => items.filter(item => !pairs.has(item.index));
  // O que o fornecedor escreveu na nota.
  for (const item of free()) {
    if (item.purchaseOrderId === null || item.purchaseOrderItem === null) continue;
    const key = `${item.purchaseOrderId}-${item.purchaseOrderItem}`;
    if (byKey.has(key) && !taken.has(key)) {
      pairs.set(item.index, { nfeIndex: item.index, orderItem: key, origin: 'nota' });
      taken.add(key);
    }
  }
  // Item que cita um pedido marcado só procura nele.
  const inCitedOrder = (item: NfeItem, order: PurchaseOrderItem) =>
    item.purchaseOrderId === null ||
    !orderItems.some(o => o.purchaseOrderId === item.purchaseOrderId) ||
    order.purchaseOrderId === item.purchaseOrderId;
  // A quantidade cabe no pendente em alguma unidade de movimento do insumo (sem cadastro, na do pedido).
  const fits = (item: NfeItem, order: PurchaseOrderItem) => {
    const { options } = entryUnitOptions(order);
    return options.length
      ? options.some(option => item.quantity * option.ratio <= order.open + QUANTITY_EPS)
      : item.quantity <= order.open + QUANTITY_EPS;
  };
  // O preço convertido (09/12/2026): o custo da nota, numa das unidades do insumo, igual ao preço do pedido, com a
  // quantidade cabendo no pendente nessa unidade. Só o par único dos dois lados; o resto fica para os passos seguintes.
  const byPrice = (item: NfeItem, order: PurchaseOrderItem) =>
    item.quantity > 0 &&
    netUnitOf(item) > 0 &&
    entryUnitOptions(order).options.some(
      option => priceFits(item, order, option) && item.quantity * option.ratio <= order.open + QUANTITY_EPS,
    );
  for (let changed = true; changed;) {
    changed = false;
    const freeOrders = orderItems.filter(order => !taken.has(orderItemKey(order)));
    const matches = free().map(item => ({
      item,
      orders: freeOrders.filter(order => inCitedOrder(item, order) && byPrice(item, order)),
    }));
    for (const { item, orders } of matches) {
      if (orders.length !== 1) continue;
      const key = orderItemKey(orders[0]);
      if (taken.has(key) || matches.filter(other => other.orders.some(order => orderItemKey(order) === key)).length !== 1) continue;
      pairs.set(item.index, { nfeIndex: item.index, orderItem: key, origin: 'preco' });
      taken.add(key);
      changed = true;
    }
  }
  // Descrição parecida, com a quantidade cabendo no pendente.
  const candidates = free().flatMap(item =>
    orderItems
      .filter(order => !taken.has(orderItemKey(order)))
      .filter(order => inCitedOrder(item, order))
      .filter(order => fits(item, order))
      .map(order => ({ item, order, score: descriptionSimilarity(item.description, order.description) }))
      .filter(candidate => candidate.score >= DESCRIPTION_MATCH),
  );
  candidates.sort((a, b) => b.score - a.score);
  for (const candidate of candidates) {
    const key = orderItemKey(candidate.order);
    if (pairs.has(candidate.item.index) || taken.has(key)) continue;
    // Empate (outro item do pedido livre com a mesma parecença para este item da nota): a pessoa escolhe.
    const rival = candidates.some(
      other =>
        other !== candidate &&
        other.item.index === candidate.item.index &&
        !taken.has(orderItemKey(other.order)) &&
        Math.abs(other.score - candidate.score) < 0.05,
    );
    if (rival) continue;
    pairs.set(candidate.item.index, { nfeIndex: candidate.item.index, orderItem: key, origin: 'descricao' });
    taken.add(key);
  }
  // Sobrou um de cada lado (e, se o item da nota cita um pedido marcado, o que sobrou é desse pedido).
  const leftItems = free();
  const leftOrders = orderItems.filter(order => !taken.has(orderItemKey(order)) && order.open > QUANTITY_EPS);
  const citesSelected = (item: NfeItem) =>
    item.purchaseOrderId !== null && orderItems.some(o => o.purchaseOrderId === item.purchaseOrderId);
  if (
    leftItems.length === 1 &&
    leftOrders.length === 1 &&
    (!citesSelected(leftItems[0]) || leftOrders[0].purchaseOrderId === leftItems[0].purchaseOrderId)
  ) {
    pairs.set(leftItems[0].index, { nfeIndex: leftItems[0].index, orderItem: orderItemKey(leftOrders[0]), origin: 'unico' });
  }
  // A unidade de movimento de cada par (regra 3): a da tela vale se estiver no cadastro do item do pedido ligado.
  return items.map(item => {
    const pair = pairs.get(item.index) ?? { nfeIndex: item.index, orderItem: null, origin: null };
    const order = pair.orderItem ? byKey.get(pair.orderItem) : undefined;
    if (!order) return { ...pair, unit: null, unitOrigin: null };
    const chosen = choices.find(choice => choice.nfeIndex === item.index)?.unit ?? null;
    const picked = pickEntryUnit(item, order, chosen);
    return { ...pair, unit: picked.option?.unit.symbol ?? null, unitOrigin: picked.origin };
  });
}

// ----- Confronto (regras 7 e 8) -----

export const UNIT_PRICE_TOLERANCE = 0.01;
export const ITEM_TOTAL_TOLERANCE = 0.05;
export const FREIGHT_TOLERANCE = 0.05;

const UNIT_SYNONYMS: Record<string, string> = {
  un: 'un',
  und: 'un',
  unid: 'un',
  unidade: 'un',
  uni: 'un',
  pc: 'pc',
  pca: 'pc',
  peca: 'pc',
  pecas: 'pc',
  m: 'm',
  mt: 'm',
  mts: 'm',
  metro: 'm',
  ml: 'm',
  m2: 'm2',
  mq: 'm2',
  m3: 'm3',
  kg: 'kg',
  kgs: 'kg',
  l: 'l',
  lt: 'l',
  litro: 'l',
  cx: 'cx',
  caixa: 'cx',
  sc: 'sc',
  saco: 'sc',
  br: 'br',
  barra: 'br',
  rl: 'rl',
  rolo: 'rl',
  pr: 'par',
  par: 'par',
  gl: 'gl',
  galao: 'gl',
  lata: 'lata',
  balde: 'balde',
  tb: 'tb',
  tubo: 'tb',
  cj: 'cj',
  conj: 'cj',
  conjunto: 'cj',
  jg: 'jg',
  jogo: 'jg',
  t: 't',
  ton: 't',
};
/** Unidade para comparar: sem acento, caixa, ponto nem espaço, com os sinônimos comuns ("UND" = "un", "M²" = "m2").
 * Não converte uma unidade em outra (regra 7: caixa e unidade são unidades diferentes). */
export function normalizeUnit(unit: string): string {
  const key = stockKey(unit).replace(/²/g, '2').replace(/³/g, '3').replace(/[\s.]/g, '');
  return UNIT_SYNONYMS[key] ?? key;
}
export const sameUnit = (a: string, b: string) => normalizeUnit(a) === normalizeUnit(b);

export type ConfrontIssueKind = 'sem-pedido' | 'sem-par' | 'unidade' | 'quantidade' | 'unitario' | 'total' | 'frete';
export interface ConfrontIssue {
  kind: ConfrontIssueKind;
  /** Frase pronta para a tela e o e-mail, com os dois valores e a diferença. */
  message: string;
}

/** A linha levada para a unidade do pedido (regra 4 de 09/12/2026). */
export interface EntryConversion {
  /** A unidade de movimento da linha (símbolo do Sienge). */
  unit: string;
  unitDescription: string;
  /** Fator do cadastro, sobre a unidade padrão do insumo. */
  factor: number;
  /** Quanto 1 da unidade de movimento vale na unidade do pedido. */
  ratio: number;
  /** Quantidade da nota na unidade do pedido. */
  quantity: number;
  /** Unitário líquido da nota na unidade do pedido. */
  unitNet: number;
  origin: UnitOrigin;
  /** A conta veio do cadastro do Sienge; falso quando o cadastro não foi lido (razão 1, a unidade do pedido). */
  read: boolean;
}

export interface ConfrontLine {
  item: NfeItem;
  pair: EntryPair;
  orderItem: PurchaseOrderItem | null;
  /** Unitário líquido da nota: (total − desconto) ÷ quantidade, na unidade da nota. */
  unitNet: number;
  /** Total líquido do item na nota: total − desconto. */
  totalNet: number;
  /** Pendente no item do pedido para esta linha (descontado o que outras linhas da nota já levam). */
  open: number | null;
  /** A conversão para a unidade do pedido; nula sem par ou quando a unidade travou a linha. */
  conversion: EntryConversion | null;
  issues: ConfrontIssue[];
}

export interface Confront {
  lines: ConfrontLine[];
  ok: boolean;
  /** Quantas linhas têm erro. */
  failing: number;
  /** Nenhum pedido marcado: a tela pede para marcar antes de qualquer conta. */
  needsOrder: boolean;
  /** Soma dos totais líquidos da nota e do pedido (quantidade na unidade do pedido × preço líquido), só das linhas
   * com par. */
  totals: { nfe: number; order: number };
}

const money = formatStockMoney;
const signed = (value: number, format: (value: number) => string, unit = '') =>
  `${format(Math.abs(value))}${unit} a ${value > 0 ? 'mais' : 'menos'}`;

/** Confronta cada item da nota com o item do pedido ligado a ele. Linha sem par é erro. Com par, a quantidade e o
 * unitário vão para a unidade do pedido pela unidade de movimento da linha (regras 2 a 4 de 09/12/2026), e então
 * quantidade (≤ pendente), unitário líquido, total do item e frete, cada um com a sua folga. A unidade só trava
 * a linha quando o cadastro não tem fator para a unidade do pedido (regra 5) ou não pôde ser lido e as unidades da
 * nota e do pedido diferem; aí as contas não seguem, porque comparariam coisas diferentes. */
export function confrontEntry(
  items: readonly NfeItem[],
  orderItems: readonly PurchaseOrderItem[],
  pairs: readonly EntryPair[],
  ordersSelected: number,
): Confront {
  const byKey = new Map(orderItems.map(item => [orderItemKey(item), item]));
  const used = new Map<string, number>();
  const lines: ConfrontLine[] = items.map(item => {
    const pair = pairs.find(entry => entry.nfeIndex === item.index) ?? { nfeIndex: item.index, orderItem: null, origin: null };
    const orderItem = pair.orderItem ? (byKey.get(pair.orderItem) ?? null) : null;
    const totalNet = roundMoney(item.total - item.discount);
    const unitNet = netUnitOf(item);
    const issues: ConfrontIssue[] = [];
    if (!orderItem) {
      issues.push(
        ordersSelected
          ? { kind: 'sem-par', message: 'Item da nota sem par no pedido. Escolha o item do pedido ou avise o Suprimentos.' }
          : { kind: 'sem-pedido', message: 'Marque o pedido de compra desta nota.' },
      );
      return { item, pair, orderItem, unitNet, totalNet, open: null, conversion: null, issues };
    }
    const key = orderItemKey(orderItem);
    const open = roundQuantity(Math.max(0, orderItem.open - (used.get(key) ?? 0)));
    const { options, read, orderUnitMissing } = entryUnitOptions(orderItem);
    if (orderUnitMissing) {
      issues.push({
        kind: 'unidade',
        message: `A unidade do pedido (${orderItem.unit || 'sem unidade'}) não tem fator no cadastro do insumo no Sienge: peça ao Suprimentos o cadastro da unidade de movimento.`,
      });
      return { item, pair, orderItem, unitNet, totalNet, open, conversion: null, issues };
    }
    if (!read && !sameUnit(item.unit, orderItem.unit)) {
      issues.push({
        kind: 'unidade',
        message: `Unidade diferente: nota em ${item.unit || '(sem unidade)'}, pedido em ${orderItem.unit || '(sem unidade)'}, e o cadastro de unidades do insumo não pôde ser lido do Sienge. Confira de novo; se continuar, avise o Suprimentos.`,
      });
      return { item, pair, orderItem, unitNet, totalNet, open, conversion: null, issues };
    }
    const chosen = pair.unit ? options.find(option => sameUnitSymbol(option.unit.symbol, pair.unit ?? '')) : undefined;
    const picked = chosen
      ? { option: chosen, origin: pair.unitOrigin ?? ('manual' as UnitOrigin) }
      : pickEntryUnit(item, orderItem, pair.unit ?? null);
    const option = picked.option ?? options[0];
    const ratio = option.ratio;
    const quantityOrder = roundQuantity(item.quantity * ratio);
    const unitNetOrder = ratio > 0 ? unitNet / ratio : 0;
    const conversion: EntryConversion = {
      unit: option.unit.symbol,
      unitDescription: option.unit.description,
      factor: option.unit.factor,
      ratio,
      quantity: quantityOrder,
      unitNet: unitNetOrder,
      origin: picked.origin ?? 'pedido',
      read,
    };
    used.set(key, roundQuantity((used.get(key) ?? 0) + quantityOrder));
    const unit = ` ${orderItem.unit}`;
    const converted = Math.abs(ratio - 1) > 1e-9;
    const asNote = converted ? `${formatStockQuantity(item.quantity)} ${option.unit.symbol} = ` : '';
    if (quantityOrder > open + QUANTITY_EPS)
      issues.push({
        kind: 'quantidade',
        message: `Quantidade maior que a pendente no pedido: nota ${asNote}${formatStockQuantity(quantityOrder)}${unit}, pendente ${formatStockQuantity(open)}${unit} (${signed(roundQuantity(quantityOrder - open), formatStockQuantity, unit)}).`,
      });
    const unitDiff = unitNetOrder - orderItem.netPrice;
    if (Math.abs(unitDiff) > UNIT_PRICE_TOLERANCE + 1e-9)
      issues.push({
        kind: 'unitario',
        message: `Custo unitário diferente${converted ? ` (por ${orderItem.unit})` : ''}: nota ${money(unitNetOrder)}, pedido ${money(orderItem.netPrice)} (${signed(roundMoney(unitDiff), money)}).`,
      });
    const orderTotal = roundMoney(quantityOrder * orderItem.netPrice);
    const totalDiff = roundMoney(totalNet - orderTotal);
    if (Math.abs(totalDiff) > ITEM_TOTAL_TOLERANCE + 1e-9)
      issues.push({
        kind: 'total',
        message: `Custo total do item diferente: nota ${money(totalNet)}, pedido ${money(orderTotal)} (${signed(totalDiff, money)}).`,
      });
    const orderFreight = roundMoney(quantityOrder * orderItem.freightUnitPrice);
    const freightDiff = roundMoney(item.freight - orderFreight);
    if (Math.abs(freightDiff) > FREIGHT_TOLERANCE + 1e-9)
      issues.push({
        kind: 'frete',
        message: `Frete diferente: nota ${money(item.freight)}, pedido ${money(orderFreight)} (${signed(freightDiff, money)}).`,
      });
    return { item, pair, orderItem, unitNet, totalNet, open, conversion, issues };
  });
  const failing = lines.filter(line => line.issues.length).length;
  const paired = lines.filter(line => line.orderItem);
  return {
    lines,
    ok: lines.length > 0 && failing === 0,
    failing,
    needsOrder: ordersSelected === 0,
    totals: {
      nfe: roundMoney(paired.reduce((sum, line) => sum + line.totalNet, 0)),
      order: roundMoney(
        paired.reduce((sum, line) => sum + (line.conversion?.quantity ?? line.item.quantity) * (line.orderItem?.netPrice ?? 0), 0),
      ),
    },
  };
}

// ----- O lançamento no Sienge (regra 10) -----

/** Documento das notas de compra da ATR no Sienge (o Sienge guarda "NFE " com o espaço do campo de 4). */
export const STOCK_ENTRY_DOCUMENT_ID = 'NFE';
/** Tipo de movimento "Compra". */
export const STOCK_ENTRY_MOVEMENT_TYPE = 1;

export interface InvoiceHeaderBody {
  documentId: string;
  number: string;
  series: string;
  supplierId: number;
  companyId: number;
  movementTypeId: number;
  movementDate: string;
  issueDate: string;
  notes: string;
}

/** Corpo de `POST /purchase-invoices`. A chave da NF-e não tem campo no cabeçalho da API (a nota entra como
 * "à mão"), então vai escrita nas observações, com quem conferiu e os pedidos. */
export function buildInvoiceHeader(input: {
  note: NfeNote;
  supplierId: number;
  companyId: number;
  movementDate: string;
  actorName: string;
  purchaseOrderIds: readonly number[];
}): InvoiceHeaderBody {
  const { note } = input;
  if (!note.issueDate) throw new Error('A nota está sem data de emissão.');
  const orders =
    input.purchaseOrderIds.length === 1 ? `ao pedido ${input.purchaseOrderIds[0]}` : `aos pedidos ${input.purchaseOrderIds.join(', ')}`;
  return {
    documentId: STOCK_ENTRY_DOCUMENT_ID,
    number: String(note.number),
    series: String(note.series),
    supplierId: input.supplierId,
    companyId: input.companyId,
    movementTypeId: STOCK_ENTRY_MOVEMENT_TYPE,
    movementDate: input.movementDate,
    issueDate: note.issueDate,
    notes:
      `Chave de acesso da NF-e: ${note.key}. Entrada conferida ${orders} e lançada pelo Obra 360 (aba 2.5) por ${input.actorName}.`.slice(
        0,
        500,
      ),
  };
}

export interface InvoiceDelivery {
  purchaseOrderId: number;
  itemNumber: number;
  deliveryScheduleNumber: number;
  deliveredQuantity: number;
  keepBalance: boolean;
}

/** Corpo de `POST /purchase-invoices/{n}/items/purchase-orders/delivery-schedules`: a quantidade de cada item do
 * pedido, na unidade do pedido (somadas as linhas da nota ligadas a ele, já convertidas: a API não tem campo de
 * unidade de movimento) distribuída pelas entregas em aberto, da mais antiga para a
 * mais nova, sempre mantendo o saldo do pedido. Só de confronto que bateu. */
export function buildInvoiceDeliveries(confront: Confront): { deliveriesOrder: InvoiceDelivery[] } {
  if (!confront.ok) throw new Error('O confronto não bateu: nada é lançado no Sienge.');
  const totals = new Map<string, { orderItem: PurchaseOrderItem; quantity: number }>();
  for (const line of confront.lines) {
    if (!line.orderItem) continue;
    const key = orderItemKey(line.orderItem);
    const current = totals.get(key) ?? { orderItem: line.orderItem, quantity: 0 };
    current.quantity = roundQuantity(current.quantity + (line.conversion?.quantity ?? line.item.quantity));
    totals.set(key, current);
  }
  const deliveriesOrder: InvoiceDelivery[] = [];
  for (const { orderItem, quantity } of totals.values()) {
    let rest = quantity;
    for (const schedule of orderItem.schedules) {
      if (rest <= QUANTITY_EPS) break;
      if (schedule.open <= QUANTITY_EPS) continue;
      const take = roundQuantity(Math.min(schedule.open, rest));
      deliveriesOrder.push({
        purchaseOrderId: orderItem.purchaseOrderId,
        itemNumber: orderItem.itemNumber,
        deliveryScheduleNumber: schedule.number,
        deliveredQuantity: take,
        keepBalance: true,
      });
      rest = roundQuantity(rest - take);
    }
    if (rest > QUANTITY_EPS)
      throw new Error(
        `O item ${orderItem.itemNumber} do pedido ${orderItem.purchaseOrderId} não tem entrega em aberto que receba a quantidade.`,
      );
  }
  return { deliveriesOrder };
}

/** O número interno da nota criada, do corpo do 201 ou do `Location` (".../purchase-invoices/35341"). */
export function invoiceSequentialOf(body: unknown, location: string | null): number | null {
  const fromBody = isRecord(body) ? int(body.sequentialNumber) : null;
  if (fromBody) return fromBody;
  const fromLocation = location?.match(/purchase-invoices\/(\d+)/)?.[1];
  return fromLocation ? Number(fromLocation) : null;
}

// ----- O registro de cada entrada (tabela `stock_entries`, migração 0069) -----

/** Situações (regra 14). A tela mostra três para quem acompanha: Divergente, Lançada no Sienge e Falha no
 * lançamento; "lançando" só existe durante a gravação e "recusada" é a recusa do Sienge sem nada criado lá.
 * "Excluída" (11/12/2026, migração 0075): a nota de compra foi excluída no Sienge e a exclusão conferida pelo
 * Obra 360; a chave da NF-e fica livre para ser bipada de novo. */
export const STOCK_ENTRY_STATUSES = ['divergent', 'sending', 'launched', 'failed', 'refused', 'excluded'] as const;
export type StockEntryStatus = (typeof STOCK_ENTRY_STATUSES)[number];
export const STOCK_ENTRY_STATUS_LABEL: Record<StockEntryStatus, string> = {
  divergent: 'Divergente',
  sending: 'Lançando',
  launched: 'Lançada no Sienge',
  failed: 'Falha no lançamento',
  refused: 'Recusada pelo Sienge',
  excluded: 'Excluída',
};

/** Uma linha do confronto como fica gravada (e como o e-mail e a visão "Entradas" a mostram). */
export interface StockEntryLine {
  index: number;
  description: string;
  unit: string;
  quantity: number;
  unitNet: number;
  totalNet: number;
  purchaseOrderId: number | null;
  itemNumber: number | null;
  resourceId: number | null;
  orderDescription: string;
  orderUnit: string;
  orderNetPrice: number | null;
  open: number | null;
  pairOrigin: PairOrigin | null;
  /** Unidade de movimento, fator do cadastro e quantidade na unidade do pedido (desde 09/12/2026; as entradas
   * gravadas antes não têm). */
  movementUnit?: string | null;
  factor?: number | null;
  orderQuantity?: number | null;
  unitOrigin?: UnitOrigin | null;
  issues: ConfrontIssue[];
}

export const entryLinesOf = (confront: Confront): StockEntryLine[] =>
  confront.lines.map(line => ({
    index: line.item.index,
    description: line.item.description,
    unit: line.item.unit,
    quantity: line.item.quantity,
    unitNet: Math.round(line.unitNet * 10_000) / 10_000,
    totalNet: line.totalNet,
    purchaseOrderId: line.orderItem?.purchaseOrderId ?? null,
    itemNumber: line.orderItem?.itemNumber ?? null,
    resourceId: line.orderItem?.resourceId ?? null,
    orderDescription: line.orderItem?.description ?? '',
    orderUnit: line.orderItem?.unit ?? '',
    orderNetPrice: line.orderItem?.netPrice ?? null,
    open: line.open,
    pairOrigin: line.pair.origin,
    movementUnit: line.conversion?.unit ?? null,
    factor: line.conversion ? line.conversion.factor : null,
    orderQuantity: line.conversion?.quantity ?? null,
    unitOrigin: line.conversion?.origin ?? null,
    issues: line.issues,
  }));

/** "5 un = 25 l" quando a linha foi convertida; senão vazio. Serve à visão "Entradas", ao e-mail e à Claudia. */
export function entryLineConversion(line: Pick<StockEntryLine, 'quantity' | 'orderUnit' | 'movementUnit' | 'orderQuantity'>): string {
  if (!line.movementUnit || line.orderQuantity === null || line.orderQuantity === undefined) return '';
  if (sameUnitSymbol(line.movementUnit, line.orderUnit) && Math.abs(line.orderQuantity - line.quantity) < 1e-9) return '';
  return `${formatStockQuantity(line.quantity)} ${line.movementUnit} = ${formatStockQuantity(line.orderQuantity)} ${line.orderUnit}`.trim();
}

export interface StockEntryRecord {
  /** Gerado pela tela a cada tentativa de salvar ou avisar (idempotência do envio). */
  id: string;
  workId: string;
  account: SiengeAccount;
  costCenterId: number;
  companyId: number | null;
  nfeKey: string;
  nfeNumber: number;
  nfeSeries: number;
  issueDate: string | null;
  supplierId: number | null;
  supplierCnpj: string;
  supplierName: string;
  purchaseOrderIds: number[];
  /** Soma dos totais líquidos dos itens da nota. */
  total: number;
  status: StockEntryStatus;
  lines: StockEntryLine[];
  /** Linhas com erro no confronto (0 quando bateu). */
  failing: number;
  /** Número interno da nota de compra criada no Sienge (`sequentialNumber`), quando foi criada. */
  invoiceSequential: number | null;
  /** O que foi enviado ao Sienge: cabeçalho e entregas. */
  payload: { header: InvoiceHeaderBody; deliveries: { deliveriesOrder: InvoiceDelivery[] } } | null;
  siengeStatus: number | null;
  error: string;
  /** Quando o e-mail da divergência entrou na fila (só nas divergentes). */
  notifiedAt: string | null;
  /** Insumos (id do Sienge) que o Sienge lançou na nota de compra SEM movimento de estoque (0075, 11/12/2026).
   * Nulo: não conferido (entrada anterior à 0075 ou leitura que falhou); vazio: tudo entrou no estoque. */
  stockUnmoved: number[] | null;
  /** Exclusão do lançamento (0075, 11/12/2026): quando, quem e por quê. Nulos/vazios fora de `excluded`. */
  excludedAt: string | null;
  excludedBy: string | null;
  excludedByName: string;
  exclusionReason: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

/** Os insumos da entrada que ficaram fora do estoque do Sienge, com a descrição do pedido (para a tela, o e-mail
 * e a Claudia). Vazio quando não foi conferido ou tudo entrou. */
export function unmovedLinesOf(record: Pick<StockEntryRecord, 'stockUnmoved' | 'lines'>): { resourceId: number; description: string }[] {
  if (!record.stockUnmoved?.length) return [];
  return record.stockUnmoved.map(resourceId => {
    const line = record.lines.find(item => item.resourceId === resourceId);
    return { resourceId, description: line?.orderDescription || line?.description || `insumo ${resourceId}` };
  });
}

// ----- Movimento de estoque da nota lançada (11/12/2026) -----

/** Um item da nota de compra como `GET /purchase-invoices/{n}/items` o devolve, reduzido ao que o aviso usa. */
export interface InvoiceStockItem {
  resourceId: number;
  /** O Sienge deu entrada no estoque por este item (`flagStockMovement = 'S'` ou número do movimento). */
  moved: boolean;
}

/** Os itens da nota de compra lida do Sienge. Conferido na leitura real de 11/12/2026: o item que movimentou vem
 * com `flagStockMovement: "S"` e `stockMovementNumber` preenchido; o que não movimentou, `"N"` e nulo. Item sem
 * insumo é ignorado. Puro. */
export function normalizeInvoiceStockItems(body: unknown): InvoiceStockItem[] {
  return resultsOf(body).flatMap(entry => {
    if (!isRecord(entry)) return [];
    const resourceId = int(entry.resourceId);
    if (!resourceId) return [];
    const flag = typeof entry.flagStockMovement === 'string' ? entry.flagStockMovement.trim().toUpperCase() : '';
    return [{ resourceId, moved: flag === 'S' || int(entry.stockMovementNumber) !== null }];
  });
}

/** Os insumos em que algum item da nota não movimentou estoque, sem repetir, na ordem em que aparecem. Um insumo em
 * duas linhas da nota com uma só movimentada entrou pela metade: conta como fora. Puro. */
export function unmovedResourcesOf(items: readonly InvoiceStockItem[]): number[] {
  const out: number[] = [];
  for (const item of items) if (!item.moved && !out.includes(item.resourceId)) out.push(item.resourceId);
  return out;
}

// ----- Excluir o lançamento (11/12/2026) -----

/** Pode excluir: a lançada, e a falha em que o Sienge chegou a criar a nota de compra (sem os itens). Nos dois
 * casos a nota existe no Sienge e só o Suprimentos a exclui lá; o Obra 360 confere e marca. */
export const canExcludeStockEntry = (record: Pick<StockEntryRecord, 'status' | 'invoiceSequential'>) =>
  record.invoiceSequential !== null && (record.status === 'launched' || record.status === 'failed');

/** Motivo da exclusão: obrigatório, de 5 a 500 caracteres (fica na auditoria da entrada). */
export const EXCLUSION_REASON_MIN = 5;
export const EXCLUSION_REASON_MAX = 500;

/** A nota de compra ainda está no Sienge? `found` falso é a leitura que voltou 404. Achada, ainda é a mesma nota
 * quando número e fornecedor batem com a entrada (o Sienge não deveria reaproveitar o número interno, mas uma nota
 * diferente naquele número quer dizer que a da entrada já não existe). Puro. */
export function invoiceStillInSienge(
  read: { found: false } | { found: true; number: string; supplierId: number | null },
  record: Pick<StockEntryRecord, 'nfeNumber' | 'supplierId'>,
): boolean {
  if (!read.found) return false;
  const sameNumber = Number(read.number.replace(/\D/g, '')) === record.nfeNumber;
  const sameSupplier = read.supplierId === null || record.supplierId === null || read.supplierId === record.supplierId;
  return sameNumber && sameSupplier;
}

// ----- Pedidos e respostas da rota /api/estoque/entrada -----

export const STOCK_ENTRY_ACTIONS = ['conferir', 'avisar', 'lancar', 'excluir'] as const;
export type StockEntryAction = (typeof STOCK_ENTRY_ACTIONS)[number];

export interface StockEntryRequest {
  action: StockEntryAction;
  key: string;
  /** Pedidos marcados na tela; ausente na primeira leitura (o servidor marca os citados na nota). */
  purchaseOrderIds?: number[];
  /** Pares e unidades de movimento escolhidos na tela. */
  pairs?: EntryPairChoice[];
  /** `avisar` e `lancar`: identificador da tentativa, gerado pela tela. `excluir`: a entrada a excluir. */
  entryId?: string;
  /** `excluir`: o motivo (obrigatório, de 5 a 500 caracteres). */
  reason?: string;
}

/** Valida o corpo do POST. Lança `Error` com a mensagem para a tela. */
export function parseStockEntryRequest(body: unknown): StockEntryRequest {
  if (!isRecord(body)) throw new Error('Pedido inválido.');
  const action = body.action;
  if (typeof action !== 'string' || !(STOCK_ENTRY_ACTIONS as readonly string[]).includes(action)) throw new Error('Ação inválida.');
  if (typeof body.key !== 'string' || body.key.length > 400) throw new Error('Chave de acesso inválida.');
  const request: StockEntryRequest = { action: action as StockEntryAction, key: body.key };
  if (body.purchaseOrderIds !== undefined) {
    if (!Array.isArray(body.purchaseOrderIds) || body.purchaseOrderIds.length > 20) throw new Error('Pedidos inválidos.');
    const ids = body.purchaseOrderIds.map(int);
    if (ids.some(id => id === null)) throw new Error('Pedidos inválidos.');
    request.purchaseOrderIds = [...new Set(ids as number[])];
  }
  if (body.pairs !== undefined) {
    if (!Array.isArray(body.pairs) || body.pairs.length > 500) throw new Error('Pares inválidos.');
    request.pairs = body.pairs.map(pair => {
      if (!isRecord(pair)) throw new Error('Pares inválidos.');
      const nfeIndex = int(pair.nfeIndex);
      const { orderItem, unit } = pair;
      const validItem = orderItem === null || (typeof orderItem === 'string' && /^\d+-\d+$/.test(orderItem));
      const validUnit = typeof unit === 'string' && unit.trim().length > 0 && unit.length <= 20;
      if (!nfeIndex || (orderItem !== undefined && !validItem) || (unit !== undefined && unit !== null && !validUnit))
        throw new Error('Pares inválidos.');
      if (orderItem === undefined && !validUnit) throw new Error('Pares inválidos.');
      const choice: EntryPairChoice = { nfeIndex };
      if (orderItem !== undefined) choice.orderItem = orderItem as string | null;
      if (validUnit) choice.unit = (unit as string).trim();
      return choice;
    });
  }
  if (action !== 'conferir') {
    if (typeof body.entryId !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(body.entryId))
      throw new Error('Identificador da entrada inválido.');
    request.entryId = body.entryId;
  }
  if (action === 'excluir') {
    const reason = typeof body.reason === 'string' ? body.reason.replace(/\s+/g, ' ').trim() : '';
    if (reason.length < EXCLUSION_REASON_MIN) throw new Error('Escreva o motivo da exclusão (pelo menos 5 caracteres).');
    if (reason.length > EXCLUSION_REASON_MAX) throw new Error('O motivo da exclusão passa de 500 caracteres.');
    request.reason = reason;
  }
  return request;
}

/** Um pedido do fornecedor na obra, como a tela o lista. */
export interface StockEntryOrderOption {
  id: number;
  date: string | null;
  status: string;
  totalAmount: number;
  buyer: string;
  /** A nota cita este pedido em algum item. */
  cited: boolean;
  selected: boolean;
}

/** Resposta de `conferir` (e de `avisar`/`lancar` quando o confronto refeito no servidor não deixa seguir). */
export interface StockEntryCheck {
  key: string;
  note: NfeNote;
  supplier: { ids: number[]; name: string; cnpj: string };
  orders: StockEntryOrderOption[];
  /** Itens dos pedidos marcados, para a troca de par na tela. */
  orderItems: PurchaseOrderItem[];
  pairs: EntryPair[];
  confront: Confront;
  /** Pode salvar: confronto bateu e o lançamento está disponível. */
  canLaunch: boolean;
  /** Por que o lançamento não está disponível mesmo com o confronto batendo (ex.: migração não aplicada). */
  launchBlocked?: string;
}

/** Linha da tela D: o que entrou no estoque, com o saldo antes e depois (relido do Sienge). */
export interface StockEntryStockLine {
  resourceId: number;
  description: string;
  unit: string;
  entered: number;
  unitNet: number;
  before: number | null;
  after: number | null;
  /** O Sienge deu entrada no estoque deste insumo (11/12/2026)? Falso: a nota baixou o pedido, mas o insumo não
   * entrou na posição (regra do Sienge por insumo). Nulo: a leitura dos itens da nota falhou. */
  moved: boolean | null;
}

export type StockEntryLaunchResponse =
  | {
      status: 'launched';
      entryId: string;
      invoiceSequential: number | null;
      launchedAt: string;
      total: number;
      purchaseOrderIds: number[];
      stock: StockEntryStockLine[];
      /** A posição não pôde ser relida depois do lançamento (a nota entrou mesmo assim). */
      stockError?: string;
      /** Repetição de um lançamento já feito com o mesmo identificador. */
      duplicate?: boolean;
    }
  | { status: 'failed'; entryId: string; invoiceSequential: number | null; message: string }
  | { status: 'refused'; entryId: string; message: string };

export interface StockEntryNoticeResponse {
  entryId: string;
  /** Quantos e-mails entraram na fila. */
  notified: number;
  recipients: number;
}

/** Resposta de `excluir`: a entrada como ficou gravada, já `excluded`. */
export interface StockEntryExcludeResponse {
  entry: StockEntryRecord;
}

export interface StockEntryListResponse {
  available: boolean;
  entries: StockEntryRecord[];
}

/** Erro de leitura que para a tela A antes de qualquer confronto (regras 2 a 5). */
export interface StockEntryError {
  error: string;
  /** Qual parada: a tela escolhe o tom e o que oferecer. */
  reason?:
    | 'chave'
    | 'repetida'
    | 'nao-chegou'
    | 'sem-liberacao'
    | 'sem-fornecedor'
    | 'sem-pedido'
    | 'nota'
    | 'sienge'
    | 'lancamento-incerto'
    /** O servidor falhou antes de falar com o Sienge (banco, configuração): nada foi gravado, pode tentar de novo. */
    | 'preparo';
  check?: StockEntryCheck;
}

export const STOCK_ENTRY_MESSAGES = {
  migration: 'A entrada de nota está indisponível: aplique a migração 0069_stock_entries.sql no banco.',
  notLinked: 'Esta obra ainda não está ligada a um empreendimento do Sienge. Faça a ligação em Configurações da obra.',
  nfeDenied:
    'O Sienge ainda não liberou a leitura de notas fiscais eletrônicas para o Obra 360 (pedido ao TI em 07/12/2026). Até lá, lance a nota direto no Sienge.',
  notArrived:
    'Esta nota ainda não chegou ao Sienge. O Sienge recebe a NF-e da SEFAZ algumas horas depois da emissão: tente mais tarde. Se o material precisar entrar hoje, fale com o Suprimentos.',
  noSupplier: (cnpj: string) =>
    `O fornecedor da nota (CNPJ ${formatCnpj(cnpj)}) não está cadastrado no Sienge. Fale com o Suprimentos: não há pedido de compra para ligar a nota.`,
  noOrder: (supplier: string) =>
    `Não há pedido de compra autorizado de ${supplier} com saldo em aberto nesta obra. Sem pedido, a nota não entra pelo Obra 360: fale com o Suprimentos.`,
  writeDenied:
    'O Sienge ainda não liberou a gravação de nota fiscal de compra para o Obra 360. Nada foi lançado. Lance a nota direto no Sienge.',
  uncertain:
    'O Sienge não confirmou o lançamento. Confira no Sienge se a nota de compra foi criada antes de qualquer nova tentativa. O Obra 360 não tenta de novo sozinho.',
  sending:
    'Esta nota está sendo lançada agora (ou o lançamento foi interrompido há pouco). Confira no Sienge em alguns minutos antes de bipar de novo.',
  itemsFailed: (sequential: number | null, reason: string) =>
    `O Sienge criou a nota de compra${sequential ? ` ${sequential}` : ''} e recusou os itens: ${reason} Peça ao Suprimentos para excluí-la no Sienge antes de bipar de novo. O Obra 360 não tenta de novo sozinho.`,
  refused: (reason: string) => `O Sienge não lançou a nota: ${reason} Nada entrou no estoque.`,
  /** O aviso da tela D e do detalhe da entrada (11/12/2026). */
  unmoved: (count: number) =>
    `O Sienge lançou a nota e baixou o pedido, mas não deu entrada no estoque de ${count === 1 ? '1 insumo' : `${count} insumos`}. Isso é regra do cadastro do insumo no Sienge (o mesmo acontece em nota lançada à mão), não falha do Obra 360. Se o insumo deveria entrar no estoque desta obra, fale com o Suprimentos.`,
  excludeNotAllowed: 'Só dá para excluir uma entrada lançada no Sienge, ou uma falha em que o Sienge criou a nota de compra.',
  stillInSienge: (sequential: number) =>
    `A nota de compra ${sequential} ainda está no Sienge. A API do Sienge não exclui nota: exclua-a no Sienge primeiro (ou peça ao Suprimentos) e depois confirme aqui. Nada foi alterado.`,
  excluded: 'Esta entrada foi excluída: a nota de compra foi excluída no Sienge e a chave da NF-e está livre para ser bipada de novo.',
} as const;

/** "já entrou pelo Obra 360 em 07/12 às 14:32 por Silvio Tito". */
export function repeatedInObra360(entry: Pick<StockEntryRecord, 'createdAt' | 'createdByName' | 'invoiceSequential'>): string {
  const at = new Date(Date.parse(entry.createdAt) - 3 * 3_600_000);
  const day = `${String(at.getUTCDate()).padStart(2, '0')}/${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
  const time = `${String(at.getUTCHours()).padStart(2, '0')}:${String(at.getUTCMinutes()).padStart(2, '0')}`;
  return `Esta nota já entrou pelo Obra 360 em ${day} às ${time}, por ${entry.createdByName || 'pessoa fora do cadastro'}${entry.invoiceSequential ? ` (nota de compra ${entry.invoiceSequential} no Sienge)` : ''}. Não dê entrada de novo.`;
}
/** "o Sienge já tem a nota de compra nº 234089 deste fornecedor, lançada em 04/12/2026 por GENILSON.MACIEL". */
export function repeatedInSienge(invoice: SiengeInvoiceSummary): string {
  const day = siengeDate(invoice.createdAt);
  const when = day ? ` em ${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}` : '';
  return `O Sienge já tem esta nota de compra (nº ${invoice.number}, série ${invoice.series || '—'}, lançamento ${invoice.sequentialNumber})${when}${invoice.createdBy ? ` por ${invoice.createdBy}` : ''}. Não dê entrada de novo. Se ela foi criada sem itens pelo Obra 360, peça ao Suprimentos para excluí-la no Sienge e bipe de novo.`;
}

// ----- Indicadores (regra 15: Dashboard geral, aba 0, resumo semanal e Claudia) -----

export interface StockEntrySupplierRow {
  supplier: string;
  launched: number;
  divergent: number;
}

export interface StockEntrySummary {
  launched: number;
  divergent: number;
  failed: number;
  refused: number;
  /** Entradas excluídas (11/12/2026): a nota de compra foi excluída no Sienge e a exclusão conferida. */
  excluded: number;
  /** Lançadas em que o Sienge deixou ao menos um insumo fora do estoque (11/12/2026). */
  unstocked: number;
  /** Soma dos totais das lançadas. */
  launchedValue: number;
  /** Média de dias entre a emissão da nota e a entrada (só lançadas com data de emissão). */
  averageDays: number | null;
  maxDays: number | null;
  /** Fornecedores com divergência, do que mais diverge para o que menos. */
  bySupplier: StockEntrySupplierRow[];
  lastAt: string | null;
}

/** Os números das entradas de uma obra (ou de todas) no período [from, to] (dias civis de Brasília, inclusive),
 * pelo dia em que a entrada foi registrada. Sem período, conta tudo. A mesma nota divergente avisada várias
 * vezes conta uma vez (pela chave); a nota que divergiu e depois foi lançada conta nas duas colunas. */
export function summarizeStockEntries(records: readonly StockEntryRecord[], period?: { from: string; to: string }): StockEntrySummary {
  const inPeriod = records.filter(record => {
    if (!period) return true;
    const day = stockDay(record.createdAt);
    return day >= period.from && day <= period.to;
  });
  const launched = inPeriod.filter(record => record.status === 'launched');
  const divergentKeys = new Map<string, StockEntryRecord>();
  for (const record of inPeriod) if (record.status === 'divergent') divergentKeys.set(record.nfeKey, record);
  const days = launched.flatMap(record =>
    record.issueDate ? [Math.max(0, daysBetween(record.issueDate, stockDay(record.createdAt)))] : [],
  );
  const suppliers = new Map<string, StockEntrySupplierRow>();
  const supplierOf = (record: StockEntryRecord) => record.supplierName || formatCnpj(record.supplierCnpj);
  for (const record of launched) {
    const row = suppliers.get(supplierOf(record)) ?? { supplier: supplierOf(record), launched: 0, divergent: 0 };
    row.launched++;
    suppliers.set(row.supplier, row);
  }
  for (const record of divergentKeys.values()) {
    const row = suppliers.get(supplierOf(record)) ?? { supplier: supplierOf(record), launched: 0, divergent: 0 };
    row.divergent++;
    suppliers.set(row.supplier, row);
  }
  return {
    launched: launched.length,
    divergent: divergentKeys.size,
    failed: inPeriod.filter(record => record.status === 'failed').length,
    refused: inPeriod.filter(record => record.status === 'refused').length,
    excluded: inPeriod.filter(record => record.status === 'excluded').length,
    unstocked: launched.filter(record => (record.stockUnmoved?.length ?? 0) > 0).length,
    launchedValue: roundMoney(launched.reduce((sum, record) => sum + record.total, 0)),
    averageDays: days.length ? Math.round((days.reduce((sum, value) => sum + value, 0) / days.length) * 10) / 10 : null,
    maxDays: days.length ? Math.max(...days) : null,
    bySupplier: [...suppliers.values()]
      .filter(row => row.divergent > 0)
      .sort((a, b) => b.divergent - a.divergent || a.supplier.localeCompare(b.supplier, 'pt-BR')),
    lastAt: inPeriod.reduce<string | null>((last, record) => (!last || record.createdAt > last ? record.createdAt : last), null),
  };
}
