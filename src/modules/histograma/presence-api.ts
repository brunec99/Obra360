'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  PRESENCE_LIMITS,
  isPresenceMark,
  isPresenceShift,
  refreshFromPortal,
  type PresenceCommand,
  type PresenceCopyResult,
  type PresenceEntry,
  type PresenceList,
  type PresenceResponse,
  type PresenceShift,
} from '@/domain/presence';

/** Cliente da lista de presença (03/12/2026, Histograma 3.2). GET /api/histograma/presenca traz a lista do dia e
 * turno, a anterior, a leitura do portal e as últimas funções; POST grava o rascunho inteiro (`save`), copia
 * (`copy`: relê o portal, guarda a cópia, manda o e-mail e preenche a Folha do dia) ou descarta (`discard`). O
 * rascunho é gravado sozinho, 600 ms depois da última mudança; 409 = alguém gravou antes, e a tela recarrega.
 *
 * Desde 22/12/2026 (pacote D6): o turno padrão depois do meio-dia de Brasília é a tarde; o que foi marcado e ainda não
 * voltou gravado do servidor fica espelhado no localStorage deste navegador (por obra, dia e turno) e volta se a
 * página recarregar, o celular descartar a aba ou a gravação falhar; e 401 (sessão vencida) vira um erro próprio, para
 * a tela oferecer "Entrar de novo" sem perder as marcações. O que vai ao servidor não mudou. */

export type PresenceReady = Extract<PresenceResponse, { available: true }>;

/** 409 da gravação: outra pessoa (ou outra aba) gravou esta lista depois da versão que a tela tem. */
export class PresenceConflictError extends Error {}

/** 401: a sessão venceu. A tela mostra "Entrar de novo" e as marcações ficam no aparelho para gravar depois. */
export class PresenceSessionExpiredError extends Error {
  constructor() {
    super('Sua sessão expirou. Entre de novo para gravar.');
    this.name = 'PresenceSessionExpiredError';
  }
}

// ─── Turno padrão ───────────────────────────────────────────────────────────────

/** O dia civil e a hora (0 a 23) de um instante no fuso de Brasília, o mesmo "hoje" do resto do sistema
 * (`todayInSaoPaulo`). O fuso do aparelho não entra: celular com o fuso errado não troca o turno. */
export function brasiliaDayAndHour(now: Date): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? '';
  return { day: `${part('year')}-${part('month')}-${part('day')}`, hour: Number(part('hour')) % 24 };
}

/** O turno com que a lista abre quando a pessoa não escolheu nenhum: a tarde, se a lista é a de hoje e já passou do
 * meio-dia em Brasília; a manhã em qualquer outro caso (antes do meio-dia, ou lista de outro dia). */
export function defaultPresenceShift(day: string, now: Date): PresenceShift {
  const brasilia = brasiliaDayAndHour(now);
  return day === brasilia.day && brasilia.hour >= 12 ? 'tarde' : 'manha';
}

// ─── Marcações guardadas no aparelho ────────────────────────────────────────────

/* O espelho do rascunho. Cada mudança da lista vai na hora para o localStorage (uma chave por obra, dia e turno) e sai
 * quando a gravação volta com sucesso. Fica junto a versão da lista gravada sobre a qual a pessoa marcava
 * (`baseUpdatedAt`): ao reabrir, com a mesma versão no servidor as marcações voltam para a tela; com outra (alguém
 * gravou depois), a tela só oferece, e a pessoa escolhe. As funções daqui até `stalePresenceDraftKeys` são puras. */

export const PRESENCE_DRAFT_PREFIX = 'obra360.presenca.rascunho.v1.';
export const PRESENCE_DRAFT_VERSION = 1;
/** Marcação guardada há mais dias que isto sai do aparelho sem voltar para a tela: a lista daquele dia já é registro. */
export const PRESENCE_DRAFT_MAX_AGE_DAYS = 7;

export interface StoredPresenceDraft {
  v: typeof PRESENCE_DRAFT_VERSION;
  workId: string;
  day: string;
  shift: PresenceShift;
  entries: PresenceEntry[];
  /** `updatedAt` da lista gravada quando estas marcações foram feitas; `null` = ainda não havia lista gravada. */
  baseUpdatedAt: string | null;
  /** Instante ISO da última marcação guardada. */
  savedAt: string;
  /** Nome de quem marcava: aparelho dividido não mistura as marcações de duas pessoas sem avisar. */
  author: string;
}

export const presenceDraftKey = (workId: string, day: string, shift: PresenceShift) => `${PRESENCE_DRAFT_PREFIX}${workId}.${day}.${shift}`;

/** A obra, o dia e o turno de uma chave do espelho; `null` se a chave não é do espelho. */
export function parsePresenceDraftKey(key: string): { workId: string; day: string; shift: PresenceShift } | null {
  if (!key.startsWith(PRESENCE_DRAFT_PREFIX)) return null;
  const parts = key.slice(PRESENCE_DRAFT_PREFIX.length).split('.');
  const shift = parts.pop();
  const day = parts.pop() ?? '';
  const workId = parts.join('.');
  if (!workId || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !isPresenceShift(shift)) return null;
  return { workId, day, shift };
}

export function serializePresenceDraft(input: Omit<StoredPresenceDraft, 'v'>): string {
  return JSON.stringify({ v: PRESENCE_DRAFT_VERSION, ...input });
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNullOrString = (value: unknown): value is string | null => value === null || typeof value === 'string';

function isStoredEntry(value: unknown): value is PresenceEntry {
  if (!isObject(value)) return false;
  const manual = value.manual;
  return (
    typeof value.key === 'string' &&
    value.key !== '' &&
    (value.source === 'portal' || value.source === 'avulso') &&
    isNullOrString(value.workerId) &&
    typeof value.name === 'string' &&
    typeof value.company === 'string' &&
    isNullOrString(value.portalCompany) &&
    typeof value.role === 'string' &&
    isPresenceMark(value.portalMark) &&
    typeof value.portalReason === 'string' &&
    (manual === null ||
      (isObject(manual) &&
        isPresenceMark(manual.mark) &&
        typeof manual.reason === 'string' &&
        typeof manual.by === 'string' &&
        typeof manual.byName === 'string' &&
        typeof manual.at === 'string'))
  );
}

/** Lê o que estava guardado. Texto corrompido, outra versão do formato, outra obra, dia ou turno, ou pessoa fora do
 * formato da lista: `undefined`, e a tela apaga a chave. */
export function parsePresenceDraft(
  raw: string | null | undefined,
  workId: string,
  day: string,
  shift: PresenceShift,
): StoredPresenceDraft | undefined {
  if (!raw) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isObject(value) || value.v !== PRESENCE_DRAFT_VERSION) return undefined;
  if (value.workId !== workId || value.day !== day || value.shift !== shift) return undefined;
  if (typeof value.savedAt !== 'string' || Number.isNaN(Date.parse(value.savedAt))) return undefined;
  if (!isNullOrString(value.baseUpdatedAt) || typeof value.author !== 'string') return undefined;
  const entries = value.entries;
  if (!Array.isArray(entries) || entries.length > PRESENCE_LIMITS.entries || !entries.every(isStoredEntry)) return undefined;
  if (new Set(entries.map(entry => entry.key)).size !== entries.length) return undefined;
  return value as unknown as StoredPresenceDraft;
}

/** O que a pessoa decide em cada linha (quem está, em que ordem, a função, a marca à mão e, no avulso, nome e
 * empresa). As marcas do portal ficam de fora: o servidor as refaz a cada gravação. */
const entrySignature = (entry: PresenceEntry) =>
  JSON.stringify([
    entry.key,
    entry.role,
    entry.manual?.mark ?? '',
    entry.manual?.reason ?? '',
    entry.source === 'avulso' ? entry.name : '',
    entry.source === 'avulso' ? entry.company : '',
  ]);

/** Duas listas iguais naquilo que a pessoa marca. */
export function samePresenceEntries(a: readonly PresenceEntry[], b: readonly PresenceEntry[]): boolean {
  return a.length === b.length && a.every((entry, at) => entrySignature(entry) === entrySignature(b[at]));
}

const DAY_MS = 86_400_000;
const isStaleDraft = (savedAt: string, now: Date) => now.getTime() - Date.parse(savedAt) > PRESENCE_DRAFT_MAX_AGE_DAYS * DAY_MS;

export type PresenceDraftRecovery =
  | { kind: 'none' }
  /** Havia chave, mas sem nada a recuperar (inválida, velha demais ou igual ao gravado): apagar. */
  | { kind: 'discard' }
  /** A lista gravada é a mesma de quando a pessoa marcava: as marcações voltam para a tela, com aviso. */
  | { kind: 'restore'; draft: StoredPresenceDraft }
  /** A lista gravada mudou depois (`changed`) ou as marcações são de outra pessoa (`author`): a tela só oferece. */
  | { kind: 'ask'; draft: StoredPresenceDraft; reason: 'changed' | 'author' };

/** O que fazer com o que estava guardado no aparelho ao abrir a lista. Marcação guardada nunca passa por cima de
 * lista gravada depois dela sem a pessoa ver: nesse caso a tela mostra a lista gravada e pergunta. */
export function recoverPresenceDraft(input: {
  raw: string | null | undefined;
  workId: string;
  day: string;
  shift: PresenceShift;
  list: Pick<PresenceList, 'entries' | 'updatedAt'> | null;
  canEdit: boolean;
  author: string;
  now: Date;
}): PresenceDraftRecovery {
  if (!input.raw) return { kind: 'none' };
  const draft = parsePresenceDraft(input.raw, input.workId, input.day, input.shift);
  if (!draft || isStaleDraft(draft.savedAt, input.now)) return { kind: 'discard' };
  // Quem só consulta não grava: a chave fica onde está (sai sozinha pela idade), sem aparecer.
  if (!input.canEdit) return { kind: 'none' };
  if (samePresenceEntries(draft.entries, input.list?.entries ?? [])) return { kind: 'discard' };
  if (draft.baseUpdatedAt !== (input.list?.updatedAt ?? null)) return { kind: 'ask', draft, reason: 'changed' };
  if (draft.author !== input.author) return { kind: 'ask', draft, reason: 'author' };
  return { kind: 'restore', draft };
}

/** As chaves do espelho que já podem sair do aparelho: guardadas há mais de `PRESENCE_DRAFT_MAX_AGE_DAYS` dias ou
 * ilegíveis. Chaves de outras telas não entram. */
export function stalePresenceDraftKeys(items: readonly { key: string; raw: string | null }[], now: Date): string[] {
  return items
    .filter(({ key, raw }) => {
      const target = parsePresenceDraftKey(key);
      if (!target) return key.startsWith(PRESENCE_DRAFT_PREFIX);
      const draft = parsePresenceDraft(raw, target.workId, target.day, target.shift);
      return !draft || isStaleDraft(draft.savedAt, now);
    })
    .map(({ key }) => key);
}

/** As outras listas desta obra com marcações guardadas no aparelho (outro dia ou outro turno), da mais recente para a
 * mais antiga. A tela mostra o atalho: sem ele, marcação guardada num turno que não é o que abre sozinho ficaria
 * escondida. Dia futuro não entra (não se monta lista de dia futuro). */
export function otherPresenceDrafts(
  keys: readonly string[],
  workId: string,
  day: string,
  shift: PresenceShift,
  today: string,
): { day: string; shift: PresenceShift }[] {
  return keys
    .map(parsePresenceDraftKey)
    .filter((target): target is NonNullable<typeof target> => target !== null && target.workId === workId && target.day <= today)
    .filter(target => target.day !== day || target.shift !== shift)
    .map(({ day, shift }) => ({ day, shift }))
    .sort((a, b) => b.day.localeCompare(a.day) || b.shift.localeCompare(a.shift));
}

/** "22/12 às 14:32", em Brasília: quando as marcações foram guardadas. */
export function presenceDraftMoment(savedAt: string): string {
  if (Number.isNaN(Date.parse(savedAt))) return '';
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(savedAt));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('day')}/${part('month')} às ${part('hour')}:${part('minute')}`;
}

/* O acesso ao localStorage. Navegador com o armazenamento bloqueado ou cheio lança erro: o espelho é uma rede de
 * segurança, então a falha não derruba a tela (a gravação no servidor segue igual) e só muda o texto dos avisos. */
function deviceStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}
const draftListeners = new Set<() => void>();
const notifyDrafts = () => draftListeners.forEach(listener => listener());
function readStoredDraft(key: string): string | null {
  try {
    return deviceStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function writeStoredDraft(key: string, value: string): boolean {
  try {
    const storage = deviceStorage();
    if (!storage) return false;
    storage.setItem(key, value);
    notifyDrafts();
    return true;
  } catch {
    return false;
  }
}
function removeStoredDraft(key: string) {
  try {
    deviceStorage()?.removeItem(key);
    notifyDrafts();
  } catch {
    // Sem acesso ao armazenamento não há o que apagar.
  }
}
function storedDraftKeys(): string[] {
  try {
    const storage = deviceStorage();
    if (!storage) return [];
    const keys: string[] = [];
    for (let at = 0; at < storage.length; at++) {
      const key = storage.key(at);
      if (key?.startsWith(PRESENCE_DRAFT_PREFIX)) keys.push(key);
    }
    return keys.sort();
  } catch {
    return [];
  }
}

/** Limpa do aparelho as marcações velhas demais ou ilegíveis. A tela chama uma vez ao abrir. */
export function pruneStoredPresenceDrafts(now: Date = new Date()) {
  const items = storedDraftKeys().map(key => ({ key, raw: readStoredDraft(key) }));
  for (const key of stalePresenceDraftKeys(items, now)) removeStoredDraft(key);
}

function subscribeDrafts(listener: () => void) {
  draftListeners.add(listener);
  // Outra aba deste navegador guardou ou apagou marcações.
  window.addEventListener('storage', listener);
  return () => {
    draftListeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}
const draftKeysSnapshot = () => storedDraftKeys().join('\n');
const noDraftKeys = () => '';

/** As outras listas desta obra com marcações guardadas neste aparelho; acompanha o que esta aba e as outras guardam. */
export function useOtherPresenceDrafts(workId: string, day: string, shift: PresenceShift, today: string) {
  const snapshot = useSyncExternalStore(subscribeDrafts, draftKeysSnapshot, noDraftKeys);
  return otherPresenceDrafts(snapshot ? snapshot.split('\n') : [], workId, day, shift, today);
}

// ─── Chamadas ───────────────────────────────────────────────────────────────────

async function readJson<T>(res: Response): Promise<T> {
  // Sessão vencida: a API responde 401, ou o proxy desvia para o login (a resposta deixa de ser JSON da API). O mesmo
  // teste do Diário de Obra (`diario/api.ts`).
  if (res.status === 401 || (res.redirected && new URL(res.url).pathname.startsWith('/login'))) throw new PresenceSessionExpiredError();
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (res.status === 409) throw new PresenceConflictError(body.error ?? 'Outra pessoa gravou esta lista antes.');
  if (!res.ok) throw new Error(body.error ?? 'Falha na comunicação com o servidor.');
  return body as T;
}

export async function fetchPresence(workId: string, day: string, shift: PresenceShift): Promise<PresenceResponse> {
  const query = new URLSearchParams({ workId, day, shift });
  return readJson(await fetch(`/api/histograma/presenca?${query}`, { cache: 'no-store' }));
}

async function postPresence<T>(workId: string, command: PresenceCommand): Promise<T> {
  return readJson(
    await fetch(`/api/histograma/presenca?workId=${encodeURIComponent(workId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    }),
  );
}

export const savePresence = (workId: string, command: Extract<PresenceCommand, { type: 'save' }>) =>
  postPresence<{ list: PresenceList }>(workId, command);
export const copyPresence = (workId: string, day: string, shift: PresenceShift) =>
  postPresence<PresenceCopyResult>(workId, { type: 'copy', day, shift });
export const discardPresence = (workId: string, day: string, shift: PresenceShift) =>
  postPresence<{ ok: true }>(workId, { type: 'discard', day, shift });

export type PresenceState =
  | { status: 'loading' }
  | { status: 'error'; message: string; sessionExpired?: boolean }
  | { status: 'unavailable' }
  | { status: 'ready'; data: PresenceReady; token: number };

type Loaded = { key: string; state: Exclude<PresenceState, { status: 'loading' }> };

/** A lista de uma obra num dia e turno. Ao trocar de dia ou turno o estado volta a "carregando" sem efeito síncrono:
 * a resposta guardada é de outra chave. `reload` relê no lugar (o portal também) e troca o `token`, que a tela usa
 * para remontar o rascunho com a versão gravada. */
export function usePresence(workId: string, day: string, shift: PresenceShift) {
  const key = `${workId}|${day}|${shift}`;
  const [loaded, setLoaded] = useState<Loaded>();
  const tokens = useRef(0);
  const load = useCallback(async (workId: string, day: string, shift: PresenceShift, key: string, isActive: () => boolean) => {
    try {
      const response = await fetchPresence(workId, day, shift);
      if (!isActive()) return;
      tokens.current += 1;
      setLoaded({
        key,
        state: response.available ? { status: 'ready', data: response, token: tokens.current } : { status: 'unavailable' },
      });
    } catch (error) {
      if (!isActive()) return;
      setLoaded({
        key,
        state: {
          status: 'error',
          message: error instanceof Error ? error.message : 'Falha ao carregar a lista.',
          sessionExpired: error instanceof PresenceSessionExpiredError,
        },
      });
    }
  }, []);
  useEffect(() => {
    let active = true;
    void load(workId, day, shift, key, () => active);
    return () => {
      active = false;
    };
  }, [load, workId, day, shift, key]);
  const reload = useCallback(() => load(workId, day, shift, key, () => true), [load, workId, day, shift, key]);
  const state: PresenceState = loaded?.key === key ? loaded.state : { status: 'loading' };
  return { state, reload };
}

/** `restored`: as marcações da tela vieram do aparelho e ainda não foram gravadas (a pessoa confere e grava). */
export type DraftSync = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'restored';

/** O rascunho da lista na tela. Cada mudança vai para o estado na hora e é gravada 600 ms depois da última, uma
 * gravação de cada vez, sempre com a versão (`updatedAt`) que a tela tem. A resposta do servidor (marcas do portal
 * relidas, autor e hora da marca à mão) substitui o rascunho só se nada mudou enquanto ela vinha.
 *
 * Enquanto a gravação não volta com sucesso, as marcações ficam também no aparelho (ver "Marcações guardadas no
 * aparelho", acima). Ao montar, o que estava guardado volta para a tela (`restoredAt`) ou é só oferecido (`offer`). */
export function usePresenceDraft({
  workId,
  day,
  shift,
  initial,
  author,
  onConflict,
  onSuperseded,
}: {
  workId: string;
  day: string;
  shift: PresenceShift;
  initial: PresenceReady;
  /** Nome de quem está marcando; vai junto com as marcações guardadas no aparelho. */
  author: string;
  onConflict: (message: string) => void;
  /** Outra aba deste navegador já gravou (ou descartou) as marcações que esta aba ainda tinha por gravar. */
  onSuperseded: () => void;
}) {
  const storageKey = presenceDraftKey(workId, day, shift);
  // Lido uma vez, na montagem: a tela remonta a cada dia, turno ou leitura nova (`token`).
  const [recovery] = useState<PresenceDraftRecovery>(() =>
    recoverPresenceDraft({
      raw: readStoredDraft(storageKey),
      workId,
      day,
      shift,
      list: initial.list,
      canEdit: initial.canEdit,
      author,
      now: new Date(),
    }),
  );
  const restored = recovery.kind === 'restore' ? recovery.draft : null;
  const portal = initial.portal;
  const withPortalMarks = useCallback(
    (entries: PresenceEntry[]) => (portal.status === 'ok' ? refreshFromPortal(entries, portal.workers) : entries),
    [portal],
  );
  const startEntries = () => withPortalMarks(restored ? restored.entries : (initial.list?.entries ?? []));
  const [entries, setEntries] = useState<PresenceEntry[]>(startEntries);
  const [list, setList] = useState<PresenceList | null>(initial.list);
  const [sync, setSync] = useState<DraftSync>(restored ? 'restored' : initial.list ? 'saved' : 'idle');
  const [error, setError] = useState<string>();
  const [sessionExpired, setSessionExpired] = useState(false);
  const [restoredAt, setRestoredAt] = useState<string | null>(restored?.savedAt ?? null);
  const [offer, setOffer] = useState(recovery.kind === 'ask' ? { draft: recovery.draft, reason: recovery.reason } : null);
  const [mirrorFailed, setMirrorFailed] = useState(false);
  const entriesRef = useRef(entries);
  const listRef = useRef(list);
  // Marcações recuperadas do aparelho contam como mudança ainda não gravada.
  const version = useRef(restored ? 1 : 0);
  const savedVersion = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inflight = useRef<Promise<boolean> | null>(null);
  const conflicted = useRef(false);
  /** A última gravação falhou: ao voltar para a aba ou voltar o sinal, tenta de novo sozinha. */
  const failed = useRef(false);
  /** As marcações da tela são só as recuperadas, sem nenhum gesto depois: quem grava é o botão do aviso. */
  const untouchedRestore = useRef(restored !== null);
  /** O aparelho está guardando (a última escrita deu certo, ou a chave já estava lá). */
  const mirrored = useRef(restored !== null);
  const authorRef = useRef(author);
  const conflictHandler = useRef(onConflict);
  const supersededHandler = useRef(onSuperseded);
  useEffect(() => {
    conflictHandler.current = onConflict;
    supersededHandler.current = onSuperseded;
    authorRef.current = author;
  }, [onConflict, onSuperseded, author]);

  // A chave guardada não tinha nada a recuperar (ilegível, velha demais ou igual à lista gravada): sai do aparelho.
  useEffect(() => {
    if (recovery.kind === 'discard') removeStoredDraft(storageKey);
  }, [recovery, storageKey]);

  /** Põe o espelho do aparelho em dia: com mudança por gravar, guarda a lista da tela e a versão gravada sobre a qual
   * ela foi marcada; sem nada por gravar, apaga a chave. */
  const persist = useCallback(() => {
    if (version.current === savedVersion.current) {
      removeStoredDraft(storageKey);
      return;
    }
    const ok = writeStoredDraft(
      storageKey,
      serializePresenceDraft({
        workId,
        day,
        shift,
        entries: entriesRef.current,
        baseUpdatedAt: listRef.current?.updatedAt ?? null,
        savedAt: new Date().toISOString(),
        author: authorRef.current,
      }),
    );
    mirrored.current = ok;
    setMirrorFailed(!ok);
  }, [storageKey, workId, day, shift]);

  const saveLoop = useCallback(async (): Promise<boolean> => {
    while (version.current !== savedVersion.current && !conflicted.current) {
      const sending = version.current;
      setSync('saving');
      try {
        const { list: saved } = await savePresence(workId, {
          type: 'save',
          day,
          shift,
          entries: entriesRef.current,
          baseUpdatedAt: listRef.current?.updatedAt ?? null,
        });
        listRef.current = saved;
        setList(saved);
        savedVersion.current = sending;
        if (version.current === sending) {
          entriesRef.current = saved.entries;
          setEntries(saved.entries);
        }
        // Gravou: a chave do aparelho sai; se a lista mudou de novo enquanto a resposta vinha, o espelho passa a valer
        // sobre a versão recém-gravada.
        persist();
        failed.current = false;
        setError(undefined);
        setSessionExpired(false);
      } catch (failure) {
        const message = failure instanceof Error ? failure.message : 'Falha ao gravar o rascunho.';
        failed.current = true;
        setSync('error');
        setError(message);
        if (failure instanceof PresenceSessionExpiredError) setSessionExpired(true);
        if (failure instanceof PresenceConflictError) {
          conflicted.current = true;
          conflictHandler.current(message);
        }
        return false;
      }
    }
    if (conflicted.current) return false;
    setSync('saved');
    setRestoredAt(null);
    return true;
  }, [workId, day, shift, persist]);

  /** Grava já o que estiver pendente (antes de copiar, trocar de dia ou reler o portal). */
  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    untouchedRestore.current = false;
    while (inflight.current) await inflight.current;
    if (version.current === savedVersion.current) return !conflicted.current;
    const run = saveLoop().finally(() => {
      inflight.current = null;
    });
    inflight.current = run;
    return run;
  }, [saveLoop]);

  const update = useCallback(
    (change: (current: PresenceEntry[]) => PresenceEntry[]) => {
      if (conflicted.current) return;
      const next = change(entriesRef.current);
      if (next === entriesRef.current) return;
      entriesRef.current = next;
      setEntries(next);
      version.current += 1;
      untouchedRestore.current = false;
      // Antes de qualquer espera: se a aba morrer nos próximos 600 ms, a marcação já está no aparelho.
      persist();
      setSync('pending');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 600);
    },
    [flush, persist],
  );

  /** Copia: grava o pendente e pede a cópia. A resposta traz a lista como ficou (com a cópia no histórico). */
  const copy = useCallback(async (): Promise<PresenceCopyResult | null> => {
    if (!(await flush())) return null;
    let result: PresenceCopyResult;
    try {
      result = await copyPresence(workId, day, shift);
    } catch (failure) {
      if (failure instanceof PresenceSessionExpiredError) setSessionExpired(true);
      throw failure;
    }
    setSessionExpired(false);
    listRef.current = result.list;
    setList(result.list);
    if (version.current === savedVersion.current) {
      entriesRef.current = result.list.entries;
      setEntries(result.list.entries);
    }
    return result;
  }, [flush, workId, day, shift]);

  /** Desiste das marcações recuperadas do aparelho: a tela volta à lista gravada e a chave sai. Só vale parado (sem
   * gravação em andamento), para a resposta de uma gravação não repor o que a pessoa acabou de descartar. */
  const discardRestored = useCallback(() => {
    if (inflight.current || conflicted.current) return;
    clearTimeout(timer.current);
    const back = withPortalMarks(listRef.current?.entries ?? []);
    entriesRef.current = back;
    setEntries(back);
    savedVersion.current = version.current;
    untouchedRestore.current = false;
    failed.current = false;
    persist();
    setSync(listRef.current ? 'saved' : 'idle');
    setError(undefined);
    setSessionExpired(false);
    setRestoredAt(null);
  }, [persist, withPortalMarks]);

  /** A pessoa escolheu as marcações do aparelho no lugar da lista gravada depois delas: entram como uma mudança comum
   * (gravação em 600 ms, sobre a versão que a tela tem). */
  const acceptOffer = useCallback(() => {
    if (!offer) return;
    const mine = withPortalMarks(offer.draft.entries);
    setOffer(null);
    update(() => mine);
  }, [offer, update, withPortalMarks]);

  /** A pessoa dispensou as marcações oferecidas: saem do aparelho (se ela já mexeu na lista, o espelho segue com o que
   * está na tela). */
  const dismissOffer = useCallback(() => {
    setOffer(null);
    persist();
  }, [persist]);

  /** A lista foi descartada no servidor e a tela vai reler: o que o aparelho guardava dela sai, e esta montagem não
   * grava mais nada (senão a gravação pendente da saída recriaria a lista que acabou de ser descartada). */
  const forget = useCallback(() => {
    clearTimeout(timer.current);
    conflicted.current = true;
    removeStoredDraft(storageKey);
  }, [storageKey]);

  /** Erro de uma chamada feita pela tela (descartar): sessão vencida também acende o aviso de "Entrar de novo". */
  const noteFailure = useCallback((failure: unknown) => {
    if (failure instanceof PresenceSessionExpiredError) setSessionExpired(true);
  }, []);

  // Saiu da tela (outra visão, outro dia) com mudança pendente: grava sem esperar. Fechar a aba pede confirmação.
  // Marcações só recuperadas, sem nenhum gesto, não são gravadas na saída: continuam no aparelho e voltam com o aviso.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (version.current !== savedVersion.current && !conflicted.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      if (version.current !== savedVersion.current && !conflicted.current && !untouchedRestore.current) void flush();
    };
  }, [flush]);

  /** A chave do aparelho sumiu com marcação por gravar nesta montagem: outra aba deste navegador (a aberta pelo "Entrar
   * de novo", por exemplo) ou uma gravação que ficou para trás já gravou ou descartou essas marcações. Em vez de gravar
   * por cima, esta montagem guarda de volta o que tem e pede a releitura: se a lista gravada for igual, a chave sai sem
   * aviso; se for outra, as marcações daqui voltam como oferta. Nada se perde nos dois casos. Devolve `false` quando
   * não é o caso (a chave está lá, ou o aparelho não está guardando) e a gravação deve seguir normalmente. */
  const yieldToSavedCopy = useCallback((): boolean => {
    if (conflicted.current || inflight.current || version.current === savedVersion.current) return false;
    if (!mirrored.current || readStoredDraft(storageKey) !== null) return false;
    // Trava antes de escrever: a escrita avisa quem acompanha as chaves, inclusive esta montagem.
    conflicted.current = true;
    clearTimeout(timer.current);
    persist();
    if (!mirrored.current) {
      // O aparelho não guardou: reler agora perderia as marcações. Segue pela gravação comum.
      conflicted.current = false;
      return false;
    }
    supersededHandler.current();
    return true;
  }, [persist, storageKey]);

  // A gravação falhou (sessão vencida, sem sinal) e a pessoa voltou para a aba, ou o sinal voltou: tenta de novo
  // sozinha, a não ser que outra aba já tenha cuidado dessas marcações (`yieldToSavedCopy`).
  useEffect(() => {
    const resume = () => {
      if (document.visibilityState !== 'visible' || !failed.current || conflicted.current || inflight.current) return;
      if (version.current === savedVersion.current) return;
      if (!yieldToSavedCopy()) void flush();
    };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [flush, yieldToSavedCopy]);

  // O mesmo na hora em que a chave some (aviso desta aba ou evento `storage` de outra), sem esperar a pessoa voltar.
  useEffect(() => subscribeDrafts(() => void yieldToSavedCopy()), [yieldToSavedCopy]);

  return {
    entries,
    list,
    sync,
    error,
    update,
    flush,
    copy,
    /** A última chamada voltou 401: a tela mostra "Entrar de novo". */
    sessionExpired,
    /** Quando foram guardadas as marcações recuperadas do aparelho que estão na tela sem gravar; `null` se não há. */
    restoredAt,
    discardRestored,
    /** Marcações do aparelho que não voltaram para a tela sozinhas: a pessoa escolhe usar ou dispensar. */
    offer,
    acceptOffer,
    dismissOffer,
    /** O aparelho não está conseguindo guardar as marcações (armazenamento cheio ou bloqueado). */
    mirrorFailed,
    noteFailure,
    forget,
  };
}
