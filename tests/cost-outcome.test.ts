import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeOutcome,
  OUTCOME_MAX_WINDOW_DAYS,
  OUTCOME_START,
  outcomeWindows,
  readOutcome,
} from '../src/infrastructure/integrations/sienge/cost-outcome';

/** Controle de custos (aba 2.1, 19/12/2026): a leitura das parcelas do contas a pagar do Sienge (bulk-data `/outcome`).
 * As parcelas abaixo são do Sienge da Dreamis (Tauá, empreendimento 1), lidas em 19/12/2026, só com os campos que a
 * leitura usa e com os credores trocados por nomes fictícios. */

const BUILDING = 1;
type Installment = Record<string, unknown>;

/** Previsão de contrato de medição em aberto, repartida em dois itens (percentuais quebrados). */
const pctOpen: Installment = {
  creditorName: 'CREDOR A LTDA',
  billId: 1498,
  installmentId: 3,
  documentIdentificationId: 'PCT ',
  documentIdentificationName: 'PREVISÃO FINANCEIRA DE CONTR. DE MED.',
  documentNumber: 'TAU0023',
  forecastDocument: 'S',
  consistencyStatus: 'S',
  originId: 'ME',
  originalAmount: 272.06,
  balanceAmount: 272.06,
  dueDate: '2027-02-10',
  issueDate: '2026-01-27',
  buildingsCosts: [
    {
      buildingId: 1,
      buildingUnitId: 2,
      costEstimationSheetId: '03.001.002.002',
      costEstimationSheetName: 'Pessoal / Segurança-Vigia',
      rate: 3.804049199036,
    },
    {
      buildingId: 1,
      buildingUnitId: 2,
      costEstimationSheetId: '03.001.002.001',
      costEstimationSheetName: 'Serviço Terceirizado - Instalação e Mensalidade de Alarme Monitorado',
      rate: 96.195950800964,
    },
  ],
  payments: [],
};

/** Previsão inteira substituída pela nota da medição: o valor está na nota, não aqui. */
const pctSubstituted: Installment = {
  creditorName: 'CREDOR B LTDA',
  billId: 47,
  installmentId: 1,
  documentIdentificationId: 'PCT ',
  documentIdentificationName: 'PREVISÃO FINANCEIRA DE CONTR. DE MED.',
  documentNumber: 'TAU0001',
  forecastDocument: 'S',
  consistencyStatus: 'S',
  originId: 'ME',
  originalAmount: 28600,
  balanceAmount: 0,
  dueDate: '2025-09-12',
  issueDate: '2025-09-09',
  buildingsCosts: [
    {
      buildingId: 1,
      buildingUnitId: 1,
      costEstimationSheetId: '01.001.001.001',
      costEstimationSheetName: 'Serviço Terceirizado - Demolição, Movimentação e Bota-fora',
      rate: 100,
    },
  ],
  payments: [{ operationTypeId: 5, operationTypeName: 'Substituição', grossAmount: 28600, paymentDate: '2025-09-16' }],
};

/** Nota de serviço paga, repartida entre duas unidades construtivas. */
const nfsePaid: Installment = {
  creditorName: 'CREDOR B LTDA',
  billId: 179,
  installmentId: 1,
  documentIdentificationId: 'NFSE',
  documentIdentificationName: 'NOTA FISCAL DE SERVIÇO ELETRONICA',
  documentNumber: '2514',
  forecastDocument: 'N',
  consistencyStatus: 'S',
  originId: 'ME',
  originalAmount: 5801.25,
  balanceAmount: 0,
  dueDate: '2025-11-07',
  issueDate: '2025-10-23',
  buildingsCosts: [
    {
      buildingId: 1,
      buildingUnitId: 1,
      costEstimationSheetId: '01.001.001.001',
      costEstimationSheetName: 'Serviço Terceirizado - Demolição, Movimentação e Bota-fora',
      rate: 3.16742081448,
    },
    {
      buildingId: 1,
      buildingUnitId: 4,
      costEstimationSheetId: '01.001.003.002',
      costEstimationSheetName: 'Locação Mensal de Escavadeira Hidráulica 8t com Operador e com Diesel - Mensal',
      rate: 96.83257918552,
    },
  ],
  payments: [{ operationTypeId: 1, operationTypeName: 'Pagamento', grossAmount: 5801.25, paymentDate: '2025-11-07' }],
};

/** Nota cancelada por inteiro. */
const nfeCancelled: Installment = {
  creditorName: 'CREDOR C LTDA',
  billId: 1502,
  installmentId: 1,
  documentIdentificationId: 'NFE ',
  documentIdentificationName: 'NOTA FISCAL ELETRONICA',
  documentNumber: '27173',
  forecastDocument: 'N',
  consistencyStatus: 'S',
  originId: 'AC',
  originalAmount: 236.93,
  balanceAmount: 0,
  dueDate: '2026-01-15',
  issueDate: '2026-01-15',
  buildingsCosts: [
    {
      buildingId: 1,
      buildingUnitId: 2,
      costEstimationSheetId: '01.001.001.003',
      costEstimationSheetName: 'Serviços Preliminares Gerais - Montagem de Tapume Metálico',
      rate: 100,
    },
  ],
  payments: [{ operationTypeId: 3, operationTypeName: 'Cancelamento', grossAmount: 236.93, paymentDate: '2026-06-30' }],
};

/** Nota apropriada só no plano financeiro, sem item do orçamento da obra. */
const nfseNoBuilding: Installment = {
  creditorName: 'CREDOR D LTDA',
  billId: 4419,
  installmentId: 1,
  documentIdentificationId: 'NFSE',
  documentIdentificationName: 'NOTA FISCAL DE SERVIÇO ELETRONICA',
  documentNumber: '3077',
  forecastDocument: 'N',
  consistencyStatus: 'S',
  originId: 'CP',
  originalAmount: 192,
  balanceAmount: 0,
  dueDate: '2026-12-07',
  issueDate: '2026-12-07',
  buildingsCosts: [],
  payments: [{ operationTypeId: 1, operationTypeName: 'Pagamento', grossAmount: 192, paymentDate: '2026-12-07' }],
};

/** Nota paga por abatimento de adiantamento: continua sendo custo da obra. */
const nfeAbated: Installment = {
  creditorName: 'CREDOR E LTDA',
  billId: 544,
  installmentId: 1,
  documentIdentificationId: 'NFE ',
  documentIdentificationName: 'NOTA FISCAL ELETRONICA',
  documentNumber: '2030',
  forecastDocument: 'N',
  consistencyStatus: 'S',
  originId: 'AC',
  originalAmount: 6660,
  balanceAmount: 0,
  dueDate: '2025-10-31',
  issueDate: '2025-10-31',
  buildingsCosts: [
    { buildingId: 1, buildingUnitId: 1, costEstimationSheetId: '03.001.001.004', costEstimationSheetName: 'Cerâmica', rate: 100 },
  ],
  payments: [{ operationTypeId: 8, operationTypeName: 'Abatimento de Adiantamento', grossAmount: 6660, paymentDate: '2025-11-13' }],
};

test('previsão em aberto vira comprometido, repartido pelos percentuais sem perder o centavo', () => {
  const out = normalizeOutcome({ data: [pctOpen] }, BUILDING);
  assert.equal(out.length, 2);
  assert.ok(out.every(a => a.kind === 'comprometido'));
  assert.deepEqual(
    out.map(a => a.amount),
    [10.35, 261.71],
  );
  assert.equal(Math.round(out.reduce((sum, a) => sum + a.amount, 0) * 100) / 100, 272.06);
  assert.deepEqual(out[0], {
    kind: 'comprometido',
    date: '2026-01-27',
    dueDate: '2027-02-10',
    sheetId: 2,
    wbsCode: '03.001.002.002',
    itemName: 'Pessoal / Segurança-Vigia',
    amount: 10.35,
    document: 'PCT TAU0023',
    documentType: 'PCT',
    documentName: 'PREVISÃO FINANCEIRA DE CONTR. DE MED.',
    creditor: 'CREDOR A LTDA',
    billId: 1498,
    installmentId: 3,
    origin: 'ME',
  });
});

test('título de verdade vira realizado pelo valor original, mesmo pago ou abatido de adiantamento', () => {
  const out = normalizeOutcome({ data: [nfsePaid, nfeAbated] }, BUILDING);
  assert.ok(out.every(a => a.kind === 'realizado'));
  assert.deepEqual(
    out.map(a => [a.document, a.sheetId, a.wbsCode, a.amount]),
    [
      ['NFSE 2514', 1, '01.001.001.001', 183.75],
      ['NFSE 2514', 4, '01.001.003.002', 5617.5],
      ['NFE 2030', 1, '03.001.001.004', 6660],
    ],
  );
});

test('cancelamento e substituição tiram o valor da parcela; o que zera fica de fora', () => {
  const { appropriations, skipped } = readOutcome({ data: [pctSubstituted, nfeCancelled] }, BUILDING);
  assert.deepEqual(appropriations, []);
  assert.equal(skipped.settled, 2);
  // Previsão substituída pela metade: sobra a outra metade como comprometido (forjada a partir da parcela real).
  const half = {
    ...pctSubstituted,
    balanceAmount: 14300,
    payments: [{ operationTypeId: 5, operationTypeName: 'Substituição', grossAmount: 14300 }],
  };
  assert.deepEqual(
    normalizeOutcome({ data: [half] }, BUILDING).map(a => [a.kind, a.amount]),
    [['comprometido', 14300]],
  );
  // O tipo da baixa vale pelo código mesmo sem o nome.
  const byCode = { ...nfeCancelled, payments: [{ operationTypeId: 3, grossAmount: 100 }] };
  assert.deepEqual(
    normalizeOutcome([byCode], BUILDING).map(a => a.amount),
    [136.93],
  );
});

test('sem apropriação nesta obra, em inclusão, ilegível ou repetida fica de fora', () => {
  const otherBuilding = {
    ...nfsePaid,
    billId: 9001,
    buildingsCosts: [{ ...(nfsePaid.buildingsCosts as Installment[])[0], buildingId: 7, rate: 100 }],
  };
  const inclusion = { ...nfeAbated, billId: 9002, consistencyStatus: 'I' };
  const incomplete = { ...nfeAbated, billId: 9003, consistencyStatus: 'N' };
  const noDate = { ...nfeAbated, billId: 9004, issueDate: null };
  const { appropriations, skipped } = readOutcome(
    { data: [nfseNoBuilding, otherBuilding, inclusion, incomplete, noDate, nfeAbated, nfeAbated] },
    BUILDING,
  );
  assert.deepEqual(
    appropriations.map(a => a.billId),
    [544, 9003],
  );
  assert.deepEqual(skipped, { inclusion: 1, noBuilding: 2, noBuildingAmount: 5993.25, settled: 0, invalid: 2 });
});

test('título repartido entre obras: entra só a parte desta, com o próprio percentual', () => {
  const shared = {
    ...nfeAbated,
    payments: [],
    buildingsCosts: [
      { buildingId: 1, buildingUnitId: 1, costEstimationSheetId: '03.001.001.004', costEstimationSheetName: 'Cerâmica', rate: 25 },
      { buildingId: 2, buildingUnitId: 1, costEstimationSheetId: '03.001.001.004', costEstimationSheetName: 'Cerâmica', rate: 75 },
    ],
  };
  assert.deepEqual(
    normalizeOutcome({ data: [shared] }, BUILDING).map(a => a.amount),
    [1665],
  );
});

test('resposta vazia, nula ou fora do formato não quebra', () => {
  assert.deepEqual(normalizeOutcome(null, BUILDING), []);
  assert.deepEqual(normalizeOutcome({ data: [] }, BUILDING), []);
  assert.deepEqual(normalizeOutcome({ data: 'x' }, BUILDING), []);
  assert.deepEqual(normalizeOutcome([1, 'a', null], BUILDING), []);
});

test('as apropriações saem em ordem de emissão', () => {
  const out = normalizeOutcome({ data: [pctOpen, nfeAbated, nfsePaid] }, BUILDING);
  assert.deepEqual([...new Set(out.map(a => a.date))], ['2025-10-23', '2025-10-31', '2026-01-27']);
});

test('janelas do /outcome: uma só até o período testado, seguidas e sem sobreposição depois dele', () => {
  assert.deepEqual(outcomeWindows(OUTCOME_START, '2027-01-19'), [{ startDate: '2018-01-01', endDate: '2027-01-19' }]);
  assert.deepEqual(outcomeWindows('2026-01-01', '2026-01-10', 3), [
    { startDate: '2026-01-01', endDate: '2026-01-04' },
    { startDate: '2026-01-05', endDate: '2026-01-08' },
    { startDate: '2026-01-09', endDate: '2026-01-10' },
  ]);
  const long = outcomeWindows(OUTCOME_START, '2031-06-30');
  assert.equal(long.length, 2);
  assert.equal(long[0].endDate, '2029-12-19');
  assert.equal(long[1].startDate, '2029-12-20');
  assert.ok(OUTCOME_MAX_WINDOW_DAYS >= 4370);
  assert.deepEqual(outcomeWindows('2026-02-01', '2026-01-01'), []);
});
