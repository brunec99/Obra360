import {
  DAILY_EQUIPMENT_STATUS,
  DAILY_SHIFT_KEYS,
  DAILY_WEATHER_KEYS,
  type DailyEquipmentStatus,
  type DailyPhoto,
  type DailyReport,
  type DailyShiftKey,
  type DailyWeather,
} from '@/domain/daily-report';
import { dailyResponsibleBlock } from '@/domain/daily-reminder';
import type { LocalDate } from '@/domain/entities';
import { checklistBoard, checklistSummary, isSkippedRun, nonConformities, type ChecklistData } from '@/domain/equipment-checklist';
import {
  addDays,
  headcountKey,
  headcountRanking,
  headcountSeries,
  headcountSummary,
  isOwnCompany,
  type HeadcountEntry,
} from '@/domain/headcount';
import { workdaysIn } from '@/domain/holidays';
import type { LobData } from '@/domain/lob';
import { lobDurations } from '@/domain/lob-agent-summary';
import { lobMilestones, lobMilestoneSummary } from '@/domain/lob-milestone-report';
import { lobPerformance } from '@/domain/lob-performance';
import {
  isClosed,
  isPendingTag,
  NO_TAG_LABEL,
  PENDING_TAG_LABELS,
  PENDING_TAGS,
  startBy,
  type PendingCard,
  type PendingPerson,
  type PendingTag,
} from '@/domain/pending-board';
import { crewSize, perManDay, productionSummary, productivityBy, type ProductionEntry } from '@/domain/production';
import type { SiengeCrewLine } from '@/domain/sienge-daily-report';
import type {
  ChecklistBlock,
  CostBlock,
  DailyBlock,
  DailyCrewBlock,
  DailyCrewCompany,
  DailyResponsiblesBlock,
  ExtrasRange,
  ExtrasSeriesPoint,
  HeadcountBlock,
  HeadcountRankItem,
  LobBlock,
  ProductionBlock,
  RestrictionsBlock,
  RestrictionTagCount,
  WorkdayCoverage,
} from './types';

/** Os blocos dos quadros novos dos dashboards (12/11/2026, modelo aprovado "Dashboards completos e resumo
 * semanal"), um construtor por módulo, a partir dos dados crus do domínio e do intervalo. Puro: sem React e sem
 * Supabase, para rodar igual no servidor (`readDashboardExtras`), nos testes e no resumo semanal. Cada construtor
 * devolve o bloco, ou `undefined` quando a obra não tem dado do módulo até o fim do período (a célula vira
 * `absent`: "a obra não usa o módulo"). As contas são as das abas de origem, reaproveitadas do domínio.
 *
 * Desde 01/12/2026 (premissa do usuário: todo dado que existe no sistema aparece no Dashboard geral) as listas
 * saem inteiras, sem corte (empresas, funções, serviços, empreiteiros, tipos de ocorrência e de equipamento): a
 * tela que mostra menos corta na hora de desenhar. Entrou também o Diário de Obra (3.4, `buildDailyBlock`). */

const MISSING_LIMIT = 31;
const WEEKLY_SERIES_MAX = 16;
const TOP_RESPONSIBLES = 5;
const PENDING_LIST = 6;

const min = (a: LocalDate, b: LocalDate) => (a < b ? a : b);
const inRange = (day: string | undefined | null, range: Pick<ExtrasRange, 'start' | 'end'>) =>
  !!day && day >= range.start && day <= range.end;
const DAY_MS = 86_400_000;
const daysSpan = (from: LocalDate, to: LocalDate) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
/** Texto preenchido ("Observação", "Obs.", recusa do Sienge); só espaço não conta. */
const filled = (text: string | null | undefined) => !!text?.trim();
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR');

const LOCAL_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
/** A data civil (Brasília) de um instante ISO; data pura passa direto; inválido vira `undefined`. */
export function localDay(instant: string | undefined | null): LocalDate | undefined {
  if (!instant) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(instant)) return instant;
  const time = Date.parse(instant);
  return Number.isNaN(time) ? undefined : LOCAL_DAY.format(new Date(time));
}

/** Dias úteis do intervalo com lançamento (regra 14). Esperados: de `start` ao menor entre `end` e a véspera de
 * `today` (hoje ainda pode ser lançado e não conta como falta), de segunda a sexta, fora feriado nacional. */
export function workdayCoverage(launchedDays: Iterable<string>, range: ExtrasRange): WorkdayCoverage {
  const launched = new Set(launchedDays);
  const expected = workdaysIn(range.start, min(range.end, addDays(range.today, -1)));
  const missing = expected.filter(day => !launched.has(day));
  return {
    expected: expected.length,
    launched: expected.length - missing.length,
    missing: missing.slice(0, MISSING_LIMIT),
    missingCount: missing.length,
  };
}

/** O que a leitura por intervalo informa além das linhas: o último dia lançado até o fim do período, quando as
 * linhas passadas ao construtor são só as do período (o leitor não traz a obra inteira). */
export interface BlockOptions {
  /** `null` = a obra não tem linha até `range.end`. Ausente = sai das próprias linhas. */
  lastDay?: LocalDate | null;
}
function lastDayOf(days: readonly string[], range: ExtrasRange, options?: BlockOptions): LocalDate | undefined {
  if (options && options.lastDay !== undefined) return options.lastDay ?? undefined;
  let last: string | undefined;
  for (const day of days) if (day <= range.end && (!last || day > last)) last = day;
  return last;
}

// ─── Histograma (3.2), regra 4 ───────────────────────────────────────────────────────────────────────

export function buildHeadcountBlock(
  entries: readonly HeadcountEntry[],
  range: ExtrasRange,
  options?: BlockOptions,
): HeadcountBlock | undefined {
  const lastDay = lastDayOf(
    entries.map(e => e.workedOn),
    range,
    options,
  );
  if (!lastDay) return undefined;
  const filter = { from: range.start, to: range.end };
  const inPeriod = entries.filter(e => inRange(e.workedOn, range));
  const summary = headcountSummary(inPeriod, filter);
  const seriesGrain: HeadcountBlock['seriesGrain'] =
    Math.ceil(daysSpan(range.start, range.end) / 7) <= WEEKLY_SERIES_MAX ? 'semana' : 'mes';
  const series: ExtrasSeriesPoint[] = headcountSeries(inPeriod, filter, seriesGrain, 'vinculo').points.map(point => ({
    key: seriesGrain === 'semana' ? point.start : point.start.slice(0, 7),
    label: point.label,
    value: point.total,
  }));
  return {
    manDays: summary.manDays,
    dailyAverage: summary.dailyAverage,
    peak: summary.peak,
    ...(summary.peakDay ? { peakDay: summary.peakDay } : {}),
    contractorShare: summary.contractorShare,
    coverage: workdayCoverage(
      inPeriod.map(e => e.workedOn),
      range,
    ),
    lastDay,
    series,
    seriesGrain,
    // 01/12/2026 (premissa "todo dado no Dashboard geral"): todas as empresas e todas as funções, na ordem da aba
    // (`headcountRanking`: homens-dia, depois nome). Quem mostra menos (a aba 0 mostra 5) corta na tela.
    companies: headcountRanking(inPeriod, filter, 'empresa').map(row => rankItem(row, row.own ?? isOwnCompany(row.name))),
    roles: headcountRanking(inPeriod, filter, 'funcao').map(row => rankItem(row, false)),
    notes: inPeriod.filter(e => filled(e.note)).length,
  };
}

const rankItem = (row: ReturnType<typeof headcountRanking>[number], own: boolean): HeadcountRankItem => ({
  name: row.name,
  manDays: row.manDays,
  daysPresent: row.daysPresent,
  averagePresent: row.averagePresent,
  peak: row.peak,
  own,
});

// ─── Produtividade (3.3), regra 5 ────────────────────────────────────────────────────────────────────

export function buildProductionBlock(
  entries: readonly ProductionEntry[],
  range: ExtrasRange,
  options?: BlockOptions,
): ProductionBlock | undefined {
  const lastDay = lastDayOf(
    entries.map(e => e.workedOn),
    range,
    options,
  );
  if (!lastDay) return undefined;
  const filter = { from: range.start, to: range.end };
  const inPeriod = entries.filter(e => inRange(e.workedOn, range));
  const summary = productionSummary(inPeriod, filter);
  // 01/12/2026: empreiteiros e serviços a medir, agrupados pela grafia sem acento e sem caixa (`headcountKey`),
  // com o nome da primeira linha lida, como `productivityBy` faz com os serviços.
  const contractors = new Map<string, ProductionBlock['contractors'][number] & { serviceKeys: Set<string> }>();
  const unmeasured = new Map<string, ProductionBlock['unmeasured'][number]>();
  let professionals = 0;
  let helpers = 0;
  for (const entry of inPeriod) {
    const crew = crewSize(entry);
    professionals += entry.professionals;
    helpers += entry.helpers;
    const contractorKey = headcountKey(entry.contractor);
    let contractor = contractors.get(contractorKey);
    if (!contractor) {
      contractor = { key: contractorKey, name: entry.contractor, entries: 0, measured: 0, manDays: 0, services: 0, serviceKeys: new Set() };
      contractors.set(contractorKey, contractor);
    }
    contractor.entries++;
    // "Medida" como em `productionSummary` (produção informada, mesmo zero).
    if (entry.quantity !== null) contractor.measured++;
    contractor.manDays += crew;
    contractor.serviceKeys.add(headcountKey(entry.service));
    // "A medir" como em `productivityBy`: sem produção por homem-dia ou sem unidade (a linha fica fora do índice).
    if (perManDay(entry) === null || entry.unit === '') {
      const serviceKey = headcountKey(entry.service);
      const service = unmeasured.get(serviceKey) ?? { key: serviceKey, name: entry.service, entries: 0, manDays: 0 };
      service.entries++;
      service.manDays += crew;
      unmeasured.set(serviceKey, service);
    }
  }
  return {
    entries: summary.entries,
    measured: summary.measured,
    pending: summary.pending,
    manDays: summary.manDays,
    ...(summary.entries > 0 ? { measuredShare: summary.measured / summary.entries } : {}),
    coverage: workdayCoverage(
      inPeriod.map(e => e.workedOn),
      range,
    ),
    lastDay,
    // 01/12/2026: todos os serviços medidos (até então, os 12 primeiros), com a melhor e a pior linha.
    services: productivityBy(inPeriod, filter, 'service')
      .sort((a, b) => b.manDays - a.manDays || byName(a, b) || a.unit.localeCompare(b.unit))
      .map(row => ({
        key: headcountKey(row.name),
        name: row.name,
        unit: row.unit,
        quantity: row.quantity,
        manDays: row.manDays,
        perManDay: row.perManDay,
        measured: row.measured,
        best: row.best,
        worst: row.worst,
      })),
    professionals,
    helpers,
    contractors: [...contractors.values()]
      .map(({ serviceKeys, ...row }) => ({ ...row, services: serviceKeys.size }))
      .sort((a, b) => b.manDays - a.manDays || byName(a, b)),
    unmeasured: [...unmeasured.values()].sort((a, b) => b.manDays - a.manDays || byName(a, b)),
    notes: inPeriod.filter(e => filled(e.note)).length,
  };
}

// ─── Diário de Obra (3.4), 01/12/2026 ────────────────────────────────────────────────────────────────

/** O que a leitura por intervalo do diário informa além das linhas: o último dia com diário e o último com
 * diário enviado ao Sienge até o fim do período (`null` = nenhum; ausente = sai dos próprios diários). */
export interface DailyBlockOptions extends BlockOptions {
  lastSentDay?: LocalDate | null;
  /** A mão de obra como foi ao Sienge, por id de diário enviado (`loadDailyRange().sentCrews`, 14/12/2026): só os que
   * têm a foto do envio. */
  sentCrews?: Readonly<Record<string, readonly SiengeCrewLine[]>>;
  /** Empresas da obra sem ligação com o Sienge agora (`countUnlinkedForWork`); nulo ou ausente = não se sabe. */
  unlinkedCompanies?: number | null;
  /** Responsáveis pelo diário (20/12/2026, `buildDailyResponsibles`); ausente = não se sabe, e o bloco sai sem eles. */
  responsibles?: DailyResponsiblesBlock;
}

/** Só o que o quadro usa de cada foto. */
export type DailyBlockPhoto = Pick<DailyPhoto, 'reportId' | 'siengeStatus'>;

/** O índice em `DAILY_WEATHER_KEYS` cresce com a gravidade (Aberto < Chuva leve < Chuva forte < Impraticável);
 * clima desconhecido vale -1. */
const weatherRank = (weather: string) => DAILY_WEATHER_KEYS.indexOf(weather as DailyWeather);
const zeroRecord = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map(key => [key, 0])) as Record<K, number>;
/** Nome do tipo (ocorrência ou equipamento) como o diário guardou; sem nome (o Sienge não devolveu a descrição),
 * o código do tipo no Sienge. */
const typeName = (label: string | null | undefined, typeId: number) => label?.replace(/\s+/g, ' ').trim() || `Tipo ${typeId} do Sienge`;

/** O Diário de Obra no período: diários (enviados, rascunhos, recusados pelo Sienge), cobertura de dias úteis,
 * clima, turnos, chuva, atividades, ocorrências, equipamentos e fotos. `reports` são os diários do período (o
 * que estiver fora dele é ignorado) e `photos` as fotos deles. Sem diário até o fim do período, sem dado. A mão
 * de obra do diário é o histograma, que já tem quadro próprio; desde 14/12/2026, `crew` (`buildDailyCrew`) diz como
 * ela foi ao Sienge nos diários enviados com a foto do envio (`options.sentCrews`) e quantas empresas da obra estão
 * sem ligação agora (`options.unlinkedCompanies`). */
export function buildDailyBlock(
  reports: readonly DailyReport[],
  photos: readonly DailyBlockPhoto[],
  range: ExtrasRange,
  options?: DailyBlockOptions,
): DailyBlock | undefined {
  const lastDay = lastDayOf(
    reports.map(r => r.date),
    range,
    options,
  );
  if (!lastDay) return undefined;
  const lastSentDay =
    options && options.lastSentDay !== undefined
      ? (options.lastSentDay ?? undefined)
      : lastDayOf(
          reports.filter(r => r.status === 'sent').map(r => r.date),
          range,
        );
  const inPeriod = reports.filter(r => inRange(r.date, range));
  const weather = zeroRecord<DailyWeather>(DAILY_WEATHER_KEYS);
  const shifts = zeroRecord<DailyShiftKey>(DAILY_SHIFT_KEYS);
  const equipment = zeroRecord<DailyEquipmentStatus>(DAILY_EQUIPMENT_STATUS);
  const eventTypes = new Map<string, { label: string; count: number }>();
  const equipmentTypes = new Map<string, { label: string; quantity: number; outOfOrder: number }>();
  let rainfall = 0;
  let rainfallDays = 0;
  let tasks = 0;
  let tasksFromPlan = 0;
  let events = 0;
  for (const report of inPeriod) {
    // O clima do dia é o do pior turno; turno com clima desconhecido não conta, e diário sem turno fica de fora.
    const worst = Math.max(-1, ...report.shifts.map(shift => weatherRank(shift.weather)));
    if (worst >= 0) weather[DAILY_WEATHER_KEYS[worst]]++;
    for (const key of new Set(report.shifts.map(shift => shift.key))) if (key in shifts) shifts[key]++;
    if (report.rainfall !== null && Number.isFinite(report.rainfall)) {
      rainfall += report.rainfall;
      rainfallDays++;
    }
    tasks += report.tasks.length;
    tasksFromPlan += report.tasks.filter(task => !!task.commitmentId).length;
    events += report.events.length;
    for (const event of report.events) {
      const label = typeName(event.typeLabel, event.typeId);
      const key = label.toLocaleLowerCase('pt-BR');
      const type = eventTypes.get(key) ?? { label, count: 0 };
      type.count++;
      eventTypes.set(key, type);
    }
    for (const row of report.equipments) {
      const quantity = Number.isFinite(row.quantity) ? row.quantity : 0;
      if (row.status in equipment) equipment[row.status] += quantity;
      const label = typeName(row.typeLabel, row.typeId);
      const key = label.toLocaleLowerCase('pt-BR');
      const type = equipmentTypes.get(key) ?? { label, quantity: 0, outOfOrder: 0 };
      type.quantity += quantity;
      if (row.status === 'out_of_order') type.outOfOrder += quantity;
      equipmentTypes.set(key, type);
    }
  }
  const ids = new Set(inPeriod.map(r => r.id));
  const ownPhotos = photos.filter(photo => ids.has(photo.reportId));
  const drafts = inPeriod.filter(r => r.status !== 'sent');
  const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, 'pt-BR');
  return {
    reports: inPeriod.length,
    sent: inPeriod.length - drafts.length,
    drafts: drafts.length,
    failed: drafts.filter(r => filled(r.lastError)).length,
    coverage: workdayCoverage(
      inPeriod.map(r => r.date),
      range,
    ),
    lastDay,
    ...(lastSentDay ? { lastSentDay } : {}),
    weather,
    shifts,
    // O pluviométrico tem duas casas: a soma é arredondada nelas para não carregar o erro do ponto flutuante.
    rainfall: Math.round(rainfall * 100) / 100,
    rainfallDays,
    tasks,
    tasksFromPlan,
    events,
    eventTypes: [...eventTypes.values()].sort((a, b) => b.count - a.count || byLabel(a, b)),
    equipment,
    equipmentTypes: [...equipmentTypes.values()].sort((a, b) => b.quantity - a.quantity || byLabel(a, b)),
    photos: ownPhotos.length,
    photosPending: ownPhotos.filter(photo => photo.siengeStatus !== 'sent').length,
    ...withCrew(buildDailyCrew(inPeriod, options?.sentCrews, options?.unlinkedCompanies)),
    ...(options?.responsibles ? { responsibles: options.responsibles } : {}),
  };
}

const withCrew = (crew: DailyCrewBlock | undefined) => (crew ? { crew } : {});

/** Mão de obra no Sienge (14/12/2026, empresa sem ligação): soma a foto do envio dos diários ENVIADOS de `reports`
 * (os do período), em pessoas·dia: na lista, ao Sienge (ligação, nome igual ou coringa), no coringa e de fora, com
 * TODAS as empresas de fora e as do coringa, pareadas pelo nome sem acento nem caixa (vale a primeira grafia). Linha
 * com quantidade inválida conta zero. Sem diário com a foto e sem empresa sem ligação (contagem nula ou zero), sem
 * dado: o quadro de um período antigo fica como antes. Puro. */
export function buildDailyCrew(
  reports: readonly Pick<DailyReport, 'id' | 'status'>[],
  sentCrews: Readonly<Record<string, readonly SiengeCrewLine[]>> | undefined,
  unlinkedCompanies: number | null | undefined,
): DailyCrewBlock | undefined {
  const unlinked =
    unlinkedCompanies === undefined || unlinkedCompanies === null || !Number.isFinite(unlinkedCompanies) ? null : unlinkedCompanies;
  let count = 0;
  let listed = 0;
  let wildcard = 0;
  let excluded = 0;
  const outside = new Map<string, DailyCrewCompany>();
  const inWildcard = new Map<string, DailyCrewCompany>();
  const add = (list: Map<string, DailyCrewCompany>, name: string, people: number) => {
    const label = name.replace(/\s+/g, ' ').trim() || 'Sem nome';
    const key = headcountKey(label) || label;
    const item = list.get(key) ?? { name: label, personDays: 0 };
    item.personDays += people;
    list.set(key, item);
  };
  for (const report of reports) {
    const lines = report.status === 'sent' ? sentCrews?.[report.id] : undefined;
    if (!lines) continue;
    count++;
    for (const line of lines) {
      const people = Number.isFinite(line.quantity) && line.quantity > 0 ? line.quantity : 0;
      listed += people;
      if (line.via === 'excluded') {
        excluded += people;
        add(outside, line.name, people);
      } else if (line.via === 'wildcard') {
        wildcard += people;
        add(inWildcard, line.name, people);
      }
    }
  }
  if (!count && !unlinked) return undefined;
  const toSienge = listed - excluded;
  const sorted = (list: Map<string, DailyCrewCompany>) =>
    [...list.values()].filter(item => item.personDays > 0).sort((a, b) => b.personDays - a.personDays || byName(a, b));
  return {
    reports: count,
    listed,
    toSienge,
    wildcard,
    excluded,
    ...(listed > 0 ? { share: Math.round((toSienge / listed) * 1000) / 10 } : {}),
    excludedCompanies: sorted(outside),
    wildcardCompanies: sorted(inWildcard),
    unlinkedCompanies: unlinked,
  };
}

// ─── Responsáveis pelo Diário de Obra (20/12/2026) ─────────────────────────────────────────────────────

/** Uma marcação de `daily_report_responsibles` (migração 0082) e um perfil, só com o que a conta usa. */
export interface DailyResponsibleMark {
  workId: string;
  profileId: string;
}
export interface DailyResponsiblePerson {
  id: string;
  name: string;
  role: string;
  workIds: readonly string[];
  modules: readonly string[];
}

/** As marcações agrupadas por obra, só das obras pedidas (a leitura única traz as de todas as obras). Puro. */
export function dailyMarksByWork(marks: readonly DailyResponsibleMark[], workIds: readonly string[]): Map<string, DailyResponsibleMark[]> {
  const byWork = new Map<string, DailyResponsibleMark[]>(workIds.map(id => [id, []]));
  for (const mark of marks) byWork.get(mark.workId)?.push(mark);
  return byWork;
}

/** Os responsáveis de uma obra (regra 10 do modelo de 20/12/2026): o nome de quem recebe o lembrete, que é quem está
 * marcado e ainda pode enviar o diário da obra (`dailyResponsibleBlock` nulo, a mesma regra do agendador), e a conta
 * de quem está marcado e não recebe. Marcação sem perfil (apagado entre as duas leituras) não conta. Puro. */
export function buildDailyResponsibles(
  workId: string,
  marks: readonly DailyResponsibleMark[],
  people: ReadonlyMap<string, DailyResponsiblePerson>,
  siengeLinked: boolean | null,
): DailyResponsiblesBlock {
  const names: string[] = [];
  let blocked = 0;
  for (const profileId of new Set(marks.filter(mark => mark.workId === workId).map(mark => mark.profileId))) {
    const person = people.get(profileId);
    if (!person) continue;
    if (dailyResponsibleBlock(person, workId)) blocked++;
    else names.push(person.name.replace(/\s+/g, ' ').trim() || 'Pessoa sem nome');
  }
  return { names: names.sort((a, b) => a.localeCompare(b, 'pt-BR')), blocked, siengeLinked };
}

// ─── Quadro de Restrições (1.4), regra 6 ─────────────────────────────────────────────────────────────

export const NO_RESPONSIBLE_LABEL = 'Sem responsável na obra';

/** As quatro etiquetas zeradas, na ordem de `PENDING_TAGS`, e "Sem etiqueta" por último (01/12/2026). */
export function emptyRestrictionTags(): Map<PendingTag | null, RestrictionTagCount> {
  return new Map<PendingTag | null, RestrictionTagCount>([
    ...PENDING_TAGS.map(tag => [tag, { tag, label: PENDING_TAG_LABELS[tag], open: 0, overdue: 0 }] as const),
    [null, { tag: null, label: NO_TAG_LABEL, open: 0, overdue: 0 }],
  ]);
}
/** A lista que sai no bloco: as quatro etiquetas sempre, e "Sem etiqueta" só quando tem card em aberto. */
export const restrictionTagList = (tags: Map<PendingTag | null, RestrictionTagCount>): RestrictionTagCount[] =>
  [...tags.values()].filter(item => item.tag !== null || item.open > 0);

/** Retrato em `asOf` (o menor entre o fim do período e hoje): em aberto = criado até lá e não fechado até lá.
 * O card fechado depois de `asOf` conta como aberto; como a coluna em que ele estava não se reconstrói, entra
 * em "Fazendo". Vencido = aberto com a entrega antes de `asOf`; começo atrasado = ainda em "A fazer", com o
 * "começar até" antes de `asOf` e a entrega não vencida. Desde 01/12/2026, os abertos e vencidos também por
 * etiqueta (`byTag`); a etiqueta é a atual do card, como a coluna (o quadro não guarda o histórico de etiquetas). */
export function buildRestrictionsBlock(
  cards: readonly PendingCard[],
  people: readonly PendingPerson[],
  range: ExtrasRange,
): RestrictionsBlock | undefined {
  const asOf = min(range.end, range.today);
  const known = cards.map(card => ({
    card,
    created: localDay(card.createdAt) ?? '',
    closed: isClosed(card.status) ? localDay(card.closedAt) : undefined,
  }));
  const until = known.filter(k => k.created && k.created <= asOf);
  if (!until.length) return undefined;
  const names = new Map(people.map(p => [p.id, p.name]));
  const byStatus = { todo: 0, doing: 0, paused: 0 };
  const responsibles = new Map<string, { name: string; open: number; overdue: number }>();
  const tags = emptyRestrictionTags();
  let open = 0;
  let overdue = 0;
  let startOverdue = 0;
  for (const { card, closed } of until) {
    const closedNow = isClosed(card.status);
    // Fechado sem data de fechamento conta como fechado desde sempre.
    if (closedNow && (!closed || closed <= asOf)) continue;
    open++;
    const status = closedNow ? 'doing' : (card.status as 'todo' | 'doing' | 'paused');
    byStatus[status]++;
    const late = card.dueDate < asOf;
    if (late) overdue++;
    else if (status === 'todo' && startBy(card) < asOf) startOverdue++;
    const name = names.get(card.responsibleId) ?? NO_RESPONSIBLE_LABEL;
    const key = names.has(card.responsibleId) ? card.responsibleId : '';
    const entry = responsibles.get(key) ?? { name, open: 0, overdue: 0 };
    entry.open++;
    if (late) entry.overdue++;
    responsibles.set(key, entry);
    // Card sem etiqueta (anterior a 01/12/2026) ou com valor fora da lista vai para "Sem etiqueta".
    const tag = tags.get(isPendingTag(card.tag) ? card.tag : null)!;
    tag.open++;
    if (late) tag.overdue++;
  }
  return {
    asOf,
    open,
    byStatus,
    overdue,
    startOverdue,
    doneInPeriod: known.filter(k => k.card.status === 'done' && inRange(k.closed, range)).length,
    cancelledInPeriod: known.filter(k => k.card.status === 'cancelled' && inRange(k.closed, range)).length,
    createdInPeriod: known.filter(k => inRange(k.created, range)).length,
    byResponsible: [...responsibles.values()]
      .sort((a, b) => b.open - a.open || b.overdue - a.overdue || a.name.localeCompare(b.name, 'pt-BR'))
      .slice(0, TOP_RESPONSIBLES),
    byTag: restrictionTagList(tags),
  };
}

// ─── Linha de Balanço (1.1), regra 7 ─────────────────────────────────────────────────────────────────

// `calendar` (dias úteis da obra) segue junto no `...data`: o planejado do IDP conta por ele. `locals` (16/12/2026)
// dá o nome do local de cada marco; sem eles, o marco de um local sai com "?" (os testes antigos não os passam).
type LobBlockData = Pick<LobData, 'services' | 'activities' | 'baselines' | 'measurements' | 'items' | 'costs' | 'calendar'> &
  Partial<Pick<LobData, 'locals'>>;

/** O desempenho da Linha de Balanço só com as medições até o fim do período (a última fechada até lá é o ponto). */
const performanceUntil = (data: LobBlockData, range: ExtrasRange) => {
  const measurements = data.measurements.filter(m => m.date <= range.end);
  const kept = new Set(measurements.map(m => m.id));
  return lobPerformance({ ...data, measurements, items: data.items.filter(item => kept.has(item.measurementId)) });
};

/** O IDP da última medição fechada até o fim do período, no peso vigente (custo, ou duração na obra sem orçamento
 * apropriado). Só percentuais e o índice: nenhum valor em reais sai daqui. Sem bloco lançado, sem dado.
 *
 * 22/12/2026 (regra do usuário: "IDP = % físico real ÷ % físico planejado da linha de base"): sem linha de base manual
 * não há IDP; o bloco sai com `status` `no-baseline` e sem real, planejado nem medição, e os quadros dizem "sem linha
 * de base".
 *
 * Desde 02/12/2026 (cartões "Duração da linha de base" e "Duração do planejamento" da aba 1.1): as durações em meses
 * do plano atual e da mesma linha de base do IDP (`lobDurations`), com início e término. O plano é o de hoje: a
 * Linha de Balanço não guarda versões, então o fim do período não muda a duração.
 *
 * Desde 12/12/2026 (IDP sobre o previsto): também o previsto pelo cronograma atual na mesma data e o real ÷ ele
 * (`current`, `idpCurrent`). Desde 22/12/2026 o ponto só existe com linha de base, então os dois vêm sempre com ele.
 *
 * Desde 16/12/2026 (pedido da Giovanna, regra 20 do modelo): os marcos, para o "Próximos marcos" da aba 0, do Dashboard
 * geral e dos PDFs, e os cumpridos no período, para o resumo de sábado. A referência é o fim do período ou, se ele
 * ainda não chegou, hoje: medição e data real depois dela não dão o marco por cumprido, como no IDP. */
export function buildLobBlock(data: LobBlockData, range: ExtrasRange): LobBlock | undefined {
  if (!data.activities.length) return undefined;
  const performance = performanceUntil(data, range);
  const point = performance.point;
  const durations = lobDurations(data, performance.baseline?.id);
  const asOf = range.end < range.today ? range.end : range.today;
  const milestones = lobMilestoneSummary(lobMilestones(data, asOf), { period: { start: range.start, end: asOf } });
  return {
    status: performance.status,
    ...(point?.idp !== undefined ? { idp: point.idp } : {}),
    ...(point ? { real: point.real, planned: point.planned, measurementDate: point.date, measurementNumber: point.number } : {}),
    weighting: performance.weights.mode,
    ...(performance.baseline ? { baselineName: performance.baseline.name } : {}),
    ...(point ? { current: point.current, ...(point.idpCurrent !== undefined ? { idpCurrent: point.idpCurrent } : {}) } : {}),
    ...(durations.plan ? { planDuration: durations.plan } : {}),
    ...(durations.baseline ? { baselineDuration: durations.baseline } : {}),
    ...(milestones ? { milestones } : {}),
  };
}

// ─── Custo (1.1), 01/12/2026 ─────────────────────────────────────────────────────────────────────────

const cents = (value: number) => Math.round(value * 100) / 100;

/** O custo da visão Custos da aba 1.1 (pedido "prazo, custo, qualidade e SST"): pacotes com blocos e com custo,
 * itens do orçamento sem pacote, o peso vigente e o avanço na última medição fechada até o fim do período (as
 * mesmas contas de `buildLobBlock`, por `lobPerformance`). `siengeLinked` vem da leitura (obra ligada a um
 * empreendimento do Sienge) e `money` diz se a pessoa vê reais: o papel consulta não vê (regra da visão Custos),
 * e para ele o bloco sai sem `money`. Sem bloco na Linha de Balanço e sem item de custo, sem dado.
 *
 * Decisão de 01/12/2026: o orçamento (`budget`) é o custo dos pacotes COM blocos (`lobWeights().totalCost`), que
 * é a base do peso por custo; só assim valor agregado = orçamento × % real é o mesmo número que o IDP pondera. O
 * item apropriado a um pacote sem bloco não entra no avanço físico de nenhum bloco, então não entra no orçamento
 * (nem no agregado); o item sem pacote sai à parte em `unassigned`. Agregado e planejado só no peso por custo: no
 * peso por duração o % real não é proporcional ao dinheiro.
 *
 * Desde 15/12/2026 o item sem pacote é o custo indireto e entra no peso em partes iguais entre os pacotes com
 * blocos: agregado e planejado saem de `weightedCost` (apropriado + indireto), a mesma base do peso. O
 * `budget` continua sendo o apropriado aos pacotes, que é o que o quadro compara com o orçamento carregado.
 *
 * Desde 22/12/2026 (regra do usuário: "os pesos vêm do valor orçado do serviço; caso não tenha orçamento para a obra,
 * vêm da duração"): o peso é o custo com qualquer orçamento apropriado a pacote com blocos, então agregado e planejado
 * saem também com orçamento parcial (o pacote sem orçamento próprio pesa só a parte do indireto). A duração fica só
 * para a obra sem orçamento apropriado. E sem linha de base manual não há ponto (`status` `no-baseline`): sem real,
 * planejado nem agregado. */
export function buildCostBlock(
  data: LobBlockData,
  range: ExtrasRange,
  options: { siengeLinked: boolean; money: boolean },
): CostBlock | undefined {
  if (!data.activities.length && !data.costs.length) return undefined;
  const performance = performanceUntil(data, range);
  const { weights, point } = performance;
  const unassignedItems = data.costs.filter(item => !item.serviceId);
  const budget = weights.totalCost;
  const valued = point && weights.mode === 'cost';
  // Bloco fora da linha de base não entra no IDP (regra 4, 22/12/2026): o real e o planejado do ponto são só dos blocos
  // da linha de base, então agregado e planejado saem da parte do peso que está nela, e agregado ÷ planejado é o IDP.
  const idpCost = weights.weightedCost * (1 - (performance.outside?.share ?? 0));
  return {
    status: performance.status,
    services: weights.servicesWithBlocks.length,
    servicesWithCost: weights.servicesWithBlocks.length - weights.missingServiceIds.length,
    unassignedItems: unassignedItems.length,
    weighting: weights.mode,
    ...(point ? { real: point.real, planned: point.planned, measurementDate: point.date, measurementNumber: point.number } : {}),
    siengeLinked: options.siengeLinked,
    ...(options.money
      ? {
          money: {
            budget,
            unassigned: cents(unassignedItems.reduce((sum, item) => sum + item.amount, 0)),
            ...(valued
              ? {
                  earned: cents((idpCost * point.real) / 100),
                  plannedValue: cents((idpCost * point.planned) / 100),
                }
              : {}),
          },
        }
      : {}),
  };
}

// ─── Checklist de equipamentos (4.2), regra 8 ────────────────────────────────────────────────────────

/** O quadro de vencidos é o de hoje (`range.today`), como a aba; inspeções e não conformidades são as do
 * período. Sem equipamento ativo e sem inspeção até o fim do período, sem dado. */
export function buildChecklistBlock(data: ChecklistData, range: ExtrasRange): ChecklistBlock | undefined {
  const board = checklistBoard(data, range.today);
  if (!board.length && !data.runs.some(run => !isSkippedRun(run) && run.doneOn <= range.end)) return undefined;
  const summary = checklistSummary(board);
  const totals = Object.values(summary.due);
  const pendingList = board
    .flatMap(row => row.dues)
    .filter(due => due.status === 'pending')
    .slice(0, PENDING_LIST)
    .map(due => ({
      equipmentId: due.equipment.id,
      modelId: due.model.id,
      equipment: due.equipment.name,
      model: due.model.name,
      frequency: due.model.frequency,
    }));
  // A marca "não se aplica" (registro sem respostas) não é inspeção.
  const runs = data.runs.filter(run => !isSkippedRun(run) && inRange(run.doneOn, range));
  const counts = runs.map(nonConformities);
  return {
    equipment: summary.equipment,
    due: totals.reduce((sum, d) => sum + d.total, 0),
    pending: totals.reduce((sum, d) => sum + d.pending, 0),
    pendingList,
    runsInPeriod: runs.length,
    runsWithNonConformity: counts.filter(count => count > 0).length,
    nonConformities: counts.reduce((sum, count) => sum + count, 0),
  };
}

// ─── Endereço da rota ────────────────────────────────────────────────────────────────────────────────

/** `GET /api/dashboard/extras` para o intervalo: sem `workId`, todas as obras liberadas (Dashboard geral); com
 * `safety`, traz também a segurança (a aba 0 pede). */
export function dashboardExtrasPath(
  range: Pick<ExtrasRange, 'start' | 'end'>,
  options: { workId?: string; safety?: boolean; stockEntries?: boolean } = {},
): string {
  const params = new URLSearchParams({ de: range.start, ate: range.end });
  if (options.workId) params.set('obra', options.workId);
  if (options.safety) params.set('seguranca', '1');
  // As entradas de nota do Estoque (07/12/2026): só a aba 0 pede.
  if (options.stockEntries) params.set('entradas', '1');
  return `/api/dashboard/extras?${params}`;
}
