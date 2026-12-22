import {
  baselineSpan,
  closedMeasurements,
  formatMonths,
  hasLocal,
  isLate,
  isMilestone,
  linkTypeOf,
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
import {
  linkTypesText,
  lobMilestones,
  lobMilestoneSummary,
  milestoneLineText,
  nonTiLinkLines,
  type LobMilestoneSummary,
} from './lob-milestone-report';

/** A Linha de Balanço (aba 1.1, serviço × local) em números para a Claudia (01/12/2026). Até aqui a Claudia da
 * obra só lia o plano do Planejador (serviço por pavimentos): obra que tem só a Linha de Balanço, como as
 * importadas do Prevision, aparecia no dossiê como "sem plano de longo prazo", e ela não achava o serviço a que
 * ligar uma restrição. Este resumo alimenta o dossiê (`buildBriefing`) e a ferramenta `listar_servicos_macro`.
 *
 * - Serviços com bloco, pelo início do primeiro bloco: a mesma ordem e o mesmo início que o formulário do Quadro
 *   de Restrições oferece (`pendingSourceOptions`), para a data que a Claudia diz bater com a do card.
 * - Avanço da obra no peso da aba (desde 22/12/2026, regra do usuário: custo sempre que algum pacote com blocos tem
 *   orçamento apropriado, duração só na obra sem orçamento), como `consultar_lob`; o de cada serviço pela duração dos
 *   blocos dele.
 * - Medido = medição fechada mais recente até hoje; a aberta não conta. Puro.
 * - Durações (02/12/2026, cartões "Duração da linha de base" e "Duração do planejamento" da aba 1.1): `lobDurations`
 *   e `lobDurationsText` montam a frase que os dashboards, os PDFs e os textos da Claudia repetem.
 * - Marcos e tipos de ligação (16/12/2026, pedido da Giovanna, regras 20 a 22 do modelo): o resumo traz os marcos da
 *   obra (`lob-milestone-report.ts`: nome, local ou obra inteira, dia, prazo, cumprido ou atrasado) e, quando há
 *   ligação que não é TI, a contagem por tipo. O serviço de marco sai na lista com "marco" na situação: ele não tem
 *   avanço (duração zero, peso zero), só cumprido ou não. */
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
  /** Serviço de marco (16/12/2026): os blocos são marcos; `met` = quantos foram cumpridos. */
  milestone?: true;
  met?: number;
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
  /** Marcos da obra (16/12/2026); ausente sem marco. */
  milestones?: LobMilestoneSummary;
  /** "1.180 ligações: 1.165 TI, 12 II, 3 TT", só quando alguma não é TI (16/12/2026). */
  linkTypes?: string;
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
    // O marco da obra inteira não tem local: o "1º local" sai dos blocos com local (sem nenhum, fica sem).
    const first = blocks
      .filter(hasLocal)
      .filter(a => a.start === serviceSpan.start)
      .sort((a, b) => (localOrder.get(a.localId) ?? 0) - (localOrder.get(b.localId) ?? 0))[0];
    const milestone = service.milestone || blocks.every(isMilestone);
    services.push({
      id: service.id,
      name: service.name,
      ...(service.team ? { team: service.team } : {}),
      blocks: blocks.length,
      start: serviceSpan.start,
      finish: serviceSpan.finish,
      ...(first && localName.get(first.localId) ? { firstLocal: localName.get(first.localId) } : {}),
      measured: physicalProgress(blocks, measured) ?? 0,
      planned: plannedProgress(blocks, today, undefined, calendar) ?? 0,
      lateBlocks: late(blocks),
      ...(milestone ? { milestone: true as const, met: blocks.filter(a => (measured[a.id] ?? 0) >= 100 || !!a.actualFinish).length } : {}),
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
  const milestones = lobMilestoneSummary(lobMilestones(lob, today));
  const typed = lob.dependencies.some(d => linkTypeOf(d) !== 'TI');
  return {
    // Os locais com bloco; o marco da obra inteira não conta como local.
    locals: new Set(activities.filter(hasLocal).map(a => a.localId)).size,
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
    ...(milestones ? { milestones } : {}),
    ...(typed ? { linkTypes: linkTypesText(lob.dependencies) } : {}),
  };
}

/** "atrasado: 2 de 23 blocos", "concluído", "em andamento" ou "a iniciar". No serviço de marco (16/12/2026): "marco:
 * cumprido", "marco: 1 de 3 cumpridos, 1 atrasado" ou "marco: a cumprir". */
export function lobServiceSituation(line: LobServiceLine): string {
  if (line.milestone) {
    const met = line.met ?? 0;
    const late = line.lateBlocks ? `, ${line.lateBlocks} ${line.lateBlocks === 1 ? 'atrasado' : 'atrasados'}` : '';
    if (met >= line.blocks) return line.blocks === 1 ? 'marco: cumprido' : `marco: ${line.blocks} de ${line.blocks} cumpridos`;
    if (line.blocks === 1) return `marco: ${line.lateBlocks ? 'atrasado' : 'a cumprir'}`;
    return `marco: ${met} de ${line.blocks} cumpridos${late}`;
  }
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
  /** A linha de base do IDP: a escolhida; sem escolha, a de referência ou a manual mais recente (`performanceBaseline`). Ausente sem
   * linha de base manual ou com a foto vazia. */
  baseline?: LobBaselineDuration;
}

const durationOf = (start: LocalDate, finish: LocalDate): LobDuration => ({ start, finish, months: monthsBetween(start, finish) });

/** As duas durações da obra: a do plano atual e a da linha de base que o IDP usa (`baselineId`, quando a pessoa
 * escolheu outra na tela; os dashboards e a Claudia não escolhem, e vale a de referência). Puro. */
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

// ─── Marcos em texto (16/12/2026) ───────────────────────────────────────────────────────────────────

/** Os marcos da obra numa frase, para o dossiê, `listar_servicos_macro` e `consultar_lob`: "Marcos: 4 (1 cumprido, 2
 * atrasados). Próximos em aberto: 10/12 · Vistoria de liberação · 2º pav · prazo 22/12 · atrasado 4 d.u.; 23/12 · Fim
 * da estrutura · Obra inteira · prazo 18/12 · 3 d.u. além do prazo (e mais 2)." Sem ponto final quando todos foram
 * cumpridos ("Marcos: 3, todos cumpridos."). */
export function lobMilestonesText(summary: LobMilestoneSummary): string {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const head = `Marcos: ${summary.total}`;
  if (summary.met === summary.total) return `${head}, ${summary.total === 1 ? 'cumprido' : 'todos cumpridos'}.`;
  const counts = [
    summary.met ? plural(summary.met, 'cumprido', 'cumpridos') : '',
    summary.late ? plural(summary.late, 'atrasado', 'atrasados') : '',
  ].filter(Boolean);
  const more = summary.more ? ` (e mais ${summary.more})` : '';
  const text = `${head}${counts.length ? ` (${counts.join(', ')})` : ''}. Próximos em aberto: ${summary.next.map(milestoneLineText).join('; ')}${more}`;
  // "d.u." já termina em ponto.
  return text.endsWith('.') ? text : `${text}.`;
}

/** Quantos marcos e quantas ligações que não são TI `consultar_lob` lista (16/12/2026). */
export const LOB_REPORT_MILESTONES = 15;

/** Os marcos e as ligações que não são TI em linhas, para `consultar_lob` (16/12/2026): primeiro os marcos em aberto,
 * do mais cedo (os atrasados vêm antes, porque o dia deles passou), depois os cumpridos, do mais recente; até
 * `LOB_REPORT_MILESTONES` de cada. Sem marco e com todas as ligações TI, nada. Puro. */
export function lobMilestoneReportLines(lob: LobData, today: LocalDate, limit = LOB_REPORT_MILESTONES): string[] {
  const out: string[] = [];
  const all = lobMilestones(lob, today);
  const summary = lobMilestoneSummary(all);
  if (summary) {
    const met = all.filter(l => l.met).sort((a, b) => (b.metDate ?? b.date).localeCompare(a.metDate ?? a.date));
    const ordered = [...all.filter(l => !l.met), ...met];
    out.push(
      '',
      `Marcos (${summary.total}: ${summary.met} ${summary.met === 1 ? 'cumprido' : 'cumpridos'}, ${summary.late} ${summary.late === 1 ? 'atrasado' : 'atrasados'}; duração zero, não pesam no avanço nem no IDP; "Obra inteira" = marco da obra toda, sem local). Os em aberto primeiro:`,
      'dia · marco · local · prazo · situação',
      ...ordered.slice(0, limit).map(l => `- ${milestoneLineText(l)}`),
    );
    if (ordered.length > limit) out.push(`(Mostrando ${limit} de ${ordered.length} marcos.)`);
  }
  const others = nonTiLinkLines(lob, limit);
  if (others.total) {
    out.push(
      '',
      `Ligações: ${linkTypesText(lob.dependencies)} (TI término → início, II início → início, TT término → término, IT início → término; a espera em dias úteis, negativa = antecipação). As que não são TI:`,
      ...others.lines.map(l => `- ${l}`),
    );
    if (others.total > limit) out.push(`(Mostrando ${limit} de ${others.total}.)`);
  }
  return out;
}
