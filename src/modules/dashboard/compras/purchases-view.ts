import type { LocalDate } from '@/domain/long-term-plan';
import { PENDING_STATUS_LABELS } from '@/domain/pending-board';
import {
  horizonEnd,
  isHiddenPurchaseStatus,
  isPurchaseTag,
  normalizeText,
  PURCHASE_LIMITS,
  PURCHASE_STATUS_LABELS,
  PURCHASE_STATUS_ORDER,
  PURCHASE_URGENT_DAYS,
  type PackageSuggestion,
  type PurchasePackage,
  type PurchaseRow,
  type PurchaseStatus,
  type PurchaseSummary,
  type PurchaseTag,
  type PurchasesPortfolioWork,
  type ServicePackagesCommand,
  type ServicePackagesEntry,
} from '@/domain/purchases';
import { formatDate } from '@/shared/format';

/** Lógica pura da aba "Compras" do Dashboard geral (central de compras, fase 1, 09/12/2026, modelo aprovado
 * "Central de compras · fase 1", Telas 1, 3 e 4): filtros e a URL que os guarda, contagens, textos das células e
 * o rascunho da tela "Ligar serviços". Nenhuma conta de compra mora aqui: datas, status e cartões vêm de
 * `@/domain/purchases` (regras 5 a 9 e 13); aqui só se recorta, ordena e escreve. Sem React, para o teste em
 * `tests/purchases-view.test.ts`. */

// ─── Filtros e URL (regra 10: "a URL guarda os filtros") ────────────────────────────────────────────

/** Os quatro cartões do topo (regra 9). "Previstas" recorta à janela de 12 meses; os demais, a um status ou
 * à falta de card. Clicar no cartão ligado limpa. */
export type PurchaseKpi = 'planned' | 'late' | 'urgent' | 'withoutCard';
export const PURCHASE_KPIS: readonly PurchaseKpi[] = ['planned', 'late', 'urgent', 'withoutCard'];
/** O filtro Status aceita um status da compra ou "Sem card" (que não é status: é a falta de card). */
export type PurchaseStatusFilter = '' | PurchaseStatus | 'semcard';
/** As duas telas da aba (Tela 1, a lista; Tela 3, "Ligar serviços"), alternadas no mesmo endereço. */
export type PurchasesScreen = 'lista' | 'ligar';

export interface PurchaseFilters {
  /** Ids das obras marcadas (várias); vazio = todas. */
  works: string[];
  packageId: string;
  tags: PurchaseTag[];
  status: PurchaseStatusFilter;
  /** Id do responsável do card; vazio = todos. */
  responsibleId: string;
  query: string;
  /** "Mostrar concluídas e serviços já iniciados" (regra 8). */
  showHidden: boolean;
  kpi: PurchaseKpi | '';
}
export interface PurchasesParams {
  screen: PurchasesScreen;
  /** Obra aberta em "Ligar serviços"; vazio = a primeira com Linha de Balanço. */
  linkWorkId: string;
  filters: PurchaseFilters;
}

export const NO_PURCHASE_FILTERS: PurchaseFilters = {
  works: [],
  packageId: '',
  tags: [],
  status: '',
  responsibleId: '',
  query: '',
  showHidden: false,
  kpi: '',
};
export const DEFAULT_PURCHASES_PARAMS: PurchasesParams = { screen: 'lista', linkWorkId: '', filters: NO_PURCHASE_FILTERS };
export const PURCHASES_PATH = '/dashboard/compras';

/** Nomes dos cartões na URL, em português como os demais parâmetros das abas do Dashboard geral. */
const KPI_PARAM: Record<PurchaseKpi, string> = { planned: 'previstas', late: 'atrasadas', urgent: 'urgentes', withoutCard: 'sem-card' };
const KPI_OF: Record<string, PurchaseKpi> = Object.fromEntries(
  Object.entries(KPI_PARAM).map(([kpi, param]) => [param, kpi as PurchaseKpi]),
);

export const isPurchaseStatusFilter = (value: unknown): value is Exclude<PurchaseStatusFilter, ''> =>
  value === 'semcard' || (PURCHASE_STATUS_ORDER as readonly string[]).includes(value as string);

const list = (value: string | string[] | undefined): string[] =>
  (Array.isArray(value) ? value : value === undefined ? [] : [value])
    .map(item => item.trim())
    .filter(Boolean)
    .slice(0, 200);
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

/** Lê o endereço da aba: `visao=ligar` + `ligar=<obra>` abrem "Ligar serviços"; os filtros se repetem (`obra`,
 * `etiqueta`) ou vêm uma vez (`pacote`, `status`, `responsavel`, `busca`, `concluidas=1`, `cartao`). Valor
 * inválido é ignorado em silêncio, sem derrubar os demais. */
export function parsePurchasesParams(raw: Record<string, string | string[] | undefined>): PurchasesParams {
  const status = first(raw.status);
  const kpi = KPI_OF[first(raw.cartao)];
  return {
    screen: first(raw.visao) === 'ligar' ? 'ligar' : 'lista',
    linkWorkId: first(raw.ligar).slice(0, 80),
    filters: {
      works: [...new Set(list(raw.obra))],
      packageId: first(raw.pacote).slice(0, 80),
      tags: [...new Set(list(raw.etiqueta).filter(isPurchaseTag))],
      status: isPurchaseStatusFilter(status) ? status : '',
      responsibleId: first(raw.responsavel).slice(0, 80),
      query: first(raw.busca).slice(0, 120),
      showHidden: first(raw.concluidas) === '1',
      kpi: kpi ?? '',
    },
  };
}

export function purchasesSearch(params: PurchasesParams): string {
  const query = new URLSearchParams();
  if (params.screen === 'ligar') {
    query.set('visao', 'ligar');
    if (params.linkWorkId) query.set('ligar', params.linkWorkId);
  }
  const f = params.filters;
  for (const id of f.works) query.append('obra', id);
  if (f.packageId) query.set('pacote', f.packageId);
  for (const tag of f.tags) query.append('etiqueta', tag);
  if (f.status) query.set('status', f.status);
  if (f.responsibleId) query.set('responsavel', f.responsibleId);
  if (f.query.trim()) query.set('busca', f.query.trim());
  if (f.showHidden) query.set('concluidas', '1');
  if (f.kpi) query.set('cartao', KPI_PARAM[f.kpi]);
  return query.toString();
}
export const purchasesPath = (params: PurchasesParams) => {
  const search = purchasesSearch(params);
  return search ? `${PURCHASES_PATH}?${search}` : PURCHASES_PATH;
};

export const hasPurchaseFilters = (f: PurchaseFilters) =>
  f.works.length > 0 ||
  f.packageId !== '' ||
  f.tags.length > 0 ||
  f.status !== '' ||
  f.responsibleId !== '' ||
  f.query.trim() !== '' ||
  f.showHidden ||
  f.kpi !== '';

/** Liga/desliga um item numa lista (chips de obra e de etiqueta), mantendo a ordem de quem já estava. */
export const toggleItem = <T>(items: readonly T[], item: T): T[] =>
  items.includes(item) ? items.filter(i => i !== item) : [...items, item];
/** Clicar no cartão ligado limpa; noutro, troca (regra 9). */
export const toggleKpi = (filters: PurchaseFilters, kpi: PurchaseKpi): PurchaseFilters => ({
  ...filters,
  kpi: filters.kpi === kpi ? '' : kpi,
});

/** Aplica os filtros à lista, que já vem ordenada por "começar até" (regra 10). Concluídas e serviços
 * iniciados só entram com "Mostrar concluídas…" (regra 8); "Sem card" e o cartão "Sem card lançado" não contam
 * essas linhas, como o cartão do topo. A busca ignora acento e maiúsculas, em serviço, pacote e obra. */
export function filterPurchaseRows(rows: readonly PurchaseRow[], filters: PurchaseFilters, today: LocalDate): PurchaseRow[] {
  const end = horizonEnd(today);
  const needle = normalizeText(filters.query);
  return rows.filter(row => {
    const hidden = isHiddenPurchaseStatus(row.status);
    if (hidden && !filters.showHidden) return false;
    if (filters.works.length && !filters.works.includes(row.workId)) return false;
    if (filters.packageId && row.packageId !== filters.packageId) return false;
    if (filters.tags.length && !filters.tags.includes(row.tag)) return false;
    if (filters.status === 'semcard' ? row.card || hidden : filters.status && row.status !== filters.status) return false;
    if (filters.responsibleId && (row.card?.responsibleId ?? '') !== filters.responsibleId) return false;
    if (needle && !normalizeText(`${row.packageName} ${row.serviceName} ${row.workCode} ${row.workName}`).includes(needle)) return false;
    if (filters.kpi === 'planned' && (hidden || row.start > end)) return false;
    if (filters.kpi === 'late' && row.status !== 'atrasada') return false;
    if (filters.kpi === 'urgent' && row.status !== 'urgente') return false;
    if (filters.kpi === 'withoutCard' && (row.card || hidden)) return false;
    return true;
  });
}

// ─── Opções dos filtros ─────────────────────────────────────────────────────────────────────────────

export const workLabel = (work: Pick<PurchasesPortfolioWork, 'code' | 'name'>) => work.code || work.name;
const byCode = (a: Pick<PurchasesPortfolioWork, 'code' | 'name'>, b: Pick<PurchasesPortfolioWork, 'code' | 'name'>) =>
  workLabel(a).localeCompare(workLabel(b), 'pt-BR');

/** Chips de obra: as obras com Linha de Balanço, por sigla. Obra sem Linha de Balanço não tem compra para filtrar. */
export const workOptions = (works: readonly PurchasesPortfolioWork[]) => works.filter(w => w.lobAvailable).sort(byCode);

/** Pacotes que aparecem em alguma compra, por nome: o filtro só oferece o que recorta algo. */
export function packageOptions(rows: readonly PurchaseRow[]): { id: string; name: string; tag: PurchaseTag }[] {
  const seen = new Map<string, { id: string; name: string; tag: PurchaseTag }>();
  for (const row of rows) if (!seen.has(row.packageId)) seen.set(row.packageId, { id: row.packageId, name: row.packageName, tag: row.tag });
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** Responsáveis dos cards casados, por nome. */
export function responsibleOptions(rows: readonly PurchaseRow[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const row of rows) if (row.card && !seen.has(row.card.responsibleId)) seen.set(row.card.responsibleId, row.card.responsibleName);
  return [...seen.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

const STATUS_FILTER_LABELS: Record<PurchaseStatus, string> = {
  ...PURCHASE_STATUS_LABELS,
  urgente: `Urgente (${PURCHASE_URGENT_DAYS} dias)`,
};
/** Opções do filtro Status, na ordem da regra 8; concluída e serviço iniciado só com "Mostrar concluídas…". */
export const statusOptions = (showHidden: boolean): { value: Exclude<PurchaseStatusFilter, ''>; label: string }[] => [
  ...PURCHASE_STATUS_ORDER.filter(status => showHidden || !isHiddenPurchaseStatus(status)).map(status => ({
    value: status,
    label: STATUS_FILTER_LABELS[status],
  })),
  { value: 'semcard', label: 'Sem card' },
];

/** Ao desmarcar "Mostrar concluídas…", um status escondido no filtro deixaria a lista vazia sem explicar: sai. */
export function withShowHidden(filters: PurchaseFilters, showHidden: boolean): PurchaseFilters {
  const status =
    !showHidden && filters.status !== '' && filters.status !== 'semcard' && isHiddenPurchaseStatus(filters.status) ? '' : filters.status;
  return { ...filters, showHidden, status };
}

// ─── Cartões do topo (regra 9) ──────────────────────────────────────────────────────────────────────

export interface KpiCard {
  id: PurchaseKpi;
  label: string;
  value: number;
  hint: string;
  tone: 'main' | 'bad' | 'warn' | 'sem';
}
/** Os quatro cartões, com os textos do modelo. `worksWithRows` são as obras com alguma compra visível. */
export function kpiCards(summary: PurchaseSummary, worksWithRows: number): KpiCard[] {
  return [
    {
      id: 'planned',
      label: 'Compras previstas · 12 meses',
      value: summary.planned,
      hint: `em ${worksWithRows} ${worksWithRows === 1 ? 'obra' : 'obras'}`,
      tone: 'main',
    },
    { id: 'late', label: 'Atrasadas', value: summary.late, hint: '"começar até" já passou', tone: 'bad' },
    { id: 'urgent', label: 'Urgentes', value: summary.urgent, hint: `começar nos próximos ${PURCHASE_URGENT_DAYS} dias`, tone: 'warn' },
    { id: 'withoutCard', label: 'Sem card lançado', value: summary.withoutCard, hint: 'previstas pelo cronograma', tone: 'sem' },
  ];
}
/** Obras com alguma compra fora das escondidas (o "em N obras" do primeiro cartão). */
export const worksWithPurchases = (rows: readonly PurchaseRow[]) =>
  new Set(rows.filter(r => !isHiddenPurchaseStatus(r.status)).map(r => r.workId)).size;

// ─── Textos das células (regra 10) ──────────────────────────────────────────────────────────────────

/** Dias corridos de `from` a `to`; negativo quando `to` já passou. */
export const daysBetween = (from: LocalDate, to: LocalDate) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Texto do chip de status: urgente e próximos 90 dias dizem quantos dias faltam, como no modelo. */
export function statusChipText(row: Pick<PurchaseRow, 'status' | 'startBy'>, today: LocalDate): string {
  if (row.status === 'urgente') return `Urgente · ${daysBetween(today, row.startBy)} d`;
  if (row.status === 'proximos') return `${daysBetween(today, row.startBy)} dias`;
  return PURCHASE_STATUS_LABELS[row.status];
}

/** Linha pequena sob o serviço: o início do primeiro bloco e a entrega do card (véspera útil). */
export const serviceDetail = (row: Pick<PurchaseRow, 'start' | 'dueDate'>) =>
  `início ${formatDate(row.start)} · entrega do card ${formatDate(row.dueDate)}`;

export const leadTimeText = (days: number) => `${days} d.u.`;

export interface CardCell {
  /** A coluna do quadro ("A fazer", "Fazendo"…) ou "sem card". */
  text: string;
  missing: boolean;
  /** Motivo da pausa, "pede o pacote" (card antigo casado pela etiqueta, regra 7). */
  details: string[];
}
export function cardCell(row: Pick<PurchaseRow, 'card'>): CardCell {
  const card = row.card;
  if (!card) return { text: 'sem card', missing: true, details: [] };
  const details: string[] = [];
  if (card.statusReason) details.push(`Motivo: ${card.statusReason}`);
  if (card.matchedBy === 'tag') details.push('pede o pacote');
  return { text: PENDING_STATUS_LABELS[card.status], missing: false, details };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Rodapé da lista: quantas estão na tela, quantas saem por serem concluídas ou de serviço iniciado (regra 8),
 * as obras sem Linha de Balanço e de quando é a leitura (a aba lê a Linha de Balanço na hora, regra 5). */
export function footerText(input: {
  shown: number;
  /** Compras fora das escondidas (concluídas e de serviço iniciado), sem filtro. */
  visible: number;
  summary: PurchaseSummary;
  showHidden: boolean;
  /** Siglas das obras sem Linha de Balanço lançada. */
  noLob: readonly string[];
  readAt: string;
}): string {
  const { shown, visible, summary, showHidden, noLob, readAt } = input;
  const parts = [
    `${shown} de ${visible} compras previstas`,
    `${plural(summary.done, 'concluída', 'concluídas')} e ${plural(summary.started, 'serviço já iniciado', 'serviços já iniciados')} ${showHidden ? 'na lista' : 'fora da lista'}`,
  ];
  if (noLob.length) parts.push(`${noLob.join(', ')} sem Linha de Balanço`);
  parts.push(`lido da Linha de Balanço agora, ${readAt}`);
  return parts.join(' · ');
}

/** "TAU tem 9 serviços sem pacote, BLT 4, BRZ 6": o que falta ligar, por obra, para o bloco "O que a aba não
 * mostra". Vazio quando nada falta. */
export function unlinkedSummary(works: readonly PurchasesPortfolioWork[]): string {
  const pending = works
    .filter(w => w.lobAvailable && w.servicesUnlinked > 0)
    .sort((a, b) => b.servicesUnlinked - a.servicesUnlinked || byCode(a, b));
  if (!pending.length) return '';
  const [head, ...rest] = pending;
  const tail = rest.map(w => `${workLabel(w)} ${w.servicesUnlinked}`);
  return `${workLabel(head)} tem ${plural(head.servicesUnlinked, 'serviço sem pacote', 'serviços sem pacote')}${tail.length ? `, ${tail.join(', ')}` : ''}`;
}

/** Obras sem Linha de Balanço lançada (fora as que falharam na leitura, avisadas à parte). */
export const worksWithoutLob = (works: readonly PurchasesPortfolioWork[], failed: readonly string[]) =>
  works.filter(w => !w.lobAvailable && !failed.includes(w.workId)).sort(byCode);
export const failedWorkLabels = (works: readonly PurchasesPortfolioWork[], failed: readonly string[]) =>
  works
    .filter(w => failed.includes(w.workId))
    .sort(byCode)
    .map(workLabel);

// ─── Tela 3: "Ligar serviços" (regras 3 e 4) ────────────────────────────────────────────────────────

/** Uma ligação em edição: o lead time é texto porque a pessoa está digitando; vazio = padrão do pacote. */
export interface LinkDraft {
  packageId: string;
  leadTime: string;
}
export const draftOf = (entry: Pick<ServicePackagesEntry, 'links'>): LinkDraft[] =>
  entry.links.map(link => ({ packageId: link.packageId, leadTime: link.leadTimeDays === undefined ? '' : String(link.leadTimeDays) }));

/** Lead time digitado: vazio é "padrão do pacote" (`null`); número inteiro de 0 a 999 vale; o resto é inválido
 * (`undefined`). */
export function parseLeadTime(text: string): number | null | undefined {
  const clean = text.trim();
  if (clean === '') return null;
  if (!/^\d{1,4}$/.test(clean)) return undefined;
  const days = Number(clean);
  return days <= PURCHASE_LIMITS.leadTime ? days : undefined;
}

/** O comando de UM serviço a partir do rascunho (`ServicePackagesCommand`): a lista inteira dos pacotes, o lead
 * time próprio quando digitado e a marca "não precisa de compra" (que só vale sem pacote, regra 3). */
export function linksCommand(
  serviceId: string,
  drafts: readonly LinkDraft[],
  noPurchase: boolean,
): ServicePackagesCommand | { error: string } {
  const packages: ServicePackagesCommand['packages'] = [];
  for (const draft of drafts) {
    const lead = parseLeadTime(draft.leadTime);
    if (lead === undefined) return { error: `O lead time vai de 0 a ${PURCHASE_LIMITS.leadTime} dias úteis.` };
    packages.push(lead === null ? { packageId: draft.packageId } : { packageId: draft.packageId, leadTimeDays: lead });
  }
  return { serviceId, packages, noPurchase: noPurchase && !packages.length };
}

/** O rascunho mudou em relação ao que está gravado (pacotes, lead time próprio ou a marca)? */
export function draftChanged(
  entry: Pick<ServicePackagesEntry, 'links' | 'noPurchase'>,
  drafts: readonly LinkDraft[],
  noPurchase: boolean,
): boolean {
  if (drafts.length !== entry.links.length) return true;
  if ((noPurchase && !drafts.length) !== entry.noPurchase) return true;
  return drafts.some(draft => {
    const link = entry.links.find(l => l.packageId === draft.packageId);
    if (!link) return true;
    const lead = parseLeadTime(draft.leadTime);
    return (lead === null ? undefined : lead) !== link.leadTimeDays;
  });
}

/** "Sugerido pelo nome" ou "Sugerido: igual na BLT" (regra 4). */
export const suggestionLabel = (suggestion: PackageSuggestion) =>
  suggestion.reason === 'name' ? 'Sugerido pelo nome' : `Sugerido: igual na ${suggestion.workLabel || 'outra obra'}`;

/** Pacotes que ainda dá para ligar: ativos e fora do rascunho, por nome. */
export const addablePackages = (packages: readonly PurchasePackage[], drafts: readonly LinkDraft[]) =>
  packages.filter(p => p.active && !drafts.some(d => d.packageId === p.id)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

export type ServiceSituation = 'iniciado' | 'ligado' | 'nao_precisa' | 'sem_bloco' | 'sem_pacote';
/** Situação do serviço na tela, pelo que está GRAVADO: ligado (com quantos pacotes), "não precisa de compra",
 * sem bloco lançado (não vira compra) ou sem pacote (conta no badge da obra). Serviço iniciado é informado junto. */
export function serviceSituation(entry: Pick<ServicePackagesEntry, 'links' | 'noPurchase' | 'start' | 'started'>): {
  kind: ServiceSituation;
  text: string;
} {
  const n = entry.links.length;
  const linked = n ? `Ligado${n > 1 ? ` · ${n} pacotes` : ''}` : '';
  if (entry.started) return { kind: 'iniciado', text: linked ? `${linked} · serviço iniciado` : 'serviço iniciado' };
  if (n) return { kind: 'ligado', text: linked };
  if (entry.noPurchase) return { kind: 'nao_precisa', text: 'Não precisa de compra' };
  if (!entry.start) return { kind: 'sem_bloco', text: 'sem bloco lançado' };
  return { kind: 'sem_pacote', text: 'sem pacote' };
}

/** Quantos serviços da obra ainda contam como "sem pacote": com bloco lançado, sem pacote e sem a marca. */
export const countUnlinked = (services: readonly Pick<ServicePackagesEntry, 'links' | 'noPurchase' | 'start'>[]) =>
  services.filter(s => s.start && !s.links.length && !s.noPurchase).length;

/** Obra aberta em "Ligar serviços": a da URL quando tem Linha de Balanço; senão a primeira com Linha de Balanço. */
export function pickLinkWork(works: readonly PurchasesPortfolioWork[], wanted: string): string {
  const available = workOptions(works);
  return available.some(w => w.workId === wanted) ? wanted : (available[0]?.workId ?? '');
}
