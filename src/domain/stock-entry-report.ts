import { addStockDays, daysBetween, stockDay } from './stock';
import {
  formatCnpj,
  summarizeStockEntries,
  unmovedLinesOf,
  type StockEntryRecord,
  type StockEntryStatus,
  type StockEntrySummary,
  type StockEntrySupplierRow,
} from './stock-entry';

/** Indicadores da entrada de nota (regra 15 do modelo aprovado em 07/12/2026): "os números entram no Dashboard geral
 * (aba Estoque), na aba 0 da obra, no resumo semanal e na Claudia: notas lançadas, divergências por fornecedor e dias
 * entre a emissão da nota e a entrada".
 *
 * As contas de uma obra (ou de várias) são de `summarizeStockEntries` (`stock-entry.ts`); aqui ficam só as contas
 * que os painéis precisam por cima dela, todas puras:
 * - a janela padrão (90 dias até hoje, a mesma das Análises do estoque) e o instante que a leitura do banco recebe;
 * - a linha enxuta de cada entrada para as listas ("Últimas entradas"), sem as linhas do confronto nem o corpo
 *   enviado ao Sienge, que a tela não usa e pesariam na resposta;
 * - as divergências por fornecedor com as obras em que aconteceram (o quadro do Dashboard geral junta as obras);
 * - o bloco da aba 0 e o da semana do resumo semanal.
 *
 * Dia de cada entrada = o dia de Brasília em que ela foi registrada (`stockDay(createdAt)`), como em
 * `summarizeStockEntries`. A lista mostra todas as situações (inclusive "Lançando"); as contas seguem as de lá.
 *
 * 11/12/2026 (primeiro lançamento real): as contas ganharam as excluídas (`excluded`: a nota de compra foi excluída no
 * Sienge e a exclusão conferida; não conta como lançada nem soma valor) e as lançadas com insumo fora do estoque
 * (`unstocked`: o Sienge baixou o pedido sem dar entrada do insumo, regra do cadastro do insumo lá). A linha da lista
 * leva os insumos fora do estoque da lançada e, na excluída, quando, quem e o motivo. */

/** Janela do Dashboard geral, que não tem filtro de período: os últimos 90 dias corridos, hoje incluído. */
export const STOCK_ENTRY_WINDOW_DAYS = 90;

/** Um período em dias civis de Brasília, inclusive nas duas pontas. */
export interface StockEntryPeriod {
  from: string;
  to: string;
}

/** Os `days` dias corridos que terminam em `today` (AAAA-MM-DD). */
export function stockEntryWindow(today: string, days = STOCK_ENTRY_WINDOW_DAYS): StockEntryPeriod {
  return { from: addStockDays(today, -(Math.max(1, Math.floor(days)) - 1)), to: today };
}

/** O começo do dia `from` em Brasília (UTC−3, sem horário de verão), como `listStockEntriesForWorks(…, since)`
 * espera: o banco compara com `created_at`. As contas ainda refiltram pelo dia, então a folga não muda número. */
export const stockEntrySince = (from: string) => `${from}T00:00:00-03:00`;

/** O nome do fornecedor como os quadros o mostram: o nome da nota ou, sem ele, o CNPJ formatado (o mesmo critério
 * de `summarizeStockEntries`, para as linhas casarem). */
export const stockEntrySupplier = (record: Pick<StockEntryRecord, 'supplierName' | 'supplierCnpj'>) =>
  record.supplierName || formatCnpj(record.supplierCnpj);

/** Dias entre a emissão da nota e o registro da entrada (nunca negativo); nulo sem data de emissão. */
export function stockEntryDays(record: Pick<StockEntryRecord, 'issueDate' | 'createdAt'>): number | null {
  return record.issueDate ? Math.max(0, daysBetween(record.issueDate, stockDay(record.createdAt))) : null;
}

/** As entradas registradas no período (todas sem período), da mais nova para a mais antiga. */
export function stockEntriesIn(records: readonly StockEntryRecord[], period?: StockEntryPeriod): StockEntryRecord[] {
  return records
    .filter(record => {
      if (!period) return true;
      const day = stockDay(record.createdAt);
      return day >= period.from && day <= period.to;
    })
    .sort((a, b) => (a.createdAt === b.createdAt ? b.id.localeCompare(a.id) : a.createdAt < b.createdAt ? 1 : -1));
}

/** Uma entrada como as listas dos painéis a mostram. */
export interface StockEntryListItem {
  id: string;
  workId: string;
  nfeNumber: number;
  nfeSeries: number;
  issueDate: string | null;
  supplier: string;
  /** Soma dos totais líquidos dos itens da nota. */
  total: number;
  status: StockEntryStatus;
  /** Linhas com erro no confronto (só nas divergentes). */
  failing: number;
  /** Número da nota de compra no Sienge, quando foi criada. */
  invoiceSequential: number | null;
  purchaseOrderIds: number[];
  createdAt: string;
  createdByName: string;
  /** Dias da emissão à entrada (`stockEntryDays`). */
  days: number | null;
  /** O motivo da falha ou da recusa, como ficou gravado; vazio nas demais. */
  error: string;
  /** Só na lançada (11/12/2026): os insumos que o Sienge deixou fora do estoque, pela descrição do pedido
   * (`unmovedLinesOf`); vazio quando tudo entrou ou não foi conferido. */
  unmoved: string[];
  /** Só na excluída (11/12/2026): quando, por quem e por quê. Nulo e vazios nas demais. */
  excludedAt: string | null;
  excludedByName: string;
  exclusionReason: string;
}

export function stockEntryListItem(record: StockEntryRecord): StockEntryListItem {
  return {
    id: record.id,
    workId: record.workId,
    nfeNumber: record.nfeNumber,
    nfeSeries: record.nfeSeries,
    issueDate: record.issueDate,
    supplier: stockEntrySupplier(record),
    total: record.total,
    status: record.status,
    failing: record.failing,
    invoiceSequential: record.invoiceSequential,
    purchaseOrderIds: [...record.purchaseOrderIds],
    createdAt: record.createdAt,
    createdByName: record.createdByName,
    days: stockEntryDays(record),
    error: record.status === 'failed' || record.status === 'refused' ? record.error : '',
    unmoved: record.status === 'launched' ? unmovedLinesOf(record).map(line => line.description) : [],
    excludedAt: record.status === 'excluded' ? record.excludedAt : null,
    excludedByName: record.status === 'excluded' ? record.excludedByName : '',
    exclusionReason: record.status === 'excluded' ? record.exclusionReason : '',
  };
}

/** Um fornecedor com divergência e as obras em que ela aconteceu. */
export interface StockEntrySupplierWorks extends StockEntrySupplierRow {
  /** Ids das obras com nota divergente do fornecedor no período, na ordem da entrada mais nova. */
  workIds: string[];
}

/** As divergências por fornecedor no período (as de `summarizeStockEntries`, do que mais diverge para o que menos),
 * com as obras de cada um. Junta as obras quando `records` traz várias. */
export function stockEntrySuppliers(records: readonly StockEntryRecord[], period?: StockEntryPeriod): StockEntrySupplierWorks[] {
  const works = new Map<string, string[]>();
  for (const record of stockEntriesIn(records, period)) {
    if (record.status !== 'divergent') continue;
    const supplier = stockEntrySupplier(record);
    const list = works.get(supplier) ?? [];
    if (!list.includes(record.workId)) list.push(record.workId);
    works.set(supplier, list);
  }
  return summarizeStockEntries(records, period).bySupplier.map(row => ({ ...row, workIds: works.get(row.supplier) ?? [] }));
}

/** Teve alguma entrada no período, de qualquer situação: `lastAt` sai de todas as entradas do período, inclusive a
 * "lançando", que não entra em nenhuma coluna mas é uso. */
export const hasStockEntries = (summary: Pick<StockEntrySummary, 'lastAt'>) => summary.lastAt !== null;

// ----- Dashboard geral, aba Estoque -----

/** As entradas do Dashboard geral (`GET /api/estoque/geral`), além dos números de cada obra em
 * `StockPortfolioWork.entries`:
 * - `ready`: o período lido, os números somando as obras, as divergências por fornecedor juntando as obras e TODAS
 *   as entradas do período (a tela mostra as primeiras e "Ver todas");
 * - `unavailable`: falta a migração 0069 (a tela diz isso e o resto do quadro segue);
 * - `error`: a leitura falhou, com a frase para a tela. */
export type StockPortfolioEntries =
  | {
      status: 'ready';
      from: string;
      to: string;
      total: StockEntrySummary;
      suppliers: StockEntrySupplierWorks[];
      recent: StockEntryListItem[];
    }
  | { status: 'unavailable'; message: string }
  | { status: 'error'; message: string };

/** Os números de cada obra de `workIds` e o quadro geral, no período. Entrada de obra fora de `workIds` não entra
 * (a leitura já vem recortada; aqui é só a garantia). */
export function stockPortfolioEntries(
  records: readonly StockEntryRecord[],
  workIds: readonly string[],
  period: StockEntryPeriod,
): { byWork: Record<string, StockEntrySummary>; entries: Extract<StockPortfolioEntries, { status: 'ready' }> } {
  const ids = new Set(workIds);
  const own = records.filter(record => ids.has(record.workId));
  const byWork = Object.fromEntries(
    [...ids].map(id => [
      id,
      summarizeStockEntries(
        own.filter(record => record.workId === id),
        period,
      ),
    ]),
  );
  return {
    byWork,
    entries: {
      status: 'ready',
      from: period.from,
      to: period.to,
      total: summarizeStockEntries(own, period),
      suppliers: stockEntrySuppliers(own, period),
      recent: stockEntriesIn(own, period).map(stockEntryListItem),
    },
  };
}

// ----- Aba 0 da obra -----

/** O quadro "2.5 · Entradas de nota" da aba 0: os números da obra no período, as divergências por fornecedor e
 * TODAS as entradas do período (na tela, 5 e "Ver todas"; no PDF, inteiras). */
export interface StockEntryBlock {
  from: string;
  to: string;
  summary: StockEntrySummary;
  suppliers: StockEntrySupplierRow[];
  entries: StockEntryListItem[];
}

/** O bloco da obra no período; `undefined` quando nenhuma entrada foi registrada nele (o quadro não aparece, como
 * os outros módulos sem dado). */
export function buildStockEntryBlock(records: readonly StockEntryRecord[], period: StockEntryPeriod): StockEntryBlock | undefined {
  const entries = stockEntriesIn(records, period);
  if (!entries.length) return undefined;
  const summary = summarizeStockEntries(records, period);
  return { from: period.from, to: period.to, summary, suppliers: summary.bySupplier, entries: entries.map(stockEntryListItem) };
}

// ----- Resumo semanal -----

/** Os números de uma obra na semana do resumo semanal (o contrato `StockEntryWeek` de `weekly-report-types.ts`):
 * notas lançadas, divergentes, falhas no lançamento, recusadas pelo Sienge, excluídas e lançadas com insumo fora do
 * estoque (as duas desde 11/12/2026), valor lançado, média e máximo de dias da emissão à entrada e os fornecedores com
 * divergência. `undefined` sem nenhuma entrada na semana. */
export function stockEntryWeekOf(
  records: readonly StockEntryRecord[],
  period: StockEntryPeriod,
):
  | Pick<
      StockEntrySummary,
      | 'launched'
      | 'divergent'
      | 'failed'
      | 'refused'
      | 'excluded'
      | 'unstocked'
      | 'launchedValue'
      | 'averageDays'
      | 'maxDays'
      | 'bySupplier'
    >
  | undefined {
  const summary = summarizeStockEntries(records, period);
  if (!hasStockEntries(summary)) return undefined;
  const { launched, divergent, failed, refused, excluded, unstocked, launchedValue, averageDays, maxDays, bySupplier } = summary;
  return { launched, divergent, failed, refused, excluded, unstocked, launchedValue, averageDays, maxDays, bySupplier };
}
