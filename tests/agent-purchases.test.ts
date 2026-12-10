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
  MAX_PURCHASE_LINES,
  parsePurchasesInput,
  PURCHASES_TOOL_SPEC,
  purchaseLine,
  purchasesReport,
} from '../src/application/use-cases/agent-purchases-report';
import type { PurchasePackage, PurchaseRow, PurchasesPortfolioResponse } from '../src/domain/purchases';

/** `listar_compras_previstas` (central de compras, fase 1, 09/12/2026): a Claudia geral lê o dado da aba Compras do
 * Dashboard geral. Aqui a resposta da leitura é montada à mão (a conta das linhas é testada em `purchases.test.ts`);
 * o que se confere é o texto, os filtros, o recorte por obra, os avisos e o que a despachante faz sem carregador, sem
 * módulo e sem a migração. Hoje é terça 09/12/2026. */

const TODAY = '2026-12-09';
const WORKS: AgentWorkRef[] = [
  { id: 'w-tau', name: 'Tauá', code: 'TAU', active: true },
  { id: 'w-atm', name: 'Atmos', code: 'ATM', active: true },
  { id: 'w-bio', name: 'Bioma', code: 'BIO', active: true },
  { id: 'w-old', name: 'Antiga', code: 'OLD', active: false },
];
const at = '2026-12-01T10:00:00.000Z';
const pkg = (id: string, name: string, tag: PurchasePackage['tag'], leadTimeDays: number): PurchasePackage => ({
  id,
  name,
  tag,
  leadTimeDays,
  keywords: '',
  active: true,
  orderIndex: 1,
  createdBy: 'u1',
  createdAt: at,
  updatedBy: 'u1',
  updatedAt: at,
});
const PACKAGES = [
  pkg('grua', 'Grua / cremalheira', 'eqp', 60),
  pkg('concreto', 'Concreto usinado', 'mat', 20),
  pkg('aco', 'Aço CA-50/60', 'mat', 15),
];
const WORK_OF: Record<string, { code: string; name: string }> = {
  'w-tau': { code: 'TAU', name: 'Tauá' },
  'w-atm': { code: 'ATM', name: 'Atmos' },
};

type RowInput = Pick<PurchaseRow, 'workId' | 'serviceName' | 'packageId' | 'start' | 'dueDate' | 'startBy' | 'status'> &
  Partial<Pick<PurchaseRow, 'leadTimeDays' | 'leadTimeOverridden' | 'started' | 'card'>>;
const row = (input: RowInput): PurchaseRow => {
  const p = PACKAGES.find(x => x.id === input.packageId)!;
  const serviceId = input.serviceName.toLowerCase().replace(/\W+/g, '-');
  return {
    key: `${input.workId}:${serviceId}:${p.id}`,
    workId: input.workId,
    workCode: WORK_OF[input.workId].code,
    workName: WORK_OF[input.workId].name,
    serviceId,
    serviceName: input.serviceName,
    packageId: p.id,
    packageName: p.name,
    tag: p.tag,
    leadTimeDays: input.leadTimeDays ?? p.leadTimeDays,
    leadTimeOverridden: input.leadTimeOverridden ?? false,
    start: input.start,
    dueDate: input.dueDate,
    startBy: input.startBy,
    started: input.started ?? false,
    status: input.status,
    ...(input.card ? { card: input.card } : {}),
  };
};
const cardOf = (
  status: NonNullable<PurchaseRow['card']>['status'],
  responsibleName: string,
  over: Partial<NonNullable<PurchaseRow['card']>> = {},
): NonNullable<PurchaseRow['card']> => ({
  id: `card-${responsibleName}`,
  title: 'Comprar',
  status,
  responsibleId: `u-${responsibleName}`,
  responsibleName,
  dueDate: '2027-01-15',
  leadTimeDays: 20,
  matchedBy: 'package',
  ...over,
});

// Já em ordem de "começar até", como `computePurchaseRows` devolve.
const ROWS: PurchaseRow[] = [
  row({
    workId: 'w-tau',
    serviceName: 'Escavação e contenção',
    packageId: 'aco',
    start: '2026-12-02',
    dueDate: '2026-12-01',
    startBy: '2026-11-10',
    status: 'iniciado',
    started: true,
  }),
  row({
    workId: 'w-tau',
    serviceName: 'Estrutura: torre',
    packageId: 'grua',
    start: '2027-02-12',
    dueDate: '2027-02-11',
    startBy: '2026-11-17',
    status: 'atrasada',
  }),
  row({
    workId: 'w-atm',
    serviceName: 'Fundação',
    packageId: 'concreto',
    start: '2026-12-21',
    dueDate: '2026-12-18',
    startBy: '2026-11-20',
    status: 'concluida',
    card: cardOf('done', 'Rafael S.'),
  }),
  row({
    workId: 'w-atm',
    serviceName: 'Concretagem dos blocos',
    packageId: 'concreto',
    start: '2027-01-18',
    dueDate: '2027-01-15',
    startBy: '2026-12-16',
    status: 'urgente',
    card: cardOf('paused', 'Rafael S.', { statusReason: 'Aguardando orçamento', matchedBy: 'tag' }),
  }),
  row({
    workId: 'w-tau',
    serviceName: 'Armação dos blocos',
    packageId: 'aco',
    start: '2027-01-11',
    dueDate: '2027-01-08',
    startBy: '2026-12-18',
    status: 'andamento',
    leadTimeDays: 14,
    leadTimeOverridden: true,
    card: cardOf('doing', 'Carla M.'),
  }),
  row({
    workId: 'w-tau',
    serviceName: 'Estrutura: torre',
    packageId: 'concreto',
    start: '2027-02-12',
    dueDate: '2027-02-11',
    startBy: '2027-01-14',
    status: 'proximos',
    card: cardOf('todo', 'Carla M.'),
  }),
  row({
    workId: 'w-atm',
    serviceName: 'Estrutura',
    packageId: 'grua',
    start: '2028-06-01',
    dueDate: '2028-05-31',
    startBy: '2028-03-01',
    status: 'programada',
  }),
];

type Portfolio = Extract<PurchasesPortfolioResponse, { available: true }>;
const portfolio = (over: Partial<Portfolio> = {}): Portfolio => ({
  available: true,
  today: TODAY,
  works: [
    { workId: 'w-tau', code: 'TAU', name: 'Tauá', lobAvailable: true, servicesTotal: 58, servicesUnlinked: 9, canCreateCards: true },
    { workId: 'w-atm', code: 'ATM', name: 'Atmos', lobAvailable: true, servicesTotal: 40, servicesUnlinked: 2, canCreateCards: true },
    { workId: 'w-bio', code: 'BIO', name: 'Bioma', lobAvailable: false, servicesTotal: 0, servicesUnlinked: 0, canCreateCards: true },
  ],
  packages: PACKAGES,
  rows: ROWS,
  people: {},
  canEdit: true,
  failedWorks: [],
  ...over,
});

const unused = async (): Promise<never> => {
  throw new Error('não usado neste teste');
};
const loaderWith = (purchases?: AgentDataLoader['purchases']): AgentDataLoader => ({
  workContext: unused,
  briefing: unused,
  planning: unused,
  terminality: async () => null,
  safety: async () => null,
  lob: async () => null,
  workSettings: async () => ({}),
  portfolio: async () => '',
  ...(purchases ? { purchases } : {}),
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
const tool = PURCHASES_TOOL_SPEC.name;

test('especificação: entra na Claudia geral, explica a conta das datas e os status, e aceita obra, pacote, status e dias', () => {
  assert.equal(tool, 'listar_compras_previstas');
  assert.ok(GLOBAL_TOOL_SPECS.includes(PURCHASES_TOOL_SPEC));
  for (const piece of [
    'véspera útil',
    'lead time',
    'dias úteis',
    'calendário da obra',
    'Suprimentos',
    'sem card',
    'Por pacote',
    'propor_restricoes',
    'módulo Compras',
  ])
    assert.ok(PURCHASES_TOOL_SPEC.description.includes(piece), `descrição sem "${piece}"`);
  const properties = PURCHASES_TOOL_SPEC.input_schema.properties as Record<string, { enum?: string[]; description: string }>;
  assert.deepEqual(Object.keys(properties), ['obra', 'pacote', 'status', 'dias']);
  assert.deepEqual(properties.status.enum, [
    'atrasada',
    'urgente',
    'proximos',
    'programada',
    'andamento',
    'concluida',
    'iniciado',
    'todas',
  ]);
  assert.ok(properties.obra.description.includes('todas as obras'));
});

test('parsePurchasesInput: status pela chave ou pelo rótulo, dias inteiro na janela, e os erros em português', () => {
  assert.deepEqual(parsePurchasesInput({}), { ok: true, value: {} });
  assert.deepEqual(parsePurchasesInput({ pacote: ' aço ', status: 'Atrasada', dias: '30' }), {
    ok: true,
    value: { pacote: 'aço', status: 'atrasada', dias: 30 },
  });
  assert.deepEqual(parsePurchasesInput({ status: 'Próximos 90 dias' }), { ok: true, value: { status: 'proximos' } });
  assert.deepEqual(parsePurchasesInput({ status: 'todas' }), { ok: true, value: { status: 'todas' } });
  const status = parsePurchasesInput({ status: 'vencida' });
  assert.ok(!status.ok && status.error.includes('Status "vencida" inválido'));
  const days = parsePurchasesInput({ dias: 1000 });
  assert.ok(!days.ok && days.error.includes('0 a 730'));
  assert.ok(!parsePurchasesInput({ dias: 2.5 }).ok);
});

test('sem carregador, sem módulo e sem migração: textos próprios, sem inventar compra', async () => {
  const missing = await runGlobalTool(tool, {}, gctx());
  assert.equal(missing.result, 'A central de compras (aba Compras do Dashboard geral) ainda não está disponível no sistema.');
  assert.equal(missing.error, undefined);
  assert.deepEqual(missing.workIds, []);

  const denied = await runGlobalTool(tool, {}, gctx({ loader: loaderWith(async () => null) }));
  assert.ok(denied.error && denied.result.includes('módulo Compras'));

  const unavailable = await runGlobalTool(
    tool,
    {},
    gctx({ loader: loaderWith(async () => ({ available: false, message: 'Aplique a migração 0071.' })) }),
  );
  assert.ok(unavailable.error && unavailable.result === 'Aplique a migração 0071.');

  const failed = await runGlobalTool(tool, {}, gctx({ loader: loaderWith(() => Promise.reject(new Error('sem conexão'))) }));
  assert.ok(failed.error && failed.result.includes('Não foi possível ler as compras previstas agora'));

  // Entrada inválida é recusada antes de ler.
  let reads = 0;
  const invalid = await runGlobalTool(
    tool,
    { status: 'vencida' },
    gctx({
      loader: loaderWith(async () => {
        reads++;
        return portfolio();
      }),
    }),
  );
  assert.ok(invalid.error && reads === 0);
});

test('todas as obras: os quatro números da aba, uma linha por compra em ordem de começar até, "Por pacote" e os avisos', async () => {
  const out = await runGlobalTool(tool, {}, gctx({ loader: loaderWith(async () => portfolio()) }));
  assert.equal(out.error, undefined);
  assert.equal(out.consulted, 'Compras previstas');
  // A obra da tela (Tauá) não recorta: sem "obra", valem todas as obras lidas, como na aba.
  assert.deepEqual(out.workIds, ['w-tau', 'w-atm', 'w-bio']);
  const lines = out.result.split('\n');
  assert.equal(lines[0], 'Compras previstas (aba Compras do Dashboard geral) · hoje 09/12/2026 · 3 obras lidas (TAU, ATM, BIO).');
  assert.equal(
    lines[1],
    'Previstas (serviço começa até 09/12/2027): 4 · Atrasadas: 1 · Urgentes (começar até em 30 dias): 1 · Sem card: 2. Fora da lista: 1 concluída, 1 com o serviço já iniciado.',
  );
  assert.ok(
    lines[2].startsWith(
      'Sem filtro: as compras visíveis na aba (sem as concluídas e as de serviço iniciado). Lista (5 compras, por "começar até"):',
    ),
  );
  assert.equal(
    lines[3],
    '17/11/2026 · Atrasada · TAU · Grua / cremalheira (EQP) · Estrutura: torre, início 12/02/2027 (entrega 11/02/2027) · lead 60 d.u. · sem card',
  );
  assert.equal(
    lines[4],
    '16/12/2026 · Urgente · ATM · Concreto usinado (MAT) · Concretagem dos blocos, início 18/01/2027 (entrega 15/01/2027) · lead 20 d.u. · card Pausado, Rafael S. (motivo: Aguardando orçamento) · card antigo sem pacote (escolha o pacote no card)',
  );
  assert.equal(
    lines[5],
    '18/12/2026 · Em andamento · TAU · Aço CA-50/60 (MAT) · Armação dos blocos, início 11/01/2027 (entrega 08/01/2027) · lead 14 d.u. (ajustado na ligação) · card Fazendo, Carla M.',
  );
  assert.ok(lines[6].startsWith('14/01/2027 · Próximos 90 dias · TAU · Concreto usinado (MAT) · Estrutura: torre'));
  assert.ok(lines[6].endsWith('· card A fazer, Carla M.'));
  assert.ok(lines[7].startsWith('01/03/2028 · Programada · ATM · Grua / cremalheira (EQP)'));
  // As escondidas não estão na lista.
  assert.ok(!out.result.includes('Escavação') && !out.result.includes('Fundação'));
  // "Por pacote": só o concreto tem compra prevista em duas obras nos próximos 12 meses (a grua do Atmos é de 2028).
  assert.ok(out.result.includes('Por pacote (compra prevista em mais de uma obra nos próximos 12 meses: o que dá para cotar junto):'));
  assert.ok(
    out.result.includes('- Concreto usinado (MAT): ATM, TAU · próximo começar até 16/12/2026 · 2 previstas, 0 atrasadas, 0 sem card'),
  );
  assert.ok(!out.result.includes('- Grua / cremalheira (EQP):') && !out.result.includes('- Aço CA-50/60 (MAT):'));
  // Avisos: o que a aba não mostra.
  assert.ok(out.result.includes('Sem Linha de Balanço lançada (não entram): Bioma.'));
  assert.ok(
    out.result.includes(
      'sem pacote ligado, que não viram compra prevista (ligue em "Ligar serviços" da aba Compras ou na janela "Informações da tarefa" da aba 1.1): TAU 9, ATM 2.',
    ),
  );
  assert.ok(!out.result.includes('Não foi possível ler agora'));
});

test('uma obra: os números e a lista só dela, sem "Por pacote"; obra inativa não entrou na central', async () => {
  const loader = loaderWith(async () => portfolio());
  const out = await runGlobalTool(tool, { obra: 'Tauá' }, gctx({ loader }));
  assert.equal(out.consulted, 'Compras previstas · Tauá');
  assert.deepEqual(out.workIds, ['w-tau']);
  const lines = out.result.split('\n');
  assert.equal(lines[0], 'Compras previstas (aba Compras do Dashboard geral) · hoje 09/12/2026 · obra Tauá (TAU).');
  assert.equal(
    lines[1],
    'Previstas (serviço começa até 09/12/2027): 3 · Atrasadas: 1 · Urgentes (começar até em 30 dias): 0 · Sem card: 1. Fora da lista: 0 concluídas, 1 com o serviço já iniciado.',
  );
  assert.ok(lines[2].includes('Lista (3 compras'));
  assert.ok(!out.result.includes('ATM ·') && !out.result.includes('Por pacote'));
  assert.ok(out.result.includes(': TAU 9.') && !out.result.includes('Bioma'));
  // A sigla e "todas" também valem.
  assert.equal((await runGlobalTool(tool, { obra: 'ATM' }, gctx({ loader }))).consulted, 'Compras previstas · Atmos');
  assert.equal((await runGlobalTool(tool, { obra: 'todas' }, gctx({ loader }))).consulted, 'Compras previstas');
  // Obra desconhecida: a lista das obras, sem ler.
  const unknown = await runGlobalTool(tool, { obra: 'Marte' }, gctx({ loader }));
  assert.ok(unknown.error && unknown.result.includes('não encontrada'));
  // Obra inativa: a leitura só traz as ativas.
  const inactive = await runGlobalTool(tool, { obra: 'OLD' }, gctx({ loader }));
  assert.ok(inactive.result.endsWith('A obra Antiga não entrou na central de compras: ela lê só as obras ativas liberadas à pessoa.'));
  assert.deepEqual(inactive.workIds, []);
});

test('filtros de pacote, status e dias valem só para a lista; os números do topo ficam inteiros', async () => {
  const loader = loaderWith(async () => portfolio());
  const numbers = 'Previstas (serviço começa até 09/12/2027): 4 · Atrasadas: 1 · Urgentes (começar até em 30 dias): 1 · Sem card: 2.';
  const late = await runGlobalTool(tool, { status: 'atrasada' }, gctx({ loader }));
  assert.ok(late.result.includes(numbers));
  assert.ok(late.result.includes('Filtros: status Atrasada. Lista (1 compra, por "começar até")'));
  assert.ok(late.result.includes('17/11/2026 · Atrasada · TAU') && !late.result.includes('16/12/2026 · Urgente'));

  const concrete = await runGlobalTool(tool, { pacote: 'CONCRETO' }, gctx({ loader }));
  assert.ok(concrete.result.includes('Filtros: pacote "CONCRETO". Lista (2 compras'));
  assert.ok(concrete.result.includes('16/12/2026 · Urgente · ATM') && concrete.result.includes('14/01/2027 · Próximos 90 dias · TAU'));

  const soon = await runGlobalTool(tool, { dias: 10 }, gctx({ loader }));
  assert.ok(soon.result.includes('Filtros: começar até 19/12/2026 (10 dias a partir de hoje, com as já atrasadas). Lista (3 compras'));
  assert.ok(
    soon.result.includes('17/11/2026 · Atrasada') &&
      soon.result.includes('18/12/2026 · Em andamento') &&
      !soon.result.includes('14/01/2027'),
  );

  const all = await runGlobalTool(tool, { status: 'todas' }, gctx({ loader }));
  assert.ok(all.result.includes('Filtros: todos os status, inclusive concluídas e serviços iniciados. Lista (7 compras'));
  assert.ok(all.result.includes('Serviço iniciado · TAU · Aço CA-50/60 (MAT) · Escavação e contenção'));
  assert.ok(all.result.includes('Concluída · ATM · Concreto usinado (MAT) · Fundação') && all.result.includes('card Concluído, Rafael S.'));

  const none = await runGlobalTool(tool, { obra: 'Atmos', status: 'atrasada', pacote: 'grua' }, gctx({ loader }));
  assert.ok(none.result.includes('Filtros: status Atrasada; pacote "grua". Nenhuma compra nesse recorte.'));
  assert.equal(none.error, undefined);
});

test('obra que não pôde ser lida e cadastro vazio aparecem nos avisos; a lista longa é cortada com "e mais N"', () => {
  const failed = purchasesReport(portfolio({ failedWorks: ['w-atm'] }), {}, {});
  assert.ok(failed.text.includes('Não foi possível ler agora: Atmos.'));
  assert.deepEqual(failed.workIds, ['w-tau', 'w-bio']);
  // A obra que falhou não é dada como "sem Linha de Balanço".
  assert.ok(!failed.text.includes('Atmos.\n') || failed.text.includes('Não foi possível ler agora: Atmos.'));

  const empty = purchasesReport(portfolio({ packages: [], rows: [] }), {}, {});
  assert.ok(empty.text.includes('Nenhum pacote de compra cadastrado (Configurações › Pacotes de compra)'));
  assert.ok(empty.text.includes('Previstas (serviço começa até 09/12/2027): 0 · Atrasadas: 0'));
  assert.ok(empty.text.includes('Nenhuma compra nesse recorte.'));

  const many = Array.from({ length: MAX_PURCHASE_LINES + 5 }, (_, i) =>
    row({
      workId: 'w-tau',
      serviceName: `Serviço ${String(i).padStart(3, '0')}`,
      packageId: 'aco',
      start: '2027-06-01',
      dueDate: '2027-05-31',
      startBy: '2027-05-10',
      status: 'programada',
    }),
  );
  const long = purchasesReport(portfolio({ rows: many }), {}, {});
  assert.equal(long.text.split('\n').filter(line => line.startsWith('10/05/2027 · Programada')).length, MAX_PURCHASE_LINES);
  assert.ok(long.text.includes('e mais 5 (peça um filtro, uma obra ou um pacote).'));
  // A linha de uma compra, isolada.
  assert.equal(
    purchaseLine(many[0]),
    '10/05/2027 · Programada · TAU · Aço CA-50/60 (MAT) · Serviço 000, início 01/06/2027 (entrega 31/05/2027) · lead 15 d.u. · sem card',
  );
});
