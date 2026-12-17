import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PendingNotification } from '../src/application/use-cases/pending-commands';
import { enqueuePendingEmail, PENDING_EMAIL_KIND, pendingEmail, renderPendingEmail } from '../src/infrastructure/email/pending-email';
import { OBRA360_EMAIL_FOOTER } from '../src/infrastructure/email/obra360-frame';
import { OUTBOUND_MAX_HTML, outboundEmailProblem } from '../src/infrastructure/email/outbound-email';

/** Aviso por e-mail da Lista de pendência montado no Obra 360 (11/12/2026): até então o Takt Hub desenhava o e-mail a
 * partir do payload (`renderObraPendencia`); o desenho foi portado sem mudança e vai pronto para a fila própria
 * (`outbound_emails`), que o n8n entrega pela caixa aplicativo@. */

const NOW = '2026-12-11T12:00:00.000Z';
const ctx = { workId: 'obra-1', workName: 'Atmos', origin: 'https://obra360.exemplo', now: NOW };
const mention = (over: Partial<PendingNotification> = {}): PendingNotification => ({
  reason: 'mencao',
  userId: 'u-rafa',
  userName: 'Rafael Costa',
  cardId: 'c-1',
  cardTitle: 'Liberar fachada',
  messageId: 'm-1',
  text: 'Pode conferir\na medição?',
  authorName: 'Ana Lima',
  dueDate: '2026-11-20',
  status: 'doing',
  responsibleName: 'Bia Souza',
  ...over,
});
const queued = (email: ReturnType<typeof pendingEmail>) => ({
  kind: PENDING_EMAIL_KIND,
  toUserId: email.toUserId,
  subject: email.subject,
  html: email.html,
  text: email.text,
  idempotencyKey: email.idempotencyKey,
});

test('pendência: menção sai como documento inteiro, com saudação, mensagem, situação e botão para o card', () => {
  const email = pendingEmail(mention(), ctx);
  assert.match(email.html, /^<!doctype html/);
  assert.equal(outboundEmailProblem(queued(email)), null);
  assert.equal(email.subject, 'Ana Lima marcou você em "Liberar fachada" (Atmos)');
  assert.equal(email.idempotencyKey, 'obra360.pendencia:mencao:m-1:u-rafa');
  // Moldura do Obra 360, sem nada do Takt Hub.
  assert.ok(email.html.includes('Obra 360'));
  assert.ok(email.html.includes('&nbsp;· Lista de pendência'));
  assert.ok(email.html.includes(OBRA360_EMAIL_FOOTER));
  assert.ok(!/takt/i.test(email.html) && !/takt/i.test(email.text));
  assert.ok(email.html.includes('Oi, Rafael.'));
  assert.ok(email.html.includes('Ana Lima marcou você na conversa de uma pendência da obra Atmos.'));
  assert.ok(email.html.includes('Pode conferir<br>a medição?'));
  assert.ok(email.html.includes('Entrega 20/11/2026 · Fazendo · Responsável: Bia Souza'));
  assert.ok(email.html.includes('href="https://obra360.exemplo/obras/obra-1/restricoes?card=c-1"'));
  assert.ok(email.html.includes('>Abrir o card</a>'));
  assert.equal(
    email.text,
    [
      'Oi, Rafael.',
      '',
      'Ana Lima marcou você na conversa de uma pendência da obra Atmos.',
      '',
      'Liberar fachada',
      '',
      '"Pode conferir\na medição?"',
      '',
      'Entrega 20/11/2026 · Fazendo · Responsável: Bia Souza',
      '',
      'Abrir o card: https://obra360.exemplo/obras/obra-1/restricoes?card=c-1',
      '',
      OBRA360_EMAIL_FOOTER,
    ].join('\n'),
  );
});

test('pendência: título, nomes e mensagem do usuário saem escapados no HTML', () => {
  const email = pendingEmail(
    mention({ cardTitle: '<script>alert(1)</script>', authorName: 'Ana "A" & Cia', text: '<img src=x onerror=alert(1)>' }),
    ctx,
  );
  assert.ok(!email.html.includes('<script>'));
  assert.ok(!email.html.includes('<img'));
  assert.ok(email.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(email.html.includes('Ana &quot;A&quot; &amp; Cia marcou você'));
  assert.ok(email.html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  // O texto puro vai como veio (não é HTML).
  assert.ok(email.text.includes('<script>alert(1)</script>'));
});

test('pendência: link que não é https (ou longo demais) some, e o botão junto', () => {
  for (const origin of ['http://localhost:3000', `https://obra360.exemplo/${'a'.repeat(600)}`]) {
    const email = pendingEmail(mention(), { ...ctx, origin });
    assert.ok(!email.html.includes('Abrir o card'));
    assert.ok(!email.html.includes('href='));
    assert.ok(!email.text.includes('Abrir o card'));
    assert.equal(outboundEmailProblem(queued(email)), null);
  }
});

test('pendência: mensagem acima de 1.200 caracteres é cortada e avisa que continua no card', () => {
  const email = pendingEmail(mention({ text: 'a'.repeat(1500) }), ctx);
  assert.equal(email.payload.truncado, true);
  assert.ok(email.html.includes(`>${'a'.repeat(1200)}</p>`));
  assert.ok(!email.html.includes('a'.repeat(1201)));
  assert.ok(email.html.includes('A mensagem continua no card.'));
  assert.ok(email.text.includes(`"${'a'.repeat(1200)}"\n\nA mensagem continua no card.`));
  // Mensagem curta não avisa.
  assert.ok(!pendingEmail(mention({ text: 'veja' }), ctx).text.includes('continua no card'));
});

test('pendência: atribuição diz que a pessoa é a responsável, sem mensagem e sem repetir o responsável', () => {
  const email = pendingEmail(
    mention({ reason: 'atribuicao', messageId: undefined, text: undefined, responsibleName: 'Rafael Costa', status: 'todo' }),
    ctx,
  );
  assert.equal(email.subject, 'Ana Lima atribuiu a você "Liberar fachada" (Atmos)');
  assert.equal(email.idempotencyKey, `obra360.pendencia:atribuicao:c-1:u-rafa:${NOW}`);
  assert.ok(email.html.includes('Ana Lima colocou você como responsável por uma pendência da obra Atmos.'));
  assert.ok(email.html.includes('Entrega 20/11/2026 · A fazer</p>'));
  assert.ok(!email.html.includes('Responsável:'));
  assert.ok(!email.html.includes('padding:12px 14px;background:#f4f7f9'));
  assert.equal(outboundEmailProblem(queued(email)), null);
});

test('pendência: sem primeiro nome a saudação é "Oi."; campos vazios caem no texto padrão', () => {
  const { html, text } = renderPendingEmail({
    motivo: 'mencao',
    autorNome: '  ',
    obra: '',
    cardTitulo: '\r\n',
    entrega: 'sem data',
    status: '',
    responsavelNome: '',
    link: 'https://x',
  });
  assert.ok(text.startsWith('Oi.\n\nAlguém marcou você na conversa de uma pendência.\n\nPendência\n'));
  assert.ok(html.includes('>Pendência</h1>'));
});

test('pendência: o pior caso (tudo no limite e escapando) cabe na fila', () => {
  const email = pendingEmail(
    mention({
      cardTitle: '"<&>'.repeat(100),
      text: '"<&>\n'.repeat(400),
      authorName: '&'.repeat(200),
      responsibleName: "'".repeat(200),
      userName: '<'.repeat(200),
    }),
    { ...ctx, workName: '"'.repeat(200) },
  );
  assert.equal(outboundEmailProblem(queued(email)), null);
  assert.ok(email.html.length < OUTBOUND_MAX_HTML / 4);
  assert.ok(email.subject.length <= 200);
});

// ─── Fila ──────────────────────────────────────────────────────────────────────────────────────

function fakeClient(options: { email?: string; upsertError?: { code: string; message: string }; duplicate?: boolean }) {
  const calls = { users: [] as string[], from: [] as string[], upserts: [] as { row: Record<string, unknown>; opts: unknown }[] };
  const client = {
    auth: {
      admin: {
        getUserById: async (id: string) => {
          calls.users.push(id);
          return options.email
            ? { data: { user: { id, email: options.email } }, error: null }
            : { data: { user: null }, error: { code: 'user_not_found', message: `sem ${id}` } };
        },
      },
    },
    from: (table: string) => {
      calls.from.push(table);
      return {
        upsert: (row: Record<string, unknown>, opts: unknown) => {
          calls.upserts.push({ row, opts });
          return {
            select: async () =>
              options.upsertError
                ? { data: null, error: options.upsertError }
                : { data: options.duplicate ? [] : [{ id: 'q-1' }], error: null },
          };
        },
      };
    },
    schema: () => {
      throw new Error('a fila do Takt Hub não é mais usada');
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

test('pendência: grava o e-mail pronto na fila do Obra 360, com o endereço do Auth e a chave de sempre', async () => {
  const email = pendingEmail(mention(), ctx);
  const { client, calls } = fakeClient({ email: ' Rafael@Exemplo.com ' });
  assert.deepEqual(await enqueuePendingEmail(email, client), { created: true });
  assert.deepEqual(calls.users, ['u-rafa']);
  assert.deepEqual(calls.from, ['outbound_emails']);
  assert.deepEqual(calls.upserts[0].row, {
    kind: 'obra360.pendencia',
    idempotency_key: 'obra360.pendencia:mencao:m-1:u-rafa',
    to_user_id: 'u-rafa',
    to_email: 'rafael@exemplo.com',
    subject: email.subject,
    html: email.html,
    text_body: email.text,
  });
  assert.deepEqual(calls.upserts[0].opts, { onConflict: 'idempotency_key', ignoreDuplicates: true });
  // A mesma chave de novo não grava outra linha.
  assert.deepEqual(await enqueuePendingEmail(email, fakeClient({ email: 'rafael@exemplo.com', duplicate: true }).client), {
    created: false,
  });
});

test('pendência: falha na fila ou pessoa sem endereço lança só com o código, sem endereço nem texto', async () => {
  const email = pendingEmail(mention({ text: 'segredo da obra' }), ctx);
  const noAddress = fakeClient({});
  await assert.rejects(
    enqueuePendingEmail(email, noAddress.client),
    /^Error: Destinatário sem e-mail no Supabase Auth \(user_not_found\)\.$/,
  );
  assert.deepEqual(noAddress.calls.from, []);
  const broken = fakeClient({ email: 'rafael@exemplo.com', upsertError: { code: '42P01', message: 'rafael@exemplo.com segredo da obra' } });
  await assert.rejects(enqueuePendingEmail(email, broken.client), (error: Error) => {
    assert.equal(error.message, 'Falha ao gravar o e-mail na fila (42P01).');
    return true;
  });
});
