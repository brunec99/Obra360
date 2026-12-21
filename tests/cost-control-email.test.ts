import { costBudgetTree, emptyBudgetTree } from '../src/domain/cost-budget-tree';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { CostAppropriation, CostBucket, CostControlReport, CostPackageRow } from '../src/domain/cost-control-types';
import {
  brl,
  brlThousand,
  committedBalanceBrl,
  costControlEmail,
  costControlEmailKey,
  costControlLink,
  costEmailRecipients,
  COST_CONTROL_EMAIL_KIND,
  cpiText,
  overBudgetItems,
  signedBrl,
  topOverruns,
} from '../src/domain/cost-control-email';

/** E-mail de segunda-feira do Controle de custos (aba 2.1, 19/12/2026): o texto sai só dos números da tela. */

const bucket = (): CostBucket => ({
  budget: 0,
  actualAtCut: 0,
  actual: 0,
  committed: 0,
  forecast: 0,
  variance: 0,
  items: [],
  documents: [],
});
const pkg = (serviceId: string, name: string, budget: number, forecast: number): CostPackageRow => ({
  serviceId,
  name,
  color: '#000000',
  budget,
  actualAtCut: 0,
  actual: 0,
  committed: 0,
  measured: 0.5,
  measuredOpen: null,
  earned: budget / 2,
  cpi: 1,
  forecast,
  variance: Math.round((forecast - budget) * 100) / 100,
  rule: 'medido',
  alerts: [],
  items: [],
  documents: [],
});

function report(overrides: Partial<CostControlReport> = {}): CostControlReport {
  return {
    hasReading: true,
    readAt: '2026-12-21T10:05:00.000Z',
    cutDate: '2026-12-18',
    measurementNumber: 12,
    measurementAgeDays: 3,
    measurementStale: false,
    openMeasurementNumber: 2,
    openMeasurementDate: '2026-11-30',
    scheduleStart: '2025-08-01',
    scheduleFinish: '2028-06-30',
    totals: {
      budget: 40_000_000,
      actualAtCut: 5_000_000.4,
      actual: 5_044_981.18,
      committed: 13_635_082.9,
      earned: 4_800_000,
      cpi: 0.9612,
      forecast: 41_250_000.5,
      variance: 1_250_000.5,
    },
    packages: [
      pkg('a', 'Alvenaria', 1_000_000, 1_200_000),
      pkg('b', 'Estrutura <concreto>', 5_000_000, 5_900_000),
      pkg('c', 'Pintura', 800_000, 700_000),
      pkg('d', 'Fachada', 900_000, 950_000),
      pkg('e', 'Hidráulica', 600_000, 640_000),
      pkg('f', 'Elétrica', 700_000, 710_000),
      pkg('g', 'Impermeabilização', 300_000, 400_000),
    ],
    indirect: { ...bucket(), monthly: [], monthlyAverage: 0, monthlyBudget: 0, monthsRemaining: 0, lowBurn: false },
    outside: bucket(),
    unlinked: bucket(),
    alertCount: 2,
    budgetTree: emptyBudgetTree(),
    ...overrides,
  };
}

const base = { workId: 'obra-taua', workName: 'Tauá', takenOn: '2026-12-21', siteOrigin: 'https://obra360.example.com' };

test('reais inteiros, desvio com sinal e IDC com vírgula', () => {
  assert.equal(brl(13_635_082.9), 'R$ 13.635.083');
  assert.equal(brl(0), 'R$ 0');
  assert.equal(brl(-50_000), '−R$ 50.000');
  assert.equal(signedBrl(120_000), '+R$ 120.000');
  assert.equal(signedBrl(-50_000), '−R$ 50.000');
  assert.equal(signedBrl(0.2), 'R$ 0');
  assert.equal(cpiText(0.9612), '0,96');
  assert.equal(cpiText(null), '—');
});

test('saldo do comprometido em reais inteiros, com traço quando dá zero ou menos', () => {
  assert.equal(committedBalanceBrl({ committed: 13_635_082.9, actual: 5_044_981.18 }), 'R$ 8.590.102');
  assert.equal(committedBalanceBrl({ committed: 5_000, actual: 5_000 }), '—');
  assert.equal(committedBalanceBrl({ committed: 1_000, actual: 9_000 }), '—');
  const email = costControlEmail({
    ...base,
    report: report({ totals: { ...report().totals, committed: 1_000_000, actual: 5_044_981.18 } }),
  });
  assert.match(email.text, /- Saldo do comprometido: —\n/);
});

test('os 5 maiores estouros, só com tendência acima do orçado', () => {
  assert.deepEqual(
    topOverruns(report()).map(p => p.serviceId),
    ['b', 'a', 'g', 'd', 'e'],
  );
  assert.deepEqual(topOverruns(report({ packages: [pkg('c', 'Pintura', 800_000, 700_000)] })), []);
});

test('e-mail da obra: corte, totais, estouros, avisos e botão para a aba 2.1', () => {
  const email = costControlEmail({ ...base, report: report(), firstName: 'Bruno' });
  assert.equal(email.subject, 'Controle de custos · Tauá: tendência R$ 1.250.001 acima do orçado');
  assert.ok(email.html.startsWith('<!doctype html'));
  assert.match(email.text, /^Olá, Bruno\./);
  assert.match(email.text, /Data de corte: medição nº 12, de 18\/12\/2026\./);
  assert.match(email.text, /- Orçado: R\$ 40\.000\.000/);
  assert.match(email.text, /- Realizado até o corte: R\$ 5\.000\.000/);
  assert.match(email.text, /- Comprometido: R\$ 13\.635\.083/);
  // Saldo do comprometido (20/12/2026): comprometido − realizado até hoje (13.635.082,90 − 5.044.981,18).
  assert.match(email.text, /- Comprometido: R\$ 13\.635\.083\n- Saldo do comprometido: R\$ 8\.590\.102\n- Tendência/);
  assert.ok(email.text.includes('Saldo do comprometido = comprometido − realizado até hoje; "—" quando dá zero ou menos.'));
  assert.ok(email.html.includes('>Saldo do comprometido</td>') && email.html.includes('>R$ 8.590.102</td>'), 'linha nos totais do HTML');
  assert.match(email.text, /- Tendência: R\$ 41\.250\.001/);
  assert.match(email.text, /- Desvio \(tendência − orçado\): \+R\$ 1\.250\.001/);
  assert.match(email.text, /- IDC: 0,96/);
  assert.match(email.text, /Realizado até hoje: R\$ 5\.044\.981/);
  assert.match(email.text, /- Estrutura <concreto>: orçado R\$ 5\.000\.000, tendência R\$ 5\.900\.000 \(\+R\$ 900\.000\)/);
  assert.ok(!email.text.includes('Elétrica'), 'só os 5 maiores');
  assert.match(email.text, /2 pacotes com aviso/);
  assert.match(email.text, /Abrir o Controle de custos: https:\/\/obra360\.example\.com\/obras\/obra-taua\/custos/);
  assert.ok(email.html.includes('Estrutura &lt;concreto&gt;'), 'nome escapado no HTML');
  assert.ok(!email.html.includes('<concreto>'));
  assert.ok(!email.text.includes('ATENÇÃO'), 'medição em dia não avisa');
});

test('medição velha e obra sem medição fechada avisam', () => {
  const stale = costControlEmail({ ...base, report: report({ measurementAgeDays: 17, measurementStale: true }) });
  assert.match(stale.text, /ATENÇÃO: A última medição fechada tem 17 dias/);
  const none = costControlEmail({
    ...base,
    report: report({ cutDate: null, measurementNumber: null, measurementAgeDays: null, measurementStale: false }),
  });
  assert.match(none.text, /Data de corte: nenhuma medição fechada na Linha de Balanço\./);
  assert.match(none.text, /ATENÇÃO: Sem medição fechada/);
});

test('abaixo do orçado, sem estouro, sem aviso e sem endereço https', () => {
  const email = costControlEmail({
    ...base,
    siteOrigin: 'http://localhost:3000',
    report: report({
      totals: { ...report().totals, forecast: 39_000_000, variance: -1_000_000, actual: 5_000_000.4 },
      packages: [pkg('c', 'Pintura', 800_000, 700_000)],
      alertCount: 0,
    }),
  });
  assert.equal(email.subject, 'Controle de custos · Tauá: tendência R$ 1.000.000 abaixo do orçado');
  assert.match(email.text, /^Olá\./);
  assert.match(email.text, /Nenhum pacote com tendência acima do orçado\./);
  assert.match(email.text, /Nenhum pacote com aviso\./);
  assert.ok(!email.text.includes('Realizado até hoje'), 'igual ao do corte, não repete');
  assert.ok(!email.text.includes('Abrir o Controle de custos'));
  assert.ok(!email.html.includes('<a href'));
});

/** Árvore do orçamento com quatro itens acima do orçado (saldos −120 mil, −50 mil, −2,5 mil e −800) e um dentro. */
function overTree() {
  let bill = 0;
  const spend = (wbsCode: string, amount: number): CostAppropriation => ({
    kind: 'realizado',
    date: '2026-12-10',
    sheetId: 5,
    wbsCode,
    itemName: `Item ${wbsCode}`,
    amount,
    document: `NFSE ${++bill}`,
    documentType: 'NFSE',
    documentName: 'NOTA FISCAL DE SERVIÇO ELETRONICA',
    creditor: 'Empreiteira Alfa',
    billId: bill,
    installmentId: 1,
  });
  const budget = (wbsCode: string, description: string, amount: number) => ({
    sheetId: 5,
    wbsCode,
    code: `UC5 ${wbsCode}`,
    description,
    amount,
  });
  return costBudgetTree({
    reading: {
      account: 'dreamis',
      buildingId: 1,
      readAt: '2026-12-21T10:05:00.000Z',
      startDate: '2025-01-01',
      endDate: '2026-12-21',
      budget: [
        budget('01.001', 'Concreto', 1_000_000),
        budget('01.002', 'Aço', 100_000),
        budget('01.003', 'Forma', 10_000),
        budget('01.004', 'Pintura', 50_000),
      ],
      appropriations: [
        spend('01.001', 1_120_000),
        spend('01.002', 150_000),
        spend('01.003', 12_500),
        spend('01.004', 10_000),
        spend('02.001', 800),
      ],
    },
    cutDate: '2026-12-18',
    workPhysical: null,
    routing: () => ({ link: { kind: 'sem-pacote', packages: [], count: 0 }, physical: null }),
  });
}

test('itens do orçamento acima do orçado: a contagem e os 3 piores pelo saldo, em R$ mil (V1.40.1)', () => {
  assert.equal(brlThousand(-120_000), '−R$ 120 mil');
  assert.equal(brlThousand(-1_234_567), '−R$ 1.235 mil');
  assert.equal(brlThousand(-2_500), '−R$ 2,5 mil');
  assert.equal(brlThousand(-20), 'R$ 0,0 mil');
  const tree = overTree();
  assert.equal(tree.overBudgetItems, 4);
  const withTree = report({ budgetTree: tree });
  assert.deepEqual(
    overBudgetItems(withTree).map(node => node.code),
    ['UC5 01.001', 'UC5 01.002', 'UC5 01.003'],
  );
  const email = costControlEmail({ ...base, report: withTree });
  assert.match(email.text, /4 itens do orçamento acima do orçado \(realizado \+ comprometido passa do orçado com 5% de folga\)/);
  assert.match(
    email.text,
    /- UC5 01\.001 Concreto: saldo −R\$ 120 mil\n- UC5 01\.002 Aço: saldo −R\$ 50 mil\n- UC5 01\.003 Forma: saldo −R\$ 2,5 mil/,
  );
  assert.ok(!email.text.includes('UC5 02.001'), 'só os 3 piores');
  assert.ok(email.html.includes('4 itens do orçamento acima do orçado') && email.html.includes('UC5 01.001 Concreto: saldo −R$ 120 mil'));
  // Nenhum acima do orçado (ou leitura sem a árvore): a linha não sai.
  const none = costControlEmail({ ...base, report: report() });
  assert.ok(!none.text.includes('acima do orçado ('), none.text);
  assert.ok(!none.text.includes('itens do orçamento'), none.text);
});

test('link só com https e chave por segunda-feira, obra e pessoa', () => {
  assert.equal(costControlLink('https://site.example/', 'a b'), 'https://site.example/obras/a%20b/custos');
  assert.equal(costControlLink('http://site.example', 'x'), undefined);
  assert.equal(costControlLink(undefined, 'x'), undefined);
  assert.equal(costControlLink('não é endereço', 'x'), undefined);
  assert.equal(costControlEmailKey('2026-12-21', 'w1', 'u1'), 'obra360.controle_custos:2026-12-21:w1:u1');
  assert.match(COST_CONTROL_EMAIL_KIND, /^obra360\.[a-z0-9_]+$/);
});

test('recebe o admin e quem tem o módulo custos, desde que tenha a obra', () => {
  const people = [
    { id: '3', name: 'Carla', role: 'manager', workIds: ['w1'], modules: ['custos'] },
    { id: '1', name: 'Ana', role: 'admin', workIds: ['w1', 'w2'], modules: [] },
    { id: '2', name: 'Bruno', role: 'planner', workIds: ['w1'], modules: ['estoque'] },
    { id: '4', name: 'Davi', role: 'manager', workIds: ['w2'], modules: ['custos'] },
    { id: '1', name: 'Ana', role: 'admin', workIds: ['w1', 'w2'], modules: ['custos'] },
  ];
  assert.deepEqual(
    costEmailRecipients(people, 'w1').map(p => p.id),
    ['1', '3'],
  );
  assert.deepEqual(
    costEmailRecipients(people, 'w2').map(p => p.id),
    ['1', '4'],
  );
});
