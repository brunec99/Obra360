'use client';
import type {
  ActivityExclusionCommand,
  RecipeCommand,
  RecipeExceptionCommand,
  ServiceStandardsCommand,
  StandardActivity,
  StandardActivityInput,
  SupplyContract,
  SupplyCatalog,
  SupplyContractCommand,
  SupplyItem,
  SupplyItemInput,
  SupplyOverrideCommand,
  SupplyPortfolioResponse,
  SupplyWorkResponse,
} from '@/domain/supply';

/** Acesso das telas do cronograma de suprimentos (15/12/2026) às rotas /api/suprimentos: a aba Suprimentos do
 * Dashboard geral, Configurações › Suprimentos e › Macrofluxo padrão, o aviso e o painel do bloco da Linha de Balanço
 * e o quadro da aba 0. O erro da API vira `Error` com a mensagem pronta para a tela. Toda gravação responde 200 com o
 * corpo descrito; a tela recarrega o que mostra (GET) depois de gravar.
 *
 * Rotas (contrato de 15/12/2026):
 *   GET  /api/suprimentos/geral                     → SupplyPortfolioResponse (módulo Suprimentos)
 *   GET  /api/suprimentos/obra?workId=              → SupplyWorkResponse (módulo Suprimentos ou Longo prazo, com a obra)
 *   GET  /api/suprimentos/catalogo                  → SupplyCatalogResponse (módulo Suprimentos ou Longo prazo; só o
 *                                                    catálogo e a lista de obras, sem a conta: Configurações e editor de fluxo)
 *   POST /api/suprimentos/contratacao               SupplyContractCommand → { contract: SupplyContract | null }
 *   POST /api/suprimentos/insumos                   { id?, ...SupplyItemInput } → { item: SupplyItem }
 *   POST /api/suprimentos/insumos/obra              SupplyOverrideCommand → { ok: true }
 *   POST /api/suprimentos/atividades                { id?, orderIndex?, ...StandardActivityInput } → { activity }
 *   POST /api/suprimentos/receita                   RecipeCommand → { itemIds: string[] }
 *   POST /api/suprimentos/obra/excecao              RecipeExceptionCommand → { ok: true }
 *   POST /api/suprimentos/obra/de-para              ServiceStandardsCommand → { ok: true }
 *   POST /api/suprimentos/obra/nao-se-aplica        ActivityExclusionCommand → { ok: true }
 *   GET  /api/suprimentos/historico?workId=&limit=  → { events: SupplyHistoryEvent[] } (sem workId: o catálogo)
 * As de catálogo e de contratação pedem `canEdit`; as de `/obra/*`, `canEditWork`. */

/** O catálogo sem a conta (Configurações › Suprimentos e › Macrofluxo padrão, editor de fluxo da Linha de Balanço). */
export type SupplyCatalogResponse =
  | {
      available: true;
      catalog: SupplyCatalog;
      /** Obras ativas liberadas à pessoa (para o lead time por obra e o de-para). */
      works: { workId: string; code: string; name: string }[];
      canEdit: boolean;
      /** id → nome de quem gravou. */
      people: Record<string, string>;
    }
  | { available: false; message: string };

export interface SupplyHistoryEvent {
  id: string;
  at: string;
  authorName: string;
  action: string;
  /** Texto pronto ("Etapa: Não iniciada → Cotação"). */
  summary: string;
  changes: Record<string, unknown>;
}

/** Erro de uma rota /api/suprimentos com o código HTTP: 403 = sem acesso (a seção some), 409 = conflito, 400 = campo. */
export class SupplyApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'SupplyApiError';
  }
}

async function readJson<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new SupplyApiError((body as { error?: string }).error ?? 'Falha na comunicação com o servidor.', res.status);
  return body as T;
}
const post = async <T>(url: string, body: unknown): Promise<T> =>
  readJson<T>(await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));

export const fetchSupplyPortfolio = async (): Promise<SupplyPortfolioResponse> =>
  readJson(await fetch('/api/suprimentos/geral', { cache: 'no-store' }));
export const fetchSupplyCatalog = async (): Promise<SupplyCatalogResponse> =>
  readJson(await fetch('/api/suprimentos/catalogo', { cache: 'no-store' }));
export const fetchSupplyWork = async (workId: string): Promise<SupplyWorkResponse> =>
  readJson(await fetch(`/api/suprimentos/obra?workId=${encodeURIComponent(workId)}`, { cache: 'no-store' }));
export const fetchSupplyHistory = async (workId?: string, limit = 50): Promise<{ events: SupplyHistoryEvent[] }> =>
  readJson(
    await fetch(`/api/suprimentos/historico?${new URLSearchParams({ ...(workId ? { workId } : {}), limit: String(limit) })}`, {
      cache: 'no-store',
    }),
  );

export const saveSupplyContract = (command: SupplyContractCommand) =>
  post<{ contract: SupplyContract | null }>('/api/suprimentos/contratacao', command);
export const saveSupplyItem = (item: SupplyItemInput & { id?: string }) => post<{ item: SupplyItem }>('/api/suprimentos/insumos', item);
export const saveSupplyOverride = (command: SupplyOverrideCommand) => post<{ ok: true }>('/api/suprimentos/insumos/obra', command);
export const saveStandardActivity = (activity: StandardActivityInput & { id?: string; orderIndex?: number }) =>
  post<{ activity: StandardActivity }>('/api/suprimentos/atividades', activity);
export const saveRecipe = (command: RecipeCommand) => post<{ itemIds: string[] }>('/api/suprimentos/receita', command);
export const saveRecipeException = (command: RecipeExceptionCommand) => post<{ ok: true }>('/api/suprimentos/obra/excecao', command);
export const saveServiceStandards = (command: ServiceStandardsCommand) => post<{ ok: true }>('/api/suprimentos/obra/de-para', command);
export const saveActivityExclusion = (command: ActivityExclusionCommand) =>
  post<{ ok: true }>('/api/suprimentos/obra/nao-se-aplica', command);

export const errorText = (cause: unknown, fallback: string) => (cause instanceof Error && cause.message ? cause.message : fallback);
