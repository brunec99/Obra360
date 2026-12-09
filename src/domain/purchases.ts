import { addDays, type LocalDate } from './long-term-plan';
import type { LobCalendar } from './lob-calendar';
import { addWorkdays, previousWorkday } from './lob';
import { isClosed, type PendingCard, type PendingPerson, type PendingStatus } from './pending-board';

/** Central de compras, fase 1 (09/12/2026, proposta da Giovanna / Suprimentos de 08/12, modelo aprovado
 * "Central de compras · fase 1"). Este arquivo é o contrato: tipos, limites e as regras numeradas do modelo,
 * sem banco nem tela.
 *
 * A compra prevista NASCE da Linha de Balanço (regra 5): uma compra = uma ligação serviço × pacote de compra
 * numa obra com blocos lançados. O início do serviço é o início planejado do primeiro bloco; a entrega é a
 * véspera útil dele e "começar até" é a entrega menos o lead time, em dias úteis no calendário da obra
 * (regra 6, a mesma conta do Quadro de Restrições). Nada é copiado: a aba lê a Linha de Balanço na hora.
 *
 * Os pacotes de compra são um cadastro ÚNICO, fora da obra (regra 2); a ligação serviço × pacote é por obra
 * (regra 3). O card da compra é o card do quadro com origem Longo prazo, no mesmo serviço e com o mesmo
 * pacote (regra 7); o card do quadro ganhou a etiqueta EQP e o campo "Pacote de compra" (regra 12). */

// ─── Pacotes de compra ──────────────────────────────────────────────────────────

/** Etiquetas que um pacote de compra pode ter: as mesmas MAT e EQP do card. */
export const PURCHASE_TAGS = ['mat', 'eqp'] as const;
export type PurchaseTag = (typeof PURCHASE_TAGS)[number];
export const PURCHASE_TAG_LABELS: Record<PurchaseTag, string> = { mat: 'MAT', eqp: 'EQP' };
export const PURCHASE_TAG_NAMES: Record<PurchaseTag, string> = { mat: 'Material', eqp: 'Equipamento (compra ou locação)' };
export const isPurchaseTag = (value: unknown): value is PurchaseTag => PURCHASE_TAGS.includes(value as PurchaseTag);

export interface PurchasePackage {
  id: string;
  name: string;
  tag: PurchaseTag;
  /** Lead time padrão em DIAS ÚTEIS (decisão 3 do modelo: a mesma conta do quadro). */
  leadTimeDays: number;
  /** Palavras separadas por vírgula que, achadas no nome do serviço, sugerem este pacote (regra 4). */
  keywords: string;
  /** Pacote inativo não aparece para ligar nem para escolher no card; as ligações que já tem continuam. */
  active: boolean;
  orderIndex: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/** Um serviço da Linha de Balanço ligado a um pacote, numa obra. */
export interface ServicePackageLink {
  id: string;
  workId: string;
  serviceId: string;
  packageId: string;
  /** Lead time desta ligação, em dias úteis; ausente = o padrão do pacote. */
  leadTimeDays?: number;
  createdBy: string;
  createdAt: string;
}

export const PURCHASE_LIMITS = {
  name: 120,
  keywords: 600,
  /** O mesmo teto do card do quadro (PENDING_LIMITS.leadTime). */
  leadTime: 999,
} as const;

/** "Urgente": começar até em até 30 dias corridos (decisão 4); "Próximos 90 dias" (regra 8). */
export const PURCHASE_URGENT_DAYS = 30;
export const PURCHASE_SOON_DAYS = 90;
/** Janela dos cartões "Previstas" e do bloco "Por pacote": serviços que começam nos próximos 12 meses (regra 9). */
export const PURCHASE_HORIZON_MONTHS = 12;

/** Palavras de busca de um pacote: separadas por vírgula, ponto e vírgula ou quebra de linha, sem acento
 * nem maiúsculas. Palavra com menos de 3 letras não sugere nada (sobraria "de", "e"). */
export const normalizeText = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const packageKeywords = (keywords: string): string[] => [
  ...new Set(
    keywords
      .split(/[,;\n]/)
      .map(normalizeText)
      .filter(word => word.length >= 3),
  ),
];

export interface PurchasePackageInput {
  name: string;
  tag: PurchaseTag;
  leadTimeDays: number;
  keywords: string;
  active: boolean;
}

const fail = (message: string): never => {
  throw new Error(message);
};

/** Confere e limpa o que a tela de cadastro mandou. Lança `Error` com a mensagem pronta para a tela. */
export function normalizePackageInput(input: unknown): PurchasePackageInput {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const name = typeof raw.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim() : '';
  if (!name) fail('Informe o nome do pacote.');
  if (name.length > PURCHASE_LIMITS.name) fail(`O nome do pacote passa de ${PURCHASE_LIMITS.name} caracteres.`);
  const tag = isPurchaseTag(raw.tag) ? raw.tag : fail('Escolha a etiqueta do pacote: MAT ou EQP.');
  const lead = raw.leadTimeDays;
  if (typeof lead !== 'number' || !Number.isInteger(lead) || lead < 0 || lead > PURCHASE_LIMITS.leadTime)
    fail(`O lead time vai de 0 a ${PURCHASE_LIMITS.leadTime} dias úteis.`);
  if (raw.keywords !== undefined && raw.keywords !== null && typeof raw.keywords !== 'string') fail('Palavras para a sugestão inválidas.');
  const keywords = typeof raw.keywords === 'string' ? raw.keywords.replace(/\s+/g, ' ').trim() : '';
  if (keywords.length > PURCHASE_LIMITS.keywords) fail(`As palavras para a sugestão passam de ${PURCHASE_LIMITS.keywords} caracteres.`);
  if (raw.active !== undefined && typeof raw.active !== 'boolean') fail('Marcação de ativo inválida.');
  return { name, tag, leadTimeDays: lead as number, keywords, active: raw.active === undefined ? true : (raw.active as boolean) };
}

/** Ordem de tela: ativos primeiro, depois pelo nome. */
export const byPackageName = (a: PurchasePackage, b: PurchasePackage) =>
  Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id);

// ─── Ligação serviço × pacote (regras 3 e 4) ────────────────────────────────────

/** O que a tela "Ligar serviços" grava de um serviço: os pacotes (com lead time próprio ou nulo) e a marca
 * "não precisa de compra". Lista vazia desliga tudo. */
export interface ServicePackagesCommand {
  serviceId: string;
  packages: { packageId: string; leadTimeDays?: number | null }[];
  noPurchase: boolean;
}

export function normalizeServicePackagesCommand(input: unknown): ServicePackagesCommand {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const serviceId = typeof raw.serviceId === 'string' && raw.serviceId ? raw.serviceId : fail('Informe o serviço.');
  if (!Array.isArray(raw.packages)) fail('Lista de pacotes inválida.');
  const seen = new Set<string>();
  const packages: ServicePackagesCommand['packages'] = [];
  for (const item of raw.packages as unknown[]) {
    const entry = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const packageId = typeof entry.packageId === 'string' && entry.packageId ? entry.packageId : fail('Pacote inválido.');
    if (seen.has(packageId)) continue;
    seen.add(packageId);
    const lead = entry.leadTimeDays;
    if (lead !== undefined && lead !== null) {
      const days =
        typeof lead === 'number' && Number.isInteger(lead) && lead >= 0 && lead <= PURCHASE_LIMITS.leadTime
          ? lead
          : fail(`O lead time vai de 0 a ${PURCHASE_LIMITS.leadTime} dias úteis.`);
      packages.push({ packageId, leadTimeDays: days });
    } else packages.push({ packageId });
  }
  if (raw.noPurchase !== undefined && typeof raw.noPurchase !== 'boolean') fail('Marcação "não precisa de compra" inválida.');
  return { serviceId, packages, noPurchase: raw.noPurchase === true && !packages.length };
}

export type PackageSuggestionReason = 'name' | 'elsewhere';
export interface PackageSuggestion {
  packageId: string;
  reason: PackageSuggestionReason;
  /** Em `elsewhere`: a sigla (ou nome) da obra onde um serviço de mesmo nome já está ligado a este pacote. */
  workLabel?: string;
}

/** Sugestão automática, nunca ligação automática (regra 4): o pacote cujas palavras aparecem no nome do
 * serviço e o pacote a que um serviço de MESMO nome já está ligado em outra obra. Só pacotes ativos; os já
 * ligados ao serviço não são sugeridos de novo. Vem em ordem: por igualdade em outra obra primeiro. */
export function suggestPackages(
  serviceName: string,
  packages: readonly PurchasePackage[],
  elsewhere: readonly { serviceName: string; packageId: string; workLabel: string }[],
  linked: readonly string[] = [],
): PackageSuggestion[] {
  const name = normalizeText(serviceName);
  const skip = new Set(linked);
  const active = new Map(packages.filter(p => p.active).map(p => [p.id, p]));
  const out: PackageSuggestion[] = [];
  for (const other of elsewhere) {
    if (normalizeText(other.serviceName) !== name || skip.has(other.packageId) || !active.has(other.packageId)) continue;
    if (out.some(s => s.packageId === other.packageId)) continue;
    out.push({ packageId: other.packageId, reason: 'elsewhere', workLabel: other.workLabel });
    skip.add(other.packageId);
  }
  for (const pkg of active.values()) {
    if (skip.has(pkg.id)) continue;
    if (packageKeywords(pkg.keywords).some(word => name.includes(word))) {
      out.push({ packageId: pkg.id, reason: 'name' });
      skip.add(pkg.id);
    }
  }
  return out;
}

// ─── Compra prevista (regras 5 a 9) ─────────────────────────────────────────────

export type PurchaseStatus = 'atrasada' | 'urgente' | 'proximos' | 'programada' | 'andamento' | 'concluida' | 'iniciado';
export const PURCHASE_STATUS_LABELS: Record<PurchaseStatus, string> = {
  atrasada: 'Atrasada',
  urgente: 'Urgente',
  proximos: 'Próximos 90 dias',
  programada: 'Programada',
  andamento: 'Em andamento',
  concluida: 'Concluída',
  iniciado: 'Serviço iniciado',
};
/** Ordem dos status no filtro e na lista: do mais urgente ao mais tranquilo. */
export const PURCHASE_STATUS_ORDER: readonly PurchaseStatus[] = [
  'atrasada',
  'urgente',
  'proximos',
  'programada',
  'andamento',
  'concluida',
  'iniciado',
];
/** Concluída e serviço iniciado saem da lista principal (regra 8) e dos cartões. */
export const isHiddenPurchaseStatus = (status: PurchaseStatus) => status === 'concluida' || status === 'iniciado';

/** O card do quadro casado com a compra (regra 7). `matchedBy: 'tag'` é o card antigo, sem pacote, casado
 * pelo serviço e pela etiqueta por ser o único; o card aberto pede o pacote. */
export interface PurchaseCardRef {
  id: string;
  title: string;
  status: PendingStatus;
  statusReason?: string;
  responsibleId: string;
  responsibleName: string;
  dueDate: LocalDate;
  leadTimeDays: number;
  matchedBy: 'package' | 'tag';
}

export interface PurchaseRow {
  /** `${workId}:${serviceId}:${packageId}`, estável para a tela. */
  key: string;
  workId: string;
  workCode: string;
  workName: string;
  serviceId: string;
  serviceName: string;
  packageId: string;
  packageName: string;
  tag: PurchaseTag;
  /** Lead time em vigor (da ligação, senão do pacote), em dias úteis. */
  leadTimeDays: number;
  /** A ligação tem lead time próprio, diferente do padrão do pacote. */
  leadTimeOverridden: boolean;
  /** Início planejado do primeiro bloco do serviço. */
  start: LocalDate;
  /** Véspera útil do início, no calendário da obra. */
  dueDate: LocalDate;
  /** Entrega menos o lead time, em dias úteis no calendário da obra. */
  startBy: LocalDate;
  /** O primeiro bloco já tem início real. */
  started: boolean;
  status: PurchaseStatus;
  card?: PurchaseCardRef;
}

/** O que a conta precisa de cada obra: a Linha de Balanço (serviços, blocos e calendário), as ligações, os
 * cards do quadro (já com a data viva) e as pessoas da obra (nome do responsável). */
export interface PurchaseWorkInput {
  workId: string;
  code: string;
  name: string;
  calendar?: LobCalendar;
  services: readonly { id: string; name: string; noPurchase: boolean }[];
  activities: readonly { serviceId: string; start: LocalDate; actualStart?: LocalDate }[];
  links: readonly ServicePackageLink[];
  cards: readonly PendingCard[];
  people: readonly PendingPerson[];
}

/** Entrega e "começar até" de uma compra (regra 6), no calendário da obra: a MESMA conta do quadro, com os
 * feriados da Linha de Balanço. Sem calendário, segunda a sexta. */
export function purchaseDates(start: LocalDate, leadTimeDays: number, calendar?: LobCalendar): { dueDate: LocalDate; startBy: LocalDate } {
  const dueDate = previousWorkday(addDays(start, -1), calendar);
  return { dueDate, startBy: leadTimeDays > 0 ? addWorkdays(dueDate, -leadTimeDays, calendar) : dueDate };
}

/** Primeiro bloco de cada serviço: o menor início planejado e se ele já tem início real. */
export function firstBlocks(activities: PurchaseWorkInput['activities']): Map<string, { start: LocalDate; started: boolean }> {
  const first = new Map<string, { start: LocalDate; started: boolean }>();
  for (const a of activities) {
    const known = first.get(a.serviceId);
    if (!known || a.start < known.start) first.set(a.serviceId, { start: a.start, started: Boolean(a.actualStart) });
  }
  return first;
}

/** O card da compra (regra 7): com origem Longo prazo, no mesmo serviço, com o mesmo pacote. Card Cancelado
 * não conta. Sem card com o pacote, vale o card antigo sem pacote do mesmo serviço e com a etiqueta do
 * pacote, quando é o ÚNICO. Entre vários com o pacote, o aberto primeiro, depois o mais recente. */
export function matchPurchaseCard(
  cards: readonly PendingCard[],
  serviceId: string,
  packageId: string,
  tag: PurchaseTag,
): { card: PendingCard; matchedBy: 'package' | 'tag' } | undefined {
  const own = cards.filter(c => c.origin === 'longo_prazo' && c.sourceId === serviceId && c.status !== 'cancelled');
  const rank = (c: PendingCard) => (isClosed(c.status) ? 1 : 0);
  const byPackage = own.filter(c => c.packageId === packageId).sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt));
  if (byPackage.length) return { card: byPackage[0], matchedBy: 'package' };
  const byTag = own.filter(c => !c.packageId && c.tag === tag);
  return byTag.length === 1 ? { card: byTag[0], matchedBy: 'tag' } : undefined;
}

/** Status da compra, um por linha (regra 8). */
export function purchaseStatus(
  row: Pick<PurchaseRow, 'dueDate' | 'startBy' | 'started'>,
  card: Pick<PendingCard, 'status'> | undefined,
  today: LocalDate,
): PurchaseStatus {
  if (row.started) return 'iniciado';
  if (card?.status === 'done') return 'concluida';
  if (card && card.status !== 'todo' && card.status !== 'cancelled') return row.dueDate < today ? 'atrasada' : 'andamento';
  if (row.startBy < today) return 'atrasada';
  const days = Math.round((Date.parse(`${row.startBy}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return days <= PURCHASE_URGENT_DAYS ? 'urgente' : days <= PURCHASE_SOON_DAYS ? 'proximos' : 'programada';
}

/** Ordem da lista: por "começar até", depois obra, pacote e serviço. */
export const byStartBy = (a: PurchaseRow, b: PurchaseRow) =>
  a.startBy.localeCompare(b.startBy) ||
  a.workCode.localeCompare(b.workCode, 'pt-BR') ||
  a.packageName.localeCompare(b.packageName, 'pt-BR') ||
  a.serviceName.localeCompare(b.serviceName, 'pt-BR');

/** As compras previstas de várias obras (regras 5 a 8). Serviço sem bloco lançado não vira compra (não há de
 * onde tirar a data); ligação com pacote desconhecido é ignorada. Pacote inativo continua valendo onde já
 * está ligado (regra 2). */
export function computePurchaseRows(
  works: readonly PurchaseWorkInput[],
  packages: readonly PurchasePackage[],
  today: LocalDate,
): PurchaseRow[] {
  const byId = new Map(packages.map(p => [p.id, p]));
  const rows: PurchaseRow[] = [];
  for (const work of works) {
    const first = firstBlocks(work.activities);
    const services = new Map(work.services.map(s => [s.id, s]));
    const people = new Map(work.people.map(p => [p.id, p.name]));
    for (const link of work.links) {
      const pkg = byId.get(link.packageId);
      const service = services.get(link.serviceId);
      const block = first.get(link.serviceId);
      if (!pkg || !service || !block) continue;
      const leadTimeDays = link.leadTimeDays ?? pkg.leadTimeDays;
      const dates = purchaseDates(block.start, leadTimeDays, work.calendar);
      const match = matchPurchaseCard(work.cards, service.id, pkg.id, pkg.tag);
      const base = { ...dates, started: block.started };
      rows.push({
        key: `${work.workId}:${service.id}:${pkg.id}`,
        workId: work.workId,
        workCode: work.code,
        workName: work.name,
        serviceId: service.id,
        serviceName: service.name,
        packageId: pkg.id,
        packageName: pkg.name,
        tag: pkg.tag,
        leadTimeDays,
        leadTimeOverridden: link.leadTimeDays !== undefined && link.leadTimeDays !== pkg.leadTimeDays,
        start: block.start,
        ...base,
        status: purchaseStatus(base, match?.card, today),
        ...(match
          ? {
              card: {
                id: match.card.id,
                title: match.card.title,
                status: match.card.status,
                ...(match.card.statusReason ? { statusReason: match.card.statusReason } : {}),
                responsibleId: match.card.responsibleId,
                responsibleName: people.get(match.card.responsibleId) ?? 'Sem responsável',
                dueDate: match.card.dueDate,
                leadTimeDays: match.card.leadTimeDays,
                matchedBy: match.matchedBy,
              },
            }
          : {}),
      });
    }
  }
  return rows.sort(byStartBy);
}

/** Fim da janela dos cartões: o mesmo dia, 12 meses depois. */
export function horizonEnd(today: LocalDate, months = PURCHASE_HORIZON_MONTHS): LocalDate {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/** Os quatro cartões do topo (regra 9) e o que o rodapé conta. */
export interface PurchaseSummary {
  /** Compras cujo serviço começa nos próximos 12 meses, sem as concluídas e as de serviço iniciado. */
  planned: number;
  late: number;
  urgent: number;
  /** Sem card (ou só com card cancelado), fora as escondidas. */
  withoutCard: number;
  done: number;
  started: number;
}
export function summarizePurchases(rows: readonly PurchaseRow[], today: LocalDate): PurchaseSummary {
  const end = horizonEnd(today);
  const visible = rows.filter(r => !isHiddenPurchaseStatus(r.status));
  return {
    planned: visible.filter(r => r.start <= end).length,
    late: visible.filter(r => r.status === 'atrasada').length,
    urgent: visible.filter(r => r.status === 'urgente').length,
    withoutCard: visible.filter(r => !r.card).length,
    done: rows.filter(r => r.status === 'concluida').length,
    started: rows.filter(r => r.status === 'iniciado').length,
  };
}

/** Bloco "Por pacote" (regra 13): pacotes com compra prevista em MAIS de uma obra nos próximos 12 meses. */
export interface PackageSummary {
  packageId: string;
  packageName: string;
  tag: PurchaseTag;
  works: { workId: string; workCode: string; workName: string }[];
  nextStartBy: LocalDate;
  planned: number;
  late: number;
  withoutCard: number;
}
export function purchasesByPackage(rows: readonly PurchaseRow[], today: LocalDate): PackageSummary[] {
  const end = horizonEnd(today);
  const groups = new Map<string, PackageSummary>();
  for (const row of rows) {
    if (isHiddenPurchaseStatus(row.status) || row.start > end) continue;
    const group = groups.get(row.packageId) ?? {
      packageId: row.packageId,
      packageName: row.packageName,
      tag: row.tag,
      works: [],
      nextStartBy: row.startBy,
      planned: 0,
      late: 0,
      withoutCard: 0,
    };
    if (!group.works.some(w => w.workId === row.workId))
      group.works.push({ workId: row.workId, workCode: row.workCode, workName: row.workName });
    if (row.startBy < group.nextStartBy) group.nextStartBy = row.startBy;
    group.planned++;
    if (row.status === 'atrasada') group.late++;
    if (!row.card) group.withoutCard++;
    groups.set(row.packageId, group);
  }
  return [...groups.values()]
    .filter(g => g.works.length > 1)
    .map(g => ({ ...g, works: g.works.sort((a, b) => a.workCode.localeCompare(b.workCode, 'pt-BR')) }))
    .sort((a, b) => a.nextStartBy.localeCompare(b.nextStartBy) || a.packageName.localeCompare(b.packageName, 'pt-BR'));
}

/** Título do card criado pela aba (regra 11): "Comprar: Grua / cremalheira · Estrutura: torre". */
export const purchaseCardTitle = (packageName: string, serviceName: string) => `Comprar: ${packageName} · ${serviceName}`;

// ─── Respostas das rotas ────────────────────────────────────────────────────────

/** Uma obra na aba Compras: contagens para as abas de "Ligar serviços" e se a Linha de Balanço existe. */
export interface PurchasesPortfolioWork {
  workId: string;
  code: string;
  name: string;
  /** A obra tem a Linha de Balanço (migração 0038) com ao menos um serviço. */
  lobAvailable: boolean;
  servicesTotal: number;
  /** Serviços com bloco lançado e sem pacote nem a marca "não precisa de compra". */
  servicesUnlinked: number;
  /** Quem pediu pode criar card nesta obra (módulo Quadro de Restrições). */
  canCreateCards: boolean;
}
/** Resposta do GET /api/compras/geral (regra 15). */
export type PurchasesPortfolioResponse =
  | {
      available: true;
      today: LocalDate;
      works: PurchasesPortfolioWork[];
      packages: PurchasePackage[];
      rows: PurchaseRow[];
      /** Pessoas com cada obra liberada (responsável do card criado pela aba), por obra. */
      people: Record<string, PendingPerson[]>;
      /** Quem pediu tem o módulo Compras (edita pacotes e ligações). */
      canEdit: boolean;
      /** Obras cuja leitura falhou (a lista segue sem elas). */
      failedWorks: string[];
    }
  | { available: false; message: string };

/** Um serviço na tela "Ligar serviços" e no painel do bloco. */
export interface ServicePackagesEntry {
  id: string;
  name: string;
  /** Início planejado do primeiro bloco; ausente = sem bloco lançado (não vira compra). */
  start?: LocalDate;
  started: boolean;
  noPurchase: boolean;
  links: ServicePackageLink[];
  suggestions: PackageSuggestion[];
}
/** Resposta do GET /api/compras/servicos?workId= */
export type ServicePackagesResponse =
  | {
      available: true;
      workId: string;
      services: ServicePackagesEntry[];
      packages: PurchasePackage[];
      calendar?: LobCalendar;
      /** Quem pediu pode ligar e desligar (módulo Compras, ou Longo prazo sem ser do papel consulta). */
      canEdit: boolean;
    }
  | { available: false; message: string };

/** Resposta do GET e do POST /api/compras/pacotes. */
export interface PurchasePackagesResponse {
  available: boolean;
  packages: PurchasePackage[];
  canEdit: boolean;
  message?: string;
}

export const PURCHASES_MIGRATION_MESSAGE = 'Aplique a migração 0071_purchase_packages.sql no Supabase para usar a central de compras.';
