import { checklistKey, isSkippedRun, type ChecklistRun } from './equipment-checklist';

/** Embargo do equipamento pela não conformidade repetida (01/12/2026, pedido da responsável de SST: "quando a NC
 * for citada pela terceira vez consecutiva considerar um email com copia para o TST e engenheiro sobre a correção
 * do item e embargo do equipamento"). A sequência é contada no mesmo lugar: mesmo equipamento, mesmo modelo e
 * mesmo local (nº do equipamento ou pavimento, comparado por `checklistKey`). Só inspeções de verdade contam: a
 * marca "não se aplica" (`isSkippedRun`) não entra na conta nem quebra a sequência. A ordem é a do dia da
 * inspeção e, no mesmo dia, a da gravação. O item é o mesmo pelo `itemId`; respondido "não conforme" (com ou sem
 * tratativa do TST) soma, "conforme" ou "não se aplica" zera, e a inspeção que não tem o item também zera (ele
 * não foi conferido). Puro, sem banco. */

/** A permissão "Aviso de embargo" (`profiles.module_access`, sem migração, como "Concluir apontamentos"): o
 * engenheiro da obra que recebe o e-mail da 3ª não conformidade seguida, junto com os TSTs. */
export const CHECKLIST_EMBARGO_PERMISSION = 'checklist-embargo';
/** Quantas inspeções seguidas com o mesmo item não conforme embargam o equipamento. */
export const EMBARGO_STREAK = 3;

export interface ChecklistNcStreak {
  itemId: string;
  /** O texto do item na inspeção avaliada. */
  text: string;
  /** Quantas inspeções seguidas, terminando na avaliada, têm o item não conforme. */
  streak: number;
  /** As inspeções da sequência, da mais antiga para a mais recente (a última é a avaliada). */
  history: ChecklistRun[];
}

/** Dia da inspeção e, no mesmo dia, a hora da gravação; o id só desempata, para a ordem ser sempre a mesma. */
const chronological = (a: ChecklistRun, b: ChecklistRun) =>
  a.doneOn.localeCompare(b.doneOn) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

const sameSpot = (a: ChecklistRun, b: Pick<ChecklistRun, 'equipmentId' | 'modelId' | 'location'>) =>
  a.equipmentId === b.equipmentId && a.modelId === b.modelId && checklistKey(a.location) === checklistKey(b.location);

/** As inspeções de verdade do mesmo lugar de `run`, em ordem, até `run` inclusive. `run` entra mesmo que ainda não
 * esteja em `runs` (a inspeção recém-gravada) e não se repete se já estiver. */
function inspectionsUpTo(runs: readonly ChecklistRun[], run: ChecklistRun): ChecklistRun[] {
  const list = [...runs.filter(other => other.id !== run.id && !isSkippedRun(other) && sameSpot(other, run)), run].sort(chronological);
  return list.slice(0, list.indexOf(run) + 1);
}

/** Para cada item não conforme de `run`, a sequência de inspeções seguidas em que ele aparece não conforme,
 * contada para trás a partir de `run`. Marca "não se aplica" devolve lista vazia. */
export function ncStreaks(runs: readonly ChecklistRun[], run: ChecklistRun): ChecklistNcStreak[] {
  if (isSkippedRun(run)) return [];
  const inspections = inspectionsUpTo(runs, run);
  const seen = new Set<string>();
  const streaks: ChecklistNcStreak[] = [];
  for (const answer of run.answers) {
    if (answer.answer !== 'nc' || seen.has(answer.itemId)) continue;
    seen.add(answer.itemId);
    const history: ChecklistRun[] = [];
    for (let at = inspections.length - 1; at >= 0; at--) {
      const previous = inspections[at];
      if (!previous.answers.some(a => a.itemId === answer.itemId && a.answer === 'nc')) break;
      history.unshift(previous);
    }
    streaks.push({ itemId: answer.itemId, text: answer.text, streak: history.length, history });
  }
  return streaks;
}

/** Os itens que `run` leva exatamente à 3ª não conformidade seguida: é o momento do e-mail. A 4ª seguida não
 * avisa de novo; depois de uma inspeção sem a não conformidade, a contagem recomeça. */
export function embargoTrigger(runs: readonly ChecklistRun[], run: ChecklistRun): ChecklistNcStreak[] {
  return ncStreaks(runs, run).filter(item => item.streak === EMBARGO_STREAK);
}

/** O embargo em vigor de um checklist num equipamento, por local: os itens cuja sequência, contada a partir da
 * inspeção mais recente daquele local, chegou a 3 ou mais. Lista vazia quando nada está embargado. O embargo cai
 * com a primeira inspeção sem a não conformidade (a tratativa do TST sozinha não libera). */
export function activeEmbargo(
  runs: readonly ChecklistRun[],
  equipmentId: string,
  modelId: string,
): { location: string; items: { itemId: string; text: string; streak: number }[] }[] {
  const latest = new Map<string, ChecklistRun>();
  for (const run of runs) {
    if (run.equipmentId !== equipmentId || run.modelId !== modelId || isSkippedRun(run)) continue;
    const key = checklistKey(run.location);
    const current = latest.get(key);
    if (!current || chronological(current, run) < 0) latest.set(key, run);
  }
  return [...latest.values()]
    .map(run => ({
      location: run.location,
      items: ncStreaks(runs, run)
        .filter(item => item.streak >= EMBARGO_STREAK)
        .map(({ itemId, text, streak }) => ({ itemId, text, streak })),
    }))
    .filter(spot => spot.items.length > 0)
    .sort((a, b) => a.location.localeCompare(b.location, 'pt-BR', { numeric: true }));
}
