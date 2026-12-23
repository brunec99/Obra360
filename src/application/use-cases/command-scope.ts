import type { SnapshotScope } from '../ports/planning-repository';
import type { PlanningData } from '../../domain/entities';
import { LEGALIZATION_KIND } from '../../domain/legalization';
import { startOfWeek } from '../../domain/validation';
import type { Command } from './commands';
import { slimForModules } from './scope-planning';

/** Recorte leve (22/12/2026): só as obras da pessoa, os perfis e as equipes dessas obras; as demais
 * coleções vêm vazias. É o recorte do curto prazo sem compromisso nenhum, o mesmo de `create_team`.
 * Serve aos comandos que só leem isso, à rota `/api/planning/base` e à carga de quem não tem módulo
 * que leia mais (`planningReadScope`). Diferença para a leitura inteira: `works` traz só as obras
 * listadas, não todas; por isso `create_work` (confere o código entre todas as obras) não o usa. */
export function baseScope(workIds: string[]): SnapshotScope {
  return { workIds, commitments: { ids: [] } };
}

/** Recorte da leitura por comando. Os comandos do curto prazo só leem obras, perfis, equipes e o(s)
 * compromisso(s) envolvido(s), então a transação carrega só isso e grava só o que mudou; os de um
 * cronograma do médio prazo (salvar, linha de base, excluir), só o plano e o que ele usa; os de acesso
 * da grade de usuários, só obras e perfis. Ficam com o planejamento inteiro das obras: `delete_team`
 * (confere atividades e tarefas do mês que usam a equipe), a linha vinculada a atividade do cronograma
 * e todos os demais comandos. */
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
      return baseScope(workIds);
    // Acessos (22/12/2026): estes cinco só leem perfis e obras (`applyCommand`), mas caíam no planejamento
    // inteiro: cada clique na grade de usuários lia os 15,8 MB do admin, clonava e comparava linha a linha.
    // Só admin passa da primeira conferência deles, e o perfil admin tem todas as obras (gatilhos da
    // migração 0058), então "as obras da pessoa" do recorte leve são todas as obras, como na leitura
    // inteira: a conferência "Obra não encontrada." e a regra "admin vê todas as obras" dão no mesmo.
    // `create_work` fica de fora: quem cadastra pode ser gestor, que não tem todas as obras.
    case 'grant_access':
    case 'revoke_access':
    case 'set_role':
    case 'set_module_access':
    case 'set_access_batch':
      return baseScope(workIds);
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

/** Todas as coleções do planejamento. O `Record` obriga a lista a acompanhar `PlanningData`: coleção
 * nova sem entrada aqui não compila, e assim a sonda de `readsOnlyBase` nunca deixa uma de fora. O
 * valor diz se o recorte leve (`baseScope`) a traz como a leitura inteira traria depois do recorte de
 * acesso. O histórico conta como trazido porque nenhuma das duas leituras o traz (é da rota própria). */
const IN_BASE_SCOPE: Record<keyof PlanningData, boolean> = {
  works: true,
  users: true,
  teams: true,
  history: true,
  locations: false,
  sequences: false,
  wagons: false,
  activities: false,
  criteria: false,
  pendingItems: false,
  restrictions: false,
  releases: false,
  debts: false,
  progressEntries: false,
  commitments: false,
  baselines: false,
  dependencies: false,
  plans: false,
  planTasks: false,
  planDependencies: false,
  ifcModels: false,
  ifcVersions: false,
  linkRules: false,
};
const COLLECTIONS = Object.keys(IN_BASE_SCOPE) as (keyof PlanningData)[];

/** Uma linha em cada coleção, para perguntar ao próprio `slimForModules` o que sobra para uma lista de
 * módulos. O plano é um Gantt de legalização com tarefa e vínculo, para a exceção do longo prazo (que
 * olha o conteúdo dos planos) também aparecer na resposta. */
function probe(): PlanningData {
  const rows = Object.fromEntries(COLLECTIONS.map(key => [key, [{ id: 'sonda' }]])) as unknown as PlanningData;
  return {
    ...rows,
    plans: [{ id: 'sonda', kind: LEGALIZATION_KIND }] as unknown as PlanningData['plans'],
    planTasks: [{ id: 'sonda', planId: 'sonda' }] as unknown as PlanningData['planTasks'],
    planDependencies: [{ id: 'sonda', successorId: 'sonda' }] as unknown as PlanningData['planDependencies'],
  };
}

/** Os módulos liberados para a pessoa não leem nada além de obras, usuários e equipes: o recorte por
 * módulo (`slimForModules`) esvazia todas as outras coleções. Quem decide é o próprio `slimForModules`,
 * aplicado a uma sonda: módulo novo ou coleção nova que ele passe a manter muda a resposta aqui sem
 * ninguém precisar lembrar de uma segunda lista. */
export function readsOnlyBase(modules: readonly string[]): boolean {
  const slim = slimForModules(probe(), modules);
  return COLLECTIONS.every(key => IN_BASE_SCOPE[key] || slim[key].length === 0);
}

/** Recorte da carga de `/api/planning`. Quem não desenvolve e não tem módulo que leia vagões, planos,
 * IFC ou compromissos (TST, almoxarifado, diário de obra) já recebia só obras, usuários e equipes, mas
 * o servidor lia o planejamento inteiro das obras da pessoa para depois jogar fora. Com o recorte leve
 * a resposta é a mesma: nas duas leituras as obras são as da pessoa (a inteira traz todas e
 * `scopePlanning` fica com as dela), os perfis vêm todos, as equipes são as das obras dela e o resto
 * sai vazio de `slimForModules`. Desenvolvedor e admin continuam com a leitura inteira. */
export function planningReadScope(workIds: string[], access: { developer: boolean; modules: readonly string[] }): SnapshotScope {
  return !access.developer && readsOnlyBase(access.modules) ? baseScope(workIds) : { workIds };
}
