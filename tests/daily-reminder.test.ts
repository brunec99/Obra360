import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAILY_REMINDER_EMAIL_KIND,
  DAILY_REMINDER_LOOKBACK_DAYS,
  DAILY_REMINDER_SLOTS,
  dailyDayView,
  dailyPendingDays,
  dailyReminderEmailKey,
  dailyReminderKeyPrefix,
  dailyReminderSlotAt,
  dailyReminderSubject,
  dailyResponsibleBlock,
  dayMonthOf,
  isDailyReminderDay,
  isDailyReminderSlot,
  type DailyReportBrief,
} from '../src/domain/daily-reminder';

const brief = (over: Partial<DailyReportBrief> = {}): DailyReportBrief => ({
  date: '2026-12-21',
  status: 'draft',
  lastError: '',
  updatedAt: '2026-12-21T12:12:00Z',
  updatedByName: 'Pedro Lima',
  sentAt: null,
  sentByName: '',
  siengeId: null,
  ...over,
});

test('horários do lembrete: só as horas das 10h e das 15h (regra 9)', () => {
  assert.deepEqual([...DAILY_REMINDER_SLOTS], [10, 15]);
  assert.equal(dailyReminderSlotAt(9), null);
  assert.equal(dailyReminderSlotAt(10), 10);
  assert.equal(dailyReminderSlotAt(11), null);
  assert.equal(dailyReminderSlotAt(14), null);
  assert.equal(dailyReminderSlotAt(15), 15);
  assert.equal(dailyReminderSlotAt(16), null);
  assert.equal(dailyReminderSlotAt(22), null);
  assert.ok(isDailyReminderSlot(10));
  assert.ok(isDailyReminderSlot(15));
  assert.ok(!isDailyReminderSlot(12));
  assert.ok(!isDailyReminderSlot('10'));
});

test('dia de lembrete: calendário da obra, padrão segunda a sexta, menos os feriados (regra 4)', () => {
  // 21/12/2026 é segunda; 19/12, sábado; 20/12, domingo.
  assert.equal(isDailyReminderDay('2026-12-21'), true);
  assert.equal(isDailyReminderDay('2026-12-18'), true);
  assert.equal(isDailyReminderDay('2026-12-19'), false);
  assert.equal(isDailyReminderDay('2026-12-20'), false);
  // Obra que trabalha no sábado.
  const saturday = { weekdays: [1, 2, 3, 4, 5, 6], holidays: [] };
  assert.equal(isDailyReminderDay('2026-12-19', saturday), true);
  assert.equal(isDailyReminderDay('2026-12-20', saturday), false);
  // Dia sem trabalho cadastrado no calendário da obra (recesso).
  const recess = { weekdays: [1, 2, 3, 4, 5], holidays: ['2026-12-24', '2026-12-31'] };
  assert.equal(isDailyReminderDay('2026-12-24', recess), false);
  assert.equal(isDailyReminderDay('2026-12-23', recess), true);
  // Feriado nacional sai sempre, mesmo que o calendário da obra não o tenha.
  assert.equal(isDailyReminderDay('2026-12-25'), false);
  assert.equal(isDailyReminderDay('2026-12-25', saturday), false);
  assert.equal(isDailyReminderDay('2027-01-01', saturday), false);
  // Sexta-feira Santa de 2026 (Páscoa em 05/04).
  assert.equal(isDailyReminderDay('2026-04-03'), false);
  // Carnaval é ponto facultativo: conta como dia de lembrete.
  assert.equal(isDailyReminderDay('2026-02-17'), true);
});

test('situação do diário de um dia: as quatro (regra 3)', () => {
  assert.deepEqual(dailyDayView('2026-12-21', null), {
    date: '2026-12-21',
    state: 'missing',
    at: null,
    by: '',
    siengeId: null,
    error: '',
  });
  assert.equal(dailyDayView('2026-12-21', undefined).state, 'missing');

  const sent = dailyDayView(
    '2026-12-21',
    brief({ status: 'sent', sentAt: '2026-12-21T17:22:00Z', sentByName: 'Mariana Souza', siengeId: 612, lastError: 'velho' }),
  );
  assert.deepEqual(sent, {
    date: '2026-12-21',
    state: 'sent',
    at: '2026-12-21T17:22:00Z',
    by: 'Mariana Souza',
    siengeId: 612,
    error: '',
  });
  // Enviado sem a hora do envio gravada: vale a última gravação.
  assert.equal(dailyDayView('2026-12-21', brief({ status: 'sent' })).at, '2026-12-21T12:12:00Z');

  const draft = dailyDayView('2026-12-21', brief({ lastError: '   ', siengeId: 99 }));
  assert.deepEqual(draft, { date: '2026-12-21', state: 'draft', at: '2026-12-21T12:12:00Z', by: 'Pedro Lima', siengeId: null, error: '' });

  const refused = dailyDayView('2026-12-21', brief({ lastError: '  Responsável não cadastrado no Sienge.  ' }));
  assert.equal(refused.state, 'refused');
  assert.equal(refused.error, 'Responsável não cadastrado no Sienge.');
  assert.equal(refused.by, 'Pedro Lima');
});

test('dias sem envio: dias de lembrete dos 7 antes de hoje, do mais novo ao mais antigo (regra 5)', () => {
  assert.equal(DAILY_REMINDER_LOOKBACK_DAYS, 7);
  // Hoje, segunda 21/12: olha de 14/12 a 20/12; fim de semana fora; hoje não entra.
  const reports = new Map<string, DailyReportBrief>([
    ['2026-12-21', brief({ date: '2026-12-21' })],
    ['2026-12-18', brief({ date: '2026-12-18', status: 'sent', sentAt: '2026-12-18T20:00:00Z', siengeId: 600 })],
    ['2026-12-17', brief({ date: '2026-12-17' })],
    ['2026-12-16', brief({ date: '2026-12-16', lastError: 'Sienge fora' })],
    // Diário num sábado de obra que não trabalha: não é cobrado.
    ['2026-12-19', brief({ date: '2026-12-19' })],
  ]);
  const days = dailyPendingDays('2026-12-21', reports);
  assert.deepEqual(
    days.map(day => [day.date, day.state]),
    [
      ['2026-12-17', 'draft'],
      ['2026-12-16', 'refused'],
      ['2026-12-15', 'missing'],
      ['2026-12-14', 'missing'],
    ],
  );
  // Obra que trabalha no sábado: 19/12 entra (rascunho).
  const saturday = dailyPendingDays('2026-12-21', reports, { weekdays: [1, 2, 3, 4, 5, 6], holidays: [] });
  assert.deepEqual(
    saturday.map(day => day.date),
    ['2026-12-19', '2026-12-17', '2026-12-16', '2026-12-15', '2026-12-14'],
  );
  // Segunda 28/12: o Natal (25/12, sexta) e o recesso da obra (24/12) não são cobrados.
  const afterChristmas = dailyPendingDays('2026-12-28', new Map(), { weekdays: [1, 2, 3, 4, 5], holidays: ['2026-12-24'] });
  assert.deepEqual(
    afterChristmas.map(day => day.date),
    ['2026-12-23', '2026-12-22', '2026-12-21'],
  );
  // Tudo enviado: nada.
  const allSent = new Map(
    ['2026-12-18', '2026-12-17', '2026-12-16', '2026-12-15', '2026-12-14'].map(date => [
      date,
      brief({ date, status: 'sent', sentAt: `${date}T20:00:00Z` }),
    ]),
  );
  assert.deepEqual(dailyPendingDays('2026-12-21', allSent), []);
  assert.equal(dailyPendingDays('2026-12-21', new Map(), undefined, 3).length, 1);
});

test('assunto do lembrete: diz o resultado do dia (regra 6)', () => {
  const head = 'Diário de Obra de hoje (21/12)';
  assert.equal(dailyReminderSubject('2026-12-21', []), `${head}: tudo enviado`);
  assert.equal(
    dailyReminderSubject('2026-12-21', [
      { workName: 'Blentt', sent: true },
      { workName: 'Mozine', sent: true },
    ]),
    `${head}: tudo enviado`,
  );
  // Uma obra só, enviada: também "tudo enviado" (a conferência de tudo enviado vem antes da de uma obra).
  assert.equal(dailyReminderSubject('2026-12-21', [{ workName: 'Blentt', sent: true }]), `${head}: tudo enviado`);
  assert.equal(dailyReminderSubject('2026-12-21', [{ workName: 'Blentt', sent: false }]), `${head}: Blentt não enviado`);
  assert.equal(dailyReminderSubject('2026-12-21', [{ workName: '  ', sent: false }]), `${head}: Obra não enviado`);
  assert.equal(
    dailyReminderSubject('2026-12-21', [
      { workName: 'Blentt', sent: false },
      { workName: 'Mozine', sent: false },
    ]),
    `${head}: 2 obras sem envio`,
  );
  assert.equal(
    dailyReminderSubject('2026-12-21', [
      { workName: 'Blentt', sent: true },
      { workName: 'Mozine', sent: false },
    ]),
    `${head}: Blentt enviado · Mozine não enviado`,
  );
  assert.equal(
    dailyReminderSubject('2026-12-21', [
      { workName: 'Atmos', sent: false },
      { workName: 'Blentt', sent: true },
      { workName: 'Mozine', sent: false },
    ]),
    `${head}: Atmos não enviado · Blentt enviado · Mozine não enviado`,
  );
  assert.equal(
    dailyReminderSubject('2026-12-21', [
      { workName: 'Atmos', sent: false },
      { workName: 'Blentt', sent: true },
      { workName: 'Brizz', sent: false },
      { workName: 'Mozine', sent: false },
      { workName: 'Tauá', sent: true },
    ]),
    `${head}: 3 de 5 obras sem envio`,
  );
  assert.equal(dayMonthOf('2026-01-05'), '05/01');
  assert.equal(dayMonthOf('qualquer'), 'qualquer');
});

test('chave da fila: uma por pessoa, dia e horário (regras 7 e 9)', () => {
  assert.equal(DAILY_REMINDER_EMAIL_KIND, 'obra360.diario_lembrete');
  assert.match(DAILY_REMINDER_EMAIL_KIND, /^obra360\.[a-z0-9_]+$/);
  assert.equal(dailyReminderEmailKey('2026-12-21', 10, 'u-1'), 'obra360.diario_lembrete:2026-12-21:10:u-1');
  assert.notEqual(dailyReminderEmailKey('2026-12-21', 10, 'u-1'), dailyReminderEmailKey('2026-12-21', 15, 'u-1'));
  assert.ok(dailyReminderEmailKey('2026-12-21', 15, 'u-1').startsWith(dailyReminderKeyPrefix('2026-12-21', 15)));
  assert.ok(!dailyReminderEmailKey('2026-12-21', 10, 'u-1').startsWith(dailyReminderKeyPrefix('2026-12-21', 15)));
});

test('quem pode ser responsável: tem a obra, o Diário de Obra e não é Consulta (regra 2)', () => {
  assert.equal(dailyResponsibleBlock({ role: 'planner', modules: ['diario'], workIds: ['blt'] }, 'blt'), null);
  assert.equal(dailyResponsibleBlock({ role: 'admin', modules: [], workIds: ['blt'] }, 'blt'), null);
  assert.equal(dailyResponsibleBlock({ role: 'viewer', modules: ['diario'], workIds: ['blt'] }, 'blt'), 'consulta');
  assert.equal(dailyResponsibleBlock({ role: 'manager', modules: ['histograma'], workIds: ['blt'] }, 'blt'), 'sem-diario');
  assert.equal(dailyResponsibleBlock({ role: 'admin', modules: [], workIds: ['mzn'] }, 'blt'), 'sem-obra');
  assert.equal(dailyResponsibleBlock({ role: 'planner', modules: ['diario'], workIds: null }, 'blt'), 'sem-obra');
  // Sem a obra na pergunta, só o papel e o módulo.
  assert.equal(dailyResponsibleBlock({ role: 'planner', modules: ['diario'] }), null);
});
