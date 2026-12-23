import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHECKLIST_DRAFT_PHOTO_CHARS,
  CHECKLIST_DRAFT_PREFIX,
  CHECKLIST_LIMITS,
  CHECKLIST_SUBMISSION_ID,
  checklistDraftHasContent,
  checklistDraftKey,
  checklistDraftPhotosKey,
  checklistDraftPhotosToKeep,
  isStaleChecklistDraft,
  parseChecklistDraft,
  parseChecklistDraftPhotos,
  serializeChecklistDraftPhotos,
  type OperatorChecklistDraft,
} from '../src/domain/equipment-checklist';

/** Rascunho do preenchimento pelo QR (22/12/2026): as respostas ficam no `localStorage` do celular até o envio
 * confirmar. Aqui fica a parte pura: a chave, a leitura desconfiada do que está guardado e o teto das fotos. */

const TODAY = '2026-12-22';
const TOKEN = 'segredo-do-equipamento-e1-0123456789';
const SUBMISSION = '0f8fad5b-d9cb-469f-a165-70867728950e';
const items = [
  { id: 'i1', text: 'Proteção das partes móveis' },
  { id: 'i2', text: 'Aterramento' },
];
const expect = { day: TODAY, modelId: 'm-dia', items };
const draft = (over: Partial<OperatorChecklistDraft> = {}): OperatorChecklistDraft => ({
  v: 1,
  day: TODAY,
  modelId: 'm-dia',
  submissionId: SUBMISSION,
  open: true,
  answers: { i1: { answer: 'c', note: '' }, i2: { answer: 'nc', note: 'Fio solto' } },
  note: 'Observação geral',
  location: '',
  operatorName: 'Carlos Silva',
  operatorCompany: 'Construtora Alfa',
  photoCount: 1,
  ...over,
});
const JPEG = (size: number) => `/9j/${'A'.repeat(size - 4)}`;

test('rascunho do QR: a chave separa equipamento e checklist e não leva o segredo inteiro do link', () => {
  const key = checklistDraftKey(TOKEN, 'm-dia');
  assert.ok(key.startsWith(CHECKLIST_DRAFT_PREFIX));
  assert.equal(key.includes(TOKEN), false);
  assert.notEqual(key, checklistDraftKey(TOKEN, 'm-semana'));
  assert.notEqual(key, checklistDraftKey(`outro-${TOKEN}`, 'm-dia'));
  assert.equal(checklistDraftPhotosKey(TOKEN, 'm-dia'), `${key}.fotos`);
  assert.equal(CHECKLIST_SUBMISSION_ID.test(SUBMISSION), true);
  assert.equal(CHECKLIST_SUBMISSION_ID.test('a'.repeat(32)), true);
  assert.equal(CHECKLIST_SUBMISSION_ID.test('curto'), false);
});

test('rascunho do QR: volta o que foi guardado hoje para o mesmo checklist', () => {
  const back = parseChecklistDraft(JSON.stringify(draft()), expect);
  assert.deepEqual(back, draft());
  assert.equal(checklistDraftHasContent(back!), true);
  // "Voltar" guarda o formulário fechado: as respostas ficam, a tela não reabre sozinha.
  assert.equal(parseChecklistDraft(JSON.stringify(draft({ open: false })), expect)!.open, false);
});

test('rascunho do QR: de outro dia, de outro checklist ou fora da forma não volta', () => {
  assert.equal(parseChecklistDraft(JSON.stringify(draft({ day: '2026-12-21' })), expect), null);
  assert.equal(parseChecklistDraft(JSON.stringify(draft({ modelId: 'm-semana' })), expect), null);
  assert.equal(parseChecklistDraft(JSON.stringify({ ...draft(), v: 2 }), expect), null);
  assert.equal(parseChecklistDraft(JSON.stringify(draft({ submissionId: 'curto' })), expect), null);
  for (const raw of [null, undefined, '', 'não é json', '[]', '"texto"', '42', 'null'])
    assert.equal(parseChecklistDraft(raw, expect), null, String(raw));
});

test('rascunho do QR: só entram respostas dos itens que o checklist ainda tem, e os textos respeitam os limites', () => {
  const raw = JSON.stringify({
    ...draft(),
    open: 'sim',
    answers: {
      i1: { answer: 'c', note: 42 },
      i2: { answer: 'talvez', note: 'x'.repeat(1000) },
      'item-que-saiu-do-modelo': { answer: 'nc', note: 'não existe mais' },
      __proto__: { answer: 'nc', note: 'x' },
    },
    note: 'n'.repeat(1000),
    location: 'l'.repeat(1000),
    operatorName: 123,
    operatorCompany: 'e'.repeat(1000),
    photoCount: 99,
  });
  const back = parseChecklistDraft(raw, expect)!;
  assert.deepEqual(Object.keys(back.answers), ['i1', 'i2']);
  assert.deepEqual(back.answers.i1, { answer: 'c', note: '' });
  // Resposta desconhecida some; a observação escrita fica, cortada no limite.
  assert.deepEqual(back.answers.i2, { note: 'x'.repeat(CHECKLIST_LIMITS.note) });
  assert.equal(back.open, false);
  assert.equal(back.note.length, CHECKLIST_LIMITS.note);
  assert.equal(back.location.length, CHECKLIST_LIMITS.location);
  assert.equal(back.operatorName, '');
  assert.equal(back.operatorCompany.length, CHECKLIST_LIMITS.company);
  assert.equal(back.photoCount, CHECKLIST_LIMITS.photos);
  // Respostas fora da forma viram formulário sem respostas, não erro.
  assert.deepEqual(parseChecklistDraft(JSON.stringify({ ...draft(), answers: 'nada' }), expect)!.answers, {});
  assert.equal(parseChecklistDraft(JSON.stringify({ ...draft(), photoCount: -3 }), expect)!.photoCount, 0);
});

test('rascunho do QR: só nome e empresa não contam como preenchimento começado', () => {
  const empty = draft({ answers: {}, note: '  ', location: '', photoCount: 0 });
  assert.equal(checklistDraftHasContent(empty), false);
  assert.equal(checklistDraftHasContent({ ...empty, answers: { i1: { answer: 'c', note: '' } } }), true);
  assert.equal(checklistDraftHasContent({ ...empty, note: 'algo' }), true);
  assert.equal(checklistDraftHasContent({ ...empty, location: '3º pavimento' }), true);
  assert.equal(checklistDraftHasContent({ ...empty, photoCount: 1 }), true);
});

test('rascunho do QR: as fotos só ficam guardadas até o teto, na ordem, e a que estoura leva as seguintes', () => {
  const small = { id: 'f1', data: JPEG(200_000) };
  const big = { id: 'f2', data: JPEG(CHECKLIST_DRAFT_PHOTO_CHARS) };
  const last = { id: 'f3', data: JPEG(100_000) };
  assert.deepEqual(checklistDraftPhotosToKeep([small, last]), [small, last]);
  assert.deepEqual(checklistDraftPhotosToKeep([small, big, last]), [small]);
  assert.deepEqual(checklistDraftPhotosToKeep([big]), [big]);
  assert.deepEqual(checklistDraftPhotosToKeep([small, last], 250_000), [small]);
  // Foto já gravada (só o id, sem o JPEG) não tem o que guardar.
  assert.deepEqual(checklistDraftPhotosToKeep([{ id: 'gravada' }, small]), []);
  assert.deepEqual(checklistDraftPhotosToKeep([]), []);
  // Quatro fotos no tamanho comum do QR (até ~300 KB de JPEG, 400 mil caracteres) nem sempre cabem; três, sim.
  const usual = (id: string) => ({ id, data: JPEG(400_000) });
  assert.equal(checklistDraftPhotosToKeep(['a', 'b', 'c', 'd'].map(usual)).length, 3);
});

test('rascunho do QR: as fotos guardadas voltam só se forem de hoje, JPEG, dentro do limite e com id conhecido', () => {
  const good = { id: 'f1', data: JPEG(1000) };
  const raw = serializeChecklistDraftPhotos(TODAY, [good]);
  assert.deepEqual(parseChecklistDraftPhotos(raw, TODAY), [good]);
  assert.deepEqual(parseChecklistDraftPhotos(raw, '2026-12-23'), []);
  for (const bad of [null, '', 'lixo', '{}', JSON.stringify({ v: 1, day: TODAY, photos: 'x' })])
    assert.deepEqual(parseChecklistDraftPhotos(bad, TODAY), []);
  const mixed = JSON.stringify({
    v: 1,
    day: TODAY,
    photos: [
      good,
      { id: 'f1', data: JPEG(1000) }, // repetida
      { id: '../../outra', data: JPEG(1000) }, // id fora do formato que o servidor aceita
      { id: 'png', data: `iVBORw0KGgo${'A'.repeat(40)}` }, // não é JPEG
      { id: 'grande', data: JPEG(CHECKLIST_LIMITS.photoData + 1) },
      { id: 'sem-dado' },
      'texto',
      { id: 'f2', data: JPEG(1000) },
      { id: 'f3', data: JPEG(1000) },
      { id: 'f4', data: JPEG(1000) },
      { id: 'f5', data: JPEG(1000) }, // passa do máximo de fotos da inspeção
    ],
  });
  assert.deepEqual(
    parseChecklistDraftPhotos(mixed, TODAY).map(photo => photo.id),
    ['f1', 'f2', 'f3', 'f4'],
  );
});

test('rascunho do QR: o que é de outro dia ou está fora da forma é apagado ao abrir a tela', () => {
  assert.equal(isStaleChecklistDraft(JSON.stringify(draft()), TODAY), false);
  assert.equal(isStaleChecklistDraft(serializeChecklistDraftPhotos(TODAY, []), TODAY), false);
  assert.equal(isStaleChecklistDraft(JSON.stringify(draft()), '2026-12-23'), true);
  assert.equal(isStaleChecklistDraft(serializeChecklistDraftPhotos('2026-12-21', []), TODAY), true);
  for (const raw of [null, '', 'lixo', '[]', '{}']) assert.equal(isStaleChecklistDraft(raw, TODAY), true, String(raw));
});
