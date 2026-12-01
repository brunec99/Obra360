import { STOCK_EXIT_OFF_MESSAGE, STOCK_EXIT_VIA_SIENGE, type StockRead, type StockSiengeState } from '../../../domain/stock';
import {
  STOCK_EXIT_NO_MOVEMENTS,
  STOCK_EXIT_NO_TYPES,
  stockExitTypes,
  type StockExitLine,
  type StockExitSetup,
} from '../../../domain/stock-exit';
import { composeSiengeStock, type SiengeStockRef } from '../../../application/use-cases/stock-sienge';
import { loadSiengeBuildingId } from '../../repositories/supabase/daily-report-repository';
import { addStockRegistryItems, loadStockRegistry, syncSiengeStockItems } from '../../repositories/supabase/stock-repository';
import { logRouteError } from '../../log';
import { siengeConfigFromEnv, SiengeError } from './client';
import { stockInventoryReader, type SiengeInventoryMovement, type SiengeInventoryResource } from './stock-inventory';

/** A leitura do estoque de uma obra (30/11/2026): A POSIÇÃO VEM SEMPRE DO SIENGE. É o caminho único de
 * `GET /api/estoque`, de `GET /api/estoque/geral` e dos relatórios da Claudia.
 *
 * O que acontece, nesta ordem:
 * 1. lê o que é do Obra 360 (mínimos da obra, com os insumos e os códigos deles). Sem a migração 0061 ou a
 *    0062 sai `StockUnavailableError` daqui, antes de gastar a cota do Sienge;
 * 2. acha o centro de custo: é o código do empreendimento ligado à obra (`sienge_building_id`);
 * 3. lê o Sienge pela memória do processo (`StockInventoryReader`: posição por 15 minutos, movimentos por
 *    60);
 * 4. liga os insumos citados ao cadastro da empresa, criando o que faltar (`syncSiengeStockItems`);
 * 5. entrega tudo no formato da tela (`composeSiengeStock`) e o que a saída bipada precisa (`stockExitSetup`:
 *    tipos de saída e linhas de detalhe e marca).
 *
 * Qualquer problema do lado do Sienge NÃO é erro da rota: volta como situação da ligação (`sienge`), com
 * só o cadastro e os mínimos nos dados, para a tela mostrar o motivo no lugar do saldo. Nunca se devolve
 * saldo próprio. */

/** A situação que uma falha do Sienge vira. 403 é estado de primeira classe: os recursos de estoque
 * precisam ser liberados para o usuário de API no Painel de Integrações do Sienge. */
export function stockSiengeFailure(cause: unknown): StockSiengeState {
  if (cause instanceof SiengeError) {
    if (cause.upstream === 403) return { status: 'denied' };
    if (cause.upstream === 404)
      return {
        status: 'error',
        message: 'O Sienge não encontrou o centro de custo desta obra. Confira o empreendimento ligado em Configurações da obra.',
      };
    return { status: 'error', message: cause.message };
  }
  return { status: 'error', message: 'Não foi possível ler o estoque no Sienge. Tente de novo em instantes.' };
}

/** As linhas do estoque (insumo + detalhe + marca) com saldo, ligadas ao insumo do cadastro. Puro. */
export function stockExitLinesOf(resources: readonly SiengeInventoryResource[], itemIdOf: ReadonlyMap<number, string>): StockExitLine[] {
  const lines: StockExitLine[] = [];
  for (const resource of resources) {
    const itemId = itemIdOf.get(resource.resourceId);
    if (!itemId) continue;
    for (const line of resource.lines)
      if (line.quantity > 0)
        lines.push({
          itemId,
          detailId: line.detailId,
          trademarkId: line.trademarkId,
          label: line.label,
          quantity: line.quantity,
          unit: resource.unit,
        });
  }
  return lines;
}

/** O que a tela de bipar precisa para lançar a saída no Sienge, ou o motivo de ela estar indisponível:
 * chave desligada, movimentos não lidos, ou obra sem nenhuma saída na janela (o tipo de movimento e o
 * documento saem das saídas que já existem; não se inventa código). Puro. */
export function stockExitSetup(input: {
  resources: readonly SiengeInventoryResource[];
  movements: readonly SiengeInventoryMovement[] | null;
  movementsError: string | undefined;
  itemIdOf: ReadonlyMap<number, string>;
}): StockExitSetup {
  if (!STOCK_EXIT_VIA_SIENGE) return { available: false, reason: STOCK_EXIT_OFF_MESSAGE };
  if (!input.movements) return { available: false, reason: `${STOCK_EXIT_NO_MOVEMENTS} ${input.movementsError ?? ''}`.trim() };
  const { types, defaultTypeId } = stockExitTypes(input.movements);
  if (defaultTypeId === null) return { available: false, reason: STOCK_EXIT_NO_TYPES };
  return { available: true, types, defaultTypeId, lines: stockExitLinesOf(input.resources, input.itemIdOf) };
}

export interface StockReadOptions {
  /** Quem pediu: fica como autor do insumo do Sienge que a leitura criar no cadastro. */
  actorId: string;
  /** `false`: só a posição (Dashboard geral, que não mostra movimentos), para poupar a cota do Sienge. */
  movements?: boolean;
}

export async function readStock(workId: string, options: StockReadOptions): Promise<StockRead> {
  const registry = await loadStockRegistry(workId);
  const outside = (sienge: StockSiengeState): StockRead => ({ ...registry, movements: [], sienge });

  let costCenterId: number | null;
  try {
    costCenterId = await loadSiengeBuildingId(workId);
  } catch (cause) {
    logRouteError('estoque: ligação com o Sienge', cause, { actorId: options.actorId, workId });
    return outside({ status: 'error', message: 'Não foi possível ler a ligação desta obra com o Sienge. Tente de novo em instantes.' });
  }
  if (costCenterId === null) return outside({ status: 'unlinked' });
  if (!siengeConfigFromEnv()) return outside({ status: 'unconfigured' });

  let read;
  try {
    read = await stockInventoryReader().read(costCenterId, { movements: options.movements !== false });
  } catch (cause) {
    // 403 é esperado até a liberação no Sienge: não vai para o log de erros a cada visita.
    if (!(cause instanceof SiengeError))
      logRouteError('estoque: leitura do Sienge', cause, { actorId: options.actorId, workId, costCenterId });
    return outside(stockSiengeFailure(cause));
  }

  const movements = read.movements ?? [];
  const refs: SiengeStockRef[] = [...read.resources, ...movements];
  const now = new Date().toISOString();
  const linked = await syncSiengeStockItems(refs, { actorId: options.actorId, now, newId: () => crypto.randomUUID() });
  const full = await addStockRegistryItems(registry, [...linked.values()]);
  const itemIdOf = new Map([...linked].map(([resourceId, item]) => [resourceId, item.id]));
  const { data, unmatched } = composeSiengeStock({
    workId,
    ...full,
    itemIdOf,
    balances: read.resources,
    movements,
    movementsSince: read.movementsSince,
  });
  if (unmatched > 0) {
    logRouteError('estoque: insumo do Sienge sem cadastro', new Error(`${unmatched} insumo(s) sem cadastro`), { workId, costCenterId });
    return outside({
      status: 'error',
      message: `Não foi possível ligar ${unmatched === 1 ? '1 insumo' : `${unmatched} insumos`} do Sienge ao cadastro de insumos (nome repetido). Um administrador precisa renomear o insumo de mesmo nome em "Insumos e etiquetas".`,
    });
  }
  const movementsError = read.movementsError
    ? read.movementsError.upstream === 403
      ? 'O Sienge recusou a leitura dos movimentos de estoque: falta liberar esse recurso para o usuário de API.'
      : read.movementsError.message
    : undefined;
  return {
    ...data,
    sienge: {
      status: 'ok',
      costCenterId,
      readAt: read.readAt,
      nextReadAt: read.nextReadAt,
      movementsReadAt: read.movementsReadAt,
      ...(movementsError ? { movementsError } : {}),
    },
    // Só quando os movimentos foram pedidos: o Dashboard geral não bipa.
    ...(options.movements !== false
      ? { exit: stockExitSetup({ resources: read.resources, movements: read.movements, movementsError, itemIdOf }) }
      : {}),
  };
}
