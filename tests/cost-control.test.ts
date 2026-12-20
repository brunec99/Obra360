import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COST_ALERT_LABEL,
  COST_TREND_RULE_LABEL,
  costControlReport,
  costLinkage,
  costTargetCodes,
  isIndirectCode,
  snapshotSummary,
} from '../src/domain/cost-control';
import type { CostAppropriation, CostBudgetLine, CostReading } from '../src/domain/cost-control-types';
import {
  emptyLobData,
  type LobActivity,
  type LobCostItem,
  type LobData,
  type LobMeasurement,
  type LobMeasurementItem,
  type LobService,
} from '../src/domain/lob';

/** Controle de custos (aba 2.1, 19/12/2026). Obras pequenas montadas à mão: a ligação em `costs`, o orçamento atual
 * e as parcelas do Sienge na leitura, e as medições da Linha de Balanço para o % medido de cada pacote. */

const NOW = '2026-12-19T12:00:00.000Z';
const W = 'obra-1';
const TODAY = '2026-12-19';

const service = (id: string, orderIndex: number, extra: Partial<LobService> = {}): LobService => ({
  id,
  workId: W,
  name: `Pacote ${id}`,
  color: '#1a719f',
  orderIndex,
  createdAt: NOW,
  updatedAt: NOW,
  ...extra,
});
const act = (id: string, serviceId: string, start: string, durationDays: number): LobActivity => ({
  id,
  workId: W,
  serviceId,
  localId: `l-${id}`,
  start,
  durationDays,
  createdAt: NOW,
  updatedAt: NOW,
});
const measurement = (id: string, number: number, date: string, status: LobMeasurement['status'] = 'closed'): LobMeasurement => ({
  id,
  workId: W,
  number,
  date,
  status,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
const item = (measurementId: string, activityId: string, value: number): LobMeasurementItem => ({
  id: `${measurementId}-${activityId}`,
  measurementId,
  workId: W,
  activityId,
  value,
  previousValue: 0,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
let seq = 0;
const link = (code: string | undefined, serviceId: string | undefined, amount: number, description = 'Item da ligação'): LobCostItem => ({
  id: `c${++seq}`,
  workId: W,
  ...(serviceId ? { serviceId } : {}),
  ...(code !== undefined ? { code } : {}),
  description,
  amount,
  orderIndex: seq,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
const line = (sheetId: number, wbsCode: string, amount: number, description = `Orçamento ${wbsCode}`): CostBudgetLine => ({
  sheetId,
  wbsCode,
  code: `UC${sheetId} ${wbsCode}`,
  description,
  amount,
});
let bill = 0;
const appr = (
  kind: CostAppropriation['kind'],
  sheetId: number,
  wbsCode: string,
  amount: number,
  date: string,
  extra: Partial<CostAppropriation> = {},
): CostAppropriation => ({
  kind,
  date,
  sheetId,
  wbsCode,
  itemName: `Apropriação ${wbsCode}`,
  amount,
  document: kind === 'realizado' ? `NFSE ${++bill}` : `PCT ${++bill}`,
  documentType: kind === 'realizado' ? 'NFSE' : 'PCT',
  documentName: kind === 'realizado' ? 'NOTA FISCAL DE SERVIÇO ELETRONICA' : 'PREVISÃO FINANCEIRA DE CONTR. DE MED.',
  creditor: 'Empreiteira',
  billId: bill,
  installmentId: 1,
  ...extra,
});
const lobOf = (data: Partial<LobData>): LobData => ({ ...emptyLobData(), ...data });
const reading = (budget: CostBudgetLine[], appropriations: CostAppropriation[]): CostReading => ({
  account: 'dreamis',
  buildingId: 1,
  readAt: '2026-12-19T10:00:00.000-03:00',
  startDate: '2025-01-01',
  endDate: TODAY,
  budget,
  appropriations,
});
const pkg = (report: ReturnType<typeof costControlReport>, serviceId: string) => {
  const row = report.packages.find(p => p.serviceId === serviceId);
  assert.ok(row, `pacote ${serviceId} na tabela`);
  return row;
};
const close = (actual: number, expected: number, message?: string) =>
  assert.ok(Math.abs(actual - expected) < 0.006, `${message ?? ''} ${actual} ≠ ${expected}`);

/** Um pacote por id, cada um com um bloco de 10 dias úteis medido `percent` na medição fechada de 10/12. */
function measuredLob(percents: Record<string, number | null>, costs: LobCostItem[], extra: Partial<LobData> = {}): LobData {
  const ids = Object.keys(percents);
  return lobOf({
    services: ids.map((id, i) => service(id, i)),
    activities: ids.map(id => act(`a-${id}`, id, '2026-11-02', 10)),
    measurements: [measurement('m1', 1, '2026-12-10')],
    items: ids.filter(id => percents[id] !== null).map(id => item('m1', `a-${id}`, percents[id]!)),
    costs,
    ...extra,
  });
}

test('alvo: código exato, ancestral mais longo, descendentes ou nenhum, sempre na mesma unidade construtiva', () => {
  const linkage = costLinkage([
    link('UC1 02', 'A', 1),
    link(' UC1  02.001 ', 'A', 1),
    link('UC1 03.001', 'A', 1),
    link('UC1 03.002', 'B', 1),
    link('UC1 030.001', 'B', 1),
    link('UC2 05.001', 'B', 1),
    link(undefined, 'B', 1),
    link('   ', 'B', 1),
  ]);
  assert.deepEqual([...linkage.keys()].sort(), ['UC1 02', 'UC1 02.001', 'UC1 03.001', 'UC1 03.002', 'UC1 030.001', 'UC2 05.001']);
  assert.deepEqual(costTargetCodes(linkage, 1, '02.001'), { kind: 'exato', codes: ['UC1 02.001'] });
  assert.deepEqual(costTargetCodes(linkage, 1, '02.001.003.002'), { kind: 'ancestral', codes: ['UC1 02.001'] });
  assert.deepEqual(costTargetCodes(linkage, 1, '02.002.001'), { kind: 'ancestral', codes: ['UC1 02'] });
  // Segmento inteiro da EAP: "02.0011" é filho de "02", não de "02.001".
  assert.deepEqual(costTargetCodes(linkage, 1, '02.0011'), { kind: 'ancestral', codes: ['UC1 02'] });
  assert.deepEqual(costTargetCodes(linkage, 1, '03'), { kind: 'descendentes', codes: ['UC1 03.001', 'UC1 03.002'] });
  assert.equal(costTargetCodes(linkage, 1, '04.001'), null);
  assert.equal(costTargetCodes(linkage, 2, '02.001'), null);
  assert.deepEqual(costTargetCodes(linkage, 2, '05.001'), { kind: 'exato', codes: ['UC2 05.001'] });
});

test('indireto: repartido entre 10 pacotes é indireto, entre 9 não, e uma linha sem pacote tira dos indiretos', () => {
  const ten = Array.from({ length: 10 }, (_, i) => `S${i + 1}`);
  const nine = ten.slice(0, 9);
  assert.equal(isIndirectCode(ten.map(s => ({ serviceId: s }))), true);
  assert.equal(isIndirectCode(nine.map(s => ({ serviceId: s }))), false);
  assert.equal(isIndirectCode([...ten.map(s => ({ serviceId: s })), { serviceId: undefined }]), false);
  // Dez linhas no mesmo pacote não fazem um indireto.
  assert.equal(isIndirectCode(ten.map(() => ({ serviceId: 'S1' }))), false);

  const lob = lobOf({
    services: ten.map((id, i) => service(id, i)),
    costs: [
      ...ten.map(s => link('UC2 03.001', s, 100)),
      ...nine.map(s => link('UC2 04.001', s, 100)),
      ...ten.map(s => link('UC2 05.001', s, 100)),
      link('UC2 05.001', undefined, 100),
    ],
  });
  const report = costControlReport({
    lob,
    reading: reading([line(2, '03.001', 1000), line(2, '04.001', 900), line(2, '05.001', 1100)], []),
    today: TODAY,
  });
  assert.equal(report.indirect.budget, 1000);
  assert.equal(pkg(report, 'S1').budget, 100 + 100);
  assert.equal(pkg(report, 'S10').budget, 100);
  assert.equal(report.outside.budget, 100);
  assert.equal(report.totals.budget, 3000);
});

test('repartição: proporcional ao valor da ligação, em partes iguais com soma zero', () => {
  const lob = lobOf({
    services: [service('A', 1), service('B', 2)],
    costs: [link('UC1 01.001', 'A', 300), link('UC1 01.001', 'B', 100), link('UC1 01.002', 'A', 0), link('UC1 01.002', 'B', 0)],
  });
  const report = costControlReport({
    lob,
    reading: reading([line(1, '01.001', 1000), line(1, '01.002', 90)], [appr('realizado', 1, '01.001', 400, '2026-12-01')]),
    today: TODAY,
  });
  assert.equal(pkg(report, 'A').budget, 750 + 45);
  assert.equal(pkg(report, 'B').budget, 250 + 45);
  assert.equal(pkg(report, 'A').actual, 300);
  assert.equal(pkg(report, 'B').actual, 100);
  assert.deepEqual(
    pkg(report, 'A').items.map(i => [i.code, i.budget]),
    [
      ['UC1 01.001', 750],
      ['UC1 01.002', 45],
    ],
  );
  assert.deepEqual(pkg(report, 'B').documents, [
    {
      kind: 'realizado',
      document: 'NFSE 1',
      documentName: 'NOTA FISCAL DE SERVIÇO ELETRONICA',
      creditor: 'Empreiteira',
      date: '2026-12-01',
      amount: 100,
    },
  ]);
});

test('data de corte: só o realizado emitido até a última medição fechada entra no IDC; o comprometido entra todo', () => {
  const lob = lobOf({
    services: [service('A', 1)],
    activities: [act('a1', 'A', '2026-11-02', 10)],
    measurements: [measurement('m1', 1, '2026-11-30'), measurement('m2', 2, '2026-12-10'), measurement('m3', 3, '2026-12-17', 'open')],
    items: [item('m1', 'a1', 20), item('m2', 'a1', 50), item('m3', 'a1', 80)],
    costs: [link('UC1 01.001', 'A', 1)],
  });
  const appropriations = [
    appr('realizado', 1, '01.001', 100, '2026-12-10'),
    appr('realizado', 1, '01.001', 50, '2026-12-11'),
    appr('comprometido', 1, '01.001', 70, '2027-01-15'),
  ];
  const report = costControlReport({ lob, reading: reading([line(1, '01.001', 1000)], appropriations), today: TODAY });
  assert.equal(report.cutDate, '2026-12-10');
  assert.equal(report.measurementNumber, 2);
  assert.equal(report.measurementAgeDays, 9);
  const a = pkg(report, 'A');
  assert.equal(a.actualAtCut, 100);
  assert.equal(a.actual, 150);
  assert.equal(a.committed, 70);
  assert.equal(a.measured, 0.5);
  assert.equal(a.measuredOpen, 0.8);
  assert.equal(a.earned, 500);
  assert.equal(a.cpi, 5);
  assert.equal(a.rule, 'medido');
  assert.equal(a.forecast, 200);

  // Sem medição fechada: sem data de corte, o realizado até o corte é o realizado até hoje.
  const none = costControlReport({
    lob: { ...lob, measurements: [measurement('m3', 3, '2026-12-17', 'open')], items: [item('m3', 'a1', 80)] },
    reading: reading([line(1, '01.001', 1000)], appropriations),
    today: TODAY,
  });
  assert.equal(none.cutDate, null);
  assert.equal(none.measurementNumber, null);
  assert.equal(none.measurementAgeDays, null);
  assert.equal(none.measurementStale, false);
  assert.equal(pkg(none, 'A').actualAtCut, 150);
  assert.equal(pkg(none, 'A').measured, 0);
  assert.equal(pkg(none, 'A').measuredOpen, 0.8);
  assert.equal(pkg(none, 'A').cpi, null);
  assert.equal(pkg(none, 'A').rule, 'sem-medicao');
});

test('regra 4: limites de 10% e de 99,9% medido', () => {
  const ids = { T0: 0, T9: 9, T10: 10, T998: 99.8, T999: 99.9 };
  const lob = measuredLob(
    ids,
    Object.keys(ids).map((id, i) => link(`UC1 0${i + 1}`, id, 1)),
  );
  const budget = Object.keys(ids).map((id, i) => line(1, `0${i + 1}`, id === 'T0' ? 400 : 1000));
  const appropriations = Object.keys(ids).flatMap((_, i) => [
    appr('realizado', 1, `0${i + 1}`, 200, '2026-12-01'),
    appr('comprometido', 1, `0${i + 1}`, 300, '2027-02-01'),
  ]);
  const report = costControlReport({ lob, reading: reading(budget, appropriations), today: TODAY });
  const summary = Object.fromEntries(report.packages.map(p => [p.serviceId, [p.rule, p.measured, p.forecast]]));
  assert.deepEqual(summary, {
    T0: ['sem-medicao', 0, 500],
    T9: ['pouco-medido', 0.09, 1000],
    T10: ['medido', 0.1, 2000],
    T998: ['medido', 0.998, 200.4],
    T999: ['concluido', 0.999, 500],
  });
  assert.equal(pkg(report, 'T10').variance, 1000);
  assert.equal(pkg(report, 'T999').variance, -500);
  assert.match(COST_TREND_RULE_LABEL['pouco-medido'], /10%/);
});

test('regra 4: medido 10% ou mais sem realizado até o corte não zera a tendência', () => {
  const lob = measuredLob({ M50: 50 }, [link('UC1 01', 'M50', 1)]);
  const report = costControlReport({
    lob,
    reading: reading([line(1, '01', 1000)], [appr('comprometido', 1, '01', 300, '2027-02-01')]),
    today: TODAY,
  });
  const p = pkg(report, 'M50');
  assert.deepEqual([p.rule, p.measured, p.forecast, p.cpi], ['medido-sem-realizado', 0.5, 1000, null]);
});

test('avisos: saldo maior que o que falta e contratado acima do orçado, cada um com 5% de folga, e os dois juntos', () => {
  const cases: Record<string, [number, number]> = {
    saldo: [300, 560],
    saldoNao: [300, 549],
    contratado: [900, 160],
    contratadoNao: [900, 149],
    ambos: [600, 600],
  };
  const ids = Object.keys(cases);
  const lob = measuredLob({ ...Object.fromEntries(ids.map(id => [id, 50])), semOrcado: null }, [
    ...ids.map((id, i) => link(`UC1 0${i + 1}`, id, 1)),
    link('UC1 09', 'semOrcado', 0),
  ]);
  const report = costControlReport({
    lob,
    reading: reading(
      ids.map((_, i) => line(1, `0${i + 1}`, 1000)),
      [
        ...ids.flatMap((id, i) => [
          appr('realizado', 1, `0${i + 1}`, cases[id][0], '2026-12-01'),
          appr('comprometido', 1, `0${i + 1}`, cases[id][1], '2027-02-01'),
        ]),
        appr('realizado', 1, '09', 10, '2026-12-01'),
      ],
    ),
    today: TODAY,
  });
  const alerts = Object.fromEntries(report.packages.map(p => [p.serviceId, p.alerts]));
  assert.deepEqual(alerts, {
    saldo: ['saldo-maior-que-falta'],
    saldoNao: [],
    contratado: ['contratado-acima-do-orcado'],
    contratadoNao: [],
    ambos: ['saldo-maior-que-falta', 'contratado-acima-do-orcado'],
    // Pacote sem orçado: qualquer valor passa do orçado; sem blocos medidos, é gasto sem medição.
    semOrcado: ['contratado-acima-do-orcado', 'gasto-sem-medicao'],
  });
  assert.equal(report.alertCount, 4);
  assert.equal(COST_ALERT_LABEL['saldo-maior-que-falta'], 'Saldo maior que o que falta');
});

test('gasto sem medição: só com realizado acima de 2% do orçado e nada medido', () => {
  const lob = measuredLob({ pouco: 0, acima: 0, medido: 10 }, [
    link('UC1 01', 'pouco', 1),
    link('UC1 02', 'acima', 1),
    link('UC1 03', 'medido', 1),
  ]);
  const report = costControlReport({
    lob,
    reading: reading(
      [line(1, '01', 1000), line(1, '02', 1000), line(1, '03', 1000)],
      [
        appr('realizado', 1, '01', 19, '2026-12-01'),
        appr('realizado', 1, '02', 21, '2026-12-01'),
        appr('realizado', 1, '03', 500, '2026-12-01'),
      ],
    ),
    today: TODAY,
  });
  assert.deepEqual(pkg(report, 'pouco').alerts, []);
  assert.deepEqual(pkg(report, 'acima').alerts, ['gasto-sem-medicao']);
  assert.deepEqual(pkg(report, 'medido').alerts, []);
});

/** Indiretos: um item repartido entre 10 pacotes; o cronograma vai de 05/01/2026 a 02/07/2027 (543 dias + 1 ÷
 * 30,4375 = 17,87 meses) e a medição fechada é de 10/12/2026, a 204 dias do término (6,70 meses). */
function indirectLob(): LobData {
  const ids = Array.from({ length: 10 }, (_, i) => `S${i + 1}`);
  return lobOf({
    services: ids.map((id, i) => service(id, i)),
    activities: [act('a1', 'S1', '2026-01-05', 5), act('a2', 'S2', '2027-06-28', 5)],
    measurements: [measurement('m1', 1, '2026-12-10')],
    items: [item('m1', 'a1', 100)],
    costs: ids.map(s => link('UC2 03.001', s, 100)),
  });
}
const MONTHS_LEFT = 204 / 30.4375;

test('indiretos: média dos 3 meses fechados antes do corte, tendência pelo tempo e aviso de gasto baixo', () => {
  const realized = (amount: number, date: string) => appr('realizado', 2, '03.001.001', amount, date);
  const report = costControlReport({
    lob: indirectLob(),
    reading: reading(
      [line(2, '03.001.001', 180000)],
      [
        realized(100, '2026-07-15'),
        realized(3000, '2026-09-10'),
        realized(6000, '2026-11-20'),
        realized(500, '2026-12-05'),
        realized(700, '2026-12-15'),
        appr('comprometido', 2, '03.001.001', 2000, '2027-01-10'),
      ],
    ),
    today: TODAY,
  });
  const ind = report.indirect;
  assert.equal(report.scheduleStart, '2026-01-05');
  assert.equal(report.scheduleFinish, '2027-07-02');
  assert.deepEqual(ind.monthly, [
    { month: '2026-07', amount: 100 },
    { month: '2026-08', amount: 0 },
    { month: '2026-09', amount: 3000 },
    { month: '2026-10', amount: 0 },
    { month: '2026-11', amount: 6000 },
    { month: '2026-12', amount: 1200 },
  ]);
  assert.equal(ind.budget, 180000);
  assert.equal(ind.actualAtCut, 9600);
  assert.equal(ind.actual, 10300);
  assert.equal(ind.committed, 2000);
  // Setembro, outubro (zero) e novembro: (3000 + 0 + 6000) ÷ 3.
  assert.equal(ind.monthlyAverage, 3000);
  assert.equal(ind.monthlyBudget, 10071.23);
  assert.equal(ind.monthsRemaining, 6.7);
  close(ind.forecast, 9600 + 3000 * MONTHS_LEFT);
  close(ind.variance, 9600 + 3000 * MONTHS_LEFT - 180000);
  assert.equal(ind.lowBurn, true);
  assert.equal(report.packages.length, 0);
});

test('indiretos: a média começa no primeiro mês com realizado, nunca fica abaixo do contratado e, sem base, fica no orçado', () => {
  const run = (appropriations: CostAppropriation[]) =>
    costControlReport({ lob: indirectLob(), reading: reading([line(2, '03.001', 180000)], appropriations), today: TODAY }).indirect;

  // Primeiro realizado em novembro: a média é só de novembro, e o comprometido grande segura a tendência.
  const nov = run([appr('realizado', 2, '03.001', 6000, '2026-11-20'), appr('comprometido', 2, '03.001', 100000, '2027-01-10')]);
  assert.equal(nov.monthlyAverage, 6000);
  assert.equal(nov.forecast, 106000);
  // 6.000 por mês passa da metade do orçado por mês (10.071,23 ÷ 2).
  assert.equal(nov.lowBurn, false);

  // Realizado só no mês do corte: nenhum mês fechado entra na média, a tendência fica no orçado e não avisa.
  const first = run([appr('realizado', 2, '03.001', 6000, '2026-12-01')]);
  assert.equal(first.monthlyAverage, 0);
  assert.equal(first.forecast, 180000);
  assert.equal(first.lowBurn, false);

  // Obra andando sem nenhum indireto: os 3 meses entram com zero, a tendência é o contratado e avisa.
  const none = run([appr('comprometido', 2, '03.001', 5000, '2027-01-10')]);
  assert.equal(none.monthlyAverage, 0);
  assert.equal(none.forecast, 5000);
  assert.equal(none.lowBurn, true);

  // Média alta: a tendência passa do orçado.
  const high = run([
    appr('realizado', 2, '03.001', 30000, '2026-09-10'),
    appr('realizado', 2, '03.001', 30000, '2026-10-10'),
    appr('realizado', 2, '03.001', 30000, '2026-11-10'),
  ]);
  assert.equal(high.monthlyAverage, 30000);
  close(high.forecast, 90000 + 30000 * MONTHS_LEFT);
  assert.equal(high.lowBurn, false);
});

test('sem pacote e fora dos pacotes: o que a ligação não alcança e as linhas sem pacote ficam em blocos próprios', () => {
  const lob = lobOf({
    services: [service('A', 1)],
    costs: [link('UC1 01.001', 'A', 1), link('UC1 07.001', undefined, 1, 'Piscina'), link('UC1 08.001', 'apagado', 1)],
  });
  const report = costControlReport({
    lob,
    reading: reading(
      [line(1, '01.001', 1000), line(9, '01.001', 500, 'Item novo no Sienge'), line(1, '07.001', 300), line(1, '08.001', 50)],
      [
        appr('realizado', 9, '01.002', 80, '2026-12-01', { itemName: 'Item renumerado' }),
        appr('comprometido', 9, '01.001', 20, '2027-01-01'),
        appr('realizado', 1, '07.001', 400, '2026-12-01'),
      ],
    ),
    today: TODAY,
  });
  assert.equal(report.unlinked.budget, 500);
  assert.equal(report.unlinked.actual, 80);
  assert.equal(report.unlinked.committed, 20);
  assert.equal(report.unlinked.forecast, 500);
  assert.equal(report.unlinked.variance, 0);
  assert.deepEqual(
    report.unlinked.items.map(i => [i.code, i.description, i.budget, i.actual, i.committed]),
    [
      ['UC9 01.001', 'Item novo no Sienge', 500, 0, 20],
      ['UC9 01.002', 'Item renumerado', 0, 80, 0],
    ],
  );
  // Linha sem pacote e linha de um serviço que saiu da Linha de Balanço: fora dos pacotes.
  assert.equal(report.outside.budget, 350);
  assert.equal(report.outside.actual, 400);
  assert.equal(report.outside.forecast, 400);
  assert.equal(report.outside.variance, 50);
  assert.deepEqual(
    report.packages.map(p => p.serviceId),
    ['A'],
  );
});

test('totais: pacotes + indiretos + fora dos pacotes + sem pacote somam o total (sobra de arredondamento abaixo de 1 centavo por linha)', () => {
  const lob = indirectLob();
  lob.items.push(item('m1', 'a2', 30));
  lob.costs.push(link('UC1 01', 'S1', 1), link('UC1 01', 'S2', 1), link('UC1 01', 'S3', 1), link('UC1 02', undefined, 1));
  const report = costControlReport({
    lob,
    reading: reading(
      [line(1, '01', 1000), line(1, '02', 333.33), line(2, '03.001', 50000), line(5, '01', 77.77)],
      [
        appr('realizado', 1, '01', 100, '2026-11-01'),
        appr('realizado', 1, '01', 200.02, '2026-12-15'),
        appr('comprometido', 1, '01', 99.99, '2027-01-01'),
        appr('realizado', 1, '02', 10, '2026-11-01'),
        appr('realizado', 2, '03.001', 1234.56, '2026-10-01'),
        appr('realizado', 5, '01', 5, '2026-11-01'),
      ],
    ),
    today: TODAY,
  });
  const blocks = [...report.packages, report.indirect, report.outside, report.unlinked];
  for (const field of ['budget', 'actualAtCut', 'actual', 'committed', 'forecast', 'variance'] as const) {
    const total = blocks.reduce((s, b) => s + b[field], 0);
    assert.ok(Math.abs(report.totals[field] - total) <= 0.005 * blocks.length + 1e-9, `${field}: ${report.totals[field]} × ${total}`);
  }
  // O total sai da soma sem arredondar: bate com o Sienge, mesmo com o realizado de 100 repartido em três pacotes.
  assert.equal(report.totals.budget, 51411.1);
  assert.equal(report.totals.actual, 1549.58);
  assert.equal(report.totals.actualAtCut, 1349.56);
  assert.equal(report.totals.committed, 99.99);
  assert.equal(
    report.packages.reduce((s, p) => s + p.actualAtCut, 0),
    99.99,
  );
  close(report.totals.variance, report.totals.forecast - report.totals.budget);
  // Valor agregado e IDC só dos pacotes diretos: S1 100% e S2 30% medidos, S3 sem blocos.
  assert.equal(report.totals.earned, 433.33);
  assert.equal(report.totals.cpi, 4.3333);
});

test('sem leitura do Sienge: nenhum pacote, nada de dinheiro, mas a data de corte e o cronograma aparecem', () => {
  const report = costControlReport({ lob: indirectLob(), reading: null, today: TODAY });
  assert.equal(report.hasReading, false);
  assert.equal(report.readAt, null);
  assert.deepEqual(report.packages, []);
  assert.equal(report.cutDate, '2026-12-10');
  assert.equal(report.scheduleFinish, '2027-07-02');
  assert.deepEqual(report.totals, { budget: 0, actualAtCut: 0, actual: 0, committed: 0, earned: 0, cpi: null, forecast: 0, variance: 0 });
  assert.equal(report.indirect.budget, 0);
  assert.deepEqual(report.indirect.monthly, []);
  assert.equal(report.outside.forecast, 0);
  assert.equal(report.unlinked.forecast, 0);
  assert.equal(report.alertCount, 0);
  assert.equal(snapshotSummary(report, TODAY), null);
});

test('medição velha: 7 dias não avisa, 8 avisa', () => {
  const lob = lobOf({ measurements: [measurement('m1', 4, '2026-12-12')] });
  const seven = costControlReport({ lob, reading: null, today: '2026-12-19' });
  assert.equal(seven.measurementAgeDays, 7);
  assert.equal(seven.measurementStale, false);
  const eight = costControlReport({ lob, reading: null, today: '2026-12-20' });
  assert.equal(eight.measurementAgeDays, 8);
  assert.equal(eight.measurementStale, true);
});

test('detalhe do pacote: itens pelo código do Sienge e documentos somados pela fração do pacote, do maior ao menor', () => {
  const lob = lobOf({
    services: [service('A', 1), service('B', 2)],
    costs: [link('UC1 02.001', 'A', 1, 'Estrutura (ligação)'), link('UC1 03.001', 'A', 3), link('UC1 03.001', 'B', 1)],
  });
  const nf = { document: 'NFSE 184', creditor: 'Concreteira' };
  const report = costControlReport({
    lob,
    reading: reading(
      [line(1, '02.001.001', 400, 'Forma'), line(1, '02.001.002', 600, 'Concreto'), line(1, '03.001', 800)],
      [
        appr('realizado', 1, '02.001.002', 300, '2026-12-01', nf),
        appr('realizado', 1, '02.001.001', 100, '2026-12-01', nf),
        appr('realizado', 1, '03.001', 1000, '2026-12-02', { document: 'FAT 9', creditor: 'Elétrica' }),
        appr('comprometido', 1, '02.001', 50, '2027-01-01', { document: 'PCT TAU0030', creditor: 'Concreteira', itemName: 'Estrutura' }),
      ],
    ),
    today: TODAY,
  });
  const a = pkg(report, 'A');
  assert.deepEqual(
    a.items.map(i => [i.code, i.description, i.budget, i.actual, i.committed]),
    [
      // Mesmo orçado: primeiro o que tem mais realizado + comprometido.
      ['UC1 03.001', 'Orçamento 03.001', 600, 750, 0],
      ['UC1 02.001.002', 'Concreto', 600, 300, 0],
      ['UC1 02.001.001', 'Forma', 400, 100, 0],
      ['UC1 02.001', 'Estrutura', 0, 0, 50],
    ],
  );
  assert.deepEqual(
    a.documents.map(d => [d.kind, d.document, d.creditor, d.amount]),
    [
      ['realizado', 'FAT 9', 'Elétrica', 750],
      ['realizado', 'NFSE 184', 'Concreteira', 400],
      ['comprometido', 'PCT TAU0030', 'Concreteira', 50],
    ],
  );
  assert.deepEqual(
    pkg(report, 'B').documents.map(d => [d.document, d.amount]),
    [['FAT 9', 250]],
  );
});

test('pacotes: só os que têm dinheiro, na ordem da Linha de Balanço; marco sem dinheiro fica fora', () => {
  const lob = lobOf({
    services: [service('C', 3), service('A', 1), service('M', 2, { milestone: true }), service('B', 4)],
    activities: [act('m', 'M', '2026-12-01', 0), act('c', 'C', '2026-11-02', 10)],
    costs: [link('UC1 01', 'A', 1), link('UC1 02', 'C', 1), link('UC1 03', 'B', 1)],
  });
  const report = costControlReport({
    lob,
    reading: reading([line(1, '01', 100), line(1, '02', 100)], [appr('comprometido', 1, '03', 10, '2027-01-01')]),
    today: TODAY,
  });
  assert.deepEqual(
    report.packages.map(p => p.serviceId),
    ['A', 'C', 'B'],
  );
  assert.equal(pkg(report, 'C').measuredOpen, null);
});

test('foto semanal: resumo compacto do relatório', () => {
  const lob = measuredLob({ A: 50 }, [link('UC1 01', 'A', 1)]);
  const report = costControlReport({
    lob,
    reading: reading(
      [line(1, '01', 1000)],
      [appr('realizado', 1, '01', 400, '2026-12-01'), appr('comprometido', 1, '01', 100, '2027-01-01')],
    ),
    today: TODAY,
  });
  const summary = snapshotSummary(report, '2026-12-21');
  assert.deepEqual(summary, {
    takenOn: '2026-12-21',
    readAt: '2026-12-19T10:00:00.000-03:00',
    cutDate: '2026-12-10',
    measurementNumber: 1,
    totals: report.totals,
    packages: [{ serviceId: 'A', budget: 1000, actual: 400, committed: 100, measured: 0.5, forecast: 800 }],
    indirect: { budget: 0, actual: 0, committed: 0, forecast: 0 },
    overBudgetItems: 0,
  });
  assert.equal(report.totals.forecast, 800);
  assert.equal(report.totals.cpi, 1.25);
});
