import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DailyReportBrief } from '../src/domain/daily-reminder';
import type { LobCalendar } from '../src/domain/lob-calendar';
import type { SiengeAccount } from '../src/domain/sienge-account';
import { dailyReminderEmail, fitsDailyReminderLimits, type DailyReminderEmail } from '../src/infrastructure/email/daily-reminder-email';
import {
  dailyReminderDue,
  dailyReminderSchedulerBlocker,
  dailyReminderTick,
  dailyReminderWorkContext,
  dailyReminderWorkSkip,
  planDailyReminders,
  runDailyReminderSlot,
  type DailyReminderDeps,
  type DailyReminderTickState,
  type DailyReminderWorkContext,
} from '../src/infrastructure/daily-reminder-scheduler';
import type { DailyReminderPerson } from '../src/infrastructure/repositories/supabase/daily-responsible-repository';
import { dailyReportBriefOf, loadDailyReminderReports } from '../src/infrastructure/repositories/supabase/daily-reminder-source';

/** Brasília é UTC−3 (sem horário de verão desde 2019). */
const brt = (day: string, time: string) => new Date(`${day}T${time}:00-03:00`);
const MONDAY = '2026-12-21';
const SATURDAY = '2026-12-19';

test('agendador do lembrete: só em produção, no Node, com as credenciais, e sem chave para desligar', () => {
  const env = { NODE_ENV: 'production', SUPABASE_SERVICE_ROLE_KEY: 'chave' };
  assert.equal(dailyReminderSchedulerBlocker(env, 'https://x.supabase.co'), null);
  assert.equal(dailyReminderSchedulerBlocker({ ...env, NODE_ENV: 'development' }, 'https://x'), 'fora de produção');
  assert.equal(dailyReminderSchedulerBlocker({ ...env, NEXT_RUNTIME: 'edge' }, 'https://x'), 'runtime sem Node');
  assert.equal(dailyReminderSchedulerBlocker({ ...env, NEXT_RUNTIME: 'nodejs' }, 'https://x'), null);
  assert.equal(dailyReminderSchedulerBlocker({ ...env, NEXT_PHASE: 'phase-production-build' }, 'https://x'), 'durante o build');
  assert.equal(dailyReminderSchedulerBlocker(env, ''), 'sem NEXT_PUBLIC_SUPABASE_URL');
  assert.equal(dailyReminderSchedulerBlocker({ ...env, NEXT_PUBLIC_SUPABASE_URL: 'https://x' }, undefined), null);
  assert.equal(
    dailyReminderSchedulerBlocker({ ...env, SUPABASE_SERVICE_ROLE_KEY: 'apenas-para-o-build' }, 'https://x'),
    'sem SUPABASE_SERVICE_ROLE_KEY',
  );
  assert.equal(dailyReminderSchedulerBlocker({ NODE_ENV: 'production' }, 'https://x'), 'sem SUPABASE_SERVICE_ROLE_KEY');
  // Decisão de 20/12/2026: nenhuma variável nova.
  assert.equal(dailyReminderSchedulerBlocker({ ...env, DAILY_REMINDER_DISABLED: '1' }, 'https://x'), null);
});

test('hora do lembrete: das 10:00 às 10:59 e das 15:00 às 15:59 de Brasília (regra 9)', () => {
  assert.equal(dailyReminderDue(brt(MONDAY, '09:59')), null);
  assert.deepEqual(dailyReminderDue(brt(MONDAY, '10:00')), { day: MONDAY, slot: 10, lastCall: false });
  assert.deepEqual(dailyReminderDue(brt(MONDAY, '10:44')), { day: MONDAY, slot: 10, lastCall: false });
  assert.deepEqual(dailyReminderDue(brt(MONDAY, '10:45')), { day: MONDAY, slot: 10, lastCall: true });
  assert.deepEqual(dailyReminderDue(brt(MONDAY, '10:59')), { day: MONDAY, slot: 10, lastCall: true });
  assert.equal(dailyReminderDue(brt(MONDAY, '11:00')), null);
  assert.equal(dailyReminderDue(brt(MONDAY, '14:59')), null);
  assert.deepEqual(dailyReminderDue(brt(MONDAY, '15:30')), { day: MONDAY, slot: 15, lastCall: false });
  assert.equal(dailyReminderDue(brt(MONDAY, '16:00')), null);
  // 13:00 UTC = 10:00 de Brasília; o dia é o de Brasília.
  assert.deepEqual(dailyReminderDue(new Date('2026-12-21T13:05:00Z')), { day: MONDAY, slot: 10, lastCall: false });
  assert.equal(dailyReminderDue(new Date('2026-12-21T10:05:00Z')), null);
  // O dia de lembrete é da obra: o relógio vale todo dia, inclusive sábado (obra que trabalha no sábado).
  assert.deepEqual(dailyReminderDue(brt(SATURDAY, '10:10')), { day: SATURDAY, slot: 10, lastCall: false });
});

test('ciclo: fora da hora não faz nada, um de cada vez, horário completo não lê mais e horário novo recomeça', async () => {
  const state: DailyReminderTickState = {};
  const calls: string[] = [];
  let answer = false;
  const run = async (day: string, slot: number, lastCall: boolean) => {
    calls.push(`${day}:${slot}:${lastCall}`);
    return answer;
  };
  assert.equal(await dailyReminderTick(brt(MONDAY, '09:58'), state, run), 'closed');
  assert.deepEqual(calls, []);
  assert.equal(await dailyReminderTick(brt(MONDAY, '10:02'), state, run), 'done');
  state.handled!.add('u-1');
  // Ainda faltou alguém: o ciclo seguinte tenta de novo, lembrando quem foi atendido.
  answer = true;
  assert.equal(await dailyReminderTick(brt(MONDAY, '10:07'), state, run), 'done');
  assert.ok(state.handled!.has('u-1'));
  // Todos atendidos: o resto da hora não chama `run`.
  assert.equal(await dailyReminderTick(brt(MONDAY, '10:12'), state, run), 'complete');
  assert.equal(await dailyReminderTick(brt(MONDAY, '10:57'), state, run), 'complete');
  assert.deepEqual(calls, ['2026-12-21:10:false', '2026-12-21:10:false']);
  // 15h: horário novo, esquece quem foi atendido às 10h.
  answer = false;
  assert.equal(await dailyReminderTick(brt(MONDAY, '15:50'), state, run), 'done');
  assert.equal(state.slotKey, '2026-12-21:15');
  assert.equal(state.handled!.size, 0);
  assert.equal(calls.at(-1), '2026-12-21:15:true');
  // Ciclo ainda rodando: o próximo pula; falha não deixa o estado preso nem marca completo.
  state.running = true;
  assert.equal(await dailyReminderTick(brt(MONDAY, '15:51'), state, run), 'skipped');
  state.running = false;
  await assert.rejects(
    dailyReminderTick(brt(MONDAY, '15:55'), state, async () => {
      throw new Error('banco fora');
    }),
  );
  assert.equal(state.running, false);
  assert.equal(state.complete, false);
});

test('obra fora do lembrete: inexistente, inativa, sem empreendimento ou com a conta fora deste servidor (regras 7 e 8)', () => {
  const onlyAtr = (account: SiengeAccount) => account === 'atr';
  assert.equal(dailyReminderWorkSkip(undefined), 'sem-obra');
  assert.equal(dailyReminderWorkSkip({ active: false }), 'inativa');
  assert.equal(dailyReminderWorkSkip({ active: null }), null);
  assert.equal(dailyReminderWorkSkip({ active: true }), null);
  assert.equal(dailyReminderWorkSkip({ active: true }, { account: 'atr', buildingId: null }, onlyAtr), 'sem-empreendimento');
  assert.equal(dailyReminderWorkSkip({ active: true }, { account: 'dreamis', buildingId: 1 }, onlyAtr), 'conta-fora-deste-servidor');
  assert.equal(dailyReminderWorkSkip({ active: true }, { account: 'atr', buildingId: 32 }, onlyAtr), null);
  assert.equal(dailyReminderWorkSkip({ active: false }, { account: 'atr', buildingId: 32 }, onlyAtr), 'inativa');
});

const person = (over: Partial<DailyReminderPerson> & { id: string }): DailyReminderPerson => ({
  name: 'Fulano',
  role: 'planner',
  workIds: ['blentt', 'mozine', 'atmos'],
  modules: ['diario'],
  ...over,
});
const context = (workId: string, name: string): DailyReminderWorkContext =>
  dailyReminderWorkContext({ id: workId, name, code: name.slice(0, 3).toUpperCase() }, MONDAY, new Map());

test('quem recebe o quê: um e-mail por pessoa com as obras dela, sem quem perdeu o direito (regras 2 e 7)', () => {
  const contexts = new Map([
    ['mozine', context('mozine', 'Mozine')],
    ['blentt', context('blentt', 'Blentt')],
    ['atmos', context('atmos', 'Átmos')],
  ]);
  const people = [
    person({ id: 'u-mariana', name: 'Mariana Souza' }),
    person({ id: 'u-ana', name: 'Ana', role: 'admin', modules: [] }),
    person({ id: 'u-consulta', name: 'Carlos', role: 'viewer' }),
    person({ id: 'u-sem-diario', name: 'Davi', modules: ['histograma'] }),
    person({ id: 'u-sem-obra', name: 'Elisa', workIds: ['mozine'] }),
    person({ id: 'u-ja', name: 'Bruno' }),
  ];
  const responsibles = [
    { workId: 'mozine', profileId: 'u-mariana' },
    { workId: 'blentt', profileId: 'u-mariana' },
    { workId: 'atmos', profileId: 'u-mariana' },
    // Obra fora do lembrete neste ciclo (inativa, sem Sienge, sábado): não entra.
    { workId: 'brizz', profileId: 'u-mariana' },
    { workId: 'blentt', profileId: 'u-ana' },
    { workId: 'blentt', profileId: 'u-consulta' },
    { workId: 'blentt', profileId: 'u-sem-diario' },
    { workId: 'blentt', profileId: 'u-sem-obra' },
    { workId: 'mozine', profileId: 'u-sem-obra' },
    { workId: 'blentt', profileId: 'u-apagado' },
    { workId: 'blentt', profileId: 'u-ja' },
  ];
  const { deliveries, blocked } = planDailyReminders(responsibles, people, contexts, new Set(['u-ja']));
  // Em ordem de nome da pessoa; cada uma com as obras em ordem de nome (pt-BR: "Átmos" antes de "Blentt").
  assert.deepEqual(
    deliveries.map(d => [d.person.id, d.works.map(w => w.workId)]),
    [
      ['u-ana', ['blentt']],
      ['u-sem-obra', ['mozine']],
      ['u-mariana', ['atmos', 'blentt', 'mozine']],
    ],
  );
  // Consulta, sem o 3.4, sem a obra (Blentt da Elisa) e perfil apagado.
  assert.equal(blocked, 4);
  assert.equal(deliveries[2].works[0].name, 'Átmos');
  assert.equal(deliveries[2].works[0].today.state, 'missing');
});

test('obra no e-mail: o diário de hoje e os dias sem envio, no calendário da obra', () => {
  const reports = new Map<string, DailyReportBrief>([
    [
      MONDAY,
      {
        date: MONDAY,
        status: 'sent',
        lastError: '',
        updatedAt: '2026-12-21T12:00:00Z',
        updatedByName: '',
        sentAt: '2026-12-21T12:30:00Z',
        sentByName: 'Pedro',
        siengeId: 7,
      },
    ],
  ]);
  const saturday: LobCalendar = { weekdays: [1, 2, 3, 4, 5, 6], holidays: [] };
  const own = dailyReminderWorkContext({ id: 'blentt', name: null, code: null }, MONDAY, reports, saturday);
  assert.equal(own.name, '');
  assert.equal(own.code, '');
  assert.equal(own.today.state, 'sent');
  assert.equal(own.today.siengeId, 7);
  assert.deepEqual(
    own.pending.map(day => day.date),
    ['2026-12-19', '2026-12-18', '2026-12-17', '2026-12-16', '2026-12-15', '2026-12-14'],
  );
});

// ─── O ciclo inteiro, com leituras de mentira ───────────────────────────────────

interface World {
  responsibles: { workId: string; profileId: string }[] | null;
  works: { id: string; name: string; code: string; active: boolean | null }[];
  links: Record<string, { account: SiengeAccount; buildingId: number | null }>;
  calendars: Record<string, LobCalendar>;
  reports: Record<string, DailyReportBrief[]>;
  people: DailyReminderPerson[];
  configured: (account: SiengeAccount) => boolean;
  failLink?: Set<string>;
  failEnqueue?: Set<string>;
  queue: Map<string, { personId: string; email: DailyReminderEmail }>;
  calls: string[];
}

function world(over: Partial<World> = {}): World {
  return {
    responsibles: [
      { workId: 'blentt', profileId: 'u-mariana' },
      { workId: 'mozine', profileId: 'u-mariana' },
      { workId: 'inativa', profileId: 'u-mariana' },
      { workId: 'sem-sienge', profileId: 'u-mariana' },
      { workId: 'taua', profileId: 'u-mariana' },
      { workId: 'sabado', profileId: 'u-mariana' },
      { workId: 'blentt', profileId: 'u-consulta' },
      { workId: 'mozine', profileId: 'u-pedro' },
    ],
    works: [
      { id: 'blentt', name: 'Blentt', code: 'BLT', active: true },
      { id: 'mozine', name: 'Mozine', code: 'MZN', active: null },
      { id: 'inativa', name: 'Antiga', code: 'ANT', active: false },
      { id: 'sem-sienge', name: 'Sem Sienge', code: 'SS', active: true },
      { id: 'taua', name: 'Tauá', code: 'TAU', active: true },
      { id: 'sabado', name: 'Obra do sábado', code: 'SAB', active: true },
    ],
    links: {
      blentt: { account: 'atr', buildingId: 32 },
      mozine: { account: 'atr', buildingId: 40 },
      inativa: { account: 'atr', buildingId: 1 },
      'sem-sienge': { account: 'atr', buildingId: null },
      // Conta da Dreamis sem as variáveis neste servidor.
      taua: { account: 'dreamis', buildingId: 1 },
      sabado: { account: 'atr', buildingId: 50 },
    },
    calendars: { sabado: { weekdays: [1, 2, 3, 4, 5, 6], holidays: [] } },
    reports: {
      blentt: [
        {
          date: MONDAY,
          status: 'draft',
          lastError: '',
          updatedAt: '2026-12-21T12:12:00Z',
          updatedByName: 'Pedro Lima',
          sentAt: null,
          sentByName: '',
          siengeId: null,
        },
      ],
    },
    people: [
      person({ id: 'u-mariana', name: 'Mariana Souza', workIds: ['blentt', 'mozine', 'inativa', 'sem-sienge', 'taua', 'sabado'] }),
      person({ id: 'u-consulta', name: 'Carlos', role: 'viewer', workIds: ['blentt'] }),
      person({ id: 'u-pedro', name: 'Pedro Lima', workIds: ['mozine'] }),
    ],
    configured: account => account === 'atr',
    queue: new Map(),
    calls: [],
    ...over,
  };
}

function depsOf(w: World): DailyReminderDeps {
  return {
    configured: w.configured,
    loadResponsibles: async () => (w.calls.push('responsaveis'), w.responsibles),
    loadWorks: async ids => (w.calls.push(`obras:${[...ids].join(',')}`), w.works.filter(work => ids.includes(work.id))),
    loadSiengeLink: async id => {
      w.calls.push(`ligacao:${id}`);
      if (w.failLink?.has(id)) throw new Error('falha na ligação');
      return w.links[id] ?? { account: 'atr', buildingId: null };
    },
    loadCalendar: async id => (w.calls.push(`calendario:${id}`), w.calendars[id]),
    loadReports: async (ids, from, to) => {
      w.calls.push(`diarios:${ids.join(',')}:${from}:${to}`);
      return new Map(ids.map(id => [id, new Map((w.reports[id] ?? []).map(report => [report.date, report]))]));
    },
    loadPeople: async ids => (w.calls.push(`pessoas:${[...ids].sort().join(',')}`), w.people.filter(p => ids.includes(p.id))),
    render: dailyReminderEmail,
    fits: fitsDailyReminderLimits,
    enqueue: async (email, day, slot, personId) => {
      if (w.failEnqueue?.has(personId)) throw new Error('fila fora');
      const key = `${day}:${slot}:${personId}`;
      if (w.queue.has(key)) return { created: false };
      w.queue.set(key, { personId, email });
      return { created: true };
    },
    siteOrigin: 'https://obra360.example.com',
  };
}

const silent = () => {};

test('ciclo inteiro: um e-mail por pessoa, só as obras que entram, e o resto da hora não faz nada', async () => {
  const w = world();
  const state: DailyReminderTickState = { handled: new Set() };
  const notes: string[] = [];
  assert.equal(await runDailyReminderSlot(depsOf(w), state, MONDAY, 10, message => notes.push(message)), true);
  // Inativa nem lê a ligação; Sem Sienge e Tauá (Dreamis fora deste servidor) não leem o calendário.
  assert.ok(!w.calls.includes('ligacao:inativa'));
  assert.ok(!w.calls.includes('calendario:sem-sienge'));
  assert.ok(!w.calls.includes('calendario:taua'));
  // Os diários de hoje e dos 7 dias antes, das obras que entram (ordem de leitura das obras).
  assert.ok(w.calls.includes('diarios:blentt,mozine,sabado:2026-12-14:2026-12-21'));
  assert.deepEqual([...w.queue.keys()], ['2026-12-21:10:u-mariana', '2026-12-21:10:u-pedro']);
  const mariana = w.queue.get('2026-12-21:10:u-mariana')!.email;
  assert.equal(mariana.subject, 'Diário de Obra de hoje (21/12): 3 obras sem envio');
  assert.ok(mariana.text.includes('Olá, Mariana. O diário de hoje, segunda-feira, 21/12, ainda não foi enviado ao Sienge em 3 obras.'));
  assert.ok(mariana.text.includes('BLENTT · BLT\nNão enviado · rascunho salvo às 09:12 por Pedro Lima'));
  assert.ok(mariana.text.includes('MOZINE · MZN\nNão começado'));
  assert.ok(!mariana.text.includes('Antiga'));
  assert.ok(!mariana.text.includes('Tauá'));
  // Ordem das obras pelo nome; a obra do sábado cobra o sábado, as outras não.
  assert.ok(mariana.text.indexOf('BLENTT') < mariana.text.indexOf('MOZINE'));
  assert.ok(mariana.text.indexOf('MOZINE') < mariana.text.indexOf('OBRA DO SÁBADO'));
  assert.ok(mariana.text.includes('- Obra do sábado · sábado, 19/12 · não começado'));
  assert.ok(!mariana.text.includes('- Blentt · sábado'));
  assert.ok(mariana.text.includes('- Blentt · sexta, 18/12 · não começado'));
  const pedro = w.queue.get('2026-12-21:10:u-pedro')!.email;
  assert.equal(pedro.subject, 'Diário de Obra de hoje (21/12): Mozine não enviado');
  assert.ok(pedro.text.includes('Olá, Pedro.'));
  // A pessoa de consulta não recebe; todos atendidos.
  assert.ok(!w.queue.has('2026-12-21:10:u-consulta'));
  assert.deepEqual([...state.handled!].sort(), ['u-consulta', 'u-mariana', 'u-pedro']);
  assert.deepEqual(notes, ['Lembrete do Diário de Obra.']);
  // Servidor reiniciado no meio da hora (estado novo): a fila já tem as chaves, nada sai duas vezes.
  const fresh: DailyReminderTickState = {};
  assert.equal(await runDailyReminderSlot(depsOf(w), fresh, MONDAY, 10, silent), true);
  assert.equal(w.queue.size, 2);
});

test('ciclo inteiro: no sábado só a obra que trabalha no sábado; no Natal, nenhuma (regra 4)', async () => {
  const w = world();
  assert.equal(await runDailyReminderSlot(depsOf(w), {}, SATURDAY, 15, silent), true);
  assert.deepEqual([...w.queue.keys()], ['2026-12-19:15:u-mariana']);
  const email = w.queue.get('2026-12-19:15:u-mariana')!.email;
  assert.equal(email.subject, 'Diário de Obra de hoje (19/12): Obra do sábado não enviado');
  assert.ok(email.text.includes('O diário de hoje, sábado, 19/12, ainda não foi enviado ao Sienge.'));
  assert.ok(!email.text.includes('BLENTT'));

  const christmas = world();
  assert.equal(await runDailyReminderSlot(depsOf(christmas), {}, '2026-12-25', 10, silent), true);
  assert.equal(christmas.queue.size, 0);
  assert.ok(!christmas.calls.some(call => call.startsWith('diarios:')));
  assert.ok(!christmas.calls.some(call => call.startsWith('pessoas:')));
});

test('servidor sem conta do Sienge (homologação): não lê nada, não manda nada, registra uma vez', async () => {
  const w = world({ configured: () => false });
  const state: DailyReminderTickState = {};
  const notes: string[] = [];
  assert.equal(await runDailyReminderSlot(depsOf(w), state, MONDAY, 10, message => notes.push(message)), true);
  assert.equal(await runDailyReminderSlot(depsOf(w), state, MONDAY, 15, message => notes.push(message)), true);
  assert.deepEqual(w.calls, []);
  assert.equal(w.queue.size, 0);
  assert.deepEqual(notes, ['Lembrete do Diário de Obra parado: nenhuma conta do Sienge configurada neste servidor.']);
});

test('sem a tabela da 0082: registra uma vez e para; com a tabela de volta, segue', async () => {
  const w = world({ responsibles: null });
  const state: DailyReminderTickState = {};
  const notes: string[] = [];
  assert.equal(await runDailyReminderSlot(depsOf(w), state, MONDAY, 10, message => notes.push(message)), true);
  assert.equal(await runDailyReminderSlot(depsOf(w), state, MONDAY, 15, message => notes.push(message)), true);
  assert.deepEqual(notes, ['Lembrete do Diário de Obra parado: a tabela da migração 0082 não respondeu.']);
  assert.deepEqual(w.calls, ['responsaveis', 'responsaveis']);
  w.responsibles = world().responsibles;
  assert.equal(await runDailyReminderSlot(depsOf(w), state, '2026-12-22', 10, silent), true);
  assert.equal(state.notedMissing, false);
  assert.equal(w.queue.size, 2);
});

test('falha na fila: só quem falhou é tentado de novo no ciclo seguinte', async () => {
  const w = world({ failEnqueue: new Set(['u-pedro']) });
  const state: DailyReminderTickState = { handled: new Set() };
  assert.equal(await runDailyReminderSlot(depsOf(w), state, MONDAY, 10, silent), false);
  assert.deepEqual([...w.queue.keys()], ['2026-12-21:10:u-mariana']);
  assert.ok(!state.handled!.has('u-pedro'));
  w.failEnqueue = undefined;
  w.calls.length = 0;
  assert.equal(await runDailyReminderSlot(depsOf(w), state, MONDAY, 10, silent), true);
  assert.deepEqual([...w.queue.keys()], ['2026-12-21:10:u-mariana', '2026-12-21:10:u-pedro']);
  // O segundo ciclo só leu as obras e as pessoas de quem faltava.
  assert.ok(w.calls.includes('obras:mozine'));
  assert.ok(w.calls.includes('pessoas:u-pedro'));
});

test('obra que falhou: a pessoa espera o ciclo seguinte; nos últimos minutos da hora vai com as que deram certo', async () => {
  const w = world({ failLink: new Set(['mozine']) });
  const state: DailyReminderTickState = { handled: new Set() };
  assert.equal(await runDailyReminderSlot(depsOf(w), state, MONDAY, 10, silent), false);
  // Mariana (Blentt deu certo, Mozine falhou) espera; Pedro (só Mozine) também; Carlos (consulta) está atendido.
  assert.equal(w.queue.size, 0);
  assert.deepEqual([...state.handled!], ['u-consulta']);
  // Últimos minutos: Mariana recebe sem a Mozine; Pedro, sem nenhuma obra que deu certo, segue esperando.
  assert.equal(await runDailyReminderSlot(depsOf(w), state, MONDAY, 10, silent, true), false);
  assert.deepEqual([...w.queue.keys()], ['2026-12-21:10:u-mariana']);
  assert.ok(!w.queue.get('2026-12-21:10:u-mariana')!.email.text.includes('MOZINE'));
  assert.ok(!state.handled!.has('u-pedro'));
  // A ligação voltou: Pedro recebe; Mariana não recebe de novo.
  w.failLink = undefined;
  assert.equal(await runDailyReminderSlot(depsOf(w), state, MONDAY, 10, silent, true), true);
  assert.deepEqual([...w.queue.keys()], ['2026-12-21:10:u-mariana', '2026-12-21:10:u-pedro']);
});

test('pelo relógio: o ciclo das 10h manda, os seguintes da hora não leem nada, o das 15h manda de novo', async () => {
  const w = world();
  const state: DailyReminderTickState = {};
  const run = (day: string, slot: 10 | 15, lastCall: boolean) => runDailyReminderSlot(depsOf(w), state, day, slot, silent, lastCall);
  assert.equal(await dailyReminderTick(brt(MONDAY, '10:03'), state, run), 'done');
  const reads = w.calls.length;
  assert.equal(await dailyReminderTick(brt(MONDAY, '10:08'), state, run), 'complete');
  assert.equal(w.calls.length, reads);
  assert.equal(await dailyReminderTick(brt(MONDAY, '11:03'), state, run), 'closed');
  assert.equal(await dailyReminderTick(brt(MONDAY, '15:03'), state, run), 'done');
  assert.deepEqual(
    [...w.queue.keys()],
    ['2026-12-21:10:u-mariana', '2026-12-21:10:u-pedro', '2026-12-21:15:u-mariana', '2026-12-21:15:u-pedro'],
  );
});

// ─── A leitura dos diários (daily-reminder-source) ──────────────────────────────

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';

test('fonte dos diários: linha do banco no formato do lembrete, com os nomes', () => {
  const names = new Map([[UUID_A, 'Pedro Lima']]);
  const brief = dailyReportBriefOf(
    {
      work_id: 'blentt',
      report_date: '2026-12-21',
      status: 'sent',
      last_error: null,
      updated_at: '2026-12-21T12:00:00+00:00',
      updated_by: UUID_B,
      sent_at: '2026-12-21T17:22:00+00:00',
      sent_by: UUID_A,
      sienge_id: 612,
    },
    names,
  );
  assert.deepEqual(brief, {
    date: '2026-12-21',
    status: 'sent',
    lastError: '',
    updatedAt: '2026-12-21T12:00:00+00:00',
    updatedByName: '',
    sentAt: '2026-12-21T17:22:00+00:00',
    sentByName: 'Pedro Lima',
    siengeId: 612,
  });
  const odd = dailyReportBriefOf(
    {
      work_id: 'blentt',
      report_date: '2026-12-18',
      status: 'qualquer',
      last_error: 'Recusado',
      updated_at: null,
      updated_by: null,
      sent_at: null,
      sent_by: null,
      sienge_id: 0,
    },
    names,
  );
  assert.equal(odd.status, 'draft');
  assert.equal(odd.lastError, 'Recusado');
  assert.equal(odd.siengeId, null);
});

test('fonte dos diários: lê o intervalo das obras e troca os ids pelos nomes numa leitura só', async () => {
  const queries: { table: string; filters: unknown[][] }[] = [];
  const tables: Record<string, Record<string, unknown>[]> = {
    daily_reports: [
      {
        work_id: 'blentt',
        report_date: '2026-12-21',
        status: 'draft',
        last_error: '',
        updated_at: '2026-12-21T12:12:00Z',
        updated_by: UUID_A,
        sent_at: null,
        sent_by: null,
        sienge_id: null,
      },
      {
        work_id: 'mozine',
        report_date: '2026-12-18',
        status: 'sent',
        last_error: '',
        updated_at: '2026-12-18T20:00:00Z',
        updated_by: 'qr',
        sent_at: '2026-12-18T20:00:00Z',
        sent_by: UUID_B,
        sienge_id: 600,
      },
    ],
    profiles: [
      { id: UUID_A, name: 'Pedro Lima' },
      { id: UUID_B, name: ' Mariana ' },
    ],
  };
  const client = {
    from(table: string) {
      const query = { table, filters: [] as unknown[][] };
      queries.push(query);
      const builder = {
        select: (...args: unknown[]) => (query.filters.push(['select', ...args]), builder),
        in: (...args: unknown[]) => (query.filters.push(['in', ...args]), builder),
        gte: (...args: unknown[]) => (query.filters.push(['gte', ...args]), builder),
        lte: (...args: unknown[]) => (query.filters.push(['lte', ...args]), builder),
        order: (...args: unknown[]) => (query.filters.push(['order', ...args]), builder),
        range: (...args: unknown[]) => (query.filters.push(['range', ...args]), builder),
        then: (resolve: (value: { data: unknown[]; error: null }) => unknown) => resolve({ data: tables[table], error: null }),
      };
      return builder;
    },
  } as unknown as SupabaseClient;
  const result = await loadDailyReminderReports(['blentt', 'mozine', 'atmos', 'blentt'], '2026-12-14', '2026-12-21', client);
  assert.deepEqual([...result.keys()], ['blentt', 'mozine', 'atmos']);
  assert.equal(result.get('atmos')!.size, 0);
  assert.equal(result.get('blentt')!.get('2026-12-21')!.updatedByName, 'Pedro Lima');
  const mozine = result.get('mozine')!.get('2026-12-18')!;
  assert.equal(mozine.sentByName, 'Mariana');
  // "qr" não é id de perfil: fica sem nome e não vai à consulta.
  assert.equal(mozine.updatedByName, '');
  const reportsQuery = queries.find(query => query.table === 'daily_reports')!;
  assert.deepEqual(
    reportsQuery.filters.find(f => f[0] === 'in'),
    ['in', 'work_id', ['blentt', 'mozine', 'atmos']],
  );
  assert.deepEqual(
    reportsQuery.filters.find(f => f[0] === 'gte'),
    ['gte', 'report_date', '2026-12-14'],
  );
  assert.deepEqual(
    reportsQuery.filters.find(f => f[0] === 'lte'),
    ['lte', 'report_date', '2026-12-21'],
  );
  const namesQuery = queries.filter(query => query.table === 'profiles');
  assert.equal(namesQuery.length, 1);
  assert.deepEqual(
    namesQuery[0].filters.find(f => f[0] === 'in'),
    ['in', 'id', [UUID_A, UUID_B]],
  );
  // Sem obra, sem leitura.
  const before = queries.length;
  assert.equal((await loadDailyReminderReports([], '2026-12-14', '2026-12-21', client)).size, 0);
  assert.equal(queries.length, before);
});
