import test from 'node:test';
import assert from 'node:assert/strict';
import { stockModuleReport, stockReport } from '../src/application/use-cases/agent-module-reports';
import {
  stockAnalysis,
  stockPosition,
  stockSummary,
  type StockData,
  type StockItem,
  type StockMovement,
  type StockMovementKind,
} from '../src/domain/stock';

/** Relatório do estoque da Claudia (`consultar_estoque`, 30/11/2026): o texto de cada foco e os números batendo
 * com as contas do domínio (as mesmas da aba 2.5). */

const TODAY = '2026-11-30';
const at = (day: string, hour = '12:00') => `${day}T${hour}:00.000Z`;
const item = (id: string, name: string, unit: string, extra: Partial<StockItem> = {}): StockItem => ({
  id,
  name,
  unit,
  category: '',
  siengeCode: null,
  active: true,
  createdBy: 'u1',
  createdAt: at('2026-08-01'),
  updatedAt: at('2026-08-01'),
  ...extra,
});
let sequence = 0;
const move = (
  itemId: string,
  kind: StockMovementKind,
  quantity: number,
  day: string,
  extra: Partial<StockMovement> = {},
): StockMovement => {
  sequence += 1;
  return {
    id: `m${sequence}`,
    workId: 'w1',
    itemId,
    kind,
    quantity,
    unitPrice: null,
    batchId: `b${sequence}`,
    contractor: '',
    localId: null,
    document: '',
    note: '',
    movedAt: at(day),
    createdBy: 'u1',
    createdAt: at(day),
    ...extra,
  };
};

function stock(): StockData {
  return {
    items: [
      item('cim', 'Cimento CP II-F 32', 'saco', { category: 'Cimentos', siengeCode: '02.049.001' }),
      item('arg', 'Argamassa colante AC-III', 'saco', { category: 'Cimentos' }),
      item('tubo', 'Tubo PVC esgoto 100 mm', 'barra'),
      item('luva', 'Luva de vaqueta', 'par'),
      item('cabo', 'Cabo flexível 2,5 mm²', 'rolo'),
    ],
    codes: [{ code: '7891234567890', itemId: 'luva', createdBy: 'u1', createdAt: at('2026-08-01') }],
    minimums: [
      { workId: 'w1', itemId: 'arg', minQuantity: 50, updatedBy: 'u1', updatedAt: at('2026-08-01') },
      { workId: 'w1', itemId: 'cim', minQuantity: 40, updatedBy: 'u1', updatedAt: at('2026-08-01') },
    ],
    movements: [
      // Cimento: 100 a R$ 30, sai 20 → saldo 80, valor R$ 2.400,00.
      move('cim', 'in', 100, '2026-11-10', { unitPrice: 30, document: 'NF 123 Votorantim' }),
      move('cim', 'out', 20, '2026-11-28', { contractor: 'MZ Alvenaria', note: 'torre A | 4º pavto' }),
      // Argamassa: 60 a R$ 20, sai 24 → saldo 36, abaixo do mínimo 50.
      move('arg', 'in', 60, '2026-11-12', { unitPrice: 20 }),
      move('arg', 'out', 24, '2026-11-29', { contractor: 'MZ Alvenaria' }),
      // Tubo: entra 10 e sai 10 → zerado.
      move('tubo', 'in', 10, '2026-11-15', { unitPrice: 50 }),
      move('tubo', 'out', 10, '2026-11-20'),
      // Luva: sem preço, saiu mais do que entrou → conferir contagem.
      move('luva', 'in', 5, '2026-11-18'),
      move('luva', 'out', 8, '2026-11-25', { contractor: 'Elétrica Sul' }),
      // Cabo: parado desde agosto, sem preço.
      move('cabo', 'in', 9, '2026-08-10'),
    ],
  };
}

test('stockReport, padrão: resumo e posição com saldo, mínimo, situação, custo médio e valor (os números do domínio)', () => {
  const data = stock();
  const report = stockReport(data, {}, TODAY);
  const summary = stockSummary(stockPosition(data), data.movements, TODAY);
  assert.deepEqual(
    { withBalance: summary.withBalance, low: summary.low, zero: summary.zero, negative: summary.negative, unpriced: summary.unpriced },
    { withBalance: 3, low: 1, zero: 1, negative: 1, unpriced: 1 },
  );
  const lines = report.split('\n');
  assert.equal(lines[0], 'Estoque (aba 2.5) · hoje 30/11/2026');
  assert.equal(
    lines[1],
    'Resumo: 5 insumos na obra · 3 com saldo · 1 abaixo do mínimo · 1 zerado · 1 a conferir (saldo negativo) · valor em estoque R$ 3.120,00 (custo médio; 1 insumo com saldo está sem preço e fica fora do valor) · hoje: 0 entradas e 0 saídas.',
  );
  assert.match(
    lines[2],
    /^Posição \(5 insumos, em ordem alfabética\)\. Colunas: insumo \| saldo \| mínimo \| situação \| custo médio \| valor$/,
  );
  assert.deepEqual(lines.slice(3), [
    '- Argamassa colante AC-III | 36 saco | mínimo 50 | Abaixo do mínimo | custo médio R$ 20,00 | R$ 720,00',
    '- Cabo flexível 2,5 mm² | 9 rolo | sem mínimo | Em dia | sem preço | sem valor',
    '- Cimento CP II-F 32 | 80 saco | mínimo 40 | Em dia | custo médio R$ 30,00 | R$ 2.400,00',
    '- Luva de vaqueta | -3 par | sem mínimo | Conferir contagem | sem preço | sem valor',
    '- Tubo PVC esgoto 100 mm | 0 barra | sem mínimo | Zerado | custo médio R$ 50,00 | R$ 0,00',
  ]);
  // Espaço comum nos valores, não o inseparável do Intl.
  assert.ok(!/[  ]/.test(report));
});

test('stockReport, busca: palavras do nome sem acento nem caixa, código do Sienge e código de barras', () => {
  const data = stock();
  const byName = stockReport(data, { busca: 'cimento cp' }, TODAY);
  assert.ok(byName.includes('Posição com "cimento cp" (1 insumo'));
  assert.ok(byName.includes('- Cimento CP II-F 32 |'));
  assert.ok(!byName.includes('- Argamassa'));
  assert.ok(stockReport(data, { busca: 'FLEXIVEL' }, TODAY).includes('- Cabo flexível'));
  assert.ok(stockReport(data, { busca: '02.049' }, TODAY).includes('- Cimento CP II-F 32 |'));
  assert.ok(stockReport(data, { busca: '7891234567890' }, TODAY).includes('- Luva de vaqueta |'));
  assert.ok(stockReport(data, { busca: 'vergalhão' }, TODAY).endsWith('Nenhum insumo com "vergalhão" no estoque desta obra.'));
});

test('stockReport, posição: lista cortada com "e mais N"', () => {
  const items = Array.from({ length: 65 }, (_, i) => item(`i${i}`, `Insumo ${String(i).padStart(2, '0')}`, 'un'));
  const data: StockData = { items, codes: [], minimums: [], movements: items.map(i => move(i.id, 'in', 1, '2026-11-20')) };
  const lines = stockReport(data, {}, TODAY).split('\n');
  assert.equal(lines.filter(line => line.startsWith('- ')).length, 60);
  assert.equal(lines.at(-1), '(e mais 5 insumos; use "busca" para achar um insumo.)');
});

test('stockReport, alertas: a conferir, zerados e abaixo do mínimo, com o que falta', () => {
  const lines = stockReport(stock(), { foco: 'alertas' }, TODAY).split('\n');
  assert.match(lines[2], /^Alertas \(3\)/);
  assert.deepEqual(lines.slice(3), [
    '- Luva de vaqueta | Conferir contagem | saldo -3 par | sem mínimo',
    '- Tubo PVC esgoto 100 mm | Zerado | saldo 0 barra | sem mínimo',
    '- Argamassa colante AC-III | Abaixo do mínimo | saldo 36 saco | mínimo 50 | faltam 14 saco',
  ]);
  const none: StockData = { ...stock(), minimums: [], movements: [move('cim', 'in', 5, '2026-11-20')] };
  assert.ok(
    stockReport(none, { foco: 'alertas', busca: 'cimento' }, TODAY).endsWith(
      'Nenhum insumo com "cimento" em alerta: nada abaixo do mínimo, zerado ou com saldo negativo.',
    ),
  );
});

test('stockReport, movimentações: período em dias, a mais recente primeiro, quem retirou, nota e valor pelo custo médio', () => {
  const data = stock();
  const lines = stockReport(data, { foco: 'movimentacoes', dias: 7 }, TODAY).split('\n');
  assert.match(lines[2], /^Movimentações de 24\/11\/2026 a 30\/11\/2026 \(7 dias\): 3, a mais recente primeiro\./);
  assert.deepEqual(lines.slice(3), [
    '- 29/11 09:00 | Saída | 24 saco | Argamassa colante AC-III | retirou: MZ Alvenaria · R$ 480,00',
    // O "|" da observação vira "/" para não quebrar as colunas.
    '- 28/11 09:00 | Saída | 20 saco | Cimento CP II-F 32 | retirou: MZ Alvenaria · obs.: torre A / 4º pavto · R$ 600,00',
    '- 25/11 09:00 | Saída | 8 par | Luva de vaqueta | retirou: Elétrica Sul · sem preço',
  ]);
  // Padrão de 30 dias: fica de fora só a entrada de agosto.
  const month = stockReport(data, { foco: 'movimentacoes' }, TODAY);
  assert.ok(month.includes('de 01/11/2026 a 30/11/2026 (30 dias): 8,'));
  assert.ok(month.includes('- 10/11 09:00 | Entrada | 100 saco | Cimento CP II-F 32 | nota/fornecedor: NF 123 Votorantim · R$ 3.000,00'));
  assert.ok(month.includes('- 20/11 09:00 | Saída | 10 barra | Tubo PVC esgoto 100 mm | retirou: não informado · R$ 500,00'));
  const filtered = stockReport(data, { foco: 'movimentacoes', busca: 'luva' }, TODAY);
  assert.ok(filtered.includes('Movimentações com "luva" de 01/11/2026 a 30/11/2026 (30 dias): 2,'));
  // Ajuste de contagem sai com sinal.
  const adjusted: StockData = { ...data, movements: [...data.movements, move('cim', 'adjust', -2, '2026-11-30', { note: 'contagem' })] };
  assert.ok(
    stockReport(adjusted, { foco: 'movimentacoes', dias: 1 }, TODAY).includes(
      '- 30/11 09:00 | Ajuste de contagem | -2 saco | Cimento CP II-F 32 | obs.: contagem · -R$ 60,00',
    ),
  );
  assert.ok(
    stockReport(data, { foco: 'movimentacoes', dias: 1 }, TODAY).endsWith('Nenhuma movimentação de 30/11/2026 a 30/11/2026 (1 dia).'),
  );
});

test('stockReport, análises: entrou e saiu, ABC, cobertura curta, parados, sem preço e quem mais retirou (as contas de stockAnalysis)', () => {
  const data = stock();
  const report = stockReport(data, { foco: 'analises' }, TODAY);
  const analysis = stockAnalysis(data, { from: '2026-11-01', to: TODAY }, TODAY);
  assert.deepEqual({ in: analysis.inValue, out: analysis.outValue, idle: analysis.idleCount }, { in: 4700, out: 1580, idle: 1 });
  assert.ok(
    report.includes('Análises de 01/11/2026 a 30/11/2026 (30 dias). Valores pelo custo médio; movimentação e insumo sem preço não entram.'),
  );
  assert.ok(report.includes('- Entrou no período: R$ 4.700,00 · saiu: R$ 1.580,00.'));
  assert.ok(report.includes('  - Classe A: 2 insumos, R$ 3.120,00 (100% do valor): Cimento CP II-F 32; Argamassa colante AC-III'));
  assert.ok(report.includes('- Valor por categoria: Cimentos R$ 3.120,00 (2 insumos).'));
  assert.ok(report.includes('- Cobertura curta (acaba em menos de 7 dias no ritmo de saída do período, ou já zerou): 2'));
  assert.ok(report.includes('  - Luva de vaqueta | saldo -3 par | sai 0,267 par por dia | sem saldo'));
  assert.ok(report.includes('- Parados (com saldo e sem saída há mais de 60 dias): 1 insumo, R$ 0,00'));
  assert.ok(report.includes('  - Cabo flexível 2,5 mm² | 112 dias | sem preço'));
  assert.ok(report.includes('- Sem preço (com saldo, fora do valor): Cabo flexível 2,5 mm².'));
  const takers = report.slice(report.indexOf('- Quem mais retirou')).split('\n');
  assert.deepEqual(takers, [
    '- Quem mais retirou no período (valor pelo custo médio):',
    '  - MZ Alvenaria | R$ 1.080,00 | 2 saídas',
    '  - Sem empreiteiro informado | R$ 500,00 | 1 saída',
    '  - Elétrica Sul | R$ 0,00 | 1 saída',
  ]);
  assert.ok(stockReport(data, { foco: 'analises', busca: 'cimento' }, TODAY).includes('Aviso: "busca" não recorta as análises'));
});

test('stockReport: obra sem estoque, foco e dias inválidos viram aviso', () => {
  const empty: StockData = { items: [], codes: [], minimums: [], movements: [] };
  assert.equal(
    stockReport(empty, { foco: 'analises' }, TODAY),
    'Estoque (aba 2.5) · hoje 30/11/2026\nResumo: nenhum insumo movimentado nesta obra ainda.',
  );
  const report = stockReport(stock(), { foco: 'compras', dias: 'muitos' }, TODAY);
  assert.ok(report.includes('Avisos: foco "compras" não reconhecido; usei posicao. "dias" (muitos) inválido; usei 30.'));
  assert.ok(report.includes('Posição (5 insumos'));
  // Sinônimos e grafia com acento.
  assert.ok(stockReport(stock(), { foco: 'Movimentações' }, TODAY).includes('Movimentações de '));
  assert.ok(stockReport(stock(), { foco: 'análises' }, TODAY).includes('Análises de '));
});

test('stockModuleReport: uma obra = stockReport; várias = resumo de cada obra e, no foco alertas, os alertas', () => {
  const data = stock();
  const one = [{ workId: 'w1', workName: 'Atmos', data }];
  assert.equal(stockModuleReport(one, { foco: 'alertas' }, TODAY), stockReport(data, { foco: 'alertas' }, TODAY));
  const empty: StockData = { items: [], codes: [], minimums: [], movements: [] };
  const both = [...one, { workId: 'w2', workName: 'Blentt', data: empty }];
  const summary = stockModuleReport(both, {}, TODAY).split('\n');
  assert.equal(summary[0], 'Estoque (aba 2.5) · 2 obras · hoje 30/11/2026');
  assert.match(summary[1], /^Atmos\. Resumo: 5 insumos na obra · 3 com saldo · 1 abaixo do mínimo/);
  assert.equal(summary[2], 'Blentt. Resumo: nenhum insumo movimentado nesta obra ainda.');
  assert.match(summary[3], /consulte uma obra por vez\.$/);
  assert.equal(summary.length, 4);
  const alerts = stockModuleReport(both, { foco: 'alertas' }, TODAY).split('\n');
  assert.equal(alerts[2], '  - Luva de vaqueta | Conferir contagem | saldo -3 par | sem mínimo');
  assert.equal(alerts.at(-1), 'Para a lista completa de uma obra, consulte a obra sozinha.');
});
