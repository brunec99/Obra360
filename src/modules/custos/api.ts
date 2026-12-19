'use client';
import { useCallback, useEffect, useState } from 'react';
import type { CostControlReport, CostSnapshotSummary } from '@/domain/cost-control-types';

/** Aba 2.1, Controle de custos (19/12/2026): acesso da tela às rotas /api/custos. Mesmo desenho de `estoque/api.ts`.
 * O formato espelha `CostControlResponse` de `cost-control-repository.ts` (a tela não importa a infraestrutura): o GET
 * monta a tela com a última leitura gravada; o POST de "Atualizar do Sienge" lê de novo e devolve o mesmo formato. */

export interface CostControlData {
  report: CostControlReport;
  /** Resumos das fotos, da mais antiga para a mais nova. */
  history: CostSnapshotSummary[];
  readAt: string | null;
  /** A partir de quando "Atualizar do Sienge" lê de novo; nulo sem leitura. */
  nextRefreshAt: string | null;
  siengeLinked: boolean;
  /** O papel permite ler o Sienge (consulta só vê). */
  canRefresh: boolean;
}
type CostControlResponse = ({ available: true } & CostControlData) | { available: false; error: string };

export type CostControlState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** Sem a migração da tabela das fotos: o motivo vem do servidor. */
  | { status: 'unavailable'; message: string }
  | { status: 'ready'; data: CostControlData };

/** "Atualizar do Sienge" recusado. `nextRefreshAt` vem quando a recusa é o intervalo de uma hora (429). */
export class CostRefreshError extends Error {
  constructor(
    message: string,
    readonly nextRefreshAt: string | null = null,
  ) {
    super(message);
    this.name = 'CostRefreshError';
  }
}

const FALLBACK = 'Falha na comunicação com o servidor.';

async function fetchCostControl(workId: string): Promise<CostControlResponse> {
  const res = await fetch(`/api/custos?${new URLSearchParams({ workId })}`, { cache: 'no-store' });
  const body = (await res.json().catch(() => ({}))) as Partial<CostControlResponse> & { error?: string };
  // 503 também quer dizer "sem a migração", caso a rota passe a responder assim.
  if (res.status === 503) return { available: false, error: body.error ?? FALLBACK };
  if (!res.ok) throw new Error(body.error ?? FALLBACK);
  return body as CostControlResponse;
}

export function useCostControl(workId: string) {
  const [state, setState] = useState<CostControlState>({ status: 'loading' });
  const apply = useCallback((response: CostControlResponse) => {
    if (!response.available) setState({ status: 'unavailable', message: response.error });
    else {
      const { available: _available, ...data } = response;
      setState({ status: 'ready', data });
    }
  }, []);
  const reload = useCallback(async () => {
    try {
      apply(await fetchCostControl(workId));
    } catch (error) {
      setState({ status: 'error', message: error instanceof Error ? error.message : 'Falha ao carregar o controle de custos.' });
    }
  }, [apply, workId]);
  useEffect(() => {
    let active = true;
    fetchCostControl(workId)
      .then(response => active && apply(response))
      .catch(error => active && setState({ status: 'error', message: error instanceof Error ? error.message : 'Falha ao carregar.' }));
    return () => {
      active = false;
    };
  }, [apply, workId]);

  /** Lê o Sienge de novo e grava a foto do dia. Lança `CostRefreshError` com a mensagem do servidor; na recusa pelo
   * intervalo de uma hora, a tela passa a mostrar a hora certa da próxima leitura. */
  const refresh = useCallback(async () => {
    const res = await fetch('/api/custos/atualizar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workId }),
    });
    const body = (await res.json().catch(() => ({}))) as Partial<CostControlResponse> & { error?: string; nextRefreshAt?: string };
    if (res.ok && body.available) {
      apply(body as CostControlResponse);
      return;
    }
    if (res.status === 429 && body.nextRefreshAt) {
      const nextRefreshAt = body.nextRefreshAt;
      setState(current => (current.status === 'ready' ? { status: 'ready', data: { ...current.data, nextRefreshAt } } : current));
      throw new CostRefreshError(body.error ?? 'O Sienge foi lido há menos de uma hora.', nextRefreshAt);
    }
    throw new CostRefreshError(body.error ?? FALLBACK);
  }, [apply, workId]);

  return { state, reload, refresh };
}
