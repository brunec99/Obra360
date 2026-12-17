import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePresenceCommand, planHeadcountFill, sanitizeEntries } from '../src/application/use-cases/presence-commands';
import type { HeadcountEntry } from '../src/domain/headcount';
import { entryFromWorker, toPortalWorker, type PresenceFlag, type SstWorkerRow } from '../src/domain/presence';
import { outboundEmailProblem } from '../src/infrastructure/email/outbound-email';
import { PRESENCE_EMAIL_KIND, fitsPresenceLimits, presenceEmail, presenceEmailKey } from '../src/infrastructure/email/presence-email';
import { resetFvsWorksCache } from '../src/infrastructure/integrations/fvs/client';
import { PORTAL_MESSAGES, readPortalWorkers, resetSstWorkersCache } from '../src/infrastructure/integrations/fvs/sst-workers';
import { presenceSchedulerBlocker, presenceTick } from '../src/infrastructure/presence-group-scheduler';

// Pessoas e empresas fictícias.
const row = (over: Partial<SstWorkerRow>): SstWorkerRow => ({
  colaborador_id: 'w1',
  nome: 'FULANO DE TAL',
  empreiteiro_id: 'e1',
  razao_social: 'GMO CONSTRUCAO CIVIL EIRELI',
  cnpj: null,
  funcao: 'PEDREIRO',
  pior_status_fora_integracao: 'em_dia',
  reprovado: 0,
  ressalva_vencida: 0,
  com_ressalva: 0,
  integrado_na_obra: true,
  pendencias: [],
  ...over,
});
const registered = ['GMO', 'HIDROTEC'];
const workers = [
  toPortalWorker(row({ colaborador_id: 'w1', nome: 'ANA LIMA' }), registered),
  toPortalWorker(row({ colaborador_id: 'w2', nome: 'BETO SOUZA', reprovado: 1 }), registered),
];
const actor = { id: 'u1', name: 'Silvio Souza' };

test('comando: dia válido, sem futuro, até 60 dias para trás', () => {
  assert.deepEqual(parsePresenceCommand({ type: 'copy', day: '2026-12-03', shift: 'manha' }, '2026-12-03'), {
    type: 'copy',
    day: '2026-12-03',
    shift: 'manha',
  });
  assert.throws(() => parsePresenceCommand({ type: 'copy', day: '2026-12-04', shift: 'manha' }, '2026-12-03'), /ainda não chegou/);
  assert.throws(() => parsePresenceCommand({ type: 'copy', day: '2026-09-01', shift: 'manha' }, '2026-12-03'), /últimos 60 dias/);
  assert.throws(() => parsePresenceCommand({ type: 'copy', day: '2026-12-03', shift: 'noite' }, '2026-12-03'), /manhã ou tarde/);
  assert.throws(() => parsePresenceCommand({ type: 'apagar', day: '2026-12-03', shift: 'tarde' }, '2026-12-03'), /Comando inválido/);
});

test('rascunho: marca vem do portal do servidor, nunca da tela', () => {
  const forged = { ...entryFromWorker(workers[1]), portalMark: 'liberado', portalReason: '' };
  const out = sanitizeEntries([forged, forged], { workers, stored: [], actor, now: '2026-12-03T10:00:00Z' });
  assert.equal(out.length, 1);
  assert.equal(out[0].portalMark, 'bloqueado');
  // Avulso é sempre sem cadastro.
  const avulso = sanitizeEntries(
    [{ key: 'a:abcd-1', source: 'avulso', name: 'wandeley', company: 'W.A', role: 'Serralheiro', portalMark: 'liberado' }],
    {
      workers,
      stored: [],
      actor,
      now: 'x',
    },
  );
  assert.equal(avulso[0].portalMark, 'sem_cadastro');
  assert.equal(avulso[0].name, 'Wandeley');
  assert.throws(
    () => sanitizeEntries([{ key: 'a:abcd-1', source: 'avulso', name: '', company: 'W.A' }], { workers, stored: [], actor, now: 'x' }),
    /nome/,
  );
});

test('marca à mão: motivo obrigatório, autor e hora do servidor, e mantidos se nada mudou', () => {
  const asked = {
    ...entryFromWorker(workers[1]),
    manual: { mark: 'liberado', reason: ' entregou hoje ', by: 'hacker', byName: 'X', at: '2000' },
  };
  const [first] = sanitizeEntries([asked], { workers, stored: [], actor, now: '2026-12-03T10:00:00Z' });
  assert.deepEqual(first.manual, {
    mark: 'liberado',
    reason: 'entregou hoje',
    by: 'u1',
    byName: 'Silvio Souza',
    at: '2026-12-03T10:00:00Z',
  });
  const [again] = sanitizeEntries([asked], { workers, stored: [first], actor: { id: 'u2', name: 'Outro' }, now: '2026-12-03T11:00:00Z' });
  assert.equal(again.manual?.by, 'u1');
  assert.throws(
    () => sanitizeEntries([{ ...asked, manual: { mark: 'liberado', reason: '' } }], { workers, stored: [], actor, now: 'x' }),
    /motivo/,
  );
  assert.throws(
    () => sanitizeEntries([{ ...asked, manual: { mark: 'sem_cadastro', reason: 'x' } }], { workers, stored: [], actor, now: 'x' }),
    /inválida/,
  );
});

test('rascunho com o portal fora do ar mantém o que estava gravado e aceita só avulso novo', () => {
  const stored = [entryFromWorker(workers[0])];
  const kept = sanitizeEntries([{ ...stored[0], role: 'Servente' }], { workers: null, stored, actor, now: 'x' });
  assert.equal(kept[0].portalMark, 'liberado');
  assert.equal(kept[0].role, 'Servente');
  assert.throws(
    () => sanitizeEntries([entryFromWorker(workers[1])], { workers: null, stored, actor, now: 'x' }),
    /só dá para acrescentar avulso/,
  );
  // Desalocado no portal depois de entrar: fica como sem cadastro.
  const gone = sanitizeEntries(stored, { workers: [workers[1]], stored, actor, now: 'x' });
  assert.equal(gone[0].portalMark, 'sem_cadastro');
});

const headcount = (over: Partial<HeadcountEntry>): HeadcountEntry => ({
  id: 'h1',
  workId: 'obra',
  workedOn: '2026-12-03',
  company: 'GMO',
  role: 'Pedreiro',
  quantity: 1,
  note: '',
  origin: 'app',
  createdBy: 'u',
  createdAt: 'x',
  updatedAt: 'x',
  ...over,
});

test('Folha do dia: o dia fica igual à lista, sem as linhas de cópia anterior nem as lançadas à mão (04/12/2026)', () => {
  const entries = [entryFromWorker(workers[0]), entryFromWorker(workers[1]), entryFromWorker(workers[1], 'servente')];
  let n = 0;
  const plan = planHeadcountFill({
    workId: 'obra',
    day: '2026-12-03',
    entries: [entries[0], entries[1], { ...entries[2], key: 'p:w3', workerId: 'w3' }],
    dayEntries: [
      headcount({ id: 'manual', company: 'gmo', role: 'pedreiro', quantity: 5 }),
      headcount({ id: 'old-lista', company: 'HIDROTEC', role: 'Encanador', origin: 'lista' }),
      headcount({ id: 'outra', company: 'ATR', role: 'Mestre', quantity: 1 }),
      headcount({ id: 'servente', company: 'GMO', role: 'Servente', quantity: 1, origin: 'lista' }),
    ],
    registeredCompanies: registered,
    knownNames: { companies: [], roles: [] },
    actorId: 'u1',
    now: 'agora',
    newId: () => `novo-${++n}`,
  });
  assert.equal(plan.lines, 2);
  assert.deepEqual(
    plan.update.map(e => [e.id, e.company, e.role, e.quantity, e.origin]),
    [['manual', 'gmo', 'pedreiro', 2, 'lista']],
  );
  assert.deepEqual(plan.insert, []);
  assert.deepEqual(plan.delete, ['old-lista', 'outra'], 'a linha à mão que a lista não tem sai do dia');
});

const flag: PresenceFlag = {
  key: 'p:w2',
  name: 'Beto Souza',
  company: 'GMO',
  role: 'Pedreiro',
  expectedMark: 'bloqueado',
  expectedReason: 'NR 35 reprovado',
  shownMark: 'liberado',
  note: 'entregou hoje',
  origin: 'tela',
  kind: 'liberado_indevido',
};

test('e-mail da marca à mão cabe na fila e diz o que foi trocado', () => {
  const email = presenceEmail({
    origin: 'tela',
    workName: 'Obra Teste',
    workId: 'obra',
    day: '2026-12-03',
    shift: 'manha',
    authorName: 'Silvio Souza',
    at: '2026-12-03T10:53:00Z',
    flags: [flag],
    totals: { present: 10, liberado: 7, ressalva: 1, bloqueado: 1, falta_integracao: 1, manual: 1 },
    blocked: [{ name: 'Caio Reis', company: 'GMO', reason: 'Vacina pendente' }],
    siteOrigin: 'https://obra360.exemplo.com',
    recipients: ['Renata', 'Silvio Souza', 'Bruno'],
    firstName: 'Renata',
  });
  assert.equal(fitsPresenceLimits(email), true);
  assert.equal(email.subject, 'Obra Teste · lista de 03/12/2026 (manhã) com 1 pessoa não liberada marcada como liberada à mão');
  assert.match(email.text, /Silvio Souza copiou a lista de presença da Obra Teste às 07:53/);
  assert.match(email.text, /Beto Souza \(GMO · Pedreiro\): portal ❌ Bloqueado, NR 35 reprovado; na lista ✅ ✋; motivo: “entregou hoje”/);
  assert.match(email.text, /Bloqueados: Caio Reis \(GMO, Vacina pendente\)/);
  assert.match(email.text, /https:\/\/obra360\.exemplo\.com\/obras\/obra\/histograma\?dia=2026-12-03/);
  assert.match(email.text, /Enviado para: Renata, Silvio Souza, Bruno\./);
  assert.equal(presenceEmailKey('copia-1', 'u1'), 'obra360.presenca:copia-1:u1');
  // Cabe nas checagens da fila do Obra 360 (`outbound_emails`, 11/12/2026), com o tipo próprio do aviso.
  assert.equal(
    outboundEmailProblem({ kind: PRESENCE_EMAIL_KIND, toUserId: 'u1', idempotencyKey: presenceEmailKey('copia-1', 'u1'), ...email }),
    null,
  );

  const group = presenceEmail({
    origin: 'grupo',
    workName: 'Obra Teste',
    workId: 'obra',
    day: '2026-12-03',
    shift: null,
    authorName: 'Tito',
    at: '2026-12-03T15:24:00Z',
    withCode: false,
    flags: [
      { ...flag, origin: 'grupo', note: '' },
      {
        ...flag,
        key: 'g:x',
        name: 'Luana',
        expectedMark: null,
        expectedReason: '',
        note: 'não achado no portal pelo nome; conferir',
        origin: 'grupo',
        kind: 'nao_encontrado',
      },
    ],
    totals: null,
    blocked: [],
    siteOrigin: undefined,
    recipients: ['Renata'],
  });
  assert.equal(group.subject, 'Obra Teste · lista do grupo em 03/12/2026 com 2 pessoas a conferir');
  assert.match(group.text, /sem passar pelo módulo do Obra 360/);
  assert.match(group.text, /Luana .*portal não achado no portal; na lista ✅; não achado no portal pelo nome; conferir/);
});

test('leitura do portal: consulta ainda não aberta, obra ligada pelo nome, cache e chave ausente', async () => {
  resetFvsWorksCache();
  resetSstWorkersCache();
  const calls: string[] = [];
  let open = false;
  const fetcher = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { consulta: string };
    calls.push(body.consulta);
    if (body.consulta === 'obras')
      return new Response(
        JSON.stringify({ linhas: [{ id: 'hub-moz', nome: 'Mozine', sigla: 'MOZ', sienge_building_id: null, fase: null, ativo: true }] }),
      );
    if (!open) return new Response(JSON.stringify({ error: 'consulta_invalida' }), { status: 400 });
    return new Response(
      JSON.stringify({ gerado_em: '2026-12-03T10:52:00Z', linhas: [row({ nome: 'ZECA', colaborador_id: 'z' }), row({ nome: 'ANA' })] }),
    );
  };
  const work = { name: 'Mozine', code: 'MZN', siengeBuildingId: null };
  assert.deepEqual(await readPortalWorkers(work, registered, { token: 't', fetcher }), {
    status: 'unavailable',
    message: PORTAL_MESSAGES.pending,
  });
  open = true;
  const read = await readPortalWorkers(work, registered, { token: 't', fetcher });
  assert.equal(read.status, 'ok');
  if (read.status === 'ok') {
    assert.deepEqual(
      read.workers.map(w => w.name),
      ['Ana', 'Zeca'],
    );
    assert.equal(read.workers[0].company, 'GMO');
    assert.equal(read.readAt, '2026-12-03T10:52:00Z');
  }
  await readPortalWorkers(work, registered, { token: 't', fetcher });
  assert.equal(calls.filter(c => c === 'sst_colaboradores_obra').length, 2);
  await readPortalWorkers(work, registered, { token: 't', fetcher, fresh: true });
  assert.equal(calls.filter(c => c === 'sst_colaboradores_obra').length, 3);
  assert.deepEqual(await readPortalWorkers(work, registered, { token: null, fetcher }), {
    status: 'unavailable',
    message: PORTAL_MESSAGES.unconfigured,
  });
  assert.deepEqual(await readPortalWorkers({ name: 'Outra', code: 'OUT' }, registered, { token: 't', fetcher }), {
    status: 'unavailable',
    message: PORTAL_MESSAGES.unmatched,
  });
});

test('agendador do grupo: só em produção com credenciais, um ciclo por vez', async () => {
  const env = { NODE_ENV: 'production', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  assert.equal(presenceSchedulerBlocker(env, 'https://x.supabase.co'), null);
  assert.equal(presenceSchedulerBlocker({ ...env, NODE_ENV: 'development' }, 'https://x'), 'fora de produção');
  assert.equal(presenceSchedulerBlocker({ ...env, PRESENCE_GROUP_DISABLED: '1' }, 'https://x'), 'PRESENCE_GROUP_DISABLED ligada');
  assert.equal(
    presenceSchedulerBlocker({ ...env, SUPABASE_SERVICE_ROLE_KEY: 'apenas-para-o-build' }, 'https://x'),
    'sem SUPABASE_SERVICE_ROLE_KEY',
  );
  const state = { running: true };
  assert.equal(await presenceTick(state, async () => 1), 'skipped');
  state.running = false;
  assert.equal(await presenceTick(state, async () => 1), 'done');
  assert.equal(state.running, false);
});
