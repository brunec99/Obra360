import {
  LOB_COLORS,
  LOB_LIMITS,
  activityEnd,
  addWorkdays,
  nextWorkday,
  normalizeName,
  type LobActivity,
  type LobData,
  type LobService,
  type LocalDate,
} from '@/domain/lob';

/** Regras da janela "Nova tarefa" da Linha de Balanço (02/12/2026, pedido do usuário: "quero conseguir criar
 * tarefas direto na tela do planejamento para não precisar toda vez mexer no fluxo; isso é muito útil nos
 * pavimentos que não se repetem"). Puras, para testar sem navegador. */

/** O que a pessoa preencheu. `serviceId` vazio = nenhum; `'new'` = serviço novo, com `newName` e `newColor`. */
export interface NewActivityDraft {
  serviceId: string;
  newName: string;
  newColor: string;
  localId: string;
  start: string;
  durationDays: number;
  predecessorId: string;
  lagDays: number;
}
export const NEW_SERVICE = 'new';

/** A primeira cor da paleta que nenhum serviço da obra usa; todas usadas, gira pela quantidade. */
export function nextFreeColor(services: Pick<LobService, 'color'>[]): string {
  const used = new Set(services.map(s => s.color.toLowerCase()));
  return LOB_COLORS.find(c => !used.has(c.toLowerCase())) ?? LOB_COLORS[services.length % LOB_COLORS.length];
}

/** A duração mais comum dos blocos do serviço (no empate, a menor); serviço sem bloco ou novo, 5 dias úteis. */
export function suggestedDuration(activities: Pick<LobActivity, 'serviceId' | 'durationDays'>[], serviceId?: string): number {
  if (!serviceId || serviceId === NEW_SERVICE) return 5;
  const count = new Map<number, number>();
  for (const a of activities) if (a.serviceId === serviceId) count.set(a.durationDays, (count.get(a.durationDays) ?? 0) + 1);
  let best: number | undefined;
  for (const [days, n] of count) if (best === undefined || n > count.get(best)! || (n === count.get(best)! && days < best)) best = days;
  return best ?? 5;
}

/** Locais em que o serviço já tem bloco: cada serviço tem um bloco por local. */
export function takenLocals(activities: Pick<LobActivity, 'serviceId' | 'localId'>[], serviceId: string): Set<string> {
  if (!serviceId || serviceId === NEW_SERVICE) return new Set();
  return new Set(activities.filter(a => a.serviceId === serviceId).map(a => a.localId));
}

/** Início que a predecessora obriga (término dela + espera, em dias úteis), quando passa do digitado; senão, nada. */
export function forcedStart(
  data: Pick<LobData, 'activities' | 'calendar'>,
  draft: Pick<NewActivityDraft, 'start' | 'predecessorId' | 'lagDays'>,
) {
  if (!draft.predecessorId || !isDate(draft.start)) return undefined;
  const predecessor = data.activities.find(a => a.id === draft.predecessorId);
  if (!predecessor) return undefined;
  const minimum = addWorkdays(activityEnd(predecessor, data.calendar), draft.lagDays, data.calendar);
  return minimum > nextWorkday(draft.start, data.calendar) ? minimum : undefined;
}

/** Início de fato do bloco: o digitado no dia útil, ou o que a predecessora obriga. */
export function effectiveStart(data: Pick<LobData, 'activities' | 'calendar'>, draft: NewActivityDraft): LocalDate | undefined {
  if (!isDate(draft.start)) return undefined;
  return forcedStart(data, draft) ?? nextWorkday(draft.start, data.calendar);
}

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/** O motivo de não poder criar ainda, ou `undefined` quando está tudo certo. */
export function newActivityProblem(data: Pick<LobData, 'services' | 'locals' | 'activities'>, draft: NewActivityDraft): string | undefined {
  if (!draft.serviceId) return 'Escolha o serviço.';
  if (draft.serviceId === NEW_SERVICE) {
    const name = draft.newName.trim();
    if (!name) return 'Dê um nome ao serviço novo.';
    if (name.length > LOB_LIMITS.name) return `Nome do serviço com até ${LOB_LIMITS.name} caracteres.`;
    const same = data.services.find(s => normalizeName(s.name) === normalizeName(name));
    if (same) return `O serviço ${same.name} já existe: escolha-o na lista.`;
  } else if (!data.services.some(s => s.id === draft.serviceId)) return 'Serviço não encontrado. Recarregue a página.';
  if (!draft.localId) return 'Escolha o local.';
  if (!data.locals.some(l => l.id === draft.localId)) return 'Local não encontrado. Recarregue a página.';
  if (takenLocals(data.activities, draft.serviceId).has(draft.localId)) return 'Este serviço já tem um bloco neste local.';
  if (!isDate(draft.start)) return 'Informe a data de início.';
  if (!Number.isInteger(draft.durationDays) || draft.durationDays < 1 || draft.durationDays > LOB_LIMITS.durationDays)
    return `Duração de 1 a ${LOB_LIMITS.durationDays} dias úteis.`;
  if (!Number.isInteger(draft.lagDays) || Math.abs(draft.lagDays) > LOB_LIMITS.lagDays)
    return `Espera de −${LOB_LIMITS.lagDays} a ${LOB_LIMITS.lagDays} dias úteis.`;
  if (draft.predecessorId && !data.activities.some(a => a.id === draft.predecessorId)) return 'Predecessora não encontrada.';
  return undefined;
}
