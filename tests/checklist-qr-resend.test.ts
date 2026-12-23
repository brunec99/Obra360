import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  findOperatorResend,
  operatorRunContent,
  operatorRunId,
  parseOperatorRun,
  planOperatorRun,
} from '../src/application/use-cases/checklist-commands';
import { embargoTrigger } from '../src/domain/checklist-streak';
import {
  operatorDues,
  type ChecklistData,
  type ChecklistEquipment,
  type ChecklistModel,
  type ChecklistRun,
  type OperatorRunInput,
} from '../src/domain/equipment-checklist';

/** Reenvio do mesmo preenchimento pelo QR (22/12/2026): o operador envia, a inspeção é gravada, a resposta não
 * chega e ele envia de novo. O servidor reconhece o mesmo preenchimento e responde com a inspeção já gravada, em
 * vez de erro (dentro de 60 s) ou de uma segunda inspeção (depois). Aqui ficam as regras puras; a rota só liga as
 * peças (`operatorRunId` com SHA-256, `findOperatorResend` antes de `planOperatorRun`). */

const NOW = '2026-12-22T12:00:00.000Z';
const TODAY = '2026-12-22';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const PNG = `iVBORw0KGgo${'A'.repeat(40)}`;
const JPEG = `/9j/${'A'.repeat(40)}`;
const SUBMISSION = '0f8fad5b-d9cb-469f-a165-70867728950e';

const model = (over: Partial<ChecklistModel> = {}): ChecklistModel => ({
  id: 'm-dia',
  name: 'Betoneira — diário',
  equipmentType: 'Betoneira',
  frequency: 'daily',
  items: [
    { id: 'i1', text: 'Proteção das partes móveis' },
    { id: 'i2', text: 'Aterramento' },
  ],
  asksLocation: false,
  active: true,
  createdBy: 'tst-1',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});
const equipment = (over: Partial<ChecklistEquipment> = {}): ChecklistEquipment => ({
  id: 'e1',
  workId: 'obra-1',
  name: 'Betoneira 01',
  equipmentType: 'Betoneira',
  active: true,
  publicToken: 'segredo-do-equipamento-e1-0123456789',
  extraModelIds: [],
  hiddenModelIds: [],
  createdBy: 'tst-1',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});
const data = (over: Partial<ChecklistData> = {}): ChecklistData => ({ models: [model()], equipment: [equipment()], runs: [], ...over });
const body = (over: Record<string, unknown> = {}) => ({
  submissionId: SUBMISSION,
  modelId: 'm-dia',
  answers: [
    { itemId: 'i1', answer: 'c' },
    { itemId: 'i2', answer: 'nc', note: 'Fio  solto ' },
  ],
  note: 'Tudo certo fora isso',
  operatorName: 'Carlos Silva',
  operatorCompany: 'Construtora Alfa',
  signature: PNG,
  photos: [{ id: 'foto-1', data: JPEG }],
  ...over,
});

/** O que a rota faz, sem o banco: reconhece o reenvio ou grava. */
function send(d: ChecklistData, raw: unknown, now = NOW, eq: ChecklistEquipment = equipment()) {
  let n = 0;
  const input: OperatorRunInput = parseOperatorRun(raw);
  const runId = operatorRunId(eq.id, input, sha256);
  const ctx = { actorId: 'qr', now, today: TODAY, newId: () => `novo-${now}-${++n}`, ...(runId ? { runId } : {}) };
  const again = findOperatorResend(d, input, ctx, eq);
  if (again) return { resent: true as const, run: again, data: d };
  const saved = planOperatorRun(d, input, ctx, eq).insert.runs[0];
  return { resent: false as const, run: saved, data: { ...d, runs: [...d.runs, saved] } };
}

test('QR: o id do preenchimento é opcional, tem formato conferido e não entra na inspeção gravada', () => {
  assert.equal(parseOperatorRun(body()).submissionId, SUBMISSION);
  assert.equal(parseOperatorRun(body({ submissionId: undefined })).submissionId, undefined);
  for (const bad of ['curto', 'com espaço no meio do id', '../../../outra-obra/arquivo', 'a'.repeat(65), 42, null])
    assert.throws(() => parseOperatorRun(body({ submissionId: bad })), /Envio inválido|submissionId/, String(bad));
  const first = send(data(), body());
  assert.equal(first.resent, false);
  assert.equal('submissionId' in first.run, false);
  // O id da inspeção tem o desenho dos outros e é o mesmo para o mesmo envio.
  assert.match(first.run.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(first.run.id, operatorRunId('e1', parseOperatorRun(body()), sha256));
  // Os arquivos seguem na pasta da inspeção.
  assert.deepEqual(first.run.photos, [{ id: 'foto-1', path: `obra-1/${first.run.id}/foto-1.jpg` }]);
  assert.ok(first.run.signaturePath?.startsWith(`obra-1/${first.run.id}/assinatura-`));
  // Sem id de preenchimento (tela antiga) não há id decidido: a inspeção nasce com id sorteado, como antes.
  assert.equal(operatorRunId('e1', parseOperatorRun(body({ submissionId: undefined })), sha256), undefined);
  assert.throws(() => operatorRunId('e1', parseOperatorRun(body()), () => 'não é hexadecimal'), /Resumo inválido/);
});

test('QR: o reenvio do mesmo preenchimento responde com a inspeção já gravada, dentro e fora dos 60 s', () => {
  const first = send(data(), body());
  // Vinte segundos depois (toque dobrado, sinal que caiu): antes era o erro "acabou de ser enviado".
  const soon = send(first.data, body(), '2026-12-22T12:00:20.000Z');
  assert.equal(soon.resent, true);
  assert.equal(soon.run.id, first.run.id);
  assert.equal(soon.data.runs.length, 1);
  // Dez minutos depois (o envio ficou pendurado no sinal fraco): antes gravava uma segunda inspeção igual.
  const late = send(first.data, body(), '2026-12-22T12:10:00.000Z');
  assert.equal(late.resent, true);
  assert.equal(late.run.id, first.run.id);
  // A assinatura refeita depois de recarregar a página e espaços a mais não fazem outro preenchimento.
  const resigned = send(
    first.data,
    body({ signature: `iVBORw0KGgo${'B'.repeat(60)}`, operatorName: ' Carlos   Silva ' }),
    '2026-12-22T12:03:00.000Z',
  );
  assert.equal(resigned.resent, true);
  // A ordem das respostas no corpo não importa.
  const reordered = body({ answers: [...(body().answers as unknown[])].reverse() });
  assert.equal(send(first.data, reordered, '2026-12-22T12:03:00.000Z').resent, true);
  // A tela do operador segue com UMA inspeção no dia.
  assert.equal(operatorDues(first.data, 'e1', TODAY)[0].doneCount, 1);
});

test('QR: preenchimento diferente não é reenvio: dentro dos 60 s segue barrado, depois grava outra inspeção', () => {
  const first = send(data(), body());
  const changed = body({
    answers: [
      { itemId: 'i1', answer: 'c' },
      { itemId: 'i2', answer: 'c' },
    ],
  });
  // Mesmo id de preenchimento, resposta mudada: é outro conteúdo, e o freio de sempre vale.
  assert.throws(() => send(first.data, changed, '2026-12-22T12:00:30.000Z'), /acabou de ser enviado por Carlos Silva/);
  const later = send(first.data, changed, '2026-12-22T12:05:00.000Z');
  assert.equal(later.resent, false);
  assert.notEqual(later.run.id, first.run.id);
  assert.equal(later.data.runs.length, 2);
  // Cada mudança conta: observação de item, observação geral, foto a mais, empresa.
  for (const over of [
    { note: 'Outra observação' },
    { operatorCompany: 'Construtora Beta' },
    { photos: [] },
    {
      photos: [
        { id: 'foto-1', data: JPEG },
        { id: 'foto-2', data: JPEG },
      ],
    },
    {
      answers: [
        { itemId: 'i1', answer: 'c' },
        { itemId: 'i2', answer: 'nc', note: 'Fio solto e sem capa' },
      ],
    },
  ]) {
    assert.notEqual(operatorRunContent(parseOperatorRun(body(over))), operatorRunContent(parseOperatorRun(body())), JSON.stringify(over));
    assert.throws(() => send(first.data, body(over), '2026-12-22T12:00:30.000Z'), /acabou de ser enviado/, JSON.stringify(over));
  }
  // Outro id de preenchimento com o mesmo conteúdo é outro preenchimento ("Preencher de novo" à tarde): passado o
  // minuto, grava; dentro dele, o freio barra como sempre.
  const again = body({ submissionId: '7c9e6679-7425-40de-944b-e07fc1f90ae7' });
  assert.throws(() => send(first.data, again, '2026-12-22T12:00:30.000Z'), /acabou de ser enviado/);
  assert.equal(send(first.data, again, '2026-12-22T15:00:00.000Z').resent, false);
  // Outra pessoa no mesmo minuto não é barrada nem confundida.
  const other = send(first.data, body({ submissionId: 'b'.repeat(32), operatorName: 'Maria Souza' }), '2026-12-22T12:00:30.000Z');
  assert.equal(other.resent, false);
});

test('QR: o reenvio só enxerga inspeção deste equipamento vinda do QR', () => {
  const first = send(data(), body());
  // O mesmo corpo por outro equipamento (outro QR) dá outro id e não acha a inspeção do primeiro.
  const e2 = equipment({ id: 'e2', name: 'Betoneira 02' });
  const elsewhere = { ...first.data, equipment: [e2] };
  assert.notEqual(operatorRunId('e2', parseOperatorRun(body()), sha256), first.run.id);
  assert.equal(send(elsewhere, body(), '2026-12-22T12:00:20.000Z', e2).resent, false);
  // Inspeção com o mesmo id gravada pela tela logada (não acontece, mas não pode valer) não é reenvio.
  const viaApp: ChecklistRun = { ...first.run, source: 'app', createdBy: 'tst-1' };
  const input = parseOperatorRun(body());
  const ctx = { now: '2026-12-22T12:00:20.000Z', runId: first.run.id };
  assert.equal(findOperatorResend({ models: [model()], runs: [viaApp] }, input, ctx, { id: 'e1' }), undefined);
  // Com id de preenchimento, só vale a linha com o id decidido: sem ele no contexto nada é reenvio.
  assert.equal(findOperatorResend(first.data, input, { now: NOW }, { id: 'e1' }), undefined);
  assert.equal(findOperatorResend(first.data, input, ctx, { id: 'e1' })?.id, first.run.id);
});

test('QR sem id de preenchimento (tela aberta antes da versão): só o conteúdo igual dentro de 60 s é reenvio', () => {
  const old = (over: Record<string, unknown> = {}) => body({ submissionId: undefined, ...over });
  const first = send(data(), old());
  assert.match(first.run.id, /^novo-/);
  const soon = send(first.data, old({ operatorName: ' Carlos  Silva ' }), '2026-12-22T12:00:40.000Z');
  assert.equal(soon.resent, true);
  assert.equal(soon.run.id, first.run.id);
  // Conteúdo diferente no mesmo minuto: barrado como sempre.
  assert.throws(() => send(first.data, old({ note: 'Outra' }), '2026-12-22T12:00:40.000Z'), /acabou de ser enviado/);
  assert.throws(() => send(first.data, old({ photos: [] }), '2026-12-22T12:00:40.000Z'), /acabou de ser enviado/);
  // Passado o minuto não há como demonstrar que é o mesmo: grava outra, como antes.
  const later = send(first.data, old(), '2026-12-22T12:02:00.000Z');
  assert.equal(later.resent, false);
  assert.equal(later.data.runs.length, 2);
});

test('QR com local: o reenvio compara o local, e o modelo que não pede local o ignora', () => {
  const floors = model({ asksLocation: true });
  const d = data({ models: [floors] });
  const first = send(d, body({ location: ' 3º  pavimento ' }));
  assert.equal(first.run.location, '3º pavimento');
  assert.equal(send(first.data, body({ location: '3º pavimento' }), '2026-12-22T12:04:00.000Z').resent, true);
  const other = send(first.data, body({ location: '4º pavimento' }), '2026-12-22T12:00:10.000Z');
  assert.equal(other.resent, false);
  assert.equal(other.run.location, '4º pavimento');
  // Sem id: mesmo local e conteúdo no minuto é reenvio; outro local, não.
  const old = (location: string) => body({ submissionId: undefined, location });
  const plain = send(d, old('3º pavimento'));
  assert.equal(send(plain.data, old('3º pavimento'), '2026-12-22T12:00:30.000Z').resent, true);
  assert.equal(send(plain.data, old('5º pavimento'), '2026-12-22T12:00:30.000Z').resent, false);
});

test('QR: a sequência do embargo é a mesma no reenvio (a inspeção já está entre as lidas e não conta duas vezes)', () => {
  const nc = (id: string, doneOn: string): ChecklistRun => ({
    ...send(data(), body({ submissionId: `${id}-${'x'.repeat(20)}` })).run,
    id,
    doneOn,
    createdAt: `${doneOn}T12:00:00.000Z`,
  });
  const before = [nc('r1', '2026-12-20'), nc('r2', '2026-12-21')];
  const third = send(data({ runs: before }), body());
  assert.equal(third.resent, false);
  // Na gravação: as duas de antes mais a nova levam o item i2 à 3ª seguida.
  assert.deepEqual(
    embargoTrigger(before, third.run).map(item => [item.itemId, item.streak]),
    [['i2', 3]],
  );
  // No reenvio a inspeção já veio do banco junto com as outras: a conta dá a mesma, sem virar a 4ª.
  const resend = send(third.data, body(), '2026-12-22T12:00:20.000Z');
  assert.equal(resend.resent, true);
  assert.deepEqual(
    embargoTrigger(third.data.runs, resend.run).map(item => [item.itemId, item.streak]),
    [['i2', 3]],
  );
});
