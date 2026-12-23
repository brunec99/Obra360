'use client';
import { SafetyApiError } from './api';
import {
  alreadyApplied,
  checkOperation,
  localView,
  operationCommand,
  operationItemId,
  type FieldActor,
  type FieldOperation,
  type FieldPackage,
  type FieldWork,
  type QueuedOperation,
} from './offline-model';

/** Armazenamento do modo de campo da segurança do trabalho, no mesmo desenho do da terminalidade
 * (`@/modules/terminalidade/offline-store`): o dono do rascunho é o aparelho. No canteiro não há sinal,
 * e perder apontamento ou foto lançada é o único erro que este modo não pode cometer. Tudo vai para o
 * IndexedDB na hora, e a fila sobe quando houver rede. Banco próprio (`obra360-seguranca`), para as
 * filas das duas abas nunca se misturarem.
 *
 * IndexedDB e não localStorage: as fotos são Blobs de centenas de KB, e a escrita síncrona do
 * localStorage travaria a tela entre um toque e outro. */

const DB_NAME = 'obra360-seguranca';
const STORE = 'estado';
const KEY_WORKS = 'obras';
const KEY_QUEUE = 'fila';
const packageKey = (workId: string) => `pacote:${workId}`;
const photoKey = (photoId: string) => `foto:${photoId}`;
const thumbKey = (photoId: string) => `miniatura:${photoId}`;

export interface StoredWorks {
  actor: FieldActor;
  works: FieldWork[];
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
const read = <T>(key: string) => run<T>('readonly', store => store.get(key));
const write = async (key: string, value: unknown) => {
  await run('readwrite', store => store.put(value, key));
};
const remove = async (key: string) => {
  await run('readwrite', store => store.delete(key));
};
/** Lê, muda e grava a fila numa transação só. Em duas (ler, depois gravar), um lançamento feito enquanto o envio
 * tirava outra operação da fila podia ser apagado pela gravação mais velha; com a nova tentativa a cada 30 s
 * (22/12/2026) o envio roda mais vezes com a pessoa lançando, e a janela deixou de ser desprezível. */
async function updateQueue(change: (queue: QueuedOperation[]) => QueuedOperation[]): Promise<void> {
  if (!available()) return;
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const request = store.get(KEY_QUEUE);
    request.onsuccess = () => {
      store.put(change((request.result as QueuedOperation[] | undefined) ?? []), KEY_QUEUE);
    };
    tx.oncomplete = () => resolve();
    // O erro da gravação (armazenamento cheio, por exemplo) chega primeiro pelo pedido; o da transação, ao abortar.
    const fail = (event: Event) =>
      reject((event.target as IDBRequest | null)?.error ?? tx.error ?? new Error('Falha ao gravar no aparelho.'));
    tx.onerror = fail;
    tx.onabort = fail;
  });
}

// ————— Prazos —————

/* Prazos das requisições da fila (22/12/2026). Sem prazo, um envio pendurado numa rede com uma barra de sinal
 * nunca voltava, e a fila inteira ficava presa atrás dele. O estouro é falha passageira, igual a uma queda de
 * sinal: a operação continua na fila e a próxima tentativa (a cada 30 s, na tela) envia de novo. O reenvio é
 * seguro porque o id nasce no aparelho: o servidor responde "já foi registrado" ao apontamento e à foto
 * repetidos, e a fila conta como enviado. Finalizar e reabrir repetidos são recusados ("já está finalizado",
 * "já está aberto") sem gravar nada em dobro; aparecem como recusa, para descartar, como já acontecia quando
 * o sinal caía entre a gravação e a resposta. */
/** Até a resposta começar a chegar (comandos e pedidos de URL). */
const COMMAND_TIMEOUT_MS = 20_000;
/** Envio de arquivo: um minuto mais o tempo de subir o arquivo a 4 KB/s. Proporcional, para a foto grande em
 * sinal fraco (que sobe devagar, mas sobe) não ser cortada no meio e recomeçar do zero para sempre. */
const UPLOAD_TIMEOUT_BASE_MS = 60_000;
const UPLOAD_TIMEOUT_MS_PER_KB = 250;
const uploadTimeoutMs = (bytes: number) => UPLOAD_TIMEOUT_BASE_MS + Math.ceil(bytes / 1024) * UPLOAD_TIMEOUT_MS_PER_KB;
/** A releitura da obra depois do envio: folgada (a obra inteira pode passar de 1 MB), só para o envio seguinte
 * não ficar preso atrás de uma leitura pendurada. `thumbs` é o teto da etapa das miniaturas inteira. */
const REFRESH_LIMITS = { head: 30_000, body: 180_000, thumb: 30_000, thumbs: 60_000 } as const;
type ReadLimits = typeof REFRESH_LIMITS;

/** Um prazo que cancela a requisição. `AbortController` com `setTimeout`, e não `AbortSignal.timeout`: este só
 * existe do iOS 16 em diante, e num aparelho antigo a chamada lançaria a cada envio e a fila nunca mais subiria. */
function startDeadline(ms: number) {
  const controller = new AbortController();
  let expired = false;
  const arm = (limit: number) =>
    setTimeout(() => {
      expired = true;
      controller.abort();
    }, limit);
  let timer = arm(ms);
  return {
    signal: controller.signal,
    /** O prazo venceu (e a requisição foi cancelada por isso). */
    expired: () => expired,
    /** Recomeça a contagem com outro prazo. */
    restart(limit: number) {
      clearTimeout(timer);
      timer = arm(limit);
    },
    stop: () => clearTimeout(timer),
    /** Encerra a contagem e larga o que faltava chegar da resposta. */
    drop() {
      clearTimeout(timer);
      controller.abort();
    },
  };
}

// ————— Obras e pacotes —————

export const readWorks = () => read<StoredWorks>(KEY_WORKS);
export const readPackage = (workId: string) => read<FieldPackage>(packageKey(workId));
export const readQueue = async () => (await read<QueuedOperation[]>(KEY_QUEUE)) ?? [];
export const readPhoto = (photoId: string) => read<StoredPhoto>(photoKey(photoId));
export const readThumb = (photoId: string) => read<Blob>(thumbKey(photoId));

export class SessionExpiredError extends Error {
  constructor() {
    super('Sua sessão expirou. Entre de novo para enviar; o que foi lançado continua guardado neste aparelho.');
  }
}
/** `limits` só vem da releitura depois do envio; baixar a obra e listar as obras, que a pessoa pede e acompanha
 * na tela, seguem sem prazo. */
async function getJson<T>(url: string, limits?: ReadLimits): Promise<T> {
  const deadline = limits ? startDeadline(limits.head) : null;
  try {
    const res = await fetch(url, { cache: 'no-store', ...(deadline && { signal: deadline.signal }) });
    deadline?.restart(limits!.body);
    if (res.status === 401) throw new SessionExpiredError();
    const body = await res.json().catch(() => ({}));
    // Prazo vencido no meio do corpo: o que chegou não é a obra, e não pode virar o pacote guardado.
    if (deadline?.expired()) throw new Error('Sem resposta do servidor.');
    if (!res.ok) throw new Error((body as { error?: string }).error ?? 'Falha na comunicação com o servidor.');
    return body as T;
  } finally {
    deadline?.stop();
  }
}

/** Obras do usuário (precisa de rede). Guardadas para a lista abrir sem sinal. */
export async function fetchWorks(): Promise<StoredWorks> {
  const body = await getJson<{ actor: FieldActor; works: FieldWork[] }>('/api/seguranca/campo');
  const stored = { ...body, savedAt: new Date().toISOString() };
  await write(KEY_WORKS, stored);
  return stored;
}

/** Até quantas miniaturas de apontamentos abertos guardar por obra, para as fotos aparecerem sem sinal
 * (o mesmo teto da terminalidade). O histórico finalizado (a maior parte, em obras com mais de mil
 * apontamentos) não entra: as fotos dele só aparecem com sinal. */
const MAX_CACHED_THUMBS = 300;
/** Downloads de miniatura em paralelo: o bastante para não fazer fila no sinal fraco do canteiro. */
const THUMB_DOWNLOADS = 4;

/** Baixa tudo o que a obra precisa e guarda no aparelho. É a única etapa que exige rede: depois
 * dela a obra abre em modo avião. As miniaturas dos apontamentos abertos vêm junto (as URLs
 * assinadas vencem em uma hora, e sem sinal não haveria como refazê-las), os mais recentes primeiro. */
export async function preparePackage(workId: string, limits?: ReadLimits): Promise<FieldPackage> {
  const body = await getJson<Omit<FieldPackage, 'savedAt'> & { available?: boolean }>(
    `/api/seguranca/campo?workId=${encodeURIComponent(workId)}`,
    limits,
  );
  if (body.available === false) throw new Error('A segurança do trabalho ainda não está disponível neste banco.');
  // Resposta cortada no meio (o corpo não chegou inteiro) vira objeto vazio na leitura: não pode substituir o
  // pacote guardado, ou a obra deixaria de abrir sem sinal.
  if (
    !body.work?.id ||
    !body.actor ||
    !Array.isArray(body.data?.items) ||
    !Array.isArray(body.data?.photos) ||
    !Array.isArray(body.data?.types)
  )
    throw new Error('Falha na comunicação com o servidor.');
  const pkg: FieldPackage = {
    work: body.work,
    actor: body.actor,
    canEdit: body.canEdit === true,
    canResolve: body.canEdit === true || body.canResolve === true,
    inspectors: body.inspectors ?? [],
    data: body.data,
    savedAt: new Date().toISOString(),
  };
  await write(packageKey(workId), pkg);
  const openOn = new Map(pkg.data.items.filter(item => item.status === 'open').map(item => [item.id, item.observedOn]));
  const photos = pkg.data.photos
    .filter(photo => openOn.has(photo.itemId) && photo.thumbUrl)
    .sort((a, b) => openOn.get(b.itemId)!.localeCompare(openOn.get(a.itemId)!))
    .slice(0, MAX_CACHED_THUMBS);
  let next = 0;
  // Na releitura depois do envio, as miniaturas têm prazo (cada uma e a etapa inteira): o que não couber fica
  // para a próxima leitura, e a foto aparece com sinal até lá.
  const stopAt = limits ? Date.now() + limits.thumbs : Infinity;
  const worker = async () => {
    while (next < photos.length && Date.now() < stopAt) {
      const photo = photos[next++];
      if (await readThumb(photo.id)) continue;
      const deadline = limits ? startDeadline(limits.thumb) : null;
      try {
        const res = await fetch(photo.thumbUrl!, deadline ? { signal: deadline.signal } : undefined);
        if (res.ok) await write(thumbKey(photo.id), await res.blob());
      } catch {
        // Sem a miniatura, o apontamento abre igual; a foto só aparece com sinal.
      } finally {
        deadline?.stop();
      }
    }
  };
  await Promise.all(Array.from({ length: THUMB_DOWNLOADS }, worker));
  return pkg;
}

// ————— Fila de saída —————

/** Confere a operação pelas regras do servidor contra a vista local e a põe na fila. Quem não é TST é
 * recusado aqui, antes de qualquer gravação. Fotos levam os arquivos junto, gravados antes do registro,
 * para nunca existir registro sem arquivo. Lança a mensagem de recusa, pronta para o usuário. */
export async function enqueue(pkg: FieldPackage, operation: FieldOperation, photo?: StoredPhoto): Promise<void> {
  const queue = await readQueue();
  checkOperation(pkg, queue, operation);
  if (operation.kind === 'photo') {
    if (!photo) throw new Error('Foto não encontrada.');
    await write(photoKey(operation.photoId), photo);
  }
  const queued: QueuedOperation = { id: crypto.randomUUID(), workId: pkg.work.id, createdAt: new Date().toISOString(), operation };
  await updateQueue(queue => [...queue, queued]);
}

/** Tira uma operação da fila (enviada ou descartada) e, se for foto, apaga os arquivos do aparelho. */
async function dequeue(queued: QueuedOperation): Promise<void> {
  await updateQueue(queue => queue.filter(q => q.id !== queued.id));
  if (queued.operation.kind === 'photo') await remove(photoKey(queued.operation.photoId));
}

/** Descartar de propósito uma alteração recusada. Sai também o que dependia dela (as fotos e a
 * finalização de um apontamento que não chegou a ser criado), para a fila não travar de novo. */
export async function discard(queued: QueuedOperation): Promise<void> {
  const queue = await readQueue();
  const op = queued.operation;
  const dependents =
    op.kind === 'command' && op.command.type === 'create_item'
      ? queue.filter(q => q.id !== queued.id && q.workId === queued.workId && operationItemId(q.operation) === op.command.itemId)
      : [];
  for (const q of [queued, ...dependents]) await dequeue(q);
}

async function markError(queued: QueuedOperation, error: string): Promise<void> {
  await updateQueue(queue => queue.map(q => (q.id === queued.id ? { ...q, error } : q)));
}

export interface SyncResult {
  sent: number;
  pending: number;
  error: string | null;
  sessionExpired: boolean;
}

/** Recusa de regra (4xx): fica marcada na operação. Qualquer outro erro é falha passageira. */
class BusinessError extends Error {}
/** Falha passageira em que o servidor chegou a responder (5xx, 409...): guarda o status para quem precisa dele. */
class ServerError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Respostas 4xx que não são recusa de regra: o 409 é a gravação que esbarrou noutra ao mesmo tempo
 * ("os dados mudaram"), e a próxima tentativa replaneja sobre os dados novos — sai enviada, "já foi
 * registrado" ou com a recusa de verdade. Marcar como recusa levaria a pessoa a descartar o lançamento. */
const RETRY_STATUSES = new Set([408, 409, 429]);

/** Traduz a resposta da API para as três saídas da fila: sessão vencida, recusa de regra ou falha
 * passageira (sem rede, prazo vencido, 5xx, 409), que tenta de novo depois. */
function classify(error: unknown): Error {
  if (error instanceof SafetyApiError) {
    if (error.status === 401) return new SessionExpiredError();
    if (error.status >= 400 && error.status < 500 && !RETRY_STATUSES.has(error.status)) return new BusinessError(error.message);
    return new ServerError(error.message, error.status);
  }
  return new Error('Sem resposta do servidor.');
}

/** Uma chamada da fila, com prazo, já traduzida por `classify`. Sem `wantBody`, a resposta aceita não é baixada:
 * o comando devolve a obra inteira (mais de 1 MB em obra com mais de mil apontamentos), a fila não usa, e a
 * releitura do fim do envio (`refresh`) traz a mesma coisa uma vez só. O status já diz que gravou. */
async function send(
  url: string,
  init: { method: 'POST' | 'DELETE'; body: unknown; wantBody?: boolean; fallback: string },
): Promise<unknown> {
  const deadline = startDeadline(COMMAND_TIMEOUT_MS);
  try {
    let res: Response;
    try {
      res = await fetch(url, {
        method: init.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(init.body),
        signal: deadline.signal,
      });
    } catch {
      throw new Error('Sem resposta do servidor.');
    }
    if (res.ok && !init.wantBody) {
      deadline.drop();
      return undefined;
    }
    const body = await res.json().catch(() => ({}));
    // Prazo vencido no meio do corpo: não dá para saber o que o servidor respondeu; a próxima tentativa confere.
    if (deadline.expired()) throw new Error('Sem resposta do servidor.');
    if (res.ok) return body;
    throw classify(new SafetyApiError((body as { error?: string }).error ?? init.fallback, res.status));
  } finally {
    deadline.stop();
  }
}

/** Envia um comando pela mesma rota da aba 6 (`POST /api/seguranca/commands?workId=`). "Já foi
 * registrado" conta como enviado: a resposta da tentativa anterior se perdeu. */
async function sendCommand(queued: QueuedOperation): Promise<void> {
  try {
    await send(`/api/seguranca/commands?workId=${encodeURIComponent(queued.workId)}`, {
      method: 'POST',
      body: operationCommand(queued.workId, queued.operation),
      fallback: 'Falha na comunicação com o servidor.',
    });
  } catch (error) {
    if (error instanceof BusinessError && alreadyApplied(error.message)) return;
    throw error;
  }
}

/** Pede as URLs de envio da foto com o `photoId` que a fila já usa (o `uploadSafetyPhoto` da aba sorteia
 * um id novo a cada chamada, e aqui o mesmo id precisa valer em todas as tentativas, para a foto nunca
 * subir em dobro). */
async function uploadTickets(workId: string, itemId: string, photoId: string) {
  const tickets = (await send('/api/seguranca/upload-url', {
    method: 'POST',
    body: { workId, itemId, photoId },
    wantBody: true,
    fallback: 'Envio recusado pelo servidor.',
  })) as { image?: { signedUrl?: string }; thumb?: { signedUrl?: string } };
  // Resposta aceita, mas cortada no meio: sem as duas URLs não há o que enviar agora.
  if (!tickets.image?.signedUrl || !tickets.thumb?.signedUrl) throw new Error('Sem resposta do servidor.');
  return { image: { signedUrl: tickets.image.signedUrl }, thumb: { signedUrl: tickets.thumb.signedUrl } };
}

async function putBlob(url: string, blob: Blob): Promise<boolean> {
  const deadline = startDeadline(uploadTimeoutMs(blob.size));
  try {
    return (await fetch(url, { method: 'PUT', body: blob, headers: { 'content-type': 'image/jpeg' }, signal: deadline.signal })).ok;
  } catch {
    return false;
  } finally {
    deadline.stop();
  }
}

/** A recusa do `add_photo` quando os dois arquivos ainda não estão no Storage. */
const filesMissing = (message: string) => /envie a foto antes de registr/i.test(message);

/** Saída para a foto cujos arquivos uma tentativa anterior pode ter deixado no Storage sem o registro (os PUT
 * subiram e o `add_photo` não chegou; ou o PUT foi gravado e a resposta se perdeu). O Storage não grava de
 * novo no mesmo caminho, então repetir o envio não sairia do lugar, e a fila ficaria presa nesta foto.
 * Tenta o registro direto: com os dois arquivos lá, a foto está enviada (devolve verdadeiro). Se o servidor
 * diz que falta arquivo, pede para apagar o que subiu (a rota só apaga foto sem registro), e a próxima
 * tentativa recomeça do zero. Falha passageira aqui não muda nada: vale o erro de quem chamou. */
async function registerUploaded(queued: QueuedOperation & { operation: Extract<FieldOperation, { kind: 'photo' }> }): Promise<boolean> {
  const { itemId, photoId } = queued.operation;
  try {
    await sendCommand(queued);
    return true;
  } catch (error) {
    if (error instanceof SessionExpiredError) throw error;
    if (!(error instanceof BusinessError)) return false;
    if (!filesMissing(error.message)) throw error;
    await send('/api/seguranca/upload-url', {
      method: 'DELETE',
      body: { workId: queued.workId, itemId, photoId },
      fallback: 'Envio recusado pelo servidor.',
    }).catch(() => undefined);
    return false;
  }
}

async function sendPhoto(queued: QueuedOperation & { operation: Extract<FieldOperation, { kind: 'photo' }> }): Promise<void> {
  const { itemId, photoId } = queued.operation;
  const files = await readPhoto(photoId);
  if (!files) throw new BusinessError('Os arquivos desta foto não estão mais no aparelho.');
  // A miniatura fica guardada: a foto continua aparecendo sem sinal depois de enviada.
  const keepThumb = () => write(thumbKey(photoId), files.thumb);
  let tickets: Awaited<ReturnType<typeof uploadTickets>>;
  try {
    tickets = await uploadTickets(queued.workId, itemId, photoId);
  } catch (error) {
    if (error instanceof BusinessError && alreadyApplied(error.message)) return;
    // 502 é a rota sem conseguir liberar o envio: o caso em que o caminho já tem arquivo cai aqui.
    if (error instanceof ServerError && error.status === 502) {
      await keepThumb();
      if (await registerUploaded(queued)) return;
    }
    throw error;
  }
  for (const [ticket, blob] of [
    [tickets.image, files.image],
    [tickets.thumb, files.thumb],
  ] as const)
    if (!(await putBlob(ticket.signedUrl, blob)) && !(await putBlob(ticket.signedUrl, blob))) {
      await keepThumb();
      if (await registerUploaded(queued)) return;
      throw new Error('A foto não subiu; tenta de novo quando o sinal melhorar.');
    }
  await keepThumb();
  await sendCommand(queued);
}

/** Uma rodada: sobe a fila na ordem em que foi lançada. O que sobe sai da fila na hora: se o sinal cair no
 * meio, o que já subiu não sobe de novo, e o que faltou continua guardado. Para na primeira recusa de
 * regra (a ordem importa: a foto e a finalização dependem do apontamento criado antes). */
async function round(): Promise<SyncResult> {
  const pending = async () => (await readQueue()).length;
  if (typeof navigator !== 'undefined' && !navigator.onLine)
    return { sent: 0, pending: await pending(), error: 'Sem conexão.', sessionExpired: false };
  let sent = 0;
  const touched = new Map<string, QueuedOperation[]>();
  for (const queued of await readQueue()) {
    try {
      if (queued.operation.kind === 'photo') await sendPhoto(queued as Parameters<typeof sendPhoto>[0]);
      else await sendCommand(queued);
      await dequeue(queued);
      touched.set(queued.workId, [...(touched.get(queued.workId) ?? []), queued]);
      sent++;
    } catch (error) {
      if (error instanceof SessionExpiredError) return { sent, pending: await pending(), error: error.message, sessionExpired: true };
      const message = error instanceof Error ? error.message : 'Falha no envio.';
      if (error instanceof BusinessError) await markError(queued, message);
      await refresh(touched);
      return { sent, pending: await pending(), error: message, sessionExpired: false };
    }
  }
  await refresh(touched);
  return { sent, pending: await pending(), error: null, sessionExpired: false };
}

let running: Promise<SyncResult> | null = null;
let again = false;
/** Sobe a fila (ver `round`). Um envio de cada vez (22/12/2026): a tela chama daqui ao abrir, quando o sinal
 * volta, a cada lançamento e a cada 30 s, e duas rodadas juntas mandariam a mesma foto duas vezes. Uma
 * chamada durante o envio recebe o resultado dele e pede mais uma rodada ao fim, para o que foi lançado no
 * meio do caminho não esperar a próxima tentativa. Toda requisição da rodada tem prazo, então ela sempre
 * termina e nunca tranca as seguintes. */
export function synchronize(): Promise<SyncResult> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      let result = await round();
      while (again && !result.error) {
        again = false;
        const next = await round();
        result = { ...next, sent: result.sent + next.sent };
      }
      return result;
    } finally {
      again = false;
      running = null;
    }
  })();
  return running;
}

/** Depois de enviar, baixa de novo as obras mexidas: o que voltou do servidor passa a ser a base, e
 * o que ainda está na fila continua aplicado por cima. */
async function refresh(touched: Map<string, QueuedOperation[]>) {
  for (const [workId, sent] of touched)
    try {
      await preparePackage(workId, REFRESH_LIMITS);
    } catch {
      // Sem sinal de novo: a base antiga fica, com o que acabou de subir aplicado nela pelas mesmas regras
      // (já saiu da fila; sem isso o lançamento enviado sumiria da tela até a próxima leitura).
      await keepSent(workId, sent).catch(() => undefined);
    }
}

async function keepSent(workId: string, sent: QueuedOperation[]): Promise<void> {
  const pkg = await readPackage(workId);
  if (!pkg) return;
  const { data } = localView(pkg, sent);
  if (data !== pkg.data) await write(packageKey(workId), { ...pkg, data });
}

/** Registra o service worker que guarda a casca das telas de campo para abrir sem sinal. É o mesmo
 * `/campo-sw.js` da terminalidade, com escopo só em `/campo/`: o resto do sistema continua sem cache. */
export function registerFieldServiceWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/campo-sw.js', { scope: '/campo/', updateViaCache: 'none' }).catch(() => undefined);
}
