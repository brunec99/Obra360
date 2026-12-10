import {
  LOB_LIMITS,
  activityEnd,
  activityFinish,
  addWorkdays,
  nextWorkday,
  workdaysBetween,
  type LobActivity,
  type LobCalendar,
  type LobCommand,
  type LobDependency,
  type LobDependencyKind,
  type LobService,
  type LocalDate,
} from '@/domain/lob';
import { addDays, isLocalDate } from '@/domain/long-term-plan';

/* "Informações da tarefa" da Linha de Balanço (10/12/2026, pedido do usuário: "ao clicar em uma tarefa,
 * abrir uma tela de menu da tarefa mostrando as predecessoras, duração e permitindo alterar essas datas,
 * parecido com o médio prazo"). Como o diálogo do médio prazo, a janela não grava campo a campo: guarda o
 * que a pessoa mexeu e, no OK, vira a lista de comandos da Linha de Balanço, na ordem em que o servidor
 * deve aplicá-los. As regras aqui são puras, para teste; a janela é `lob-task-dialog.tsx`. */

/** Uma linha da aba Predecessoras: a ligação gravada (`dependencyId`) ou uma nova, ainda sem id. */
export interface LobTaskPredecessor {
  dependencyId?: string;
  predecessorId: string;
  kind: LobDependencyKind;
  /** Espera em dias úteis, com sinal; texto porque é o que o campo guarda enquanto se digita. */
  lag: string;
}
export interface LobTaskValues {
  /** AAAA-MM-DD. */
  start: string;
  /** Dias úteis, como se digita. O término sai do início e da duração pelo calendário da obra. */
  duration: string;
  predecessors: LobTaskPredecessor[];
  actualStart: string;
  actualFinish: string;
  notes: string;
  /** Equipe e unidade são do serviço: valem para todos os locais dele. */
  team: string;
  unit: string;
}

/** O que a janela mostra ao abrir: o bloco, as ligações que entram nele e o serviço. */
export function lobTaskValues(
  activity: LobActivity,
  dependencies: readonly LobDependency[],
  service: Pick<LobService, 'team' | 'unit'> | undefined,
): LobTaskValues {
  return {
    start: activity.start,
    duration: String(activity.durationDays),
    predecessors: dependencies
      .filter(d => d.successorId === activity.id)
      .map(d => ({ dependencyId: d.id, predecessorId: d.predecessorId, kind: d.kind, lag: String(d.lagDays) })),
    actualStart: activity.actualStart ?? '',
    actualFinish: activity.actualFinish ?? '',
    notes: activity.notes ?? '',
    team: service?.team ?? '',
    unit: service?.unit ?? '',
  };
}

/** A duração digitada, em dias úteis; `undefined` quando não é um inteiro de 1 ao teto. */
export function parseDuration(text: string): number | undefined {
  const n = Number(text.trim());
  return Number.isInteger(n) && n >= 1 && n <= LOB_LIMITS.durationDays ? n : undefined;
}
/** A espera digitada, em dias úteis com sinal (vazio é zero); `undefined` quando inválida. */
export function parseLag(text: string): number | undefined {
  const t = text.trim().replace(',', '.');
  if (!t) return 0;
  const n = Number(t);
  return Number.isInteger(n) && Math.abs(n) <= LOB_LIMITS.lagDays ? n : undefined;
}

/** Término (último dia trabalhado) do início e da duração digitados; vazio se algum for inválido. */
export function taskFinish(start: string, duration: string, calendar?: LobCalendar): LocalDate | '' {
  const days = parseDuration(duration);
  return isLocalDate(start) && days ? activityFinish({ start: nextWorkday(start, calendar), durationDays: days }, calendar) : '';
}
/** A duração que leva do início ao término escolhido, contando os dois dias (só os úteis do calendário).
 * Zero quando o término vem antes do primeiro dia útil do início. */
export function durationToFinish(start: LocalDate, finish: LocalDate, calendar?: LobCalendar): number {
  return workdaysBetween(nextWorkday(start, calendar), addDays(finish, 1), calendar);
}

/** O início mais cedo que as predecessoras da janela permitem (fim da predecessora + espera), pelas datas
 * de hoje delas; `undefined` sem predecessora válida. O servidor faz a mesma conta e nunca deixa o bloco
 * começar antes disso. */
export function earliestStart(
  rows: readonly LobTaskPredecessor[],
  activities: ReadonlyMap<string, Pick<LobActivity, 'start' | 'durationDays'>>,
  calendar?: LobCalendar,
): LocalDate | undefined {
  let best: LocalDate | undefined;
  for (const row of rows) {
    const pred = activities.get(row.predecessorId);
    const lag = parseLag(row.lag);
    if (!pred || lag === undefined) continue;
    const candidate = addWorkdays(activityEnd(pred, calendar), lag, calendar);
    if (!best || candidate > best) best = candidate;
  }
  return best;
}

const sameText = (a: string, b: string) => a.trim() === b.trim();

/** Os comandos que o OK manda, nesta ordem: ligações retiradas (abrem folga antes de qualquer conta),
 * esperas mudadas, ligações novas, o bloco (início, duração, datas reais e observação num comando só, que
 * já respeita as predecessoras novas) e, por último, equipe e unidade do serviço. Lança `Error` com a
 * mensagem para a pessoa quando algo digitado não vale; lista vazia = nada mudou. */
export function lobTaskCommands(
  activity: Pick<LobActivity, 'id' | 'workId' | 'serviceId'>,
  before: LobTaskValues,
  after: LobTaskValues,
  today: LocalDate,
): LobCommand[] {
  const commands: LobCommand[] = [];

  // ─── Predecessoras ───────────────────────────────────────────────────────
  const kept = new Map(after.predecessors.filter(r => r.dependencyId).map(r => [r.dependencyId!, r]));
  const seen = new Set<string>();
  after.predecessors.forEach((row, i) => {
    if (!row.predecessorId) throw new Error(`Predecessora da linha ${i + 1}: escolha a tarefa.`);
    if (row.predecessorId === activity.id) throw new Error('O bloco não pode ser predecessora dele mesmo.');
    if (seen.has(row.predecessorId)) throw new Error(`Predecessora da linha ${i + 1}: a mesma tarefa aparece duas vezes.`);
    seen.add(row.predecessorId);
    if (parseLag(row.lag) === undefined)
      throw new Error(
        `Predecessora da linha ${i + 1}: a espera é um número inteiro de dias úteis, de −${LOB_LIMITS.lagDays} a ${LOB_LIMITS.lagDays} (negativo antecipa).`,
      );
  });
  for (const row of before.predecessors)
    if (row.dependencyId && !kept.has(row.dependencyId)) commands.push({ type: 'remove_dependency', dependencyId: row.dependencyId });
  for (const row of before.predecessors) {
    const now = row.dependencyId ? kept.get(row.dependencyId) : undefined;
    if (now && parseLag(now.lag) !== parseLag(row.lag))
      commands.push({ type: 'update_dependency', dependencyId: row.dependencyId!, lagDays: parseLag(now.lag)! });
  }
  for (const row of after.predecessors)
    if (!row.dependencyId)
      commands.push({
        type: 'add_dependency',
        workId: activity.workId,
        predecessorId: row.predecessorId,
        successorId: activity.id,
        lagDays: parseLag(row.lag)!,
        kind: row.kind,
      });

  // ─── O bloco ─────────────────────────────────────────────────────────────
  if (!isLocalDate(after.start)) throw new Error('Informe a data de início.');
  const duration = parseDuration(after.duration);
  if (duration === undefined) throw new Error(`Duração inválida: informe de 1 a ${LOB_LIMITS.durationDays} dias úteis.`);
  for (const [text, value] of [
    ['início real', after.actualStart],
    ['término real', after.actualFinish],
  ] as const) {
    if (value && !isLocalDate(value)) throw new Error(`Data de ${text} inválida.`);
    if (value && value > today) throw new Error(`A data de ${text} não pode estar no futuro.`);
  }
  if (after.actualStart && after.actualFinish && after.actualFinish < after.actualStart)
    throw new Error('O término real não pode vir antes do início real.');
  if (after.notes.trim().length > LOB_LIMITS.notes) throw new Error(`A observação passa de ${LOB_LIMITS.notes} caracteres.`);

  const update: Extract<LobCommand, { type: 'update_activity' }> = { type: 'update_activity', activityId: activity.id };
  if (after.start !== before.start) update.start = after.start;
  if (duration !== parseDuration(before.duration)) update.durationDays = duration;
  if (after.actualStart !== before.actualStart) update.actualStart = after.actualStart || null;
  if (after.actualFinish !== before.actualFinish) update.actualFinish = after.actualFinish || null;
  if (!sameText(after.notes, before.notes)) update.notes = after.notes.trim() || null;
  if (Object.keys(update).length > 2) commands.push(update);

  // ─── O serviço ───────────────────────────────────────────────────────────
  const team = !sameText(after.team, before.team);
  const unit = !sameText(after.unit, before.unit);
  if (team || unit)
    commands.push({
      type: 'update_service',
      serviceId: activity.serviceId,
      ...(team ? { team: after.team.trim() || null } : {}),
      ...(unit ? { unit: after.unit.trim() || null } : {}),
    });
  return commands;
}
