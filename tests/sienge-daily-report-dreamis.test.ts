import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDailyContent, type DailyCrew, type DailyReport, type SiengeOption } from '../src/domain/daily-report';
import { buildSiengeDailyReport, crewLinkName, isDailyOwnCompany, resolveCrewTypeId } from '../src/domain/sienge-daily-report';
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
  assert.deepEqual(built.warnings, ['Função sem insumo de mão de obra no Sienge (a mão de obra dela não segue): Ajudante.']);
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

test('a Dreamis é mão de obra direta só no diário', () => {
  assert.ok(isDailyOwnCompany('DREAMIS ALBERTO FOLLONI SPE'));
  assert.ok(isDailyOwnCompany('Dreamis Alberto Folloni SPE Ltda'));
  assert.ok(isDailyOwnCompany('TAKT'));
  assert.ok(isDailyOwnCompany('ATR'));
  assert.ok(!isDailyOwnCompany('LC NEW CONSTRUCAO CIVIL LTDA'));
  assert.deepEqual(crewTotals(CREWS.slice(0, 4)), { people: 6, own: 4, contractors: 2, companies: 2 });
});

/* ---------- lista de insumos do diário ---------- */

test('insumos do diário: os já usados nos diários primeiro, depois a categoria, e nome repetido com o código', () => {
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
  assert.deepEqual(lists.crewTypes, [
    { id: 9, label: 'Engenheiro' },
    { id: 5502, label: 'Operador de maquinário' },
    { id: 38, label: 'Ajudante (cód. 38)' },
    { id: 5551, label: 'Ajudante (cód. 5551)' },
    { id: 2, label: 'Pedreiro' },
  ]);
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
  assert.deepEqual(one.crewTypes, [
    { id: 5502, label: 'Operador de maquinário' },
    { id: 2, label: 'Pedreiro' },
  ]);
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
