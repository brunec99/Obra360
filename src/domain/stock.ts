/** Aba 2.5, Estoque (30/11/2026): o almoxarifado da obra. O almoxarife bipa os insumos na chegada e na
 * saída (câmera do celular ou leitor de código de barras, que digita como um teclado) e a aba mostra a
 * posição, as movimentações e as análises (valor, curva ABC, cobertura). Vive fora do snapshot do
 * planejamento (migração 0061), com API própria em /api/estoque.
 *
 * Desenho, espelhado no estoque do Sienge para um dia conversar com ele:
 * - o cadastro de insumos é um só para a empresa (`stock_items`); o saldo é por obra;
 * - o saldo não é guardado: sai da soma das movimentações, que nunca são alteradas nem apagadas (o que
 *   corrige é um ajuste de contagem);
 * - o valor segue o custo médio ponderado: a entrada com preço recalcula a média, a saída sai pelo custo
 *   médio do momento. Insumo que nunca teve preço fica fora do valor e aparece como "sem preço".
 * Tudo aqui é puro: as contas rodam no navegador, no servidor e nos testes. */

export type StockId = string;
export type StockMovementKind = 'in' | 'out' | 'adjust';

/** Insumo do cadastro único da empresa. `siengeCode` é o código do insumo no Sienge ("02.049.001"),
 * a chave que liga o mesmo material entre as obras; vazio para insumo criado na bipagem. */
export interface StockItem {
  id: StockId;
  name: string;
  unit: string;
  category: string;
  siengeCode: string | null;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** Código de barras (ou da etiqueta do sistema) que identifica um insumo. Um insumo pode ter vários. */
export interface StockCode {
  code: string;
  itemId: StockId;
  createdBy: string;
  createdAt: string;
}

/** Estoque mínimo de um insumo numa obra. */
export interface StockMinimum {
  workId: string;
  itemId: StockId;
  minQuantity: number;
  updatedBy: string;
  updatedAt: string;
}

/** Uma movimentação. `quantity` é sempre positiva em entrada e saída; no ajuste é a diferença com sinal
 * (contado − saldo), e pode ser zero quando o ajuste só define o preço. `unitPrice`: preço informado na
 * entrada (ou no ajuste); nulo na saída, que sai pelo custo médio. `batchId` junta o que foi registrado
 * de uma vez. */
export interface StockMovement {
  id: StockId;
  workId: string;
  itemId: StockId;
  kind: StockMovementKind;
  quantity: number;
  unitPrice: number | null;
  batchId: StockId;
  /** Quem retirou: empreiteiro do cadastro da obra, ou vazio. */
  contractor: string;
  /** Local de aplicação (Locais da obra), ou nulo. */
  localId: string | null;
  /** Nota fiscal ou fornecedor, na entrada. */
  document: string;
  note: string;
  /** Instante ISO da movimentação. */
  movedAt: string;
  createdBy: string;
  createdAt: string;
}

/** O estoque de uma obra: os insumos que ela já movimentou ou para os quais tem mínimo, com seus códigos. */
export interface StockData {
  items: StockItem[];
  codes: StockCode[];
  minimums: StockMinimum[];
  movements: StockMovement[];
}

export interface StockLocal {
  id: string;
  name: string;
}

/** Resposta de GET /api/estoque?workId=. `canEdit`: bipa e ajusta; `canManage` (admin): edita o cadastro,
 * desliga código e importa do Sienge. `siengeLinked`: a obra tem empreendimento do Sienge ligado. */
export type StockResponse =
  | ({
      available: true;
      canEdit: boolean;
      canManage: boolean;
      contractors: string[];
      locals: StockLocal[];
      siengeLinked: boolean;
    } & StockData)
  | { available: false };

/** Resposta de GET /api/estoque/insumos?workId=&q= (busca por nome ou código do Sienge, até 30) e de
 * ?workId=&code= (o insumo dono do código bipado: `items` vem com um ou nenhum). */
export interface StockCatalogResponse {
  items: StockItem[];
  codes: StockCode[];
}

/** Resposta de GET /api/estoque/geral: o estoque de cada obra liberada à pessoa, para o Dashboard geral. */
export type StockPortfolioResponse =
  { available: true; works: { workId: string; code: string; name: string; data: StockData }[] } | { available: false };

export const STOCK_LIMITS = {
  name: 120,
  unit: 12,
  category: 40,
  code: 64,
  text: 200,
  lines: 200,
  quantity: 1_000_000,
  price: 10_000_000,
} as const;

export const STOCK_READ_ONLY_MESSAGE = 'O papel consulta só visualiza o estoque. Peça a um administrador para movimentar.';
export const STOCK_ADMIN_ONLY_MESSAGE = 'Só um administrador altera o cadastro de insumos.';

/** Unidades oferecidas no cadastro rápido; o campo aceita outra. */
export const STOCK_UNITS = ['un', 'saco', 'kg', 'm', 'm²', 'm³', 'l', 'barra', 'rolo', 'par', 'cx', 'pç', 'lata', 'balde'] as const;
export const STOCK_NO_CATEGORY = 'Sem categoria';

export interface StockBatchLine {
  itemId: StockId;
  quantity: number;
  /** Só na entrada; opcional. */
  unitPrice?: number;
}

/** Comandos de POST /api/estoque/commands?workId=. A obra vem da consulta, não do corpo. */
export type StockCommand =
  /** Um lote bipado: várias linhas, uma entrada ou uma saída. */
  | {
      type: 'register_batch';
      kind: 'in' | 'out';
      lines: StockBatchLine[];
      contractor?: string;
      localId?: string;
      document?: string;
      note?: string;
    }
  /** Ajuste de contagem: `counted` é o que há na prateleira; `unitPrice` (opcional) redefine o custo médio. */
  | { type: 'adjust_item'; itemId: StockId; counted: number; unitPrice?: number; note?: string }
  /** Cadastro rápido na bipagem; `code` já liga o código lido. Quem movimenta pode criar. */
  | { type: 'create_item'; name: string; unit: string; category?: string; code?: string }
  /** Só admin. */
  | { type: 'update_item'; itemId: StockId; name: string; unit: string; category: string; active: boolean }
  | { type: 'link_code'; itemId: StockId; code: string }
  /** Só admin. */
  | { type: 'unlink_code'; code: string }
  /** `minQuantity` nulo tira o mínimo. */
  | { type: 'set_minimum'; itemId: StockId; minQuantity: number | null };

/** O que um comando gravou; a tela aplica com `applyStockMutation` sem reler a obra. */
export interface StockApplied {
  items: StockItem[];
  codes: { upsert: StockCode[]; delete: string[] };
  minimums: { upsert: StockMinimum[]; delete: StockId[] };
  movements: StockMovement[];
}

// ----- Grafia e números -----

export const cleanStockText = (text: string) => text.replace(/\s+/g, ' ').trim();
/** Chave de comparação de nome: sem acento, caixa nem espaço sobrando. */
export const stockKey = (text: string) => cleanStockText(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Código como o leitor entrega: sem espaços nem quebras; letras em maiúscula. */
export const cleanStockCode = (code: string) => code.replace(/\s+/g, '').toUpperCase();
/** Prefixo dos códigos das etiquetas geradas pelo sistema (QR), para insumo sem código de barras. */
export const STOCK_LABEL_PREFIX = 'O360-';
export const stockLabelCode = (itemId: StockId) => `${STOCK_LABEL_PREFIX}${itemId.replace(/-/g, '').slice(0, 12).toUpperCase()}`;

export const roundQuantity = (value: number) => Math.round(value * 1000) / 1000;
export const roundMoney = (value: number) => Math.round(value * 100) / 100;

/** Data civil (AAAA-MM-DD) de um instante no horário de Brasília (UTC−3, sem horário de verão). */
export const stockDay = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10);
const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);
export const addStockDays = (day: string, days: number) => new Date((dayNumber(day) + days) * 86_400_000).toISOString().slice(0, 10);
/** Segunda-feira da semana do dia. */
export const stockWeekStart = (day: string) => addStockDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

// ----- Razão: saldo, custo médio e valor de cada movimentação -----

export interface StockBalance {
  balance: number;
  /** Custo médio atual; nulo enquanto o insumo nunca teve preço nesta obra. */
  averagePrice: number | null;
  lastMovement: StockMovement | null;
  lastOutAt: string | null;
  firstInAt: string | null;
}

export interface StockLedger {
  byItem: Map<StockId, StockBalance>;
  /** Valor de cada movimentação (quantidade × preço usado), ou nulo sem preço. No ajuste, com sinal. */
  valueOf: Map<StockId, number | null>;
}

const byMoment = (a: StockMovement, b: StockMovement) => a.movedAt.localeCompare(b.movedAt) || a.createdAt.localeCompare(b.createdAt);

/** Percorre as movimentações em ordem e aplica o custo médio ponderado, como o Sienge: a entrada com preço
 * pondera (saldo × média + quantidade × preço) ÷ saldo novo; com saldo zerado ou negativo, a média passa a
 * ser o preço da entrada. Entrada sem preço entra pela média que houver. Saída e ajuste de quantidade não
 * mudam a média; ajuste com preço redefine a média. */
export function stockLedger(movements: readonly StockMovement[]): StockLedger {
  const byItem = new Map<StockId, StockBalance>();
  const valueOf = new Map<StockId, number | null>();
  for (const move of [...movements].sort(byMoment)) {
    const state = byItem.get(move.itemId) ?? { balance: 0, averagePrice: null, lastMovement: null, lastOutAt: null, firstInAt: null };
    if (move.kind === 'in') {
      const price = move.unitPrice ?? state.averagePrice;
      if (move.unitPrice !== null) {
        const held = Math.max(state.balance, 0);
        state.averagePrice =
          state.averagePrice === null || held === 0
            ? move.unitPrice
            : (held * state.averagePrice + move.quantity * move.unitPrice) / (held + move.quantity);
      }
      state.balance = roundQuantity(state.balance + move.quantity);
      state.firstInAt ??= move.movedAt;
      valueOf.set(move.id, price === null ? null : roundMoney(move.quantity * price));
    } else if (move.kind === 'out') {
      valueOf.set(move.id, state.averagePrice === null ? null : roundMoney(move.quantity * state.averagePrice));
      state.balance = roundQuantity(state.balance - move.quantity);
      state.lastOutAt = move.movedAt;
    } else {
      if (move.unitPrice !== null) state.averagePrice = move.unitPrice;
      valueOf.set(move.id, state.averagePrice === null ? null : roundMoney(move.quantity * state.averagePrice));
      state.balance = roundQuantity(state.balance + move.quantity);
    }
    state.lastMovement = move;
    byItem.set(move.itemId, state);
  }
  return { byItem, valueOf };
}

// ----- Posição -----

/** `negative`: saiu mais do que entrou no sistema; pede conferência de contagem. */
export type StockStatus = 'ok' | 'low' | 'zero' | 'negative';
export const STOCK_STATUS_LABEL: Record<StockStatus, string> = {
  ok: 'Em dia',
  low: 'Abaixo do mínimo',
  zero: 'Zerado',
  negative: 'Conferir contagem',
};

export interface StockPositionRow {
  item: StockItem;
  balance: number;
  minQuantity: number | null;
  averagePrice: number | null;
  /** Saldo × custo médio; nulo sem preço; zero com saldo zerado ou negativo. */
  value: number | null;
  status: StockStatus;
  lastMovement: StockMovement | null;
  lastOutAt: string | null;
  firstInAt: string | null;
}

export function stockStatus(balance: number, minQuantity: number | null): StockStatus {
  if (balance < 0) return 'negative';
  if (balance === 0) return 'zero';
  if (minQuantity !== null && balance < minQuantity) return 'low';
  return 'ok';
}

/** Uma linha por insumo da obra, em ordem alfabética. Insumo inativo só aparece se ainda tem saldo. */
export function stockPosition(data: StockData, ledger: StockLedger = stockLedger(data.movements)): StockPositionRow[] {
  const minimum = new Map(data.minimums.map(m => [m.itemId, m.minQuantity]));
  const rows: StockPositionRow[] = [];
  for (const item of data.items) {
    const state = ledger.byItem.get(item.id);
    const balance = state?.balance ?? 0;
    if (!item.active && balance === 0) continue;
    const minQuantity = minimum.get(item.id) ?? null;
    const averagePrice = state?.averagePrice ?? null;
    rows.push({
      item,
      balance,
      minQuantity,
      averagePrice,
      value: averagePrice === null ? null : roundMoney(Math.max(balance, 0) * averagePrice),
      status: stockStatus(balance, minQuantity),
      lastMovement: state?.lastMovement ?? null,
      lastOutAt: state?.lastOutAt ?? null,
      firstInAt: state?.firstInAt ?? null,
    });
  }
  return rows.sort((a, b) => a.item.name.localeCompare(b.item.name, 'pt-BR'));
}

export interface StockSummary {
  registered: number;
  withBalance: number;
  low: number;
  zero: number;
  negative: number;
  /** Soma do valor dos insumos com preço. */
  totalValue: number;
  /** Insumos com saldo e sem preço: ficam fora de `totalValue`. */
  unpriced: number;
  todayIn: number;
  todayOut: number;
}

export function stockSummary(rows: readonly StockPositionRow[], movements: readonly StockMovement[], today: string): StockSummary {
  const ofToday = movements.filter(m => stockDay(m.movedAt) === today);
  return {
    registered: rows.length,
    withBalance: rows.filter(r => r.balance > 0).length,
    low: rows.filter(r => r.status === 'low').length,
    zero: rows.filter(r => r.status === 'zero').length,
    negative: rows.filter(r => r.status === 'negative').length,
    totalValue: roundMoney(rows.reduce((sum, r) => sum + (r.value ?? 0), 0)),
    unpriced: rows.filter(r => r.balance > 0 && r.averagePrice === null).length,
    todayIn: ofToday.filter(m => m.kind === 'in').length,
    todayOut: ofToday.filter(m => m.kind === 'out').length,
  };
}

// ----- Análises -----

export const STOCK_IDLE_DAYS = 60;
export const STOCK_SHORT_COVERAGE_DAYS = 7;
export type AbcClass = 'A' | 'B' | 'C';

export interface StockAnalysis {
  summary: StockSummary;
  /** Valor das entradas e das saídas do período (só as que têm preço). */
  inValue: number;
  outValue: number;
  idleValue: number;
  idleCount: number;
  byCategory: { category: string; value: number; items: number }[];
  weeks: { weekStart: string; inValue: number; outValue: number }[];
  /** Insumos com saída no período, do menor prazo para o maior. `days` nulo com saldo zerado ou negativo. */
  coverage: { item: StockItem; balance: number; dailyUse: number; days: number | null; status: 'zero' | 'short' | 'ok' }[];
  abc: { klass: AbcClass; items: StockItem[]; value: number; share: number }[];
  /** Valor retirado por empreiteiro no período; '' é a saída sem empreiteiro. */
  takers: { contractor: string; value: number; movements: number }[];
  flags: { item: StockItem; kind: 'idle' | 'unpriced' | 'negative'; days?: number; value?: number }[];
}

/** As análises da aba, no período `from`–`to` (datas civis, inclusive). Posição, valor, ABC e parados são
 * de hoje; entradas, saídas, cobertura e retiradas são do período. */
export function stockAnalysis(data: StockData, period: { from: string; to: string }, today: string): StockAnalysis {
  const ledger = stockLedger(data.movements);
  const rows = stockPosition(data, ledger);
  const inPeriod = data.movements.filter(m => {
    const day = stockDay(m.movedAt);
    return day >= period.from && day <= period.to;
  });
  const valued = (m: StockMovement) => ledger.valueOf.get(m.id) ?? 0;

  const categories = new Map<string, { value: number; items: number }>();
  for (const row of rows) {
    if (!row.value) continue;
    const key = row.item.category || STOCK_NO_CATEGORY;
    const current = categories.get(key) ?? { value: 0, items: 0 };
    categories.set(key, { value: roundMoney(current.value + row.value), items: current.items + 1 });
  }

  const weeks = new Map<string, { inValue: number; outValue: number }>();
  for (let week = stockWeekStart(period.from); week <= period.to; week = addStockDays(week, 7))
    weeks.set(week, { inValue: 0, outValue: 0 });
  for (const move of inPeriod) {
    const week = weeks.get(stockWeekStart(stockDay(move.movedAt)));
    if (!week || move.kind === 'adjust') continue;
    if (move.kind === 'in') week.inValue = roundMoney(week.inValue + valued(move));
    else week.outValue = roundMoney(week.outValue + valued(move));
  }

  const span = Math.max(1, daysBetween(period.from, period.to > today ? today : period.to) + 1);
  const outQuantity = new Map<StockId, number>();
  for (const move of inPeriod) if (move.kind === 'out') outQuantity.set(move.itemId, (outQuantity.get(move.itemId) ?? 0) + move.quantity);
  const coverage: StockAnalysis['coverage'] = [];
  for (const row of rows) {
    const used = outQuantity.get(row.item.id);
    if (!used) continue;
    const dailyUse = used / span;
    const days = row.balance > 0 ? Math.floor(row.balance / dailyUse) : null;
    coverage.push({
      item: row.item,
      balance: row.balance,
      dailyUse: roundQuantity(dailyUse),
      days,
      status: days === null ? 'zero' : days < STOCK_SHORT_COVERAGE_DAYS ? 'short' : 'ok',
    });
  }
  coverage.sort((a, b) => (a.days ?? -1) - (b.days ?? -1) || a.item.name.localeCompare(b.item.name, 'pt-BR'));

  const totalValue = rows.reduce((sum, r) => sum + (r.value ?? 0), 0);
  const abc: StockAnalysis['abc'] = (['A', 'B', 'C'] as const).map(klass => ({ klass, items: [], value: 0, share: 0 }));
  let cumulative = 0;
  for (const row of rows.filter(r => r.value).sort((a, b) => (b.value ?? 0) - (a.value ?? 0))) {
    const before = totalValue ? cumulative / totalValue : 0;
    const group = abc[before < 0.8 ? 0 : before < 0.95 ? 1 : 2];
    group.items.push(row.item);
    group.value = roundMoney(group.value + (row.value ?? 0));
    cumulative += row.value ?? 0;
  }
  for (const group of abc) group.share = totalValue ? group.value / totalValue : 0;

  const takers = new Map<string, { value: number; movements: number }>();
  for (const move of inPeriod) {
    if (move.kind !== 'out') continue;
    const current = takers.get(move.contractor) ?? { value: 0, movements: 0 };
    takers.set(move.contractor, { value: roundMoney(current.value + valued(move)), movements: current.movements + 1 });
  }

  const flags: StockAnalysis['flags'] = [];
  let idleValue = 0;
  let idleCount = 0;
  for (const row of rows) {
    if (row.status === 'negative') flags.push({ item: row.item, kind: 'negative' });
    if (row.balance <= 0) continue;
    if (row.averagePrice === null) flags.push({ item: row.item, kind: 'unpriced' });
    const since = row.lastOutAt ?? row.firstInAt ?? row.lastMovement?.movedAt;
    const days = since ? daysBetween(stockDay(since), today) : 0;
    if (days > STOCK_IDLE_DAYS) {
      idleCount += 1;
      idleValue += row.value ?? 0;
      flags.push({ item: row.item, kind: 'idle', days, value: row.value ?? undefined });
    }
  }

  return {
    summary: stockSummary(rows, data.movements, today),
    inValue: roundMoney(inPeriod.filter(m => m.kind === 'in').reduce((sum, m) => sum + valued(m), 0)),
    outValue: roundMoney(inPeriod.filter(m => m.kind === 'out').reduce((sum, m) => sum + valued(m), 0)),
    idleValue: roundMoney(idleValue),
    idleCount,
    byCategory: [...categories].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.value - a.value),
    weeks: [...weeks].map(([weekStart, v]) => ({ weekStart, ...v })),
    coverage,
    abc,
    takers: [...takers].map(([contractor, v]) => ({ contractor, ...v })).sort((a, b) => b.value - a.value),
    flags,
  };
}

// ----- Todas as obras (Dashboard geral) -----

export interface StockMatrix {
  works: { workId: string; code: string; name: string; summary: StockSummary }[];
  /** Uma linha por insumo com movimento em alguma obra; `cells` na ordem de `works`, nulo onde a obra
   * não usa o insumo. */
  rows: { item: StockItem; cells: ({ balance: number; status: StockStatus } | null)[]; total: number; alert: boolean }[];
}

export function stockMatrix(works: readonly { workId: string; code: string; name: string; data: StockData }[], today: string): StockMatrix {
  const positions = works.map(work => stockPosition(work.data));
  const items = new Map<StockId, StockItem>();
  for (const rows of positions) for (const row of rows) items.set(row.item.id, row.item);
  const lookups = positions.map(rows => new Map(rows.map(r => [r.item.id, r])));
  const rows = [...items.values()]
    .map(item => {
      const cells = lookups.map(lookup => {
        const row = lookup.get(item.id);
        return row ? { balance: row.balance, status: row.status } : null;
      });
      return {
        item,
        cells,
        total: roundQuantity(cells.reduce((sum, cell) => sum + Math.max(cell?.balance ?? 0, 0), 0)),
        alert: cells.some(cell => cell && cell.status !== 'ok'),
      };
    })
    .sort((a, b) => a.item.name.localeCompare(b.item.name, 'pt-BR'));
  return {
    works: works.map((work, index) => ({
      workId: work.workId,
      code: work.code,
      name: work.name,
      summary: stockSummary(positions[index], work.data.movements, today),
    })),
    rows,
  };
}

// ----- Formatação -----

const QUANTITY = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const MONEY = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const formatStockQuantity = (value: number) => QUANTITY.format(value);
export const formatStockMoney = (value: number) => MONEY.format(value);
