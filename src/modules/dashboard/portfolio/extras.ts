import { DAILY_EQUIPMENT_STATUS, DAILY_SHIFT_KEYS, DAILY_WEATHER_KEYS } from '@/domain/daily-report';
import { headcountKey } from '@/domain/headcount';
import { formatIdp, idpTone, IDP_TONE_LABEL } from '@/domain/lob-performance';
import { textKey } from '@/modules/curto-prazo/sheet-view';
import { dayMonth, type KpiCard, type PortfolioModule, type Segment, type Tone } from '../model';
import type { DashboardPeriod } from '../period';
import type {
  ChecklistBlock,
  CostBlock,
  CostControlBlock,
  DailyBlock,
  DashboardExtrasResponse,
  ExtrasCell,
  HeadcountBlock,
  HeadcountRankItem,
  LegalizationBlock,
  LobBlock,
  ProductionBlock,
  RestrictionsBlock,
  WorkdayCoverage,
  WorkExtras,
} from '../extras/types';
import { emptyRestrictionTags, restrictionTagList } from '../extras/blocks';
import { dailyWithoutResponsible } from '../extras/extras-summary';
import type { PresenceBlock } from '../presence-panel';
import type { PortfolioSource } from './extract';
import type {
  PortfolioBalance,
  PortfolioCardOwners,
  PortfolioContractors,
  PortfolioCrewRank,
  PortfolioCrewSeries,
  PortfolioDailyCrew,
  PortfolioDailyCrewRow,
  PortfolioDailyCrewTotals,
  PortfolioDailyEquipment,
  PortfolioDailyEvents,
  PortfolioRestrictionTag,
  PortfolioRow,
  PortfolioServiceList,
  PortfolioServices,
  PortfolioTotals,
  PortfolioUnmeasured,
  PortfolioWork,
} from './types';

/** Quadros de 12/11/2026 no Dashboard geral (modelo aprovado "Dashboards completos e resumo semanal", regras 1 a
 * 11): Linha de Balanço e legalização (1.1), Quadro de Restrições (1.4), histograma (3.2), produtividade (3.3) e
 * checklist de equipamentos (4.2). Os blocos chegam prontos de `GET /api/dashboard/extras` para o período (a
 * legalização, do planejamento já carregado); aqui fica o que o geral faz com eles: o estado de cada quadro na
 * obra, os totais, as faixas de cor, os serviços medidos em mais de uma obra, os responsáveis com mais cards
 * vencidos, os dois cartões novos e a oração do efetivo na frase. Tudo puro; a tela (`use-portfolio-data.ts`) e
 * o servidor da Claudia (`compose.ts`) usam igual.
 *
 * Desde 01/12/2026 (premissa do usuário: "adicione ao dashboard geral TODOS os campos que existam"): o Diário de
 * Obra (3.4) entra como os demais módulos da rota, e histograma, produtividade e diário ganham as listas
 * completas somando as obras (série do efetivo, empresas, funções, serviços medidos, empreiteiros, serviços a
 * medir, ocorrências e equipamentos por tipo). Desde 03/12/2026, a lista de presença (3.2, `presenca`) também,
 * com a soma das obras em `presencePortfolioOf` (`../presence-panel.ts`). Desde 19/12/2026, o controle de custos (2.1,
 * `controle-custos`): a última foto semanal de cada obra, com a soma em `costControlPortfolioOf`
 * (`../cost-control-block.ts`); a célula só vem para quem tem o módulo `custos`. */

/** Os módulos que dependem da rota dos quadros novos (o `balanco` também lê o planejamento). */
export const EXTRA_ROUTE_MODULES: PortfolioModule[] = [
  'balanco',
  'custo',
  'controle-custos',
  'restricoes',
  'histograma',
  'presenca',
  'produtividade',
  'diario',
  'checklist',
];
export const extrasUrl = (period: Pick<DashboardPeriod, 'start' | 'end'>) =>
  `/api/dashboard/extras?de=${encodeURIComponent(period.start)}&ate=${encodeURIComponent(period.end)}`;

/** A leitura da rota como a tela a vê; `absent` = não pedida ou negada (os quadros somem). */
export type ExtrasState =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'absent' } | { status: 'ready'; data: DashboardExtrasResponse };

export interface ExtraSources {
  balance: PortfolioSource<PortfolioBalance>;
  restrictions: PortfolioSource<RestrictionsBlock>;
  headcount: PortfolioSource<HeadcountBlock>;
  production: PortfolioSource<ProductionBlock>;
  checklist: PortfolioSource<ChecklistBlock>;
  daily: PortfolioSource<DailyBlock>;
  cost: PortfolioSource<CostBlock>;
  costControl: PortfolioSource<CostControlBlock>;
  presence: PortfolioSource<PresenceBlock>;
  reasons: Partial<Record<PortfolioModule, string>>;
}
export const HIDDEN_EXTRAS: ExtraSources = {
  balance: { status: 'hidden' },
  restrictions: { status: 'hidden' },
  headcount: { status: 'hidden' },
  production: { status: 'hidden' },
  checklist: { status: 'hidden' },
  daily: { status: 'hidden' },
  cost: { status: 'hidden' },
  costControl: { status: 'hidden' },
  presence: { status: 'hidden' },
  reasons: {},
};

const UNAVAILABLE_REASON: Partial<Record<PortfolioModule, string>> = {
  balanco: 'A Linha de Balanço não está disponível neste ambiente.',
  custo: 'O custo da Linha de Balanço não está disponível neste ambiente.',
  'controle-custos': 'O controle de custos não está disponível neste ambiente.',
  restricoes: 'O Quadro de Restrições não está disponível neste ambiente.',
  histograma: 'O histograma não está disponível neste ambiente.',
  produtividade: 'O controle de produtividade não está disponível neste ambiente.',
  checklist: 'O checklist de equipamentos não está disponível neste ambiente.',
  diario: 'O Diário de Obra não está disponível neste ambiente.',
  presenca: 'A lista de presença não está disponível neste ambiente.',
};

export interface ExtraSourcesInput {
  state: ExtrasState;
  /** A obra na resposta da rota; ausente = a rota não a devolveu. */
  entry?: WorkExtras;
  /** A obra já tinha começado até o fim do período (tem data de referência). */
  inPeriod: boolean;
  shown: ReadonlySet<PortfolioModule>;
  /** A legalização da obra, do planejamento já carregado; ausente = a obra não tem Gantt de legalização. */
  legalization?: LegalizationBlock;
}

/** O estado de cada quadro novo numa obra. Célula ausente = a pessoa não tem o módulo (escondido); `absent` =
 * a obra não usa o módulo; `unavailable` = migração ausente (sem dado, com o motivo); `error` = indisponível. */
export function extraSources({ state, entry, inPeriod, shown, legalization }: ExtraSourcesInput): ExtraSources {
  const reasons: Partial<Record<PortfolioModule, string>> = {};
  const pick = <T>(module: PortfolioModule, cell: (entry: WorkExtras) => ExtrasCell<T> | undefined): PortfolioSource<T> => {
    if (!shown.has(module) || state.status === 'absent') return { status: 'hidden' };
    if (!inPeriod) return { status: 'absent' };
    if (state.status !== 'ready') return state;
    if (!entry) return { status: 'absent' };
    const own = cell(entry);
    if (!own) return { status: 'hidden' };
    if (own.kind === 'ready') return { status: 'ready', data: own.data };
    if (own.kind === 'error') return { status: 'error', message: own.message };
    if (own.kind === 'unavailable') reasons[module] = UNAVAILABLE_REASON[module];
    return { status: 'absent' };
  };
  // O IDP só existe com bloco lançado; "sem blocos" vale como obra sem Linha de Balanço.
  const lob = pick<LobBlock>('balanco', e => (e.lob?.kind === 'ready' && e.lob.data.status === 'no-blocks' ? { kind: 'absent' } : e.lob));
  let balance: PortfolioSource<PortfolioBalance>;
  if (!shown.has('balanco')) balance = { status: 'hidden' };
  else if (!inPeriod) balance = { status: 'absent' };
  else if (lob.status === 'ready') balance = { status: 'ready', data: { lob: lob.data, ...(legalization ? { legalization } : {}) } };
  else if (lob.status === 'loading') balance = lob;
  // A legalização vem do planejamento: aparece mesmo sem a Linha de Balanço (negada, sem dado ou com erro).
  else if (legalization) balance = { status: 'ready', data: { legalization } };
  else balance = lob;
  return {
    balance,
    restrictions: pick('restricoes', e => e.restrictions),
    headcount: pick('histograma', e => e.headcount),
    production: pick('produtividade', e => e.production),
    checklist: pick('checklist', e => e.checklist),
    daily: pick('diario', e => e.daily),
    cost: pick('custo', e => e.cost),
    costControl: pick('controle-custos', e => e.costControl),
    presence: pick('presenca', e => e.presence),
    reasons,
  };
}

// ─── Faixas (sempre com texto ao lado da cor) ───────────────────────────────────────────────────────────

/** Dias lançados ÷ dias úteis esperados, em % (ausente sem dia esperado: período que ainda não teve dia útil). */
export const coveragePercent = (coverage: Pick<WorkdayCoverage, 'expected' | 'launched'>) =>
  coverage.expected > 0 ? (coverage.launched / coverage.expected) * 100 : undefined;
/** Faixas de "dias lançados" (modelo de 12/11/2026): 90% ou mais em verde, 70% a 89% em âmbar, abaixo em vermelho. */
export function coverageTone(coverage: Pick<WorkdayCoverage, 'expected' | 'launched'>): Tone {
  const percent = coveragePercent(coverage);
  if (percent === undefined) return 'neutral';
  const value = Math.round(percent);
  return value >= 90 ? 'good' : value >= 70 ? 'warn' : 'bad';
}
export const COVERAGE_LABEL: Record<Tone, string> = {
  good: 'em dia',
  warn: 'faltam dias',
  bad: 'abaixo de 70%',
  neutral: 'sem dia útil',
  here: '',
};
export const coverageText = (coverage: Pick<WorkdayCoverage, 'expected' | 'launched'>) => `${coverage.launched}/${coverage.expected}`;
/** "faltou 21/10, 22/10 e mais 3". */
export function missingText(coverage: WorkdayCoverage, limit = 4): string {
  if (!coverage.missingCount) return 'nenhum dia útil sem lançamento';
  const shown = coverage.missing.slice(0, limit).map(dayMonth);
  const rest = coverage.missingCount - shown.length;
  return `${coverage.missingCount === 1 ? 'faltou' : 'faltaram'} ${shown.join(', ')}${rest > 0 ? ` e mais ${rest}` : ''}`;
}
export const idpToneOf = (idp: number | undefined): Tone => (idp === undefined ? 'neutral' : idpTone(idp));
export const idpLabel = (idp: number) => `${formatIdp(idp)} · ${IDP_TONE_LABEL[idpTone(idp)]}`;
/** Reais sem centavos, como a visão Custos resume ("R$ 1.234.567"). Só para quem recebe `money`. */
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0, minimumFractionDigits: 0 });
export const reais = (value: number) => BRL.format(Math.round(value));
/** "R$ 12,3 mi", "R$ 850 mil", "R$ 900": para caber numa célula. */
export function reaisShort(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  if (abs >= 1e6) return `${sign}R$ ${(abs / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (abs >= 1e3) return `${sign}R$ ${Math.round(abs / 1e3).toLocaleString('pt-BR')} mil`;
  return `${sign}R$ ${Math.round(abs).toLocaleString('pt-BR')}`;
}
/** Desvio com sinal: "+R$ 12 mil", "−R$ 1,2 mi", "R$ 0". */
export const signedReais = (value: number) => (Math.round(value) > 0 ? `+${reaisShort(value)}` : reaisShort(value));
/** Desvio do custo em pontos (real − planejado), com a faixa do físico do longo prazo: em dia ou à frente em verde,
 * até 10 p.p. atrás em âmbar, mais em vermelho. Pelo valor arredondado que a tela mostra. */
export const costDeviationTone = (points: number): Extract<Tone, 'good' | 'warn' | 'bad'> => {
  const value = Math.round(points);
  return value >= 0 ? 'good' : value >= -10 ? 'warn' : 'bad';
};
/** O orçamento carregado (apropriado aos pacotes + itens sem pacote) e a parte apropriada (0–1; ausente sem
 * orçamento). Em 01/12/2026 nenhuma obra tinha custo apropriado: o orçamento do Sienge estava todo nos itens sem
 * pacote, e o quadro mostra isso em vez de ficar vazio. */
export const loadedBudget = (money: { budget: number; unassigned: number }) => money.budget + money.unassigned;
export const appropriatedShare = (money: { budget: number; unassigned: number }) => {
  const loaded = loadedBudget(money);
  return loaded > 0 ? money.budget / loaded : undefined;
};
/** Checklists de hoje em dia: devidos − vencidos. */
export const checklistOnTime = (block: Pick<ChecklistBlock, 'due' | 'pending'>) => Math.max(0, block.due - block.pending);

// ─── Totais ─────────────────────────────────────────────────────────────────────────────────────────────

type ExtraTotals = Pick<PortfolioTotals, 'headcount' | 'production' | 'restrictions' | 'balance' | 'checklist' | 'daily' | 'cost'>;
const sum = <T>(items: readonly T[], value: (item: T) => number) => items.reduce((total, item) => total + value(item), 0);
const byName = (a: PortfolioWork, b: PortfolioWork) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' });
const complete = (coverage: WorkdayCoverage) => coverage.expected > 0 && coverage.launched >= coverage.expected;

export function extraTotalsOf(rows: readonly PortfolioRow[]): ExtraTotals {
  const headcount = rows.flatMap(row => (row.headcount ? [row.headcount] : []));
  const production = rows.flatMap(row => (row.production ? [row.production] : []));
  const restrictions = rows.flatMap(row => (row.restrictions ? [row.restrictions] : []));
  const checklist = rows.flatMap(row => (row.checklist ? [row.checklist] : []));
  const daily = rows.flatMap(row => (row.daily ? [row.daily] : []));
  const cost = rows.flatMap(row => (row.cost ? [{ work: row.work, cost: row.cost }] : []));
  const money = cost.flatMap(item => (item.cost.money ? [item.cost.money] : []));
  const earned = money.filter(item => item.earned !== undefined && item.plannedValue !== undefined);
  const measuredCost = cost.filter(item => item.cost.real !== undefined && item.cost.planned !== undefined);
  const balance = rows.flatMap(row => (row.balance ? [{ work: row.work, balance: row.balance }] : []));
  const manDays = sum(headcount, item => item.manDays);
  const entries = sum(production, item => item.entries);
  const measured = sum(production, item => item.measured);
  const withIdp = balance.flatMap(item => (item.balance.lob?.idp !== undefined ? [{ work: item.work, idp: item.balance.lob.idp }] : []));
  const worst = withIdp.reduce<{ work: PortfolioWork; idp: number } | undefined>(
    (lowest, item) => (!lowest || item.idp < lowest.idp ? item : lowest),
    undefined,
  );
  const legalization = balance.flatMap(item => (item.balance.legalization ? [item.balance.legalization] : []));
  return {
    headcount: {
      works: headcount.length,
      dailyAverage: sum(headcount, item => item.dailyAverage),
      manDays,
      ...(manDays > 0 ? { contractorShare: sum(headcount, item => item.manDays * item.contractorShare) / manDays } : {}),
      launched: sum(headcount, item => item.coverage.launched),
      expected: sum(headcount, item => item.coverage.expected),
      worksComplete: headcount.filter(item => complete(item.coverage)).length,
      notes: sum(headcount, item => item.notes ?? 0),
    },
    production: {
      works: production.length,
      entries,
      measured,
      manDays: sum(production, item => item.manDays),
      ...(entries > 0 ? { measuredShare: measured / entries } : {}),
      launched: sum(production, item => item.coverage.launched),
      expected: sum(production, item => item.coverage.expected),
      worksComplete: production.filter(item => complete(item.coverage)).length,
      professionals: sum(production, item => item.professionals ?? 0),
      helpers: sum(production, item => item.helpers ?? 0),
      notes: sum(production, item => item.notes ?? 0),
    },
    restrictions: {
      works: restrictions.length,
      open: sum(restrictions, item => item.open),
      overdue: sum(restrictions, item => item.overdue),
      overdueWorks: restrictions.filter(item => item.overdue > 0).length,
      startOverdue: sum(restrictions, item => item.startOverdue),
      doneInPeriod: sum(restrictions, item => item.doneInPeriod),
      createdInPeriod: sum(restrictions, item => item.createdInPeriod),
      byTag: restrictionTagsOf(rows),
    },
    balance: {
      works: balance.length,
      withIdp: withIdp.length,
      // Pelo valor de duas casas que a tela mostra: 0,996 aparece como 1,00 e não é "abaixo".
      behind: withIdp.filter(item => idpTone(item.idp) !== 'good').length,
      ...(worst ? { worst } : {}),
      legalizationWorks: legalization.length,
      legalizationLate: sum(legalization, item => item.late),
    },
    checklist: {
      works: checklist.length,
      equipment: sum(checklist, item => item.equipment),
      due: sum(checklist, item => item.due),
      pending: sum(checklist, item => item.pending),
      pendingWorks: checklist.filter(item => item.pending > 0).length,
      runsInPeriod: sum(checklist, item => item.runsInPeriod),
      runsWithNonConformity: sum(checklist, item => item.runsWithNonConformity),
      nonConformities: sum(checklist, item => item.nonConformities),
    },
    cost: {
      works: cost.length,
      withMoney: money.length,
      budget: sum(money, item => item.budget),
      unassigned: sum(money, item => item.unassigned),
      withEarned: earned.length,
      earned: sum(earned, item => item.earned!),
      plannedValue: sum(earned, item => item.plannedValue!),
      withMeasurement: measuredCost.length,
      // Pelo valor arredondado em pontos, como o desvio do físico do longo prazo.
      behind: measuredCost.filter(item => Math.round(item.cost.real! - item.cost.planned!) < 0).length,
      services: sum(cost, item => item.cost.services),
      servicesWithCost: sum(cost, item => item.cost.servicesWithCost),
      unassignedItems: sum(cost, item => item.cost.unassignedItems),
      siengeLinked: cost.filter(item => item.cost.siengeLinked).length,
      withoutCost: cost.filter(item => item.cost.servicesWithCost === 0).map(item => item.work),
    },
    daily: {
      works: daily.length,
      reports: sum(daily, item => item.reports),
      sent: sum(daily, item => item.sent),
      drafts: sum(daily, item => item.drafts),
      failed: sum(daily, item => item.failed),
      launched: sum(daily, item => item.coverage.launched),
      expected: sum(daily, item => item.coverage.expected),
      worksComplete: daily.filter(item => complete(item.coverage)).length,
      weather: Object.fromEntries(DAILY_WEATHER_KEYS.map(key => [key, sum(daily, item => item.weather[key] ?? 0)])) as Record<
        (typeof DAILY_WEATHER_KEYS)[number],
        number
      >,
      shifts: Object.fromEntries(DAILY_SHIFT_KEYS.map(key => [key, sum(daily, item => item.shifts[key] ?? 0)])) as Record<
        (typeof DAILY_SHIFT_KEYS)[number],
        number
      >,
      rainfall: sum(daily, item => item.rainfall),
      rainfallDays: sum(daily, item => item.rainfallDays),
      tasks: sum(daily, item => item.tasks),
      tasksFromPlan: sum(daily, item => item.tasksFromPlan),
      events: sum(daily, item => item.events),
      equipment: Object.fromEntries(DAILY_EQUIPMENT_STATUS.map(key => [key, sum(daily, item => item.equipment[key] ?? 0)])) as Record<
        (typeof DAILY_EQUIPMENT_STATUS)[number],
        number
      >,
      photos: sum(daily, item => item.photos),
      photosPending: sum(daily, item => item.photosPending),
      crew: dailyCrewTotalsOf(daily),
      responsibles: {
        known: daily.filter(item => item.responsibles).length,
        without: rows.filter(row => dailyWithoutResponsible(row.daily?.responsibles)).map(row => row.work),
      },
    },
  };
}

// ─── Serviços em mais de uma obra e responsáveis ────────────────────────────────────────────────────────

/** Quantos serviços e quantos responsáveis os quadros mostram. */
export const SERVICES_SHOWN = 8;
export const CARD_OWNERS_SHOWN = 6;

/** Regra 5: o mesmo serviço (`key`, o nome sem acento nem caixa) na mesma unidade em duas obras ou mais, com a
 * produção por homem-dia de cada obra. A grafia exibida é a da obra com mais homens-dia; da linha com mais
 * homens-dia para a com menos. Até 01/12/2026 cada obra mandava os 12 serviços com mais homens-dia; agora manda
 * todos, e o quadro continua mostrando os `SERVICES_SHOWN` primeiros (a lista completa está em "Serviços
 * medidos", `serviceListOf`). */
export function servicesOf(rows: readonly PortfolioRow[]): PortfolioServices {
  const groups = new Map<
    string,
    {
      name: string;
      top: number;
      unit: string;
      key: string;
      byWork: Record<string, { perManDay: number; manDays: number; quantity: number }>;
    }
  >();
  for (const row of rows) {
    for (const service of row.production?.services ?? []) {
      if (!service.key || service.manDays <= 0) continue;
      const id = `${service.key}|${service.unit}`;
      const group = groups.get(id) ?? { name: service.name, top: 0, unit: service.unit, key: service.key, byWork: {} };
      if (service.manDays > group.top) {
        group.top = service.manDays;
        group.name = service.name;
      }
      group.byWork[row.work.id] = { perManDay: service.perManDay, manDays: service.manDays, quantity: service.quantity };
      groups.set(id, group);
    }
  }
  const list = [...groups.values()]
    .filter(group => Object.keys(group.byWork).length >= 2)
    .map(group => {
      const cells = Object.values(group.byWork);
      const manDays = sum(cells, cell => cell.manDays);
      return {
        key: group.key,
        name: group.name,
        unit: group.unit,
        manDays,
        perManDay: manDays > 0 ? sum(cells, cell => cell.quantity) / manDays : 0,
        byWork: group.byWork,
      };
    })
    .sort((a, b) => b.manDays - a.manDays || a.name.localeCompare(b.name, 'pt-BR') || a.unit.localeCompare(b.unit))
    .slice(0, SERVICES_SHOWN);
  return { works: rows.filter(row => list.some(item => item.byWork[row.work.id])).map(row => row.work), rows: list };
}

/** Os cards em aberto por etiqueta somando as obras (01/12/2026), na ordem do bloco: MAT, MO, SST e Método sempre,
 * "Sem etiqueta" por último e só quando alguma obra tem card em aberto sem etiqueta. Sem nenhuma obra com o quadro,
 * lista vazia. Bloco antigo, sem `byTag`, não soma. */
export function restrictionTagsOf(rows: readonly PortfolioRow[]): PortfolioRestrictionTag[] {
  const withBlock = rows.filter(row => row.restrictions);
  if (!withBlock.length) return [];
  const tags = emptyRestrictionTags();
  const byWork = new Map<string | null, PortfolioRestrictionTag['byWork']>([...tags.keys()].map(key => [key, []]));
  for (const row of withBlock)
    for (const item of row.restrictions!.byTag ?? []) {
      const total = tags.get(item.tag);
      if (!total) continue;
      total.open += item.open;
      total.overdue += item.overdue;
      if (item.open > 0) byWork.get(item.tag)!.push({ work: row.work, open: item.open, overdue: item.overdue });
    }
  return restrictionTagList(tags).map(item => ({
    ...item,
    byWork: byWork.get(item.tag)!.sort((a, b) => b.overdue - a.overdue || b.open - a.open || byName(a.work, b.work)),
  }));
}

/** Os responsáveis com mais cards vencidos somando as obras (cada obra manda os 5 com mais cards em aberto),
 * pareados pelo nome sem acento nem caixa. Só quem tem algum vencido; empate pelos abertos e depois pelo nome. */
export function cardOwnersOf(rows: readonly PortfolioRow[]): PortfolioCardOwners {
  const owners = new Map<string, { name: string; byWork: { work: PortfolioWork; overdue: number; open: number }[] }>();
  for (const row of rows) {
    for (const item of row.restrictions?.byResponsible ?? []) {
      const key = textKey(item.name);
      if (!key) continue;
      const owner = owners.get(key) ?? { name: item.name, byWork: [] };
      owner.byWork.push({ work: row.work, overdue: item.overdue, open: item.open });
      owners.set(key, owner);
    }
  }
  const list = [...owners.values()]
    .map(owner => ({
      name: owner.name,
      overdue: sum(owner.byWork, cell => cell.overdue),
      open: sum(owner.byWork, cell => cell.open),
      byWork: [...owner.byWork].sort((a, b) => b.overdue - a.overdue || b.open - a.open || byName(a.work, b.work)),
    }))
    .filter(owner => owner.overdue > 0)
    .sort((a, b) => b.overdue - a.overdue || b.open - a.open || a.name.localeCompare(b.name, 'pt-BR'))
    .slice(0, CARD_OWNERS_SHOWN);
  return { rows: list };
}

// ─── Listas completas (01/12/2026): histograma, produtividade e Diário de Obra ──────────────────────────

/** Quantas linhas as tabelas longas mostram na tela antes do botão "Ver todas (N)"; no PDF saem todas. */
export const LONG_LIST_SHOWN = 10;

const byText = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });
/** A grafia com mais peso entre as obras (empate: a primeira em ordem alfabética). */
const spellingOf = (spellings: Map<string, number>) =>
  [...spellings].sort(([a, weightA], [b, weightB]) => weightB - weightA || byText(a, b))[0][0];

/** "Efetivo ao longo do período": a série de cada obra (efetivo médio por dia útil da semana ou do mês) somada
 * ponto a ponto, com a parte de cada obra. Todas as obras têm o mesmo período e, portanto, a mesma granularidade;
 * uma obra com granularidade diferente (resposta antiga) fica de fora para não misturar semana com mês. */
export function crewSeriesOf(rows: readonly PortfolioRow[]): PortfolioCrewSeries {
  const list = rows.filter(row => row.headcount);
  const grain = list[0]?.headcount!.seriesGrain ?? 'semana';
  const points = new Map<string, PortfolioCrewSeries['points'][number]>();
  for (const row of list) {
    if (row.headcount!.seriesGrain !== grain) continue;
    for (const point of row.headcount!.series) {
      const entry = points.get(point.key) ?? { key: point.key, label: point.label, total: 0, byWork: {} };
      entry.total += point.value;
      entry.byWork[row.work.id] = (entry.byWork[row.work.id] ?? 0) + point.value;
      points.set(point.key, entry);
    }
  }
  const sorted = [...points.values()].sort((a, b) => a.key.localeCompare(b.key));
  return {
    grain,
    works: list.filter(row => sorted.some(point => (point.byWork[row.work.id] ?? 0) > 0)).map(row => row.work),
    points: sorted,
  };
}

/** Empresas (ou funções) do histograma somando as obras, pareadas por `headcountKey` (sem acento nem caixa), como
 * a aba 3.2 junta as grafias. Média por dia = soma das médias de cada obra nos dias em que esteve; pico = o maior
 * efetivo num dia numa obra só. Todas, da que tem mais homens-dia para a que tem menos. */
function crewRankOf(rows: readonly PortfolioRow[], items: (block: HeadcountBlock) => readonly HeadcountRankItem[]): PortfolioCrewRank {
  type Cell = PortfolioCrewRank['rows'][number]['byWork'][number];
  const groups = new Map<string, { spellings: Map<string, number>; own: boolean; byWork: Cell[] }>();
  for (const row of rows) {
    if (!row.headcount) continue;
    for (const item of items(row.headcount)) {
      const key = headcountKey(item.name);
      if (!key) continue;
      const group = groups.get(key) ?? { spellings: new Map<string, number>(), own: false, byWork: [] };
      group.spellings.set(item.name, (group.spellings.get(item.name) ?? 0) + item.manDays);
      group.own ||= item.own;
      // Duas grafias na mesma obra (o domínio já junta; aqui só por garantia) somam numa célula.
      const cell = group.byWork.find(c => c.work.id === row.work.id);
      if (cell) {
        cell.manDays += item.manDays;
        cell.averagePresent += item.averagePresent;
        cell.daysPresent = Math.max(cell.daysPresent, item.daysPresent);
        cell.peak = Math.max(cell.peak, item.peak);
      } else
        group.byWork.push({
          work: row.work,
          manDays: item.manDays,
          daysPresent: item.daysPresent,
          averagePresent: item.averagePresent,
          peak: item.peak,
        });
      groups.set(key, group);
    }
  }
  const list = [...groups.entries()].map(([key, group]) => {
    const byWork = [...group.byWork].sort((a, b) => b.manDays - a.manDays || byName(a.work, b.work));
    const top = [...byWork].sort((a, b) => b.peak - a.peak || byName(a.work, b.work))[0];
    return {
      key,
      name: spellingOf(group.spellings),
      own: group.own,
      manDays: sum(byWork, cell => cell.manDays),
      averagePresent: sum(byWork, cell => cell.averagePresent),
      peak: top.peak,
      peakWork: top.work,
      byWork,
    };
  });
  return { rows: list.sort((a, b) => b.manDays - a.manDays || byText(a.name, b.name)) };
}
export const crewCompaniesOf = (rows: readonly PortfolioRow[]) => crewRankOf(rows, block => block.companies);
export const crewRolesOf = (rows: readonly PortfolioRow[]) => crewRankOf(rows, block => block.roles ?? []);

/** "Serviços medidos": todos os serviços medidos de todas as obras, uma linha por serviço, unidade e obra, em
 * ordem de serviço, unidade e obra (o mesmo serviço em obras diferentes fica junto, para comparar). */
export function serviceListOf(rows: readonly PortfolioRow[]): PortfolioServiceList {
  const list = rows.flatMap(row => (row.production?.services ?? []).map(service => ({ ...service, work: row.work })));
  return {
    rows: list.sort(
      (a, b) => byText(a.key || a.name, b.key || b.name) || a.unit.localeCompare(b.unit) || byName(a.work, b.work) || b.manDays - a.manDays,
    ),
  };
}

/** Empreiteiros da produtividade somando as obras, pareados pela chave do bloco (o nome sem acento nem caixa).
 * Todos, do que tem mais homens-dia para o que tem menos. */
export function contractorsOf(rows: readonly PortfolioRow[]): PortfolioContractors {
  type Cell = PortfolioContractors['rows'][number]['byWork'][number];
  const groups = new Map<string, { spellings: Map<string, number>; byWork: Cell[] }>();
  for (const row of rows) {
    for (const item of row.production?.contractors ?? []) {
      const key = item.key || headcountKey(item.name);
      const group = groups.get(key) ?? { spellings: new Map<string, number>(), byWork: [] };
      group.spellings.set(item.name, (group.spellings.get(item.name) ?? 0) + item.manDays);
      group.byWork.push({ work: row.work, entries: item.entries, measured: item.measured, manDays: item.manDays, services: item.services });
      groups.set(key, group);
    }
  }
  const list = [...groups.entries()].map(([key, group]) => {
    const byWork = [...group.byWork].sort((a, b) => b.manDays - a.manDays || byName(a.work, b.work));
    return {
      key,
      name: spellingOf(group.spellings),
      entries: sum(byWork, cell => cell.entries),
      measured: sum(byWork, cell => cell.measured),
      manDays: sum(byWork, cell => cell.manDays),
      services: sum(byWork, cell => cell.services),
      byWork,
    };
  });
  return { rows: list.sort((a, b) => b.manDays - a.manDays || b.entries - a.entries || byText(a.name, b.name)) };
}

/** "Serviços a medir": todos os serviços com lançamento sem produção medida, uma linha por serviço e obra, do que
 * tem mais homens-dia para o que tem menos. */
export function unmeasuredOf(rows: readonly PortfolioRow[]): PortfolioUnmeasured {
  const list = rows.flatMap(row => (row.production?.unmeasured ?? []).map(item => ({ ...item, work: row.work })));
  return { rows: list.sort((a, b) => b.manDays - a.manDays || byText(a.name, b.name) || byName(a.work, b.work)) };
}

/** Ocorrências do Diário de Obra por tipo, somando as obras: o tipo é o do Sienge, pareado pela descrição sem
 * acento nem caixa. Todos, do mais frequente ao menos. */
export function dailyEventsOf(rows: readonly PortfolioRow[]): PortfolioDailyEvents {
  const groups = new Map<string, { spellings: Map<string, number>; byWork: { work: PortfolioWork; count: number }[] }>();
  for (const row of rows) {
    for (const item of row.daily?.eventTypes ?? []) {
      if (item.count <= 0) continue;
      const key = textKey(item.label);
      const group = groups.get(key) ?? { spellings: new Map<string, number>(), byWork: [] };
      group.spellings.set(item.label, (group.spellings.get(item.label) ?? 0) + item.count);
      const cell = group.byWork.find(c => c.work.id === row.work.id);
      if (cell) cell.count += item.count;
      else group.byWork.push({ work: row.work, count: item.count });
      groups.set(key, group);
    }
  }
  const list = [...groups.entries()].map(([key, group]) => ({
    key,
    label: spellingOf(group.spellings),
    total: sum(group.byWork, cell => cell.count),
    byWork: [...group.byWork].sort((a, b) => b.count - a.count || byName(a.work, b.work)),
  }));
  return { rows: list.sort((a, b) => b.total - a.total || byText(a.label, b.label)) };
}

/** Equipamentos do Diário de Obra por tipo, somando as obras (quantidade × dias e quebrados), pareados pela
 * descrição sem acento nem caixa. Todos, do mais usado ao menos. */
export function dailyEquipmentOf(rows: readonly PortfolioRow[]): PortfolioDailyEquipment {
  type Cell = PortfolioDailyEquipment['rows'][number]['byWork'][number];
  const groups = new Map<string, { spellings: Map<string, number>; byWork: Cell[] }>();
  for (const row of rows) {
    for (const item of row.daily?.equipmentTypes ?? []) {
      if (item.quantity <= 0 && item.outOfOrder <= 0) continue;
      const key = textKey(item.label);
      const group = groups.get(key) ?? { spellings: new Map<string, number>(), byWork: [] };
      group.spellings.set(item.label, (group.spellings.get(item.label) ?? 0) + item.quantity);
      const cell = group.byWork.find(c => c.work.id === row.work.id);
      if (cell) {
        cell.quantity += item.quantity;
        cell.outOfOrder += item.outOfOrder;
      } else group.byWork.push({ work: row.work, quantity: item.quantity, outOfOrder: item.outOfOrder });
      groups.set(key, group);
    }
  }
  const list = [...groups.entries()].map(([key, group]) => ({
    key,
    label: spellingOf(group.spellings),
    quantity: sum(group.byWork, cell => cell.quantity),
    outOfOrder: sum(group.byWork, cell => cell.outOfOrder),
    byWork: [...group.byWork].sort((a, b) => b.quantity - a.quantity || byName(a.work, b.work)),
  }));
  return { rows: list.sort((a, b) => b.quantity - a.quantity || b.outOfOrder - a.outOfOrder || byText(a.label, b.label)) };
}

/** Mão de obra no Sienge somando as obras (14/12/2026): os números da seção `crew` de cada bloco; as empresas sem
 * ligação somam só as obras cuja contagem se sabe. */
function dailyCrewTotalsOf(blocks: readonly DailyBlock[]): PortfolioDailyCrewTotals {
  const crews = blocks.flatMap(block => (block.crew ? [block.crew] : []));
  const known = crews.filter(crew => crew.unlinkedCompanies !== null);
  return {
    works: crews.length,
    reports: sum(crews, crew => crew.reports),
    listed: sum(crews, crew => crew.listed),
    toSienge: sum(crews, crew => crew.toSienge),
    wildcard: sum(crews, crew => crew.wildcard),
    excluded: sum(crews, crew => crew.excluded),
    unlinked: sum(known, crew => crew.unlinkedCompanies ?? 0),
    unlinkedWorks: known.filter(crew => (crew.unlinkedCompanies ?? 0) > 0).length,
    unlinkedKnown: known.length,
  };
}

/** % das pessoas da lista que foram ao Sienge, uma casa; ausente sem pessoa na lista. */
export const crewShare = (crew: Pick<PortfolioDailyCrewTotals, 'listed' | 'toSienge'>) =>
  crew.listed > 0 ? Math.round((crew.toSienge / crew.listed) * 1000) / 10 : undefined;

/** As empresas de fora e as do coringa dos diários enviados (14/12/2026), somando as obras: pareadas pelo nome sem
 * acento nem caixa (`headcountKey`, como o histograma), com a grafia de mais pessoas·dia. Todas, da que tem mais
 * pessoas·dia para a que tem menos. */
export function dailyCrewOf(rows: readonly PortfolioRow[]): PortfolioDailyCrew {
  const group = (pick: (block: NonNullable<DailyBlock['crew']>) => readonly { name: string; personDays: number }[]) => {
    const groups = new Map<string, { spellings: Map<string, number>; byWork: PortfolioDailyCrewRow['byWork'] }>();
    for (const row of rows) {
      if (!row.daily?.crew) continue;
      for (const item of pick(row.daily.crew)) {
        if (item.personDays <= 0) continue;
        const key = headcountKey(item.name) || item.name;
        const entry = groups.get(key) ?? { spellings: new Map<string, number>(), byWork: [] };
        entry.spellings.set(item.name, (entry.spellings.get(item.name) ?? 0) + item.personDays);
        const cell = entry.byWork.find(c => c.work.id === row.work.id);
        if (cell) cell.personDays += item.personDays;
        else entry.byWork.push({ work: row.work, personDays: item.personDays });
        groups.set(key, entry);
      }
    }
    return [...groups.entries()]
      .map(([key, entry]) => ({
        key,
        name: spellingOf(entry.spellings),
        personDays: sum(entry.byWork, cell => cell.personDays),
        byWork: [...entry.byWork].sort((a, b) => b.personDays - a.personDays || byName(a.work, b.work)),
      }))
      .sort((a, b) => b.personDays - a.personDays || byText(a.name, b.name));
  };
  return { excluded: group(crew => crew.excludedCompanies), wildcard: group(crew => crew.wildcardCompanies) };
}

// ─── Cartões e frase (regra 9) ──────────────────────────────────────────────────────────────────────────

const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const int = (value: number) => integer.format(Math.round(value));
const plural = (count: number, one: string, many: string) => `${int(count)} ${count === 1 ? one : many}`;

/** Os dois cartões de 12/11/2026: "Efetivo médio" (soma das obras, com quantas lançaram todos os dias úteis) e
 * "Cards vencidos" (com quantas obras). Só com alguma obra com dado e o quadro mostrado. */
export function extraKpisOf(totals: PortfolioTotals, period: DashboardPeriod, shown: ReadonlySet<PortfolioModule>): KpiCard[] {
  const out: KpiCard[] = [];
  if (shown.has('histograma') && totals.headcount.works) {
    const t = totals.headcount;
    const missing = t.works - t.worksComplete;
    out.push({
      module: 'histograma',
      label: 'Efetivo médio',
      value: int(t.dailyAverage),
      hint: `Por dia útil lançado, somando ${plural(t.works, 'obra', 'obras')} · ${int(t.worksComplete)} de ${int(t.works)} ${
        t.worksComplete === 1 ? 'lançou' : 'lançaram'
      } todos os dias úteis`,
      ...(t.expected > 0 ? { tag: { text: `${coverageText(t)} dias`, tone: missing ? ('warn' as const) : ('good' as const) } } : {}),
    });
  }
  if (shown.has('restricoes') && totals.restrictions.works) {
    const t = totals.restrictions;
    out.push({
      module: 'restricoes',
      label: 'Cards vencidos',
      value: int(t.overdue),
      // 09/12/2026 (central de compras, regra 14): a dica diz também os "começo atrasado" (card em A fazer com o
      // "começar até" passado e a entrega não), que o quadro soma aos vencidos no que chama de Atrasada.
      hint: `${
        t.overdue
          ? `Em ${int(t.overdueWorks)} de ${plural(t.works, 'obra', 'obras')} · ${int(t.open)} em aberto, em ${dayMonth(period.end)}`
          : `Nenhum vencido ${t.works === 1 ? 'na obra' : `nas ${int(t.works)} obras`} · ${int(t.open)} em aberto`
      }${t.startOverdue ? ` · ${int(t.startOverdue)} com o começo atrasado (Atrasada no quadro)` : ''}`,
      tone: t.overdue ? 'bad' : 'good',
    });
  }
  return out;
}

/** A oração do efetivo na frase do topo, com os números já arredondados do cartão. */
export function extraSentenceOf(totals: PortfolioTotals, shown: ReadonlySet<PortfolioModule>): Segment[] {
  if (!shown.has('histograma') || !totals.headcount.works) return [];
  const t = totals.headcount;
  return [
    { text: ' O efetivo médio somou ' },
    { text: plural(Math.round(t.dailyAverage), 'pessoa por dia útil', 'pessoas por dia útil'), strong: true },
    {
      text: ` em ${plural(t.works, 'obra', 'obras')}${
        t.expected > 0 ? `, com o histograma lançado em ${int(t.launched)} de ${plural(t.expected, 'dia útil', 'dias úteis')}` : ''
      }.`,
    },
  ];
}
