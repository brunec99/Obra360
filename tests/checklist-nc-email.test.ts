import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChecklistRun } from '../src/domain/equipment-checklist';
import {
  CHECKLIST_NC_KIND,
  checklistNcEmail,
  checklistNcMessage,
  enqueueChecklistNcEmail,
  renderChecklistNcEmail,
  type ChecklistNcEmail,
} from '../src/infrastructure/email/checklist-nc';
import { OBRA360_EMAIL_FOOTER } from '../src/infrastructure/email/obra360-frame';
import { OUTBOUND_MAX_HTML, outboundEmailProblem } from '../src/infrastructure/email/outbound-email';

/** Aviso ao TST de não conformidade no checklist de equipamentos montado no Obra 360 (11/12/2026): até então o Takt
 * Hub desenhava o e-mail a partir do payload (`renderObraChecklistNc`); o desenho foi portado sem mudança e vai pronto,
 * um por pessoa, para a fila própria (`outbound_emails`), que o n8n entrega pela caixa aplicativo@. */

const NOW = '2026-12-11T12:00:00.000Z';
const ctx = { workName: 'Atmos', equipment: { name: 'Grua 02' }, origin: 'https://obra360.exemplo' };
const run = (over: Partial<ChecklistRun> = {}): ChecklistRun => ({
  id: 'r-nc',
  workId: 'obra-1',
  equipmentId: 'e1',
  modelId: 'm-dia',
  modelName: 'Grua — operador',
  frequency: 'daily',
  doneOn: '2026-12-11',
  location: '3º pavimento',
  answers: [
    { itemId: 'i1', text: 'Cabos de aço íntegros', answer: 'nc', note: 'Fio rompido no cabo de elevação' },
    { itemId: 'i2', text: 'Aterramento', answer: 'c', note: '' },
    { itemId: 'i3', text: 'Limitador de carga', answer: 'nc', note: '' },
  ],
  note: '',
  operatorName: 'Paulo Sampaio',
  operatorCompany: 'Gruas Beta',
  signaturePath: null,
  signedAt: null,
  photos: [],
  source: 'link',
  createdBy: 'qr',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});
const build = (over: Partial<ChecklistRun> = {}, origin = ctx.origin): ChecklistNcEmail => checklistNcEmail(run(over), { ...ctx, origin })!;
const queued = (message: { subject: string; html: string; text: string }) => ({
  kind: CHECKLIST_NC_KIND,
  toUserId: 'u-renata',
  ...message,
  idempotencyKey: 'obra360.checklist_nc:r-nc:u-renata',
});

test('checklist NC: documento inteiro com saudação de quem recebe, frase, situação, itens e botão', () => {
  const message = checklistNcMessage(build(), 'Renata  Alves');
  assert.match(message.html, /^<!doctype html/);
  assert.equal(outboundEmailProblem(queued(message)), null);
  assert.equal(message.subject, 'Não conformidade no checklist: Grua 02 (3º pavimento) · Grua — operador (Atmos)');
  assert.ok(message.html.includes('&nbsp;· Checklist de equipamentos'));
  assert.ok(message.html.includes(OBRA360_EMAIL_FOOTER));
  assert.ok(!/takt/i.test(message.html) && !/takt/i.test(message.text));
  assert.ok(message.html.includes('Oi, Renata.'));
  assert.ok(
    message.html.includes('O checklist Grua — operador de Grua 02 (Atmos) foi registrado em 11/12/2026 com 2 itens não conformes.'),
  );
  assert.ok(message.html.includes('Diário · Local: 3º pavimento · Preenchido por Paulo Sampaio (Gruas Beta) pelo QR'));
  assert.ok(message.html.includes('>Cabos de aço íntegros</div>'));
  assert.ok(message.html.includes('>Fio rompido no cabo de elevação</div>'));
  // Item sem descrição sai sem a segunda linha.
  assert.ok(message.html.includes('>Limitador de carga</div>\n               \n'));
  assert.ok(message.html.includes('href="https://obra360.exemplo/obras/obra-1/checklist"'));
  assert.ok(message.html.includes('>Abrir o checklist</a>'));
  assert.ok(!message.html.includes('e mais'));
  assert.equal(
    message.text,
    [
      'Oi, Renata.',
      '',
      'O checklist Grua — operador de Grua 02 (Atmos) foi registrado em 11/12/2026 com 2 itens não conformes.',
      '',
      'Diário · Local: 3º pavimento · Preenchido por Paulo Sampaio (Gruas Beta) pelo QR',
      '',
      '- Cabos de aço íntegros\n  Fio rompido no cabo de elevação',
      '- Limitador de carga',
      '',
      'Abrir o checklist: https://obra360.exemplo/obras/obra-1/checklist',
      '',
      OBRA360_EMAIL_FOOTER,
    ].join('\n'),
  );
  // Sem nome, "Oi."; registrado na tela, sem operador, não fala de QR.
  const plain = checklistNcMessage(build({ source: 'app', operatorName: '', operatorCompany: '', location: '' }), '');
  assert.ok(plain.text.startsWith('Oi.\n\n'));
  assert.ok(plain.html.includes('>Diário</p>'));
});

test('checklist NC: texto de quem preencheu sai escapado no HTML', () => {
  const message = checklistNcMessage(
    build({
      modelName: '<script>alert(1)</script>',
      answers: [{ itemId: 'i1', text: '<b>Freio</b>', answer: 'nc', note: 'Ver "lado" & trocar' }],
      operatorName: "D'Ávila",
      operatorCompany: '',
    }),
    'Renata',
  );
  assert.ok(!message.html.includes('<script>'));
  assert.ok(!message.html.includes('<b>'));
  assert.ok(message.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(message.html.includes('&lt;b&gt;Freio&lt;/b&gt;'));
  assert.ok(message.html.includes('Ver &quot;lado&quot; &amp; trocar'));
  assert.ok(message.html.includes('Preenchido por D&#39;Ávila pelo QR'));
});

test('checklist NC: link que não é https (ou longo demais) some, e o botão junto', () => {
  for (const origin of ['http://localhost:3000', `https://obra360.exemplo/${'a'.repeat(600)}`]) {
    const message = checklistNcMessage(build({}, origin), 'Renata');
    assert.ok(!message.html.includes('Abrir o checklist'));
    assert.ok(!message.html.includes('href='));
    assert.ok(!message.text.includes('Abrir o checklist'));
    assert.equal(outboundEmailProblem(queued(message)), null);
  }
});

test('checklist NC: mais de 10 itens mostra os 10 primeiros e "e mais X"; o pior caso cabe na fila', () => {
  const answers = Array.from({ length: 25 }, (_, i) => ({
    itemId: `i${i}`,
    text: `"<&>'`.repeat(60),
    answer: 'nc' as const,
    note: `"<&>'`.repeat(80),
  }));
  const message = checklistNcMessage(build({ answers, modelName: '"'.repeat(300) }), '<'.repeat(80));
  assert.ok(message.html.includes('25 itens não conformes'));
  assert.equal(message.html.match(/background:#fff1f2/g)?.length, 10);
  assert.ok(message.html.includes('>e mais 15</p>'));
  assert.ok(message.text.includes('\n\ne mais 15\n\n'));
  assert.equal(message.text.match(/^- /gm)?.length, 10);
  assert.equal(outboundEmailProblem(queued(message)), null);
  assert.ok(message.html.length < OUTBOUND_MAX_HTML / 2);
  // Com 10 ou menos, nada de "e mais".
  assert.ok(!checklistNcMessage(build({ answers: answers.slice(0, 10) }), 'Renata').text.includes('e mais'));
});

test('checklist NC: o desenho vale para conteúdo fora do padrão (data inválida, total menor que os itens, item vazio)', () => {
  const { html, text } = renderChecklistNcEmail({
    obra: '',
    equipamento: '',
    checklist: '',
    periodicidade: '',
    origem: 'tela',
    data: '2026-12-11',
    total: 0,
    itens: [
      { texto: '  ', descricao: 'sem item' },
      { texto: 'Aterramento', descricao: '' },
    ],
    link: 'https://x',
  });
  assert.ok(text.startsWith('Oi.\n\nO checklist de equipamento foi registrado com 1 item não conforme.\n\n- Aterramento\n'));
  assert.ok(!html.includes('sem item'));
});

// ─── Fila ──────────────────────────────────────────────────────────────────────────────────────

function fakeClient(email?: string) {
  const rows: Record<string, unknown>[] = [];
  const client = {
    auth: {
      admin: {
        getUserById: async (id: string) =>
          email ? { data: { user: { id, email } }, error: null } : { data: { user: null }, error: { code: 'user_not_found', message: id } },
      },
    },
    from: (table: string) => {
      assert.equal(table, 'outbound_emails');
      return {
        upsert: (row: Record<string, unknown>) => {
          rows.push(row);
          return { select: async () => ({ data: [{ id: 'q-1' }], error: null }) };
        },
      };
    },
    schema: () => {
      throw new Error('a fila do Takt Hub não é mais usada');
    },
  };
  return { client: client as unknown as SupabaseClient, rows };
}

test('checklist NC: grava um e-mail por pessoa na fila do Obra 360, com o primeiro nome e a chave de sempre', async () => {
  const email = build();
  const { client, rows } = fakeClient('renata@exemplo.com');
  assert.deepEqual(await enqueueChecklistNcEmail(email, 'r-nc', { id: 'u-renata', name: 'Renata Alves' }, client), { created: true });
  const expected = checklistNcMessage(email, 'Renata Alves');
  assert.deepEqual(rows, [
    {
      kind: 'obra360.checklist_nc',
      idempotency_key: 'obra360.checklist_nc:r-nc:u-renata',
      to_user_id: 'u-renata',
      to_email: 'renata@exemplo.com',
      subject: expected.subject,
      html: expected.html,
      text_body: expected.text,
    },
  ]);
  assert.ok(expected.html.includes('Oi, Renata.'));
  await assert.rejects(
    enqueueChecklistNcEmail(email, 'r-nc', { id: 'u-sem', name: 'Sem Email' }, fakeClient().client),
    /^Error: Destinatário sem e-mail no Supabase Auth \(user_not_found\)\.$/,
  );
});
