import { accessBatchChange, grantableSection, normalizeModules } from '../module-access';
import { CLASS_MODULES_MESSAGE, isNoticeSection } from '../user-classes';
import {
  scheduleTasks,
  planSnapshot,
  planWindow,
  withProgress,
  constraintOf,
  constraintNeedsDate,
  validateConstraint,
  validateCalendar,
  DEFAULT_CALENDAR,
  type WorkCalendar,
} from '../../domain/plan-schedule';
import type {
  Activity,
  BoardStatus,
  LinkRuleCriterion,
  LinkType,
  MediumTermPlan,
  NonFulfillmentCause,
  PlanDependency,
  PlanningData,
  PlanTask,
  RecordBase,
  Restriction,
  Wagon,
  WeeklyCommitment,
} from '../../domain/entities';
import { LINK_TYPES, NON_FULFILLMENT_CAUSES, taskTeamIds } from '../../domain/entities';
import { IFC_PATH_INVALIDO, isIfcStoragePathOf } from '../../domain/ifc-storage';
import { canonicalPrevisionId, PREVISION_PROJECT_ID } from '../../domain/prevision-access';
import { actsAsManager, isTerminal, leadTimeDeadline, validateActivity, validateSequence } from '../../domain/rules';
import { planSequenceRegeneration } from './regenerate-sequence';
import { LONG_TERM_PREFIX, planLongTermSync, type LongTermSlot } from './sync-long-term-plan';
import { addDays, periodDays, requireText, startOfWeek, validateDate, validatePeriod } from '../../domain/validation';
import { canEditWeek, weekLockLastDay } from '../../domain/week-lock';
import { commitmentCompanyOf } from '../../domain/agent-briefing';
import { insertionOrder, orderPositions } from '../../domain/commitment-order';
import {
  LEGALIZATION_DEFAULT_NAME,
  LEGALIZATION_KIND,
  buildLegalizationTasks,
  isLegalizationPlan,
  legalizationMonth,
  uniquePlanName,
} from '../../domain/legalization';
export type ActivityInput = Pick<
  Activity,
  'name' | 'locationId' | 'responsibleId' | 'plannedStart' | 'plannedEnd' | 'weight' | 'mandatory'
>;
/** O apontamento de uma linha da planilha: Sim/Não, a causa (só do Não) e a justificativa. */
export type FulfillmentRecord = { commitmentId: string; fulfilled: boolean; cause?: string; justification?: string };
/** Item do lote: aponta a linha ou, com `clear`, limpa o apontamento dela. O `clear` existe para o
 * "Desfazer" da planilha devolver várias linhas ao estado anterior numa gravação só, inclusive as que
 * não tinham Status. */
export type FulfillmentItem = FulfillmentRecord | { commitmentId: string; clear: true };
/** Linhas num apontamento em lote: a seleção da planilha inteira cabe; mais que isso é engano. */
export const MAX_BULK_FULFILLMENTS = 500;
/** Linhas na ordem de uma semana (`order` do comando): a semana mais cheia da obra tem perto de 150. */
export const MAX_WEEK_ROWS = 2000;
export type Command =
  | {
      type: 'save_plan_revision';
      planId: string;
      expectedSnapshot: string;
      reason: string;
      tasks: PlanTask[];
      links: import('../../domain/entities').PlanDependency[];
      calendar: WorkCalendar;
    }
  | { type: 'create_work'; name: string; code: string; previsionProjectId?: string }
  | { type: 'create_sequence'; workId: string; name: string; taktDays: number; calendar: 'calendar_days' | 'business_days' }
  | {
      type: 'create_wagon';
      sequenceId: string;
      number: number;
      predecessorId?: string;
      plannedStart: string;
      plannedEnd: string;
      responsibleId: string;
    }
  | { type: 'edit_wagon'; wagonId: string; plannedStart: string; plannedEnd: string; responsibleId: string }
  | { type: 'create_location'; workId: string; name: string }
  | { type: 'create_activity'; wagonId: string; activity: ActivityInput; reason?: string }
  | { type: 'update_activity'; activityId: string; activity: ActivityInput; progress: number; status: Activity['status']; reason?: string }
  | { type: 'create_criterion'; activityId: string; description: string; mandatory: boolean; reason?: string }
  | { type: 'set_criterion'; criterionId: string; fulfilled: boolean; reason?: string }
  | {
      type: 'create_pending';
      wagonId: string;
      activityId?: string;
      description: string;
      responsibleId: string;
      dueDate: string;
      blocksTerminality: boolean;
      reason?: string;
    }
  | { type: 'resolve_pending'; pendingId: string; resolution: string }
  | {
      type: 'create_restriction';
      wagonId: string;
      activityId?: string;
      description: string;
      responsibleId: string;
      dueDate: string;
      blocksExecution: boolean;
      blocksTerminality: boolean;
      leadTimeDays?: number;
      reason?: string;
    }
  | { type: 'resolve_restriction'; restrictionId: string; resolution: string }
  | {
      type: 'release';
      wagonId: string;
      mode: 'initial' | 'normal' | 'exceptional';
      justification?: string;
      responsibleId?: string;
      dueDate?: string;
    }
  | { type: 'import_activities'; wagonId: string; projectId: string; responsibleId: string; rows: ImportedActivity[]; reason?: string }
  | { type: 'grant_access'; userId: string; workId: string }
  | { type: 'revoke_access'; userId: string; workId: string }
  | { type: 'set_role'; userId: string; role: 'viewer' | 'planner' | 'manager' | 'admin' }
  | { type: 'set_module_access'; userId: string; section: string; enabled: boolean }
  /** Acessos em lote (08/11/2026): a seleção da grade de usuários libera ou revoga as mesmas obras e/ou
   * módulos para várias pessoas numa gravação só; célula a célula seriam pessoas × obras idas ao servidor. */
  | { type: 'set_access_batch'; userIds: string[]; workIds?: string[]; sections?: string[]; enabled: boolean }
  | { type: 'create_team'; workId: string; company: string; name: string; weeklyCapacity: number }
  | { type: 'update_team'; teamId: string; company: string; name: string; weeklyCapacity: number }
  | { type: 'delete_team'; teamId: string }
  | { type: 'assign_team'; activityId: string; teamId: string | null }
  | { type: 'record_progress'; activityId: string; progress: number; reason?: string }
  | {
      type: 'create_commitment';
      workId: string;
      name: string;
      weekStart: string;
      responsibleId: string;
      supplier?: string;
      teamId?: string | null;
      activityId?: string | null;
      startDate?: string;
      endDate?: string;
      /** Inserir no meio (30/10/2026): a linha nova entra logo acima de `beforeId`, e a semana passa a
       * ter a ordem `order` (os ids da semana como a tela mostra, sem a linha nova); sem `order`, vale a
       * ordem salva. Sem os dois, a linha entra embaixo, como sempre. */
      beforeId?: string;
      order?: string[];
      /** Local da linha (05/11/2026): id de um dos "Locais da obra" da Linha de Balanço; ausente ou nulo = sem local. */
      localId?: string | null;
      /** NC da FVS que a linha programa (09/12/2026): o id da NC na FVS, quando a linha nasce do painel "NCs da FVS".
       * A mesma NC não entra duas vezes na mesma semana da obra. Ausente ou nulo = linha comum. */
      fvsNcId?: string | null;
    }
  /** Arrastar linhas (30/10/2026): grava a ordem da semana, `ids` como a tela mostra depois de soltar. */
  | { type: 'reorder_commitments'; workId: string; weekStart: string; ids: string[] }
  | {
      type: 'update_commitment';
      commitmentId: string;
      name: string;
      supplier: string;
      teamId?: string | null;
      weekStart: string;
      startDate: string;
      endDate: string;
      /** Local da linha (05/11/2026): ausente = mantém o que a linha tem; nulo = tira o local. */
      localId?: string | null;
    }
  | { type: 'delete_commitment'; commitmentId: string }
  | { type: 'record_fulfillment'; commitmentId: string; fulfilled: boolean; cause?: string; justification?: string }
  /** Apontamento em lote (26/10/2026): o mesmo de `record_fulfillment` em várias linhas, numa gravação só.
   * É o que a barra de seleção e a alça de arrastar da planilha mandam; linha a linha seriam N idas ao servidor. */
  | { type: 'record_fulfillments'; items: FulfillmentItem[] }
  /** Desfaz o apontamento: a linha volta a "sem registro", sem Realizado, causa nem justificativa. */
  | { type: 'clear_fulfillment'; commitmentId: string }
  | { type: 'create_baseline'; workId: string; name: string }
  | { type: 'move_restriction'; restrictionId: string; boardStatus: Exclude<BoardStatus, 'resolvida'> }
  /** `copyFrom`: plano vivo de mês anterior da mesma obra, copiado como ponto de partida. */
  | { type: 'create_plan'; workId: string; month: string; name?: string; copyFrom?: string }
  /** Cronograma do mês importado de um arquivo do MS Project (08/11/2026). O navegador lê o XML
   * (`src/domain/mspdi-import.ts`) e manda as linhas já convertidas, ligadas por `key`; o servidor
   * cria as equipes novas, refaz as datas pela rede e, com `baselineName`, congela a linha de base
   * que veio do Project. */
  | {
      type: 'import_plan';
      workId: string;
      month: string;
      name?: string;
      fileName: string;
      calendar: WorkCalendar;
      tasks: ImportedPlanTask[];
      links: ImportedPlanLink[];
      resources: ImportedPlanResource[];
      baselineName?: string;
    }
  /** Gantt de legalização da aba 1 (04/11/2026): um por obra, a partir da entrega contratual, com o
   * modelo ATR ou em branco. `update_legalization_plan` troca a entrega (e o prazo final do marco). */
  | { type: 'create_legalization_plan'; workId: string; deliveryDate: string; template: 'atr' | 'blank'; name?: string }
  | { type: 'update_legalization_plan'; planId: string; deliveryDate: string; name?: string }
  | { type: 'delete_plan'; planId: string }
  | { type: 'freeze_plan_baseline'; planId: string; name: string }
  | {
      type: 'create_plan_task';
      planId: string;
      name: string;
      plannedStart: string;
      plannedEnd: string;
      teamId?: string | null;
      activityId?: string | null;
      level?: number;
    }
  | { type: 'indent_plan_task'; taskId: string }
  | { type: 'outdent_plan_task'; taskId: string }
  | {
      type: 'update_plan_task';
      taskId: string;
      name: string;
      plannedStart: string;
      plannedEnd: string;
      teamId?: string | null;
      activityId?: string | null;
      progress: number;
    }
  | { type: 'delete_plan_task'; taskId: string }
  | { type: 'set_plan_task_note'; taskId: string; note: string }
  | { type: 'link_plan_tasks'; predecessorId: string; successorId: string; linkType?: LinkType; lagDays?: number; lagBusiness?: boolean }
  | { type: 'unlink_plan_tasks'; dependencyId: string }
  | {
      type: 'replace_plan_predecessors';
      taskId: string;
      links: { predecessorId: string; linkType: LinkType; lagDays: number; lagBusiness: boolean }[];
    }
  | { type: 'link_activities'; predecessorId: string; successorId: string }
  | { type: 'unlink_activities'; dependencyId: string }
  | { type: 'set_activity_note'; activityId: string; note: string }
  | { type: 'create_ifc_model'; workId: string; name: string; discipline: string }
  | { type: 'update_ifc_model'; modelId: string; name: string; discipline: string }
  | {
      type: 'add_ifc_version';
      modelId: string;
      fileName: string;
      fileSize: number;
      storagePath?: string | null;
      storeys: string[];
      elementCount: number;
    }
  | { type: 'create_link_rule'; workId: string; serviceName: string; criteria: LinkRuleCriterion[] }
  | { type: 'delete_link_rule'; ruleId: string }
  | { type: 'set_takt'; sequenceId: string; taktDays: number }
  | { type: 'set_sequence_start'; sequenceId: string; startDate: string | null }
  | { type: 'regenerate_sequence'; sequenceId: string; projectId: string; rows: ImportedActivity[]; responsibleId: string }
  | { type: 'sync_long_term_plan'; sequenceId: string; responsibleId: string; slots: LongTermSlot[] };
/** Linha do cronograma importado do Project. `key` liga vínculos, recurso e linha de base dentro do
 * comando (é o UID do Project); o id gravado é novo. `resource` é o nome do recurso no arquivo,
 * resolvido pela lista `resources`. */
export interface ImportedPlanTask {
  key: string;
  name: string;
  level: number;
  duration?: PlanTask['duration'];
  plannedStart: string;
  plannedEnd: string;
  actualStart?: string;
  actualEnd?: string;
  progress: number;
  constraintType?: PlanTask['constraintType'];
  constraintDate?: string;
  deadline?: string;
  notes?: string;
  resource?: string;
  baseline?: { start: string; end: string };
}
export interface ImportedPlanLink {
  predecessorKey: string;
  successorKey: string;
  type: LinkType;
  lagDays: number;
  lagBusiness: boolean;
}
/** O que fazer com cada recurso do arquivo: ligar a uma equipe da obra (`teamId`), criar uma
 * equipe (`create`) ou nenhum dos dois, e as tarefas dele ficam sem recurso. */
export interface ImportedPlanResource {
  name: string;
  teamId?: string;
  create?: { name: string; company: string };
}
/** Capacidade da equipe criada pela importação: 1 atividade de cada vez, como as "Unidades máximas"
 * de 100% com que o Project cria o recurso. Ajustável nas configurações da obra. */
export const IMPORTED_TEAM_CAPACITY = 1;
export const MAX_IMPORTED_TASKS = 3000;
export const MAX_IMPORTED_LINKS = 10000;
export interface ImportedActivity {
  externalId: string;
  name: string;
  location: string;
  plannedStart: string;
  plannedEnd: string;
  progress: number;
  baselineStart?: string;
  baselineEnd?: string;
  weight?: number;
}
export interface CommandContext {
  actorId: string;
  today: string;
  now: string;
  newId: () => string;
}

/** O período da linha da semana, conferido contra a semana dela. É o intervalo digitado que
 * manda: o calendário de segunda a sábado é desenhado a partir dele, não guardado. */
function period(startDate: string, endDate: string, weekStart: string, weekEnd: string) {
  validatePeriod(startDate, endDate);
  if (startDate < weekStart || endDate > weekEnd) throw new Error('O período da linha deve ficar dentro da semana escolhida.');
  return { startDate, endDate };
}

/** As linhas do plano na ordem em que aparecem na tela — é a ordem que define a estrutura:
 * o pai de uma linha é a anterior mais próxima com nível menor. */
function ordered(data: PlanningData, planId: string) {
  return data.planTasks.filter(t => t.planId === planId).sort((a, b) => a.order - b.order);
}
/** A linha e tudo que está debaixo dela: as seguintes com nível maior, até voltar ao nível dela. */
function subtree(rows: PlanTask[], at: number) {
  if (at < 0) return [];
  const family = [rows[at]];
  for (let i = at + 1; i < rows.length && rows[i].level > rows[at].level; i++) family.push(rows[i]);
  return family;
}

/** O plano do mês nasce como cópia do anterior: mesmas linhas com novos ids, menos o que já
 * terminou antes da janela nova e os resumos que ficaram sem filhos. Linha que perdeu uma
 * predecessora ganha a restrição "Não iniciar antes de" no início atual, para não saltar de data. */
function copyPlanForward(
  source: PlanTask[],
  sourceLinks: PlanDependency[],
  plan: MediumTermPlan,
  base: () => RecordBase,
): { tasks: PlanTask[]; links: PlanDependency[] } {
  const horizon = planWindow(plan.month);
  const rows = source.slice().sort((a, b) => a.order - b.order);
  const hasChildren = (list: PlanTask[], at: number) => list[at + 1] !== undefined && list[at + 1].level > list[at].level;
  const wasSummary = new Set(rows.filter((_, at) => hasChildren(rows, at)).map(t => t.id));
  let kept = rows.filter(t => wasSummary.has(t.id) || !(t.progress === 100 && (t.actualEnd ?? t.plannedEnd) < horizon.start));
  for (let size = -1; size !== kept.length;) {
    size = kept.length;
    kept = kept.filter((t, at) => !wasSummary.has(t.id) || hasChildren(kept, at));
  }
  const ids = new Map(kept.map(t => [t.id, base().id]));
  const links = sourceLinks
    .filter(l => ids.has(l.predecessorId) && ids.has(l.successorId))
    .map(l => ({ ...l, ...base(), predecessorId: ids.get(l.predecessorId)!, successorId: ids.get(l.successorId)! }));
  const lostLink = new Set(sourceLinks.filter(l => ids.has(l.successorId) && !ids.has(l.predecessorId)).map(l => l.successorId));
  let previous = -1;
  const tasks = kept.map((t, at) => {
    const { id: _id, version: _version, sourceTaskId: _source, anchorStart: _anchor, ...rest } = t;
    const level = Math.min(Math.max(0, t.level), previous + 1);
    previous = level;
    const constraint = constraintOf(t);
    return {
      ...rest,
      ...base(),
      id: ids.get(t.id)!,
      planId: plan.id,
      // Elo com a tarefa do mês anterior (10/11/2026): é por ele que o card da lista de pendência criado
      // numa tarefa continua acompanhando a mesma tarefa no plano do mês seguinte. Na linha de base o
      // mesmo campo aponta para a tarefa viva; lá ele é regravado ao congelar.
      sourceTaskId: t.id,
      order: at + 1,
      level,
      // A restrição vai no formato atual (o `anchorStart` antigo vira "Não iniciar antes de"); quem
      // perdeu a predecessora e não tinha data ganha uma, para o início não pular.
      ...(constraint.type !== 'ASAP' ? { constraintType: constraint.type, constraintDate: constraint.date } : {}),
      ...(lostLink.has(t.id) && !constraintNeedsDate(constraint.type)
        ? { constraintType: 'SNET' as const, constraintDate: t.plannedStart }
        : {}),
    };
  });
  // Resumo não carrega real; folha com % passa pela regra do Project (dado antigo com % e sem
  // início real ganha as datas reais), senão a primeira revisão do mês novo seria recusada.
  const calendar = plan.calendar ?? DEFAULT_CALENDAR;
  const normalized = tasks.map((t, at) => {
    if (hasChildren(tasks, at)) {
      const { actualStart: _s, actualEnd: _e, ...summary } = t;
      return summary;
    }
    return t.progress > 0 ? withProgress(t, t.progress, calendar) : t;
  });
  return { tasks: scheduleTasks(normalized, links, calendar), links };
}

function wagonFor(data: PlanningData, id: string): Wagon {
  const wagon = data.wagons.find(w => w.id === id);
  if (!wagon) throw new Error('Vagão não encontrado.');
  return wagon;
}
export function ancestors(data: PlanningData, wagon: Wagon): Wagon[] {
  const result: Wagon[] = [];
  const visited = new Set([wagon.id]);
  let id = wagon.predecessorId;
  while (id) {
    if (visited.has(id)) throw new Error('Ciclo na sequência.');
    visited.add(id);
    const previous = wagonFor(data, id);
    if (previous.sequenceId !== wagon.sequenceId) throw new Error('Vínculo inválido.');
    result.push(previous);
    id = previous.predecessorId;
  }
  return result;
}
export function assessRelease(data: PlanningData, wagonId: string) {
  const wagon = wagonFor(data, wagonId);
  const previous = wagon.predecessorId ? wagonFor(data, wagon.predecessorId) : undefined;
  const priorIds = new Set(ancestors(data, wagon).map(w => w.id));
  const pending = data.pendingItems.filter(p => priorIds.has(p.wagonId) && p.status === 'open');
  const debts = data.debts.filter(d => pending.some(p => p.id === d.pendingItemId));
  const restrictions = data.restrictions.filter(
    r => priorIds.has(r.wagonId) && r.status === 'open' && (r.blocksExecution || r.blocksTerminality),
  );
  const uncovered: string[] = [];
  for (const prior of ancestors(data, wagon)) {
    const all = data.activities.filter(a => a.wagonId === prior.id);
    if (!all.some(a => a.mandatory)) uncovered.push(`${prior.number}: nenhuma atividade obrigatória cadastrada`);
    for (const a of all) {
      const incomplete =
        (a.mandatory && (a.progress < 100 || a.status !== 'completed')) ||
        data.criteria.some(c => c.activityId === a.id && c.mandatory && !c.fulfilled);
      if (incomplete && !pending.some(p => p.wagonId === prior.id && (!p.activityId || p.activityId === a.id))) uncovered.push(a.name);
    }
  }
  return {
    previous,
    pending,
    debts,
    restrictions,
    uncovered,
    normal:
      !!previous &&
      isTerminal(previous.id, data) &&
      pending.length === 0 &&
      debts.length === 0 &&
      restrictions.length === 0 &&
      uncovered.length === 0,
  };
}

/** Mutates an isolated transaction draft only. Exceptions discard every change. */
export function applyCommand(data: PlanningData, command: Command, context: CommandContext): string {
  const { actorId, today, now, newId } = context;
  validateDate(today);
  const actor = data.users.find(u => u.id === actorId);
  if (!actor || actor.role === 'viewer') throw new Error('Seu perfil permite apenas consulta.');
  const base = (): RecordBase => ({ id: newId(), createdAt: now, updatedAt: now });
  const checkWork = (workId: string) => {
    if (!data.works.some(w => w.id === workId) || !actor.workIds.includes(workId)) throw new Error('Você não tem acesso a esta obra.');
  };
  const workOf = (wagon: Wagon) => {
    const sequence = data.sequences.find(s => s.id === wagon.sequenceId);
    if (!sequence) throw new Error('Sequência não encontrada.');
    checkWork(sequence.workId);
    return sequence.workId;
  };
  /** Semana encerrada do curto prazo: depois da terça-feira seguinte, só admin inclui, edita ou exclui
   * linhas (`week-lock.ts`). O apontamento (Realizado, causa, justificativa) fica livre. */
  const guardWeek = (weekStart: string) => {
    if (canEditWeek(weekStart, today, actor.role)) return;
    const start = startOfWeek(weekStart);
    const br = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
    throw new Error(
      `A semana de ${br(start)} a ${br(addDays(start, 5))} foi encerrada em ${br(weekLockLastDay(start))}: só administradores podem alterá-la.`,
    );
  };
  const responsible = (id: string, workId: string) => {
    if (!data.users.some(u => u.id === id && u.workIds.includes(workId))) throw new Error('Responsável deve pertencer à obra.');
  };
  const ensureExecution = (wagon: Wagon, activityId?: string) => {
    if (!data.releases.some(r => r.wagonId === wagon.id)) throw new Error('Libere o vagão antes de registrar execução.');
    if (
      data.restrictions.some(
        r =>
          r.wagonId === wagon.id &&
          r.status === 'open' &&
          r.blocksExecution &&
          (!r.activityId || !activityId || r.activityId === activityId),
      )
    )
      throw new Error('Resolva a restrição de execução antes de avançar.');
  };
  const checkActivity = (input: ActivityInput, wagon: Wagon) => {
    const workId = workOf(wagon);
    responsible(input.responsibleId, workId);
    requireText(input.name, 'Nome da atividade');
    validatePeriod(input.plannedStart, input.plannedEnd);
    if (input.plannedStart < wagon.plannedStart || input.plannedEnd > wagon.plannedEnd)
      throw new Error('A previsão da atividade deve estar dentro do período do vagão.');
    if (!data.locations.some(l => l.id === input.locationId && l.workId === workId)) throw new Error('Local deve pertencer à obra.');
    if (!Number.isFinite(input.weight) || input.weight <= 0) throw new Error('Peso deve ser positivo.');
  };
  const checkReopen = (wagon: Wagon, reason?: string) => {
    if (isTerminal(wagon.id, data)) {
      if (!actsAsManager(actor.role)) throw new Error('Somente gestor ou admin pode reabrir um vagão terminal.');
      requireText(reason ?? '', 'Justificativa de reabertura');
    }
  };
  const touch = (record: RecordBase) => {
    record.updatedAt = now;
  };
  const planFor = (id: string) => {
    const plan = data.plans.find(p => p.id === id);
    if (!plan) throw new Error('Plano não encontrado.');
    return plan;
  };
  const taskFor = (id: string) => {
    const task = data.planTasks.find(t => t.id === id);
    if (!task) throw new Error('Linha do plano não encontrada.');
    return task;
  };
  /** A equipe da linha da semana é opcional; quando vem, tem que ser da obra. */
  const teamOf = (teamId: string | null | undefined, workId: string) => {
    if (!teamId) return undefined;
    const team = data.teams.find(t => t.id === teamId && t.workId === workId);
    if (!team) throw new Error('Equipe deve pertencer à obra.');
    return team.id;
  };
  /** O local da linha (05/11/2026) é opcional. Os locais são os da Linha de Balanço, que não vêm no planejamento
   * carregado: aqui só se confere o formato; a chave estrangeira do banco recusa um local que não existe, e a
   * tela só oferece os locais da própria obra. */
  const localIdOf = (localId: string | null | undefined) => {
    if (localId === null || localId === undefined || localId === '') return undefined;
    if (typeof localId !== 'string' || localId.length > 100) throw new Error('Local inválido.');
    return localId;
  };
  /** NC da FVS (09/12/2026): o id da NC aparado; vazio ou nulo = linha comum. A NC vive no banco da FVS, então
   * aqui só se confere o formato (texto curto), não a existência. */
  const fvsNcIdOf = (fvsNcId: string | null | undefined) => {
    if (fvsNcId === null || fvsNcId === undefined) return undefined;
    if (typeof fvsNcId !== 'string') throw new Error('NC da FVS inválida.');
    const trimmed = fvsNcId.trim();
    if (!trimmed) return undefined;
    if (trimmed.length > 80) throw new Error('NC da FVS inválida.');
    return trimmed;
  };
  const weekIds = (ids: unknown) => {
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) throw new Error('Ordem das linhas inválida.');
    if (ids.length > MAX_WEEK_ROWS) throw new Error(`Ordene até ${MAX_WEEK_ROWS} linhas de cada vez.`);
    return ids as string[];
  };
  /** Grava a posição de cada linha da semana na ordem `ids` (`orderPositions`); só a linha cuja posição
   * mudou é tocada, e só ela viaja na gravação. */
  const companyOf = (row: WeeklyCommitment) => commitmentCompanyOf(row, data.teams);
  const saveOrder = (workId: string, weekStart: string, ids: string[]) => {
    const week = data.commitments.filter(c => c.workId === workId && c.weekStart === weekStart);
    const positions = orderPositions(week, ids, companyOf);
    for (const row of week) {
      const order = positions.get(row.id);
      if (order === row.order) continue;
      row.order = order;
      touch(row);
    }
  };
  let entityId = '';
  let wagonId: string | undefined;
  const beforeTerminal = new Set(data.wagons.filter(w => isTerminal(w.id, data)).map(w => w.id));
  /** O apontamento de uma linha, usado pelo comando unitário e pelo lote. Sem trava de semana encerrada:
   * o Realizado, a causa e a justificativa podem ser lançados ou corrigidos a qualquer momento (decisão do
   * usuário, 09/10/2026); a trava vale para as linhas. Corrigir o apontamento é trocar a célula. */
  const recordFulfillment = (item: FulfillmentRecord) => {
    const commitment = data.commitments.find(c => c.id === item.commitmentId);
    if (!commitment) throw new Error('Compromisso não encontrado.');
    checkWork(commitment.workId);
    let cause: NonFulfillmentCause | undefined;
    if (!item.fulfilled) {
      cause = NON_FULFILLMENT_CAUSES.find(option => option === requireText(item.cause ?? '', 'Causa do não cumprimento'));
      if (!cause) throw new Error('Causa fora da lista de causas de não cumprimento.');
    }
    Object.assign(commitment, {
      fulfilled: item.fulfilled,
      cause,
      justification: item.justification?.trim() || undefined,
      recordedAt: now,
      recordedBy: actorId,
    });
    touch(commitment);
    return commitment;
  };
  /** Limpar o apontamento: mesma regra, sem trava de semana encerrada, porque limpar é corrigir a célula.
   * Os cinco campos vão juntos: o adaptador grava null no que ficou undefined. */
  const clearFulfillment = (commitmentId: string) => {
    const commitment = data.commitments.find(c => c.id === commitmentId);
    if (!commitment) throw new Error('Compromisso não encontrado.');
    checkWork(commitment.workId);
    Object.assign(commitment, {
      fulfilled: undefined,
      cause: undefined,
      justification: undefined,
      recordedAt: undefined,
      recordedBy: undefined,
    });
    touch(commitment);
    return commitment;
  };
  switch (command.type) {
    case 'create_work': {
      if (!actsAsManager(actor.role)) throw new Error('Somente gestor ou admin pode cadastrar obras.');
      const code = requireText(command.code, 'Código');
      if (data.works.some(w => w.code.toLowerCase() === code.toLowerCase())) throw new Error('Código de obra já utilizado.');
      if (
        command.previsionProjectId &&
        (!PREVISION_PROJECT_ID.test(command.previsionProjectId) ||
          data.works.some(w => canonicalPrevisionId(w.previsionProjectId) === command.previsionProjectId))
      )
        throw new Error('Projeto Prevision inválido ou já vinculado.');
      const work = {
        ...base(),
        name: requireText(command.name, 'Nome'),
        code,
        description: '',
        active: true,
        previsionProjectId: command.previsionProjectId,
      };
      data.works.push(work);
      actor.workIds.push(work.id);
      entityId = work.id;
      break;
    }
    case 'create_sequence': {
      checkWork(command.workId);
      requireText(command.name, 'Nome');
      if (!Number.isInteger(command.taktDays) || command.taktDays <= 0 || command.taktDays > 365)
        throw new Error('Takt deve ter entre 1 e 365 dias.');
      const sequence = {
        ...base(),
        workId: command.workId,
        name: command.name.trim(),
        defaultTaktDays: command.taktDays,
        calendar: command.calendar,
      };
      data.sequences.push(sequence);
      entityId = sequence.id;
      break;
    }
    case 'create_location': {
      checkWork(command.workId);
      const name = requireText(command.name, 'Local');
      if (data.locations.some(l => l.workId === command.workId && l.name.toLowerCase() === name.toLowerCase()))
        throw new Error('Local já cadastrado.');
      const location = { ...base(), workId: command.workId, name, code: '' };
      data.locations.push(location);
      entityId = location.id;
      break;
    }
    case 'create_wagon': {
      const sequence = data.sequences.find(s => s.id === command.sequenceId);
      if (!sequence) throw new Error('Sequência não encontrada.');
      checkWork(sequence.workId);
      responsible(command.responsibleId, sequence.workId);
      validatePeriod(command.plannedStart, command.plannedEnd);
      if (!Number.isInteger(command.number) || command.number <= 0) throw new Error('Número deve ser inteiro positivo.');
      const existing = data.wagons.filter(w => w.sequenceId === sequence.id);
      if (existing.length > 0 && !command.predecessorId) throw new Error('Selecione o último vagão como predecessor.');
      const previous = command.predecessorId ? wagonFor(data, command.predecessorId) : undefined;
      if (previous && (previous.sequenceId !== sequence.id || previous.plannedEnd >= command.plannedStart))
        throw new Error('O período deve começar após o predecessor da mesma sequência.');
      const taktDays = periodDays(command.plannedStart, command.plannedEnd, sequence.calendar === 'business_days');
      if (!taktDays) throw new Error('O período precisa conter dias de produção.');
      const wagon = {
        ...base(),
        sequenceId: sequence.id,
        number: command.number,
        predecessorId: command.predecessorId,
        plannedStart: command.plannedStart,
        plannedEnd: command.plannedEnd,
        taktDays,
        responsibleIds: [command.responsibleId],
      };
      data.wagons.push(wagon);
      validateSequence(data.wagons);
      entityId = wagon.id;
      wagonId = wagon.id;
      break;
    }
    case 'edit_wagon': {
      const wagon = wagonFor(data, command.wagonId);
      const workId = workOf(wagon);
      if (wagon.actualStart || data.releases.some(r => r.wagonId === wagon.id))
        throw new Error('Só é possível replanejar vagões ainda não liberados.');
      responsible(command.responsibleId, workId);
      validatePeriod(command.plannedStart, command.plannedEnd);
      if (data.activities.some(a => a.wagonId === wagon.id && (a.plannedStart < command.plannedStart || a.plannedEnd > command.plannedEnd)))
        throw new Error('O novo período deve conter todas as atividades.');
      const previous = data.wagons.find(w => w.id === wagon.predecessorId);
      const next = data.wagons.find(w => w.predecessorId === wagon.id);
      if ((previous && previous.plannedEnd >= command.plannedStart) || (next && next.plannedStart <= command.plannedEnd))
        throw new Error('O período não pode sobrepor seus vizinhos.');
      const seq = data.sequences.find(s => s.id === wagon.sequenceId)!;
      const taktDays = periodDays(command.plannedStart, command.plannedEnd, seq.calendar === 'business_days');
      if (!taktDays) throw new Error('O período precisa conter dias de produção.');
      Object.assign(wagon, {
        plannedStart: command.plannedStart,
        plannedEnd: command.plannedEnd,
        taktDays,
        responsibleIds: [command.responsibleId],
      });
      touch(wagon);
      entityId = wagon.id;
      wagonId = wagon.id;
      break;
    }
    case 'create_activity': {
      const wagon = wagonFor(data, command.wagonId);
      checkActivity(command.activity, wagon);
      checkReopen(wagon, command.reason);
      const activity: Activity = {
        ...base(),
        ...command.activity,
        name: command.activity.name.trim(),
        wagonId: wagon.id,
        progress: 0,
        status: 'not_started',
        origin: 'manual',
      };
      data.activities.push(activity);
      entityId = activity.id;
      wagonId = wagon.id;
      break;
    }
    case 'update_activity': {
      const activity = data.activities.find(a => a.id === command.activityId);
      if (!activity) throw new Error('Atividade não encontrada.');
      const wagon = wagonFor(data, activity.wagonId);
      checkActivity(command.activity, wagon);
      const next = { ...activity, ...command.activity, progress: command.progress, status: command.status };
      validateActivity(next);
      if (command.progress > activity.progress || (command.status === 'completed' && activity.status !== 'completed'))
        ensureExecution(wagon, activity.id);
      if (command.status !== 'not_started' && activity.status === 'not_started') ensureExecution(wagon, activity.id);
      if (command.status === 'not_started' && command.progress !== 0) throw new Error('Atividade não iniciada deve ter progresso zero.');
      if (isTerminal(wagon.id, data)) checkReopen(wagon, command.reason);
      if (command.progress < activity.progress || (activity.status === 'completed' && command.status !== 'completed'))
        requireText(command.reason ?? '', 'Justificativa da correção');
      // Atividade fatiada entre vagões (id termina em "#N"): mexer no peso de uma fatia
      // subtrai a diferença da fatia seguinte, para as partes continuarem somando o peso
      // original da atividade inteira em vez de inflar o progresso ponderado do vagão.
      const weightDelta = next.weight - activity.weight;
      const sliceMatch = activity.previsionExternalId?.match(/^(.+)#(\d+)$/);
      if (weightDelta !== 0 && sliceMatch) {
        const [, base, index] = sliceMatch;
        const sibling = data.activities.find(a => a.previsionExternalId === `${base}#${Number(index) + 1}`);
        if (sibling) {
          const siblingWeight = sibling.weight - weightDelta;
          if (siblingWeight <= 0) throw new Error(`Esse ajuste zeraria o peso da fatia seguinte (${sibling.name}). Reduza menos.`);
          sibling.weight = Math.round(siblingWeight * 100) / 100;
          touch(sibling);
        }
      }
      Object.assign(activity, next);
      touch(activity);
      if ((activity.progress > 0 || activity.status !== 'not_started') && !wagon.actualStart) {
        wagon.actualStart = today;
        touch(wagon);
      }
      entityId = activity.id;
      wagonId = wagon.id;
      break;
    }
    case 'create_criterion': {
      const activity = data.activities.find(a => a.id === command.activityId);
      if (!activity) throw new Error('Atividade não encontrada.');
      const wagon = wagonFor(data, activity.wagonId);
      workOf(wagon);
      checkReopen(wagon, command.reason);
      const criterion = {
        ...base(),
        activityId: activity.id,
        description: requireText(command.description, 'Critério'),
        mandatory: command.mandatory,
        fulfilled: false,
      };
      data.criteria.push(criterion);
      entityId = criterion.id;
      wagonId = wagon.id;
      break;
    }
    case 'set_criterion': {
      const criterion = data.criteria.find(c => c.id === command.criterionId);
      if (!criterion) throw new Error('Critério não encontrado.');
      const activity = data.activities.find(a => a.id === criterion.activityId)!;
      const wagon = wagonFor(data, activity.wagonId);
      workOf(wagon);
      if (!command.fulfilled) checkReopen(wagon, command.reason);
      else ensureExecution(wagon, activity.id);
      criterion.fulfilled = command.fulfilled;
      criterion.confirmedAt = command.fulfilled ? now : undefined;
      criterion.confirmedBy = command.fulfilled ? actorId : undefined;
      touch(criterion);
      entityId = criterion.id;
      wagonId = wagon.id;
      break;
    }
    case 'create_pending':
    case 'create_restriction': {
      const wagon = wagonFor(data, command.wagonId);
      const workId = workOf(wagon);
      checkReopen(wagon, command.reason);
      responsible(command.responsibleId, workId);
      const activity = command.activityId ? data.activities.find(a => a.id === command.activityId && a.wagonId === wagon.id) : undefined;
      if (command.activityId && !activity) throw new Error('Atividade não pertence ao vagão.');
      const leadTimeDays = command.type === 'create_restriction' ? command.leadTimeDays : undefined;
      let dueDate = command.dueDate;
      if (leadTimeDays !== undefined) {
        if (!activity) throw new Error('Vincule a pendência a uma atividade para calcular o limite pelo lead time.');
        if (!Number.isInteger(leadTimeDays) || leadTimeDays < 0)
          throw new Error('Lead time deve ser um número inteiro de dias, zero ou mais.');
        dueDate = leadTimeDeadline(activity.plannedStart, leadTimeDays);
      }
      validateDate(dueDate);
      const record = {
        ...base(),
        wagonId: wagon.id,
        activityId: command.activityId,
        description: requireText(command.description, 'Descrição'),
        responsibleId: command.responsibleId,
        dueDate,
        blocksTerminality: command.blocksTerminality,
        status: 'open' as const,
      };
      if (command.type === 'create_pending') data.pendingItems.push(record);
      else data.restrictions.push({ ...record, blocksExecution: command.blocksExecution, boardStatus: 'identificada', leadTimeDays });
      entityId = record.id;
      wagonId = wagon.id;
      break;
    }
    case 'resolve_pending':
    case 'resolve_restriction': {
      const record =
        command.type === 'resolve_pending'
          ? data.pendingItems.find(p => p.id === command.pendingId)
          : data.restrictions.find(r => r.id === command.restrictionId);
      if (!record) throw new Error('Registro não encontrado.');
      const wagon = wagonFor(data, record.wagonId);
      workOf(wagon);
      if (record.status === 'resolved') throw new Error('Registro já resolvido.');
      requireText(command.resolution, 'Descrição da resolução');
      record.status = 'resolved';
      Object.assign(record, { resolution: command.resolution.trim(), resolvedAt: now });
      if (command.type === 'resolve_restriction') (record as Restriction).boardStatus = 'resolvida';
      touch(record);
      entityId = record.id;
      wagonId = wagon.id;
      break;
    }
    case 'release': {
      const wagon = wagonFor(data, command.wagonId);
      const workId = workOf(wagon);
      if (data.releases.some(r => r.wagonId === wagon.id)) throw new Error('Vagão já liberado.');
      const assessment = assessRelease(data, wagon.id);
      if (command.mode === 'initial' && wagon.predecessorId) throw new Error('Liberação inicial só vale para o primeiro vagão.');
      if (command.mode !== 'initial' && !wagon.predecessorId) throw new Error('Utilize liberação inicial.');
      if (assessment.restrictions.length) throw new Error('Resolva as restrições impeditivas dos antecessores.');
      if (command.mode === 'normal' && !assessment.normal)
        throw new Error('Liberação normal exige predecessor terminal e nenhuma dívida ou pendência herdada.');
      if (command.mode === 'exceptional') {
        if (!actsAsManager(actor.role)) throw new Error('Somente gestor ou admin pode liberar excepcionalmente.');
        requireText(command.justification ?? '', 'Justificativa');
        responsible(command.responsibleId ?? '', workId);
        validateDate(command.dueDate ?? '');
        if (command.dueDate! <= today) throw new Error('O prazo de regularização deve ser futuro.');
        if (assessment.uncovered.length)
          throw new Error('Registre pendências para todas as condições não atendidas: ' + assessment.uncovered.join(', '));
        if (!assessment.pending.length) throw new Error('Sem pendências: utilize a liberação normal.');
      }
      const release = {
        ...base(),
        wagonId: wagon.id,
        predecessorId: wagon.predecessorId,
        type: command.mode,
        authorizedBy: actorId,
        releasedAt: now,
        justification: command.mode === 'exceptional' ? command.justification!.trim() : undefined,
        regularizationResponsibleId: command.mode === 'exceptional' ? command.responsibleId : undefined,
        dueDate: command.mode === 'exceptional' ? command.dueDate : undefined,
        acceptedPendingIds: command.mode === 'exceptional' ? assessment.pending.map(p => p.id) : [],
        acknowledgedDebtIds: assessment.debts.map(d => d.id),
      };
      data.releases.push(release);
      if (command.mode === 'exceptional')
        for (const pending of assessment.pending) {
          if (!data.debts.some(d => d.pendingItemId === pending.id))
            data.debts.push({
              ...base(),
              pendingItemId: pending.id,
              releaseId: release.id,
              responsibleId: command.responsibleId!,
              dueDate: command.dueDate!,
            });
        }
      entityId = release.id;
      wagonId = wagon.id;
      break;
    }
    case 'import_activities': {
      const wagon = wagonFor(data, command.wagonId);
      const workId = workOf(wagon);
      responsible(command.responsibleId, workId);
      checkReopen(wagon, command.reason);
      if (!PREVISION_PROJECT_ID.test(command.projectId)) throw new Error('Projeto Prevision inválido.');
      const work = data.works.find(w => w.id === workId)!;
      if (
        (work.previsionProjectId && canonicalPrevisionId(work.previsionProjectId) !== command.projectId) ||
        data.works.some(w => w.id !== workId && canonicalPrevisionId(w.previsionProjectId) === command.projectId)
      )
        throw new Error('A obra selecionada não corresponde ao vínculo com este projeto Prevision.');
      if (!command.rows.length) throw new Error('Selecione ao menos uma atividade.');
      work.previsionProjectId = command.projectId;
      touch(work);
      for (const row of command.rows) {
        const externalId = `${command.projectId}:${row.externalId}`;
        if (data.activities.some(a => a.previsionExternalId === externalId))
          throw new Error(`Atividade ${row.name} já importada. Nenhuma alteração foi aplicada.`);
        validatePeriod(row.plannedStart, row.plannedEnd);
        if (row.plannedStart < wagon.plannedStart || row.plannedEnd > wagon.plannedEnd)
          throw new Error('Selecione um vagão cujo período contenha integralmente as atividades.');
        if (row.progress > 0) ensureExecution(wagon);
        const locationName = requireText(row.location, 'Local');
        let location = data.locations.find(l => l.workId === workId && l.name === locationName);
        if (!location) {
          location = { ...base(), workId, name: locationName, code: '' };
          data.locations.push(location);
        }
        const activity: Activity = {
          ...base(),
          wagonId: wagon.id,
          name: requireText(row.name, 'Atividade'),
          locationId: location.id,
          responsibleId: command.responsibleId,
          plannedStart: row.plannedStart,
          plannedEnd: row.plannedEnd,
          progress: row.progress,
          status: row.progress === 100 ? 'completed' : row.progress > 0 ? 'in_progress' : 'not_started',
          weight: typeof row.weight === 'number' && row.weight > 0 ? row.weight : 1,
          mandatory: true,
          origin: 'prevision',
          previsionExternalId: externalId,
        };
        validateActivity(activity);
        data.activities.push(activity);
        // External completion never implies locally accepted terminality.
        data.criteria.push({
          ...base(),
          activityId: activity.id,
          description: 'Conferência local da atividade importada',
          mandatory: true,
          fulfilled: false,
        });
        if (row.progress > 0 && !wagon.actualStart) {
          wagon.actualStart = today;
          touch(wagon);
        }
      }
      entityId = wagon.id;
      wagonId = wagon.id;
      break;
    }
    case 'create_team':
    case 'update_team': {
      const existing = command.type === 'update_team' ? data.teams.find(t => t.id === command.teamId) : undefined;
      if (command.type === 'update_team' && !existing) throw new Error('Equipe não encontrada.');
      const workId = command.type === 'create_team' ? command.workId : existing!.workId;
      checkWork(workId);
      const name = requireText(command.name, 'Nome da equipe');
      const company = requireText(command.company, 'Empresa');
      if (!Number.isInteger(command.weeklyCapacity) || command.weeklyCapacity <= 0)
        throw new Error('Capacidade deve ser um número inteiro positivo de atividades por semana.');
      if (
        data.teams.some(
          t =>
            t.id !== existing?.id &&
            t.workId === workId &&
            t.name.toLowerCase() === name.toLowerCase() &&
            t.company.toLowerCase() === company.toLowerCase(),
        )
      )
        throw new Error('Equipe já cadastrada nesta obra para esta empresa.');
      const fields = { company, name, weeklyCapacity: command.weeklyCapacity };
      if (existing) {
        Object.assign(existing, fields);
        touch(existing);
        entityId = existing.id;
      } else {
        const team = { ...base(), workId, ...fields };
        data.teams.push(team);
        entityId = team.id;
      }
      break;
    }
    case 'delete_team': {
      const team = data.teams.find(t => t.id === command.teamId);
      if (!team) throw new Error('Equipe não encontrada.');
      checkWork(team.workId);
      // Apagar a equipe deixaria atividade e compromisso apontando para o vazio.
      if (data.activities.some(a => a.teamId === team.id))
        throw new Error('Esta equipe está atribuída a atividades. Troque o recurso delas antes de excluir.');
      if (data.planTasks.some(t => taskTeamIds(t).includes(team.id)))
        throw new Error('Esta equipe está vinculada ao médio prazo ou a uma linha de base. Preserve o cadastro enquanto houver vínculos.');
      if (data.commitments.some(c => c.teamId === team.id))
        throw new Error('Esta equipe tem compromissos na planilha semanal. Remova a alocação antes de excluir a equipe.');
      data.teams = data.teams.filter(t => t.id !== team.id);
      entityId = team.id;
      break;
    }
    case 'assign_team': {
      const activity = data.activities.find(a => a.id === command.activityId);
      if (!activity) throw new Error('Atividade não encontrada.');
      const wagon = wagonFor(data, activity.wagonId);
      const workId = workOf(wagon);
      if (command.teamId && !data.teams.some(t => t.id === command.teamId && t.workId === workId))
        throw new Error('Equipe deve pertencer à obra.');
      activity.teamId = command.teamId ?? undefined;
      touch(activity);
      entityId = activity.id;
      wagonId = wagon.id;
      break;
    }
    case 'record_progress': {
      const activity = data.activities.find(a => a.id === command.activityId);
      if (!activity) throw new Error('Atividade não encontrada.');
      const wagon = wagonFor(data, activity.wagonId);
      workOf(wagon);
      if (!Number.isFinite(command.progress) || command.progress < 0 || command.progress > 100)
        throw new Error('Progresso deve ficar entre 0 e 100.');
      if (command.progress > activity.progress) ensureExecution(wagon, activity.id);
      if (command.progress < activity.progress) requireText(command.reason ?? '', 'Justificativa da correção');
      if (command.progress < 100 && isTerminal(wagon.id, data)) checkReopen(wagon, command.reason);
      const status =
        command.progress === 100 ? ('completed' as const) : command.progress > 0 ? ('in_progress' as const) : ('not_started' as const);
      Object.assign(activity, { progress: command.progress, status });
      validateActivity(activity);
      touch(activity);
      // O escalar da atividade é só o valor corrente; a série datada fica em progressEntries.
      data.progressEntries.push({
        ...base(),
        activityId: activity.id,
        recordedDate: today,
        progress: command.progress,
        recordedBy: actorId,
      });
      if (activity.status !== 'not_started' && !wagon.actualStart) {
        wagon.actualStart = today;
        touch(wagon);
      }
      entityId = activity.id;
      wagonId = wagon.id;
      break;
    }
    case 'create_commitment': {
      // A planilha da semana não depende de cadastro nenhum: o nome e o fornecedor são escritos na
      // própria linha, a equipe é opcional e a atividade do cronograma é vínculo opcional — a
      // planilha real mistura frentes de obra com tarefas que não estão em cronograma algum.
      const workId = command.workId;
      checkWork(workId);
      const name = requireText(command.name, 'Atividade');
      if (command.activityId) {
        const linked = data.activities.find(a => a.id === command.activityId);
        if (!linked || workOf(wagonFor(data, linked.wagonId)) !== workId) throw new Error('A atividade vinculada deve ser da mesma obra.');
      }
      responsible(command.responsibleId, workId);
      validateDate(command.weekStart);
      const weekStart = startOfWeek(command.weekStart),
        weekEnd = addDays(weekStart, 6);
      guardWeek(weekStart);
      // Linha nova nasce no primeiro dia da semana: a data é editável, e o calendário vem dela.
      const startDate = command.startDate ?? weekStart,
        endDate = command.endDate ?? startDate;
      // NC da FVS (09/12/2026): a linha que nasce do painel "NCs da FVS" guarda o id da NC. A mesma NC não
      // entra duas vezes na mesma semana da obra; em outra semana pode (a que não foi feita segue adiante).
      const fvsNcId = fvsNcIdOf(command.fvsNcId);
      if (fvsNcId && data.commitments.some(c => c.workId === workId && c.weekStart === weekStart && c.fvsNcId === fvsNcId))
        throw new Error('Esta NC já está nesta semana.');
      const commitment = {
        ...base(),
        workId,
        name,
        supplier: command.supplier?.trim() ?? '',
        weekStart,
        weekEnd,
        responsibleId: command.responsibleId,
        activityId: command.activityId ?? undefined,
        teamId: teamOf(command.teamId, workId),
        ...period(startDate, endDate, weekStart, weekEnd),
        localId: localIdOf(command.localId),
        ...(fvsNcId ? { fvsNcId } : {}),
      };
      data.commitments.push(commitment);
      // Inserir no meio: a ordem de base é a da tela (`order`) ou, sem ela, a salva (`insertionOrder`).
      if (command.order !== undefined || command.beforeId) {
        const order = command.order === undefined ? undefined : weekIds(command.order);
        const week = data.commitments.filter(c => c.workId === workId && c.weekStart === weekStart);
        saveOrder(workId, weekStart, insertionOrder(week, commitment.id, command.beforeId, order, companyOf));
      }
      entityId = commitment.id;
      break;
    }
    case 'reorder_commitments': {
      checkWork(command.workId);
      validateDate(command.weekStart);
      const weekStart = startOfWeek(command.weekStart);
      // Ordem é edição da planilha: na semana encerrada, só admin.
      guardWeek(weekStart);
      saveOrder(command.workId, weekStart, weekIds(command.ids));
      entityId = command.workId;
      break;
    }
    case 'update_commitment': {
      const commitment = data.commitments.find(c => c.id === command.commitmentId);
      if (!commitment) throw new Error('Compromisso não encontrado.');
      checkWork(commitment.workId);
      // Tudo na linha é editável, inclusive a semana: mover uma linha de semana é corrigir a
      // célula, e a nova semana é que passa a conter o período.
      validateDate(command.weekStart);
      const weekStart = startOfWeek(command.weekStart),
        weekEnd = addDays(weekStart, 6);
      // As duas pontas: não se tira linha de semana encerrada nem se põe linha nela.
      guardWeek(commitment.weekStart);
      guardWeek(weekStart);
      Object.assign(commitment, {
        name: requireText(command.name, 'Atividade'),
        supplier: command.supplier?.trim() ?? '',
        teamId: teamOf(command.teamId, commitment.workId),
        weekStart,
        weekEnd,
        ...period(command.startDate, command.endDate, weekStart, weekEnd),
        // A posição é da semana de origem: na semana nova a linha entra embaixo, como a linha nova.
        order: weekStart === commitment.weekStart ? commitment.order : undefined,
        // Quem não manda o local (telas e chamadas de antes do campo) não o apaga.
        localId: command.localId === undefined ? commitment.localId : localIdOf(command.localId),
      });
      touch(commitment);
      entityId = commitment.id;
      break;
    }
    case 'record_fulfillment': {
      entityId = recordFulfillment(command).id;
      break;
    }
    case 'record_fulfillments': {
      if (!Array.isArray(command.items) || command.items.length === 0) throw new Error('Marque ao menos uma linha.');
      if (command.items.length > MAX_BULK_FULFILLMENTS) throw new Error(`Aponte até ${MAX_BULK_FULFILLMENTS} linhas de cada vez.`);
      if (new Set(command.items.map(item => item.commitmentId)).size !== command.items.length)
        throw new Error('A mesma linha aparece mais de uma vez no lote.');
      // Tudo ou nada: uma linha recusada (causa fora da lista, obra sem acesso) derruba o lote inteiro,
      // porque o rascunho é descartado com o erro. É o que a tela espera para mostrar um erro só.
      const changed = command.items.map(item => ('clear' in item ? clearFulfillment(item.commitmentId) : recordFulfillment(item)));
      entityId = changed[0].workId;
      break;
    }
    case 'clear_fulfillment': {
      entityId = clearFulfillment(command.commitmentId).id;
      break;
    }
    case 'delete_commitment': {
      const commitment = data.commitments.find(c => c.id === command.commitmentId);
      if (!commitment) throw new Error('Compromisso não encontrado.');
      checkWork(commitment.workId);
      guardWeek(commitment.weekStart);
      // A planilha permite apagar a linha, inclusive já apurada: é como se corrige um apontamento.
      data.commitments = data.commitments.filter(c => c.id !== commitment.id);
      entityId = commitment.id;
      break;
    }
    case 'create_baseline': {
      checkWork(command.workId);
      const name = requireText(command.name, 'Nome da linha de base');
      const sequenceIds = new Set(data.sequences.filter(s => s.workId === command.workId).map(s => s.id));
      const wagons = data.wagons.filter(w => sequenceIds.has(w.sequenceId));
      if (!wagons.length) throw new Error('Cadastre ao menos um vagão antes de definir a linha de base.');
      const wagonIds = new Set(wagons.map(w => w.id));
      const baseline = {
        ...base(),
        workId: command.workId,
        name,
        createdBy: actorId,
        wagons: wagons.map(w => ({ id: w.id, number: w.number, plannedStart: w.plannedStart, plannedEnd: w.plannedEnd })),
        activities: data.activities
          .filter(a => wagonIds.has(a.wagonId))
          .map(a => ({
            id: a.id,
            wagonId: a.wagonId,
            name: a.name,
            locationId: a.locationId,
            plannedStart: a.plannedStart,
            plannedEnd: a.plannedEnd,
            weight: a.weight,
          })),
      };
      data.baselines.push(baseline);
      entityId = baseline.id;
      break;
    }
    case 'move_restriction': {
      const restriction = data.restrictions.find(r => r.id === command.restrictionId);
      if (!restriction) throw new Error('Restrição não encontrada.');
      const wagon = wagonFor(data, restriction.wagonId);
      workOf(wagon);
      if (restriction.status === 'resolved') throw new Error('Restrição resolvida não volta ao quadro.');
      if (command.boardStatus !== 'identificada' && command.boardStatus !== 'em_tratativa')
        throw new Error('Coluna inválida: resolver a restrição exige registrar a resolução.');
      restriction.boardStatus = command.boardStatus;
      touch(restriction);
      entityId = restriction.id;
      wagonId = wagon.id;
      break;
    }
    case 'create_plan': {
      checkWork(command.workId);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(command.month)) throw new Error('Informe o mês no formato AAAA-MM.');
      // 16/11/2026: a obra pode ter mais de um cronograma no mesmo mês; o nome repetido ganha " (2)".
      const source = command.copyFrom === undefined ? undefined : planFor(command.copyFrom);
      if (source) {
        if (isLegalizationPlan(source)) throw new Error('Copie de um cronograma do mês, não do Gantt de legalização.');
        if (source.workId !== command.workId) throw new Error('O plano de origem deve ser da mesma obra.');
        if (source.baselineOf || source.frozenAt) throw new Error('Copie de um plano vivo, não de uma linha de base.');
        if (source.month > command.month) throw new Error('O plano de origem deve ser do mesmo mês ou de um mês anterior ao novo plano.');
      }
      const plan: MediumTermPlan = {
        ...base(),
        workId: command.workId,
        month: command.month,
        name: uniquePlanName(data.plans, command.workId, command.month, command.name),
        createdBy: actorId,
        ...(source ? { copiedFromPlanId: source.id, ...(source.calendar ? { calendar: structuredClone(source.calendar) } : {}) } : {}),
      };
      data.plans.push(plan);
      if (source) {
        const copy = copyPlanForward(
          data.planTasks.filter(t => t.planId === source.id),
          data.planDependencies.filter(l => data.planTasks.some(t => t.planId === source.id && t.id === l.successorId)),
          plan,
          base,
        );
        data.planTasks.push(...copy.tasks);
        data.planDependencies.push(...copy.links);
      }
      entityId = plan.id;
      break;
    }
    case 'import_plan': {
      checkWork(command.workId);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(command.month)) throw new Error('Informe o mês no formato AAAA-MM.');
      const fileName = requireText(command.fileName, 'Arquivo');
      if (!Array.isArray(command.tasks) || !command.tasks.length) throw new Error('O arquivo não tem tarefas para importar.');
      if (command.tasks.length > MAX_IMPORTED_TASKS || !Array.isArray(command.links) || command.links.length > MAX_IMPORTED_LINKS)
        throw new Error(`A importação aceita até ${MAX_IMPORTED_TASKS} tarefas e ${MAX_IMPORTED_LINKS} vínculos.`);
      if (!Array.isArray(command.resources) || command.resources.length > MAX_IMPORTED_TASKS)
        throw new Error('Lista de recursos inválida.');
      const calendar = structuredClone(command.calendar);
      validateCalendar(calendar);
      const plan: MediumTermPlan = {
        ...base(),
        workId: command.workId,
        month: command.month,
        name: uniquePlanName(data.plans, command.workId, command.month, command.name),
        createdBy: actorId,
        calendar,
      };
      // Recursos: equipe existente da obra, equipe criada agora (ou reaproveitada, se já houver uma com
      // o mesmo nome e empresa) ou nenhum.
      const teamOf = new Map<string, string>();
      let teamsCreated = 0;
      for (const resource of command.resources) {
        const name = typeof resource?.name === 'string' ? resource.name.trim() : '';
        if (!name || teamOf.has(name)) continue;
        if (resource.teamId) {
          if (!data.teams.some(t => t.id === resource.teamId && t.workId === command.workId))
            throw new Error(`Recurso "${name}": equipe deve pertencer à obra.`);
          teamOf.set(name, resource.teamId);
        } else if (resource.create) {
          const teamName = requireText(resource.create.name, `Nome da equipe do recurso "${name}"`);
          const company = requireText(resource.create.company, `Empresa do recurso "${name}"`);
          const same = data.teams.find(
            t =>
              t.workId === command.workId &&
              t.name.trim().toLowerCase() === teamName.toLowerCase() &&
              t.company.trim().toLowerCase() === company.toLowerCase(),
          );
          if (same) teamOf.set(name, same.id);
          else {
            const team = { ...base(), workId: command.workId, name: teamName, company, weeklyCapacity: IMPORTED_TEAM_CAPACITY };
            data.teams.push(team);
            teamOf.set(name, team.id);
            teamsCreated++;
          }
        }
      }
      const idOf = new Map<string, string>();
      const tasks: PlanTask[] = command.tasks.map((input, index) => {
        const row = `Linha ${index + 1}`;
        if (typeof input?.key !== 'string' || !input.key || idOf.has(input.key))
          throw new Error(`${row}: identificador repetido no arquivo.`);
        const id = newId();
        idOf.set(input.key, id);
        if (!Number.isFinite(input.progress) || input.progress < 0 || input.progress > 100)
          throw new Error(`${row}: % concluída deve ficar entre 0 e 100.`);
        if (!Number.isInteger(input.level) || input.level < 0 || input.level > (index ? command.tasks[index - 1].level + 1 : 0))
          throw new Error(`${row}: hierarquia inválida.`);
        validatePeriod(input.plannedStart, input.plannedEnd);
        const constraint = constraintOf({ constraintType: input.constraintType, constraintDate: input.constraintDate });
        validateConstraint(constraint);
        if (input.deadline) validateDate(input.deadline);
        if (input.actualStart) validateDate(input.actualStart);
        if (input.actualEnd) validateDate(input.actualEnd);
        const summary = command.tasks[index + 1]?.level > input.level;
        if (summary && (constraint.type !== 'ASAP' || input.deadline))
          throw new Error(`${row}: tarefa-resumo não recebe restrição nem prazo final; informe nas subtarefas.`);
        if (summary && (input.actualStart || input.actualEnd))
          throw new Error(`${row}: tarefa-resumo não recebe início ou término real; informe nas subtarefas.`);
        if (input.actualEnd && !input.actualStart) throw new Error(`${row}: término real exige início real.`);
        if (input.actualStart && input.actualEnd && input.actualStart > input.actualEnd)
          throw new Error(`${row}: início real não pode ser depois do término real.`);
        if (input.actualEnd && input.progress !== 100) throw new Error(`${row}: tarefa com término real deve estar 100% concluída.`);
        if (!summary && input.progress > 0 && !input.actualStart) throw new Error(`${row}: tarefa com % concluído precisa de início real.`);
        const notes = typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim() : undefined;
        return {
          ...base(),
          id,
          planId: plan.id,
          name: requireText(input.name, `${row}: nome`),
          plannedStart: input.plannedStart,
          plannedEnd: input.plannedEnd,
          progress: input.progress,
          level: input.level,
          order: index + 1,
          teamId: (input.resource && teamOf.get(input.resource.trim())) || undefined,
          notes,
          duration: input.duration,
          constraintType: constraint.type === 'ASAP' ? undefined : constraint.type,
          constraintDate: constraintNeedsDate(constraint.type) ? constraint.date : undefined,
          deadline: input.deadline || undefined,
          actualStart: input.actualStart || undefined,
          actualEnd: input.actualEnd || undefined,
          version: 1,
        };
      });
      const pairs = new Set<string>();
      const links: PlanDependency[] = command.links.map((input, index) => {
        const predecessorId = idOf.get(input?.predecessorKey),
          successorId = idOf.get(input?.successorKey);
        if (!predecessorId || !successorId) throw new Error(`Vínculo ${index + 1}: tarefa inexistente no arquivo.`);
        if (predecessorId === successorId) throw new Error(`Vínculo ${index + 1}: uma linha não pode depender de si mesma.`);
        if (pairs.has(`${predecessorId}>${successorId}`)) throw new Error(`Vínculo ${index + 1}: vínculo repetido.`);
        pairs.add(`${predecessorId}>${successorId}`);
        if (!LINK_TYPES.includes(input.type)) throw new Error(`Vínculo ${index + 1}: tipo deve ser TI, II, TT ou IT.`);
        if (!Number.isInteger(input.lagDays) || Math.abs(input.lagDays) > 365)
          throw new Error(`Vínculo ${index + 1}: a defasagem vai de -365 a 365 dias.`);
        return {
          ...base(),
          predecessorId,
          successorId,
          type: input.type,
          lagDays: input.lagDays,
          lagBusiness: input.lagBusiness !== false,
        };
      });
      // As datas gravadas são as do motor, como em qualquer revisão: o arquivo dá durações, vínculos,
      // restrições e datas reais, e a rede é refeita aqui (ciclo no arquivo cai na mensagem do motor).
      const calculated = scheduleTasks(tasks, links, calendar);
      data.plans.push(plan);
      data.planTasks.push(...calculated);
      data.planDependencies.push(...links);
      // Linha de base do Project: um plano congelado com as datas de base de cada linha que as tem.
      // Folha sem base fica fora (no Project ela aparece sem base); resumo entra sempre, para a
      // estrutura continuar a mesma.
      const withBaseline = command.tasks.filter(t => t.baseline);
      let baselineId: string | undefined;
      if (command.baselineName?.trim() && withBaseline.length) {
        const frozen: MediumTermPlan = {
          ...base(),
          calendar: structuredClone(calendar),
          version: 0,
          workId: plan.workId,
          month: plan.month,
          name: command.baselineName.trim(),
          baselineOf: plan.id,
          frozenAt: now,
          createdBy: actorId,
        };
        const copies = new Map<string, string>();
        command.tasks.forEach((input, index) => {
          const summary = command.tasks[index + 1]?.level > input.level;
          if (!input.baseline && !summary) return;
          if (input.baseline) validatePeriod(input.baseline.start, input.baseline.end);
          const live = calculated.find(t => t.id === idOf.get(input.key))!;
          const copy: PlanTask = {
            ...live,
            ...base(),
            planId: frozen.id,
            sourceTaskId: live.id,
            plannedStart: input.baseline?.start ?? live.plannedStart,
            plannedEnd: input.baseline?.end ?? live.plannedEnd,
            progress: 0,
            actualStart: undefined,
            actualEnd: undefined,
          };
          copies.set(live.id, copy.id);
          data.planTasks.push(copy);
        });
        for (const link of links)
          if (copies.has(link.predecessorId) && copies.has(link.successorId))
            data.planDependencies.push({
              ...link,
              ...base(),
              predecessorId: copies.get(link.predecessorId)!,
              successorId: copies.get(link.successorId)!,
            });
        data.plans.push(frozen);
        baselineId = frozen.id;
      }
      data.history.push({
        id: newId(),
        entityId: plan.id,
        entityType: 'planning',
        action: 'plan_import',
        authorId: actorId,
        occurredAt: now,
        changes: {
          fileName,
          tasks: calculated.length,
          links: links.length,
          teamsCreated,
          baselineId: baselineId ?? null,
        },
      });
      entityId = plan.id;
      break;
    }
    case 'create_legalization_plan': {
      checkWork(command.workId);
      validateDate(command.deliveryDate);
      if (command.template !== 'atr' && command.template !== 'blank') throw new Error('Escolha o modelo ATR ou em branco.');
      if (data.plans.some(p => p.workId === command.workId && isLegalizationPlan(p) && !p.baselineOf))
        throw new Error('Esta obra já tem um Gantt de legalização.');
      const plan: MediumTermPlan = {
        ...base(),
        workId: command.workId,
        month: legalizationMonth(command.deliveryDate),
        name: command.name?.trim() || LEGALIZATION_DEFAULT_NAME,
        createdBy: actorId,
        kind: LEGALIZATION_KIND,
        deliveryDate: command.deliveryDate,
      };
      const built = buildLegalizationTasks({
        planId: plan.id,
        deliveryDate: command.deliveryDate,
        template: command.template,
        newId: () => base().id,
        now,
      });
      data.plans.push(plan);
      data.planTasks.push(...built.tasks);
      data.planDependencies.push(...built.links);
      entityId = plan.id;
      break;
    }
    case 'update_legalization_plan': {
      const plan = planFor(command.planId);
      checkWork(plan.workId);
      if (!isLegalizationPlan(plan) || plan.baselineOf || plan.frozenAt) throw new Error('Gantt de legalização não encontrado.');
      validateDate(command.deliveryDate);
      const previous = plan.deliveryDate;
      // O prazo final que acompanhava a entrega anda junto; os outros prazos finais ficam.
      for (const task of data.planTasks)
        if (task.planId === plan.id && previous && task.deadline === previous && task.deadline !== command.deliveryDate) {
          task.deadline = command.deliveryDate;
          task.version = (task.version ?? 0) + 1;
          touch(task);
        }
      plan.deliveryDate = command.deliveryDate;
      plan.month = legalizationMonth(command.deliveryDate);
      if (command.name !== undefined) plan.name = command.name.trim() || LEGALIZATION_DEFAULT_NAME;
      plan.version = (plan.version ?? 0) + 1;
      touch(plan);
      entityId = plan.id;
      break;
    }
    case 'delete_plan': {
      const plan = planFor(command.planId);
      checkWork(plan.workId);
      if (data.plans.some(p => p.baselineOf === plan.id))
        throw new Error('Este plano tem linhas de base salvas. Exclua-as antes de excluir o plano.');
      const taskIds = new Set(data.planTasks.filter(t => t.planId === plan.id).map(t => t.id));
      data.planDependencies = data.planDependencies.filter(d => !taskIds.has(d.predecessorId) && !taskIds.has(d.successorId));
      data.planTasks = data.planTasks.filter(t => !taskIds.has(t.id));
      data.plans = data.plans.filter(p => p.id !== plan.id);
      entityId = plan.id;
      break;
    }
    case 'freeze_plan_baseline': {
      const plan = planFor(command.planId);
      checkWork(plan.workId);
      if (plan.baselineOf) throw new Error('Esta já é uma linha de base.');
      const tasks = data.planTasks.filter(t => t.planId === plan.id);
      if (!tasks.length) throw new Error('Preencha o plano antes de definir a linha de base.');
      // A linha de base é o próprio plano congelado: mesma estrutura, aberta no mesmo cronograma.
      const frozen = {
        ...base(),
        calendar: structuredClone(plan.calendar ?? DEFAULT_CALENDAR),
        version: plan.version ?? 0,
        workId: plan.workId,
        month: plan.month,
        name: requireText(command.name, 'Nome da linha de base'),
        baselineOf: plan.id,
        frozenAt: now,
        createdBy: actorId,
        // A linha de base do Gantt de legalização continua dele: fora das listas do plano do mês.
        ...(isLegalizationPlan(plan) ? { kind: LEGALIZATION_KIND, deliveryDate: plan.deliveryDate } : {}),
      };
      data.plans.push(frozen);
      const copies = new Map<string, string>();
      for (const task of tasks) {
        const copy = { ...task, ...base(), planId: frozen.id, sourceTaskId: task.id };
        copies.set(task.id, copy.id);
        data.planTasks.push(copy);
      }
      const links = data.planDependencies.filter(d => copies.has(d.predecessorId) && copies.has(d.successorId));
      for (const link of links)
        data.planDependencies.push({
          ...link,
          ...base(),
          predecessorId: copies.get(link.predecessorId)!,
          successorId: copies.get(link.successorId)!,
        });
      entityId = frozen.id;
      break;
    }
    case 'save_plan_revision': {
      const plan = planFor(command.planId);
      checkWork(plan.workId);
      if (plan.frozenAt || plan.baselineOf) throw new Error('Linha de base não aceita edição.');
      const reason = requireText(command.reason, 'Motivo da atualização');
      if (planSnapshot(plan, data.planTasks, data.planDependencies) !== command.expectedSnapshot)
        throw new Error('Outra pessoa alterou o cronograma. Atualize a página antes de salvar novamente; nenhuma alteração foi gravada.');
      if (!Array.isArray(command.tasks) || command.tasks.length > 3000 || !Array.isArray(command.links) || command.links.length > 10000)
        throw new Error('Revisão excede o limite de 3000 tarefas ou 10000 vínculos.');
      const before = data.planTasks.filter(t => t.planId === plan.id);
      const ids = new Set<string>();
      const tasks = command.tasks.map((input, index) => {
        if (
          typeof input.id !== 'string' ||
          !input.id ||
          ids.has(input.id) ||
          data.planTasks.some(t => t.id === input.id && t.planId !== plan.id)
        )
          throw new Error('Identificador de tarefa inválido ou repetido.');
        ids.add(input.id);
        const old = before.find(t => t.id === input.id);
        // O histórico só chega carregado nos testes em memória: no banco ele fica fora do snapshot
        // desde 01/10/2026, e os ids são UUIDs gerados no navegador, que não se repetem.
        if (!old && data.history.some(h => h.entityId === input.id)) throw new Error('Identificador de tarefa já utilizado.');
        if (!Number.isFinite(input.progress) || input.progress < 0 || input.progress > 100)
          throw new Error('Progresso deve ficar entre 0 e 100.');
        if (!Number.isInteger(input.level) || input.level < 0 || input.level > (index ? command.tasks[index - 1].level + 1 : 0))
          throw new Error('Hierarquia inválida.');
        if (input.teamId && !data.teams.some(t => t.id === input.teamId && t.workId === plan.workId))
          throw new Error('Equipe deve pertencer à obra.');
        // Recursos adicionais (17/11/2026): mesma regra do primeiro, sem repetir e sem ficar à frente dele.
        const extraTeamIds = Array.isArray(input.extraTeamIds)
          ? [...new Set(input.extraTeamIds.filter(id => typeof id === 'string' && id && id !== input.teamId))]
          : [];
        if (extraTeamIds.length > 20) throw new Error('Tarefa com recursos demais (máximo de 21).');
        if (extraTeamIds.some(id => !data.teams.some(t => t.id === id && t.workId === plan.workId)))
          throw new Error('Equipe deve pertencer à obra.');
        const summaryRow = command.tasks[index + 1]?.level > input.level;
        // Local (11/12/2026): o id de um dos "Locais da obra". Os locais não vêm no planejamento carregado (ficam
        // na Linha de Balanço), então aqui só se confere o formato; a tela oferece só os da obra e mostra vazio o
        // id que saiu da lista.
        if (input.localId !== undefined && input.localId !== null && (typeof input.localId !== 'string' || input.localId.length > 64))
          throw new Error(`Linha ${index + 1}: local inválido.`);
        const teamIds = [input.teamId || undefined, ...extraTeamIds].filter((id): id is string => !!id);
        validatePeriod(input.plannedStart, input.plannedEnd);
        const constraint = constraintOf(input);
        validateConstraint(constraint);
        if (input.deadline) validateDate(input.deadline);
        const summary = command.tasks[index + 1]?.level > input.level;
        if (summary && old && input.progress !== old.progress) throw new Error('Progresso de resumo é calculado.');
        if (input.actualStart) validateDate(input.actualStart);
        if (input.actualEnd) validateDate(input.actualEnd);
        const row = `Linha ${index + 1}`;
        if (summary && (constraint.type !== 'ASAP' || input.deadline))
          throw new Error(`${row}: tarefa-resumo não recebe restrição nem prazo final; informe nas subtarefas.`);
        if (summary && (input.actualStart || input.actualEnd))
          throw new Error(`${row}: tarefa-resumo não recebe início ou término real; informe nas subtarefas.`);
        if (input.actualEnd && !input.actualStart) throw new Error(`${row}: término real exige início real.`);
        if (input.actualStart && input.actualEnd && input.actualStart > input.actualEnd)
          throw new Error(`${row}: início real não pode ser depois do término real.`);
        if (input.actualEnd && input.progress !== 100) throw new Error(`${row}: tarefa com término real deve estar 100% concluída.`);
        if (!summary && input.progress > 0 && !input.actualStart) throw new Error(`${row}: tarefa com % concluído precisa de início real.`);
        return {
          ...base(),
          ...old,
          id: input.id,
          planId: plan.id,
          name: requireText(input.name, 'Nome'),
          plannedStart: input.plannedStart,
          plannedEnd: input.plannedEnd,
          progress: input.progress,
          level: input.level,
          order: index + 1,
          teamId: teamIds[0],
          extraTeamIds: !summaryRow && teamIds.length > 1 ? teamIds.slice(1) : undefined,
          notes: typeof input.notes === 'string' ? input.notes : undefined,
          duration: input.duration,
          // A restrição só fica no formato atual: o `anchorStart` antigo some da linha gravada.
          anchorStart: undefined,
          constraintType: constraint.type === 'ASAP' ? undefined : constraint.type,
          constraintDate: constraintNeedsDate(constraint.type) ? constraint.date : undefined,
          deadline: input.deadline || undefined,
          actualStart: input.actualStart || undefined,
          actualEnd: input.actualEnd || undefined,
          timeline: input.timeline === true || undefined,
          lobServiceId: typeof input.lobServiceId === 'string' && input.lobServiceId ? input.lobServiceId : undefined,
          localId: input.localId || undefined,
          version: (old?.version ?? 0) + 1,
          updatedAt: now,
        };
      });
      const linkIds = new Set<string>();
      const links = command.links.map(input => {
        if (
          !input.id ||
          linkIds.has(input.id) ||
          data.planDependencies.some(l => l.id === input.id && !before.some(t => t.id === l.successorId))
        )
          throw new Error('Identificador de vínculo inválido.');
        linkIds.add(input.id);
        return {
          ...base(),
          id: input.id,
          predecessorId: input.predecessorId,
          successorId: input.successorId,
          type: input.type,
          lagDays: input.lagDays,
          lagBusiness: input.lagBusiness !== false,
        };
      });
      const calculated = scheduleTasks(tasks, links, command.calendar);
      for (const task of calculated) {
        const submitted = tasks.find(t => t.id === task.id)!;
        if (submitted.plannedStart !== task.plannedStart || submitted.plannedEnd !== task.plannedEnd)
          throw new Error('Datas divergentes do cálculo. Revise o rascunho antes de salvar.');
      }
      const revision = newId();
      for (const id of new Set([...before.map(t => t.id), ...calculated.map(t => t.id)])) {
        const old = before.find(t => t.id === id),
          next = calculated.find(t => t.id === id);
        const changes: Record<string, unknown> = {};
        for (const field of [
          'name',
          'plannedStart',
          'plannedEnd',
          'duration',
          'anchorStart',
          'constraintType',
          'constraintDate',
          'deadline',
          'actualStart',
          'actualEnd',
          'teamId',
          'extraTeamIds',
          'localId',
          'notes',
          'progress',
          'level',
          'order',
        ] as const) {
          if (JSON.stringify(old?.[field]) !== JSON.stringify(next?.[field]))
            changes[field] = { before: old?.[field] ?? null, after: next?.[field] ?? null };
        }
        const oldLinks = data.planDependencies
          .filter(l => l.successorId === id)
          .map(({ predecessorId, type, lagDays, lagBusiness }) => ({ predecessorId, type, lagDays, lagBusiness }));
        const nextLinks = links
          .filter(l => l.successorId === id)
          .map(({ predecessorId, type, lagDays, lagBusiness }) => ({ predecessorId, type, lagDays, lagBusiness }));
        if (JSON.stringify(oldLinks) !== JSON.stringify(nextLinks)) changes.predecessors = { before: oldLinks, after: nextLinks };
        if (Object.keys(changes).length)
          data.history.push({
            id: newId(),
            entityId: id,
            entityType: 'planning',
            action: 'plan_task_revision',
            authorId: actorId,
            occurredAt: now,
            changes: { revision, planId: plan.id, reason, fields: changes },
          });
      }
      const oldIds = new Set(before.map(t => t.id));
      data.planTasks = [...data.planTasks.filter(t => t.planId !== plan.id), ...calculated];
      data.planDependencies = [...data.planDependencies.filter(l => !oldIds.has(l.successorId)), ...links];
      data.history.push({
        id: revision,
        entityId: plan.id,
        entityType: 'planning',
        action: 'plan_revision',
        authorId: actorId,
        occurredAt: now,
        changes: { reason, calendar: { before: plan.calendar ?? DEFAULT_CALENDAR, after: command.calendar } },
      });
      plan.calendar = structuredClone(command.calendar);
      plan.version = (plan.version ?? 0) + 1;
      touch(plan);
      return plan.id;
    }
    case 'create_plan_task':
    case 'update_plan_task': {
      const plan = command.type === 'create_plan_task' ? planFor(command.planId) : planFor(taskFor(command.taskId).planId);
      const workId = plan.workId;
      checkWork(workId);
      if (plan.frozenAt) throw new Error('Linha de base é um retrato congelado e não aceita edição.');
      const name = requireText(command.name, 'Nome da linha');
      validatePeriod(command.plannedStart, command.plannedEnd);
      if (command.teamId && !data.teams.some(t => t.id === command.teamId && t.workId === workId))
        throw new Error('Equipe deve pertencer à obra.');
      if (command.activityId) {
        const linked = data.activities.find(a => a.id === command.activityId);
        if (!linked || workOf(wagonFor(data, linked.wagonId)) !== workId) throw new Error('A atividade vinculada deve ser da mesma obra.');
      }
      const fields = {
        name,
        plannedStart: command.plannedStart,
        plannedEnd: command.plannedEnd,
        teamId: command.teamId ?? undefined,
        activityId: command.activityId ?? undefined,
      };
      if (command.type === 'create_plan_task') {
        const siblings = data.planTasks.filter(t => t.planId === plan.id);
        const order = Math.max(0, ...siblings.map(t => t.order)) + 1;
        // A linha nova continua no recuo da última: quem está detalhando um item segue detalhando.
        const last = siblings
          .slice()
          .sort((a, b) => a.order - b.order)
          .at(-1);
        const asked = Number.isFinite(command.level) ? Math.max(0, Math.trunc(command.level as number)) : (last?.level ?? 0);
        const level = Math.min(asked, (last?.level ?? -1) + 1);
        const task = { ...base(), planId: plan.id, ...fields, progress: 0, order, level };
        data.planTasks.push(task);
        entityId = task.id;
      } else {
        if (!Number.isFinite(command.progress) || command.progress < 0 || command.progress > 100)
          throw new Error('Progresso deve ficar entre 0 e 100.');
        const task = taskFor(command.taskId);
        Object.assign(task, fields, { progress: command.progress });
        touch(task);
        entityId = task.id;
      }
      break;
    }
    case 'indent_plan_task':
    case 'outdent_plan_task': {
      const task = taskFor(command.taskId);
      const plan = planFor(task.planId);
      checkWork(plan.workId);
      if (plan.frozenAt) throw new Error('Linha de base é um retrato congelado e não aceita edição.');
      const rows = ordered(data, plan.id);
      const at = rows.findIndex(t => t.id === task.id);
      const family = subtree(rows, at);
      if (command.type === 'indent_plan_task') {
        const previous = rows[at - 1];
        // Virar subitem é virar filho da linha de cima: sem linha de cima, não há de quem ser filho.
        if (!previous) throw new Error('A primeira linha do plano não pode ser subitem.');
        if (task.level > previous.level) throw new Error('Esta linha já é subitem da linha acima.');
      } else if (task.level === 0) throw new Error('Esta linha já está no nível mais alto.');
      // O recuo move a linha e tudo que está debaixo dela: subitem de subitem acompanha o pai.
      const shift = command.type === 'indent_plan_task' ? 1 : -1;
      for (const member of family) {
        member.level += shift;
        touch(member);
      }
      entityId = task.id;
      break;
    }
    case 'delete_plan_task': {
      const task = taskFor(command.taskId);
      const plan = planFor(task.planId);
      checkWork(plan.workId);
      if (plan.frozenAt) throw new Error('Linha de base é um retrato congelado e não aceita edição.');
      // Apagar um item apaga os subitens dele: deixá-los órfãos reescreveria a estrutura por conta.
      const rows = ordered(data, plan.id);
      const removed = new Set(
        subtree(
          rows,
          rows.findIndex(t => t.id === task.id),
        ).map(t => t.id),
      );
      data.planDependencies = data.planDependencies.filter(d => !removed.has(d.predecessorId) && !removed.has(d.successorId));
      data.planTasks = data.planTasks.filter(t => !removed.has(t.id));
      entityId = task.id;
      break;
    }
    case 'set_plan_task_note': {
      const task = taskFor(command.taskId);
      const plan = planFor(task.planId);
      checkWork(plan.workId);
      if (plan.frozenAt) throw new Error('Linha de base é um retrato congelado e não aceita edição.');
      if (command.note.length > 2000) throw new Error('Anotação muito longa: use até 2000 caracteres.');
      task.notes = command.note.trim() || undefined;
      touch(task);
      entityId = task.id;
      break;
    }
    case 'link_plan_tasks': {
      const predecessor = taskFor(command.predecessorId),
        successor = taskFor(command.successorId);
      if (predecessor.id === successor.id) throw new Error('Uma linha não pode depender de si mesma.');
      if (predecessor.planId !== successor.planId) throw new Error('As linhas ligadas devem ser do mesmo plano.');
      const plan = planFor(successor.planId);
      checkWork(plan.workId);
      if (plan.frozenAt) throw new Error('Linha de base é um retrato congelado e não aceita edição.');
      if (data.planDependencies.some(d => d.predecessorId === predecessor.id && d.successorId === successor.id))
        throw new Error('Essa dependência já existe. Edite a existente para trocar o tipo ou a defasagem.');
      const reaches = (from: string, target: string, seen = new Set<string>()): boolean => {
        if (from === target) return true;
        if (seen.has(from)) return false;
        seen.add(from);
        return data.planDependencies.filter(d => d.predecessorId === from).some(d => reaches(d.successorId, target, seen));
      };
      if (reaches(successor.id, predecessor.id)) throw new Error('Essa ligação criaria um ciclo entre as linhas.');
      const linkType = command.linkType ?? 'TI';
      if (!LINK_TYPES.includes(linkType)) throw new Error('Tipo de vínculo deve ser TI, II, TT ou IT.');
      const lagDays = command.lagDays ?? 0;
      if (!Number.isInteger(lagDays) || Math.abs(lagDays) > 365) throw new Error('A defasagem vai de -365 a 365 dias.');
      const dependency = {
        ...base(),
        predecessorId: predecessor.id,
        successorId: successor.id,
        type: linkType,
        lagDays,
        lagBusiness: command.lagBusiness !== false,
      };
      data.planDependencies.push(dependency);
      entityId = dependency.id;
      break;
    }
    case 'replace_plan_predecessors': {
      const task = taskFor(command.taskId);
      const plan = planFor(task.planId);
      checkWork(plan.workId);
      if (plan.frozenAt) throw new Error('Linha de base é um retrato congelado e não aceita edição.');
      if (!Array.isArray(command.links) || command.links.length > 100) throw new Error('Informe no máximo 100 predecessoras por operação.');
      // Valida em uma cópia: até uma chamada direta mantém o estado intacto em caso de erro.
      const draft = structuredClone(data);
      const before = data.planDependencies.filter(d => d.successorId === task.id);
      draft.planDependencies = draft.planDependencies.filter(d => d.successorId !== task.id);
      for (const link of command.links)
        applyCommand(
          draft,
          {
            type: 'link_plan_tasks',
            predecessorId: link.predecessorId,
            successorId: task.id,
            linkType: link.linkType,
            lagDays: link.lagDays,
            lagBusiness: link.lagBusiness,
          },
          context,
        );
      data.planDependencies = draft.planDependencies;
      data.history.push({
        id: newId(),
        entityId: task.id,
        entityType: 'planning',
        action: 'plan_predecessors_changed',
        authorId: actorId,
        occurredAt: now,
        changes: { before, after: data.planDependencies.filter(d => d.successorId === task.id) },
      });
      entityId = task.id;
      break;
    }
    case 'unlink_plan_tasks': {
      const dependency = data.planDependencies.find(d => d.id === command.dependencyId);
      if (!dependency) throw new Error('Dependência não encontrada.');
      const plan = planFor(taskFor(dependency.successorId).planId);
      checkWork(plan.workId);
      if (plan.frozenAt) throw new Error('Linha de base é um retrato congelado e não aceita edição.');
      data.planDependencies = data.planDependencies.filter(d => d.id !== dependency.id);
      entityId = dependency.id;
      break;
    }
    case 'link_activities': {
      const predecessor = data.activities.find(a => a.id === command.predecessorId);
      const successor = data.activities.find(a => a.id === command.successorId);
      if (!predecessor || !successor) throw new Error('Atividade não encontrada.');
      if (predecessor.id === successor.id) throw new Error('Uma atividade não pode depender de si mesma.');
      const workOfActivity = (activity: Activity) => workOf(wagonFor(data, activity.wagonId));
      if (workOfActivity(predecessor) !== workOfActivity(successor)) throw new Error('As atividades ligadas devem ser da mesma obra.');
      if (data.dependencies.some(d => d.predecessorId === predecessor.id && d.successorId === successor.id))
        throw new Error('Essa dependência já existe.');
      // Se a predecessora já é alcançável a partir da sucessora, a ligação fecharia um laço.
      const reaches = (from: string, target: string, seen = new Set<string>()): boolean => {
        if (from === target) return true;
        if (seen.has(from)) return false;
        seen.add(from);
        return data.dependencies.filter(d => d.predecessorId === from).some(d => reaches(d.successorId, target, seen));
      };
      if (reaches(successor.id, predecessor.id)) throw new Error('Essa ligação criaria um ciclo entre as atividades.');
      const dependency = { ...base(), predecessorId: predecessor.id, successorId: successor.id };
      data.dependencies.push(dependency);
      entityId = dependency.id;
      wagonId = successor.wagonId;
      break;
    }
    case 'unlink_activities': {
      const dependency = data.dependencies.find(d => d.id === command.dependencyId);
      if (!dependency) throw new Error('Dependência não encontrada.');
      const successor = data.activities.find(a => a.id === dependency.successorId);
      if (successor) {
        workOf(wagonFor(data, successor.wagonId));
        wagonId = successor.wagonId;
      }
      data.dependencies = data.dependencies.filter(d => d.id !== dependency.id);
      entityId = dependency.id;
      break;
    }
    case 'set_activity_note': {
      const activity = data.activities.find(a => a.id === command.activityId);
      if (!activity) throw new Error('Atividade não encontrada.');
      const wagon = wagonFor(data, activity.wagonId);
      workOf(wagon);
      if (typeof command.note !== 'string') throw new Error('Anotação inválida.');
      if (command.note.length > 2000) throw new Error('Anotação muito longa: use até 2000 caracteres.');
      activity.notes = command.note.trim() || undefined;
      touch(activity);
      entityId = activity.id;
      wagonId = wagon.id;
      break;
    }
    case 'create_ifc_model': {
      checkWork(command.workId);
      const name = requireText(command.name, 'Nome do modelo');
      if (data.ifcModels.some(m => m.workId === command.workId && m.name.toLowerCase() === name.toLowerCase()))
        throw new Error('Modelo já cadastrado nesta obra.');
      const model = { ...base(), workId: command.workId, name, discipline: requireText(command.discipline, 'Disciplina') };
      data.ifcModels.push(model);
      entityId = model.id;
      break;
    }
    case 'update_ifc_model': {
      // Renomear o modelo (e corrigir a disciplina) não mexe nas versões: elas seguem com o nome do
      // arquivo enviado, e as composições do federado mostram o nome novo.
      const model = data.ifcModels.find(m => m.id === command.modelId);
      if (!model) throw new Error('Modelo não encontrado.');
      checkWork(model.workId);
      const name = requireText(command.name, 'Nome do modelo');
      if (name.length > 120) throw new Error('O nome do modelo passa de 120 caracteres.');
      if (data.ifcModels.some(m => m.id !== model.id && m.workId === model.workId && m.name.toLowerCase() === name.toLowerCase()))
        throw new Error('Já existe um modelo com esse nome nesta obra.');
      model.name = name;
      model.discipline = requireText(command.discipline, 'Disciplina');
      touch(model);
      entityId = model.id;
      break;
    }
    case 'add_ifc_version': {
      const model = data.ifcModels.find(m => m.id === command.modelId);
      if (!model) throw new Error('Modelo não encontrado.');
      checkWork(model.workId);
      const fileName = requireText(command.fileName, 'Nome do arquivo');
      if (!/\.ifc$/i.test(fileName)) throw new Error('O repositório armazena apenas modelos IFC.');
      // Sem arquivo guardado a versão vale pelas tabelas transcritas; com arquivo, o caminho é único.
      const storagePath = command.storagePath?.trim() || undefined;
      // Só o caminho que o upload-url gerou para este modelo (ver domain/ifc-storage.ts).
      if (storagePath && !isIfcStoragePathOf(storagePath, model, 'ifc')) throw new Error(IFC_PATH_INVALIDO);
      if (storagePath && data.ifcVersions.some(v => v.storagePath === storagePath)) throw new Error('Esta versão já foi registrada.');
      if (!Number.isFinite(command.fileSize) || command.fileSize <= 0) throw new Error('Arquivo vazio.');
      // Versões anteriores nunca são substituídas: cada envio empilha uma nova.
      const version = Math.max(0, ...data.ifcVersions.filter(v => v.modelId === model.id).map(v => v.version)) + 1;
      const storeys = [...new Set((command.storeys ?? []).filter(s => typeof s === 'string' && s.trim()).map(s => s.trim()))];
      const record = {
        ...base(),
        modelId: model.id,
        version,
        fileName,
        fileSize: command.fileSize,
        storagePath,
        uploadedBy: actorId,
        storeys,
        elementCount: Number.isFinite(command.elementCount) ? command.elementCount : 0,
      };
      data.ifcVersions.push(record);
      entityId = record.id;
      break;
    }
    case 'create_link_rule': {
      checkWork(command.workId);
      const serviceName = requireText(command.serviceName, 'Serviço');
      if (!Array.isArray(command.criteria) || !command.criteria.length) throw new Error('Informe ao menos um critério.');
      for (const criterion of command.criteria) {
        if (criterion.property !== 'pavimento' && criterion.property !== 'tipo')
          throw new Error('Propriedade ainda não suportada nas regras.');
        if (criterion.operator !== 'igual' && criterion.operator !== 'contem') throw new Error('Operador inválido.');
        requireText(criterion.value, 'Valor do critério');
      }
      const order = Math.max(0, ...data.linkRules.filter(r => r.workId === command.workId).map(r => r.order)) + 1;
      const rule = {
        ...base(),
        workId: command.workId,
        order,
        serviceName,
        criteria: command.criteria.map(c => ({ ...c, value: c.value.trim() })),
      };
      data.linkRules.push(rule);
      entityId = rule.id;
      break;
    }
    case 'delete_link_rule': {
      const rule = data.linkRules.find(r => r.id === command.ruleId);
      if (!rule) throw new Error('Regra não encontrada.');
      checkWork(rule.workId);
      data.linkRules = data.linkRules.filter(r => r.id !== rule.id);
      entityId = rule.id;
      break;
    }
    case 'grant_access':
    case 'revoke_access': {
      if (actor.role !== 'admin') throw new Error('Somente administradores podem gerenciar acessos.');
      const target = data.users.find(u => u.id === command.userId);
      if (!target) throw new Error('Usuário não encontrado.');
      if (!data.works.some(w => w.id === command.workId)) throw new Error('Obra não encontrada.');
      if (command.type === 'grant_access') {
        if (!target.workIds.includes(command.workId)) target.workIds.push(command.workId);
      } else {
        if (target.role === 'admin')
          throw new Error('Administradores veem todas as obras. Para tirar uma obra, mude antes o papel da pessoa.');
        target.workIds = target.workIds.filter(id => id !== command.workId);
      }
      touch(target);
      entityId = target.id;
      break;
    }
    case 'set_role': {
      if (actor.role !== 'admin') throw new Error('Somente administradores podem alterar papéis.');
      const target = data.users.find(u => u.id === command.userId);
      if (!target) throw new Error('Usuário não encontrado.');
      if (target.id === actorId && command.role !== 'admin') throw new Error('Você não pode remover seu próprio acesso de administrador.');
      target.role = command.role;
      touch(target);
      entityId = target.id;
      break;
    }
    case 'set_module_access': {
      // Módulos em desenvolvimento liberados por pessoa, escolhidos pelo admin na tela de usuários.
      if (actor.role !== 'admin') throw new Error('Somente administradores liberam módulos.');
      const target = data.users.find(u => u.id === command.userId);
      if (!target) throw new Error('Usuário não encontrado.');
      if (typeof command.enabled !== 'boolean') throw new Error('Informe se o módulo fica liberado ou bloqueado.');
      if (!grantableSection(command.section)) throw new Error('Esse módulo não é liberado por pessoa.');
      // 20/12/2026: módulos e permissões vêm das classes de usuário (rota `/api/admin/classes`); por pessoa ficam só
      // os avisos por e-mail (regra 6 do modelo das classes).
      if (!isNoticeSection(command.section)) throw new Error(CLASS_MODULES_MESSAGE);
      const current = new Set(target.modules ?? []);
      if (command.enabled) current.add(command.section);
      else current.delete(command.section);
      target.modules = normalizeModules([...current]);
      touch(target);
      entityId = target.id;
      break;
    }
    case 'set_access_batch': {
      // Tudo ou nada, como o apontamento em lote: uma pessoa, obra ou módulo inválido recusa o lote inteiro,
      // porque o rascunho é descartado com o erro.
      if (actor.role !== 'admin') throw new Error('Somente administradores podem gerenciar acessos.');
      if (typeof command.enabled !== 'boolean') throw new Error('Informe se o acesso fica liberado ou revogado.');
      const list = (value: unknown, what: string) => {
        if (value === undefined) return [];
        if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) throw new Error(`Lista de ${what} inválida.`);
        return [...new Set(value as string[])];
      };
      const userIds = list(command.userIds, 'usuários');
      const workIds = list(command.workIds, 'obras');
      const sections = list(command.sections, 'módulos');
      if (!userIds.length) throw new Error('Selecione ao menos um usuário.');
      if (!workIds.length && !sections.length) throw new Error('Escolha ao menos uma obra ou um módulo.');
      for (const workId of workIds) if (!data.works.some(w => w.id === workId)) throw new Error('Obra não encontrada.');
      for (const section of sections) if (!grantableSection(section)) throw new Error('Esse módulo não é liberado por pessoa.');
      for (const section of sections) if (!isNoticeSection(section)) throw new Error(CLASS_MODULES_MESSAGE);
      const targets = userIds.map(id => {
        const target = data.users.find(u => u.id === id);
        if (!target) throw new Error('Usuário não encontrado.');
        return target;
      });
      // Só quem muda é regravado: quem já está como o lote pede fica intacto.
      for (const target of targets) {
        const change = accessBatchChange(target, { workIds, sections, enabled: command.enabled });
        if (!change) continue;
        Object.assign(target, change);
        touch(target);
      }
      entityId = targets[0].id;
      break;
    }
    case 'set_takt': {
      const sequence = data.sequences.find(s => s.id === command.sequenceId);
      if (!sequence) throw new Error('Sequência não encontrada.');
      if (actor.role !== 'admin') checkWork(sequence.workId);
      if (!Number.isInteger(command.taktDays) || command.taktDays <= 0 || command.taktDays > 365)
        throw new Error('Takt deve ter entre 1 e 365 dias.');
      sequence.defaultTaktDays = command.taktDays;
      touch(sequence);
      entityId = sequence.id;
      break;
    }
    case 'set_sequence_start': {
      const sequence = data.sequences.find(s => s.id === command.sequenceId);
      if (!sequence) throw new Error('Sequência não encontrada.');
      if (actor.role !== 'admin') checkWork(sequence.workId);
      if (command.startDate !== null) validateDate(command.startDate);
      sequence.startDate = command.startDate ?? undefined;
      touch(sequence);
      entityId = sequence.id;
      break;
    }
    case 'regenerate_sequence': {
      const sequence = data.sequences.find(s => s.id === command.sequenceId);
      if (!sequence) throw new Error('Sequência não encontrada.');
      const workId = sequence.workId;
      checkWork(workId);
      responsible(command.responsibleId, workId);
      const work = data.works.find(w => w.id === workId)!;
      if (work.previsionProjectId && canonicalPrevisionId(work.previsionProjectId) !== command.projectId)
        throw new Error('A obra selecionada não corresponde ao vínculo com este projeto Prevision.');
      const plan = planSequenceRegeneration(data, command.sequenceId, command.projectId, command.rows, sequence.defaultTaktDays, today);
      if (plan.aborted) throw new Error(plan.reason);
      const removedWagons = new Set(plan.removedWagonIds),
        removedActivities = new Set(plan.removedActivityIds);
      const removedCriteria = new Set(plan.removedCriterionIds),
        removedPending = new Set(plan.removedPendingIds),
        removedRestrictions = new Set(plan.removedRestrictionIds);
      data.wagons = data.wagons.filter(w => !removedWagons.has(w.id));
      data.activities = data.activities.filter(a => !removedActivities.has(a.id));
      data.criteria = data.criteria.filter(c => !removedCriteria.has(c.id));
      data.pendingItems = data.pendingItems.filter(p => !removedPending.has(p.id));
      data.restrictions = data.restrictions.filter(r => !removedRestrictions.has(r.id));
      // Filhos da atividade removida precisam sair do rascunho: o payload trafega inteiro e
      // reinseriria linhas apontando para atividade inexistente, violando a chave estrangeira
      // e derrubando a transação toda.
      data.progressEntries = data.progressEntries.filter(p => !removedActivities.has(p.activityId));
      // A linha da planilha é do planejador, não do cronograma: ressincronizar o Prevision
      // desfaz o vínculo com a atividade removida, mas não apaga o registro da semana.
      for (const commitment of data.commitments)
        if (commitment.activityId && removedActivities.has(commitment.activityId)) {
          commitment.activityId = undefined;
          touch(commitment);
        }
      for (const task of data.planTasks)
        if (task.activityId && removedActivities.has(task.activityId)) {
          task.activityId = undefined;
          touch(task);
        }
      data.dependencies = data.dependencies.filter(d => !removedActivities.has(d.predecessorId) && !removedActivities.has(d.successorId));
      if (!work.previsionProjectId) {
        work.previsionProjectId = command.projectId;
        touch(work);
      }
      let predecessorId = plan.frozenWagonId;
      let number = plan.startNumber;
      for (const window of plan.windows) {
        const taktDays = periodDays(window.plannedStart, window.plannedEnd, sequence.calendar === 'business_days');
        if (!taktDays) continue;
        const wagon = {
          ...base(),
          sequenceId: sequence.id,
          number,
          predecessorId,
          plannedStart: window.plannedStart,
          plannedEnd: window.plannedEnd,
          taktDays,
          responsibleIds: [command.responsibleId],
        };
        data.wagons.push(wagon);
        predecessorId = wagon.id;
        number++;
        for (const member of window.members) {
          const externalId = `${command.projectId}:${member.externalId}`;
          let location = data.locations.find(l => l.workId === workId && l.name === member.location);
          if (!location) {
            location = { ...base(), workId, name: member.location, code: '' };
            data.locations.push(location);
          }
          const activity: Activity = {
            ...base(),
            wagonId: wagon.id,
            name: requireText(member.name, 'Atividade'),
            locationId: location.id,
            responsibleId: command.responsibleId,
            plannedStart: member.plannedStart,
            plannedEnd: member.plannedEnd,
            progress: member.progress,
            status: member.progress === 100 ? 'completed' : member.progress > 0 ? 'in_progress' : 'not_started',
            weight: typeof member.weight === 'number' && member.weight > 0 ? member.weight : 1,
            mandatory: true,
            origin: 'prevision',
            previsionExternalId: externalId,
          };
          validateActivity(activity);
          data.activities.push(activity);
          data.criteria.push({
            ...base(),
            activityId: activity.id,
            description: 'Conferência local da atividade importada',
            mandatory: true,
            fulfilled: false,
          });
        }
      }
      validateSequence(data.wagons);
      entityId = sequence.id;
      break;
    }
    case 'sync_long_term_plan': {
      const sequence = data.sequences.find(s => s.id === command.sequenceId);
      if (!sequence) throw new Error('Sequência não encontrada.');
      const workId = sequence.workId;
      checkWork(workId);
      responsible(command.responsibleId, workId);
      if (!Array.isArray(command.slots) || command.slots.length > 100_000) throw new Error('Plano inválido.');
      for (const slot of command.slots) {
        if (typeof slot?.key !== 'string' || !slot.key.startsWith(LONG_TERM_PREFIX)) throw new Error('Plano inválido.');
        requireText(slot.name, 'Serviço');
        requireText(slot.location, 'Pavimento');
        validatePeriod(slot.plannedStart, slot.plannedEnd);
      }
      const plan = planLongTermSync(data, sequence.id, command.slots, today);
      if (plan.aborted) throw new Error(plan.reason);
      if (!plan.wagons.length) throw new Error('O plano não tem serviço a partir da fronteira dos vagões liberados: nada a gerar.');
      const removedWagons = new Set(plan.removedWagonIds),
        removedActivities = new Set(plan.removedActivityIds);
      const removedRestrictions = new Set(plan.removedRestrictionIds),
        removedPending = new Set(plan.removedPendingIds);
      const tail = data.wagons.filter(
        w =>
          w.sequenceId === sequence.id &&
          !removedWagons.has(w.id) &&
          w.id !== plan.frozenWagonId &&
          !data.releases.some(r => r.wagonId === w.id),
      );
      data.wagons = data.wagons.filter(w => !removedWagons.has(w.id));
      data.activities = data.activities.filter(a => !removedActivities.has(a.id));
      data.criteria = data.criteria.filter(c => !removedActivities.has(c.activityId));
      data.pendingItems = data.pendingItems.filter(p => !removedPending.has(p.id));
      data.restrictions = data.restrictions.filter(r => !removedRestrictions.has(r.id));
      for (const item of [...data.pendingItems, ...data.restrictions])
        if (item.activityId && removedActivities.has(item.activityId)) {
          item.activityId = undefined;
          touch(item);
        }
      // Mesmos cuidados da regeneração pelo Prevision: o payload trafega inteiro, e filho de
      // atividade removida reinserido derrubaria a transação pela chave estrangeira.
      data.progressEntries = data.progressEntries.filter(p => !removedActivities.has(p.activityId));
      for (const commitment of data.commitments)
        if (commitment.activityId && removedActivities.has(commitment.activityId)) {
          commitment.activityId = undefined;
          touch(commitment);
        }
      for (const task of data.planTasks)
        if (task.activityId && removedActivities.has(task.activityId)) {
          task.activityId = undefined;
          touch(task);
        }
      data.dependencies = data.dependencies.filter(d => !removedActivities.has(d.predecessorId) && !removedActivities.has(d.successorId));
      const teams = data.teams.filter(t => t.workId === workId);
      const teamFor = (names: string[]) =>
        names.map(n => teams.find(t => t.name.trim().toLowerCase() === n.trim().toLowerCase())).find(Boolean)?.id;
      let predecessorId = plan.frozenWagonId;
      let number = plan.startNumber;
      // Numeração nova pode colidir no meio da troca com um vagão mantido: numera provisoriamente
      // fora da faixa e acerta no fim, antes da validação da sequência.
      for (const wagon of tail) wagon.number = -wagon.number - 1_000_000;
      for (const planned of plan.wagons) {
        let wagon = tail.find(w => w.plannedStart === planned.plannedStart);
        if (wagon)
          Object.assign(wagon, { number, predecessorId, plannedEnd: planned.plannedEnd, taktDays: planned.taktDays, updatedAt: now });
        else {
          wagon = {
            ...base(),
            sequenceId: sequence.id,
            number,
            predecessorId,
            plannedStart: planned.plannedStart,
            plannedEnd: planned.plannedEnd,
            taktDays: planned.taktDays,
            responsibleIds: [command.responsibleId],
          };
          data.wagons.push(wagon);
        }
        for (const item of planned.activities) {
          let location = data.locations.find(l => l.workId === workId && l.name === item.location);
          if (!location) {
            location = { ...base(), workId, name: item.location, code: '' };
            data.locations.push(location);
          }
          const existing = data.activities.find(a => a.previsionExternalId === item.externalId);
          if (existing) {
            Object.assign(existing, {
              wagonId: wagon.id,
              name: requireText(item.name, 'Atividade'),
              locationId: location.id,
              plannedStart: item.plannedStart,
              plannedEnd: item.plannedEnd,
              weight: item.weight > 0 ? item.weight : 1,
              origin: 'long_term' as const,
              teamId: existing.teamId ?? teamFor(item.teamNames),
              updatedAt: now,
            });
            validateActivity(existing);
          } else {
            const activity: Activity = {
              ...base(),
              wagonId: wagon.id,
              name: requireText(item.name, 'Atividade'),
              locationId: location.id,
              responsibleId: command.responsibleId,
              plannedStart: item.plannedStart,
              plannedEnd: item.plannedEnd,
              progress: 0,
              status: 'not_started',
              weight: item.weight > 0 ? item.weight : 1,
              mandatory: true,
              origin: 'long_term',
              previsionExternalId: item.externalId,
              teamId: teamFor(item.teamNames),
            };
            validateActivity(activity);
            data.activities.push(activity);
            data.criteria.push({
              ...base(),
              activityId: activity.id,
              description: 'Conferência local do serviço no pavimento',
              mandatory: true,
              fulfilled: false,
            });
          }
        }
        predecessorId = wagon.id;
        number++;
      }
      validateSequence(data.wagons);
      entityId = sequence.id;
      break;
    }
  }
  // Administrador vê todas as obras (24/11/2026): obra nova entra para todos os admins, quem vira admin
  // recebe todas e a revogação em lote não tira obra de admin. Vale para as obras carregadas neste
  // recorte; o banco garante o resto (gatilhos da migração 0058).
  for (const user of data.users) {
    if (user.role !== 'admin') continue;
    const missing = data.works.filter(w => !user.workIds.includes(w.id));
    if (!missing.length) continue;
    user.workIds = [...user.workIds, ...missing.map(w => w.id)];
    touch(user);
  }
  data.history.push({
    id: newId(),
    entityId: wagonId ?? entityId,
    entityType: wagonId ? 'wagon' : command.type === 'create_work' ? 'work' : 'planning',
    action: command.type,
    authorId: actorId,
    occurredAt: now,
    changes: {
      targetId: entityId,
      // A ordem da semana viaja inteira no comando (centenas de ids a cada arrasto); no histórico, só a contagem.
      ...(command.type === 'sync_long_term_plan'
        ? { type: command.type, sequenceId: command.sequenceId, slots: command.slots.length }
        : command.type === 'reorder_commitments'
          ? { type: command.type, workId: command.workId, weekStart: command.weekStart, rows: command.ids.length }
          : command.type === 'create_commitment' && command.order
            ? { ...command, order: command.order.length }
            : command),
    },
  });
  for (const id of beforeTerminal)
    if (!isTerminal(id, data))
      data.history.push({
        id: newId(),
        entityId: id,
        entityType: 'wagon',
        action: 'terminality_reopened',
        authorId: actorId,
        occurredAt: now,
        changes: { reason: 'reason' in command ? command.reason : undefined },
      });
  return entityId;
}
