'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  refreshFromPortal,
  type PresenceCommand,
  type PresenceCopyResult,
  type PresenceEntry,
  type PresenceList,
  type PresenceResponse,
  type PresenceShift,
} from '@/domain/presence';

/** Cliente da lista de presença (03/12/2026, Histograma 2.2). GET /api/histograma/presenca traz a lista do dia e
 * turno, a anterior, a leitura do portal e as últimas funções; POST grava o rascunho inteiro (`save`), copia
 * (`copy`: relê o portal, guarda a cópia, manda o e-mail e preenche a Folha do dia) ou descarta (`discard`). O
 * rascunho é gravado sozinho, 600 ms depois da última mudança; 409 = alguém gravou antes, e a tela recarrega. */

export type PresenceReady = Extract<PresenceResponse, { available: true }>;

/** 409 da gravação: outra pessoa (ou outra aba) gravou esta lista depois da versão que a tela tem. */
export class PresenceConflictError extends Error {}

async function readJson<T>(res: Response): Promise<T> {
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
  | { status: 'error'; message: string }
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
      setLoaded({ key, state: { status: 'error', message: error instanceof Error ? error.message : 'Falha ao carregar a lista.' } });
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

export type DraftSync = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

/** O rascunho da lista na tela. Cada mudança vai para o estado na hora e é gravada 600 ms depois da última, uma
 * gravação de cada vez, sempre com a versão (`updatedAt`) que a tela tem. A resposta do servidor (marcas do portal
 * relidas, autor e hora da marca à mão) substitui o rascunho só se nada mudou enquanto ela vinha. */
export function usePresenceDraft({
  workId,
  day,
  shift,
  initial,
  onConflict,
}: {
  workId: string;
  day: string;
  shift: PresenceShift;
  initial: PresenceReady;
  onConflict: (message: string) => void;
}) {
  const startEntries = () =>
    initial.list && initial.portal.status === 'ok'
      ? refreshFromPortal(initial.list.entries, initial.portal.workers)
      : (initial.list?.entries ?? []);
  const [entries, setEntries] = useState<PresenceEntry[]>(startEntries);
  const [list, setList] = useState<PresenceList | null>(initial.list);
  const [sync, setSync] = useState<DraftSync>(initial.list ? 'saved' : 'idle');
  const [error, setError] = useState<string>();
  const entriesRef = useRef(entries);
  const listRef = useRef(list);
  const version = useRef(0);
  const savedVersion = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inflight = useRef<Promise<boolean> | null>(null);
  const conflicted = useRef(false);
  const conflictHandler = useRef(onConflict);
  useEffect(() => {
    conflictHandler.current = onConflict;
  }, [onConflict]);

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
        setError(undefined);
      } catch (failure) {
        const message = failure instanceof Error ? failure.message : 'Falha ao gravar o rascunho.';
        setSync('error');
        setError(message);
        if (failure instanceof PresenceConflictError) {
          conflicted.current = true;
          conflictHandler.current(message);
        }
        return false;
      }
    }
    if (conflicted.current) return false;
    setSync('saved');
    return true;
  }, [workId, day, shift]);

  /** Grava já o que estiver pendente (antes de copiar, trocar de dia ou reler o portal). */
  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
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
      setSync('pending');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 600);
    },
    [flush],
  );

  /** Copia: grava o pendente e pede a cópia. A resposta traz a lista como ficou (com a cópia no histórico). */
  const copy = useCallback(async (): Promise<PresenceCopyResult | null> => {
    if (!(await flush())) return null;
    const result = await copyPresence(workId, day, shift);
    listRef.current = result.list;
    setList(result.list);
    if (version.current === savedVersion.current) {
      entriesRef.current = result.list.entries;
      setEntries(result.list.entries);
    }
    return result;
  }, [flush, workId, day, shift]);

  // Saiu da tela (outra visão, outro dia) com mudança pendente: grava sem esperar. Fechar a aba pede confirmação.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (version.current !== savedVersion.current && !conflicted.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      if (version.current !== savedVersion.current && !conflicted.current) void flush();
    };
  }, [flush]);

  return { entries, list, sync, error, update, flush, copy };
}
