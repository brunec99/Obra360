'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  STOCK_LIMITS,
  stockSiengeMessage,
  type StockApplied,
  type StockCatalogResponse,
  type StockCommand,
  type StockData,
  type StockItem,
  type StockLocal,
  type StockPortfolioResponse,
  type StockResponse,
  type StockSiengeState,
} from '@/domain/stock';
import type {
  StockAppropriationOption,
  StockAppropriationResponse,
  StockExitRequest,
  StockExitResponse,
  StockExitSetup,
} from '@/domain/stock-exit';
import { applyStockMutation } from '@/application/use-cases/stock-commands';
import type { StockRefreshState } from '@/infrastructure/integrations/sienge/stock-inventory';
import type { ScanBatch, ScanLine } from './scan-model';

/** Aba 3.5, Estoque: acesso da tela às rotas /api/estoque e ao lote de saída guardado no aparelho. Mesmo
 * desenho de `histograma/api.ts`. A posição vem do Sienge: `sienge` diz como foi a leitura e, fora do `ok`,
 * `data` traz só o cadastro e os mínimos. */

export interface StockView extends StockData {
  canEdit: boolean;
  canManage: boolean;
  contractors: string[];
  locals: StockLocal[];
  siengeLinked: boolean;
  sienge: StockSiengeState;
  /** O que a tela de bipar precisa para lançar a saída no Sienge; ausente quando o Sienge não foi lido. */
  exit?: StockExitSetup;
  /** A idade da leitura quando ela não está dentro da janela: o servidor devolveu a última leitura do
   * Sienge (a hora dela está em `sienge.readAt`) e está relendo por trás, ou a releitura falhou. */
  refresh?: StockRefreshState;
}
export type StockState =
  | { status: 'loading' }
  /** `sessionExpired`: a falha foi a sessão vencida, e a tela oferece "Entrar de novo". */
  | { status: 'error'; message: string; sessionExpired?: boolean }
  | { status: 'unavailable' }
  | { status: 'ready'; data: StockView };

/** Uma atualização que não deu certo com dados na tela: os dados continuam, e a tela avisa. */
export interface StockReloadProblem {
  message: string;
  sessionExpired: boolean;
}

/** Resultado de POST /api/estoque/sienge: quantos insumos do Sienge entraram ou foram atualizados no
 * cadastro; `nextReadAt` (ISO) quando a leitura foi recusada por ter sido feita há pouco. */
export interface StockSiengeImport {
  imported: number;
  updated: number;
  total: number;
  nextReadAt?: string;
}

/** Sessão vencida (22/12/2026, molde do Diário de Obra): a API responde 401, ou o proxy desvia o pedido
 * para o login. A tela mostra "Entrar de novo", que abre o login em outra aba; o que está na tela (o lote
 * bipado, em especial) continua onde está. */
export class StockSessionExpiredError extends Error {
  constructor() {
    super('Sua sessão expirou. Entre de novo para continuar.');
    this.name = 'StockSessionExpiredError';
  }
}
const sessionExpired = (res: Response) => res.status === 401 || (res.redirected && new URL(res.url).pathname.startsWith('/login'));
const NO_ANSWER = 'Sem resposta do servidor. Confira o sinal e tente de novo.';

async function request(url: string, init?: RequestInit) {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store', ...init });
  } catch {
    throw new Error(NO_ANSWER);
  }
  if (sessionExpired(res)) throw new StockSessionExpiredError();
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? 'Falha na comunicação com o servidor.');
  return body;
}
const query = (workId: string, extra: Record<string, string> = {}) => new URLSearchParams({ workId, ...extra }).toString();

type StockReady = Extract<StockResponse, { available: true }>;
/** O corpo de GET /api/estoque: o `StockResponse`, mais `refresh`, e sem os empreiteiros e os locais quando
 * a tela pediu só a posição. */
export type StockWireReady = Omit<StockReady, 'contractors' | 'locals'> &
  Partial<Pick<StockReady, 'contractors' | 'locals'>> & { refresh?: StockRefreshState };
export type StockWire = StockWireReady | { available: false };

/** `positionOnly`: a tela já tem os empreiteiros e os locais e pede só o que vem do Sienge (depois de uma
 * saída e enquanto pergunta se a releitura já chegou). */
export async function fetchStock(workId: string, positionOnly = false): Promise<StockWire> {
  return request(`/api/estoque?${query(workId, positionOnly ? { parte: 'posicao' } : {})}`);
}
/** Busca no cadastro da empresa por nome ou código do Sienge (até 30 insumos). */
export async function searchStockItems(workId: string, q: string): Promise<StockCatalogResponse> {
  return request(`/api/estoque/insumos?${query(workId, { q })}`);
}
/** O insumo dono de um código bipado; `items` vem vazio quando o código ainda não está no cadastro. */
export async function findStockCode(workId: string, code: string): Promise<StockCatalogResponse> {
  return request(`/api/estoque/insumos?${query(workId, { code })}`);
}
export async function fetchStockPortfolio(): Promise<StockPortfolioResponse> {
  return request('/api/estoque/geral');
}
export async function importStockFromSienge(workId: string): Promise<StockSiengeImport> {
  return request(`/api/estoque/sienge?${query(workId)}`, { method: 'POST' });
}
/** Onde o saldo do insumo está apropriado no Sienge: a sugestão de apropriação da saída. */
export async function suggestStockAppropriation(workId: string, itemId: string): Promise<StockAppropriationResponse> {
  return request(`/api/estoque/saida?${query(workId, { itemId })}`);
}
/** Busca nos itens do orçamento do Sienge por código ou descrição (até 40). */
export async function searchStockAppropriation(workId: string, q: string): Promise<StockAppropriationResponse> {
  return request(`/api/estoque/saida?${query(workId, { q })}`);
}

/** O Sienge não confirmou o lançamento: conferir lá antes de qualquer novo envio. */
export class StockExitUncertainError extends Error {}
/** O envio ficou sem resposta do Obra 360 (sem sinal, ou uma resposta que não é da rota): não dá para saber
 * se o servidor recebeu o lote. Reenviar o MESMO lote é seguro (o servidor reconhece o `batchId` e não
 * lança de novo); o que a tela não pode fazer é tratar como "nada foi lançado". */
export class StockExitUnknownError extends Error {
  constructor() {
    super(
      'O envio ficou sem resposta: não dá para saber se a saída foi lançada no Sienge. Registre de novo para conferir; o mesmo lote não é lançado duas vezes.',
    );
    this.name = 'StockExitUnknownError';
  }
}

/** Lança o lote de saída NO SIENGE. Sai daqui de cinco jeitos, e a tela trata cada um:
 * - devolve a resposta: o lote está lançado (`duplicate`: já estava, de um envio anterior);
 * - `StockExitUncertainError`: o Sienge não confirmou;
 * - `StockExitUnknownError`: o pedido ficou sem resposta da rota;
 * - `StockSessionExpiredError`: a sessão venceu, e o pedido nem chegou à rota (nada foi lançado);
 * - `Error`, com o texto da rota ou do Sienge: recusado, nada foi lançado.
 * Só conta como lançado o corpo que diz `status: 'sent'`: uma resposta 200 que não é da rota (a página de
 * login, por exemplo) não limpa o lote. */
export async function registerStockExit(workId: string, exit: StockExitRequest): Promise<StockExitResponse> {
  let res: Response;
  try {
    res = await fetch(`/api/estoque/saida?${query(workId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(exit),
    });
  } catch {
    throw new StockExitUnknownError();
  }
  if (sessionExpired(res)) throw new StockSessionExpiredError();
  const body = (await res.json().catch(() => null)) as { status?: string; duplicate?: boolean; error?: string; uncertain?: boolean } | null;
  if (res.ok && body?.status === 'sent') return { status: 'sent', duplicate: body.duplicate === true };
  if (body?.uncertain) throw new StockExitUncertainError(body.error ?? 'Falha na comunicação com o servidor.');
  // Erro com a frase da rota: ela respondeu, e só responde assim quando nada foi lançado.
  if (!res.ok && typeof body?.error === 'string') throw new Error(body.error);
  throw new StockExitUnknownError();
}

async function sendStockCommand(command: StockCommand, workId: string): Promise<StockApplied> {
  return request(`/api/estoque/commands?${query(workId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
}

// ----- A leitura na tela: última leitura do Sienge e a releitura por trás -----

/** O servidor está relendo o Sienge por trás (a posição ou os movimentos)? */
export const stockRefreshing = (refresh: StockRefreshState | undefined) =>
  !!refresh && (refresh.position.status === 'refreshing' || refresh.movements.status === 'refreshing');

/** De quanto em quanto a tela pergunta se a releitura já chegou. A posição costuma levar poucos segundos
 * (poucas páginas); os movimentos de 90 dias, bem mais. Cada pergunta só consulta o servidor do Obra 360:
 * nenhuma delas chama o Sienge. Depois da última, a tela para de perguntar sozinha e fica o "Atualizar". */
const STOCK_POLL_STEPS_MS = [2000, 3000, 5000, 8000, 12_000, 20_000, 30_000, 30_000, 30_000, 30_000];
export const stockPollDelay = (attempt: number): number | null => STOCK_POLL_STEPS_MS[attempt] ?? null;

/** O que a tela passa a mostrar depois de uma resposta de GET /api/estoque. Puro.
 * - Empreiteiros e locais: os da resposta; quando ela não os traz (pedido só da posição), os que a tela tinha.
 * - A tela mostrava uma posição lida e a resposta diz que o Sienge falhou agora (`error` ou `denied`): os
 *   dados da tela CONTINUAM, sem a marca de "atualizando", e `kept` leva o motivo, para o aviso de que não
 *   atualizou. É a última leitura boa do Sienge, com a hora dela, e não um saldo próprio. Obra desligada do
 *   Sienge (`unlinked`) ou servidor sem as variáveis (`unconfigured`) não são falha passageira: a resposta
 *   vale. */
export function nextStockView(current: StockView | null, response: StockWireReady): { data: StockView; kept: string | null } {
  const { available: _available, contractors, locals, ...rest } = response;
  if (current?.sienge.status === 'ok' && (rest.sienge.status === 'error' || rest.sienge.status === 'denied')) {
    const { refresh: _refresh, ...shown } = current;
    return { data: shown, kept: stockSiengeMessage(rest.sienge) };
  }
  return {
    data: { ...rest, contractors: contractors ?? current?.contractors ?? [], locals: locals ?? current?.locals ?? [] },
    kept: null,
  };
}

export function useStock(workId: string) {
  const [state, setState] = useState<StockState>({ status: 'loading' });
  /** A última atualização falhou com dados na tela: eles continuam, e a tela avisa. */
  const [problem, setProblem] = useState<StockReloadProblem | null>(null);
  // O estado também numa referência: a resposta de uma recarga é juntada ao que a tela mostra agora.
  const shown = useRef<{ workId: string; state: StockState }>({ workId, state });
  const set = useCallback(
    (next: StockState) => {
      shown.current = { workId, state: next };
      setState(next);
    },
    [workId],
  );
  /** De duas recargas no ar, vale a que foi pedida por último. */
  const ticket = useRef(0);

  const ready = useCallback(
    () => (shown.current.workId === workId && shown.current.state.status === 'ready' ? shown.current.state.data : null),
    [workId],
  );
  const apply = useCallback(
    (response: StockWire) => {
      if (!response.available) {
        set({ status: 'unavailable' });
        setProblem(null);
        return;
      }
      const next = nextStockView(ready(), response);
      set({ status: 'ready', data: next.data });
      setProblem(next.kept ? { message: next.kept, sessionExpired: false } : null);
    },
    [ready, set],
  );
  const fail = useCallback(
    (error: unknown) => {
      const message = error instanceof Error ? error.message : 'Falha ao carregar o estoque.';
      const expired = error instanceof StockSessionExpiredError;
      // Com dados na tela, a falha não os apaga: fica o aviso, com a hora da leitura que continua valendo.
      if (ready()) setProblem({ message, sessionExpired: expired });
      else set({ status: 'error', message, sessionExpired: expired });
    },
    [ready, set],
  );
  /** Lê de novo. `positionOnly`: só o que vem do Sienge (a tela já tem os empreiteiros e os locais). */
  const reload = useCallback(
    async (options: { positionOnly?: boolean } = {}) => {
      const mine = ++ticket.current;
      try {
        const response = await fetchStock(workId, options.positionOnly === true && ready() !== null);
        if (mine === ticket.current) apply(response);
      } catch (error) {
        if (mine === ticket.current) fail(error);
      }
    },
    [apply, fail, ready, workId],
  );

  useEffect(() => {
    let active = true;
    const mine = ++ticket.current;
    const current = () => active && mine === ticket.current;
    fetchStock(workId)
      .then(response => current() && apply(response))
      .catch(error => current() && fail(error));
    return () => {
      active = false;
    };
  }, [apply, fail, workId]);

  // Enquanto o servidor relê o Sienge por trás, a tela pergunta de novo em instantes e troca os dados quando
  // a leitura nova chega. Aba no fundo não pergunta; ao voltar, pergunta na hora.
  const refreshing = state.status === 'ready' && stockRefreshing(state.data.refresh);
  const polls = useRef(0);
  useEffect(() => {
    if (!refreshing) {
      polls.current = 0;
      return;
    }
    const delay = stockPollDelay(polls.current);
    if (delay === null) return;
    const ask = () => {
      polls.current += 1;
      void reload({ positionOnly: true });
    };
    const timer = window.setTimeout(() => {
      if (!document.hidden) ask();
    }, delay);
    const onVisible = () => {
      if (document.hidden) return;
      window.clearTimeout(timer);
      ask();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // `state` e `problem` entram para a próxima pergunta ser armada depois de cada resposta, boa ou não.
  }, [refreshing, state, problem, reload]);

  /** Grava o comando e aplica o resultado na tela. Lança `Error` com a mensagem do servidor. */
  const execute = useCallback(
    async (command: StockCommand) => {
      const applied = await sendStockCommand(command, workId);
      const current = shown.current;
      if (current.workId === workId && current.state.status === 'ready')
        set({ status: 'ready', data: { ...current.state.data, ...applyStockMutation(current.state.data, applied) } });
      return applied;
    },
    [set, workId],
  );
  return { state, reload, execute, problem };
}
export type StockExecute = ReturnType<typeof useStock>['execute'];

// ----- O lote de saída guardado no aparelho -----

/** O lote em montagem na tela de bipar, guardado no aparelho (22/12/2026). O Android descarta a aba quando
 * a pessoa troca de aplicativo, e o lote vivia só na memória da página: voltava vazio. Agora cada bipada
 * grava o lote no `localStorage`, por obra e por pessoa, e ele volta ao reabrir a tela.
 *
 * O `batchId` é guardado junto, e é ele que impede o envio em dobro: se o lote já tinha sido enviado e a
 * resposta se perdeu, o reenvio do lote recuperado chega à rota com o mesmo `batchId`, e ela responde "já
 * lançado" (ou "confira no Sienge") sem novo lançamento. Por isso o lote recuperado NUNCA ganha um
 * `batchId` novo sozinho. */
export interface ScanDraft {
  batch: ScanBatch;
  /** Quando o lote foi guardado pela última vez (ISO). */
  savedAt: string;
  /** Envios deste lote (deste `batchId`) que ficaram sem resposta: quando o primeiro começou e o que cada
   * um mandou (`scanRequestSignature`). Com isso a tela sabe, quando a rota responde "já lançado", se o que
   * foi lançado é o que está na lista. Nulo: nenhum envio sem resposta. */
  attempt: ScanAttempt | null;
  /** O Sienge não confirmou o envio: a frase que trava o registro até a pessoa conferir lá. */
  uncertain: string | null;
  /** Insumos do lote que não vêm na leitura da obra (achados no cadastro da empresa): o nome volta junto. */
  items: StockItem[];
}
export interface ScanAttempt {
  at: string;
  signatures: string[];
}

/** O lote guardado vale 12 horas: mais velho que isso é de outro turno, e a posição já é outra. */
export const SCAN_DRAFT_MAX_AGE_MS = 12 * 60 * 60 * 1000;
export const scanDraftKey = (workId: string, userId: string) => `obra360:estoque:lote:${workId}:${userId}`;

/** O pedido de saída numa forma comparável: o mesmo conteúdo dá o mesmo texto, em qualquer ordem de bipagem. */
export const scanRequestSignature = (exit: StockExitRequest) =>
  JSON.stringify({ ...exit, lines: [...exit.lines].sort((a, b) => a.itemId.localeCompare(b.itemId)) });

/** A rota respondeu "este lote já estava lançado". O que foi lançado é o que está na lista agora? Só dá para
 * afirmar quando todo envio sem resposta deste lote mandou exatamente o pedido de agora. */
export const scanLaunchedAsShown = (attempt: ScanAttempt | null, signature: string) =>
  !attempt || attempt.signatures.every(sent => sent === signature);

export const serializeScanDraft = (draft: ScanDraft) => JSON.stringify({ v: 1, ...draft });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
const isoTime = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value));
const label = (field: unknown) => (typeof field === 'string' ? field : '');

function draftAppropriation(value: unknown): StockAppropriationOption | null | undefined | 'invalid' {
  if (value === undefined || value === null) return value;
  if (!isRecord(value) || !Number.isInteger(value.buildingUnitId) || !Number.isInteger(value.sheetItemId)) return 'invalid';
  return {
    buildingUnitId: value.buildingUnitId as number,
    sheetItemId: value.sheetItemId as number,
    code: label(value.code),
    description: label(value.description),
    unitName: label(value.unitName),
  };
}

function draftLine(value: unknown): ScanLine | null {
  if (!isRecord(value) || !text(value.itemId, 80) || !value.itemId) return null;
  if (!text(value.quantity, 14) || !text(value.code, STOCK_LIMITS.code)) return null;
  if (value.lineKey !== null && !text(value.lineKey, 80)) return null;
  const appropriation = draftAppropriation(value.appropriation);
  if (appropriation === 'invalid') return null;
  return { itemId: value.itemId, quantity: value.quantity, code: value.code, lineKey: value.lineKey, appropriation };
}

function draftItem(value: unknown): StockItem | null {
  if (!isRecord(value) || !text(value.id, 80) || !value.id || !text(value.name, STOCK_LIMITS.name) || !text(value.unit, STOCK_LIMITS.unit))
    return null;
  return {
    id: value.id,
    name: value.name,
    unit: value.unit,
    category: label(value.category),
    siengeCode: typeof value.siengeCode === 'string' ? value.siengeCode : null,
    siengeResourceId: typeof value.siengeResourceId === 'number' ? value.siengeResourceId : null,
    active: value.active !== false,
    createdBy: label(value.createdBy),
    createdAt: label(value.createdAt),
    updatedAt: label(value.updatedAt),
  };
}

/** Lê o lote guardado. Devolve nulo, e a tela começa um lote novo, quando não há nada, quando o texto não é
 * um lote inteiro e bem formado (uma linha estranha derruba o lote todo: melhor bipar de novo que registrar
 * um lote pela metade), quando está vazio ou quando passou de 12 horas. Puro. */
export function parseScanDraft(raw: string | null | undefined, now: number): ScanDraft | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.v !== 1 || !isoTime(parsed.savedAt) || !isRecord(parsed.batch)) return null;
  const age = now - Date.parse(parsed.savedAt);
  if (age > SCAN_DRAFT_MAX_AGE_MS || age < -60_000) return null;
  const batch = parsed.batch;
  if (!text(batch.batchId, 80) || !batch.batchId) return null;
  if (batch.typeId !== null && !Number.isInteger(batch.typeId)) return null;
  if (!Array.isArray(batch.lines) || !batch.lines.length || batch.lines.length > STOCK_LIMITS.lines) return null;
  const lines: ScanLine[] = [];
  for (const entry of batch.lines) {
    const line = draftLine(entry);
    if (!line || lines.some(other => other.itemId === line.itemId)) return null;
    lines.push(line);
  }
  if (!text(batch.contractor, STOCK_LIMITS.text) || !text(batch.localId, 80) || !text(batch.note, 1000)) return null;
  let attempt: ScanAttempt | null = null;
  if (parsed.attempt !== null && parsed.attempt !== undefined) {
    const read = parsed.attempt;
    if (!isRecord(read) || !isoTime(read.at) || !Array.isArray(read.signatures) || !read.signatures.length) return null;
    if (!read.signatures.every(signature => typeof signature === 'string')) return null;
    attempt = { at: read.at, signatures: read.signatures as string[] };
  }
  if (parsed.uncertain !== null && parsed.uncertain !== undefined && !text(parsed.uncertain, 2000)) return null;
  const items = Array.isArray(parsed.items) ? parsed.items.map(draftItem).filter((item): item is StockItem => item !== null) : [];
  return {
    batch: {
      batchId: batch.batchId,
      typeId: batch.typeId as number | null,
      lines,
      contractor: batch.contractor,
      localId: batch.localId,
      note: batch.note,
    },
    savedAt: parsed.savedAt,
    attempt,
    uncertain: parsed.uncertain || null,
    items,
  };
}

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** O `localStorage` do aparelho, ou nulo onde ele não existe ou está bloqueado (navegação privada). */
function deviceStorage(): DraftStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** O lote guardado desta obra e desta pessoa, ou nulo. O que está guardado e não serve mais é apagado. */
export function readScanDraft(key: string, now = Date.now(), storage: DraftStorage | null = deviceStorage()): ScanDraft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    const draft = parseScanDraft(raw, now);
    if (raw !== null && !draft) storage.removeItem(key);
    return draft;
  } catch {
    return null;
  }
}

/** Guarda o lote; `null` ou lote sem linhas apaga o guardado. Devolve falso quando o aparelho não guardou
 * (sem espaço, armazenamento bloqueado): a tela segue com o lote na memória e avisa. */
export function writeScanDraft(key: string, draft: ScanDraft | null, storage: DraftStorage | null = deviceStorage()): boolean {
  const empty = !draft || !draft.batch.lines.length;
  if (!storage) return empty;
  try {
    if (empty) storage.removeItem(key);
    else storage.setItem(key, serializeScanDraft(draft));
    return true;
  } catch {
    return false;
  }
}
