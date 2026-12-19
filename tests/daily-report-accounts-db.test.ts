import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { DailyReportMutation } from '../src/domain/daily-report';
import {
  applyDailyMutation,
  DailyReportUnavailableError,
  loadCompanyLinks,
  loadDailyReportAccount,
  loadSiengeUserCode,
  saveDailyReportAccount,
} from '../src/infrastructure/repositories/supabase/daily-report-repository';

/** Diário de Obra com as contas do Sienge (05/12/2026) nos três estados do banco: sem a migração 0067 (sem as
 * colunas da conta), com a 0067 e sem a 0068 (sem a conta nas chaves) e com as duas. A ATR tem de seguir em todos;
 * a Dreamis grava só com as duas. O Supabase é simulado pelo `fetch`: nada sai da máquina. */

Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.invalid', SUPABASE_SERVICE_ROLE_KEY: 'chave-de-teste' });

type Stage = 'none' | '0067' | 'both';
type Request = { method: string; table: string; params: URLSearchParams; body: unknown };
let stage: Stage;
let requests: Request[];
let codes: Record<string, unknown>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;

beforeEach(() => {
  requests = [];
  codes = { outra: 'X' };
  globalThis.fetch = (async (input: URL | string, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const table = url.pathname.replace('/rest/v1/', '');
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    requests.push({ method, table, params: url.searchParams, body });
    const headers = new Headers(init.headers);
    const object = (headers.get('accept') ?? '').includes('vnd.pgrst.object');
    const rows = (list: unknown[]) => json(object ? (list[0] ?? null) : list);
    // Sem a 0067, qualquer menção às colunas novas é coluna inexistente.
    const text = `${url.search} ${JSON.stringify(body ?? '')}`;
    if (stage === 'none' && /sienge_account|sienge_user_codes/.test(text))
      return json({ code: '42703', message: 'column does not exist' }, 400);
    // Com a 0067 e sem a 0068, não há chave (conta, empresa) para o on_conflict.
    if (stage === '0067' && url.searchParams.get('on_conflict') === 'sienge_account,company_key')
      return json({ code: '42P10', message: 'there is no unique or exclusion constraint matching the ON CONFLICT specification' }, 400);
    if (table === 'sienge_crew_links' && method === 'GET') return rows([{ company_key: 'awa', company: 'AWA', crew_type_id: 7 }]);
    if (table === 'profiles' && method === 'GET') return rows([{ sienge_user_code: 'MARIA.ATR', sienge_user_codes: codes }]);
    if (table === 'profiles' && method === 'PATCH') return rows([{ id: 'u-1' }]);
    if (table === 'daily_reports' && method === 'GET') return rows([{ sienge_account: 'dreamis' }]);
    return json([], 201);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const mutation = (over: Partial<DailyReportMutation>): DailyReportMutation => ({
  workId: 'taua',
  saveReport: null,
  expectVersion: null,
  deleteReportId: null,
  insertPhoto: null,
  updatePhoto: null,
  deletePhotoId: null,
  removeFiles: [],
  localLink: null,
  companyLink: null,
  siengeUser: null,
  ...over,
});
const link = (crewTypeId: number | null) =>
  mutation({ companyLink: { companyKey: 'mestre de obra', company: 'Mestre de obra', crewTypeId } });
// Só as gravações nas ligações: desde 14/12/2026 ligar uma empresa também a tira do aviso do 3.4 (0077), à parte.
const writes = () => requests.filter(request => request.method !== 'GET' && request.table !== 'sienge_unlinked_companies');
const clears = () => requests.filter(request => request.method === 'DELETE' && request.table === 'sienge_unlinked_companies');

test('ligações: a ATR lê e grava nos três estados do banco', async () => {
  for (const current of ['none', '0067', 'both'] as const) {
    stage = current;
    requests = [];
    assert.deepEqual(await loadCompanyLinks('atr'), [{ companyKey: 'awa', company: 'AWA', crewTypeId: 7 }], current);
    await applyDailyMutation(link(11), 'u-1', 'atr');
    const upserts = writes();
    const last = upserts[upserts.length - 1];
    assert.equal(last.method, 'POST', current);
    if (current === 'both') {
      assert.equal(upserts.length, 1);
      // A empresa ligada sai na hora do aviso do administrador, só na conta da obra.
      assert.equal(clears().length, 1);
      assert.equal(clears()[0].params.get('company_key'), 'eq.mestre de obra');
      assert.equal(clears()[0].params.get('sienge_account'), 'eq.atr');
      assert.equal(last.params.get('on_conflict'), 'sienge_account,company_key');
      assert.equal((last.body as { sienge_account: string }).sienge_account, 'atr');
    } else {
      // Primeiro pela chave nova; recusada, de novo pela chave de uma coluna, sem a conta.
      assert.equal(upserts.length, 2, current);
      assert.equal(last.params.get('on_conflict'), null, current);
      assert.ok(!('sienge_account' in (last.body as object)), current);
    }
    requests = [];
    await applyDailyMutation(link(null), 'u-1', 'atr');
    assert.equal(writes()[writes().length - 1].method, 'DELETE', current);
  }
});

test('ligações: a Dreamis só grava com as duas migrações, e sem a 0067 lê lista vazia', async () => {
  stage = 'none';
  assert.deepEqual(await loadCompanyLinks('dreamis'), []);
  for (const current of ['none', '0067'] as const) {
    stage = current;
    await assert.rejects(
      applyDailyMutation(link(11), 'u-1', 'dreamis'),
      (error: unknown) => error instanceof DailyReportUnavailableError && /0067.*0068/.test(error.message),
      current,
    );
  }
  stage = 'both';
  requests = [];
  await applyDailyMutation(link(11), 'u-1', 'dreamis');
  assert.equal(writes().length, 1);
  assert.deepEqual(writes()[0].body, {
    company_key: 'mestre de obra',
    company: 'Mestre de obra',
    crew_type_id: 11,
    updated_by: 'u-1',
    updated_at: (writes()[0].body as { updated_at: string }).updated_at,
    sienge_account: 'dreamis',
  });
  // A leitura filtra pela conta.
  requests = [];
  await loadCompanyLinks('dreamis');
  assert.equal(requests[0].params.get('sienge_account'), 'eq.dreamis');
});

test('login do Sienge por conta: a ATR na coluna de sempre, a Dreamis no JSON, sem apagar as outras contas', async () => {
  stage = 'both';
  assert.equal(await loadSiengeUserCode('u-1', 'atr'), 'MARIA.ATR');
  codes = { dreamis: 'ALICE.TAKT' };
  assert.equal(await loadSiengeUserCode('u-1', 'dreamis'), 'ALICE.TAKT');

  codes = { outra: 'X' };
  requests = [];
  await applyDailyMutation(mutation({ siengeUser: { userId: 'u-1', code: 'ALICE.TAKT' } }), 'u-1', 'dreamis');
  assert.deepEqual(writes()[0].body, { sienge_user_codes: { outra: 'X', dreamis: 'ALICE.TAKT' } });

  codes = { outra: 'X', dreamis: 'ALICE.TAKT' };
  requests = [];
  await applyDailyMutation(mutation({ siengeUser: { userId: 'u-1', code: '' } }), 'u-1', 'dreamis');
  assert.deepEqual(writes()[0].body, { sienge_user_codes: { outra: 'X' } });

  requests = [];
  await applyDailyMutation(mutation({ siengeUser: { userId: 'u-1', code: 'MARIA.ATR' } }), 'u-1', 'atr');
  assert.deepEqual(writes()[0].body, { sienge_user_code: 'MARIA.ATR' });

  // Sem a 0067: a Dreamis lê vazio e não grava; a ATR segue.
  stage = 'none';
  assert.equal(await loadSiengeUserCode('u-1', 'dreamis'), '');
  await assert.rejects(
    applyDailyMutation(mutation({ siengeUser: { userId: 'u-1', code: 'ALICE.TAKT' } }), 'u-1', 'dreamis'),
    DailyReportUnavailableError,
  );
  await applyDailyMutation(mutation({ siengeUser: { userId: 'u-1', code: 'MARIA.ATR' } }), 'u-1', 'atr');
});

test('conta do diário: gravada antes do envio e lida na reabertura; sem a 0067, tudo é ATR', async () => {
  stage = 'both';
  requests = [];
  await saveDailyReportAccount('r-1', 'dreamis');
  assert.deepEqual(writes()[0].body, { sienge_account: 'dreamis' });
  assert.equal(writes()[0].params.get('id'), 'eq.r-1');
  assert.equal(await loadDailyReportAccount('r-1'), 'dreamis');

  stage = 'none';
  await saveDailyReportAccount('r-1', 'atr');
  await assert.rejects(saveDailyReportAccount('r-1', 'dreamis'), DailyReportUnavailableError);
  assert.equal(await loadDailyReportAccount('r-1'), 'atr');
});
