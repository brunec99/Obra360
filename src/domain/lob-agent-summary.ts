import {
  closedMeasurements,
  isLate,
  lobSpan,
  measuredPercents,
  openMeasurement,
  physicalProgress,
  plannedProgress,
  type LobActivity,
  type LobData,
  type LocalDate,
} from './lob';
import { lobWeights, weightingLabel } from './lob-performance';

/** A Linha de Balanço (aba 1.1, serviço × local) em números para a Claudia (01/12/2026). Até aqui a Claudia da
 * obra só lia o plano do Planejador (serviço por pavimentos): obra que tem só a Linha de Balanço, como as
 * importadas do Prevision, aparecia no dossiê como "sem plano de longo prazo", e ela não achava o serviço a que
 * ligar uma restrição. Este resumo alimenta o dossiê (`buildBriefing`) e a ferramenta `listar_servicos_macro`.
 *
 * - Serviços com bloco, pelo início do primeiro bloco: a mesma ordem e o mesmo início que o formulário do Quadro
 *   de Restrições oferece (`pendingSourceOptions`), para a data que a Claudia diz bater com a do card.
 * - Avanço da obra no peso da aba (custo quando todos os pacotes com blocos têm custo, senão duração), como
 *   `consultar_lob`; o de cada serviço pela duração dos blocos dele.
 * - Medido = medição fechada mais recente até hoje; a aberta não conta. Puro. */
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
  };
}

/** "atrasado: 2 de 23 blocos", "concluído", "em andamento" ou "a iniciar". */
export function lobServiceSituation(line: LobServiceLine): string {
  if (line.measured >= 99.95) return 'concluído';
  if (line.lateBlocks) return `atrasado: ${line.lateBlocks} de ${line.blocks} ${line.blocks === 1 ? 'bloco' : 'blocos'}`;
  if (line.planned === 0 && line.measured === 0) return 'a iniciar';
  return 'em andamento';
}
