import { hasSectionAccess, type ModuleAccess } from '../../../application/module-access';
import { costControlReport } from '../../../domain/cost-control';
import { CHECKLIST_WINDOW_DAYS, shiftDay } from '../../../domain/equipment-checklist';
import type { StockEntryRecord } from '../../../domain/stock-entry';
import { buildStockEntryBlock, stockEntrySince } from '../../../domain/stock-entry-report';
import {
  buildChecklistBlock,
  buildCostBlock,
  buildDailyBlock,
  buildDailyResponsibles,
  buildHeadcountBlock,
  buildLobBlock,
  buildProductionBlock,
  buildRestrictionsBlock,
  dailyMarksByWork,
  type DailyResponsibleMark,
  type DailyResponsiblePerson,
} from '../../../modules/dashboard/extras/blocks';
import type {
  DailyResponsiblesBlock,
  DashboardExtrasResponse,
  ExtrasCell,
  ExtrasKey,
  ExtrasRange,
  WorkExtras,
} from '../../../modules/dashboard/extras/types';
import { buildSafetyBlock } from '../../../modules/dashboard/portfolio/safety';
import { buildPresenceBlock } from '../../../modules/dashboard/presence-panel';
import {
  costControlBlockFromReport,
  costControlBlockFromSnapshot,
  type CostSnapshotPair,
} from '../../../modules/dashboard/cost-control-block';
import type { PortfolioSafetyItem } from '../../../modules/dashboard/portfolio/types';
import { logRouteError } from '../../log';
import { ChecklistUnavailableError, loadChecklist } from './checklist-repository';
import { CostControlUnavailableError, loadLatestReading } from './cost-control-repository';
import { listLatestCostSnapshots } from './cost-portfolio';
import { DailyReportUnavailableError, loadDailyRange, loadSiengeLink } from './daily-report-repository';
import { DailyResponsiblesUnavailableError, loadAllDailyResponsibles, loadPeopleByIds } from './daily-responsible-repository';
import { HeadcountUnavailableError, loadHeadcountRange } from './headcount-repository';
import { loadLobIndicators, LobUnavailableError } from './lob-repository';
import { listPeople, loadPendingCards, PendingUnavailableError } from './pending-repository';
import { mapLimited } from './portfolio-sources';
import { loadPresenceRange, PresenceDashboardUnavailableError } from './presence-dashboard-repository';
import { loadProductionRange, ProductionUnavailableError } from './production-repository';
import { loadSafetyOverview, SafetyUnavailableError } from './safety-repository';
import { countUnlinkedForWork } from './sienge-unlinked-repository';
import { listStockEntriesForWorks, StockEntryUnavailableError } from './stock-entry-repository';

/** Quadros novos dos dashboards (12/11/2026, modelo aprovado "Dashboards completos e resumo semanal", regra 11):
 * histograma, produtividade, Quadro de Restrições, Linha de Balanço (IDP), checklist de equipamentos, Diário de
 * Obra e custo (os dois desde 01/12/2026), quando pedidas, a segurança e as entradas de nota do Estoque (07/12/2026,
 * uma leitura para todas as obras, como a segurança), já calculados para o intervalo, de todas as obras pedidas numa
 * leitura. Serve a rota `GET /api/dashboard/extras` (aba 0 e Dashboard geral), a Claudia e o resumo
 * semanal por e-mail (`access: 'all'`). Sem migração.
 *
 * Custo: o efetivo, a produtividade e o diário leem só as linhas do intervalo (mais consultas de uma linha para o
 * último dia lançado e, no diário, o último enviado), no máximo `WORK_CONCURRENCY` obras ao mesmo tempo; a
 * Linha de Balanço é lida uma vez por obra e serve o IDP e o custo; a segurança vem numa leitura para todas as
 * obras. Cada célula devolve a própria falha: migração ausente vira
 * `unavailable` (e as obras seguintes nem consultam), outra falha vira `error` só nela. Nada aqui lança por causa
 * de uma obra.
 *
 * 19/12/2026: o Controle de custos (2.1, `costControl`), só para quem tem o módulo `custos`. As fotos de todas as obras
 * vêm em duas consultas leves (`listLatestCostSnapshots`, sem a leitura inteira do Sienge); com `costControlLive` (a
 * aba 0) e o período chegando a hoje, a célula é montada na hora como a tela 2.1, com a Linha de Balanço já lida para
 * o IDP e a última leitura do Sienge. Obra sem foto até o fim do período: célula `absent`.
 *
 * 20/12/2026: os responsáveis pelo Diário de Obra (migração 0082) entram no bloco do diário. As marcações de todas as
 * obras vêm numa leitura e os perfis delas em outra, uma vez por pedido; a ligação da obra com o Sienge (só a obra
 * ligada tem lembrete) é a mesma leitura que o custo já fazia, agora feita uma vez por obra para as duas células.
 *
 * 22/12/2026: a leitura da Linha de Balanço é a enxuta (`loadLobIndicators`): só as tabelas que os quadros consultam,
 * e das linhas de base só as manuais e a referência (as outras automáticas não entram no IDP). Os números dos
 * quadros não mudam. */

const ROUTE = 'GET /api/dashboard/extras';
/** Quantas obras são lidas ao mesmo tempo (cada uma faz até sete leituras em paralelo). Em 01/12/2026, com o
 * diário, subiu de 3 para 5: medido contra produção (10 obras, 02/11 a 05/12), o leitor caiu de 1,3–2,1 s para
 * 0,9–1,1 s; são até 30 consultas curtas ao mesmo tempo, que o PostgREST enfileira no próprio pool. */
export const WORK_CONCURRENCY = 5;

export const EXTRAS_ERRORS: Record<ExtrasKey, string> = {
  headcount: 'Não foi possível carregar o histograma.',
  production: 'Não foi possível carregar o controle de produtividade.',
  restrictions: 'Não foi possível carregar o Quadro de Restrições.',
  lob: 'Não foi possível carregar a Linha de Balanço.',
  cost: 'Não foi possível carregar o custo da Linha de Balanço.',
  checklist: 'Não foi possível carregar os checklists de equipamentos.',
  daily: 'Não foi possível carregar o Diário de Obra.',
  presence: 'Não foi possível carregar a lista de presença.',
  safety: 'Não foi possível carregar os apontamentos de segurança.',
  stockEntries: 'Não foi possível carregar as entradas de nota.',
  costControl: 'Não foi possível carregar o controle de custos.',
};
/** A seção de `module-access` que libera cada célula. */
export const EXTRAS_SECTIONS: Record<ExtrasKey, string> = {
  headcount: 'histograma',
  production: 'produtividade',
  restrictions: 'restricoes',
  lob: 'longo-prazo',
  // O custo é a visão Custos da aba 1.1: segue o longo prazo, como o IDP.
  cost: 'longo-prazo',
  checklist: 'checklist',
  daily: 'diario',
  // A lista de presença (03/12/2026) é do Histograma (3.2): segue o acesso a ele, e só quem o tem recebe os nomes.
  presence: 'histograma',
  safety: 'seguranca',
  // As entradas de nota (07/12/2026) são do Estoque (3.5).
  stockEntries: 'estoque',
  // O Controle de custos (2.1, 19/12/2026) é liberado por pessoa, como o Estoque: sem o módulo a célula nem vem, então
  // nenhum real da 2.1 sai do servidor para quem não o tem.
  costControl: 'custos',
};
const EXTRAS_KEYS = Object.keys(EXTRAS_SECTIONS) as ExtrasKey[];

/** As células que este acesso recebe. A segurança e, desde 03/12/2026, a lista de presença só entram quando a leitura
 * as pede (a rota e a Claudia pedem a lista; o resumo semanal por e-mail, não). As entradas de nota (07/12/2026)
 * também: só a aba 0 pede (o Dashboard geral as lê na aba Estoque, e o resumo semanal e a Claudia, direto). */
export function allowedExtras(
  access: ModuleAccess | 'all',
  includeSafety: boolean,
  includePresence = false,
  includeStockEntries = false,
): Set<ExtrasKey> {
  return new Set(
    EXTRAS_KEYS.filter(
      key =>
        (key !== 'safety' || includeSafety) &&
        (key !== 'presence' || includePresence) &&
        (key !== 'stockEntries' || includeStockEntries) &&
        (access === 'all' || hasSectionAccess(EXTRAS_SECTIONS[key], access)),
    ),
  );
}

type Unavailable = abstract new (...args: never[]) => Error;
/** Custo sem a Linha de Balanço (migração 0038) ou sem os custos dela (0044): a célula `cost` vira `unavailable`. */
export class CostUnavailableError extends Error {
  constructor() {
    super('Aplique as migrações 0038 e 0044 no Supabase para ver o custo da Linha de Balanço.');
    this.name = 'CostUnavailableError';
  }
}
/** Lê uma célula: o bloco pronto, `absent` (o construtor não achou dado), `unavailable` (a migração do módulo
 * não foi aplicada) ou `error` (qualquer outra falha, que vai para o log). Nunca lança. */
export async function readCell<T>(
  key: ExtrasKey,
  read: () => Promise<T | undefined>,
  unavailable: Unavailable,
  onError: (cause: unknown) => void,
): Promise<ExtrasCell<T>> {
  try {
    const data = await read();
    return data === undefined ? { kind: 'absent' } : { kind: 'ready', data };
  } catch (cause) {
    if (cause instanceof unavailable) return { kind: 'unavailable' };
    onError(cause);
    return { kind: 'error', message: EXTRAS_ERRORS[key] };
  }
}

/** A célula de entradas de nota de cada obra a partir da leitura única (07/12/2026): o bloco do período ou `absent`
 * sem entrada registrada nele. Puro. */
export function stockEntryCells(
  workIds: readonly string[],
  read: { kind: 'ready'; records: readonly StockEntryRecord[] } | { kind: 'unavailable' } | { kind: 'error' },
  range: Pick<ExtrasRange, 'start' | 'end'>,
): Map<string, NonNullable<WorkExtras['stockEntries']>> {
  if (read.kind === 'unavailable') return new Map(workIds.map(id => [id, { kind: 'unavailable' }]));
  if (read.kind === 'error') return new Map(workIds.map(id => [id, { kind: 'error', message: EXTRAS_ERRORS.stockEntries }]));
  const byWork = new Map<string, StockEntryRecord[]>(workIds.map(id => [id, []]));
  for (const record of read.records) byWork.get(record.workId)?.push(record);
  return new Map(
    workIds.map(id => {
      const block = buildStockEntryBlock(byWork.get(id) ?? [], { from: range.start, to: range.end });
      return [id, block ? { kind: 'ready', data: block } : { kind: 'absent' }];
    }),
  );
}

/** A célula de segurança de cada obra a partir da leitura única. Puro. */
export function safetyCells(
  workIds: readonly string[],
  read:
    | { kind: 'ready'; types: Parameters<typeof buildSafetyBlock>[1]; items: (PortfolioSafetyItem & { workId: string })[] }
    | { kind: 'unavailable' }
    | { kind: 'error' },
  range: ExtrasRange,
): Map<string, NonNullable<WorkExtras['safety']>> {
  if (read.kind === 'unavailable') return new Map(workIds.map(id => [id, { kind: 'unavailable' }]));
  if (read.kind === 'error') return new Map(workIds.map(id => [id, { kind: 'error', message: EXTRAS_ERRORS.safety }]));
  const byWork = new Map<string, PortfolioSafetyItem[]>(workIds.map(id => [id, []]));
  for (const item of read.items) byWork.get(item.workId)?.push(item);
  return new Map(
    workIds.map(id => {
      const block = buildSafetyBlock(byWork.get(id) ?? [], read.types, { start: range.start, end: range.end }, range.today);
      return [id, block ? { kind: 'ready', data: block } : { kind: 'absent' }];
    }),
  );
}

export interface DashboardExtrasRequest {
  /** As obras a ler (repetidas contam uma vez); a resposta segue esta ordem. Quem chama já conferiu que a pessoa as tem. */
  workIds: readonly string[];
  range: ExtrasRange;
  /** O acesso da pessoa; `'all'` para leituras do sistema (resumo semanal). */
  access: ModuleAccess | 'all';
  /** Traz também a segurança (a aba 0 pede; o Dashboard geral já a recebe por `GET /api/dashboard/obras`). */
  includeSafety?: boolean;
  /** Traz também a lista de presença (03/12/2026): a rota (aba 0 e Dashboard geral) e o panorama da Claudia pedem. */
  includePresence?: boolean;
  /** Traz também as entradas de nota do Estoque (07/12/2026, regra 15 da entrada de nota): só a aba 0 pede. */
  includeStockEntries?: boolean;
  /** Põe os reais no bloco de custo (`CostBlock.money`). A rota passa `role !== 'viewer'`, a regra da visão Custos
   * (`GET /api/lob`); sem o campo, o bloco sai só com percentuais e contagens. */
  money?: boolean;
  /** Controle de custos (2.1, 19/12/2026): monta a célula NA HORA, como a aba 2.1 (Linha de Balanço atual + última
   * leitura do Sienge), quando o período chega a hoje. A rota passa `true` só com uma obra (a aba 0); sem isso, e num
   * período passado, a célula é o resumo da última foto até o fim do período (Dashboard geral, resumo semanal). */
  costControlLive?: boolean;
  /** Quem pede, para os registros de erro. */
  actorId: string;
  label?: string;
  /** Quando informado, recebe o tempo em ms de `works` (as leituras por obra) e de `safety`. */
  durations?: Record<string, number>;
}

export async function readDashboardExtras(request: DashboardExtrasRequest): Promise<DashboardExtrasResponse> {
  const { range, actorId, durations, label = ROUTE } = request;
  const workIds = [...new Set(request.workIds)];
  const allowed = allowedExtras(
    request.access,
    request.includeSafety === true,
    request.includePresence === true,
    request.includeStockEntries === true,
  );
  const money = request.money === true;
  // A primeira obra sem a migração de um módulo dispensa a consulta nas seguintes.
  const missing = new Set<ExtrasKey>();
  const checklistSince = (() => {
    const window = shiftDay(range.today, -CHECKLIST_WINDOW_DAYS);
    return range.start < window ? range.start : window;
  })();

  const timed = async <T>(phase: string, work: Promise<T>): Promise<T> => {
    const startedAt = performance.now();
    try {
      return await work;
    } finally {
      if (durations) durations[phase] = performance.now() - startedAt;
    }
  };
  const cell = async <T>(key: ExtrasKey, workId: string, unavailable: Unavailable, read: () => Promise<T | undefined>) => {
    if (!allowed.has(key)) return undefined;
    if (missing.has(key)) return { kind: 'unavailable' } as ExtrasCell<T>;
    const result = await readCell(key, read, unavailable, cause => logRouteError(label, cause, { actorId, workId, part: key }));
    if (result.kind === 'unavailable') missing.add(key);
    return result;
  };

  // Uma leitura da Linha de Balanço (com os custos) por obra serve o IDP, o custo e o controle de custos; só acontece
  // se uma dessas células for pedida. É a leitura enxuta dos indicadores: sem dependências, lançamentos de fluxo,
  // fotos e linhas de base automáticas (fora a que for a referência).
  const lobReads = new Map<string, ReturnType<typeof loadLobIndicators>>();
  const lobOf = (workId: string) => {
    let read = lobReads.get(workId);
    if (!read) lobReads.set(workId, (read = loadLobIndicators(workId)));
    return read;
  };
  // A ligação da obra com o Sienge, uma leitura por obra para o custo e o diário (20/12/2026).
  const links = new Map<string, ReturnType<typeof loadSiengeLink>>();
  const linkOf = (workId: string) => {
    let read = links.get(workId);
    if (!read) links.set(workId, (read = loadSiengeLink(workId)));
    return read;
  };
  // Responsáveis pelo Diário de Obra (20/12/2026): as marcações de todas as obras numa leitura e os perfis delas em
  // outra, lidas na primeira célula do diário que pedir. Sem a tabela (0082) ou com falha, nenhuma obra sai com
  // responsáveis (o quadro não fala deles) e o resto do diário segue normal; só a falha vai para o log, sem nomes.
  type ResponsiblesRead = { marks: Map<string, DailyResponsibleMark[]>; people: Map<string, DailyResponsiblePerson> } | null;
  let responsiblesRead: Promise<ResponsiblesRead> | undefined;
  const readResponsibles = async (): Promise<ResponsiblesRead> => {
    try {
      const marks = dailyMarksByWork(await loadAllDailyResponsibles(), workIds);
      const people = await loadPeopleByIds([...marks.values()].flat().map(mark => mark.profileId));
      return { marks, people: new Map(people.map(person => [person.id, person])) };
    } catch (cause) {
      if (!(cause instanceof DailyResponsiblesUnavailableError)) logRouteError(label, cause, { actorId, part: 'dailyResponsibles' });
      return null;
    }
  };
  const responsiblesOf = async (workId: string): Promise<DailyResponsiblesBlock | undefined> => {
    const read = await (responsiblesRead ??= readResponsibles());
    if (!read) return undefined;
    // Sem a ligação lida, os nomes saem e o aviso "sem responsável" não (não se sabe se a obra tem lembrete).
    const link = await linkOf(workId).catch(() => null);
    return buildDailyResponsibles(workId, read.marks.get(workId) ?? [], read.people, link ? link.buildingId !== null : null);
  };
  // Controle de custos (19/12/2026): as fotos de todas as obras numa leitura só, até o fim do período (ou hoje), lidas
  // na primeira célula que pedir. A falha (ou a migração 0081 ausente) chega a cada célula pelo `readCell`.
  const costUntil = range.end < range.today ? range.end : range.today;
  let snapshotsRead: Promise<Map<string, CostSnapshotPair>> | undefined;
  const snapshots = () => (snapshotsRead ??= listLatestCostSnapshots(workIds, costUntil));
  const costLive = request.costControlLive === true && range.end >= range.today;
  const readCostControl = async (workId: string) => {
    const pair = (await snapshots()).get(workId);
    // Nenhuma foto até o fim do período: a obra ainda não usa a 2.1 (a primeira leitura é sempre de alguém).
    if (!pair) return undefined;
    if (!costLive) {
      // A aba 0 num período passado diz os nomes dos pacotes de maior estouro; o Dashboard geral não lê a Linha de
      // Balanço só para isso.
      const names = request.costControlLive
        ? new Map((await lobOf(workId)).data.services.map(service => [service.id, service.name] as const))
        : undefined;
      return costControlBlockFromSnapshot(pair, names);
    }
    try {
      const [lob, reading] = await Promise.all([lobOf(workId), loadLatestReading(workId)]);
      const report = costControlReport({ lob: lob.data, reading, today: range.today });
      return costControlBlockFromReport(report, { today: range.today, latest: pair.latest, previous: pair.previous });
    } catch (cause) {
      throw cause instanceof LobUnavailableError ? new CostControlUnavailableError() : cause;
    }
  };

  const readWork = async (workId: string): Promise<WorkExtras> => {
    const readLob = () => lobOf(workId);
    const readLobWithCosts = async () => {
      try {
        const read = await readLob();
        if (!read.costsAvailable) throw new CostUnavailableError();
        return read.data;
      } catch (cause) {
        throw cause instanceof LobUnavailableError ? new CostUnavailableError() : cause;
      }
    };
    const [headcount, production, restrictions, lob, cost, checklist, daily, presence, costControl] = await Promise.all([
      cell('headcount', workId, HeadcountUnavailableError, async () => {
        const { entries, lastDay } = await loadHeadcountRange(workId, range.start, range.end);
        return buildHeadcountBlock(entries, range, { lastDay });
      }),
      cell('production', workId, ProductionUnavailableError, async () => {
        const { entries, lastDay } = await loadProductionRange(workId, range.start, range.end);
        return buildProductionBlock(entries, range, { lastDay });
      }),
      cell('restrictions', workId, PendingUnavailableError, async () => {
        const cards = await loadPendingCards(workId);
        return cards.length ? buildRestrictionsBlock(cards, await listPeople(workId), range) : undefined;
      }),
      cell('lob', workId, LobUnavailableError, async () => buildLobBlock((await readLob()).data, range)),
      cell('cost', workId, CostUnavailableError, async () => {
        const [data, link] = await Promise.all([readLobWithCosts(), linkOf(workId)]);
        return buildCostBlock(data, range, { siengeLinked: link.buildingId !== null, money });
      }),
      cell('checklist', workId, ChecklistUnavailableError, async () =>
        buildChecklistBlock(await loadChecklist(workId, checklistSince), range),
      ),
      cell('daily', workId, DailyReportUnavailableError, async () => {
        // Desde 14/12/2026, a mão de obra como foi ao Sienge (a foto do envio vem na mesma leitura) e as empresas da
        // obra sem ligação: a contagem é só informação e nunca derruba a célula. Os responsáveis (20/12/2026) também não.
        const [{ reports, photos, lastDay, lastSentDay, sentCrews }, unlinkedCompanies, responsibles] = await Promise.all([
          loadDailyRange(workId, range.start, range.end),
          countUnlinkedForWork(workId).catch(() => null),
          responsiblesOf(workId).catch(() => undefined),
        ]);
        return buildDailyBlock(reports, photos, range, { lastDay, lastSentDay, sentCrews, unlinkedCompanies, responsibles });
      }),
      cell('presence', workId, PresenceDashboardUnavailableError, async () =>
        buildPresenceBlock(await loadPresenceRange(workId, range.start, range.end), range),
      ),
      cell('costControl', workId, CostControlUnavailableError, () => readCostControl(workId)),
    ]);
    return {
      workId,
      ...(headcount ? { headcount } : {}),
      ...(production ? { production } : {}),
      ...(restrictions ? { restrictions } : {}),
      ...(lob ? { lob } : {}),
      ...(cost ? { cost } : {}),
      ...(checklist ? { checklist } : {}),
      ...(daily ? { daily } : {}),
      ...(presence ? { presence } : {}),
      ...(costControl ? { costControl } : {}),
    };
  };
  const readSafety = async (): Promise<Map<string, NonNullable<WorkExtras['safety']>> | undefined> => {
    if (!allowed.has('safety') || !workIds.length) return undefined;
    try {
      const { types, items } = await loadSafetyOverview(workIds);
      return safetyCells(workIds, { kind: 'ready', types, items }, range);
    } catch (cause) {
      if (cause instanceof SafetyUnavailableError) return safetyCells(workIds, { kind: 'unavailable' }, range);
      logRouteError(label, cause, { actorId, part: 'safety' });
      return safetyCells(workIds, { kind: 'error' }, range);
    }
  };

  // As entradas de nota numa leitura para todas as obras, registradas desde o começo do período (dia de Brasília).
  const readStockEntries = async (): Promise<Map<string, NonNullable<WorkExtras['stockEntries']>> | undefined> => {
    if (!allowed.has('stockEntries') || !workIds.length) return undefined;
    try {
      const records = await listStockEntriesForWorks(workIds, stockEntrySince(range.start));
      return stockEntryCells(workIds, { kind: 'ready', records }, range);
    } catch (cause) {
      if (cause instanceof StockEntryUnavailableError) return stockEntryCells(workIds, { kind: 'unavailable' }, range);
      logRouteError(label, cause, { actorId, part: 'stockEntries' });
      return stockEntryCells(workIds, { kind: 'error' }, range);
    }
  };

  const [works, safety, stockEntries] = await Promise.all([
    timed('works', mapLimited(workIds, WORK_CONCURRENCY, readWork)),
    timed('safety', readSafety()),
    timed('stockEntries', readStockEntries()),
  ]);
  return {
    range,
    works: works.map(work => {
      const cellOfSafety = safety?.get(work.workId);
      const cellOfEntries = stockEntries?.get(work.workId);
      return {
        ...work,
        ...(cellOfSafety ? { safety: cellOfSafety } : {}),
        ...(cellOfEntries ? { stockEntries: cellOfEntries } : {}),
      };
    }),
  };
}

// ─── A consulta da rota ──────────────────────────────────────────────────────────────────────────────

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (value: string | null): value is string =>
  !!value &&
  ISO_DAY.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
/** O maior intervalo aceito: dez anos (a escala anual de uma obra longa cabe com folga). */
export const EXTRAS_MAX_DAYS = 3660;

export type ExtrasQuery =
  | { ok: true; start: string; end: string; workId?: string; includeSafety: boolean; includeStockEntries?: true }
  | { ok: false; error: string };
/** Lê `de`, `ate`, `obra`, `seguranca` e `entradas` (07/12/2026; o campo só vem quando pedido) da URL. Puro. */
export function parseExtrasQuery(params: URLSearchParams): ExtrasQuery {
  const start = params.get('de');
  const end = params.get('ate');
  if (!validDay(start) || !validDay(end)) return { ok: false, error: 'Informe o período em "de" e "ate", no formato AAAA-MM-DD.' };
  if (end < start) return { ok: false, error: 'O fim do período vem antes do início.' };
  const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000;
  if (days > EXTRAS_MAX_DAYS) return { ok: false, error: 'Período longo demais.' };
  const workId = params.get('obra')?.trim();
  return {
    ok: true,
    start,
    end,
    ...(workId ? { workId } : {}),
    includeSafety: params.get('seguranca') === '1',
    ...(params.get('entradas') === '1' ? { includeStockEntries: true as const } : {}),
  };
}
