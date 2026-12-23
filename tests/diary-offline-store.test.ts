import assert from 'node:assert/strict';
import test from 'node:test';
import { planDailyReportCommand } from '../src/application/use-cases/daily-report-commands';
import {
  dailyPhotoPaths,
  emptyDailyContent,
  type DailyContent,
  type DailyPhoto,
  type DailyReport,
  type DailyReportCommand,
  type DailyReportResponse,
  type DailySupport,
  type DailyTask,
} from '../src/domain/daily-report';
import { localDay, recoveredItems } from '../src/modules/diario/diary-model';
import {
  addPhoto,
  changePhoto,
  deletePhoto,
  diaryDayOf,
  peekDiaryStore,
  readImage,
  recoverAfterConflict,
  recoveredOf,
  refreshDay,
  reloadAfterConflict,
  retryQueued,
  saveDraft,
  settleRecovered,
  synchronize,
} from '../src/modules/diario/offline-store';

/* A fila do Diário de Obra de ponta a ponta (22/12/2026), com o armazenamento do aparelho e o servidor simulados em
 * memória: o arquivo da foto que sobe antes da descrição e o "Trazer de volta o que escrevi" do conflito. O servidor de
 * mentira aplica as regras de verdade (`planDailyReportCommand`) e recusa arquivo repetido no mesmo caminho, como o
 * Storage: se a fila subisse a mesma foto duas vezes, o teste falharia. */

const TODAY = '2026-12-22';
const LOCALS = [{ id: 'l1', name: '7º Pavimento', siengeSiteId: 9 }];

/* ---------- aparelho: IndexedDB mínimo ---------- */

const device = new Map<string, unknown>();
/** Ganchos dos testes: o instante de uma gravação no aparelho, o envio de um comando no ar e a resposta que se perde. */
const hooks: {
  devicePut: ((key: string) => void) | null;
  beforeCommand: (() => void) | null;
  loseResponse: boolean;
} = { devicePut: null, beforeCommand: null, loseResponse: false };
const LOST = new TypeError('fetch failed');
const request = <T>(result: T) => {
  const req: { result: T; error: null; onsuccess: (() => void) | null; onerror: (() => void) | null } = {
    result,
    error: null,
    onsuccess: null,
    onerror: null,
  };
  queueMicrotask(() => req.onsuccess?.());
  return req;
};
const fakeDb = {
  objectStoreNames: { contains: () => true },
  createObjectStore: () => undefined,
  transaction: () => ({
    objectStore: () => ({
      get: (key: string) => request(device.get(key)),
      put: (value: unknown, key: string) => {
        device.set(key, value);
        hooks.devicePut?.(key);
        return request(undefined);
      },
      delete: (key: string) => request(void device.delete(key)),
    }),
  }),
};
const globals = globalThis as unknown as Record<string, unknown>;
globals.window = globalThis;
globals.indexedDB = {
  open: () => {
    const req = request(fakeDb) as ReturnType<typeof request<typeof fakeDb>> & { onupgradeneeded: (() => void) | null };
    req.onupgradeneeded = null;
    return req;
  },
};
Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true });

/* ---------- servidor ---------- */

interface ServerWork {
  report: DailyReport | null;
  photos: DailyPhoto[];
}
const works = new Map<string, ServerWork>();
/** Arquivos no Storage, pelo caminho. */
const storage = new Set<string>();
const calls: string[] = [];

const support = (): DailySupport => ({
  siengeAccount: 'atr',
  dailyMode: 'type',
  siengeBuildingId: 32,
  siengeConfigured: true,
  eventTypes: [],
  crewTypes: [],
  equipmentTypes: [],
  sites: null,
  supportError: '',
  locals: LOCALS,
  companyLinks: [],
  commitments: [],
  siengeUserCode: 'MARIA.EXEMPLO',
  siengeUserMatches: [],
});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const serverOf = (workId: string) => {
  if (!works.has(workId)) works.set(workId, { report: null, photos: [] });
  return works.get(workId)!;
};

globals.fetch = async (input: string | URL, init: RequestInit = {}) => {
  const url = new URL(String(input), 'https://obra360.test');
  const method = init.method ?? 'GET';
  calls.push(`${method} ${url.pathname}`);
  const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, string>) : {};

  if (url.host === 'storage.test') {
    // O Storage não aceita o mesmo caminho duas vezes (URL assinada sem `upsert`).
    if (storage.has(url.pathname)) return new Response(null, { status: 400 });
    storage.add(url.pathname);
    return new Response(null, { status: 200 });
  }
  if (url.pathname === '/api/diario' && method === 'GET') {
    const server = serverOf(url.searchParams.get('workId')!);
    const response: DailyReportResponse = {
      available: true,
      canEdit: true,
      canAdmin: false,
      today: TODAY,
      date: url.searchParams.get('date')!,
      report: server.report,
      photos: server.photos.map(photo => ({ ...photo, url: null, thumbUrl: null })),
      crews: [],
      days: [],
      support: support(),
    };
    return json(response);
  }
  if (url.pathname === '/api/diario/upload-url') {
    const server = serverOf(body.workId);
    const paths = dailyPhotoPaths(body.workId, body.reportId, body.photoId);
    if (method === 'DELETE') {
      if (server.photos.some(photo => photo.id === body.photoId))
        return json({ error: 'Esta foto já foi registrada; apague-a pelo diário.' }, 409);
      storage.delete(`/${paths.storagePath}`);
      storage.delete(`/${paths.thumbPath}`);
      return json({ removed: true });
    }
    if (!server.report || server.report.id !== body.reportId)
      return json({ error: 'Diário não encontrado. Salve o diário e tente de novo.' }, 404);
    if (server.photos.some(photo => photo.id === body.photoId)) return json({ error: 'Esta foto já foi registrada.' }, 400);
    return json({
      image: { path: paths.storagePath, signedUrl: `https://storage.test/${paths.storagePath}` },
      thumb: { path: paths.thumbPath, signedUrl: `https://storage.test/${paths.thumbPath}` },
    });
  }
  if (url.pathname === '/api/diario/commands') {
    const workId = url.searchParams.get('workId')!;
    const server = serverOf(workId);
    const command = body as unknown as DailyReportCommand;
    calls.push(`comando ${command.type}`);
    // O comando já saiu do aparelho e ainda não foi respondido.
    hooks.beforeCommand?.();
    if (command.type === 'save_report' && server.report?.id === command.id && command.baseVersion !== server.report.version)
      return json({ error: 'Outra pessoa gravou este diário antes de você. Recarregue para ver a versão atual.' }, 409);
    try {
      const ctx = { actorId: 'u1', now: `${TODAY}T12:00:00.000Z`, today: TODAY, newId: () => crypto.randomUUID() };
      const mutation = planDailyReportCommand({ report: server.report, photos: server.photos, localIds: ['l1'] }, command, ctx, workId);
      if (mutation.saveReport) server.report = mutation.saveReport;
      const { insertPhoto, updatePhoto, deletePhotoId } = mutation;
      if (insertPhoto) {
        if (!storage.has(`/${insertPhoto.storagePath}`) || !storage.has(`/${insertPhoto.thumbPath}`))
          return json({ error: 'Os arquivos da foto não chegaram ao servidor. Envie a foto de novo.' }, 409);
        server.photos.push(insertPhoto);
      }
      if (updatePhoto) server.photos = server.photos.map(photo => (photo.id === updatePhoto.id ? updatePhoto : photo));
      if (deletePhotoId) server.photos = server.photos.filter(photo => photo.id !== deletePhotoId);
      const photo = insertPhoto ?? updatePhoto;
      // O servidor gravou e a resposta se perdeu no caminho (o sinal caiu).
      if (hooks.loseResponse) {
        hooks.loseResponse = false;
        throw LOST;
      }
      return json({
        ...(mutation.saveReport && { report: mutation.saveReport, crews: [] }),
        ...(photo && { photo: { ...photo, url: null, thumbUrl: null } }),
        ...(deletePhotoId && { deletedPhotoId: deletePhotoId }),
      });
    } catch (error) {
      if (error === LOST) throw error;
      return json({ error: (error as Error).message }, 400);
    }
  }
  return json({ error: `rota não simulada: ${method} ${url.pathname}` }, 500);
};

/* ---------- apoio ---------- */

const report = (workId: string, over: Partial<DailyReport> = {}): DailyReport => ({
  ...emptyDailyContent(),
  id: crypto.randomUUID(),
  workId,
  date: TODAY,
  status: 'draft',
  siengeBuildingId: null,
  siengeId: null,
  sentAt: null,
  sentBy: null,
  lastError: '',
  version: 3,
  createdBy: 'u1',
  createdAt: `${TODAY}T10:00:00.000Z`,
  updatedBy: 'u1',
  updatedAt: `${TODAY}T10:00:00.000Z`,
  ...over,
});
const files = () => ({ image: new Blob(['imagem']), thumb: new Blob(['miniatura']) });
const NO_FIELDS = { description: '', localId: null, showInReports: true };
const queueOf = (workId: string) => peekDiaryStore().queue.filter(queued => queued.workId === workId);
const photoOps = (workId: string) => queueOf(workId).flatMap(queued => (queued.operation.kind === 'photo' ? [queued.operation] : []));
const saveOps = (workId: string) => queueOf(workId).flatMap(queued => (queued.operation.kind === 'save' ? [queued.operation] : []));
const count = (call: string, from = 0) => calls.slice(from).filter(item => item === call).length;
const task = (id: string, description: string): DailyTask => ({
  id,
  description,
  quantity: null,
  unit: '',
  localId: null,
  notes: '',
  commitmentId: null,
});
/** Outra pessoa grava no servidor, por fora deste aparelho. */
const otherSaves = (workId: string, change: Partial<DailyContent>) => {
  const server = serverOf(workId);
  server.report = { ...server.report!, ...change, version: server.report!.version + 1, updatedBy: 'u2' };
};
const viewOf = (workId: string) => localDay(diaryDayOf(peekDiaryStore(), workId, TODAY)!, peekDiaryStore().queue, 'novo');

/* ---------- a foto sobe antes da descrição ---------- */

test('foto sem descrição: o arquivo sobe na hora, o registro espera a descrição e o arquivo não sobe duas vezes', async () => {
  const work = 'obra-foto';
  const stored = report(work);
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);

  await addPhoto(work, TODAY, stored.id, { content: emptyDailyContent() }, 'foto-1', files(), NO_FIELDS);
  const first = await synchronize();
  assert.equal(first.error, null);
  const paths = dailyPhotoPaths(work, stored.id, 'foto-1');
  assert.equal(storage.has(`/${paths.storagePath}`) && storage.has(`/${paths.thumbPath}`), true, 'os dois arquivos já estão no servidor');
  assert.equal(count('comando add_photo'), 0, 'sem descrição, nada é registrado no diário');
  assert.equal(serverOf(work).photos.length, 0);
  assert.equal(photoOps(work)[0].uploaded, true);
  assert.notEqual(await readImage('foto-1'), null, 'o arquivo continua no aparelho até o registro ser aceito');
  const held = viewOf(work).photos[0];
  assert.deepEqual([held.local, held.held, held.uploaded], [true, true, true]);

  // Outra rodada sem descrição: não tenta subir de novo.
  const puts = count('PUT /' + paths.storagePath);
  await synchronize();
  assert.equal(count('PUT /' + paths.storagePath), puts);

  // A descrição chega: só o registro vai.
  changePhoto(work, TODAY, 'foto-1', { description: 'Laje do 7º', localId: 'l1', showInReports: true });
  const second = await synchronize();
  assert.deepEqual([second.error, second.refused], [null, 0]);
  assert.equal(count('PUT /' + paths.storagePath), puts, 'o arquivo não sobe de novo');
  assert.equal(serverOf(work).photos[0].description, 'Laje do 7º');
  assert.equal(serverOf(work).photos[0].localId, 'l1');
  assert.equal(queueOf(work).length, 0);
  assert.equal(await readImage('foto-1'), null, 'registrada, sai do aparelho');
  const done = viewOf(work).photos[0];
  assert.deepEqual([done.id, done.local], ['foto-1', false]);
});

test('diário novo: o rascunho sobe primeiro e, na mesma rodada, o arquivo da foto sem descrição', async () => {
  const work = 'obra-nova';
  await refreshDay(work, TODAY);
  const reportId = crypto.randomUUID();
  await addPhoto(work, TODAY, reportId, { content: emptyDailyContent() }, 'foto-2', files(), NO_FIELDS);
  const result = await synchronize();
  assert.equal(result.error, null);
  assert.equal(serverOf(work).report?.id, reportId, 'o diário foi criado');
  assert.equal(storage.has(`/${dailyPhotoPaths(work, reportId, 'foto-2').storagePath}`), true);
  assert.equal(photoOps(work)[0].uploaded, true);
  assert.equal(serverOf(work).photos.length, 0);
});

test('foto com descrição desde o começo segue como sempre: arquivo e registro na mesma rodada', async () => {
  const work = 'obra-direta';
  const stored = report(work);
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);
  await addPhoto(work, TODAY, stored.id, { content: emptyDailyContent() }, 'foto-3', files(), { ...NO_FIELDS, description: 'Fachada' });
  const result = await synchronize();
  assert.deepEqual([result.error, result.sent], [null, 1]);
  assert.equal(serverOf(work).photos[0].description, 'Fachada');
  assert.equal(queueOf(work).length, 0);
});

test('foto excluída depois de o arquivo subir: o arquivo sai do servidor', async () => {
  const work = 'obra-exclui';
  const stored = report(work);
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);
  await addPhoto(work, TODAY, stored.id, { content: emptyDailyContent() }, 'foto-4', files(), NO_FIELDS);
  await synchronize();
  const path = `/${dailyPhotoPaths(work, stored.id, 'foto-4').storagePath}`;
  assert.equal(storage.has(path), true);
  deletePhoto(work, TODAY, 'foto-4');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(storage.has(path), false);
  assert.equal(queueOf(work).length, 0, 'nada fica na fila: a foto nunca foi registrada');
  assert.equal(await readImage('foto-4'), null);
});

test('o servidor diz que o arquivo não chegou: a recusa aparece na foto e "Tentar de novo" sobe o arquivo outra vez', async () => {
  const work = 'obra-sumiu';
  const stored = report(work);
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);
  await addPhoto(work, TODAY, stored.id, { content: emptyDailyContent() }, 'foto-5', files(), NO_FIELDS);
  await synchronize();
  const paths = dailyPhotoPaths(work, stored.id, 'foto-5');
  // O arquivo some do Storage (limpeza do servidor, por exemplo).
  storage.delete(`/${paths.storagePath}`);
  storage.delete(`/${paths.thumbPath}`);
  changePhoto(work, TODAY, 'foto-5', { description: 'Laje', localId: null, showInReports: true });
  const refused = await synchronize();
  assert.equal(refused.refused, 1);
  const [queued] = queueOf(work);
  assert.match(queued.error ?? '', /não chegaram ao servidor/);
  assert.equal(photoOps(work)[0].uploaded, undefined, 'a marca de arquivo enviado sai');
  assert.notEqual(await readImage('foto-5'), null, 'e o arquivo ainda está no aparelho');
  retryQueued(queued.id);
  const again = await synchronize();
  assert.deepEqual([again.error, again.refused], [null, 0]);
  assert.equal(serverOf(work).photos[0].id, 'foto-5');
  assert.equal(queueOf(work).length, 0);
});

/* ---------- conflito ---------- */

test('conflito, "Trazer de volta o que escrevi": o que só a pessoa mudou volta e é gravado sobre a versão nova', async () => {
  const work = 'obra-conflito';
  const stored = report(work, { tasks: [task('t1', 'Alvenaria')] });
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);

  // Ela escreve as observações e acrescenta uma atividade; antes de subir, outra pessoa lança o pluviométrico.
  const mine: DailyContent = {
    ...emptyDailyContent(),
    tasks: [task('t1', 'Alvenaria'), task('t2', 'Concretagem')],
    notes: 'Chuva às 15h.',
  };
  saveDraft(work, TODAY, stored.id, mine);
  otherSaves(work, { rainfall: 8 });
  const conflicted = await synchronize();
  assert.equal(conflicted.refused, 1);
  const conflict = viewOf(work).conflict;
  assert.equal(conflict?.conflict, true);
  assert.equal(conflict?.conflictBase?.notes, '', 'a base é o diário como o aparelho o tinha lido');
  assert.equal(serverOf(work).report?.notes, '', 'nada foi gravado por cima da outra pessoa');

  const result = await recoverAfterConflict(work, TODAY, stored.id);
  assert.deepEqual(
    result.applied.map(item => item.key),
    ['task:t2', 'notes'],
  );
  assert.equal(result.pending, 0);
  assert.equal(recoveredOf(peekDiaryStore(), work, TODAY).length, 0, 'sem ponto a decidir, nada fica guardado');
  const view = viewOf(work);
  assert.equal(view.conflict, null);
  assert.deepEqual([view.content.notes, view.content.rainfall, view.content.tasks.length], ['Chuva às 15h.', 8, 2]);
  assert.equal(view.baseVersion, 4, 'o rascunho novo se apoia na versão que acabou de chegar');

  const saved = await synchronize();
  assert.deepEqual([saved.error, saved.refused], [null, 0]);
  const final = serverOf(work).report!;
  assert.deepEqual([final.version, final.notes, final.rainfall, final.tasks.map(item => item.id)], [5, 'Chuva às 15h.', 8, ['t1', 't2']]);
  assert.equal(queueOf(work).length, 0);
});

test('conflito no mesmo campo: fica o que está gravado, e o texto dela é guardado no aparelho para decidir', async () => {
  const work = 'obra-colisao';
  const stored = report(work, { notes: 'Dia normal.' });
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);
  saveDraft(work, TODAY, stored.id, { ...emptyDailyContent(), notes: 'Dia normal. Faltou energia às 10h.' });
  otherSaves(work, { notes: 'Dia normal. Visita da fiscalização.' });
  await synchronize();

  const result = await recoverAfterConflict(work, TODAY, stored.id);
  assert.deepEqual([result.applied.length, result.pending], [0, 1]);
  assert.equal(queueOf(work).length, 0, 'nada sobe sozinho');
  assert.equal(viewOf(work).content.notes, 'Dia normal. Visita da fiscalização.');
  const [draft] = recoveredOf(peekDiaryStore(), work, TODAY);
  assert.equal(draft.mine.notes, 'Dia normal. Faltou energia às 10h.');
  assert.deepEqual(draft.pending, ['notes']);
  // Gravado no aparelho, não só na memória: fechar a tela não perde o texto.
  assert.deepEqual((device.get(`recuperado:${work}:${TODAY}`) as { pending: string[] }[])[0].pending, ['notes']);
  const [item] = recoveredItems(draft, viewOf(work).content, LOCALS);
  assert.equal(item.mine, 'Dia normal. Faltou energia às 10h.');

  // A pessoa decide o ponto: ele sai da lista e do aparelho.
  settleRecovered(work, TODAY, draft.id, 'notes');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(recoveredOf(peekDiaryStore(), work, TODAY).length, 0);
  assert.equal(device.has(`recuperado:${work}:${TODAY}`), false);
  assert.equal(serverOf(work).report?.notes, 'Dia normal. Visita da fiscalização.');
});

test('conflito, "Recarregar e descartar": continua como era, fica só o que está no servidor', async () => {
  const work = 'obra-descarta';
  const stored = report(work);
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);
  saveDraft(work, TODAY, stored.id, { ...emptyDailyContent(), notes: 'meu texto' });
  otherSaves(work, { notes: 'texto dela' });
  await synchronize();
  await reloadAfterConflict(work, TODAY, stored.id);
  assert.equal(queueOf(work).length, 0);
  assert.equal(viewOf(work).content.notes, 'texto dela');
  assert.equal(recoveredOf(peekDiaryStore(), work, TODAY).length, 0);
});

/* ---------- a versão em que o rascunho se apoia (23/12/2026) ---------- */

const notes = (text: string): DailyContent => ({ ...emptyDailyContent(), notes: text });

test('leitura do servidor com rascunho na fila: a alteração seguinte não grava por cima do que a outra pessoa fez', async () => {
  const work = 'obra-base';
  const stored = report(work);
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);

  // Ela digita. Antes de a fila subir, outra pessoa lança o pluviométrico, e uma leitura do servidor chega neste
  // aparelho (o sinal voltou, ou o dia foi reaberto). O formulário dela continua com o que ela tinha.
  saveDraft(work, TODAY, stored.id, notes('Chuva'));
  otherSaves(work, { rainfall: 8 });
  await refreshDay(work, TODAY);
  assert.equal(diaryDayOf(peekDiaryStore(), work, TODAY)?.report?.version, 4, 'o dia guardado já é a versão da outra pessoa');
  saveDraft(work, TODAY, stored.id, notes('Chuva às 15h.'));

  const result = await synchronize();
  // Antes da correção o rascunho passava a se apoiar na versão 4 e era aceito: o pluviométrico da outra pessoa sumia.
  assert.deepEqual([serverOf(work).report?.version, serverOf(work).report?.rainfall], [4, 8], 'nada foi gravado por cima');
  assert.equal(result.refused, 1);
  assert.equal(viewOf(work).conflict?.conflict, true, 'a tela mostra o conflito e trava');

  // E o texto dela não se perde: "Trazer de volta o que escrevi" o guarda para ela decidir.
  const back = await recoverAfterConflict(work, TODAY, stored.id);
  assert.deepEqual([back.applied.length, back.pending], [0, 1]);
  assert.equal(recoveredOf(peekDiaryStore(), work, TODAY)[0].mine.notes, 'Chuva às 15h.');
  assert.equal(serverOf(work).report?.rainfall, 8);
});

test('uma pessoa só, digitando com o envio no ar e logo depois da resposta: nenhum conflito falso', async () => {
  const work = 'obra-digitando';
  const stored = report(work);
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);

  saveDraft(work, TODAY, stored.id, notes('a'));
  // Uma tecla com o envio no ar…
  hooks.beforeCommand = () => {
    hooks.beforeCommand = null;
    saveDraft(work, TODAY, stored.id, notes('ab'));
  };
  // …e outra no instante em que a resposta já subiu a versão do dia e a fila ainda não foi acertada.
  hooks.devicePut = key => {
    if (key !== `dia:${work}:${TODAY}` || diaryDayOf(peekDiaryStore(), work, TODAY)?.report?.version !== 4) return;
    hooks.devicePut = null;
    saveDraft(work, TODAY, stored.id, notes('abc'));
  };
  const first = await synchronize();
  assert.equal(hooks.devicePut, null, 'a tecla depois da resposta aconteceu');
  assert.deepEqual([first.error, first.refused], [null, 0]);
  assert.deepEqual([serverOf(work).report?.version, serverOf(work).report?.notes], [4, 'a']);
  assert.deepEqual([saveOps(work)[0].baseVersion, saveOps(work)[0].content.notes], [4, 'abc'], 'o rascunho segue apoiado na versão nova');

  const second = await synchronize();
  assert.deepEqual([second.error, second.refused], [null, 0]);
  assert.deepEqual([serverOf(work).report?.version, serverOf(work).report?.notes], [5, 'abc']);
  assert.equal(queueOf(work).length, 0);
  assert.equal(viewOf(work).conflict, null);

  // Fila vazia: a alteração seguinte se apoia na versão do dia, como sempre.
  saveDraft(work, TODAY, stored.id, notes('abcd'));
  assert.equal(saveOps(work)[0].baseVersion, 5);
  assert.deepEqual([(await synchronize()).refused, serverOf(work).report?.notes], [0, 'abcd']);
});

test('resposta perdida e leitura do servidor em seguida: o rascunho passa para a versão nova, sem conflito falso', async () => {
  const work = 'obra-perdida';
  const stored = report(work);
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);

  // O servidor gravou, mas a resposta não chegou: o rascunho continua na fila, apoiado na versão 3.
  saveDraft(work, TODAY, stored.id, notes('Chuva'));
  hooks.loseResponse = true;
  const lost = await synchronize();
  assert.notEqual(lost.error, null);
  assert.deepEqual([serverOf(work).report?.version, saveOps(work)[0].baseVersion], [4, 3]);

  // A leitura traz a versão 4, que é a gravação dela mesma. A alteração seguinte se apoia nela.
  await refreshDay(work, TODAY);
  saveDraft(work, TODAY, stored.id, notes('Chuva às 15h.'));
  assert.equal(saveOps(work)[0].baseVersion, 4);
  const result = await synchronize();
  assert.deepEqual([result.error, result.refused], [null, 0]);
  assert.deepEqual([serverOf(work).report?.version, serverOf(work).report?.notes], [5, 'Chuva às 15h.']);
  assert.equal(viewOf(work).conflict, null);
});

test('resposta perdida e a pessoa segue escrevendo: a versão nova é a gravação dela mesma, e não vira conflito', async () => {
  const work = 'obra-eco';
  const stored = report(work);
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);

  saveDraft(work, TODAY, stored.id, notes('Chuva'));
  hooks.loseResponse = true;
  assert.notEqual((await synchronize()).error, null);
  assert.equal(serverOf(work).report?.version, 4, 'o servidor gravou, só a resposta não chegou');

  // Ela continua escrevendo, sem saber. O aparelho ainda tem o dia na versão 3.
  saveDraft(work, TODAY, stored.id, notes('Chuva às 15h.'));
  assert.equal(saveOps(work)[0].baseVersion, 3);
  const result = await synchronize();
  // Até 23/12/2026 isto parava em "Outra pessoa gravou este diário antes de você", e a outra pessoa era ela.
  assert.deepEqual([result.error, result.refused], [null, 0]);
  assert.deepEqual([serverOf(work).report?.version, serverOf(work).report?.notes], [5, 'Chuva às 15h.']);
  assert.equal(queueOf(work).length, 0);
  assert.equal(viewOf(work).conflict, null);
});

test('resposta perdida e, depois, outra pessoa grava: continua sendo conflito, e nada dela é apagado', async () => {
  const work = 'obra-eco-outra';
  const stored = report(work);
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);

  saveDraft(work, TODAY, stored.id, notes('Chuva'));
  hooks.loseResponse = true;
  await synchronize();
  otherSaves(work, { rainfall: 8 });

  saveDraft(work, TODAY, stored.id, notes('Chuva às 15h.'));
  const result = await synchronize();
  assert.equal(result.refused, 1);
  assert.deepEqual(
    [serverOf(work).report?.version, serverOf(work).report?.rainfall, serverOf(work).report?.notes],
    [5, 8, 'Chuva'],
    'o servidor fica como a outra pessoa deixou',
  );
  assert.equal(viewOf(work).conflict?.conflict, true);
});

test('conflito recusado enquanto ela digitava: a alteração seguinte não passa por cima, o conflito aparece', async () => {
  const work = 'obra-digitando-conflito';
  const stored = report(work);
  serverOf(work).report = stored;
  await refreshDay(work, TODAY);

  // A outra pessoa gravou e este aparelho ainda não sabe. A recusa chega com ela digitando: como a operação mudou no
  // meio, a recusa era da versão antiga e não fica marcada, mas o dia guardado já passou para a versão nova.
  otherSaves(work, { rainfall: 8 });
  saveDraft(work, TODAY, stored.id, notes('a'));
  hooks.beforeCommand = () => {
    hooks.beforeCommand = null;
    saveDraft(work, TODAY, stored.id, notes('ab'));
  };
  await synchronize();
  assert.equal(diaryDayOf(peekDiaryStore(), work, TODAY)?.report?.version, 4);
  assert.equal(viewOf(work).conflict, null, 'a recusa da versão antiga não fica');

  // Antes da correção, esta tecla passava a se apoiar na versão 4 e o envio seguinte apagava o pluviométrico.
  saveDraft(work, TODAY, stored.id, notes('abc'));
  const result = await synchronize();
  assert.equal(result.refused, 1);
  assert.deepEqual([serverOf(work).report?.version, serverOf(work).report?.rainfall, serverOf(work).report?.notes], [4, 8, '']);
  assert.equal(viewOf(work).conflict?.conflict, true);
});
