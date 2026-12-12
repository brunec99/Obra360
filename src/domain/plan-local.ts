import type { PlanTask } from './entities';

/* Local das tarefas do cronograma do mês (11/12/2026). Proposta do Daniel (Blentt), no WhatsApp: "Sugestão:
 * adicionar uma coluna de local. Médio prazo é o único planejamento que ainda não tem vínculo com local". O
 * usuário pediu a coluna com filtro por local na tela e na impressão. A lista é a dos "Locais da obra" (a mesma da
 * Linha de Balanço e da coluna Local do curto prazo, cadastrada em Configurações da obra); a tarefa guarda o id
 * (`PlanTask.localId`) e a tela mostra o nome. Funções puras, testadas em tests/plan-local.test.ts. */

/** Opção "Sem local" do filtro: só as tarefas sem local, nem próprio nem herdado. */
export const NO_LOCAL_FILTER = '__sem__';
/** O que a coluna diz quando a obra ainda não tem locais (o mesmo texto do curto prazo). */
export const LOCALS_HINT = 'Cadastre os locais em Configurações da obra (Locais da obra)';

export type LocalOption = { id: string; name: string };

/** O local valendo numa tarefa: `inherited` quando vem de um resumo acima dela, e `from` é esse resumo. */
export interface TaskLocal {
  localId: string;
  inherited: boolean;
  from?: string;
}

/** O local de cada tarefa, na ordem da grade (o pai de uma linha é a anterior mais próxima com nível menor, como no
 * Project): o próprio, quando ainda está na lista da obra; senão, o do resumo mais próximo acima que tenha local. É
 * o que deixa pôr o local uma vez no resumo "4º PAVIMENTO" e ver todas as tarefas dele ligadas ao 4º pavimento; a
 * subtarefa com local próprio fica com o dela. Id fora da lista (local apagado, ou lista que não carregou) conta
 * como sem local. Tarefa sem local nenhum não entra no mapa. */
export function taskLocals(
  tasks: readonly Pick<PlanTask, 'id' | 'level' | 'localId'>[],
  known: ReadonlySet<string>,
): Map<string, TaskLocal> {
  const result = new Map<string, TaskLocal>();
  const stack: { id: string; level: number; local?: TaskLocal }[] = [];
  for (const t of tasks) {
    while (stack.length && stack.at(-1)!.level >= t.level) stack.pop();
    const parent = stack.at(-1);
    const own: TaskLocal | undefined = t.localId && known.has(t.localId) ? { localId: t.localId, inherited: false } : undefined;
    const local =
      own ??
      (parent?.local
        ? { localId: parent.local.localId, inherited: true, from: parent.local.inherited ? parent.local.from : parent.id }
        : undefined);
    if (local) result.set(t.id, local);
    stack.push({ id: t.id, level: t.level, local });
  }
  return result;
}

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** O local digitado ou colado na célula: o nome (sem diferenciar acento, maiúscula nem espaços) ou o id. Vazio tira
 * o local próprio (a tarefa volta a herdar o do resumo). Nome que não está na lista é recusado, para a colagem de
 * outra planilha não gravar um local que a obra não tem. */
export function localFromText(text: string, locals: readonly LocalOption[]): string | undefined {
  const wanted = fold(text);
  if (!wanted) return undefined;
  const match = locals.find(local => local.id === text.trim() || fold(local.name) === wanted);
  if (!match)
    throw new Error(
      locals.length
        ? `Local “${text.trim()}” não está cadastrado na obra. Cadastre em Configurações da obra (Locais da obra).`
        : `A obra não tem locais cadastrados. ${LOCALS_HINT}.`,
    );
  return match.id;
}

/** O filtro de local da barra: vazio é todos; "Sem local" e um local olham a tarefa, não o resumo (o grupo aparece
 * pelas tarefas dele, como no filtro de recurso). O local herdado vale: filtrar "4º pavimento" traz as tarefas do
 * resumo "4º PAVIMENTO". */
export function matchesLocalFilter(filter: string, local: TaskLocal | undefined, summary: boolean): boolean {
  if (!filter) return true;
  if (summary) return false;
  return filter === NO_LOCAL_FILTER ? !local : local?.localId === filter;
}

/** Como o filtro de local é escrito no cabeçalho da impressão. */
export function localFilterLabel(filter: string, nameOf: (id: string) => string): string {
  if (!filter) return '';
  if (filter === NO_LOCAL_FILTER) return 'sem local';
  return `local ${nameOf(filter) || '(local excluído)'}`;
}
