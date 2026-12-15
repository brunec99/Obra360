import test from 'node:test';
import assert from 'node:assert/strict';
import type { UnlinkedRow } from '../src/infrastructure/repositories/supabase/sienge-unlinked-repository';
import {
  daysBefore,
  firstNameOf,
  planUnlinkedNotices,
  unlinkedSchedulerBlocker,
  unlinkedTick,
  unlinkedWindowOpen,
  unlinkedWorkAction,
  type UnlinkedTickState,
  type UnlinkedWorkContext,
} from '../src/infrastructure/sienge-unlinked-scheduler';

/** Brasília é UTC−3 (sem horário de verão desde 2019). */
const brt = (day: string, time: string) => new Date(`${day}T${time}:00-03:00`);

test('janela do aviso: segunda a sábado, das 07:00 às 19:59 de Brasília', () => {
  // 14/12/2026 é segunda; 12/12, sábado; 13/12, domingo.
  assert.equal(unlinkedWindowOpen(brt('2026-12-14', '06:59')), false);
  assert.equal(unlinkedWindowOpen(brt('2026-12-14', '07:00')), true);
  assert.equal(unlinkedWindowOpen(brt('2026-12-14', '19:59')), true);
  assert.equal(unlinkedWindowOpen(brt('2026-12-14', '20:00')), false);
  assert.equal(unlinkedWindowOpen(brt('2026-12-12', '10:00')), true);
  assert.equal(unlinkedWindowOpen(brt('2026-12-13', '10:00')), false);
  // 23:30 de Brasília já é o dia seguinte em UTC: vale o relógio de Brasília.
  assert.equal(unlinkedWindowOpen(new Date('2026-12-15T02:30:00Z')), false);
});

test('agendador do aviso: só em produção, no Node, com as credenciais do servidor', () => {
  const env = { NODE_ENV: 'production', SUPABASE_SERVICE_ROLE_KEY: 'chave' };
  assert.equal(unlinkedSchedulerBlocker(env, 'https://x.supabase.co'), null);
  assert.equal(unlinkedSchedulerBlocker({ ...env, NODE_ENV: 'development' }, 'https://x'), 'fora de produção');
  assert.equal(unlinkedSchedulerBlocker({ ...env, NEXT_RUNTIME: 'edge' }, 'https://x'), 'runtime sem Node');
  assert.equal(unlinkedSchedulerBlocker({ ...env, NEXT_PHASE: 'phase-production-build' }, 'https://x'), 'durante o build');
  assert.equal(unlinkedSchedulerBlocker({ ...env, SIENGE_UNLINKED_DISABLED: '1' }, 'https://x'), 'SIENGE_UNLINKED_DISABLED ligada');
  assert.equal(unlinkedSchedulerBlocker(env, ''), 'sem NEXT_PUBLIC_SUPABASE_URL');
  assert.equal(
    unlinkedSchedulerBlocker({ ...env, SUPABASE_SERVICE_ROLE_KEY: 'apenas-para-o-build' }, 'https://x'),
    'sem SUPABASE_SERVICE_ROLE_KEY',
  );
});

test('ciclo do aviso: fora da janela não faz nada, um de cada vez, e o dia novo esquece quem recebeu', async () => {
  const state: UnlinkedTickState = {};
  const days: string[] = [];
  const work = async (day: string) => {
    days.push(day);
  };
  assert.equal(await unlinkedTick(brt('2026-12-13', '10:00'), state, work), 'closed');
  assert.deepEqual(days, []);
  assert.equal(await unlinkedTick(brt('2026-12-14', '08:00'), state, work), 'done');
  assert.deepEqual(days, ['2026-12-14']);
  state.sentTo!.add('user-1');
  assert.equal(await unlinkedTick(brt('2026-12-14', '08:30'), state, work), 'done');
  assert.ok(state.sentTo!.has('user-1'));
  assert.equal(await unlinkedTick(brt('2026-12-15', '07:00'), state, work), 'done');
  assert.equal(state.sentTo!.size, 0);
  assert.equal(state.sentDay, '2026-12-15');
  // Ciclo ainda rodando: o próximo pula; falha não deixa o estado preso.
  state.running = true;
  assert.equal(await unlinkedTick(brt('2026-12-15', '07:30'), state, work), 'skipped');
  state.running = false;
  await assert.rejects(
    unlinkedTick(brt('2026-12-15', '08:00'), state, async () => {
      throw new Error('Sienge fora');
    }),
  );
  assert.equal(state.running, false);
});

test('30 dias até hoje', () => {
  assert.equal(daysBefore('2026-12-14', 29), '2026-11-15');
  assert.equal(daysBefore('2026-03-01', 1), '2026-02-28');
  assert.equal(firstNameOf('  Bruno Lacerda Santos '), 'Bruno');
  assert.equal(firstNameOf(''), '');
});

const row = (over: Partial<UnlinkedRow>): UnlinkedRow => ({
  account: 'atr',
  workId: 'blentt',
  companyKey: 'gmo',
  company: 'GMO',
  firstSeen: '2026-12-02',
  lastSeen: '2026-12-14',
  personDays: 10,
  notifiedAt: null,
  ...over,
});
const contexts = new Map<string, UnlinkedWorkContext>([
  ['blentt', { workId: 'blentt', name: 'Blentt', mode: 'type', wildcard: 'OUTRAS EMPRESAS' }],
  ['taua', { workId: 'taua', name: 'Tauá', mode: 'resource', wildcard: null }],
  ['atmos', { workId: 'atmos', name: 'Atmos', mode: 'type', wildcard: null }],
]);

test('quem recebe o quê: empresas novas das obras de cada pessoa, com as já avisadas só no número', () => {
  const rows = [
    row({ companyKey: 'gmo', company: 'GMO', personDays: 125 }),
    row({ companyKey: 'ess pinturas ltda', company: 'ESS Pinturas LTDA', personDays: 300 }),
    row({ companyKey: 'lls', company: 'LLS', notifiedAt: '2026-12-13T11:00:00Z' }),
    row({ account: 'dreamis', workId: 'taua', companyKey: 'operador de grua', company: 'Operador de grua', personDays: 6 }),
    // Obra sem nada novo: não entra no e-mail de ninguém.
    row({ workId: 'atmos', companyKey: 'x', company: 'X', notifiedAt: '2026-12-10T11:00:00Z' }),
    // Obra que não foi conferida neste ciclo (Sienge fora): fica para o próximo.
    row({ workId: 'brizz', companyKey: 'y', company: 'Y' }),
  ];
  const recipients = [
    { id: 'u-bruno', name: 'Bruno', workIds: ['blentt', 'taua', 'atmos', 'brizz'] },
    { id: 'u-daniel', name: 'Daniel', workIds: ['taua'] },
    { id: 'u-sem-obra', name: 'Fulano', workIds: ['atmos'] },
  ];
  const { deliveries, orphans } = planUnlinkedNotices(rows, contexts, recipients);
  assert.deepEqual(
    deliveries.map(d => d.recipient.id),
    ['u-bruno', 'u-daniel'],
  );
  const bruno = deliveries[0];
  // Obras em ordem de nome; empresas da de mais pessoas·dia para a de menos.
  assert.deepEqual(
    bruno.works.map(w => w.workName),
    ['Blentt', 'Tauá'],
  );
  assert.deepEqual(
    bruno.works[0].companies.map(c => c.company),
    ['ESS Pinturas LTDA', 'GMO'],
  );
  assert.equal(bruno.works[0].older, 1);
  assert.equal(bruno.works[0].wildcard, 'OUTRAS EMPRESAS');
  assert.equal(bruno.works[1].mode, 'resource');
  assert.deepEqual(bruno.works[0].companies[0], { company: 'ESS Pinturas LTDA', since: '2026-12-02', personDays: 300 });
  assert.equal(bruno.rows.length, 3);
  assert.deepEqual(
    deliveries[1].rows.map(r => r.companyKey),
    ['operador de grua'],
  );
  assert.deepEqual(orphans, []);
});

test('quem recebe o quê: quem já recebeu hoje fica de fora, e linha sem ninguém é órfã', () => {
  const rows = [row({}), row({ workId: 'atmos', companyKey: 'z', company: 'Z' })];
  const recipients = [{ id: 'u-1', name: 'Ana', workIds: ['blentt'] }];
  const today = planUnlinkedNotices(rows, contexts, recipients, new Set(['u-1']));
  assert.deepEqual(today.deliveries, []);
  // A do Blentt tem quem receba (amanhã); a do Atmos não tem ninguém com a permissão e a obra.
  assert.deepEqual(
    today.orphans.map(r => r.workId),
    ['atmos'],
  );
  const tomorrow = planUnlinkedNotices(rows, contexts, recipients);
  assert.equal(tomorrow.deliveries.length, 1);
  assert.deepEqual(
    tomorrow.deliveries[0].works.map(w => w.workId),
    ['blentt'],
  );
  // Nada novo: ninguém recebe.
  assert.deepEqual(planUnlinkedNotices([row({ notifiedAt: '2026-12-14T10:00:00Z' })], contexts, recipients).deliveries, []);
});

test('obra no ciclo: só apaga pelo banco (inativa ou sem empreendimento); servidor sem a conta pula sem apagar', () => {
  const both = () => true;
  const none = () => false;
  const atr = { account: 'atr' as const, buildingId: 32 };
  assert.equal(unlinkedWorkAction({ active: true }, atr, both), 'conferir');
  assert.equal(unlinkedWorkAction({ active: false }, atr, both), 'apagar');
  assert.equal(unlinkedWorkAction({ active: false }, null, none), 'apagar', 'inativa apaga em qualquer servidor');
  assert.equal(unlinkedWorkAction({ active: true }, { account: 'atr', buildingId: null }, none), 'apagar');
  assert.equal(unlinkedWorkAction({ active: true }, null, both), 'pular', 'ligação ainda não lida');
  // 15/12/2026: a homologação, sem o Sienge, apagou as linhas da produção. Agora ela pula.
  assert.equal(unlinkedWorkAction({ active: true }, atr, none), 'pular');
  assert.equal(
    unlinkedWorkAction({ active: null }, { account: 'dreamis', buildingId: 1 }, account => account === 'atr'),
    'pular',
  );
});
