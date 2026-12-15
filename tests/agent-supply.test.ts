import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GLOBAL_TOOL_SPECS,
  runGlobalTool,
  type AgentDataLoader,
  type AgentWorkRef,
  type GlobalToolContext,
} from '../src/application/use-cases/agent-global-tools';
import {
  MAX_SUPPLY_LINES,
  parseSupplyInput,
  SUPPLY_TOOL_SPEC,
  supplyLine,
  supplyReport,
} from '../src/application/use-cases/agent-supply-report';
import {
  computeSupplyRows,
  INTERNAL_PROFILES,
  knownLinksByKey,
  orphanContracts,
  serviceKey,
  workStandardStatus,
  type StandardActivity,
  type SupplyCatalog,
  type SupplyContract,
  type SupplyItem,
  type SupplyPortfolioResponse,
  type SupplyRow,
  type SupplyWorkInput,
} from '../src/domain/supply';
import type { LobCalendar } from '../src/domain/lob-calendar';

/** `consultar_suprimentos` (cronograma de suprimentos, 15/12/2026, regra 15 do modelo): a Claudia geral lê o mesmo
 * dado da aba Suprimentos do Dashboard geral. A resposta aqui é montada pela MESMA conta da rota
 * (`computeSupplyRows` e `workStandardStatus`, de `src/domain/supply.ts`, testados em `supply.test.ts`), com um
 * catálogo pequeno: o que se confere é o texto, os focos, os filtros, o recorte por obra, os avisos e o que a
 * despachante faz sem carregador, sem módulo e sem a migração. Hoje é terça 15/12/2026. */

const TODAY = '2026-12-15';
const AT = '2026-12-10T13:00:00.000Z';
const WORKS: AgentWorkRef[] = [
  { id: 'w-tau', name: 'Tauá', code: 'TAU', active: true },
  { id: 'w-brz', name: 'Brizz', code: 'BRZ', active: true },
  { id: 'w-bio', name: 'Bioma', code: 'BIO', active: true },
  { id: 'w-mzn', name: 'Mozine', code: 'MZN', active: true },
  { id: 'w-old', name: 'Antiga', code: 'OLD', active: false },
];

const stamp = { createdBy: 'u1', createdAt: AT, updatedBy: 'u1', updatedAt: AT };
const activity = (id: string, code: string, name: string, stage: string, orderIndex: number): StandardActivity => ({
  id,
  code,
  name,
  stage,
  orderIndex,
  active: true,
  ...stamp,
});
const item = (id: string, name: string, kind: SupplyItem['kind'], supplierDays: number, over: Partial<SupplyItem> = {}): SupplyItem => ({
  id,
  name,
  kind,
  stepDays: { ...INTERNAL_PROFILES.padrao.days },
  supplierDays,
  supplierConfirmed: true,
  source: 'Cadastro do Suprimentos, 10/12/2026',
  active: true,
  orderIndex: 1,
  ...stamp,
  ...over,
});
const CATALOG: SupplyCatalog = {
  activities: [
    activity('a-est', 'EST', 'Estrutura', 'Estrutura', 1),
    activity('a-alv', 'ALV', 'Alvenaria', 'Vedação', 2),
    activity('a-ele', 'ELE', 'Elevadores', 'Equipamentos', 3),
    activity('a-can', 'CAN', 'Canteiro', 'Implantação', 0),
  ],
  items: [
    item('aco', 'Aço CA-50', 'mat', 20),
    item('grua', 'Grua', 'eqp', 30, { stepDays: { ...INTERNAL_PROFILES.critico.days }, supplierConfirmed: false }),
    item('bloco', 'Bloco cerâmico', 'mat', 10),
    item('elev', 'Elevador', 'eqp', 60),
    item('mo-alv', 'Empreiteira de alvenaria', 'mo', 5),
    item('tapume', 'Tapume', 'mat', 5),
  ],
  recipe: [
    { activityId: 'a-est', itemId: 'aco' },
    { activityId: 'a-est', itemId: 'grua' },
    { activityId: 'a-alv', itemId: 'bloco' },
    { activityId: 'a-alv', itemId: 'mo-alv' },
    { activityId: 'a-ele', itemId: 'elev' },
    { activityId: 'a-can', itemId: 'tapume' },
  ],
  overrides: [],
};

const link = (workId: string, serviceName: string, activityId: string | null) => ({
  workId,
  serviceKey: serviceKey(serviceName),
  serviceName,
  activityId,
  updatedBy: 'u1',
  updatedAt: AT,
});
const GRUA_CONTRACT: SupplyContract = {
  id: 'k-grua',
  workId: 'w-tau',
  itemId: 'grua',
  front: '',
  step: 'cotacao',
  responsible: 'Suprimentos',
  nextAction: 'Cobrar 3 propostas',
  nextActionOn: '2026-12-20',
  createdBy: 'u-gio',
  createdAt: AT,
  updatedBy: 'u-gio',
  updatedAt: AT,
};
const work = (over: Partial<SupplyWorkInput> & Pick<SupplyWorkInput, 'workId' | 'code' | 'name'>): SupplyWorkInput => ({
  lobAvailable: true,
  services: [],
  links: [],
  flowLinks: [],
  exclusions: [],
  exceptions: [],
  contracts: [],
  ...over,
});
const INPUTS: SupplyWorkInput[] = [
  // Tauá: estrutura em março de 2027 (aço atrasado, grua em cotação), alvenaria em agosto, sem os elevadores.
  work({
    workId: 'w-tau',
    code: 'TAU',
    name: 'Tauá',
    services: [
      { id: 's-est', name: 'EST - Estrutura T1', blocks: 12, firstStart: '2027-03-01', lastFinish: '2027-08-31' },
      { id: 's-alv', name: 'Alvenaria', blocks: 8, firstStart: '2027-08-02', lastFinish: '2027-12-17' },
      { id: 's-can', name: 'Canteiro', blocks: 1, firstStart: '2026-10-01', lastFinish: '2026-10-30' },
      { id: 's-adm', name: 'Administração', blocks: 1, firstStart: '2026-09-01', lastFinish: '2028-06-30' },
    ],
    links: [
      link('w-tau', 'EST - Estrutura T1', 'a-est'),
      link('w-tau', 'Alvenaria', 'a-alv'),
      link('w-tau', 'Canteiro', 'a-can'),
      link('w-tau', 'Administração', null),
    ],
    contracts: [GRUA_CONTRACT],
  }),
  // Brizz: estrutura em abril de 2027 (o aço casa com o do Tauá: cotar junto), sem calendário gravado.
  work({
    workId: 'w-brz',
    code: 'BRZ',
    name: 'Brizz',
    services: [{ id: 's-est', name: 'Estrutura', blocks: 6, firstStart: '2027-04-01', lastFinish: '2027-09-30' }],
    links: [link('w-brz', 'Estrutura', 'a-est')],
    // O canteiro "não se aplica" nesta obra: sai do aviso da Linha de Balanço.
    exclusions: ['a-can'],
  }),
  // Bioma: Linha de Balanço sem nenhum serviço ligado (fora do cronograma, D7).
  work({
    workId: 'w-bio',
    code: 'BIO',
    name: 'Bioma',
    services: [{ id: 's-x', name: 'Serviço qualquer', blocks: 2, firstStart: '2027-02-01', lastFinish: '2027-03-01' }],
  }),
];
const CALENDAR: LobCalendar = { weekdays: [1, 2, 3, 4, 5], holidays: ['2027-02-08', '2027-02-09'] };

type Portfolio = Extract<SupplyPortfolioResponse, { available: true }>;
const portfolio = (over: Partial<Portfolio> = {}, inputs: SupplyWorkInput[] = INPUTS): Portfolio => {
  const withCalendar = inputs.map(i => (i.workId === 'w-tau' ? { ...i, calendar: CALENDAR } : i));
  const known = knownLinksByKey(withCalendar.flatMap(w => w.links));
  const rows = computeSupplyRows(CATALOG, withCalendar, TODAY);
  return {
    available: true,
    today: TODAY,
    catalog: CATALOG,
    works: withCalendar.map(i => ({
      workId: i.workId,
      code: i.code,
      name: i.name,
      lobAvailable: i.lobAvailable,
      status: workStandardStatus(CATALOG, i, known),
    })),
    rows,
    orphans: orphanContracts(rows, withCalendar),
    failedWorks: [],
    canEdit: false,
    people: { 'u-gio': 'Giovanna S.' },
    ...over,
  };
};
const rowOf = (p: Portfolio, workId: string, itemId: string) => p.rows.find(r => r.workId === workId && r.itemId === itemId)!;
const dmy = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;

const unused = async (): Promise<never> => {
  throw new Error('não usado neste teste');
};
const loaderWith = (supply?: AgentDataLoader['supply']): AgentDataLoader => ({
  workContext: unused,
  briefing: unused,
  planning: unused,
  terminality: async () => null,
  safety: async () => null,
  lob: async () => null,
  workSettings: async () => ({}),
  portfolio: async () => '',
  ...(supply ? { supply } : {}),
});
const gctx = (over: Partial<GlobalToolContext> = {}): GlobalToolContext => ({
  works: WORKS,
  contextWorkId: 'w-tau',
  today: TODAY,
  actor: { id: 'u-admin', role: 'admin' },
  loader: loaderWith(),
  newId: () => 'g-1',
  ...over,
});
const tool = SUPPLY_TOOL_SPEC.name;
const run = (args: Record<string, unknown>, p: Portfolio = portfolio()) =>
  runGlobalTool(tool, args, gctx({ loader: loaderWith(async () => p) }));

test('a conta de exemplo: o que o teste espera da resposta montada pela conta da rota', () => {
  const p = portfolio();
  assert.equal(rowOf(p, 'w-tau', 'aco').situation, 'atrasada');
  assert.equal(rowOf(p, 'w-tau', 'grua').situation, 'andamento');
  assert.equal(rowOf(p, 'w-tau', 'grua').step, 'cotacao');
  assert.equal(rowOf(p, 'w-tau', 'elev').situation, 'sem_data');
  assert.equal(rowOf(p, 'w-tau', 'mo-alv').kind, 'mo');
  assert.deepEqual(
    rowOf(p, 'w-tau', 'aco').together.map(t => t.workCode),
    ['BRZ'],
  );
  assert.equal(p.works.find(w => w.workId === 'w-bio')!.status.inSchedule, false);
  assert.equal(p.works.find(w => w.workId === 'w-brz')!.status.calendarMissing, true);
});

test('especificação: entra na Claudia geral no lugar de listar_compras_previstas, explica a conta e aceita os filtros', () => {
  assert.equal(tool, 'consultar_suprimentos');
  assert.ok(GLOBAL_TOOL_SPECS.includes(SUPPLY_TOOL_SPEC));
  assert.ok(!GLOBAL_TOOL_SPECS.some(s => s.name === 'listar_compras_previstas'));
  for (const piece of [
    'macrofluxo padrão',
    'necessidade em obra',
    'dias úteis do calendário da obra',
    'Cotar junto',
    'Sem data',
    'pacotes de compra',
    'Configurações › Suprimentos',
    'Configurações › Macrofluxo padrão',
    'Atividade padrão',
    'módulo Suprimentos',
    'Só leitura',
  ])
    assert.ok(SUPPLY_TOOL_SPEC.description.includes(piece), `descrição sem "${piece}"`);
  const properties = SUPPLY_TOOL_SPEC.input_schema.properties as Record<string, { enum?: string[]; description: string }>;
  assert.deepEqual(Object.keys(properties), ['obra', 'foco', 'insumo', 'situacao', 'tipo', 'dias']);
  assert.deepEqual(properties.foco.enum, ['cronograma', 'contratacao', 'faltas', 'cotar_junto']);
  assert.deepEqual(properties.situacao.enum, [
    'atrasada',
    'urgente',
    'proximos_90',
    'programada',
    'andamento',
    'contratada',
    'iniciado',
    'sem_data',
    'todas',
  ]);
  assert.deepEqual(properties.tipo.enum, ['mat', 'eqp', 'mo', 'todos']);
  assert.ok(properties.obra.description.includes('todas as obras'));
  assert.ok(properties.obra.description.includes('obra da tela'));
  assert.equal(SUPPLY_TOOL_SPEC.input_schema.additionalProperties, false);
});

test('parseSupplyInput: foco, situação pela chave ou pelo rótulo, tipo pela etiqueta, dias na janela, erros em português', () => {
  assert.deepEqual(parseSupplyInput({}), { ok: true, value: { foco: 'cronograma' } });
  assert.deepEqual(parseSupplyInput({ foco: 'Cotar junto', insumo: ' aço ', situacao: 'Atrasada', tipo: 'EQP', dias: '30' }), {
    ok: true,
    value: { foco: 'cotar_junto', insumo: 'aço', situacao: 'atrasada', tipo: 'eqp', dias: 30 },
  });
  assert.deepEqual(parseSupplyInput({ situacao: 'Próximos 90 dias' }).ok && parseSupplyInput({ situacao: 'Próximos 90 dias' }), {
    ok: true,
    value: { foco: 'cronograma', situacao: 'proximos_90' },
  });
  assert.deepEqual(parseSupplyInput({ situacao: 'Começar em até 30 dias', tipo: 'Mão de obra' }), {
    ok: true,
    value: { foco: 'cronograma', situacao: 'urgente', tipo: 'mo' },
  });
  assert.deepEqual(parseSupplyInput({ foco: 'contratação', situacao: 'sem data', tipo: 'todos' }), {
    ok: true,
    value: { foco: 'contratacao', situacao: 'sem_data', tipo: 'todos' },
  });
  const focus = parseSupplyInput({ foco: 'pacotes' });
  assert.ok(!focus.ok && focus.error.includes('Foco "pacotes" inválido'));
  const situation = parseSupplyInput({ situacao: 'vencida' });
  assert.ok(!situation.ok && situation.error.includes('Situação "vencida" inválida'));
  const kind = parseSupplyInput({ tipo: 'serviço' });
  assert.ok(!kind.ok && kind.error.includes('Tipo "serviço" inválido'));
  const days = parseSupplyInput({ dias: 1000 });
  assert.ok(!days.ok && days.error.includes('0 a 730'));
  assert.ok(!parseSupplyInput({ dias: 2.5 }).ok);
});

test('sem carregador, sem módulo e sem migração: textos próprios, sem inventar contratação', async () => {
  const missing = await runGlobalTool(tool, {}, gctx());
  assert.equal(missing.result, 'O cronograma de suprimentos (aba Suprimentos do Dashboard geral) ainda não está disponível no sistema.');
  assert.equal(missing.error, undefined);
  assert.deepEqual(missing.workIds, []);

  const denied = await runGlobalTool(tool, {}, gctx({ loader: loaderWith(async () => null) }));
  assert.ok(denied.error && denied.result.includes('módulo Suprimentos'));

  const unavailable = await runGlobalTool(
    tool,
    {},
    gctx({ loader: loaderWith(async () => ({ available: false, message: 'Aplique a migração 0078.' })) }),
  );
  assert.ok(unavailable.error && unavailable.result === 'Aplique a migração 0078.');

  const failed = await runGlobalTool(tool, {}, gctx({ loader: loaderWith(() => Promise.reject(new Error('sem conexão'))) }));
  assert.ok(failed.error && failed.result.includes('Não foi possível ler o cronograma de suprimentos agora'));

  // Entrada inválida é recusada antes de ler.
  let reads = 0;
  const invalid = await runGlobalTool(
    tool,
    { situacao: 'vencida' },
    gctx({
      loader: loaderWith(async () => {
        reads++;
        return portfolio();
      }),
    }),
  );
  assert.ok(invalid.error && reads === 0);
});

test('todas as obras: o retrato por situação, a lista por urgência sem mão de obra e serviço iniciado, e os avisos', async () => {
  const p = portfolio();
  const out = await run({}, p);
  assert.equal(out.error, undefined);
  assert.equal(out.consulted, 'Suprimentos');
  // A obra da tela (Tauá) não recorta: sem "obra", valem todas as obras lidas, como na aba.
  assert.deepEqual(out.workIds, ['w-tau', 'w-brz', 'w-bio']);
  const lines = out.result.split('\n');
  assert.equal(
    lines[0],
    'Cronograma de suprimentos (aba Suprimentos do Dashboard geral) · hoje 15/12/2026 · 2 obras no cronograma (TAU, BRZ) de 3 obras lidas.',
  );
  // O retrato conta material e equipamento (D8) sem serviço iniciado (regra 12): a mesma conta da tela.
  const visible = p.rows.filter(r => r.kind !== 'mo' && r.situation !== 'iniciado');
  assert.ok(lines[1].startsWith(`Retrato (material e equipamento, sem serviço iniciado): ${visible.length} contratações: `), lines[1]);
  assert.ok(lines[1].includes('1 em andamento'));
  assert.ok(
    lines[1].includes(': 2 atrasadas, 1 a começar em até 30 dias, 1 programada, 1 em andamento, 3 sem data. Cotar junto: 4.'),
    lines[1],
  );
  assert.ok(lines[1].endsWith('Fora: 1 com o serviço já iniciado (situacao "todas" para ver); 2 de mão de obra (tipo "mo" ou "todos").'));
  assert.ok(lines[2].startsWith('Sem filtro: as contratações da tela'));
  // Uma linha por contratação, na ordem da tela (`bySupplyUrgency`): as atrasadas primeiro, as sem data no fim.
  const listed = p.rows.filter(r => r.kind !== 'mo' && r.situation !== 'iniciado');
  assert.deepEqual(lines.slice(3, 3 + listed.length), listed.map(supplyLine));
  assert.deepEqual(
    listed.map(r => r.situation),
    ['atrasada', 'atrasada', 'urgente', 'programada', 'andamento', 'sem_data', 'sem_data', 'sem_data'],
  );
  const aco = rowOf(p, 'w-tau', 'aco');
  const acoLine = lines.find(l => l.includes('· TAU · Aço CA-50 (MAT)'))!;
  assert.ok(acoLine.startsWith(`${dmy(aco.start!)} · Atrasada (há `));
  assert.ok(
    acoLine.includes(`· TAU · Aço CA-50 (MAT) · necessidade 01/03/2027 · antecedência ${aco.leadDays} d.u. (interno 43 + fornecedor 20)`),
  );
  assert.ok(acoLine.includes('· etapa Não iniciada · cotar junto: BRZ '));
  assert.ok(!out.result.includes('Tapume'));
  const grua = lines.find(l => l.includes('· TAU · Grua (EQP)'))!;
  assert.ok(grua.includes('Em andamento (etapa Cotação até '));
  assert.ok(grua.includes('(interno 64 + fornecedor 30, a confirmar)'));
  assert.ok(grua.includes('etapa Cotação · Suprimentos · próxima ação: Cobrar 3 propostas (até 20/12/2026)'));
  assert.ok(lines.some(l => l === 'sem data · TAU · Elevador (EQP) · falta na Linha de Balanço: Elevadores'));
  assert.ok(!out.result.includes('Empreiteira de alvenaria'));
  assert.ok(
    out.result.includes(
      'Fora do cronograma (nenhum serviço ligado ao macrofluxo padrão; o de-para se faz em Configurações › Macrofluxo padrão): Bioma.',
    ),
  );
  assert.ok(out.result.includes('Sem calendário gravado na Linha de Balanço (a conta usa segunda a sexta, sem feriados): BRZ.'));
  assert.ok(
    out.result.includes(
      'Faltam atividades do macrofluxo padrão na Linha de Balanço (deixam contratações sem data; foco "faltas" para o detalhe): TAU 1, BRZ 2.',
    ),
  );
});

test('uma obra: só as contratações dela; obra fora da leitura e obra que falhou têm texto próprio', async () => {
  const out = await run({ obra: 'brizz' });
  assert.equal(out.consulted, 'Suprimentos · Brizz');
  assert.deepEqual(out.workIds, ['w-brz']);
  const lines = out.result.split('\n');
  assert.equal(lines[0], 'Cronograma de suprimentos (aba Suprimentos do Dashboard geral) · hoje 15/12/2026 · obra Brizz (BRZ).');
  assert.ok(!out.result.includes(' · TAU · '));
  assert.ok(out.result.includes('· BRZ · Aço CA-50 (MAT)'));
  assert.ok(!out.result.includes('Fora do cronograma'));

  const bio = await run({ obra: 'BIO' });
  assert.ok(bio.result.includes('A obra ainda não está no cronograma: nenhum serviço da Linha de Balanço ligado'));

  const old = await run({ obra: 'Antiga' });
  assert.ok(old.result.endsWith('A obra Antiga não entrou no cronograma de suprimentos: ele lê só as obras ativas liberadas à pessoa.'));
  assert.deepEqual(old.workIds, []);

  const failed = await run({ obra: 'Mozine' }, portfolio({ failedWorks: ['w-mzn'] }));
  assert.ok(failed.result.endsWith('Não foi possível ler a Linha de Balanço da obra Mozine agora. Tente de novo em instantes.'));

  // Em todas as obras, a que falhou aparece pelo nome (a resposta não a traz; o nome vem das obras da pessoa).
  const all = await run({ obra: 'todas' }, portfolio({ failedWorks: ['w-mzn'] }));
  assert.ok(all.result.includes('Não foi possível ler agora (a leitura da Linha de Balanço falhou): Mozine.'));

  const unknown = await run({ obra: 'Xablau' });
  assert.ok(unknown.error);
});

test('filtros de situação, insumo, tipo e dias valem só para a lista; o retrato fica inteiro', async () => {
  const base = (await run({})).result.split('\n')[1];
  const late = await run({ situacao: 'atrasada' });
  const lines = late.result.split('\n');
  assert.equal(lines[1], base);
  assert.ok(lines[2].startsWith('Filtros: situação Atrasada.'));
  assert.ok(lines.slice(3).every(l => !l || !l.includes('Em andamento') || l.startsWith('Faltam')));

  const steel = await run({ insumo: 'aco' });
  assert.ok(steel.result.includes('Filtros: insumo "aco". Lista (2 contratações, por urgência)'));
  assert.ok(!steel.result.includes('Grua (EQP)'));

  const labor = await run({ tipo: 'mo' });
  assert.ok(
    labor.result.split('\n')[1].startsWith('Retrato (mão de obra, sem serviço iniciado): 2 contratações: 1 programada, 1 sem data.'),
  );
  assert.ok(labor.result.includes('Empreiteira de alvenaria (MO)'));

  const all = await run({ situacao: 'todas', tipo: 'todos' });
  assert.ok(all.result.includes('Filtros: todas as situações, inclusive serviço iniciado; tipo todos os tipos.'));
  assert.ok(all.result.includes('Empreiteira de alvenaria (MO)'));

  // "dias": só as de "começar até" na janela (as atrasadas entram, as sem data saem).
  const soon = await run({ dias: 30 });
  assert.ok(soon.result.includes('começar até 14/01/2027 (30 dias a partir de hoje, com as já atrasadas)'));
  assert.ok(soon.result.includes('Aço CA-50 (MAT)'));
  assert.ok(!soon.result.includes('sem data · TAU · Elevador'));

  const none = await run({ insumo: 'vidro' });
  assert.ok(none.result.includes('Filtros: insumo "vidro". Nenhuma contratação nesse recorte.'));
});

test('foco contratacao: as datas de cada etapa, a assinatura, quem registrou e de onde vem a data', async () => {
  const p = portfolio();
  const grua = rowOf(p, 'w-tau', 'grua');
  const out = await run({ obra: 'Tauá', foco: 'contratacao', insumo: 'grua' }, p);
  const text = out.result;
  assert.ok(text.includes('Grua (Equipamento) · Tauá (TAU)'));
  assert.ok(text.includes(`Situação: Em andamento (etapa Cotação até ${dmy(grua.stepDue!)}).`));
  assert.ok(text.includes(`Necessidade em obra: 01/03/2027 (início do primeiro bloco) · fim do consumo 31/08/2027.`));
  assert.ok(
    text.includes(
      `Antecedência: ${grua.leadDays} dias úteis = fluxo interno 64 + fornecedor 30 (prazo do fornecedor a confirmar) · fonte: Cadastro do Suprimentos, 10/12/2026.`,
    ),
  );
  const eap = grua.milestones![0];
  assert.ok(text.includes(`Começar até: ${dmy(grua.start!)} (`));
  assert.ok(text.includes(`Etapas: EAP ${dmy(eap.from)} a ${dmy(eap.to)} (20 d.u.); 1ª alçada `));
  assert.ok(text.includes(`Assinatura: ${dmy(grua.signature!)}; fornecedor da assinatura até a necessidade.`));
  assert.ok(
    text.includes('Registrado: etapa Cotação · Suprimentos · próxima ação: Cobrar 3 propostas (até 20/12/2026) · fim previsto da etapa'),
  );
  assert.ok(text.includes('· última alteração por Giovanna S. em 10/12/2026.'));
  assert.ok(text.includes('De onde vem a data: Estrutura: EST - Estrutura T1 (12 blocos, 01/03/2027 a 31/08/2027).'));

  // Sem etapa registrada; e o cotar junto com a outra obra.
  const steel = await run({ obra: 'TAU', foco: 'contratacao', insumo: 'aço' }, p);
  assert.ok(steel.result.includes('Registrado: nada ainda (etapa Não iniciada, sem responsável nem próxima ação).'));
  assert.ok(steel.result.includes(`Cotar junto: Brizz, começar até ${dmy(rowOf(p, 'w-brz', 'aco').start!)}.`));

  // Sem data: o que falta na Linha de Balanço.
  const elev = await run({ obra: 'TAU', foco: 'contratacao', insumo: 'elevador' }, p);
  assert.ok(elev.result.includes('Situação: Sem data.'));
  assert.ok(elev.result.includes('Falta na Linha de Balanço (atividade que leva o insumo sem serviço ou sem bloco): Elevadores.'));

  const ask = await run({ foco: 'contratacao' }, p);
  assert.ok(ask.result.includes('Diga o insumo (e, de preferência, a obra)'));
  const nothing = await run({ foco: 'contratacao', insumo: 'vidro' }, p);
  assert.ok(nothing.result.includes('Nenhuma contratação de "vidro" nesse recorte'));
});

test('foco contratacao com muitas contratações casando: a lista curta para escolher', () => {
  const p = portfolio();
  const many: SupplyRow[] = Array.from({ length: 6 }, (_, i) => ({ ...rowOf(p, 'w-tau', 'aco'), key: `k${i}`, front: `Frente ${i}` }));
  const out = supplyReport({ ...p, rows: many }, {}, { foco: 'contratacao', insumo: 'aço' });
  assert.ok(out.text.includes('6 contratações casam com "aço": diga a obra ou o insumo exato.'));
  assert.ok(out.text.includes('Aço CA-50 (MAT) · frente Frente 5'));
});

test('foco faltas: as atividades do macrofluxo que faltam em cada obra e os insumos que ficam sem data', async () => {
  const out = await run({ foco: 'faltas' });
  const text = out.result;
  assert.ok(text.includes('Faltas na Linha de Balanço (atividades do macrofluxo padrão sem serviço ligado ou sem bloco lançado):'));
  assert.ok(text.includes('- Tauá (TAU): no cronograma · de-para 3 de 4 serviços ligados, 1 fora do padrão · 1 atividade faltando:'), text);
  assert.ok(text.includes('  ELE Elevadores (Equipamentos) · sem serviço ligado · sem data: Elevador (EQP)'));
  assert.ok(
    text.includes(
      '- Brizz (BRZ): no cronograma · de-para 1 de 1 serviço ligado · sem calendário gravado · 1 "não se aplica" · 2 atividades faltando:',
    ),
  );
  assert.ok(
    text.includes('  ALV Alvenaria (Vedação) · sem serviço ligado · sem data: Bloco cerâmico (MAT), Empreiteira de alvenaria (MO)'),
  );
  assert.ok(text.includes('- Bioma (BIO): fora do cronograma · de-para 0 de 1 serviço ligado, 1 sem ligação'));
  assert.ok(text.includes('"Não se aplica nesta obra"'));
  // No foco faltas o aviso resumido não se repete.
  assert.ok(!text.includes('foco "faltas" para o detalhe'));
});

test('foco cotar_junto: o mesmo insumo em mais de uma obra, com as datas de começar de cada uma', async () => {
  const p = portfolio();
  const out = await run({ foco: 'cotar_junto' }, p);
  const tau = rowOf(p, 'w-tau', 'aco');
  const brz = rowOf(p, 'w-brz', 'aco');
  assert.ok(out.result.includes('Cotar junto (o mesmo insumo em duas ou mais obras com "começar até" a até 60 dias um do outro):'));
  assert.ok(out.result.includes(`- Aço CA-50 (MAT): TAU ${dmy(tau.start!)} · Atrasada; BRZ ${dmy(brz.start!)} · `));
  // Numa obra só, a outra obra aparece pelo "cotar junto" da linha.
  const one = await run({ obra: 'Brizz', foco: 'cotar_junto' }, p);
  assert.ok(one.result.includes(`- Aço CA-50 (MAT): BRZ ${dmy(brz.start!)} · `));
  assert.ok(one.result.includes(`; TAU ${dmy(tau.start!)}`));
  const none = await run({ foco: 'cotar_junto', insumo: 'bloco' }, p);
  assert.ok(none.result.includes('Cotar junto: nenhum insumo com contratação em mais de uma obra a até 60 dias.'));
});

test('lista longa cortada com "e mais N" e catálogo sem insumo avisado', () => {
  const p = portfolio();
  const base = rowOf(p, 'w-tau', 'aco');
  const rows: SupplyRow[] = Array.from({ length: MAX_SUPPLY_LINES + 7 }, (_, i) => ({ ...base, key: `k${i}`, front: `F${i}` }));
  const out = supplyReport({ ...p, rows }, {}, { foco: 'cronograma' });
  assert.ok(out.text.includes(`Lista (${MAX_SUPPLY_LINES + 7} contratações, por urgência)`));
  assert.ok(out.text.includes('e mais 7 (peça uma obra, um insumo, uma situação ou "dias").'));
  const empty = supplyReport({ ...p, catalog: { ...p.catalog, items: [] }, rows: [] }, {}, { foco: 'cronograma' });
  assert.ok(empty.text.includes('Nenhum insumo ativo cadastrado (Configurações › Suprimentos)'));
});
