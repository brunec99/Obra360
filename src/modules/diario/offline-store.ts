'use client';
import { useSyncExternalStore } from 'react';
import { dailyContentOf, emptyDailyContent, type DailyCommandResult, type DailyContent, type DailyPhotoView } from '@/domain/daily-report';
import {
  errorMessage,
  fetchDiary,
  fetchDiaryWorks,
  isConflict,
  isRefusal,
  sendDiaryCommand,
  SessionExpiredError,
  uploadDiaryPhoto,
  type DiaryUploadKey,
  type DiaryWork,
} from './api';
import {
  alreadyApplied,
  applyResult,
  conflictBaseOf,
  dayFromPackage,
  dayFromResponse,
  discardOperation,
  draftBaseVersion,
  editPhoto,
  isOwnEarlierSave,
  isStaleDraftRefusal,
  markError,
  markUnconfirmed,
  markUploaded,
  mergeConflict,
  operationCommand,
  packageFromDay,
  putCommand,
  putPhoto,
  putSave,
  rebaseSave,
  removePhoto,
  resolveConflict,
  retryOperation,
  sameAsServer,
  sendable,
  settle,
  uploadable,
  type ConflictItem,
  type DiaryDay,
  type DiaryPackage,
  type DiarySideCommand,
  type PhotoFields,
  type QueuedOperation,
  type RecoveredDraft,
} from './diary-model';

/** Armazenamento do Diário de Obra no aparelho, no desenho do modo de campo da terminalidade
 * (`terminalidade/offline-store.ts`): o dono do rascunho é o aparelho. No canteiro não há sinal, e perder o
 * que foi preenchido ou uma foto tirada é o único erro que esta tela não pode cometer. Tudo vai para o
 * IndexedDB na hora, e a fila sobe quando houver rede.
 *
 * Diferença para a terminalidade: a fila e os dias abertos ficam também em memória, e a tela lê dali
 * (`useDiaryStore`). A pessoa digita enquanto um envio está no ar; com a memória como fonte da sessão, a
 * volta do envio nunca apaga uma letra digitada no meio do caminho. O IndexedDB é a durabilidade. */

const DB_NAME = 'obra360-diario';
const STORE = 'estado';
const KEY_WORKS = 'obras';
const KEY_QUEUE = 'fila';
const dayKey = (workId: string, date: string) => `dia:${workId}:${date}`;
const packageKey = (workId: string) => `apoio:${workId}`;
const photoKey = (photoId: string) => `foto:${photoId}`;
const thumbKey = (photoId: string) => `miniatura:${photoId}`;
/** A versão da pessoa guardada depois de um conflito (22/12/2026). Chave nova: quem abre com a versão anterior da
 * tela não a conhece e não a lê. */
const recoveredKey = (workId: string, date: string) => `recuperado:${workId}:${date}`;

export interface StoredWorks {
  works: DiaryWork[];
  savedAt: string;
}
export interface StoredPhoto {
  image: Blob;
  thumb: Blob;
}

const available = () => typeof window !== 'undefined' && 'indexedDB' in window;
let connection: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return connection;
}
async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest): Promise<T | null> {
  if (!available()) return null;
  const db = await open();
  return new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = fn(tx.objectStore(STORE));
    request.onsuccess = () => resolve((request.result as T) ?? null);
    request.onerror = () => reject(request.error);
  });
}
/** Leitura que nunca derruba a tela: sem IndexedDB (aba anônima, por exemplo) é como não ter nada guardado. */
const read = <T>(key: string) => run<T>('readonly', store => store.get(key)).catch(() => null);
const write = async (key: string, value: unknown) => {
  await run('readwrite', store => store.put(value, key));
};
const remove = async (key: string) => {
  await run('readwrite', store => store.delete(key)).catch(() => undefined);
};

/* ---------- estado em memória ---------- */

export interface DiaryStoreState {
  /** A fila já foi lida do aparelho. */
  ready: boolean;
  queue: QueuedOperation[];
  /** Dias abertos nesta sessão, por `dia:obra:data`. */
  days: Record<string, DiaryDay>;
  syncing: boolean;
  sessionExpired: boolean;
  /** O aparelho não conseguiu gravar (armazenamento cheio ou bloqueado): o que está na tela só vale enquanto ela estiver aberta. */
  storageFailed: boolean;
  /** O que a pessoa tinha escrito num conflito e ainda espera a decisão dela, por `dia:obra:data` (22/12/2026). */
  recovered: Record<string, RecoveredDraft[]>;
}
let state: DiaryStoreState = {
  ready: false,
  queue: [],
  days: {},
  syncing: false,
  sessionExpired: false,
  storageFailed: false,
  recovered: {},
};
const listeners = new Set<() => void>();
function set(patch: Partial<DiaryStoreState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const SERVER_STATE = state;
export const useDiaryStore = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => SERVER_STATE,
  );
export const diaryDayOf = (store: DiaryStoreState, workId: string, date: string): DiaryDay | undefined => store.days[dayKey(workId, date)];
/** O estado de agora, para quem lê fora do React (os testes de tests/diary-offline-store.test.ts). */
export const peekDiaryStore = (): DiaryStoreState => state;

/** Gravações em fila única, sempre com o valor mais novo: duas alterações seguidas nunca gravam fora de ordem. */
let writes: Promise<void> = Promise.resolve();
function persistQueue() {
  writes = writes
    .then(() => write(KEY_QUEUE, state.queue))
    .then(
      () => undefined,
      () => set({ storageFailed: true }),
    );
  return writes;
}
function mutateQueue(change: (queue: QueuedOperation[]) => QueuedOperation[]) {
  set({ queue: change(state.queue) });
  void persistQueue();
}
const newIds = () => ({ id: crypto.randomUUID(), now: new Date().toISOString() });

let loading: Promise<void> | null = null;
/** Lê a fila do aparelho, uma vez por sessão. */
export function initDiaryStore(): Promise<void> {
  loading ??= (async () => {
    const queue = (await read<QueuedOperation[]>(KEY_QUEUE)) ?? [];
    const early = state.queue;
    set({ ready: true, queue: [...queue, ...early] });
    if (early.length) void persistQueue();
  })();
  return loading;
}

/* ---------- dias e pacote de apoio ---------- */

async function storeDay(day: DiaryDay) {
  set({ days: { ...state.days, [dayKey(day.workId, day.date)]: day } });
  if (day.fromPackage) return;
  try {
    await write(dayKey(day.workId, day.date), day);
    await write(packageKey(day.workId), packageFromDay(day, await read<DiaryPackage>(packageKey(day.workId))));
  } catch {
    set({ storageFailed: true });
  }
}

/** O dia como está no aparelho: a última leitura dele, ou um dia em branco montado com as listas da obra
 * (pacote de apoio) quando a data nunca foi lida. Nulo se o aparelho ainda não conhece a obra. */
export async function readLocalDay(workId: string, date: string, today: string): Promise<DiaryDay | null> {
  const known = state.days[dayKey(workId, date)];
  if (known) return known;
  const stored = await read<DiaryDay>(dayKey(workId, date));
  const pkg = stored ? null : await read<DiaryPackage>(packageKey(workId));
  const day = stored ?? (pkg ? dayFromPackage(pkg, date, today) : null);
  // Uma leitura do servidor pode ter chegado enquanto esta consultava o aparelho: ela vence.
  if (day && !state.days[dayKey(workId, date)]) set({ days: { ...state.days, [dayKey(workId, date)]: day } });
  return state.days[dayKey(workId, date)] ?? null;
}

/** Quantas respostas de comando cada dia já recebeu nesta sessão (ver `refreshDay`). */
const patches = new Map<string, number>();
const freshIds = new Map<string, string>();
/** O id que o diário de um dia terá se ainda não existe: escolhido no aparelho, o mesmo enquanto a sessão durar. */
export function freshReportId(workId: string, date: string): string {
  // Na renderização do servidor não há rascunho: nada a guardar entre pedidos.
  if (typeof window === 'undefined') return '';
  const key = dayKey(workId, date);
  let id = freshIds.get(key);
  if (!id) freshIds.set(key, (id = crypto.randomUUID()));
  return id;
}

/** Até quantas miniaturas guardar por leitura, para as fotos aparecerem sem sinal (as URLs assinadas vencem em 1 h). */
const MAX_CACHED_THUMBS = 30;
async function cacheThumbs(photos: readonly DailyPhotoView[]) {
  for (const photo of photos.slice(0, MAX_CACHED_THUMBS)) {
    if (!photo.thumbUrl || (await read<Blob>(thumbKey(photo.id)))) continue;
    try {
      const res = await fetch(photo.thumbUrl);
      if (res.ok) await write(thumbKey(photo.id), await res.blob());
    } catch {
      // Sem a miniatura o diário abre igual; a foto só aparece com sinal.
    }
  }
}

/** Lê o dia no servidor (precisa de rede) e guarda no aparelho. Devolve falso quando o diário não existe
 * neste banco (falta a migração). Lança o erro de rede, de sessão ou do servidor. */
export async function refreshDay(workId: string, date: string): Promise<boolean> {
  const key = dayKey(workId, date);
  const seen = patches.get(key) ?? 0;
  try {
    const response = await fetchDiary(workId, date);
    if (!response.available) return false;
    // Um comando respondeu enquanto esta leitura estava no ar: ela pode ser mais velha que ele, e não entra.
    if ((patches.get(key) ?? 0) !== seen && state.days[key]) return true;
    const day = dayFromResponse(workId, response);
    await storeDay(day);
    set({ sessionExpired: false });
    void cacheThumbs(day.photos);
    return true;
  } catch (error) {
    if (error instanceof SessionExpiredError) set({ sessionExpired: true });
    throw error;
  }
}

/** Aplica a resposta de um comando (ou do envio ao Sienge) sobre o dia guardado, esteja ele aberto ou não. */
export async function patchDay(workId: string, date: string, result: DailyCommandResult & { photos?: DailyPhotoView[] }): Promise<void> {
  const day = state.days[dayKey(workId, date)] ?? (await read<DiaryDay>(dayKey(workId, date)));
  if (!day) return;
  patches.set(dayKey(workId, date), (patches.get(dayKey(workId, date)) ?? 0) + 1);
  await storeDay(applyResult(day, result));
}

/* ---------- alterações (vão para a fila) ---------- */

/** Grava o rascunho do dia no aparelho. A mão de obra não entra (04/12/2026): vem da lista de presença do Histograma. */
export function saveDraft(workId: string, date: string, reportId: string, content: DailyContent) {
  // Com rascunho na fila, a base é a dele, e não a do dia que uma leitura do servidor acabou de trazer (23/12/2026).
  const baseVersion = draftBaseVersion(state.queue, workId, reportId, state.days[dayKey(workId, date)]?.report);
  mutateQueue(queue => putSave(queue, workId, { kind: 'save', reportId, date, baseVersion, content }, newIds()));
}

/** Guarda uma foto no aparelho e a põe na fila. Os arquivos são gravados antes do registro, para nunca
 * existir registro sem arquivo. `draft` é o rascunho atual: se o diário ainda não existe no servidor nem na
 * fila, ele entra antes da foto (a foto depende do diário). Lança se o aparelho não consegue guardar. */
export async function addPhoto(
  workId: string,
  date: string,
  reportId: string,
  draft: { content: DailyContent },
  photoId: string,
  files: StoredPhoto,
  fields: PhotoFields,
): Promise<void> {
  try {
    await write(photoKey(photoId), files);
  } catch {
    throw new Error('O aparelho não conseguiu guardar a foto. Libere espaço e tente de novo.');
  }
  const exists = state.days[dayKey(workId, date)]?.report != null;
  const hasSave = state.queue.some(queued => queued.operation.kind === 'save' && queued.operation.reportId === reportId);
  if (!exists && !hasSave) saveDraft(workId, date, reportId, draft.content);
  mutateQueue(queue => putPhoto(queue, workId, { kind: 'photo', reportId, date, photoId, ...fields }, newIds()));
}

export function changePhoto(workId: string, date: string, photoId: string, fields: PhotoFields) {
  mutateQueue(queue => editPhoto(queue, workId, date, photoId, fields, newIds()));
}
export function deletePhoto(workId: string, date: string, photoId: string) {
  const local = state.queue.find(queued => queued.operation.kind === 'photo' && queued.operation.photoId === photoId);
  mutateQueue(queue => removePhoto(queue, workId, date, photoId, newIds()));
  if (!local) return;
  void remove(photoKey(photoId));
  discardUploadOf(local);
}
export function queueCommand(workId: string, date: string, command: DiarySideCommand) {
  mutateQueue(queue => putCommand(queue, workId, date, command, newIds()));
}
export function retryQueued(id: string) {
  mutateQueue(queue => retryOperation(queue, id));
}
/** Descarta de propósito uma alteração recusada (e os arquivos das fotos que saem com ela). */
export function discardQueued(id: string) {
  const before = state.queue;
  mutateQueue(queue => discardOperation(queue, id));
  const kept = new Set(state.queue.map(queued => queued.id));
  for (const queued of before)
    if (!kept.has(queued.id) && queued.operation.kind === 'photo') {
      void remove(photoKey(queued.operation.photoId));
      discardUploadOf(queued);
    }
}

/** Foto que sai da fila sem nunca ter sido registrada: se o arquivo já tinha subido (22/12/2026), pede ao servidor
 * para apagá-lo. A rota só apaga arquivo de foto sem registro. É o melhor esforço: sem sinal o arquivo fica no
 * servidor, sem aparecer em diário nenhum (a foto continua fora do diário, que é o que a pessoa pediu). */
function discardUploadOf(queued: QueuedOperation) {
  const { operation } = queued;
  if (operation.kind !== 'photo' || !operation.uploaded) return;
  const key: DiaryUploadKey = { workId: queued.workId, reportId: operation.reportId, photoId: operation.photoId };
  void fetch('/api/diario/upload-url', {
    method: 'DELETE',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(key),
  }).catch(() => undefined);
}
/** Conflito: fica o que está no servidor. O rascunho local sai; as fotos que esperavam por ele seguem. */
export async function reloadAfterConflict(workId: string, date: string, reportId: string): Promise<void> {
  await refreshDay(workId, date);
  const server = state.days[dayKey(workId, date)]?.report?.id ?? null;
  mutateQueue(queue => resolveConflict(queue, reportId, server));
}

/* ---------- conflito: trazer de volta o que a pessoa escreveu (22/12/2026) ---------- */

function storeRecovered(workId: string, date: string, drafts: RecoveredDraft[]): Promise<void> {
  const key = dayKey(workId, date);
  const { [key]: _old, ...others } = state.recovered;
  void _old;
  set({ recovered: drafts.length ? { ...others, [key]: drafts } : others });
  const stored = drafts.length ? write(recoveredKey(workId, date), drafts) : remove(recoveredKey(workId, date));
  return stored.catch(() => set({ storageFailed: true }));
}

const recoveredRead = new Set<string>();
/** Lê do aparelho o que ficou esperando a decisão da pessoa neste dia (uma vez por sessão e por dia). */
export async function readRecovered(workId: string, date: string): Promise<void> {
  const key = dayKey(workId, date);
  if (recoveredRead.has(key)) return;
  recoveredRead.add(key);
  const stored = await read<RecoveredDraft[]>(recoveredKey(workId, date));
  // Um conflito resolvido nesta sessão, enquanto a leitura estava no ar, vale mais que o guardado.
  if (Array.isArray(stored) && stored.length && !state.recovered[key]) set({ recovered: { ...state.recovered, [key]: stored } });
}
/** Sempre a mesma lista vazia: quem lê num `useMemo` não recalcula a cada renderização. */
const NO_RECOVERED: RecoveredDraft[] = [];
export const recoveredOf = (store: DiaryStoreState, workId: string, date: string): RecoveredDraft[] =>
  store.recovered[dayKey(workId, date)] ?? NO_RECOVERED;

export interface RecoverResult {
  /** O que voltou sozinho para o diário (só a pessoa tinha mexido). */
  applied: ConflictItem[];
  /** Quantos pontos ficaram para ela decidir (as duas pessoas mexeram, ou ela tinha excluído). */
  pending: number;
}

/** Conflito, "Trazer de volta o que escrevi": lê a versão gravada, reaplica por cima só o que apenas a pessoa mudou
 * (vira o rascunho novo, apoiado na versão que acabou de chegar) e guarda a versão dela para os pontos em que as duas
 * mexeram: nesses fica o que está gravado, e a tela mostra o dela para ela decidir. Nada do que a outra pessoa gravou é
 * trocado aqui. Se a leitura falha (sem sinal), lança e nada muda: o conflito continua como estava. */
export async function recoverAfterConflict(workId: string, date: string, reportId: string): Promise<RecoverResult> {
  await refreshDay(workId, date);
  const day = state.days[dayKey(workId, date)];
  const server = day?.report?.id ?? null;
  const queued = state.queue.find(item => item.workId === workId && item.operation.kind === 'save' && item.operation.reportId === reportId);
  if (!day || !queued || queued.operation.kind !== 'save') {
    mutateQueue(queue => resolveConflict(queue, reportId, server));
    return { applied: [], pending: 0 };
  }
  const theirs = day.report ? dailyContentOf(day.report) : emptyDailyContent(day.previous?.shiftTimes);
  const locked = !day.canEdit || day.report?.status === 'sent';
  const plan = mergeConflict(queued.conflictBase ?? null, queued.operation.content, theirs, day.support.locals, locked);
  // A versão dela é gravada no aparelho ANTES de o rascunho sair da fila: em nenhum momento o texto fica só na memória.
  if (plan.pending.length) {
    const draft: RecoveredDraft = {
      id: crypto.randomUUID(),
      workId,
      date,
      mine: queued.operation.content,
      base: queued.conflictBase ?? null,
      pending: plan.pending.map(item => item.key),
      savedAt: new Date().toISOString(),
    };
    await storeRecovered(workId, date, [...recoveredOf(state, workId, date), draft]);
  }
  mutateQueue(queue => {
    const rest = resolveConflict(queue, reportId, server);
    if (!plan.applied.length) return rest;
    const save = {
      kind: 'save' as const,
      reportId: server ?? reportId,
      date,
      baseVersion: day.report?.version ?? null,
      content: plan.content,
    };
    return putSave(rest, workId, save, newIds());
  });
  return { applied: plan.applied, pending: plan.pending.length };
}

/** A pessoa decidiu um ponto (trouxe o dela ou deixou como está): ele sai da lista. Sem ponto nenhum, a versão guardada sai. */
export function settleRecovered(workId: string, date: string, draftId: string, itemKey: string) {
  const drafts = recoveredOf(state, workId, date)
    .map(draft => (draft.id === draftId ? { ...draft, pending: draft.pending.filter(key => key !== itemKey) } : draft))
    .filter(draft => draft.pending.length > 0);
  void storeRecovered(workId, date, drafts);
}
/** "Dispensar": a versão guardada sai do aparelho. */
export function dismissRecovered(workId: string, date: string, draftId: string) {
  void storeRecovered(
    workId,
    date,
    recoveredOf(state, workId, date).filter(draft => draft.id !== draftId),
  );
}

/* ---------- fotos guardadas ---------- */

/** A miniatura de uma foto, se o aparelho a tem (foto ainda na fila, ou já enviada e guardada). */
export async function readThumb(photoId: string): Promise<Blob | null> {
  return (await read<StoredPhoto>(photoKey(photoId)))?.thumb ?? (await read<Blob>(thumbKey(photoId)));
}
/** A imagem inteira de uma foto que ainda está no aparelho. */
export const readImage = async (photoId: string) => (await read<StoredPhoto>(photoKey(photoId)))?.image ?? null;

/* ---------- fila de saída ---------- */

export interface SyncResult {
  sent: number;
  /** Mensagem da falha passageira que interrompeu o envio (sem sinal, servidor fora), ou nulo. */
  error: string | null;
  /** Operações que o servidor recusou nesta rodada. */
  refused: number;
  sessionExpired: boolean;
}

/** Sobe os dois arquivos de uma foto e marca na fila que subiram (22/12/2026). A marca evita subir de novo (o
 * Storage recusa arquivo repetido no mesmo caminho) quando o registro vem depois: a foto que esperava a descrição, ou
 * o registro que falhou por sinal. Os arquivos continuam no aparelho até o registro ser aceito. */
async function uploadFiles(queued: QueuedOperation & { operation: { kind: 'photo' } }): Promise<void> {
  const { reportId, photoId } = queued.operation;
  const files = await read<StoredPhoto>(photoKey(photoId));
  if (!files) throw new LostPhotoError();
  await uploadDiaryPhoto({ workId: queued.workId, reportId, photoId }, files);
  mutateQueue(queue => markUploaded(queue, queued.id, reportId, true));
}

async function sendPhoto(queued: QueuedOperation & { operation: { kind: 'photo' } }): Promise<DailyCommandResult> {
  const { photoId } = queued.operation;
  // O arquivo pode já ter subido antes da descrição: aí falta só o registro.
  if (!queued.operation.uploaded) await uploadFiles(queued);
  // A miniatura fica guardada: a foto continua aparecendo sem sinal depois de enviada.
  const files = await read<StoredPhoto>(photoKey(photoId));
  if (files) await write(thumbKey(photoId), files.thumb).catch(() => undefined);
  const result = await sendDiaryCommand(queued.workId, operationCommand(queued.workId, queued.operation));
  await remove(photoKey(photoId));
  return result;
}
class LostPhotoError extends Error {
  constructor() {
    super('Os arquivos desta foto não estão mais no aparelho. Descarte e tire a foto de novo.');
  }
}

/** Outra pessoa gravou o diário antes: o 409 da gravação ou a recusa da regra com a versão defasada. */
const isStaleDraft = (error: unknown) => isConflict(error) || (isRefusal(error) && isStaleDraftRefusal(error.message));

async function attempt(queued: QueuedOperation): Promise<DailyCommandResult | 'reread'> {
  const { operation } = queued;
  try {
    if (operation.kind === 'photo') return await sendPhoto(queued as Parameters<typeof sendPhoto>[0]);
    return await sendDiaryCommand(queued.workId, operationCommand(queued.workId, operation));
  } catch (error) {
    // "Já foi anexada": uma tentativa anterior subiu e a resposta se perdeu. Conta como enviada.
    if (operation.kind === 'photo' && isRefusal(error) && alreadyApplied(error.message)) {
      await remove(photoKey(operation.photoId));
      return 'reread';
    }
    // Versão defasada no rascunho: antes de mostrar conflito, confere se o que está no servidor já é o que ia ser gravado.
    if (operation.kind === 'save' && isStaleDraft(error)) {
      const fresh = await refreshDay(queued.workId, operation.date).catch(() => false);
      const day = state.days[dayKey(queued.workId, operation.date)];
      if (fresh && day && sameAsServer(operation, day.report)) return { report: day.report, crews: day.crews };
      // O servidor tem exatamente o que este aparelho mandou antes e não viu a resposta (o sinal caiu no meio), e a
      // pessoa seguiu escrevendo: a versão nova é a gravação dela mesma. O rascunho passa a se apoiar nela e vai de
      // novo, sem acusar "outra pessoa gravou antes" (23/12/2026). Qualquer diferença no servidor segue como conflito.
      const report = fresh ? day?.report : null;
      if (
        report &&
        isOwnEarlierSave(
          state.queue.find(item => item.id === queued.id),
          report,
        )
      ) {
        mutateQueue(queue => rebaseSave(queue, queued, report.version));
        return await sendDiaryCommand(queued.workId, operationCommand(queued.workId, { ...operation, baseVersion: report.version }));
      }
    }
    throw error;
  }
}

async function pass(): Promise<SyncResult> {
  const result: SyncResult = { sent: 0, error: null, refused: 0, sessionExpired: false };
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { ...result, error: 'Sem conexão.' };
  for (const planned of sendable(state.queue)) {
    // A fila pode ter mudado desde o início da rodada: vale o que está nela agora.
    const queued = sendable(state.queue).find(item => item.id === planned.id);
    if (!queued) continue;
    const { operation } = queued;
    // O diário como o aparelho o tem agora, lido antes da tentativa (o conflito relê o dia): é a base de "Trazer de
    // volta o que escrevi" (22/12/2026).
    const base =
      operation.kind === 'save'
        ? conflictBaseOf(
            state.days[dayKey(queued.workId, operation.date)] ?? (await read<DiaryDay>(dayKey(queued.workId, operation.date))),
            operation,
          )
        : null;
    try {
      // O que vai ser mandado fica anotado antes: se a resposta não chegar, a fila sabe o que pode estar no servidor.
      if (operation.kind === 'save') mutateQueue(queue => markUnconfirmed(queue, queued));
      const answer = await attempt(queued);
      if (answer === 'reread') await refreshDay(queued.workId, operation.date).catch(() => undefined);
      else await patchDay(queued.workId, operation.date, answer);
      mutateQueue(queue => settle(queue, queued, answer === 'reread' ? {} : answer, newIds()));
      result.sent++;
    } catch (error) {
      if (error instanceof SessionExpiredError) {
        set({ sessionExpired: true });
        return { ...result, error: error.message, sessionExpired: true };
      }
      const message = errorMessage(error, 'Falha no envio.');
      // Recusa de regra fica marcada na operação e a fila segue; falha passageira para a rodada e tenta depois.
      if (isRefusal(error) || error instanceof LostPhotoError) {
        // Só o rascunho tem conflito de versão; na foto, 409 quer dizer que os arquivos não chegaram ao Storage: a
        // marca de arquivo enviado sai, para o "Tentar de novo" subir o arquivo outra vez.
        if (operation.kind === 'photo' && isConflict(error))
          mutateQueue(queue => markUploaded(queue, queued.id, operation.reportId, false));
        mutateQueue(queue => markError(queue, queued, message, operation.kind === 'save' && isStaleDraft(error), base));
        result.refused++;
        continue;
      }
      return { ...result, error: message };
    }
  }
  return uploadEarly(result);
}

/** Depois da fila, o ARQUIVO das fotos que ainda esperam a descrição (22/12/2026): a foto sobe assim que é tirada, e
 * só o registro no diário espera a pessoa descrever. É adiantamento, então nada aqui vira recusa na tela nem segura o
 * resto: se não deu, a foto continua no aparelho como antes e a próxima rodada tenta de novo. Falha passageira (sem
 * sinal, servidor fora) encerra a rodada das fotos, para não insistir em cada uma. */
async function uploadEarly(result: SyncResult): Promise<SyncResult> {
  for (const planned of uploadable(state.queue)) {
    const queued = uploadable(state.queue).find(item => item.id === planned.id);
    if (!queued || queued.operation.kind !== 'photo' || earlyRefused.has(queued.operation.photoId)) continue;
    try {
      await uploadFiles(queued as Parameters<typeof uploadFiles>[0]);
      // A foto foi excluída enquanto subia: o arquivo que acabou de chegar não tem mais dono.
      if (!state.queue.some(item => item.id === queued.id))
        discardUploadOf({ ...queued, operation: { ...queued.operation, uploaded: true } });
    } catch (error) {
      if (error instanceof SessionExpiredError) {
        set({ sessionExpired: true });
        return { ...result, error: error.message, sessionExpired: true };
      }
      if (!isRefusal(error) && !(error instanceof LostPhotoError)) break;
      // Recusa (ou arquivo que sumiu do aparelho): não adianta repetir a cada rodada. Com a descrição, a foto segue pelo
      // caminho de sempre, e aí a recusa aparece nela com o "Tentar de novo".
      earlyRefused.add(queued.operation.photoId);
    }
  }
  return result;
}
/** Fotos cujo adiantamento do arquivo o servidor recusou nesta sessão. */
const earlyRefused = new Set<string>();

let running: Promise<SyncResult> | null = null;
let again = false;
/** Sobe a fila na ordem em que foi lançada. O que sobe sai da fila na hora: se o sinal cair no meio, o que
 * já subiu não sobe de novo e o que faltou continua guardado. Uma chamada durante o envio só pede mais uma
 * rodada ao fim da atual. */
export function synchronize(): Promise<SyncResult> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    set({ syncing: true });
    try {
      await initDiaryStore();
      let result = await pass();
      while (again && !result.error) {
        again = false;
        const next = await pass();
        result = { ...next, sent: result.sent + next.sent, refused: result.refused + next.refused };
      }
      return result;
    } finally {
      again = false;
      running = null;
      set({ syncing: false });
    }
  })();
  return running;
}

/* ---------- obras do modo de campo ---------- */

export const readWorks = () => read<StoredWorks>(KEY_WORKS);
/** Obras em que a pessoa tem o diário (precisa de rede). Guardadas para a lista abrir sem sinal. */
export async function fetchWorks(): Promise<StoredWorks> {
  try {
    const stored = { works: await fetchDiaryWorks(), savedAt: new Date().toISOString() };
    await write(KEY_WORKS, stored).catch(() => undefined);
    return stored;
  } catch (error) {
    if (error instanceof SessionExpiredError) set({ sessionExpired: true });
    throw error;
  }
}
/** Guarda uma obra aberta pelo link da tela logada, para ela aparecer na lista mesmo sem a leitura de obras. */
export async function rememberWork(work: DiaryWork): Promise<StoredWorks> {
  const current = await readWorks();
  const works = [...(current?.works ?? []).filter(item => item.id !== work.id), work].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const stored = { works, savedAt: current?.savedAt ?? new Date().toISOString() };
  await write(KEY_WORKS, stored).catch(() => undefined);
  return stored;
}
/** A obra já tem leitura guardada (abre sem sinal)? */
export const hasPackage = async (workId: string) => (await read<DiaryPackage>(packageKey(workId))) !== null;

/** Registra o service worker que guarda a casca das telas de campo para abrir sem sinal (escopo `/campo/`). */
export function registerFieldServiceWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/campo-sw.js', { scope: '/campo/', updateViaCache: 'none' }).catch(() => undefined);
}
