import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addQuantities,
  groupRows,
  MAX_SELECTION,
  parseSelectionRequest,
  quantityUnit,
  sortedSums,
  storeyElevations,
  toElementBudget,
  toElementRow,
  toOrcamentoStoreys,
  type OrcamentoElementRow,
  type OrcamentoQuantitySum,
} from '../src/domain/orcamento-models';
import { areaPoligono, perimetro, restringirOrtogonal } from '../src/modules/federacao/orcamento/medicao-regras';
import {
  agruparNiveis,
  calibrarDeslocamento,
  faixaDosNiveis,
  formatarElevacao,
  prioridadeDaDisciplina,
  type Nivel,
} from '../src/modules/federacao/orcamento/niveis';
import { compareStoreys } from '../src/domain/storey-order';
import { buildXlsx, columnName } from '../src/domain/xlsx-writer';
import { readXlsxSheet } from '../src/infrastructure/files/xlsx';

const UUID_A = 'f697e02b-55a5-49f3-8a30-2b2ea7af0208';
const UUID_B = '0c1f3a52-1b7e-4c8f-9d2a-7e5b6c4d3a21';

// --- unidades ----------------------------------------------------------------------------------------------------

test('unidade do quantitativo pelo nome (o Orçamento 4D grava tudo em SI)', () => {
  assert.equal(quantityUnit('volume'), 'm³');
  assert.equal(quantityUnit('volume_bruto'), 'm³');
  assert.equal(quantityUnit('BaseQuantities.NetVolume'), 'm³');
  assert.equal(quantityUnit('area_secao'), 'm²');
  assert.equal(quantityUnit('área_lateral'), 'm²');
  assert.equal(quantityUnit('BaseQuantities.OuterSurfaceArea'), 'm²');
  assert.equal(quantityUnit('comprimento'), 'm');
  assert.equal(quantityUnit('BaseQuantities.Length'), 'm');
  assert.equal(quantityUnit('altura'), 'm');
  assert.equal(quantityUnit('perimetro'), 'm');
  assert.equal(quantityUnit('contagem'), 'un');
  assert.equal(quantityUnit('peso'), 'kg');
  assert.equal(quantityUnit('qualquer'), '');
});

// --- pavimentos ----------------------------------------------------------------------------------------------------

test('pavimentos: linhas do banco viram pavimentos; elevação por nome é a menor entre os modelos', () => {
  const storeys = toOrcamentoStoreys([
    { modelo_id: 'm1', nome: '2° PAVIMENTO', elevacao: 9.42 },
    { modelo_id: 'm2', nome: '2° PAVIMENTO', elevacao: 9.35 },
    { modelo_id: 'm1', nome: ' ', elevacao: 1 },
    { modelo_id: 'm1', nome: 'SEM COTA', elevacao: null },
  ]);
  assert.equal(storeys.length, 3);
  const elevations = storeyElevations(storeys);
  assert.equal(elevations.get('2° PAVIMENTO'), 9.35);
  assert.equal(elevations.has('SEM COTA'), false);
});

// --- orçamento do elemento ----------------------------------------------------------------------------------------

const budgets = [
  { id: 'r01', nome: 'R01', versao: 1, status: 'linha_base' },
  { id: 'r03', nome: 'R03', versao: 3, status: 'rascunho' },
  { id: 'r04', nome: 'R04 velho', versao: 4, status: 'arquivado' },
];
const link = (orcamento: string, codigo: string, insumo?: string) => ({
  quantidade: 0.264,
  origem: 'ifc',
  orcamento_itens: {
    codigo,
    descricao: `Linha ${codigo}`,
    unidade: 'M3',
    orcamento_id: orcamento,
    insumos: insumo ? { codigo: insumo, descricao: 'Concreto', unidade: 'M3' } : null,
    composicoes: null,
  },
});

test('orçamento do elemento: mostra o de versão mais alta não arquivado, com as linhas em ordem de código', () => {
  const budget = toElementBudget(
    [link('r01', '7.02.001'), link('r03', '7.02.010', 'SNG-03637'), link('r03', '7.02.002'), link('r04', '7.09')],
    budgets,
  );
  assert.ok(budget);
  assert.equal(budget.name, 'R03');
  assert.deepEqual(
    budget.lines.map(line => line.code),
    ['7.02.002', '7.02.010'],
  );
  assert.deepEqual(budget.lines[1].input, { code: 'SNG-03637', description: 'Concreto', unit: 'M3' });
  assert.equal(budget.lines[0].input, null);
  assert.equal(budget.lines[0].quantity, 0.264);
  assert.deepEqual(budget.others, ['R01', 'R04 velho']);
});

test('orçamento do elemento: só arquivado ainda aparece; sem vínculo, null', () => {
  assert.equal(toElementBudget([link('r04', '7.09')], budgets)?.name, 'R04 velho');
  assert.equal(toElementBudget([], budgets), null);
  assert.equal(toElementBudget([link('outro', '1')], budgets), null);
});

// --- seleção ------------------------------------------------------------------------------------------------------

const row = (patch: Partial<OrcamentoElementRow>): OrcamentoElementRow => ({
  modelId: 'm1',
  expressId: 1,
  globalId: null,
  ifcClass: 'IfcColumn',
  group: 'Pilar',
  name: null,
  typeName: 'Pilar 19x60',
  storey: '2 PAV',
  volume: 1,
  area: 2,
  length: 3,
  ...patch,
});

test('linha da seleção: colunas do banco, quantidades só quando numéricas', () => {
  const r = toElementRow({
    modelo_id: 'm1',
    express_id: 7,
    ifc_classe: 'IfcWall',
    grupo: 'Parede',
    nome: 'Parede 14',
    tipo_nome: '',
    pavimento: 'TÉRREO',
    volume: 1.5,
    area: null,
    comprimento: 'x',
  });
  assert.equal(r.expressId, 7);
  assert.equal(r.typeName, null);
  assert.equal(r.volume, 1.5);
  assert.equal(r.area, null);
  assert.equal(r.length, null);
});

test('somas da seleção: por nome e origem, IFC antes da geometria, com unidade', () => {
  const sums = new Map<string, OrcamentoQuantitySum>();
  addQuantities(sums, { volume: 1, contagem: 1, texto: 'x' }, { volume: 1.1, area_lateral: 3 });
  addQuantities(sums, { volume: 2 }, null);
  const list = sortedSums(sums);
  assert.deepEqual(
    list.map(s => `${s.source}:${s.name}:${s.total}:${s.items}:${s.unit}`),
    ['ifc:contagem:1:1:un', 'ifc:volume:3:2:m³', 'geo:area_lateral:3:1:m²', 'geo:volume:1.1:1:m³'],
  );
});

test('resumo da seleção: grupos pelo número de elementos; pavimentos de baixo para cima', () => {
  const rows = [
    row({ expressId: 1, group: 'Viga', storey: '3 PAV' }),
    row({ expressId: 2, storey: 'TÉRREO', volume: null }),
    row({ expressId: 3, storey: '3 PAV' }),
    row({ expressId: 4, storey: null }),
    row({ expressId: 5, storey: 'COBERTURA' }),
  ];
  const groups = groupRows(rows, 'group');
  assert.deepEqual(
    groups.map(g => [g.key, g.rows.length, g.volume]),
    [
      ['Pilar', 4, 3],
      ['Viga', 1, 1],
    ],
  );
  const storeys = groupRows(
    rows,
    'storey',
    new Map([
      ['TÉRREO', 0],
      ['3 PAV', 9.7],
    ]),
  );
  assert.deepEqual(
    storeys.map(g => g.key),
    ['TÉRREO', '3 PAV', '(sem pavimento)', 'COBERTURA'],
  );
  assert.deepEqual(
    groupRows([row({ typeName: null, name: 'Sem tipo' })], 'type').map(g => g.key),
    ['Sem tipo'],
  );
});

test('pedido de seleção: elementos clicados ou filtro, com validação', () => {
  assert.deepEqual(parseSelectionRequest({ workId: 'w', items: { [UUID_A]: [3, 3, 9] } }), { workId: 'w', items: { [UUID_A]: [3, 9] } });
  assert.match(String(parseSelectionRequest({ workId: 'w', items: { [UUID_A]: [1.5] } })), /inválidos/);
  assert.match(String(parseSelectionRequest({ workId: 'w', items: { 'nao-uuid': [1] } })), /inválidos/);
  assert.match(String(parseSelectionRequest({ items: {} })), /Obra/);
  const many = Array.from({ length: MAX_SELECTION + 1 }, (_, i) => i);
  assert.match(String(parseSelectionRequest({ workId: 'w', items: { [UUID_A]: many } })), /grande demais/);
  assert.deepEqual(
    parseSelectionRequest({
      workId: 'w',
      filter: { models: [UUID_A, UUID_A, 'x', UUID_B], group: ' Pilar ', storey: '', text: 'bomba, (x)' },
    }),
    { workId: 'w', filter: { models: [UUID_A, UUID_B], group: 'Pilar', storey: null, text: 'bomba   x' } },
  );
  assert.match(String(parseSelectionRequest({ workId: 'w', filter: { models: [] } })), /Ligue/);
});

// --- medição ------------------------------------------------------------------------------------------------------

test('área de polígono no piso, numa parede e com pontos fora de ordem de giro', () => {
  const piso = [
    { x: 0, y: 3, z: 0 },
    { x: 4, y: 3, z: 0 },
    { x: 4, y: 3, z: 2.5 },
    { x: 0, y: 3, z: 2.5 },
  ];
  assert.ok(Math.abs(areaPoligono(piso) - 10) < 1e-9);
  assert.ok(Math.abs(areaPoligono([...piso].reverse()) - 10) < 1e-9);
  const parede = [
    { x: 0, y: 0, z: 0 },
    { x: 3, y: 0, z: 0 },
    { x: 3, y: 2.8, z: 0 },
    { x: 0, y: 2.8, z: 0 },
  ];
  assert.ok(Math.abs(areaPoligono(parede) - 8.4) < 1e-9);
  // em L: 4×4 menos 2×2
  const l = [
    { x: 0, y: 0, z: 0 },
    { x: 4, y: 0, z: 0 },
    { x: 4, y: 0, z: 2 },
    { x: 2, y: 0, z: 2 },
    { x: 2, y: 0, z: 4 },
    { x: 0, y: 0, z: 4 },
  ];
  assert.ok(Math.abs(areaPoligono(l) - 12) < 1e-9);
  assert.equal(areaPoligono(piso.slice(0, 2)), 0);
  assert.ok(Math.abs(perimetro(piso) - 13) < 1e-9);
  assert.ok(Math.abs(perimetro(piso, false) - 10.5) < 1e-9);
});

test('ortogonal: o ponto anda só no eixo do prédio em que mais se afastou', () => {
  const eixos = [
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: 1 },
  ];
  assert.deepEqual(restringirOrtogonal({ x: 0, y: 0, z: 0 }, { x: 0.2, y: 2.9, z: -0.1 }, eixos), { x: 0, y: 2.9, z: 0 });
  assert.deepEqual(restringirOrtogonal({ x: 1, y: 1, z: 1 }, { x: 1.1, y: 1.05, z: -3 }, eixos), { x: 1, y: 1, z: -3 });
  // prédio girado 30°: a medida segue a parede, não os eixos do mundo
  const c = Math.cos(Math.PI / 6),
    s = Math.sin(Math.PI / 6);
  const girados = [
    { x: c, y: 0, z: -s },
    { x: 0, y: 1, z: 0 },
    { x: s, y: 0, z: c },
  ];
  const p = restringirOrtogonal({ x: 0, y: 0, z: 0 }, { x: 5 * c + 0.1, y: 0.2, z: -5 * s }, girados);
  assert.ok(Math.abs(Math.hypot(p.x, p.y, p.z) - (5 + 0.1 * c)) < 1e-9);
  assert.equal(p.y, 0);
});

// --- níveis -------------------------------------------------------------------------------------------------------

const elevacoesTaua = [-4.28, -0.84, 3.23, 6.11, 9.35, 12.59, 15.83, 19.07, 22.31, 25.55, 28.97, 32.21];

test('níveis: o deslocamento sai do topo das lajes, mesmo com pé-direito constante', () => {
  const d = 1.84;
  // várias lajes por pavimento, uma laje fora de nível (rampa) e uma de caixa d'água
  const topos = elevacoesTaua.flatMap(e => [e + d, e + d - 0.004, e + d + 0.01]).concat([2.7, 37.3]);
  const calibrado = calibrarDeslocamento(topos, elevacoesTaua);
  assert.ok(calibrado !== null && Math.abs(calibrado - d) <= 0.02, `deslocamento ${calibrado}`);
  assert.equal(calibrarDeslocamento(elevacoesTaua, elevacoesTaua), 0);
  // sem lajes ou sem pavimentos, não há como posicionar
  assert.equal(calibrarDeslocamento([], elevacoesTaua), null);
  assert.equal(calibrarDeslocamento([1, 2], []), null);
  // lajes que não batem com nenhum pavimento
  assert.equal(calibrarDeslocamento([0.5, 7.77], [0, 3, 6, 9]), null);
});

test('níveis: arquitetura e estrutura no mesmo pavimento viram um nível, com o nome da arquitetura', () => {
  const niveis = agruparNiveis([
    { nome: 'T1_2 PAV', y: 9.35, elevacao: 9.35, prioridade: 1 },
    { nome: 'T2_2 PAV', y: 9.35, elevacao: 9.35, prioridade: 1 },
    { nome: '2° PAVIMENTO', y: 9.42, elevacao: 9.42, prioridade: 0 },
    { nome: 'T1_3 PAV', y: 12.59, elevacao: 12.59, prioridade: 1 },
    { nome: 'T2_3 PAV', y: 12.59, elevacao: 12.59, prioridade: 1 },
  ]);
  assert.deepEqual(niveis, [
    { nome: '2° PAVIMENTO', y: 9.42, elevacao: 9.42 },
    { nome: 'T1_3 PAV · T2_3 PAV', y: 12.59, elevacao: 12.59 },
  ]);
  assert.equal(prioridadeDaDisciplina('Arquitetura'), 0);
  assert.equal(prioridadeDaDisciplina('ESTRUTURA'), 1);
  assert.equal(prioridadeDaDisciplina('Elétrica'), 2);
  assert.equal(formatarElevacao(9.42), '+9,42');
  assert.equal(formatarElevacao(-0.84), '−0,84');
  assert.equal(formatarElevacao(0), '0,00');
});

test('níveis: faixa do recorte de um pavimento a outro (pé-direito duplo)', () => {
  const niveis: Nivel[] = [0, 3, 6, 9].map((y, i) => ({ nome: `N${i}`, y, elevacao: y }));
  assert.deepEqual(faixaDosNiveis(niveis, 1, 2, -1, 12), [2.7, 8.98]);
  // ordem invertida dá o mesmo
  assert.deepEqual(faixaDosNiveis(niveis, 2, 1, -1, 12), [2.7, 8.98]);
  // último nível vai até o topo do modelo; o primeiro não passa da base
  assert.deepEqual(faixaDosNiveis(niveis, 3, 3, -1, 12), [8.7, 12]);
  assert.deepEqual(faixaDosNiveis(niveis, 0, 0, -0.1, 12), [-0.1, 2.98]);
});

// --- ordem dos pavimentos pelo nome (Arquivos IFC) ----------------------------------------------------------------

test('pavimentos pelo nome: de baixo para cima, com prefixo de torre e cota no nome', () => {
  const nomes = [
    'T1_COB',
    'T2_8 PAV',
    'T1_ATICO',
    'T2_SUBSOLO 1',
    'T1_TÉRREO GARDENS+6,11',
    'T1_2 PAV',
    'T2_N413',
    'T1_TÉRREO -0,84',
    'T1_BARRILETE',
    'T1_10 PAV',
    'T1_TÉRREO +3,23',
    'T1_CASA MAQ',
    'SUBSOLO 2',
    'FUNDAÇÃO',
    '3° PAVIMENTO',
  ];
  assert.deepEqual([...nomes].sort(compareStoreys), [
    'FUNDAÇÃO',
    'SUBSOLO 2',
    'T2_SUBSOLO 1',
    'T1_TÉRREO -0,84',
    'T1_TÉRREO +3,23',
    'T1_TÉRREO GARDENS+6,11',
    'T1_2 PAV',
    '3° PAVIMENTO',
    'T2_8 PAV',
    'T1_10 PAV',
    'T1_ATICO',
    'T1_BARRILETE',
    'T1_CASA MAQ',
    'T1_COB',
    'T2_N413',
  ]);
});

// --- Excel --------------------------------------------------------------------------------------------------------

test('Excel: colunas com letra, folhas legíveis de volta, texto com acento e números', () => {
  assert.equal(columnName(0), 'A');
  assert.equal(columnName(25), 'Z');
  assert.equal(columnName(26), 'AA');
  assert.equal(columnName(701), 'ZZ');
  const bytes = buildXlsx([
    {
      name: 'Resumo',
      rows: [
        ['Grupo', 'Volume (m³)', 'Obs'],
        ['Pilar <A&B>', 12.5, null],
        ['Laje "x"', 3, 'ação'],
      ],
    },
    { name: 'Resumo', rows: [['repetida']] },
  ]);
  const first = readXlsxSheet(bytes, 0);
  // a grade lida conta linhas e colunas a partir de 1, como o Excel
  const cell = (r: number, c: number) => first.cells.get(`${r + 1}:${c + 1}`)?.value;
  assert.equal(cell(0, 1), 'Volume (m³)');
  assert.equal(cell(1, 0), 'Pilar <A&B>');
  assert.equal(cell(1, 1), 12.5);
  assert.equal(cell(2, 0), 'Laje "x"');
  assert.equal(cell(2, 2), 'ação');
  assert.equal(cell(1, 2), undefined);
  const second = readXlsxSheet(bytes, 1);
  assert.equal(second.cells.get('1:1')?.value, 'repetida');
  assert.throws(() => buildXlsx([]));
});
