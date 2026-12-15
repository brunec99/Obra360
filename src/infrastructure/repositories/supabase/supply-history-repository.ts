import { SUPPLY_HISTORY_ENTITY } from '../../../domain/supply';
import { getServiceClient } from './client';

/** Leitura do histórico do cronograma de suprimentos (15/12/2026): os eventos de `history_events` com
 * `entity_type = 'supply'` de UMA entidade (o id da obra ou `supply-catalog`), do mais novo ao mais antigo. A gravação
 * fica em `recordSupplyHistory` (`supply-repository.ts`); o resumo em português, em `supply-commands.ts`. A tabela é
 * da 0001: esta leitura não depende da 0078. */
export async function listSupplyHistory(
  entityId: string,
  limit: number,
): Promise<{ id: string; authorId: string; occurredAt: string; action: string; changes: Record<string, unknown> }[]> {
  const { data, error } = await getServiceClient()
    .from('history_events')
    .select('id, author_id, occurred_at, action, changes')
    .eq('entity_type', SUPPLY_HISTORY_ENTITY)
    .eq('entity_id', entityId)
    .order('occurred_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Falha ao ler o histórico do cronograma de suprimentos: ${error.message}`);
  return ((data ?? []) as { id: string; author_id: string; occurred_at: string; action: string; changes: unknown }[]).map(r => ({
    id: r.id,
    authorId: r.author_id,
    occurredAt: r.occurred_at,
    action: r.action,
    changes: r.changes && typeof r.changes === 'object' && !Array.isArray(r.changes) ? (r.changes as Record<string, unknown>) : {},
  }));
}
