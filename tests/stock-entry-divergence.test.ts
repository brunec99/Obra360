import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  STOCK_ENTRY_NOTICE_PERMISSION,
  confrontEntry,
  entryLinesOf,
  nfeKeyDigit,
  normalizeDeliverySchedules,
  normalizeNfeItems,
  normalizePurchaseOrderItems,
  normalizeUnitsOfMovement,
  pairEntryItems,
  withSchedules,
  withUnits,
  type StockEntryLine,
  type StockEntryRecord,
} from '../src/domain/stock-entry';
import {
  STOCK_ENTRY_DIVERGENCE_BUDGET,
  STOCK_ENTRY_DIVERGENCE_KIND,
  STOCK_ENTRY_NOTHING_LAUNCHED,
  fitsStockEntryDivergenceLimits,
  notifyStockEntryDivergence,
  stockEntriesLink,
  stockEntryDivergenceEmail,
  stockEntryDivergenceKey,
  type StockEntryDivergenceInput,
} from '../src/infrastructure/email/stock-entry-divergence';
import { outboundEmailProblem } from '../src/infrastructure/email/outbound-email';

/** E-mail "Avisar o Suprimentos" da entrada de nota do Estoque (aba 3.5, regra 9 do modelo de 07/12/2026): a nota
 * bipada não bate com o pedido, nada vai ao Sienge, e o Suprimentos e o engenheiro da obra recebem um e-mail por
 * pessoa com as linhas com erro. As linhas do registro saem do domínio de verdade (pareamento e confronto), com os
 * itens do PP 31474 da Mozine (cadastro de unidades do Sienge não lido). Desde 09/12/2026 (unidade de movimento), a
 * linha convertida diz a conta na unidade do pedido: o caso do PP 31681 do Blentt, com o cadastro lido. */

/** O `Intl` em pt-BR separa "R$" do valor com espaço não separável; nos testes, espaço comum. */
const plain = (text: string) => text.replace(/ /g, ' ');

/** Chave de 44 dígitos: cUF 41, 12/2026, CNPJ da STROBELETRO, modelo 55, série 1, nº 234089, emissão normal. */
const FIRST_43 = '4126120282115000019155001000234089112345678';
const KEY = `${FIRST_43}${nfeKeyDigit(FIRST_43)}`;

const ORDER_ITEMS = normalizePurchaseOrderItems(31474, {
  results: [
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
    },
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
    },
  ],
}).map(item =>
  withSchedules(
    item,
    normalizeDeliverySchedules([
      { deliveryScheduleNumber: 1, sheduledDate: '2026-12-01', sheduledQuantity: item.quantity, deliveredQuantity: 0 },
    ]),
  ),
);

const NFE_ITEMS = normalizeNfeItems({
  results: [
    {
      codigoProdutoOuServico: 'TC66',
      descricaoProdutoOuServico: 'TUBO COBRE 66MM 2.1/2"',
      unidadeComercial: 'M',
      quantidadeComercial: 20,
      valorUnitarioComercializacao: 300.77,
      valorTotalBrutoProdutosOuServicos: 6015.4,
      numeroPedido: 'PP 31474',
      numeroItemPedido: '1',
    },
    {
      codigoProdutoOuServico: 'TFF4060',
      descricaoProdutoOuServico: 'TAMPA F.F. 40X60 <ARO> & "SANEPAR"',
      unidadeComercial: 'CX',
      quantidadeComercial: 1,
      valorUnitarioComercializacao: 720,
      valorTotalBrutoProdutosOuServicos: 720,
    },
    {
      codigoProdutoOuServico: 'LV66',
      descricaoProdutoOuServico: 'LUVA COBRE 66MM',
      unidadeComercial: 'UN',
      quantidadeComercial: 4,
      valorUnitarioComercializacao: 25.5,
      valorTotalBrutoProdutosOuServicos: 102,
    },
  ],
});

const CONFRONT = confrontEntry(NFE_ITEMS, ORDER_ITEMS, pairEntryItems(NFE_ITEMS, ORDER_ITEMS, [{ nfeIndex: 2, orderItem: '31474-2' }]), 1);

const record = (over: Partial<StockEntryRecord> = {}): StockEntryRecord => ({
  id: 'entrada-0001',
  workId: 'w-mozine',
  account: 'atr',
  costCenterId: 34,
  companyId: 1,
  nfeKey: KEY,
  nfeNumber: 234089,
  nfeSeries: 1,
  issueDate: '2026-12-04',
  supplierId: 5521,
  supplierCnpj: '02821150000191',
  supplierName: 'STROBELETRO',
  purchaseOrderIds: [31474],
  total: 6837.4,
  status: 'divergent',
  lines: entryLinesOf(CONFRONT),
  failing: CONFRONT.failing,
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
  // 14:32 em Brasília.
  createdAt: '2026-12-07T17:32:00.000Z',
  updatedAt: '2026-12-07T17:32:00.000Z',
  ...over,
});

const input = (over: Partial<StockEntryDivergenceInput> = {}): StockEntryDivergenceInput => ({
  record: record(),
  workName: 'Mozine',
  origin: 'https://obra360.example/',
  recipients: ['Amanda Reis', 'Caio Lima'],
  firstName: 'Amanda',
  ...over,
});

test('o registro de teste sai do domínio: a 1ª linha bate, a 2ª tem unidade diferente sem o cadastro lido e a 3ª ficou sem par', () => {
  assert.equal(CONFRONT.ok, false);
  assert.equal(CONFRONT.failing, 2);
  assert.deepEqual(
    CONFRONT.lines.map(line => [line.pair.origin, line.issues.map(issue => issue.kind)]),
    [
      ['nota', []],
      ['manual', ['unidade']],
      [null, ['sem-par']],
    ],
  );
});

test('assunto: número da nota, fornecedor, pedido e obra', () => {
  const email = stockEntryDivergenceEmail(input());
  assert.ok(email);
  assert.equal(email.subject, 'Nota 234089 de STROBELETRO não bate com o pedido 31474 (Mozine)');
  assert.equal(fitsStockEntryDivergenceLimits(email), true);
  assert.ok(email.html.startsWith('<!doctype html'));
  // Dois pedidos, nenhum pedido, sem obra.
  assert.equal(
    stockEntryDivergenceEmail(input({ record: record({ purchaseOrderIds: [31474, 31475] }) }))?.subject,
    'Nota 234089 de STROBELETRO não bate com os pedidos 31474 e 31475 (Mozine)',
  );
  assert.equal(
    stockEntryDivergenceEmail(input({ record: record({ purchaseOrderIds: [] }), workName: '' }))?.subject,
    'Nota 234089 de STROBELETRO sem pedido de compra ligado',
  );
  // Fornecedor sem nome: o CNPJ formatado.
  assert.equal(
    stockEntryDivergenceEmail(input({ record: record({ supplierName: '' }) }))?.subject,
    'Nota 234089 de CNPJ 02.821.150/0001-91 não bate com o pedido 31474 (Mozine)',
  );
  // Quebra de linha no nome nunca chega ao assunto.
  const odd = stockEntryDivergenceEmail(input({ workName: 'Mozine\r\nBcc: alguem', record: record({ supplierName: 'X'.repeat(300) }) }));
  assert.ok(odd && !/[\r\n]/.test(odd.subject) && odd.subject.length <= 200);
});

test('corpo: obra, fornecedor com CNPJ, nota, emissão, chave, pedido, quem bipou e quando, no texto e no HTML', () => {
  const email = stockEntryDivergenceEmail(input());
  assert.ok(email);
  const text = plain(email.text);
  for (const expected of [
    'Olá, Amanda.',
    'Silvio Tito bipou a nota abaixo na entrada de nota do Estoque e tocou em "Avisar o Suprimentos": 2 linhas de 3 não batem com o pedido de compra.',
    'Obra: Mozine',
    'Fornecedor: STROBELETRO · CNPJ 02.821.150/0001-91',
    'Nota: nº 234089, série 1',
    'Emissão: 04/12/2026',
    `Chave: ${KEY}`,
    'Pedido: 31474',
    'Bipada por: Silvio Tito em 07/12/2026 às 14:32',
  ])
    assert.ok(text.includes(expected), `faltou no texto: ${expected}`);
  const html = plain(email.html);
  for (const expected of [
    'STROBELETRO · CNPJ 02.821.150/0001-91',
    'nº 234089, série 1',
    '04/12/2026',
    KEY,
    'Silvio Tito em 07/12/2026 às 14:32',
  ])
    assert.ok(html.includes(expected), `faltou no HTML: ${expected}`);
  // Dois pedidos: o rótulo vai para o plural.
  const two = stockEntryDivergenceEmail(input({ record: record({ purchaseOrderIds: [31474, 31475] }) }));
  assert.ok(two?.text.includes('Pedidos: 31474 e 31475'));
});

test('corpo: cada linha com erro traz a nota, o item do pedido e as frases do confronto; as que bateram vêm resumidas', () => {
  const email = stockEntryDivergenceEmail(input());
  assert.ok(email);
  const text = plain(email.text);
  // Linha 2: unidade diferente sem o cadastro de unidades lido, par escolhido na tela.
  const unitIssue =
    'Unidade diferente: nota em CX, pedido em un, e o cadastro de unidades do insumo não pôde ser lido do Sienge. Confira de novo; se continuar, avise o Suprimentos.';
  assert.ok(text.includes('- Item 2 da nota: TAMPA F.F. 40X60 <ARO> & "SANEPAR"'));
  assert.ok(text.includes('  Nota: 1 CX · R$ 720,00 cada · total R$ 720,00'));
  assert.ok(
    text.includes(
      '  Pedido 31474, item 2: Tampa de Ferro Fundido 40x60cm com Aro Padrão Sanepar · un · R$ 689,21 cada · pendente 1 un · par escolhido na tela',
    ),
  );
  assert.ok(text.includes(`  ! ${unitIssue}`));
  // Sem conversão (a linha travou na unidade), nenhuma linha "Na unidade do pedido".
  assert.ok(!text.includes('Na unidade do pedido'));
  // Linha 3: sem par.
  assert.ok(text.includes('- Item 3 da nota: LUVA COBRE 66MM'));
  assert.ok(text.includes('  Sem item do pedido ligado a esta linha.'));
  assert.ok(text.includes('  ! Item da nota sem par no pedido. Escolha o item do pedido ou avise o Suprimentos.'));
  // A linha que bateu: só a referência.
  assert.ok(text.includes('BATERAM COM O PEDIDO: 1 LINHA'));
  assert.ok(text.includes('- Item 1: TUBO COBRE 66MM 2.1/2" → pedido 31474, item 1'));
  assert.ok(!text.includes('- Item 1 da nota'));
  // Os erros também estão no HTML.
  assert.ok(
    email.html.includes('Unidade diferente: nota em CX, pedido em un, e o cadastro de unidades do insumo não pôde ser lido do Sienge.'),
  );
  assert.ok(email.html.includes('Item da nota sem par no pedido.'));
});

test('corpo: totais, a frase de nada lançado, o link da visão Entradas e para quem foi', () => {
  const email = stockEntryDivergenceEmail(input());
  assert.ok(email);
  const text = plain(email.text);
  assert.ok(text.includes('Itens da nota: R$ 6.837,40'));
  // Linhas com par: 6.015,40 + 720,00 na nota contra 6.015,40 + 689,21 pelo pedido.
  assert.ok(text.includes('Pelo preço do pedido (sem 1 linha sem par): R$ 6.704,61'));
  assert.ok(text.includes('Diferença nas linhas com par: R$ 30,79 a mais na nota'));
  assert.ok(text.includes(STOCK_ENTRY_NOTHING_LAUNCHED));
  assert.equal(
    STOCK_ENTRY_NOTHING_LAUNCHED,
    'Nada foi lançado no Sienge. A nota só entra no estoque depois que o pedido ou a nota for corrigido e o almoxarife bipar de novo.',
  );
  assert.ok(email.html.includes(STOCK_ENTRY_NOTHING_LAUNCHED));
  const link = 'https://obra360.example/obras/w-mozine/estoque?ver=entradas';
  assert.equal(stockEntriesLink('https://obra360.example/', 'w-mozine'), link);
  assert.ok(text.includes(`Abrir as entradas do Estoque: ${link}`));
  assert.ok(email.html.includes(`href="${link}"`));
  assert.ok(text.includes('Enviado para: Amanda Reis e Caio Lima.'));
  assert.ok(email.html.includes('Enviado para: Amanda Reis e Caio Lima.'));
  // Origem que não é http(s) não vira link.
  const noLink = stockEntryDivergenceEmail(input({ origin: 'javascript:alert(1)' }));
  assert.ok(noLink && !noLink.html.includes('href=') && !noLink.text.includes('Abrir as entradas'));
  // Sem nenhuma linha com par, só o total da nota.
  const unpaired: StockEntryLine[] = record().lines.map(line => ({
    ...line,
    purchaseOrderId: null,
    itemNumber: null,
    orderNetPrice: null,
    issues: line.issues.length ? line.issues : [{ kind: 'sem-par', message: 'Sem par.' }],
  }));
  const onlyNote = stockEntryDivergenceEmail(input({ record: record({ lines: unpaired }) }));
  assert.ok(onlyNote && !onlyNote.text.includes('Pelo preço do pedido') && plain(onlyNote.text).includes('Itens da nota: R$ 6.837,40'));
});

/** NF-e da Forttel no Blentt (PP 31681), com o cadastro de unidades de movimento lido do Sienge: o desinfetante veio
 * em UN (galão de 5 l) e o pedido está em litros; o papel higiênico rolão veio em pacotes de 8 e o pedido está em
 * rolos. */
const BLENTT_ORDER = withUnits(
  normalizePurchaseOrderItems(31681, {
    results: [
      {
        itemNumber: 6,
        resourceId: 994,
        resourceCode: '04.01.020',
        resourceDescription: 'Desinfetante',
        unitOfMeasure: 'l',
        quantity: 25,
        unitPrice: 1.822,
        netPrice: 1.822,
        freightUnitPrice: 0,
      },
      {
        itemNumber: 8,
        resourceId: 1020,
        resourceCode: '04.01.031',
        resourceDescription: 'Papel Higiênico Rolão 300m',
        unitOfMeasure: 'rol',
        quantity: 30,
        unitPrice: 6.85,
        netPrice: 6.85,
        freightUnitPrice: 0,
      },
    ],
  }).map(item =>
    withSchedules(
      item,
      normalizeDeliverySchedules([
        { deliveryScheduleNumber: 1, sheduledDate: '2026-12-01', sheduledQuantity: item.quantity, deliveredQuantity: 0 },
      ]),
    ),
  ),
  normalizeUnitsOfMovement({
    results: [
      { resourceId: 994, unitOfMeasureSymbol: 'l', unitOfMeasureDescription: 'Litro', conversionFactor: 1, isDefault: true },
      { resourceId: 994, unitOfMeasureSymbol: 'un', unitOfMeasureDescription: 'Unidade', conversionFactor: 5, isDefault: false },
      { resourceId: 994, unitOfMeasureSymbol: 'lt', unitOfMeasureDescription: 'Lata', conversionFactor: 5, isDefault: false },
      { resourceId: 1020, unitOfMeasureSymbol: 'rol', unitOfMeasureDescription: 'Rolo', conversionFactor: 1, isDefault: true },
      { resourceId: 1020, unitOfMeasureSymbol: 'pct', unitOfMeasureDescription: 'Pacote', conversionFactor: 8, isDefault: false },
    ],
  }),
);
const BLENTT_NFE = normalizeNfeItems({
  results: [
    {
      codigoProdutoOuServico: 'DS05',
      descricaoProdutoOuServico: 'DESINFETANTE 05L LAVANDA - QUIMICPAR',
      unidadeComercial: 'UN',
      quantidadeComercial: 5,
      valorUnitarioComercializacao: 9.11,
      valorTotalBrutoProdutosOuServicos: 45.55,
    },
    {
      codigoProdutoOuServico: 'PH300',
      descricaoProdutoOuServico: 'PAPEL HIG. ROLAO 300M FD C/8',
      unidadeComercial: 'PCT',
      quantidadeComercial: 4,
      valorUnitarioComercializacao: 51.36,
      valorTotalBrutoProdutosOuServicos: 205.44,
    },
  ],
});
const BLENTT_CONFRONT = confrontEntry(BLENTT_NFE, BLENTT_ORDER, pairEntryItems(BLENTT_NFE, BLENTT_ORDER), 1);
const blentt = () =>
  record({
    workId: 'w-blentt',
    nfeNumber: 54351,
    supplierName: 'FORTTEL',
    purchaseOrderIds: [31681],
    total: 250.99,
    lines: entryLinesOf(BLENTT_CONFRONT),
    failing: BLENTT_CONFRONT.failing,
  });

test('unidade de movimento: a linha convertida diz a conta na unidade do pedido, e o total do pedido usa a quantidade convertida', () => {
  // O domínio: o desinfetante liga pelo preço e bate (5 un = 25 l); o papel liga pela descrição e não bate (4 pct = 32 rol).
  assert.deepEqual(
    BLENTT_CONFRONT.lines.map(line => [line.pair.origin, line.conversion?.unit, line.conversion?.quantity, line.issues.map(i => i.kind)]),
    [
      ['preco', 'un', 25, []],
      ['descricao', 'pct', 32, ['quantidade', 'unitario', 'total']],
    ],
  );
  const email = stockEntryDivergenceEmail(input({ record: blentt(), workName: 'Blentt' }));
  assert.ok(email);
  assert.equal(fitsStockEntryDivergenceLimits(email), true);
  const text = plain(email.text);
  // A linha com erro: a nota como veio, o pedido, a conversão e as frases do confronto já na unidade do pedido.
  assert.ok(text.includes('- Item 2 da nota: PAPEL HIG. ROLAO 300M FD C/8'));
  assert.ok(text.includes('  Nota: 4 PCT · R$ 51,36 cada · total R$ 205,44'));
  assert.ok(text.includes('  Pedido 31681, item 8: Papel Higiênico Rolão 300m · rol · R$ 6,85 cada · pendente 30 rol'));
  assert.ok(text.includes('  Na unidade do pedido: 4 pct = 32 rol'));
  assert.ok(text.includes('  ! Quantidade maior que a pendente no pedido: nota 4 pct = 32 rol, pendente 30 rol (2 rol a mais).'));
  assert.ok(text.includes('  ! Custo unitário diferente (por rol): nota R$ 6,42, pedido R$ 6,85 (R$ 0,43 a menos).'));
  // A linha que bateu leva a conversão no resumo.
  assert.ok(text.includes('- Item 1: DESINFETANTE 05L LAVANDA - QUIMICPAR → pedido 31681, item 6 (5 un = 25 l)'));
  // Totais na unidade do pedido: 25 l × R$ 1,822 + 32 rol × R$ 6,85 (e não 5 × R$ 1,822 + 4 × R$ 6,85).
  assert.ok(text.includes('Itens da nota: R$ 250,99'));
  assert.ok(text.includes('Pelo preço do pedido: R$ 264,75'));
  assert.ok(text.includes('Diferença nas linhas com par: R$ 13,76 a menos na nota'));
  // No HTML também.
  const html = plain(email.html);
  assert.ok(html.includes('Na unidade do pedido: 4 pct = 32 rol'));
  assert.ok(html.includes('pedido 31681, item 6 (5 un = 25 l)'));
  // Entrada gravada antes de 09/12 (sem os campos da conversão): nenhuma linha "Na unidade do pedido".
  const old = record({
    lines: blentt().lines.map(line => {
      const saved: StockEntryLine = { ...line };
      delete saved.movementUnit;
      delete saved.factor;
      delete saved.orderQuantity;
      delete saved.unitOrigin;
      return saved;
    }),
  });
  const before = stockEntryDivergenceEmail(input({ record: old }));
  assert.ok(before && !before.text.includes('Na unidade do pedido') && !before.text.includes(' = 25 l'));
  assert.ok(plain(before.text).includes('Pelo preço do pedido: R$ 36,51'));
});

test('HTML escapa o que vem da nota e do Sienge; o texto fica como veio', () => {
  const hostile = record({
    supplierName: '<script>alert("x")</script> & Cia',
    lines: record().lines.map(line =>
      line.index === 3 ? { ...line, issues: [{ kind: 'sem-par', message: 'Erro <img src=x onerror=alert(1)>' }] } : line,
    ),
  });
  const email = stockEntryDivergenceEmail(input({ record: hostile, workName: 'Obra <b>"A"</b>' }));
  assert.ok(email);
  assert.ok(!email.html.includes('<script>'));
  assert.ok(!email.html.includes('<img src=x'));
  assert.ok(!email.html.includes('<ARO>'));
  assert.ok(!email.html.includes('<b>"A"</b>'));
  assert.ok(email.html.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; Cia'));
  assert.ok(email.html.includes('TAMPA F.F. 40X60 &lt;ARO&gt; &amp; &quot;SANEPAR&quot;'));
  assert.ok(email.html.includes('Erro &lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(email.text.includes('<script>alert("x")</script> & Cia'));
});

test('sem linha com erro não há e-mail', () => {
  const clean = record({ lines: record().lines.filter(line => !line.issues.length), failing: 0 });
  assert.equal(stockEntryDivergenceEmail(input({ record: clean })), null);
});

test('nota enorme: resume para caber na fila e diz o que saiu', () => {
  const base = record().lines[1];
  const lines: StockEntryLine[] = Array.from({ length: 400 }, (_, at) => ({
    ...base,
    index: at + 1,
    description: `ITEM ${at + 1} ${'DESCRIÇÃO LONGA DO PRODUTO '.repeat(10)}`,
    orderDescription: 'Insumo do pedido com detalhe e marca '.repeat(8),
    issues: [
      { kind: 'quantidade', message: `Quantidade maior que a pendente no pedido: ${'x'.repeat(200)}` },
      { kind: 'unitario', message: `Custo unitário diferente: ${'y'.repeat(200)}` },
    ],
  }));
  const matched: StockEntryLine[] = Array.from({ length: 50 }, (_, at) => ({ ...record().lines[0], index: 401 + at, issues: [] }));
  const email = stockEntryDivergenceEmail(input({ record: record({ lines: [...lines, ...matched] }) }));
  assert.ok(email);
  assert.equal(fitsStockEntryDivergenceLimits(email), true);
  assert.ok(new TextEncoder().encode(JSON.stringify({ html: email.html, text: email.text })).length <= STOCK_ENTRY_DIVERGENCE_BUDGET);
  // O que cabe no teto cabe nas checagens da fila (`outbound_emails`).
  assert.equal(
    outboundEmailProblem({
      kind: STOCK_ENTRY_DIVERGENCE_KIND,
      toUserId: 'u-1',
      idempotencyKey: stockEntryDivergenceKey('entrada-0001', 'u-1'),
      ...email,
    }),
    null,
  );
  assert.ok(email.text.includes('Resumido para caber no e-mail:'));
  assert.ok(email.text.includes('A visão Entradas do Estoque tem tudo.'));
  assert.ok(email.text.includes('NÃO BATE COM O PEDIDO: 400 LINHAS COM ERRO'));
  // A frase da regra 9 e o link sobrevivem ao corte.
  assert.ok(email.text.includes(STOCK_ENTRY_NOTHING_LAUNCHED));
  assert.ok(email.text.includes('?ver=entradas'));
  // Poucas linhas que bateram: listadas até 30, o resto contado.
  const few = stockEntryDivergenceEmail(input({ record: record({ lines: [record().lines[1], ...matched] }) }));
  assert.ok(few?.text.includes('BATERAM COM O PEDIDO: 50 LINHAS'));
  assert.ok(few?.text.includes('E mais 20 linhas.'));
});

test('chave de idempotência e tipo da fila', () => {
  assert.equal(STOCK_ENTRY_DIVERGENCE_KIND, 'obra360.estoque_divergencia');
  assert.equal(stockEntryDivergenceKey('entrada-0001', 'u-1'), 'obra360.estoque_divergencia:entrada-0001:u-1');
  // Tipo próprio na fila do Obra 360 (`outbound_emails`, 11/12/2026), no padrão `obra360.<nome>` da tabela.
  assert.match(STOCK_ENTRY_DIVERGENCE_KIND, /^obra360\.[a-z0-9_]+$/);
});

// ─── Fila (banco falso) ─────────────────────────────────────────────────────────────────────────────

/** Uma linha gravada em `outbound_emails` pelo `enqueueOutboundEmail`, com as opções do upsert. */
interface Upsert {
  row: Record<string, unknown>;
  options: unknown;
}
interface FakeOptions {
  profiles?: { id: string; name: string | null }[];
  profilesError?: { code: string };
  emails?: Record<string, string>;
  /** Recusa da gravação na fila (a mensagem pode citar o endereço; só o código pode ir a log). */
  queueError?: { code: string; message: string };
  explode?: boolean;
}
function fakeClient(options: FakeOptions) {
  const calls = {
    from: [] as string[],
    contains: [] as [string, unknown][],
    upserts: [] as Upsert[],
    schema: [] as string[],
  };
  const query = {
    select: () => query,
    contains: (column: string, value: unknown) => {
      calls.contains.push([column, value]);
      return query;
    },
    then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve({ data: options.profiles ?? [], error: options.profilesError ?? null }).then(resolve, reject),
  };
  const queue = {
    upsert: (row: Record<string, unknown>, upsertOptions: unknown) => {
      calls.upserts.push({ row, options: upsertOptions });
      return {
        select: async () =>
          options.queueError ? { data: null, error: options.queueError } : { data: [{ id: `e-${calls.upserts.length}` }], error: null },
      };
    },
  };
  const client = {
    from: (table: string) => {
      if (options.explode) throw new Error('banco fora do ar');
      calls.from.push(table);
      return table === 'outbound_emails' ? queue : query;
    },
    auth: {
      admin: {
        getUserById: async (id: string) => {
          const email = options.emails?.[id];
          return email
            ? { data: { user: { id, email } }, error: null }
            : { data: { user: null }, error: { code: 'user_not_found', message: `sem ${id}` } };
        },
      },
    },
    // A fila do Takt Hub não é mais usada (11/12/2026): qualquer `schema(...)` fica registrado e o teste confere.
    schema: (name: string) => {
      calls.schema.push(name);
      return { rpc: async () => ({ data: null, error: null }) };
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}
const notifyInput = (over: Partial<StockEntryRecord> = {}) => ({
  record: record(over),
  workName: 'Mozine',
  origin: 'https://obra360.example',
  route: 'POST /api/estoque/entrada',
});

test('fila: um e-mail por pessoa com a permissão e a obra, na fila do Obra 360, com o tipo e a chave da tentativa', async t => {
  const errors = t.mock.method(console, 'error', () => {});
  const { client, calls } = fakeClient({
    profiles: [
      { id: 'u-caio', name: 'Caio Lima' },
      { id: 'u-amanda', name: 'Amanda Reis' },
    ],
    emails: { 'u-caio': 'caio@example.com', 'u-amanda': 'Amanda@Example.com ' },
  });
  const result = await notifyStockEntryDivergence(notifyInput(), { client });
  assert.deepEqual(result, { notified: 2, recipients: 2 });
  assert.deepEqual(calls.from, ['profiles', 'outbound_emails', 'outbound_emails']);
  assert.deepEqual(calls.contains, [
    ['module_access', [STOCK_ENTRY_NOTICE_PERMISSION]],
    ['work_ids', ['w-mozine']],
  ]);
  assert.deepEqual(calls.schema, [], 'não passa mais pela fila do Takt Hub');
  const byUser = new Map(calls.upserts.map(call => [call.row.to_user_id, call]));
  const amanda = byUser.get('u-amanda');
  assert.ok(amanda);
  assert.deepEqual(amanda.options, { onConflict: 'idempotency_key', ignoreDuplicates: true });
  assert.equal(amanda.row.kind, 'obra360.estoque_divergencia');
  // O endereço vem do Supabase Auth, em minúsculas e sem espaço.
  assert.equal(amanda.row.to_email, 'amanda@example.com');
  assert.equal(amanda.row.idempotency_key, 'obra360.estoque_divergencia:entrada-0001:u-amanda');
  assert.equal(amanda.row.subject, 'Nota 234089 de STROBELETRO não bate com o pedido 31474 (Mozine)');
  const html = String(amanda.row.html);
  const text = String(amanda.row.text_body);
  assert.ok(html.startsWith('<!doctype html'));
  // Cada cópia com o primeiro nome de quem recebe e a lista de todos, em ordem de nome.
  assert.ok(text.startsWith('Olá, Amanda.'));
  assert.ok(text.includes('Enviado para: Amanda Reis e Caio Lima.'));
  assert.ok(String(byUser.get('u-caio')?.row.text_body).startsWith('Olá, Caio.'));
  assert.equal(errors.mock.callCount(), 0);
});

test('fila: ninguém com a permissão devolve zero sem erro e sem enfileirar', async t => {
  const errors = t.mock.method(console, 'error', () => {});
  const { client, calls } = fakeClient({ profiles: [] });
  assert.deepEqual(await notifyStockEntryDivergence(notifyInput(), { client }), { notified: 0, recipients: 0 });
  assert.equal(calls.upserts.length, 0);
  assert.equal(errors.mock.callCount(), 0);
});

test('fila: quem não tem e-mail no Auth fica de fora, e o log não leva endereço nem texto da nota', async t => {
  const logged: string[] = [];
  t.mock.method(console, 'error', (...args: unknown[]) => logged.push(args.map(String).join(' ')));
  const { client, calls } = fakeClient({
    profiles: [
      { id: 'u-amanda', name: 'Amanda Reis' },
      { id: 'u-sem', name: null },
    ],
    emails: { 'u-amanda': 'amanda@example.com' },
  });
  assert.deepEqual(await notifyStockEntryDivergence(notifyInput(), { client }), { notified: 1, recipients: 2 });
  assert.equal(calls.upserts.length, 1);
  assert.equal(logged.length, 1);
  const line = JSON.parse(logged[0]) as Record<string, unknown>;
  assert.equal(line.entryId, 'entrada-0001');
  assert.equal(line.toUserId, 'u-sem');
  for (const secret of ['amanda@example.com', 'STROBELETRO', 'TAMPA', KEY, 'sem u-sem'])
    assert.ok(!logged[0].includes(secret), `vazou no log: ${secret}`);
});

test('fila: recusa da gravação na fila conta como não enviado e vai a log só com o código', async t => {
  const logged: string[] = [];
  t.mock.method(console, 'error', (...args: unknown[]) => logged.push(args.map(String).join(' ')));
  const { client } = fakeClient({
    profiles: [{ id: 'u-amanda', name: 'Amanda Reis' }],
    emails: { 'u-amanda': 'amanda@example.com' },
    queueError: { code: '23514', message: 'destinatário amanda@example.com recusado' },
  });
  assert.deepEqual(await notifyStockEntryDivergence(notifyInput(), { client }), { notified: 0, recipients: 1 });
  assert.equal(logged.length, 1);
  assert.ok(logged[0].includes('23514'));
  assert.ok(!logged[0].includes('amanda@example.com'));
});

test('fila: nunca lança, nem com o banco fora do ar ou a leitura dos perfis recusada', async t => {
  const logged: string[] = [];
  t.mock.method(console, 'error', (...args: unknown[]) => logged.push(args.map(String).join(' ')));
  assert.deepEqual(await notifyStockEntryDivergence(notifyInput(), { client: fakeClient({ explode: true }).client }), {
    notified: 0,
    recipients: 0,
  });
  assert.deepEqual(await notifyStockEntryDivergence(notifyInput(), { client: fakeClient({ profilesError: { code: '42501' } }).client }), {
    notified: 0,
    recipients: 0,
  });
  assert.equal(logged.length, 2);
  assert.ok(logged[1].includes('42501'));
});

test('fila: registro sem linha com erro não lê o banco', async () => {
  const { client, calls } = fakeClient({ profiles: [{ id: 'u-amanda', name: 'Amanda Reis' }], emails: { 'u-amanda': 'a@example.com' } });
  const clean = { lines: record().lines.filter(line => !line.issues.length), failing: 0 };
  assert.deepEqual(await notifyStockEntryDivergence(notifyInput(clean), { client }), { notified: 0, recipients: 0 });
  assert.equal(calls.from.length, 0);
});
