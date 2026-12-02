import assert from 'node:assert/strict';
import test from 'node:test';
import type { LobCostItem } from '../src/domain/lob';
import {
  planPrevisionCosts,
  previsionBudgetCode,
  previsionCostChanges,
  previsionShares,
  previsionSheetOf,
  PREVISION_ZERO_DESCRIPTION,
  sharesForCode,
  splitCents,
  zeroCostPackages,
  type PrevisionBudget,
} from '../src/domain/lob-prevision-costs';

const cost = (id: string, code: string | undefined, amount: number, serviceId?: string, orderIndex = 0): LobCostItem => ({
  id,
  workId: 'w',
  ...(serviceId ? { serviceId } : {}),
  ...(code ? { code } : {}),
  description: `Item ${id}`,
  amount,
  orderIndex,
  createdBy: 'u',
  createdAt: '2026-12-02T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
});

const SERVICES = [
  { id: 's-con', name: 'CON - Contenção' },
  { id: 's-est', name: 'EST - Estrutura de concreto' },
  { id: 's-alv', name: 'ALV - Alvenaria' },
];

// Duas planilhas, como no Atmos: Edificação (7) com item ligado inteiro numa atividade, item espalhado
// por duas e grupo distribuído pelos filhos; Instalações provisórias (3) rateada por todas, com 2% que
// o Prevision não distribui.
const BUDGET: PrevisionBudget = {
  reports: [
    {
      id: 'r7',
      name: '7 - Edificação',
      items: [
        { id: 'a', code: '01', description: 'INFRA', totalCost: 1000 },
        { id: 'b', code: '01.02', description: 'ESTACAS CONTENÇÃO', totalCost: 1000 },
        { id: 'c', code: '02', description: 'SUPRAESTRUTURA', totalCost: 300 },
        { id: 'd', code: '03', description: 'ALVENARIA', totalCost: 500 },
        { id: 'e', code: '03.01', description: 'VEDAÇÃO', totalCost: 400 },
        { id: 'f', code: '03.02', description: 'ENCUNHAMENTO', totalCost: 100 },
      ],
    },
    { id: 'r3', name: '3 - Instalações provisórias e consumo', items: [{ id: 'g', code: '01', description: 'CANTEIRO', totalCost: 98 }] },
    { id: 'rx', name: 'Planilha sem número', items: [{ id: 'h', code: '01', description: '?', totalCost: 1 }] },
  ],
  weights: [
    { serviceName: 'CON - Contenção', itemId: 'b', percentage: 1 },
    { serviceName: 'EST - Estrutura de concreto', itemId: 'c', percentage: 0.25 },
    { serviceName: 'EST - Estrutura de concreto', itemId: 'c', percentage: 0.25 },
    { serviceName: 'ALV - Alvenaria', itemId: 'c', percentage: 0.5 },
    { serviceName: 'ALV - Alvenaria', itemId: 'e', percentage: 1 },
    { serviceName: 'CON - Contenção', itemId: 'g', percentage: 0.49 },
    { serviceName: 'alv -  alvenaria', itemId: 'g', percentage: 0.49 },
    { serviceName: 'FOR - Forro', itemId: 'g', percentage: 0.01 },
    { serviceName: 'CON - Contenção', itemId: 'h', percentage: 1 },
  ],
  activityCosts: [],
};

test('código do Prevision no formato do Sienge e unidade construtiva pelo nome da planilha', () => {
  assert.equal(previsionBudgetCode(7, '07.08.01'), 'UC7 07.008.001');
  assert.equal(previsionBudgetCode(3, '1'), 'UC3 01');
  assert.equal(previsionBudgetCode(1, '01.02.00.01'), 'UC1 01.002.000.001');
  assert.equal(previsionSheetOf('7 - Edificação'), 7);
  assert.equal(previsionSheetOf('UC 3 - INSTALAÇÕES PROVISÓRIAS E CONSUMOS'), 3);
  assert.equal(previsionSheetOf('Orçamento'), null);
});

test('repartição em centavos pelo maior resto fecha o valor', () => {
  assert.deepEqual(splitCents(100, [1, 1, 1]), [33.34, 33.33, 33.33]);
  assert.deepEqual(splitCents(0.05, [0.5, 0.5]), [0.03, 0.02]);
  assert.deepEqual(splitCents(10, [0, 0]), [5, 5]);
  assert.deepEqual(splitCents(1.005, [1]), [1.01]);
  assert.deepEqual(splitCents(10, []), []);
  const parts = splitCents(1234567.89, [0.31, 0.17, 0.52]);
  assert.equal(Math.round(parts.reduce((s, v) => s + v, 0) * 100), 123456789);
});

test('frações por pacote: casa o serviço pelo nome (sem caixa e espaços) e separa o que não casou', () => {
  const shares = previsionShares(BUDGET, SERVICES);
  assert.deepEqual(shares.missingServices, ['FOR - Forro']);
  assert.deepEqual(shares.unknownReports, ['Planilha sem número']);
  assert.deepEqual(
    [...shares.byCode.get('UC7 02')!],
    [
      ['s-est', 0.5],
      ['s-alv', 0.5],
    ],
  );
  assert.deepEqual(
    [...shares.byCode.get('UC3 01')!],
    [
      ['s-con', 0.49],
      ['s-alv', 0.49],
    ],
  );
  // Item do Sienge abaixo de um item distribuído herda as frações dele.
  assert.deepEqual([...sharesForCode('UC7 01.002.001', shares)!], [['s-con', 1]]);
  // Grupo cujo filho distribuído é só uma parte: 400 de 500 vão para a alvenaria.
  assert.deepEqual([...sharesForCode('UC7 03', shares)!], [['s-alv', 0.8]]);
  // Item que o Prevision não distribui.
  assert.equal(sharesForCode('UC7 01.001.001', shares), null);
  assert.equal(sharesForCode('UC1 01.001.001', shares), null);
});

test('plano: reparte os itens do Sienge distribuídos, deixa o resto como está e soma por pacote', () => {
  const shares = previsionShares(BUDGET, SERVICES);
  const costs = [
    cost('i1', 'UC7 01.002.001', 600, undefined, 0),
    cost('i2', 'UC7 01.002.002', 400, 's-est', 1),
    cost('i3', 'UC7 02.001.001', 301, undefined, 2),
    cost('i4', 'UC3 01.001.001', 100, undefined, 3),
    cost('i5', 'UC1 01.001.001', 50, undefined, 4),
    cost('i6', undefined, 10, 's-alv', 5),
    cost('i7', '01.02', 20, undefined, 6),
  ];
  const plan = planPrevisionCosts(costs, shares);
  assert.deepEqual(
    plan.apportioned.map(a => [a.code, a.parts]),
    [
      ['UC7 01.002.001', [{ serviceId: 's-con', amount: 600 }]],
      // Apropriação feita à mão em item que o Prevision distribui é substituída.
      ['UC7 01.002.002', [{ serviceId: 's-con', amount: 400 }]],
      [
        'UC7 02.001.001',
        [
          { serviceId: 's-est', amount: 150.5 },
          { serviceId: 's-alv', amount: 150.5 },
        ],
      ],
      ['UC3 01.001.001', [{ serviceId: 's-con', amount: 49 }, { serviceId: 's-alv', amount: 49 }, { amount: 2 }]],
    ],
  );
  assert.deepEqual(
    plan.untouched.map(c => c.id),
    ['i5', 'i6', 'i7'],
  );
  assert.equal(plan.toPackages, 1399);
  assert.deepEqual(
    [...plan.byPackage],
    [
      ['s-con', 1049],
      ['s-est', 150.5],
      ['s-alv', 199.5],
    ],
  );
});

test('gravação: a maior parte fica na linha de hoje, as outras são criadas; rodar de novo não grava nada', () => {
  const shares = previsionShares(BUDGET, SERVICES);
  const costs = [cost('i3', 'UC7 02.001.001', 301, undefined, 0), cost('i4', 'UC3 01.001.001', 100, undefined, 1)];
  let n = 0;
  const changes = previsionCostChanges(planPrevisionCosts(costs, shares), () => `novo-${++n}`);
  assert.deepEqual(changes.remove, []);
  assert.deepEqual(
    changes.upsert.map(u => [u.id, u.serviceId, u.code, u.amount]),
    [
      ['i3', 's-est', 'UC7 02.001.001', 150.5],
      ['novo-1', 's-alv', 'UC7 02.001.001', 150.5],
      ['i4', 's-con', 'UC3 01.001.001', 49],
      ['novo-2', 's-alv', 'UC3 01.001.001', 49],
      ['novo-3', null, 'UC3 01.001.001', 2],
    ],
  );
  // O resultado gravado, lido de volta, já está nos pesos: nada a gravar.
  const saved = changes.upsert.map((u, index) => ({
    ...cost(u.id, u.code ?? undefined, u.amount, u.serviceId ?? undefined, index),
    description: u.description,
  }));
  const again = previsionCostChanges(planPrevisionCosts(saved, shares), () => 'nunca');
  assert.deepEqual(again, { upsert: [], remove: [] });
  // Peso que mudou no Prevision: as linhas de mesmo código são somadas e repartidas de novo; a que
  // sobra é apagada.
  const moved = previsionShares({ ...BUDGET, weights: [{ serviceName: 'ALV - Alvenaria', itemId: 'c', percentage: 1 }] }, SERVICES);
  const regrouped = previsionCostChanges(planPrevisionCosts(saved, moved), () => 'nunca');
  assert.deepEqual(
    regrouped.upsert.map(u => [u.id, u.serviceId, u.amount]),
    [['i3', 's-alv', 301]],
  );
  assert.deepEqual(regrouped.remove, ['novo-1']);
});

test('pacote com blocos que o Prevision deixa sem custo ganha item de R$ 0, uma vez só', () => {
  const shares = previsionShares(BUDGET, [...SERVICES, { id: 's-grua', name: 'EQP - GRUA' }, { id: 's-man', name: 'Manual' }]);
  const costs = [cost('i1', 'UC7 01.002.001', 600), cost('m1', undefined, 5, 's-man', 1)];
  const plan = planPrevisionCosts(costs, shares);
  // s-est e s-alv sem parte nesta obra; s-grua sem item ligado; s-man já tem item digitado.
  const zero = zeroCostPackages(plan, ['s-con', 's-grua', 's-grua', 's-man', 's-alv']);
  assert.deepEqual(zero, ['s-grua', 's-alv']);
  let n = 0;
  const changes = previsionCostChanges(plan, () => `z-${++n}`, zero);
  assert.deepEqual(
    changes.upsert.filter(u => u.amount === 0).map(u => [u.id, u.serviceId, u.code, u.description]),
    [
      ['z-1', 's-grua', null, PREVISION_ZERO_DESCRIPTION],
      ['z-2', 's-alv', null, PREVISION_ZERO_DESCRIPTION],
    ],
  );
  const saved = [...costs.filter(c => c.id !== 'i1'), cost('i1', 'UC7 01.002.001', 600, 's-con'), cost('z-1', undefined, 0, 's-grua', 2)];
  assert.deepEqual(zeroCostPackages(planPrevisionCosts(saved, shares), ['s-con', 's-grua', 's-man']), []);
});
