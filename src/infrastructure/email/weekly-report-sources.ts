import type { SupabaseClient } from '@supabase/supabase-js';
import type { LocalDate, PlanningData } from '../../domain/entities';
import { addDays, startOfWeek } from '../../domain/validation';
import { accessScreen, screenOrder } from '../../domain/access-usage';
import { agentConfigFromEnv } from '../../domain/agent-cost';
import { stockPosition, type StockRead } from '../../domain/stock';
import type { StockEntryRecord } from '../../domain/stock-entry';
import { stockEntrySince, stockEntryWeekOf } from '../../domain/stock-entry-report';
import type {
  DiaryWeek,
  StockEntryWeek,
  StockWeek,
  UsageWeek,
  WeeklyReportSources,
  WeeklyReportWeek,
} from '../../domain/weekly-report-types';
import type { PlanningRepository } from '../../application/ports/planning-repository';
import { getPlanning, type Planning } from '../../application/use-cases/get-planning';
import { localDay, workdayCoverage } from '../../modules/dashboard/extras/blocks';
import type { DashboardExtrasResponse, ExtrasRange } from '../../modules/dashboard/extras/types';
import { composePortfolio, portfolioRange } from '../../modules/dashboard/portfolio/compose';
import type { PortfolioData, PortfolioSourcesResponse } from '../../modules/dashboard/portfolio/types';
import type { PeriodSelection } from '../../modules/dashboard/period';
import { SIENGE_ACCOUNTS } from '../../domain/sienge-account';
import { siengeAccountConfigured } from '../integrations/sienge/client';
import { readStock } from '../integrations/sienge/stock-read';
import { logRouteError } from '../log';
import { getServiceClient } from '../repositories/supabase/client';
import { readDashboardExtras } from '../repositories/supabase/dashboard-extras';
import { SupabasePlanningRepository } from '../repositories/supabase/planning-repository';
import { mapLimited, readPortfolioSources } from '../repositories/supabase/portfolio-sources';
import { readSupplyPortfolio } from '../repositories/supabase/supply-portfolio';
import { listStockEntriesForWorks, StockEntryUnavailableError } from '../repositories/supabase/stock-entry-repository';
import { composeWeeklySummary } from './weekly-summary';

/** Fontes do relatório semanal por e-mail (01/12/2026, modelo aprovado "Relatório semanal do Obra 360"): lê o banco
 * no servidor, com a chave de serviço, como admin com todos os módulos, sobre as obras ATIVAS (`works.active`, como o
 * resumo de 12/11), e devolve `WeeklyReportSources` (`domain/weekly-report-types.ts`) para a semana do relatório e a
 * anterior. Não grava nada no banco do Obra 360 por conta própria; a única gravação indireta é a de `readStock`, que
 * liga ao cadastro de insumos o insumo do Sienge que ainda não existia (como a tela e a Claudia).
 *
 * De onde vem cada parte de uma semana (segunda `week`, sábado `week + 5`):
 * - `summary`: `composeWeeklySummary` como está (curto prazo, histograma, produtividade e as regras de "cumprir");
 * - `portfolio`: o Dashboard geral composto no servidor na escala semanal (`escala=semana&periodo=<segunda>`), com
 *   os mesmos passos do `portfolio` da Claudia geral: planejamento, `readPortfolioSources`, `portfolioRange`,
 *   `readDashboardExtras` e `composePortfolio`. Planejamento e fontes são lidos UMA vez para as duas semanas; os
 *   quadros de controles (`readDashboardExtras`), uma vez por semana, porque dependem do intervalo;
 * - `diary`: Diário de Obra (3.4), dias úteis com diário enviado ao Sienge (`daily_reports.status = 'sent'`, o mesmo
 *   "Enviado" da tela; o envio grava `sent_at` junto e a reabertura limpa os dois);
 * - `stock`: Estoque (3.5), lotes de saída lançados no Sienge (`stock_exits.status = 'sent'`, pela `movement_date`,
 *   o dia de Brasília do lançamento) e, só na semana do relatório, os itens abaixo do mínimo pela posição do Sienge;
 * - `entries` (07/12/2026, regra 15 da entrada de nota): as entradas de nota do Estoque, pelo dia de Brasília do
 *   registro (`stock_entries.created_at`, `listStockEntriesForWorks` desde a segunda da semana anterior), só das
 *   obras com entrada na semana. Sem a migração 0069 ou com a leitura falhando, o campo não vem e a seção some.
 * E, só na semana do relatório, `usage`: uso do sistema por obra (`access_usage`) e a Claudia (`agent_usage`).
 *
 * Falhas: a semana do relatório sem planejamento ou sem resumo derruba a leitura (não há relatório sem eles); a
 * semana anterior que falhar sai ausente (cartões sem seta); diário, estoque, posição do Sienge, uso e Claudia caem
 * sozinhos ("Indisponível" ou a parte some), sempre com registro em `logRouteError('resumo-semanal', …)`. Nenhum
 * endereço de e-mail passa por aqui. */

const LABEL = 'resumo-semanal';
/** Quem lê quando ninguém pediu (o relógio de sábado); o envio avulso passa a pessoa. Mesmo padrão de `composeWeeklySummary`. */
const SCHEDULER_ACTOR = 'agendador';
const PAGE = 1000;
/** Leituras de existência (uma linha) ao mesmo tempo. */
const PROBE_CONCURRENCY = 4;
/** Posição do Sienge: até 20 s por obra e no máximo 2 obras ao mesmo tempo (a cota do Sienge é dividida com as telas). */
export const STOCK_POSITION_TIMEOUT_MS = 20_000;
export const STOCK_POSITION_CONCURRENCY = 2;
/** Quantos nomes de insumo abaixo do mínimo vão para o e-mail. */
export const BELOW_MINIMUM_NAMES = 3;
/** Quantas telas "Mais usado" por obra. */
export const TOP_SCREENS = 2;

const PORTFOLIO_SOURCES_ERROR = 'Não foi possível carregar os dados das obras.';
const EXTRAS_ERROR = 'Não foi possível carregar os quadros de controles da obra.';

const missingRelation = (code?: string) => code === '42P01' || code === 'PGRST205' || code === '42703' || code === 'PGRST204';
const round6 = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

/** A tabela (ou a coluna) ainda não existe: a migração do módulo não foi aplicada. */
export class MissingRelationError extends Error {
  constructor(readonly table: string) {
    super(`Tabela ${table} indisponível (migração não aplicada).`);
    this.name = 'MissingRelationError';
  }
}

// ─── Semanas ─────────────────────────────────────────────────────────────────────────────────────────

/** A segunda-feira da semana do relatório e a da semana anterior. */
export function reportWeeks(week: LocalDate): { current: LocalDate; previous: LocalDate } {
  const current = startOfWeek(week);
  return { current, previous: addDays(current, -7) };
}

/** A seleção do Dashboard geral para a semana: escala semanal com a segunda como período, a mesma de
 * `?escala=semana&periodo=<segunda>` (`parsePeriodParams`). */
export function weekSelection(monday: LocalDate): PeriodSelection {
  return { scale: 'semana', key: startOfWeek(monday) };
}

/** O intervalo de segunda a sábado da semana, como os quadros de controles e o resumo de 12/11. */
export function weekRange(monday: LocalDate, today: LocalDate): ExtrasRange {
  const start = startOfWeek(monday);
  return { start, end: addDays(start, 5), today };
}

// ─── Diário de Obra (3.4) ────────────────────────────────────────────────────────────────────────────

export interface DiaryRow {
  work_id: string;
  report_date: string;
  status: string | null;
}

/** Enviado ao Sienge, como a tela do diário mostra "Enviado". */
export const diarySent = (row: Pick<DiaryRow, 'status'>) => row.status === 'sent';

/** O diário de cada obra na semana `range`, a partir das linhas lidas (podem incluir outras semanas). A obra sem
 * nenhum diário até o sábado da semana (nas linhas ou em `usedBefore`, que diz quem teve diário antes delas) sai
 * `absent`, como o histograma e a produtividade, que contam "a obra não tem linha até o fim do período". As demais
 * saem com os dias úteis de diário enviado (`workdayCoverage`). Puro. */
export function diaryWeeks(
  workIds: readonly string[],
  rows: readonly DiaryRow[],
  usedBefore: ReadonlySet<string>,
  range: ExtrasRange,
): Record<string, DiaryWeek> {
  const used = new Set<string>();
  const sent = new Map<string, Set<string>>();
  for (const row of rows) {
    const day = row.report_date?.slice(0, 10);
    if (!day || day > range.end) continue;
    used.add(row.work_id);
    if (day < range.start || !diarySent(row)) continue;
    const days = sent.get(row.work_id);
    if (days) days.add(day);
    else sent.set(row.work_id, new Set([day]));
  }
  return Object.fromEntries(
    workIds.map((id): [string, DiaryWeek] => [
      id,
      used.has(id) || usedBefore.has(id) ? { kind: 'ready', coverage: workdayCoverage(sent.get(id) ?? [], range) } : { kind: 'absent' },
    ]),
  );
}

/** Os diários de `from` a `to` e as obras que já tinham diário antes de `from` (uma linha por obra, para não
 * trazer o histórico inteiro). Lança `MissingRelationError` sem a migração 0059. */
export async function readDiaryRows(
  client: SupabaseClient,
  workIds: readonly string[],
  from: LocalDate,
  to: LocalDate,
): Promise<{ rows: DiaryRow[]; usedBefore: Set<string> }> {
  if (!workIds.length) return { rows: [], usedBefore: new Set() };
  const rows = await readPages<DiaryRow>('daily_reports', (start, end) =>
    client
      .from('daily_reports')
      .select('id, work_id, report_date, status')
      .in('work_id', [...workIds])
      .gte('report_date', from)
      .lte('report_date', to)
      .order('id')
      .range(start, end),
  );
  const before = await mapLimited(workIds, PROBE_CONCURRENCY, async workId => {
    const { data, error } = await client.from('daily_reports').select('id').eq('work_id', workId).lt('report_date', from).limit(1);
    return { workId, error, found: Boolean(data?.length) };
  });
  const failure = before.find(item => item.error);
  if (failure?.error) throw readError('daily_reports', failure.error);
  return { rows, usedBefore: new Set(before.filter(item => item.found).map(item => item.workId)) };
}

// ─── Estoque (3.5) ───────────────────────────────────────────────────────────────────────────────────

export interface StockExitRow {
  work_id: string;
  movement_date: string;
  status: string;
}
export interface StockMinimumRow {
  work_id: string;
}
/** Itens com mínimo cadastrado abaixo dele, pela posição do Sienge. */
export interface BelowMinimum {
  count: number;
  items: string[];
}

/** O estoque de cada obra na semana. Usa o estoque quem tem mínimo cadastrado ou algum lote de saída registrado até
 * o sábado da semana (qualquer situação: o lote recusado também é uso); os demais saem `absent`. `exits` conta os
 * lotes que o Sienge aceitou (`sent`) com data de segunda a sábado. `belowMinimum` só vem para a obra cuja posição
 * do Sienge foi lida (`positions`). O cadastro de insumos (`stock_items`) é da empresa, sem obra, e não entra. Puro. */
export function stockWeeks(
  workIds: readonly string[],
  input: { exits: readonly StockExitRow[]; minimums: readonly StockMinimumRow[]; positions?: ReadonlyMap<string, BelowMinimum> },
  range: Pick<ExtrasRange, 'start' | 'end'>,
): Record<string, StockWeek> {
  const used = new Set(input.minimums.map(row => row.work_id));
  const exits = new Map<string, number>();
  for (const row of input.exits) {
    const day = row.movement_date?.slice(0, 10);
    if (!day || day > range.end) continue;
    used.add(row.work_id);
    if (day >= range.start && row.status === 'sent') exits.set(row.work_id, (exits.get(row.work_id) ?? 0) + 1);
  }
  return Object.fromEntries(
    workIds.map((id): [string, StockWeek] => {
      if (!used.has(id)) return [id, { kind: 'absent' }];
      const below = input.positions?.get(id);
      return [
        id,
        {
          kind: 'ready',
          exits: exits.get(id) ?? 0,
          ...(below ? { belowMinimum: below.count } : {}),
          ...(below?.items.length ? { belowMinimumItems: below.items } : {}),
        },
      ];
    }),
  );
}

/** Os itens com mínimo cadastrado e saldo do Sienge abaixo dele (inclui zerado e negativo), em ordem alfabética,
 * como a posição da tela. `undefined` quando a posição não foi lida do Sienge. Puro. */
export function belowMinimumOf(read: StockRead): BelowMinimum | undefined {
  if (read.sienge.status !== 'ok' || !read.balances) return undefined;
  const rows = stockPosition(read).filter(row => row.minQuantity !== null && row.balance < row.minQuantity);
  return { count: rows.length, items: rows.slice(0, BELOW_MINIMUM_NAMES).map(row => row.item.name) };
}

/** Os lotes de saída registrados até `until` e os mínimos das obras. Tabela ausente (0061 ou 0063 não aplicada)
 * conta como vazia: o módulo não existe e a obra sai "Não usa". */
export async function readStockRows(
  client: SupabaseClient,
  workIds: readonly string[],
  until: LocalDate,
): Promise<{ exits: StockExitRow[]; minimums: StockMinimumRow[] }> {
  if (!workIds.length) return { exits: [], minimums: [] };
  const orEmpty = <T>(read: Promise<T[]>) =>
    read.catch((cause: unknown) => {
      if (cause instanceof MissingRelationError) return [] as T[];
      throw cause;
    });
  const [exits, minimums] = await Promise.all([
    orEmpty(
      readPages<StockExitRow>('stock_exits', (start, end) =>
        client
          .from('stock_exits')
          .select('batch_id, work_id, movement_date, status')
          .in('work_id', [...workIds])
          .lte('movement_date', until)
          .order('batch_id')
          .range(start, end),
      ),
    ),
    orEmpty(
      readPages<StockMinimumRow>('stock_minimums', (start, end) =>
        client
          .from('stock_minimums')
          .select('work_id, item_id')
          .in('work_id', [...workIds])
          .order('work_id')
          .order('item_id')
          .range(start, end),
      ),
    ),
  ]);
  return { exits, minimums };
}

/** A promessa ou um erro de tempo esgotado depois de `ms`. A leitura abandonada segue até o fim, mas o resultado
 * dela é ignorado. */
export function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: tempo esgotado (${ms} ms).`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/** A posição do Sienge (a fonte da verdade do saldo) de cada obra, pela mesma leitura da tela, sem os movimentos,
 * como o Dashboard geral (`GET /api/estoque/geral`). No máximo `concurrency` obras ao mesmo tempo e `timeoutMs` por
 * obra; a obra que falhar, estourar o tempo ou voltar sem leitura do Sienge fica fora do mapa (o e-mail cala). */
export async function readStockBelowMinimum(
  workIds: readonly string[],
  options: {
    actorId: string;
    read?: (workId: string) => Promise<StockRead>;
    timeoutMs?: number;
    concurrency?: number;
  },
): Promise<Map<string, BelowMinimum>> {
  const read = options.read ?? ((workId: string) => readStock(workId, { actorId: options.actorId, movements: false }));
  const results = await mapLimited(workIds, options.concurrency ?? STOCK_POSITION_CONCURRENCY, async workId => {
    try {
      const below = belowMinimumOf(await withTimeout(read(workId), options.timeoutMs ?? STOCK_POSITION_TIMEOUT_MS, 'posição do Sienge'));
      return below ? ([workId, below] as const) : undefined;
    } catch (cause) {
      logRouteError(LABEL, cause, { part: 'estoque-sienge', workId });
      return undefined;
    }
  });
  return new Map(results.filter(item => item !== undefined));
}

// ─── Entradas de nota (3.5), 07/12/2026 ──────────────────────────────────────────────────────────────

/** As entradas de nota de cada obra na semana `range` (segunda a sábado), pelo dia de Brasília do registro: só as
 * obras de `workIds` com alguma entrada na semana têm a chave (`stockEntryWeekOf`). Puro. */
export function stockEntryWeeks(
  workIds: readonly string[],
  records: readonly StockEntryRecord[],
  range: Pick<ExtrasRange, 'start' | 'end'>,
): Record<string, StockEntryWeek> {
  const byWork = new Map<string, StockEntryRecord[]>(workIds.map(id => [id, []]));
  for (const record of records) byWork.get(record.workId)?.push(record);
  return Object.fromEntries(
    [...byWork].flatMap(([id, list]) => {
      const week = stockEntryWeekOf(list, { from: range.start, to: range.end });
      return week ? [[id, week] as const] : [];
    }),
  );
}

/** As entradas registradas desde `from` (a segunda da semana anterior). `undefined` sem a migração 0069 (calado) ou
 * com a leitura falhando (com registro): a seção some do e-mail. `read` é para os testes. */
export async function readStockEntries(
  workIds: readonly string[],
  from: LocalDate,
  read: (workIds: readonly string[], since: string) => Promise<StockEntryRecord[]> = listStockEntriesForWorks,
): Promise<StockEntryRecord[] | undefined> {
  if (!workIds.length) return [];
  try {
    return await read(workIds, stockEntrySince(from));
  } catch (cause) {
    if (!(cause instanceof StockEntryUnavailableError)) logRouteError(LABEL, cause, { part: 'entradas', from });
    return undefined;
  }
}

// ─── Uso do sistema e Claudia ────────────────────────────────────────────────────────────────────────

export interface AccessUsageRow {
  profile_id: string;
  work_id: string | null;
  screen: string;
  seconds: number | string | null;
}

/** Por obra: pessoas distintas, segundos somados e as telas com mais tempo, já com o nome da aba "Acessos"
 * (`accessScreen(...).label`, sem o número do menu). Só as obras de `workIds` (as ativas) e só tempo positivo, como
 * `access_report`. Em ordem de mais tempo. Puro. */
export function usageByWork(rows: readonly AccessUsageRow[], workIds?: ReadonlySet<string>): UsageWeek['byWork'] {
  const byWork = new Map<string, { people: Set<string>; seconds: number; screens: Map<string, number> }>();
  for (const row of rows) {
    const seconds = Number(row.seconds) || 0;
    if (!row.work_id || seconds <= 0 || (workIds && !workIds.has(row.work_id))) continue;
    let entry = byWork.get(row.work_id);
    if (!entry) {
      entry = { people: new Set(), seconds: 0, screens: new Map() };
      byWork.set(row.work_id, entry);
    }
    entry.people.add(row.profile_id);
    entry.seconds += seconds;
    entry.screens.set(row.screen, (entry.screens.get(row.screen) ?? 0) + seconds);
  }
  return [...byWork]
    .map(([workId, entry]) => ({
      workId,
      people: entry.people.size,
      seconds: entry.seconds,
      topScreens: [...entry.screens]
        .sort((a, b) => b[1] - a[1] || screenOrder(a[0]) - screenOrder(b[0]))
        .slice(0, TOP_SCREENS)
        .map(([key]) => accessScreen(key).label),
    }))
    .sort((a, b) => b.seconds - a.seconds || b.people - a.people || a.workId.localeCompare(b.workId));
}

export interface AgentUsageRow {
  kind: string;
  cost_usd: number | string | null;
  created_at: string;
}

/** A Claudia na semana: as perguntas respondidas (linhas `kind = 'pergunta'` do livro-razão `agent_usage`; o campo
 * do contrato se chama `conversations`, e o e-mail diz "perguntas") e o custo de todas as linhas. Só os dias de
 * Brasília de `range`. Puro. */
export function agentWeek(
  rows: readonly AgentUsageRow[],
  range: Pick<ExtrasRange, 'start' | 'end'>,
  monthlyBudgetUsd: number,
): NonNullable<UsageWeek['agent']> {
  let conversations = 0;
  let cost = 0;
  for (const row of rows) {
    const day = localDay(row.created_at);
    if (!day || day < range.start || day > range.end) continue;
    if (row.kind === 'pergunta') conversations += 1;
    cost += Number(row.cost_usd) || 0;
  }
  return { conversations, costUsd: round6(cost), monthlyBudgetUsd };
}

/** O tempo nas telas das obras de segunda a sábado (`day`, dia de Brasília). */
export async function readAccessUsage(client: SupabaseClient, range: Pick<ExtrasRange, 'start' | 'end'>): Promise<AccessUsageRow[]> {
  return readPages<AccessUsageRow>('access_usage', (start, end) =>
    client
      .from('access_usage')
      .select('id, profile_id, work_id, screen, seconds')
      .gte('day', range.start)
      .lte('day', range.end)
      .gt('seconds', 0)
      .not('work_id', 'is', null)
      .order('id')
      .range(start, end),
  );
}

/** As chamadas da Claudia de segunda 00:00 a sábado 23:59 de Brasília (UTC−3, sem horário de verão desde 2019). */
export async function readAgentUsage(client: SupabaseClient, range: Pick<ExtrasRange, 'start' | 'end'>): Promise<AgentUsageRow[]> {
  return readPages<AgentUsageRow>('agent_usage', (start, end) =>
    client
      .from('agent_usage')
      .select('id, kind, cost_usd, created_at')
      .gte('created_at', `${range.start}T00:00:00-03:00`)
      .lt('created_at', `${addDays(range.end, 1)}T00:00:00-03:00`)
      .order('created_at')
      .order('id')
      .range(start, end),
  );
}

// ─── Leitura paginada ────────────────────────────────────────────────────────────────────────────────

type DbError = { code?: string; message: string };
type PageResult = { data: unknown[] | null; error: DbError | null };

const readError = (table: string, error: DbError) =>
  missingRelation(error.code) ? new MissingRelationError(table) : new Error(`Falha ao ler ${table} (${error.code ?? 'sem código'}).`);

/** Lê todas as páginas de 1000 linhas (o PostgREST corta em 1000). `fetchPage` recebe o intervalo inclusivo. */
export async function readPages<T>(table: string, fetchPage: (from: number, to: number) => PromiseLike<PageResult>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1);
    if (error) throw readError(table, error);
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) return rows;
  }
}

// ─── Dashboard geral da semana ───────────────────────────────────────────────────────────────────────

/** Repositório de leitura para `getPlanning`, que só usa o snapshot. */
const readOnly = (data: PlanningData): PlanningRepository =>
  ({
    getSnapshot: async () => data,
    transaction: async () => {
      throw new Error('Somente leitura.');
    },
    commit: async () => {
      throw new Error('Somente leitura.');
    },
  }) as unknown as PlanningRepository;

interface PortfolioBase {
  planning: Planning;
  works: Planning['data']['works'];
  workIds: string[];
  sources: PortfolioSourcesResponse | { error: string };
}

/** Planejamento e fontes do Dashboard geral, lidos uma vez para as duas semanas. O recorte é o de quem desenvolve
 * (todas as obras pedidas, todos os módulos): o snapshot já vem recortado pelas obras (`planning_snapshot`) e não há
 * pessoa para `scopePlanning`, que só filtra pelas obras do perfil; `slimForModules` não se aplica a quem desenvolve. */
async function loadPortfolioBase(workIds: string[], today: LocalDate, actorId: string): Promise<PortfolioBase> {
  const [snapshot, sources] = await Promise.all([
    new SupabasePlanningRepository().getSnapshot({ workIds }),
    readPortfolioSources({ workIds, actorId, developer: true, modules: [], label: LABEL }).catch((cause: unknown) => {
      logRouteError(LABEL, cause, { part: 'portfolio-sources' });
      return { error: PORTFOLIO_SOURCES_ERROR };
    }),
  ]);
  const planning = await getPlanning(readOnly(snapshot), today);
  const ids = new Set(workIds);
  return { planning, works: planning.data.works.filter(work => ids.has(work.id)), workIds, sources };
}

/** O Dashboard geral na escala semanal, com os quadros de controles lidos para o intervalo da semana. Lança se o
 * período resolvido não for a semana pedida (`resolvePeriod` cai na semana âncora quando a chave sai dos limites,
 * por exemplo antes da primeira semana com dado): número de outra semana seria pior que nenhum. */
async function composePortfolioWeek(base: PortfolioBase, monday: LocalDate, today: LocalDate, actorId: string): Promise<PortfolioData> {
  const { planning, works, sources } = base;
  const selection = weekSelection(monday);
  const range = portfolioRange({ planning, works, selection, today });
  let extras: DashboardExtrasResponse | { error: string } | undefined;
  if (range) {
    try {
      extras = await readDashboardExtras({ workIds: base.workIds, range, access: 'all', actorId, label: LABEL });
    } catch (cause) {
      logRouteError(LABEL, cause, { part: 'portfolio-extras', week: monday });
      extras = { error: EXTRAS_ERROR };
    }
  }
  const data = composePortfolio({
    planning,
    works,
    sources,
    ...(extras ? { extras } : {}),
    selection,
    today,
    developer: true,
    modules: [],
  });
  if (data.period.scale !== 'semana' || data.period.key !== monday)
    throw new Error(`O Dashboard geral resolveu ${data.period.key} no lugar da semana ${monday}.`);
  return data;
}

// ─── Composição ──────────────────────────────────────────────────────────────────────────────────────

type DiaryRead = { kind: 'ok'; rows: DiaryRow[]; usedBefore: Set<string> } | { kind: 'absent' } | { kind: 'unavailable' };
type StockRowsRead = { kind: 'ok'; exits: StockExitRow[]; minimums: StockMinimumRow[] } | { kind: 'unavailable' };

const allWorks = <T>(workIds: readonly string[], value: T): Record<string, T> => Object.fromEntries(workIds.map(id => [id, value]));

async function loadActiveWorks(client: SupabaseClient): Promise<{ id: string; name: string; code: string }[]> {
  const { data, error } = await client.from('works').select('id, name, code, active');
  if (error) throw new Error(`Falha ao ler works (${error.code ?? 'sem código'}).`);
  return (data as { id: string; name: string; code: string; active: boolean }[]).filter(work => work.active);
}

async function loadDiary(client: SupabaseClient, workIds: string[], from: LocalDate, to: LocalDate): Promise<DiaryRead> {
  try {
    return { kind: 'ok', ...(await readDiaryRows(client, workIds, from, to)) };
  } catch (cause) {
    if (cause instanceof MissingRelationError) return { kind: 'absent' };
    logRouteError(LABEL, cause, { part: 'diario', from, to });
    return { kind: 'unavailable' };
  }
}

async function loadStock(client: SupabaseClient, workIds: string[], until: LocalDate): Promise<StockRowsRead> {
  try {
    return { kind: 'ok', ...(await readStockRows(client, workIds, until)) };
  } catch (cause) {
    logRouteError(LABEL, cause, { part: 'estoque', until });
    return { kind: 'unavailable' };
  }
}

async function loadUsage(client: SupabaseClient, workIds: string[], range: ExtrasRange): Promise<UsageWeek | undefined> {
  const [access, agent] = await Promise.allSettled([readAccessUsage(client, range), readAgentUsage(client, range)]);
  if (access.status === 'rejected') {
    logRouteError(LABEL, access.reason, { part: 'uso', week: range.start });
    return undefined;
  }
  if (agent.status === 'rejected') logRouteError(LABEL, agent.reason, { part: 'claudia', week: range.start });
  return {
    byWork: usageByWork(access.value, new Set(workIds)),
    ...(agent.status === 'fulfilled' ? { agent: agentWeek(agent.value, range, agentConfigFromEnv(process.env).budgetUsd) } : {}),
  };
}

const diaryOf = (read: DiaryRead, workIds: string[], range: ExtrasRange): Record<string, DiaryWeek> =>
  read.kind === 'ok' ? diaryWeeks(workIds, read.rows, read.usedBefore, range) : allWorks<DiaryWeek>(workIds, { kind: read.kind });

const stockOf = (
  read: StockRowsRead,
  workIds: string[],
  range: ExtrasRange,
  positions?: ReadonlyMap<string, BelowMinimum>,
): Record<string, StockWeek> =>
  read.kind === 'ok'
    ? stockWeeks(workIds, { exits: read.exits, minimums: read.minimums, ...(positions ? { positions } : {}) }, range)
    : allWorks<StockWeek>(workIds, { kind: 'unavailable' });

/** As fontes do relatório da semana `week` (qualquer dia dela; vale a segunda) montado em `today`. `actorId` só
 * vai para os registros de erro e para o autor do insumo que a leitura do Sienge criar no cadastro; padrão:
 * "agendador", como `composeWeeklySummary`. */
export async function composeWeeklyReportSources(input: {
  week: LocalDate;
  today: LocalDate;
  actorId?: string;
}): Promise<WeeklyReportSources> {
  const { current: week, previous: previousWeek } = reportWeeks(input.week);
  const { today } = input;
  const actorId = input.actorId ?? SCHEDULER_ACTOR;
  const client = getServiceClient();
  const workIds = (await loadActiveWorks(client)).map(work => work.id);
  const currentRange = weekRange(week, today);
  const previousRange = weekRange(previousWeek, today);

  const [base, diary, stock, usage, entries, supply] = await Promise.all([
    loadPortfolioBase(workIds, today, actorId),
    loadDiary(client, workIds, previousRange.start, currentRange.end),
    loadStock(client, workIds, currentRange.end),
    loadUsage(client, workIds, currentRange),
    readStockEntries(workIds, previousRange.start),
    // Suprimentos (cronograma de suprimentos, 15/12/2026, regra 15 do modelo): retrato de hoje pela Linha de Balanço,
    // a mesma leitura da aba Suprimentos do Dashboard geral, no dia do relatório. Sem a migração 0078 vem
    // `available: false` e o domínio omite a seção; falha de leitura vira ausente e o resto do e-mail sai.
    readSupplyPortfolio({ workIds, actorId, canEdit: false, label: LABEL, today }).catch((cause: unknown) => {
      logRouteError(LABEL, cause, { part: 'suprimentos' });
      return undefined;
    }),
  ]);
  const entriesOf = (range: ExtrasRange) => (entries ? { entries: stockEntryWeeks(workIds, entries, range) } : {});

  // A posição do Sienge é um retrato de agora: só vale para a semana do relatório, e só para quem tem mínimo.
  // Corre junto com as composições; nunca rejeita (cada obra devolve a própria falha). Cada obra lê o Sienge da
  // conta dela (05/12/2026: o Tauá, o da Dreamis), e `readStock` devolve "sem variáveis" sem chamar o Sienge
  // quando falta a credencial daquela conta (a obra sai do mapa e o e-mail cala); aqui só se pula a leitura
  // inteira quando nenhuma conta está configurada.
  const withMinimums = stock.kind === 'ok' ? [...new Set(stock.minimums.map(row => row.work_id))] : [];
  const positions =
    withMinimums.length && SIENGE_ACCOUNTS.some(siengeAccountConfigured)
      ? readStockBelowMinimum(withMinimums, { actorId }).catch((cause: unknown) => {
          logRouteError(LABEL, cause, { part: 'estoque-sienge' });
          return new Map<string, BelowMinimum>();
        })
      : Promise.resolve(new Map<string, BelowMinimum>());

  const [summary, portfolio] = await Promise.all([
    composeWeeklySummary(week, today, actorId),
    composePortfolioWeek(base, week, today, actorId),
  ]);

  let previous: WeeklyReportWeek | undefined;
  try {
    const [previousSummary, previousPortfolio] = await Promise.all([
      composeWeeklySummary(previousWeek, today, actorId),
      composePortfolioWeek(base, previousWeek, today, actorId),
    ]);
    previous = {
      summary: previousSummary,
      portfolio: previousPortfolio,
      diary: diaryOf(diary, workIds, previousRange),
      stock: stockOf(stock, workIds, previousRange),
      ...entriesOf(previousRange),
    };
  } catch (cause) {
    logRouteError(LABEL, cause, { part: 'semana-anterior', week: previousWeek });
  }

  const current: WeeklyReportWeek = {
    summary,
    portfolio,
    diary: diaryOf(diary, workIds, currentRange),
    stock: stockOf(stock, workIds, currentRange, await positions),
    ...entriesOf(currentRange),
  };
  return { week, today, current, ...(previous ? { previous } : {}), ...(usage ? { usage } : {}), ...(supply ? { supply } : {}) };
}
