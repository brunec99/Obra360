'use client';
import { useSyncExternalStore } from 'react';
import type {
  DailyCommandResult,
  DailyPhotoView,
  DailyReport,
  DailyReportCommand,
  DailyReportResponse,
  DailySendPhotoResult,
  DailySendResult,
} from '@/domain/daily-report';
import type { SiengeUserCheck } from '@/domain/sienge-daily-report';
import type { DiaryResponsibles } from '@/modules/configuracoes/daily-responsibles-view';

/** Cliente do Diário de Obra (3.4), 24/11/2026. A tela só fala com `/api/diario/*`: a credencial do Sienge
 * fica no servidor. Leitura do dia, comandos, URL assinada das fotos (como na terminalidade) e as três
 * chamadas do envio: o diário, uma por foto e a reabertura. Quem guarda o rascunho e a fila do aparelho é
 * `offline-store.ts`; aqui ficam só as chamadas e os erros. */

/** Erro da API com o status HTTP: 4xx é recusa de regra (409 = outra pessoa gravou antes), 5xx é falha passageira. */
export class DiaryApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** O corpo inteiro do erro: o envio ao Sienge devolve junto o diário (`report`), a foto (`photo`) ou os bloqueios. */
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'DiaryApiError';
  }
  /** Recusa de regra: tentar de novo sem mudar nada dá no mesmo. */
  get refused() {
    return this.status >= 400 && this.status < 500;
  }
}
export class SessionExpiredError extends Error {
  constructor() {
    super('Sua sessão expirou. Entre de novo para enviar; o que foi preenchido continua guardado neste aparelho.');
    this.name = 'SessionExpiredError';
  }
}
/** Sem resposta (sem sinal ou servidor fora): vale tentar de novo depois. */
export class NetworkError extends Error {
  constructor() {
    super('Sem resposta do servidor. Confira o sinal e tente de novo.');
    this.name = 'NetworkError';
  }
}
export const isRefusal = (cause: unknown): cause is DiaryApiError => cause instanceof DiaryApiError && cause.refused;
export const isConflict = (cause: unknown) => cause instanceof DiaryApiError && cause.status === 409;
export const errorMessage = (cause: unknown, fallback: string) => (cause instanceof Error && cause.message ? cause.message : fallback);

/* Prazos das requisições da fila (22/12/2026). Sem prazo, um envio pendurado numa rede com uma barra de sinal nunca
 * voltava: a fila inteira ficava presa atrás dele e "Enviar ao Sienge" continuava desabilitado. O estouro é falha
 * passageira (`NetworkError`), igual a uma queda de sinal: a operação continua na fila e a próxima rodada tenta de
 * novo. O reenvio é seguro porque o servidor reconhece a repetição: o rascunho tem versão (o 409 é conferido contra o
 * que já está gravado), a foto tem id do aparelho ("já foi anexada") e os demais comandos gravam o mesmo valor.
 * Ficam sem prazo, de propósito: a leitura do dia e `set_sienge_user` (o servidor consulta o Sienge antes de responder,
 * e ele pode levar mais de 30 s) e o envio ao Sienge e a reabertura (não são da fila, e repetir não é inofensivo). */
/** Até a resposta começar a chegar (comandos e pedidos de URL), mais a folga pelo tamanho do que sobe (ver `post`). */
const COMMAND_TIMEOUT_MS = 20_000;
/** Depois que a resposta começou, o prazo do corpo recomeça daqui. */
const BODY_TIMEOUT_MS = 60_000;
/** Envio de arquivo: um minuto mais o tempo de subir o arquivo a 4 KB/s. Proporcional, para a foto grande em sinal
 * fraco (que sobe devagar, mas sobe) não ser cortada no meio e recomeçar do zero para sempre. */
const UPLOAD_TIMEOUT_BASE_MS = 60_000;
const UPLOAD_TIMEOUT_MS_PER_KB = 250;
const uploadTimeoutMs = (bytes: number) => UPLOAD_TIMEOUT_BASE_MS + Math.ceil(bytes / 1024) * UPLOAD_TIMEOUT_MS_PER_KB;

/** Um prazo que cancela a requisição. `AbortController` com `setTimeout`, e não `AbortSignal.timeout`: este só existe
 * do iOS 16 em diante, e num aparelho antigo a chamada lançaria a cada envio e a fila nunca mais subiria. */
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
  };
}

async function request<T>(url: string, init?: RequestInit, timeoutMs?: number): Promise<T> {
  const deadline = timeoutMs ? startDeadline(timeoutMs) : null;
  try {
    let res: Response;
    try {
      res = await fetch(url, { cache: 'no-store', ...init, ...(deadline && { signal: deadline.signal }) });
    } catch {
      throw new NetworkError();
    }
    deadline?.restart(BODY_TIMEOUT_MS);
    // Sessão vencida: a API responde 401, ou o proxy desvia para o login (a resposta deixa de ser JSON da API).
    if (res.status === 401 || (res.redirected && new URL(res.url).pathname.startsWith('/login'))) throw new SessionExpiredError();
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    // O prazo venceu no meio do corpo: não dá para saber o que o servidor respondeu. Passageira, para a próxima
    // rodada conferir, em vez de um resultado vazio (ou uma recusa sem mensagem) que a fila tomaria por definitivo.
    if (deadline?.expired()) throw new NetworkError();
    if (!res.ok) throw new DiaryApiError(body.error ?? 'Falha na comunicação com o servidor.', res.status, body as Record<string, unknown>);
    return body as T;
  } finally {
    deadline?.stop();
  }
}
const post = <T>(url: string, body: unknown, method: 'POST' | 'DELETE' = 'POST', timeoutMs?: number) => {
  const payload = JSON.stringify(body);
  // O prazo cresce com o que sobe: o rascunho de um dia cheio passa de dezenas de KB, e num sinal fraco só a subida
  // dele já gastaria o prazo fixo (a gravação nunca passaria, onde antes passava devagar).
  const limit = timeoutMs && timeoutMs + Math.ceil(payload.length / 1024) * UPLOAD_TIMEOUT_MS_PER_KB;
  return request<T>(url, { method, headers: { 'Content-Type': 'application/json' }, body: payload }, limit);
};

/** A resposta de GET /api/diario com o campo opcional de 20/12/2026: quem recebe o lembrete do diário. Servidor antigo
 * não manda; o aparelho (`offline-store.ts`) não guarda, porque o dia guardado só leva o que `dayFromResponse` copia. */
export type DiaryResponse = DailyReportResponse & { responsibles?: DiaryResponsibles };

/* Os responsáveis pelo diário, por obra, da última leitura do dia (20/12/2026, regra 10 do modelo). Ficam aqui, fora do
 * dia guardado no aparelho, de propósito: o alto da aba 3.4 (`diary-overview.tsx`) mostra a linha sem depender da
 * data aberta no editor nem do formato do dia guardado; aberto sem sinal, sem leitura nesta sessão, a linha não aparece
 * (melhor que mostrar o nome de quem já foi desmarcado). */
let responsiblesByWork: Readonly<Record<string, DiaryResponsibles>> = {};
const responsiblesListeners = new Set<() => void>();
function rememberResponsibles(workId: string, value: DiaryResponsibles) {
  const previous = responsiblesByWork[workId];
  const same =
    previous &&
    previous.available === value.available &&
    previous.siengeLinked === value.siengeLinked &&
    previous.names.join('\n') === value.names.join('\n');
  if (same) return;
  responsiblesByWork = { ...responsiblesByWork, [workId]: value };
  responsiblesListeners.forEach(listener => listener());
}
const subscribeResponsibles = (notify: () => void) => {
  responsiblesListeners.add(notify);
  return () => {
    responsiblesListeners.delete(notify);
  };
};
/** Os responsáveis da obra pela última leitura do diário nesta sessão, ou `null` antes dela (ou com servidor antigo). */
export function useDiaryResponsibles(workId: string): DiaryResponsibles | null {
  return useSyncExternalStore(
    subscribeResponsibles,
    () => responsiblesByWork[workId] ?? null,
    () => null,
  );
}

/** GET /api/diario?workId=&date= */
export async function fetchDiary(workId: string, date: string): Promise<DiaryResponse> {
  const body = await request<DiaryResponse>(`/api/diario?workId=${encodeURIComponent(workId)}&date=${encodeURIComponent(date)}`);
  if (body.available && body.responsibles && Array.isArray(body.responsibles.names)) rememberResponsibles(workId, body.responsibles);
  return body;
}

/** POST /api/diario/commands?workId=. Com prazo (ver `COMMAND_TIMEOUT_MS`), menos `set_sienge_user`: nele o servidor
 * confere o login no Sienge antes de gravar. */
export const sendDiaryCommand = (workId: string, command: DailyReportCommand) =>
  post<DailyCommandResult>(
    `/api/diario/commands?workId=${encodeURIComponent(workId)}`,
    command,
    'POST',
    command.type === 'set_sienge_user' ? undefined : COMMAND_TIMEOUT_MS,
  );

/** POST /api/diario/usuario-sienge: confere o login do Sienge digitado, sem gravar. `live` = "Verificar de novo".
 * `workId` escolhe o Sienge da conta da obra (o Tauá confere na Dreamis). */
export const checkSiengeUserCode = (code: string, live = false, workId?: string) =>
  post<SiengeUserCheck>('/api/diario/usuario-sienge', { code, live, ...(workId ? { workId } : {}) });

type UploadTicket = { path: string; signedUrl: string };
export interface DiaryUploadKey {
  workId: string;
  reportId: string;
  photoId: string;
}
async function putBlob(ticket: UploadTicket, blob: Blob) {
  const deadline = startDeadline(uploadTimeoutMs(blob.size));
  try {
    return (
      await fetch(ticket.signedUrl, { method: 'PUT', body: blob, headers: { 'content-type': 'image/jpeg' }, signal: deadline.signal })
    ).ok;
  } catch {
    return false;
  } finally {
    deadline.stop();
  }
}

/** Sobe a imagem e a miniatura (JPEG, já comprimidas) direto ao Storage pelas URLs assinadas de
 * `/api/diario/upload-url`. Cada PUT tem uma segunda tentativa com o mesmo ticket. O registro (`add_photo`)
 * fica com quem chama. Se o arquivo não sobe, o que subiu é descartado e o erro é passageiro. Todas as chamadas
 * têm prazo (22/12/2026): o pedido das URLs e o descarte, o dos comandos; cada PUT, o proporcional ao arquivo. */
export async function uploadDiaryPhoto(key: DiaryUploadKey, files: { image: Blob; thumb: Blob }): Promise<void> {
  const tickets = await post<{ image: UploadTicket; thumb: UploadTicket }>('/api/diario/upload-url', key, 'POST', COMMAND_TIMEOUT_MS);
  for (const [ticket, blob] of [
    [tickets.image, files.image],
    [tickets.thumb, files.thumb],
  ] as const) {
    if ((await putBlob(ticket, blob)) || (await putBlob(ticket, blob))) continue;
    await post('/api/diario/upload-url', key, 'DELETE', COMMAND_TIMEOUT_MS).catch(() => undefined);
    throw new NetworkError();
  }
}

/** POST /api/diario/enviar: cria o diário no Sienge (se ainda não criou) e devolve as fotos que faltam.
 * Erros: 400 `{ error, blocking }`; 409 `{ error, siengeId? }`; 422/502 `{ error, report }` quando o Sienge
 * recusa (o `report` do erro substitui o local: a rota sobe a versão antes de chamar o Sienge); 503 sem as
 * variáveis do Sienge. Desde 14/12/2026 (regra 11), com gente de fora do Sienge (sem ligação, sem nome igual e sem
 * coringa), o envio só passa com `confirmExcluded` ("Enviar mesmo assim" marcado); sem ele a rota responde 400
 * `{ error, blocking, excluded }`. Por padrão, não confirma. */
export const sendDiaryToSienge = (workId: string, reportId: string, options: { confirmExcluded?: boolean } = {}) =>
  post<DailySendResult>('/api/diario/enviar', { workId, reportId, ...(options.confirmExcluded === true && { confirmExcluded: true }) });
/** POST /api/diario/enviar/foto: manda uma foto ao Sienge. Recusa do Sienge: 422/502 `{ error, photo }`, com a
 * foto já marcada com o erro; 409 quando a mesma foto já está em envio. */
export const sendDiaryPhotoToSienge = (workId: string, photoId: string) =>
  post<DailySendPhotoResult>('/api/diario/enviar/foto', { workId, photoId });
/** POST /api/diario/reabrir (admin): exclui o diário do Sienge e devolve o rascunho destravado. */
export const reopenDiary = (workId: string, reportId: string) =>
  post<{ report: DailyReport; photos: DailyPhotoView[] }>('/api/diario/reabrir', { workId, reportId });

export interface DiaryWork {
  id: string;
  name: string;
  code: string;
}
/** GET /api/diario sem `workId`: as obras em que a pessoa tem o diário, para a lista do modo de campo. */
export async function fetchDiaryWorks(): Promise<DiaryWork[]> {
  const body = await request<{ works?: DiaryWork[] }>('/api/diario');
  if (!Array.isArray(body.works)) throw new DiaryApiError('A lista de obras do diário não está disponível.', 404);
  return body.works;
}

/** Há sinal? Muda sozinho com os eventos do navegador. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    notify => {
      window.addEventListener('online', notify);
      window.addEventListener('offline', notify);
      return () => {
        window.removeEventListener('online', notify);
        window.removeEventListener('offline', notify);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}
