import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DESCRIPTION_MATCH,
  STOCK_ENTRY_DOCUMENT_ID,
  STOCK_ENTRY_MOVEMENT_TYPE,
  buildInvoiceDeliveries,
  buildInvoiceHeader,
  canExcludeStockEntry,
  citedPurchaseOrder,
  confrontEntry,
  descriptionSimilarity,
  entryLineConversion,
  entryLinesOf,
  entryUnitOptions,
  formatCnpj,
  invoiceSequentialOf,
  invoiceStillInSienge,
  isOpenPurchaseOrder,
  nfeKeyDigit,
  nfeNoteRefusal,
  normalizeDeliverySchedules,
  normalizeInvoiceStockItems,
  normalizeNfeItems,
  normalizeNfeNote,
  normalizePurchaseInvoices,
  normalizePurchaseOrderItems,
  normalizePurchaseOrders,
  normalizeUnit,
  normalizeUnitsOfMovement,
  pairEntryItems,
  parseNfeKey,
  parseStockEntryRequest,
  pickEntryUnit,
  repeatedInObra360,
  repeatedInSienge,
  sameInvoice,
  sameUnit,
  summarizeStockEntries,
  unitFactorLabel,
  unmovedLinesOf,
  unmovedResourcesOf,
  withSchedules,
  withUnits,
  type DeliverySchedule,
  type NfeItem,
  type NfeKey,
  type NfeNote,
  type PurchaseOrderItem,
  type StockEntryRecord,
  type UnitOfMovement,
} from '../src/domain/stock-entry';

/** Domínio da entrada de nota do Estoque (aba 2.5, modelo de 07/12/2026): chave da NF-e, leitura tolerante do JSON
 * do Sienge, pedidos e entregas, nota repetida, pareamento (regra 6), confronto (regras 7 a 9), corpo das duas
 * gravações no Sienge (regra 10), pedido da rota e indicadores. Os pedidos usam os dados reais do PP 31474 da Mozine
 * (STROBELETRO): item 1, Tubo de Cobre 66mm 2.1/2", 20 m a R$ 300,77; item 2, Tampa de Ferro Fundido 40x60cm com
 * Aro Padrão Sanepar, 1 un a R$ 689,21. */

/** O `Intl` em pt-BR separa "R$" do valor com espaço não separável; nos testes, espaço comum. */
const plain = (text: string) => text.replace(/ /g, ' ');

// ----- Chave de acesso -----

/** Monta uma chave com o dígito verificador calculado. Padrão: cUF 41 (PR), 12/2026, CNPJ 02.821.150/0001-91,
 * modelo 55, série 001, nº 000234089, emissão normal, cNF 12345678. */
function keyOf(
  parts: {
    uf?: string;
    aamm?: string;
    cnpj?: string;
    model?: string;
    series?: string;
    number?: string;
    emission?: string;
    cnf?: string;
  } = {},
) {
  const first = `${parts.uf ?? '41'}${parts.aamm ?? '2612'}${parts.cnpj ?? '02821150000191'}${parts.model ?? '55'}${parts.series ?? '001'}${
    parts.number ?? '000234089'
  }${parts.emission ?? '1'}${parts.cnf ?? '12345678'}`;
  assert.equal(first.length, 43);
  return `${first}${nfeKeyDigit(first)}`;
}
const KEY = keyOf();
const parsedKey = (raw = KEY): NfeKey => {
  const result = parseNfeKey(raw);
  assert.ok(result.ok, 'a chave de teste tem de valer');
  return result.key;
};
const errorOf = (raw: string) => {
  const result = parseNfeKey(raw);
  assert.equal(result.ok, false);
  return result.ok ? '' : result.error;
};

test('nfeKeyDigit: módulo 11 com pesos de 2 a 9 (exemplo do manual da NF-e)', () => {
  // Exemplo do Manual de Orientação do Contribuinte: chave 5206 0433 0099 1100 2506 5501 2000 0007 8002 6730 1615.
  assert.equal(nfeKeyDigit('5206043300991100250655012000000780026730161'), 5);
  assert.equal(KEY.length, 44);
  assert.equal(KEY, '41261202821150000191550010002340891123456789');
});

test('parseNfeKey: decompõe a chave válida', () => {
  assert.deepEqual(parseNfeKey(KEY), {
    ok: true,
    key: { key: KEY, uf: 41, yearMonth: '2026-12', cnpj: '02821150000191', model: 55, series: 1, number: 234089, emission: 1 },
  });
  // Contingência (tpEmis 2) também é NF-e modelo 55.
  const contingency = parsedKey(keyOf({ emission: '2' }));
  assert.equal(contingency.emission, 2);
});

test('parseNfeKey: aceita espaços, pontos, hífens e barras no meio, e a chave dentro de um texto maior', () => {
  const grouped = KEY.match(/.{1,4}/g)!.join(' ');
  assert.equal(parsedKey(grouped).key, KEY);
  assert.equal(parsedKey(`  ${KEY.slice(0, 10)}.${KEY.slice(10, 20)}-${KEY.slice(20, 30)}/${KEY.slice(30)}\n`).key, KEY);
  assert.equal(parsedKey(`NFe${KEY}`).key, KEY);
  assert.equal(parsedKey(`https://www.fazenda.pr.gov.br/nfe/consulta?chNFe=${KEY}&tpAmb=1`).key, KEY);
  assert.equal(parsedKey(`Chave de acesso: ${grouped} (DANFE)`).key, KEY);
});

// O comentário de `parseNfeKey` diz que ela "acha 44 dígitos seguidos dentro de um texto maior". Como os espaços
// saem antes da busca, um número separado da chave por espaço gruda nela e a janela de 44 começa no lugar errado.
test('parseNfeKey: número separado da chave por espaço não deveria grudar nela (ex.: "Nota 234089 <chave>")', () => {
  assert.equal(parsedKey(`Nota 234089 ${KEY}`).key, KEY);
});

test('parseNfeKey: recusa com a frase certa para cada erro', () => {
  assert.match(errorOf(''), /^Bipe ou digite a chave de acesso/);
  assert.match(errorOf('   '), /^Bipe ou digite a chave de acesso/);
  assert.match(errorOf('abc'), /^Bipe ou digite a chave de acesso/);
  assert.match(errorOf(undefined as unknown as string), /^Bipe ou digite a chave de acesso/);
  assert.match(errorOf(KEY.slice(0, 43)), /tem 44 números; vieram 43/);
  assert.match(errorOf(`${KEY}1`), /vieram 45/);
  assert.match(errorOf('NF 123'), /vieram 3/);
  const wrongDigit = `${KEY.slice(0, 43)}${(Number(KEY[43]) + 1) % 10}`;
  assert.match(errorOf(wrongDigit), /dígito verificador não confere/);
  assert.match(errorOf(keyOf({ model: '65' })), /NFC-e \(cupom, modelo 65\)/);
  assert.match(errorOf(keyOf({ model: '57' })), /documento modelo 57\. A entrada de nota aceita só NF-e de produto \(modelo 55\)/);
  assert.match(errorOf(keyOf({ uf: '99' })), /não é uma chave de acesso/);
  assert.match(errorOf(keyOf({ uf: '00' })), /não é uma chave de acesso/);
  assert.match(errorOf(keyOf({ aamm: '2613' })), /não é uma chave de acesso/);
  assert.match(errorOf(keyOf({ aamm: '2600' })), /não é uma chave de acesso/);
});

test('formatCnpj e citedPurchaseOrder', () => {
  assert.equal(formatCnpj('02821150000191'), '02.821.150/0001-91');
  assert.equal(formatCnpj('123'), '123');
  assert.equal(citedPurchaseOrder('PP 31474'), 31474);
  assert.equal(citedPurchaseOrder('31474/1'), 31474);
  assert.equal(citedPurchaseOrder('OC31474'), 31474);
  assert.equal(citedPurchaseOrder(31474), 31474);
  assert.equal(citedPurchaseOrder('PP 12'), null);
  assert.equal(citedPurchaseOrder(''), null);
  assert.equal(citedPurchaseOrder(null), null);
});

// ----- A nota, como o Sienge a devolve -----

const NFE_ITEMS_BODY = {
  results: [
    {
      'codigoProdutoOuServico;': 'TC66',
      descricaoProdutoOuServico: '  TUBO   COBRE 66MM 2.1/2"  ',
      unidadeComercial: 'M',
      quantidadeComercial: '20,0000',
      valorUnitarioComercializacao: '300,77',
      valorTotalBrutoProdutosOuServicos: '6.015,40',
      valorDesconto: 0,
      valorTotalFrete: '12,5',
      valorOutrasDespesas: 1.234,
      numeroPedido: 'PP 31474',
      numeroItemPedido: '001',
    },
    {
      codigoProdutoOuServico: 'TFF4060',
      descricaoProdutoOuServico: 'TAMPA FERRO FUNDIDO 40X60 ARO SANEPAR',
      unidadeComercial: 'UN',
      quantidadeComercial: 1,
      valorUnitarioComercializacao: 689.21,
      numeroPedido: 31474,
      numeroItemPedido: 2,
    },
    'linha que não é objeto',
    {
      descricaoProdutoOuServico: 'SEM PEDIDO',
      quantidadeComercial: 3,
      valorUnitarioComercializacao: 10.5,
      numeroPedido: 'OC-12',
      numeroItemPedido: 0,
    },
  ],
};

test('normalizeNfeItems: código com ponto e vírgula, números em pt-BR, pedido escrito no item e total calculado quando falta', () => {
  const items = normalizeNfeItems(NFE_ITEMS_BODY);
  assert.equal(items.length, 3);
  assert.deepEqual(items[0], {
    index: 1,
    code: 'TC66',
    description: 'TUBO COBRE 66MM 2.1/2"',
    unit: 'M',
    ncm: '',
    quantity: 20,
    unitPrice: 300.77,
    total: 6015.4,
    discount: 0,
    freight: 12.5,
    insurance: 0,
    otherExpenses: 1.23,
    purchaseOrderId: 31474,
    purchaseOrderItem: 1,
  });
  assert.equal(items[1].code, 'TFF4060');
  // Sem o total bruto: quantidade × unitário.
  assert.equal(items[1].total, 689.21);
  assert.equal(items[1].purchaseOrderId, 31474);
  assert.equal(items[1].purchaseOrderItem, 2);
  // A linha que não é objeto sai antes da numeração.
  assert.equal(items[2].index, 3);
  assert.equal(items[2].total, 31.5);
  assert.equal(items[2].purchaseOrderId, null);
  assert.equal(items[2].purchaseOrderItem, null);
  // Lista solta (sem `results`) também vale; corpo estranho vira lista vazia.
  assert.equal(normalizeNfeItems(NFE_ITEMS_BODY.results).length, 3);
  assert.deepEqual(normalizeNfeItems(null), []);
  assert.deepEqual(normalizeNfeItems({ erro: 'x' }), []);
});

// Campo que vem `null` no JSON (comum no Sienge) é tratado como informado e vira 0, em vez de cair no cálculo ou
// no nulo como faz `netPrice` em `normalizePurchaseOrderItems`. No item da nota, o total 0 faria o confronto
// acusar "Custo unitário diferente: nota R$ 0,00" em toda linha.
test('normalizeNfeItems: total bruto nulo deveria cair em quantidade × unitário', () => {
  const [item] = normalizeNfeItems([{ quantidadeComercial: 2, valorUnitarioComercializacao: 10, valorTotalBrutoProdutosOuServicos: null }]);
  assert.equal(item.total, 20);
});

// O qCom da NF-e tem até 4 casas; `roundQuantity` deixa 3. O unitário líquido passa a ser total ÷ quantidade
// arredondada e pode sair da folga de R$ 0,01 sem que a nota esteja errada.
test('normalizeNfeItems: quantidade com 4 casas (qCom) não deveria perder a 4ª casa', () => {
  const [item] = normalizeNfeItems([
    { quantidadeComercial: 1.2345, valorUnitarioComercializacao: 100, valorTotalBrutoProdutosOuServicos: 123.45 },
  ]);
  assert.equal(item.quantity, 1.2345);
});

const NOTE_PARTS = {
  document: {
    results: [
      {
        numeroDocumentoFiscal: '234089',
        serieDocumentoFiscal: '001',
        dataEmissaoDocumentoFiscal: '25/12/2017',
        statusRespostaLote: 'Autorizado o uso da NF-e',
        codigoFinalidadeDeEmissao: '1',
      },
    ],
  },
  issuer: { cnpjEmitente: '02.821.150/0001-91', nomeEmitente: ' STROBELETRO   COMERCIO ' },
  totals: [{ totalNotaFiscal: '6.704,61', totalFrete: 0 }],
  items: NFE_ITEMS_BODY,
};

test('normalizeNfeNote: cabeçalho, emitente e totais; data dd/mm/aaaa; série "001"', () => {
  const note = normalizeNfeNote(parsedKey(), NOTE_PARTS);
  assert.equal(note.key, KEY);
  assert.equal(note.number, 234089);
  assert.equal(note.series, 1);
  assert.equal(note.issueDate, '2017-12-25');
  assert.equal(note.supplierCnpj, '02821150000191');
  assert.equal(note.supplierName, 'STROBELETRO COMERCIO');
  assert.equal(note.total, 6704.61);
  assert.equal(note.freight, 0);
  assert.equal(note.authorization, 'Autorizado o uso da NF-e');
  assert.equal(note.purpose, 1);
  assert.equal(note.items.length, 3);
  // Data ISO com hora e fuso.
  const iso = normalizeNfeNote(parsedKey(), { ...NOTE_PARTS, document: { dataEmissaoDocumentoFiscal: '2026-12-04T10:00:00-03:00' } });
  assert.equal(iso.issueDate, '2026-12-04');
});

test('normalizeNfeNote: partes nulas caem na chave lida', () => {
  const note = normalizeNfeNote(parsedKey(), { document: null, issuer: null, totals: null, items: null });
  assert.deepEqual(note, {
    key: KEY,
    number: 234089,
    series: 1,
    issueDate: null,
    supplierCnpj: '02821150000191',
    supplierName: '',
    total: null,
    freight: null,
    authorization: '',
    purpose: null,
    items: [],
  });
  // CNPJ do emitente torto: vale o da chave.
  assert.equal(normalizeNfeNote(parsedKey(), { ...NOTE_PARTS, issuer: { cnpjEmitente: '2821150000191' } }).supplierCnpj, '02821150000191');
  // Data que não é data.
  assert.equal(normalizeNfeNote(parsedKey(), { ...NOTE_PARTS, document: { dataEmissaoDocumentoFiscal: 'ontem' } }).issueDate, null);
});

test('normalizeNfeNote: total da nota nulo no JSON deveria continuar nulo ("quando o Sienge informar")', () => {
  const note = normalizeNfeNote(parsedKey(), { ...NOTE_PARTS, totals: { totalNotaFiscal: null, totalFrete: null } });
  assert.equal(note.total, null);
  assert.equal(note.freight, null);
});

test('nfeNoteRefusal: só nota normal, autorizada, com itens e data entra', () => {
  const ok = normalizeNfeNote(parsedKey(), NOTE_PARTS);
  const with_ = (over: Partial<NfeNote>): NfeNote => ({ ...ok, ...over });
  assert.equal(nfeNoteRefusal(ok), null);
  assert.match(nfeNoteRefusal(with_({ items: [] }))!, /sem nenhum item/);
  // Sem itens vem antes da finalidade.
  assert.match(nfeNoteRefusal(with_({ items: [], purpose: 4 }))!, /sem nenhum item/);
  assert.match(nfeNoteRefusal(with_({ purpose: 4 }))!, /nota de devolução/);
  assert.match(nfeNoteRefusal(with_({ purpose: 2 }))!, /complementar ou de ajuste/);
  assert.match(nfeNoteRefusal(with_({ purpose: 3 }))!, /complementar ou de ajuste/);
  assert.equal(
    nfeNoteRefusal(with_({ authorization: 'Cancelamento de NF-e homologado' })),
    'A SEFAZ não autorizou esta nota (Cancelamento de NF-e homologado). Não receba o material e fale com o Suprimentos.',
  );
  assert.match(nfeNoteRefusal(with_({ authorization: 'Uso Denegado' }))!, /A SEFAZ não autorizou/);
  assert.match(nfeNoteRefusal(with_({ issueDate: null }))!, /sem a data de emissão/);
  // Finalidade e autorização não informadas não recusam.
  assert.equal(nfeNoteRefusal(with_({ purpose: null, authorization: '' })), null);
});

// ----- Pedidos de compra -----

test('normalizePurchaseOrders e isOpenPurchaseOrder: só autorizado, não reprovado, pendente ou parcial', () => {
  const orders = normalizePurchaseOrders({
    results: [
      {
        id: 31474,
        supplierId: 5521,
        buildingId: 34,
        status: 'pending',
        authorized: true,
        disapproved: false,
        date: '2026-11-28',
        totalAmount: 6704.61,
        buyerId: 'AMANDA.REIS',
      },
      {
        id: '31475',
        supplierId: '5521',
        buildingId: null,
        status: 'PARTIALLY_DELIVERED',
        authorized: true,
        disapproved: false,
        date: '28/11/2026',
        totalAmount: '1.000,00',
      },
      { id: 31476, supplierId: 5521, status: 'FULLY_DELIVERED', authorized: true, disapproved: false },
      { id: 31477, supplierId: 5521, status: 'PENDING', authorized: false, disapproved: false },
      { id: 31478, supplierId: 5521, status: 'PENDING', authorized: true, disapproved: true },
      { id: 31479, supplierId: 5521, status: 'CANCELED', authorized: true, disapproved: false },
      { id: 31480, supplierId: 5521, status: 'PENDING', authorized: 'true', disapproved: false },
      { supplierId: 5521, status: 'PENDING', authorized: true },
      { id: 31481, status: 'PENDING', authorized: true },
    ],
  });
  assert.deepEqual(
    orders.map(order => order.id),
    [31474, 31475, 31476, 31477, 31478, 31479, 31480],
  );
  assert.deepEqual(orders[0], {
    id: 31474,
    supplierId: 5521,
    buildingId: 34,
    status: 'PENDING',
    authorized: true,
    disapproved: false,
    date: '2026-11-28',
    totalAmount: 6704.61,
    buyer: 'AMANDA.REIS',
  });
  assert.equal(orders[1].buildingId, null);
  assert.equal(orders[1].date, '2026-11-28');
  assert.equal(orders[1].totalAmount, 1000);
  assert.equal(orders[1].buyer, '');
  assert.deepEqual(
    orders.map(order => [order.id, isOpenPurchaseOrder(order)]),
    [
      [31474, true],
      [31475, true],
      [31476, false],
      [31477, false],
      [31478, false],
      [31479, false],
      [31480, false],
    ],
  );
});

test('normalizeDeliverySchedules: aceita "sheduled" e "scheduled", calcula o em aberto e ordena por data', () => {
  const schedules = normalizeDeliverySchedules({
    results: [
      { deliveryScheduleNumber: 3, sheduledDate: '2026-12-20', sheduledQuantity: 10, deliveredQuantity: 0 },
      { deliveryScheduleNumber: 1, scheduledDate: '10/12/2026', scheduledQuantity: 10, deliveredQuantity: 4 },
      { deliveryScheduleNumber: 2, sheduledDate: '2026-12-01', sheduledQuantity: 5, deliveredQuantity: 5, openQuantity: 0 },
      { deliveryScheduleNumber: 4, sheduledQuantity: 3, deliveredQuantity: 5 },
      { deliveryScheduleNumber: 5, sheduledDate: '2026-12-10', sheduledQuantity: 2, openQuantity: 2 },
      { deliveryScheduleNumber: 6, sheduledDate: '2026-12-30', sheduledQuantity: 2, openQuantity: -1 },
      { sheduledQuantity: 9 },
    ],
  });
  assert.deepEqual(schedules, [
    { number: 2, date: '2026-12-01', scheduled: 5, delivered: 5, open: 0 },
    { number: 1, date: '2026-12-10', scheduled: 10, delivered: 4, open: 6 },
    { number: 5, date: '2026-12-10', scheduled: 2, delivered: 0, open: 2 },
    { number: 3, date: '2026-12-20', scheduled: 10, delivered: 0, open: 10 },
    { number: 6, date: '2026-12-30', scheduled: 2, delivered: 0, open: 0 },
    // Sem data vai para o fim; entregue a mais não deixa em aberto negativo.
    { number: 4, date: null, scheduled: 3, delivered: 5, open: 0 },
  ]);
});

test('normalizeDeliverySchedules: openQuantity nulo deveria cair em programado − entregue', () => {
  const [schedule] = normalizeDeliverySchedules([
    { deliveryScheduleNumber: 1, sheduledQuantity: 10, deliveredQuantity: 4, openQuantity: null },
  ]);
  assert.equal(schedule.open, 6);
});

/** Itens do PP 31474 como o Sienge os devolve (fora de ordem, para conferir a ordenação). */
const PP_31474_ITEMS = {
  results: [
    {
      itemNumber: 2,
      resourceId: 102,
      resourceCode: '01.05.010',
      resourceDescription: 'Tampa de Ferro Fundido 40x60cm com Aro Padrão Sanepar',
      unitOfMeasure: 'un',
      quantity: 1,
      unitPrice: 689.21,
      netPrice: 689.21,
      freightUnitPrice: 0,
      ipiTaxPercentage: 0,
    },
    {
      itemNumber: 1,
      resourceId: 101,
      resourceCode: '01.02.003',
      resourceDescription: 'Tubo de Cobre 66mm 2.1/2"',
      unitOfMeasure: 'm',
      quantity: 20,
      unitPrice: 300.77,
      netPrice: 300.77,
      freightUnitPrice: 0,
      ipiTaxPercentage: 0,
    },
  ],
};
const schedule = (number: number, open: number, date = '2026-12-01'): DeliverySchedule => ({
  number,
  date,
  scheduled: open,
  delivered: 0,
  open,
});
/** Os dois itens do PP 31474, cada um com uma entrega em aberto do tamanho do pedido. */
const PP_31474 = (): PurchaseOrderItem[] =>
  normalizePurchaseOrderItems(31474, PP_31474_ITEMS).map(item => withSchedules(item, [schedule(1, item.quantity)]));
const tubo = (over: Partial<PurchaseOrderItem> = {}): PurchaseOrderItem => ({ ...PP_31474()[0], ...over });
const tampa = (over: Partial<PurchaseOrderItem> = {}): PurchaseOrderItem => ({ ...PP_31474()[1], ...over });

test('normalizePurchaseOrderItems e withSchedules: PP 31474', () => {
  const items = normalizePurchaseOrderItems(31474, PP_31474_ITEMS);
  assert.deepEqual(items, [
    {
      purchaseOrderId: 31474,
      itemNumber: 1,
      resourceId: 101,
      resourceCode: '01.02.003',
      description: 'Tubo de Cobre 66mm 2.1/2"',
      unit: 'm',
      quantity: 20,
      unitPrice: 300.77,
      netPrice: 300.77,
      freightUnitPrice: 0,
      ipiPercent: 0,
    },
    {
      purchaseOrderId: 31474,
      itemNumber: 2,
      resourceId: 102,
      resourceCode: '01.05.010',
      description: 'Tampa de Ferro Fundido 40x60cm com Aro Padrão Sanepar',
      unit: 'un',
      quantity: 1,
      unitPrice: 689.21,
      netPrice: 689.21,
      freightUnitPrice: 0,
      ipiPercent: 0,
    },
  ]);
  const withOpen = withSchedules(items[0], [schedule(1, 6.5), schedule(2, 0), schedule(3, 3.25)]);
  assert.equal(withOpen.open, 9.75);
  assert.equal(withOpen.schedules.length, 3);
  assert.equal(withSchedules(items[1], []).open, 0);
});

test('normalizePurchaseOrderItems: detalhe e marca na descrição, preço líquido ausente cai no unitário, sem insumo fica fora', () => {
  const items = normalizePurchaseOrderItems(31475, [
    {
      itemNumber: 1,
      resourceId: 201,
      resourceDescription: 'Tubo de Cobre 66mm',
      detailDescription: 'Classe A',
      trademarkDescription: 'Eluma',
      unitOfMeasure: 'm',
      quantity: 10,
      unitPrice: 310,
      netPrice: 300.77,
      freightUnitPrice: 1.5,
      ipiTaxPercentage: 5,
    },
    { itemNumber: 2, resourceId: 202, unitOfMeasure: 'un', quantity: 2, unitPrice: 50, netPrice: null },
    { itemNumber: 3, resourceId: 203, resourceDescription: 'Luva', quantity: 1, unitPrice: 12 },
    { itemNumber: 4 },
    { resourceId: 205 },
  ]);
  assert.deepEqual(
    items.map(item => [item.itemNumber, item.description, item.unitPrice, item.netPrice, item.freightUnitPrice, item.ipiPercent]),
    [
      [1, 'Tubo de Cobre 66mm · Classe A · Eluma', 310, 300.77, 1.5, 5],
      [2, 'Insumo 202', 50, 50, 0, 0],
      [3, 'Luva', 12, 12, 0, 0],
    ],
  );
});

// ----- Notas de compra já lançadas no Sienge (regra 4) -----

const SIENGE_INVOICE = normalizePurchaseInvoices({
  results: [
    {
      sequentialNumber: 35290,
      documentId: 'NFE ',
      number: '234089',
      series: '001',
      supplierId: 5521,
      companyId: 1,
      createdBy: 'GENILSON.MACIEL',
      createdAt: '2026-12-04T10:15:00',
      issueDate: '2026-12-04',
      eletronicInvoiceId: 991,
    },
    { sequentialNumber: 35291, number: '77', series: '', supplierId: 6000, eletronicInvoiceId: null, createdAt: '' },
    { number: '1', supplierId: 1 },
  ],
});

test('normalizePurchaseInvoices: lê as notas de compra e marca as lançadas pela chave', () => {
  assert.equal(SIENGE_INVOICE.length, 2);
  assert.deepEqual(SIENGE_INVOICE[0], {
    sequentialNumber: 35290,
    documentId: 'NFE',
    number: '234089',
    series: '001',
    supplierId: 5521,
    companyId: 1,
    createdBy: 'GENILSON.MACIEL',
    createdAt: '2026-12-04T10:15:00',
    issueDate: '2026-12-04',
    electronic: true,
  });
  assert.equal(SIENGE_INVOICE[1].electronic, false);
  assert.equal(SIENGE_INVOICE[1].createdAt, null);
  assert.equal(SIENGE_INVOICE[1].companyId, null);
});

test('sameInvoice: mesmo fornecedor, número e série, comparados como número ("001" = 1)', () => {
  const [invoice, noSeries] = SIENGE_INVOICE;
  assert.equal(sameInvoice(invoice, { number: 234089, series: 1, supplierIds: [5521] }), true);
  assert.equal(sameInvoice({ ...invoice, number: '0234089' }, { number: 234089, series: 1, supplierIds: [5521] }), true);
  // O fornecedor pode ter mais de um cadastro com o mesmo CNPJ.
  assert.equal(sameInvoice(invoice, { number: 234089, series: 1, supplierIds: [4000, 5521] }), true);
  assert.equal(sameInvoice(invoice, { number: 234089, series: 1, supplierIds: [4000] }), false);
  assert.equal(sameInvoice(invoice, { number: 234090, series: 1, supplierIds: [5521] }), false);
  assert.equal(sameInvoice(invoice, { number: 234089, series: 2, supplierIds: [5521] }), false);
  // Série vazia no Sienge vale como 0.
  assert.equal(sameInvoice(noSeries, { number: 77, series: 0, supplierIds: [6000] }), true);
  assert.equal(sameInvoice(noSeries, { number: 77, series: 1, supplierIds: [6000] }), false);
  // Número com letra: compara o texto, sem caixa.
  assert.equal(sameInvoice({ ...invoice, number: 'a1' }, { number: 'A1' as unknown as number, series: 1, supplierIds: [5521] }), true);
});

// ----- Pareamento (regra 6) -----

const nfe = (index: number, over: Partial<NfeItem> = {}): NfeItem => ({
  index,
  code: '',
  description: '',
  unit: 'un',
  quantity: 1,
  unitPrice: 0,
  total: 0,
  discount: 0,
  freight: 0,
  insurance: 0,
  otherExpenses: 0,
  purchaseOrderId: null,
  purchaseOrderItem: null,
  ...over,
});
const order = (
  purchaseOrderId: number,
  itemNumber: number,
  description: string,
  open = 10,
  over: Partial<PurchaseOrderItem> = {},
): PurchaseOrderItem => ({
  purchaseOrderId,
  itemNumber,
  resourceId: purchaseOrderId * 10 + itemNumber,
  resourceCode: '',
  description,
  unit: 'un',
  quantity: open,
  unitPrice: 10,
  netPrice: 10,
  freightUnitPrice: 0,
  ipiPercent: 0,
  schedules: [schedule(1, open)],
  open,
  ...over,
});
const pairsOf = (pairs: { nfeIndex: number; orderItem: string | null; origin: string | null }[]) =>
  pairs.map(pair => [pair.nfeIndex, pair.orderItem, pair.origin]);

test('descriptionSimilarity: palavras do pedido que aparecem na nota, sobre as do pedido, sem acento, caixa nem palavras vazias', () => {
  assert.equal(descriptionSimilarity('TUBO COBRE 66MM 2.1/2"', 'Tubo de Cobre 66mm 2.1/2"'), 1);
  // Do pedido: tampa, ferro, fundido, 40x60cm, aro, padrao, sanepar. Na nota: 5 (40x60 ≠ 40x60cm; padrao falta).
  assert.equal(
    descriptionSimilarity('TAMPA FERRO FUNDIDO 40X60 ARO SANEPAR', 'Tampa de Ferro Fundido 40x60cm com Aro Padrão Sanepar'),
    5 / 7,
  );
  assert.equal(descriptionSimilarity('ARO PADRAO', 'Aro Padrão'), 1);
  assert.equal(descriptionSimilarity('', 'Tubo'), 0);
  assert.equal(descriptionSimilarity('de da do', 'Tubo'), 0);
  // NF-e 54351 (Blentt, 09/12/2026): o fornecedor escreve muito mais do que o pedido.
  assert.equal(descriptionSimilarity('DESINFETANTE 05L LAVANDA - QUIMICPAR', 'Desinfetante'), 1);
  // Abreviada vale ("HIG." = "Higiênico"); número só igual ("09x300m" não é "300").
  assert.equal(descriptionSimilarity('PAPEL HIG. ROLAO 100% CELULOSE FL. SIMPLES 09x300m C/08 - GRAMPEL', 'Papel Higiênico'), 1);
  assert.equal(
    descriptionSimilarity('PAPEL HIG. ROLAO 100% CELULOSE FL. SIMPLES 09x300m C/08 - GRAMPEL', 'Papel HigiÊnico Rolão 300 Metros'),
    3 / 5,
  );
  // Palavra curta não abrevia ("fl" não é "flexível"); a nota com uma palavra só do pedido fica abaixo.
  assert.equal(descriptionSimilarity('FL', 'Flexível'), 0);
  assert.equal(descriptionSimilarity('PAPEL HIG. ROLINHO', 'Papel Toalha'), 0.5);
  assert.equal(DESCRIPTION_MATCH, 0.6);
});

test('pareamento: o item do pedido escrito na nota vale mesmo com descrição diferente', () => {
  const items = [
    nfe(1, { description: 'MATERIAL A', purchaseOrderId: 31474, purchaseOrderItem: 2 }),
    nfe(2, { description: 'TUBO COBRE 66MM 2.1/2', quantity: 20 }),
  ];
  assert.deepEqual(pairsOf(pairEntryItems(items, PP_31474())), [
    [1, '31474-2', 'nota'],
    [2, '31474-1', 'descricao'],
  ]);
  // Citado num item que não está nos pedidos marcados: não vale como citado.
  const elsewhere = [
    nfe(1, { description: 'MATERIAL A', purchaseOrderId: 39999, purchaseOrderItem: 1 }),
    nfe(2, { description: 'MATERIAL B' }),
  ];
  assert.deepEqual(pairsOf(pairEntryItems(elsewhere, PP_31474())), [
    [1, null, null],
    [2, null, null],
  ]);
});

test('pareamento: descrição parecida com quantidade que cabe no em aberto', () => {
  const items = [
    nfe(1, { description: 'TAMPA FERRO FUNDIDO 40X60 ARO SANEPAR', quantity: 1 }),
    nfe(2, { description: 'TUBO COBRE 66MM 2.1/2', unit: 'M', quantity: 20 }),
  ];
  assert.deepEqual(pairsOf(pairEntryItems(items, PP_31474())), [
    [1, '31474-2', 'descricao'],
    [2, '31474-1', 'descricao'],
  ]);
  // A quantidade não cabe no em aberto (25 contra 20): pela descrição, não; e com dois itens livres, nem pelo único.
  const tooMuch = [nfe(1, { description: 'TUBO COBRE 66MM 2.1/2', quantity: 25 })];
  assert.deepEqual(pairsOf(pairEntryItems(tooMuch, PP_31474())), [[1, null, null]]);
  // Parecença abaixo de 0,5 não pareia pela descrição.
  const weak = [nfe(1, { description: 'TUBO PVC 66MM' }), nfe(2, { description: 'OUTRA COISA' })];
  assert.deepEqual(pairsOf(pairEntryItems(weak, PP_31474())), [
    [1, null, null],
    [2, null, null],
  ]);
});

test('pareamento: empate de descrição fica sem par automático; diferença de 0,05 ou mais desempata', () => {
  const tie = [order(31474, 1, 'Tubo PVC 50mm Esgoto'), order(31474, 2, 'Tubo PVC 50mm Água')];
  assert.deepEqual(pairsOf(pairEntryItems([nfe(1, { description: 'TUBO PVC 50MM' })], tie)), [[1, null, null]]);
  const clear = [order(31474, 1, 'Tubo PVC 50mm Esgoto'), order(31474, 2, 'Tubo PVC 50mm Água Fria Soldável')];
  assert.deepEqual(pairsOf(pairEntryItems([nfe(1, { description: 'TUBO PVC 50MM' })], clear)), [[1, '31474-1', 'descricao']]);
  // O rival já tomado por outro item não conta como empate.
  const items = [nfe(1, { description: 'TUBO PVC 50MM' }), nfe(2, { description: 'TUBO PVC 50MM AGUA' })];
  assert.deepEqual(pairsOf(pairEntryItems(items, tie)), [
    [1, '31474-1', 'descricao'],
    [2, '31474-2', 'descricao'],
  ]);
});

test('pareamento: sobrando um item da nota e um item do pedido em aberto, os dois', () => {
  const items = [
    nfe(1, { description: 'MATERIAL A', purchaseOrderId: 31474, purchaseOrderItem: 1 }),
    nfe(2, { description: 'MATERIAL DIVERSO' }),
  ];
  assert.deepEqual(pairsOf(pairEntryItems(items, PP_31474())), [
    [1, '31474-1', 'nota'],
    [2, '31474-2', 'unico'],
  ]);
  // O único que sobrou pareia mesmo sem caber no em aberto: é o confronto que acusa a quantidade.
  assert.deepEqual(pairsOf(pairEntryItems([nfe(1, { description: 'MATERIAL', quantity: 99 })], [tampa()])), [[1, '31474-2', 'unico']]);
  // Item do pedido sem nada em aberto não sobra.
  assert.deepEqual(pairsOf(pairEntryItems([nfe(1, { description: 'MATERIAL' })], [tampa({ open: 0, schedules: [schedule(1, 0)] })])), [
    [1, null, null],
  ]);
  // Dois itens da nota sobrando: nenhum.
  assert.deepEqual(pairsOf(pairEntryItems([nfe(1, { description: 'A' }), nfe(2, { description: 'B' })], [tampa()])), [
    [1, null, null],
    [2, null, null],
  ]);
});

test('pareamento: a escolha da tela vale sobre tudo, inclusive "sem par" e o mesmo item para duas linhas', () => {
  const items = [
    nfe(1, { description: 'TUBO COBRE 66MM 2.1/2', purchaseOrderId: 31474, purchaseOrderItem: 1 }),
    nfe(2, { description: 'TAMPA FERRO FUNDIDO 40X60 ARO SANEPAR' }),
  ];
  assert.deepEqual(pairsOf(pairEntryItems(items, PP_31474(), [{ nfeIndex: 1, orderItem: '31474-2' }])), [
    [1, '31474-2', 'manual'],
    [2, '31474-1', 'unico'],
  ]);
  // "Sem par" escolhido na tela não é refeito pelo citado nem pelo único.
  assert.deepEqual(pairsOf(pairEntryItems([items[0]], PP_31474(), [{ nfeIndex: 1, orderItem: null }])), [[1, null, 'manual']]);
  // Na tela, o mesmo item do pedido pode receber duas linhas da nota.
  assert.deepEqual(
    pairsOf(
      pairEntryItems(items, PP_31474(), [
        { nfeIndex: 1, orderItem: '31474-1' },
        { nfeIndex: 2, orderItem: '31474-1' },
      ]),
    ),
    [
      [1, '31474-1', 'manual'],
      [2, '31474-1', 'manual'],
    ],
  );
  // A escolha da tela tira o item do pedido do citado em outra linha.
  const taken = pairEntryItems(items, PP_31474(), [{ nfeIndex: 2, orderItem: '31474-1' }]);
  assert.notEqual(taken[0].orderItem, '31474-1');
  // Escolha para item do pedido desconhecido ou linha que não existe é ignorada.
  assert.deepEqual(
    pairsOf(
      pairEntryItems([items[0]], PP_31474(), [
        { nfeIndex: 1, orderItem: '99999-1' },
        { nfeIndex: 7, orderItem: '31474-2' },
      ]),
    ),
    [[1, '31474-1', 'nota']],
  );
});

test('pareamento: fora da tela, um item do pedido não recebe dois itens da nota', () => {
  const same = [
    nfe(1, { description: 'TUBO COBRE 66MM 2.1/2', quantity: 10 }),
    nfe(2, { description: 'TUBO COBRE 66MM 2.1/2', quantity: 10 }),
  ];
  assert.deepEqual(pairsOf(pairEntryItems(same, [tubo()])), [
    [1, '31474-1', 'descricao'],
    [2, null, null],
  ]);
  const cited = same.map(item => ({ ...item, purchaseOrderId: 31474, purchaseOrderItem: 1 }));
  assert.deepEqual(pairsOf(pairEntryItems(cited, [tubo()])), [
    [1, '31474-1', 'nota'],
    [2, null, null],
  ]);
});

test('pareamento: item que cita um pedido marcado só procura nele pela descrição', () => {
  const orders = [tubo(), order(31475, 1, 'Tubo Cobre 66mm Classe A', 20)];
  const item = nfe(1, { description: 'TUBO COBRE 66MM 2.1/2', quantity: 10 });
  // Sem citação: o mais parecido (1 contra 0,6).
  assert.deepEqual(pairsOf(pairEntryItems([item, nfe(2, { description: 'X' }), nfe(3, { description: 'Y' })], orders)).slice(0, 1), [
    [1, '31474-1', 'descricao'],
  ]);
  // Citando o 31475 (sem o número do item): fica no 31475 mesmo menos parecido.
  const cites = { ...item, purchaseOrderId: 31475 };
  assert.deepEqual(pairsOf(pairEntryItems([cites, nfe(2, { description: 'X' }), nfe(3, { description: 'Y' })], orders)).slice(0, 1), [
    [1, '31475-1', 'descricao'],
  ]);
  // Citando um pedido que não está marcado: procura em todos.
  const other = { ...item, purchaseOrderId: 39999 };
  assert.deepEqual(pairsOf(pairEntryItems([other, nfe(2, { description: 'X' }), nfe(3, { description: 'Y' })], orders)).slice(0, 1), [
    [1, '31474-1', 'descricao'],
  ]);
});

// ----- Confronto (regras 7 a 9) -----

/** Linha da nota que repete o item 1 do PP 31474. */
const tuboLine = (index: number, quantity: number, over: Partial<NfeItem> = {}) =>
  nfe(index, {
    description: 'TUBO COBRE 66MM 2.1/2"',
    unit: 'M',
    quantity,
    unitPrice: 300.77,
    total: Math.round(quantity * 30077) / 100,
    ...over,
  });
const tampaLine = (index: number, over: Partial<NfeItem> = {}) =>
  nfe(index, { description: 'TAMPA FERRO FUNDIDO 40X60 ARO SANEPAR', unit: 'UND', quantity: 1, unitPrice: 689.21, total: 689.21, ...over });
const confront = (
  items: NfeItem[],
  orders: PurchaseOrderItem[] = PP_31474(),
  choices: { nfeIndex: number; orderItem: string | null }[] = [],
  selected = 1,
) => confrontEntry(items, orders, pairEntryItems(items, orders, choices), selected);
const kinds = (result: ReturnType<typeof confrontEntry>) => result.lines.map(line => line.issues.map(issue => issue.kind));
const messages = (result: ReturnType<typeof confrontEntry>, line: number) => result.lines[line].issues.map(issue => plain(issue.message));

test('normalizeUnit e sameUnit: sinônimos comuns, sem converter uma unidade em outra', () => {
  assert.equal(normalizeUnit('UND'), 'un');
  assert.equal(normalizeUnit('Unid.'), 'un');
  assert.equal(normalizeUnit('M²'), 'm2');
  assert.equal(normalizeUnit('m³'), 'm3');
  assert.equal(normalizeUnit('MT'), 'm');
  assert.equal(normalizeUnit('Pç'), 'pc');
  assert.equal(normalizeUnit('Kg.'), 'kg');
  assert.equal(sameUnit('UND', 'un'), true);
  assert.equal(sameUnit('M', 'm'), true);
  assert.equal(sameUnit('CX', 'un'), false);
  assert.equal(sameUnit('M', 'M2'), false);
});

test('confronto: nota igual ao pedido bate ("M" = "m", "UND" = "un")', () => {
  const result = confront([
    tuboLine(1, 20, { purchaseOrderId: 31474, purchaseOrderItem: 1 }),
    tampaLine(2, { purchaseOrderId: 31474, purchaseOrderItem: 2 }),
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.failing, 0);
  assert.equal(result.needsOrder, false);
  assert.deepEqual(result.totals, { nfe: 6704.61, order: 6704.61 });
  assert.deepEqual(kinds(result), [[], []]);
  assert.equal(result.lines[0].open, 20);
  assert.equal(result.lines[0].unitNet, 300.77);
  assert.equal(result.lines[0].totalNet, 6015.4);
  // A linha gravada repete o confronto.
  assert.deepEqual(entryLinesOf(result)[1], {
    index: 2,
    description: 'TAMPA FERRO FUNDIDO 40X60 ARO SANEPAR',
    unit: 'UND',
    quantity: 1,
    unitNet: 689.21,
    totalNet: 689.21,
    purchaseOrderId: 31474,
    itemNumber: 2,
    resourceId: 102,
    orderDescription: 'Tampa de Ferro Fundido 40x60cm com Aro Padrão Sanepar',
    orderUnit: 'un',
    orderNetPrice: 689.21,
    open: 1,
    pairOrigin: 'nota',
    // Sem cadastro de unidades lido (o PP 31474 dos testes não tem `units`): a do pedido, razão 1.
    movementUnit: 'un',
    factor: 1,
    orderQuantity: 1,
    unitOrigin: 'pedido',
    issues: [],
  });
});

test('confronto: sem o cadastro de unidades lido, unidade diferente ("CX" contra "un") é o único erro da linha', () => {
  const result = confront([
    tampaLine(1, { unit: 'CX', quantity: 3, unitPrice: 720, total: 2160, freight: 99, purchaseOrderId: 31474, purchaseOrderItem: 2 }),
  ]);
  assert.equal(result.ok, false);
  assert.deepEqual(kinds(result), [['unidade']]);
  const unread = (unit: string) =>
    `Unidade diferente: nota em ${unit}, pedido em un, e o cadastro de unidades do insumo não pôde ser lido do Sienge. Confira de novo; se continuar, avise o Suprimentos.`;
  assert.deepEqual(messages(result, 0), [unread('CX')]);
  assert.equal(result.lines[0].conversion, null);
  const blank = confront([tampaLine(1, { unit: '', purchaseOrderId: 31474, purchaseOrderItem: 2 })]);
  assert.deepEqual(messages(blank, 0), [unread('(sem unidade)')]);
});

test('confronto: quantidade maior que a em aberto (parcial pode)', () => {
  const over = confront([tuboLine(1, 25, { purchaseOrderId: 31474, purchaseOrderItem: 1 })]);
  assert.deepEqual(kinds(over), [['quantidade']]);
  assert.deepEqual(messages(over, 0), ['Quantidade maior que a pendente no pedido: nota 25 m, pendente 20 m (5 m a mais).']);
  const partial = confront([tuboLine(1, 12, { purchaseOrderId: 31474, purchaseOrderItem: 1 })]);
  assert.equal(partial.ok, true);
});

test('confronto: duas linhas no mesmo item do pedido somam contra o em aberto', () => {
  const items = [tuboLine(1, 12), tuboLine(2, 12)];
  const result = confront(items, PP_31474(), [
    { nfeIndex: 1, orderItem: '31474-1' },
    { nfeIndex: 2, orderItem: '31474-1' },
  ]);
  assert.deepEqual(
    result.lines.map(line => line.open),
    [20, 8],
  );
  assert.deepEqual(kinds(result), [[], ['quantidade']]);
  assert.deepEqual(messages(result, 1), ['Quantidade maior que a pendente no pedido: nota 12 m, pendente 8 m (4 m a mais).']);
  assert.equal(result.failing, 1);
});

test('confronto: unitário com folga de R$ 0,01', () => {
  const outside = confront([tuboLine(1, 20, { unitPrice: 300.79, total: 6015.8, purchaseOrderId: 31474, purchaseOrderItem: 1 })]);
  assert.deepEqual(kinds(outside), [['unitario', 'total']]);
  assert.deepEqual(messages(outside, 0), [
    'Custo unitário diferente: nota R$ 300,79, pedido R$ 300,77 (R$ 0,02 a mais).',
    'Custo total do item diferente: nota R$ 6.015,80, pedido R$ 6.015,40 (R$ 0,40 a mais).',
  ]);
  for (const total of [689.22, 689.2])
    assert.equal(confront([tampaLine(1, { total, purchaseOrderId: 31474, purchaseOrderItem: 2 })]).ok, true, `R$ ${total}`);
  const below = confront([tampaLine(1, { total: 689.19, purchaseOrderId: 31474, purchaseOrderItem: 2 })]);
  assert.deepEqual(kinds(below), [['unitario']]);
  assert.deepEqual(messages(below, 0), ['Custo unitário diferente: nota R$ 689,19, pedido R$ 689,21 (R$ 0,02 a menos).']);
});

test('confronto: total do item com folga de R$ 0,05, mesmo com o unitário dentro (quantidade grande)', () => {
  const big = [tubo({ quantity: 200, open: 200, schedules: [schedule(1, 200)] })];
  const over = confront([tuboLine(1, 100, { unitPrice: 300.775, total: 30077.5, purchaseOrderId: 31474, purchaseOrderItem: 1 })], big);
  assert.deepEqual(kinds(over), [['total']]);
  assert.deepEqual(messages(over, 0), ['Custo total do item diferente: nota R$ 30.077,50, pedido R$ 30.077,00 (R$ 0,50 a mais).']);
  const under = confront([tuboLine(1, 100, { total: 30076.5, purchaseOrderId: 31474, purchaseOrderItem: 1 })], big);
  assert.deepEqual(messages(under, 0), ['Custo total do item diferente: nota R$ 30.076,50, pedido R$ 30.077,00 (R$ 0,50 a menos).']);
  assert.equal(confront([tuboLine(1, 100, { total: 30077.05, purchaseOrderId: 31474, purchaseOrderItem: 1 })], big).ok, true);
});

test('confronto: frete igual ao do pedido (quantidade × frete unitário), folga de R$ 0,05', () => {
  const withFreight = [tubo({ freightUnitPrice: 2 })];
  const over = confront([tuboLine(1, 20, { freight: 50, purchaseOrderId: 31474, purchaseOrderItem: 1 })], withFreight);
  assert.deepEqual(kinds(over), [['frete']]);
  assert.deepEqual(messages(over, 0), ['Frete diferente: nota R$ 50,00, pedido R$ 40,00 (R$ 10,00 a mais).']);
  assert.equal(confront([tuboLine(1, 20, { freight: 40.05, purchaseOrderId: 31474, purchaseOrderItem: 1 })], withFreight).ok, true);
  // Frete na nota que o pedido não tem.
  const unexpected = confront([tuboLine(1, 20, { freight: 15, purchaseOrderId: 31474, purchaseOrderItem: 1 })]);
  assert.deepEqual(messages(unexpected, 0), ['Frete diferente: nota R$ 15,00, pedido R$ 0,00 (R$ 15,00 a mais).']);
});

test('confronto: o desconto do item entra no unitário e no total líquidos', () => {
  const result = confront([
    tuboLine(1, 20, { unitPrice: 320, total: 6400, discount: 384.6, purchaseOrderId: 31474, purchaseOrderItem: 1 }),
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.lines[0].totalNet, 6015.4);
  assert.equal(result.lines[0].unitNet, 300.77);
  assert.deepEqual(result.totals, { nfe: 6015.4, order: 6015.4 });
});

test('confronto: sem pedido marcado, sem par e nota vazia', () => {
  const items = [tuboLine(1, 20), tampaLine(2)];
  const none = confrontEntry(items, [], pairEntryItems(items, []), 0);
  assert.equal(none.needsOrder, true);
  assert.equal(none.ok, false);
  assert.equal(none.failing, 2);
  assert.deepEqual(kinds(none), [['sem-pedido'], ['sem-pedido']]);
  assert.deepEqual(messages(none, 0), ['Marque o pedido de compra desta nota.']);
  assert.deepEqual(none.totals, { nfe: 0, order: 0 });
  // Pedido marcado e linha sem par.
  const unpaired = confront(
    [tuboLine(1, 20, { purchaseOrderId: 31474, purchaseOrderItem: 1 }), nfe(2, { description: 'LUVA' }), nfe(3, { description: 'CURVA' })],
    [tubo()],
  );
  assert.deepEqual(kinds(unpaired), [[], ['sem-par'], ['sem-par']]);
  assert.deepEqual(messages(unpaired, 1), ['Item da nota sem par no pedido. Escolha o item do pedido ou avise o Suprimentos.']);
  assert.equal(unpaired.lines[1].open, null);
  // Só as linhas com par entram nos totais.
  assert.deepEqual(unpaired.totals, { nfe: 6015.4, order: 6015.4 });
  // Par apontando para item que não está na lista conta como sem par.
  const ghost = confrontEntry([tuboLine(1, 20)], [tubo()], [{ nfeIndex: 1, orderItem: '31474-9', origin: 'manual' }], 1);
  assert.deepEqual(kinds(ghost), [['sem-par']]);
  const empty = confrontEntry([], [tubo()], [], 1);
  assert.equal(empty.ok, false);
  assert.equal(empty.failing, 0);
});

// ----- O lançamento no Sienge (regra 10) -----

test('buildInvoiceDeliveries: soma as linhas do mesmo item e distribui pelas entregas em aberto, da mais antiga para a mais nova', () => {
  const schedules = normalizeDeliverySchedules([
    { deliveryScheduleNumber: 3, sheduledDate: '2026-12-20', sheduledQuantity: 10, deliveredQuantity: 0 },
    { deliveryScheduleNumber: 1, sheduledDate: '2026-12-10', sheduledQuantity: 10, deliveredQuantity: 4 },
    { deliveryScheduleNumber: 2, sheduledDate: '2026-12-01', sheduledQuantity: 5, deliveredQuantity: 5 },
  ]);
  const orders = [withSchedules(normalizePurchaseOrderItems(31474, PP_31474_ITEMS)[0], schedules), tampa()];
  assert.equal(orders[0].open, 16);
  const items = [tuboLine(1, 5), tampaLine(2), tuboLine(3, 7)];
  const result = confront(items, orders, [
    { nfeIndex: 1, orderItem: '31474-1' },
    { nfeIndex: 2, orderItem: '31474-2' },
    { nfeIndex: 3, orderItem: '31474-1' },
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual(buildInvoiceDeliveries(result), {
    deliveriesOrder: [
      { purchaseOrderId: 31474, itemNumber: 1, deliveryScheduleNumber: 1, deliveredQuantity: 6, keepBalance: true },
      { purchaseOrderId: 31474, itemNumber: 1, deliveryScheduleNumber: 3, deliveredQuantity: 6, keepBalance: true },
      { purchaseOrderId: 31474, itemNumber: 2, deliveryScheduleNumber: 1, deliveredQuantity: 1, keepBalance: true },
    ],
  });
});

test('buildInvoiceDeliveries: confronto que não bateu não vira corpo; item sem entrega que receba também não', () => {
  const failing = confront([tuboLine(1, 25, { purchaseOrderId: 31474, purchaseOrderItem: 1 })]);
  assert.throws(() => buildInvoiceDeliveries(failing), /O confronto não bateu: nada é lançado no Sienge\./);
  // Em aberto informado sem entregas (não acontece com `withSchedules`, mas o corpo não pode sair errado).
  const noSchedules = confront([tuboLine(1, 20, { purchaseOrderId: 31474, purchaseOrderItem: 1 })], [tubo({ schedules: [] })]);
  assert.equal(noSchedules.ok, true);
  assert.throws(() => buildInvoiceDeliveries(noSchedules), /O item 1 do pedido 31474 não tem entrega em aberto que receba a quantidade\./);
});

test('buildInvoiceHeader: documento NFE, compra, a chave nas observações e data de emissão obrigatória', () => {
  const note = normalizeNfeNote(parsedKey(), {
    ...NOTE_PARTS,
    document: { ...NOTE_PARTS.document.results[0], dataEmissaoDocumentoFiscal: '04/12/2026' },
  });
  const header = buildInvoiceHeader({
    note,
    supplierId: 5521,
    companyId: 1,
    movementDate: '2026-12-07',
    actorName: 'Silvio Tito',
    purchaseOrderIds: [31474],
  });
  assert.deepEqual(header, {
    documentId: STOCK_ENTRY_DOCUMENT_ID,
    number: '234089',
    series: '1',
    supplierId: 5521,
    companyId: 1,
    movementTypeId: STOCK_ENTRY_MOVEMENT_TYPE,
    movementDate: '2026-12-07',
    issueDate: '2026-12-04',
    notes: `Chave de acesso da NF-e: ${KEY}. Entrada conferida ao pedido 31474 e lançada pelo Obra 360 (aba 2.5) por Silvio Tito.`,
  });
  assert.equal(STOCK_ENTRY_DOCUMENT_ID, 'NFE');
  assert.equal(STOCK_ENTRY_MOVEMENT_TYPE, 1);
  const two = buildInvoiceHeader({
    note,
    supplierId: 5521,
    companyId: 1,
    movementDate: '2026-12-07',
    actorName: 'Silvio Tito',
    purchaseOrderIds: [31474, 31475],
  });
  assert.match(two.notes, /Entrada conferida aos pedidos 31474, 31475 e lançada/);
  const long = buildInvoiceHeader({
    note,
    supplierId: 5521,
    companyId: 1,
    movementDate: '2026-12-07',
    actorName: 'X'.repeat(600),
    purchaseOrderIds: [31474],
  });
  assert.equal(long.notes.length, 500);
  assert.ok(long.notes.startsWith(`Chave de acesso da NF-e: ${KEY}.`));
  assert.throws(
    () =>
      buildInvoiceHeader({
        note: { ...note, issueDate: null },
        supplierId: 5521,
        companyId: 1,
        movementDate: '2026-12-07',
        actorName: 'Silvio Tito',
        purchaseOrderIds: [31474],
      }),
    /A nota está sem data de emissão\./,
  );
});

test('invoiceSequentialOf: do corpo do 201 ou do Location', () => {
  assert.equal(invoiceSequentialOf({ sequentialNumber: 35341 }, null), 35341);
  assert.equal(invoiceSequentialOf({ sequentialNumber: '35341' }, null), 35341);
  assert.equal(invoiceSequentialOf(null, 'https://api.sienge.com.br/atr/public/api/v1/purchase-invoices/35341'), 35341);
  assert.equal(invoiceSequentialOf({ sequentialNumber: 0 }, '/public/api/v1/purchase-invoices/77'), 77);
  assert.equal(invoiceSequentialOf('', null), null);
  assert.equal(invoiceSequentialOf({}, '/public/api/v1/creditors/12'), null);
});

// ----- Pedido da rota -----

test('parseStockEntryRequest: pedidos válidos', () => {
  assert.deepEqual(parseStockEntryRequest({ action: 'conferir', key: KEY }), { action: 'conferir', key: KEY });
  assert.deepEqual(
    parseStockEntryRequest({
      action: 'avisar',
      key: KEY,
      purchaseOrderIds: ['31474', 31474, 31475],
      pairs: [
        { nfeIndex: 1, orderItem: '31474-1' },
        { nfeIndex: '2', orderItem: null },
      ],
      entryId: '3f2c9a1e-7b4d-4c1a-9e0f-1a2b3c4d5e6f',
    }),
    {
      action: 'avisar',
      key: KEY,
      purchaseOrderIds: [31474, 31475],
      pairs: [
        { nfeIndex: 1, orderItem: '31474-1' },
        { nfeIndex: 2, orderItem: null },
      ],
      entryId: '3f2c9a1e-7b4d-4c1a-9e0f-1a2b3c4d5e6f',
    },
  );
  assert.equal(parseStockEntryRequest({ action: 'lancar', key: KEY, entryId: 'abcd1234' }).entryId, 'abcd1234');
  // `conferir` ignora o identificador.
  assert.equal(parseStockEntryRequest({ action: 'conferir', key: KEY, entryId: 'x' }).entryId, undefined);
  // A chave em si é conferida depois, por `parseNfeKey`.
  assert.equal(parseStockEntryRequest({ action: 'conferir', key: '' }).key, '');
});

test('parseStockEntryRequest: pedidos inválidos', () => {
  const invalid: [unknown, RegExp][] = [
    [null, /Pedido inválido/],
    [[], /Pedido inválido/],
    [{ action: 'apagar', key: KEY }, /Ação inválida/],
    [{ key: KEY }, /Ação inválida/],
    [{ action: 'conferir', key: 123 }, /Chave de acesso inválida/],
    [{ action: 'conferir', key: 'x'.repeat(401) }, /Chave de acesso inválida/],
    [{ action: 'conferir', key: KEY, purchaseOrderIds: 31474 }, /Pedidos inválidos/],
    [{ action: 'conferir', key: KEY, purchaseOrderIds: Array.from({ length: 21 }, (_, at) => 31000 + at) }, /Pedidos inválidos/],
    [{ action: 'conferir', key: KEY, purchaseOrderIds: [0] }, /Pedidos inválidos/],
    [{ action: 'conferir', key: KEY, purchaseOrderIds: ['abc'] }, /Pedidos inválidos/],
    [{ action: 'conferir', key: KEY, purchaseOrderIds: [1.5] }, /Pedidos inválidos/],
    [{ action: 'conferir', key: KEY, pairs: {} }, /Pares inválidos/],
    [{ action: 'conferir', key: KEY, pairs: ['x'] }, /Pares inválidos/],
    [{ action: 'conferir', key: KEY, pairs: [{ nfeIndex: 0, orderItem: null }] }, /Pares inválidos/],
    [{ action: 'conferir', key: KEY, pairs: [{ nfeIndex: 1, orderItem: '31474' }] }, /Pares inválidos/],
    [{ action: 'conferir', key: KEY, pairs: [{ nfeIndex: 1 }] }, /Pares inválidos/],
    [
      { action: 'conferir', key: KEY, pairs: Array.from({ length: 501 }, (_, at) => ({ nfeIndex: at + 1, orderItem: null })) },
      /Pares inválidos/,
    ],
    [{ action: 'avisar', key: KEY }, /Identificador da entrada inválido/],
    [{ action: 'lancar', key: KEY, entryId: 'abc' }, /Identificador da entrada inválido/],
    [{ action: 'lancar', key: KEY, entryId: 'abc 12345' }, /Identificador da entrada inválido/],
    [{ action: 'lancar', key: KEY, entryId: 'x'.repeat(65) }, /Identificador da entrada inválido/],
  ];
  for (const [body, error] of invalid) assert.throws(() => parseStockEntryRequest(body), error, JSON.stringify(body)?.slice(0, 80));
});

// ----- Nota repetida (regra 4) -----

test('repeatedInObra360: dia e hora de Brasília, quem lançou e a nota de compra', () => {
  assert.equal(
    repeatedInObra360({ createdAt: '2026-12-07T17:32:00.000Z', createdByName: 'Silvio Tito', invoiceSequential: 35341 }),
    'Esta nota já entrou pelo Obra 360 em 07/12 às 14:32, por Silvio Tito (nota de compra 35341 no Sienge). Não dê entrada de novo.',
  );
  // Depois da meia-noite em UTC ainda é o dia anterior em Brasília.
  assert.equal(
    repeatedInObra360({ createdAt: '2026-12-08T01:05:00.000Z', createdByName: '', invoiceSequential: null }),
    'Esta nota já entrou pelo Obra 360 em 07/12 às 22:05, por pessoa fora do cadastro. Não dê entrada de novo.',
  );
});

test('repeatedInSienge: número, série, lançamento, data e quem lançou', () => {
  assert.equal(
    repeatedInSienge(SIENGE_INVOICE[0]),
    'O Sienge já tem esta nota de compra (nº 234089, série 001, lançamento 35290) em 04/12/2026 por GENILSON.MACIEL. Não dê entrada de novo. Se ela foi criada sem itens pelo Obra 360, peça ao Suprimentos para excluí-la no Sienge e bipe de novo.',
  );
  assert.equal(
    repeatedInSienge({ ...SIENGE_INVOICE[0], series: '', createdAt: null, createdBy: '' }),
    'O Sienge já tem esta nota de compra (nº 234089, série —, lançamento 35290). Não dê entrada de novo. Se ela foi criada sem itens pelo Obra 360, peça ao Suprimentos para excluí-la no Sienge e bipe de novo.',
  );
});

// ----- Indicadores (regra 15) -----

let seq = 0;
const entry = (over: Partial<StockEntryRecord>): StockEntryRecord => ({
  id: `entrada-${++seq}`,
  workId: 'w-mozine',
  account: 'atr',
  costCenterId: 34,
  companyId: 1,
  nfeKey: KEY,
  nfeNumber: 234089,
  nfeSeries: 1,
  issueDate: null,
  supplierId: 5521,
  supplierCnpj: '02821150000191',
  supplierName: 'STROBELETRO',
  purchaseOrderIds: [31474],
  total: 0,
  status: 'launched',
  lines: [],
  failing: 0,
  invoiceSequential: null,
  payload: null,
  siengeStatus: null,
  error: '',
  notifiedAt: null,
  stockUnmoved: null,
  excludedAt: null,
  excludedBy: null,
  excludedByName: '',
  exclusionReason: '',
  createdBy: 'u-tito',
  createdByName: 'Silvio Tito',
  createdAt: '2026-12-07T12:00:00.000Z',
  updatedAt: '2026-12-07T12:00:00.000Z',
  ...over,
});

const RECORDS: StockEntryRecord[] = [
  // Lançadas: 6 e 2 dias da emissão à entrada; uma sem data de emissão; uma com a emissão depois da entrada (0).
  entry({ nfeKey: 'K1', status: 'launched', total: 6704.61, issueDate: '2026-12-01', createdAt: '2026-12-07T17:00:00.000Z' }),
  entry({
    nfeKey: 'K2',
    status: 'launched',
    supplierName: 'TIGRE',
    total: 1000,
    issueDate: '2026-12-05',
    createdAt: '2026-12-07T13:00:00.000Z',
  }),
  entry({ nfeKey: 'K3', status: 'launched', supplierName: 'TIGRE', total: 500, createdAt: '2026-12-06T12:00:00.000Z' }),
  // 23:30 de 07/12 em Brasília: dentro do período.
  entry({
    nfeKey: 'K6',
    status: 'launched',
    supplierName: 'TIGRE',
    total: 100,
    issueDate: '2026-12-08',
    createdAt: '2026-12-08T02:30:00.000Z',
  }),
  // Divergentes: K4 avisada duas vezes conta uma; K1 divergiu e depois foi lançada (conta nas duas colunas).
  entry({ nfeKey: 'K4', status: 'divergent', createdAt: '2026-12-05T12:00:00.000Z' }),
  entry({ nfeKey: 'K4', status: 'divergent', createdAt: '2026-12-05T15:00:00.000Z' }),
  entry({ nfeKey: 'K1', status: 'divergent', createdAt: '2026-12-07T12:00:00.000Z' }),
  entry({ nfeKey: 'K5', status: 'divergent', supplierName: '', supplierCnpj: '11222333000181', createdAt: '2026-12-06T10:00:00.000Z' }),
  entry({ nfeKey: 'K7', status: 'failed', createdAt: '2026-12-06T11:00:00.000Z' }),
  entry({ nfeKey: 'K8', status: 'refused', createdAt: '2026-12-06T11:30:00.000Z' }),
  entry({ nfeKey: 'K9', status: 'sending', createdAt: '2026-12-07T20:00:00.000Z' }),
  // 00:30 de 08/12 em Brasília: fora do período.
  entry({ nfeKey: 'K10', status: 'launched', total: 999, createdAt: '2026-12-08T03:30:00.000Z' }),
  // Antes do período.
  entry({ nfeKey: 'K11', status: 'divergent', supplierName: 'ANTIGA', createdAt: '2026-11-30T12:00:00.000Z' }),
];

test('summarizeStockEntries: período em dias de Brasília, divergente repetida conta uma vez, média de dias e fornecedores', () => {
  assert.deepEqual(summarizeStockEntries(RECORDS, { from: '2026-12-01', to: '2026-12-07' }), {
    launched: 4,
    divergent: 3,
    failed: 1,
    refused: 1,
    excluded: 0,
    unstocked: 0,
    launchedValue: 8304.61,
    // 6, 2 e 0 dias: 2,67 arredondado a uma casa.
    averageDays: 2.7,
    maxDays: 6,
    bySupplier: [
      { supplier: 'STROBELETRO', launched: 1, divergent: 2 },
      { supplier: '11.222.333/0001-81', launched: 0, divergent: 1 },
    ],
    lastAt: '2026-12-08T02:30:00.000Z',
  });
});

test('summarizeStockEntries: sem período conta tudo; sem registro, tudo zerado', () => {
  const all = summarizeStockEntries(RECORDS);
  assert.equal(all.launched, 5);
  assert.equal(all.divergent, 4);
  assert.equal(all.launchedValue, 9303.61);
  assert.equal(all.lastAt, '2026-12-08T03:30:00.000Z');
  assert.deepEqual(
    all.bySupplier.map(row => [row.supplier, row.divergent]),
    [
      ['STROBELETRO', 2],
      ['11.222.333/0001-81', 1],
      ['ANTIGA', 1],
    ],
  );
  assert.deepEqual(summarizeStockEntries([]), {
    launched: 0,
    divergent: 0,
    failed: 0,
    refused: 0,
    excluded: 0,
    unstocked: 0,
    launchedValue: 0,
    averageDays: null,
    maxDays: null,
    bySupplier: [],
    lastAt: null,
  });
});

// ----- Unidade de movimento (modelo de 09/12/2026, regras 1 a 8) -----
//
// Dados reais lidos do Sienge em 09/12/2026: NF-e 54351 da Forttel (Blentt, emitida em 04/12/2026, R$ 497,30, 7
// itens) e PP 31681 (Blentt, 8 itens, nada entregue), com as unidades de movimento dos insumos na obra 35.

/** O corpo de `GET /building-cost-estimations/35/resource-units-of-movement` para os insumos do PP 31681. */
const UNITS_BODY = {
  resultSetMetadata: { count: 19, offset: 0, limit: 200 },
  results: [
    {
      resourceId: 994,
      resourceDescription: 'Desinfetante',
      unitOfMeasureSymbol: 'l',
      unitOfMeasureDescription: 'Litro',
      isDefault: true,
      conversionFactor: 1.0,
      id: 15,
      unitOfMeasureId: 15,
    },
    {
      resourceId: 994,
      resourceDescription: 'Desinfetante',
      unitOfMeasureSymbol: 'un',
      unitOfMeasureDescription: 'Unidade',
      isDefault: false,
      conversionFactor: 5.0,
      id: 34,
      unitOfMeasureId: 34,
    },
    {
      resourceId: 994,
      resourceDescription: 'Desinfetante',
      unitOfMeasureSymbol: 'lt',
      unitOfMeasureDescription: 'Lata',
      isDefault: false,
      conversionFactor: 5.0,
      id: 41,
      unitOfMeasureId: 41,
    },
    { resourceId: 995, unitOfMeasureSymbol: 'l', unitOfMeasureDescription: 'Litro', isDefault: true, conversionFactor: 1.0 },
    { resourceId: 995, unitOfMeasureSymbol: 'un', unitOfMeasureDescription: 'Unidade', isDefault: false, conversionFactor: 5.0 },
    { resourceId: 995, unitOfMeasureSymbol: 'gl3,6', unitOfMeasureDescription: 'Galão 3,6 L', isDefault: false, conversionFactor: 3.6 },
    { resourceId: 995, unitOfMeasureSymbol: 'ud', unitOfMeasureDescription: 'Unidade 500 ml', isDefault: false, conversionFactor: 0.5 },
    // Papel Higiênico: a padrão vem depois no Sienge, e o pedido está em pct, que não é a padrão.
    { resourceId: 1017, unitOfMeasureSymbol: 'pct', unitOfMeasureDescription: 'Pacote', isDefault: false, conversionFactor: 4.0 },
    { resourceId: 1017, unitOfMeasureSymbol: 'un', unitOfMeasureDescription: 'Unidade', isDefault: true, conversionFactor: 1.0 },
    { resourceId: 1448, unitOfMeasureSymbol: 'pct', unitOfMeasureDescription: 'Pacote', isDefault: false, conversionFactor: 1000.0 },
    { resourceId: 1448, unitOfMeasureSymbol: 'rol', unitOfMeasureDescription: 'Rolo', isDefault: false, conversionFactor: 0.01 },
    { resourceId: 1448, unitOfMeasureSymbol: 'un', unitOfMeasureDescription: 'Unidade', isDefault: true, conversionFactor: 1.0 },
    { resourceId: 7225, unitOfMeasureSymbol: 'cx', unitOfMeasureDescription: 'Caixa', isDefault: false, conversionFactor: 1.0 },
    { resourceId: 7225, unitOfMeasureSymbol: 'pct', unitOfMeasureDescription: 'Pacote', isDefault: false, conversionFactor: 8.0 },
    { resourceId: 7225, unitOfMeasureSymbol: 'rol', unitOfMeasureDescription: 'Rolo', isDefault: false, conversionFactor: 1.0 },
    { resourceId: 7225, unitOfMeasureSymbol: 'un', unitOfMeasureDescription: 'Unidade', isDefault: true, conversionFactor: 1.0 },
    { resourceId: 1012, unitOfMeasureSymbol: 'un', unitOfMeasureDescription: 'Unidade', isDefault: true, conversionFactor: 1.0 },
    { resourceId: 1041, unitOfMeasureSymbol: 'un', unitOfMeasureDescription: 'Unidade', isDefault: true, conversionFactor: 1.0 },
    { resourceId: 1043, unitOfMeasureSymbol: 'un', unitOfMeasureDescription: 'Unidade', isDefault: true, conversionFactor: 1.0 },
  ],
};

/** Os 8 itens do PP 31681, todos com uma entrega em aberto do tamanho do pedido. */
const PP_31681_ROWS: [number, number, string, string, number, number][] = [
  [1, 1448, '02.031.101', 'Papel Toalha', 30, 12.38],
  [2, 7225, '', 'Papel HigiÊnico Rolão 300 Metros', 30, 6.8507],
  [3, 1043, '02.077.061', 'Vassourão Gari Madeira 37cm', 5, 26.75],
  [4, 1041, '02.077.059', 'Vassoura', 5, 8.4],
  [5, 1012, '02.077.030', 'Pano de Chão', 10, 3.48],
  [6, 994, '02.077.012', 'Desinfetante', 25, 1.822],
  [7, 995, '02.077.013', 'Detergente', 25, 2.13],
  [8, 1017, '02.077.035', 'Papel Higiênico', 30, 3.46],
];
const PP_31681_UNITS: Record<number, string> = { 1: 'pct', 2: 'rol', 3: 'un', 4: 'un', 5: 'un', 6: 'l', 7: 'l', 8: 'pct' };
const PP_31681 = (units: Map<number, UnitOfMovement[]> | null = normalizeUnitsOfMovement(UNITS_BODY)): PurchaseOrderItem[] =>
  withUnits(
    PP_31681_ROWS.map(([itemNumber, resourceId, resourceCode, description, quantity, price]) => ({
      purchaseOrderId: 31681,
      itemNumber,
      resourceId,
      resourceCode,
      description,
      unit: PP_31681_UNITS[itemNumber],
      quantity,
      unitPrice: price,
      netPrice: price,
      freightUnitPrice: 0,
      ipiPercent: 0,
      schedules: [schedule(1, quantity)],
      open: quantity,
    })),
    units,
  );

/** Os 7 itens da NF-e 54351, como `normalizeNfeItems` os devolve. */
const NFE_54351: NfeItem[] = (
  [
    ['22424', 'DESINFETANTE 05L LAVANDA - QUIMICPAR', '38089419', 'UN', 5, 9.11, 45.55],
    ['19362', 'DETERGENTE 05L NEUTRO - QUIMICPAR', '34012010', 'UN', 5, 10.65, 53.25],
    ['22466', 'PAPEL HIG. ROLAO 100% CELULOSE FL. SIMPLES 09x300m C/08 - GRAMPEL', '48181000', 'FD', 4, 51.38, 205.52],
    ['22144', 'PAPEL HIG. ROLINHO BR FL. SMPLES PCT 04x30m - DELICATE SOFT', '48181000', 'UN', 30, 3.46, 103.8],
    ['16621', 'SACO ALVEJADO PLUS SEMI PLUS 45x65 - CAEBI REF 10019', '63071000', 'UN', 10, 3.48, 34.8],
    ['21540', 'TOALHA PAPEL 2DB 100% CELULOSE 20x20 C/1000fls - PROFESSIONAL MONA', '48182000', 'UN', 1, 12.38, 12.38],
    ['18748', 'VASSOURA NYLON MOD. COMUM C/CABO - CHERRY COLOMBINA', '96039000', 'UN', 5, 8.4, 42],
  ] as const
).map(([code, description, ncm, unit, quantity, unitPrice, total], at) =>
  nfe(at + 1, { code, description, ncm, unit, quantity, unitPrice, total }),
);

const pairsWithUnits = (pairs: ReturnType<typeof pairEntryItems>) =>
  pairs.map(pair => [pair.nfeIndex, pair.orderItem, pair.origin, pair.unit ?? null, pair.unitOrigin ?? null]);

test('normalizeUnitsOfMovement: por insumo, a padrão primeiro, símbolo repetido uma vez, sem insumo ou símbolo fica fora', () => {
  const byResource = normalizeUnitsOfMovement({
    results: [
      ...UNITS_BODY.results,
      { resourceId: 994, unitOfMeasureSymbol: 'UN', conversionFactor: 9 },
      { resourceId: 0, unitOfMeasureSymbol: 'x' },
      { resourceId: 5 },
      'lixo',
    ],
  });
  assert.deepEqual(byResource.get(994), [
    { symbol: 'l', description: 'Litro', factor: 1, isDefault: true },
    { symbol: 'un', description: 'Unidade', factor: 5, isDefault: false },
    { symbol: 'lt', description: 'Lata', factor: 5, isDefault: false },
  ]);
  assert.deepEqual(
    byResource.get(1017)?.map(unit => unit.symbol),
    ['un', 'pct'],
  );
  assert.equal(byResource.has(0), false);
  assert.equal(byResource.has(5), false);
  assert.equal(normalizeUnitsOfMovement(null).size, 0);
  // `withUnits`: leitura que falhou marca todos como não lidos; insumo que a leitura não trouxe fica vazio.
  assert.equal(withUnits([tubo()], null)[0].units, null);
  assert.deepEqual(withUnits([tubo()], byResource)[0].units, []);
});

test('entryUnitOptions: razão para a unidade do pedido, mesmo quando ela não é a padrão (regras 2 e 5)', () => {
  const [toalha, rolao, , , , desinfetante, , papel] = PP_31681();
  assert.deepEqual(
    entryUnitOptions(desinfetante).options.map(option => [option.unit.symbol, option.ratio, option.isOrderUnit]),
    [
      ['l', 1, true],
      ['un', 5, false],
      ['lt', 5, false],
    ],
  );
  // Papel Higiênico pedido em pct (fator 4): 1 un vale 0,25 pct.
  assert.deepEqual(
    entryUnitOptions(papel).options.map(option => [option.unit.symbol, option.ratio]),
    [
      ['un', 0.25],
      ['pct', 1],
    ],
  );
  assert.deepEqual(
    entryUnitOptions(rolao).options.map(option => [option.unit.symbol, option.ratio]),
    [
      ['un', 1],
      ['cx', 1],
      ['pct', 8],
      ['rol', 1],
    ],
  );
  assert.equal(entryUnitOptions(toalha).read, true);
  // Cadastro não lido: só a do pedido, razão 1. Lido e vazio: também, como insumo de unidade única.
  const unread = entryUnitOptions(PP_31681(null)[5]);
  assert.deepEqual([unread.read, unread.options.map(option => [option.unit.symbol, option.ratio])], [false, [['l', 1]]]);
  const empty = entryUnitOptions({ ...desinfetante, units: [] });
  assert.deepEqual([empty.read, empty.orderUnitMissing, empty.options.length], [true, false, 1]);
  // Lido sem a unidade do pedido, ou com fator zerado: nenhuma (regra 5). Fator zerado de outra unidade fica fora.
  assert.equal(entryUnitOptions({ ...desinfetante, unit: 'gl' }).orderUnitMissing, true);
  const zeroed = (factor: number) => desinfetante.units?.map(unit => (unit.symbol === 'l' ? { ...unit, factor } : unit));
  assert.equal(entryUnitOptions({ ...desinfetante, units: zeroed(0) }).orderUnitMissing, true);
  const noLata = desinfetante.units?.map(unit => (unit.symbol === 'lt' ? { ...unit, factor: 0 } : unit));
  assert.deepEqual(
    entryUnitOptions({ ...desinfetante, units: noLata }).options.map(option => option.unit.symbol),
    ['l', 'un'],
  );
  // "UND" do pedido acha "un" pelo sinônimo; "lt" do cadastro não é "l" (lata não é litro).
  assert.equal(entryUnitOptions({ ...desinfetante, unit: 'LT' }).options.find(option => option.isOrderUnit)?.unit.description, 'Lata');
  assert.equal(entryUnitOptions({ ...PP_31681()[3], unit: 'UND' }).orderUnitMissing, false);
});

test('pickEntryUnit: escolhida na tela, única, pelo preço (empate pelo nome da nota), pelo nome, a do pedido (regra 3)', () => {
  const orders = PP_31681();
  const [desinf, deterg, rolao, rolinho, saco, toalha, vassoura] = NFE_54351;
  const of = (item: NfeItem, orderIndex: number, chosen: string | null = null) => {
    const picked = pickEntryUnit(item, orders[orderIndex], chosen);
    return [picked.option?.unit.symbol ?? null, picked.option?.ratio ?? null, picked.origin];
  };
  // un e lt batem pelo preço (R$ 9,11 ÷ 5 = R$ 1,822): fica a de mesmo nome da unidade da nota (UN).
  assert.deepEqual(of(desinf, 5), ['un', 5, 'preco']);
  assert.deepEqual(of(deterg, 6), ['un', 5, 'preco']);
  // A nota diz UN, mas o preço é o do pacote: pelo nome seria 7,5 pct a R$ 13,84.
  assert.deepEqual(of(rolinho, 7), ['pct', 1, 'preco']);
  assert.deepEqual(of(toalha, 0), ['pct', 1, 'preco']);
  // Nenhuma bate e FD não está no cadastro: a do pedido.
  assert.deepEqual(of(rolao, 1), ['rol', 1, 'pedido']);
  assert.deepEqual(of(saco, 4), ['un', 1, 'unica']);
  assert.deepEqual(of(vassoura, 3), ['un', 1, 'unica']);
  // A da tela vale se estiver no cadastro; senão a pré-escolha.
  assert.deepEqual(of(rolao, 1, 'PCT'), ['pct', 8, 'manual']);
  assert.deepEqual(of(rolao, 1, 'fd'), ['rol', 1, 'pedido']);
  // Sem preço que bata, o nome da nota: 5 LT de detergente a R$ 99 (lt não existe no detergente; ud não é LT).
  assert.deepEqual(of({ ...deterg, unit: 'UD', unitPrice: 99, total: 495 }, 6), ['ud', 0.5, 'nome']);
  // Cadastro não lido: a do pedido, mesmo com a escolha da tela.
  assert.deepEqual(
    [pickEntryUnit(desinf, PP_31681(null)[5], 'un').option?.unit.symbol, pickEntryUnit(desinf, PP_31681(null)[5]).origin],
    ['l', 'pedido'],
  );
  // Regra 5: sem a unidade do pedido no cadastro, nenhuma.
  assert.deepEqual(pickEntryUnit(desinf, { ...orders[5], unit: 'gl' }), { option: null, origin: null });
  assert.equal(unitFactorLabel(orders[5].units![1], orders[5].units), '1 un = 5 l');
  assert.equal(unitFactorLabel(orders[5].units![0], orders[5].units), 'padrão do insumo');
  assert.equal(unitFactorLabel(orders[1].units![2], orders[1].units), '1 pct = 8 un');
});

test('pareamento: NF-e 54351 liga 6 de 7 pelo preço convertido; o rolão vai pela descrição, na unidade do pedido (regra 6)', () => {
  const pairs = pairEntryItems(NFE_54351, PP_31681());
  assert.deepEqual(pairsWithUnits(pairs), [
    [1, '31681-6', 'preco', 'un', 'preco'],
    [2, '31681-7', 'preco', 'un', 'preco'],
    [3, '31681-2', 'descricao', 'rol', 'pedido'],
    [4, '31681-8', 'preco', 'pct', 'preco'],
    [5, '31681-5', 'preco', 'un', 'unica'],
    [6, '31681-1', 'preco', 'pct', 'preco'],
    [7, '31681-4', 'preco', 'un', 'unica'],
  ]);
  // Sem o cadastro de unidades, o preço só casa na razão 1: saco, vassoura, rolinho e toalha.
  assert.deepEqual(
    pairEntryItems(NFE_54351, PP_31681(null)).map(pair => [pair.nfeIndex, pair.origin]),
    [
      [1, 'descricao'],
      [2, 'descricao'],
      [3, 'descricao'],
      [4, 'preco'],
      [5, 'preco'],
      [6, 'preco'],
      [7, 'preco'],
    ],
  );
  // Preço igual em dois itens do pedido: empate fica para a pessoa (e a descrição não decide "PRODUTO X").
  const twins = [
    { ...PP_31681()[4], itemNumber: 5 },
    { ...PP_31681()[4], itemNumber: 9, description: 'Flanela' },
  ];
  assert.deepEqual(pairsOf(pairEntryItems([nfe(1, { description: 'PRODUTO X', quantity: 10, unitPrice: 3.48, total: 34.8 })], twins)), [
    [1, null, null],
  ]);
  // A unidade escolhida sem trocar o par: o par segue automático, a unidade é da tela.
  const chosen = pairEntryItems(NFE_54351, PP_31681(), [{ nfeIndex: 3, unit: 'pct' }]);
  assert.deepEqual(pairsWithUnits(chosen)[2], [3, '31681-2', 'descricao', 'pct', 'manual']);
  // Trocar o par pela tela com a unidade de outro insumo: a unidade não vale lá e volta a pré-escolha.
  const moved = pairEntryItems(NFE_54351, PP_31681(), [{ nfeIndex: 3, orderItem: '31681-3', unit: 'pct' }]);
  assert.deepEqual(pairsWithUnits(moved)[2], [3, '31681-3', 'manual', 'un', 'unica']);
});

test('confronto: NF-e 54351 bate em 6 linhas depois da conversão; o rolão em pct mostra 32 rol contra 30 (regras 4 e 8)', () => {
  const orders = PP_31681();
  const choices = [{ nfeIndex: 3, unit: 'pct' }];
  const result = confrontEntry(NFE_54351, orders, pairEntryItems(NFE_54351, orders, choices), 1);
  assert.deepEqual(kinds(result), [[], [], ['quantidade', 'unitario', 'total'], [], [], [], []]);
  assert.deepEqual(messages(result, 2), [
    'Quantidade maior que a pendente no pedido: nota 4 pct = 32 rol, pendente 30 rol (2 rol a mais).',
    'Custo unitário diferente (por rol): nota R$ 6,42, pedido R$ 6,85 (R$ 0,43 a menos).',
    'Custo total do item diferente: nota R$ 205,52, pedido R$ 219,22 (R$ 13,70 a menos).',
  ]);
  const desinf = result.lines[0].conversion;
  assert.deepEqual(
    desinf && [
      desinf.unit,
      desinf.factor,
      desinf.ratio,
      desinf.quantity,
      Math.round(desinf.unitNet * 10_000) / 10_000,
      desinf.origin,
      desinf.read,
    ],
    ['un', 5, 5, 25, 1.822, 'preco', true],
  );
  assert.deepEqual(
    result.lines.map(line => line.conversion?.quantity),
    [25, 25, 32, 30, 10, 1, 5],
  );
  assert.deepEqual(result.totals, { nfe: 497.3, order: 511 });
  assert.equal(result.failing, 1);
  // O que fica gravado na entrada, e a frase das telas e do e-mail.
  const lines = entryLinesOf(result);
  assert.deepEqual(
    [lines[0].movementUnit, lines[0].factor, lines[0].orderQuantity, lines[0].unitOrigin, entryLineConversion(lines[0])],
    ['un', 5, 25, 'preco', '5 un = 25 l'],
  );
  assert.equal(entryLineConversion(lines[3]), '');
  assert.equal(entryLineConversion(lines[2]), '4 pct = 32 rol');
  // Entrada gravada antes de 09/12 (sem os campos novos): nada a dizer.
  const { movementUnit: _unit, orderQuantity: _quantity, ...old } = lines[0];
  assert.equal(entryLineConversion(old), '');
});

test('confronto: unidade do pedido sem fator no cadastro trava a linha (regra 5); sem par, sem conversão', () => {
  const orders = PP_31681().map(order => (order.itemNumber === 6 ? { ...order, unit: 'gl' } : order));
  const result = confrontEntry([NFE_54351[0]], orders, [{ nfeIndex: 1, orderItem: '31681-6', origin: 'manual' }], 1);
  assert.deepEqual(kinds(result), [['unidade']]);
  assert.deepEqual(messages(result, 0), [
    'A unidade do pedido (gl) não tem fator no cadastro do insumo no Sienge: peça ao Suprimentos o cadastro da unidade de movimento.',
  ]);
  assert.equal(result.lines[0].conversion, null);
  const alone = confrontEntry([NFE_54351[0]], PP_31681(), [{ nfeIndex: 1, orderItem: null, origin: 'manual' }], 1);
  assert.equal(alone.lines[0].conversion, null);
});

test('buildInvoiceDeliveries: vai ao Sienge a quantidade na unidade do pedido (25 l, não 5 un)', () => {
  const items = NFE_54351.filter(item => item.index !== 3);
  const orders = PP_31681();
  const result = confrontEntry(items, orders, pairEntryItems(items, orders), 1);
  assert.equal(result.ok, true);
  assert.deepEqual(
    buildInvoiceDeliveries(result).deliveriesOrder.map(delivery => [delivery.itemNumber, delivery.deliveredQuantity]),
    [
      [6, 25],
      [7, 25],
      [8, 30],
      [5, 10],
      [1, 1],
      [4, 5],
    ],
  );
});

test('parseStockEntryRequest: unidade de movimento escolhida, com ou sem trocar o par', () => {
  const key = keyOf();
  const ok = parseStockEntryRequest({
    action: 'conferir',
    key,
    pairs: [
      { nfeIndex: 3, unit: ' pct ' },
      { nfeIndex: 2, orderItem: '31681-7', unit: 'un' },
      { nfeIndex: 1, orderItem: null },
    ],
  });
  assert.deepEqual(ok.pairs, [
    { nfeIndex: 3, unit: 'pct' },
    { nfeIndex: 2, orderItem: '31681-7', unit: 'un' },
    { nfeIndex: 1, orderItem: null },
  ]);
  for (const pairs of [
    [{ nfeIndex: 1 }],
    [{ nfeIndex: 1, unit: '' }],
    [{ nfeIndex: 1, unit: 'x'.repeat(21) }],
    [{ nfeIndex: 1, unit: 5 }],
    [{ nfeIndex: 1, orderItem: 'x', unit: 'un' }],
  ])
    assert.throws(() => parseStockEntryRequest({ action: 'conferir', key, pairs }), /Pares inválidos\./);
});

// ----- Insumo fora do estoque e exclusão do lançamento (11/12/2026) -----

test('itens da nota de compra: movimentou pelo flag "S" ou pelo número do movimento; sem insumo fica de fora', () => {
  // Amostras reais de 11/12/2026: a nota 35451 (detergente do Atmos, sem movimento) e a 35366 (arame entrou, aço não).
  const items = normalizeInvoiceStockItems({
    results: [
      { resourceId: 995, detailItemDescription: 'Detergente', flagStockMovement: 'N', stockMovementNumber: null },
      { resourceId: 176, detailItemDescription: 'Arame Recozido 18 BWG', flagStockMovement: 'S', stockMovementNumber: 92997 },
      { resourceId: 162, detailItemDescription: 'Aço CA-50 8,0 mm', flagStockMovement: 'N', stockMovementNumber: null },
      { resourceId: '7503', flagStockMovement: ' s ', stockMovementNumber: null },
      { resourceId: 64, flagStockMovement: null, stockMovementNumber: 93060 },
      { resourceId: null, flagStockMovement: 'S' },
      'lixo',
    ],
  });
  assert.deepEqual(items, [
    { resourceId: 995, moved: false },
    { resourceId: 176, moved: true },
    { resourceId: 162, moved: false },
    { resourceId: 7503, moved: true },
    { resourceId: 64, moved: true },
  ]);
  assert.deepEqual(normalizeInvoiceStockItems(null), []);
});

test('insumos fora do estoque: sem repetir, na ordem; o insumo em duas linhas com uma só movimentada conta como fora', () => {
  assert.deepEqual(
    unmovedResourcesOf([
      { resourceId: 995, moved: false },
      { resourceId: 176, moved: true },
      { resourceId: 162, moved: false },
      { resourceId: 162, moved: false },
      { resourceId: 176, moved: false },
    ]),
    [995, 162, 176],
  );
  assert.deepEqual(unmovedResourcesOf([{ resourceId: 1, moved: true }]), []);
  assert.deepEqual(unmovedResourcesOf([]), []);
});

test('insumos fora do estoque com a descrição do pedido; nulo ou vazio não lista nada', () => {
  const record = {
    stockUnmoved: [995, 7],
    lines: [
      { resourceId: 995, orderDescription: 'Detergente', description: 'DETERGENTE NEUTRO 5L' },
      { resourceId: 8, orderDescription: '', description: 'Outro' },
    ] as unknown as StockEntryRecord['lines'],
  };
  assert.deepEqual(unmovedLinesOf(record), [
    { resourceId: 995, description: 'Detergente' },
    { resourceId: 7, description: 'insumo 7' },
  ]);
  assert.deepEqual(unmovedLinesOf({ ...record, stockUnmoved: null }), []);
  assert.deepEqual(unmovedLinesOf({ ...record, stockUnmoved: [] }), []);
});

test('excluir: só a lançada ou a falha em que o Sienge criou a nota de compra', () => {
  assert.equal(canExcludeStockEntry({ status: 'launched', invoiceSequential: 35451 }), true);
  assert.equal(canExcludeStockEntry({ status: 'failed', invoiceSequential: 35452 }), true);
  assert.equal(canExcludeStockEntry({ status: 'failed', invoiceSequential: null }), false);
  assert.equal(canExcludeStockEntry({ status: 'launched', invoiceSequential: null }), false);
  for (const status of ['divergent', 'sending', 'refused', 'excluded'] as const)
    assert.equal(canExcludeStockEntry({ status, invoiceSequential: 35451 }), false, status);
});

test('excluir: a nota ainda está no Sienge só se o número interno trouxer a mesma nota do mesmo fornecedor', () => {
  const record = { nfeNumber: 71660, supplierId: 1361 };
  assert.equal(invoiceStillInSienge({ found: false }, record), false);
  assert.equal(invoiceStillInSienge({ found: true, number: '71660', supplierId: 1361 }, record), true);
  assert.equal(invoiceStillInSienge({ found: true, number: ' 71660 ', supplierId: null }, record), true);
  assert.equal(invoiceStillInSienge({ found: true, number: '71661', supplierId: 1361 }, record), false);
  assert.equal(invoiceStillInSienge({ found: true, number: '71660', supplierId: 99 }, record), false);
});

test('excluir: o pedido exige o id da entrada e o motivo de 5 a 500 caracteres, com espaços normalizados', () => {
  const base = { action: 'excluir', key: '', entryId: '5f625a8f-4dd9-4cd5-9f4e-d7dadf5e49d4' };
  assert.deepEqual(parseStockEntryRequest({ ...base, reason: '  Nota   lançada em duplicidade ' }), {
    action: 'excluir',
    key: '',
    entryId: base.entryId,
    reason: 'Nota lançada em duplicidade',
  });
  assert.throws(() => parseStockEntryRequest({ ...base }), /motivo da exclusão/);
  assert.throws(() => parseStockEntryRequest({ ...base, reason: ' erro ' }), /pelo menos 5/);
  assert.throws(() => parseStockEntryRequest({ ...base, reason: 'x'.repeat(501) }), /500 caracteres/);
  assert.throws(() => parseStockEntryRequest({ action: 'excluir', key: '', reason: 'motivo bom' }), /Identificador/);
  // As outras ações ignoram o motivo.
  assert.equal(parseStockEntryRequest({ action: 'conferir', key: 'x', reason: 'qualquer' }).reason, undefined);
});

test('resumo: excluída não conta como lançada nem soma valor; lançada com insumo fora do estoque conta em "unstocked"', () => {
  const summary = summarizeStockEntries([
    entry({ nfeKey: 'X1', status: 'launched', total: 124.2, stockUnmoved: [995] }),
    entry({ nfeKey: 'X2', status: 'launched', total: 100, stockUnmoved: [] }),
    entry({ nfeKey: 'X3', status: 'launched', total: 50, stockUnmoved: null }),
    entry({ nfeKey: 'X4', status: 'excluded', total: 300, stockUnmoved: [7], excludedAt: '2026-12-11T17:00:00.000Z' }),
  ]);
  assert.equal(summary.launched, 3);
  assert.equal(summary.launchedValue, 274.2);
  assert.equal(summary.excluded, 1);
  assert.equal(summary.unstocked, 1);
});
