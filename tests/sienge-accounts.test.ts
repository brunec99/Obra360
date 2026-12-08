import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { GET as getSettings, PUT as putSettings } from '../src/app/api/work-settings/route';
import { GET as getEnterprises } from '../src/app/api/sienge/enterprises/route';
import { GET as getBudget } from '../src/app/api/sienge/budget/route';
import { siengeNotConfiguredMessage } from '../src/infrastructure/integrations/sienge/client';
import { atrSiengeBuildingId } from '../src/domain/sienge-account';
import { matchFvsWork, type FvsWork } from '../src/domain/fvs';
import { FVS_CONSULTA_URL, resetFvsWorksCache } from '../src/infrastructure/integrations/fvs/client';
import { PORTAL_MESSAGES, resetSstWorkersCache } from '../src/infrastructure/integrations/fvs/sst-workers';
import { readPortalForWork } from '../src/infrastructure/presence-service';
import { createAgentDataLoader } from '../src/infrastructure/agent/global-data';

/** Contas do Sienge (05/12/2026): Configurações da obra, empreendimentos, orçamento, lista de presença e FVS com o
 * Tauá no Sienge da Dreamis. Banco (Supabase), Sienge e FVS são simulados pelo `fetch`: nada sai da máquina. O
 * perfil vem do acesso local sem login (`DEV_AUTH_BYPASS_PROFILE_ID`), que só vale com NODE_ENV=development. */

const SUPABASE = 'http://supabase.invalid';
Object.assign(process.env, {
  NODE_ENV: 'development',
  DEV_AUTH_BYPASS_PROFILE_ID: 'u-admin',
  NEXT_PUBLIC_SUPABASE_URL: SUPABASE,
  SUPABASE_SERVICE_ROLE_KEY: 'chave-de-teste',
  FVS_OBRA360_TOKEN: 'token-de-teste',
});
delete process.env.VERCEL;
// Sem o token do painel de consumo, a contagem das chamadas ao Sienge só avisa no log e não chama o `fetch`.
delete process.env.CONSUMO_RECEBER_TOKEN;

const SIENGE_ENV = {
  SIENGE_SUBDOMAIN: 'empresa-atr',
  SIENGE_API_USER: 'usuario-atr',
  SIENGE_API_PASSWORD: 'senha-atr',
  SIENGE_DREAMIS_SUBDOMAIN: 'dreamis',
  SIENGE_DREAMIS_API_USER: 'usuario-dreamis',
  SIENGE_DREAMIS_API_PASSWORD: 'senha-dreamis',
};

type Row = Record<string, unknown>;
interface Db {
  /** A coluna `work_settings.sienge_account` (migração 0067). */
  accountColumn: boolean;
  /** A coluna `work_settings.sienge_daily_mode` (migração 0070). */
  dailyModeColumn: boolean;
  role: string;
  settings: Map<string, Row>;
  works: Record<string, { name: string; code: string }>;
  upserts: Row[];
}
let db: Db;
interface SiengeCall {
  path: string;
  user: string;
}
let siengeCalls: SiengeCall[];
let fvsCalls: { consulta: string; obra_id?: string }[];

/** Obras da FVS e do portal: o código do Sienge que elas guardam é o da ATR. */
const FVS_WORKS: FvsWork[] = [
  { id: 'hub-um', nome: 'Obra Um', sigla: 'OUM', sienge_building_id: 1, fase: 'em_obra', ativo: true },
  { id: 'hub-tau', nome: 'Tauá', sigla: 'TAU', sienge_building_id: null, fase: 'em_obra', ativo: true },
];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const missingColumn = (column: string) => json({ code: '42703', message: `column work_settings.${column} does not exist` }, 400);
const pick = (row: Row, columns: string[]) => Object.fromEntries(columns.map(column => [column, row[column] ?? null]));

function supabase(url: URL, method: string, body: unknown): Response {
  const table = url.pathname.replace('/rest/v1/', '');
  const eq = (key: string) => url.searchParams.get(key)?.replace(/^eq\./, '') ?? '';
  const columns = (url.searchParams.get('select') ?? '').split(',').map(c => c.trim());
  if (table === 'profiles')
    return json([
      {
        id: 'u-admin',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        name: 'Pessoa de teste',
        role: db.role,
        work_ids: Object.keys(db.works),
        module_access: [],
      },
    ]);
  if (table === 'works') {
    const work = db.works[eq('id')];
    return json(work ? [pick(work, columns)] : []);
  }
  if (table === 'work_settings') {
    if (method === 'GET') {
      if (!db.dailyModeColumn && columns.includes('sienge_daily_mode')) return missingColumn('sienge_daily_mode');
      if (!db.accountColumn && columns.includes('sienge_account')) return missingColumn('sienge_account');
      const row = db.settings.get(eq('work_id'));
      return json(row ? [pick(row, columns)] : []);
    }
    const row = body as Row;
    if (!db.dailyModeColumn && 'sienge_daily_mode' in row)
      return json({ code: 'PGRST204', message: 'sienge_daily_mode fora do esquema' }, 400);
    if (!db.accountColumn && 'sienge_account' in row) return json({ code: 'PGRST204', message: 'sienge_account fora do esquema' }, 400);
    db.upserts.push(row);
    db.settings.set(String(row.work_id), { ...db.settings.get(String(row.work_id)), ...row });
    return new Response(null, { status: 201 });
  }
  throw new Error(`tabela inesperada no banco simulado: ${table}`);
}

function sienge(url: URL, headers: Headers): Response {
  const [, subdomain, ...rest] = url.pathname.split('/');
  const path = `/${rest.join('/')}`.replace('/public/api/v1', '');
  const user = Buffer.from((headers.get('authorization') ?? '').replace('Basic ', ''), 'base64')
    .toString()
    .split(':')[0];
  siengeCalls.push({ path: `/${subdomain}${path}`, user });
  if (path === '/enterprises')
    return json({
      results: subdomain === 'dreamis' ? [{ id: 1, name: 'TAUÁ RESIDENCIAL' }] : [{ id: 32, name: 'ATMOS (ENG)' }],
    });
  if (/^\/building-cost-estimations\/\d+\/sheets$/.test(path)) return json({ results: [] });
  throw new Error(`rota inesperada no Sienge simulado: ${url.pathname}`);
}

function fvs(body: { consulta: string; obra_id?: string }): Response {
  fvsCalls.push(body);
  const at = '2026-12-05T10:00:00Z';
  if (body.consulta === 'obras') return json({ gerado_em: at, linhas: FVS_WORKS });
  if (body.consulta === 'sst_colaboradores_obra')
    return json({
      gerado_em: at,
      linhas: [
        {
          colaborador_id: 'w1',
          nome: 'FULANO DE TAL',
          empreiteiro_id: 'e1',
          razao_social: 'EMPREITEIRA FICTÍCIA LTDA',
          cnpj: null,
          funcao: 'PEDREIRO',
          pior_status_fora_integracao: 'em_dia',
          reprovado: 0,
          ressalva_vencida: 0,
          com_ressalva: 0,
          integrado_na_obra: true,
          pendencias: [],
        },
      ],
    });
  return json({ gerado_em: at, linhas: [] });
}

const realFetch = globalThis.fetch;
const realEnv = { ...process.env };
beforeEach(() => {
  db = {
    accountColumn: true,
    dailyModeColumn: true,
    role: 'admin',
    settings: new Map(),
    works: {
      'w-tau': { name: 'Tauá', code: 'TAU' },
      'w-um': { name: 'Obra Um da ATR', code: 'OUM' },
      'w-nova': { name: 'Obra Nova', code: 'NOV' },
    },
    upserts: [],
  };
  siengeCalls = [];
  fvsCalls = [];
  resetFvsWorksCache();
  resetSstWorkersCache();
  Object.assign(process.env, SIENGE_ENV);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? request?.method ?? 'GET';
    const headers = new Headers(init?.headers ?? request?.headers);
    const raw = init?.body ?? (request ? await request.text() : undefined);
    const body = typeof raw === 'string' && raw ? JSON.parse(raw) : undefined;
    if (url.origin === SUPABASE) return supabase(url, method, body);
    if (url.origin === 'https://api.sienge.com.br') return sienge(url, headers);
    if (url.href === FVS_CONSULTA_URL) return fvs(body);
    throw new Error(`chamada fora dos simulados: ${url.origin}${url.pathname}`);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const key of Object.keys(SIENGE_ENV))
    if (realEnv[key] === undefined) delete process.env[key];
    else process.env[key] = realEnv[key];
});

const readSettings = async (workId: string) => {
  const res = await getSettings(new NextRequest(`http://local/api/work-settings?workId=${workId}`));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const saveSettings = async (body: Record<string, unknown>) => {
  const res = await putSettings(new NextRequest('http://local/api/work-settings', { method: 'PUT', body: JSON.stringify(body) }));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const MIGRATION_0067 = 'Aplique a migração 0067_sienge_accounts.sql no Supabase para ligar a obra ao Sienge da Dreamis.';

test('configurações: a conta Dreamis é gravada com o empreendimento e lida de volta', async () => {
  const saved = await saveSettings({ workId: 'w-tau', siengeBuildingId: 1, siengeAccount: 'dreamis' });
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.body.siengeBuildingId, saved.body.siengeAccount, saved.body.siengeAccountAvailable], [1, 'dreamis', true]);
  assert.deepEqual(pick(db.upserts[0], ['work_id', 'sienge_building_id', 'sienge_account']), {
    work_id: 'w-tau',
    sienge_building_id: 1,
    sienge_account: 'dreamis',
  });
  const read = await readSettings('w-tau');
  assert.equal(read.status, 200);
  assert.deepEqual([read.body.siengeBuildingId, read.body.siengeAccount, read.body.siengeAccountAvailable], [1, 'dreamis', true]);
  // Salvar a semana 1 não mexe na conta.
  await saveSettings({ workId: 'w-tau', weekOneStart: '2026-10-12' });
  assert.equal(db.upserts[1].sienge_account, 'dreamis');
  assert.equal(db.upserts[1].sienge_building_id, 1);
});

test('configurações: desfazer a ligação volta a obra para a ATR; empreendimento sem conta é da ATR', async () => {
  db.settings.set('w-tau', { work_id: 'w-tau', sienge_building_id: 1, sienge_account: 'dreamis' });
  const undone = await saveSettings({ workId: 'w-tau', siengeBuildingId: null });
  assert.equal(undone.status, 200);
  assert.deepEqual([undone.body.siengeBuildingId, undone.body.siengeAccount], [null, 'atr']);
  assert.deepEqual(pick(db.upserts[0], ['sienge_building_id', 'sienge_account']), { sienge_building_id: null, sienge_account: 'atr' });
  // Tela antiga (só conhecia a ATR) manda só o empreendimento.
  db.settings.set('w-tau', { work_id: 'w-tau', sienge_building_id: 1, sienge_account: 'dreamis' });
  const old = await saveSettings({ workId: 'w-tau', siengeBuildingId: 32 });
  assert.deepEqual([old.body.siengeBuildingId, old.body.siengeAccount], [32, 'atr']);
});

test('configurações: conta só com empreendimento, conta inválida e só o administrador', async () => {
  const only = await saveSettings({ workId: 'w-tau', siengeAccount: 'dreamis' });
  assert.deepEqual([only.status, only.body.error], [400, 'Para trocar a conta do Sienge, escolha o empreendimento da conta nova.']);
  const empty = await saveSettings({ workId: 'w-tau', siengeBuildingId: null, siengeAccount: 'dreamis' });
  assert.deepEqual([empty.status, empty.body.error], [400, 'Para trocar a conta do Sienge, escolha o empreendimento da conta nova.']);
  const invalid = await saveSettings({ workId: 'w-tau', siengeBuildingId: 1, siengeAccount: 'outra' });
  assert.deepEqual([invalid.status, invalid.body.error], [400, 'Conta do Sienge inválida.']);
  db.role = 'manager';
  const manager = await saveSettings({ workId: 'w-tau', siengeBuildingId: 1, siengeAccount: 'dreamis' });
  assert.deepEqual([manager.status, manager.body.error], [403, 'Só o administrador liga a obra ao Sienge.']);
  assert.equal(db.upserts.length, 0);
});

const MIGRATION_0070 =
  'Aplique a migração 0070_sienge_daily_mode.sql no Supabase para escolher como a mão de obra do Diário de Obra vai ao Sienge.';

test('configurações: o modo da mão de obra do diário é gravado por obra e lido de volta; nulo volta ao padrão da conta', async () => {
  db.settings.set('w-um', { work_id: 'w-um', sienge_building_id: 32, sienge_account: 'atr', sienge_daily_mode: null });
  const before = await readSettings('w-um');
  assert.deepEqual([before.body.siengeDailyMode, before.body.siengeDailyModeAvailable], [null, true]);
  // O Brizz (ATR) passa a mandar a mão de obra por função, como o Tauá.
  const saved = await saveSettings({ workId: 'w-um', siengeDailyMode: 'resource' });
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.body.siengeDailyMode, saved.body.siengeBuildingId, saved.body.siengeAccount], ['resource', 32, 'atr']);
  assert.deepEqual(pick(db.upserts[0], ['work_id', 'sienge_building_id', 'sienge_account', 'sienge_daily_mode']), {
    work_id: 'w-um',
    sienge_building_id: 32,
    sienge_account: 'atr',
    sienge_daily_mode: 'resource',
  });
  assert.equal((await readSettings('w-um')).body.siengeDailyMode, 'resource');
  // Salvar a semana 1 ou trocar o empreendimento não mexe no modo.
  await saveSettings({ workId: 'w-um', weekOneStart: '2026-10-12' });
  assert.equal(db.upserts[1].sienge_daily_mode, 'resource');
  await saveSettings({ workId: 'w-um', siengeBuildingId: 33, siengeAccount: 'atr' });
  assert.equal(db.upserts[2].sienge_daily_mode, 'resource');
  // Nulo = padrão da conta.
  const reset = await saveSettings({ workId: 'w-um', siengeDailyMode: null });
  assert.deepEqual([reset.status, reset.body.siengeDailyMode], [200, null]);
  assert.equal(db.upserts[3].sienge_daily_mode, null);
});

test('configurações: modo do diário inválido, só o administrador, e antes da 0070 a escolha pede a migração', async () => {
  const invalid = await saveSettings({ workId: 'w-um', siengeDailyMode: 'insumo' });
  assert.deepEqual([invalid.status, invalid.body.error], [400, 'Modo da mão de obra do diário inválido.']);
  db.role = 'manager';
  const manager = await saveSettings({ workId: 'w-um', siengeDailyMode: 'resource' });
  assert.deepEqual([manager.status, manager.body.error], [403, 'Só o administrador escolhe como a mão de obra do diário vai ao Sienge.']);
  db.role = 'admin';
  db.dailyModeColumn = false;
  db.settings.set('w-um', { work_id: 'w-um', sienge_building_id: 32, sienge_account: 'atr' });
  const read = await readSettings('w-um');
  assert.deepEqual(
    [
      read.status,
      read.body.siengeDailyMode,
      read.body.siengeDailyModeAvailable,
      read.body.siengeAccountAvailable,
      read.body.siengeBuildingId,
    ],
    [200, null, false, true, 32],
  );
  const mode = await saveSettings({ workId: 'w-um', siengeDailyMode: 'resource' });
  assert.deepEqual([mode.status, mode.body.error], [502, MIGRATION_0070]);
  assert.equal(db.upserts.length, 0);
  // O resto segue gravando sem a coluna.
  const building = await saveSettings({ workId: 'w-um', siengeBuildingId: 33, siengeAccount: 'atr' });
  assert.equal(building.status, 200);
  assert.equal('sienge_daily_mode' in db.upserts[0], false);
});

test('configurações antes da 0067: a obra é da ATR, a ATR grava como sempre e a Dreamis pede a migração', async () => {
  db.accountColumn = false;
  db.dailyModeColumn = false;
  db.settings.set('w-um', { work_id: 'w-um', week_one_start: null, sienge_building_id: 32 });
  const read = await readSettings('w-um');
  assert.equal(read.status, 200);
  assert.deepEqual(
    [read.body.siengeBuildingId, read.body.siengeAvailable, read.body.siengeAccount, read.body.siengeAccountAvailable],
    [32, true, 'atr', false],
  );
  const dreamis = await saveSettings({ workId: 'w-tau', siengeBuildingId: 1, siengeAccount: 'dreamis' });
  assert.deepEqual([dreamis.status, dreamis.body.error], [502, MIGRATION_0067]);
  assert.equal(db.upserts.length, 0);
  const atr = await saveSettings({ workId: 'w-um', siengeBuildingId: 33, siengeAccount: 'atr' });
  assert.equal(atr.status, 200);
  assert.equal('sienge_account' in db.upserts[0], false);
  assert.equal(db.upserts[0].sienge_building_id, 33);
  const legacy = await saveSettings({ workId: 'w-um', siengeBuildingId: 34 });
  assert.equal(legacy.status, 200);
  assert.equal('sienge_account' in db.upserts[1], false);
});

const listEnterprises = async (query = '') => {
  const res = await getEnterprises(new NextRequest(`http://local/api/sienge/enterprises${query}`));
  return { status: res.status, body: (await res.json()) as { enterprises?: { id: number; name: string }[]; error?: string } };
};

test('empreendimentos: ?account=dreamis lê o Sienge da Dreamis com o usuário dela; sem parâmetro, o da ATR', async () => {
  const dreamis = await listEnterprises('?account=dreamis');
  assert.equal(dreamis.status, 200);
  assert.deepEqual(dreamis.body.enterprises, [{ id: 1, name: 'TAUÁ RESIDENCIAL' }]);
  assert.deepEqual(siengeCalls, [{ path: '/dreamis/enterprises', user: 'usuario-dreamis' }]);
  const atr = await listEnterprises();
  assert.deepEqual(atr.body.enterprises, [{ id: 32, name: 'ATMOS (ENG)' }]);
  assert.deepEqual(siengeCalls[1], { path: '/empresa-atr/enterprises', user: 'usuario-atr' });
});

test('empreendimentos: conta inválida, conta sem variáveis no servidor e quem não é administrador', async () => {
  assert.deepEqual(await listEnterprises('?account=outra'), { status: 400, body: { error: 'Conta do Sienge inválida.' } });
  delete process.env.SIENGE_DREAMIS_API_PASSWORD;
  assert.deepEqual(await listEnterprises('?account=dreamis'), { status: 503, body: { error: siengeNotConfiguredMessage('dreamis') } });
  db.role = 'planner';
  assert.equal((await listEnterprises()).status, 403);
  assert.deepEqual(siengeCalls, []);
});

const readBudget = async (workId: string) => {
  const res = await getBudget(new NextRequest(`http://local/api/sienge/budget?workId=${workId}`));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

test('orçamento: lê no Sienge da conta da obra, e o 1 da Dreamis não divide a memória com o 1 da ATR', async () => {
  db.settings.set('w-tau', { work_id: 'w-tau', sienge_building_id: 1, sienge_account: 'dreamis' });
  db.settings.set('w-um', { work_id: 'w-um', sienge_building_id: 1, sienge_account: 'atr' });
  const tau = await readBudget('w-tau');
  assert.equal(tau.status, 200);
  assert.equal(tau.body.buildingId, 1);
  const um = await readBudget('w-um');
  assert.equal(um.status, 200);
  assert.deepEqual(siengeCalls, [
    { path: '/dreamis/building-cost-estimations/1/sheets', user: 'usuario-dreamis' },
    { path: '/empresa-atr/building-cost-estimations/1/sheets', user: 'usuario-atr' },
  ]);
  // Dentro da janela de 15 minutos, cada conta responde da própria memória.
  await readBudget('w-tau');
  assert.equal(siengeCalls.length, 2);
});

test('orçamento: Dreamis sem variáveis no servidor e obra sem ligação', async () => {
  db.settings.set('w-tau', { work_id: 'w-tau', sienge_building_id: 7, sienge_account: 'dreamis' });
  delete process.env.SIENGE_DREAMIS_SUBDOMAIN;
  assert.deepEqual(await readBudget('w-tau'), {
    status: 503,
    body: { error: siengeNotConfiguredMessage('dreamis'), reason: 'not-configured' },
  });
  const notLinked = await readBudget('w-nova');
  assert.deepEqual([notLinked.status, notLinked.body.reason], [409, 'not-linked']);
  assert.deepEqual(siengeCalls, []);
});

test('ligação com a FVS e o portal: o código do Sienge só vale na conta ATR', () => {
  assert.equal(atrSiengeBuildingId({ account: 'atr', buildingId: 1, crewMode: 'type' }), 1);
  assert.equal(atrSiengeBuildingId({ account: 'dreamis', buildingId: 1, crewMode: 'resource' }), null);
  const tau = {
    name: 'Tauá',
    code: 'TAU',
    siengeBuildingId: atrSiengeBuildingId({ account: 'dreamis', buildingId: 1, crewMode: 'resource' }),
  };
  assert.equal(matchFvsWork(tau, FVS_WORKS)?.id, 'hub-tau');
});

const context = (id: string) => ({ id, ...db.works[id], registered: [] as string[] });

test('lista de presença: obra da Dreamis não casa com a obra do portal pelo código; casa pela sigla', async () => {
  db.settings.set('w-tau', { work_id: 'w-tau', sienge_building_id: 1, sienge_account: 'dreamis' });
  db.settings.set('w-nova', { work_id: 'w-nova', sienge_building_id: 1, sienge_account: 'dreamis' });
  db.settings.set('w-um', { work_id: 'w-um', sienge_building_id: 1, sienge_account: 'atr' });
  assert.deepEqual(await readPortalForWork(context('w-nova')), { status: 'unavailable', message: PORTAL_MESSAGES.unmatched });
  assert.equal((await readPortalForWork(context('w-tau'))).status, 'ok');
  assert.equal((await readPortalForWork(context('w-um'))).status, 'ok');
  assert.deepEqual(
    fvsCalls.filter(c => c.consulta === 'sst_colaboradores_obra').map(c => c.obra_id),
    ['hub-tau', 'hub-um'],
  );
});

test('FVS da Claudia: obra da Dreamis não lê a FVS da obra 1 da ATR', async () => {
  db.settings.set('w-tau', { work_id: 'w-tau', sienge_building_id: 1, sienge_account: 'dreamis' });
  db.settings.set('w-nova', { work_id: 'w-nova', sienge_building_id: 1, sienge_account: 'dreamis' });
  db.settings.set('w-um', { work_id: 'w-um', sienge_building_id: 1, sienge_account: 'atr' });
  const profile = {
    id: 'u-admin',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    name: 'Pessoa de teste',
    role: 'admin' as const,
    workIds: ['w-tau', 'w-um', 'w-nova'],
  };
  const loader = createAgentDataLoader({ profile, developer: true, modules: [], today: '2026-12-05' });
  assert.ok(loader.fvs);
  assert.deepEqual(await loader.fvs('w-nova', { foco: 'ncs' }), { status: 'unmatched' });
  const tau = await loader.fvs('w-tau', { foco: 'ncs' });
  assert.equal(tau.status === 'ok' && tau.work.id, 'hub-tau');
  // As duas obras da Dreamis (empreendimento 1) não pediram nada da obra 1 da ATR.
  assert.equal(
    fvsCalls.some(c => c.obra_id === 'hub-um'),
    false,
  );
  const um = await loader.fvs('w-um', { foco: 'ncs' });
  assert.equal(um.status === 'ok' && um.work.id, 'hub-um');
});
