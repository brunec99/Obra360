import { cleanStockText, STOCK_LIMITS, STOCK_MOVEMENT_WINDOW_DAYS, addStockDays, stockDay } from '../../../domain/stock';
import { DEFAULT_SIENGE_ACCOUNT, siengeScopedKey, type SiengeAccount } from '../../../domain/sienge-account';
import { siengeRequest, SiengeError } from './client';
import { enviarConsumo, novoContador, type ContadorSienge } from './consumo';

/** Estoque do Sienge para a aba 2.5 (30/11/2026, correção de rumo: a posição vem SEMPRE do Sienge).
 *
 * Duas consultas REST, as duas só de leitura, 200 linhas por página:
 * - `GET /stock-inventories/{costCenterId}/items`: o saldo (`quantity`) e o custo médio (`averagePrice`) de
 *   cada combinação insumo + detalhe + marca do centro de custo. Insumo zerado não vem;
 * - `GET /inventory-movements?costCenterId=&startDate=&endDate=`: os movimentos do período, com o valor de
 *   cada um.
 * O centro de custo da obra tem o mesmo código do empreendimento já ligado a ela (`sienge_building_id`).
 *
 * Escrito pelos campos da especificação (`stock-inventories-v1`) e conferido com a leitura real do Atmos em
 * 30/11/2026 (centro de custo 32). A saída bipada (`stock-exit.ts`) usa daqui as linhas de cada insumo
 * (detalhe e marca, `lines`), o tipo e o documento de cada movimento (`typeId`, `documentId`) e o
 * `invalidate`, que faz a tela reler o Sienge depois de um lançamento.
 *
 * O que tem rede é `fetchSiengeInventory` e `fetchSiengeInventoryMovements`; o resto (`normalize…`,
 * `StockInventoryReader`) é puro ou recebe as leituras por parâmetro, e tem teste.
 *
 * Duas contas do Sienge (05/12/2026): o Tauá lê o Sienge da Dreamis, outra base, com outro usuário de API e
 * outros códigos (o centro de custo 1 da Dreamis não é o 1 da ATR). Toda leitura leva a conta da obra até o
 * contador (`novoContador('estoque', conta)`), que escolhe a credencial em `siengeRequest`, e toda memória
 * daqui tem a chave conta + centro de custo (`siengeScopedKey`). */

const PAGE = 200;
/** Trava contra uma rota que ignore o `offset`: 250 páginas são 50 mil linhas. */
const MAX_PAGES = 250;

/** Uma linha do estoque do Sienge: a combinação insumo + detalhe + marca. É dela que uma saída sai. */
export interface SiengeInventoryLine {
  detailId: number | null;
  trademarkId: number | null;
  /** Detalhe e marca ("Tamanho G · Marca X"); vazio quando a linha não tem nenhum dos dois. */
  label: string;
  quantity: number;
}

/** O saldo de um insumo no centro de custo, já somadas as linhas de detalhe e marca. */
export interface SiengeInventoryResource {
  /** Código numérico do insumo no Sienge: a chave que liga ao cadastro (`stock_items.sienge_resource_id`). */
  resourceId: number;
  name: string;
  /** Unidade básica do insumo, a do controle de estoque. */
  unit: string;
  quantity: number;
  /** Custo médio ponderado pela quantidade das linhas; nulo quando o Sienge não informa custo. */
  averagePrice: number | null;
  /** As linhas (detalhe e marca) que formam o saldo, na ordem em que o Sienge as devolve. */
  lines: SiengeInventoryLine[];
}

/** Um movimento de estoque do Sienge. */
export interface SiengeInventoryMovement {
  /** Identificador único e imutável do movimento no Sienge. */
  id: number;
  resourceId: number;
  name: string;
  unit: string;
  kind: 'in' | 'out';
  /** Data do movimento (AAAA-MM-DD); o Sienge não informa a hora. */
  date: string;
  /** Quantidade na unidade básica do insumo, sempre positiva. */
  quantity: number;
  /** Valor do movimento, sempre positivo; nulo quando o Sienge não informa. */
  value: number | null;
  /** Tipo de movimento ("COMPRA", "CONSUMO"). */
  typeLabel: string;
  /** Código do tipo de movimento (`movementTypeId`); nulo quando o Sienge não informa. */
  typeId: number | null;
  /** Código do tipo de documento (`documentId`, "REQ"), sem o número. */
  documentId: string;
  /** Documento e número ("NF 1234", com a série quando houver). */
  document: string;
  supplier: string;
  /** Detalhe e marca do insumo, quando houver. */
  detail: string;
}

const asText = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
const asNumber = (value: unknown): number | null => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(n) ? n : null;
};
const asId = (value: unknown): number | null => {
  const n = asNumber(value);
  return n !== null && Number.isInteger(n) && n > 0 ? n : null;
};
/** O Sienge informa quantidade com até quatro casas; o arredondamento só tira o ruído da soma. */
const round4 = (value: number) => Math.round(value * 10_000) / 10_000;
const itemName = (value: unknown) => cleanStockText(asText(value)).slice(0, STOCK_LIMITS.name).trim();
const itemUnit = (value: unknown) => cleanStockText(asText(value)).slice(0, STOCK_LIMITS.unit).trim() || 'un';

/** Soma as linhas de `GET /stock-inventories/{id}/items` por insumo. Cada linha é uma combinação
 * insumo + detalhe + marca; o Obra 360 trabalha por insumo, então a quantidade soma e o custo médio é
 * ponderado pela quantidade (Σ quantidade × custo ÷ Σ quantidade): assim saldo × custo médio do insumo é
 * exatamente a soma do valor das linhas do Sienge. Linha sem `resourceId` ou sem quantidade é ignorada. O
 * nome e a unidade são os da primeira linha do insumo. Na resposta real o nome vem em `resourceName` (a
 * especificação diz `resourceDescription`; os dois são aceitos). Puro. */
/** Custo médio que o Sienge devolve para o insumo sem preço. */
const SIENGE_NO_PRICE = 0.0001;

export function normalizeInventoryItems(raw: readonly unknown[]): SiengeInventoryResource[] {
  const byResource = new Map<number, { name: string; unit: string; quantity: number; value: number; lines: SiengeInventoryLine[] }>();
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const row = entry as Record<string, unknown>;
    const resourceId = asId(row.resourceId);
    const quantity = asNumber(row.quantity);
    if (resourceId === null || quantity === null) continue;
    // Conferido na leitura real do Atmos (30/11/2026): o insumo que nunca teve preço vem com custo médio
    // 0,0001 (178 de 473 linhas), e não nulo. Conta como sem preço.
    const read = asNumber(row.averagePrice) ?? 0;
    const price = read > SIENGE_NO_PRICE ? read : 0;
    const current = byResource.get(resourceId) ?? {
      name: itemName(row.resourceName ?? row.resourceDescription),
      unit: itemUnit(row.unitOfMeasure),
      quantity: 0,
      value: 0,
      lines: [],
    };
    if (!current.name) current.name = itemName(row.resourceName ?? row.resourceDescription);
    current.quantity += quantity;
    current.value += quantity * Math.max(price, 0);
    const detailId = asId(row.detailId);
    const trademarkId = asId(row.trademarkId);
    const twin = current.lines.find(line => line.detailId === detailId && line.trademarkId === trademarkId);
    if (twin) twin.quantity = round4(twin.quantity + quantity);
    else
      current.lines.push({
        detailId,
        trademarkId,
        label: [cleanStockText(asText(row.detailDescription)), cleanStockText(asText(row.trademarkDescription))]
          .filter(Boolean)
          .join(' · ')
          .slice(0, STOCK_LIMITS.text),
        quantity: round4(quantity),
      });
    byResource.set(resourceId, current);
  }
  return [...byResource].map(([resourceId, row]) => {
    const quantity = round4(row.quantity);
    return {
      resourceId,
      name: row.name,
      unit: row.unit,
      quantity,
      averagePrice: quantity > 0 && row.value > 0 ? row.value / quantity : null,
      lines: row.lines,
    };
  });
}

/** `inputOutput` da especificação: o exemplo é "INPUT"; aceita também a grafia em português, por garantia. */
function movementKind(value: unknown): 'in' | 'out' | null {
  const text = asText(value).trim().toUpperCase();
  if (/^(INPUT|IN|ENTRADA|E)$/.test(text)) return 'in';
  if (/^(OUTPUT|OUT|SAIDA|SAÍDA|S)$/.test(text)) return 'out';
  return null;
}

/** Os movimentos de `GET /inventory-movements` no formato da aba. Fica de fora a linha sem id, sem insumo,
 * sem data válida, sem quantidade ou sem sentido (entrada/saída) reconhecido. Sai em ordem de data e de id
 * (a ordem em que o Sienge os criou). Puro. */
export function normalizeInventoryMovements(raw: readonly unknown[]): SiengeInventoryMovement[] {
  const seen = new Set<number>();
  const out: SiengeInventoryMovement[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const row = entry as Record<string, unknown>;
    const id = asId(row.id);
    const resourceId = asId(row.resourceId);
    const kind = movementKind(row.inputOutput);
    const date = asText(row.movementDate).slice(0, 10);
    const quantity = asNumber(row.movementQuantity);
    if (id === null || resourceId === null || kind === null || seen.has(id)) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) continue;
    if (quantity === null || quantity === 0) continue;
    seen.add(id);
    // `movementValue` é o preço UNITÁRIO do movimento, e não o total (conferido na leitura real do Atmos:
    // entrada de 35 un com movementValue 260,7143 = custo médio do insumo). O valor é quantidade × preço.
    const unitValue = asNumber(row.movementValue);
    const value = unitValue === null ? null : Math.round(Math.abs(quantity) * Math.abs(unitValue) * 100) / 100;
    const series = cleanStockText(asText(row.series));
    const document = [cleanStockText(asText(row.documentId)), cleanStockText(asText(row.movementNumber)), series ? `série ${series}` : '']
      .filter(Boolean)
      .join(' ');
    out.push({
      id,
      resourceId,
      name: itemName(row.resourceDescription),
      unit: itemUnit(row.baseUnitOfMeasureSymbol || row.unitOfMeasureSymbol),
      kind,
      date,
      quantity: round4(Math.abs(quantity)),
      value,
      typeLabel: cleanStockText(asText(row.movementTypeDescription)).slice(0, STOCK_LIMITS.text),
      typeId: asId(row.movementTypeId),
      // O Sienge devolve o documento com espaço no fim ("REQ ").
      documentId: cleanStockText(asText(row.documentId)),
      document: document.slice(0, STOCK_LIMITS.text),
      supplier: cleanStockText(asText(row.supplierName)).slice(0, STOCK_LIMITS.text),
      detail: [cleanStockText(asText(row.detailDescription)), cleanStockText(asText(row.trademarkDescription))]
        .filter(Boolean)
        .join(' · ')
        .slice(0, STOCK_LIMITS.text),
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
}

/** Percorre as páginas de uma rota REST do Sienge (`results` + `resultSetMetadata.count`). */
async function collect(contador: ContadorSienge, path: string, query: Record<string, string | number> = {}): Promise<unknown[]> {
  const all: unknown[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { body } = await siengeRequest(contador, path, { query: { ...query, limit: PAGE, offset: page * PAGE } });
    const read = body as { results?: unknown; resultSetMetadata?: { count?: unknown } } | null;
    const results = Array.isArray(read?.results) ? read.results : [];
    all.push(...results);
    const count = Number(read?.resultSetMetadata?.count);
    if (results.length < PAGE || (Number.isFinite(count) && all.length >= count)) break;
  }
  return all;
}

/** A posição do estoque de um centro de custo, no Sienge da conta. Conta o consumo na origem `estoque`. */
export async function fetchSiengeInventory(costCenterId: number, account: SiengeAccount): Promise<SiengeInventoryResource[]> {
  const contador = novoContador('estoque', account);
  try {
    return normalizeInventoryItems(await collect(contador, `/stock-inventories/${costCenterId}/items`));
  } finally {
    await enviarConsumo(contador);
  }
}

/** Os movimentos de um centro de custo entre duas datas (AAAA-MM-DD, inclusive), no Sienge da conta. */
export async function fetchSiengeInventoryMovements(
  costCenterId: number,
  startDate: string,
  endDate: string,
  account: SiengeAccount,
): Promise<SiengeInventoryMovement[]> {
  const contador = novoContador('estoque', account);
  try {
    return normalizeInventoryMovements(await collect(contador, '/inventory-movements', { costCenterId, startDate, endDate }));
  } finally {
    await enviarConsumo(contador);
  }
}

/** A cota da empresa no Sienge está apertada: a posição de um centro de custo vale 15 minutos na memória do
 * servidor e os movimentos (que podem ser dezenas de páginas), 60 minutos. */
export const STOCK_POSITION_MIN_INTERVAL_MS = 15 * 60 * 1000;
export const STOCK_MOVEMENTS_MIN_INTERVAL_MS = 60 * 60 * 1000;
/** Depois de um 403, o Sienge não é chamado de novo por um minuto: a recusa é do usuário de API (vale para
 * todas as obras da mesma conta), e cada tentativa é uma chamada paga. Sem isso, o Dashboard geral gastaria
 * uma chamada por obra a cada visita enquanto a liberação não vem. Cada conta tem o seu usuário de API: a
 * recusa de uma não segura a outra. */
export const STOCK_DENIED_MEMO_MS = 60 * 1000;

/** Última leitura de cada chave, com pedidos simultâneos juntados numa leitura só (molde do `BudgetCache`).
 * Erro não fica guardado. A chave é a conta mais o centro de custo (`siengeScopedKey`); quem pede passa a
 * leitura junto, porque ela precisa dos dois. */
class TimedReads<T> {
  private readonly last = new Map<string, { at: number; value: T }>();
  private readonly pending = new Map<string, Promise<{ at: number; value: T }>>();

  constructor(
    private readonly now: () => number,
    private readonly minIntervalMs: number,
  ) {}

  async get(key: string, read: () => Promise<T>): Promise<{ at: number; value: T }> {
    const cached = this.last.get(key);
    if (cached && this.now() - cached.at < this.minIntervalMs) return cached;
    let reading = this.pending.get(key);
    if (!reading) {
      reading = read().then(
        value => {
          const entry = { at: this.now(), value };
          this.last.set(key, entry);
          this.pending.delete(key);
          return entry;
        },
        cause => {
          this.pending.delete(key);
          throw cause;
        },
      );
      this.pending.set(key, reading);
    }
    return reading;
  }

  /** Esquece a leitura guardada: o próximo pedido lê de novo. Uma leitura em andamento segue valendo para
   * quem já a esperava, mas o resultado dela não fica guardado como atual. */
  forget(key: string) {
    this.last.delete(key);
    this.pending.delete(key);
  }
}

export interface SiengeInventoryRead {
  costCenterId: number;
  resources: SiengeInventoryResource[];
  /** Quando a posição foi lida e quando o Sienge pode ser lido de novo (ISO). */
  readAt: string;
  nextReadAt: string;
  /** Nulo quando a consulta não pediu os movimentos ou quando só eles falharam (`movementsError`). */
  movements: SiengeInventoryMovement[] | null;
  /** Primeiro dia coberto pelos movimentos (AAAA-MM-DD). */
  movementsSince: string | null;
  movementsReadAt: string | null;
  /** A posição foi lida, mas os movimentos não (por exemplo, só um dos dois recursos foi liberado). */
  movementsError: SiengeError | null;
}

export interface StockInventoryReaderDeps {
  readPosition: (costCenterId: number, account: SiengeAccount) => Promise<SiengeInventoryResource[]>;
  readMovements: (costCenterId: number, startDate: string, endDate: string, account: SiengeAccount) => Promise<SiengeInventoryMovement[]>;
  now: () => number;
}

export interface StockInventoryReadOptions {
  movements: boolean;
  /** De qual Sienge é o centro de custo (a conta da obra). Sem ela, a ATR. */
  account?: SiengeAccount;
}

/** A leitura do estoque de um centro de custo, com as duas janelas de memória e a memória curta da recusa.
 * A posição é lida primeiro; os movimentos só são pedidos se ela veio (uma recusa custa uma chamada, não
 * duas). Falha na posição é lançada (`SiengeError`); falha só nos movimentos volta em `movementsError`,
 * com a posição. As janelas e a recusa são guardadas por conta: o centro de custo 1 da Dreamis e o 1 da ATR
 * são leituras diferentes, e o 403 do usuário de API de uma conta não vale para a outra. */
// shortcut: janela na memória de um processo (o container de produção é um só); evoluir para Redis ou
// banco se o Obra 360 passar a rodar com mais de uma réplica, senão cada uma lê o Sienge por conta própria.
export class StockInventoryReader {
  private readonly deps: StockInventoryReaderDeps;
  private readonly positions: TimedReads<SiengeInventoryResource[]>;
  private readonly movements: TimedReads<{ since: string; movements: SiengeInventoryMovement[] }>;
  private readonly denied = new Map<SiengeAccount, { until: number; error: SiengeError }>();

  constructor(deps: Partial<StockInventoryReaderDeps> = {}) {
    this.deps = { readPosition: fetchSiengeInventory, readMovements: fetchSiengeInventoryMovements, now: Date.now, ...deps };
    this.positions = new TimedReads(this.deps.now, STOCK_POSITION_MIN_INTERVAL_MS);
    this.movements = new TimedReads(this.deps.now, STOCK_MOVEMENTS_MIN_INTERVAL_MS);
  }

  /** Não chama o Sienge da conta dentro do minuto seguinte a um 403 dela, e guarda o 403 que chegar. */
  private async guarded<T>(account: SiengeAccount, read: () => Promise<T>): Promise<T> {
    const denied = this.denied.get(account);
    if (denied && this.deps.now() < denied.until) throw denied.error;
    try {
      return await read();
    } catch (cause) {
      if (cause instanceof SiengeError && cause.upstream === 403)
        this.denied.set(account, { until: this.deps.now() + STOCK_DENIED_MEMO_MS, error: cause });
      throw cause;
    }
  }

  /** Depois de um lançamento no Sienge (saída bipada): a posição e os movimentos do centro de custo da conta
   * são relidos no próximo pedido, sem esperar as janelas de 15 e 60 minutos. */
  invalidate(costCenterId: number, account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT) {
    const key = siengeScopedKey(account, costCenterId);
    this.positions.forget(key);
    this.movements.forget(key);
  }

  async read(costCenterId: number, options: StockInventoryReadOptions): Promise<SiengeInventoryRead> {
    const account = options.account ?? DEFAULT_SIENGE_ACCOUNT;
    const key = siengeScopedKey(account, costCenterId);
    const position = await this.positions.get(key, () => this.guarded(account, () => this.deps.readPosition(costCenterId, account)));
    const read: SiengeInventoryRead = {
      costCenterId,
      resources: position.value,
      readAt: new Date(position.at).toISOString(),
      nextReadAt: new Date(position.at + STOCK_POSITION_MIN_INTERVAL_MS).toISOString(),
      movements: null,
      movementsSince: null,
      movementsReadAt: null,
      movementsError: null,
    };
    if (!options.movements) return read;
    try {
      const moves = await this.movements.get(key, async () => {
        // A janela é contada em dias de Brasília, o mesmo fuso de `stockDay`.
        const today = stockDay(new Date(this.deps.now()).toISOString());
        const since = addStockDays(today, -(STOCK_MOVEMENT_WINDOW_DAYS - 1));
        return { since, movements: await this.guarded(account, () => this.deps.readMovements(costCenterId, since, today, account)) };
      });
      read.movements = moves.value.movements;
      read.movementsSince = moves.value.since;
      read.movementsReadAt = new Date(moves.at).toISOString();
    } catch (cause) {
      if (!(cause instanceof SiengeError)) throw cause;
      read.movementsError = cause;
    }
    return read;
  }
}

/** O leitor do processo: as rotas /api/estoque, /api/estoque/geral e os relatórios da Claudia dividem a
 * mesma memória. Fica em `globalThis` porque cada rota do Next pode carregar a sua cópia deste módulo. */
const READER_KEY = Symbol.for('obra360.stockInventoryReader');
export function stockInventoryReader(): StockInventoryReader {
  const holder = globalThis as { [READER_KEY]?: StockInventoryReader };
  holder[READER_KEY] ??= new StockInventoryReader();
  return holder[READER_KEY];
}
