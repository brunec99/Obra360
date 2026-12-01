import { BudgetCache } from './budget-cache';
import { fetchBudget } from './client';

/** O orçamento do Sienge lido por empreendimento, UMA memória para o processo inteiro (30/11/2026): o
 * "Buscar do Sienge" da visão Custos e a busca de apropriação da saída bipada do Estoque dividem a mesma
 * leitura de 15 minutos, em vez de cada rota ler as dezenas de páginas por conta própria. Fica em
 * `globalThis` porque cada rota do Next pode carregar a sua cópia deste módulo. */
const CACHE_KEY = Symbol.for('obra360.siengeBudgetCache');
export function sharedBudgetCache(): BudgetCache {
  const holder = globalThis as { [CACHE_KEY]?: BudgetCache };
  holder[CACHE_KEY] ??= new BudgetCache(fetchBudget);
  return holder[CACHE_KEY];
}
