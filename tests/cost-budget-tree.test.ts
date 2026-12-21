import test from 'node:test';
import assert from 'node:assert/strict';
import { committedBalance, overBudgetItemNodes } from '../src/domain/cost-budget-tree';
import { costControlReport } from '../src/domain/cost-control';
import type { CostAppropriation, CostBudgetLine, CostBudgetNode, CostReading } from '../src/domain/cost-control-types';
import {
  emptyLobData,
  type LobActivity,
  type LobCostItem,
  type LobData,
  type LobMeasurement,
  type LobMeasurementItem,
  type LobService,
} from '../src/domain/lob';
import { normalizeSheetItems } from '../src/domain/sienge-budget';
import {
  budgetPrintRows,
  filterBudgetTree,
  gapText,
  gapTone,
  keysToLevel,
  linkLabel,
  nodeLabel,
  NO_FILTER,
  parseCostView,
  visibleRows,
} from '../src/modules/custos/budget-format';

/** Visão "Por linha do orçamento" da aba 2.1 (V1.40.1, 19/12/2026): a árvore da EAP do orçamento com orçado,
 * realizado, comprometido, saldo, % físico, % financeiro, diferença e tendência por linha, e os filtros da tela. */

const NOW = '2026-12-19T12:00:00.000Z';
const W = 'obra-1';
const TODAY = '2026-12-19';

const service = (id: string, orderIndex: number): LobService => ({
  id,
  workId: W,
  name: `Pacote ${id}`,
  color: '#1a719f',
  orderIndex,
  createdAt: NOW,
  updatedAt: NOW,
});
const act = (id: string, serviceId: string): LobActivity => ({
  id,
  workId: W,
  serviceId,
  localId: `l-${id}`,
  start: '2026-11-02',
  durationDays: 10,
  createdAt: NOW,
  updatedAt: NOW,
});
const measurement = (date: string): LobMeasurement => ({
  id: 'm1',
  workId: W,
  number: 1,
  date,
  status: 'closed',
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
const mItem = (activityId: string, value: number): LobMeasurementItem => ({
  id: `m1-${activityId}`,
  measurementId: 'm1',
  workId: W,
  activityId,
  value,
  previousValue: 0,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
let seq = 0;
const link = (code: string, serviceId: string | undefined, amount: number): LobCostItem => ({
  id: `c${++seq}`,
  workId: W,
  ...(serviceId ? { serviceId } : {}),
  code,
  description: 'Item da ligação',
  amount,
  orderIndex: seq,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
const line = (sheetId: number, wbsCode: string, amount: number, description = `Item ${wbsCode}`): CostBudgetLine => ({
  sheetId,
  wbsCode,
  code: `UC${sheetId} ${wbsCode}`,
  description,
  amount,
});
let bill = 0;
const appr = (kind: CostAppropriation['kind'], sheetId: number, wbsCode: string, amount: number, date: string): CostAppropriation => ({
  kind,
  date,
  sheetId,
  wbsCode,
  itemName: `Apropriação ${wbsCode}`,
  amount,
  document: kind === 'realizado' ? `NFSE ${++bill}` : `PCT ${++bill}`,
  documentType: kind === 'realizado' ? 'NFSE' : 'PCT',
  documentName: 'Documento',
  creditor: 'Empreiteira',
  billId: bill,
  installmentId: 1,
});

/** Um pacote por id, cada um com um bloco medido `percent` na medição fechada de 10/12 (sem medição: `cut` nulo). */
function lob(percents: Record<string, number>, costs: LobCostItem[], cut: string | null = '2026-12-10'): LobData {
  const ids = Object.keys(percents);
  return {
    ...emptyLobData(),
    services: ids.map((id, i) => service(id, i)),
    activities: ids.map(id => act(`a-${id}`, id)),
    measurements: cut ? [measurement(cut)] : [],
    items: cut ? ids.map(id => mItem(`a-${id}`, percents[id])) : [],
    costs,
  };
}
const reading = (budget: CostBudgetLine[], appropriations: CostAppropriation[], names = true): CostReading => ({
  account: 'dreamis',
  buildingId: 1,
  readAt: '2026-12-19T10:00:00.000-03:00',
  startDate: '2025-01-01',
  endDate: TODAY,
  budget,
  appropriations,
  ...(names
    ? {
        sheets: [
          { id: 1, description: 'INFRAESTRUTURA' },
          { id: 2, description: 'EDIFICAÇÃO' },
        ],
        groups: [
          { sheetId: 1, wbsCode: '01', description: 'FUNDAÇÕES' },
          { sheetId: 1, wbsCode: '01.001', description: 'ESTACAS' },
          { sheetId: 1, wbsCode: '02', description: 'CONTENÇÃO' },
          { sheetId: 2, wbsCode: '01', description: 'SUPRAESTRUTURA' },
        ],
      }
    : {}),
});

const find = (nodes: readonly CostBudgetNode[], key: string): CostBudgetNode => {
  for (const node of nodes) {
    if (node.key === key) return node;
    const hit = node.children ? findOrNull(node.children, key) : null;
    if (hit) return hit;
  }
  assert.fail(`linha ${key} na árvore`);
};
function findOrNull(nodes: readonly CostBudgetNode[], key: string): CostBudgetNode | null {
  try {
    return find(nodes, key);
  } catch {
    return null;
  }
}
const close = (actual: number | null, expected: number, message = '') =>
  assert.ok(actual !== null && Math.abs(actual - expected) < 1e-6, `${message} ${actual} ≠ ${expected}`);

/** A obra do exemplo: A (50% medido) recebe 01.001.001, B (20%) recebe 01.001.002, 02.001 não está na ligação e o item
 * da UC2 está numa linha da ligação sem pacote. */
function sample() {
  const costs = [link('UC1 01.001.001', 'A', 1000), link('UC1 01.001.002', 'B', 500), link('UC2 01.001', undefined, 200)];
  return costControlReport({
    lob: lob({ A: 50, B: 20 }, costs),
    reading: reading(
      [
        line(1, '01.001.001', 1000, 'Estaca hélice'),
        line(1, '01.001.002', 500, 'Bloco'),
        line(1, '02.001', 300, 'Cortina'),
        line(2, '01.001', 200, 'Laje'),
      ],
      [
        appr('realizado', 1, '01.001.001', 400, '2026-12-01'),
        appr('realizado', 1, '01.001.001', 100, '2026-12-15'),
        appr('comprometido', 1, '01.001.001', 700, '2027-01-10'),
        // Item com orçado zero: entra no lugar dele, embaixo de 01.001.
        appr('realizado', 1, '01.001.003', 50, '2026-12-05'),
        // Unidade construtiva fora do orçamento.
        appr('realizado', 9, '01.001', 30, '2026-12-02'),
      ],
    ),
    today: TODAY,
  });
}

test('árvore: unidades, grupos com nome e itens na ordem da EAP, com "Sem linha no orçamento" no fim', () => {
  const tree = sample().budgetTree;
  assert.equal(tree.named, true);
  assert.deepEqual(
    tree.nodes.map(n => [n.key, n.kind, n.level, n.description]),
    [
      ['UC1', 'unidade', 0, 'INFRAESTRUTURA'],
      ['UC2', 'unidade', 0, 'EDIFICAÇÃO'],
      ['sem-linha', 'sem-linha', 0, 'Sem linha no orçamento'],
    ],
  );
  const uc1 = tree.nodes[0];
  assert.deepEqual(
    uc1.children!.map(n => [n.key, n.description]),
    [
      ['UC1 01', 'FUNDAÇÕES'],
      ['UC1 02', 'CONTENÇÃO'],
    ],
  );
  const estacas = find(tree.nodes, 'UC1 01.001');
  assert.equal(estacas.level, 2);
  assert.deepEqual(
    estacas.children!.map(n => n.key),
    ['item:UC1 01.001.001', 'item:UC1 01.001.002', 'item:UC1 01.001.003'],
  );
  assert.equal(find(tree.nodes, 'item:UC1 01.001.001').level, 3);
  // Na UC2 não há grupo "01.001": o item fica embaixo do "01" que o Sienge tem.
  assert.deepEqual(
    find(tree.nodes, 'UC2 01').children!.map(n => n.key),
    ['item:UC2 01.001'],
  );
  assert.deepEqual(
    tree.nodes[2].children!.map(n => [n.key, n.level, n.actual]),
    [['item:UC9 01.001', 1, 30]],
  );
  assert.equal(tree.itemCount, 6);
});

test('item: realizado até hoje, saldo, % físico pelo pacote, % financeiro até o corte, diferença e tendência', () => {
  const tree = sample().budgetTree;
  const estaca = find(tree.nodes, 'item:UC1 01.001.001');
  assert.equal(estaca.description, 'Estaca hélice');
  assert.equal(estaca.budget, 1000);
  assert.equal(estaca.actual, 500);
  assert.equal(estaca.actualAtCut, 400);
  assert.equal(estaca.committed, 700);
  assert.equal(estaca.balance, -200);
  close(estaca.physical, 0.5);
  close(estaca.financial, 0.4);
  close(estaca.gap, -0.1);
  // Medido 10% ou mais: realizado até o corte ÷ % físico.
  assert.equal(estaca.rule, 'medido');
  assert.equal(estaca.forecast, 800);
  assert.equal(estaca.variance, -200);
  // 500 + 700 passa de 1000 × 1,05.
  assert.equal(estaca.overBudget, true);
  assert.deepEqual(estaca.link, { kind: 'pacote', packages: [{ serviceId: 'A', name: 'Pacote A', color: '#1a719f' }], count: 1 });
  assert.deepEqual(
    estaca.documents!.map(d => [d.kind, d.amount]),
    [
      ['comprometido', 700],
      ['realizado', 400],
      ['realizado', 100],
    ],
  );

  const bloco = find(tree.nodes, 'item:UC1 01.001.002');
  close(bloco.physical, 0.2);
  assert.equal(bloco.financial, 0);
  close(bloco.gap, -0.2);
  // Medido sem nada realizado até o corte: o maior entre orçado e realizado + comprometido.
  assert.equal(bloco.rule, 'medido-sem-realizado');
  assert.equal(bloco.forecast, 500);
  assert.equal(bloco.overBudget, false);

  // Orçado zero com lançamento: no lugar dele, sem % financeiro, acima do orçado.
  const zero = find(tree.nodes, 'item:UC1 01.001.003');
  assert.equal(zero.budget, 0);
  assert.equal(zero.description, 'Apropriação 01.001.003');
  assert.equal(zero.financial, null);
  assert.equal(zero.gap, null);
  assert.equal(zero.overBudget, true);
  assert.equal(zero.balance, -50);

  // Fora da ligação e linha da ligação sem pacote: sem % físico, tendência pelo maior entre orçado e contratado.
  const cortina = find(tree.nodes, 'item:UC1 02.001');
  assert.equal(cortina.link!.kind, 'sem-pacote');
  assert.equal(cortina.physical, null);
  assert.equal(cortina.rule, 'sem-medicao');
  assert.equal(cortina.forecast, 300);
  assert.equal(find(tree.nodes, 'item:UC2 01.001').link!.kind, 'fora');
});

test('grupos e total: somas, % físico pesado pelo orçado dos itens medidos e o total igual aos cartões', () => {
  const report = sample();
  const tree = report.budgetTree;
  const estacas = find(tree.nodes, 'UC1 01.001');
  assert.equal(estacas.budget, 1500);
  assert.equal(estacas.actual, 550);
  assert.equal(estacas.committed, 700);
  // (1000 × 50% + 500 × 20%) ÷ 1500; o item de orçado zero não pesa.
  close(estacas.physical, 0.4);
  close(estacas.financial, 450 / 1500);
  close(estacas.gap, 0.3 - 0.4);
  assert.equal(estacas.forecast, 800 + 500 + 50);
  assert.equal(estacas.overBudget, false);
  // A unidade inclui a cortina sem % físico: o % físico segue o dos itens medidos.
  close(tree.nodes[0].physical, 0.4);
  assert.equal(tree.nodes[0].budget, 1800);

  assert.equal(tree.total.key, 'total');
  assert.equal(tree.total.children, undefined);
  assert.equal(tree.total.budget, report.totals.budget);
  assert.equal(tree.total.actual, report.totals.actual);
  assert.equal(tree.total.committed, report.totals.committed);
  assert.equal(tree.total.budget, 2000);
  assert.equal(tree.total.actual, 580);
  assert.equal(tree.overBudgetItems, 3);
  assert.deepEqual(
    overBudgetItemNodes(tree.nodes).map(n => n.key),
    ['item:UC1 01.001.001', 'item:UC1 01.001.003', 'item:UC9 01.001'],
  );
  // O avanço físico da obra: agregado ÷ orçado dos pacotes diretos.
  close(tree.workPhysical, (1000 * 0.5 + 500 * 0.2) / 1500);

  // Saldo do comprometido (20/12/2026): cada linha com os próprios números. Estaca 700 − 500; o item de orçado zero só
  // tem realizado (traço); o grupo 700 − 550 e o total 700 − 580, abaixo dos 200 da estaca: o total não soma as linhas.
  assert.equal(committedBalance(find(tree.nodes, 'item:UC1 01.001.001')), 200);
  assert.equal(committedBalance(find(tree.nodes, 'item:UC1 01.001.003')), null);
  assert.equal(committedBalance(estacas), 150);
  assert.equal(committedBalance(tree.total), 120);
  assert.equal(committedBalance(tree.nodes[1]), null, 'a UC2 não tem lançamento');
});

test('indireto: rótulo com o número de pacotes e o % físico = avanço físico da obra', () => {
  const ten = Array.from({ length: 10 }, (_, i) => `S${i + 1}`);
  const percents: Record<string, number> = { D: 40, ...Object.fromEntries(ten.map(s => [s, 90])) };
  const report = costControlReport({
    lob: lob(percents, [link('UC1 01', 'D', 1000), ...ten.map(s => link('UC1 05', s, 10))]),
    reading: reading([line(1, '01', 1000), line(1, '05', 1000)], [appr('realizado', 1, '05', 200, '2026-12-01')], false),
    today: TODAY,
  });
  const tree = report.budgetTree;
  // Só o pacote D é direto: o avanço da obra é o dele.
  close(tree.workPhysical, 0.4);
  const indireto = find(tree.nodes, 'item:UC1 05');
  assert.deepEqual(indireto.link, { kind: 'indireto', packages: [], count: 10 });
  close(indireto.physical, 0.4);
  assert.equal(indireto.rule, 'medido');
  assert.equal(indireto.forecast, 500);
  assert.equal(linkLabel(indireto.link), 'Indireto (10 pacotes)');
});

test('leitura de antes da V1.40.1: grupos pelo código, sem nome, e a unidade como "Unidade construtiva N"', () => {
  const report = costControlReport({
    lob: lob({ A: 50 }, [link('UC1 01.001.001', 'A', 1000)]),
    reading: reading([line(1, '01.001.001', 1000), line(1, '01.002', 200)], [], false),
    today: TODAY,
  });
  const tree = report.budgetTree;
  assert.equal(tree.named, false);
  assert.equal(tree.nodes[0].description, 'Unidade construtiva 1');
  assert.deepEqual(
    tree.nodes[0].children!.map(n => [n.key, n.description]),
    [['UC1 01', '']],
  );
  assert.deepEqual(
    find(tree.nodes, 'UC1 01').children!.map(n => n.key),
    ['UC1 01.001', 'item:UC1 01.002'],
  );
  assert.equal(nodeLabel(find(tree.nodes, 'UC1 01.001')), '01.001');
});

test('sem medição fechada: sem % físico, % financeiro pelo realizado até hoje e tendência pelo maior', () => {
  const report = costControlReport({
    lob: lob({ A: 50 }, [link('UC1 01', 'A', 1000)], null),
    reading: reading([line(1, '01', 1000)], [appr('realizado', 1, '01', 300, '2026-12-15')]),
    today: TODAY,
  });
  const item = find(report.budgetTree.nodes, 'item:UC1 01');
  assert.equal(item.physical, null);
  close(item.financial, 0.3);
  assert.equal(item.gap, null);
  assert.equal(item.rule, 'sem-medicao');
  assert.equal(item.forecast, 1000);
  assert.equal(report.budgetTree.workPhysical, null);
});

test('sem leitura do Sienge: árvore vazia', () => {
  const report = costControlReport({ lob: lob({}, []), reading: null, today: TODAY });
  assert.deepEqual(report.budgetTree.nodes, []);
  assert.equal(report.budgetTree.itemCount, 0);
  assert.equal(report.budgetTree.total.budget, 0);
});

test('tela: busca sem acento, filtros, "Abrir até" e linhas visíveis', () => {
  const tree = sample().budgetTree;
  // A busca pelo nome do grupo traz o grupo inteiro; pelo nome do item, só o item e os grupos acima.
  const byGroup = filterBudgetTree(tree.nodes, { ...NO_FILTER, query: 'fundacoes' });
  assert.equal(byGroup.items, 3);
  const byItem = filterBudgetTree(tree.nodes, { ...NO_FILTER, query: 'HÉLICE' });
  assert.equal(byItem.items, 1);
  assert.deepEqual(
    visibleRows(byItem.nodes, () => true).map(r => r.node.key),
    ['UC1', 'UC1 01', 'UC1 01.001', 'item:UC1 01.001.001'],
  );
  assert.equal(filterBudgetTree(tree.nodes, { ...NO_FILTER, query: '02.001' }).items, 1);
  assert.equal(filterBudgetTree(tree.nodes, { ...NO_FILTER, overOnly: true }).items, 3);
  assert.equal(filterBudgetTree(tree.nodes, { ...NO_FILTER, withSpend: true }).items, 3);
  assert.equal(filterBudgetTree(tree.nodes, { ...NO_FILTER, query: 'nada disso' }).nodes.length, 0);

  assert.deepEqual([...keysToLevel(tree.nodes, 0)], []);
  assert.deepEqual([...keysToLevel(tree.nodes, 1)].sort(), ['UC1', 'UC2', 'sem-linha']);
  const all = keysToLevel(tree.nodes, Number.POSITIVE_INFINITY);
  assert.equal(visibleRows(tree.nodes, key => all.has(key)).filter(r => r.node.kind === 'item').length, 6);
  // Fechada: só as unidades.
  assert.deepEqual(
    visibleRows(tree.nodes, () => false).map(r => [r.node.key, r.hasChildren, r.open]),
    [
      ['UC1', true, false],
      ['UC2', true, false],
      ['sem-linha', true, false],
    ],
  );
});

test('textos: diferença em pontos, cor, pacote do item, visão guardada e linhas do PDF', () => {
  assert.equal(gapText(null), '—');
  assert.equal(gapText(0.125), '+12,5 p.p.');
  assert.equal(gapText(-0.03), '−3,0 p.p.');
  assert.equal(gapText(0.0001), '0 p.p.');
  assert.equal(gapTone(0.06), 'bad');
  assert.equal(gapTone(-0.06), 'good');
  assert.equal(gapTone(0.04), 'neutral');
  assert.equal(gapTone(null), 'neutral');
  const pkg = (name: string) => ({ serviceId: name, name, color: '#000' });
  assert.equal(linkLabel({ kind: 'pacote', packages: [pkg('EST'), pkg('ALV')], count: 2 }), 'EST, ALV');
  assert.equal(linkLabel({ kind: 'pacote', packages: [pkg('EST'), pkg('ALV'), pkg('REV')], count: 3 }), 'EST + 2');
  assert.equal(linkLabel({ kind: 'fora', packages: [], count: 0 }), 'Fora dos pacotes');
  assert.equal(linkLabel({ kind: 'sem-pacote', packages: [], count: 0 }), 'Sem pacote');
  assert.equal(parseCostView('orcamento'), 'orcamento');
  assert.equal(parseCostView(null), 'pacote');
  assert.equal(parseCostView('qualquer'), 'pacote');

  const rows = budgetPrintRows(sample().budgetTree);
  assert.deepEqual(
    rows.map(r => [r.role, r.node.key, r.path]),
    [
      ['unidade', 'UC1', ''],
      ['nivel1', 'UC1 01', ''],
      ['nivel1', 'UC1 02', ''],
      ['acima', 'item:UC1 01.001.001', '01 FUNDAÇÕES › 01.001 ESTACAS'],
      ['acima', 'item:UC1 01.001.003', '01 FUNDAÇÕES › 01.001 ESTACAS'],
      ['unidade', 'UC2', ''],
      ['nivel1', 'UC2 01', ''],
      ['unidade', 'sem-linha', ''],
      ['acima', 'item:UC9 01.001', ''],
    ],
  );
});

test('orçamento do Sienge: os agrupadores saem junto com as folhas', () => {
  const sheet = { id: 3, description: 'EDIFICAÇÃO' };
  const { groups, lines } = normalizeSheetItems(sheet, [
    { wbsCode: '02', description: 'SUPRAESTRUTURA', workItemId: null, totalPrice: null },
    { wbsCode: '02.001', description: 'MATERIAIS', workItemId: null, totalPrice: null },
    { wbsCode: '02.001.001', description: 'Concreto', workItemId: 7, totalPrice: 100 },
    { wbsCode: '01', description: 'GERAL', workItemId: null, totalPrice: null },
  ]);
  assert.deepEqual(groups, [
    { sheetId: 3, wbsCode: '01', description: 'GERAL' },
    { sheetId: 3, wbsCode: '02', description: 'SUPRAESTRUTURA' },
    { sheetId: 3, wbsCode: '02.001', description: 'MATERIAIS' },
  ]);
  assert.equal(lines.length, 1);
});
