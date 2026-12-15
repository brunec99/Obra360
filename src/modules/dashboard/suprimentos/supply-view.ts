import { addDays, toMs, type LocalDate } from '@/domain/long-term-plan';
import {
  bySupplyUrgency,
  DEFAULT_SUPPLY_KINDS,
  filterSupplyRows,
  internalDays,
  isSupplyKind,
  SUPPLY_HISTORY_ACTIONS,
  SUPPLY_KINDS,
  SUPPLY_SITUATION_LABELS,
  SUPPLY_URGENT_DAYS,
  type InternalStep,
  type SupplyCatalog,
  type SupplyKind,
  type SupplyRow,
  type SupplySituation,
  type SupplyWorkSummary,
} from '@/domain/supply';
import { formatDate } from '@/shared/format';

/** Lógica pura da aba "Suprimentos" do Dashboard geral (cronograma de suprimentos, 15/12/2026, modelo aprovado
 * "Cronograma de suprimentos", Tela 1): os filtros e a URL que os guarda, os cartões do topo, a janela de tempo do
 * cronograma (meses, posição das faixas, recorte), o agrupamento por insumo, os textos das células e o recorte do
 * histórico de uma contratação. Nenhuma conta de suprimento mora aqui: datas, situação e "cotar junto" vêm prontos
 * de `@/domain/supply` (regras 8 a 13) na resposta de /api/suprimentos/geral; aqui só se recorta, posiciona e
 * escreve. Sem React, para o teste em `tests/supply-view.test.ts`. */

// ─── Filtros e URL ────────────────────────────────────────────────────────────────────────────────

export type SupplyView = 'cronograma' | 'lista';
/** Janela do cronograma: 12 ou 24 meses a partir do mês corrente, ou tudo o que as contratações na tela ocupam. */
export type SupplyWindow = '12' | '24' | 'tudo';
/** Os quatro cartões do topo filtram por uma situação (clicar no ligado limpa). */
export const SUPPLY_KPIS = ['atrasada', 'urgente', 'proximos_90', 'sem_data'] as const satisfies readonly SupplySituation[];
export type SupplyKpi = (typeof SUPPLY_KPIS)[number];

export interface SupplyParams {
  view: SupplyView;
  /** Obras marcadas; `null` = todas as que estão no cronograma (D7). Lista vazia = nenhuma. */
  works: string[] | null;
  /** Tipos marcados; o padrão é material e equipamento (D8). */
  kinds: SupplyKind[];
  window: SupplyWindow;
  /** "Mostrar serviços já iniciados" (regra 12: ficam fora por padrão). */
  includeStarted: boolean;
  situation: SupplyKpi | '';
}

export const DEFAULT_SUPPLY_PARAMS: SupplyParams = {
  view: 'cronograma',
  works: null,
  kinds: [...DEFAULT_SUPPLY_KINDS],
  window: 'tudo',
  includeStarted: false,
  situation: '',
};
export const SUPPLY_PATH = '/dashboard/suprimentos';

/** Nomes das situações na URL, em português como os demais parâmetros das abas do Dashboard geral. */
const KPI_PARAM: Record<SupplyKpi, string> = {
  atrasada: 'atrasadas',
  urgente: '30-dias',
  proximos_90: '90-dias',
  sem_data: 'sem-data',
};
const KPI_OF: Record<string, SupplyKpi> = Object.fromEntries(Object.entries(KPI_PARAM).map(([kpi, param]) => [param, kpi as SupplyKpi]));

type Raw = Record<string, string | string[] | undefined>;
const all = (value: string | string[] | undefined): string[] => (Array.isArray(value) ? value : value === undefined ? [] : [value]);
const first = (value: string | string[] | undefined) => all(value)[0] ?? '';
const cleanList = (value: string | string[] | undefined) => [
  ...new Set(
    all(value)
      .map(item => item.trim().slice(0, 80))
      .filter(Boolean),
  ),
];
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(x => b.includes(x));
const orderKinds = (kinds: readonly SupplyKind[]) => SUPPLY_KINDS.filter(kind => kinds.includes(kind));

/** Lê o endereço da aba. `visao=lista`; `obra` e `tipo` se repetem (`obra=` vazio = nenhuma obra, `tipo=` vazio =
 * nenhum tipo; ausentes = o padrão); `janela=12|24` (ausente = tudo); `iniciados=1`; `situacao=atrasadas|30-dias|
 * 90-dias|sem-data`. Valor inválido é ignorado em silêncio, sem derrubar os demais. */
export function parseSupplyParams(raw: Raw): SupplyParams {
  const janela = first(raw.janela);
  const kinds = raw.tipo === undefined ? [...DEFAULT_SUPPLY_KINDS] : orderKinds(cleanList(raw.tipo).filter(isSupplyKind));
  return {
    view: first(raw.visao) === 'lista' ? 'lista' : 'cronograma',
    works: raw.obra === undefined ? null : cleanList(raw.obra).slice(0, 200),
    kinds,
    window: janela === '12' || janela === '24' ? janela : 'tudo',
    includeStarted: first(raw.iniciados) === '1',
    situation: KPI_OF[first(raw.situacao)] ?? '',
  };
}

export function supplySearch(params: SupplyParams): string {
  const query = new URLSearchParams();
  if (params.view === 'lista') query.set('visao', 'lista');
  if (params.works !== null) {
    if (params.works.length) for (const id of params.works) query.append('obra', id);
    else query.set('obra', '');
  }
  if (!sameSet(params.kinds, DEFAULT_SUPPLY_KINDS)) {
    if (params.kinds.length) for (const kind of orderKinds(params.kinds)) query.append('tipo', kind);
    else query.set('tipo', '');
  }
  if (params.window !== 'tudo') query.set('janela', params.window);
  if (params.includeStarted) query.set('iniciados', '1');
  if (params.situation) query.set('situacao', KPI_PARAM[params.situation]);
  return query.toString();
}
export const supplyPath = (params: SupplyParams) => {
  const search = supplySearch(params);
  return search ? `${SUPPLY_PATH}?${search}` : SUPPLY_PATH;
};

/** Algum filtro fora do padrão (visão não conta): mostra "Limpar filtros". */
export const hasSupplyFilters = (p: SupplyParams) =>
  p.works !== null || !sameSet(p.kinds, DEFAULT_SUPPLY_KINDS) || p.window !== 'tudo' || p.includeStarted || p.situation !== '';
/** Limpa os filtros e mantém a visão. */
export const clearSupplyFilters = (p: SupplyParams): SupplyParams => ({ ...DEFAULT_SUPPLY_PARAMS, view: p.view });

/** Obras que entram no cronograma (D7: pelo menos um serviço ligado), por sigla. */
export const scheduledWorkIds = (works: readonly SupplyWorkSummary[]) =>
  sortWorks(works)
    .filter(w => w.status.inSchedule)
    .map(w => w.workId);

/** As obras marcadas que valem: todas as do cronograma quando nenhuma foi escolhida; as escolhidas fora dele saem. */
export const effectiveWorkIds = (selected: readonly string[] | null, available: readonly string[]) =>
  selected === null ? [...available] : available.filter(id => selected.includes(id));

/** Liga ou desliga uma obra. Voltando a todas, a URL volta ao padrão (`null`). */
export function toggleWork(selected: readonly string[] | null, workId: string, available: readonly string[]): string[] | null {
  const current = effectiveWorkIds(selected, available);
  const next = current.includes(workId)
    ? current.filter(id => id !== workId)
    : available.filter(id => id === workId || current.includes(id));
  return sameSet(next, available) ? null : next;
}

export const toggleKind = (kinds: readonly SupplyKind[], kind: SupplyKind): SupplyKind[] =>
  orderKinds(kinds.includes(kind) ? kinds.filter(k => k !== kind) : [...kinds, kind]);

/** Clicar no cartão ligado limpa; noutro, troca. */
export const toggleSituation = (current: SupplyKpi | '', kpi: SupplyKpi): SupplyKpi | '' => (current === kpi ? '' : kpi);

// ─── Obras: sigla e cor ───────────────────────────────────────────────────────────────────────────

export const workLabel = (work: { code: string; name: string }) => work.code || work.name;
export const sortWorks = <T extends { code: string; name: string }>(works: readonly T[]): T[] =>
  [...works].sort((a, b) => workLabel(a).localeCompare(workLabel(b), 'pt-BR'));

/** Cor de cada obra no cronograma: tons escuros (texto branco por cima com contraste de 4,5:1 ou mais), sem o âmbar
 * da linha de "hoje" nem o vermelho de atraso. A posição sai da ordem por sigla de TODAS as obras da resposta, então a
 * cor de uma obra não muda quando outra é filtrada. A nona obra volta ao início: a sigla escrita garante a leitura. */
export const WORK_COLORS = ['#0e7490', '#c2410c', '#6d28d9', '#15803d', '#be185d', '#1d4ed8', '#a16207', '#475569'] as const;
export function workColors(works: readonly { workId: string; code: string; name: string }[]): Map<string, string> {
  return new Map(sortWorks(works).map((w, index) => [w.workId, WORK_COLORS[index % WORK_COLORS.length]]));
}
export const FALLBACK_WORK_COLOR = '#59738a';

/** Obras fora do cronograma por falta de de-para (D7), por sigla. */
export const worksWithoutMapping = (works: readonly SupplyWorkSummary[]) => sortWorks(works).filter(w => !w.status.inSchedule);

/** Aviso curto das obras que não puderam ser lidas. A rota manda só os ids (a obra que falha não vem em `works`):
 * quando o id casa com uma obra conhecida, sai a sigla; senão, só a contagem. */
export function failedWorksText(failed: readonly string[], works: readonly { workId: string; code: string; name: string }[]): string {
  if (!failed.length) return '';
  const labels = failed.map(id => works.find(w => w.workId === id)).filter((w): w is (typeof works)[number] => Boolean(w));
  const n = failed.length;
  const who = labels.length === n ? labels.map(workLabel).join(', ') : `${n} ${n === 1 ? 'obra' : 'obras'}`;
  return `Não foi possível ler ${who} agora: ${n === 1 ? 'fica' : 'ficam'} fora da tela. Tente de novo em instantes.`;
}

// ─── Recorte das linhas ───────────────────────────────────────────────────────────────────────────

/** Intervalo de datas do cronograma: `from` (primeiro dia do primeiro mês) até `to` (primeiro dia do mês seguinte ao
 * último, exclusivo). */
export interface SupplyRange {
  from: LocalDate;
  to: LocalDate;
}

export const monthStart = (date: LocalDate): LocalDate => `${date.slice(0, 7)}-01`;
export function addMonths(month: LocalDate, n: number): LocalDate {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}-01`;
}
/** Último dia de consumo da contratação (o fim do último bloco; sem ele, a necessidade). */
const lastDay = (row: Pick<SupplyRow, 'end' | 'need'>) => row.end ?? row.need;

/** A janela: 12 ou 24 meses a partir do mês corrente; "tudo" vai do mês do "começar até" mais cedo (ou do mês
 * corrente, se for antes) até o mês do fim de consumo mais tarde, com pelo menos 12 meses. */
export function supplyRange(window: SupplyWindow, today: LocalDate, rows: readonly SupplyRow[]): SupplyRange {
  const current = monthStart(today);
  if (window === '12') return { from: current, to: addMonths(current, 12) };
  if (window === '24') return { from: current, to: addMonths(current, 24) };
  let from = current;
  let to = addMonths(current, 12);
  for (const row of rows) {
    if (!row.hasDate || !row.start) continue;
    if (row.start < from) from = monthStart(row.start);
    const last = lastDay(row);
    if (last && last >= to) to = addMonths(monthStart(last), 1);
  }
  return { from, to };
}

/** A contratação aparece na janela: sem data sempre; com data, quando o "começar até" é antes do fim da janela e o
 * consumo termina depois do começo dela. */
export function inRange(row: SupplyRow, range: SupplyRange): boolean {
  if (!row.hasDate || !row.start) return true;
  const last = lastDay(row) ?? row.start;
  return row.start < range.to && last >= range.from;
}

/** O que a tela mostra: obras, tipos e serviços iniciados (`filterSupplyRows`, o mesmo recorte do resumo, regra 15),
 * depois a janela; a situação do cartão fica à parte (`bySituation`), porque os cartões contam sem ela. */
export function baseSupplyRows(rows: readonly SupplyRow[], params: SupplyParams, available: readonly string[]): SupplyRow[] {
  return filterSupplyRows(rows, {
    workIds: effectiveWorkIds(params.works, available),
    kinds: params.kinds,
    includeStarted: params.includeStarted,
  });
}
export const bySituation = (rows: readonly SupplyRow[], situation: SupplyKpi | '') =>
  situation ? rows.filter(r => r.situation === situation) : [...rows];

// ─── Cartões do topo ──────────────────────────────────────────────────────────────────────────────

export interface SupplyKpiCard {
  id: SupplyKpi;
  label: string;
  value: number;
  hint: string;
  tone: 'bad' | 'warn' | 'soon' | 'none';
}
/** Os quatro cartões, contados sobre as linhas já recortadas pelos filtros (menos o próprio cartão). */
export function supplyKpis(rows: readonly SupplyRow[], today: LocalDate): SupplyKpiCard[] {
  const count = (s: SupplySituation) => rows.filter(r => r.situation === s).length;
  return [
    { id: 'atrasada', label: 'Atrasadas', value: count('atrasada'), hint: 'o começar até já passou', tone: 'bad' },
    {
      id: 'urgente',
      label: 'Começar em até 30 dias',
      value: count('urgente'),
      hint: `até ${formatDate(addDays(today, SUPPLY_URGENT_DAYS))}`,
      tone: 'warn',
    },
    { id: 'proximos_90', label: 'Próximos 90 dias', value: count('proximos_90'), hint: 'de 31 a 90 dias', tone: 'soon' },
    { id: 'sem_data', label: 'Sem data', value: count('sem_data'), hint: 'atividade que falta na Linha de Balanço', tone: 'none' },
  ];
}

// ─── Textos ───────────────────────────────────────────────────────────────────────────────────────

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "em 12 dias", "há 3 dias", "hoje" (dias corridos). */
export function daysText(days: number): string {
  if (days === 0) return 'hoje';
  return days > 0 ? `em ${plural(days, 'dia', 'dias')}` : `há ${plural(-days, 'dia', 'dias')}`;
}
/** Texto curto da situação na faixa do cronograma: "em N d" para as que ainda vão começar logo. */
export function situationShort(row: Pick<SupplyRow, 'situation' | 'daysToStart'>): string {
  if ((row.situation === 'urgente' || row.situation === 'proximos_90') && row.daysToStart !== undefined)
    return row.daysToStart === 0 ? 'hoje' : `em ${row.daysToStart} d`;
  return SUPPLY_SITUATION_LABELS[row.situation];
}
export const leadDaysText = (days: number | undefined) => (days === undefined ? '—' : `${days} d.u.`);
export const blocksText = (n: number) => plural(n, 'bloco', 'blocos');

/** Antecedência do grupo do insumo: "280 dias úteis", ou, com lead time próprio de obra (regra 6) diferente do
 * cadastro, "Tauá 171 · demais 280 dias úteis". */
export function groupLeadText(rows: readonly SupplyRow[], catalog: Pick<SupplyCatalog, 'items'>): string {
  if (!rows.length) return '';
  const item = catalog.items.find(i => i.id === rows[0].itemId);
  const base = item ? internalDays(item.stepDays) + item.supplierDays : undefined;
  if (base === undefined) {
    const values = [...new Set(rows.map(r => r.leadDays).filter((d): d is number => d !== undefined))].sort((a, b) => a - b);
    return values.length ? `${values.join(' · ')} dias úteis` : '';
  }
  const own = new Map<string, string>();
  for (const r of rows)
    if (r.leadFromWork && r.leadDays !== undefined && r.leadDays !== base && !own.has(r.workId))
      own.set(r.workId, `${r.workName} ${r.leadDays}`);
  return own.size ? `${[...own.values()].join(' · ')} · demais ${base} dias úteis` : `${base} dias úteis`;
}

/** Rodapé: quantas na tela e o que ficou de fora (iniciados, mão de obra, fora da janela), e de quando é a leitura. */
export function footerText(input: {
  shown: number;
  /** Linhas das obras marcadas, antes do filtro de tipo e de iniciados. */
  ofWorks: readonly SupplyRow[];
  params: SupplyParams;
  outsideWindow: number;
  readAt: string;
}): string {
  const { shown, ofWorks, params, outsideWindow, readAt } = input;
  const parts = [plural(shown, 'contratação na tela', 'contratações na tela')];
  const started = ofWorks.filter(r => r.situation === 'iniciado' && params.kinds.includes(r.kind)).length;
  if (!params.includeStarted && started)
    parts.push(`${started} de ${started === 1 ? 'serviço já iniciado' : 'serviços já iniciados'} fora`);
  const labor = ofWorks.filter(r => r.kind === 'mo' && (params.includeStarted || r.situation !== 'iniciado')).length;
  if (!params.kinds.includes('mo') && labor) parts.push(`${labor} de mão de obra fora (filtro Tipo)`);
  if (outsideWindow) parts.push(`${outsideWindow} fora da janela`);
  parts.push(`lido da Linha de Balanço agora, ${readAt}`);
  return parts.join(' · ');
}

// ─── Cronograma (Gantt por insumo) ────────────────────────────────────────────────────────────────

/** Largura mínima da área das faixas, em px: abaixo disso o cronograma rola dentro do próprio quadro. */
export const GANTT_TIMELINE_MIN_PX = 720;
const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Posição de uma data na janela, de 0 a 100 (%), sem sair dela. */
export function rangePct(range: SupplyRange, date: LocalDate): number {
  const span = toMs(range.to) - toMs(range.from);
  if (span <= 0) return 0;
  return Math.max(0, Math.min(100, ((toMs(date) - toMs(range.from)) / span) * 100));
}

export interface MonthTick {
  date: LocalDate;
  left: number;
  width: number;
  /** Mês abreviado ("jan"), ou vazio quando o espaço só comporta um rótulo a cada 3, 6 ou 12 meses. */
  label: string;
  /** Ano escrito em cima: em todo janeiro e no primeiro mês, quando não encosta no janeiro seguinte. */
  year?: string;
  january: boolean;
}
/** As marcas de mês do cabeçalho. O passo dos rótulos sai da largura mínima (`timelinePx`) para nenhum texto se
 * sobrepor; o passo conta pelo mês do calendário, então janeiro sempre tem rótulo. */
export function monthTicks(range: SupplyRange, timelinePx = GANTT_TIMELINE_MIN_PX): MonthTick[] {
  const months: LocalDate[] = [];
  for (let m = monthStart(range.from); m < range.to && months.length < 1200; m = addMonths(m, 1)) months.push(m);
  if (!months.length) return [];
  const perMonth = timelinePx / months.length;
  const step = perMonth >= 28 ? 1 : perMonth >= 14 ? 3 : perMonth >= 7 ? 6 : 12;
  const yearMonths = Math.ceil(36 / perMonth);
  return months.map((date, index) => {
    const month = Number(date.slice(5, 7));
    const january = month === 1;
    const left = rangePct(range, date);
    const right = index + 1 < months.length ? rangePct(range, months[index + 1]) : 100;
    const toJanuary = 13 - month;
    const year = january || (index === 0 && (toJanuary >= yearMonths || toJanuary >= months.length)) ? date.slice(0, 4) : undefined;
    return {
      date,
      left,
      width: right - left,
      label: (month - 1) % step === 0 ? MONTHS_SHORT[month - 1] : '',
      ...(year ? { year } : {}),
      january,
    };
  });
}

export interface BarSpan {
  left: number;
  width: number;
}
/** Faixa de `from` até `toExclusive` recortada à janela; fora dela, ou vazia, não desenha. */
export function spanPct(range: SupplyRange, from: LocalDate, toExclusive: LocalDate): BarSpan | undefined {
  if (toExclusive <= from || toExclusive <= range.from || from >= range.to) return undefined;
  const left = rangePct(range, from < range.from ? range.from : from);
  const right = rangePct(range, toExclusive > range.to ? range.to : toExclusive);
  return { left, width: right - left };
}

export interface LaneBars {
  steps: (BarSpan & { step: InternalStep; from: LocalDate; to: LocalDate; days: number })[];
  supplier?: BarSpan & { from: LocalDate; to: LocalDate; confirmed: boolean };
  consumption?: BarSpan & { from: LocalDate; to: LocalDate };
  /** Posição da necessidade em obra, quando cai na janela. */
  need?: number;
  /** A faixa começa antes da janela / termina depois dela (marca "‹" e "›"). */
  clippedStart: boolean;
  clippedEnd: boolean;
}
/** As faixas de uma contratação com data (regra 10): as cinco etapas internas, o fornecedor da assinatura à
 * necessidade, a marca da necessidade e o consumo até o fim do último bloco, tudo recortado à janela. */
export function laneBars(row: SupplyRow, range: SupplyRange): LaneBars {
  const steps: LaneBars['steps'] = [];
  for (const m of row.milestones ?? []) {
    const span = spanPct(range, m.from, m.to);
    if (span) steps.push({ ...span, step: m.step, from: m.from, to: m.to, days: m.days });
  }
  const out: LaneBars = { steps, clippedStart: Boolean(row.start && row.start < range.from), clippedEnd: false };
  if (row.signature && row.need) {
    const span = spanPct(range, row.signature, row.need);
    if (span) out.supplier = { ...span, from: row.signature, to: row.need, confirmed: row.supplierConfirmed === true };
  }
  if (row.need) {
    const last = row.end ?? row.need;
    const span = spanPct(range, row.need, addDays(last, 1));
    if (span) out.consumption = { ...span, from: row.need, to: last };
    if (row.need >= range.from && row.need < range.to) out.need = rangePct(range, row.need);
    out.clippedEnd = addDays(last, 1) > range.to;
  }
  return out;
}

export interface SupplyGroup {
  itemId: string;
  itemName: string;
  kind: SupplyKind;
  /** Alguma contratação do grupo tem o selo "cotar junto" (regra 13). */
  together: boolean;
  leadText: string;
  rows: SupplyRow[];
}
/** Um grupo por insumo, das contratações com data: os grupos pelo "começar até" mais cedo, e dentro de cada um as
 * contratações por "começar até", obra e frente. */
export function ganttGroups(rows: readonly SupplyRow[], catalog: Pick<SupplyCatalog, 'items'>): SupplyGroup[] {
  const byItem = new Map<string, SupplyRow[]>();
  for (const row of rows) {
    if (!row.hasDate || !row.start) continue;
    const list = byItem.get(row.itemId);
    if (list) list.push(row);
    else byItem.set(row.itemId, [row]);
  }
  const groups = [...byItem.values()].map(list => {
    const sorted = [...list].sort(
      (a, b) =>
        a.start!.localeCompare(b.start!) || a.workCode.localeCompare(b.workCode, 'pt-BR') || a.front.localeCompare(b.front, 'pt-BR'),
    );
    return {
      itemId: sorted[0].itemId,
      itemName: sorted[0].itemName,
      kind: sorted[0].kind,
      together: sorted.some(r => r.together.length > 0),
      leadText: groupLeadText(sorted, catalog),
      rows: sorted,
    };
  });
  return groups.sort((a, b) => a.rows[0].start!.localeCompare(b.rows[0].start!) || a.itemName.localeCompare(b.itemName, 'pt-BR'));
}

/** As contratações sem data (regra 12), por obra e insumo: vão para a seção "Sem data" embaixo do cronograma. */
export const noDateRows = (rows: readonly SupplyRow[]) =>
  rows
    .filter(r => !r.hasDate)
    .sort(
      (a, b) =>
        a.workCode.localeCompare(b.workCode, 'pt-BR') ||
        a.itemName.localeCompare(b.itemName, 'pt-BR') ||
        a.front.localeCompare(b.front, 'pt-BR'),
    );

/** A lista, na ordem do domínio (situação, "começar até", obra, insumo). */
export const listRows = (rows: readonly SupplyRow[]) => [...rows].sort(bySupplyUrgency);

// ─── Histórico de uma contratação ─────────────────────────────────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const OTHER_ACTIONS = new Set<string>(SUPPLY_HISTORY_ACTIONS.filter(action => action !== 'set_contract'));

/** Os eventos do histórico da obra que falam DESTA contratação (regra 11). O registro guarda em `changes` o insumo e a
 * frente; a leitura é defensiva: aceita `itemId`/`item_id`, a chave `obra|insumo|frente`, e o registro direto ou
 * dentro de `contract`, `after`, `before` ou `command`. Eventos de outros tipos (lead time, de-para…) ficam fora. */
export function contractHistory<E extends { action: string; changes: Record<string, unknown> }>(
  events: readonly E[],
  row: Pick<SupplyRow, 'key' | 'workId' | 'itemId' | 'front'>,
): E[] {
  const matches = (c: Record<string, unknown>) => {
    if (typeof c.key === 'string' && c.key === row.key) return true;
    const itemId = c.itemId ?? c.item_id;
    if (itemId !== row.itemId) return false;
    const workId = c.workId ?? c.work_id;
    if (workId !== undefined && workId !== row.workId) return false;
    const front = c.front ?? '';
    return typeof front === 'string' && front.trim() === row.front;
  };
  return events.filter(event => {
    if (OTHER_ACTIONS.has(event.action)) return false;
    const changes = isRecord(event.changes) ? event.changes : undefined;
    if (!changes) return false;
    return [changes, changes.contract, changes.after, changes.before, changes.command].some(c => isRecord(c) && matches(c));
  });
}
