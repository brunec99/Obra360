/** Desfazer e refazer de tudo na Linha de Balanço (16/12/2026, pedido da Giovanna; modelo aprovado pelo usuário).
 * Até aqui o "Desfazer" só devolvia datas (arrasto, mover o pacote, editar o pacote); lançar um fluxo, criar uma
 * tarefa, excluir blocos, mexer nas ligações e mudar o calendário não tinham volta, e o recurso era restaurar a linha
 * de base automática.
 *
 * Como funciona: a tela guarda a obra antes de cada comando e, com a resposta do servidor, calcula a diferença
 * (`diffLob`) nos dois sentidos: o lado que volta ao antes (desfazer) e o que repete o depois (refazer). O servidor
 * recebe um desses lados no comando `revert_changes` e confere tudo contra a obra de agora antes de gravar
 * (`planRevertChanges` em `lob-commands.ts`). Os comandos de datas (arrastar, esticar, mover o pacote) continuam no
 * caminho curto: desfazer e refazer são só as datas dos blocos que andaram (`set_activity_dates`).
 *
 * Funções puras, sem React: a tela (`use-lob-undo.ts` e `lob-view.tsx`) e os testes usam as mesmas. */
import { defaultLobCalendar, sameLobCalendar, type LobCalendar } from './lob-calendar';
import { type LobActivity, type LobChangeSet, type LobCommand, type LobData, type LobId, type LobRowChanges, type LocalDate } from './lob';

/** O que o desfazer compara: blocos, ligações, pacotes, lançamentos e o calendário. */
export type LobUndoState = Pick<LobData, 'activities' | 'dependencies' | 'services' | 'launches' | 'calendar'>;
/** As linhas que um comando gravou (o servidor devolve junto da obra): a diferença fica só nelas, para o desfazer não
 * levar junto o que outra pessoa mudou enquanto a tela estava aberta. */
export interface LobTouched {
  activities: LobId[];
  dependencies: LobId[];
  services: LobId[];
  launches: LobId[];
  calendar: boolean;
}
/** Datas de um bloco: o desfazer e o refazer do caminho curto. */
export interface LobUndoDates {
  id: LobId;
  start: LocalDate;
  durationDays: number;
}
/** Um passo da pilha. `dates`: só datas de blocos mudaram (caminho curto, `set_activity_dates`); `changes`: os dois
 * lados da diferença, mandados por `revert_changes`. `label` é o que o botão mostra ("Desfazer: lançamento do
 * fluxo Acabamento"). */
export type LobUndoEntry =
  | { kind: 'dates'; label: string; before: LobUndoDates[]; after: LobUndoDates[] }
  | { kind: 'changes'; label: string; undo: LobChangeSet; redo: LobChangeSet };

/** Profundidade de cada pilha (desfazer e refazer). */
export const LOB_UNDO_DEPTH = 50;

/** Texto estável de um valor: chaves em ordem, sem as indefinidas e sem as ignoradas no primeiro nível. Compara
 * linhas inteiras, inclusive o que estiver aninhado (os parâmetros do lançamento). */
function stable(value: unknown, ignore: readonly string[] = []): string {
  if (Array.isArray(value)) return `[${value.map(v => stable(v)).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([key, v]) => v !== undefined && !ignore.includes(key))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, v]) => `${JSON.stringify(key)}:${stable(v)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}
const IGNORED = ['updatedAt'];

function diffRows<T extends { id: LobId }>(before: T[], after: T[], only?: Set<LobId>): { undo: LobRowChanges<T>; redo: LobRowChanges<T> } {
  const undo: LobRowChanges<T> = { insert: [], update: [], remove: [] };
  const redo: LobRowChanges<T> = { insert: [], update: [], remove: [] };
  const was = new Map(before.map(r => [r.id, r]));
  const now = new Map(after.map(r => [r.id, r]));
  for (const row of before) {
    if (only && !only.has(row.id)) continue;
    const next = now.get(row.id);
    if (!next) {
      // O comando excluiu: desfazer recria, refazer exclui de novo.
      undo.insert.push(row);
      redo.remove.push(row.id);
    } else if (stable(row, IGNORED) !== stable(next, IGNORED)) {
      undo.update.push(row);
      redo.update.push(next);
    }
  }
  for (const row of after) {
    if (was.has(row.id) || (only && !only.has(row.id))) continue;
    // O comando criou: desfazer exclui, refazer recria.
    undo.remove.push(row.id);
    redo.insert.push(row);
  }
  return { undo, redo };
}

/** A diferença entre a obra antes e depois de um comando, nos dois sentidos. Com `touched`, só as linhas que o
 * comando gravou entram. O calendário entra quando mudou (ausente = segunda a sexta, sem feriados). */
export function diffLob(before: LobUndoState, after: LobUndoState, touched?: LobTouched): { undo: LobChangeSet; redo: LobChangeSet } {
  const only = (ids: LobId[] | undefined) => (touched ? new Set(ids) : undefined);
  const activities = diffRows(before.activities, after.activities, only(touched?.activities));
  const dependencies = diffRows(before.dependencies, after.dependencies, only(touched?.dependencies));
  const services = diffRows(before.services, after.services, only(touched?.services));
  const launches = diffRows(before.launches, after.launches, only(touched?.launches));
  const undo: LobChangeSet = {
    activities: activities.undo,
    dependencies: dependencies.undo,
    services: services.undo,
    launches: launches.undo,
  };
  const redo: LobChangeSet = {
    activities: activities.redo,
    dependencies: dependencies.redo,
    services: services.redo,
    launches: launches.redo,
  };
  if ((!touched || touched.calendar) && !sameLobCalendar(before.calendar, after.calendar)) {
    undo.calendar = calendarValue(before.calendar);
    redo.calendar = calendarValue(after.calendar);
  }
  return { undo, redo };
}
const calendarValue = (calendar: LobCalendar | undefined): LobCalendar =>
  calendar ? { weekdays: [...calendar.weekdays], holidays: [...calendar.holidays] } : defaultLobCalendar();

const rowsChanged = (changes: LobRowChanges<unknown>) => changes.insert.length + changes.update.length + changes.remove.length;
export const isEmptyChangeSet = (set: LobChangeSet) =>
  !set.calendar &&
  !rowsChanged(set.activities) &&
  !rowsChanged(set.dependencies) &&
  !rowsChanged(set.services) &&
  !rowsChanged(set.launches);

/** Só datas (início e duração) de blocos que já existiam mudaram: o passo vai pelo caminho curto. */
function onlyDates(undo: LobChangeSet, redo: LobChangeSet): boolean {
  if (undo.calendar || rowsChanged(undo.dependencies) || rowsChanged(undo.services) || rowsChanged(undo.launches)) return false;
  if (undo.activities.insert.length || undo.activities.remove.length) return false;
  const next = new Map(redo.activities.update.map(a => [a.id, a]));
  return undo.activities.update.every(a => {
    const b = next.get(a.id);
    return !!b && stable({ ...a, start: '', durationDays: 0 }, IGNORED) === stable({ ...b, start: '', durationDays: 0 }, IGNORED);
  });
}
const datesOf = (list: LobActivity[]): LobUndoDates[] => list.map(a => ({ id: a.id, start: a.start, durationDays: a.durationDays }));

/** O passo da pilha para um comando, ou `undefined` quando ele não mudou nada que o desfazer cubra. */
export function lobUndoEntry(before: LobUndoState, after: LobUndoState, label: string, touched?: LobTouched): LobUndoEntry | undefined {
  const { undo, redo } = diffLob(before, after, touched);
  if (isEmptyChangeSet(undo)) return undefined;
  if (onlyDates(undo, redo))
    return { kind: 'dates', label, before: datesOf(undo.activities.update), after: datesOf(redo.activities.update) };
  return { kind: 'changes', label, undo, redo };
}
/** Junta as linhas gravadas por vários comandos seguidos (a "Nova tarefa" cria o pacote, o bloco e as ligações). */
export function mergeTouched(list: (LobTouched | undefined)[]): LobTouched | undefined {
  if (list.some(t => !t)) return undefined;
  const all = list as LobTouched[];
  return {
    activities: all.flatMap(t => t.activities),
    dependencies: all.flatMap(t => t.dependencies),
    services: all.flatMap(t => t.services),
    launches: all.flatMap(t => t.launches),
    calendar: all.some(t => t.calendar),
  };
}

/** O comando que o servidor recebe para desfazer (`undo`) ou refazer (`redo`) um passo `changes`. */
export function revertChangesCommand(
  workId: LobId,
  direction: 'undo' | 'redo',
  entry: Extract<LobUndoEntry, { kind: 'changes' }>,
): Extract<LobCommand, { type: 'revert_changes' }> {
  const set = direction === 'undo' ? entry.undo : entry.redo;
  return { type: 'revert_changes', workId, direction, label: entry.label, ...set };
}
/** O comando de datas de um passo `dates`: as de antes para desfazer, as de depois para refazer. */
export function undoDatesCommand(
  workId: LobId,
  direction: 'undo' | 'redo',
  entry: Extract<LobUndoEntry, { kind: 'dates' }>,
): Extract<LobCommand, { type: 'set_activity_dates' }> {
  const items = direction === 'undo' ? entry.before : entry.after;
  return {
    type: 'set_activity_dates',
    workId,
    items: items.map(d => ({ activityId: d.id, start: d.start, durationDays: d.durationDays })),
  };
}

// ─── As pilhas ──────────────────────────────────────────────────────────────────

export interface LobUndoStacks {
  undo: LobUndoEntry[];
  redo: LobUndoEntry[];
}
export const emptyUndoStacks = (): LobUndoStacks => ({ undo: [], redo: [] });
/** Põe no topo, mantendo os últimos `LOB_UNDO_DEPTH`. */
export const pushBounded = (list: LobUndoEntry[], entry: LobUndoEntry) => [...list, entry].slice(-LOB_UNDO_DEPTH);
/** Um comando novo entra no topo do desfazer e esvazia o refazer (o futuro que ele desfazia não vale mais). */
export const recordUndo = (stacks: LobUndoStacks, entry: LobUndoEntry): LobUndoStacks => ({
  undo: pushBounded(stacks.undo, entry),
  redo: [],
});

// ─── Quais comandos entram, quais limpam ────────────────────────────────────────

/** Comandos que entram na pilha: o efeito deles está todo em blocos, ligações, pacotes, lançamentos e calendário. */
export const LOB_UNDOABLE_COMMANDS: ReadonlySet<LobCommand['type']> = new Set<LobCommand['type']>([
  'create_service',
  'update_service',
  'create_activity',
  'update_activity',
  'delete_activity',
  'delete_activities',
  'remove_slack',
  'add_dependency',
  'update_dependency',
  'remove_dependency',
  'launch_flow',
  'sync_flow',
  'restore_baseline',
  'set_calendar',
  'set_activity_dates',
  'move_service',
  'edit_service',
  // Adotar um cenário (16/12/2026, regra 6): entra no Desfazer do oficial, numa gravação só.
  'adopt_scenario',
]);
/** Comandos que não mexem no que o desfazer cobre e não estragam a pilha: não entram nem a limpam. */
export const LOB_UNDO_NEUTRAL_COMMANDS: ReadonlySet<LobCommand['type']> = new Set<LobCommand['type']>([
  'create_locals',
  'rename_local',
  'reorder_locals',
  'create_baseline',
  'delete_baseline',
  'revert_changes',
  // Trocar a referência dos indicadores (regra 9) só marca uma linha de base: não mexe em blocos.
  'set_reference_baseline',
]);
/** O que o comando faz com a pilha: entra, não mexe ou limpa as duas. Limpam os que mexem no que o desfazer não
 * cobre e deixariam um passo antigo pela metade: medições e fotos (datas reais), custos, a importação do Planejador,
 * excluir local ou pacote (o pacote leva os custos apropriados junto) e o desfazer antigo de "Editar o pacote". */
export function lobUndoEffect(type: LobCommand['type']): 'record' | 'keep' | 'clear' {
  if (LOB_UNDOABLE_COMMANDS.has(type)) return 'record';
  if (LOB_UNDO_NEUTRAL_COMMANDS.has(type)) return 'keep';
  return 'clear';
}

// ─── O texto do botão ───────────────────────────────────────────────────────────

/** A obra para dar nome às coisas: o estado de antes e, quando houver, o de depois (pacote ou lançamento novo). */
export type LobLabelState = Pick<LobData, 'services' | 'locals' | 'activities' | 'dependencies' | 'launches' | 'baselines'>;

/** "lançamento do fluxo Acabamento", "movimento de Alvenaria · 3º pavimento", "exclusão de 4 blocos": o que o
 * comando fez, em minúsculas, para "Desfazer: …" e "Refazer: …". */
export function lobUndoLabel(command: LobCommand, before: LobLabelState, after?: Partial<LobLabelState>): string {
  const services = [...(after?.services ?? []), ...before.services];
  const activities = [...(after?.activities ?? []), ...before.activities];
  const serviceName = (id: LobId | undefined) => services.find(s => s.id === id)?.name ?? 'pacote';
  const localName = (id: LobId | null | undefined) =>
    id === null ? 'obra inteira' : (before.locals.find(l => l.id === id)?.name ?? 'local');
  const block = (id: LobId | undefined) => {
    const a = activities.find(x => x.id === id);
    return a ? `${serviceName(a.serviceId)} · ${localName(a.localId)}` : 'bloco';
  };
  const link = (id: LobId) => {
    const d = before.dependencies.find(x => x.id === id);
    return d ? `${block(d.predecessorId)} → ${block(d.successorId)}` : 'ligação';
  };
  const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
  switch (command.type) {
    case 'launch_flow': {
      const launch = after?.launches?.find(l => !before.launches.some(b => b.id === l.id));
      return `lançamento do fluxo ${launch?.flowName ?? 'escolhido'}`;
    }
    case 'sync_flow': {
      const launch = before.launches.find(l => l.flowId === command.flowId);
      return `atualização pelo fluxo ${launch?.flowName ?? 'escolhido'}`;
    }
    case 'create_service':
      return `novo pacote ${command.name}`;
    case 'update_service':
      return `alteração do pacote ${serviceName(command.serviceId)}`;
    case 'create_activity':
      return `nova tarefa ${serviceName(command.serviceId)} · ${localName(command.localId)}`;
    case 'update_activity': {
      const a = before.activities.find(x => x.id === command.activityId);
      const name = block(command.activityId);
      if (command.start !== undefined && a && command.start !== a.start) return `movimento de ${name}`;
      if (command.durationDays !== undefined && a && command.durationDays !== a.durationDays) return `duração de ${name}`;
      return `alteração de ${name}`;
    }
    case 'delete_activity':
      return `exclusão de ${block(command.activityId)}`;
    case 'delete_activities':
      return command.activityIds.length === 1
        ? `exclusão de ${block(command.activityIds[0])}`
        : `exclusão de ${plural(command.activityIds.length, 'bloco', 'blocos')}`;
    case 'remove_slack':
      return 'remoção das folgas';
    case 'add_dependency':
      return `ligação ${block(command.predecessorId)} → ${block(command.successorId)}`;
    case 'update_dependency':
      return `espera da ligação ${link(command.dependencyId)}`;
    case 'remove_dependency':
      return `retirada da ligação ${link(command.dependencyId)}`;
    case 'set_calendar':
      return 'mudança do calendário';
    case 'set_activity_dates':
      return `datas de ${plural(command.items.length, 'bloco', 'blocos')}`;
    case 'move_service':
      return `movimento do pacote ${serviceName(command.serviceId)}`;
    case 'edit_service':
      return `edição do pacote ${serviceName(command.serviceId)}`;
    case 'restore_baseline':
      return `restauração da linha de base ${before.baselines.find(b => b.id === command.baselineId)?.name ?? ''}`.trim();
    case 'adopt_scenario':
      return command.name ? `adoção do cenário ${command.name}` : 'adoção do cenário';
    default:
      return 'alteração';
  }
}
/** O rótulo encurtado para caber no botão: até `max` caracteres, com reticências. */
export const shortUndoLabel = (label: string, max = 32) => (label.length > max ? `${label.slice(0, max - 1).trimEnd()}…` : label);
