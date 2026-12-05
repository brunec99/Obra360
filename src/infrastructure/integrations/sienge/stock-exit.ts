import {
  appropriationOptions,
  normalizeStockAppropriations,
  type SiengeStockExitBody,
  type StockAppropriation,
  type StockAppropriationOption,
} from '../../../domain/stock-exit';
import { siengeScopedKey, type SiengeAccount } from '../../../domain/sienge-account';
import { sharedBudgetCache } from './budget-shared';
import { siengeRequest } from './client';
import { enviarConsumo, novoContador } from './consumo';

/** A saída bipada do Estoque no Sienge (30/11/2026). Importado apenas por Route Handlers.
 *
 * - `postStockExit`: a ÚNICA gravação. `POST /stock-movements`, uma tentativa só (`siengeRequest` nunca
 *   repete gravação): sem resposta ou com erro interno sai `WRITE_UNCERTAIN`, e quem chama marca o lote
 *   como "conferir no Sienge". Só é chamada pela rota `/api/estoque/saida`, a pedido de quem clicou em
 *   "Registrar saída no Sienge".
 * - `readStockAppropriations`: onde o saldo de um insumo está apropriado, para SUGERIR a apropriação. Uma
 *   chamada por insumo, guardada 15 minutos.
 * - `stockAppropriationOptions`: os itens do orçamento que podem receber apropriação, derivados da leitura
 *   do orçamento que a visão Custos já faz (`sharedBudgetCache`), guardados 6 horas: a estrutura do
 *   orçamento muda pouco e relê-la são dezenas de chamadas pagas.
 *
 * Duas contas do Sienge (05/12/2026): as três recebem a conta da obra, que vai ao contador (a credencial
 * e o subdomínio do Sienge certo) e entra na chave de toda memória daqui (`siengeScopedKey`): o centro de
 * custo 1 da Dreamis (Tauá) não é o 1 da ATR. A conta não tem valor padrão de propósito: uma saída lançada
 * no Sienge errado não tem volta. */

const APPROPRIATION_MS = 15 * 60 * 1000;
const OPTIONS_MS = 6 * 60 * 60 * 1000;

interface ExitMemory {
  /** Chave: conta, centro de custo e insumo. */
  appropriations: Map<string, { until: number; value: (StockAppropriation & { code: string; quantity: number })[] }>;
  /** Chave: conta e empreendimento. */
  options: Map<string, { until: number; value: StockAppropriationOption[] }>;
  pendingOptions: Map<string, Promise<StockAppropriationOption[]>>;
}
// shortcut: memória de um processo (o container de produção é um só), como as demais leituras do Sienge.
const MEMORY_KEY = Symbol.for('obra360.stockExitMemory');
function memory(): ExitMemory {
  const holder = globalThis as { [MEMORY_KEY]?: ExitMemory };
  holder[MEMORY_KEY] ??= { appropriations: new Map(), options: new Map(), pendingOptions: new Map() };
  return holder[MEMORY_KEY];
}

/** Lança a saída no Sienge da conta da obra. O 201 vem sem corpo; o número do movimento é gerado pelo Sienge. */
export async function postStockExit(body: SiengeStockExitBody, account: SiengeAccount): Promise<void> {
  const contador = novoContador('estoque', account);
  try {
    await siengeRequest(contador, '/stock-movements', { method: 'POST', json: body });
  } finally {
    await enviarConsumo(contador);
  }
}

/** Onde o saldo do insumo está apropriado no centro de custo da conta (da maior quantidade para a menor). */
export async function readStockAppropriations(
  costCenterId: number,
  resourceId: number,
  account: SiengeAccount,
): Promise<(StockAppropriation & { code: string; quantity: number })[]> {
  const key = `${siengeScopedKey(account, costCenterId)}:${resourceId}`;
  const hit = memory().appropriations.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const contador = novoContador('estoque', account);
  try {
    const { body } = await siengeRequest(contador, `/stock-inventories/${costCenterId}/items/${resourceId}/building-appropriation`, {
      query: { limit: 200, offset: 0 },
    });
    const results = (body as { results?: unknown } | null)?.results;
    const value = normalizeStockAppropriations(Array.isArray(results) ? results : []);
    memory().appropriations.set(key, { until: Date.now() + APPROPRIATION_MS, value });
    return value;
  } finally {
    await enviarConsumo(contador);
  }
}

/** Os itens do orçamento já guardados, sem ler nada: nulo quando ainda não foram lidos (ou venceram). */
export function peekStockAppropriationOptions(buildingId: number, account: SiengeAccount): StockAppropriationOption[] | null {
  const hit = memory().options.get(siengeScopedKey(account, buildingId));
  return hit && hit.until > Date.now() ? hit.value : null;
}

/** Os itens do orçamento do empreendimento da conta que podem receber apropriação. Lê o orçamento pelo cache
 * comum (15 minutos, dividido com a visão Custos, também por conta) só quando a lista guardada venceu (6
 * horas); pedidos simultâneos viram uma leitura só. Erro não fica guardado. */
export async function stockAppropriationOptions(buildingId: number, account: SiengeAccount): Promise<StockAppropriationOption[]> {
  const known = peekStockAppropriationOptions(buildingId, account);
  if (known) return known;
  const key = siengeScopedKey(account, buildingId);
  const { options, pendingOptions } = memory();
  let reading = pendingOptions.get(key);
  if (!reading) {
    reading = sharedBudgetCache()
      .get(buildingId, account)
      .then(appropriationOptions)
      .then(
        value => {
          options.set(key, { until: Date.now() + OPTIONS_MS, value });
          pendingOptions.delete(key);
          return value;
        },
        cause => {
          pendingOptions.delete(key);
          throw cause;
        },
      );
    pendingOptions.set(key, reading);
  }
  return reading;
}

/** Esvazia a memória (testes). */
export function clearStockExitMemory() {
  const store = memory();
  store.appropriations.clear();
  store.options.clear();
  store.pendingOptions.clear();
}
