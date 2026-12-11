import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STOCK_ENTRY_UNAVAILABLE_TEXT,
  STOCK_TOOL_SPEC,
  stockModuleReport,
  stockReport,
  type StockEntriesState,
  type StockReportData,
} from '../src/application/use-cases/agent-module-reports';
import { summarizeStockEntries, type StockEntryLine, type StockEntryRecord } from '../src/domain/stock-entry';
import { stockEntryWindow } from '../src/domain/stock-entry-report';

/** Entradas de nota na Claudia (`consultar_estoque`, 07/12/2026): a linha do resumo dos últimos 90 dias (as contas de
 * `summarizeStockEntries`), o foco `notas` com cada entrada, as entradas também sem a leitura do Sienge, a
 * indisponibilidade sem a migração 0069 e o que pede atenção em "todas" as obras. */

const TODAY = '2026-12-07';

const line = (over: Partial<StockEntryLine> = {}): StockEntryLine => ({
  index: 1,
  description: 'TUBO COBRE 66MM 2.1/2"',
  unit: 'M',
  quantity: 20,
  unitNet: 300.77,
  totalNet: 6015.4,
  purchaseOrderId: 31474,
  itemNumber: 1,
  resourceId: 9800,
  orderDescription: 'Tubo de Cobre 66mm 2.1/2"',
  orderUnit: 'm',
  orderNetPrice: 300.77,
  open: 20,
  pairOrigin: 'nota',
  issues: [],
  ...over,
});

let sequence = 0;
const entry = (over: Partial<StockEntryRecord>): StockEntryRecord => {
  sequence += 1;
  return {
    id: `e${sequence}`,
    workId: 'w1',
    account: 'atr',
    costCenterId: 34,
    companyId: 1,
    nfeKey: `K${sequence}`,
    nfeNumber: 1000 + sequence,
    nfeSeries: 1,
    issueDate: null,
    supplierId: 77,
    supplierCnpj: '02821150000191',
    supplierName: 'Strobeletro',
    purchaseOrderIds: [31474],
    total: 100,
    status: 'launched',
    lines: [line()],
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
    createdBy: 'u1',
    createdByName: 'Silvio Tito',
    createdAt: '2026-12-01T12:00:00.000Z',
    updatedAt: '2026-12-01T12:00:00.000Z',
    ...over,
  };
};

/** As entradas do exemplo do modelo (tela E), mais uma divergente lançada depois e uma fora da janela. */
function records(): StockEntryRecord[] {
  return [
    entry({
      nfeNumber: 234089,
      issueDate: '2026-11-25',
      total: 6704.61,
      lines: [line(), line({ index: 2, description: 'TAMPA FERRO FUNDIDO 40X60', itemNumber: 2 })],
      invoiceSequential: 35341,
      createdAt: '2026-12-07T17:32:00.000Z',
    }),
    entry({
      nfeNumber: 20905,
      supplierName: 'Tigre',
      purchaseOrderIds: [31475],
      total: 3118.4,
      status: 'failed',
      invoiceSequential: 35300,
      siengeStatus: 422,
      error: 'O Sienge criou a nota de compra 35300 e recusou os itens: o pedido não tem saldo para faturar.',
      createdAt: '2026-12-07T13:05:00.000Z',
    }),
    entry({
      nfeKey: 'K-CERAMICA',
      nfeNumber: 77120,
      supplierName: 'Cerâmica Exemplo',
      purchaseOrderIds: [31390],
      total: 9840,
      status: 'divergent',
      failing: 1,
      lines: [
        line({
          purchaseOrderId: 31390,
          issues: [{ kind: 'unitario', message: 'Custo unitário diferente: nota R$ 312,50, pedido R$ 300,77 (R$ 11,73 a mais).' }],
        }),
      ],
      notifiedAt: '2026-12-06T19:50:00.000Z',
      createdAt: '2026-12-06T19:48:00.000Z',
    }),
    entry({
      nfeNumber: 110639,
      supplierName: 'Hidrovar',
      purchaseOrderIds: [31473],
      issueDate: '2026-12-01',
      total: 1264.9,
      invoiceSequential: 35302,
      createdAt: '2026-12-05T12:12:00.000Z',
    }),
    // A mesma nota (K-555): divergiu em 01/10 e foi lançada em 03/10.
    entry({ nfeKey: 'K-555', nfeNumber: 555, status: 'divergent', failing: 1, createdAt: '2026-10-01T15:00:00.000Z' }),
    entry({
      nfeKey: 'K-555',
      nfeNumber: 555,
      issueDate: '2026-09-28',
      total: 500,
      invoiceSequential: 35001,
      createdAt: '2026-10-03T15:00:00.000Z',
    }),
    // Antes da janela de 90 dias: não conta.
    entry({ nfeNumber: 1, total: 99_999, createdAt: '2026-08-01T12:00:00.000Z' }),
  ];
}

const ok = (list = records()): StockEntriesState => ({ status: 'ok', from: stockEntryWindow(TODAY).from, records: list });
const data = (entries?: StockEntriesState, sienge: StockReportData['sienge'] = undefined): StockReportData => ({
  items: [],
  codes: [],
  minimums: [],
  movements: [],
  ...(sienge ? { sienge } : {}),
  ...(entries ? { entries } : {}),
});
const SIENGE_OK = {
  status: 'ok' as const,
  costCenterId: 34,
  readAt: '2026-12-07T17:00:00.000Z',
  nextReadAt: '2026-12-07T17:15:00.000Z',
  movementsReadAt: null,
};
const SUMMARY_90 =
  'Entradas de nota de 09/09/2026 a 07/12/2026 (90 dias): 3 notas lançadas no Sienge (R$ 8.469,51) · 2 divergentes · 1 falha no lançamento · da emissão à entrada: média de 7 dias (máximo 12 dias) · fornecedores com divergência: Cerâmica Exemplo (1); Strobeletro (1) · última em 07/12 14:32.';

test('a descrição de consultar_estoque cita as entradas de nota, as situações e o foco notas', () => {
  const description = STOCK_TOOL_SPEC.description;
  for (const piece of [
    'entradas de nota',
    'Entrada de nota',
    'Lançada no Sienge',
    'Divergente',
    'Falha no lançamento',
    'foco notas',
    'Só leitura',
  ])
    assert.ok(description.includes(piece), piece);
  const properties = STOCK_TOOL_SPEC.input_schema.properties as Record<string, { enum?: string[] }>;
  assert.ok(properties.foco.enum?.includes('notas'));
  assert.deepEqual(properties.situacao.enum, ['todas', 'lancada', 'divergente', 'falha', 'recusada', 'excluida']);
});

test('stockReport: a linha das entradas de nota dos últimos 90 dias, com as contas de summarizeStockEntries', () => {
  const lines = stockReport(data(ok(), SIENGE_OK), {}, TODAY).split('\n');
  assert.equal(lines[2], SUMMARY_90);
  const inWindow = records().filter(record => record.createdAt >= '2026-09-09T03:00:00.000Z');
  const summary = summarizeStockEntries(inWindow);
  assert.deepEqual(
    {
      launched: summary.launched,
      divergent: summary.divergent,
      failed: summary.failed,
      value: summary.launchedValue,
      days: summary.averageDays,
    },
    { launched: 3, divergent: 2, failed: 1, value: 8469.51, days: 7 },
  );
  // Sem entradas no período, diz que não há; sem a migração, diz que não está disponível e o resto segue.
  assert.ok(
    stockReport(data(ok([]), SIENGE_OK), {}, TODAY).endsWith(
      'Entradas de nota de 09/09/2026 a 07/12/2026 (90 dias): nenhuma entrada de nota registrada no período.',
    ),
  );
  const unavailable = stockReport(data({ status: 'unavailable' }, SIENGE_OK), {}, TODAY).split('\n');
  assert.equal(unavailable[2], `Entradas de nota: ${STOCK_ENTRY_UNAVAILABLE_TEXT}`);
  assert.match(unavailable[1], /^Resumo: /);
  assert.match(stockReport(data({ status: 'error' }, SIENGE_OK), {}, TODAY), /Entradas de nota: não foi possível lê-las agora/);
  // Dados sem as entradas (carregador antigo): o relatório fica como era.
  assert.ok(!stockReport(data(undefined, SIENGE_OK), {}, TODAY).includes('Entradas de nota'));
});

test('stockReport, foco notas: cada entrada, a mais recente primeiro, com situação, erros da divergente e resposta do Sienge', () => {
  const lines = stockReport(data(ok(), SIENGE_OK), { foco: 'notas' }, TODAY).split('\n');
  assert.equal(lines[2], SUMMARY_90);
  assert.match(
    lines[3],
    /^Entradas: 6, a mais recente primeiro\. Colunas: bipada em \| nota \| fornecedor \| pedidos \| valor \(itens\) \| situação \| quem bipou\./,
  );
  assert.deepEqual(lines.slice(4), [
    '- 07/12 14:32 | NF-e 234089 série 1, emitida em 25/11/2026 | Strobeletro | PP 31474 | R$ 6.704,61 (2 itens) | Lançada no Sienge (nota de compra 35341) | Silvio Tito',
    '- 07/12 10:05 | NF-e 20905 série 1 | Tigre | PP 31475 | R$ 3.118,40 (1 item) | Falha no lançamento (o Sienge criou a nota de compra 35300 e recusou os itens: o Suprimentos exclui a nota no Sienge antes de bipar de novo) | Silvio Tito',
    '  - resposta do Sienge: O Sienge criou a nota de compra 35300 e recusou os itens: o pedido não tem saldo para faturar.',
    '- 06/12 16:48 | NF-e 77120 série 1 | Cerâmica Exemplo | PP 31390 | R$ 9.840,00 (1 item) | Divergente (1 item com erro; Suprimentos avisado em 06/12 16:50) | Silvio Tito',
    '  - item 1 da nota (TUBO COBRE 66MM 2.1/2") → PP 31390, item 1: Custo unitário diferente: nota R$ 312,50, pedido R$ 300,77 (R$ 11,73 a mais).',
    '- 05/12 09:12 | NF-e 110639 série 1, emitida em 01/12/2026 | Hidrovar | PP 31473 | R$ 1.264,90 (1 item) | Lançada no Sienge (nota de compra 35302) | Silvio Tito',
    '- 03/10 12:00 | NF-e 555 série 1, emitida em 28/09/2026 | Strobeletro | PP 31474 | R$ 500,00 (1 item) | Lançada no Sienge (nota de compra 35001) | Silvio Tito',
    '- 01/10 12:00 | NF-e 555 série 1 | Strobeletro | PP 31474 | R$ 100,00 (1 item) | Divergente (1 item com erro; Suprimentos não avisado; a nota foi lançada depois, em 03/10 12:00) | Silvio Tito',
  ]);
  // Espaço comum nos valores, não o inseparável do Intl.
  assert.ok(!/[  ]/.test(lines.join('\n')));
});

test('stockReport, foco notas: a unidade convertida (09/12/2026) aparece no erro do item e na linha dos convertidos', () => {
  const desinfetante = line({
    description: 'DESINFETANTE 05L LAVANDA - QUIMICPAR',
    unit: 'UN',
    quantity: 5,
    unitNet: 9.11,
    totalNet: 45.55,
    purchaseOrderId: 31681,
    itemNumber: 6,
    orderDescription: 'Desinfetante',
    orderUnit: 'l',
    orderNetPrice: 1.822,
    open: 25,
    pairOrigin: 'preco',
    movementUnit: 'un',
    factor: 5,
    orderQuantity: 25,
    unitOrigin: 'preco',
  });
  const papel = line({
    index: 2,
    description: 'PAPEL HIG. ROLAO 300M FD C/8',
    unit: 'PCT',
    quantity: 4,
    unitNet: 51.36,
    totalNet: 205.44,
    purchaseOrderId: 31681,
    itemNumber: 8,
    orderDescription: 'Papel Higiênico Rolão 300m',
    orderUnit: 'rol',
    orderNetPrice: 6.85,
    open: 30,
    pairOrigin: 'descricao',
    movementUnit: 'pct',
    factor: 8,
    orderQuantity: 32,
    unitOrigin: 'nome',
    issues: [
      { kind: 'quantidade', message: 'Quantidade maior que a pendente no pedido: nota 4 pct = 32 rol, pendente 30 rol (2 rol a mais).' },
    ],
  });
  // Mesma unidade na nota e no pedido: sem conversão a mostrar.
  const tubo = line({ index: 3, movementUnit: 'm', factor: 1, orderQuantity: 20, unitOrigin: 'unica' });
  const list = [
    entry({
      nfeNumber: 54351,
      supplierName: 'Forttel',
      purchaseOrderIds: [31681],
      total: 250.99,
      status: 'divergent',
      failing: 1,
      lines: [desinfetante, papel, tubo],
      createdAt: '2026-12-07T12:00:00.000Z',
    }),
    entry({
      nfeNumber: 54400,
      supplierName: 'Forttel',
      purchaseOrderIds: [31681],
      total: 45.55,
      lines: [desinfetante],
      invoiceSequential: 35400,
      createdAt: '2026-12-07T15:00:00.000Z',
    }),
  ];
  const lines = stockReport(data(ok(list), SIENGE_OK), { foco: 'notas' }, TODAY).split('\n');
  assert.ok(lines[3].includes('"na unidade do pedido: 5 un = 25 l"'));
  assert.deepEqual(lines.slice(4), [
    '- 07/12 12:00 | NF-e 54400 série 1 | Forttel | PP 31681 | R$ 45,55 (1 item) | Lançada no Sienge (nota de compra 35400) | Silvio Tito',
    '  - na unidade do pedido: item 1 (DESINFETANTE 05L LAVANDA - QUIMICPAR): 5 un = 25 l',
    '- 07/12 09:00 | NF-e 54351 série 1 | Forttel | PP 31681 | R$ 250,99 (3 itens) | Divergente (1 item com erro; Suprimentos não avisado) | Silvio Tito',
    '  - item 2 da nota (PAPEL HIG. ROLAO 300M FD C/8) → PP 31681, item 8 (na unidade do pedido: 4 pct = 32 rol): Quantidade maior que a pendente no pedido: nota 4 pct = 32 rol, pendente 30 rol (2 rol a mais).',
    '  - na unidade do pedido: item 1 (DESINFETANTE 05L LAVANDA - QUIMICPAR): 5 un = 25 l',
  ]);
  // A descrição da ferramenta explica a conversão.
  assert.ok(STOCK_TOOL_SPEC.description.includes('unidade de movimento'));
  assert.ok(STOCK_TOOL_SPEC.description.includes('5 un = 25 l'));
});

test('stockReport, foco notas: busca, situação e período em dias', () => {
  const tigre = stockReport(data(ok(), SIENGE_OK), { foco: 'nota', busca: 'tigre' }, TODAY);
  assert.ok(tigre.includes('Entradas (com "tigre"): 1, a mais recente primeiro.'));
  assert.ok(tigre.includes('| Tigre |') && !tigre.includes('| Hidrovar |'));
  // Pelo pedido e pelo insumo da nota.
  assert.ok(stockReport(data(ok(), SIENGE_OK), { foco: 'notas', busca: '31473' }, TODAY).includes('| Hidrovar |'));
  assert.ok(stockReport(data(ok(), SIENGE_OK), { foco: 'notas', busca: 'tampa ferro' }, TODAY).includes('NF-e 234089'));
  const divergent = stockReport(data(ok(), SIENGE_OK), { foco: 'entradas de nota', situacao: 'divergente' }, TODAY);
  assert.ok(divergent.includes('Entradas (situação "Divergente"): 2,'));
  assert.ok(!divergent.includes('Lançada no Sienge (nota'));
  const week = stockReport(data(ok(), SIENGE_OK), { foco: 'notas', dias: 7 }, TODAY).split('\n');
  assert.equal(
    week[2],
    'Entradas de nota de 01/12/2026 a 07/12/2026 (7 dias): 2 notas lançadas no Sienge (R$ 7.969,51) · 1 divergente · 1 falha no lançamento · da emissão à entrada: média de 8 dias (máximo 12 dias) · fornecedores com divergência: Cerâmica Exemplo (1) · última em 07/12 14:32.',
  );
  assert.match(week[3], /^Entradas: 4,/);
  assert.ok(
    stockReport(data(ok(), SIENGE_OK), { foco: 'notas', busca: 'gerdau' }, TODAY).endsWith(
      'Nenhuma entrada de nota (com "gerdau") no período.',
    ),
  );
  assert.ok(
    stockReport(data(ok(), SIENGE_OK), { foco: 'notas', situacao: 'pendente' }, TODAY).includes('situacao "pendente" não reconhecida'),
  );
  // "entradas" sozinho continua sendo as movimentações do Sienge.
  assert.ok(!stockReport(data(ok(), SIENGE_OK), { foco: 'entradas' }, TODAY).includes('Colunas: bipada em'));
});

test('stockReport sem leitura do Sienge: as entradas de nota saem mesmo assim (vêm do Obra 360)', () => {
  const denied = stockReport(data(ok(), { status: 'denied' }), {}, TODAY).split('\n');
  assert.match(denied[1], /^Sem leitura do Sienge/);
  assert.equal(denied[2], SUMMARY_90);
  assert.equal(denied.length, 3);
  const notes = stockReport(data(ok(), { status: 'denied' }), { foco: 'notas', situacao: 'falha' }, TODAY);
  assert.ok(notes.includes('Entradas (situação "Falha no lançamento"): 1,'));
  assert.ok(notes.includes('| Tigre |'));
});

test('stockReport, foco notas sem as entradas no carregador ou sem a migração', () => {
  assert.ok(
    stockReport(data(undefined, SIENGE_OK), { foco: 'notas' }, TODAY).endsWith(
      'Entradas de nota: esta consulta não trouxe as entradas de nota.',
    ),
  );
  assert.ok(
    stockReport(data({ status: 'unavailable' }, SIENGE_OK), { foco: 'notas' }, TODAY).endsWith(
      `Entradas de nota: ${STOCK_ENTRY_UNAVAILABLE_TEXT}`,
    ),
  );
});

test('stockModuleReport, todas as obras: a linha das entradas de cada obra e, no foco notas, o que pede atenção', () => {
  const works = [
    { workId: 'w1', workName: 'Mozine', data: data(ok(), SIENGE_OK) },
    { workId: 'w2', workName: 'Atmos', data: data({ status: 'unavailable' }, { status: 'unlinked' }) },
  ];
  const all = stockModuleReport(works, {}, TODAY).split('\n');
  assert.equal(all[1], 'Mozine. Resumo: nenhum insumo em estoque nesta obra (nada no Sienge e nenhum mínimo cadastrado).');
  assert.equal(all[2], `  ${SUMMARY_90}`);
  assert.match(all[3], /^Atmos\. Sem leitura do Sienge/);
  assert.equal(all[4], `  Entradas de nota: ${STOCK_ENTRY_UNAVAILABLE_TEXT}`);
  assert.match(all[5], /consulte uma obra por vez\.$/);

  const attention = stockModuleReport(works, { foco: 'notas' }, TODAY).split('\n');
  assert.equal(attention[1], `Mozine. ${SUMMARY_90}`);
  // A falha e a divergente ainda não lançada; a divergente K-555 foi lançada depois e sai da lista.
  assert.match(attention[2], /^ {2}- 07\/12 10:05 \| NF-e 20905 .* Falha no lançamento/);
  assert.match(attention[3], /^ {4}- resposta do Sienge: /);
  assert.match(attention[4], /^ {2}- 06\/12 16:48 \| NF-e 77120 .* Divergente/);
  assert.match(attention[5], /^ {4}- item 1 da nota/);
  assert.equal(attention[6], `Atmos. Entradas de nota: ${STOCK_ENTRY_UNAVAILABLE_TEXT}`);
  assert.match(attention[7], /^Com todas as obras saem a linha das entradas de nota/);
  assert.equal(attention.length, 8);
});

/** 11/12/2026, primeiro lançamento real (NF-e 71660 do Atmos): a nota de compra 35451 foi excluída no Sienge e a
 * exclusão conferida; bipada de novo, virou a 35452, em que o Sienge baixou o pedido sem dar entrada do detergente. */
function december11(): StockEntryRecord[] {
  const detergente = line({
    index: 2,
    description: 'DETERGENTE NEUTRO 5L',
    resourceId: 9801,
    orderDescription: 'Detergente neutro 5 l',
    itemNumber: 2,
  });
  return [
    entry({
      nfeKey: 'K-71660',
      nfeNumber: 71660,
      supplierName: 'Comercial Exemplo',
      purchaseOrderIds: [31700],
      total: 120,
      lines: [line({ purchaseOrderId: 31700 }), { ...detergente, purchaseOrderId: 31700 }],
      invoiceSequential: 35452,
      stockUnmoved: [9801],
      createdAt: '2026-12-11T19:00:00.000Z',
    }),
    entry({
      nfeKey: 'K-71660',
      nfeNumber: 71660,
      supplierName: 'Comercial Exemplo',
      purchaseOrderIds: [31700],
      total: 120,
      lines: [line({ purchaseOrderId: 31700 }), { ...detergente, purchaseOrderId: 31700 }],
      invoiceSequential: 35451,
      status: 'excluded',
      stockUnmoved: [9801],
      excludedAt: '2026-12-11T18:20:00.000Z',
      excludedBy: 'u2',
      excludedByName: 'Fabiana Mildemberg',
      exclusionReason: 'Nota lançada no pedido errado; o Suprimentos excluiu no Sienge para lançar de novo.',
      createdAt: '2026-12-11T13:00:00.000Z',
    }),
  ];
}
const DEC_11 = '2026-12-11';
const okDec11 = (list = december11()): StockEntriesState => ({ status: 'ok', from: stockEntryWindow(DEC_11).from, records: list });

test('Excluída e insumo fora do estoque (11/12/2026): a linha do resumo, a situação e as linhas de cada entrada', () => {
  const lines = stockReport(data(okDec11(), SIENGE_OK), { foco: 'notas' }, DEC_11).split('\n');
  // A excluída não conta como lançada nem soma valor; a lançada com insumo fora do estoque é contada à parte.
  assert.equal(
    lines[2],
    'Entradas de nota de 13/09/2026 a 11/12/2026 (90 dias): 1 nota lançada no Sienge (R$ 120,00) · 1 lançada com insumo fora do estoque do Sienge (regra do cadastro do insumo) · 0 divergentes · 0 falhas no lançamento · 1 excluída (nota de compra excluída no Sienge) · última em 11/12 16:00.',
  );
  assert.ok(lines[3].includes('os insumos "sem entrada no estoque do Sienge"'));
  assert.ok(lines[3].includes('embaixo da excluída, quando, por quem e o motivo'));
  assert.deepEqual(lines.slice(4), [
    '- 11/12 16:00 | NF-e 71660 série 1 | Comercial Exemplo | PP 31700 | R$ 120,00 (2 itens) | Lançada no Sienge (nota de compra 35452) | Silvio Tito',
    '  - sem entrada no estoque do Sienge: Detergente neutro 5 l',
    '- 11/12 10:00 | NF-e 71660 série 1 | Comercial Exemplo | PP 31700 | R$ 120,00 (2 itens) | Excluída (a nota de compra 35451 foi excluída no Sienge; a chave da NF-e ficou livre para bipar de novo) | Silvio Tito',
    '  - excluída em 11/12 15:20 por Fabiana Mildemberg: Nota lançada no pedido errado; o Suprimentos excluiu no Sienge para lançar de novo.',
  ]);
  const summary = summarizeStockEntries(december11());
  assert.deepEqual([summary.launched, summary.excluded, summary.unstocked, summary.launchedValue], [1, 1, 1, 120]);
});

test('Excluída (11/12/2026): o filtro "situacao" e a busca por quem excluiu e pelo motivo', () => {
  const excluded = stockReport(data(okDec11(), SIENGE_OK), { foco: 'notas', situacao: 'excluida' }, DEC_11);
  assert.ok(excluded.includes('Entradas (situação "Excluída"): 1,'));
  assert.ok(!excluded.includes('| Lançada no Sienge (nota'));
  assert.ok(stockReport(data(okDec11(), SIENGE_OK), { foco: 'notas', situacao: 'excluídas' }, DEC_11).includes('situação "Excluída"'));
  const byWho = stockReport(data(okDec11(), SIENGE_OK), { foco: 'notas', busca: 'fabiana' }, DEC_11);
  assert.ok(byWho.includes('Entradas (com "fabiana"): 1,') && byWho.includes('| Excluída ('));
  assert.ok(stockReport(data(okDec11(), SIENGE_OK), { foco: 'notas', busca: 'pedido errado' }, DEC_11).includes('| Excluída ('));
  // Sem nenhuma excluída nem insumo fora do estoque, a linha do resumo fica como era.
  assert.ok(!stockReport(data(ok(), SIENGE_OK), {}, TODAY).includes('excluída'));
  assert.ok(!stockReport(data(ok(), SIENGE_OK), {}, TODAY).includes('fora do estoque'));
});

test('Insumo fora do estoque (11/12/2026): a lançada pede atenção em "todas"; nulo (não conferido) não avisa', () => {
  const works = [
    { workId: 'w1', workName: 'Atmos', data: data(okDec11(), SIENGE_OK) },
    { workId: 'w2', workName: 'Mozine', data: data(ok([]), SIENGE_OK) },
  ];
  const attention = stockModuleReport(works, { foco: 'notas' }, DEC_11).split('\n');
  assert.match(attention[2], /^ {2}- 11\/12 16:00 \| NF-e 71660 .* Lançada no Sienge \(nota de compra 35452\)/);
  assert.equal(attention[3], '    - sem entrada no estoque do Sienge: Detergente neutro 5 l');
  // A excluída não pede atenção.
  assert.ok(!attention.some(item => item.includes('| Excluída (')));
  assert.match(attention.at(-1) ?? '', /lançada com insumo fora do estoque do Sienge/);
  // Não conferido (entrada anterior à 0075) ou tudo no estoque: nada a avisar.
  const unchecked = december11().map(record => ({ ...record, stockUnmoved: null }));
  assert.ok(!stockReport(data(okDec11(unchecked), SIENGE_OK), { foco: 'notas' }, DEC_11).includes('- sem entrada no estoque'));
  const allIn = december11().map(record => ({ ...record, stockUnmoved: [] }));
  assert.ok(!stockReport(data(okDec11(allIn), SIENGE_OK), { foco: 'notas' }, DEC_11).includes('- sem entrada no estoque'));
});

test('a descrição de consultar_estoque explica a exclusão em dois passos e o insumo fora do estoque', () => {
  const description = STOCK_TOOL_SPEC.description;
  for (const piece of [
    'Excluída',
    'a API do Sienge não exclui nota de compra',
    'Excluir lançamento',
    'não conta como lançada nem soma valor',
    'sem entrada no estoque do Sienge',
    'pelo cadastro do insumo',
    'não lança, não refaz nem exclui nota',
  ])
    assert.ok(description.includes(piece), piece);
  const properties = STOCK_TOOL_SPEC.input_schema.properties as Record<string, { description: string }>;
  assert.match(properties.situacao.description, /excluida = Excluída/);
});
