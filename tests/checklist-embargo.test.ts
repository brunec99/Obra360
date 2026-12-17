import test from 'node:test';
import assert from 'node:assert/strict';
import { activeEmbargo, CHECKLIST_EMBARGO_PERMISSION, EMBARGO_STREAK, embargoTrigger, ncStreaks } from '../src/domain/checklist-streak';
import type { ChecklistRun, ChecklistRunAnswer } from '../src/domain/equipment-checklist';
import {
  CHECKLIST_EMBARGO_BUDGET,
  CHECKLIST_EMBARGO_KIND,
  checklistEmbargoEmail,
  checklistEmbargoKey,
  embargoRecipientLabel,
  fitsEmbargoLimits,
  mergeEmbargoRecipients,
} from '../src/infrastructure/email/checklist-embargo';
import { outboundEmailProblem } from '../src/infrastructure/email/outbound-email';

/** E-mail de embargo do checklist de equipamentos (01/12/2026, pedido da responsável de SST): a 3ª não
 * conformidade seguida do mesmo item, no mesmo equipamento, checklist e local, avisa os TSTs e os engenheiros. */

const NOW = '2026-12-01T12:00:00.000Z';
const nc = (itemId: string, note = 'Sem proteção', extra: Partial<ChecklistRunAnswer> = {}): ChecklistRunAnswer => ({
  itemId,
  text: itemId === 'i1' ? 'Proteção das partes móveis' : 'Aterramento',
  answer: 'nc',
  note,
  ...extra,
});
const ok = (itemId: string, answer: 'c' | 'na' = 'c'): ChecklistRunAnswer => ({
  itemId,
  text: itemId === 'i1' ? 'Proteção das partes móveis' : 'Aterramento',
  answer,
  note: '',
});
const run = (id: string, doneOn: string, answers: ChecklistRunAnswer[], over: Partial<ChecklistRun> = {}): ChecklistRun => ({
  id,
  workId: 'obra-1',
  equipmentId: 'e1',
  modelId: 'm-dia',
  modelName: 'Betoneira — diário',
  frequency: 'daily',
  doneOn,
  location: '',
  answers,
  note: '',
  operatorName: 'José Almeida',
  operatorCompany: 'Construtora Alfa',
  signaturePath: null,
  signedAt: null,
  photos: [],
  source: 'link',
  createdBy: 'qr',
  createdAt: `${doneOn}T10:00:00.000Z`,
  updatedAt: `${doneOn}T10:00:00.000Z`,
  ...over,
});
/** A marca "não se aplica" do período: registro sem respostas. */
const skip = (id: string, doneOn: string, over: Partial<ChecklistRun> = {}) => run(id, doneOn, [], { note: 'Sem uso', ...over });

test('sequência: conta as inspeções seguidas com o item não conforme, com ou sem tratativa do TST', () => {
  assert.equal(CHECKLIST_EMBARGO_PERMISSION, 'checklist-embargo');
  assert.equal(EMBARGO_STREAK, 3);
  const treated = { text: 'Manutenção agendada', by: 'tst-1', byName: 'Ana Lima', at: NOW };
  const first = run('r1', '2026-11-27', [nc('i1'), ok('i2')]);
  const second = run('r2', '2026-11-28', [nc('i1', 'Sem proteção', { treatment: treated }), nc('i2')]);
  const third = run('r3', '2026-11-29', [nc('i1'), nc('i2')]);
  const streaks = ncStreaks([first, second], third);
  assert.deepEqual(
    streaks.map(s => [s.itemId, s.streak]),
    [
      ['i1', 3],
      ['i2', 2],
    ],
  );
  // O histórico vai da mais antiga para a avaliada, que entra mesmo sem estar na lista.
  assert.deepEqual(
    streaks[0].history.map(r => r.id),
    ['r1', 'r2', 'r3'],
  );
  // Já na lista, ela não se repete; e o que vem depois dela não conta.
  const later = run('r4', '2026-11-30', [nc('i1')]);
  assert.deepEqual(
    ncStreaks([first, second, third, later], third).map(s => [s.itemId, s.streak]),
    [
      ['i1', 3],
      ['i2', 2],
    ],
  );
  // Inspeção sem não conformidade e marca "não se aplica" não têm sequência.
  assert.deepEqual(ncStreaks([first], run('r5', '2026-11-28', [ok('i1'), ok('i2')])), []);
  assert.deepEqual(ncStreaks([first], skip('s1', '2026-11-28')), []);
});

test('sequência: a marca "não se aplica" não conta nem quebra; conforme, não se aplica e item ausente zeram', () => {
  const a = run('r1', '2026-11-25', [nc('i1')]);
  const b = run('r2', '2026-11-26', [nc('i1')]);
  const mark = skip('s1', '2026-11-27');
  const c = run('r3', '2026-11-28', [nc('i1')]);
  assert.equal(ncStreaks([a, b, mark], c)[0].streak, 3);
  assert.equal(embargoTrigger([a, b, mark], c).length, 1);

  for (const reset of [run('x', '2026-11-27', [ok('i1')]), run('x', '2026-11-27', [ok('i1', 'na')]), run('x', '2026-11-27', [nc('i2')])]) {
    assert.equal(ncStreaks([a, b, reset], c)[0].streak, 1, JSON.stringify(reset.answers));
    assert.deepEqual(embargoTrigger([a, b, reset], c), []);
  }

  // No mesmo dia, vale a hora da gravação: a conforme gravada depois das duas não conformes zera.
  const morning = run('m1', '2026-11-27', [nc('i1')], { createdAt: '2026-11-27T08:00:00.000Z' });
  const noon = run('m2', '2026-11-27', [ok('i1')], { createdAt: '2026-11-27T12:00:00.000Z' });
  const evening = run('m3', '2026-11-27', [nc('i1')], { createdAt: '2026-11-27T17:00:00.000Z' });
  assert.equal(ncStreaks([a, morning, noon], evening)[0].streak, 1);
  assert.equal(ncStreaks([a, noon, morning], evening)[0].streak, 1);
  assert.equal(ncStreaks([a, morning], evening)[0].streak, 3);
});

test('sequência: separada por equipamento, checklist e local (nº do equipamento ou pavimento)', () => {
  const at = (id: string, doneOn: string, location: string, over: Partial<ChecklistRun> = {}) =>
    run(id, doneOn, [nc('i1')], { location, ...over });
  const runs = [at('r1', '2026-11-25', 'Pavimento 3'), at('r2', '2026-11-26', 'Pavimento 4'), at('r3', '2026-11-27', 'pavimento  3')];
  // O local é comparado sem maiúsculas, acentos nem espaços repetidos.
  assert.equal(ncStreaks(runs, at('r4', '2026-11-28', 'Pavimento 3'))[0].streak, 3);
  assert.equal(ncStreaks(runs, at('r4', '2026-11-28', 'Pavimento 4'))[0].streak, 2);
  assert.equal(ncStreaks(runs, at('r4', '2026-11-28', 'Pavimento 5'))[0].streak, 1);
  // Outro equipamento ou outro checklist não somam.
  assert.equal(ncStreaks(runs, at('r4', '2026-11-28', 'Pavimento 3', { equipmentId: 'e2' }))[0].streak, 1);
  assert.equal(ncStreaks(runs, at('r4', '2026-11-28', 'Pavimento 3', { modelId: 'm-sem' }))[0].streak, 1);
});

test('gatilho: o e-mail sai só na 3ª seguida; a 4ª não repete, e a contagem recomeça depois de uma conforme', () => {
  const history: ChecklistRun[] = [];
  const triggered: string[] = [];
  const days = ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'];
  const answers = [nc('i1'), nc('i1'), nc('i1'), nc('i1'), ok('i1'), nc('i1'), nc('i1'), nc('i1')];
  days.forEach((day, index) => {
    const next = run(`r${index + 1}`, day, [answers[index]]);
    if (embargoTrigger(history, next).length) triggered.push(next.id);
    history.push(next);
  });
  assert.deepEqual(triggered, ['r3', 'r8']);
  const items = embargoTrigger(history.slice(0, 2), history[2]);
  assert.deepEqual(
    items.map(item => [item.itemId, item.text, item.streak, item.history.length]),
    [['i1', 'Proteção das partes móveis', 3, 3]],
  );
});

test('embargo em vigor: por local, a partir da inspeção mais recente; cai com a primeira inspeção sem a não conformidade', () => {
  const at = (id: string, doneOn: string, location: string, answers: ChecklistRunAnswer[]) => run(id, doneOn, answers, { location });
  const runs = [
    at('a1', '2026-11-24', 'Grua 01', [nc('i1')]),
    at('a2', '2026-11-25', 'Grua 01', [nc('i1'), nc('i2')]),
    at('a3', '2026-11-26', 'Grua 01', [nc('i1'), nc('i2')]),
    at('b1', '2026-11-24', 'Grua 02', [nc('i1')]),
    at('b2', '2026-11-25', 'Grua 02', [nc('i1')]),
    at('b3', '2026-11-26', 'Grua 02', [nc('i1')]),
    at('b4', '2026-11-27', 'Grua 02', [ok('i1')]),
    // A marca "não se aplica" depois do embargo não o derruba.
    skip('s1', '2026-11-28', { location: 'Grua 01' }),
    // Outro equipamento, mesmo checklist e local: fora.
    run('c1', '2026-11-26', [nc('i1')], { equipmentId: 'e2', location: 'Grua 01' }),
  ];
  assert.deepEqual(activeEmbargo(runs, 'e1', 'm-dia'), [
    { location: 'Grua 01', items: [{ itemId: 'i1', text: 'Proteção das partes móveis', streak: 3 }] },
  ]);
  // A 4ª seguida mantém o embargo, com a contagem atual.
  const fourth = at('a4', '2026-11-29', 'Grua 01', [nc('i1'), nc('i2')]);
  assert.deepEqual(
    activeEmbargo([...runs, fourth], 'e1', 'm-dia')[0].items.map(item => [item.itemId, item.streak]),
    [
      ['i1', 4],
      ['i2', 3],
    ],
  );
  // A inspeção sem a não conformidade libera.
  assert.deepEqual(activeEmbargo([...runs, at('a5', '2026-11-29', 'Grua 01', [ok('i1'), ok('i2')])], 'e1', 'm-dia'), []);
  assert.deepEqual(activeEmbargo(runs, 'e1', 'outro'), []);
});

// ─── E-mail ───────────────────────────────────────────────────────────────────────────────────────

const recipients = mergeEmbargoRecipients(
  [
    { id: 'u-ana', name: 'Ana Lima' },
    { id: 'u-bia', name: 'Bia Souza' },
  ],
  [
    { id: 'u-caio', name: 'Caio Reis' },
    { id: 'u-bia', name: 'Bia Souza' },
  ],
);

test('destinatários: TSTs e engenheiros sem repetir, em ordem de nome, com o papel de cada um', () => {
  assert.deepEqual(recipients, [
    { id: 'u-ana', name: 'Ana Lima', tst: true, engineer: false },
    { id: 'u-bia', name: 'Bia Souza', tst: true, engineer: true },
    { id: 'u-caio', name: 'Caio Reis', tst: false, engineer: true },
  ]);
  assert.deepEqual(recipients.map(embargoRecipientLabel), ['Ana Lima (TST)', 'Bia Souza (TST e engenheiro)', 'Caio Reis (engenheiro)']);
  assert.equal(checklistEmbargoKey('r3', 'u-ana'), 'obra360.checklist_embargo:r3:u-ana');
  // Tipo próprio na fila do Obra 360 (`outbound_emails`, 11/12/2026), no padrão `obra360.<nome>` da tabela.
  assert.match(CHECKLIST_EMBARGO_KIND, /^obra360\.[a-z0-9_]+$/);
});

test('e-mail: assunto, obra, equipamento, checklist, local, as 3 inspeções de cada item, a instrução, o link e "Enviado para"', () => {
  const treated = { text: 'Cobrada a manutenção da empresa', by: 'u-ana', byName: 'Ana Lima', at: NOW };
  const a = run('r1', '2026-11-27', [nc('i1', 'Grade solta')], { location: 'Grua 02', operatorCompany: '' });
  const b = run('r2', '2026-11-28', [nc('i1', 'Grade solta de novo', { treatment: treated })], { location: 'Grua 02' });
  const c = run('r3', '2026-11-29', [nc('i1', ''), ok('i2')], {
    location: 'Grua 02',
    operatorName: '',
    operatorCompany: '',
    source: 'app',
  });
  const items = embargoTrigger([a, b], c);
  const email = checklistEmbargoEmail({
    run: c,
    items,
    workName: 'Atmos',
    equipment: { name: 'Grua torre' },
    origin: 'https://obra360.exemplo',
    recipients,
    firstName: 'Bia',
  })!;
  assert.equal(email.subject, 'Embargo do equipamento Grua torre (Grua 02): 3ª não conformidade seguida · Atmos');
  assert.ok(fitsEmbargoLimits(email));
  assert.ok(email.html.startsWith('<!doctype html>'));

  for (const body of [email.html, email.text]) {
    for (const part of [
      'Olá, Bia.',
      'Atmos',
      'Grua torre',
      'Betoneira — diário · Diário',
      'Grua 02',
      'Proteção das partes móveis',
      '27/11/2026',
      '28/11/2026',
      '29/11/2026',
      'Operador: José Almeida',
      'Operador: José Almeida (Construtora Alfa)',
      'Operador não informado',
      'Não conformidade: Grade solta',
      'Não conformidade: sem descrição',
      'Tratativa do TST (Ana Lima): Cobrada a manutenção da empresa',
      'Corrigir o item e manter o equipamento embargado até a correção. O equipamento volta a ser liberado com uma inspeção sem essa não conformidade.',
      'https://obra360.exemplo/obras/obra-1/checklist',
      'Enviado para: Ana Lima (TST), Bia Souza (TST e engenheiro), Caio Reis (engenheiro).',
    ])
      assert.ok(body.includes(part), `${body === email.html ? 'html' : 'texto'} sem: ${part}`);
  }
  assert.ok(email.html.includes('href="https://obra360.exemplo/obras/obra-1/checklist"'));
  assert.ok(!email.text.includes('<'));
  // Sem nome, sem local e sem obra: o assunto e a saudação continuam de pé.
  const plain = checklistEmbargoEmail({
    run: { ...c, location: '' },
    items,
    workName: '',
    equipment: { name: 'Grua torre' },
    origin: 'https://obra360.exemplo',
    recipients: [],
  })!;
  assert.equal(plain.subject, 'Embargo do equipamento Grua torre: 3ª não conformidade seguida');
  assert.ok(plain.text.startsWith('Olá.\n'));
  assert.ok(!plain.text.includes('Enviado para'));
  assert.equal(
    checklistEmbargoEmail({ run: c, items: [], workName: 'Atmos', equipment: { name: 'X' }, origin: 'https://s', recipients }),
    null,
  );
});

test('e-mail: todo texto é escapado no HTML, o assunto não quebra linha e só http(s) vira link', () => {
  const evil = '<script>alert("x")</script> & \'aspas\'';
  const answers = [{ ...nc('i1', evil), text: `Item ${evil}` }];
  const runs = ['2026-11-27', '2026-11-28'].map((day, i) => run(`r${i}`, day, answers, { operatorName: evil, location: 'Piso\n2' }));
  const last = run('r9', '2026-11-29', answers, { operatorName: evil, location: 'Piso\n2' });
  const email = checklistEmbargoEmail({
    run: last,
    items: embargoTrigger(runs, last),
    workName: `Obra ${evil}`,
    equipment: { name: `Grua\r\n${evil}` },
    origin: 'javascript:alert(1)//',
    recipients: [{ name: evil, tst: true, engineer: false }],
    firstName: evil,
  })!;
  assert.ok(!email.html.includes('<script>'));
  assert.ok(email.html.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;aspas&#39;'));
  assert.ok(!/[\r\n]/.test(email.subject));
  assert.ok(email.subject.length <= 200);
  assert.ok(!email.html.includes('href='), 'link fora de http(s) não entra');
  assert.ok(!email.text.includes('Abrir o checklist'));
  assert.ok(fitsEmbargoLimits(email));
});

test('e-mail: muitos itens com texto no limite e muitos destinatários cabem no teto, avisando o que ficou resumido', () => {
  const answers = Array.from({ length: 60 }, (_, i) => ({
    itemId: `i${i}`,
    text: 'ç'.repeat(200),
    answer: 'nc' as const,
    note: 'ã'.repeat(300),
    treatment: { text: 'é'.repeat(300), by: 'u', byName: 'Ó'.repeat(80), at: NOW },
  }));
  const big = (id: string, doneOn: string) => run(id, doneOn, answers, { operatorName: 'N'.repeat(80), operatorCompany: 'E'.repeat(80) });
  const last = big('r3', '2026-11-29');
  const items = embargoTrigger([big('r1', '2026-11-27'), big('r2', '2026-11-28')], last);
  assert.equal(items.length, 60);
  const many = Array.from({ length: 55 }, (_, i) => ({ name: `Pessoa ${i} ${'x'.repeat(70)}`, tst: i % 2 === 0, engineer: i % 3 === 0 }));
  const email = checklistEmbargoEmail({
    run: last,
    items,
    workName: 'W'.repeat(200),
    equipment: { name: 'Q'.repeat(200) },
    origin: 'https://obra360.exemplo',
    recipients: many,
    firstName: 'F'.repeat(100),
  })!;
  assert.ok(fitsEmbargoLimits(email));
  assert.ok(email.html.length <= 65_000 && email.text.length <= 20_000);
  // O que cabe no teto cabe nas checagens da fila (`outbound_emails`).
  assert.equal(
    outboundEmailProblem({ kind: CHECKLIST_EMBARGO_KIND, toUserId: 'u-ana', idempotencyKey: checklistEmbargoKey('r3', 'u-ana'), ...email }),
    null,
  );
  assert.ok(new TextEncoder().encode(JSON.stringify({ html: email.html, text: email.text })).length <= CHECKLIST_EMBARGO_BUDGET);
  assert.ok(email.subject.length <= 200);
  assert.match(email.text, /Resumido para caber no e-mail: .*A aba do checklist tem tudo\./);
  assert.match(email.text, /e mais 15 pessoas\./);
  // A instrução e o link nunca saem.
  assert.ok(email.text.includes('Corrigir o item e manter o equipamento embargado até a correção.'));
  assert.ok(email.html.includes('href="https://obra360.exemplo/obras/obra-1/checklist"'));
});
