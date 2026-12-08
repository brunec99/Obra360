import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSiengeLink } from '../src/infrastructure/repositories/supabase/daily-report-repository';
import { loadSiengeLists } from '../src/infrastructure/daily-report-support';
import { clearDailyReportCache } from '../src/infrastructure/integrations/sienge/daily-report';

/** Modo da mão de obra do Diário de Obra por obra (08/12/2026, migração 0070): a ligação da obra lê
 * `work_settings.sienge_daily_mode` nos três estados do banco, e as listas do Sienge seguem o modo da obra para a
 * mão de obra e o da conta para o equipamento. Banco e Sienge são simulados pelo `fetch`: nada sai da máquina. */

const SUPABASE = 'http://supabase.invalid';
const ATR = 'https://api.sienge.com.br/empresa-atr/public/api/v1';
const DREAMIS = 'https://api.sienge.com.br/dreamis/public/api/v1';
Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: SUPABASE, SUPABASE_SERVICE_ROLE_KEY: 'chave-de-teste' });
const SIENGE_ENV = {
  SIENGE_SUBDOMAIN: 'empresa-atr',
  SIENGE_API_USER: 'usuario-atr',
  SIENGE_API_PASSWORD: 'senha-atr',
  SIENGE_DREAMIS_SUBDOMAIN: 'dreamis',
  SIENGE_DREAMIS_API_USER: 'usuario-dreamis',
  SIENGE_DREAMIS_API_PASSWORD: 'senha-dreamis',
};
const realEnv = { ...process.env };
const realFetch = globalThis.fetch;

/** Até qual migração o banco simulado tem: sem a 0067 não há conta; sem a 0070 não há modo. */
type Stage = 'before-0067' | 'before-0070' | 'all';
let stage: Stage;
let row: Record<string, unknown> | null;
let siengeCalls: string[];
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  stage = 'all';
  row = null;
  siengeCalls = [];
  clearDailyReportCache();
  Object.assign(process.env, SIENGE_ENV);
  delete process.env.CONSUMO_RECEBER_TOKEN;
  globalThis.fetch = (async (input: URL | string, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.origin === SUPABASE) {
      assert.equal(url.pathname, '/rest/v1/work_settings');
      assert.equal(init.method ?? 'GET', 'GET');
      const columns = (url.searchParams.get('select') ?? '').split(',').map(column => column.trim());
      if (stage !== 'all' && columns.includes('sienge_daily_mode'))
        return json({ code: '42703', message: 'column work_settings.sienge_daily_mode does not exist' }, 400);
      if (stage === 'before-0067' && columns.includes('sienge_account'))
        return json({ code: '42703', message: 'column work_settings.sienge_account does not exist' }, 400);
      const object = new Headers(init.headers).get('accept')?.includes('vnd.pgrst.object');
      const picked = row ? Object.fromEntries(columns.map(column => [column, row?.[column] ?? null])) : null;
      return json(object ? picked : picked ? [picked] : []);
    }
    const path = url.pathname.replace(/^\/[^/]+\/public\/api\/v1/, '');
    siengeCalls.push(`${url.pathname.split('/')[1]}:${path}`);
    if (path === '/construction-daily-report/types')
      return json({
        results: [
          { id: 1, description: 'Chuva', type: 'Event', isActive: true },
          { id: 7, description: 'ATR', type: 'Crew', isActive: true },
          { id: 2, description: 'ESCAVADEIRA', type: 'Equipment', isActive: true },
        ],
      });
    if (path === '/sites') return json({ results: [{ id: 5, description: 'Térreo' }] });
    if (path === '/users') return json({ results: [] });
    if (/^\/building-cost-estimations\/\d+\/resources$/.test(path))
      return json({
        results: [
          { id: 1655, description: 'Pessoal / Pedreiro', category: 'LABOR' },
          { id: 1637, description: 'Pessoal / Carpinteiro', category: 'LABOR' },
          { id: 5501, description: 'Escavadeira PC 200', category: 'EQUIPMENT' },
          { id: 9000, description: 'Cimento', category: 'MATERIAL' },
        ],
        resultSetMetadata: { count: 4 },
      });
    if (path === '/construction-daily-report') return json({ results: [] });
    throw new Error(`rota inesperada no Sienge simulado: ${url.href}`);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const key of Object.keys(SIENGE_ENV))
    if (realEnv[key] === undefined) delete process.env[key];
    else process.env[key] = realEnv[key];
});

test('ligação da obra: o modo escolhido vale; nulo ou fora da regra é o padrão da conta', async () => {
  row = { sienge_building_id: 86, sienge_account: 'atr', sienge_daily_mode: 'resource' };
  assert.deepEqual(await loadSiengeLink('brizz'), { account: 'atr', buildingId: 86, crewMode: 'resource' });
  row = { sienge_building_id: 32, sienge_account: 'atr', sienge_daily_mode: null };
  assert.deepEqual(await loadSiengeLink('atmos'), { account: 'atr', buildingId: 32, crewMode: 'type' });
  row = { sienge_building_id: 1, sienge_account: 'dreamis', sienge_daily_mode: null };
  assert.deepEqual(await loadSiengeLink('taua'), { account: 'dreamis', buildingId: 1, crewMode: 'resource' });
  row = { sienge_building_id: 1, sienge_account: 'dreamis', sienge_daily_mode: 'type' };
  assert.deepEqual(await loadSiengeLink('taua'), { account: 'dreamis', buildingId: 1, crewMode: 'type' });
  row = null;
  assert.deepEqual(await loadSiengeLink('nova'), { account: 'atr', buildingId: null, crewMode: 'type' });
});

test('ligação da obra antes da 0070 e antes da 0067: desce um degrau por coluna ausente', async () => {
  stage = 'before-0070';
  row = { sienge_building_id: 1, sienge_account: 'dreamis', sienge_daily_mode: 'type' };
  // Sem a coluna, a escolha não é lida: fica o padrão da conta.
  assert.deepEqual(await loadSiengeLink('taua'), { account: 'dreamis', buildingId: 1, crewMode: 'resource' });
  stage = 'before-0067';
  row = { sienge_building_id: 86, sienge_account: 'dreamis', sienge_daily_mode: 'resource' };
  assert.deepEqual(await loadSiengeLink('brizz'), { account: 'atr', buildingId: 86, crewMode: 'type' });
});

test('listas do Sienge: obra da ATR por função lê os insumos de mão de obra do orçamento e os tipos de equipamento', async () => {
  const lists = await loadSiengeLists({ account: 'atr', buildingId: 86, crewMode: 'resource' });
  assert.equal(lists.supportError, '');
  assert.deepEqual(lists.eventTypes, [{ id: 1, label: 'Chuva' }]);
  // Mão de obra: só os LABOR do orçamento (o rótulo guarda o grupo; a função casa sem ele).
  assert.deepEqual(lists.crewTypes, [
    { id: 1637, label: 'Pessoal / Carpinteiro' },
    { id: 1655, label: 'Pessoal / Pedreiro' },
  ]);
  // Equipamento: o padrão da conta ATR, os tipos de equipamento.
  assert.deepEqual(lists.equipmentTypes, [{ id: 2, label: 'ESCAVADEIRA' }]);
  assert.deepEqual(lists.sites, [{ id: 5, label: 'Térreo' }]);
  assert.ok(siengeCalls.includes('empresa-atr:/construction-daily-report/types'));
  assert.ok(siengeCalls.includes('empresa-atr:/building-cost-estimations/86/resources'));
});

test('listas do Sienge: obra da ATR por empresa não lê o orçamento; a Dreamis lê equipe e equipamento dele', async () => {
  const atr = await loadSiengeLists({ account: 'atr', buildingId: 32, crewMode: 'type' });
  assert.deepEqual(atr.crewTypes, [{ id: 7, label: 'ATR' }]);
  assert.deepEqual(atr.equipmentTypes, [{ id: 2, label: 'ESCAVADEIRA' }]);
  assert.ok(!siengeCalls.some(call => call.includes('/building-cost-estimations/')));
  siengeCalls = [];
  const dreamis = await loadSiengeLists({ account: 'dreamis', buildingId: 1, crewMode: 'resource' });
  assert.deepEqual(dreamis.crewTypes, [
    { id: 1637, label: 'Pessoal / Carpinteiro' },
    { id: 1655, label: 'Pessoal / Pedreiro' },
  ]);
  assert.deepEqual(dreamis.equipmentTypes, [{ id: 5501, label: 'Escavadeira PC 200' }]);
  assert.ok(siengeCalls.includes('dreamis:/building-cost-estimations/1/resources'));
  // Obra por função sem empreendimento ligado: as listas de insumo vêm vazias e o motivo é dito.
  const unlinked = await loadSiengeLists({ account: 'atr', buildingId: null, crewMode: 'resource' });
  assert.deepEqual(unlinked.crewTypes, []);
  assert.deepEqual(unlinked.equipmentTypes, [{ id: 2, label: 'ESCAVADEIRA' }]);
  assert.match(unlinked.supportError, /não está ligada a um empreendimento/);
});
