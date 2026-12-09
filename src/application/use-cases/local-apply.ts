import type { NonFulfillmentCause, PlanningData, Team, WeeklyCommitment } from '../../domain/entities';
import { addDays, startOfWeek } from '../../domain/validation';
import { commitmentCompanyOf } from '../../domain/agent-briefing';
import { insertionOrder, orderPositions } from '../../domain/commitment-order';
import { accessBatchChange, normalizeModules } from '../module-access';
import type { Command } from './commands';
import type { Planning } from './get-planning';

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
      if (!command.items.length || command.items.some(item => !data.commitments.some(c => c.id === item.commitmentId))) return null;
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
