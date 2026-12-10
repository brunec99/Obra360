import type { SnapshotScope } from '../ports/planning-repository';
import { startOfWeek } from '../../domain/validation';
import type { Command } from './commands';

/** Recorte da leitura por comando. Os comandos do curto prazo só leem obras, perfis, equipes e o(s)
 * compromisso(s) envolvido(s), então a transação carrega só isso e grava só o que mudou; os de um
 * cronograma do médio prazo (salvar, linha de base, excluir), só o plano e o que ele usa. Ficam com
 * o planejamento inteiro das obras: `delete_team` (confere atividades e tarefas do mês que usam a
 * equipe), a linha vinculada a atividade do cronograma e todos os demais comandos. */
export function commandScope(command: Command, workIds: string[]): SnapshotScope {
  const full = { workIds };
  // Data inválida não derruba a leitura: o comando é que recusa, com a mensagem de negócio.
  const week = (date: string) => {
    try {
      return [startOfWeek(date)];
    } catch {
      return [];
    }
  };
  const id = (value: string) => (typeof value === 'string' ? [value] : []);
  switch (command.type) {
    case 'create_team':
    case 'update_team':
      return { workIds, commitments: { ids: [] } };
    case 'create_commitment':
      return command.activityId ? full : { workIds, commitments: { weekStarts: week(command.weekStart) } };
    // Arrastar regrava a ordem da semana inteira: lê a semana.
    case 'reorder_commitments':
      return { workIds, commitments: { weekStarts: week(command.weekStart) } };
    // Mover de semana: a linha pela chave e a semana de destino, para o rascunho conter as duas pontas.
    case 'update_commitment':
      return { workIds, commitments: { ids: id(command.commitmentId), weekStarts: week(command.weekStart) } };
    case 'record_fulfillment':
    case 'clear_fulfillment':
    case 'delete_commitment':
      return { workIds, commitments: { ids: id(command.commitmentId) } };
    // O lote lê só as linhas que vai apontar: a barra de seleção manda dezenas de ids, não a semana.
    case 'record_fulfillments':
      return { workIds, commitments: { ids: Array.isArray(command.items) ? command.items.flatMap(item => id(item?.commitmentId)) : [] } };
    // Médio prazo (10/12/2026): o salvamento automático, a linha de base e a exclusão do cronograma só
    // leem o próprio plano, como o curto prazo só lê a semana. Antes liam o planejamento inteiro das
    // obras da pessoa, com as 24 mil linhas de curto prazo, a cada gravação.
    case 'save_plan_revision':
    case 'freeze_plan_baseline':
    case 'delete_plan':
      return { workIds, plan: { planId: typeof command.planId === 'string' ? command.planId : '' } };
    default:
      return full;
  }
}
