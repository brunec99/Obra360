import test from 'node:test';
import assert from 'node:assert/strict';
import { avulsoEntry, entryFromWorker, type PortalWorker, type PresenceEntry } from '../src/domain/presence';
import {
  PRESENCE_DRAFT_PREFIX,
  PresenceConflictError,
  PresenceSessionExpiredError,
  brasiliaDayAndHour,
  defaultPresenceShift,
  fetchPresence,
  otherPresenceDrafts,
  parsePresenceDraft,
  parsePresenceDraftKey,
  presenceDraftKey,
  presenceDraftMoment,
  recoverPresenceDraft,
  samePresenceEntries,
  savePresence,
  serializePresenceDraft,
  stalePresenceDraftKeys,
} from '../src/modules/histograma/presence-api';

/** Lista de presença, pacote D6 (22/12/2026): turno padrão pela hora de Brasília, marcações guardadas no aparelho até a
 * gravação voltar e sessão vencida (401) como erro próprio. Só as funções puras e as chamadas; nomes fictícios. */

const worker = (over: Partial<PortalWorker>): PortalWorker => ({
  id: 'w1',
  name: 'Fulano de Tal',
  companyId: 'e1',
  company: 'GMO',
  portalCompany: 'GMO Construcao Civil Eireli',
  role: 'Pedreiro',
  mark: 'liberado',
  reason: '',
  ...over,
});
const joao = entryFromWorker(worker({ id: 'w1', name: 'João Conceição' }));
const ana = entryFromWorker(worker({ id: 'w2', name: 'Ana Ávila', role: 'Pintora' }));
const avulso = avulsoEntry({ id: 'x1', name: 'Carlos Visitante', company: 'Entrega', role: 'Motorista' });

const WORK = '0d6f0c1e-1111-4222-8333-444455556666';
const DAY = '2026-12-22';
const NOW = new Date('2026-12-22T18:00:00Z'); // 15:00 em Brasília
const stored = (over: Partial<Parameters<typeof serializePresenceDraft>[0]> = {}) =>
  serializePresenceDraft({
    workId: WORK,
    day: DAY,
    shift: 'tarde',
    entries: [joao, ana],
    baseUpdatedAt: '2026-12-22T17:00:00.000Z',
    savedAt: '2026-12-22T17:30:00.000Z',
    author: 'Silvio Souza',
    ...over,
  });
const recover = (over: Partial<Parameters<typeof recoverPresenceDraft>[0]> = {}) =>
  recoverPresenceDraft({
    raw: stored(),
    workId: WORK,
    day: DAY,
    shift: 'tarde',
    list: { entries: [joao], updatedAt: '2026-12-22T17:00:00.000Z' },
    canEdit: true,
    author: 'Silvio Souza',
    now: NOW,
    ...over,
  });

// ─── Turno padrão ───────────────────────────────────────────────────────────────

test('dia e hora saem do fuso de Brasília, não do fuso do aparelho nem do UTC', () => {
  assert.deepEqual(brasiliaDayAndHour(new Date('2026-12-22T14:59:00Z')), { day: '2026-12-22', hour: 11 });
  assert.deepEqual(brasiliaDayAndHour(new Date('2026-12-22T15:00:00Z')), { day: '2026-12-22', hour: 12 });
  // 23h30 de 22/12 em Brasília já é dia 23 no UTC.
  assert.deepEqual(brasiliaDayAndHour(new Date('2026-12-23T02:30:00Z')), { day: '2026-12-22', hour: 23 });
  // Meia-noite em Brasília é hora 0, não 24.
  assert.deepEqual(brasiliaDayAndHour(new Date('2026-12-23T03:00:00Z')), { day: '2026-12-23', hour: 0 });
});

test('a lista de hoje abre na manhã até 11h59 e na tarde do meio-dia em diante', () => {
  assert.equal(defaultPresenceShift('2026-12-22', new Date('2026-12-22T10:00:00Z')), 'manha'); // 07:00
  assert.equal(defaultPresenceShift('2026-12-22', new Date('2026-12-22T14:59:59Z')), 'manha'); // 11:59
  assert.equal(defaultPresenceShift('2026-12-22', new Date('2026-12-22T15:00:00Z')), 'tarde'); // 12:00
  assert.equal(defaultPresenceShift('2026-12-22', new Date('2026-12-23T02:30:00Z')), 'tarde'); // 23:30 do dia 22
});

test('lista de outro dia abre sempre na manhã, mesmo à tarde', () => {
  const afternoon = new Date('2026-12-22T18:00:00Z');
  assert.equal(defaultPresenceShift('2026-12-21', afternoon), 'manha');
  assert.equal(defaultPresenceShift('2026-12-23', afternoon), 'manha');
  assert.equal(defaultPresenceShift('', afternoon), 'manha');
});

// ─── Chave e formato guardado ───────────────────────────────────────────────────

test('a chave do aparelho é por obra, dia e turno, e volta inteira', () => {
  const key = presenceDraftKey(WORK, DAY, 'manha');
  assert.equal(key, `${PRESENCE_DRAFT_PREFIX}${WORK}.2026-12-22.manha`);
  assert.deepEqual(parsePresenceDraftKey(key), { workId: WORK, day: DAY, shift: 'manha' });
  assert.notEqual(key, presenceDraftKey(WORK, DAY, 'tarde'));
  assert.notEqual(key, presenceDraftKey(WORK, '2026-12-21', 'manha'));
  assert.notEqual(key, presenceDraftKey('outra-obra', DAY, 'manha'));
});

test('chave de outra tela ou fora do formato não é do espelho', () => {
  assert.equal(parsePresenceDraftKey('obra360.medio-prazo.rascunho.v1.a.b'), null);
  assert.equal(parsePresenceDraftKey(`${PRESENCE_DRAFT_PREFIX}${WORK}.2026-12-22.noite`), null);
  assert.equal(parsePresenceDraftKey(`${PRESENCE_DRAFT_PREFIX}${WORK}.22-12-2026.manha`), null);
  assert.equal(parsePresenceDraftKey(`${PRESENCE_DRAFT_PREFIX}.2026-12-22.manha`), null);
});

test('o que foi guardado volta igual, com a marca à mão e o avulso', () => {
  const manual: PresenceEntry = { ...ana, manual: { mark: 'ressalva', reason: 'ASO na pasta', by: '', byName: '', at: '' } };
  const draft = parsePresenceDraft(stored({ entries: [joao, manual, avulso], baseUpdatedAt: null }), WORK, DAY, 'tarde');
  assert.ok(draft);
  assert.deepEqual(draft.entries, [joao, manual, avulso]);
  assert.equal(draft.baseUpdatedAt, null);
  assert.equal(draft.author, 'Silvio Souza');
});

test('texto corrompido, outra versão, outra lista ou pessoa fora do formato não voltam', () => {
  assert.equal(parsePresenceDraft(null, WORK, DAY, 'tarde'), undefined);
  assert.equal(parsePresenceDraft('{não é json', WORK, DAY, 'tarde'), undefined);
  assert.equal(parsePresenceDraft(stored().replace('"v":1', '"v":2'), WORK, DAY, 'tarde'), undefined);
  assert.equal(parsePresenceDraft(stored(), WORK, DAY, 'manha'), undefined);
  assert.equal(parsePresenceDraft(stored(), WORK, '2026-12-21', 'tarde'), undefined);
  assert.equal(parsePresenceDraft(stored(), 'outra-obra', DAY, 'tarde'), undefined);
  assert.equal(parsePresenceDraft(stored({ savedAt: 'ontem' }), WORK, DAY, 'tarde'), undefined);
  assert.equal(parsePresenceDraft(stored({ entries: [{ ...joao, portalMark: 'verde' } as never] }), WORK, DAY, 'tarde'), undefined);
  assert.equal(parsePresenceDraft(stored({ entries: [{ key: 'p:w1' } as never] }), WORK, DAY, 'tarde'), undefined);
  // A mesma pessoa duas vezes quebraria a lista na tela.
  assert.equal(parsePresenceDraft(stored({ entries: [joao, joao] }), WORK, DAY, 'tarde'), undefined);
});

test('duas listas são iguais pelo que a pessoa marca; a marca do portal não conta', () => {
  const reread: PresenceEntry = { ...joao, portalMark: 'bloqueado', portalReason: 'NR 35 vencida' };
  assert.equal(samePresenceEntries([joao, ana], [reread, ana]), true);
  assert.equal(samePresenceEntries([joao, ana], [joao]), false);
  assert.equal(samePresenceEntries([joao, ana], [ana, joao]), false);
  assert.equal(samePresenceEntries([joao], [{ ...joao, role: 'Servente' }]), false);
  assert.equal(
    samePresenceEntries([joao], [{ ...joao, manual: { mark: 'ressalva', reason: 'motivo', by: 'u1', byName: 'Silvio', at: 'x' } }]),
    false,
  );
  assert.equal(samePresenceEntries([avulso], [{ ...avulso, company: 'Outra' }]), false);
  assert.equal(samePresenceEntries([], []), true);
});

// ─── O que fazer ao abrir a lista ───────────────────────────────────────────────

test('sem nada guardado, nada a recuperar', () => {
  assert.deepEqual(recover({ raw: null }), { kind: 'none' });
});

test('lista gravada igual à de quando a pessoa marcava: as marcações voltam para a tela', () => {
  const result = recover();
  assert.equal(result.kind, 'restore');
  assert.deepEqual(result.kind === 'restore' && result.draft.entries, [joao, ana]);
});

test('marcações de lista que nunca tinha sido gravada voltam enquanto o servidor segue sem lista', () => {
  assert.equal(recover({ raw: stored({ baseUpdatedAt: null }), list: null }).kind, 'restore');
});

test('lista gravada depois das marcações: não entram sozinhas, a tela oferece', () => {
  const result = recover({ list: { entries: [joao], updatedAt: '2026-12-22T17:45:00.000Z' } });
  assert.equal(result.kind, 'ask');
  assert.equal(result.kind === 'ask' && result.reason, 'changed');
  // A lista foi descartada no servidor depois: também só oferece.
  assert.equal(recover({ list: null }).kind, 'ask');
  // Marcações feitas antes de existir lista, e alguém gravou uma depois.
  assert.equal(recover({ raw: stored({ baseUpdatedAt: null }) }).kind, 'ask');
});

test('rascunho de outro dia nunca passa por cima de lista mais nova: fica na chave do próprio dia e só é oferecido', () => {
  const yesterday = stored({ day: '2026-12-21', savedAt: '2026-12-21T19:00:00.000Z', baseUpdatedAt: '2026-12-21T18:00:00.000Z' });
  // Aberta a lista de hoje, a chave de ontem nem é lida como desta lista.
  assert.deepEqual(recover({ raw: yesterday }), { kind: 'discard' });
  // Aberta a lista de ontem, que foi gravada de novo depois: a tela pergunta.
  const result = recover({ raw: yesterday, day: '2026-12-21', list: { entries: [ana], updatedAt: '2026-12-21T20:00:00.000Z' } });
  assert.equal(result.kind, 'ask');
});

test('marcações de outra pessoa no mesmo aparelho não entram sozinhas', () => {
  const result = recover({ author: 'Maria Lima' });
  assert.equal(result.kind, 'ask');
  assert.equal(result.kind === 'ask' && result.reason, 'author');
});

test('guardado igual ao que o servidor já tem (a gravação chegou, a resposta não): apaga sem perguntar', () => {
  assert.deepEqual(recover({ list: { entries: [joao, ana], updatedAt: '2026-12-22T17:31:00.000Z' } }), { kind: 'discard' });
  assert.deepEqual(recover({ raw: stored({ entries: [], baseUpdatedAt: null }), list: null }), { kind: 'discard' });
});

test('guardado ilegível ou com mais de 7 dias sai do aparelho sem voltar', () => {
  assert.deepEqual(recover({ raw: '{quebrado' }), { kind: 'discard' });
  assert.deepEqual(recover({ now: new Date('2026-12-29T17:31:00.000Z') }), { kind: 'discard' });
  assert.equal(recover({ now: new Date('2026-12-29T17:29:00.000Z') }).kind, 'restore');
});

test('quem só consulta não recebe marcações de volta, e a chave fica onde está', () => {
  assert.deepEqual(recover({ canEdit: false }), { kind: 'none' });
});

// ─── Limpeza e atalho para outras listas ────────────────────────────────────────

test('a limpeza tira só as chaves do espelho que estão velhas ou ilegíveis', () => {
  const fresh = presenceDraftKey(WORK, DAY, 'tarde');
  const old = presenceDraftKey(WORK, '2026-12-10', 'manha');
  const broken = presenceDraftKey(WORK, '2026-12-20', 'manha');
  const odd = `${PRESENCE_DRAFT_PREFIX}sem-formato`;
  const items = [
    { key: fresh, raw: stored() },
    { key: old, raw: stored({ day: '2026-12-10', shift: 'manha', savedAt: '2026-12-10T12:00:00.000Z' }) },
    { key: broken, raw: '{quebrado' },
    { key: odd, raw: 'x' },
    { key: 'obra360.medio-prazo.rascunho.v1.a.b', raw: '{quebrado' },
  ];
  assert.deepEqual(stalePresenceDraftKeys(items, NOW), [old, broken, odd]);
});

test('o atalho mostra as outras listas da obra com marcações guardadas, a mais recente primeiro', () => {
  const keys = [
    presenceDraftKey(WORK, '2026-12-21', 'manha'),
    presenceDraftKey(WORK, DAY, 'manha'),
    presenceDraftKey(WORK, DAY, 'tarde'),
    presenceDraftKey('outra-obra', DAY, 'manha'),
    presenceDraftKey(WORK, '2026-12-25', 'manha'), // dia futuro: não se monta lista
    'obra360.medio-prazo.rascunho.v1.a.b',
  ];
  assert.deepEqual(otherPresenceDrafts(keys, WORK, DAY, 'tarde', DAY), [
    { day: DAY, shift: 'manha' },
    { day: '2026-12-21', shift: 'manha' },
  ]);
  assert.deepEqual(otherPresenceDrafts(keys, WORK, '2026-12-20', 'manha', DAY)[0], { day: DAY, shift: 'tarde' });
  assert.deepEqual(otherPresenceDrafts([], WORK, DAY, 'tarde', DAY), []);
});

test('a hora das marcações guardadas aparece em Brasília', () => {
  assert.equal(presenceDraftMoment('2026-12-22T17:32:00.000Z'), '22/12 às 14:32');
  assert.equal(presenceDraftMoment('2026-12-23T02:05:00.000Z'), '22/12 às 23:05');
  assert.equal(presenceDraftMoment('ontem'), '');
});

// ─── Chamadas: sessão vencida ───────────────────────────────────────────────────

const withFetch = async (response: Response, run: (calls: { url: string; init?: RequestInit }[]) => Promise<void>) => {
  const original = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return response;
  }) as typeof fetch;
  try {
    await run(calls);
  } finally {
    globalThis.fetch = original;
  }
};
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('401 na leitura e na gravação vira sessão vencida, não erro comum', async () => {
  await withFetch(json({ error: 'Sessão expirada. Entre de novo pelo Portal Inteligência.' }, 401), async () => {
    await assert.rejects(fetchPresence(WORK, DAY, 'manha'), PresenceSessionExpiredError);
  });
  await withFetch(json({ error: 'Sessão expirada.' }, 401), async () => {
    await assert.rejects(
      savePresence(WORK, { type: 'save', day: DAY, shift: 'manha', entries: [joao], baseUpdatedAt: null }),
      PresenceSessionExpiredError,
    );
  });
});

test('409 continua sendo conflito e os outros erros levam a mensagem do servidor', async () => {
  await withFetch(json({ error: 'Outra pessoa gravou.' }, 409), async () => {
    await assert.rejects(
      savePresence(WORK, { type: 'save', day: DAY, shift: 'manha', entries: [], baseUpdatedAt: null }),
      PresenceConflictError,
    );
  });
  await withFetch(json({ error: 'Você não tem acesso a esta obra.' }, 403), async () => {
    await assert.rejects(fetchPresence(WORK, DAY, 'manha'), (error: Error) => {
      assert.equal(error.message, 'Você não tem acesso a esta obra.');
      assert.ok(!(error instanceof PresenceSessionExpiredError) && !(error instanceof PresenceConflictError));
      return true;
    });
  });
});

test('o que vai ao servidor na gravação não mudou: o mesmo comando, no mesmo endereço', async () => {
  const command = {
    type: 'save' as const,
    day: DAY,
    shift: 'tarde' as const,
    entries: [joao, avulso],
    baseUpdatedAt: '2026-12-22T17:00:00.000Z',
  };
  await withFetch(json({ list: null }, 200), async calls => {
    await savePresence(WORK, command);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `/api/histograma/presenca?workId=${WORK}`);
    assert.equal(calls[0].init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(calls[0].init?.body)), command);
  });
});
