import type { ContractorLink } from '../../../domain/hub-contractors';
import { contractorKey } from '../../../domain/hub-contractors';
import { getServiceClient } from './client';

/** Ligações empresa da obra × empreiteiro do Hub (`work_contractors`, migração 0074, 10/12/2026). Fica fora do
 * snapshot do planejamento: lê e grava pela chave de serviço, só a partir da rota `/api/work-contractors` e da rota de
 * NCs do curto prazo. Sem a migração, a leitura volta `available: false` e a gravação lança
 * `WorkContractorsUnavailableError`. */

const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';

export class WorkContractorsUnavailableError extends Error {}

type Row = {
  work_id: string;
  company_key: string;
  company: string;
  hub_id: string;
  cnpj: string | null;
  hub_name: string | null;
  linked_by: string | null;
  linked_at: string;
};
const COLUMNS = 'work_id, company_key, company, hub_id, cnpj, hub_name, linked_by, linked_at';

const toLink = (row: Row): ContractorLink => ({
  workId: row.work_id,
  companyKey: row.company_key,
  company: row.company,
  hubId: row.hub_id,
  cnpj: row.cnpj,
  hubName: row.hub_name ?? '',
  linkedBy: row.linked_by,
  linkedAt: row.linked_at,
});

export async function loadContractorLinks(workId: string): Promise<{ available: boolean; links: ContractorLink[] }> {
  const { data, error } = await getServiceClient().from('work_contractors').select(COLUMNS).eq('work_id', workId);
  if (error) {
    if (missingTable(error.code)) return { available: false, links: [] };
    throw new Error(`Falha ao ler os empreiteiros ligados ao Hub: ${error.message}`);
  }
  return { available: true, links: ((data ?? []) as Row[]).map(toLink) };
}

/** As grafias de empresa do cadastro "Empreiteiros e equipes" da obra (uma por equipe; a chave junta as variações). */
export async function loadWorkCompanies(workId: string): Promise<string[]> {
  const { data, error } = await getServiceClient().from('teams').select('company').eq('work_id', workId);
  if (error) throw new Error(`Falha ao ler o cadastro de empreiteiros: ${error.message}`);
  return ((data ?? []) as { company: string | null }[]).map(row => (row.company ?? '').trim()).filter(Boolean);
}

/** Grava as ligações novas (cada uma substitui a da mesma empresa), apaga as das chaves pedidas e as órfãs (empresa
 * que saiu do cadastro). As órfãs saem antes, para não travarem o índice único do id do Hub. */
export async function saveContractorLinks(
  workId: string,
  changes: { upserts?: ContractorLink[]; deleteKeys?: string[]; liveCompanies: readonly string[] },
): Promise<void> {
  const db = getServiceClient();
  const live = new Set(changes.liveCompanies.map(contractorKey).filter(Boolean));
  const { data, error } = await db.from('work_contractors').select('company_key, hub_id').eq('work_id', workId);
  if (error) {
    if (missingTable(error.code)) throw new WorkContractorsUnavailableError('migration');
    throw new Error(`Falha ao ler os empreiteiros ligados ao Hub: ${error.message}`);
  }
  const rows = (data ?? []) as { company_key: string; hub_id: string }[];
  const upserts = changes.upserts ?? [];
  const upsertKeys = new Set(upserts.map(l => l.companyKey));
  const upsertHubs = new Set(upserts.map(l => l.hubId));
  // Saem: as pedidas, as órfãs e a ligação anterior das empresas que trocam de empreiteiro (o upsert pela chave
  // primária resolveria, mas apagar antes evita o índice único do id do Hub numa troca entre duas empresas).
  const remove = new Set([
    ...(changes.deleteKeys ?? []),
    ...rows.filter(r => !live.has(r.company_key)).map(r => r.company_key),
    ...rows.filter(r => upsertKeys.has(r.company_key) || upsertHubs.has(r.hub_id)).map(r => r.company_key),
  ]);
  if (remove.size) {
    const { error: deleteError } = await db
      .from('work_contractors')
      .delete()
      .eq('work_id', workId)
      .in('company_key', [...remove]);
    if (deleteError) throw new Error(`Falha ao desligar: ${deleteError.message}`);
  }
  if (upserts.length) {
    const { error: insertError } = await db.from('work_contractors').insert(
      upserts.map(l => ({
        work_id: workId,
        company_key: l.companyKey,
        company: l.company,
        hub_id: l.hubId,
        cnpj: l.cnpj,
        hub_name: l.hubName,
        linked_by: l.linkedBy,
        linked_at: l.linkedAt,
      })),
    );
    if (insertError) throw new Error(`Falha ao ligar: ${insertError.message}`);
  }
}
