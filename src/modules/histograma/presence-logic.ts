import { addDays, cleanHeadcountName, headcountKey, isIsoDate } from '@/domain/headcount';
import {
  isAtr,
  HAND,
  MARK_EMOJI,
  MARK_LABEL,
  PRESENCE_LIMITS,
  avulsoEntry,
  brDate,
  brasiliaTime,
  entryFromWorker,
  looseKey,
  refreshFromPortal,
  type PortalWorker,
  type PresenceCopy,
  type PresenceEntry,
  type PresenceFlag,
  type PresenceGroupPost,
  type PresenceList,
  type PresenceMark,
  type PresenceShift,
} from '@/domain/presence';

/** Contas da tela da lista de presença (03/12/2026, Histograma 2.2 → "Lista de presença"). As regras da lista
 * (marca, mensagem, totais, releitura do portal) estão em `src/domain/presence.ts`; aqui ficam só os gestos da
 * tela sobre o rascunho (marcar, repetir, avulso, trocar à mão) e os textos do histórico, puros para os testes. */

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

/** "07:53" no fuso de Brasília; vazio se a hora não vier. */
export function timeOf(iso: string | null | undefined): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return '';
  return brasiliaTime(iso);
}

/** "Silvio Souza" → "Silvio". */
export const firstName = (name: string) => cleanHeadcountName(name).split(' ')[0] ?? '';

/** O dia escolhido no calendário, sem futuro: data inválida ou depois de hoje vira hoje. */
export const clampDay = (value: string, today: string) => (isIsoDate(value) && value <= today ? value : today);

// ─── Funcionários do portal (coluna da esquerda) ────────────────────────────────

/** Ordem das empresas: ATR primeiro, as outras em ordem alfabética. */
const companyOrder = (a: string, b: string) => Number(isAtr(b)) - Number(isAtr(a)) || collator.compare(a, b);

/** A busca da coluna: cada palavra digitada precisa aparecer no nome, na empresa (a do histograma ou a razão social
 * do portal) ou na função, sem acento nem caixa. */
export function matchesWorker(worker: PortalWorker, query: string): boolean {
  const words = looseKey(query).split(' ').filter(Boolean);
  if (!words.length) return true;
  const haystack = looseKey(`${worker.name} ${worker.company} ${worker.portalCompany} ${worker.role}`);
  return words.every(word => haystack.includes(word));
}

/** Os funcionários que a coluna mostra: busca, empresa escolhida no chip e ordem por empresa e nome. */
export function filterWorkers(workers: readonly PortalWorker[], query: string, company: string | null): PortalWorker[] {
  const key = company ? headcountKey(company) : null;
  return workers
    .filter(worker => (!key || headcountKey(worker.company) === key) && matchesWorker(worker, query))
    .sort((a, b) => companyOrder(a.company, b.company) || collator.compare(a.name, b.name));
}

/** Os chips de empresa, com quantas pessoas cada uma tem no portal. */
export function workerCompanies(workers: readonly PortalWorker[]): { company: string; count: number }[] {
  const groups = new Map<string, { company: string; count: number }>();
  for (const worker of workers) {
    const key = headcountKey(worker.company);
    const group = groups.get(key) ?? { company: worker.company, count: 0 };
    group.count += 1;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => companyOrder(a.company, b.company));
}

export interface MarkCounts {
  liberado: number;
  ressalva: number;
  bloqueado: number;
  falta_integracao: number;
}
/** A marca de hoje dos funcionários do portal ("hoje ✅ 61 ⭕ 1 ❌ 72 🟡 28"). Sem cadastro conta como ❌. */
export function workerCounts(workers: readonly { mark: PresenceMark }[]): MarkCounts {
  const counts: MarkCounts = { liberado: 0, ressalva: 0, bloqueado: 0, falta_integracao: 0 };
  for (const { mark } of workers) counts[mark === 'sem_cadastro' ? 'bloqueado' : mark] += 1;
  return counts;
}

// ─── Gestos sobre o rascunho ────────────────────────────────────────────────────

/** Marcar ou desmarcar uma pessoa do portal: põe na lista com a última função dela (regra 4) ou tira. */
export function toggleWorker(entries: readonly PresenceEntry[], worker: PortalWorker, lastRoles: Record<string, string>): PresenceEntry[] {
  if (entries.some(entry => entry.workerId === worker.id)) return entries.filter(entry => entry.workerId !== worker.id);
  if (entries.length >= PRESENCE_LIMITS.entries) return [...entries];
  return [...entries, entryFromWorker(worker, lastRoles[worker.id])];
}

/** "Repetir a lista de ontem": põe de uma vez quem estava na lista anterior e ainda não está nesta. As pessoas do
 * portal saem com a marca da leitura atual (quem saiu do portal vira sem cadastro); os avulsos ficam como estavam.
 * A marca à mão não passa de uma lista para outra: o motivo vale para aquele turno. */
export function repeatEntries(
  current: readonly PresenceEntry[],
  previous: readonly PresenceEntry[],
  workers: readonly PortalWorker[] | null,
): { entries: PresenceEntry[]; added: number } {
  const refreshed = workers ? refreshFromPortal(previous, workers) : previous;
  const have = new Set(current.map(entry => entry.key));
  const fresh = refreshed.filter(entry => !have.has(entry.key)).map(entry => ({ ...entry, manual: null }));
  const entries = [...current, ...fresh].slice(0, PRESENCE_LIMITS.entries);
  return { entries, added: entries.length - current.length };
}

/** O texto do botão de repetir: "da manhã" (a tarde repete a manhã do mesmo dia), "de ontem" ou o dia. */
export function repeatLabel(previous: { day: string; shift: PresenceShift }, day: string): string {
  if (previous.day === day) return 'Repetir a lista da manhã';
  if (previous.day === addDays(day, -1)) return 'Repetir a lista de ontem';
  return `Repetir a lista de ${brDate(previous.day).slice(0, 5)}`;
}

export const removeEntry = (entries: readonly PresenceEntry[], key: string) => entries.filter(entry => entry.key !== key);

export const setEntryRole = (entries: readonly PresenceEntry[], key: string, role: string) =>
  entries.map(entry => (entry.key === key ? { ...entry, role: role.slice(0, PRESENCE_LIMITS.role) } : entry));

/** Troca a marca à mão (regra 7). Autor e hora o servidor preenche; escolher a própria marca do portal desfaz a troca. */
export function setManualMark(entries: readonly PresenceEntry[], key: string, mark: PresenceMark, reason: string): PresenceEntry[] {
  return entries.map(entry => {
    if (entry.key !== key) return entry;
    if (mark === entry.portalMark) return { ...entry, manual: null };
    return { ...entry, manual: { mark, reason: cleanHeadcountName(reason).slice(0, PRESENCE_LIMITS.reason), by: '', byName: '', at: '' } };
  });
}

export const clearManualMark = (entries: readonly PresenceEntry[], key: string) =>
  entries.map(entry => (entry.key === key ? { ...entry, manual: null } : entry));

export interface AvulsoInput {
  name: string;
  company: string;
  role: string;
}

/** A pessoa já está na lista com o mesmo nome e a mesma empresa? */
export function duplicateEntry(entries: readonly PresenceEntry[], input: Pick<AvulsoInput, 'name' | 'company'>): PresenceEntry | undefined {
  const name = looseKey(input.name);
  const company = headcountKey(input.company);
  if (!name) return undefined;
  return entries.find(entry => looseKey(entry.name) === name && (!company || headcountKey(entry.company) === company));
}

/** Funcionários do portal com o mesmo nome digitado no avulso: é melhor marcar do portal, que traz a marca. */
export function portalNamesakes(workers: readonly PortalWorker[], name: string): PortalWorker[] {
  const key = looseKey(name);
  return key.length < 3 ? [] : workers.filter(worker => looseKey(worker.name) === key);
}

export function addAvulso(entries: readonly PresenceEntry[], input: AvulsoInput, id: string): PresenceEntry[] {
  if (entries.length >= PRESENCE_LIMITS.entries) return [...entries];
  return [
    ...entries,
    avulsoEntry({
      id,
      name: input.name.slice(0, PRESENCE_LIMITS.name),
      company: input.company.slice(0, PRESENCE_LIMITS.company),
      role: input.role.slice(0, PRESENCE_LIMITS.role),
    }),
  ];
}

/** As sugestões das listas (empresa, função): uma grafia por nome, em ordem alfabética. */
export function optionList(...lists: readonly (readonly string[])[]): string[] {
  const unique = new Map<string, string>();
  for (const name of lists.flat()) {
    const clean = cleanHeadcountName(name);
    const key = headcountKey(clean);
    if (key && !unique.has(key)) unique.set(key, clean);
  }
  return [...unique.values()].sort(collator.compare);
}

// ─── Linha da lista ─────────────────────────────────────────────────────────────

/** "✅ 27 · ⭕ 2 · ❌ 8 · 🟡 4 · ✋ 1". Sem os zeros, para o cabeçalho de cada empresa. */
export function marksSummary(totals: MarkCounts & { manual?: number }, withZeros = true): string {
  const parts = (
    [
      [MARK_EMOJI.liberado, totals.liberado],
      [MARK_EMOJI.ressalva, totals.ressalva],
      [MARK_EMOJI.bloqueado, totals.bloqueado],
      [MARK_EMOJI.falta_integracao, totals.falta_integracao],
    ] as const
  )
    .filter(([, count]) => withZeros || count > 0)
    .map(([emoji, count]) => `${emoji} ${count}`);
  if (totals.manual) parts.push(`${HAND} ${totals.manual}`);
  return parts.join(' · ');
}

/** O texto sob o nome: a troca à mão ("Silvio: “certificado entregue”. Portal: ❌ motivo") ou o motivo do portal. */
export function entryNote(
  entry: PresenceEntry,
): { manual: { author: string; reason: string; portal: string } } | { reason: string } | null {
  if (entry.manual)
    return {
      manual: {
        author: firstName(entry.manual.byName) || 'Você',
        reason: entry.manual.reason,
        portal: `${MARK_EMOJI[entry.portalMark]} ${entry.portalReason || MARK_LABEL[entry.portalMark]}`,
      },
    };
  if (entry.portalMark !== 'liberado' && entry.portalReason) return { reason: entry.portalReason };
  return null;
}

/** Mudou depois da última cópia? Então falta copiar de novo (sai como "corrigida", regra 10). A cópia também grava a
 * lista; a folga de dois segundos evita acusar a própria cópia. A tela soma o que mudou depois da cópia nela mesma. */
export function changedAfterCopy(list: Pick<PresenceList, 'updatedAt' | 'copies'> | null): boolean {
  const last = list?.copies.at(-1);
  if (!list || !last) return false;
  return Date.parse(list.updatedAt) - Date.parse(last.at) > 2000;
}

// ─── Histórico ──────────────────────────────────────────────────────────────────

export type PresenceEvent = { kind: 'copy'; at: string; copy: PresenceCopy } | { kind: 'post'; at: string; post: PresenceGroupPost };

/** As cópias e as listas vistas no grupo, em ordem de hora. */
export function presenceTimeline(list: Pick<PresenceList, 'copies' | 'groupPosts'> | null): PresenceEvent[] {
  if (!list) return [];
  const events: PresenceEvent[] = [
    ...list.copies.map(copy => ({ kind: 'copy' as const, at: copy.at, copy })),
    ...list.groupPosts.map(post => ({ kind: 'post' as const, at: post.postedAt, post })),
  ];
  return events.sort((a, b) => a.at.localeCompare(b.at));
}

/** "Copiada às 07:53 por Silvio · corrigida · e-mail enviado". */
export function copyLine(copy: PresenceCopy): string {
  const parts = [`Copiada às ${timeOf(copy.at)} por ${firstName(copy.byName) || 'alguém'}`];
  if (copy.corrected) parts.push('corrigida');
  if (copy.emailed > 0) parts.push('e-mail enviado');
  return parts.join(' · ');
}

/** "Vista no grupo às 08:05 (Tito) · com código · 2 a conferir". */
export function postLine(post: PresenceGroupPost): string {
  const parts = [`Vista no grupo às ${timeOf(post.postedAt)}${post.author ? ` (${post.author})` : ''}`];
  parts.push(post.withCode ? 'com código' : 'sem código');
  parts.push(post.flags.length ? `${post.flags.length} a conferir` : 'nada a conferir');
  if (post.emailed > 0) parts.push('e-mail enviado');
  return parts.join(' · ');
}

/** Uma pessoa a conferir: a marca mostrada (no grupo ou à mão) e a que vale. */
export function flagLine(flag: PresenceFlag): { who: string; shown: string; expected: string; note: string } {
  const where = flag.origin === 'grupo' ? 'no grupo' : 'na lista';
  const expected =
    flag.expectedMark === null
      ? flag.kind === 'ambiguo'
        ? 'mais de uma pessoa com esse nome'
        : 'não achado no portal'
      : `${MARK_EMOJI[flag.expectedMark]} ${flag.expectedReason || MARK_LABEL[flag.expectedMark]}`;
  return {
    who: [flag.name, flag.company].filter(Boolean).join(' · '),
    shown: `${where} ${MARK_EMOJI[flag.shownMark]}${flag.origin === 'tela' ? ` ${HAND}` : ''}`,
    expected,
    note: flag.note,
  };
}
