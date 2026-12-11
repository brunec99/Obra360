import type {
  EntryPairChoice,
  StockEntryCheck,
  StockEntryError,
  StockEntryExcludeResponse,
  StockEntryLaunchResponse,
  StockEntryListResponse,
  StockEntryNoticeResponse,
  StockEntryRequest,
} from '../../domain/stock-entry';

/** Aba 2.5, Entrada de nota (07/12/2026, modelo aprovado): acesso da tela à rota `/api/estoque/entrada`.
 * Mesmo desenho de `./api.ts` (`cache: 'no-store'`, a frase de erro do servidor vai pronta para a tela), com
 * duas diferenças que a entrada pede:
 *
 * - A parada antes do Sienge vem com `reason` (chave, repetida, nao-chegou…) e às vezes com o confronto
 *   refeito no servidor (`check`). A tela escolhe o tom e o que oferecer por elas, então o erro é uma classe
 *   própria, `StockEntryRequestError`, com `reason`, `check` e o status HTTP.
 * - O `lancar` grava no Sienge. Se a resposta não chega (queda de rede, proxy que corta a conexão, resposta que
 *   não é JSON), a nota PODE ter sido lançada: isso não é "tente de novo". Vira `StockEntryUncertainError`, com
 *   o mesmo `entryId`. Reenviar com esse id é seguro, porque o servidor devolve o resultado guardado para o id
 *   em vez de lançar de novo; a tela diz para conferir em "Entradas" e no Sienge.
 *
 * Imports relativos (e não `@/`) para os testes de `node:test` poderem carregar o arquivo, como em
 * `scan-model.ts`. */

export type StockEntryStopReason = NonNullable<StockEntryError['reason']>;

const STOP_REASONS: readonly StockEntryStopReason[] = [
  'chave',
  'repetida',
  'nao-chegou',
  'sem-liberacao',
  'sem-fornecedor',
  'sem-pedido',
  'nota',
  'sienge',
  'lancamento-incerto',
  'preparo',
];
const isStopReason = (value: unknown): value is StockEntryStopReason => STOP_REASONS.some(reason => reason === value);

const OFFLINE = 'Sem resposta do servidor. Confira a conexão e tente de novo.';
const FALLBACK = 'Falha na comunicação com o servidor.';
/** A resposta do `lancar` não chegou: a nota pode ou não estar no Sienge. */
export const STOCK_ENTRY_UNCERTAIN_NETWORK =
  'A resposta do servidor não chegou, e a nota pode ter sido lançada no Sienge. Confira em “Entradas” e no Sienge antes de qualquer nova tentativa.';
/** O servidor quebrou no meio do `lancar` (5xx sem `reason`): pode ter sido depois de falar com o Sienge. */
const STOCK_ENTRY_UNCERTAIN_SERVER =
  'O servidor falhou durante o lançamento, e a nota pode ter sido lançada no Sienge. Confira em “Entradas” e no Sienge antes de qualquer nova tentativa.';

/** A rota parou antes do Sienge (ou a leitura não teve resposta, com `status` 0). */
export class StockEntryRequestError extends Error {
  /** Qual parada, quando o servidor disse; nula em erro genérico (sessão, permissão, pedido inválido). */
  readonly reason: StockEntryStopReason | null;
  /** O confronto refeito no servidor, quando ele não deixa seguir: a tela troca o que mostra por este. */
  readonly check: StockEntryCheck | null;
  /** Status HTTP; 0 quando a resposta nem chegou. */
  readonly status: number;
  constructor(message: string, options: { reason?: StockEntryStopReason | null; check?: StockEntryCheck | null; status: number }) {
    super(message);
    this.name = 'StockEntryRequestError';
    this.reason = options.reason ?? null;
    this.check = options.check ?? null;
    this.status = options.status;
  }
}

/** O `lancar` ficou sem confirmação: conferir antes de qualquer nova tentativa, e só reenviar com o MESMO id. */
export class StockEntryUncertainError extends Error {
  readonly entryId: string;
  /** Status HTTP; 0 quando a resposta nem chegou. */
  readonly status: number;
  constructor(message: string, options: { entryId: string; status: number }) {
    super(message);
    this.name = 'StockEntryUncertainError';
    this.entryId = options.entryId;
    this.status = options.status;
  }
}

/** Identificador de uma tentativa de avisar ou de lançar (idempotência no servidor). Fora de contexto seguro
 * (`http://` num IP da rede), o navegador não tem `randomUUID`: o substituto cabe no formato que a rota aceita. */
export const newStockEntryId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;

/** `conferir`: sem pedidos e sem pares na primeira leitura (o servidor marca os citados na nota). */
export interface StockEntryCheckInput {
  key: string;
  purchaseOrderIds?: number[];
  pairs?: EntryPairChoice[];
}
/** `avisar` e `lancar`: o que está na tela e o id da tentativa. */
export interface StockEntrySendInput {
  key: string;
  purchaseOrderIds: number[];
  pairs: EntryPairChoice[];
  entryId: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const endpoint = (workId: string) => `/api/estoque/entrada?${new URLSearchParams({ workId }).toString()}`;

function requestErrorOf(status: number, body: unknown): StockEntryRequestError {
  if (!isRecord(body) || typeof body.error !== 'string' || !body.error.trim()) return new StockEntryRequestError(FALLBACK, { status });
  return new StockEntryRequestError(body.error, {
    status,
    reason: isStopReason(body.reason) ? body.reason : null,
    check: isRecord(body.check) ? (body.check as unknown as StockEntryCheck) : null,
  });
}

async function post(workId: string, request: StockEntryRequest): Promise<Response> {
  return fetch(endpoint(workId), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    cache: 'no-store',
  });
}

/** POST que não grava no Sienge (`conferir`, `avisar`): qualquer falha é um `StockEntryRequestError`. */
async function sendSafe<T>(workId: string, request: StockEntryRequest): Promise<T> {
  let res: Response;
  try {
    res = await post(workId, request);
  } catch {
    throw new StockEntryRequestError(OFFLINE, { status: 0 });
  }
  const body: unknown = await res.json().catch(() => null);
  if (res.ok && isRecord(body)) return body as T;
  throw requestErrorOf(res.status, body);
}

/** Traz a nota do Sienge, os pedidos do fornecedor na obra e o confronto. Refazer com os pedidos marcados e
 * os pares trocados na tela confere de novo. Lança `StockEntryRequestError` com o `reason` da parada. */
export function checkStockEntry(workId: string, input: StockEntryCheckInput): Promise<StockEntryCheck> {
  const request: StockEntryRequest = { action: 'conferir', key: input.key };
  if (input.purchaseOrderIds) request.purchaseOrderIds = input.purchaseOrderIds;
  if (input.pairs) request.pairs = input.pairs;
  return sendSafe<StockEntryCheck>(workId, request);
}

/** "Avisar o Suprimentos": grava a divergência e põe o e-mail na fila. Nada vai ao Sienge. Lança
 * `StockEntryRequestError` (com `check` quando o confronto refeito no servidor mudou). */
export function notifyStockEntry(workId: string, input: StockEntrySendInput): Promise<StockEntryNoticeResponse> {
  return sendSafe<StockEntryNoticeResponse>(workId, { action: 'avisar', ...input });
}

const LAUNCH_STATUSES = ['launched', 'failed', 'refused'];
const isLaunchResponse = (body: unknown): body is StockEntryLaunchResponse =>
  isRecord(body) && typeof body.entryId === 'string' && LAUNCH_STATUSES.includes(String(body.status));

/** "Salvar entrada": lança a nota de compra NO SIENGE. Com resposta do Sienge, devolve `launched`, `failed`
 * (nota criada, itens recusados) ou `refused`, que a tela mostra como resultado, não como erro.
 *
 * - Parada antes do Sienge (4xx, ou 5xx com `reason`): `StockEntryRequestError`, e nada foi gravado.
 * - Sem confirmação: `StockEntryUncertainError`. Vale para a rede que cai, para o 200 ilegível, para
 *   `reason: 'lancamento-incerto'` e para todo 5xx sem `reason`, com ou sem JSON (o proxy 502/504 responde no
 *   lugar da rota, e a rota pode ter quebrado depois de falar com o Sienge). */
export async function launchStockEntry(workId: string, input: StockEntrySendInput): Promise<StockEntryLaunchResponse> {
  const { entryId } = input;
  let res: Response;
  try {
    res = await post(workId, { action: 'lancar', ...input });
  } catch {
    throw new StockEntryUncertainError(STOCK_ENTRY_UNCERTAIN_NETWORK, { entryId, status: 0 });
  }
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) {
    if (isLaunchResponse(body)) return body;
    throw new StockEntryUncertainError(STOCK_ENTRY_UNCERTAIN_NETWORK, { entryId, status: res.status });
  }
  const message = isRecord(body) && typeof body.error === 'string' ? body.error.trim() : '';
  const reason = isRecord(body) && isStopReason(body.reason) ? body.reason : null;
  if (reason === 'lancamento-incerto')
    throw new StockEntryUncertainError(message || STOCK_ENTRY_UNCERTAIN_NETWORK, { entryId, status: res.status });
  if (res.status >= 500 && reason === null)
    throw new StockEntryUncertainError(
      message ? `${STOCK_ENTRY_UNCERTAIN_SERVER} Resposta do servidor: ${message}` : STOCK_ENTRY_UNCERTAIN_NETWORK,
      { entryId, status: res.status },
    );
  throw requestErrorOf(res.status, body);
}

/** "Excluir lançamento" (11/12/2026): depois de a nota de compra ser excluída no Sienge, confere que ela sumiu de
 * lá e marca a entrada como excluída. Nada vai ao Sienge, então qualquer falha é um `StockEntryRequestError` (a nota
 * ainda no Sienge volta 409 com a frase pronta). Devolve a entrada como ficou. */
export function excludeStockEntry(
  workId: string,
  input: { entryId: string; key: string; reason: string },
): Promise<StockEntryExcludeResponse> {
  return sendSafe<StockEntryExcludeResponse>(workId, { action: 'excluir', ...input });
}

/** As entradas da obra para a visão "Entradas". `available` falso: migração da tabela não aplicada. */
export async function listStockEntries(workId: string): Promise<StockEntryListResponse> {
  let res: Response;
  try {
    res = await fetch(endpoint(workId), { cache: 'no-store' });
  } catch {
    throw new StockEntryRequestError(OFFLINE, { status: 0 });
  }
  const body: unknown = await res.json().catch(() => null);
  if (res.ok && isRecord(body) && Array.isArray(body.entries)) return body as unknown as StockEntryListResponse;
  if (res.ok && isRecord(body) && body.available === false) return { available: false, entries: [] };
  throw requestErrorOf(res.status, body);
}
