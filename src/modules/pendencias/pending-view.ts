import {
  NO_TAG_LABEL,
  PENDING_ORIGINS,
  PENDING_ORIGIN_LABELS,
  PENDING_STATUSES,
  PENDING_TAGS,
  PENDING_TAG_LABELS,
  checklistProgress,
  isClosed,
  isPendingTag,
  isPurchaseCardTag,
  pendingSignal,
  startBy,
  workdaysUntil,
  type PendingCard,
  type PendingChecklistItem,
  type PendingData,
  type PendingMessage,
  type PendingOrigin,
  type PendingPackage,
  type PendingPerson,
  type PendingServicePackage,
  type PendingSignal,
  type PendingStatus,
  type PendingTag,
} from '@/domain/pending-board';
import type { LocalDate } from '@/domain/long-term-plan';

/** Regras de tela da lista de pendência (aba 2, 10/11/2026), sem React: filtros, ordem das colunas, o
 * texto do sinal de prazo, o movimento otimista do card, as menções da conversa e, desde 09/12/2026, o
 * pacote de compra do card (central de compras). As regras de prazo em si (dias úteis, "começar até",
 * sinal) ficam no contrato, `@/domain/pending-board`. */

// ─── Datas ──────────────────────────────────────────────────────────────────────────────────────

/** "AAAA-MM-DD" → "dd/mm". */
export const dayMonth = (date: LocalDate) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

const STAMP = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'America/Sao_Paulo',
});
const part = (parts: Intl.DateTimeFormatPart[], type: string) => parts.find(p => p.type === type)?.value ?? '';
/** Carimbo ISO → "dd/mm hh:mm" no fuso das obras (America/Sao_Paulo). Texto inválido volta vazio. */
export function stampLabel(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const parts = STAMP.formatToParts(new Date(ms));
  return `${part(parts, 'day')}/${part(parts, 'month')} ${part(parts, 'hour')}:${part(parts, 'minute')}`;
}
/** Carimbo ISO → "dd/mm" no fuso das obras. */
export const stampDay = (iso: string) => stampLabel(iso).slice(0, 5);

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ─── Filtros e colunas ──────────────────────────────────────────────────────────────────────────

/** Uma opção do filtro de etiqueta: as cinco etiquetas e `none`, o card antigo sem etiqueta. */
export type TagFilter = PendingTag | 'none';
export const tagOf = (card: Pick<PendingCard, 'tag'>): TagFilter => card.tag ?? 'none';
export const tagFilterLabel = (tag: TagFilter) => (tag === 'none' ? NO_TAG_LABEL : PENDING_TAG_LABELS[tag]);
const isTagFilter = (value: string): value is TagFilter => value === 'none' || isPendingTag(value);

/** Valor do filtro de pacote (09/12/2026) para os cards sem pacote. Os ids de pacote são UUIDs: não colide. */
export const NO_PACKAGE_FILTER = 'none';
export const NO_PACKAGE_LABEL = 'Sem pacote';

/** Vazio = todos. `tags` (01/12/2026) aceita várias: o card passa quando a etiqueta dele está entre as
 * marcadas. `packageId` (09/12/2026, central de compras): um pacote de compra, ou `NO_PACKAGE_FILTER` para
 * os cards sem pacote. */
export interface PendingFilters {
  responsibleId: string;
  origin: PendingOrigin | '';
  tags: readonly TagFilter[];
  packageId: string;
}
export const NO_FILTERS: PendingFilters = { responsibleId: '', origin: '', tags: [], packageId: '' };
export const hasFilters = (filters: PendingFilters) =>
  !!filters.responsibleId || !!filters.origin || filters.tags.length > 0 || !!filters.packageId;

const passesPackage = (card: Pick<PendingCard, 'packageId'>, packageId: string) =>
  !packageId || (packageId === NO_PACKAGE_FILTER ? !card.packageId : card.packageId === packageId);

export function filterCards(cards: readonly PendingCard[], filters: PendingFilters): PendingCard[] {
  return cards.filter(
    card =>
      (!filters.responsibleId || card.responsibleId === filters.responsibleId) &&
      (!filters.origin || card.origin === filters.origin) &&
      (!filters.tags.length || filters.tags.includes(tagOf(card))) &&
      passesPackage(card, filters.packageId),
  );
}

/** Marca ou desmarca uma etiqueta do filtro, mantendo a ordem do quadro (MAT, EQP, MO, SST, Método, Sem
 * etiqueta). */
export function toggleTag(tags: readonly TagFilter[], tag: TagFilter): TagFilter[] {
  const next = new Set(tags);
  if (next.has(tag)) next.delete(tag);
  else next.add(tag);
  return [...PENDING_TAGS, 'none' as const].filter(t => next.has(t));
}

/** As opções do filtro de etiqueta, com quantos cards de cada uma passam pelos OUTROS filtros (responsável,
 * origem e pacote). As cinco etiquetas aparecem sempre; "Sem etiqueta" só enquanto houver card antigo sem
 * ela, ou se estiver marcada (para dar para desmarcar). */
export function tagOptions(cards: readonly PendingCard[], filters: PendingFilters): { tag: TagFilter; count: number }[] {
  const pool = filterCards(cards, { ...filters, tags: [] });
  const count = (tag: TagFilter) => pool.filter(card => tagOf(card) === tag).length;
  const options: { tag: TagFilter; count: number }[] = PENDING_TAGS.map(tag => ({ tag, count: count(tag) }));
  if (cards.some(card => !card.tag) || filters.tags.includes('none')) options.push({ tag: 'none', count: count('none') });
  return options;
}

/** Nome do pacote de compra de um card; `undefined` sem pacote. Pacote que saiu do cadastro (a resposta traz
 * só os ativos e os usados por algum card da obra) aparece como "pacote excluído", o mesmo texto do histórico. */
export const PACKAGE_MISSING_LABEL = 'pacote excluído';
export function cardPackageName(card: Pick<PendingCard, 'packageId'>, packages: readonly PendingPackage[] | undefined): string | undefined {
  if (!card.packageId) return undefined;
  return packages?.find(p => p.id === card.packageId)?.name ?? PACKAGE_MISSING_LABEL;
}

/** As opções do filtro de pacote (09/12/2026): os pacotes presentes nos cards da obra, pelo nome, com quantos
 * cards de cada um passam pelos OUTROS filtros; "Sem pacote" entra enquanto houver card sem pacote, ou se
 * estiver marcado. Pacote de card que saiu do cadastro aparece como "pacote excluído". */
export function packageOptions(
  cards: readonly PendingCard[],
  packages: readonly PendingPackage[] | undefined,
  filters: PendingFilters,
): { id: string; name: string; count: number }[] {
  const pool = filterCards(cards, { ...filters, packageId: '' });
  const ids = [...new Set(cards.flatMap(card => (card.packageId ? [card.packageId] : [])))];
  const options = ids
    .map(id => ({
      id,
      name: cardPackageName({ packageId: id }, packages) ?? PACKAGE_MISSING_LABEL,
      count: pool.filter(c => c.packageId === id).length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id));
  if (cards.some(card => !card.packageId) || filters.packageId === NO_PACKAGE_FILTER)
    options.push({ id: NO_PACKAGE_FILTER, name: NO_PACKAGE_LABEL, count: pool.filter(c => !c.packageId).length });
  return options;
}

/** Os filtros na barra de endereço (09/12/2026, como a aba Compras do Dashboard geral): `responsavel`,
 * `origem`, `etiqueta` (várias, separadas por vírgula) e `pacote`, mais o `card` aberto, que já existia (é o
 * link do e-mail). Devolve a query sem o "?"; vazia quando não há nada a guardar. */
export function boardQuery(filters: PendingFilters, cardId?: string): string {
  const params = new URLSearchParams();
  if (cardId) params.set('card', cardId);
  if (filters.responsibleId) params.set('responsavel', filters.responsibleId);
  if (filters.origin) params.set('origem', filters.origin);
  if (filters.tags.length) params.set('etiqueta', filters.tags.join(','));
  if (filters.packageId) params.set('pacote', filters.packageId);
  return params.toString();
}
/** O caminho inverso: lê a query (com ou sem "?") e ignora o que não é um valor válido. */
export function filtersFromQuery(query: string): PendingFilters {
  const params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
  const origin = params.get('origem') ?? '';
  const tags = (params.get('etiqueta') ?? '').split(',').filter(isTagFilter);
  return {
    responsibleId: params.get('responsavel') ?? '',
    origin: (PENDING_ORIGINS as readonly string[]).includes(origin) ? (origin as PendingOrigin) : '',
    // Na ordem do quadro e sem repetição, como `toggleTag` deixa.
    tags: [...PENDING_TAGS, 'none' as const].filter(t => tags.includes(t)),
    packageId: params.get('pacote') ?? '',
  };
}

// ─── Pacote de compra do card (09/12/2026, central de compras, regra 12) ────────────────────────

/** Mensagem da tela quando falta o pacote: a mesma do comando (`validPackage`), para a pessoa ler uma só. */
export const PACKAGE_REQUIRED_MESSAGE =
  'Escolha o pacote de compra: restrição de material ou equipamento ligada a um serviço da Linha de Balanço precisa de um.';

/** A regra do comando (`validPackage` em pending-commands.ts), espelhada na tela: o pacote é obrigatório
 * quando a origem é um serviço da Linha de Balanço, a etiqueta é MAT ou EQP e existe pacote ATIVO dessa
 * etiqueta cadastrado. Sem `packages` (banco sem a migração 0071) nunca é. */
export const packageRequired = (origin: PendingOrigin, tag: PendingTag | undefined, packages: readonly PendingPackage[] | undefined) =>
  origin === 'longo_prazo' && isPurchaseCardTag(tag) && !!packages?.some(p => p.active && p.tag === tag);

/** O card antigo que ainda precisa de pacote: sem pacote, e a regra o exige. É o que o card destaca
 * ("Pacote de compra: escolha um"). */
export const needsPackageChoice = (
  card: Pick<PendingCard, 'origin' | 'tag' | 'packageId'>,
  packages: readonly PendingPackage[] | undefined,
) => !card.packageId && packageRequired(card.origin, card.tag, packages);

/** Os pacotes que um card com esta etiqueta pode escolher: os ativos da etiqueta, pelo nome, mais o já
 * gravado (`current`) quando ficou inativo ou é de outra etiqueta, para o seletor continuar mostrando o que
 * está no card. Etiqueta sem pacote (MO, SST, Método) ou sem etiqueta: só o atual, se houver. */
export function packageChoices(
  packages: readonly PendingPackage[] | undefined,
  tag: PendingTag | undefined,
  current?: string,
): PendingPackage[] {
  if (!packages) return [];
  const list = packages.filter(p => (p.active && isPurchaseCardTag(tag) && p.tag === tag) || p.id === current);
  return list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id));
}

/** Os pacotes ligados ao serviço da Linha de Balanço (`serviceId`) com esta etiqueta: a sugestão do
 * formulário e do card antigo. Só os que estão entre as escolhas possíveis. */
export function suggestedPackageIds(
  servicePackages: readonly PendingServicePackage[] | undefined,
  serviceId: string | undefined,
  tag: PendingTag | undefined,
  packages: readonly PendingPackage[] | undefined,
): string[] {
  if (!servicePackages || !serviceId || !isPurchaseCardTag(tag)) return [];
  const allowed = new Set(packageChoices(packages, tag).map(p => p.id));
  return [...new Set(servicePackages.filter(l => l.serviceId === serviceId && allowed.has(l.packageId)).map(l => l.packageId))];
}

/** Lead time sugerido ao escolher o pacote: o da ligação do serviço com o pacote, senão o padrão do pacote.
 * `undefined` quando o pacote não está na lista. */
export function suggestedLeadTime(
  packageId: string,
  serviceId: string | undefined,
  packages: readonly PendingPackage[] | undefined,
  servicePackages: readonly PendingServicePackage[] | undefined,
): number | undefined {
  const pkg = packages?.find(p => p.id === packageId);
  if (!pkg) return undefined;
  const link = serviceId ? servicePackages?.find(l => l.serviceId === serviceId && l.packageId === packageId) : undefined;
  return link?.leadTimeDays ?? pkg.leadTimeDays;
}

const byPosition = (a: PendingCard, b: PendingCard) =>
  a.orderIndex - b.orderIndex || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** Os cards de cada coluna, na ordem do quadro. */
export function cardsByStatus(cards: readonly PendingCard[]): Record<PendingStatus, PendingCard[]> {
  const columns = Object.fromEntries(PENDING_STATUSES.map(status => [status, [] as PendingCard[]])) as Record<PendingStatus, PendingCard[]>;
  for (const card of cards) columns[card.status]?.push(card);
  for (const status of PENDING_STATUSES) columns[status].sort(byPosition);
  return columns;
}

/** As origens que o filtro do quadro oferece (16/11/2026): "Restrição de vagão (antiga)" só entra quando há
 * algum card com ela — são cópias feitas uma única vez pela migração 0043, e a maioria das obras não tem
 * nenhuma. As demais aparecem sempre. */
export const filterOrigins = (cards: readonly Pick<PendingCard, 'origin'>[]): PendingOrigin[] =>
  PENDING_ORIGINS.filter(origin => origin !== 'restricao' || cards.some(card => card.origin === 'restricao'));

/** "Médio prazo · Forro de gesso 5º pav." nos cards ligados a tarefa ou serviço; nos demais, só a origem.
 * O card nascido de uma linha do Gantt de legalização (19/11/2026) é gravado com a origem das tarefas
 * (`medio_prazo`), mas aparece como "Gantt de legalização · Habite-se": é da aba 1.1, não do plano do mês. */
export function originLabel(card: Pick<PendingCard, 'origin' | 'sourceLabel' | 'sourceLegalization'>): string {
  const linked = card.origin === 'medio_prazo' || card.origin === 'longo_prazo';
  const origin = card.origin === 'medio_prazo' && card.sourceLegalization ? 'Gantt de legalização' : PENDING_ORIGIN_LABELS[card.origin];
  return linked && card.sourceLabel ? `${origin} · ${card.sourceLabel}` : origin;
}
/** A entrega acompanha a tarefa ou o serviço de origem (regras 4 e 5): não é digitada. */
export const isLinked = (card: Pick<PendingCard, 'origin'>) => card.origin === 'medio_prazo' || card.origin === 'longo_prazo';
export const dueDateEditable = (card: Pick<PendingCard, 'origin'>) => !isLinked(card);

/** Regra 10: exclui quem criou o card ou o admin. O servidor confere de novo. */
export const canDeleteCard = (card: Pick<PendingCard, 'createdBy'>, actorId: string, admin: boolean) => admin || card.createdBy === actorId;

// ─── Sinal de prazo (regra 3) ───────────────────────────────────────────────────────────────────

export interface SignalChip {
  signal: PendingSignal;
  text: string;
}
/** O texto do chip de prazo. A cor só reforça: o texto sempre diz o que é. Os dias são úteis, como
 * todo prazo do quadro. */
export function signalChip(card: Pick<PendingCard, 'status' | 'dueDate' | 'leadTimeDays' | 'closedAt'>, today: LocalDate): SignalChip {
  const signal = pendingSignal(card, today);
  if (signal === 'closed') {
    const word = card.status === 'cancelled' ? 'Cancelada' : 'Concluída';
    const day = card.closedAt ? stampDay(card.closedAt) : '';
    return { signal, text: day ? `${word} em ${day}` : word };
  }
  if (signal === 'late') {
    if (card.dueDate < today) {
      // Entrega num sábado conferida no domingo dá zero dia útil: ainda assim está atrasada.
      const days = Math.max(1, workdaysUntil(card.dueDate, today));
      return { signal, text: `Atrasada ${plural(days, 'dia útil', 'dias úteis')}` };
    }
    return { signal, text: `Devia ter começado em ${dayMonth(startBy(card))}` };
  }
  if (card.status === 'todo') return { signal, text: `Começar até ${dayMonth(startBy(card))}` };
  const days = workdaysUntil(today, card.dueDate);
  return { signal, text: days === 0 ? 'Entrega hoje' : `Faltam ${plural(days, 'dia útil', 'dias úteis')}` };
}

/** Os três contadores acima do quadro: só os cards abertos. */
export function summarizeSignals(cards: readonly PendingCard[], today: LocalDate): { late: number; soon: number; ok: number } {
  const out = { late: 0, soon: 0, ok: 0 };
  for (const card of cards) {
    if (isClosed(card.status)) continue;
    const signal = pendingSignal(card, today);
    if (signal !== 'closed') out[signal] += 1;
  }
  return out;
}

/** "Entrega 02/12 · 20 d" do rodapé do card. */
export const dueLabel = (card: Pick<PendingCard, 'dueDate' | 'leadTimeDays'>) =>
  `Entrega ${dayMonth(card.dueDate)} · ${card.leadTimeDays} d`;

// ─── Checklists e conversa ──────────────────────────────────────────────────────────────────────

/** Itens ainda sem marcar: concluir o card com algum aberto pede confirmação (regra 8). */
export function openItemCount(items: readonly PendingChecklistItem[], cardId: string): number {
  const { done, total } = checklistProgress(items, cardId);
  return total - done;
}
export const progressPercent = (done: number, total: number) => (total > 0 ? Math.round((done / total) * 100) : 0);

const byCreated = (a: { createdAt: string; id: string }, b: { createdAt: string; id: string }) =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
/** A conversa do card, em ordem cronológica (mensagens e linhas do sistema juntas). */
export const messagesOf = (messages: readonly PendingMessage[], cardId: string) =>
  messages.filter(m => m.cardId === cardId).sort(byCreated);
/** O número ao lado do balão no card: só o que alguém escreveu, sem o histórico do sistema. */
export const messageCount = (messages: readonly PendingMessage[], cardId: string) =>
  messages.filter(m => m.cardId === cardId && m.kind === 'message').length;

// ─── Pessoas ────────────────────────────────────────────────────────────────────────────────────

/** Duas letras para o avatar: a primeira do nome e a primeira do último sobrenome. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : (words[0][1] ?? '');
  return (first + last).toLocaleUpperCase('pt-BR');
}
export const personName = (people: readonly PendingPerson[], id: string, fallback = 'Pessoa sem acesso à obra') =>
  people.find(p => p.id === id)?.name ?? fallback;
export const sortPeople = (people: readonly PendingPerson[]) => [...people].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

// ─── Menções (regra 6) ──────────────────────────────────────────────────────────────────────────

/** Sem acento e em minúsculas, para o filtro do @ achar "João" digitando "joa". */
const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');
const isWordChar = (char: string | undefined) => !!char && /[\p{L}\p{N}_]/u.test(char);
/** O maior nome completo do sistema cabe com folga; passou disso, o @ já não é uma menção em digitação. */
const MAX_QUERY = 60;

/** O @ que está sendo digitado na posição do cursor: onde começa e o que já foi escrito depois dele.
 * Só vale o @ no começo do texto ou depois de espaço (um e-mail no meio da frase não abre a lista). */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | undefined {
  const before = text.slice(0, caret);
  const start = before.lastIndexOf('@');
  if (start < 0) return undefined;
  if (start > 0 && !/\s/.test(before[start - 1])) return undefined;
  const query = before.slice(start + 1);
  if (query.length > MAX_QUERY || /[\n@]/.test(query)) return undefined;
  return { start, query };
}

/** Quem a lista do @ mostra: o que foi digitado começa o nome ou algum dos sobrenomes. Quem começa pelo
 * primeiro nome vem antes. */
export function matchPeople(people: readonly PendingPerson[], query: string, limit = 6): PendingPerson[] {
  const needle = fold(query.trimStart());
  const ranked = sortPeople(people).flatMap(person => {
    const name = fold(person.name);
    if (!needle || name.startsWith(needle)) return [{ person, rank: 0 }];
    const inWord = name.split(/\s+/).some((_, index, words) => words.slice(index).join(' ').startsWith(needle));
    return inWord ? [{ person, rank: 1 }] : [];
  });
  return ranked
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(r => r.person);
}

/** Troca o "@que" em digitação por "@Nome Completo " e devolve onde o cursor fica. */
export function applyMention(text: string, start: number, caret: number, person: PendingPerson): { text: string; caret: number } {
  const inserted = `@${person.name} `;
  const rest = text.slice(caret).replace(/^ /, '');
  return { text: text.slice(0, start) + inserted + rest, caret: start + inserted.length };
}

export interface BodySegment {
  text: string;
  /** Id da pessoa marcada, quando o trecho é uma menção. */
  personId?: string;
}
/** Quebra o texto nas menções "@Nome Completo" de `people`. Vale o nome mais longo que casa (para
 * "@Ana Lima Souza" não virar "@Ana Lima" + " Souza") e o nome precisa terminar ali. */
export function splitMentions(body: string, people: readonly PendingPerson[]): BodySegment[] {
  const candidates = [...people].filter(p => p.name.trim()).sort((a, b) => b.name.length - a.name.length);
  const segments: BodySegment[] = [];
  let plain = '';
  let index = 0;
  while (index < body.length) {
    if (body[index] === '@' && (index === 0 || !isWordChar(body[index - 1]))) {
      const person = candidates.find(p => body.startsWith(p.name, index + 1) && !isWordChar(body[index + 1 + p.name.length]));
      if (person) {
        if (plain) segments.push({ text: plain });
        plain = '';
        segments.push({ text: `@${person.name}`, personId: person.id });
        index += 1 + person.name.length;
        continue;
      }
    }
    plain += body[index];
    index += 1;
  }
  if (plain) segments.push({ text: plain });
  return segments;
}

/** Ids de quem foi marcado no texto, sem repetir, na ordem em que aparecem. */
export function extractMentions(body: string, people: readonly PendingPerson[]): string[] {
  const ids: string[] = [];
  for (const segment of splitMentions(body, people)) if (segment.personId && !ids.includes(segment.personId)) ids.push(segment.personId);
  return ids;
}

// ─── Movimento otimista (regra 2) ───────────────────────────────────────────────────────────────

export interface MoveTarget {
  status: PendingStatus;
  /** O card que fica logo abaixo; ausente = fim da coluna. */
  beforeCardId?: string;
}

/** O card já está nessa posição: soltar ali não é um movimento. */
export function isSamePlace(cards: readonly PendingCard[], cardId: string, target: MoveTarget): boolean {
  const card = cards.find(c => c.id === cardId);
  if (!card || card.status !== target.status) return false;
  if (target.beforeCardId === cardId) return true;
  const column = cardsByStatus(cards)[card.status];
  const next = column[column.findIndex(c => c.id === cardId) + 1];
  return next?.id === target.beforeCardId;
}

/** Como o quadro fica depois do movimento, antes de o servidor responder: o card troca de coluna, entra
 * acima de `beforeCardId` (ou no fim) e a coluna de destino é renumerada. O motivo acompanha só as
 * colunas que o pedem. */
export function applyMove(cards: readonly PendingCard[], cardId: string, target: MoveTarget, reason?: string): PendingCard[] {
  const card = cards.find(c => c.id === cardId);
  if (!card) return [...cards];
  const moved: PendingCard = { ...card, status: target.status, statusReason: reason?.trim() || undefined };
  const column = cardsByStatus(cards.filter(c => c.id !== cardId))[target.status];
  const at = target.beforeCardId ? column.findIndex(c => c.id === target.beforeCardId) : -1;
  if (at < 0) column.push(moved);
  else column.splice(at, 0, moved);
  const order = new Map(column.map((c, index) => [c.id, index]));
  return cards.map(c => {
    const orderIndex = order.get(c.id);
    if (orderIndex === undefined) return c;
    return c.id === cardId ? { ...moved, orderIndex } : { ...c, orderIndex };
  });
}

/** Marca ou desmarca um item antes de o servidor responder. */
export function applyItemDone(data: PendingData, itemId: string, done: boolean): PendingData {
  return { ...data, items: data.items.map(item => (item.id === itemId ? { ...item, done } : item)) };
}
