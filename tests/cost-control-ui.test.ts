import { emptyBudgetTree } from '../src/domain/cost-budget-tree';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { CostControlReport, CostPackageRow } from '../src/domain/cost-control-types';
import {
  alertReasons,
  averageMonths,
  balanceThousands,
  chartMonthLabel,
  costNotices,
  directTotals,
  documentTag,
  hasUnlinked,
  itemsByForecast,
  monthChunks,
  monthlyPeriodLabel,
  moneyShort,
  monthsRangeLabel,
  nextWeeklyReading,
  percent,
  readLabel,
  refreshReleaseLabel,
  signedMoneyShort,
  signedThousands,
  summaryCards,
  thousands,
  trendBasis,
  weeklyReadingLabel,
} from '../src/modules/custos/cost-format';

/** Tela da aba 2.1, Controle de custos (19/12/2026): formato do dinheiro, rodapé "Diretos", rótulo da tendência,
 * horários da leitura, meses dos indiretos e avisos do topo. As contas do dinheiro têm o teste do domínio. */

const row = (over: Partial<CostPackageRow> = {}): CostPackageRow => ({
  serviceId: 's1',
  name: 'ESC - Escavação',
  color: '#b45309',
  budget: 2_300_000,
  actualAtCut: 1_129_000,
  actual: 1_253_000,
  committed: 595_000,
  measured: 0.792,
  measuredOpen: 0.821,
  earned: 1_821_600,
  cpi: 1.61,
  forecast: 1_425_505,
  variance: -874_495,
  rule: 'medido',
  alerts: [],
  items: [],
  documents: [],
  ...over,
});

const emptyBucket = { budget: 0, actualAtCut: 0, actual: 0, committed: 0, forecast: 0, variance: 0, items: [], documents: [] };
const report = (over: Partial<CostControlReport> = {}): CostControlReport => ({
  hasReading: true,
  readAt: '2026-12-19T15:51:00.000Z',
  cutDate: '2026-11-23',
  measurementNumber: 1,
  measurementAgeDays: 26,
  measurementStale: true,
  openMeasurementNumber: 2,
  openMeasurementDate: '2026-11-30',
  scheduleStart: '2025-09-01',
  scheduleFinish: '2029-05-08',
  totals: {
    budget: 79_330_000,
    actualAtCut: 4_690_000,
    actual: 5_040_000,
    committed: 13_640_000,
    earned: 4_200_000,
    cpi: 1.27,
    forecast: 70_530_000,
    variance: -8_800_000,
  },
  packages: [row()],
  indirect: { ...emptyBucket, monthly: [], monthlyAverage: 0, monthlyBudget: 0, monthsRemaining: 0, lowBurn: false },
  outside: emptyBucket,
  unlinked: emptyBucket,
  alertCount: 0,
  budgetTree: emptyBudgetTree(),
  ...over,
});

test('R$ mil das tabelas: sem casas, sinal de menos tipográfico e zero limpo', () => {
  assert.equal(thousands(2_413_400), '2.413');
  assert.equal(thousands(-231_000), '−231');
  assert.equal(thousands(400), '0');
  assert.equal(thousands(-400), '0');
  assert.equal(signedThousands(1_144_000), '+1.144');
  assert.equal(signedThousands(-905_404), '−905');
  assert.equal(signedThousands(120), '0');
});

test('cartões em R$ mi com duas casas, R$ mil abaixo de um milhão', () => {
  assert.equal(moneyShort(79_330_000), 'R$ 79,33 mi');
  assert.equal(moneyShort(595_000), 'R$ 595 mil');
  assert.equal(moneyShort(82_900), 'R$ 82,9 mil');
  assert.equal(moneyShort(999_600), 'R$ 1,00 mi');
  assert.equal(moneyShort(900), 'R$ 900');
  assert.equal(moneyShort(-8_800_000), '−R$ 8,80 mi');
  assert.equal(signedMoneyShort(1_144_000), '+R$ 1,14 mi');
  assert.equal(signedMoneyShort(-7_670_000), '−R$ 7,67 mi');
  assert.equal(signedMoneyShort(0), 'R$ 0');
});

test('% medido com uma casa, 0% e 100% sem casa', () => {
  assert.equal(percent(0.973), '97,3%');
  assert.equal(percent(0.01), '1,0%');
  assert.equal(percent(0), '0%');
  assert.equal(percent(0.9999), '100%');
});

test('rótulo da tendência: ÷ medido, real. + compr. ou orçado, conforme o que venceu', () => {
  assert.equal(trendBasis(row()), 'medido');
  assert.equal(trendBasis(row({ rule: 'concluido' })), 'contratado');
  assert.equal(trendBasis(row({ rule: 'sem-medicao', budget: 674_000, actual: 62_000, committed: 1_755_000 })), 'contratado');
  assert.equal(trendBasis(row({ rule: 'pouco-medido', budget: 1_009_000, actual: 25_000, committed: 969_000 })), 'orcado');
  // Medido 10% ou mais sem realizado até o corte cai no piso do pouco medido.
  assert.equal(trendBasis(row({ rule: 'medido-sem-realizado', budget: 500_000, actual: 0, committed: 100_000 })), 'orcado');
  assert.equal(trendBasis(row({ rule: 'medido-sem-realizado', budget: 500_000, actual: 0, committed: 600_000 })), 'contratado');
});

test('rodapé Diretos: soma dos pacotes, medido = agregado ÷ orçado, IDC dos diretos', () => {
  const totals = directTotals([
    row({ budget: 1000, earned: 500, actualAtCut: 400, actual: 450, committed: 100, forecast: 800, variance: -200 }),
    row({ serviceId: 's2', budget: 3000, earned: 0, actualAtCut: 0, actual: 10, committed: 0, forecast: 3000, variance: 0 }),
  ]);
  assert.equal(totals.count, 2);
  assert.equal(totals.budget, 4000);
  assert.equal(totals.earned, 500);
  assert.equal(totals.measured, 0.125);
  assert.equal(totals.cpi, 1.25);
  assert.equal(totals.forecast, 3800);
  assert.equal(totals.variance, -200);
  assert.equal(directTotals([]).cpi, null);
  assert.equal(directTotals([]).measured, 0);
});

test('próxima leitura automática: segunda às 7h de Brasília', () => {
  // Sábado, 19/12/2026, 12:51 em Brasília.
  assert.equal(nextWeeklyReading(new Date('2026-12-19T15:51:00Z')), '2026-12-21');
  // Segunda, 21/12, 06:30 em Brasília: ainda hoje.
  assert.equal(nextWeeklyReading(new Date('2026-12-21T09:30:00Z')), '2026-12-21');
  assert.equal(weeklyReadingLabel(new Date('2026-12-21T09:30:00Z'), '2026-12-21'), 'hoje, às 7h');
  // Segunda, 21/12, 07:10 em Brasília: a da semana que vem.
  assert.equal(nextWeeklyReading(new Date('2026-12-21T10:10:00Z')), '2026-12-28');
  assert.equal(weeklyReadingLabel(new Date('2026-12-19T15:51:00Z'), '2026-12-19'), 'segunda, 21/12, às 7h');
});

test('linha da leitura: hoje, ontem ou a data, e quando a nova leitura libera', () => {
  assert.equal(readLabel('2026-12-19T15:51:00.000Z', '2026-12-19'), 'hoje, 19/12/2026, às 12:51');
  assert.equal(readLabel('2026-12-18T10:02:00.000Z', '2026-12-19'), 'ontem, 18/12/2026, às 07:02');
  assert.equal(readLabel('2026-12-15T10:00:00.000Z', '2026-12-19'), 'em 15/12/2026, às 07:00');
  const now = Date.parse('2026-12-19T15:51:00Z');
  assert.equal(refreshReleaseLabel('2026-12-19T16:51:00.000Z', now, '2026-12-19'), 'às 13:51');
  assert.equal(refreshReleaseLabel('2026-12-20T03:30:00.000Z', now, '2026-12-19'), 'em 20/12, às 00:30');
  assert.equal(refreshReleaseLabel('2026-12-19T15:00:00.000Z', now, '2026-12-19'), null);
  assert.equal(refreshReleaseLabel(null, now, '2026-12-19'), null);
});

test('meses dos indiretos: a média usa os 3 fechados antes do corte, a partir do primeiro com gasto', () => {
  const monthly = [
    { month: '2026-07', amount: 174_000 },
    { month: '2026-08', amount: 94_000 },
    { month: '2026-09', amount: 138_000 },
    { month: '2026-10', amount: 113_000 },
    { month: '2026-11', amount: 87_000 },
  ];
  assert.deepEqual(averageMonths('2026-11-23', monthly, '2025-09-01'), ['2026-08', '2026-09', '2026-10']);
  assert.equal(monthsRangeLabel(['2026-08', '2026-09', '2026-10']), 'de ago a out/2026');
  assert.deepEqual(averageMonths('2026-08-10', monthly, '2025-09-01'), ['2026-07']);
  assert.equal(monthsRangeLabel(['2026-07']), 'de jul/2026');
  assert.deepEqual(averageMonths('2027-01-10', [{ month: '2026-11', amount: 10 }], null), ['2026-11', '2026-12']);
  assert.equal(monthsRangeLabel(['2026-11', '2026-12', '2027-01']), 'de nov/2026 a jan/2027');
  assert.deepEqual(averageMonths('2026-03-10', [], null), []);
});

test('gráfico dos indiretos: todos os meses, com o ano só fora do ano de hoje; PDF em linhas de 12', () => {
  const monthly = Array.from({ length: 16 }, (_, i) => {
    const index = 2025 * 12 + 8 + i;
    return { month: `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`, amount: 1000 * i };
  });
  assert.equal(monthlyPeriodLabel(monthly), 'set/2025 a dez/2026');
  assert.equal(chartMonthLabel('2025-09', '2026-12-19'), 'set/25');
  assert.equal(chartMonthLabel('2026-01', '2026-12-19'), 'jan');
  assert.deepEqual(
    monthChunks(monthly).map(chunk => chunk.length),
    [12, 4],
  );
  assert.equal(monthlyPeriodLabel([]), '');
});

test('Fora dos pacotes e Sem pacote: da maior tendência à menor', () => {
  const items = itemsByForecast([
    { code: 'UC2 06', description: 'Impostos', budget: 0, actual: 93_000, committed: 79_000 },
    { code: 'UC5 02', description: 'Concreto', budget: 0, actual: 0, committed: 2_232_000 },
    { code: 'UC5 20', description: 'Tecnologia', budget: 650_000, actual: 0, committed: 0 },
  ]);
  assert.deepEqual(
    items.map(i => i.code),
    ['UC5 02', 'UC5 20', 'UC2 06'],
  );
});

test('marca do documento: comprometido pelo saldo e realizado depois do corte', () => {
  assert.equal(documentTag({ kind: 'comprometido', date: '2026-06-16' }, '2026-11-23'), 'comprometido (saldo)');
  assert.equal(documentTag({ kind: 'realizado', date: '2026-12-07' }, '2026-11-23'), 'depois do corte');
  assert.equal(documentTag({ kind: 'realizado', date: '2026-11-23' }, '2026-11-23'), null);
  assert.equal(documentTag({ kind: 'realizado', date: '2026-12-07' }, null), null);
});

test('avisos do topo: medição velha, sem medição e ligação desatualizada', () => {
  const stale = costNotices(report());
  assert.deepEqual(
    stale.map(n => n.id),
    ['medicao-velha'],
  );
  assert.match(stale[0].title, /26 dias/);
  assert.match(stale[0].text, /Medição 1, de 23\/11\/2026\. A Medição 2 \(30\/11\) está aberta/);

  const none = costNotices(report({ cutDate: null, measurementNumber: null, measurementAgeDays: null, measurementStale: false }));
  assert.deepEqual(
    none.map(n => n.id),
    ['sem-medicao'],
  );

  // Ligação em dia: nada sem pacote, nenhum aviso vermelho.
  assert.equal(hasUnlinked(emptyBucket), false);
  assert.deepEqual(costNotices(report({ measurementStale: false })), []);

  const unlinked = costNotices(
    report({
      measurementStale: false,
      unlinked: {
        ...emptyBucket,
        budget: 23_970_000,
        actual: 134_000,
        committed: 2_669_000,
        items: [
          { code: 'UC5 02.001', description: 'a', budget: 23_000_000, actual: 0, committed: 2_232_000 },
          { code: 'UC5 02.002', description: 'b', budget: 970_000, actual: 0, committed: 0 },
          { code: 'UC2 06', description: 'c', budget: 0, actual: 134_000, committed: 437_000 },
        ],
      },
    }),
  );
  assert.deepEqual(
    unlinked.map(n => [n.id, n.tone]),
    [['ligacao', 'danger']],
  );
  assert.match(unlinked[0].text, /^R\$ 23,97 mi do orçamento atual e R\$ 2,80 mi de gasto do Sienge \(3 itens\)/);

  // Só gasto sem pacote (orçamento todo ligado) também acende o aviso.
  const spendOnly = costNotices(report({ measurementStale: false, unlinked: { ...emptyBucket, actual: 1_000, items: [] } }));
  assert.match(spendOnly[0].text, /^R\$ 1,0 mil de gasto do Sienge/);
});

test('cartões: realizado até o corte com o até hoje, desvio em verde quando economiza', () => {
  const cards = summaryCards(report({ alertCount: 5 }));
  assert.deepEqual(
    cards.map(c => c.label),
    ['Orçado', 'Realizado até o corte', 'Comprometido', 'IDC dos diretos', 'Tendência', 'Avisos'],
  );
  assert.equal(cards[0].value, 'R$ 79,33 mi');
  assert.equal(cards[1].hint, 'até hoje: R$ 5,04 mi');
  // Saldo do comprometido (20/12/2026): comprometido − realizado até hoje do total, não do corte (13,64 − 5,04).
  assert.equal(cards[2].value, 'R$ 13,64 mi');
  assert.equal(cards[2].hint, 'saldo do comprometido: R$ 8,60 mi');
  assert.equal(cards[3].value, '1,27');
  assert.equal(cards[3].valueTone, 'good');
  assert.equal(cards[4].hint, 'desvio −R$ 8,80 mi');
  assert.equal(cards[4].hintTone, 'good');
  assert.equal(cards[5].value, '5 pacotes');
  assert.equal(summaryCards(report({ cutDate: null }))[1].label, 'Realizado até hoje');
  // Realizado igual ou acima do comprometido: traço.
  const spent = (actual: number, committed: number) => summaryCards(report({ totals: { ...report().totals, actual, committed } }))[2].hint;
  assert.equal(spent(13_640_000, 13_640_000), 'saldo do comprometido: —');
  assert.equal(spent(20_000_000, 13_640_000), 'saldo do comprometido: —');
});

test('saldo do comprometido nas tabelas: cada linha e o total com os próprios números, não a soma das linhas', () => {
  const packages = [row({ actual: 100_000, committed: 400_000 }), row({ serviceId: 's2', actual: 900_000, committed: 200_000 })];
  assert.deepEqual(packages.map(balanceThousands), ['300', '—']);
  // Rodapé Diretos: 600 mil comprometido − 1.000 mil realizado dá traço, mesmo com 300 mil de saldo na primeira linha.
  assert.equal(balanceThousands(directTotals(packages)), '—');
  assert.equal(balanceThousands(directTotals([packages[0], row({ serviceId: 's3', actual: 50_000, committed: 20_000 })])), '270');
});

test('por que o aviso: saldo maior que o que falta cita o contrato', () => {
  const reasons = alertReasons(
    row({
      alerts: ['saldo-maior-que-falta', 'gasto-sem-medicao'],
      documents: [
        {
          kind: 'comprometido',
          document: 'PCT TAU0027',
          documentName: 'Previsão',
          creditor: 'Tecter',
          date: '2026-06-16',
          amount: 595_000,
        },
        { kind: 'realizado', document: 'FAT 720', documentName: 'Fatura', creditor: 'Tecter', date: '2026-08-04', amount: 174_000 },
      ],
    }),
    '2026-11-23',
  );
  assert.equal(reasons.length, 2);
  assert.match(reasons[0].text, /^Falta executar 20,8% do pacote, R\$ 478 mil pelo orçado/);
  // O saldo todo num contrato só: o texto cita ele.
  assert.match(reasons[0].text, /todo em PCT TAU0027, de Tecter\)/);
  // Com mais de um, cita o maior.
  const split = alertReasons(
    row({
      alerts: ['saldo-maior-que-falta'],
      committed: 700_000,
      documents: [
        {
          kind: 'comprometido',
          document: 'PCT TAU0027',
          documentName: 'Previsão',
          creditor: 'Tecter',
          date: '2026-06-16',
          amount: 595_000,
        },
        { kind: 'comprometido', document: 'PPC 12', documentName: 'Pedido', creditor: 'Rudipel', date: '2026-07-01', amount: 105_000 },
      ],
    }),
    '2026-11-23',
  );
  assert.match(split[0].text, /o maior é PCT TAU0027, de Tecter, com R\$ 595 mil/);
  assert.match(reasons[0].text, /folga de 5%/);
  assert.match(reasons[1].text, /medição de corte \(23\/11\/2026\)/);
});
