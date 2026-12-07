/** Aba 2.5, Estoque: o almoxarifado da obra. Vive fora do snapshot do planejamento (migrações 0061 e
 * 0062), com API própria em /api/estoque.
 *
 * Correção de rumo de 30/11/2026 (decisão do dono do produto): A POSIÇÃO DO ESTOQUE VEM SEMPRE DO SIENGE.
 * O Obra 360 não guarda saldo próprio. O servidor lê o estoque do centro de custo da obra no Sienge e o
 * entrega no formato que a tela já usava (`StockData`):
 * - `balances`: saldo e custo médio de cada insumo, como o Sienge informa (as linhas de detalhe e marca do
 *   mesmo insumo somadas);
 * - `movements`: os movimentos dos últimos `STOCK_MOVEMENT_WINDOW_DAYS` dias, cada um com o valor que o
 *   Sienge informa.
 * O que continua sendo do Obra 360, por cima do Sienge: o cadastro único de insumos da empresa
 * (`stock_items`, ligado ao insumo do Sienge por `siengeResourceId`), os códigos de barras e o mínimo por
 * obra.
 *
 * Toda conta passa por `stockLedgerOf`, o ponto único que escolhe a razão: com `balances`, a razão do
 * Sienge (`siengeStockLedger`: saldo e custo médio vêm prontos, nada é somado); sem `balances`, a razão
 * própria (`stockLedger`: soma de movimentações com custo médio ponderado), que hoje só serve aos testes:
 * nada mais grava movimentação própria. A saída bipada é lançada no Sienge (`domain/stock-exit.ts`).
 * Tudo aqui é puro: as contas rodam no navegador, no servidor e nos testes. */

import type { StockExitSetup } from './stock-exit';
import type { StockEntrySummary } from './stock-entry';
import type { StockPortfolioEntries } from './stock-entry-report';

export type StockId = string;
export type StockMovementKind = 'in' | 'out' | 'adjust';

/** Insumo do cadastro único da empresa. `siengeCode` é o código do insumo no orçamento do Sienge
 * ("02.049.001"), a chave da importação do cadastro; `siengeResourceId` é o código numérico do mesmo
 * insumo (`resourceId`), a chave que liga a linha do estoque do Sienge ao cadastro (migração 0062). Os dois
 * ficam nulos no insumo criado à mão. */
export interface StockItem {
  id: StockId;
  name: string;
  unit: string;
  category: string;
  siengeCode: string | null;
  siengeResourceId: number | null;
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
 * de uma vez. Movimentação própria (sem `source`) não é mais gravada: o formato segue para a razão própria
 * dos testes.
 *
 * Movimento lido do Sienge (`source: 'sienge'`): só entrada ou saída; `value` é o valor que o Sienge
 * informa (a tela não o recalcula) e `unitPrice` é esse valor ÷ quantidade; `typeLabel` é o tipo de
 * movimento de lá ("COMPRA", "CONSUMO"); `document` junta documento, número e fornecedor; `note`, o detalhe
 * e a marca. O Sienge informa só a data: `movedAt` é o meio-dia de Brasília desse dia e a tela mostra só o
 * dia. `contractor`, `localId` e `createdBy` ficam vazios (o Sienge não os informa nesta consulta). */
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
  /** Ausente: movimentação bipada no Obra 360 (razão própria). */
  source?: 'sienge';
  /** Valor do movimento informado pelo Sienge; nulo quando ele não informa. Só com `source: 'sienge'`. */
  value?: number | null;
  /** Tipo de movimento do Sienge. Só com `source: 'sienge'`. */
  typeLabel?: string;
}

/** Saldo de um insumo no estoque do Sienge (centro de custo da obra), já somadas as linhas de detalhe e
 * marca. `averagePrice` nulo: o Sienge não informou custo médio (ou informou zero). */
export interface StockSiengeBalance {
  itemId: StockId;
  quantity: number;
  averagePrice: number | null;
}

/** O estoque de uma obra: os insumos com saldo no Sienge, com movimento na janela lida ou com mínimo na
 * obra, e seus códigos de barras. */
export interface StockData {
  items: StockItem[];
  codes: StockCode[];
  minimums: StockMinimum[];
  movements: StockMovement[];
  /** Saldos lidos do Sienge. Presente (mesmo vazio) = a posição é a do Sienge e nada é somado; ausente =
   * não houve leitura do Sienge (a tela mostra o motivo, não um saldo) ou são dados da razão própria. */
  balances?: StockSiengeBalance[];
  /** Primeiro dia (AAAA-MM-DD) coberto por `movements` quando eles vêm do Sienge: a janela lida. */
  movementsSince?: string;
}

/** Janela dos movimentos lidos do Sienge, em dias corridos até hoje: é o maior período das Análises. */
export const STOCK_MOVEMENT_WINDOW_DAYS = 90;

/** O que a bipagem faz desde 30/11/2026 (decisão do dono do produto):
 * - SAÍDA: LIGADA, e vira movimento de estoque no Sienge (`POST /stock-movements`, um movimento por lote,
 *   com o tipo de saída e a apropriação escolhidos na tela). Regras e contrato em `domain/stock-exit.ts`;
 * - ENTRADA: não é lançada pelo Obra 360. No Sienge a entrada nasce da nota fiscal de compra; a "entrada
 *   bipada" será uma conferência do recebimento numa etapa futura;
 * - AJUSTE DE CONTAGEM: desligado (a API do Sienge não tem ajuste); o acerto é lançado no Sienge.
 * O Obra 360 não grava saldo próprio em lugar nenhum: os comandos `register_batch` e `adjust_item` da
 * primeira versão foram removidos.
 *
 * `STOCK_EXIT_VIA_SIENGE` é a chave única da saída bipada: em `false`, a rota `/api/estoque/saida` recusa o
 * registro e a tela esconde "Bipar saída". */
export const STOCK_EXIT_VIA_SIENGE = true as boolean;
export const STOCK_EXIT_OFF_MESSAGE =
  'A saída bipada está desligada. Por enquanto as saídas são lançadas direto no Sienge: a posição do estoque é sempre a de lá.';
/** A frase curta da tela de bipar sobre a entrada. */
export const STOCK_ENTRY_NOTE = 'A entrada chega ao estoque pela nota fiscal de compra, no Sienge.';

/** A ligação do estoque da obra com o Sienge, em cada resposta de leitura. Fora do `ok` a tela não mostra
 * saldo: mostra o motivo e "Tentar de novo".
 * - `ok`: lido. `costCenterId` é o centro de custo (o mesmo código do empreendimento ligado à obra);
 *   `readAt` é quando a posição foi lida e `nextReadAt` quando o Sienge pode ser lido de novo (a leitura
 *   vale 15 minutos na memória do servidor); `movementsReadAt` é quando os movimentos foram lidos (nulo
 *   quando a consulta não os pediu, como no Dashboard geral, ou quando só eles falharam: aí
 *   `movementsError` traz o motivo e a posição vale mesmo assim);
 * - `unlinked`: a obra não tem empreendimento do Sienge ligado;
 * - `unconfigured`: faltam as variáveis do Sienge no servidor;
 * - `denied`: o Sienge respondeu 403 (recurso de estoque não liberado para o usuário de API);
 * - `error`: outra falha, com a mensagem. */
export type StockSiengeState =
  | { status: 'ok'; costCenterId: number; readAt: string; nextReadAt: string; movementsReadAt: string | null; movementsError?: string }
  | { status: 'unlinked' }
  | { status: 'unconfigured' }
  | { status: 'denied' }
  | { status: 'error'; message: string };

export const STOCK_SIENGE_MESSAGES = {
  unlinked:
    'Esta obra ainda não está ligada a um empreendimento do Sienge. Faça a ligação em Configurações da obra: o estoque é lido do centro de custo de mesmo código.',
  unconfigured: 'O servidor do Obra 360 está sem as variáveis de acesso ao Sienge. Avise o administrador do sistema.',
  denied: 'O Sienge recusou a leitura do estoque: falta liberar os recursos de estoque para o usuário de API.',
} as const;
/** O motivo, em frase pronta, de uma ligação fora do `ok`; vazio no `ok`. */
export const stockSiengeMessage = (state: StockSiengeState): string =>
  state.status === 'ok' ? '' : state.status === 'error' ? state.message : STOCK_SIENGE_MESSAGES[state.status];

/** O estoque de uma obra como o servidor o lê: os dados e a situação da ligação com o Sienge. `exit` (só
 * com a leitura `ok` e os movimentos pedidos): o que a tela de bipar precisa para lançar a saída no Sienge,
 * ou o motivo de ela estar indisponível nesta obra. */
export type StockRead = StockData & { sienge: StockSiengeState; exit?: StockExitSetup };

export interface StockLocal {
  id: string;
  name: string;
}

/** Resposta de GET /api/estoque?workId=. `canEdit`: define o mínimo, cria insumo, liga código e bipa a
 * saída (lançada no Sienge); `canManage` (admin): edita o cadastro, desliga código e importa do
 * Sienge. `siengeLinked`: a obra tem empreendimento do Sienge ligado. `sienge`: a situação da leitura; fora
 * do `ok` vêm só o cadastro e os mínimos da obra (sem `balances` nem movimentos). `available: false`: falta
 * aplicar a migração 0061 ou a 0062. */
export type StockResponse =
  | ({
      available: true;
      canEdit: boolean;
      canManage: boolean;
      contractors: string[];
      locals: StockLocal[];
      siengeLinked: boolean;
    } & StockRead)
  | { available: false };

/** Resposta de GET /api/estoque/insumos?workId=&q= (busca por nome ou código do Sienge, até 30) e de
 * ?workId=&code= (o insumo dono do código bipado: `items` vem com um ou nenhum). */
export interface StockCatalogResponse {
  items: StockItem[];
  codes: StockCode[];
}

/** Uma obra do Dashboard geral: os dados e a situação da leitura do Sienge. Obra fora do `ok` vem sem
 * saldo e aparece com o motivo, sem derrubar as outras. */
export interface StockPortfolioWork {
  workId: string;
  code: string;
  name: string;
  data: StockData;
  sienge: StockSiengeState;
  /** Entradas de nota da obra no período de `StockPortfolioResponse.entries` (regra 15 da entrada de nota,
   * 07/12/2026): lançadas, divergentes, falhas, valor lançado, dias da emissão à entrada e a última. Vem do banco do
   * Obra 360, não do Sienge: aparece mesmo com a obra sem leitura do Sienge. Ausente quando as entradas não foram
   * lidas (sem a migração 0069 ou falha da leitura). */
  entries?: StockEntrySummary;
}
/** Resposta de GET /api/estoque/geral: o estoque de cada obra liberada à pessoa, para o Dashboard geral.
 * Aqui os movimentos não são lidos (o quadro só usa a posição), para poupar a cota do Sienge. `entries` (07/12/2026):
 * as entradas de nota das obras nos últimos 90 dias (`StockPortfolioEntries`); ausente em resposta antiga. */
export type StockPortfolioResponse =
  { available: true; works: StockPortfolioWork[]; entries?: StockPortfolioEntries } | { available: false };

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

/** Comandos de POST /api/estoque/commands?workId=. A obra vem da consulta, não do corpo. São só os do que
 * é do Obra 360 (cadastro, códigos e mínimo): nenhum deles mexe em saldo. A saída bipada tem rota própria
 * (`/api/estoque/saida`), porque é gravada no Sienge. */
export type StockCommand =
  /** Cadastro à mão; `code` já liga um código lido. Quem movimenta pode criar. */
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

/** A razão quando a posição vem do Sienge: saldo e custo médio são os de `balances`, sem somar nada; o
 * valor de cada movimento é o que o Sienge informa (`value`). Dos movimentos lidos saem só a última
 * movimentação, a última saída e a primeira entrada de cada insumo (dentro da janela lida). */
export function siengeStockLedger(balances: readonly StockSiengeBalance[], movements: readonly StockMovement[]): StockLedger {
  const byItem = new Map<StockId, StockBalance>();
  const valueOf = new Map<StockId, number | null>();
  const stateOf = (itemId: StockId) => {
    let state = byItem.get(itemId);
    if (!state) {
      state = { balance: 0, averagePrice: null, lastMovement: null, lastOutAt: null, firstInAt: null };
      byItem.set(itemId, state);
    }
    return state;
  };
  for (const row of balances) {
    const state = stateOf(row.itemId);
    // Sem arredondar: o saldo é o número do Sienge (até quatro casas), para o valor bater com o de lá.
    state.balance = row.quantity;
    state.averagePrice = row.averagePrice;
  }
  for (const move of [...movements].sort(byMoment)) {
    const state = stateOf(move.itemId);
    valueOf.set(move.id, move.value === null || move.value === undefined ? null : roundMoney(move.value));
    if (move.kind === 'in') state.firstInAt ??= move.movedAt;
    else if (move.kind === 'out') state.lastOutAt = move.movedAt;
    state.lastMovement = move;
  }
  return { byItem, valueOf };
}

/** O PONTO ÚNICO que escolhe a razão. Com `balances` (posição lida do Sienge), saldo, custo médio e valor
 * são os do Sienge; sem eles, a razão própria. Posição, resumo, análises, matriz das obras, telas e
 * relatórios da Claudia chegam à razão por aqui, para o valor em estoque mostrado ser exatamente
 * saldo × custo médio do Sienge. */
export function stockLedgerOf(data: Pick<StockData, 'movements' | 'balances'>): StockLedger {
  return data.balances ? siengeStockLedger(data.balances, data.movements) : stockLedger(data.movements);
}

// ----- Posição -----

/** `negative`: saldo negativo (saiu mais do que entrou); pede conferência de contagem. */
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
export function stockPosition(data: StockData, ledger: StockLedger = stockLedgerOf(data)): StockPositionRow[] {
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
  /** Valor das saídas do período, por empreiteiro (razão própria; '' é a saída sem empreiteiro) ou, com a
   * posição do Sienge, por tipo de movimento (`byType`), porque o Sienge não informa quem retirou. */
  takers: { contractor: string; value: number; movements: number }[];
  /** `true`: `takers` está agrupado pelo tipo de movimento do Sienge, e não por empreiteiro. */
  takersByType: boolean;
  /** `idle` com `atLeast`: o insumo não teve movimento em toda a janela lida do Sienge; `days` é o tamanho
   * dela e o tempo parado real é maior. */
  flags: { item: StockItem; kind: 'idle' | 'unpriced' | 'negative'; days?: number; value?: number; atLeast?: boolean }[];
}

/** As análises da aba, no período `from`–`to` (datas civis, inclusive). Posição, valor, ABC e parados são
 * de hoje; entradas, saídas, cobertura e retiradas são do período. */
export function stockAnalysis(data: StockData, period: { from: string; to: string }, today: string): StockAnalysis {
  const ledger = stockLedgerOf(data);
  const rows = stockPosition(data, ledger);
  const fromSienge = data.balances !== undefined;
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
    const key = fromSienge ? (move.typeLabel ?? '') : move.contractor;
    const current = takers.get(key) ?? { value: 0, movements: 0 };
    takers.set(key, { value: roundMoney(current.value + valued(move)), movements: current.movements + 1 });
  }

  const flags: StockAnalysis['flags'] = [];
  let idleValue = 0;
  let idleCount = 0;
  for (const row of rows) {
    if (row.status === 'negative') flags.push({ item: row.item, kind: 'negative' });
    if (row.balance <= 0) continue;
    if (row.averagePrice === null) flags.push({ item: row.item, kind: 'unpriced' });
    const since = row.lastOutAt ?? row.firstInAt ?? row.lastMovement?.movedAt;
    // Com saldo no Sienge e nenhum movimento na janela lida, o insumo está parado há pelo menos a janela.
    const beyond = !since && fromSienge && data.movementsSince ? data.movementsSince : null;
    const days = since ? daysBetween(stockDay(since), today) : beyond ? daysBetween(beyond, today) : 0;
    if (days > STOCK_IDLE_DAYS) {
      idleCount += 1;
      idleValue += row.value ?? 0;
      flags.push({ item: row.item, kind: 'idle', days, value: row.value ?? undefined, ...(beyond ? { atLeast: true } : {}) });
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
    takersByType: fromSienge,
    flags,
  };
}

// ----- Todas as obras (Dashboard geral) -----

export interface StockMatrix {
  /** `failure`: o motivo de a obra estar sem leitura do Sienge (frase pronta); nulo quando foi lida. Obra
   * com falha fica com o resumo zerado e sem células: não entra em total nem em alerta. */
  works: { workId: string; code: string; name: string; summary: StockSummary; failure: string | null }[];
  /** Uma linha por insumo de alguma obra lida; `cells` na ordem de `works`, nulo onde a obra não tem o
   * insumo (ou está sem leitura). */
  rows: { item: StockItem; cells: ({ balance: number; status: StockStatus } | null)[]; total: number; alert: boolean }[];
}

export function stockMatrix(
  works: readonly { workId: string; code: string; name: string; data: StockData; sienge?: StockSiengeState }[],
  today: string,
): StockMatrix {
  const failures = works.map(work => (work.sienge && work.sienge.status !== 'ok' ? stockSiengeMessage(work.sienge) : null));
  // Obra sem leitura não tem posição: os mínimos dela não podem virar "zerado".
  const positions = works.map((work, index) => (failures[index] === null ? stockPosition(work.data) : []));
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
      failure: failures[index],
    })),
    rows,
  };
}

// ----- Formatação -----

const QUANTITY = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const MONEY = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const formatStockQuantity = (value: number) => QUANTITY.format(value);
export const formatStockMoney = (value: number) => MONEY.format(value);
