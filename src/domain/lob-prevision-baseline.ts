/** Linha de base ativa do Prevision na Linha de Balanço (09/12/2026). A carga pela API GraphQL
 * (23/11/2026) gravava como "linha de base" as datas atuais do Prevision no dia da carga, então o IDP
 * saía contra o próprio cronograma (Essenza: 1,00 aqui, 0,80 no Prevision). A API REST do Prevision
 * (`/construction-schedule/api/v1/project/<id>/activities`, `listActivities` em
 * `infrastructure/integrations/prevision/client.ts`) entrega `base_start_at` e `base_end_at` de cada
 * atividade: a linha de base ativa dele. Aqui, tudo puro:
 *
 *  - `previsionBaselineDates`: as datas da linha de base por bloco (serviço × local, nomes
 *    normalizados como no importador); atividade sem as duas datas fica de fora, e a primeira vence
 *    quando o mesmo serviço se repete no mesmo lote (atividade em partes).
 *  - `baselineDatesEntry`: converte início e término do Prevision para o bloco da foto: primeiro dia
 *    útil a partir do início, último dia útil até o término, duração em dias úteis do calendário da
 *    obra (a mesma conta do relatório "Avanço Físico-Financeiro").
 *  - `attachPrevisionBaseline`: põe as datas nos blocos de um `PrevisionSchedule` (carga nova pela API).
 *  - `buildPrevisionBaseline`: monta uma linha de base manual para uma obra JÁ carregada, bloco a
 *    bloco pelo nome do serviço e do local. Bloco sem linha de base no Prevision fica fora da foto, e o
 *    IDP o deixa de fora (regra 4 do IDP, 22/12/2026; antes, entrava pelas datas atuais). */
import {
  activityFinish,
  LOB_LIMITS,
  nextWorkday,
  normalizeName,
  previousWorkday,
  workdaysBetween,
  type LobBaseline,
  type LobBaselineEntry,
  type LobCalendar,
  type LobData,
  type LocalDate,
} from './lob';
import { addDays, isLocalDate } from './long-term-plan';
import type { PrevisionSchedule } from './lob-prevision-import';

/** Uma atividade do Prevision como a API REST normalizada entrega (`ImportedActivity`): serviço,
 * lote e, quando há, as datas da linha de base ativa (AAAA-MM-DD ou ISO). */
export interface PrevisionBaselineRow {
  name: string;
  location: string;
  baselineStart?: string;
  baselineEnd?: string;
}
export interface BaselineDates {
  start: LocalDate;
  finish: LocalDate;
}

export const blockKey = (service: string, local: string) => `${normalizeName(service)}|${normalizeName(local)}`;

const datePart = (value?: string): LocalDate | undefined => {
  const d = value?.slice(0, 10);
  return d && isLocalDate(d) ? (d as LocalDate) : undefined;
};

/** As datas da linha de base por bloco. Término antes do início é tratado como um dia só. */
export function previsionBaselineDates(rows: readonly PrevisionBaselineRow[]): Map<string, BaselineDates> {
  const result = new Map<string, BaselineDates>();
  for (const row of rows) {
    const key = blockKey(row.name, row.location);
    if (result.has(key)) continue;
    const start = datePart(row.baselineStart);
    const finish = datePart(row.baselineEnd);
    if (!start || !finish) continue;
    result.set(key, { start, finish: finish < start ? start : finish });
  }
  return result;
}

/** Início, duração e término do bloco na foto, a partir das datas do Prevision, no calendário da obra. */
export function baselineDatesEntry(
  baseStart: LocalDate,
  baseFinish: LocalDate,
  calendar?: LobCalendar,
): Pick<LobBaselineEntry, 'start' | 'durationDays' | 'finish'> {
  const start = nextWorkday(baseStart, calendar);
  const last = previousWorkday(baseFinish, calendar);
  const finish = last < start ? start : last;
  const durationDays = Math.min(LOB_LIMITS.durationDays, Math.max(1, workdaysBetween(start, addDays(finish, 1), calendar)));
  return { start, durationDays, finish: activityFinish({ start, durationDays }, calendar) };
}

/** O cronograma lido da API com as datas da linha de base em cada bloco que tem uma no Prevision
 * (`baseDates` ligado: o importador grava a foto por elas). */
export function attachPrevisionBaseline(
  schedule: PrevisionSchedule,
  rows: readonly PrevisionBaselineRow[],
): { schedule: PrevisionSchedule; withBase: number; without: number } {
  const dates = previsionBaselineDates(rows);
  let withBase = 0;
  const blocks = schedule.blocks.map(block => {
    const found = dates.get(blockKey(block.serviceName, block.localName));
    if (!found) return block;
    withBase++;
    return { ...block, baseStart: found.start, baseFinish: found.finish };
  });
  return { schedule: { ...schedule, blocks, baseDates: true }, withBase, without: blocks.length - withBase };
}

export interface PrevisionBaselineOptions {
  id: string;
  workId: string;
  name: string;
  actorId: string;
  now: string;
}
export interface PrevisionBaselineBuild {
  baseline: LobBaseline;
  /** Blocos da obra com atividade de mesmo serviço e local no Prevision. */
  matched: number;
  /** Desses, quantos entraram na foto (têm linha de base no Prevision). */
  withBase: number;
  /** "Serviço › Local" dos blocos sem atividade correspondente no Prevision. */
  unmatched: string[];
}

/** Uma linha de base manual para a obra já carregada, com as datas da linha de base ativa do Prevision. */
export function buildPrevisionBaseline(
  data: Pick<LobData, 'services' | 'locals' | 'activities' | 'calendar'>,
  rows: readonly PrevisionBaselineRow[],
  options: PrevisionBaselineOptions,
): PrevisionBaselineBuild {
  const dates = previsionBaselineDates(rows);
  const serviceName = new Map(data.services.map(s => [s.id, s.name]));
  const localName = new Map(data.locals.map(l => [l.id, l.name]));
  const unmatched: string[] = [];
  let matched = 0;
  const snapshot: LobBaselineEntry[] = [];
  for (const a of data.activities) {
    const service = serviceName.get(a.serviceId) ?? '';
    // O marco da obra inteira (16/12/2026, local nulo) nasce no Obra 360 e não tem atividade no Prevision: sai
    // como sem par, com "Obra inteira" no lugar do local, e fica fora da foto.
    if (a.localId === null) {
      unmatched.push(`${service} › Obra inteira`);
      continue;
    }
    const local = localName.get(a.localId) ?? '';
    const key = blockKey(service, local);
    // Mesmo serviço e local duas vezes no Prevision (atividade em partes): a primeira já venceu em `dates`.
    const found = rows.some(r => blockKey(r.name, r.location) === key);
    if (!found) {
      unmatched.push(`${service} › ${local}`);
      continue;
    }
    matched++;
    const base = dates.get(key);
    if (!base) continue;
    snapshot.push({
      activityId: a.id,
      serviceId: a.serviceId,
      localId: a.localId,
      ...baselineDatesEntry(base.start, base.finish, data.calendar),
    });
  }
  const baseline: LobBaseline = {
    id: options.id,
    workId: options.workId,
    name: options.name.slice(0, LOB_LIMITS.name),
    automatic: false,
    createdBy: options.actorId,
    createdAt: options.now,
    snapshot,
  };
  return { baseline, matched, withBase: snapshot.length, unmatched };
}
