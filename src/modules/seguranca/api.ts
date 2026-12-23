'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  safetyPhotoPaths,
  type SafetyCommand,
  type SafetyData,
  type SafetyInspector,
  type SafetyPhotoKind,
  type SafetyResponse,
} from '@/domain/safety';
import { mergeSafetyLean, type SafetyLean } from '@/application/use-cases/safety-commands';
import { createRetryOnce, isPhotoUrlStale } from '@/modules/terminalidade/photo-refresh';
import { isLeanResponse, sendPendingPhotos, subscribeExpiredPhoto } from '@/modules/terminalidade/api';
import type { PendingPhoto } from '@/modules/terminalidade/photo-input';

/** Cliente da aba 6, Segurança do trabalho (05/11/2026). Mesmo desenho da aba 5: leitura e gravação
 * próprias, fora do snapshot — GET /api/seguranca, POST /api/seguranca/commands e, para as fotos,
 * POST /api/seguranca/upload-url seguido do envio direto ao Storage. O visualizador e a grade de fotos são
 * os da aba 5 (`@/modules/terminalidade/photo-viewer` e `photo-input`), que avisam foto vencida pelo
 * barramento da aba 5; `useSafety` assina esse barramento. */

export interface SafetyView extends SafetyData {
  /** Quem está logado é TST: só então a tela mostra os botões de gravar. O servidor confere de novo. */
  canEdit: boolean;
  /** Pode finalizar apontamento em aberto: TST, admin ou quem tem a liberação "Concluir apontamentos". */
  canResolve: boolean;
  /** TSTs com acesso à obra (para dizer quem pode lançar). */
  inspectors: SafetyInspector[];
}

export type SafetyState =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'unavailable' } | { status: 'ready'; data: SafetyView };

/** Erro da API com o status HTTP: a tela decide o que fazer (409 = os dados mudaram, recarregar). */
export class SafetyApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'SafetyApiError';
  }
}
export const isSafetyConflict = (cause: unknown) => cause instanceof SafetyApiError && cause.status === 409;

async function readJson(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new SafetyApiError((body as { error?: string }).error ?? 'Falha na comunicação com o servidor.', res.status);
  return body;
}

export async function fetchSafety(workId: string): Promise<SafetyResponse> {
  return readJson(await fetch(`/api/seguranca?workId=${encodeURIComponent(workId)}`, { cache: 'no-store' }));
}

/** O que a rota de comandos devolve: a obra inteira ou, quando a tela pede (`lean`) e o comando é de apontamento
 * ou de foto, só os apontamentos em que ele mexeu, com as fotos deles (`SafetyLean`, 23/12/2026). */
export type SafetyCommandResponse = SafetyResponse | ({ available: true; lean: true } & SafetyLean);

/** Executa um comando e devolve os dados da obra já atualizados (com URLs de foto novas). Os comandos de
 * tipo (`create_type`, `update_type`, `reorder_types`) não têm obra própria: a tela manda `workId` junto,
 * só para receber de volta a obra aberta. Com `lean`, pede a resposta enxuta; o servidor de antes da publicação
 * ignora o pedido e devolve a obra inteira, e quem chama trata as duas formas. */
export async function sendSafetyCommand(
  command: SafetyCommand,
  workId: string,
  options: { lean?: boolean } = {},
): Promise<SafetyCommandResponse> {
  return readJson(
    await fetch(`/api/seguranca/commands?workId=${encodeURIComponent(workId)}${options.lean ? '&lean=1' : ''}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    }),
  );
}

type UploadTicket = { path: string; signedUrl: string };
type UploadKey = { workId: string; itemId: string; photoId: string };

async function putBlob(ticket: UploadTicket, blob: Blob) {
  try {
    const sent = await fetch(ticket.signedUrl, { method: 'PUT', body: blob, headers: { 'content-type': 'image/jpeg' } });
    return sent.ok;
  } catch {
    return false;
  }
}

/** Pede ao servidor para apagar os arquivos de um envio que não vai virar `add_photo` (melhor esforço). */
export async function discardSafetyUpload(key: UploadKey): Promise<void> {
  await fetch('/api/seguranca/upload-url', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(key),
  }).catch(() => undefined);
}

/** Envia uma foto já comprimida (imagem + miniatura, JPEG) e devolve o comando `add_photo` pronto. O
 * apontamento precisa existir antes (create_item). Cada PUT tem uma segunda tentativa com o mesmo ticket. */
export async function uploadSafetyPhoto(input: {
  workId: string;
  itemId: string;
  kind: SafetyPhotoKind;
  image: Blob;
  thumb: Blob;
  width?: number;
  height?: number;
}): Promise<Extract<SafetyCommand, { type: 'add_photo' }>> {
  const photoId = crypto.randomUUID();
  const key: UploadKey = { workId: input.workId, itemId: input.itemId, photoId };
  const tickets = (await readJson(
    await fetch('/api/seguranca/upload-url', {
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
    await discardSafetyUpload(key);
    throw new Error('Não foi possível enviar a foto. Verifique a conexão e tente de novo.');
  }
  const { storagePath, thumbPath } = safetyPhotoPaths(input.workId, input.itemId, photoId);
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

/** Atualizações da tela seguradas enquanto várias fotos são registradas em série: cada `add_photo` responde com o
 * apontamento e as fotos dele, e aplicar uma a uma redesenharia a lista inteira a cada foto. O estado é do módulo
 * porque o `execute` chega aos diálogos embrulhado pela tela (`guardedExecute`). */
let holding = 0;
const heldUpdates: (() => void)[] = [];
const deliver = (update: () => void) => {
  if (holding) heldUpdates.push(update);
  else update();
};
/** Segura as atualizações vindas de comandos até a função devolvida ser chamada; aí aplica todas, na ordem. */
export function holdSafetyUpdates(): () => void {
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
/** Pede a quem tem `useSafety` aberto uma releitura silenciosa da obra. */
export function requestSafetyRefresh() {
  for (const listener of refreshListeners) listener();
}

/** Envia as fotos pendentes (do `PhotoInput` da aba 5). Desde 23/12/2026 os arquivos sobem até três de cada vez e
 * o registro (`add_photo`) segue em série, na ordem das fotos, com a tela atualizada uma vez só, no fim
 * (`sendPendingPhotos`, na aba 5). Em falha parcial lança um erro dizendo quantas faltaram: as que foram registradas
 * ficam no apontamento e saem da fila (`onUploaded`), e as que só subiram são registradas na nova tentativa, sem
 * subir de novo. */
export function uploadPendingSafetyPhotos({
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
  kind: SafetyPhotoKind;
  photos: PendingPhoto[];
  execute: (command: SafetyCommand) => Promise<void>;
  onProgress: (current: number, total: number) => void;
  onUploaded: (pendingId: string) => void;
}) {
  return sendPendingPhotos<Extract<SafetyCommand, { type: 'add_photo' }>>({
    photos,
    upload: photo =>
      uploadSafetyPhoto({ workId, itemId, kind, image: photo.image, thumb: photo.thumb, width: photo.width, height: photo.height }),
    register: execute,
    discard: command => discardSafetyUpload({ workId, itemId, photoId: command.photoId }),
    hold: holdSafetyUpdates,
    refresh: requestSafetyRefresh,
    onProgress,
    onUploaded,
  });
}

/** Estado da aba para uma obra: carrega, executa comandos e recarrega com o retorno do servidor. As URLs
 * das fotos valem uma hora: ao voltar ao foco com leitura velha, ou quando uma imagem falha, relê em
 * silêncio. */
export function useSafety(workId: string) {
  const [state, setState] = useState<SafetyState>({ status: 'loading' });
  const fetchedAt = useRef<number>(undefined);
  const version = useRef(0);
  const apply = useCallback((response: SafetyResponse) => {
    fetchedAt.current = Date.now();
    version.current += 1;
    if (!response.available) setState({ status: 'unavailable' });
    else {
      const { types, items, photos, canEdit, inspectors } = response;
      setState({
        status: 'ready',
        data: { types, items, photos, canEdit, canResolve: canEdit || response.canResolve === true, inspectors },
      });
    }
  }, []);
  const reload = useCallback(async () => {
    try {
      apply(await fetchSafety(workId));
    } catch (error) {
      setState({ status: 'error', message: error instanceof Error ? error.message : 'Falha ao carregar os apontamentos.' });
    }
  }, [apply, workId]);
  useEffect(() => {
    let active = true;
    fetchSafety(workId)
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
        const response = await fetchSafety(workId);
        if (active && version.current === seen) apply(response);
      } catch {
        // Silencioso: a tela segue com os dados que tem.
      } finally {
        inFlight = false;
      }
    };
    const retry = createRetryOnce();
    const unsubscribe = subscribeExpiredPhoto(url => {
      if (retry(url)) void refresh();
    });
    const onRequested = () => void refresh();
    refreshListeners.add(onRequested);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && isPhotoUrlStale(fetchedAt.current, Date.now())) void refresh();
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      unsubscribe();
      refreshListeners.delete(onRequested);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [apply, workId]);
  /** Resposta enxuta (23/12/2026): troca só os apontamentos que o comando tocou. A idade das URLs (`fetchedAt`)
   * não muda, porque as fotos dos outros apontamentos continuam com as URLs da última leitura inteira; a contagem
   * de versões sobe, para uma releitura silenciosa que estava no ar não desfazer o comando. */
  const applyLean = useCallback((lean: SafetyLean) => {
    version.current += 1;
    setState(current => (current.status === 'ready' ? { status: 'ready', data: mergeSafetyLean(current.data, lean) } : current));
  }, []);
  /** Lança o erro do servidor (mensagem pronta para o usuário); em caso de sucesso, a tela já atualiza (ou, durante
   * o envio de várias fotos, atualiza quando ele termina: `holdSafetyUpdates`). */
  const execute = useCallback(
    async (command: SafetyCommand) => {
      const response = await sendSafetyCommand(command, workId, { lean: true });
      deliver(() => (isLeanResponse<SafetyLean>(response) ? applyLean(response) : apply(response)));
    },
    [apply, applyLean, workId],
  );
  return { state, reload, execute };
}
