import type {
  MediumTermPlan,
  NonFulfillmentCause,
  PlanDependency,
  PlanningData,
  PlanTask,
  Team,
  WeeklyCommitment,
} from '../../domain/entities';
import { addDays, startOfWeek } from '../../domain/validation';
import { commitmentCompanyOf } from '../../domain/agent-briefing';
import { insertionOrder, orderPositions } from '../../domain/commitment-order';
import { accessBatchChange, normalizeModules } from '../module-access';
import type { Command } from './commands';
import type { Planning } from './get-planning';
import { scopePlanning, slimForModules } from './scope-planning';

/** O comando que limpa o apontamento está sendo criado em paralelo: tipado aqui pela forma, para
 * este módulo compilar com ou sem ele na união. */
type ClearFulfillment = { type: 'clear_fulfillment'; commitmentId: string };
const isClearFulfillment = (command: Command): command is Command & ClearFulfillment =>
  (command as { type: string }).type === 'clear_fulfillment' && typeof (command as ClearFulfillment).commitmentId === 'string';

/** Comandos que a tela projeta ANTES de o servidor responder (26/10/2026): mudam linhas que já existem,
 * então a projeção não depende de id novo, e a célula mostra o valor escolhido na hora, como numa planilha.
 * Se o servidor recusar, o provedor recarrega e a célula volta. Criar linha ou equipe precisa do id do
 * servidor e continua sendo projetado depois da resposta. */
export function projectsBeforeServer(command: Command): boolean {
  switch ((command as { type: string }).type) {
    case 'record_fulfillment':
    case 'record_fulfillments':
    case 'clear_fulfillment':
    case 'update_commitment':
    case 'delete_commitment':
    // Arrastar uma linha: a planilha já mostra a ordem nova; o provedor só guarda as posições.
    case 'reorder_commitments':
    // Tela de usuários (28/10/2026): cada clique na grade de acessos esperava a recarga do planejamento
    // inteiro, que para o admin traz todas as obras.
    case 'grant_access':
    case 'revoke_access':
    case 'set_role':
    case 'set_module_access':
    // Lote da grade de usuários (08/11/2026): as células das pessoas marcadas mudam no clique.
    case 'set_access_batch':
      return true;
    default:
      return false;
  }
}

/** Projeção local de um comando já gravado no servidor, para a tela refletir a mudança sem
 * esperar a recarga de `/api/planning` (3 MB numa obra com anos de curto prazo). Cobre o
 * curto prazo, que é onde a equipe de obra sente a lentidão, e os acessos da tela de usuários; os
 * demais devolvem `null`, e o provedor segue recarregando como antes. Não valida: o servidor já aceitou o comando, e a
 * recarga que vem em seguida é a confirmação. Nunca altera o `planning` recebido. */
export function applyCommandLocally(planning: Planning, command: Command, id: string, actorId: string, now: string): Planning | null {
  const { data } = planning;
  const recorded = (c: WeeklyCommitment, item: { fulfilled: boolean; cause?: string; justification?: string }): WeeklyCommitment => ({
    ...c,
    fulfilled: item.fulfilled,
    // Cumprido não tem causa: a célula é limpa junto, como no servidor.
    cause: item.fulfilled ? undefined : (item.cause as NonFulfillmentCause | undefined),
    justification: item.justification?.trim() || undefined,
    recordedAt: now,
    recordedBy: actorId,
    updatedAt: now,
  });
  const cleared = (c: WeeklyCommitment): WeeklyCommitment => ({
    ...c,
    fulfilled: undefined,
    cause: undefined,
    justification: undefined,
    recordedAt: undefined,
    recordedBy: undefined,
    updatedAt: now,
  });
  const commitments = (next: WeeklyCommitment[]): Planning => ({ ...planning, data: { ...data, commitments: next } });
  /** As posições da semana na ordem `ids`, pela mesma regra do servidor (`orderPositions`). */
  const reordered = (list: WeeklyCommitment[], workId: string, weekStart: string, ids: string[]): WeeklyCommitment[] => {
    const inWeek = (c: WeeklyCommitment) => c.workId === workId && c.weekStart === weekStart;
    const positions = orderPositions(list.filter(inWeek), ids, row => commitmentCompanyOf(row, data.teams));
    return list.map(c => (inWeek(c) && positions.get(c.id) !== c.order ? { ...c, order: positions.get(c.id), updatedAt: now } : c));
  };
  const patch = (commitmentId: string, change: (c: WeeklyCommitment) => WeeklyCommitment): Planning | null => {
    const index = data.commitments.findIndex(c => c.id === commitmentId);
    if (index < 0) return null;
    const next = data.commitments.slice();
    next[index] = change(data.commitments[index]);
    return commitments(next);
  };
  if (isClearFulfillment(command)) return patch(command.commitmentId, cleared);
  switch (command.type) {
    case 'create_commitment': {
      // Uma recarga que correu junto com a gravação pode já ter trazido a linha: não se duplica.
      if (data.commitments.some(c => c.id === id)) return null;
      const weekStart = startOfWeek(command.weekStart);
      const startDate = command.startDate ?? weekStart;
      const next: WeeklyCommitment[] = [
        ...data.commitments,
        {
          id,
          createdAt: now,
          updatedAt: now,
          workId: command.workId,
          name: command.name.trim(),
          supplier: command.supplier?.trim() ?? '',
          weekStart,
          weekEnd: addDays(weekStart, 6),
          responsibleId: command.responsibleId,
          teamId: command.teamId ?? undefined,
          activityId: command.activityId ?? undefined,
          startDate,
          endDate: command.endDate ?? startDate,
          // Local da linha (05/11/2026), a mesma regra do servidor: vazio ou nulo = sem local.
          ...(command.localId ? { localId: command.localId } : {}),
          // NC da FVS (09/12/2026), como no servidor: o id aparado; vazio ou nulo = linha comum.
          ...(command.fvsNcId?.trim() ? { fvsNcId: command.fvsNcId.trim() } : {}),
        },
      ];
      if (command.order === undefined && !command.beforeId) return commitments(next);
      // A mesma regra do servidor (`insertionOrder`).
      const week = next.filter(c => c.workId === command.workId && c.weekStart === weekStart);
      const order = insertionOrder(week, id, command.beforeId, command.order, row => commitmentCompanyOf(row, data.teams));
      return commitments(reordered(next, command.workId, weekStart, order));
    }
    case 'reorder_commitments':
      return commitments(reordered(data.commitments, command.workId, startOfWeek(command.weekStart), command.ids));
    case 'update_commitment': {
      const weekStart = startOfWeek(command.weekStart);
      return patch(command.commitmentId, c => ({
        ...c,
        name: command.name.trim(),
        supplier: command.supplier?.trim() ?? '',
        teamId: command.teamId ?? undefined,
        weekStart,
        weekEnd: addDays(weekStart, 6),
        startDate: command.startDate,
        endDate: command.endDate,
        order: weekStart === c.weekStart ? c.order : undefined,
        // Sem `localId` no comando, o local da linha fica; nulo ou vazio tira (a mesma regra do servidor).
        localId: command.localId === undefined ? c.localId : command.localId || undefined,
        updatedAt: now,
      }));
    }
    case 'record_fulfillment':
      return patch(command.commitmentId, c => recorded(c, command));
    case 'record_fulfillments': {
      // Todas as linhas precisam existir: o servidor recusa o lote inteiro se uma faltar, e aqui vale o mesmo.
      // Os ids num conjunto (22/12/2026): o lote da barra de seleção percorria a planilha inteira por item.
      const known = new Set(data.commitments.map(c => c.id));
      if (!command.items.length || command.items.some(item => !known.has(item.commitmentId))) return null;
      const byId = new Map(command.items.map(item => [item.commitmentId, item]));
      return commitments(
        data.commitments.map(c => {
          const item = byId.get(c.id);
          if (!item) return c;
          return 'clear' in item ? cleared(c) : recorded(c, item);
        }),
      );
    }
    case 'delete_commitment': {
      if (!data.commitments.some(c => c.id === command.commitmentId)) return null;
      return commitments(data.commitments.filter(c => c.id !== command.commitmentId));
    }
    case 'create_team': {
      if (data.teams.some(t => t.id === id)) return null;
      const team: Team = {
        id,
        createdAt: now,
        updatedAt: now,
        workId: command.workId,
        company: command.company.trim(),
        name: command.name.trim(),
        weeklyCapacity: command.weeklyCapacity,
      };
      const next: PlanningData = { ...data, teams: [...data.teams, team] };
      return { ...planning, data: next };
    }
    case 'grant_access':
    case 'revoke_access':
    case 'set_role':
    case 'set_module_access': {
      // O próprio acesso muda o que `/api/planning` devolve (obras, módulos): esse espera a recarga.
      const index = data.users.findIndex(u => u.id === command.userId);
      if (index < 0 || command.userId === actorId) return null;
      const user = data.users[index];
      const changed =
        command.type === 'grant_access'
          ? { workIds: user.workIds.includes(command.workId) ? user.workIds : [...user.workIds, command.workId] }
          : command.type === 'revoke_access'
            ? { workIds: user.workIds.filter(id => id !== command.workId) }
            : command.type === 'set_role'
              ? // Quem vira admin passa a ver todas as obras, como o servidor grava.
                command.role === 'admin'
                ? { role: command.role, workIds: [...user.workIds, ...data.works.map(w => w.id).filter(id => !user.workIds.includes(id))] }
                : { role: command.role }
              : {
                  modules: normalizeModules(
                    command.enabled ? [...(user.modules ?? []), command.section] : (user.modules ?? []).filter(s => s !== command.section),
                  ),
                };
      const users = data.users.slice();
      users[index] = { ...user, ...changed, updatedAt: now };
      return { ...planning, data: { ...data, users } };
    }
    case 'set_access_batch': {
      // Mesmo critério do clique: o próprio acesso e quem a tela não conhece esperam a recarga.
      const ids = new Set(command.userIds);
      if (ids.has(actorId) || [...ids].some(userId => !data.users.some(u => u.id === userId))) return null;
      const users = data.users.map(user => {
        if (!ids.has(user.id)) return user;
        const change = accessBatchChange(user, command);
        return change ? { ...user, ...change, updatedAt: now } : user;
      });
      return { ...planning, data: { ...data, users } };
    }
    default:
      return null;
  }
}

// ——— Salvamento do cronograma do médio prazo sem a recarga inteira (22/12/2026) ———
// O cronograma salva sozinho a cada pausa de 1,2 s, e `save_plan_revision` não tem projeção local: a
// tela esperava a recarga COMPLETA do planejamento (4 a 15 MB) a cada salvamento. Projetar no navegador
// não serve: o próximo salvamento manda o `planSnapshot` do que está na tela e o servidor o compara,
// caractere a caractere, com o do banco; só o que passou pelo banco e pelo mesmo mapeador sai igual, e
// uma projeção montada aqui daria um falso "Outra pessoa alterou o cronograma". Então a rota de comandos
// relê só o plano depois de gravar (o mesmo recorte que a gravação já lê) e devolve este retalho, que a
// tela encaixa no planejamento em memória. `tests/plan-save-patch.test.ts` prende a igualdade com a
// carga completa.

/** O cronograma como ficou no banco depois de um `save_plan_revision`: o plano, as tarefas dele e os
 * vínculos entre elas, como a carga completa os entregaria a esta pessoa. `version` é a versão do
 * planejamento lida DEPOIS das linhas: a rota só manda o retalho quando ela é a versão gravada pelo
 * próprio comando, ou seja, quando nada mais foi gravado entre a gravação e a releitura, e as linhas são
 * exatamente as daquela versão. */
export interface PlanSavePatch {
  planId: string;
  plan: MediumTermPlan;
  tasks: PlanTask[];
  links: PlanDependency[];
  version: number;
}

/** Lado do servidor: monta o retalho a partir da releitura recortada do plano (`{ plan: { planId } }`,
 * `fetchPlanScope`). Passa pelos mesmos recortes de `/api/planning` (`scopePlanning` e, fora do
 * desenvolvimento, `slimForModules`), para a pessoa receber o que a carga completa lhe daria. Devolve
 * `null`, e a tela recarrega tudo como antes, quando não dá para garantir isso:
 * - a carga completa não mostraria o plano à pessoa (sem acesso à obra, sem módulo que leia planos);
 * - há vínculo com uma ponta fora do plano: os comandos não criam vínculo entre planos, e o que a carga
 *   completa mostraria dele depende de tarefas que a releitura recortada não traz. */
export function buildPlanSavePatch(
  raw: PlanningData,
  access: { actorId: string; developer: boolean; modules: readonly string[] },
  planId: string,
  version: number,
): PlanSavePatch | null {
  const scoped = scopePlanning(raw, access.actorId);
  const visible = access.developer ? scoped : slimForModules(scoped, access.modules);
  const plan = visible.plans.find(p => p.id === planId);
  if (!plan) return null;
  const ids = new Set(raw.planTasks.filter(t => t.planId === planId).map(t => t.id));
  if (raw.planDependencies.some(l => ids.has(l.successorId) !== ids.has(l.predecessorId))) return null;
  return {
    planId,
    plan,
    tasks: visible.planTasks.filter(t => t.planId === planId),
    links: visible.planDependencies.filter(l => ids.has(l.successorId)),
    version,
  };
}

/** Lê o retalho da resposta de `/api/planning/commands`. Qualquer coisa fora da forma esperada (servidor
 * de antes desta mudança, durante a troca de publicação; resposta sem retalho) é "sem retalho", e a tela
 * recarrega tudo como antes. */
export function readPlanSavePatch(value: unknown): PlanSavePatch | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { planId, plan, tasks, links, version } = value as Partial<PlanSavePatch>;
  const row = (item: unknown): item is { id: string } =>
    typeof item === 'object' && item !== null && typeof (item as { id?: unknown }).id === 'string';
  if (typeof planId !== 'string' || !planId || !row(plan) || plan.id !== planId) return undefined;
  if (!Array.isArray(tasks) || !tasks.every(row) || !Array.isArray(links) || !links.every(row)) return undefined;
  if (typeof version !== 'number' || !Number.isFinite(version)) return undefined;
  return { planId, plan, tasks, links, version };
}

/** As linhas novas no meio das que ficaram, pela ordem do id. A carga completa entrega cada coleção em
 * ordem de id (`planning_snapshot`), e a coluna Predecessoras lista os vínculos na ordem em que chegam:
 * com as linhas encaixadas assim, a lista sai na ordem que a carga completa daria (os ids são UUIDs em
 * minúsculas, que o banco e esta comparação ordenam do mesmo jeito). As que ficaram nunca trocam de
 * lugar entre si, estejam ou não em ordem. */
function mergeById<T extends { id: string }>(kept: readonly T[], added: readonly T[]): T[] {
  const sorted = [...added].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const merged: T[] = [];
  let next = 0;
  for (const row of kept) {
    while (next < sorted.length && sorted[next].id < row.id) merged.push(sorted[next++]);
    merged.push(row);
  }
  while (next < sorted.length) merged.push(sorted[next++]);
  return merged;
}

/** Lado da tela: o planejamento em memória com o cronograma salvo trocado pelo que o banco tem. Troca a
 * entrada do plano, as tarefas dele e os vínculos que chegam a elas; todo o resto (as outras obras, os
 * outros planos, o curto prazo) segue com os mesmos objetos. Nunca altera o `planning` recebido: devolve
 * outro, com `data` e as três coleções novos, porque as telas reagem à troca da referência. Espelha o
 * que `save_plan_revision` grava: saem os vínculos cuja sucessora era do plano e entram os do retalho;
 * tarefa excluída leva junto os vínculos que a tocavam. Devolve `null`, e o provedor recarrega tudo como
 * antes, se o plano não está em memória ou se o retalho não fecha em si mesmo (tarefa de outro plano,
 * vínculo com ponta fora das tarefas dele). */
export function applyPlanSavePatch(planning: Planning, patch: PlanSavePatch): Planning | null {
  const { data } = planning;
  const at = data.plans.findIndex(p => p.id === patch.planId);
  if (at < 0 || patch.plan.id !== patch.planId) return null;
  const now = new Set(patch.tasks.map(t => t.id));
  if (now.size !== patch.tasks.length || patch.tasks.some(t => t.planId !== patch.planId)) return null;
  if (patch.links.some(l => !now.has(l.successorId) || !now.has(l.predecessorId))) return null;
  const before = new Set<string>();
  for (const task of data.planTasks) if (task.planId === patch.planId) before.add(task.id);
  const plans = data.plans.slice();
  plans[at] = patch.plan;
  const planTasks = mergeById(
    data.planTasks.filter(t => t.planId !== patch.planId && !now.has(t.id)),
    patch.tasks,
  );
  const gone = (id: string) => before.has(id) && !now.has(id);
  const planDependencies = mergeById(
    data.planDependencies.filter(l => !before.has(l.successorId) && !now.has(l.successorId) && !gone(l.predecessorId)),
    patch.links,
  );
  return { ...planning, data: { ...data, plans, planTasks, planDependencies } };
}
