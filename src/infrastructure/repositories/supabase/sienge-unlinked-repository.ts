import type { SiengeAccount } from '../../../domain/sienge-account';
import type { UnlinkedCompany } from '../../../domain/sienge-crew-match';
import { logRouteError } from '../../log';
import { getServiceClient } from './client';

/** Empresas sem ligação com o Sienge (migração 0077, 14/12/2026): uma linha por conta do Sienge, obra e empresa (ou
 * função), mantida pelo agendador (`sienge-unlinked-scheduler.ts`). Alimenta o número no item 2.4 do menu do
 * administrador e o e-mail "Aviso de empresa sem ligação com o Sienge". O aviso nunca derruba nada: sem a tabela (0077
 * não aplicada) as leituras devolvem nulo ou vazio e as gravações não fazem nada. */

const TABLE = 'sienge_unlinked_companies';
const missing = (code?: string) => code === '42P01' || code === 'PGRST205' || code === '42703' || code === 'PGRST204';

export interface UnlinkedRow {
  account: SiengeAccount;
  workId: string;
  companyKey: string;
  company: string;
  firstSeen: string;
  lastSeen: string;
  personDays: number;
  notifiedAt: string | null;
}
type Row = {
  sienge_account: SiengeAccount;
  work_id: string;
  company_key: string;
  company: string;
  first_seen: string;
  last_seen: string;
  person_days: number;
  notified_at: string | null;
};
const COLUMNS = 'sienge_account,work_id,company_key,company,first_seen,last_seen,person_days,notified_at';
const fromRow = (row: Row): UnlinkedRow => ({
  account: row.sienge_account,
  workId: row.work_id,
  companyKey: row.company_key,
  company: row.company,
  firstSeen: row.first_seen,
  lastSeen: row.last_seen,
  personDays: row.person_days,
  notifiedAt: row.notified_at,
});

/** Troca as linhas de uma obra pelo resumo de agora: atualiza as que continuam (mantendo o primeiro dia mais antigo e
 * quando foram avisadas), cria as novas e apaga as que foram ligadas. Devolve se a tabela existe. */
export async function replaceUnlinkedForWork(
  account: SiengeAccount,
  workId: string,
  companies: readonly UnlinkedCompany[],
  now: string,
): Promise<boolean> {
  const db = getServiceClient();
  const current = await db.from(TABLE).select(COLUMNS).eq('work_id', workId);
  if (current.error) {
    if (missing(current.error.code)) return false;
    throw new Error(`Falha ao ler as empresas sem ligação da obra: ${current.error.message}`);
  }
  const existing = new Map(
    ((current.data ?? []) as Row[]).filter(row => row.sienge_account === account).map(row => [row.company_key, row]),
  );
  const keep = new Set(companies.map(company => company.key));
  const gone = ((current.data ?? []) as Row[]).filter(row => row.sienge_account !== account || !keep.has(row.company_key));
  for (const row of gone) {
    const { error } = await db
      .from(TABLE)
      .delete()
      .eq('sienge_account', row.sienge_account)
      .eq('work_id', workId)
      .eq('company_key', row.company_key);
    if (error) throw new Error(`Falha ao apagar empresa ligada da lista de avisos: ${error.message}`);
  }
  if (!companies.length) return true;
  const rows = companies.map(company => {
    const before = existing.get(company.key);
    return {
      sienge_account: account,
      work_id: workId,
      company_key: company.key,
      company: company.name,
      first_seen: before && before.first_seen < company.since ? before.first_seen : company.since,
      last_seen: company.lastDay,
      person_days: company.personDays,
      notified_at: before?.notified_at ?? null,
      updated_at: now,
    };
  });
  const { error } = await db.from(TABLE).upsert(rows, { onConflict: 'sienge_account,work_id,company_key' });
  if (error) throw new Error(`Falha ao gravar as empresas sem ligação da obra: ${error.message}`);
  return true;
}

/** Quantas empresas da obra estão sem ligação (o número do item 2.4). Nulo sem a tabela ou com erro. */
export async function countUnlinkedForWork(workId: string): Promise<number | null> {
  const { count, error } = await getServiceClient().from(TABLE).select('company_key', { count: 'exact', head: true }).eq('work_id', workId);
  if (error) {
    if (!missing(error.code)) logRouteError('sienge-unlinked countUnlinkedForWork', error, { workId });
    return null;
  }
  return count ?? 0;
}

/** Todas as linhas (para o e-mail). Vazio sem a tabela. */
export async function listUnlinkedRows(): Promise<UnlinkedRow[]> {
  const { data, error } = await getServiceClient().from(TABLE).select(COLUMNS).order('company');
  if (error) {
    if (missing(error.code)) return [];
    throw new Error(`Falha ao ler as empresas sem ligação: ${error.message}`);
  }
  return ((data ?? []) as Row[]).map(fromRow);
}

/** Marca as linhas como avisadas (entraram num e-mail). */
export async function markUnlinkedNotified(rows: readonly Pick<UnlinkedRow, 'account' | 'workId' | 'companyKey'>[], at: string) {
  const db = getServiceClient();
  for (const row of rows) {
    const { error } = await db
      .from(TABLE)
      .update({ notified_at: at })
      .eq('sienge_account', row.account)
      .eq('work_id', row.workId)
      .eq('company_key', row.companyKey);
    if (error) throw new Error(`Falha ao marcar o aviso de empresa sem ligação: ${error.message}`);
  }
}

/** Alguém ligou a empresa (vale para todas as obras da conta): sai de todas as linhas na hora. Nunca lança. */
export async function clearUnlinkedCompany(account: SiengeAccount, companyKey: string): Promise<void> {
  const { error } = await getServiceClient().from(TABLE).delete().eq('sienge_account', account).eq('company_key', companyKey);
  if (error && !missing(error.code)) logRouteError('sienge-unlinked clearUnlinkedCompany', error, { account });
}
