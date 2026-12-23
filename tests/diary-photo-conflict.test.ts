import assert from 'node:assert/strict';
import test from 'node:test';
import { planDailyReportCommand } from '../src/application/use-cases/daily-report-commands';
import {
  DAILY_LIMITS,
  emptyDailyContent,
  type DailyContent,
  type DailyEvent,
  type DailyPhotoView,
  type DailyReport,
  type DailyTask,
} from '../src/domain/daily-report';
import {
  applyLocalToPhotos,
  cleanContent,
  conflictBaseOf,
  conflictDiff,
  conflictSummary,
  draftBaseVersion,
  editPhoto,
  inheritedPhotoLocal,
  isOwnEarlierSave,
  localDay,
  markError,
  markUnconfirmed,
  markUploaded,
  mergeConflict,
  operationCommand,
  photosWithoutLocal,
  putPhoto,
  putSave,
  rebaseSave,
  recoveredItems,
  resolveConflict,
  sendable,
  settle,
  uploadable,
  type DiaryDay,
  type DiaryOperation,
  type RecoveredDraft,
} from '../src/modules/diario/diary-model';

/* Diário de Obra (3.4), 22/12/2026: a foto que sobe antes da descrição, o local herdado da foto anterior, o "Aplicar
 * este local às fotos sem local" e o "Trazer de volta o que escrevi" do conflito. Só as regras puras de
 * `diary-model.ts`; a tela e o IndexedDB ficam por cima delas. */

const WORK = 'obra-1';
const DATE = '2026-12-22';
let counter = 0;
const ids = () => ({ id: `op-${++counter}`, now: '2026-12-22T12:00:00.000Z' });

const LOCALS = [
  { id: 'l1', name: '7º Pavimento', siengeSiteId: 9 },
  { id: 'l2', name: 'Cobertura', siengeSiteId: null },
];
const photo = (over: Partial<DailyPhotoView> = {}): DailyPhotoView => ({
  id: 'p1',
  reportId: 'r1',
  workId: WORK,
  storagePath: 'a.jpg',
  thumbPath: 'a-thumb.jpg',
  description: 'Alvenaria',
  localId: 'l1',
  showInReports: true,
  siengeStatus: 'pending',
  siengeError: '',
  createdBy: 'u1',
  createdAt: '2026-12-22T11:00:00.000Z',
  url: null,
  thumbUrl: null,
  ...over,
});
const report = (over: Partial<DailyReport> = {}): DailyReport => ({
  ...emptyDailyContent(),
  id: 'r1',
  workId: WORK,
  date: DATE,
  status: 'draft',
  siengeBuildingId: null,
  siengeId: null,
  sentAt: null,
  sentBy: null,
  lastError: '',
  version: 3,
  createdBy: 'u1',
  createdAt: '2026-12-22T10:00:00.000Z',
  updatedBy: 'u1',
  updatedAt: '2026-12-22T10:00:00.000Z',
  ...over,
});
const day = (over: Partial<DiaryDay> = {}): DiaryDay => ({
  workId: WORK,
  date: DATE,
  today: DATE,
  canEdit: true,
  canAdmin: false,
  report: null,
  photos: [],
  crews: [],
  days: [],
  support: {
    siengeAccount: 'atr',
    dailyMode: 'type',
    siengeBuildingId: 32,
    siengeConfigured: true,
    eventTypes: [{ id: 7, label: 'Recebimento de material' }],
    crewTypes: [],
    equipmentTypes: [{ id: 2, label: 'Escavadeira' }],
    sites: null,
    supportError: '',
    locals: LOCALS,
    companyLinks: [],
    commitments: [],
    siengeUserCode: 'MARIA.EXEMPLO',
    siengeUserMatches: [],
  },
  savedAt: '2026-12-22T09:00:00.000Z',
  ...over,
});
const save = (over: Partial<Extract<DiaryOperation, { kind: 'save' }>> = {}): Extract<DiaryOperation, { kind: 'save' }> => ({
  kind: 'save',
  reportId: 'r1',
  date: DATE,
  baseVersion: 3,
  content: emptyDailyContent(),
  ...over,
});
const photoOp = (over: Partial<Extract<DiaryOperation, { kind: 'photo' }>> = {}): Extract<DiaryOperation, { kind: 'photo' }> => ({
  kind: 'photo',
  reportId: 'r1',
  date: DATE,
  photoId: 'p9',
  description: '',
  localId: null,
  showInReports: true,
  ...over,
});
const task = (id: string, over: Partial<DailyTask> = {}): DailyTask => ({
  id,
  description: `Atividade ${id}`,
  quantity: null,
  unit: '',
  localId: null,
  notes: '',
  commitmentId: null,
  ...over,
});
const event = (id: string, description: string): DailyEvent => ({ id, typeId: 7, typeLabel: 'Recebimento de material', description });
const content = (over: Partial<DailyContent> = {}): DailyContent => ({ ...emptyDailyContent(), ...over });

/* ---------- local da foto ---------- */

test('foto nova herda o local da foto anterior, se ele ainda existe na obra', () => {
  assert.equal(inheritedPhotoLocal([], LOCALS), null, 'primeira foto do dia nasce sem local');
  assert.equal(inheritedPhotoLocal([photo({ localId: 'l2' }), photo({ id: 'p2', localId: 'l1' })], LOCALS), 'l1', 'vale a última');
  assert.equal(inheritedPhotoLocal([photo({ localId: 'l1' }), photo({ id: 'p2', localId: null })], LOCALS), null, 'anterior sem local');
  assert.equal(inheritedPhotoLocal([photo({ localId: 'saiu-do-cadastro' })], LOCALS), null, 'local que saiu da obra não se herda');
  // A foto que já foi ao Sienge também serve de anterior: o local é o do lugar onde a pessoa está.
  assert.equal(inheritedPhotoLocal([photo({ localId: 'l2', siengeStatus: 'sent' })], LOCALS), 'l2');
});

test('"Aplicar este local às fotos sem local": só as sem local que ainda não foram ao Sienge, marcadas para o relatório', () => {
  const photos = [
    photo({ id: 'a', localId: 'l1', showInReports: false }),
    photo({ id: 'b', localId: null, description: 'Laje', showInReports: false }),
    photo({ id: 'c', localId: null, description: '', showInReports: true }),
    photo({ id: 'd', localId: null, siengeStatus: 'sent' }),
    photo({ id: 'e', localId: null, siengeStatus: 'error' }),
  ];
  assert.deepEqual(
    photosWithoutLocal(photos).map(item => item.id),
    ['b', 'c', 'e'],
  );
  const changes = applyLocalToPhotos(photos, 'l2');
  assert.deepEqual(
    changes.map(change => [change.photo.id, change.fields]),
    [
      ['b', { description: 'Laje', localId: 'l2', showInReports: true }],
      ['c', { description: '', localId: 'l2', showInReports: true }],
      ['e', { description: 'Alvenaria', localId: 'l2', showInReports: true }],
    ],
  );
  assert.equal(applyLocalToPhotos([photo({ localId: 'l1' })], 'l2').length, 0, 'quem já tem local fica como está');
});

/* ---------- o arquivo da foto sobe antes da descrição ---------- */

test('foto sem descrição: o registro espera, o arquivo já pode subir', () => {
  const queue = putPhoto([], WORK, photoOp(), ids());
  assert.equal(sendable(queue).length, 0, 'sem descrição o registro não vai');
  assert.deepEqual(
    uploadable(queue).map(queued => queued.id),
    [queue[0].id],
  );
  // Com descrição ela sai daqui: vai pelo caminho de sempre (arquivo e registro juntos).
  const described = editPhoto(queue, WORK, DATE, 'p9', { description: 'Laje', localId: null, showInReports: true }, ids());
  assert.equal(uploadable(described).length, 0);
  assert.equal(sendable(described).length, 1);
});

test('arquivo não sobe para diário que ainda não existe no servidor, nem de foto recusada ou que já subiu', () => {
  // Rascunho novo na fila (baseVersion nulo): a rota do arquivo exige o diário gravado.
  let queue = putSave([], WORK, save({ baseVersion: null }), ids());
  queue = putPhoto(queue, WORK, photoOp(), ids());
  assert.equal(uploadable(queue).length, 0);
  // O rascunho de um diário que já existe não segura.
  queue = putSave([], WORK, save({ baseVersion: 3 }), ids());
  queue = putPhoto(queue, WORK, photoOp(), ids());
  assert.equal(uploadable(queue).length, 1);
  // Recusa marcada: espera a pessoa.
  assert.equal(uploadable(markError(queue, queue[1], 'O diário já tem 30 fotos, que é o limite.')).length, 0);
  // Já subiu: não sobe de novo.
  assert.equal(uploadable(markUploaded(queue, queue[1].id, 'r1', true)).length, 0);
});

test('a marca de arquivo enviado não mexe em rev, acompanha a foto e não vai no comando', () => {
  let queue = putPhoto([], WORK, photoOp(), ids());
  const before = queue[0];
  queue = markUploaded(queue, before.id, 'r1', true);
  assert.equal(queue[0].rev, before.rev, 'a pessoa não mudou nada: a resposta que estava no ar continua valendo');
  assert.equal(queue[0].operation.kind === 'photo' && queue[0].operation.uploaded, true);
  assert.equal(markUploaded(queue, before.id, 'outro-diario', false)[0], queue[0], 'foto que mudou de diário não é tocada');

  const view = localDay(day({ report: report() }), queue, 'novo').photos[0];
  assert.deepEqual([view.local, view.held, view.uploaded], [true, true, true]);

  // A descrição chega depois: a marca fica, e o comando é o de sempre.
  queue = editPhoto(queue, WORK, DATE, 'p9', { description: 'Laje', localId: 'l1', showInReports: true }, ids());
  assert.equal(queue[0].operation.kind === 'photo' && queue[0].operation.uploaded, true);
  assert.deepEqual(operationCommand(WORK, queue[0].operation), {
    type: 'add_photo',
    id: 'p9',
    reportId: 'r1',
    description: 'Laje',
    localId: 'l1',
    showInReports: true,
  });

  // O servidor diz que o arquivo não chegou: a marca sai, e a foto volta a subir o arquivo.
  const cleared = markUploaded(queue, before.id, 'r1', false);
  assert.equal('uploaded' in cleared[0].operation, false);
});

test('operação de foto guardada antes de 22/12/2026 (sem a marca) continua lida e sobe como sempre', () => {
  const old = { id: 'antiga', workId: WORK, createdAt: '2026-12-20T12:00:00.000Z', rev: 0, operation: photoOp({ description: 'Laje' }) };
  assert.equal(sendable([old]).length, 1);
  assert.equal(uploadable([old]).length, 0);
  const view = localDay(day({ report: report() }), [old], 'novo').photos[0];
  assert.deepEqual([view.local, view.held, view.uploaded], [true, false, false]);
});

test('foto alterada enquanto o registro subia vira update_photo, sem levar a marca', () => {
  let queue = putPhoto([], WORK, photoOp({ description: 'Laje', uploaded: true }), ids());
  const sent = queue[0];
  queue = editPhoto(queue, WORK, DATE, 'p9', { description: 'Laje do 7º', localId: 'l1', showInReports: true }, ids());
  queue = settle(queue, sent, {}, ids());
  assert.deepEqual(queue[0].operation, {
    kind: 'command',
    date: DATE,
    command: { type: 'update_photo', id: 'p9', description: 'Laje do 7º', localId: 'l1', showInReports: true },
  });
});

test('conflito resolvido: a foto que passa para o diário de outro id perde a marca (o caminho do arquivo muda)', () => {
  let queue = putSave([], WORK, save({ reportId: 'meu' }), ids());
  queue = putPhoto(queue, WORK, photoOp({ reportId: 'meu', uploaded: true }), ids());
  const moved = resolveConflict(queue, 'meu', 'r1');
  assert.deepEqual(moved[0].operation, { ...photoOp({ reportId: 'r1' }) });
  const same = resolveConflict(queue, 'meu', 'meu');
  assert.equal(same[0].operation.kind === 'photo' && same[0].operation.uploaded, true, 'mesmo diário: o arquivo continua valendo');
});

/* ---------- conflito: trazer de volta o que a pessoa escreveu ---------- */

test('a base do conflito é o diário como o aparelho o tinha lido, e só quando é a versão em que o rascunho se apoia', () => {
  const stored = report({ version: 3, notes: 'base' });
  assert.equal(conflictBaseOf(day({ report: stored }), save({ baseVersion: 3 }))?.notes, 'base');
  assert.equal(conflictBaseOf(day({ report: stored }), save({ baseVersion: 2 })), null, 'o dia guardado já é outra versão');
  assert.equal(conflictBaseOf(day({ report: stored }), save({ baseVersion: 3, reportId: 'outro' })), null);
  assert.equal(conflictBaseOf(undefined, save()), null);
  // Diário que ainda não existia: a base é o formulário em branco que a tela mostrou, com a jornada sugerida.
  const blank = conflictBaseOf(
    day({ previous: { equipments: null, shiftTimes: { morning: { startTime: '07:00', finishTime: '12:00' } } } }),
    {
      ...save({ baseVersion: null }),
    },
  );
  assert.equal(blank?.shifts[0].startTime, '07:00');
  assert.equal(conflictBaseOf(day({ report: stored }), save({ baseVersion: null })), null);
});

test('a base só fica guardada na operação quando a recusa é conflito, e sai quando o rascunho é reescrito', () => {
  const base = content({ notes: 'base' });
  let queue = putSave([], WORK, save(), ids());
  assert.equal('conflictBase' in markError(queue, queue[0], 'Descreva a atividade.', false, base)[0], false);
  queue = markError(queue, queue[0], 'Outra pessoa gravou este diário antes de você.', true, base);
  assert.equal(queue[0].conflictBase?.notes, 'base');
  assert.equal(localDay(day({ report: report() }), queue, 'novo').conflict?.conflictBase?.notes, 'base');
  // Conflito sem base conhecida (fila antiga, ou dia guardado de outra versão): o campo não existe.
  const unknown = markError(putSave([], WORK, save(), ids()), queue[0], 'x', true, null);
  assert.equal('conflictBase' in unknown[0], false);
  assert.equal('conflictBase' in putSave(queue, WORK, save({ content: content({ notes: 'novo' }) }), ids())[0], false);
});

test('volta sozinho o que só a pessoa mudou, e o que a outra pessoa gravou fica', () => {
  const base = content({ tasks: [task('t1')], notes: '' });
  // Ela: escreveu as observações, acrescentou uma atividade e mudou o clima da tarde.
  const mine = content({
    tasks: [task('t1'), task('t2', { description: 'Concretagem', quantity: 12.5, unit: 'm3', localId: 'l1' })],
    notes: 'Chuva às 15h parou a concretagem.',
    shifts: base.shifts.map(shift => (shift.key === 'afternoon' ? { ...shift, weather: 'light_rain' as const } : shift)),
  });
  // A outra pessoa: lançou o pluviométrico, uma ocorrência e corrigiu a atividade t1.
  const theirs = content({
    tasks: [task('t1', { description: 'Alvenaria do 7º' })],
    rainfall: 8,
    events: [event('e1', 'Chegou o aço')],
  });
  const plan = mergeConflict(base, mine, theirs, LOCALS);
  assert.deepEqual(
    plan.applied.map(item => item.key),
    ['shift:afternoon', 'task:t2', 'notes'],
  );
  assert.equal(plan.pending.length, 0);
  // O que era dela voltou…
  assert.equal(plan.content.notes, 'Chuva às 15h parou a concretagem.');
  assert.equal(plan.content.shifts.find(shift => shift.key === 'afternoon')?.weather, 'light_rain');
  assert.deepEqual(
    plan.content.tasks.map(item => item.description),
    ['Alvenaria do 7º', 'Concretagem'],
  );
  // …e nada do que a outra pessoa gravou foi trocado.
  assert.equal(plan.content.rainfall, 8);
  assert.deepEqual(plan.content.events, theirs.events);
  assert.equal(plan.applied[1].mine, 'Concretagem · 12,5 m3 · 7º Pavimento');
  assert.equal(conflictSummary(plan.applied), 'Turno Tarde, 1 atividade e Observações');

  // O resultado é um rascunho que o servidor aceita sobre a versão nova.
  const stored = report({ ...theirs, version: 4 });
  const ctx = { actorId: 'u', now: '2026-12-22T12:00:00Z', today: DATE, newId: () => 'novo' };
  const mutation = planDailyReportCommand(
    { report: stored, photos: [], localIds: ['l1', 'l2'] },
    { type: 'save_report', workId: WORK, id: 'r1', date: DATE, baseVersion: 4, content: cleanContent(plan.content) },
    ctx,
    WORK,
  );
  assert.equal(mutation.saveReport?.version, 5);
  assert.equal(mutation.saveReport?.rainfall, 8);
});

test('onde as duas pessoas mexeram fica o que está gravado, e o dela é mostrado para decidir', () => {
  const base = content({ notes: 'Dia normal.', tasks: [task('t1')] });
  const mine = content({ notes: 'Dia normal. Faltou energia às 10h.', tasks: [task('t1', { quantity: 30, unit: 'm2' })] });
  const theirs = content({ notes: 'Dia normal. Visita da fiscalização.', tasks: [task('t1', { notes: 'Parede norte' })] });
  const plan = mergeConflict(base, mine, theirs);
  assert.equal(plan.applied.length, 0);
  assert.deepEqual(plan.content, theirs, 'nada do que está gravado muda sem a decisão dela');
  assert.deepEqual(
    plan.pending.map(item => [item.key, item.kind, item.safe]),
    [
      ['task:t1', 'set', false],
      ['notes', 'set', false],
    ],
  );
  const notes = plan.pending[1];
  assert.equal(notes.mine, 'Dia normal. Faltou energia às 10h.');
  assert.equal(notes.current, 'Dia normal. Visita da fiscalização.');
  // "Usar o meu" troca; "Juntar os dois" guarda os dois textos.
  assert.equal(notes.apply(theirs).notes, 'Dia normal. Faltou energia às 10h.');
  assert.equal(notes.join?.(theirs).notes, 'Dia normal. Visita da fiscalização.\nDia normal. Faltou energia às 10h.');
  assert.equal(plan.pending[0].apply(theirs).tasks[0].quantity, 30);
});

test('"Juntar os dois" só aparece quando os dois textos cabem no limite das observações', () => {
  const long = 'a'.repeat(DAILY_LIMITS.notes - 5);
  const plan = mergeConflict(content({ notes: '' }), content({ notes: long }), content({ notes: 'outro texto' }));
  assert.equal(plan.pending[0].key, 'notes');
  assert.equal(plan.pending[0].join, undefined);
});

test('exclusão nunca volta sozinha: é mostrada, e a pessoa tira de novo se quiser', () => {
  const base = content({ tasks: [task('t1'), task('t2')], notes: 'texto antigo', rainfall: 5 });
  // Ela tirou a atividade t2, desligou a tarde, apagou as observações e o pluviométrico; a outra pessoa só lançou equipamento.
  const mine = content({ tasks: [task('t1')], notes: '', rainfall: null, shifts: base.shifts.filter(shift => shift.key === 'morning') });
  const theirs = { ...base, equipments: [{ id: 'q1', typeId: 2, typeLabel: 'Escavadeira', quantity: 1, status: 'in_use' as const }] };
  const plan = mergeConflict(base, mine, theirs);
  assert.equal(plan.applied.length, 0);
  assert.deepEqual(plan.content, theirs);
  assert.deepEqual(
    plan.pending.map(item => [item.key, item.kind]),
    [
      ['shift:afternoon', 'remove'],
      ['rainfall', 'remove'],
      ['task:t2', 'remove'],
      ['notes', 'remove'],
    ],
  );
  assert.equal(plan.pending[2].current, 'Atividade t2');
  const removed = plan.pending[2].apply(theirs);
  assert.deepEqual(
    removed.tasks.map(item => item.id),
    ['t1'],
  );
  assert.equal(removed.equipments.length, 1, 'tirar de novo não mexe no resto');
});

test('atividade que ela alterou e a outra pessoa excluiu não volta sozinha', () => {
  const base = content({ tasks: [task('t1')] });
  const plan = mergeConflict(base, content({ tasks: [task('t1', { notes: 'Parede sul' })] }), content({ tasks: [] }));
  assert.equal(plan.applied.length, 0);
  assert.deepEqual([plan.pending[0].key, plan.pending[0].kind, plan.pending[0].current], ['task:t1', 'set', '']);
  assert.equal(plan.pending[0].apply(content()).tasks[0].notes, 'Parede sul');
});

test('o que a outra pessoa mudou e ela não tocou nem aparece', () => {
  const base = content({ tasks: [task('t1'), task('t2')], notes: 'igual' });
  const mine = content({ tasks: [task('t1'), task('t2')], notes: 'igual' });
  // A outra pessoa tirou t2, mudou t1, acrescentou t3 e reescreveu as observações.
  const theirs = content({ tasks: [task('t1', { description: 'Outra' }), task('t3')], notes: 'reescrito', rainfall: 3 });
  const plan = mergeConflict(base, mine, theirs);
  assert.deepEqual([plan.applied.length, plan.pending.length], [0, 0]);
  assert.deepEqual(plan.content, theirs);
});

test('sem a base nada volta sozinho: o que ela tinha e difere é mostrado, e nunca se propõe apagar', () => {
  const mine = content({ tasks: [task('t1')], notes: 'meu texto', rainfall: null });
  const theirs = content({ tasks: [task('t9')], notes: 'texto gravado', rainfall: 4 });
  const plan = mergeConflict(null, mine, theirs);
  assert.equal(plan.applied.length, 0);
  assert.deepEqual(plan.content, theirs);
  assert.deepEqual(
    plan.pending.map(item => [item.key, item.kind, item.safe]),
    [
      ['task:t1', 'set', false],
      ['notes', 'set', false],
    ],
    'o pluviométrico em branco e a atividade t9 (que ela não tem) não viram proposta de apagar',
  );
});

test('linha em branco e texto só com espaços não contam como diferença', () => {
  const base = content({ notes: 'igual' });
  const mine = content({ notes: 'igual  ', tasks: [task('em-branco', { description: '  ' })] });
  assert.equal(conflictDiff(mine, base, base).length, 0);
});

test('lista no limite: a linha dela não entra sozinha (o comando a cortaria em silêncio) e fica mostrada com o motivo', () => {
  const full = Array.from({ length: DAILY_LIMITS.tasks }, (_, index) => task(`s${index}`));
  const almost = full.slice(0, DAILY_LIMITS.tasks - 1);
  const base = content();
  // Duas linhas novas dela, e só cabe uma: a primeira entra, a segunda espera.
  const two = mergeConflict(base, content({ tasks: [task('a'), task('b')] }), content({ tasks: almost }));
  assert.deepEqual(
    two.applied.map(item => item.key),
    ['task:a'],
  );
  assert.deepEqual(
    two.pending.map(item => item.key),
    ['task:b'],
  );
  assert.equal(two.content.tasks.length, DAILY_LIMITS.tasks);
  assert.equal(cleanContent(two.content).tasks.length, DAILY_LIMITS.tasks, 'nada é cortado no comando');
  // Já no limite: o motivo aparece.
  const none = mergeConflict(base, content({ tasks: [task('a')] }), content({ tasks: full }));
  assert.match(none.pending[0].blocked ?? '', /já tem 60 atividades/);
});

test('a mesma atividade do curto prazo trazida pelas duas pessoas não entra em dobro', () => {
  const mine = content({ tasks: [task('minha', { commitmentId: 'c1' })] });
  const theirs = content({ tasks: [task('dela', { commitmentId: 'c1' })] });
  const plan = mergeConflict(content(), mine, theirs);
  assert.equal(plan.applied.length, 0);
  assert.equal(plan.pending[0].key, 'task:minha');
  // Atividade avulsa (sem compromisso) e a de outro compromisso entram normalmente.
  const other = mergeConflict(content(), content({ tasks: [task('minha', { commitmentId: 'c2' }), task('avulsa')] }), theirs);
  assert.equal(other.applied.length, 2);
});

test('diário já enviado ao Sienge (ou perfil que não grava): nada é reaplicado, tudo fica para consulta', () => {
  const plan = mergeConflict(content(), content({ notes: 'meu texto' }), content(), [], true);
  assert.equal(plan.applied.length, 0);
  assert.equal(plan.pending[0].key, 'notes');
  assert.deepEqual(plan.content, content());
});

test('a versão guardada mostra só os pontos pendentes, e o ponto resolvido sai da lista', () => {
  const base = content({ notes: 'base' });
  const mine = content({ notes: 'meu', tasks: [task('t1')] });
  const theirs = content({ notes: 'dela' });
  const plan = mergeConflict(base, mine, theirs);
  const draft: RecoveredDraft = {
    id: 'd1',
    workId: WORK,
    date: DATE,
    mine,
    base,
    pending: plan.pending.map(item => item.key),
    savedAt: '2026-12-22T12:00:00.000Z',
  };
  assert.deepEqual(draft.pending, ['notes']);
  // A atividade voltou sozinha: mesmo que a pessoa a apague depois, ela não reaparece na lista.
  assert.deepEqual(
    recoveredItems(draft, { ...plan.content, tasks: [] }).map(item => item.key),
    ['notes'],
  );
  const [notes] = recoveredItems(draft, plan.content);
  assert.equal(recoveredItems(draft, notes.apply(plan.content)).length, 0, '"Usar o meu" resolve o ponto');
  assert.equal(recoveredItems({ ...draft, pending: [] }, plan.content).length, 0, '"Deixar como está" tira da lista');
});

test('o resumo do que voltou junta as linhas por tipo', () => {
  const base = content();
  const mine = content({
    tasks: [task('a'), task('b')],
    events: [event('e1', 'Chegou o aço')],
    equipments: [{ id: 'q1', typeId: 2, typeLabel: 'Escavadeira', quantity: 2, status: 'idle' }],
    rainfall: 12.5,
  });
  const plan = mergeConflict(base, mine, base);
  assert.equal(conflictSummary(plan.applied), 'Índice pluviométrico, 2 atividades, 1 equipamento e 1 ocorrência');
  assert.deepEqual(
    plan.applied.map(item => item.mine),
    ['12,5 mm', 'Atividade a', 'Atividade b', 'Escavadeira × 2 (Parado)', 'Recebimento de material: Chegou o aço'],
  );
  assert.equal(conflictSummary([]), '');
});

/* ---------- a versão em que o rascunho se apoia e o envio sem resposta (23/12/2026) ---------- */

const draft = (text: string, baseVersion: number | null = 3) =>
  ({ kind: 'save', reportId: 'r1', date: DATE, baseVersion, content: { ...emptyDailyContent(), notes: text } }) as const;

test('a versão do rascunho: a do dia sem rascunho na fila, a do rascunho quando o dia andou por uma leitura', () => {
  assert.equal(draftBaseVersion([], WORK, 'r1', report()), 3);
  assert.equal(draftBaseVersion([], WORK, 'r1', null), null, 'diário novo');
  const queue = putSave([], WORK, draft('Chuva'), ids());
  assert.equal(draftBaseVersion(queue, WORK, 'r1', report()), 3, 'mesma versão: nada muda');
  // O dia foi relido e a outra pessoa tinha gravado: o rascunho segue apoiado na versão que a pessoa viu.
  assert.equal(draftBaseVersion(queue, WORK, 'r1', report({ version: 4, rainfall: 8 })), 3);
  assert.equal(draftBaseVersion(queue, WORK, 'r1', undefined), 3, 'sem o dia em memória, vale a do rascunho');
  // O servidor já tem o que o rascunho ia gravar: é a gravação dela, e o rascunho passa para a versão nova.
  assert.equal(draftBaseVersion(queue, WORK, 'r1', report({ version: 4, notes: 'Chuva' })), 4);
  // Rascunho de outro diário ou de outra obra não entra na conta.
  assert.equal(draftBaseVersion(queue, WORK, 'r2', report({ id: 'r2', version: 9 })), 9);
  assert.equal(draftBaseVersion(queue, 'obra-2', 'r1', report({ version: 9 })), 9);
});

test('o envio sem resposta fica lembrado, segue com o rascunho na mesma versão e some quando o servidor responde', () => {
  let queue = putSave([], WORK, draft('Chuva'), ids());
  const sent = queue[0];
  queue = markUnconfirmed(queue, sent);
  assert.deepEqual([queue[0].rev, queue[0].unconfirmed?.length], [sent.rev, 1], 'anotar não reescreve a operação');
  queue = markUnconfirmed(queue, sent);
  assert.equal(queue[0].unconfirmed?.length, 1, 'o mesmo conteúdo não entra duas vezes');

  // A pessoa segue escrevendo na mesma versão: a lembrança vai junto, e o servidor com o texto antigo é reconhecido.
  queue = putSave(queue, WORK, draft('Chuva às 15h.'), ids());
  assert.equal(queue[0].unconfirmed?.length, 1);
  assert.equal(isOwnEarlierSave(queue[0], report({ version: 4, notes: 'Chuva' })), true);
  assert.equal(draftBaseVersion(queue, WORK, 'r1', report({ version: 4, notes: 'Chuva' })), 4);
  // Qualquer diferença no servidor (a outra pessoa mexeu) e não é mais a gravação dela.
  assert.equal(isOwnEarlierSave(queue[0], report({ version: 5, notes: 'Chuva', rainfall: 8 })), false);
  assert.equal(isOwnEarlierSave(queue[0], report({ id: 'r2', version: 4, notes: 'Chuva' })), false, 'diário de outro id');
  assert.equal(isOwnEarlierSave(queue[0], null), false);

  // Só os três envios mais recentes ficam.
  let many = queue;
  for (const text of ['b', 'c', 'd']) many = markUnconfirmed(many, { ...many[0], operation: draft(text) });
  assert.deepEqual(
    many[0].unconfirmed?.map(item => item.notes),
    ['b', 'c', 'd'],
  );

  // Recomeço na versão nova: fica só o que vai de novo.
  const rebased = rebaseSave(queue, queue[0], 4);
  assert.deepEqual([rebased[0].rev, rebased[0].operation.kind === 'save' && rebased[0].operation.baseVersion], [queue[0].rev, 4]);
  assert.deepEqual(
    rebased[0].unconfirmed?.map(item => item.notes),
    ['Chuva às 15h.'],
  );

  // Rascunho reescrito em outra versão (depois de recarregar ou trazer de volta): a lembrança não vale mais.
  assert.equal(putSave(queue, WORK, draft('Chuva às 16h.', 4), ids())[0].unconfirmed, undefined);
  // O servidor respondeu com a pessoa digitando: a operação fica, sem a lembrança.
  const answered = settle(queue, sent, { report: report({ version: 4, notes: 'Chuva' }) }, ids());
  assert.deepEqual([answered[0].unconfirmed, answered[0].operation.kind === 'save' && answered[0].operation.baseVersion], [undefined, 4]);
});

test('operação guardada antes de 23/12/2026, sem a lembrança de envio: lida como sempre', () => {
  const old = putSave([], WORK, draft('Chuva'), ids());
  assert.equal('unconfirmed' in old[0], false);
  assert.equal(isOwnEarlierSave(old[0], report({ version: 4, notes: 'Outra coisa' })), false);
  assert.equal(draftBaseVersion(old, WORK, 'r1', report({ version: 4, notes: 'Outra coisa' })), 3);
  assert.equal(sendable(old).length, 1);
});
