import type { LocalDate } from '@/domain/entities';
import { headcountKey, isOwnCompany } from '@/domain/headcount';
import {
  entryMark,
  isCleared,
  looseKey,
  MARK_EMOJI,
  MARK_LABEL,
  SHIFT_LABEL,
  type PresenceEntry,
  type PresenceFlag,
  type PresenceMark,
  type PresenceShift,
} from '@/domain/presence';
import { localDay, workdayCoverage } from './extras/blocks';
import type { ExtrasRange, WorkdayCoverage } from './extras/types';
import type { PortfolioWork } from './portfolio/types';

/** Lista de presença (Histograma 2.2, 03/12/2026) nos dashboards, no PDF e na Claudia, pela premissa do usuário de
 * 01/12/2026 ("adicione ao dashboard geral TODOS os campos que existam"). As contas puras ficam aqui: o bloco de uma
 * obra no período (`buildPresenceBlock`, que o servidor monta para `GET /api/dashboard/extras`), a soma das obras no
 * Dashboard geral (`presencePortfolioOf`) e os textos que a tela, o PDF e a Claudia compartilham. Sem React e sem
 * Supabase.
 *
 * Regras (decididas em 03/12/2026, a partir de `src/domain/presence.ts` e da migração 0066):
 * 1. Vale a ÚLTIMA cópia de cada lista, que é a mensagem que foi para o grupo; lista nunca copiada é rascunho e fica
 *    fora das contas ("rascunhos não copiados", com dia e turno).
 * 2. Presentes por dia: a lista copiada da manhã ou, sem ela, a da tarde (a mesma regra que preenche o histograma).
 *    As marcas por dia e por empresa contam essa lista; as pessoas somam "pessoas-dia".
 * 3. ❌ junta bloqueado e sem cadastro no portal, como na mensagem (`presenceTotals`).
 * 4. "Trabalhou bloqueado" = pessoa com ❌ ou 🟡 em qualquer lista copiada do período (manhã ou tarde), com os dias e
 *    os motivos (o da marca à mão, ou o do portal).
 * 5. Marcas trocadas à mão: cada pessoa, dia e troca uma vez (a mesma troca na manhã e na tarde vira uma linha com os
 *    dois turnos), com quem marcou e o motivo; "liberou" = de ❌/🟡 para ✅/⭕, o caso que manda e-mail.
 * 6. Listas vistas no grupo: as que a VM leu no WhatsApp com data no período; "com código" = gerada pelo Obra 360 (o
 *    rodapé "MZN-0312-M"), "sem código" = digitada à mão; as pessoas a conferir são as `flags` da conferência. Lista
 *    ainda não conferida pelo agendador conta como "aguardando conferência".
 * 7. E-mails: os que as cópias da lista e as listas do grupo puseram na fila, no período.
 * 8. Dias sem lista: os dias úteis (segunda a sexta, fora feriado nacional, até ontem) sem nenhuma lista copiada.
 * Nenhum CPF: os dados não têm. Os nomes só chegam a quem tem o histograma (a célula da rota segue a seção). */

// ─── Leitura (o que o repositório entrega) ──────────────────────────────────────────────────────────

/** Uma lista do período como o repositório a lê: as cópias (da mais antiga para a mais nova; vazia = rascunho) e as
 * pessoas da última cópia. */
export interface PresenceSourceList {
  id: string;
  day: LocalDate;
  shift: PresenceShift;
  copies: { copiedAt: string; emailed: number; corrected: boolean }[];
  /** As pessoas da última cópia; ausente sem cópia. */
  entries?: PresenceEntry[];
}
/** Uma lista vista no grupo do WhatsApp. `checked` = o agendador já conferiu (`processed_at`); antes disso, sem
 * código nem flags. */
export interface PresenceSourcePost {
  postedAt: string;
  author: string;
  checked: boolean;
  /** `null` = ainda não conferida. */
  withCode: boolean | null;
  flags: PresenceFlag[];
  note?: string;
  emailed: number;
}
export interface PresenceSource {
  lists: PresenceSourceList[];
  posts: PresenceSourcePost[];
  /** Último dia com lista copiada até o fim do período (`null` = nenhum). */
  lastDay: LocalDate | null;
}

// ─── O bloco de uma obra ────────────────────────────────────────────────────────────────────────────

export const PRESENCE_MARK_KEYS = ['liberado', 'ressalva', 'bloqueado', 'falta_integracao'] as const;
export type PresenceMarkKey = (typeof PRESENCE_MARK_KEYS)[number];
/** ✅ ⭕ ❌ 🟡; ❌ inclui o sem cadastro. */
export type PresenceMarkCounts = Record<PresenceMarkKey, number>;
export const PRESENCE_MARK_SHORT: Record<PresenceMarkKey, string> = {
  liberado: 'Liberado',
  ressalva: 'Com ressalva',
  bloqueado: 'Bloqueado ou sem cadastro',
  falta_integracao: 'Falta integração',
};

/** Um dia com lista copiada. */
export interface PresenceDay {
  day: LocalDate;
  /** Os turnos com lista copiada no dia. */
  shifts: PresenceShift[];
  /** O turno que vale: a manhã, ou a tarde sem a manhã. */
  shift: PresenceShift;
  present: number;
  marks: PresenceMarkCounts;
  /** Pessoas com a marca trocada à mão nessa lista. */
  manual: number;
}
/** Uma empresa nas listas que valem de cada dia. */
export interface PresenceCompany {
  key: string;
  name: string;
  /** ATR ou Takt (mão de obra própria). */
  own: boolean;
  personDays: number;
  /** Dias com a empresa na lista. */
  days: number;
  marks: PresenceMarkCounts;
}
/** Quem trabalhou bloqueado (❌ ou 🟡 numa lista copiada). */
export interface PresencePerson {
  key: string;
  name: string;
  company: string;
  role: string;
  /** Os dias, em ordem, e em quantas listas (manhã e tarde contam à parte). */
  days: LocalDate[];
  lists: number;
  marks: PresenceMark[];
  reasons: string[];
}
/** Uma marca trocada à mão. */
export interface PresenceManualMark {
  day: LocalDate;
  shifts: PresenceShift[];
  name: string;
  company: string;
  /** A marca do portal e a marca à mão. */
  from: PresenceMark;
  to: PresenceMark;
  reason: string;
  /** Quem marcou (o almoxarife). */
  byName: string;
  /** Liberou quem o portal não libera (o caso que manda e-mail). */
  cleared: boolean;
}
/** As marcas à mão de um almoxarife. */
export interface PresenceAuthor {
  name: string;
  marks: number;
  cleared: number;
  days: number;
}
/** Uma pessoa a conferir numa lista vista no grupo. */
export interface PresencePostFlag {
  name: string;
  company: string;
  kind: PresenceFlag['kind'];
  expectedMark: PresenceMark | null;
  shownMark: PresenceMark;
  note: string;
}
export interface PresencePost {
  postedAt: string;
  day: LocalDate;
  author: string;
  checked: boolean;
  withCode: boolean | null;
  flags: PresencePostFlag[];
  note?: string;
  emailed: number;
}
export interface PresencePostTotals {
  total: number;
  /** Conferidas pelo agendador e as que aguardam. */
  checked: number;
  pending: number;
  withCode: number;
  withoutCode: number;
  /** Listas com alguém a conferir e as pessoas a conferir. */
  withFlags: number;
  flags: number;
  emailed: number;
}

/** Lista de presença de uma obra no período (célula `presence` de `GET /api/dashboard/extras`). */
export interface PresenceBlock {
  /** Listas copiadas com dia no período, por turno; cópias (contando as corrigidas) e listas copiadas mais de uma vez. */
  lists: number;
  byShift: Record<PresenceShift, number>;
  copies: number;
  corrected: number;
  /** Rascunhos nunca copiados, fora das contas. */
  drafts: { day: LocalDate; shift: PresenceShift }[];
  /** Dias úteis com lista copiada (manhã ou tarde) sobre os esperados; `missing` = dias sem lista. */
  coverage: WorkdayCoverage;
  lastDay?: LocalDate;
  /** Todos os dias com lista copiada, em ordem. */
  days: PresenceDay[];
  personDays: number;
  /** Pessoas por dia com lista e o maior dia. */
  dailyAverage: number;
  peak: number;
  peakDay?: LocalDate;
  /** Pessoas-dia por marca (somam `personDays`). */
  marks: PresenceMarkCounts;
  /** TODAS as empresas, da que tem mais pessoas-dia para a que tem menos. */
  companies: PresenceCompany[];
  /** TODAS as pessoas que trabalharam com ❌ ou 🟡, das com mais dias para as com menos. */
  blocked: PresencePerson[];
  /** TODAS as marcas trocadas à mão, por dia. */
  manual: PresenceManualMark[];
  authors: PresenceAuthor[];
  /** TODAS as listas vistas no grupo, por hora. */
  posts: PresencePost[];
  postTotals: PresencePostTotals;
  emails: { copies: number; posts: number; total: number };
}

const zeroMarks = (): PresenceMarkCounts => ({ liberado: 0, ressalva: 0, bloqueado: 0, falta_integracao: 0 });
/** A coluna de uma marca: ❌ junta bloqueado e sem cadastro. */
export const markKey = (mark: PresenceMark): PresenceMarkKey => (mark === 'sem_cadastro' ? 'bloqueado' : mark);
const isBlockedMark = (mark: PresenceMark) => mark === 'bloqueado' || mark === 'sem_cadastro' || mark === 'falta_integracao';
const SHIFT_ORDER: Record<PresenceShift, number> = { manha: 0, tarde: 1 };
const byShift = (a: PresenceShift, b: PresenceShift) => SHIFT_ORDER[a] - SHIFT_ORDER[b];
const inRange = (day: string | undefined, range: Pick<ExtrasRange, 'start' | 'end'>) => !!day && day >= range.start && day <= range.end;
const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const byText = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' });
/** A mesma pessoa em listas diferentes: o id do portal, ou o nome (o avulso ganha uma chave nova a cada lista). */
const personKey = (entry: PresenceEntry) => (entry.workerId ? `p:${entry.workerId}` : `n:${looseKey(entry.name)}`);
const companyName = (entry: PresenceEntry) => clean(entry.company) || 'Sem empresa';
export const isOwnPresenceCompany = (name: string) => isOwnCompany(name) || /^atr\b/.test(looseKey(name));
const entriesOf = (list: PresenceSourceList) => list.entries ?? [];

export function buildPresenceBlock(source: PresenceSource, range: ExtrasRange): PresenceBlock | undefined {
  const lists = source.lists.filter(list => inRange(list.day, range));
  const posts = source.posts.map(post => ({ post, day: localDay(post.postedAt) })).filter(item => inRange(item.day, range));
  const copied = lists
    .filter(list => list.copies.length > 0)
    .sort((a, b) => (a.day === b.day ? byShift(a.shift, b.shift) : a.day < b.day ? -1 : 1));
  const lastInRange = copied.at(-1)?.day;
  const lastDay = [source.lastDay ?? undefined, lastInRange]
    .filter((day): day is string => !!day && day <= range.end)
    .sort()
    .at(-1);
  if (!lists.length && !posts.length && !lastDay) return undefined;

  // Regra 2: a lista que vale em cada dia.
  const byDay = new Map<LocalDate, PresenceSourceList[]>();
  for (const list of copied) byDay.set(list.day, [...(byDay.get(list.day) ?? []), list]);
  const days: PresenceDay[] = [];
  const companies = new Map<string, PresenceCompany & { daySet: Set<LocalDate> }>();
  const marks = zeroMarks();
  for (const [day, own] of [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const valid = own.find(list => list.shift === 'manha') ?? own[0];
    const counts = zeroMarks();
    let manual = 0;
    for (const entry of entriesOf(valid)) {
      const key = markKey(entryMark(entry));
      counts[key] += 1;
      marks[key] += 1;
      if (entry.manual) manual += 1;
      const name = companyName(entry);
      const companyKey = headcountKey(name);
      let company = companies.get(companyKey);
      if (!company) {
        company = { key: companyKey, name, own: isOwnPresenceCompany(name), personDays: 0, days: 0, marks: zeroMarks(), daySet: new Set() };
        companies.set(companyKey, company);
      }
      company.personDays += 1;
      company.marks[key] += 1;
      company.daySet.add(day);
    }
    days.push({
      day,
      shifts: own.map(list => list.shift).sort(byShift),
      shift: valid.shift,
      present: entriesOf(valid).length,
      marks: counts,
      manual,
    });
  }
  const personDays = days.reduce((sum, day) => sum + day.present, 0);
  const peakDay = days.reduce<PresenceDay | undefined>((best, day) => (!best || day.present > best.present ? day : best), undefined);

  // Regras 4 e 5: todas as listas copiadas, manhã e tarde.
  const blocked = new Map<string, PresencePerson & { daySet: Set<LocalDate> }>();
  const manual = new Map<string, PresenceManualMark>();
  for (const list of copied)
    for (const entry of entriesOf(list)) {
      const mark = entryMark(entry);
      const key = personKey(entry);
      if (isBlockedMark(mark)) {
        let person = blocked.get(key);
        if (!person) {
          person = {
            key,
            name: entry.name,
            company: companyName(entry),
            role: clean(entry.role),
            days: [],
            lists: 0,
            marks: [],
            reasons: [],
            daySet: new Set(),
          };
          blocked.set(key, person);
        }
        // O nome, a empresa e a função mais recentes (as listas vêm em ordem de dia e turno).
        person.name = entry.name;
        person.company = companyName(entry);
        if (clean(entry.role)) person.role = clean(entry.role);
        person.lists += 1;
        person.daySet.add(list.day);
        if (!person.marks.includes(mark)) person.marks.push(mark);
        const reason = clean(entry.manual ? entry.manual.reason : entry.portalReason);
        if (reason && !person.reasons.some(other => looseKey(other) === looseKey(reason))) person.reasons.push(reason);
      }
      if (entry.manual) {
        const signature = `${list.day}|${key}|${entry.portalMark}|${entry.manual.mark}|${looseKey(entry.manual.reason)}`;
        const row = manual.get(signature);
        if (row) {
          if (!row.shifts.includes(list.shift)) row.shifts = [...row.shifts, list.shift].sort(byShift);
        } else
          manual.set(signature, {
            day: list.day,
            shifts: [list.shift],
            name: entry.name,
            company: companyName(entry),
            from: entry.portalMark,
            to: entry.manual.mark,
            reason: clean(entry.manual.reason),
            byName: clean(entry.manual.byName) || 'Sem nome',
            cleared: isCleared(entry.manual.mark) && !isCleared(entry.portalMark),
          });
      }
    }
  const manualRows = [...manual.values()].sort((a, b) => (a.day === b.day ? byText(a.name, b.name) : a.day < b.day ? -1 : 1));
  const authors = new Map<string, PresenceAuthor & { daySet: Set<LocalDate> }>();
  for (const row of manualRows) {
    const key = headcountKey(row.byName);
    const author = authors.get(key) ?? { name: row.byName, marks: 0, cleared: 0, days: 0, daySet: new Set<LocalDate>() };
    author.marks += 1;
    if (row.cleared) author.cleared += 1;
    author.daySet.add(row.day);
    authors.set(key, author);
  }

  // Regra 6: as listas do grupo.
  const postList: PresencePost[] = posts
    .map(({ post, day }) => ({
      postedAt: post.postedAt,
      day: day!,
      author: clean(post.author),
      checked: post.checked,
      withCode: post.checked ? post.withCode : null,
      flags: post.flags.map(flag => ({
        name: flag.name,
        company: clean(flag.company),
        kind: flag.kind,
        expectedMark: flag.expectedMark,
        shownMark: flag.shownMark,
        note: clean(flag.note),
      })),
      ...(post.note ? { note: clean(post.note) } : {}),
      emailed: post.emailed,
    }))
    .sort((a, b) => (a.postedAt < b.postedAt ? -1 : a.postedAt > b.postedAt ? 1 : 0));
  const postTotals: PresencePostTotals = {
    total: postList.length,
    checked: postList.filter(post => post.checked).length,
    pending: postList.filter(post => !post.checked).length,
    withCode: postList.filter(post => post.checked && post.withCode === true).length,
    withoutCode: postList.filter(post => post.checked && post.withCode === false).length,
    withFlags: postList.filter(post => post.flags.length > 0).length,
    flags: postList.reduce((sum, post) => sum + post.flags.length, 0),
    emailed: postList.reduce((sum, post) => sum + post.emailed, 0),
  };
  const copyEmails = copied.reduce((sum, list) => sum + list.copies.reduce((own, copy) => own + copy.emailed, 0), 0);

  return {
    lists: copied.length,
    byShift: { manha: copied.filter(list => list.shift === 'manha').length, tarde: copied.filter(list => list.shift === 'tarde').length },
    copies: copied.reduce((sum, list) => sum + list.copies.length, 0),
    corrected: copied.filter(list => list.copies.length > 1 || list.copies.some(copy => copy.corrected)).length,
    drafts: lists
      .filter(list => !list.copies.length)
      .map(list => ({ day: list.day, shift: list.shift }))
      .sort((a, b) => (a.day === b.day ? byShift(a.shift, b.shift) : a.day < b.day ? -1 : 1)),
    coverage: workdayCoverage(
      days.map(day => day.day),
      range,
    ),
    ...(lastDay ? { lastDay } : {}),
    days,
    personDays,
    dailyAverage: days.length ? personDays / days.length : 0,
    peak: peakDay?.present ?? 0,
    ...(peakDay && peakDay.present > 0 ? { peakDay: peakDay.day } : {}),
    marks,
    companies: [...companies.values()]
      .map(({ daySet, ...company }) => ({ ...company, days: daySet.size }))
      .sort((a, b) => b.personDays - a.personDays || byText(a.name, b.name)),
    blocked: [...blocked.values()]
      .map(({ daySet, ...person }) => ({ ...person, days: [...daySet].sort() }))
      .sort((a, b) => b.days.length - a.days.length || b.lists - a.lists || byText(a.name, b.name)),
    manual: manualRows,
    authors: [...authors.values()]
      .map(({ daySet, ...author }) => ({ ...author, days: daySet.size }))
      .sort((a, b) => b.marks - a.marks || byText(a.name, b.name)),
    posts: postList,
    postTotals,
    emails: { copies: copyEmails, posts: postTotals.emailed, total: copyEmails + postTotals.emailed },
  };
}

// ─── Somando as obras (Dashboard geral) ─────────────────────────────────────────────────────────────

export interface PortfolioPresence {
  /** Obras com o bloco no período. */
  works: number;
  lists: number;
  byShift: Record<PresenceShift, number>;
  copies: number;
  corrected: number;
  drafts: number;
  /** Dias úteis com lista sobre os esperados, somando as obras (Σ/Σ), e as obras sem nenhum dia faltando. */
  launched: number;
  expected: number;
  worksComplete: number;
  personDays: number;
  /** Soma das médias de pessoas por dia de cada obra. */
  dailyAverage: number;
  marks: PresenceMarkCounts;
  /** Pessoas que trabalharam bloqueadas, marcas à mão (e quantas liberaram) somando as obras. */
  blocked: number;
  manual: number;
  cleared: number;
  posts: PresencePostTotals;
  emails: { copies: number; posts: number; total: number };
  /** Presentes por dia, uma linha por dia com alguma lista, as obras lado a lado. */
  dayWorks: PortfolioWork[];
  days: { day: LocalDate; total: number; byWork: Record<string, { present: number; shift: PresenceShift; shifts: PresenceShift[] }> }[];
  /** TODAS as empresas, pareadas pelo nome sem acento nem caixa. */
  companies: (Omit<PresenceCompany, 'days'> & { byWork: { work: PortfolioWork; personDays: number; days: number }[] })[];
  /** TODAS as linhas de cada obra, com a obra. */
  blockedPeople: (PresencePerson & { work: PortfolioWork })[];
  manualMarks: (PresenceManualMark & { work: PortfolioWork })[];
  authors: (PresenceAuthor & { work: PortfolioWork })[];
  postList: (PresencePost & { work: PortfolioWork })[];
  draftList: { work: PortfolioWork; day: LocalDate; shift: PresenceShift }[];
}

const sum = <T>(items: readonly T[], value: (item: T) => number) => items.reduce((total, item) => total + value(item), 0);

export function presencePortfolioOf(rows: readonly { work: PortfolioWork; presence?: PresenceBlock }[]): PortfolioPresence {
  const items = rows.flatMap(row => (row.presence ? [{ work: row.work, block: row.presence }] : []));
  const blocks = items.map(item => item.block);
  const marks = zeroMarks();
  for (const block of blocks) for (const key of PRESENCE_MARK_KEYS) marks[key] += block.marks[key];
  const posts: PresencePostTotals = {
    total: sum(blocks, b => b.postTotals.total),
    checked: sum(blocks, b => b.postTotals.checked),
    pending: sum(blocks, b => b.postTotals.pending),
    withCode: sum(blocks, b => b.postTotals.withCode),
    withoutCode: sum(blocks, b => b.postTotals.withoutCode),
    withFlags: sum(blocks, b => b.postTotals.withFlags),
    flags: sum(blocks, b => b.postTotals.flags),
    emailed: sum(blocks, b => b.postTotals.emailed),
  };
  const dayMap = new Map<LocalDate, PortfolioPresence['days'][number]>();
  const dayWorks: PortfolioWork[] = [];
  const companies = new Map<string, PortfolioPresence['companies'][number]>();
  for (const { work, block } of items) {
    if (block.days.length) dayWorks.push(work);
    for (const day of block.days) {
      const row = dayMap.get(day.day) ?? { day: day.day, total: 0, byWork: {} };
      row.byWork[work.id] = { present: day.present, shift: day.shift, shifts: day.shifts };
      row.total += day.present;
      dayMap.set(day.day, row);
    }
    for (const company of block.companies) {
      const entry = companies.get(company.key) ?? {
        key: company.key,
        name: company.name,
        own: company.own,
        personDays: 0,
        marks: zeroMarks(),
        byWork: [],
      };
      entry.personDays += company.personDays;
      for (const key of PRESENCE_MARK_KEYS) entry.marks[key] += company.marks[key];
      entry.byWork.push({ work, personDays: company.personDays, days: company.days });
      companies.set(company.key, entry);
    }
  }
  const withWork = <T>(pick: (block: PresenceBlock) => readonly T[]) =>
    items.flatMap(({ work, block }) => pick(block).map(item => ({ ...item, work })));
  return {
    works: items.length,
    lists: sum(blocks, b => b.lists),
    byShift: { manha: sum(blocks, b => b.byShift.manha), tarde: sum(blocks, b => b.byShift.tarde) },
    copies: sum(blocks, b => b.copies),
    corrected: sum(blocks, b => b.corrected),
    drafts: sum(blocks, b => b.drafts.length),
    launched: sum(blocks, b => b.coverage.launched),
    expected: sum(blocks, b => b.coverage.expected),
    worksComplete: blocks.filter(b => b.coverage.expected > 0 && b.coverage.launched >= b.coverage.expected).length,
    personDays: sum(blocks, b => b.personDays),
    dailyAverage: sum(blocks, b => b.dailyAverage),
    marks,
    blocked: sum(blocks, b => b.blocked.length),
    manual: sum(blocks, b => b.manual.length),
    cleared: sum(blocks, b => b.manual.filter(row => row.cleared).length),
    posts,
    emails: { copies: sum(blocks, b => b.emails.copies), posts: sum(blocks, b => b.emails.posts), total: sum(blocks, b => b.emails.total) },
    dayWorks,
    days: [...dayMap.values()].sort((a, b) => (a.day < b.day ? -1 : 1)),
    companies: [...companies.values()]
      .map(entry => ({
        ...entry,
        byWork: [...entry.byWork].sort((a, b) => b.personDays - a.personDays || byText(a.work.name, b.work.name)),
      }))
      .sort((a, b) => b.personDays - a.personDays || byText(a.name, b.name)),
    blockedPeople: withWork(b => b.blocked),
    manualMarks: withWork(b => b.manual).sort((a, b) => (a.day === b.day ? byText(a.work.name, b.work.name) : a.day < b.day ? -1 : 1)),
    authors: withWork(b => b.authors),
    postList: withWork(b => b.posts).sort((a, b) => (a.postedAt < b.postedAt ? -1 : a.postedAt > b.postedAt ? 1 : 0)),
    draftList: withWork(b => b.drafts),
  };
}

// ─── Textos comuns (tela, PDF e Claudia) ────────────────────────────────────────────────────────────

/** "03/12". */
export const presenceDayMonth = (day: LocalDate) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
/** "03/12/2026". */
export const presenceDate = (day: LocalDate) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
const TIME = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false });
/** "03/12 07:52", no fuso de Brasília. */
export function presenceWhen(instant: string): string {
  const day = localDay(instant);
  const time = Number.isNaN(Date.parse(instant)) ? '' : TIME.format(new Date(instant));
  return [day ? presenceDayMonth(day) : '', time].filter(Boolean).join(' ');
}
/** "M", "T" ou "M e T". */
export const shiftsShort = (shifts: readonly PresenceShift[]) => shifts.map(shift => (shift === 'manha' ? 'M' : 'T')).join(' e ');
/** "manhã", "tarde" ou "manhã e tarde". */
export const shiftsText = (shifts: readonly PresenceShift[]) => shifts.map(shift => SHIFT_LABEL[shift].toLowerCase()).join(' e ');
/** "✅ Liberado". */
export const markText = (mark: PresenceMark | null) => (mark ? `${MARK_EMOJI[mark]} ${MARK_LABEL[mark]}` : 'não achado no portal');
/** "✅ 10 · ⭕ 2 · ❌ 1 · 🟡 0". */
export const marksText = (counts: PresenceMarkCounts) =>
  PRESENCE_MARK_KEYS.map(key => `${MARK_EMOJI[key]} ${counts[key].toLocaleString('pt-BR')}`).join(' · ');
export const FLAG_KIND_LABEL: Record<PresenceFlag['kind'], string> = {
  liberado_indevido: 'liberado sem estar liberado no portal',
  nao_encontrado: 'não achado no portal',
  ambiguo: 'nome casa com mais de uma pessoa',
};
/** "Código" das listas do grupo. */
export const postCodeText = (post: Pick<PresencePost, 'checked' | 'withCode'>) =>
  !post.checked ? 'aguardando conferência' : post.withCode ? 'com código (pelo módulo)' : 'sem código (digitada à mão)';
/** "Ana Souza: portal ❌ → no grupo ✅ (motivo)". */
export const flagText = (flag: PresencePostFlag) =>
  `${flag.name}${flag.company ? ` (${flag.company})` : ''}: ${flag.expectedMark ? `portal ${MARK_EMOJI[flag.expectedMark]}` : 'não achado no portal'} → no grupo ${MARK_EMOJI[flag.shownMark]}${
    flag.note ? ` (${flag.note})` : flag.kind !== 'liberado_indevido' ? ` (${FLAG_KIND_LABEL[flag.kind]})` : ''
  }`;
/** "dia 03/12, 04/12 e 05/12" para a lista de dias de uma pessoa; longa, os primeiros e "e mais N". */
export function daysText(days: readonly LocalDate[], show = 6): string {
  const shown = days.slice(0, show).map(presenceDayMonth);
  const rest = days.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} e mais ${rest}`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} e ${shown.at(-1)}` : (shown[0] ?? '');
}

// ─── Texto da Claudia ───────────────────────────────────────────────────────────────────────────────

export interface PresenceTextOptions {
  /** Texto curto: sem as listas de pessoas (para o panorama das obras). */
  compact?: boolean;
  /** Quantas linhas de cada lista (padrão: todas). */
  listLimit?: number;
}
const int = (value: number) => Math.round(value).toLocaleString('pt-BR');
const plural = (count: number, one: string, many: string) => `${int(count)} ${count === 1 ? one : many}`;
const decimal = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const missingDays = (coverage: WorkdayCoverage) =>
  coverage.missingCount
    ? `sem lista em ${daysText(coverage.missing, 8)}${coverage.missingCount > coverage.missing.length ? ` (${int(coverage.missingCount)} dias ao todo)` : ''}`
    : 'nenhum dia útil sem lista';

/** A linha de resumo de uma obra: listas, dias com lista, presentes, marcas, bloqueados, marcas à mão, grupo e e-mails. */
export function presenceSummaryText(block: PresenceBlock): string {
  const parts = [
    `${plural(block.lists, 'lista copiada', 'listas copiadas')} (${int(block.byShift.manha)} de manhã, ${int(block.byShift.tarde)} à tarde${
      block.corrected ? `; ${plural(block.corrected, 'corrigida', 'corrigidas')}` : ''
    })`,
    `dias úteis com lista ${block.coverage.launched}/${block.coverage.expected}`,
  ];
  if (block.lastDay) parts.push(`última lista em ${presenceDate(block.lastDay)}`);
  if (block.drafts.length) parts.push(`${plural(block.drafts.length, 'rascunho não copiado', 'rascunhos não copiados')} (fora das contas)`);
  if (block.days.length)
    parts.push(
      `presentes por dia ${decimal(block.dailyAverage)} em média, pico de ${int(block.peak)}${block.peakDay ? ` em ${presenceDayMonth(block.peakDay)}` : ''} (${plural(block.personDays, 'pessoa-dia', 'pessoas-dia')}: ${marksText(block.marks)})`,
    );
  parts.push(
    `${plural(block.blocked.length, 'pessoa trabalhou', 'pessoas trabalharam')} com ❌ ou 🟡`,
    `${plural(block.manual.length, 'marca trocada à mão', 'marcas trocadas à mão')}${block.manual.length ? ` (${int(block.manual.filter(row => row.cleared).length)} liberando quem o portal não libera)` : ''}`,
    `grupo: ${plural(block.postTotals.total, 'lista vista', 'listas vistas')} (${int(block.postTotals.withCode)} com código, ${int(block.postTotals.withoutCode)} sem código${
      block.postTotals.pending ? `, ${int(block.postTotals.pending)} aguardando conferência` : ''
    }), ${plural(block.postTotals.flags, 'pessoa a conferir', 'pessoas a conferir')}`,
    `${plural(block.emails.total, 'e-mail enviado', 'e-mails enviados')} à SST`,
  );
  return parts.join(', ');
}

/** Tudo de uma obra em texto (ferramenta `consultar_lista_presenca`): o resumo, os dias sem lista, cada dia, cada
 * empresa, quem trabalhou bloqueado, as marcas à mão (por almoxarife e uma a uma), as listas do grupo com as pessoas
 * a conferir e os rascunhos. `listLimit` corta cada lista com "e mais N". */
export function presenceDetailText(block: PresenceBlock, options: PresenceTextOptions = {}): string {
  const limit = options.listLimit ?? Number.POSITIVE_INFINITY;
  const out: string[] = [`Resumo: ${presenceSummaryText(block)}.`, `Dias úteis: ${missingDays(block.coverage)}.`];
  if (options.compact) return out.join('\n');
  const section = <T>(title: string, items: readonly T[], line: (item: T) => string, empty: string) => {
    out.push('');
    if (!items.length) {
      out.push(`${title}: ${empty}`);
      return;
    }
    const shown = items.slice(0, limit);
    out.push(`${title} (${shown.length < items.length ? `${shown.length} de ${items.length}` : items.length}):`);
    for (const item of shown) out.push(`- ${line(item)}`);
    if (shown.length < items.length) out.push(`- … e mais ${items.length - shown.length}.`);
  };
  section(
    'Presentes por dia (lista da manhã; sem ela, a da tarde)',
    block.days,
    day =>
      `${presenceDayMonth(day.day)} (${shiftsText(day.shifts)}; vale a ${SHIFT_LABEL[day.shift].toLowerCase()}): ${int(day.present)} presentes, ${marksText(day.marks)}${
        day.manual ? `, ${plural(day.manual, 'marca à mão', 'marcas à mão')}` : ''
      }`,
    'nenhuma lista copiada no período.',
  );
  section(
    'Marcas por empresa (pessoas-dia nas listas que valem)',
    block.companies,
    company =>
      `${company.name}${company.own ? ' (própria)' : ''}: ${int(company.personDays)} pessoas-dia em ${plural(company.days, 'dia', 'dias')}, ${marksText(company.marks)}`,
    'nenhuma.',
  );
  section(
    'Quem trabalhou bloqueado (❌ bloqueado ou sem cadastro, 🟡 falta integração, em qualquer lista copiada)',
    block.blocked,
    person =>
      `${person.name}${person.role ? ` (${person.role})` : ''}, ${person.company}: ${person.marks.map(mark => MARK_EMOJI[mark]).join(' ')} em ${plural(person.days.length, 'dia', 'dias')} (${daysText(person.days)}; ${plural(person.lists, 'lista', 'listas')})${
        person.reasons.length ? `; motivo: ${person.reasons.join('; ')}` : ''
      }`,
    'ninguém.',
  );
  section(
    'Marcas trocadas à mão, por almoxarife',
    block.authors,
    author =>
      `${author.name}: ${plural(author.marks, 'marca', 'marcas')} em ${plural(author.days, 'dia', 'dias')}${author.cleared ? `, ${int(author.cleared)} liberando quem o portal não libera` : ''}`,
    'nenhuma.',
  );
  section(
    'Marcas trocadas à mão, uma a uma',
    block.manual,
    row =>
      `${presenceDayMonth(row.day)} (${shiftsText(row.shifts)}) ${row.name}, ${row.company}: portal ${MARK_EMOJI[row.from]} → à mão ${MARK_EMOJI[row.to]}${row.cleared ? ' (liberou: e-mail à SST)' : ''}; motivo: ${row.reason || '—'}; por ${row.byName}`,
    'nenhuma.',
  );
  section(
    'Listas vistas no grupo do WhatsApp',
    block.posts,
    post =>
      `${presenceWhen(post.postedAt)}${post.author ? ` por ${post.author}` : ''}: ${postCodeText(post)}${
        post.flags.length ? `; a conferir: ${post.flags.map(flagText).join('; ')}` : post.checked ? '; ninguém a conferir' : ''
      }${post.emailed ? `; ${plural(post.emailed, 'e-mail', 'e-mails')}` : ''}${post.note ? `; ${post.note}` : ''}`,
    'nenhuma no período.',
  );
  if (block.drafts.length)
    section(
      'Rascunhos não copiados (fora das contas)',
      block.drafts,
      draft => `${presenceDayMonth(draft.day)} ${SHIFT_LABEL[draft.shift].toLowerCase()}`,
      '',
    );
  return out.join('\n');
}

/** A soma das obras em texto (panorama das obras): as contas de `presencePortfolioOf`, sem nomes. */
export function presencePortfolioText(total: PortfolioPresence): string {
  return [
    `${plural(total.lists, 'lista copiada', 'listas copiadas')} (${int(total.byShift.manha)} de manhã, ${int(total.byShift.tarde)} à tarde) em ${plural(total.works, 'obra', 'obras')}`,
    `dias úteis com lista ${int(total.launched)}/${int(total.expected)} (${plural(total.worksComplete, 'obra sem dia faltando', 'obras sem dia faltando')})`,
    `${plural(total.drafts, 'rascunho não copiado', 'rascunhos não copiados')}`,
    `presentes por dia ${decimal(total.dailyAverage)} somando as médias das obras (${plural(total.personDays, 'pessoa-dia', 'pessoas-dia')}: ${marksText(total.marks)})`,
    `${plural(total.blocked, 'pessoa trabalhou', 'pessoas trabalharam')} com ❌ ou 🟡`,
    `${plural(total.manual, 'marca trocada à mão', 'marcas trocadas à mão')} (${int(total.cleared)} liberando)`,
    `grupo: ${plural(total.posts.total, 'lista vista', 'listas vistas')} (${int(total.posts.withCode)} com código, ${int(total.posts.withoutCode)} sem, ${int(total.posts.pending)} aguardando), ${plural(total.posts.flags, 'pessoa a conferir', 'pessoas a conferir')}`,
    `${plural(total.emails.total, 'e-mail enviado', 'e-mails enviados')} à SST`,
  ].join('; ');
}
