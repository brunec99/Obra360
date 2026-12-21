import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dailyResponsibleRefusal,
  dailyResponsiblesView,
  emptyReminderSlots,
  parseDailyResponsibleCommand,
  type DailyResponsibleMarkInput,
  type DailyResponsiblePersonInput,
} from '../src/application/use-cases/daily-responsibles';
import {
  diaryResponsiblesNote,
  hasToggle,
  joinNames,
  markedByText,
  markStamp,
  nameSeparator,
  profileLabel,
  responsibleCountLabel,
  slotStatusText,
  todayReminderText,
  toggleDisabled,
  type DailyResponsiblesReady,
} from '../src/modules/configuracoes/daily-responsibles-view';

/* Responsáveis pelo Diário de Obra (20/12/2026, modelo aprovado com 11 regras): a seção das Configurações da obra
 * (regras 1, 2 e 8), o rodapé com o lembrete de hoje e a linha do alto do Diário (regra 10). */

const W = 'obra-1';
const TODAY = '2026-12-21';
const person = (id: string, name: string, over: Partial<DailyResponsiblePersonInput> = {}): DailyResponsiblePersonInput => ({
  id,
  name,
  role: 'planner',
  workIds: [W],
  modules: ['diario'],
  ...over,
});
const mark = (
  profileId: string,
  createdBy: string | null = 'bruno',
  createdAt = '2026-12-20T13:14:00.000Z',
): DailyResponsibleMarkInput => ({
  profileId,
  createdBy,
  createdAt,
});
const view = (input: Partial<Parameters<typeof dailyResponsiblesView>[0]> = {}) =>
  dailyResponsiblesView({
    workId: W,
    people: [],
    marks: [],
    names: new Map([['bruno', 'Bruno']]),
    siengeLinked: true,
    canEdit: true,
    today: TODAY,
    reminderDay: true,
    calendarLabel: 'segunda a sexta, sem feriados marcados',
    slots: emptyReminderSlots(),
    ...input,
  });
const ready = (response: ReturnType<typeof view>): DailyResponsiblesReady => {
  assert.ok(response.available);
  return response;
};

// ─── A resposta da seção ─────────────────────────────────────────────────────────

test('quem pode ser marcado vem primeiro, em nome; os bloqueados embaixo, também em nome', () => {
  const result = ready(
    view({
      people: [
        person('c', 'Carlos Mendes', { role: 'viewer' }),
        person('r', 'Rafael Torres', { role: 'manager' }),
        person('l', 'Lucas Ferreira', { modules: [] }),
        person('m', 'Mariana Costa'),
        person('a', 'Ana Admin', { role: 'admin', modules: [] }),
      ],
    }),
  );
  assert.deepEqual(
    result.people.map(p => p.name),
    ['Ana Admin', 'Mariana Costa', 'Rafael Torres', 'Carlos Mendes', 'Lucas Ferreira'],
  );
  assert.deepEqual(
    result.people.map(p => p.block),
    [null, null, null, 'consulta', 'sem-diario'],
  );
  assert.equal(result.people[3].blockText, 'Não pode enviar o diário: perfil de consulta');
  assert.equal(result.people[4].blockText, 'Sem o Diário de Obra (3.4) liberado');
  assert.equal(result.people[0].blockText, '');
});

test('nome igual desempata pelo id, para a ordem não pular entre leituras', () => {
  const result = ready(view({ people: [person('z', 'João'), person('b', 'João')] }));
  assert.deepEqual(
    result.people.map(p => p.profileId),
    ['b', 'z'],
  );
});

test('quem perdeu a obra e continua marcado aparece com "sem-obra" e o botão para desmarcar; sem marca, não aparece', () => {
  const result = ready(
    view({
      people: [person('m', 'Mariana Costa')],
      formerPeople: [person('p', 'Pedro Lima', { workIds: ['outra'] }), person('x', 'Xavier', { workIds: [] })],
      marks: [mark('m'), mark('p')],
    }),
  );
  assert.deepEqual(
    result.people.map(p => [p.name, p.block, p.responsible]),
    [
      ['Mariana Costa', null, true],
      ['Pedro Lima', 'sem-obra', true],
    ],
  );
  assert.equal(result.people[1].blockText, 'Perdeu o acesso à obra: não recebe o lembrete');
  assert.ok(hasToggle(result.people[1]));
});

test('a contagem deixa de fora os responsáveis bloqueados', () => {
  const result = ready(
    view({
      people: [person('m', 'Mariana Costa'), person('c', 'Carlos', { role: 'viewer' }), person('j', 'Juliana')],
      marks: [mark('m'), mark('c')],
    }),
  );
  assert.equal(result.count, 1);
  assert.equal(result.people.filter(p => p.responsible).length, 2);
});

test('quem marcou sai pelo nome; perfil apagado (ou nulo) fica vazio', () => {
  const result = ready(
    view({
      people: [person('m', 'Mariana'), person('p', 'Pedro'), person('j', 'Juliana')],
      marks: [mark('m', 'bruno'), mark('p', 'apagado'), mark('j', null)],
    }),
  );
  const byId = Object.fromEntries(result.people.map(p => [p.profileId, p]));
  assert.equal(byId.m.markedByName, 'Bruno');
  assert.equal(byId.p.markedByName, '');
  assert.equal(byId.j.markedByName, '');
  assert.equal(byId.m.markedAt, '2026-12-20T13:14:00.000Z');
});

test('fora de dia de lembrete não há horários de hoje, mesmo que a fila responda', () => {
  assert.equal(ready(view({ reminderDay: false, slots: emptyReminderSlots() })).slots, null);
  assert.deepEqual(ready(view({ reminderDay: true })).slots, [
    { slot: 10, queued: 0, delivered: 0 },
    { slot: 15, queued: 0, delivered: 0 },
  ]);
});

test('a resposta leva a ligação com o Sienge, quem pode editar e o calendário', () => {
  const result = ready(view({ siengeLinked: false, canEdit: false }));
  assert.equal(result.siengeLinked, false);
  assert.equal(result.canEdit, false);
  assert.equal(result.calendarLabel, 'segunda a sexta, sem feriados marcados');
  assert.equal(result.today, TODAY);
});

// ─── O comando e a recusa ────────────────────────────────────────────────────────

test('o comando confere obra, pessoa e o booleano', () => {
  assert.deepEqual(parseDailyResponsibleCommand({ workId: ' obra-1 ', profileId: ' p ', responsible: true }), {
    workId: 'obra-1',
    profileId: 'p',
    responsible: true,
  });
  assert.throws(() => parseDailyResponsibleCommand(null), /Obra não informada/);
  assert.throws(() => parseDailyResponsibleCommand({ workId: W }), /Pessoa não informada/);
  assert.throws(() => parseDailyResponsibleCommand({ workId: W, profileId: 'p', responsible: 'sim' }), /Diga se a pessoa/);
});

test('desmarcar sempre pode; marcar exige Sienge, pessoa conhecida e sem bloqueio', () => {
  const on = { workId: W, profileId: 'p', responsible: true };
  const off = { ...on, responsible: false };
  assert.equal(dailyResponsibleRefusal(off, null, false), null);
  assert.match(dailyResponsibleRefusal(on, person('p', 'Pedro'), false) ?? '', /não está ligada ao Sienge/);
  assert.match(dailyResponsibleRefusal(on, null, true) ?? '', /Pessoa não encontrada/);
  assert.equal(
    dailyResponsibleRefusal(on, person('p', 'Pedro', { role: 'viewer' }), true),
    'Pedro não pode ser responsável pelo diário. Não pode enviar o diário: perfil de consulta.',
  );
  assert.match(
    dailyResponsibleRefusal(on, person('p', '', { modules: [] }), true) ?? '',
    /^Esta pessoa não pode ser responsável pelo diário\. Sem o Diário de Obra \(3\.4\) liberado\.$/,
  );
  assert.match(dailyResponsibleRefusal(on, person('p', 'Pedro', { workIds: [] }), true) ?? '', /Perdeu o acesso à obra/);
  assert.equal(dailyResponsibleRefusal(on, person('p', 'Pedro'), true), null);
});

// ─── Os textos da seção ──────────────────────────────────────────────────────────

test('perfil pelo rótulo da grade de usuários', () => {
  assert.equal(profileLabel('viewer'), 'Consulta');
  assert.equal(profileLabel('planner'), 'Planejador');
  assert.equal(profileLabel('manager'), 'Gestor');
  assert.equal(profileLabel('admin'), 'Admin');
  assert.equal(profileLabel('outro'), 'outro');
});

test('contagem do rodapé', () => {
  assert.equal(responsibleCountLabel(0), 'Nenhum responsável');
  assert.equal(responsibleCountLabel(1), '1 responsável');
  assert.equal(responsibleCountLabel(3), '3 responsáveis');
});

test('"Marcado por": quem marcou e quando, em Brasília; o ano só aparece quando não é o de agora', () => {
  const now = new Date('2026-12-21T15:00:00.000Z');
  assert.equal(
    markedByText({ responsible: true, markedByName: 'Bruno', markedAt: '2026-12-20T13:14:00.000Z' }, now),
    'Bruno · 20/12, 10:14',
  );
  assert.equal(markedByText({ responsible: true, markedByName: '', markedAt: '2026-12-20T13:14:00.000Z' }, now), '20/12, 10:14');
  assert.equal(markedByText({ responsible: true, markedByName: '', markedAt: null }, now), '—');
  assert.equal(markedByText({ responsible: false, markedByName: 'Bruno', markedAt: '2026-12-20T13:14:00.000Z' }, now), '—');
  assert.equal(markStamp('2025-12-31T23:30:00.000Z', now), '31/12/2025, 20:30');
  assert.equal(markStamp('lixo', now), '');
});

test('cada horário de hoje: entregue, na fila, ainda não saiu ou não saiu', () => {
  assert.equal(slotStatusText({ slot: 10, queued: 2, delivered: 2 }, 11), '10h entregue a 2 pessoas');
  assert.equal(slotStatusText({ slot: 10, queued: 1, delivered: 1 }, 11), '10h entregue a 1 pessoa');
  assert.equal(slotStatusText({ slot: 10, queued: 2, delivered: 1 }, 10), '10h entregue a 1 pessoa, 1 na fila');
  assert.equal(slotStatusText({ slot: 10, queued: 2, delivered: 0 }, 10), '10h na fila');
  assert.equal(slotStatusText({ slot: 15, queued: 0, delivered: 0 }, 11), '15h ainda não saiu');
  // O servidor tenta durante a hora inteira (regra 9): às 15h40 sem e-mail ainda é "ainda não saiu".
  assert.equal(slotStatusText({ slot: 15, queued: 0, delivered: 0 }, 15), '15h ainda não saiu');
  assert.equal(slotStatusText({ slot: 10, queued: 0, delivered: 0 }, 11), '10h não saiu');
});

test('a linha "Hoje" do rodapé', () => {
  const base = {
    siengeLinked: true,
    reminderDay: true,
    count: 2,
    today: TODAY,
    slots: [
      { slot: 10 as const, queued: 2, delivered: 2 },
      { slot: 15 as const, queued: 0, delivered: 0 },
    ],
  };
  // 21/12/2026 11h20 em Brasília (UTC-3).
  const at = new Date('2026-12-21T14:20:00.000Z');
  assert.equal(todayReminderText(base, at), 'Hoje: 10h entregue a 2 pessoas · 15h ainda não saiu');
  assert.equal(todayReminderText({ ...base, reminderDay: false, slots: null }, at), 'Hoje não tem lembrete: dia sem trabalho na obra');
  assert.equal(todayReminderText({ ...base, siengeLinked: false }, at), null);
  assert.equal(todayReminderText({ ...base, slots: null }, at), null);
  assert.equal(todayReminderText({ ...base, count: 0 }, at), null);
  // A resposta é de ontem (tela aberta desde então): não compara a fila de um dia com a hora do outro.
  assert.equal(todayReminderText(base, new Date('2026-12-22T14:20:00.000Z')), null);
  // 02h30 UTC de 22/12 ainda é 21/12 em Brasília, depois das 15h.
  assert.equal(todayReminderText(base, new Date('2026-12-22T02:30:00.000Z')), 'Hoje: 10h entregue a 2 pessoas · 15h não saiu');
});

test('o botão: quem tem, e quando fica desligado', () => {
  const free = { block: null, responsible: false };
  const marked = { block: null, responsible: true };
  const blockedOff = { block: 'consulta' as const, responsible: false };
  const blockedOn = { block: 'sem-obra' as const, responsible: true };
  assert.equal(hasToggle(free), true);
  assert.equal(hasToggle(blockedOff), false);
  assert.equal(hasToggle(blockedOn), true);

  const linked = { canEdit: true, siengeLinked: true };
  assert.equal(toggleDisabled(free, linked, false), false);
  assert.equal(toggleDisabled(free, linked, true), true, 'outra gravação no ar');
  assert.equal(toggleDisabled(free, { ...linked, canEdit: false }, false), true, 'Consulta só vê');
  assert.equal(toggleDisabled(marked, { ...linked, canEdit: false }, false), true);
  // Obra sem Sienge (regra 8): não marca, mas desmarca.
  assert.equal(toggleDisabled(free, { ...linked, siengeLinked: false }, false), true);
  assert.equal(toggleDisabled(marked, { ...linked, siengeLinked: false }, false), false);
  // Bloqueado e ainda marcado: dá para desmarcar.
  assert.equal(toggleDisabled(blockedOn, linked, false), false);
  assert.equal(toggleDisabled(blockedOff, linked, false), true);
});

// ─── A linha do alto do Diário (regra 10) ────────────────────────────────────────

test('nomes em "A, B e C"', () => {
  assert.equal(joinNames([]), '');
  assert.equal(joinNames(['A']), 'A');
  assert.equal(joinNames(['A', 'B']), 'A e B');
  assert.equal(joinNames(['A', 'B', 'C']), 'A, B e C');
  assert.deepEqual(
    [0, 1, 2].map(index => nameSeparator(index, 3)),
    ['', ', ', ' e '],
  );
});

test('o alto do Diário: os responsáveis, o aviso de ninguém ou nada', () => {
  assert.deepEqual(diaryResponsiblesNote({ available: true, siengeLinked: true, names: ['Mariana Costa', 'Pedro Lima'] }), {
    kind: 'names',
    names: ['Mariana Costa', 'Pedro Lima'],
    reminder: true,
    text: 'Responsáveis: Mariana Costa e Pedro Lima · lembrete às 10h e às 15h · mudar em Configurações',
  });
  assert.deepEqual(diaryResponsiblesNote({ available: true, siengeLinked: true, names: [] }), {
    kind: 'nobody',
    text: 'Ninguém recebe o lembrete do diário. Marque um responsável em Configurações da obra.',
  });
  // Sem Sienge não há lembrete: ninguém marcado não ganha o aviso; com alguém, a linha diz que não sai.
  assert.equal(diaryResponsiblesNote({ available: true, siengeLinked: false, names: [] }), null);
  assert.equal(
    diaryResponsiblesNote({ available: true, siengeLinked: false, names: ['Mariana'] })?.text,
    'Responsáveis: Mariana · sem lembrete: a obra não está ligada ao Sienge · mudar em Configurações',
  );
  // Sem a 0082, falha na leitura ou servidor antigo: nada, para não dizer "ninguém" sem saber.
  assert.equal(diaryResponsiblesNote({ available: false, siengeLinked: true, names: [] }), null);
  assert.equal(diaryResponsiblesNote(null), null);
  assert.equal(diaryResponsiblesNote(undefined), null);
});
