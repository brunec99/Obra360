'use client';
import { useCallback, useEffect, useState } from 'react';
import type { LobScenario, LobScenarioSummary } from '@/domain/lob-scenario';
import { LobApiError } from './lob-api';

/** Cliente dos cenários da Linha de Balanço (16/12/2026): a lista da obra, criar, renomear e excluir. O que se faz
 * DENTRO de um cenário vai pela sessão de `useLob(workId, scenarioId)`; adotar vai como comando (`adopt_scenario`). */

export type LobScenariosState =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'error'; message: string }
  | { status: 'ready'; scenarios: LobScenarioSummary[] };

async function readJson(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new LobApiError((body as { error?: string }).error ?? 'Falha na comunicação com o servidor.', res.status);
  return body;
}
const post = (body: unknown) =>
  fetch('/api/lob/scenarios', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export async function fetchLobScenarios(workId: string): Promise<{ available: boolean; scenarios?: LobScenarioSummary[] }> {
  return readJson(await fetch(`/api/lob/scenarios?workId=${encodeURIComponent(workId)}`, { cache: 'no-store' }));
}
export async function createLobScenario(workId: string, name: string): Promise<LobScenario> {
  return (await readJson(await post({ action: 'create', workId, name }))).scenario;
}
export async function renameLobScenario(id: string, name: string): Promise<void> {
  await readJson(await post({ action: 'rename', id, name }));
}
export async function deleteLobScenario(id: string): Promise<void> {
  await readJson(await post({ action: 'delete', id }));
}

/** A lista de cenários da obra. Sem a migração 0080, `unavailable`: a tela esconde o seletor. */
export function useLobScenarios(workId: string) {
  const [state, setState] = useState<LobScenariosState>({ status: 'loading' });
  const load = useCallback(async () => {
    try {
      const result = await fetchLobScenarios(workId);
      setState(result.available ? { status: 'ready', scenarios: result.scenarios ?? [] } : { status: 'unavailable' });
    } catch (error) {
      setState({ status: 'error', message: error instanceof Error ? error.message : 'Falha ao carregar os cenários.' });
    }
  }, [workId]);
  useEffect(() => {
    let alive = true;
    fetchLobScenarios(workId)
      .then(result => {
        if (alive) setState(result.available ? { status: 'ready', scenarios: result.scenarios ?? [] } : { status: 'unavailable' });
      })
      .catch(error => {
        if (alive) setState({ status: 'error', message: error instanceof Error ? error.message : 'Falha ao carregar os cenários.' });
      });
    return () => {
      alive = false;
    };
  }, [workId]);
  const create = useCallback(
    async (name: string) => {
      const scenario = await createLobScenario(workId, name);
      await load();
      return scenario;
    },
    [workId, load],
  );
  const rename = useCallback(
    async (id: string, name: string) => {
      await renameLobScenario(id, name);
      await load();
    },
    [load],
  );
  const remove = useCallback(
    async (id: string) => {
      await deleteLobScenario(id);
      await load();
    },
    [load],
  );
  return { state, reload: load, create, rename, remove };
}
