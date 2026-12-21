import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DailyDayView } from '../src/domain/daily-reminder';
import {
  DAILY_REMINDER_PENDING_TITLE,
  DAILY_REMINDER_RULE,
  dailyReminderEmail,
  dailyReminderLead,
  dailyReminderLink,
  dailyStateLine,
  enqueueDailyReminderEmail,
  fitsDailyReminderLimits,
  type DailyReminderWork,
} from '../src/infrastructure/email/daily-reminder-email';
import { outboundEmailProblem } from '../src/infrastructure/email/outbound-email';

const ORIGIN = 'https://obra360.example.com';
const TODAY = '2026-12-21'; // segunda-feira
const FOOTER = 'Obra 360 · ATR Incorporadora — mensagem automática, não responda.';

const view = (over: Partial<DailyDayView> = {}): DailyDayView => ({
  date: TODAY,
  state: 'missing',
  at: null,
  by: '',
  siengeId: null,
  error: '',
  ...over,
});
// Brasília é UTC−3: 12:12Z = 09:12, 17:22Z = 14:22, 17:50Z = 14:50.
const draft = view({ state: 'draft', at: '2026-12-21T12:12:00Z', by: 'Pedro Lima' });
const sent = view({ state: 'sent', at: '2026-12-21T17:22:00Z', by: 'Pedro Lima', siengeId: 612 });
const refused = view({ state: 'refused', at: '2026-12-21T17:50:00Z', by: 'Pedro Lima', error: 'Responsável não cadastrado.' });
const work = (over: Partial<DailyReminderWork> = {}): DailyReminderWork => ({
  workId: 'blentt',
  workName: 'Blentt',
  workCode: 'BLT',
  today: view(),
  pending: [],
  ...over,
});

test('linha da situação: as quatro do modelo, no relógio de Brasília (regra 3)', () => {
  assert.equal(dailyStateLine(sent), 'Enviado às 14:22 por Pedro Lima · nº 612 no Sienge');
  assert.equal(dailyStateLine(draft), 'Não enviado · rascunho salvo às 09:12 por Pedro Lima');
  assert.equal(dailyStateLine(refused), 'Não enviado · o Sienge recusou o envio às 14:50');
  assert.equal(dailyStateLine(view()), 'Não começado');
  // Sem o nome de quem gravou, sem o "por"; sem o número do Sienge, sem o "nº".
  assert.equal(dailyStateLine({ ...draft, by: '  ' }), 'Não enviado · rascunho salvo às 09:12');
  assert.equal(dailyStateLine({ ...sent, by: '', siengeId: null }), 'Enviado às 14:22');
  // Gravado em outro dia que não o do diário: diz o dia. 20/12 20:40Z = 17:40 de Brasília; 22/12 01:30Z = 21/12 22:30.
  assert.equal(dailyStateLine({ ...draft, at: '2026-12-20T20:40:00Z' }), 'Não enviado · rascunho salvo em 20/12 às 17:40 por Pedro Lima');
  assert.equal(dailyStateLine({ ...draft, at: '2026-12-22T01:30:00Z' }), 'Não enviado · rascunho salvo às 22:30 por Pedro Lima');
  assert.equal(dailyStateLine({ ...draft, at: 'não é data' }), 'Não enviado · rascunho salvo por Pedro Lima');
});

test('frase de abertura: o resultado do dia, como no modelo (regra 6)', () => {
  assert.equal(
    dailyReminderLead(TODAY, [{ today: draft }, { today: view() }]),
    'O diário de hoje, segunda-feira, 21/12, ainda não foi enviado ao Sienge em 2 obras.',
  );
  assert.equal(dailyReminderLead(TODAY, [{ today: draft }]), 'O diário de hoje, segunda-feira, 21/12, ainda não foi enviado ao Sienge.');
  assert.equal(dailyReminderLead(TODAY, [{ today: sent }]), 'O diário de hoje, segunda-feira, 21/12, já foi enviado ao Sienge nesta obra.');
  assert.equal(
    dailyReminderLead(TODAY, [{ today: sent }, { today: sent }]),
    'O diário de hoje, segunda-feira, 21/12, já foi enviado ao Sienge em todas as suas obras.',
  );
  // Parte enviada (o lembrete das 15h do modelo): os cartões dizem qual.
  assert.equal(dailyReminderLead(TODAY, [{ today: sent }, { today: refused }]), 'Situação do diário de hoje, segunda-feira, 21/12.');
  assert.equal(dailyReminderLead('2026-12-19', [{ today: draft }]), 'O diário de hoje, sábado, 19/12, ainda não foi enviado ao Sienge.');
});

test('lembrete das 10h do modelo: duas obras sem envio e um dia esquecido', () => {
  const email = dailyReminderEmail({
    day: TODAY,
    slot: 10,
    works: [
      work({ today: draft }),
      work({
        workId: 'mozine',
        workName: 'Mozine',
        workCode: 'MZN',
        pending: [view({ date: '2026-12-18' })],
      }),
    ],
    siteOrigin: ORIGIN,
    firstName: 'Mariana',
  });
  assert.equal(email.subject, 'Diário de Obra de hoje (21/12): 2 obras sem envio');
  assert.ok(email.text.includes('Lembrete das 10h'));
  assert.ok(email.html.includes('>Lembrete das 10h</p>'));
  assert.ok(email.html.includes('Obra 360 · Diário de Obra'));
  assert.ok(email.html.includes('#0a364d'));
  assert.ok(email.text.includes('Olá, Mariana. O diário de hoje, segunda-feira, 21/12, ainda não foi enviado ao Sienge em 2 obras.'));
  assert.ok(email.text.includes('BLENTT · BLT\nNão enviado · rascunho salvo às 09:12 por Pedro Lima'));
  assert.ok(email.text.includes('MOZINE · MZN\nNão começado'));
  assert.ok(email.html.includes('>Blentt · BLT</p>'));
  // Um botão por obra sem envio, com o dia de hoje no link.
  assert.equal(email.html.split('>Abrir o diário de hoje</a>').length - 1, 2);
  assert.ok(email.html.includes(`href="${ORIGIN}/obras/blentt/diario?data=2026-12-21"`));
  assert.ok(email.html.includes(`href="${ORIGIN}/obras/mozine/diario?data=2026-12-21"`));
  assert.ok(email.text.includes(`Abrir o diário de hoje: ${ORIGIN}/obras/mozine/diario?data=2026-12-21`));
  // Os dias sem envio, com o link do dia.
  assert.equal(DAILY_REMINDER_PENDING_TITLE, 'Ficaram sem envio nos últimos 7 dias');
  assert.ok(email.html.includes(`>${DAILY_REMINDER_PENDING_TITLE}</p>`));
  assert.ok(email.html.includes(`Mozine · sexta, 18/12 · não começado · <a href="${ORIGIN}/obras/mozine/diario?data=2026-12-18"`));
  assert.ok(email.text.includes(`- Mozine · sexta, 18/12 · não começado · abrir: ${ORIGIN}/obras/mozine/diario?data=2026-12-18`));
  // Rodapé do modelo.
  assert.equal(
    DAILY_REMINDER_RULE,
    'Você recebe este lembrete porque é responsável pelo Diário de Obra destas obras, em Configurações da obra. Ele sai às 10h e às 15h, nos dias de trabalho da obra.',
  );
  assert.ok(email.html.includes(`${DAILY_REMINDER_RULE} ${FOOTER}`));
  assert.ok(email.text.endsWith(FOOTER));
  assert.ok(email.html.startsWith('<!doctype html'));
  assert.ok(fitsDailyReminderLimits(email));
});

test('lembrete das 15h do modelo: uma enviada (verde, sem botão) e uma recusada (vermelha, com o motivo)', () => {
  const email = dailyReminderEmail({
    day: TODAY,
    slot: 15,
    works: [
      work({ today: sent }),
      work({ workId: 'mozine', workName: 'Mozine', workCode: 'MZN', today: refused, pending: [view({ date: '2026-12-18' })] }),
    ],
    siteOrigin: ORIGIN,
    firstName: 'Mariana',
  });
  assert.equal(email.subject, 'Diário de Obra de hoje (21/12): Blentt enviado · Mozine não enviado');
  assert.ok(email.html.includes('>Lembrete das 15h</p>'));
  assert.ok(email.text.includes('Olá, Mariana. Situação do diário de hoje, segunda-feira, 21/12.'));
  assert.ok(email.text.includes('Enviado às 14:22 por Pedro Lima · nº 612 no Sienge'));
  assert.ok(email.text.includes('Não enviado · o Sienge recusou o envio às 14:50\nMotivo dado pelo Sienge: Responsável não cadastrado.'));
  // Cores do modelo: verde do enviado, vermelho da recusa.
  assert.ok(email.html.includes('color:#046c4e;font-weight:600">Enviado às 14:22'));
  assert.ok(email.html.includes('color:#a3221a;font-weight:600">Não enviado · o Sienge recusou'));
  // Botão só na obra sem envio.
  assert.equal(email.html.split('>Abrir o diário de hoje</a>').length - 1, 1);
  assert.ok(!email.html.includes('/obras/blentt/diario?data='));
  assert.ok(fitsDailyReminderLimits(email));
});

test('tudo enviado: o e-mail sai igual, sem botão e sem a seção dos dias quando não há nenhum (regras 5 e 6)', () => {
  const one = dailyReminderEmail({ day: TODAY, slot: 15, works: [work({ today: sent })], siteOrigin: ORIGIN });
  assert.equal(one.subject, 'Diário de Obra de hoje (21/12): tudo enviado');
  assert.ok(one.text.startsWith('Obra 360 · Diário de Obra · Lembrete das 15h\n\nOlá. O diário de hoje, segunda-feira, 21/12, já foi'));
  assert.ok(one.text.includes('já foi enviado ao Sienge nesta obra.'));
  assert.ok(!one.html.includes('Abrir o diário de hoje'));
  assert.ok(!one.html.includes(DAILY_REMINDER_PENDING_TITLE));
  assert.ok(!one.text.includes(DAILY_REMINDER_PENDING_TITLE.toUpperCase()));
  // Hoje enviado, mas um dia da semana ficou sem: a seção aparece, com o rascunho e a recusa daquele dia.
  const late = dailyReminderEmail({
    day: TODAY,
    slot: 10,
    works: [
      work({
        today: sent,
        pending: [
          view({ date: '2026-12-17', state: 'draft', at: '2026-12-17T20:40:00Z', by: 'Ana' }),
          view({ date: '2026-12-16', state: 'refused', at: '2026-12-16T18:00:00Z', error: 'x' }),
        ],
      }),
    ],
    siteOrigin: ORIGIN,
  });
  assert.ok(late.text.includes('- Blentt · quinta, 17/12 · não enviado · rascunho salvo às 17:40 por Ana · abrir:'));
  assert.ok(late.text.includes('- Blentt · quarta, 16/12 · não enviado · o Sienge recusou o envio às 15:00 · abrir:'));
  // O motivo da recusa fica só no cartão de hoje, não na lista.
  assert.ok(!late.text.includes('Motivo dado pelo Sienge'));
});

test('escapa nomes, siglas e a mensagem do Sienge; sem endereço público, sem link', () => {
  const email = dailyReminderEmail({
    day: TODAY,
    slot: 10,
    works: [
      work({
        workName: 'Obra <b>A&B</b>',
        workCode: '"X"',
        today: { ...refused, error: '<script>alert(1)</script>' },
        pending: [view({ date: '2026-12-18' })],
      }),
    ],
    siteOrigin: undefined,
    firstName: '<Ana>',
  });
  assert.ok(!email.html.includes('<b>A&B</b>'));
  assert.ok(email.html.includes('Obra &lt;b&gt;A&amp;B&lt;/b&gt; · &quot;X&quot;'));
  assert.ok(!email.html.includes('<script>'));
  assert.ok(email.html.includes('Motivo dado pelo Sienge: &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(email.html.includes('Olá, &lt;Ana&gt;.'));
  // Sem endereço: nem botão nem "abrir", o resto igual.
  assert.ok(!email.html.includes('href='));
  assert.ok(!email.html.includes('Abrir o diário de hoje'));
  assert.ok(!email.text.includes('abrir:'));
  assert.ok(email.text.includes('Obra <b>A&B</b> · sexta, 18/12 · não começado'));
  assert.ok(fitsDailyReminderLimits(email));
  // Links: só http(s), com a obra codificada e a data no formato do banco.
  assert.equal(dailyReminderLink(`${ORIGIN}/`, 'obra 1', TODAY), `${ORIGIN}/obras/obra%201/diario?data=2026-12-21`);
  assert.equal(dailyReminderLink(undefined, 'blentt', TODAY), undefined);
  assert.equal(dailyReminderLink('javascript:alert(1)//', 'blentt', TODAY), undefined);
  assert.equal(dailyReminderLink(ORIGIN, 'blentt', '21/12/2026'), undefined);
  // Assunto nunca quebra linha.
  const broken = dailyReminderEmail({ day: TODAY, slot: 10, works: [work({ workName: 'Obra\nNova' })], siteOrigin: ORIGIN });
  assert.ok(!/[\r\n]/.test(broken.subject));
  assert.equal(broken.subject, 'Diário de Obra de hoje (21/12): Obra Nova não enviado');
});

test('cabe na fila mesmo no caso extremo: muitas obras, nomes longos e mensagens enormes', () => {
  const longName = 'Ç&<'.repeat(60);
  const works = Array.from({ length: 200 }, (_, at) =>
    work({
      workId: `obra-${at}-${'x'.repeat(40)}`,
      workName: `${longName} ${at}`,
      workCode: 'C&<'.repeat(10),
      today: { ...refused, by: 'Nome&<'.repeat(20), error: 'Erro & <falha> '.repeat(100) },
      pending: Array.from({ length: 5 }, (_, back) =>
        view({ date: `2026-12-${String(18 - back).padStart(2, '0')}`, state: 'draft', at: '2026-12-15T12:00:00Z', by: 'Ç&<'.repeat(30) }),
      ),
    }),
  );
  const email = dailyReminderEmail({ day: TODAY, slot: 10, works, siteOrigin: ORIGIN, firstName: 'Mariana' });
  assert.ok(fitsDailyReminderLimits(email));
  assert.ok(email.subject.endsWith('200 obras sem envio'));
  assert.ok(/E mais \d+ obras: abra o Diário de Obra de cada uma\./.test(email.text));
  assert.ok(/E mais \d+ dias sem envio: o Diário de Obra mostra todos\./.test(email.text));
  // O caso comum fica inteiro: 30 obras de nome curto, sem corte.
  const many = dailyReminderEmail({
    day: TODAY,
    slot: 10,
    works: Array.from({ length: 30 }, (_, at) => work({ workId: `o${at}`, workName: `Obra ${at}`, today: draft })),
    siteOrigin: ORIGIN,
  });
  assert.ok(fitsDailyReminderLimits(many));
  assert.ok(!many.text.includes('E mais'));
  assert.equal(many.html.split('>Abrir o diário de hoje</a>').length - 1, 30);
});

test('fila: tipo, chave por dia, horário e pessoa, gravado em outbound_emails', async () => {
  const email = dailyReminderEmail({ day: TODAY, slot: 15, works: [work({ today: draft })], siteOrigin: ORIGIN, firstName: 'Mariana' });
  assert.equal(
    outboundEmailProblem({ kind: 'obra360.diario_lembrete', toUserId: 'u-1', idempotencyKey: 'obra360.diario_lembrete:x', ...email }),
    null,
  );
  const writes: { table: string; row: Record<string, unknown>; options: unknown }[] = [];
  const client = {
    auth: { admin: { getUserById: async () => ({ data: { user: { email: ' Mariana@ATR.com.br ' } }, error: null }) } },
    from: (table: string) => ({
      upsert: (row: Record<string, unknown>, options: unknown) => {
        writes.push({ table, row, options });
        return { select: async () => ({ data: writes.length === 1 ? [{ id: 'e-1' }] : [], error: null }) };
      },
    }),
  } as unknown as SupabaseClient;
  assert.deepEqual(await enqueueDailyReminderEmail(client, email, TODAY, 15, 'u-1'), { created: true });
  // O mesmo horário de novo (servidor reiniciado no meio da hora): a chave repetida não grava.
  assert.deepEqual(await enqueueDailyReminderEmail(client, email, TODAY, 15, 'u-1'), { created: false });
  assert.equal(writes[0].table, 'outbound_emails');
  assert.deepEqual(writes[0].options, { onConflict: 'idempotency_key', ignoreDuplicates: true });
  assert.equal(writes[0].row.kind, 'obra360.diario_lembrete');
  assert.equal(writes[0].row.idempotency_key, 'obra360.diario_lembrete:2026-12-21:15:u-1');
  assert.equal(writes[0].row.to_email, 'mariana@atr.com.br');
  assert.equal(writes[0].row.subject, email.subject);
  assert.equal(writes[0].row.html, email.html);
  assert.equal(writes[0].row.text_body, email.text);
});
