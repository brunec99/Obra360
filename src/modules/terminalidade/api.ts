'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  terminalityPhotoPaths,
  type TerminalityCommand,
  type TerminalityData,
  type TerminalityPhotoKind,
  type TerminalityResponse,
} from '@/domain/terminality';
import { mergeTerminalityLean, type TerminalityLean } from '@/application/use-cases/terminality-commands';
import { createRetryOnce, isPhotoUrlStale } from './photo-refresh';
import type { PendingPhoto } from './photo-input';

/** Cliente da aba 5. A lista de pendências vive fora do snapshot do planejamento, então tem leitura
 * e gravação próprias: GET /api/terminalidade, POST /api/terminalidade/commands e, para as fotos,
 * POST /api/terminalidade/upload-url seguido do envio direto ao Storage (como no IFC). */

export type TerminalityState =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'unavailable' } | { status: 'ready'; data: TerminalityData };

/** Erro da API com o status HTTP: a tela decide o que fazer (409 = os dados mudaram, recarregar). */
export class TerminalityApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'TerminalityApiError';
  }
}
export const isTerminalityConflict = (cause: unknown) => cause instanceof TerminalityApiError && cause.status === 409;

async function readJson(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new TerminalityApiError((body as { error?: string }).error ?? 'Falha na comunicação com o servidor.', res.status);
  return body;
}

export async function fetchTerminality(workId: string): Promise<TerminalityResponse> {
  return readJson(await fetch(`/api/terminalidade?workId=${encodeURIComponent(workId)}`, { cache: 'no-store' }));
}

/** O que a rota de comandos devolve: a obra inteira ou, quando a tela pede (`lean`) e o comando é de pendência ou
 * de foto, só as pendências em que ele mexeu, com as fotos delas (`TerminalityLean`, 23/12/2026). */
export type TerminalityCommandResponse = TerminalityResponse | ({ available: true; lean: true } & TerminalityLean);
export const isLeanResponse = <L extends object>(response: object): response is { available: true; lean: true } & L =>
  (response as { lean?: unknown }).lean === true;

/** Executa um comando e devolve os dados da obra já atualizados (com URLs de foto novas). Com `lean`, pede a
 * resposta enxuta; o servidor de antes da publicação ignora o pedido e devolve a obra inteira, e quem chama trata
 * as duas formas. */
export async function sendTerminalityCommand(
  command: TerminalityCommand,
  options: { lean?: boolean } = {},
): Promise<TerminalityCommandResponse> {
  return readJson(
    await fetch(`/api/terminalidade/commands${options.lean ? '?lean=1' : ''}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    }),
  );
}

type UploadTicket = { path: string; signedUrl: string };
type UploadKey = { workId: string; itemId: string; photoId: string };

/** Um PUT no Storage; rede caída conta como falha, não como exceção. */
async function putBlob(ticket: UploadTicket, blob: Blob) {
  try {
    const sent = await fetch(ticket.signedUrl, { method: 'PUT', body: blob, headers: { 'content-type': 'image/jpeg' } });
    return sent.ok;
  } catch {
    return false;
  }
}

/** Pede ao servidor para apagar os arquivos de um envio que não vai virar `add_photo`. Melhor
 * esforço: a falha aqui não muda o erro que o usuário já vai ver. */
export async function discardTerminalityUpload(key: UploadKey): Promise<void> {
  await fetch('/api/terminalidade/upload-url', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(key),
  }).catch(() => undefined);
}

/** Envia uma foto já comprimida (imagem + miniatura, JPEG) e devolve o comando `add_photo` pronto.
 * A pendência precisa existir antes (create_item). Quem chama executa o comando devolvido.
 * Cada PUT tem uma segunda tentativa com o mesmo ticket (rede instável no canteiro) antes de
 * desistir: uma tentativa nova de quem chama gera outro photoId, e o que já subiu viraria órfão.
 * Se mesmo assim falhar, o que subiu é descartado pelo servidor (ver DELETE em upload-url). */
export async function uploadTerminalityPhoto(input: {
  workId: string;
  itemId: string;
  kind: TerminalityPhotoKind;
  image: Blob;
  thumb: Blob;
  width?: number;
  height?: number;
}): Promise<Extract<TerminalityCommand, { type: 'add_photo' }>> {
  const photoId = crypto.randomUUID();
  const key: UploadKey = { workId: input.workId, itemId: input.itemId, photoId };
  const tickets = (await readJson(
    await fetch('/api/terminalidade/upload-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(key),
    }),
  )) as { image: UploadTicket; thumb: UploadTicket };
  for (const [ticket, blob] of [
    [tickets.image, input.image],
    [tickets.thumb, input.thumb],
  ] as const) {
    if (await putBlob(ticket, blob)) continue;
    if (await putBlob(ticket, blob)) continue;
    await discardTerminalityUpload(key);
    throw new Error('Não foi possível enviar a foto. Verifique a conexão e tente de novo.');
  }
  const { storagePath, thumbPath } = terminalityPhotoPaths(input.workId, input.itemId, photoId);
  return {
    type: 'add_photo',
    itemId: input.itemId,
    photoId,
    kind: input.kind,
    storagePath,
    thumbPath,
    width: input.width,
    height: input.height,
    bytes: input.image.size,
  };
}

// ----- Várias fotos de uma vez (23/12/2026) -----

/** Arquivos subindo ao Storage ao mesmo tempo. O registro (`add_photo`) continua um de cada vez, na ordem em que
 * as fotos foram escolhidas: é ele que confere o limite de fotos, e a ordem da tela é a do registro. */
export const PHOTO_UPLOAD_CONCURRENCY = 3;

/** Foto que já subiu ao Storage e ainda não virou registro, guardada pela foto pendente (o mesmo objeto em toda
 * tentativa do diálogo): a nova tentativa só registra, com o mesmo `photoId`. Subir de novo geraria outro id e
 * deixaria o primeiro arquivo órfão. Vale para as abas 5 e 6. */
const uploadedPhotos = new WeakMap<PendingPhoto, { photoId: string }>();

/** O servidor recusou porque a foto já está registrada: a tentativa anterior gravou e a resposta se perdeu. */
const photoAlreadyRegistered = (message: string) => /esta foto já foi registrada/i.test(message);
/** O servidor não achou os arquivos no Storage: o envio tem de recomeçar do zero, com outro id. */
const photoFilesMissing = (message: string) => /envie a foto antes de registr/i.test(message);
/** Recusa definitiva do servidor, pelo status que os erros das abas 5 e 6 carregam. */
const isRefusal = (cause: unknown) => {
  const status = (cause as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500 && ![408, 409, 429].includes(status);
};
const errorMessage = (cause: unknown) => (cause instanceof Error && cause.message ? cause.message : 'Falha na comunicação com o servidor.');

/** Envia as fotos pendentes de um diálogo (abas 5 e 6): os arquivos sobem até `PHOTO_UPLOAD_CONCURRENCY` de cada
 * vez e cada foto é registrada assim que o arquivo dela e os das anteriores terminaram, na ordem da lista. A tela
 * é atualizada uma vez só, no fim (`hold` segura as respostas dos comandos), e é aí que as fotos registradas saem
 * da fila (`onUploaded`).
 *
 * Falha parcial: a foto cujo arquivo não subiu fica na fila e as outras seguem; a primeira falha do registro para
 * os registros seguintes (o motivo costuma valer para todas: limite de fotos, sem conexão), e o que já subiu e não
 * foi recusado fica guardado para a nova tentativa só registrar. No fim lança um erro dizendo quantas faltaram; o
 * que foi registrado continua registrado. `onProgress(n, total)`: a foto `n` é a próxima a terminar. */
export async function sendPendingPhotos<C extends { photoId: string }>(options: {
  photos: PendingPhoto[];
  /** Sobe a imagem e a miniatura e devolve o comando `add_photo` pronto. */
  upload: (photo: PendingPhoto) => Promise<C>;
  /** Executa o `add_photo` (o `execute` da tela). */
  register: (command: C) => Promise<void>;
  /** Apaga do Storage os arquivos de um envio que não vai virar registro (melhor esforço). */
  discard: (command: C) => Promise<void>;
  /** Segura as atualizações da tela e devolve quem as solta. */
  hold: () => () => void;
  /** Pede uma releitura silenciosa: uma foto estava registrada sem a tela saber. */
  refresh: () => void;
  onProgress: (current: number, total: number) => void;
  onUploaded: (pendingId: string) => void;
}) {
  const { photos, upload, register, discard, onProgress, onUploaded } = options;
  const total = photos.length;
  if (!total) return;
  type Outcome = { command: C } | { error: string };
  const outcomes = photos.map(() => {
    let settle!: (outcome: Outcome) => void;
    const promise = new Promise<Outcome>(resolve => (settle = resolve));
    return { promise, settle };
  });
  let next = 0;
  const worker = async () => {
    while (next < total) {
      const at = next++;
      const photo = photos[at];
      const ready = uploadedPhotos.get(photo) as C | undefined;
      if (ready) outcomes[at].settle({ command: ready });
      else
        outcomes[at].settle(
          await upload(photo).then(
            command => {
              uploadedPhotos.set(photo, command);
              return { command };
            },
            cause => ({ error: errorMessage(cause) }),
          ),
        );
    }
  };
  for (let slot = 0; slot < Math.min(PHOTO_UPLOAD_CONCURRENCY, total); slot++) void worker();

  const registered: string[] = [];
  const failures: { at: number; detail: string }[] = [];
  let halted = '';
  let stale = false;
  const release = options.hold();
  try {
    for (const [at, photo] of photos.entries()) {
      onProgress(at + 1, total);
      const outcome = await outcomes[at].promise;
      if ('error' in outcome) {
        failures.push({ at, detail: outcome.error });
        continue;
      }
      if (halted) {
        failures.push({ at, detail: halted });
        continue;
      }
      try {
        await register(outcome.command);
      } catch (cause) {
        const detail = errorMessage(cause);
        if (photoAlreadyRegistered(detail)) stale = true;
        else {
          // Recusa do servidor (4xx): repetir o mesmo registro daria a mesma resposta, então os arquivos saem do
          // Storage (a rota só apaga foto sem registro) e a nova tentativa recomeça do envio. Sem conexão, erro do
          // servidor ou conflito passageiro (408, 409, 429), o que subiu fica guardado e a nova tentativa só registra.
          if (photoFilesMissing(detail) || isRefusal(cause)) {
            uploadedPhotos.delete(photo);
            await discard(outcome.command);
          }
          if (!photoFilesMissing(detail)) halted = detail;
          failures.push({ at, detail });
          continue;
        }
      }
      uploadedPhotos.delete(photo);
      registered.push(photo.id);
    }
  } finally {
    // Tudo no mesmo passo: a tela recebe as fotos registradas e a fila perde as mesmas fotos num desenho só.
    release();
    for (const pendingId of registered) onUploaded(pendingId);
    if (stale) options.refresh();
  }
  if (!failures.length) return;
  const [first] = failures;
  const which =
    total === 1
      ? 'A foto não foi enviada.'
      : failures.length === 1
        ? `A foto ${first.at + 1} de ${total} não foi enviada.`
        : `${failures.length} das ${total} fotos não foram enviadas.`;
  throw new Error(`${which} ${first.detail}`);
}

/** Atualizações da tela seguradas enquanto várias fotos são registradas em série (`holdTerminalityUpdates`): cada
 * `add_photo` responde com a pendência e as fotos dela, e aplicar uma a uma redesenharia a lista inteira a cada
 * foto. O estado é do módulo porque o `execute` chega aos diálogos embrulhado pela tela. */
let holding = 0;
const heldUpdates: (() => void)[] = [];
const deliver = (update: () => void) => {
  if (holding) heldUpdates.push(update);
  else update();
};
/** Segura as atualizações vindas de comandos até a função devolvida ser chamada; aí aplica todas, na ordem. */
export function holdTerminalityUpdates(): () => void {
  holding += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holding -= 1;
    if (!holding) for (const update of heldUpdates.splice(0)) update();
  };
}

const refreshListeners = new Set<() => void>();
/** Pede a quem tem `useTerminality` aberto uma releitura silenciosa da obra. */
export function requestTerminalityRefresh() {
  for (const listener of refreshListeners) listener();
}

/** As fotos pendentes do diálogo da pendência: arquivos em paralelo, registro em série, tela atualizada no fim
 * (`sendPendingPhotos`). Mesmos parâmetros do `uploadPendingPhotos` de `photo-input.tsx`, que envia uma a uma. */
export function uploadPendingTerminalityPhotos({
  workId,
  itemId,
  kind,
  photos,
  execute,
  onProgress,
  onUploaded,
}: {
  workId: string;
  itemId: string;
  kind: TerminalityPhotoKind;
  photos: PendingPhoto[];
  execute: (command: TerminalityCommand) => Promise<void>;
  onProgress: (current: number, total: number) => void;
  onUploaded: (pendingId: string) => void;
}) {
  return sendPendingPhotos<Extract<TerminalityCommand, { type: 'add_photo' }>>({
    photos,
    upload: photo =>
      uploadTerminalityPhoto({ workId, itemId, kind, image: photo.image, thumb: photo.thumb, width: photo.width, height: photo.height }),
    register: execute,
    discard: command => discardTerminalityUpload({ workId, itemId, photoId: command.photoId }),
    hold: holdTerminalityUpdates,
    refresh: requestTerminalityRefresh,
    onProgress,
    onUploaded,
  });
}

const expiredPhotoListeners = new Set<(url: string) => void>();
/** Uma imagem assinada falhou ao carregar (link vencido): quem tem `useTerminality` aberto relê os
 * dados, uma vez por arquivo, e a tela recebe URLs novas. Chamado pelo `onError` da `<img>`. */
export function reportExpiredPhoto(url: string) {
  for (const listener of expiredPhotoListeners) listener(url);
}
/** Assina o aviso de foto vencida. A aba 6 (Segurança do trabalho, 05/11/2026) reaproveita o visualizador
 * e a grade de fotos desta aba, que avisam por `reportExpiredPhoto`; assim o módulo dela também relê. */
export function subscribeExpiredPhoto(listener: (url: string) => void): () => void {
  expiredPhotoListeners.add(listener);
  return () => {
    expiredPhotoListeners.delete(listener);
  };
}

/** Estado da aba para uma obra: carrega, executa comandos e recarrega com o retorno do servidor.
 * As URLs das fotos valem uma hora: ao voltar ao foco com leitura velha, ou quando uma imagem
 * falha, relê em silêncio (sem passar por "carregando"). */
export function useTerminality(workId: string) {
  const [state, setState] = useState<TerminalityState>({ status: 'loading' });
  /** Quando os dados atuais chegaram e quantas vezes mudaram: a releitura silenciosa não pode
   * sobrescrever a resposta de um comando que chegou enquanto ela estava no ar. */
  const fetchedAt = useRef<number>(undefined);
  const version = useRef(0);
  const apply = useCallback((response: TerminalityResponse) => {
    fetchedAt.current = Date.now();
    version.current += 1;
    if (!response.available) setState({ status: 'unavailable' });
    else {
      const { floors, units, types, people, items, photos } = response;
      setState({ status: 'ready', data: { floors, units, types, people, items, photos } });
    }
  }, []);
  const reload = useCallback(async () => {
    try {
      apply(await fetchTerminality(workId));
    } catch (error) {
      setState({ status: 'error', message: error instanceof Error ? error.message : 'Falha ao carregar as pendências.' });
    }
  }, [apply, workId]);
  useEffect(() => {
    let active = true;
    fetchTerminality(workId)
      .then(response => active && apply(response))
      .catch(error => active && setState({ status: 'error', message: error instanceof Error ? error.message : 'Falha ao carregar.' }));
    return () => {
      active = false;
    };
  }, [apply, workId]);
  useEffect(() => {
    let active = true;
    let inFlight = false;
    const refresh = async () => {
      if (inFlight) return;
      inFlight = true;
      const seen = version.current;
      try {
        const response = await fetchTerminality(workId);
        if (active && version.current === seen) apply(response);
      } catch {
        // Silencioso: a tela segue com os dados que tem; o próximo comando ou "tentar de novo" avisa.
      } finally {
        inFlight = false;
      }
    };
    const retry = createRetryOnce();
    const onExpired = (url: string) => {
      if (retry(url)) void refresh();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible' && isPhotoUrlStale(fetchedAt.current, Date.now())) void refresh();
    };
    const onRequested = () => void refresh();
    expiredPhotoListeners.add(onExpired);
    refreshListeners.add(onRequested);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      expiredPhotoListeners.delete(onExpired);
      refreshListeners.delete(onRequested);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [apply, workId]);
  /** Resposta enxuta (23/12/2026): troca só as pendências que o comando tocou. A idade das URLs (`fetchedAt`) não
   * muda, porque as fotos das outras pendências continuam com as URLs da última leitura inteira; a contagem de
   * versões sobe, para uma releitura silenciosa que estava no ar não desfazer o comando. */
  const applyLean = useCallback((lean: TerminalityLean) => {
    version.current += 1;
    setState(current => (current.status === 'ready' ? { status: 'ready', data: mergeTerminalityLean(current.data, lean) } : current));
  }, []);
  /** Lança o erro do servidor (mensagem pronta para o usuário); em caso de sucesso, a tela já atualiza (ou, durante
   * o envio de várias fotos, atualiza quando ele termina: `holdTerminalityUpdates`). */
  const execute = useCallback(
    async (command: TerminalityCommand) => {
      const response = await sendTerminalityCommand(command, { lean: true });
      deliver(() => (isLeanResponse<TerminalityLean>(response) ? applyLean(response) : apply(response)));
    },
    [apply, applyLean],
  );
  return { state, reload, execute };
}
