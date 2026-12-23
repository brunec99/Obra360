import { AsyncLocalStorage } from 'node:async_hooks';
import { cleanStockText, STOCK_LIMITS, STOCK_MOVEMENT_WINDOW_DAYS, addStockDays, stockDay } from '../../../domain/stock';
import { DEFAULT_SIENGE_ACCOUNT, siengeScopedKey, type SiengeAccount } from '../../../domain/sienge-account';
import { dispararConsumo, siengeRequest, SiengeError } from './client';
import { novoContador, type ContadorSienge } from './consumo';

/** Estoque do Sienge para a aba 3.5 (30/11/2026, correção de rumo: a posição vem SEMPRE do Sienge).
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
    dispararConsumo(contador);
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
    dispararConsumo(contador);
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

/** Modo "última leitura" (22/12/2026): depois de uma releitura por trás que falhou, a próxima tentativa por
 * trás espera um minuto. Sem isso, a tela aberta (que pergunta de novo enquanto a releitura não chega)
 * gastaria uma chamada paga ao Sienge a cada pergunta durante uma falha dele. A leitura estrita (saída
 * bipada, entrada de nota) não espera: ela sempre tenta. */
export const STOCK_REFRESH_RETRY_MS = 60 * 1000;

interface TimedEntry<T> {
  at: number;
  value: T;
}
/** O que o modo "última leitura" entrega: a leitura guardada e o que está acontecendo com a releitura. */
interface TimedServed<T> {
  entry: TimedEntry<T>;
  /** A releitura em andamento, quando há uma (a leitura devolvida venceu ou foi descartada por um lançamento). */
  pending: Promise<TimedEntry<T>> | null;
  /** A última releitura falhou e a próxima tentativa por trás ainda espera `STOCK_REFRESH_RETRY_MS`. */
  failure: { at: number; cause: unknown } | null;
}

/** Última leitura de cada chave, com pedidos simultâneos juntados numa leitura só (molde do `BudgetCache`):
 * há no máximo UMA leitura em andamento por chave, quem quer que a tenha pedido. Erro não fica guardado
 * como leitura. A chave é a conta mais o centro de custo (`siengeScopedKey`); quem pede passa a leitura
 * junto, porque ela precisa dos dois.
 *
 * Dois jeitos de pedir:
 * - `get` (estrito): devolve a leitura guardada se ela está dentro da janela e nenhum lançamento a
 *   descartou; senão ESPERA a leitura nova. É o de sempre, e é o que a saída bipada e a entrada de nota usam;
 * - `serve` (última leitura): devolve na hora a leitura guardada, mesmo vencida ou descartada, e dispara a
 *   releitura por trás. Quem recebe sabe pela resposta que ela está sendo relida, ou que a releitura falhou.
 *   Nunca inventa nada: o valor devolvido é sempre uma leitura inteira do Sienge, com a hora dela. */
class TimedReads<T> {
  private readonly last = new Map<string, TimedEntry<T>>();
  /** Chaves cuja leitura guardada um lançamento descartou: ela só serve como "última leitura". */
  private readonly discarded = new Set<string>();
  private readonly pending = new Map<string, Promise<TimedEntry<T>>>();
  /** A última releitura que falhou, enquanto houver uma leitura anterior para continuar mostrando. */
  private readonly failures = new Map<string, { at: number; cause: unknown }>();

  constructor(
    private readonly now: () => number,
    private readonly minIntervalMs: number,
  ) {}

  /** A leitura guardada que ainda vale: dentro da janela e não descartada. */
  private current(key: string): TimedEntry<T> | undefined {
    const cached = this.last.get(key);
    return cached && !this.discarded.has(key) && this.now() - cached.at < this.minIntervalMs ? cached : undefined;
  }

  /** Entra na leitura em andamento da chave, ou começa uma. O resultado só fica guardado se nada descartou
   * esta leitura no caminho (um lançamento no meio dela: o que ela leu pode ser de antes do lançamento). */
  private start(key: string, read: () => Promise<T>): Promise<TimedEntry<T>> {
    const running = this.pending.get(key);
    if (running) return running;
    const reading: Promise<TimedEntry<T>> = read().then(
      value => {
        const entry = { at: this.now(), value };
        if (this.pending.get(key) === reading) {
          this.pending.delete(key);
          this.last.set(key, entry);
          this.discarded.delete(key);
          this.failures.delete(key);
        }
        return entry;
      },
      cause => {
        if (this.pending.get(key) === reading) {
          this.pending.delete(key);
          if (this.last.has(key)) this.failures.set(key, { at: this.now(), cause });
        }
        throw cause;
      },
    );
    this.pending.set(key, reading);
    return reading;
  }

  async get(key: string, read: () => Promise<T>): Promise<TimedEntry<T>> {
    return this.current(key) ?? this.start(key, read);
  }

  /** A última leitura na hora, com a releitura por trás quando ela venceu ou foi descartada. Nulo quando
   * não há leitura nenhuma guardada: aí não há o que mostrar e quem pede usa o `get`, esperando. */
  serve(key: string, read: () => Promise<T>, retryMs: number): TimedServed<T> | null {
    const cached = this.last.get(key);
    if (!cached) return null;
    if (this.current(key)) return { entry: cached, pending: null, failure: null };
    const failed = this.failures.get(key);
    const failure = failed && this.now() - failed.at < retryMs ? failed : null;
    let pending = this.pending.get(key) ?? null;
    if (!pending && !failure) {
      pending = this.start(key, read);
      // Ninguém espera esta leitura: a falha fica em `failures` e não pode virar rejeição sem tratamento.
      pending.catch(() => undefined);
    }
    return { entry: cached, pending, failure: pending ? null : failure };
  }

  /** Um lançamento mudou o que o Sienge devolveria: a leitura guardada deixa de valer para o `get` (o
   * próximo pedido estrito lê de novo), mas continua sendo a última leitura para o `serve`. Uma leitura em
   * andamento segue valendo para quem já a esperava, e o resultado dela não fica guardado. */
  discard(key: string) {
    if (this.last.has(key)) this.discarded.add(key);
    this.pending.delete(key);
    this.failures.delete(key);
  }

  /** Esquece tudo da chave: nem como "última leitura" o valor guardado é mostrado de novo. */
  forget(key: string) {
    this.last.delete(key);
    this.discarded.delete(key);
    this.pending.delete(key);
    this.failures.delete(key);
  }
}

/** Uma releitura por trás que falhou: a leitura devolvida continua sendo a última boa. */
export interface StockRefreshFailure {
  /** Quando a releitura falhou e a partir de quando outra é tentada por trás (ISO). */
  at: string;
  retryAt: string;
  cause: unknown;
}

/** Modo "última leitura": o que está acontecendo por trás com a leitura devolvida. */
export interface StockReadRefresh {
  /** A posição (ou os movimentos) devolvida venceu ou foi descartada por um lançamento, e a releitura do
   * Sienge está em andamento. */
  position: boolean;
  movements: boolean;
  positionFailure: StockRefreshFailure | null;
  movementsFailure: StockRefreshFailure | null;
}

/** O mesmo, do jeito que `GET /api/estoque` manda para a tela no campo `refresh` (ausente quando a posição
 * e os movimentos devolvidos estão dentro da janela). `failed` traz a frase pronta do motivo. A hora da
 * leitura devolvida continua em `sienge.readAt` e `sienge.movementsReadAt`. */
export type StockRefreshPart =
  { status: 'fresh' } | { status: 'refreshing' } | { status: 'failed'; at: string; retryAt: string; message: string };
export interface StockRefreshState {
  position: StockRefreshPart;
  movements: StockRefreshPart;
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
  /** Só no modo "última leitura": o que está sendo relido por trás e o que falhou. Ausente na leitura
   * estrita, em que tudo o que volta está dentro da janela. */
  refresh?: StockReadRefresh;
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
  /** `true`: modo "última leitura". Vencida a janela (ou depois de um lançamento), devolve na hora a última
   * leitura do Sienge, com a hora dela e `refresh` dizendo que está sendo relida, e dispara a releitura por
   * trás. Sem leitura nenhuma guardada, espera como a estrita. `false`: estrita. Sem o campo, vale o
   * `withLastStockReading` em volta da chamada, quando houver; senão, estrita. */
  allowStale?: boolean;
}

/** O pedido em andamento que aceita a última leitura. A leitura da aba 3.5 passa por `readStock`
 * (`stock-read.ts`), que chama o leitor sem opção nenhuma; a rota marca o pedido por aqui, e o leitor vê a
 * marca sem que nada no caminho precise repassá-la. Fica em `globalThis` pelo mesmo motivo do leitor: cada
 * rota do Next pode carregar a sua cópia deste módulo. */
interface LastReadingScope {
  refresh: StockReadRefresh | null;
}
const SCOPE_KEY = Symbol.for('obra360.stockLastReadingScope');
function lastReadingScope(): AsyncLocalStorage<LastReadingScope> {
  const holder = globalThis as { [SCOPE_KEY]?: AsyncLocalStorage<LastReadingScope> };
  holder[SCOPE_KEY] ??= new AsyncLocalStorage<LastReadingScope>();
  return holder[SCOPE_KEY];
}

/** Roda `run` aceitando a última leitura do Sienge (ver `allowStale`): as leituras do estoque feitas lá
 * dentro não esperam a releitura. Devolve junto o que ficou sendo relido por trás (`refresh`), ou nulo se
 * nenhuma leitura do estoque foi feita. Só `GET /api/estoque` usa: a saída bipada, a entrada de nota, o
 * Dashboard geral, a Claudia e o resumo semanal continuam na leitura estrita. */
export async function withLastStockReading<T>(run: () => Promise<T>): Promise<{ result: T; refresh: StockReadRefresh | null }> {
  const scope: LastReadingScope = { refresh: null };
  const result = await lastReadingScope().run(scope, run);
  return { result, refresh: scope.refresh };
}

/** A leitura do estoque de um centro de custo, com as duas janelas de memória e a memória curta da recusa.
 * A posição é lida primeiro; os movimentos só são pedidos se ela veio (uma recusa custa uma chamada, não
 * duas). Falha na posição é lançada (`SiengeError`); falha só nos movimentos volta em `movementsError`,
 * com a posição. As janelas e a recusa são guardadas por conta: o centro de custo 1 da Dreamis e o 1 da ATR
 * são leituras diferentes, e o 403 do usuário de API de uma conta não vale para a outra.
 *
 * No modo "última leitura" (`allowStale`, 22/12/2026) ninguém espera a releitura: volta a última leitura
 * guardada, e a nova é lida por trás, uma só por centro de custo de cada vez. A posição mostrada é SEMPRE
 * uma leitura do Sienge, nunca uma conta feita aqui. Falhando a releitura, a última leitura boa continua
 * valendo, com a falha em `refresh`. */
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

  /** Depois de um lançamento no Sienge que muda a posição e os movimentos (entrada de nota, nota excluída):
   * os dois são relidos no próximo pedido, sem esperar as janelas de 15 e 60 minutos. Quem pede a leitura
   * estrita espera a nova; quem aceita a última leitura (a aba 3.5) recebe a anterior, marcada como "sendo
   * relida", enquanto a nova chega. */
  invalidate(costCenterId: number, account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT) {
    const key = siengeScopedKey(account, costCenterId);
    this.positions.discard(key);
    this.movements.discard(key);
  }

  /** Depois de uma saída bipada ACEITA pelo Sienge: só a posição é relida. Os movimentos (dezenas de
   * páginas pagas) seguem na janela de 60 minutos deles, como em qualquer movimento lançado direto no
   * Sienge: a saída aparece em Movimentações na próxima leitura dos movimentos. */
  invalidatePosition(costCenterId: number, account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT) {
    this.positions.discard(siengeScopedKey(account, costCenterId));
  }

  /** Depois de uma saída que o Sienge NÃO confirmou: nada do que estava guardado é mostrado de novo, nem
   * como "última leitura". Quem for conferir a saída pela aba espera a leitura nova da posição e dos
   * movimentos, em vez de ver os de antes do envio e concluir que ela não foi lançada. */
  forget(costCenterId: number, account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT) {
    const key = siengeScopedKey(account, costCenterId);
    this.positions.forget(key);
    this.movements.forget(key);
  }

  private failureOf(failure: { at: number; cause: unknown } | null | undefined): StockRefreshFailure | null {
    if (!failure) return null;
    return {
      at: new Date(failure.at).toISOString(),
      retryAt: new Date(failure.at + STOCK_REFRESH_RETRY_MS).toISOString(),
      cause: failure.cause,
    };
  }

  async read(costCenterId: number, options: StockInventoryReadOptions): Promise<SiengeInventoryRead> {
    const account = options.account ?? DEFAULT_SIENGE_ACCOUNT;
    const key = siengeScopedKey(account, costCenterId);
    const scope = lastReadingScope().getStore();
    const allowStale = options.allowStale ?? scope !== undefined;
    const readPosition = () => this.guarded(account, () => this.deps.readPosition(costCenterId, account));
    const served = allowStale ? this.positions.serve(key, readPosition, STOCK_REFRESH_RETRY_MS) : null;
    const position = served?.entry ?? (await this.positions.get(key, readPosition));
    const refresh: StockReadRefresh = {
      position: !!served?.pending,
      movements: false,
      positionFailure: this.failureOf(served?.failure),
      movementsFailure: null,
    };
    if (scope) scope.refresh = refresh;
    const read: SiengeInventoryRead = {
      costCenterId,
      resources: position.value,
      readAt: new Date(position.at).toISOString(),
      nextReadAt: new Date(position.at + STOCK_POSITION_MIN_INTERVAL_MS).toISOString(),
      movements: null,
      movementsSince: null,
      movementsReadAt: null,
      movementsError: null,
      ...(allowStale ? { refresh } : {}),
    };
    if (!options.movements) return read;
    // Com a posição sendo relida por trás, os movimentos só são pedidos depois que ela chegar: a regra "uma
    // recusa custa uma chamada, não duas" vale também para a releitura. Se ela falhar (ou acabou de falhar e
    // ainda espera a próxima tentativa), os movimentos falham com o mesmo motivo, sem chamar o Sienge.
    const positionRefresh = served?.pending ?? null;
    const positionFailed = served?.failure ?? null;
    const readMovements = async () => {
      if (positionFailed) throw positionFailed.cause;
      if (positionRefresh) await positionRefresh;
      // A janela é contada em dias de Brasília, o mesmo fuso de `stockDay`.
      const today = stockDay(new Date(this.deps.now()).toISOString());
      const since = addStockDays(today, -(STOCK_MOVEMENT_WINDOW_DAYS - 1));
      return { since, movements: await this.guarded(account, () => this.deps.readMovements(costCenterId, since, today, account)) };
    };
    try {
      const servedMoves = allowStale ? this.movements.serve(key, readMovements, STOCK_REFRESH_RETRY_MS) : null;
      const moves = servedMoves?.entry ?? (await this.movements.get(key, readMovements));
      read.movements = moves.value.movements;
      read.movementsSince = moves.value.since;
      read.movementsReadAt = new Date(moves.at).toISOString();
      refresh.movements = !!servedMoves?.pending;
      refresh.movementsFailure = this.failureOf(servedMoves?.failure);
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
