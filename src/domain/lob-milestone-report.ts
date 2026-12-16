import {
  closedMeasurements,
  hasLocal,
  isMilestone,
  linkLabel,
  linkTypeOf,
  LOB_LINK_TYPES,
  workdayDelta,
  type LobActivity,
  type LobData,
  type LobId,
  type LobLinkType,
  type LocalDate,
} from './lob';

/** Os marcos da Linha de Balanço fora da aba 1.1 (16/12/2026, pedido da Giovanna, regra 20 do modelo "Cenários e mais
 * na Linha de Balanço"): "Os próximos marcos de cada obra entram no Dashboard geral, na aba 0, no PDF e na Claudia".
 * Uma conta só para os dashboards, os PDFs, a Claudia e o resumo de sábado, para todos dizerem o mesmo de cada marco.
 *
 * - Marco = bloco de duração zero (`isMilestone`), num local ou na obra inteira (local nulo). O nome é o do serviço
 *   de marco; um marco que vai para vários locais (a "Vistoria de liberação") sai uma vez por local.
 * - Cumprido = medido 100% numa medição fechada até a data de referência, ou com término real (a medição marca o
 *   marco como cumprido com a data real, regra 20). A data de cumprimento é o término real; sem ele, o início real;
 *   sem os dois, a data da primeira medição fechada que o deu por cumprido.
 * - Prazo (regra 19): dias úteis além do prazo pela data real, quando cumprido; não cumprido, pela data planejada ou,
 *   se ela já passou, por hoje (o marco que não saiu até hoje não sai antes de hoje). A mesma conta de
 *   `deadlineDelay`, com o "hoje" do marco em aberto.
 * - Atrasado sem passar do prazo: o dia do marco passou sem ele ser cumprido (a mesma regra de `isLate`).
 * - Marco não pesa em avanço, IDP nem Curva S (duração zero): nada aqui entra em percentual.
 * Puro. */
export interface LobMilestoneLine {
  activityId: LobId;
  /** Nome do serviço de marco. */
  name: string;
  /** Nome do local; nulo = obra inteira. */
  local: string | null;
  /** Dia do marco no cronograma (início = término). */
  date: LocalDate;
  deadline?: LocalDate;
  met: boolean;
  metDate?: LocalDate;
  /** Dias úteis além do prazo (0 sem prazo ou dentro dele). */
  beyondDeadline: number;
  /** Dias úteis desde o dia do marco sem ele ser cumprido (0 = não passou ou cumprido). */
  overdue: number;
}
export type LobMilestoneStatus = 'met' | 'late' | 'overdue' | 'on-time' | 'no-deadline';

/** Quantos próximos marcos por obra os dashboards e os PDFs mostram (depois, "e mais N"). */
export const LOB_NEXT_MILESTONES = 5;

const dayMonth = (date: LocalDate) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

type MilestoneData = Pick<LobData, 'services' | 'activities' | 'measurements' | 'items' | 'calendar'> & Partial<Pick<LobData, 'locals'>>;

/** Todos os marcos da obra na data `today` (medições fechadas até ela), do primeiro ao último dia; no mesmo dia, a
 * obra inteira antes dos locais, e os locais de baixo para cima. */
export function lobMilestones(lob: MilestoneData, today: LocalDate): LobMilestoneLine[] {
  const milestones = lob.activities.filter(isMilestone);
  if (!milestones.length) return [];
  const ids = new Set(milestones.map(a => a.id));
  // A primeira medição fechada (até hoje) que deu cada marco por cumprido, e o último valor medido de cada um.
  const metOn = new Map<LobId, LocalDate>();
  const measured = new Map<LobId, number>();
  const byMeasurement = new Map<LobId, { activityId: LobId; value: number }[]>();
  for (const item of lob.items)
    if (ids.has(item.activityId)) {
      const list = byMeasurement.get(item.measurementId);
      if (list) list.push(item);
      else byMeasurement.set(item.measurementId, [item]);
    }
  for (const m of closedMeasurements(lob.measurements)) {
    if (m.date > today) break;
    for (const item of byMeasurement.get(m.id) ?? []) {
      measured.set(item.activityId, item.value);
      if (item.value >= 100 && !metOn.has(item.activityId)) metOn.set(item.activityId, m.date);
      if (item.value < 100) metOn.delete(item.activityId);
    }
  }
  const serviceName = new Map(lob.services.map(s => [s.id, s.name]));
  const locals = new Map((lob.locals ?? []).map(l => [l.id, l]));
  const calendar = lob.calendar;
  const lines = milestones.map((a): LobMilestoneLine => {
    const actual = a.actualFinish && a.actualFinish <= today ? a.actualFinish : undefined;
    const met = (measured.get(a.id) ?? 0) >= 100 || !!actual;
    const metDate = met ? (actual ?? (a.actualStart && a.actualStart <= today ? a.actualStart : undefined) ?? metOn.get(a.id)) : undefined;
    const reference = met ? (metDate ?? a.start) : a.start < today ? today : a.start;
    return {
      activityId: a.id,
      name: serviceName.get(a.serviceId) ?? 'Marco',
      local: hasLocal(a) ? (locals.get(a.localId)?.name ?? '?') : null,
      date: a.start,
      ...(a.deadline ? { deadline: a.deadline } : {}),
      met,
      ...(metDate ? { metDate } : {}),
      beyondDeadline: a.deadline ? Math.max(0, workdayDelta(a.deadline, reference, calendar)) : 0,
      overdue: !met && a.start < today ? workdayDelta(a.start, today, calendar) : 0,
    };
  });
  const order = (a: LobActivity) => (hasLocal(a) ? (locals.get(a.localId)?.orderIndex ?? 0) + 1 : 0);
  const activity = new Map(milestones.map(a => [a.id, a]));
  return lines.sort(
    (x, y) =>
      x.date.localeCompare(y.date) ||
      order(activity.get(x.activityId)!) - order(activity.get(y.activityId)!) ||
      x.name.localeCompare(y.name, 'pt-BR') ||
      x.activityId.localeCompare(y.activityId),
  );
}

export function milestoneStatus(line: LobMilestoneLine): LobMilestoneStatus {
  if (line.met) return 'met';
  if (line.beyondDeadline > 0) return 'late';
  if (line.overdue > 0) return 'overdue';
  return line.deadline ? 'on-time' : 'no-deadline';
}
/** Cor da etiqueta: cumprido e dentro do prazo em verde, atrasado em vermelho, sem prazo neutro. */
export function milestoneTone(line: LobMilestoneLine): 'good' | 'bad' | 'neutral' {
  const status = milestoneStatus(line);
  if (status === 'late' || status === 'overdue' || (status === 'met' && line.beyondDeadline > 0)) return 'bad';
  return status === 'no-deadline' ? 'neutral' : 'good';
}
/** A situação em poucas palavras: "cumprido em 12/12", "cumprido em 12/12, 2 d.u. além do prazo", "3 d.u. além do
 * prazo", "atrasado 2 d.u.", "dentro do prazo" ou "sem prazo". */
export function milestoneStatusText(line: LobMilestoneLine): string {
  switch (milestoneStatus(line)) {
    case 'met': {
      const when = line.metDate ? `cumprido em ${dayMonth(line.metDate)}` : 'cumprido';
      return line.beyondDeadline ? `${when}, ${line.beyondDeadline} d.u. além do prazo` : when;
    }
    case 'late':
      return `${line.beyondDeadline} d.u. além do prazo`;
    case 'overdue':
      return `atrasado ${line.overdue} d.u.`;
    case 'on-time':
      return 'dentro do prazo';
    default:
      return 'sem prazo';
  }
}
/** "Obra inteira" ou o local. */
export const milestonePlace = (line: Pick<LobMilestoneLine, 'local'>) => line.local ?? 'Obra inteira';

/** Uma linha em texto, a mesma no e-mail e na Claudia: "05/01 · Fim da estrutura · Obra inteira · prazo 08/01 ·
 * dentro do prazo". */
export function milestoneLineText(line: LobMilestoneLine): string {
  return [
    dayMonth(line.date),
    line.name,
    milestonePlace(line),
    line.deadline ? `prazo ${dayMonth(line.deadline)}` : '',
    milestoneStatusText(line),
  ]
    .filter(Boolean)
    .join(' · ');
}

export interface LobMilestoneSummary {
  total: number;
  met: number;
  /** Em aberto e além do prazo ou com o dia passado. */
  late: number;
  /** Os próximos em aberto, do mais cedo (os atrasados primeiro, porque o dia deles já passou), até `limit`. */
  next: LobMilestoneLine[];
  /** Em aberto além dos de `next`. */
  more: number;
  /** Os em aberto atrasados (além do prazo ou com o dia passado), até `limit`, do mais cedo: o resumo de sábado os
   * lista à parte, porque um marco de dia futuro com o prazo já estourado pode ficar fora dos `next`. */
  lateLines: LobMilestoneLine[];
  /** Cumpridos dentro do período, quando ele é informado. */
  metInPeriod?: LobMilestoneLine[];
}

/** O resumo dos marcos da obra: os próximos em aberto (até `limit`, `LOB_NEXT_MILESTONES` por padrão) e, com `period`,
 * os cumpridos nele. `undefined` sem marco. */
export function lobMilestoneSummary(
  lines: readonly LobMilestoneLine[],
  options: { limit?: number; period?: { start: LocalDate; end: LocalDate } } = {},
): LobMilestoneSummary | undefined {
  if (!lines.length) return undefined;
  const limit = options.limit ?? LOB_NEXT_MILESTONES;
  const open = lines.filter(l => !l.met);
  const late = open.filter(l => l.beyondDeadline > 0 || l.overdue > 0);
  const { period } = options;
  return {
    total: lines.length,
    met: lines.length - open.length,
    late: late.length,
    next: open.slice(0, limit),
    more: Math.max(0, open.length - limit),
    lateLines: late.slice(0, limit),
    ...(period ? { metInPeriod: lines.filter(l => l.met && l.metDate && l.metDate >= period.start && l.metDate <= period.end) } : {}),
  };
}

// ─── Tipos de ligação (16/12/2026, regras 21 e 22) ──────────────────────────────────────────────────

/** Quantas ligações de cada tipo a obra tem (TI = as de sempre). */
export function linkTypeCounts(dependencies: readonly { type?: LobLinkType | null }[]): Record<LobLinkType, number> {
  const counts: Record<LobLinkType, number> = { TI: 0, II: 0, TT: 0, IT: 0 };
  for (const d of dependencies) counts[linkTypeOf(d)]++;
  return counts;
}
/** "1.180 ligações: 1.165 TI, 12 II, 3 TT" (só os tipos presentes); "" sem ligação. Só TI: "1.180 ligações, todas
 * TI". */
export function linkTypesText(dependencies: readonly { type?: LobLinkType | null }[]): string {
  if (!dependencies.length) return '';
  const counts = linkTypeCounts(dependencies);
  const total = `${dependencies.length.toLocaleString('pt-BR')} ${dependencies.length === 1 ? 'ligação' : 'ligações'}`;
  if (counts.TI === dependencies.length) return `${total}, ${dependencies.length === 1 ? 'TI' : 'todas TI'} (término → início)`;
  return `${total}: ${LOB_LINK_TYPES.filter(t => counts[t])
    .map(t => `${counts[t].toLocaleString('pt-BR')} ${t}`)
    .join(', ')}`;
}

/** As ligações que não são TI, em texto ("Alvenaria › 3º pav → Reboco › 3º pav: II+4"), até `limit`, da mais antiga
 * para a mais nova; os nomes saem dos blocos da obra ("Obra inteira" no marco sem local). */
export function nonTiLinkLines(
  lob: Pick<LobData, 'services' | 'locals' | 'activities' | 'dependencies'>,
  limit: number,
): { lines: string[]; total: number } {
  const others = lob.dependencies.filter(d => linkTypeOf(d) !== 'TI');
  const serviceName = new Map(lob.services.map(s => [s.id, s.name]));
  const localName = new Map(lob.locals.map(l => [l.id, l.name]));
  const byId = new Map(lob.activities.map(a => [a.id, a]));
  const label = (id: LobId) => {
    const a = byId.get(id);
    if (!a) return '?';
    return `${serviceName.get(a.serviceId) ?? '?'} › ${hasLocal(a) ? (localName.get(a.localId) ?? '?') : 'Obra inteira'}`;
  };
  return {
    total: others.length,
    lines: [...others]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .slice(0, limit)
      .map(d => `${label(d.predecessorId)} → ${label(d.successorId)}: ${linkLabel(d)}`),
  };
}
