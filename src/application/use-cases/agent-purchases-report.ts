import { nameKey } from '../../domain/agent-briefing';
import { PENDING_STATUS_LABELS } from '../../domain/pending-board';
import {
  horizonEnd,
  isHiddenPurchaseStatus,
  PURCHASE_HORIZON_MONTHS,
  PURCHASE_SOON_DAYS,
  PURCHASE_STATUS_LABELS,
  PURCHASE_STATUS_ORDER,
  PURCHASE_TAG_LABELS,
  PURCHASE_URGENT_DAYS,
  purchasesByPackage,
  summarizePurchases,
  type PurchaseRow,
  type PurchasesPortfolioResponse,
  type PurchaseStatus,
} from '../../domain/purchases';
import { addDays } from '../../domain/validation';
import type { AgentToolSpec } from './agent-tools';

/** `listar_compras_previstas` (09/12/2026, regra 14 do modelo "Central de compras · fase 1"): a Claudia geral lê as
 * compras previstas de todas as obras liberadas à pessoa, o MESMO dado da aba Compras do Dashboard geral
 * (`readPurchasesPortfolio` → `computePurchaseRows`). Funções puras: a despachante (`agent-global-tools.ts`) resolve a
 * obra e confere a entrada com `parsePurchasesInput` antes de ler; o carregador entrega a resposta inteira e
 * `purchasesReport` filtra e escreve. Os quatro números do topo são os cartões da aba (`summarizePurchases`), contados
 * no recorte da obra pedida (ou de todas) ANTES dos filtros de pacote, status e dias, que valem só para a lista; assim
 * a resposta tem sempre o retrato e, abaixo, o recorte que a pergunta pediu. O bloco "Por pacote" é o da aba (regra 13).
 * Nada aqui grava: o card da compra se cria pela aba ("Criar card") ou por `propor_restricoes`. */

// ─── Limites ────────────────────────────────────────────────────────────────────

/** Compras na lista; o resto vira "e mais N". A linha tem ~130 caracteres: 60 linhas cabem no corte da geral. */
export const MAX_PURCHASE_LINES = 60;
/** Janela máxima de `dias` (dois anos: a Linha de Balanço das obras vai até 2029). */
export const PURCHASES_MAX_DAYS = 730;
export const PURCHASE_STATUS_FILTERS = [...PURCHASE_STATUS_ORDER, 'todas'] as const;
export type PurchaseStatusFilter = (typeof PURCHASE_STATUS_FILTERS)[number];

// ─── Spec ───────────────────────────────────────────────────────────────────────

const statusGuide = PURCHASE_STATUS_ORDER.map(status => `${status} (${PURCHASE_STATUS_LABELS[status]})`).join(', ');

export const PURCHASES_TOOL_SPEC: AgentToolSpec = {
  name: 'listar_compras_previstas',
  description: `Lista as compras previstas da central de compras (aba "Compras" do Dashboard geral, desde 09/12/2026): o que o Suprimentos precisa comprar ou locar, obra a obra, com a data de começar a compra. Uma compra prevista = um serviço da Linha de Balanço (aba 1.1) ligado a um pacote de compra (cadastro único de Configurações › Pacotes de compra: nome, etiqueta MAT ou EQP, lead time padrão em dias úteis) numa obra com blocos lançados. A conta é a do Quadro de Restrições: início do serviço = início planejado do primeiro bloco; entrega = véspera útil do início; "começar até" = entrega menos o lead time da ligação (ou o padrão do pacote), em dias úteis no calendário da obra (dias de trabalho e feriados da Linha de Balanço). Nada é copiado: mudou o cronograma, mudou a data. O card da compra é o card do Quadro de Restrições com origem Longo prazo, no mesmo serviço e com o mesmo pacote (card antigo sem pacote casa pela etiqueta quando é o único; card Cancelado não conta). Status, um por compra: ${statusGuide}. Atrasada = "começar até" já passou sem card ou com card em A fazer, ou entrega vencida com card aberto; Urgente = começar até em até ${PURCHASE_URGENT_DAYS} dias corridos; Próximos ${PURCHASE_SOON_DAYS} dias; Programada = o resto; Em andamento = card em Fazendo ou Pausado (com o motivo da pausa); Concluída = card Concluído; Serviço iniciado = primeiro bloco com início real (estas duas saem da lista por padrão). Traz os quatro números dos cartões da aba (previstas nos próximos ${PURCHASE_HORIZON_MONTHS} meses, atrasadas, urgentes, sem card), uma linha por compra em ordem de "começar até" (data, status, obra, pacote com a etiqueta, serviço com o início do primeiro bloco e a entrega, lead time, card com a coluna e o responsável ou "sem card"), o bloco "Por pacote" (pacotes com compra prevista em mais de uma obra: o que dá para cotar junto) e os avisos: obras sem Linha de Balanço, serviços com bloco e sem pacote ligado (não viram compra) e obras que não puderam ser lidas. Use para "o que o Suprimentos precisa comprar", "compras atrasadas", "quando começar a compra do aço da Tauá", "que compras ainda não têm card", "o que dá para cotar junto para as obras". Só leitura: o card se cria pelo botão "Criar card" da aba ou por propor_restricoes (etiqueta MAT ou EQP, serviço e pacote); pacotes e ligações se cadastram na aba Compras ("Ligar serviços") e na janela "Informações da tarefa" da Linha de Balanço (clique no bloco, aba Restrições). Só para quem tem o módulo Compras.`,
  input_schema: {
    type: 'object',
    properties: {
      obra: {
        type: 'string',
        description:
          'Nome, sigla ou id de UMA obra, para só as compras dela. Sem ela (ou "todas"), todas as obras ativas liberadas à pessoa, mesmo com uma obra da tela aberta: para a obra da tela, passe o nome dela.',
      },
      pacote: {
        type: 'string',
        description:
          'Nome do pacote de compra, ou parte dele, sem acento nem caixa (ex.: "aço", "concreto", "grua"). Só a lista é filtrada.',
      },
      status: {
        type: 'string',
        enum: [...PURCHASE_STATUS_FILTERS],
        description: `Só as compras deste status: ${statusGuide} ou todas (inclui concluída e iniciado). Sem ele, as visíveis na aba: todas menos concluída e iniciado.`,
      },
      dias: {
        type: 'integer',
        minimum: 0,
        maximum: PURCHASES_MAX_DAYS,
        description: `Janela em dias corridos a partir de hoje: só as compras com "começar até" até essa data (as já atrasadas entram). Ex.: 30 para "o que precisa começar este mês". Até ${PURCHASES_MAX_DAYS}.`,
      },
    },
    additionalProperties: false,
  },
};

// ─── Entrada ────────────────────────────────────────────────────────────────────

export interface PurchasesQuery {
  pacote?: string;
  /** Ausente = as visíveis (sem concluída e iniciado); `todas` = tudo. */
  status?: PurchaseStatusFilter;
  dias?: number;
}

const text = (value: unknown) =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';

/** Confere pacote, status e dias (a obra a despachante resolve). Entrada inválida vira texto para o modelo. */
export function parsePurchasesInput(args: Record<string, unknown>): { ok: true; value: PurchasesQuery } | { ok: false; error: string } {
  const value: PurchasesQuery = {};
  const pacote = text(args.pacote);
  if (pacote) value.pacote = pacote;
  const rawStatus = text(args.status);
  if (rawStatus) {
    const key = nameKey(rawStatus);
    const status =
      (PURCHASE_STATUS_FILTERS as readonly string[]).find(s => s === key) ??
      PURCHASE_STATUS_ORDER.find(s => nameKey(PURCHASE_STATUS_LABELS[s]) === key);
    if (!status) return { ok: false, error: `Status "${rawStatus}" inválido: use ${PURCHASE_STATUS_FILTERS.join(', ')}.` };
    value.status = status as PurchaseStatusFilter;
  }
  if (args.dias !== undefined && args.dias !== null && args.dias !== '') {
    const dias = Number(args.dias);
    if (!Number.isInteger(dias) || dias < 0 || dias > PURCHASES_MAX_DAYS)
      return { ok: false, error: `"dias" vai de 0 a ${PURCHASES_MAX_DAYS} (dias corridos a partir de hoje).` };
    value.dias = dias;
  }
  return { ok: true, value };
}

// ─── Relatório ──────────────────────────────────────────────────────────────────

type Portfolio = Extract<PurchasesPortfolioResponse, { available: true }>;
export interface PurchasesScope {
  /** A obra pedida; ausente = todas as obras da resposta. */
  work?: { id: string; name: string; code: string };
}

const dmy = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "card A fazer, Carla M." (com o motivo da pausa); "sem card" quando não há (ou só cancelado). */
export function purchaseCardText(row: PurchaseRow): string {
  const card = row.card;
  if (!card) return 'sem card';
  const reason = card.statusReason ? ` (motivo: ${oneLine(card.statusReason)})` : '';
  const old = card.matchedBy === 'tag' ? ' · card antigo sem pacote (escolha o pacote no card)' : '';
  return `card ${PENDING_STATUS_LABELS[card.status]}, ${card.responsibleName}${reason}${old}`;
}

/** Uma compra em uma linha, como o modelo lê: "17/11/2026 · Atrasada · TAU · Grua / cremalheira (EQP) · Estrutura:
 * torre, início 12/02/2027 (entrega 11/02/2027) · lead 60 d.u. · sem card". */
export function purchaseLine(row: PurchaseRow): string {
  const lead = `lead ${row.leadTimeDays} d.u.${row.leadTimeOverridden ? ' (ajustado na ligação)' : ''}`;
  return `${dmy(row.startBy)} · ${PURCHASE_STATUS_LABELS[row.status]} · ${row.workCode || row.workName} · ${row.packageName} (${PURCHASE_TAG_LABELS[row.tag]}) · ${oneLine(row.serviceName)}, início ${dmy(row.start)} (entrega ${dmy(row.dueDate)}) · ${lead} · ${purchaseCardText(row)}`;
}

/** O texto da ferramenta e as obras lidas (para o custo). Puro. */
export function purchasesReport(response: Portfolio, scope: PurchasesScope, query: PurchasesQuery): { text: string; workIds: string[] } {
  const { today } = response;
  const works = scope.work ? response.works.filter(w => w.workId === scope.work!.id) : response.works;
  const failed = new Set(response.failedWorks);
  const workIds = works.filter(w => !failed.has(w.workId)).map(w => w.workId);
  const workLabel = (w: { code: string; name: string }) => w.code || w.name;
  const head = `Compras previstas (aba Compras do Dashboard geral) · hoje ${dmy(today)}`;
  if (scope.work && !works.length)
    return {
      text: `${head}. A obra ${scope.work.name} não entrou na central de compras: ela lê só as obras ativas liberadas à pessoa.`,
      workIds: [],
    };
  const scopeText = scope.work
    ? `obra ${scope.work.name}${scope.work.code ? ` (${scope.work.code})` : ''}`
    : `${plural(works.length, 'obra lida', 'obras lidas')}${works.length ? ` (${works.map(workLabel).join(', ')})` : ''}`;
  const scopeIds = new Set(works.map(w => w.workId));
  const rows = response.rows.filter(r => scopeIds.has(r.workId));
  const summary = summarizePurchases(rows, today);

  // Filtros só na lista: o retrato dos cartões fica inteiro.
  const filters: string[] = [];
  let list = rows;
  if (query.status === 'todas') filters.push('todos os status, inclusive concluídas e serviços iniciados');
  else if (query.status) {
    list = list.filter(r => r.status === query.status);
    filters.push(`status ${PURCHASE_STATUS_LABELS[query.status as PurchaseStatus]}`);
  } else list = list.filter(r => !isHiddenPurchaseStatus(r.status));
  if (query.pacote) {
    const key = nameKey(query.pacote);
    list = list.filter(r => nameKey(r.packageName).includes(key));
    filters.push(`pacote "${query.pacote}"`);
  }
  if (query.dias !== undefined) {
    const limit = addDays(today, query.dias);
    list = list.filter(r => r.startBy <= limit);
    filters.push(`começar até ${dmy(limit)} (${plural(query.dias, 'dia', 'dias')} a partir de hoje, com as já atrasadas)`);
  }

  const lines = [
    `${head} · ${scopeText}.`,
    `Previstas (serviço começa até ${dmy(horizonEnd(today))}): ${summary.planned} · Atrasadas: ${summary.late} · Urgentes (começar até em ${PURCHASE_URGENT_DAYS} dias): ${summary.urgent} · Sem card: ${summary.withoutCard}. Fora da lista: ${plural(summary.done, 'concluída', 'concluídas')}, ${summary.started} com o serviço já iniciado.`,
  ];
  const filterText = filters.length
    ? `Filtros: ${filters.join('; ')}.`
    : 'Sem filtro: as compras visíveis na aba (sem as concluídas e as de serviço iniciado).';
  if (!list.length) lines.push(`${filterText} Nenhuma compra nesse recorte.`);
  else {
    lines.push(
      `${filterText} Lista (${plural(list.length, 'compra', 'compras')}, por "começar até"): começar até · status · obra · pacote (etiqueta) · serviço, início do 1º bloco (entrega) · lead time em dias úteis · card no quadro`,
    );
    for (const row of list.slice(0, MAX_PURCHASE_LINES)) lines.push(purchaseLine(row));
    if (list.length > MAX_PURCHASE_LINES) lines.push(`e mais ${list.length - MAX_PURCHASE_LINES} (peça um filtro, uma obra ou um pacote).`);
  }

  // "Por pacote" (regra 13): só quando algum pacote tem compra prevista em mais de uma obra do recorte.
  const groups = purchasesByPackage(rows, today);
  if (groups.length) {
    lines.push(
      '',
      `Por pacote (compra prevista em mais de uma obra nos próximos ${PURCHASE_HORIZON_MONTHS} meses: o que dá para cotar junto):`,
    );
    for (const g of groups)
      lines.push(
        `- ${g.packageName} (${PURCHASE_TAG_LABELS[g.tag]}): ${g.works.map(w => w.workCode || w.workName).join(', ')} · próximo começar até ${dmy(g.nextStartBy)} · ${plural(g.planned, 'prevista', 'previstas')}, ${plural(g.late, 'atrasada', 'atrasadas')}, ${g.withoutCard} sem card`,
      );
  }

  // Avisos: o que a aba não mostra (regra 10 do modelo) e o que não pôde ser lido.
  const notes: string[] = [];
  if (!response.packages.length)
    notes.push('Nenhum pacote de compra cadastrado (Configurações › Pacotes de compra): sem pacote não há compra prevista.');
  const noLob = works.filter(w => !failed.has(w.workId) && !w.lobAvailable);
  if (noLob.length) notes.push(`Sem Linha de Balanço lançada (não entram): ${noLob.map(w => w.name).join(', ')}.`);
  const unlinked = works.filter(w => w.servicesUnlinked > 0);
  if (unlinked.length)
    notes.push(
      `Serviços com bloco lançado e sem pacote ligado, que não viram compra prevista (ligue em "Ligar serviços" da aba Compras ou na janela "Informações da tarefa" da aba 1.1): ${unlinked
        .map(w => `${workLabel(w)} ${w.servicesUnlinked}`)
        .join(', ')}.`,
    );
  const failedNames = works.filter(w => failed.has(w.workId)).map(w => w.name);
  if (failedNames.length) notes.push(`Não foi possível ler agora: ${failedNames.join(', ')}.`);
  if (notes.length) lines.push('', ...notes);
  return { text: lines.join('\n'), workIds };
}
