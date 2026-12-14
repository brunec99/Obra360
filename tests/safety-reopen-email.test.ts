import test from 'node:test';
import assert from 'node:assert/strict';
import type { SafetyItem } from '../src/domain/safety';
import { outboundEmailProblem } from '../src/infrastructure/email/outbound-email';
import {
  SAFETY_REOPEN_BUDGET,
  SAFETY_REOPEN_KIND,
  fitsReopenLimits,
  reopenRecipients,
  safetyItemLink,
  safetyReopenEmail,
  safetyReopenKey,
  type SafetyReopenInput,
} from '../src/infrastructure/email/safety-reopen';

/** Aviso de reabertura da vistoria de segurança (09/12/2026, pedido da equipe de SST): a justificativa vai por
 * e-mail aos TSTs da obra, menos quem reabriu. */

const item = (over: Partial<SafetyItem> = {}): SafetyItem => ({
  id: 'item-1',
  workId: 'obra-1',
  typeId: 't1',
  consequence: 'Morte',
  probability: 'Provável',
  description: 'Guarda-corpo solto na laje do 5º pavimento.',
  location: '5º pavimento',
  observedOn: '2026-12-01',
  status: 'open',
  origin: 'app',
  createdBy: 'tst-1',
  createdAt: '2026-12-01T12:00:00.000Z',
  updatedAt: '2026-12-09T13:30:00.000Z',
  reopenCount: 1,
  reopenedAt: '2026-12-09T13:30:00.000Z',
  reopenedBy: 'tst-2',
  reopenReason: 'O guarda-corpo foi retirado de novo\npara passar material.',
  ...over,
});
const input = (over: Partial<SafetyReopenInput> = {}): SafetyReopenInput => ({
  item: item(),
  previous: { correctedOn: '2026-12-03', resolutionNote: 'Guarda-corpo refixado.', resolvedByName: 'Ana Souza' },
  workName: 'Atmos',
  typeName: 'Proteção coletiva',
  actorName: 'Carlos Lima',
  firstName: 'Paula',
  recipients: ['Paula Reis', 'João Melo'],
  origin: 'https://obra360.exemplo.com.br',
  ...over,
});

test('assunto com tipo, local e obra; corpo com justificativa, finalização desfeita e link do apontamento', () => {
  const email = safetyReopenEmail(input());
  assert.equal(email.subject, 'Apontamento de segurança reaberto: Proteção coletiva (5º pavimento) · Atmos');
  assert.ok(fitsReopenLimits(email));
  assert.match(email.html, /^<!doctype html/);
  assert.match(email.html, /Justificativa da reabertura/);
  assert.match(email.html, /O guarda-corpo foi retirado de novo<br>para passar material\./);
  assert.match(email.text, /JUSTIFICATIVA DA REABERTURA\nO guarda-corpo foi retirado de novo\npara passar material\./);
  assert.match(email.text, /Olá, Paula\./);
  assert.match(email.text, /Carlos Lima reabriu um apontamento da vistoria de segurança da obra Atmos/);
  assert.match(email.text, /Tinha sido finalizado: 03\/12\/2026 por Ana Souza/);
  // Hora de Brasília: 13h30 UTC = 10h30.
  assert.match(email.text, /Reaberto: 09\/12\/2026 às 10:30 por Carlos Lima/);
  assert.match(email.text, /Risco: Morte · Provável/);
  assert.match(email.text, /COMO TINHA SIDO CORRIGIDO\nGuarda-corpo refixado\./);
  assert.match(email.text, /Enviado para: Paula Reis, João Melo\./);
  assert.doesNotMatch(email.text, /Reaberto ao todo/);
  const link = 'https://obra360.exemplo.com.br/obras/obra-1/seguranca?apontamento=item-1';
  assert.equal(safetyItemLink('https://obra360.exemplo.com.br', 'obra-1', 'item-1'), link);
  assert.ok(email.text.includes(`Abrir o apontamento: ${link}`));
  assert.ok(email.html.includes(`href="${link}"`));
});

test('reaberto mais de uma vez, sem local, sem tipo e sem a finalização anterior', () => {
  const email = safetyReopenEmail(input({ item: item({ location: '', reopenCount: 3 }), typeName: '', previous: {} }));
  assert.equal(email.subject, 'Apontamento de segurança reaberto: Sem tipo · Atmos');
  assert.match(email.text, /Reaberto ao todo: 3 vezes/);
  assert.doesNotMatch(email.text, /Tinha sido finalizado/);
  assert.doesNotMatch(email.text, /COMO TINHA SIDO CORRIGIDO/);
  assert.doesNotMatch(email.text, /Local:/);
});

test('texto de quem usa é escapado no HTML e o assunto não quebra linha', () => {
  const email = safetyReopenEmail(
    input({ item: item({ reopenReason: '<script>alert(1)</script> & "x"', location: 'Bloco A\nTérreo' }), workName: 'Obra <b>' }),
  );
  assert.ok(!email.html.includes('<script>'));
  assert.ok(email.html.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;x&quot;'));
  assert.ok(!/[\r\n]/.test(email.subject));
  assert.ok(fitsReopenLimits(email));
});

test('textos no limite cabem na fila; endereço de origem estranho tira o botão', () => {
  const long = 'x'.repeat(1000);
  const email = safetyReopenEmail(
    input({
      item: item({ reopenReason: long, description: long }),
      previous: { correctedOn: '2026-12-03', resolutionNote: long },
      recipients: Array.from({ length: 60 }, (_, i) => `Pessoa ${i + 1} com nome comprido`),
    }),
  );
  assert.ok(fitsReopenLimits(email));
  assert.ok(new TextEncoder().encode(JSON.stringify({ html: email.html, text: email.text })).length <= SAFETY_REOPEN_BUDGET);
  // O que cabe no teto cabe nas checagens da fila (`outbound_emails`, 11/12/2026), com o tipo próprio do aviso.
  assert.equal(
    outboundEmailProblem({ kind: SAFETY_REOPEN_KIND, toUserId: 'tst-1', idempotencyKey: safetyReopenKey('item-1', 1, 'tst-1'), ...email }),
    null,
  );
  assert.match(email.text, /e mais 20 pessoas\./);
  const noLink = safetyReopenEmail(input({ origin: 'javascript:alert(1)' }));
  assert.doesNotMatch(noLink.text, /Abrir o apontamento/);
  assert.doesNotMatch(noLink.html, /href=/);
});

test('recebem os TSTs da obra menos quem reabriu; a chave muda a cada reabertura', () => {
  const inspectors = [
    { id: 'tst-1', name: 'Paula' },
    { id: 'tst-2', name: 'Carlos' },
    { id: 'tst-3', name: 'João' },
  ];
  assert.deepEqual(
    reopenRecipients(inspectors, 'tst-2').map(p => p.id),
    ['tst-1', 'tst-3'],
  );
  assert.deepEqual(
    reopenRecipients(inspectors, 'admin-1').map(p => p.id),
    ['tst-1', 'tst-2', 'tst-3'],
  );
  assert.equal(safetyReopenKey('item-1', 2, 'tst-1'), 'obra360.seguranca_reaberta:item-1:2:tst-1');
  assert.notEqual(safetyReopenKey('item-1', 1, 'tst-1'), safetyReopenKey('item-1', 2, 'tst-1'));
});
