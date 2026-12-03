import {
  baselineSpan,
  closedMeasurements,
  formatMonths,
  isLate,
  lobSpan,
  measuredPercents,
  monthsBetween,
  openMeasurement,
  physicalProgress,
  plannedProgress,
  type LobActivity,
  type LobData,
  type LobId,
  type LocalDate,
} from './lob';
import { lobWeights, performanceBaseline, weightingLabel } from './lob-performance';

/** A Linha de Balanço (aba 1.1, serviço × local) em números para a Claudia (01/12/2026). Até aqui a Claudia da
 * obra só lia o plano do Planejador (serviço por pavimentos): obra que tem só a Linha de Balanço, como as
 * importadas do Prevision, aparecia no dossiê como "sem plano de longo prazo", e ela não achava o serviço a que
 * ligar uma restrição. Este resumo alimenta o dossiê (`buildBriefing`) e a ferramenta `listar_servicos_macro`.
 *
 * - Serviços com bloco, pelo início do primeiro bloco: a mesma ordem e o mesmo início que o formulário do Quadro
 *   de Restrições oferece (`pendingSourceOptions`), para a data que a Claudia diz bater com a do card.
 * - Avanço da obra no peso da aba (custo quando todos os pacotes com blocos têm custo, senão duração), como
 *   `consultar_lob`; o de cada serviço pela duração dos blocos dele.
 * - Medido = medição fechada mais recente até hoje; a aberta não conta. Puro.
 * - Durações (02/12/2026, cartões "Duração da linha de base" e "Duração do planejamento" da aba 1.1): `lobDurations`
 *   e `lobDurationsText` montam a frase que os dashboards, os PDFs e os textos da Claudia repetem. */
export interface LobServiceLine {
  id: string;
  name: string;
  team?: string;
  blocks: number;
  start: LocalDate;
  /** Último dia útil do último bloco. */
  finish: LocalDate;
  /** Local do primeiro bloco a começar (empate: o primeiro na ordem dos locais). */
  firstLocal?: string;
  measured: number;
  planned: number;
  lateBlocks: number;
}
export interface LobAgentSummary {
  locals: number;
  blocks: number;
  start: LocalDate;
  finish: LocalDate;
  measured: number;
  planned: number;
  /** "peso por custo" ou "peso por duração". */
  weighting: string;
  lastClosed?: { number: number; date: LocalDate };
  open?: { number: number; date: LocalDate };
  lateBlocks: number;
  services: LobServiceLine[];
  /** Serviços cadastrados sem bloco: não entram no cronograma nem podem ser ligados a restrição. */
  withoutBlocks: string[];
  /** Duração do planejamento e da linha de base do IDP, em meses (02/12/2026). */
  durations: LobDurations;
}

/** `undefined` quando a Linha de Balanço não tem bloco. */
export function lobAgentSummary(lob: LobData, today: LocalDate): LobAgentSummary | undefined {
  const { activities, calendar } = lob;
  const span = lobSpan(activities, calendar);
  if (!span) return undefined;
  const weights = lobWeights(lob.services, activities, lob.costs ?? []);
  const measured = measuredPercents(lob.measurements, lob.items, today);
  const localName = new Map(lob.locals.map(l => [l.id, l.name]));
  const localOrder = new Map(lob.locals.map(l => [l.id, l.orderIndex]));
  const byService = new Map<string, LobActivity[]>();
  for (const a of activities) {
    const list = byService.get(a.serviceId);
    if (list) list.push(a);
    else byService.set(a.serviceId, [a]);
  }
  const late = (list: LobActivity[]) => list.filter(a => isLate(a, measured[a.id], today, calendar)).length;
  const services: LobServiceLine[] = [];
  for (const service of lob.services) {
    const blocks = byService.get(service.id);
    if (!blocks) continue;
    const serviceSpan = lobSpan(blocks, calendar)!;
    const first = blocks
      .filter(a => a.start === serviceSpan.start)
      .sort((a, b) => (localOrder.get(a.localId) ?? 0) - (localOrder.get(b.localId) ?? 0))[0];
    services.push({
      id: service.id,
      name: service.name,
      ...(service.team ? { team: service.team } : {}),
      blocks: blocks.length,
      start: serviceSpan.start,
      finish: serviceSpan.finish,
      ...(localName.get(first.localId) ? { firstLocal: localName.get(first.localId) } : {}),
      measured: physicalProgress(blocks, measured) ?? 0,
      planned: plannedProgress(blocks, today, undefined, calendar) ?? 0,
      lateBlocks: late(blocks),
    });
  }
  services.sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id));
  const withoutBlocks = [...lob.services]
    .filter(s => !byService.has(s.id))
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map(s => s.name);
  const closed = closedMeasurements(lob.measurements).filter(m => m.date <= today);
  const last = closed.at(-1);
  const open = openMeasurement(lob.measurements);
  return {
    locals: new Set(activities.map(a => a.localId)).size,
    blocks: activities.length,
    start: span.start,
    finish: span.finish,
    measured: physicalProgress(activities, measured, weights.weight) ?? 0,
    planned: plannedProgress(activities, today, weights.weight, calendar) ?? 0,
    weighting: weightingLabel(weights.mode),
    ...(last ? { lastClosed: { number: last.number, date: last.date } } : {}),
    ...(open ? { open: { number: open.number, date: open.date } } : {}),
    lateBlocks: late(activities),
    services,
    withoutBlocks,
    durations: lobDurations(lob),
  };
}

/** "atrasado: 2 de 23 blocos", "concluído", "em andamento" ou "a iniciar". */
export function lobServiceSituation(line: LobServiceLine): string {
  if (line.measured >= 99.95) return 'concluído';
  if (line.lateBlocks) return `atrasado: ${line.lateBlocks} de ${line.blocks} ${line.blocks === 1 ? 'bloco' : 'blocos'}`;
  if (line.planned === 0 && line.measured === 0) return 'a iniciar';
  return 'em andamento';
}

// ─── Durações (02/12/2026) ──────────────────────────────────────────────────────────────────────────

/** Um cronograma da Linha de Balanço em meses corridos (02/12/2026, cartões "Duração da linha de base" e "Duração
 * do planejamento" da aba 1.1): do menor início ao último dia trabalhado, pela conta de `monthsBetween` (dias
 * corridos, contando os dois, ÷ 30,4375, com uma casa). */
export interface LobDuration {
  start: LocalDate;
  finish: LocalDate;
  months: number;
}
/** A duração da linha de base, com o nome dela. */
export interface LobBaselineDuration extends LobDuration {
  name: string;
}
export interface LobDurations {
  /** O plano atual, pelos blocos (`lobSpan`); ausente sem bloco. */
  plan?: LobDuration;
  /** A linha de base do IDP: a escolhida; sem escolha, a manual mais recente (`performanceBaseline`). Ausente sem
   * linha de base manual ou com a foto vazia. */
  baseline?: LobBaselineDuration;
}

const durationOf = (start: LocalDate, finish: LocalDate): LobDuration => ({ start, finish, months: monthsBetween(start, finish) });

/** As duas durações da obra: a do plano atual e a da linha de base que o IDP usa (`baselineId`, quando a pessoa
 * escolheu outra na tela; os dashboards e a Claudia não escolhem, e vale a manual mais recente). Puro. */
export function lobDurations(lob: Pick<LobData, 'activities' | 'baselines' | 'calendar'>, baselineId?: LobId): LobDurations {
  const span = lobSpan(lob.activities, lob.calendar);
  const chosen = performanceBaseline(lob.baselines, baselineId);
  const frozen = chosen ? baselineSpan(chosen, lob.calendar) : undefined;
  return {
    ...(span ? { plan: durationOf(span.start, span.finish) } : {}),
    ...(chosen && frozen ? { baseline: { name: chosen.name, ...durationOf(frozen.start, frozen.finish) } } : {}),
  };
}

/** Planejamento − linha de base, em meses com uma casa (positivo = o plano ficou mais longo); indefinido sem as duas. */
export function durationGap(durations: LobDurations): number | undefined {
  const { plan, baseline } = durations;
  return plan && baseline ? Math.round((plan.months - baseline.months) * 10) / 10 : undefined;
}
/** "+1,2 mês", "−0,8 mês" ou "igual à linha de base". */
export const durationGapText = (gap: number) => (gap === 0 ? 'igual à linha de base' : formatMonths(gap, true));

/** A frase das durações, a mesma nos dashboards, nos PDFs e nos textos da Claudia: "Duração da linha de base 24,5
 * meses (“LB março”) · planejamento 25,7 meses (+1,2 mês)". Sem linha de base, "Duração do planejamento 25,7 meses
 * (sem linha de base)"; sem nenhuma das duas, vazio. Sem ponto final. */
export function lobDurationsText(durations: LobDurations): string {
  const { plan, baseline } = durations;
  if (!baseline) return plan ? `Duração do planejamento ${formatMonths(plan.months)} (sem linha de base)` : '';
  const base = `Duração da linha de base ${formatMonths(baseline.months)} (“${baseline.name}”)`;
  return plan ? `${base} · planejamento ${formatMonths(plan.months)} (${durationGapText(durationGap(durations)!)})` : base;
}

/** A versão curta, para subtítulos e células: "planejamento 25,7 meses (+1,2 mês vs linha de base)",
 * "planejamento 25,7 meses (sem linha de base)"; vazio sem o plano. */
export function planDurationText(durations: LobDurations): string {
  const { plan } = durations;
  if (!plan) return '';
  const gap = durationGap(durations);
  const against =
    gap === undefined ? 'sem linha de base' : gap === 0 ? 'igual à linha de base' : `${formatMonths(gap, true)} vs linha de base`;
  return `planejamento ${formatMonths(plan.months)} (${against})`;
}
