'use client';
import { useCallback, useEffect, useState } from 'react';
import type {
  StockApplied,
  StockCatalogResponse,
  StockCommand,
  StockData,
  StockLocal,
  StockPortfolioResponse,
  StockResponse,
  StockSiengeState,
} from '@/domain/stock';
import { applyStockMutation } from '@/application/use-cases/stock-commands';

/** Aba 2.5, Estoque: acesso da tela às rotas /api/estoque. Mesmo desenho de `histograma/api.ts`. A posição
 * vem do Sienge: `sienge` diz como foi a leitura e, fora do `ok`, `data` traz só o cadastro e os mínimos. */

export interface StockView extends StockData {
  canEdit: boolean;
  canManage: boolean;
  contractors: string[];
  locals: StockLocal[];
  siengeLinked: boolean;
  sienge: StockSiengeState;
}
export type StockState =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'unavailable' } | { status: 'ready'; data: StockView };

/** Resultado de POST /api/estoque/sienge: quantos insumos do Sienge entraram ou foram atualizados no
 * cadastro; `nextReadAt` (ISO) quando a leitura foi recusada por ter sido feita há pouco. */
export interface StockSiengeImport {
  imported: number;
  updated: number;
  total: number;
  nextReadAt?: string;
}

async function readJson(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? 'Falha na comunicação com o servidor.');
  return body;
}
const query = (workId: string, extra: Record<string, string> = {}) => new URLSearchParams({ workId, ...extra }).toString();

export async function fetchStock(workId: string): Promise<StockResponse> {
  return readJson(await fetch(`/api/estoque?${query(workId)}`, { cache: 'no-store' }));
}
/** Busca no cadastro da empresa por nome ou código do Sienge (até 30 insumos). */
export async function searchStockItems(workId: string, q: string): Promise<StockCatalogResponse> {
  return readJson(await fetch(`/api/estoque/insumos?${query(workId, { q })}`, { cache: 'no-store' }));
}
/** O insumo dono de um código bipado; `items` vem vazio quando o código ainda não está no cadastro. */
export async function findStockCode(workId: string, code: string): Promise<StockCatalogResponse> {
  return readJson(await fetch(`/api/estoque/insumos?${query(workId, { code })}`, { cache: 'no-store' }));
}
export async function fetchStockPortfolio(): Promise<StockPortfolioResponse> {
  return readJson(await fetch('/api/estoque/geral', { cache: 'no-store' }));
}
export async function importStockFromSienge(workId: string): Promise<StockSiengeImport> {
  return readJson(await fetch(`/api/estoque/sienge?${query(workId)}`, { method: 'POST' }));
}
async function sendStockCommand(command: StockCommand, workId: string): Promise<StockApplied> {
  return readJson(
    await fetch(`/api/estoque/commands?${query(workId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    }),
  );
}

export function useStock(workId: string) {
  const [state, setState] = useState<StockState>({ status: 'loading' });
  const apply = useCallback((response: StockResponse) => {
    if (!response.available) setState({ status: 'unavailable' });
    else {
      const { available: _available, ...data } = response;
      setState({ status: 'ready', data });
    }
  }, []);
  const reload = useCallback(async () => {
    try {
      apply(await fetchStock(workId));
    } catch (error) {
      setState({ status: 'error', message: error instanceof Error ? error.message : 'Falha ao carregar o estoque.' });
    }
  }, [apply, workId]);
  useEffect(() => {
    let active = true;
    fetchStock(workId)
      .then(response => active && apply(response))
      .catch(error => active && setState({ status: 'error', message: error instanceof Error ? error.message : 'Falha ao carregar.' }));
    return () => {
      active = false;
    };
  }, [apply, workId]);
  /** Grava o comando e aplica o resultado na tela. Lança `Error` com a mensagem do servidor. */
  const execute = useCallback(
    async (command: StockCommand) => {
      const applied = await sendStockCommand(command, workId);
      setState(current =>
        current.status === 'ready' ? { status: 'ready', data: { ...current.data, ...applyStockMutation(current.data, applied) } } : current,
      );
      return applied;
    },
    [workId],
  );
  return { state, reload, execute };
}
export type StockExecute = ReturnType<typeof useStock>['execute'];
