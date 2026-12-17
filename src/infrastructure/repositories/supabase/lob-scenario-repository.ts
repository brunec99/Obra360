import { scenarioDocumentFrom, type LobScenario, type LobScenarioDocument, type LobScenarioSummary } from '../../../domain/lob-scenario';
import { lobSpan } from '../../../domain/lob';
import { getServiceClient } from './client';

/** Cenários da Linha de Balanço (16/12/2026, migração 0080): uma linha por cenário em `lob_scenarios`, com o
 * documento (blocos, ligações, serviços e lançamentos do cenário, e o calendário dele) em jsonb. Nenhum indicador lê
 * esta tabela. A gravação do documento confere a revisão (`revision`): duas abas no mesmo cenário não se atropelam. */

const TABLE = 'lob_scenarios';
const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';

export class LobScenariosUnavailableError extends Error {
  constructor() {
    super('Aplique a migração 0080_lob_scenarios_reference.sql no Supabase para usar os cenários da Linha de Balanço.');
    this.name = 'LobScenariosUnavailableError';
  }
}
export class LobScenarioConflictError extends Error {
  constructor(message = 'O cenário mudou em outra aba ou por outra pessoa. Recarregue a página e tente de novo.') {
    super(message);
    this.name = 'LobScenarioConflictError';
  }
}
type DbError = { code?: string; message: string } | null;
function check(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code)) throw new LobScenariosUnavailableError();
  if (error.code === '23505') throw new LobScenarioConflictError();
  throw new Error(`Falha ao ${action}: ${error.message}`);
}

type Row = Record<string, unknown>;
const opt = (v: unknown) => (v === null || v === undefined ? undefined : String(v));
function fromRow(r: Row): LobScenario {
  return {
    id: String(r.id),
    workId: String(r.work_id),
    name: String(r.name),
    document: scenarioDocumentFrom(r.document),
    revision: Number(r.revision),
    createdBy: String(r.created_by),
    createdAt: String(r.created_at),
    updatedBy: opt(r.updated_by),
    updatedAt: String(r.updated_at),
    adoptedBy: opt(r.adopted_by),
    adoptedAt: opt(r.adopted_at),
  };
}

/** Um cenário com o documento; `undefined` se não existe. */
export async function getLobScenario(id: string): Promise<LobScenario | undefined> {
  const { data, error } = await getServiceClient().from(TABLE).select('*').eq('id', id).maybeSingle();
  check(error, 'ler o cenário');
  return data ? fromRow(data as Row) : undefined;
}

/** Os cenários da obra com o documento (para conferir nome e limite ao criar). */
export async function listLobScenarios(workId: string): Promise<LobScenario[]> {
  const { data, error } = await getServiceClient().from(TABLE).select('*').eq('work_id', workId).order('created_at');
  check(error, 'ler os cenários da obra');
  return ((data ?? []) as Row[]).map(fromRow);
}

/** A lista da tela: sem o documento, com os nomes de quem criou e adotou, o término de cada cenário e quantas
 * alterações o oficial teve desde a cópia (regra 7), contadas no Histórico da Linha de Balanço. */
export async function listLobScenarioSummaries(workId: string): Promise<LobScenarioSummary[]> {
  const scenarios = await listLobScenarios(workId);
  if (!scenarios.length) return [];
  const client = getServiceClient();
  const people = [...new Set(scenarios.flatMap(s => [s.createdBy, s.adoptedBy].filter((x): x is string => !!x)))];
  const names = new Map<string, string>();
  if (people.length) {
    const { data } = await client.from('profiles').select('id, name').in('id', people);
    for (const p of (data ?? []) as { id: string; name: string | null }[]) names.set(p.id, p.name?.trim() || 'Sem nome');
  }
  return Promise.all(
    scenarios.map(async s => {
      let officialChanges: number | undefined;
      if (!s.adoptedAt) {
        const { count, error } = await client
          .from('history_events')
          .select('id', { count: 'exact', head: true })
          .eq('entity_type', 'lob')
          .eq('entity_id', workId)
          .gt('occurred_at', s.createdAt);
        if (!error) officialChanges = count ?? 0;
      }
      const { document, ...rest } = s;
      return {
        ...rest,
        createdByName: names.get(s.createdBy),
        adoptedByName: s.adoptedBy ? names.get(s.adoptedBy) : undefined,
        officialChanges,
        finish: lobSpan(document.activities, document.calendar)?.finish,
      };
    }),
  );
}

export async function insertLobScenario(scenario: LobScenario): Promise<void> {
  const { error } = await getServiceClient()
    .from(TABLE)
    .insert({
      id: scenario.id,
      work_id: scenario.workId,
      name: scenario.name,
      document: scenario.document,
      revision: scenario.revision,
      created_by: scenario.createdBy,
      created_at: scenario.createdAt,
      updated_by: scenario.updatedBy ?? scenario.createdBy,
      updated_at: scenario.updatedAt,
    });
  check(error, 'criar o cenário');
}

/** Grava o documento se a revisão ainda for a lida; senão, conflito. Devolve a revisão nova. */
export async function saveLobScenarioDocument(
  scenario: Pick<LobScenario, 'id' | 'revision'>,
  document: LobScenarioDocument,
  actorId: string,
  now: string,
): Promise<number> {
  const revision = scenario.revision + 1;
  const { data, error } = await getServiceClient()
    .from(TABLE)
    .update({ document, revision, updated_by: actorId, updated_at: now })
    .eq('id', scenario.id)
    .eq('revision', scenario.revision)
    .is('adopted_at', null)
    .select('id');
  check(error, 'gravar o cenário');
  if (!data?.length) throw new LobScenarioConflictError();
  return revision;
}

export async function renameLobScenario(id: string, name: string, actorId: string, now: string): Promise<void> {
  const { data, error } = await getServiceClient()
    .from(TABLE)
    .update({ name, updated_by: actorId, updated_at: now })
    .eq('id', id)
    .select('id');
  check(error, 'renomear o cenário');
  if (!data?.length) throw new LobScenarioConflictError('Cenário não encontrado. Recarregue a página.');
}

export async function deleteLobScenario(id: string): Promise<void> {
  const { error } = await getServiceClient().from(TABLE).delete().eq('id', id);
  check(error, 'excluir o cenário');
}

/** Marca o cenário como adotado (regra 6): fica na lista, só para leitura. Só vale para a revisão que foi adotada. */
/** Marca o cenário como adotado ANTES de gravar no oficial (16/12/2026): só passa se ninguém o adotou nem o mudou
 * depois da leitura (`revision`), então dois "Adotar" ao mesmo tempo não gravam duas vezes. Sem linha marcada, conflito. */
export async function markLobScenarioAdopted(scenario: Pick<LobScenario, 'id' | 'revision'>, actorId: string, now: string) {
  const { data, error } = await getServiceClient()
    .from(TABLE)
    .update({ adopted_by: actorId, adopted_at: now, updated_by: actorId, updated_at: now })
    .eq('id', scenario.id)
    .eq('revision', scenario.revision)
    .is('adopted_at', null)
    .select('id');
  check(error, 'marcar o cenário como adotado');
  if (!data?.length) throw new LobScenarioConflictError();
}
/** Desfaz a marca quando a gravação no oficial falhou: o cenário volta a ficar aberto, como estava. */
export async function releaseLobScenarioAdoption(id: string) {
  const { error } = await getServiceClient().from(TABLE).update({ adopted_by: null, adopted_at: null }).eq('id', id);
  check(error, 'reabrir o cenário');
}
