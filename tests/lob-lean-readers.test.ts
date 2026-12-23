import test from 'node:test';
import assert from 'node:assert/strict';

/** Leitores enxutos da Linha de Balanço (22/12/2026): cada uso lê só as tabelas que consulta. O cliente do Supabase é o
 * real, com o `fetch` trocado: nada sai da máquina. */

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'chave-de-teste';

const NOW = '2026-12-22T12:00:00+00:00';
const W = 'w';
const TABLES: Record<string, Record<string, unknown>[]> = {
  lob_locals: [{ id: 'l1', work_id: W, name: 'Térreo', order_index: 0, created_at: NOW, updated_at: NOW }],
  lob_services: [{ id: 's1', work_id: W, name: 'Alvenaria', color: '#111', order_index: 0, created_at: NOW, updated_at: NOW }],
  lob_activities: [
    { id: 'a1', work_id: W, service_id: 's1', local_id: 'l1', start_on: '2026-12-01', duration_days: 5, created_at: NOW, updated_at: NOW },
  ],
  lob_baselines: [
    {
      id: 'b1',
      work_id: W,
      name: 'Antes do lançamento',
      automatic: true,
      reference: false,
      snapshot: [{ activityId: 'a1' }],
      created_by: 'u',
      created_at: NOW,
    },
    {
      id: 'b2',
      work_id: W,
      name: 'Contrato',
      automatic: false,
      reference: false,
      snapshot: [{ activityId: 'a1' }],
      created_by: 'u',
      created_at: NOW,
    },
  ],
  lob_photos: [
    {
      id: 'p1',
      item_id: 'i1',
      measurement_id: 'm1',
      work_id: W,
      activity_id: 'a1',
      storage_path: 'w/i1/p1.jpg',
      thumb_path: 'w/i1/p1-thumb.jpg',
      created_by: 'u',
      created_at: NOW,
    },
  ],
  lob_measurement_items: [
    {
      id: 'i1',
      work_id: W,
      measurement_id: 'm1',
      activity_id: 'a1',
      value: 10,
      previous_value: 0,
      created_by: 'u',
      created_at: NOW,
      updated_at: NOW,
    },
  ],
};

interface Call {
  method: string;
  target: string;
  url: URL;
}
async function withFetch<T>(task: () => Promise<T>, respond?: (call: Call) => Response | undefined): Promise<{ result: T; calls: Call[] }> {
  const original = globalThis.fetch;
  const calls: Call[] = [];
  const json = (body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...headers } });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? request?.method ?? 'GET';
    const raw = init?.body ?? (request ? await request.text() : undefined);
    const target = url.pathname.startsWith('/rest/v1/') ? url.pathname.split('/').pop()! : 'storage';
    const call = { method, target, url };
    calls.push(call);
    const custom = respond?.(call);
    if (custom) return custom;
    if (target === 'storage') {
      const { paths } = JSON.parse(String(raw)) as { paths: string[] };
      return json(paths.map(path => ({ error: null, path, signedURL: `/object/sign/medicoes/${path}?token=t` })));
    }
    let rows = TABLES[target] ?? [];
    // O filtro dos indicadores: só as manuais e a referência.
    if (url.searchParams.get('or') === '(automatic.eq.false,reference.eq.true)')
      rows = rows.filter(r => r.automatic === false || r.reference === true);
    if (url.searchParams.get('item_id')) rows = rows.filter(r => `eq.${r.item_id}` === url.searchParams.get('item_id'));
    if (url.searchParams.get('id')) rows = rows.filter(r => `eq.${r.id}` === url.searchParams.get('id'));
    if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `*/${rows.length}` } });
    return json(rows);
  }) as typeof fetch;
  try {
    return { result: await task(), calls };
  } finally {
    globalThis.fetch = original;
  }
}
const tables = (calls: Call[]) => calls.map(call => call.target).sort();

test('locais da obra: lê só os locais e os blocos; as demais listas voltam vazias', async () => {
  const { loadLobLocals } = await import('../src/infrastructure/repositories/supabase/lob-repository');
  const { result, calls } = await withFetch(() => loadLobLocals(W));
  assert.deepEqual(tables(calls), ['lob_activities', 'lob_locals']);
  assert.deepEqual([result.locals.length, result.activities.length], [1, 1]);
  assert.equal(result.activities[0].localId, 'l1');
  assert.deepEqual([result.baselines, result.photos, result.items, result.costs], [[], [], [], []]);
});

test('indicadores: sem dependências, lançamentos de fluxo e fotos; das linhas de base, só as manuais e a referência', async () => {
  const { loadLobIndicators } = await import('../src/infrastructure/repositories/supabase/lob-repository');
  const { result, calls } = await withFetch(() => loadLobIndicators(W));
  assert.deepEqual(tables(calls), [
    'lob_activities',
    'lob_baselines',
    'lob_calendars',
    'lob_cost_items',
    'lob_locals',
    'lob_measurement_items',
    'lob_measurements',
    'lob_services',
  ]);
  const baselines = calls.find(call => call.target === 'lob_baselines')!;
  assert.equal(baselines.url.searchParams.get('or'), '(automatic.eq.false,reference.eq.true)');
  assert.deepEqual(
    result.data.baselines.map(b => [b.id, b.snapshot.length]),
    [['b2', 1]],
  );
  assert.equal(result.costsAvailable, true);
  assert.deepEqual([result.data.dependencies, result.data.launches, result.data.photos], [[], [], []]);
});

test('indicadores: banco sem a coluna reference (0080) lê todas as linhas de base, como antes', async () => {
  const { loadLobIndicators } = await import('../src/infrastructure/repositories/supabase/lob-repository');
  const { result, calls } = await withFetch(
    () => loadLobIndicators(W),
    call =>
      call.target === 'lob_baselines' && call.url.searchParams.has('or')
        ? new Response(JSON.stringify({ code: '42703', message: 'column lob_baselines.reference does not exist' }), { status: 400 })
        : undefined,
  );
  assert.equal(calls.filter(call => call.target === 'lob_baselines').length, 2);
  assert.deepEqual(
    result.data.baselines.map(b => b.id),
    ['b1', 'b2'],
  );
});

test('indicadores: sem as tabelas da 0038, LobUnavailableError; controle de custos não lê linhas de base', async () => {
  const { loadLobIndicators, loadLobForCostControl, LobUnavailableError } =
    await import('../src/infrastructure/repositories/supabase/lob-repository');
  const missing = () => new Response(JSON.stringify({ code: 'PGRST205', message: 'sem tabela' }), { status: 404 });
  await assert.rejects(
    withFetch(
      () => loadLobIndicators(W),
      call => (call.target.startsWith('lob_') ? missing() : undefined),
    ),
    LobUnavailableError,
  );
  const { result, calls } = await withFetch(() => loadLobForCostControl(W));
  assert.deepEqual(tables(calls), [
    'lob_activities',
    'lob_calendars',
    'lob_cost_items',
    'lob_measurement_items',
    'lob_measurements',
    'lob_services',
  ]);
  assert.deepEqual([result.services.length, result.activities.length, result.items.length, result.baselines.length], [1, 1, 1, 0]);
});

test('fotos assinadas durante a leitura: o mesmo resultado de withSignedUrls', async () => {
  const { loadLobWithCosts, withSignedUrls } = await import('../src/infrastructure/repositories/supabase/lob-repository');
  const early = await withFetch(() => loadLobWithCosts(W, { signPhotos: true }));
  const late = await withFetch(async () => withSignedUrls((await loadLobWithCosts(W)).data));
  assert.deepEqual(early.result.data, late.result);
  assert.match(early.result.data.photos[0].url ?? '', /p1\.jpg\?token=t$/);
  assert.match(early.result.data.photos[0].thumbUrl ?? '', /p1-thumb\.jpg\?token=t$/);
  assert.deepEqual(tables(early.calls), tables(late.calls));
  // Sem a opção, nada vai ao Storage.
  const plain = await withFetch(() => loadLobWithCosts(W));
  assert.equal(
    plain.calls.some(call => call.target === 'storage'),
    false,
  );
  assert.equal(plain.result.data.photos[0].url, undefined);
});

test('envio de foto: lançamento e contagem de fotos saem juntos; sem o lançamento, nulo', async () => {
  const { findItemForUpload } = await import('../src/infrastructure/repositories/supabase/lob-repository');
  const found = await withFetch(() => findItemForUpload('i1'));
  assert.deepEqual(found.result, { workId: W, photoCount: 1 });
  assert.deepEqual(tables(found.calls), ['lob_measurement_items', 'lob_photos']);
  const none = await withFetch(() => findItemForUpload('nao-existe'));
  assert.equal(none.result, null);
});
