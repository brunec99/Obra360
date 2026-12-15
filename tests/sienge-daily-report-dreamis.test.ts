import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDailyContent, type DailyCrew, type DailyReport, type SiengeOption } from '../src/domain/daily-report';
import {
  buildSiengeDailyReport,
  crewLinkName,
  crewOptionKey,
  isDailyOwnCompany,
  resolveCrewLink,
  resolveCrewTypeId,
} from '../src/domain/sienge-daily-report';
import { siengeCrewMode, siengeEquipmentMode } from '../src/domain/sienge-account';
import { companiesToLink, crewTotals } from '../src/modules/diario/diary-model';
import {
  clearDailyReportCache,
  createDailyReport,
  deleteDailyReport,
  findSiengeUser,
  listDailyReportTypes,
  listDailyResources,
  normalizeDailyResources,
} from '../src/infrastructure/integrations/sienge/daily-report';

/** Diário de Obra no Sienge da Dreamis (Tauá), 05/12/2026: a mão de obra e o equipamento vão por INSUMO do
 * orçamento (modo `resource`), e toda chamada vai à conta da obra. O `fetch` é simulado: nada sai para a rede. */

/* ---------- montagem do corpo no modo `resource` ---------- */

const NOW = '2026-12-05T15:00:00.000Z';
const report = (over: Partial<DailyReport> = {}): DailyReport => ({
  ...emptyDailyContent(),
  id: 'r-1',
  workId: 'taua',
  date: '2026-12-04',
  status: 'draft',
  shifts: [{ key: 'morning', startTime: '07:00', finishTime: '12:00', weather: 'fine' }],
  equipments: [{ id: 'q-1', typeId: 5501, typeLabel: 'Escavadeira PC 200', quantity: 1, status: 'in_use' }],
  siengeBuildingId: null,
  siengeId: null,
  sentAt: null,
  sentBy: null,
  lastError: '',
  version: 1,
  createdBy: 'u-1',
  createdAt: NOW,
  updatedBy: 'u-1',
  updatedAt: NOW,
  ...over,
});
/** Os insumos de mão de obra como `listDailyResources` devolve (nome repetido leva o código). */
const LABOR: SiengeOption[] = [
  { id: 9, label: 'Engenheiro' },
  { id: 3, label: 'Carpinteiro' },
  { id: 2, label: 'Pedreiro' },
  { id: 11, label: 'Mestre Geral' },
  { id: 38, label: 'Ajudante (cód. 38)' },
  { id: 5551, label: 'Ajudante (cód. 5551)' },
];
/** A lista de presença do Tauá em 04/12/2026 (histograma), resumida. */
const CREWS: DailyCrew[] = [
  { company: 'DREAMIS ALBERTO FOLLONI SPE', role: 'Engenheiro civil', quantity: 2 },
  { company: 'DREAMIS ALBERTO FOLLONI SPE', role: 'Carpinteiro', quantity: 1 },
  { company: 'DREAMIS ALBERTO FOLLONI SPE', role: 'Mestre de obra', quantity: 1 },
  { company: 'LC NEW CONSTRUCAO CIVIL LTDA', role: 'Pedreiro', quantity: 2 },
  { company: 'TAKT', role: 'Pedreiro', quantity: 1 },
  { company: 'ALK', role: 'Carpinteiro', quantity: 3 },
  { company: 'CJK ENGENHARIA CIVIL LTDA', role: 'Ajudante', quantity: 4 },
];
const support = {
  siengeBuildingId: 1,
  locals: [],
  crewTypes: LABOR,
  siengeUserCode: 'ALICE.TAKT',
  dailyMode: 'resource' as const,
  // Ligações feitas pelo administrador: função → insumo (a chave é a função normalizada).
  companyLinks: [
    { companyKey: 'engenheiro civil', company: 'Engenheiro civil', crewTypeId: 9 },
    { companyKey: 'mestre de obra', company: 'Mestre de obra', crewTypeId: 11 },
  ],
};

test('modo resource: uma linha por insumo de mão de obra, somando as empresas da função, com resourceId', () => {
  const built = buildSiengeDailyReport({ report: report(), crews: CREWS, photos: [], support });
  assert.deepEqual(built.blocking, []);
  assert.deepEqual(built.body?.crews, [
    { resourceId: 9, quantity: 2, assignment: 'DIRECT_LABOR' },
    // Carpinteiro da Dreamis (própria) com o da ALK (terceira): vai como terceira, que não subestima o empreiteiro.
    { resourceId: 3, quantity: 4, assignment: 'THIRD_PARTY' },
    { resourceId: 11, quantity: 1, assignment: 'DIRECT_LABOR' },
    { resourceId: 2, quantity: 3, assignment: 'THIRD_PARTY' },
  ]);
  // Equipamento também por insumo.
  assert.deepEqual(built.body?.equipments, [{ resourceId: 5501, quantity: 1, status: 'IN_USE' }]);
  // "Ajudante" tem dois insumos no orçamento: não casa sozinho e avisa pela função.
  assert.deepEqual(built.warnings, ['Função sem insumo de mão de obra no Sienge (a mão de obra dela não segue): Ajudante 4.']);
  assert.ok(!JSON.stringify(built.body).includes('crewTypeId'));
  assert.ok(!JSON.stringify(built.body).includes('equipmentTypeId'));
});

test('modo type (ATR) continua por empresa e tipo de equipe', () => {
  const built = buildSiengeDailyReport({
    report: report(),
    crews: [{ company: 'AWA', role: 'Carpinteiro', quantity: 5 }],
    photos: [],
    support: { ...support, dailyMode: 'type', crewTypes: [{ id: 7, label: 'AWA' }], companyLinks: [] },
  });
  assert.deepEqual(built.body?.crews, [{ crewTypeId: 7, quantity: 5, assignment: 'THIRD_PARTY' }]);
  assert.deepEqual(built.body?.equipments, [{ equipmentTypeId: 5501, quantity: 1, status: 'IN_USE' }]);
  // Sem `dailyMode` (pacote antigo guardado no aparelho) é o modo `type`.
  const { dailyMode, ...old } = support;
  void dailyMode;
  const legacy = buildSiengeDailyReport({ report: report(), crews: [], photos: [], support: { ...old, crewTypes: [] } });
  assert.deepEqual(legacy.body?.equipments, [{ equipmentTypeId: 5501, quantity: 1, status: 'IN_USE' }]);
});

test('a chave da ligação é a função no modo resource e a empresa no type', () => {
  const crew = { company: 'ALK', role: 'Carpinteiro' };
  assert.equal(crewLinkName(crew, 'resource'), 'Carpinteiro');
  assert.equal(crewLinkName(crew, 'type'), 'ALK');
  assert.equal(crewLinkName(crew), 'ALK');
  assert.equal(resolveCrewTypeId('carpinteiro ', [], LABOR), 3);
  assert.equal(resolveCrewTypeId('Ajudante', [], LABOR), null);
  assert.deepEqual(companiesToLink(CREWS, LABOR, 'resource'), ['Ajudante', 'Engenheiro civil', 'Mestre de obra']);
  assert.deepEqual(companiesToLink([{ company: 'ALK', role: 'Carpinteiro', quantity: 1 }], [{ id: 1, label: 'ALK' }]), []);
});

/* ---------- modo da mão de obra por obra (08/12/2026): Brizz, da ATR, por função ---------- */

/** Insumos de mão de obra do orçamento do Brizz (ATR), como `listDailyResources` devolve: grupo "Pessoal /" no nome e
 * dois "Carpinteiro" (1637 e 1638), que levam o código. */
const BRIZZ_LABOR: SiengeOption[] = [
  { id: 1637, label: 'Pessoal / Carpinteiro (cód. 1637)' },
  { id: 1638, label: 'Pessoal / Carpinteiro (cód. 1638)' },
  { id: 1655, label: 'Pessoal / Pedreiro' },
  { id: 1657, label: 'Pessoal / Servente I' },
  { id: 1617, label: 'Pessoal / Almoxarife' },
  { id: 1563, label: 'Serviço de Montagem de Armaduras' },
];
const BRIZZ_CREWS: DailyCrew[] = [
  { company: 'ATR', role: 'Almoxarife', quantity: 1 },
  { company: 'MADRI', role: 'Pedreiro', quantity: 4 },
  { company: 'MADRI', role: 'Carpinteiro', quantity: 3 },
  { company: 'TRENTO', role: 'Servente', quantity: 5 },
  { company: 'ARGAILHA', role: 'Armador', quantity: 2 },
];

test('o modo da mão de obra é o da obra; o do equipamento, o da conta', () => {
  assert.equal(siengeCrewMode('atr', null), 'type');
  assert.equal(siengeCrewMode('atr', 'resource'), 'resource');
  assert.equal(siengeCrewMode('dreamis', undefined), 'resource');
  assert.equal(siengeCrewMode('dreamis', 'type'), 'type');
  assert.equal(siengeCrewMode('atr', 'insumo'), 'type');
  assert.equal(siengeEquipmentMode('atr'), 'type');
  assert.equal(siengeEquipmentMode('dreamis'), 'resource');
});

test('função casa com o insumo sem o grupo "Pessoal /"; nome repetido continua sem casar sozinho', () => {
  assert.equal(crewOptionKey('Pessoal / Pedreiro'), 'pedreiro');
  assert.equal(crewOptionKey('Pedreiro'), 'pedreiro');
  assert.equal(crewOptionKey('Serviço de Montagem / Armador'), 'servico de montagem / armador');
  assert.equal(resolveCrewTypeId('Pedreiro', [], BRIZZ_LABOR, 'resource'), 1655);
  assert.equal(resolveCrewTypeId('Almoxarife', [], BRIZZ_LABOR, 'resource'), 1617);
  assert.equal(resolveCrewTypeId('Carpinteiro', [], BRIZZ_LABOR, 'resource'), null);
  assert.equal(resolveCrewTypeId('Servente', [], BRIZZ_LABOR, 'resource'), null);
  assert.deepEqual(companiesToLink(BRIZZ_CREWS, BRIZZ_LABOR, 'resource'), ['Armador', 'Carpinteiro', 'Servente']);
});

test('obra da ATR por função: crews com resourceId e equipamento com equipmentTypeId no mesmo diário', () => {
  const built = buildSiengeDailyReport({
    report: report({ equipments: [{ id: 'q-1', typeId: 2, typeLabel: 'ESCAVADEIRA', quantity: 1, status: 'in_use' }] }),
    crews: BRIZZ_CREWS,
    photos: [],
    support: {
      ...support,
      siengeUserCode: 'WILMAR.ATR',
      crewTypes: BRIZZ_LABOR,
      dailyMode: 'resource',
      equipmentMode: 'type',
      companyLinks: [
        { companyKey: 'carpinteiro', company: 'Carpinteiro', crewTypeId: 1637 },
        { companyKey: 'servente', company: 'Servente', crewTypeId: 1657 },
        { companyKey: 'armador', company: 'Armador', crewTypeId: 1563 },
      ],
    },
  });
  assert.deepEqual(built.blocking, []);
  assert.deepEqual(built.warnings, []);
  assert.deepEqual(built.body?.crews, [
    { resourceId: 1617, quantity: 1, assignment: 'DIRECT_LABOR' },
    { resourceId: 1655, quantity: 4, assignment: 'THIRD_PARTY' },
    { resourceId: 1637, quantity: 3, assignment: 'THIRD_PARTY' },
    { resourceId: 1657, quantity: 5, assignment: 'THIRD_PARTY' },
    { resourceId: 1563, quantity: 2, assignment: 'THIRD_PARTY' },
  ]);
  assert.deepEqual(built.body?.equipments, [{ equipmentTypeId: 2, quantity: 1, status: 'IN_USE' }]);
});

test('ligação a insumo que não está na lista de mão de obra bloqueia o envio e diz qual trocar', () => {
  // O Tauá em 08/12/2026: "Operador de maquinas" ligado ao 5502 (categoria OTHER), que a API recusou.
  const links = [
    { companyKey: 'operador de maquinas', company: 'Operador de maquinas', crewTypeId: 5502 },
    { companyKey: 'engenheiro civil', company: 'Engenheiro civil', crewTypeId: 9 },
  ];
  assert.deepEqual(resolveCrewLink('Operador de maquinas', links, LABOR, 'resource'), { id: null, invalid: 5502 });
  assert.deepEqual(resolveCrewLink('Engenheiro civil', links, LABOR, 'resource'), { id: 9, invalid: null });
  // Sem a lista (Sienge fora), a ligação vale como está: não dá para saber se é inválida.
  assert.deepEqual(resolveCrewLink('Operador de maquinas', links, [], 'resource'), { id: 5502, invalid: null });
  // No modo `type` a lista de tipos não invalida a ligação (comportamento de antes).
  assert.deepEqual(resolveCrewLink('Operador de maquinas', links, LABOR, 'type'), { id: 5502, invalid: null });
  const built = buildSiengeDailyReport({
    report: report(),
    crews: [
      { company: 'CJK ENGENHARIA CIVIL LTDA', role: 'Operador de maquinas', quantity: 1 },
      { company: 'TECTER', role: 'Operador de maquinas', quantity: 2 },
      { company: 'DREAMIS ALBERTO FOLLONI SPE', role: 'Engenheiro civil', quantity: 2 },
      { company: 'DREAMIS ALBERTO FOLLONI SPE', role: 'Topógrafo', quantity: 1 },
    ],
    photos: [],
    support: { ...support, companyLinks: links },
  });
  assert.equal(built.body, null);
  assert.deepEqual(built.blocking, [
    'Função ligada a um insumo que o Sienge não aceita como mão de obra (não é de mão de obra no orçamento da obra, ou saiu dele): Operador de maquinas → cód. 5502. O administrador troca a ligação em "Ligações com o Sienge", seção Funções.',
  ]);
  // A função sem ligação nenhuma continua só aviso.
  assert.deepEqual(built.warnings, ['Função sem insumo de mão de obra no Sienge (a mão de obra dela não segue): Topógrafo 1.']);
  // Trocada a ligação para o insumo de mão de obra (7089, criado pelo usuário em 08/12/2026), segue.
  const fixed = buildSiengeDailyReport({
    report: report(),
    crews: [{ company: 'TECTER', role: 'Operador de maquinas', quantity: 2 }],
    photos: [],
    support: {
      ...support,
      crewTypes: [...LABOR, { id: 7089, label: 'Operador de maquinário' }],
      companyLinks: [{ companyKey: 'operador de maquinas', company: 'Operador de maquinas', crewTypeId: 7089 }],
    },
  });
  assert.deepEqual(fixed.blocking, []);
  assert.deepEqual(fixed.body?.crews, [{ resourceId: 7089, quantity: 2, assignment: 'THIRD_PARTY' }]);
});

test('a Dreamis é mão de obra direta só no diário', () => {
  assert.ok(isDailyOwnCompany('DREAMIS ALBERTO FOLLONI SPE'));
  assert.ok(isDailyOwnCompany('Dreamis Alberto Folloni SPE Ltda'));
  assert.ok(isDailyOwnCompany('TAKT'));
  assert.ok(isDailyOwnCompany('ATR'));
  assert.ok(!isDailyOwnCompany('LC NEW CONSTRUCAO CIVIL LTDA'));
  assert.deepEqual(crewTotals(CREWS.slice(0, 4)), { people: 6, own: 4, contractors: 2, companies: 2 });
});

/* ---------- lista de insumos do diário ---------- */

test('insumos do diário: os já usados nos diários primeiro (na mão de obra, só os LABOR), depois a categoria, e nome repetido com o código', () => {
  const budget = [
    { id: 2, description: 'Pedreiro', category: 'LABOR' },
    { id: 9, description: 'Engenheiro', category: 'LABOR' },
    { id: 38, description: 'Ajudante', category: 'LABOR' },
    { id: 5551, description: 'Ajudante', category: 'LABOR' },
    { id: 5502, description: 'Operador de maquinário', category: 'OTHER' },
    { id: 5486, description: 'Cimento', category: 'MATERIAL' },
    { id: 5835, description: 'Perfuratriz para tirante', category: 'MATERIAL' },
    { id: 5501, description: 'Escavadeira PC 200', category: 'EQUIPMENT' },
    { id: 5531, description: 'Mini escavadeira', category: 'EQUIPMENT' },
    { id: 4658, description: 'Baliza Para Voleibol', category: 'EQUIPMENT' },
  ];
  const recent = [
    {
      crews: [
        { resourceId: 5502, description: 'Operador de maquinário' },
        { resourceId: 9, description: 'Engenheiro' },
      ],
      equipments: [{ resourceId: 5501 }, { resourceId: 5835 }],
    },
    { crews: [{ resourceId: 9 }], equipments: [{ resourceId: 5501 }] },
  ];
  const lists = normalizeDailyResources(budget, recent);
  // O 5502 "Operador de maquinário" (OTHER) foi usado nos diários feitos à mão, mas a API recusa insumo que não é LABOR
  // em `crews[]` (Tauá, 08/12/2026): fica fora da lista de mão de obra.
  assert.deepEqual(lists.crewTypes, [
    { id: 9, label: 'Engenheiro' },
    { id: 38, label: 'Ajudante (cód. 38)' },
    { id: 5551, label: 'Ajudante (cód. 5551)' },
    { id: 2, label: 'Pedreiro' },
  ]);
  // No equipamento os usados entram mesmo de outra categoria (a Perfuratriz é MATERIAL e o Sienge aceitou).
  assert.deepEqual(lists.equipmentTypes, [
    { id: 5501, label: 'Escavadeira PC 200' },
    { id: 5835, label: 'Perfuratriz para tirante' },
    { id: 4658, label: 'Baliza Para Voleibol' },
    { id: 5531, label: 'Mini escavadeira' },
  ]);
  // Sem diários recentes, só as categorias.
  assert.deepEqual(
    normalizeDailyResources(budget, []).equipmentTypes.map(item => item.id),
    [4658, 5501, 5531],
  );
});

/* ---------- chamadas na conta da Dreamis ---------- */

type Call = { url: URL; method: string; headers: Record<string, string>; body: unknown };
const ATR = 'https://api.sienge.com.br/empresa-atr/public/api/v1';
const DREAMIS = 'https://api.sienge.com.br/dreamis/public/api/v1';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
const ENV_KEYS = [
  'SIENGE_SUBDOMAIN',
  'SIENGE_API_USER',
  'SIENGE_API_PASSWORD',
  'SIENGE_DREAMIS_SUBDOMAIN',
  'SIENGE_DREAMIS_API_USER',
  'SIENGE_DREAMIS_API_PASSWORD',
  'CONSUMO_RECEBER_TOKEN',
];
const realEnv = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
let calls: Call[] = [];
let replies: ((call: Call) => Response)[] = [];
const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

beforeEach(() => {
  calls = [];
  replies = [];
  clearDailyReportCache();
  process.env.SIENGE_SUBDOMAIN = 'empresa-atr';
  process.env.SIENGE_API_USER = 'usuario-atr';
  process.env.SIENGE_API_PASSWORD = 'senha-atr';
  process.env.SIENGE_DREAMIS_SUBDOMAIN = 'dreamis';
  process.env.SIENGE_DREAMIS_API_USER = 'usuario-dreamis';
  process.env.SIENGE_DREAMIS_API_PASSWORD = 'senha-dreamis';
  delete process.env.CONSUMO_RECEBER_TOKEN;
  globalThis.fetch = (async (input: URL | string, init: RequestInit = {}) => {
    const url = new URL(String(input));
    assert.ok(url.href.startsWith(`${ATR}/`) || url.href.startsWith(`${DREAMIS}/`), `chamada fora do Sienge simulado: ${url.href}`);
    const call: Call = { url, method: init.method ?? 'GET', headers: (init.headers ?? {}) as Record<string, string>, body: init.body };
    calls.push(call);
    const reply = replies.shift();
    if (!reply) throw new Error(`chamada inesperada: ${call.method} ${url.pathname}`);
    return reply(call);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const key of ENV_KEYS)
    if (realEnv[key] === undefined) delete process.env[key];
    else process.env[key] = realEnv[key];
});
const authOf = (call: Call) => call.headers.Authorization ?? call.headers.authorization;

test('tipos: a conta escolhe o Sienge e a credencial, e cada conta tem a própria memória', async () => {
  replies.push(() => json({ results: [{ id: 1, description: 'Ocorrência Dreamis', type: 'Event', isActive: true }] }));
  replies.push(() => json({ results: [{ id: 1, description: 'Ocorrência ATR', type: 'Event', isActive: true }] }));
  const dreamis = await listDailyReportTypes('dreamis');
  const atr = await listDailyReportTypes('atr');
  assert.equal(dreamis.eventTypes[0].label, 'Ocorrência Dreamis');
  assert.equal(atr.eventTypes[0].label, 'Ocorrência ATR');
  assert.ok(calls[0].url.href.startsWith(`${DREAMIS}/construction-daily-report/types`));
  assert.equal(authOf(calls[0]), basic('usuario-dreamis', 'senha-dreamis'));
  assert.ok(calls[1].url.href.startsWith(`${ATR}/construction-daily-report/types`));
  assert.equal(authOf(calls[1]), basic('usuario-atr', 'senha-atr'));
  // Da memória, sem chamar de novo.
  assert.equal((await listDailyReportTypes('dreamis')).eventTypes[0].label, 'Ocorrência Dreamis');
  assert.equal(calls.length, 2);
});

test('envio, exclusão e usuários vão ao Sienge da conta', async () => {
  replies.push(() => json({ id: 151 }, 201));
  const id = await createDailyReport(
    {
      buildingId: 1,
      date: '2026-12-04',
      shifts: [{ description: 'Morning', startTime: '07:00', finishTime: '12:00', weatherCondition: 'Fine' }],
      crews: [{ resourceId: 2, quantity: 2, assignment: 'DIRECT_LABOR' }],
    },
    'dreamis',
  );
  assert.equal(id, 151);
  assert.equal(calls[0].url.href, `${DREAMIS}/construction-daily-report`);
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(JSON.parse(String(calls[0].body)).crews, [{ resourceId: 2, quantity: 2, assignment: 'DIRECT_LABOR' }]);

  replies.push(() => new Response(null, { status: 204 }));
  await deleteDailyReport(1, 151, 'dreamis');
  assert.equal(calls[1].url.href, `${DREAMIS}/construction-daily-report/1/151`);

  replies.push(() => json({ results: [{ id: 'ALICE.TAKT', name: 'Alice', email: '', active: true }] }));
  const alice = await findSiengeUser('alice.takt', { account: 'dreamis' });
  assert.equal(alice?.name, 'Alice');
  assert.ok(calls[2].url.href.startsWith(`${DREAMIS}/users`));
  // O mesmo login não existe na ATR: a lista da ATR é outra leitura.
  replies.push(() => json({ results: [] }));
  assert.equal(await findSiengeUser('alice.takt'), null);
  assert.ok(calls[3].url.href.startsWith(`${ATR}/users`));
});

test('insumos do diário: o orçamento inteiro e os últimos diários, uma leitura só para pedidos simultâneos', async () => {
  replies.push(() =>
    json({
      results: [
        { id: 2, description: 'Pedreiro', category: 'LABOR' },
        { id: 5501, description: 'Escavadeira PC 200', category: 'EQUIPMENT' },
      ],
      resultSetMetadata: { count: 2 },
    }),
  );
  replies.push(() => json({ results: [{ id: 150, date: '2026-12-03' }] }));
  replies.push(() => json({ crews: [{ resourceId: 5502, description: 'Operador de maquinário' }], equipments: [] }));
  const [one, two] = await Promise.all([listDailyResources(1, 'dreamis'), listDailyResources(1, 'dreamis')]);
  assert.deepEqual(one, two);
  assert.equal(calls.length, 3);
  assert.ok(calls[0].url.href.startsWith(`${DREAMIS}/building-cost-estimations/1/resources`));
  assert.ok(calls[1].url.href.startsWith(`${DREAMIS}/construction-daily-report?`));
  assert.equal(calls[1].url.searchParams.get('buildingId'), '1');
  assert.equal(calls[2].url.href, `${DREAMIS}/construction-daily-report/1/150`);
  // O 5502 usado no diário recente não está no orçamento como LABOR: fica fora da mão de obra.
  assert.deepEqual(one.crewTypes, [{ id: 2, label: 'Pedreiro' }]);
  assert.deepEqual(one.equipmentTypes, [{ id: 5501, label: 'Escavadeira PC 200' }]);
  // Da memória.
  await listDailyResources(1, 'dreamis');
  assert.equal(calls.length, 3);
});

test('insumos do diário: diário recente que não abre não impede a lista', async () => {
  replies.push(() => json({ results: [{ id: 2, description: 'Pedreiro', category: 'LABOR' }] }));
  replies.push(() => json({ message: 'Acesso negado' }, 403));
  const lists = await listDailyResources(1, 'dreamis');
  assert.deepEqual(lists.crewTypes, [{ id: 2, label: 'Pedreiro' }]);
});
