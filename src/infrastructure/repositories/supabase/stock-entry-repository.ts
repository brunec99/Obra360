import type { StockEntryLine, StockEntryRecord, StockEntryStatus } from '../../../domain/stock-entry';
import { STOCK_ENTRY_MESSAGES, STOCK_ENTRY_STATUSES } from '../../../domain/stock-entry';
import { toSiengeAccount } from '../../../domain/sienge-account';
import { getServiceClient } from './client';
import { postgrestInList } from './stock-repository';

/** Registro de cada entrada de nota da aba 2.5 (tabela `stock_entries`, migração 0069), 07/12/2026.
 *
 * Mesmo desenho do registro da saída bipada (`stock_exits`, 0063, em `stock-repository.ts`): o Obra 360 não tem
 * saldo próprio, a posição é sempre a do Sienge. O que fica aqui é UMA LINHA POR TENTATIVA de salvar ou de avisar,
 * para duas coisas:
 * - idempotência: o `id` nasce na tela e é a chave primária. A linha entra em `sending` ANTES das duas gravações
 *   no Sienge (`claimStockEntry`); de dois pedidos com o mesmo id só um insere, e a tela que reenvia o mesmo id
 *   depois de uma falha de rede recebe o resultado guardado (`getStockEntry`). Além disso o índice único parcial
 *   `stock_entries_nfe_key_active_idx` não deixa a mesma NF-e ficar lançada ou em lançamento duas vezes, mesmo com
 *   ids diferentes (duas abas, dois almoxarifes);
 * - auditoria e indicadores: a nota, os pedidos, as linhas do confronto, o corpo enviado ao Sienge e como terminou
 *   (visão "Entradas", Dashboard geral, aba 0, resumo semanal e Claudia).
 *
 * Tudo pelo cliente de serviço (RLS ligada sem política). Sem a 0069 (tabela ou coluna faltando), toda função
 * lança `StockEntryUnavailableError`, menos `stockEntriesReady`, que só responde se a tabela existe: a entrada de
 * nota fica indisponível e o resto do estoque segue. Desde 11/12/2026 a leitura pede também as colunas da 0075
 * (`stock_unmoved` e a exclusão): sem ela, o mesmo "indisponível", por isso a 0075 vai antes da publicação. */

const ENTRIES = 'stock_entries';
/** O nome do índice único parcial da 0069: é ele que aparece na mensagem do 23505 quando a nota já está ativa. */
const ACTIVE_INDEX = 'stock_entries_nfe_key_active_idx';
/** Uma `sending` mais velha que isso é lançamento interrompido (o processo caiu entre as gravações no Sienge). As
 * duas chamadas ao Sienge levam segundos; 15 minutos cobrem a lentidão dele com folga. */
export const STOCK_ENTRY_SENDING_TIMEOUT_MS = 15 * 60_000;
export const STOCK_ENTRY_INTERRUPTED_ERROR =
  'O lançamento foi interrompido antes da resposta do Sienge. Confira no Sienge se a nota de compra foi criada.';
/** O PostgREST do Supabase devolve no máximo 1000 linhas por pedido: as listas vêm em páginas. */
const PAGE = 1000;
/** Teto da leitura das obras (indicadores do período). */
const WORKS_LIMIT = 5000;
/** Ids das obras vão na URL (`in.(...)`): lotes pequenos para não estourar o tamanho dela. */
const IN_CHUNK = 100;

/** Migração 0069 não aplicada: só a entrada de nota fica indisponível; o resto do módulo segue. */
export class StockEntryUnavailableError extends Error {
  constructor() {
    super(STOCK_ENTRY_MESSAGES.migration);
    this.name = 'StockEntryUnavailableError';
  }
}
/** Resultado da reserva antes do lançamento:
 * - `claimed`: reservado agora, pode lançar;
 * - `existing`: esta mesma tentativa (mesmo id) já tem registro, em qualquer situação: NÃO lançar de novo; quem
 *   chama responde pelo registro (e confere se ele é da mesma obra);
 * - `blocked`: outra tentativa desta NF-e está lançada ou em lançamento; `record` é ela, ou nulo se ela terminou
 *   entre o conflito e a leitura. */
export type StockEntryClaim =
  { outcome: 'claimed' } | { outcome: 'existing'; record: StockEntryRecord } | { outcome: 'blocked'; record: StockEntryRecord | null };

/* ---------- conversores (puros) ---------- */

/** A linha como o PostgREST a devolve. `numeric` vem como texto (`'6704.61'`); os inteiros aceitam texto pelo
 * mesmo motivo (uma leitura por SQL ou um cliente diferente), e `lines`, `payload` e a lista de pedidos aceitam
 * nulo. */
export type StockEntryRow = {
  id: string;
  work_id: string;
  sienge_account: string;
  cost_center_id: number | string;
  company_id: number | string | null;
  nfe_key: string;
  nfe_number: number | string;
  nfe_series: number | string;
  issue_date: string | null;
  supplier_id: number | string | null;
  supplier_cnpj: string;
  supplier_name: string;
  purchase_order_ids: (number | string)[] | null;
  total: number | string;
  status: string;
  lines: unknown;
  failing: number | string;
  invoice_sequential: number | string | null;
  payload: unknown;
  sienge_status: number | string | null;
  error: string;
  notified_at: string | null;
  stock_unmoved: (number | string)[] | null;
  excluded_at: string | null;
  excluded_by: string | null;
  excluded_by_name: string | null;
  exclusion_reason: string | null;
  created_by: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
};
const COLUMNS =
  'id,work_id,sienge_account,cost_center_id,company_id,nfe_key,nfe_number,nfe_series,issue_date,supplier_id,supplier_cnpj,supplier_name,purchase_order_ids,total,status,lines,failing,invoice_sequential,payload,sienge_status,error,notified_at,stock_unmoved,excluded_at,excluded_by,excluded_by_name,exclusion_reason,created_by,created_by_name,created_at,updated_at';

const toNumber = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
};
const toNullableNumber = (value: unknown): number | null =>
  value === null || value === undefined || value === '' ? null : toNumber(value);
/** O Postgres devolve `timestamptz` com fuso (`+00:00`) e microssegundos; o domínio ordena instantes como texto,
 * então tudo sai em ISO UTC com `Z`, o mesmo formato do que a aplicação grava. */
const toIso = (value: string) => {
  const time = Date.parse(value);
  return Number.isNaN(time) ? value : new Date(time).toISOString();
};
/** Situação fora da lista (não deveria existir: o check da 0069 recusa) é tratada como falha, que pede conferência. */
const toStatus = (value: string): StockEntryStatus =>
  (STOCK_ENTRY_STATUSES as readonly string[]).includes(value) ? (value as StockEntryStatus) : 'failed';
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export const stockEntryToRow = (r: StockEntryRecord): StockEntryRow => ({
  id: r.id,
  work_id: r.workId,
  sienge_account: r.account,
  cost_center_id: r.costCenterId,
  company_id: r.companyId,
  nfe_key: r.nfeKey,
  nfe_number: r.nfeNumber,
  nfe_series: r.nfeSeries,
  issue_date: r.issueDate,
  supplier_id: r.supplierId,
  supplier_cnpj: r.supplierCnpj,
  supplier_name: r.supplierName,
  purchase_order_ids: [...r.purchaseOrderIds],
  total: r.total,
  status: r.status,
  lines: r.lines,
  failing: r.failing,
  invoice_sequential: r.invoiceSequential,
  payload: r.payload,
  sienge_status: r.siengeStatus,
  error: r.error,
  notified_at: r.notifiedAt,
  stock_unmoved: r.stockUnmoved === null ? null : [...r.stockUnmoved],
  excluded_at: r.excludedAt,
  excluded_by: r.excludedBy,
  excluded_by_name: r.excludedByName,
  exclusion_reason: r.exclusionReason,
  created_by: r.createdBy,
  created_by_name: r.createdByName,
  created_at: r.createdAt,
  updated_at: r.updatedAt,
});

export const stockEntryFromRow = (r: StockEntryRow): StockEntryRecord => ({
  id: r.id,
  workId: r.work_id,
  account: toSiengeAccount(r.sienge_account),
  costCenterId: toNumber(r.cost_center_id),
  companyId: toNullableNumber(r.company_id),
  nfeKey: r.nfe_key,
  nfeNumber: toNumber(r.nfe_number),
  nfeSeries: toNumber(r.nfe_series),
  issueDate: r.issue_date ? r.issue_date.slice(0, 10) : null,
  supplierId: toNullableNumber(r.supplier_id),
  supplierCnpj: r.supplier_cnpj ?? '',
  supplierName: r.supplier_name ?? '',
  purchaseOrderIds: (r.purchase_order_ids ?? []).map(toNumber),
  total: toNumber(r.total),
  status: toStatus(r.status),
  lines: Array.isArray(r.lines) ? (r.lines as StockEntryLine[]) : [],
  failing: toNumber(r.failing),
  invoiceSequential: toNullableNumber(r.invoice_sequential),
  payload: isObject(r.payload) ? (r.payload as StockEntryRecord['payload']) : null,
  siengeStatus: toNullableNumber(r.sienge_status),
  error: r.error ?? '',
  notifiedAt: r.notified_at ? toIso(r.notified_at) : null,
  stockUnmoved: Array.isArray(r.stock_unmoved) ? r.stock_unmoved.map(toNumber).filter(id => id > 0) : null,
  excludedAt: r.excluded_at ? toIso(r.excluded_at) : null,
  excludedBy: r.excluded_by ?? null,
  excludedByName: r.excluded_by_name ?? '',
  exclusionReason: r.exclusion_reason ?? '',
  createdBy: r.created_by,
  createdByName: r.created_by_name ?? '',
  createdAt: toIso(r.created_at),
  updatedAt: toIso(r.updated_at),
});

/** Uma `sending` que passou do prazo (puro), contado da última gravação dela. */
export const isStaleSending = (record: Pick<StockEntryRecord, 'status' | 'createdAt' | 'updatedAt'>, now: Date) => {
  if (record.status !== 'sending') return false;
  const at = Date.parse(record.updatedAt || record.createdAt);
  return Number.isFinite(at) && now.getTime() - at >= STOCK_ENTRY_SENDING_TIMEOUT_MS;
};

/* ---------- erros do banco ---------- */

type DbError = { code?: string; message?: string; details?: string | null } | null;
const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';
/** 42703 na leitura, PGRST204 na gravação. */
const missingColumn = (code?: string) => code === '42703' || code === 'PGRST204';
function check(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code) || missingColumn(error.code)) throw new StockEntryUnavailableError();
  throw new Error(`Falha ao ${action}: ${error.message ?? error.code ?? 'erro desconhecido'}`);
}
/** O 23505 veio do índice parcial (a nota já ativa) e não da chave primária? O Postgres põe o nome da restrição
 * na mensagem e a coluna em `details` (`Key (nfe_key)=(...) already exists.`). */
const activeKeyConflict = (error: NonNullable<DbError>) =>
  `${error.message ?? ''} ${error.details ?? ''}`.includes(ACTIVE_INDEX) || /\(nfe_key\)/.test(error.details ?? '');

/* ---------- leitura ---------- */

/** A tabela existe? Usada pela leitura da aba para a tela dizer de antemão que a entrada de nota está
 * indisponível (falta a 0069). Outro erro não vira "indisponível". */
export async function stockEntriesReady(): Promise<boolean> {
  const { error } = await getServiceClient().from(ENTRIES).select('id').limit(0);
  return !(error && (missingTable(error.code) || missingColumn(error.code)));
}

/** A entrada pelo id da tentativa, ou nulo. A rota usa no `lancar` para responder pelo resultado guardado quando a
 * tela reenvia o mesmo id (falha de rede no meio), sem chamar o Sienge de novo. */
export async function getStockEntry(id: string): Promise<StockEntryRecord | null> {
  const { data, error } = await getServiceClient().from(ENTRIES).select(COLUMNS).eq('id', id).maybeSingle();
  check(error, 'ler a entrada de nota');
  return data ? stockEntryFromRow(data as unknown as StockEntryRow) : null;
}

/** As linhas lançadas ou em lançamento de uma chave, a lançada primeiro. O índice parcial garante no máximo uma;
 * a ordem só protege contra um banco sem o índice. Sem efeito colateral. */
async function readActive(nfeKey: string): Promise<StockEntryRecord[]> {
  const { data, error } = await getServiceClient()
    .from(ENTRIES)
    .select(COLUMNS)
    .eq('nfe_key', nfeKey)
    .in('status', ['launched', 'sending'])
    .order('created_at', { ascending: false });
  check(error, 'ler a entrada da nota');
  const records = ((data ?? []) as unknown as StockEntryRow[]).map(stockEntryFromRow);
  return [...records.filter(r => r.status === 'launched'), ...records.filter(r => r.status === 'sending')];
}

/** A entrada que impede bipar a nota de novo (regra 4, no Obra 360): a lançada daquela chave, ou a que está em
 * lançamento há menos de 15 minutos. A `sending` mais velha é lançamento interrompido: vira `failed`, com o aviso
 * de conferir no Sienge, e não é devolvida (a conferência da nota repetida no Sienge decide a nova tentativa). Se
 * ela terminou enquanto isso (a troca não pegou nenhuma linha), a chave é lida mais uma vez. */
export async function findActiveStockEntry(nfeKey: string, now: Date = new Date()): Promise<StockEntryRecord | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const [active] = await readActive(nfeKey);
    if (!active) return null;
    if (!isStaleSending(active, now)) return active;
    const { data, error } = await getServiceClient()
      .from(ENTRIES)
      .update({ status: 'failed', error: STOCK_ENTRY_INTERRUPTED_ERROR, updated_at: now.toISOString() })
      .eq('id', active.id)
      .eq('status', 'sending')
      .select('id');
    check(error, 'encerrar o lançamento interrompido');
    if (data?.length) return null;
  }
  return null;
}

/** As entradas da obra, da mais nova para a mais antiga (visão "Entradas"). */
export async function listStockEntries(workId: string, limit = 300): Promise<StockEntryRecord[]> {
  return readPages(workId ? [workId] : [], undefined, Math.max(1, Math.floor(limit)), 'ler as entradas de nota da obra');
}

/** As entradas das obras (indicadores do Dashboard geral, da aba 0, do resumo semanal e da Claudia): com `since`
 * (ISO), só as registradas a partir dele; da mais nova para a mais antiga, até 5000. */
export async function listStockEntriesForWorks(workIds: readonly string[], since?: string): Promise<StockEntryRecord[]> {
  const ids = [...new Set(workIds.filter(Boolean))];
  if (!ids.length) return [];
  const parts: string[][] = [];
  for (let at = 0; at < ids.length; at += IN_CHUNK) parts.push(ids.slice(at, at + IN_CHUNK));
  const lists = await Promise.all(parts.map(part => readPages(part, since, WORKS_LIMIT, 'ler as entradas de nota das obras')));
  return lists.flat().sort(newestFirst).slice(0, WORKS_LIMIT);
}

const newestFirst = (a: StockEntryRecord, b: StockEntryRecord) =>
  a.createdAt === b.createdAt ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : a.createdAt < b.createdAt ? 1 : -1;

/** As entradas de algumas obras em páginas de 1000, até `limit`, da mais nova para a mais antiga (o id desempata
 * para a paginação não pular nem repetir linha). */
async function readPages(
  workIds: readonly string[],
  since: string | undefined,
  limit: number,
  action: string,
): Promise<StockEntryRecord[]> {
  if (!workIds.length) return [];
  const db = getServiceClient();
  const rows: StockEntryRow[] = [];
  while (rows.length < limit) {
    const size = Math.min(PAGE, limit - rows.length);
    let query = db.from(ENTRIES).select(COLUMNS);
    query = workIds.length === 1 ? query.eq('work_id', workIds[0]) : query.filter('work_id', 'in', postgrestInList(workIds));
    if (since) query = query.gte('created_at', since);
    const { data, error } = await query
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(rows.length, rows.length + size - 1);
    check(error, action);
    const page = (data ?? []) as unknown as StockEntryRow[];
    rows.push(...page);
    if (page.length < size) break;
  }
  return rows.map(stockEntryFromRow);
}

/* ---------- gravação ---------- */

/** Reserva o lançamento ANTES das gravações no Sienge, sempre em `sending` (qualquer que seja o status do
 * `record`). As travas são do banco: a chave primária (mesma tentativa) e o índice parcial (mesma nota já lançada ou
 * em lançamento). Para separar os dois 23505 vale o nome do índice na mensagem; sem ele, a leitura pelo id decide. */
export async function claimStockEntry(record: StockEntryRecord): Promise<StockEntryClaim> {
  const sending: StockEntryStatus = 'sending';
  const inserted = await getServiceClient()
    .from(ENTRIES)
    .insert({ ...stockEntryToRow(record), status: sending });
  if (!inserted.error) return { outcome: 'claimed' };
  if (inserted.error.code !== '23505') check(inserted.error, 'reservar o lançamento da nota');
  if (!activeKeyConflict(inserted.error)) {
    const existing = await getStockEntry(record.id);
    if (existing) return { outcome: 'existing', record: existing };
  }
  const [active] = await readActive(record.nfeKey);
  return { outcome: 'blocked', record: active ?? null };
}

/** Grava como o lançamento terminou. Só troca um registro que está em `sending`: um lançamento já encerrado (pelo
 * prazo de 15 minutos, por exemplo) não é reescrito. O número da nota de compra só é gravado quando vem; os insumos
 * fora do estoque (`stockUnmoved`, 0075), só quando foram conferidos (lista, mesmo vazia). */
export async function finishStockEntry(
  id: string,
  patch: {
    status: 'launched' | 'failed' | 'refused';
    invoiceSequential?: number | null;
    stockUnmoved?: number[] | null;
    siengeStatus: number | null;
    error: string;
    now: string;
  },
): Promise<void> {
  const changes: Record<string, unknown> = {
    status: patch.status,
    sienge_status: patch.siengeStatus,
    error: patch.error.slice(0, 1000),
    updated_at: patch.now,
  };
  if (typeof patch.invoiceSequential === 'number') changes.invoice_sequential = patch.invoiceSequential;
  if (Array.isArray(patch.stockUnmoved)) changes.stock_unmoved = patch.stockUnmoved;
  const { error } = await getServiceClient().from(ENTRIES).update(changes).eq('id', id).eq('status', 'sending');
  check(error, 'gravar o resultado do lançamento da nota');
}

/** Grava a divergência ("Avisar o Suprimentos"), sempre em `divergent`. A divergente não entra no índice parcial,
 * então o único conflito possível é a mesma tentativa (mesmo id), que devolve o registro guardado com
 * `created: false`: a tela que repete o aviso não duplica a linha nem o e-mail. */
export async function saveDivergentStockEntry(record: StockEntryRecord): Promise<{ created: boolean; record: StockEntryRecord }> {
  const divergent: StockEntryStatus = 'divergent';
  const inserted = await getServiceClient()
    .from(ENTRIES)
    .insert({ ...stockEntryToRow(record), status: divergent });
  if (!inserted.error) return { created: true, record: { ...record, status: divergent } };
  if (inserted.error.code !== '23505') check(inserted.error, 'gravar a divergência da nota');
  const existing = await getStockEntry(record.id);
  if (!existing) throw new Error('Falha ao gravar a divergência da nota: o registro mudou durante a gravação. Tente de novo.');
  return { created: false, record: existing };
}

/** Quando o e-mail da divergência entrou na fila. */
export async function markStockEntryNotified(id: string, at: string): Promise<void> {
  const { error } = await getServiceClient().from(ENTRIES).update({ notified_at: at, updated_at: at }).eq('id', id);
  check(error, 'marcar o aviso da divergência');
}

/** Marca a entrada como excluída (11/12/2026, 0075), DEPOIS de a rota conferir que a nota de compra sumiu do
 * Sienge. Só troca a linha que ainda está na situação lida (`from`): duas pessoas excluindo ao mesmo tempo, ou a
 * entrada mudando no meio, não reescrevem nada, e a função devolve nulo. Devolve a entrada como ficou. */
export async function excludeStockEntry(
  id: string,
  patch: { from: 'launched' | 'failed'; at: string; by: string; byName: string; reason: string },
): Promise<StockEntryRecord | null> {
  const excluded: StockEntryStatus = 'excluded';
  const { data, error } = await getServiceClient()
    .from(ENTRIES)
    .update({
      status: excluded,
      excluded_at: patch.at,
      excluded_by: patch.by,
      excluded_by_name: patch.byName.slice(0, 200),
      exclusion_reason: patch.reason.slice(0, 500),
      updated_at: patch.at,
    })
    .eq('id', id)
    .eq('status', patch.from)
    .select(COLUMNS);
  check(error, 'excluir a entrada de nota');
  const [row] = (data ?? []) as unknown as StockEntryRow[];
  return row ? stockEntryFromRow(row) : null;
}
