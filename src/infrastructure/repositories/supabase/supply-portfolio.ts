import {
  SUPPLY_MIGRATION_MESSAGE,
  bySupplyUrgency,
  computeSupplyRows,
  computeWorkSupplyRows,
  knownLinksByKey,
  orphanContracts,
  resolveServiceStandards,
  workStandardStatus,
  type SupplyCatalog,
  type SupplyPortfolioResponse,
  type SupplyWorkInput,
  type SupplyWorkResponse,
  type SupplyWorkSummary,
} from '../../../domain/supply';
import { todayInSaoPaulo } from '../../clock';
import { logRouteError } from '../../log';
import { mapLimited } from './portfolio-sources';
import {
  listContracts,
  listExclusions,
  listRecipeExceptions,
  listServiceStandards,
  loadPeopleNames,
  loadSupplyCatalog,
  loadSupplyLobSources,
  loadSupplyWorks,
  SupplyUnavailableError,
} from './supply-repository';

/** Obras lidas ao mesmo tempo (a Linha de Balanço de cada uma). */
const WORK_CONCURRENCY = 4;

export interface SupplyPortfolioRequest {
  /** Obras liberadas à pessoa (o admin tem todas); só as ativas entram. */
  workIds: readonly string[];
  actorId: string;
  /** Quem pediu edita cadastros e contratações (módulo Suprimentos). */
  canEdit: boolean;
  /** Para o log: a rota ou o serviço que pediu. */
  label: string;
  /** Hoje em Brasília; o resumo semanal e os testes podem fixar. */
  today?: string;
}

/** Monta a entrada da conta de cada obra: Linha de Balanço + o que a 0078 guarda da obra. */
async function readWorkInputs(
  works: { workId: string; code: string; name: string }[],
  label: string,
  actorId: string,
): Promise<{ inputs: (SupplyWorkInput | null)[]; failed: string[] }> {
  const workIds = works.map(w => w.workId);
  const [links, exclusions, exceptions, contracts] = await Promise.all([
    listServiceStandards(workIds),
    listExclusions(workIds),
    listRecipeExceptions(workIds),
    listContracts(workIds),
  ]);
  const failed: string[] = [];
  const inputs = await mapLimited(works, WORK_CONCURRENCY, async work => {
    try {
      const lob = await loadSupplyLobSources(work.workId);
      return {
        workId: work.workId,
        code: work.code,
        name: work.name,
        lobAvailable: lob.lobAvailable,
        ...(lob.calendar ? { calendar: lob.calendar } : {}),
        services: lob.services,
        flowLinks: lob.flowLinks,
        links: links.filter(l => l.workId === work.workId),
        exclusions: exclusions.filter(e => e.workId === work.workId).map(e => e.activityId),
        exceptions: exceptions.filter(e => e.workId === work.workId),
        contracts: contracts.filter(c => c.workId === work.workId),
      } satisfies SupplyWorkInput;
    } catch (cause) {
      logRouteError(label, cause, { actorId, workId: work.workId });
      failed.push(work.workId);
      return null;
    }
  });
  return { inputs, failed };
}

const summaryOf = (catalog: SupplyCatalog, input: SupplyWorkInput, known: ReadonlyMap<string, string>): SupplyWorkSummary => ({
  workId: input.workId,
  code: input.code,
  name: input.name,
  lobAvailable: input.lobAvailable,
  status: workStandardStatus(catalog, input, known),
});

const peopleIds = (catalog: SupplyCatalog, inputs: readonly SupplyWorkInput[]) => [
  ...catalog.items.map(i => i.updatedBy),
  ...catalog.activities.map(a => a.updatedBy),
  ...inputs.flatMap(w => w.contracts.map(c => c.updatedBy)),
];

/** O cronograma de suprimentos de todas as obras ativas liberadas à pessoa, numa leitura só (regra 15): serve à rota
 * `GET /api/suprimentos/geral`, ao PDF do Dashboard geral, ao resumo semanal e à Claudia. Sem a migração 0078
 * responde `available: false`. A obra cuja leitura falha sai (`failedWorks`) sem derrubar as outras. */
export async function readSupplyPortfolio(request: SupplyPortfolioRequest): Promise<SupplyPortfolioResponse> {
  const { workIds: wanted, actorId, canEdit, label } = request;
  const today = request.today ?? todayInSaoPaulo();
  try {
    const [catalog, works] = await Promise.all([loadSupplyCatalog(), loadSupplyWorks(wanted)]);
    const { inputs, failed } = await readWorkInputs(works, label, actorId);
    const ok = inputs.filter((i): i is SupplyWorkInput => i !== null);
    const known = knownLinksByKey(ok.flatMap(w => w.links));
    const rows = computeSupplyRows(catalog, ok, today);
    return {
      available: true,
      today,
      catalog,
      works: ok.map(input => summaryOf(catalog, input, known)),
      rows,
      orphans: orphanContracts(rows, ok),
      failedWorks: failed,
      canEdit,
      people: await loadPeopleNames(peopleIds(catalog, ok)),
    };
  } catch (cause) {
    if (cause instanceof SupplyUnavailableError) return { available: false, message: SUPPLY_MIGRATION_MESSAGE };
    throw cause;
  }
}

export interface SupplyWorkRequest {
  workId: string;
  actorId: string;
  canEdit: boolean;
  canEditWork: boolean;
  label: string;
  today?: string;
}

/** O de-para, o aviso da Linha de Balanço e as contratações de UMA obra (`GET /api/suprimentos/obra`). A sugestão
 * "igual em outra obra" lê as ligações de todas as obras. Obra inativa ou inexistente: lança `Error`. */
export async function readSupplyWork(request: SupplyWorkRequest): Promise<SupplyWorkResponse> {
  const { workId, actorId, canEdit, canEditWork, label } = request;
  const today = request.today ?? todayInSaoPaulo();
  try {
    const [catalog, works, allLinks] = await Promise.all([loadSupplyCatalog(), loadSupplyWorks([workId]), listServiceStandards()]);
    const work = works[0];
    if (!work) throw new Error('Obra não encontrada ou inativa.');
    const { inputs, failed } = await readWorkInputs([work], label, actorId);
    const input = inputs[0];
    if (!input || failed.length) throw new Error('Não foi possível ler a Linha de Balanço da obra.');
    const known = knownLinksByKey(allLinks.filter(l => l.workId !== workId));
    // As contratações da obra; o "cotar junto" é do Dashboard geral (precisa das outras obras).
    const rows = computeWorkSupplyRows(catalog, input, today, known).sort(bySupplyUrgency);
    return {
      available: true,
      today,
      catalog,
      work: summaryOf(catalog, input, known),
      services: resolveServiceStandards(input, catalog.activities, known),
      exceptions: input.exceptions,
      rows,
      canEditWork,
      canEdit,
    };
  } catch (cause) {
    if (cause instanceof SupplyUnavailableError) return { available: false, message: SUPPLY_MIGRATION_MESSAGE };
    throw cause;
  }
}
