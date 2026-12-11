import type { TerminalityData } from '../../domain/terminality';
import { SAFETY_CONSEQUENCES, SAFETY_PROBABILITIES, safetyDays, type SafetyData, type SafetyInspector } from '../../domain/safety';
import { nameKey } from '../../domain/agent-briefing';
import { compareText } from '../../domain/commitment-order';
import { addDays } from '../../domain/validation';
import {
  NONE,
  NO_CONTRACTOR_LABEL,
  NO_TYPE_LABEL as NO_TERMINALITY_TYPE_LABEL,
  compareItems as compareTerminalityItems,
  floorName,
  indexTerminality,
  percentLabel,
  personName,
  photosOf as terminalityPhotosOf,
  typeName as terminalityTypeName,
  unitName,
} from '../../modules/terminalidade/terminality-view';
import {
  NO_LOCATION_LABEL,
  NO_TYPE_LABEL as NO_SAFETY_TYPE_LABEL,
  OPEN_OVER_DAYS,
  compareItems as compareSafetyItems,
  consequenceRank,
  indexSafety,
  isDay,
  locationKey,
  locationLabel,
  monthLabel,
  photosOfKind,
  probabilityRank,
  typeName as safetyTypeName,
} from '../../modules/seguranca/safety-view';
import {
  STOCK_IDLE_DAYS,
  STOCK_NO_CATEGORY,
  STOCK_SHORT_COVERAGE_DAYS,
  STOCK_STATUS_LABEL,
  addStockDays,
  daysBetween,
  formatStockMoney,
  formatStockQuantity,
  roundQuantity,
  stockAnalysis,
  stockDay,
  stockKey,
  stockLedgerOf,
  stockPosition,
  stockSiengeMessage,
  stockSummary,
  STOCK_MOVEMENT_WINDOW_DAYS,
  type StockData,
  type StockItem,
  type StockMovement,
  type StockPositionRow,
  type StockSiengeState,
  type StockSummary,
} from '../../domain/stock';
import {
  STOCK_ENTRY_STATUS_LABEL,
  entryLineConversion,
  formatCnpj,
  summarizeStockEntries,
  unmovedLinesOf,
  type StockEntryRecord,
  type StockEntryStatus,
} from '../../domain/stock-entry';
import { STOCK_ENTRY_WINDOW_DAYS, stockEntriesIn, stockEntrySupplier, stockEntryWindow } from '../../domain/stock-entry-report';
import type { AgentToolSpec } from './agent-tools';

/** Relatórios de terminalidade (aba 2.1) e de segurança do trabalho (aba 6) para a Claudia geral (08/11/2026).
 * Só leitura: texto compacto, em linhas separadas por "|", com resumo, contagem por grupo e as linhas da lista,
 * limitado a ~12.000 caracteres. A despachante (`agent-global-tools.ts`) resolve a obra pedida — uma obra, ou
 * "todas" = uma entrada por obra — e passa o `input` sem `obra`; os specs declaram `obra` porque é o que o
 * modelo vê.
 *
 * As regras vêm das próprias telas, importadas dos módulos puros (sem React nem 'use client'), para os números
 * baterem: ordem, nomes e fotos de `terminality-view` e `safety-view`, "Dias para resolver" de `safetyDays` e o
 * percentual de `percentLabel` (nunca 100% com aberta). O que as telas não têm pronto para os dois módulos
 * (média de dias para resolver da aba 5, abertas há mais de 30 dias, últimos 7 dias) segue a mesma conta do
 * quadro da aba 0 (`dashboard/terminality-panel.ts`) e de `summarize` da aba 6. Funções puras. */

/** Uma obra e os dados do módulo dela. Uma obra só = lista de um item; "todas" = uma entrada por obra. */
export interface ModuleReportEntry<T> {
  workId: string;
  workName: string;
  data: T;
}

// ─── Limites ────────────────────────────────────────────────────────────────────

/** Tamanho máximo da resposta: as linhas da lista param antes dele. */
const MAX_CHARS = 12_000;
/** Reserva para o título da lista e o aviso de corte. */
const CUT_RESERVE = 400;
const DEFAULT_LIMIT = 40;
const MAX_LIMIT = 150;
/** Grupos mostrados; o resto vira uma linha de soma. */
const MAX_GROUPS = 40;
/** Obras na divisão por obra de cada grupo, com várias obras. */
const SPLIT_WORKS = 4;
/** Opções listadas quando um filtro não casa com nada. */
const OPTIONS_SHOWN = 30;
const DESCRIPTION_CHARS = 110;
const BRIEF_CHARS = 80;
const NOTE_CHARS = 80;
/** Aberta há mais que isto conta como antiga (o mesmo `OLD_DAYS` do quadro da aba 0, terminality-panel.ts). */
const OLD_DAYS = 30;
/** Janela dos "últimos 7 dias": hoje e os seis dias anteriores. */
const RECENT_DAYS = 7;
const LAST = Number.MAX_SAFE_INTEGER;

// ─── Specs ──────────────────────────────────────────────────────────────────────

const OBRA_INPUT = {
  type: 'string',
  description: 'Nome, sigla ou id da obra, ou "todas" para todas as obras. Sem ela, vale a obra da tela em que a pessoa está.',
};
const DAY_INPUT = (what: string) => ({ type: 'string', description: `${what} (YYYY-MM-DD, o dia incluso).` });

export const TERMINALITY_TOOL_SPEC: AgentToolSpec = {
  name: 'consultar_terminalidade',
  description:
    'Consulta a lista de pendências da terminalidade (aba 2.1) de uma obra ou de todas: resumo (abertas, resolvidas, % resolvida, média de dias para resolver, abertas há mais de 7 e de 30 dias, a mais antiga, últimos 7 dias, quantas fotos), contagem por grupo e as pendências uma por linha (local, apto, descrição, tipo, empreiteiro, responsável ATR, data de observação, dias e situação), as abertas mais antigas primeiro. Só leitura; as fotos aparecem só como contagem. Filtros de texto ignoram acento e caixa e aceitam parte do nome; "vazio" pede o campo em branco.',
  input_schema: {
    type: 'object',
    properties: {
      obra: OBRA_INPUT,
      status: {
        type: 'string',
        enum: ['abertas', 'resolvidas', 'todas'],
        description: 'Situação das pendências agrupadas e listadas. Padrão: abertas. O resumo conta sempre abertas e resolvidas.',
      },
      pavimento: { type: 'string', description: 'Local (pavimento), ex.: "4° pavto", "Térreo".' },
      apartamento: { type: 'string', description: 'Apto ou área comum, ex.: "401", "Hall".' },
      tipo: { type: 'string', description: 'Tipo de pendência, ex.: "A/C", "Pintura".' },
      empreiteiro: { type: 'string', description: 'Responsável terceiro: a empresa que corrige.' },
      responsavel_atr: { type: 'string', description: 'Responsável ATR: quem da ATR acompanha.' },
      busca: { type: 'string', description: 'Palavras na descrição da pendência (todas precisam aparecer).' },
      de: DAY_INPUT('Data de observação a partir de'),
      ate: DAY_INPUT('Data de observação até'),
      agrupar_por: {
        type: 'string',
        enum: ['pavimento', 'apartamento', 'tipo', 'empreiteiro', 'responsavel_atr', 'nenhum'],
        description: 'Contagem por grupo, do maior para o menor. Padrão: pavimento.',
      },
      limite: {
        type: 'integer',
        minimum: 0,
        maximum: MAX_LIMIT,
        description: `Máximo de pendências listadas uma a uma (padrão ${DEFAULT_LIMIT}, somando as obras; 0 = só resumo e grupos).`,
      },
    },
    additionalProperties: false,
  },
};

export const SAFETY_TOOL_SPEC: AgentToolSpec = {
  name: 'consultar_seguranca',
  description:
    'Consulta os apontamentos da segurança do trabalho (aba 3.1, vistoria dos TSTs) de uma obra ou de todas: resumo (abertos, finalizados, % finalizado, média de dias para resolver, abertos há mais de 7 e de 30 dias, o mais antigo, últimos 7 dias, abertos por consequência, quantas fotos), contagem por grupo e os apontamentos um por linha (tipo, risco, local, descrição, data, dias, situação e quem lançou), os abertos mais antigos primeiro. Só leitura; as fotos aparecem só como contagem. Filtros de texto ignoram acento e caixa e aceitam parte do nome; "vazio" pede o campo em branco.',
  input_schema: {
    type: 'object',
    properties: {
      obra: OBRA_INPUT,
      status: {
        type: 'string',
        enum: ['abertos', 'finalizados', 'todos'],
        description: 'Situação dos apontamentos agrupados e listados. Padrão: abertos. O resumo conta sempre abertos e finalizados.',
      },
      tipo: { type: 'string', description: 'Tipo de apontamento, ex.: "Proteções periféricas", "Linha de vida".' },
      local: { type: 'string', description: 'Local (texto livre do apontamento), ex.: "2° Pavimento", "Canteiro".' },
      consequencia: {
        type: 'string',
        description: `Risco: consequência. Uma ou mais, separadas por vírgula: ${SAFETY_CONSEQUENCES.join(', ')}.`,
      },
      probabilidade: {
        type: 'string',
        description: `Risco: probabilidade. Uma ou mais, separadas por vírgula: ${SAFETY_PROBABILITIES.join(', ')}.`,
      },
      tst: {
        type: 'string',
        description: 'Quem lançou: nome do TST (ou do admin), ou "planilha" para o histórico importado da "SST - Controle geral".',
      },
      busca: {
        type: 'string',
        description: 'Palavras na descrição, no local, no tipo ou no "como foi corrigido" (todas precisam aparecer).',
      },
      de: DAY_INPUT('Data do apontamento a partir de'),
      ate: DAY_INPUT('Data do apontamento até'),
      agrupar_por: {
        type: 'string',
        enum: ['tipo', 'local', 'consequencia', 'probabilidade', 'mes', 'tst', 'nenhum'],
        description: 'Contagem por grupo, do maior para o menor ("mes": do mês mais recente para o mais antigo). Padrão: tipo.',
      },
      limite: {
        type: 'integer',
        minimum: 0,
        maximum: MAX_LIMIT,
        description: `Máximo de apontamentos listados um a um (padrão ${DEFAULT_LIMIT}, somando as obras; 0 = só resumo e grupos).`,
      },
    },
    additionalProperties: false,
  },
};

// ─── Linhas comuns aos dois módulos ─────────────────────────────────────────────

type Situation = 'open' | 'resolved' | 'all';
interface GroupValue {
  key: string;
  label: string;
  /** Desempate entre grupos do mesmo tamanho (ordem cadastrada); `LAST` vai para o fim. */
  order: number;
}
/** Uma pendência (ou apontamento) já lida para o relatório: os dois módulos viram o mesmo formato. */
interface ReportRow {
  workIndex: number;
  workName: string;
  /** Posição na ordem padrão da aba, dentro da obra: desempate estável. */
  rank: number;
  open: boolean;
  observedOn: string;
  correctedOn?: string;
  /** Da observação até hoje (aberta) ou até a correção (resolvida): o "Dias para resolver" de `safetyDays`. */
  days: number;
  issuePhotos: number;
  correctionPhotos: number;
  /** Valor de cada campo de filtro (texto exibido; vazio = sem valor). */
  fields: Record<string, string>;
  /** Texto da busca, já sem acento e sem caixa. */
  haystack: string;
  groups: Record<string, GroupValue>;
  /** Colunas da lista, sem a obra. */
  cells: string[];
  /** Resumo de uma linha para "a mais antiga aberta". */
  brief: string;
  consequence?: string;
}
interface WorkRows {
  workName: string;
  rows: ReportRow[];
  /** Valores cadastrados na obra por campo de filtro (somados aos que aparecem nas linhas). */
  options: Record<string, string[]>;
  notes: string[];
}
interface FieldDef {
  input: string;
  label: string;
  plural: string;
  /** Aceita vários valores separados por vírgula (listas fechadas, como a consequência). */
  multi?: boolean;
}
interface GroupingDef {
  value: string;
  label: string;
  aliases: string[];
}
/** Palavras de cada módulo, com o gênero certo ("abertas"/"abertos"). */
interface Lexicon {
  title: string;
  one: string;
  many: string;
  Many: string;
  open: string;
  opens: string;
  done: string;
  dones: string;
  all: string;
  others: string;
  observedOne: string;
  observedMany: string;
  oldest: string;
  oldestFirst: string;
  orderAll: string;
  issuePhotos: string;
  noneRegistered: string;
  noWorkData: string;
  noneSelected: string;
  noneOpen: string;
  noneDone: string;
  noDone: string;
  allDone: (n: number) => string;
  allOpen: (n: number) => string;
  inModule: string;
}
interface ModuleDef {
  lex: Lexicon;
  fields: FieldDef[];
  groupings: GroupingDef[];
  defaultGroup: string;
  columns: string;
  legend: string;
  /** Campos sugeridos no aviso de lista cortada. */
  fieldHint: string;
  extra?: (rows: ReportRow[]) => string | undefined;
}

// ─── Texto ──────────────────────────────────────────────────────────────────────

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '');
/** Chave de comparação: `nameKey` (sem acento, caixa nem espaço repetido) com "°" e "º" equivalentes, como o
 * `locationKey` da aba 6 ("2° Pavimento" = "2º pavimento"). */
const keyOf = (value: string) => nameKey(value.replace(/[°˚º]/g, 'º'));
const tokensOf = (key: string) => key.split(/[^a-z0-9]+/).filter(Boolean);
const dmy = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
/** Dia (dd/mm/aaaa) de um instante, no fuso de Brasília. */
const brasiliaDay = (iso: string) =>
  Number.isNaN(Date.parse(iso))
    ? ''
    : new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' }).format(new Date(iso));
const dm = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
/** Uma linha só, sem "|" (o separador das colunas), cortada com "…". */
function clip(value: string, max: number) {
  const tidy = value.replace(/\s+/g, ' ').replace(/\|/g, '/').trim();
  return tidy.length > max ? `${tidy.slice(0, max - 1).trimEnd()}…` : tidy;
}
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const decimal = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
const share = (n: number, base: number) => {
  const percent = base ? Math.round((n / base) * 100) : 0;
  return n && !percent ? '<1%' : `${percent}%`;
};
/** Dias inteiros entre duas datas AAAA-MM-DD, nunca negativo: a conta de `safetyDays` (domain/safety.ts) e do
 * `daysBetween` do quadro da aba 0 (terminality-panel.ts, média de dias para resolver). */
const spanDays = (from: string, to: string) =>
  Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000));

// ─── Entrada ────────────────────────────────────────────────────────────────────

function parseSituation(value: unknown, lex: Lexicon, warnings: string[]): Situation {
  const key = nameKey(text(value));
  if (!key) return 'open';
  if (/^(abert|open|pendent)/.test(key)) return 'open';
  if (/^(resolvid|finalizad|fechad|corrigid|conclu|resolved|done)/.test(key)) return 'resolved';
  if (/^(tod|all|amb)/.test(key)) return 'all';
  warnings.push(`status "${text(value)}" não reconhecido; usei ${lex.opens}.`);
  return 'open';
}
function parseDay(value: unknown, name: string, warnings: string[]) {
  const raw = text(value);
  if (!raw) return '';
  if (isDay(raw)) return raw;
  warnings.push(`"${name}" (${raw}) não é uma data YYYY-MM-DD válida; ignorei.`);
  return '';
}
function parseGrouping(value: unknown, def: ModuleDef, warnings: string[]): GroupingDef {
  const key = nameKey(text(value)).replace(/[\s-]+/g, '_');
  const fallback = def.groupings.find(g => g.value === def.defaultGroup)!;
  if (!key) return fallback;
  const found = def.groupings.find(g => g.value === key || g.aliases.includes(key));
  if (found) return found;
  warnings.push(`agrupar_por "${text(value)}" não reconhecido; agrupei por ${fallback.label}.`);
  return fallback;
}
function parseLimit(value: unknown) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.max(0, Math.min(MAX_LIMIT, Math.floor(n))) : DEFAULT_LIMIT;
}

/** Palavras que pedem o campo em branco ("sem tipo", "vazio", "-"). */
const isEmptyWord = (key: string) =>
  key === 'vazio' || key === '-' || key === 'sem' || key === 'nenhum' || key === 'nenhuma' || key.startsWith('sem ');

/** Quantos acentos ("ç", "ã") a grafia tem: no empate, a acentuada ganha ("MZ Climatização" sobre "mz climatizacao"). */
const accents = (value: string) => value.normalize('NFD').match(/[̀-ͯ]/g)?.length ?? 0;
/** A grafia mais usada; empate: a com mais acentos e, depois, a primeira vista (a ordem de inserção do mapa). */
function pickSpelling(spellings: Map<string, number>): string {
  let best: [string, number] | undefined;
  for (const entry of spellings)
    if (!best || entry[1] > best[1] || (entry[1] === best[1] && accents(entry[0]) > accents(best[0]))) best = entry;
  return best?.[0] ?? '';
}

interface FilterMatch {
  keys: Set<string>;
  empty: boolean;
  labels: string[];
}
/** Os valores que um filtro de texto escolhe, entre os existentes na obra: o igual (sem acento nem caixa)
 * ganha; sem igual, as palavras do filtro no começo das palavras do valor ("4" pega "4° pavto", não
 * "14° pavto"); sem isso, o trecho em qualquer lugar. "vazio"/"sem …" pede o campo em branco. `undefined` =
 * nada casa. */
function resolveFilter(raw: string, options: string[], multi: boolean): FilterMatch | undefined {
  const spellings = new Map<string, Map<string, number>>();
  for (const option of options) {
    const key = keyOf(option);
    if (!key) continue;
    const seen = spellings.get(key) ?? new Map<string, number>();
    seen.set(option.trim(), (seen.get(option.trim()) ?? 0) + 1);
    spellings.set(key, seen);
  }
  const known = new Map([...spellings].map(([key, seen]) => [key, pickSpelling(seen)]));
  const keys = new Set<string>();
  const labels: string[] = [];
  let empty = false;
  const add = (key: string) => {
    if (keys.has(key)) return;
    keys.add(key);
    labels.push(known.get(key)!);
  };
  for (const part of multi ? raw.split(/[,;]/) : [raw]) {
    const wanted = keyOf(part);
    if (!wanted) continue;
    if (known.has(wanted)) {
      add(wanted);
      continue;
    }
    if (isEmptyWord(wanted)) {
      empty = true;
      continue;
    }
    const tokens = tokensOf(wanted);
    const byWords = tokens.length
      ? [...known.keys()].filter(key => {
          const words = tokensOf(key);
          return tokens.every(token => words.some(word => word.startsWith(token)));
        })
      : [];
    const found = byWords.length ? byWords : [...known.keys()].filter(key => key.includes(wanted));
    found.forEach(add);
  }
  return keys.size || empty ? { keys, empty, labels } : undefined;
}
const passes = (match: FilterMatch, value: string) => (keyOf(value) ? match.keys.has(keyOf(value)) : match.empty);

// ─── Resumo ─────────────────────────────────────────────────────────────────────

interface Totals {
  total: number;
  open: number;
  resolved: number;
  percentLabel: string;
  /** Média de dias para resolver das resolvidas com data de correção (`summarize` da aba 6, safety-view.ts). */
  avgResolve?: number;
  resolvedWithDate: number;
  /** Média de dias em aberto das abertas (`averageOpenDays` do quadro da aba 0). */
  avgOpen?: number;
  over7: number;
  over30: number;
  oldest?: ReportRow;
  openedRecent: number;
  resolvedRecent: number;
  issuePhotos: number;
  correctionPhotos: number;
  openWithoutPhoto: number;
}
const olderFirst = (a: ReportRow, b: ReportRow) => a.observedOn.localeCompare(b.observedOn) || a.workIndex - b.workIndex || a.rank - b.rank;

function totalsOf(rows: ReportRow[], today: string): Totals {
  const recentFrom = addDays(today, -(RECENT_DAYS - 1));
  const recent = (date: string | undefined) => !!date && date >= recentFrom && date <= today;
  const t: Totals = {
    total: rows.length,
    open: 0,
    resolved: 0,
    percentLabel: '—',
    resolvedWithDate: 0,
    over7: 0,
    over30: 0,
    openedRecent: 0,
    resolvedRecent: 0,
    issuePhotos: 0,
    correctionPhotos: 0,
    openWithoutPhoto: 0,
  };
  let openDays = 0;
  let resolveDays = 0;
  for (const row of rows) {
    t.issuePhotos += row.issuePhotos;
    t.correctionPhotos += row.correctionPhotos;
    if (recent(row.observedOn)) t.openedRecent++;
    if (row.open) {
      t.open++;
      openDays += row.days;
      // "Abertos há mais de 7 dias" da aba 6 (`summarize`, safety-view.ts) e "há mais de 30 dias" do quadro da aba 0.
      if (row.days > OPEN_OVER_DAYS) t.over7++;
      if (row.days > OLD_DAYS) t.over30++;
      if (!row.issuePhotos) t.openWithoutPhoto++;
      if (!t.oldest || olderFirst(row, t.oldest) < 0) t.oldest = row;
    } else if (row.correctedOn) {
      t.resolvedWithDate++;
      resolveDays += row.days;
      if (recent(row.correctedOn)) t.resolvedRecent++;
    }
  }
  t.resolved = t.total - t.open;
  t.percentLabel = percentLabel({ percent: t.total ? (t.resolved / t.total) * 100 : undefined, open: t.open });
  if (t.resolvedWithDate) t.avgResolve = resolveDays / t.resolvedWithDate;
  if (t.open) t.avgOpen = openDays / t.open;
  return t;
}

// ─── Grupos ─────────────────────────────────────────────────────────────────────

interface GroupTotal extends GroupValue {
  count: number;
  open: number;
  byWork: Map<number, number>;
  spellings: Map<string, number>;
}
/** Grupos do maior para o menor; empate pela ordem cadastrada e pelo nome, com o grupo sem valor por último.
 * Por mês, do mais recente para o mais antigo. O nome do grupo é a grafia mais usada, como o nome do local em
 * `locationOptions` (safety-view.ts); no empate, a acentuada e depois a primeira vista na ordem da aba. */
function groupRows(rows: ReportRow[], by: string): GroupTotal[] {
  const groups = new Map<string, GroupTotal>();
  for (const row of rows) {
    const value = row.groups[by];
    if (!value) continue;
    const group = groups.get(value.key) ?? {
      ...value,
      count: 0,
      open: 0,
      byWork: new Map<number, number>(),
      spellings: new Map<string, number>(),
    };
    group.count++;
    group.spellings.set(value.label, (group.spellings.get(value.label) ?? 0) + 1);
    if (row.open) group.open++;
    group.order = Math.min(group.order, value.order);
    group.byWork.set(row.workIndex, (group.byWork.get(row.workIndex) ?? 0) + 1);
    groups.set(value.key, group);
  }
  const list = [...groups.values()];
  for (const group of list) group.label = pickSpelling(group.spellings);
  if (by === 'mes') return list.sort((a, b) => b.key.localeCompare(a.key));
  return list.sort(
    (a, b) =>
      b.count - a.count || (a.key === NONE ? 1 : 0) - (b.key === NONE ? 1 : 0) || a.order - b.order || compareText(a.label, b.label),
  );
}

// ─── Relatório ──────────────────────────────────────────────────────────────────

function runReport(def: ModuleDef, works: WorkRows[], input: Record<string, unknown>, today: string): string {
  const { lex } = def;
  if (!works.length) return `${lex.title}: nenhuma obra para consultar.`;
  const warnings: string[] = [];
  const situation = parseSituation(input.status, lex, warnings);
  const from = parseDay(input.de, 'de', warnings);
  const to = parseDay(input.ate, 'ate', warnings);
  const grouping = parseGrouping(input.agrupar_por, def, warnings);
  const limit = parseLimit(input.limite);
  const searchRaw = text(input.busca);
  const searchTokens = keyOf(searchRaw).split(' ').filter(Boolean);
  const multiple = works.length > 1;
  const header = `${lex.title} · ${multiple ? `${works.length} obras` : works[0].workName} · hoje ${dmy(today)}`;
  if (from && to && from > to) return `${header}\nPeríodo inválido: "de" (${dmy(from)}) é depois de "ate" (${dmy(to)}).`;

  // Filtros de texto: cada obra casa o texto com os próprios valores.
  const active = def.fields.map(field => ({ field, raw: text(input[field.input]) })).filter(f => f.raw);
  const matched = active.map(() => [] as string[]);
  const emptyAsked = active.map(() => false);
  const missedIn = active.map(() => [] as number[]);
  const filtered = works.map((work, w) => {
    const matches = active.map(({ field, raw }, f) => {
      const options = [...(work.options[field.input] ?? []), ...work.rows.map(row => row.fields[field.input] ?? '')];
      const match = resolveFilter(raw, options, !!field.multi);
      if (!match) missedIn[f].push(w);
      else {
        for (const label of match.labels) if (!matched[f].some(l => keyOf(l) === keyOf(label))) matched[f].push(label);
        emptyAsked[f] ||= match.empty;
      }
      return match;
    });
    if (matches.some(match => !match)) return [];
    return work.rows.filter(
      row =>
        active.every(({ field }, f) => passes(matches[f]!, row.fields[field.input] ?? '')) &&
        (!from || row.observedOn >= from) &&
        (!to || row.observedOn <= to) &&
        searchTokens.every(token => row.haystack.includes(token)),
    );
  });

  const situationOne = situation === 'open' ? lex.open : situation === 'resolved' ? lex.done : lex.one;
  const situationMany = situation === 'open' ? lex.opens : situation === 'resolved' ? lex.dones : lex.many;
  const parts = [`situação ${situation === 'open' ? lex.opens : situation === 'resolved' ? lex.dones : lex.all}`];
  active.forEach(({ field, raw }, f) => {
    const shown = [...matched[f].slice(0, 5), ...(emptyAsked[f] ? [`sem ${field.label}`] : [])];
    const more = matched[f].length > 5 ? ` +${matched[f].length - 5}` : '';
    parts.push(`${field.label} "${raw}"${shown.length ? ` (${shown.join(', ')}${more})` : ''}`);
  });
  if (from || to)
    parts.push(`${lex.observedMany} ${from && to ? `de ${dmy(from)} a ${dmy(to)}` : from ? `a partir de ${dmy(from)}` : `até ${dmy(to)}`}`);
  if (searchTokens.length) parts.push(`busca "${searchRaw}"`);
  parts.push(grouping.value === 'nenhum' ? 'sem agrupamento' : `agrupado por ${grouping.label}`);
  const lines = [header, `Filtros: ${parts.join(' · ')}`];
  for (const warning of warnings) lines.push(`Aviso: ${warning}`);
  for (const note of new Set(works.flatMap(work => work.notes))) lines.push(`Obs.: ${note}`);

  const registered = works.reduce((sum, work) => sum + work.rows.length, 0);
  if (!registered) {
    lines.push(
      multiple
        ? `${capitalize(lex.noneRegistered)} ${lex.inModule} em nenhuma das ${works.length} obras.`
        : `${capitalize(lex.noneRegistered)} ${lex.inModule} em ${works[0].workName}.`,
    );
    return lines.join('\n');
  }

  // Filtro que não casa com nada em obra nenhuma (as vazias contam como não casar): diz o que existe, para o
  // modelo corrigir o texto em vez de concluir que não há pendência.
  const missed = active.filter((_, f) => missedIn[f].length === works.length);
  if (missed.length) {
    for (const { field, raw } of missed) {
      const options = new Map<string, string>();
      for (const work of works)
        for (const option of [...(work.options[field.input] ?? []), ...work.rows.map(row => row.fields[field.input] ?? '')]) {
          const key = keyOf(option);
          if (key && !options.has(key)) options.set(key, option.trim());
        }
      const sorted = [...options.values()].sort(compareText);
      const where = multiple ? 'nas obras' : 'na obra';
      lines.push(
        `Filtro ${field.label} "${raw}": nada casa${multiple ? ' em nenhuma obra' : ''}. ${
          sorted.length
            ? `${capitalize(field.plural)} ${where}: ${sorted.slice(0, OPTIONS_SHOWN).join('; ')}${sorted.length > OPTIONS_SHOWN ? ` (+${sorted.length - OPTIONS_SHOWN})` : ''}.`
            : `Não há ${field.plural} ${where}.`
        }`,
      );
    }
    return lines.join('\n');
  }
  active.forEach(({ field, raw }, f) => {
    // Obra sem nenhum registro já aparece em "Sem … registrada"; aqui só as que têm dados e não casam.
    const names = missedIn[f].filter(w => works[w].rows.length).map(w => works[w].workName);
    if (!names.length) return;
    lines.push(
      `Obs.: ${field.label} "${raw}" não casa com nada em ${names.length === 1 ? names[0] : `${names.length} obras (${names.slice(0, 6).join(', ')}${names.length > 6 ? '…' : ''})`}.`,
    );
  });

  const all = filtered.flat();
  if (!all.length) {
    lines.push(`${capitalize(lex.noneSelected)} no recorte (${registered} ${multiple ? 'nas obras' : 'na obra'}, sem filtros).`);
    return lines.join('\n');
  }

  // Resumo: abertas e resolvidas, com os demais filtros (os cartões do topo da aba contam as duas situações).
  const totals = totalsOf(all, today);
  const otherFilters = active.length > 0 || !!from || !!to || searchTokens.length > 0;
  lines.push(
    `Resumo${multiple ? ` das ${works.length} obras` : ''}${situation === 'all' ? '' : ` (${lex.opens} e ${lex.dones}${otherFilters ? ', com os demais filtros' : ''})`}: ${count(totals.total, lex.one, lex.many)} · ${count(totals.open, lex.open, lex.opens)} · ${count(totals.resolved, lex.done, lex.dones)} · ${totals.percentLabel} ${lex.done}`,
  );
  lines.push(
    `Prazos: ${
      totals.avgResolve === undefined
        ? `média de dias para resolver — (${lex.noDone})`
        : `média de ${decimal(totals.avgResolve)} dias para resolver (${count(totals.resolvedWithDate, lex.done, lex.dones)})`
    } · ${lex.opens} há mais de ${OPEN_OVER_DAYS} dias: ${totals.over7} · há mais de ${OLD_DAYS} dias: ${totals.over30}${
      totals.avgOpen === undefined ? '' : ` · média de ${Math.round(totals.avgOpen)} dias em aberto`
    }`,
  );
  if (totals.oldest)
    lines.push(
      `${lex.oldest}: ${multiple ? `${totals.oldest.workName} | ` : ''}${totals.oldest.brief} — desde ${dmy(totals.oldest.observedOn)}, há ${count(totals.oldest.days, 'dia', 'dias')}`,
    );
  lines.push(
    `Últimos ${RECENT_DAYS} dias (${dm(addDays(today, -(RECENT_DAYS - 1)))} a ${dm(today)}): ${count(totals.openedRecent, lex.observedOne, lex.observedMany)} · ${count(totals.resolvedRecent, lex.done, lex.dones)}`,
  );
  lines.push(
    totals.issuePhotos || totals.correctionPhotos
      ? `Fotos (só a contagem; as imagens não chegam aqui): ${totals.issuePhotos} ${lex.issuePhotos} · ${totals.correctionPhotos} da correção · ${count(totals.openWithoutPhoto, lex.open, lex.opens)} sem foto ${lex.issuePhotos}`
      : 'Fotos: nenhuma no recorte.',
  );
  const extra = def.extra?.(all);
  if (extra) lines.push(extra);

  // Comparativo por obra.
  if (multiple) {
    const perWork = works.map((work, w) => ({ work, w, t: totalsOf(filtered[w], today) }));
    const withRows = perWork
      .filter(p => p.t.total)
      .sort((a, b) => b.t.open - a.t.open || b.t.total - a.t.total || compareText(a.work.workName, b.work.workName));
    lines.push(`Comparativo por obra (mais ${lex.opens} primeiro):`);
    lines.push(
      `obra | total | ${lex.opens} | ${lex.dones} | % ${lex.done} | ${lex.opens} >${OPEN_OVER_DAYS} d | >${OLD_DAYS} d | ${lex.oldest.toLowerCase()}`,
    );
    for (const { work, t } of withRows)
      lines.push(
        `${work.workName} | ${t.total} | ${t.open} | ${t.resolved} | ${t.percentLabel} | ${t.over7} | ${t.over30} | ${t.oldest ? `${dmy(t.oldest.observedOn)} (${t.oldest.days} d)` : '-'}`,
      );
    const empty = perWork.filter(p => !p.work.rows.length).map(p => p.work.workName);
    const outside = perWork.filter(p => p.work.rows.length && !p.t.total).map(p => p.work.workName);
    if (empty.length) lines.push(`${lex.noWorkData}: ${empty.join(', ')}.`);
    if (outside.length) lines.push(`Nada no recorte: ${outside.join(', ')}.`);
  }

  // Grupos e lista: só a situação pedida.
  const selected = situation === 'all' ? all : all.filter(row => row.open === (situation === 'open'));
  if (!selected.length) {
    lines.push(
      situation === 'open'
        ? `${capitalize(lex.noneOpen)} no recorte (${lex.allDone(all.length)}).`
        : `${capitalize(lex.noneDone)} no recorte (${lex.allOpen(all.length)}).`,
    );
    return finish(lines);
  }
  if (grouping.value !== 'nenhum') {
    const groups = groupRows(selected, grouping.value);
    lines.push(
      `Por ${grouping.label}${multiple ? ', somando as obras' : ''} (${count(selected.length, situationOne, situationMany)}, ${count(groups.length, 'grupo', 'grupos')}):`,
    );
    for (const group of groups.slice(0, MAX_GROUPS)) {
      const base =
        situation === 'all'
          ? `${group.label}: ${group.count} · ${count(group.open, lex.open, lex.opens)} · ${percentLabel({ percent: ((group.count - group.open) / group.count) * 100, open: group.open })} ${lex.done}`
          : `${group.label}: ${group.count} (${share(group.count, selected.length)})`;
      if (!multiple) {
        lines.push(base);
        continue;
      }
      const split = [...group.byWork].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      const rest = split.length - SPLIT_WORKS;
      lines.push(
        `${base} — ${split
          .slice(0, SPLIT_WORKS)
          .map(([w, n]) => `${works[w].workName} ${n}`)
          .join(' · ')}${rest > 0 ? ` · +${rest} obras` : ''}`,
      );
    }
    const hidden = groups.slice(MAX_GROUPS);
    if (hidden.length)
      lines.push(`(+${count(hidden.length, 'grupo menor', 'grupos menores')}, somando ${hidden.reduce((sum, g) => sum + g.count, 0)})`);
  }

  if (limit === 0) {
    lines.push(`(Lista de ${lex.many} omitida: limite 0.)`);
    return finish(lines);
  }
  // Abertas primeiro, das mais antigas; resolvidas da correção mais recente para a mais antiga.
  const ordered = [...selected].sort((a, b) => {
    if (a.open !== b.open) return a.open ? -1 : 1;
    if (a.open) return olderFirst(a, b);
    return (b.correctedOn ?? '').localeCompare(a.correctedOn ?? '') || a.workIndex - b.workIndex || a.rank - b.rank;
  });
  const wanted = ordered.slice(0, limit);
  const columns = `${multiple ? 'obra | ' : ''}${def.columns}`;
  let budget = MAX_CHARS - [...lines, columns, def.legend].join('\n').length - CUT_RESERVE;
  const shown: string[] = [];
  for (const row of wanted) {
    const line = (multiple ? [row.workName, ...row.cells] : row.cells).join(' | ');
    if (line.length + 1 > budget) break;
    shown.push(line);
    budget -= line.length + 1;
  }
  const order =
    situation === 'open'
      ? `${lex.opens}, ${lex.oldestFirst}`
      : situation === 'resolved'
        ? `${lex.dones}, correção mais recente primeiro`
        : lex.orderAll;
  lines.push(`${lex.Many} (${order}; ${shown.length} de ${selected.length}):`, columns, def.legend, ...shown);
  if (shown.length < selected.length) {
    const bySize = shown.length < wanted.length;
    lines.push(
      `(lista cortada${bySize ? ' no tamanho máximo da resposta' : ''}: mostrando ${shown.length} de ${selected.length}. Para ver ${lex.others}, filtre por ${def.fieldHint} ou período${
        !bySize && limit < MAX_LIMIT ? `, ou aumente "limite" (até ${MAX_LIMIT})` : ''
      }.)`,
    );
  }
  return finish(lines);
}

/** Trava final do tamanho (muitas obras ou grupos de nome longo): corta na última linha inteira. */
function finish(lines: string[]) {
  const result = lines.join('\n');
  if (result.length <= MAX_CHARS) return result;
  const at = result.lastIndexOf('\n', MAX_CHARS - 120);
  return `${result.slice(0, at > 0 ? at : MAX_CHARS - 120)}\n(lista cortada no tamanho máximo da resposta; use filtros para ver o resto.)`;
}

// ─── Terminalidade (aba 5) ──────────────────────────────────────────────────────

/** O mesmo rótulo de `summarize` e `groupOf` (terminality-view.ts) para a pendência de pavimento apagado. */
const MISSING_FLOOR = 'Pavimento removido';
const NO_ATR_LABEL = 'Sem responsável ATR';

const TERMINALITY: ModuleDef = {
  lex: {
    title: 'Terminalidade (aba 2.1)',
    one: 'pendência',
    many: 'pendências',
    Many: 'Pendências',
    open: 'aberta',
    opens: 'abertas',
    done: 'resolvida',
    dones: 'resolvidas',
    all: 'todas',
    others: 'outras',
    observedOne: 'observada',
    observedMany: 'observadas',
    oldest: 'Mais antiga aberta',
    oldestFirst: 'mais antigas primeiro',
    orderAll: 'abertas primeiro, das mais antigas; depois as resolvidas, da correção mais recente',
    issuePhotos: 'do problema',
    noneRegistered: 'nenhuma pendência registrada',
    noWorkData: 'Sem pendência registrada',
    noneSelected: 'nenhuma pendência',
    noneOpen: 'nenhuma pendência aberta',
    noneDone: 'nenhuma pendência resolvida',
    noDone: 'nenhuma resolvida',
    allDone: n => (n === 1 ? 'a única está resolvida' : `as ${n} estão resolvidas`),
    allOpen: n => (n === 1 ? 'a única está aberta' : `as ${n} estão abertas`),
    inModule: 'na terminalidade',
  },
  fields: [
    { input: 'pavimento', label: 'pavimento', plural: 'pavimentos' },
    { input: 'apartamento', label: 'apartamento', plural: 'apartamentos' },
    { input: 'tipo', label: 'tipo', plural: 'tipos' },
    { input: 'empreiteiro', label: 'empreiteiro', plural: 'empreiteiros' },
    { input: 'responsavel_atr', label: 'responsável ATR', plural: 'responsáveis ATR' },
  ],
  groupings: [
    { value: 'pavimento', label: 'pavimento', aliases: ['local', 'andar', 'pavto'] },
    { value: 'apartamento', label: 'apartamento', aliases: ['apto', 'unidade'] },
    { value: 'tipo', label: 'tipo', aliases: [] },
    {
      value: 'empreiteiro',
      label: 'empreiteiro (responsável terceiro)',
      aliases: ['empresa', 'empreiteira', 'terceiro', 'responsavel_terceiro'],
    },
    { value: 'responsavel_atr', label: 'responsável ATR', aliases: ['atr', 'responsavel'] },
    { value: 'nenhum', label: 'nenhum', aliases: ['nada', 'sem'] },
  ],
  defaultGroup: 'pavimento',
  columns: 'local | apto | descrição | tipo | empreiteiro | resp. ATR | observada em | dias | situação | fotos',
  legend: '(dias: da observação até hoje, se aberta, ou até a correção, se resolvida; fotos: do problema + da correção)',
  fieldHint: 'pavimento, empreiteiro, tipo',
};

function terminalityRows(entry: ModuleReportEntry<TerminalityData>, workIndex: number, today: string): WorkRows {
  const { data } = entry;
  const index = indexTerminality(data);
  // Ordem padrão da aba 5 (pavimento, apto, data de observação): é o desempate da lista.
  const rows = [...data.items].sort(compareTerminalityItems(index)).map((item, rank): ReportRow => {
    const floor = floorName(index, item);
    const floorLabel = floor || MISSING_FLOOR;
    const unit = unitName(index, item);
    const place = unit ? `${floorLabel} · ${unit}` : `${floorLabel} · sem apto`;
    const type = terminalityTypeName(index, item);
    const contractor = (item.contractor ?? '').trim();
    const person = personName(index, item);
    const photos = terminalityPhotosOf(index, item.id);
    const open = item.status === 'open';
    const days = spanDays(item.observedOn, open ? today : (item.correctedOn ?? today));
    const note = item.resolutionNote ? `: ${clip(item.resolutionNote, NOTE_CHARS)}` : '';
    const situation = open ? 'aberta' : `resolvida${item.correctedOn ? ` em ${dmy(item.correctedOn)}` : ''}${note}`;
    return {
      workIndex,
      workName: entry.workName,
      rank,
      open,
      observedOn: item.observedOn,
      correctedOn: item.correctedOn,
      days,
      issuePhotos: photos.issue.length,
      correctionPhotos: photos.correction.length,
      fields: { pavimento: floor, apartamento: unit, tipo: type, empreiteiro: contractor, responsavel_atr: person },
      haystack: keyOf(item.description),
      groups: {
        pavimento: { key: keyOf(floorLabel), label: floorLabel, order: index.floors.get(item.floorId)?.orderIndex ?? LAST },
        apartamento: { key: keyOf(place), label: place, order: rank },
        tipo: type
          ? { key: keyOf(type), label: type, order: item.typeId ? (index.types.get(item.typeId)?.orderIndex ?? LAST) : LAST }
          : { key: NONE, label: NO_TERMINALITY_TYPE_LABEL, order: LAST },
        // Grafias equivalentes ("Hidrotec " e "HIDROTEC") somam juntas, como em `summarize` (terminality-view.ts).
        empreiteiro: contractor
          ? { key: keyOf(contractor), label: contractor, order: 0 }
          : { key: NONE, label: NO_CONTRACTOR_LABEL, order: LAST },
        responsavel_atr: person ? { key: keyOf(person), label: person, order: 0 } : { key: NONE, label: NO_ATR_LABEL, order: LAST },
      },
      cells: [
        floorLabel,
        unit || '-',
        clip(item.description, DESCRIPTION_CHARS) || '-',
        type || '-',
        contractor || '-',
        person || '-',
        dmy(item.observedOn),
        String(days),
        situation,
        `${photos.issue.length}+${photos.correction.length}`,
      ],
      brief: `${unit ? `${floorLabel} · ${unit}` : floorLabel} · ${clip(item.description, BRIEF_CHARS)}`,
    };
  });
  return {
    workName: entry.workName,
    rows,
    options: {
      pavimento: data.floors.map(f => f.name),
      apartamento: data.units.map(u => u.name),
      tipo: data.types.map(t => t.name),
      responsavel_atr: data.people.map(p => p.name),
    },
    notes: [],
  };
}

export function terminalityReport(entries: ModuleReportEntry<TerminalityData>[], input: Record<string, unknown>, today: string): string {
  return runReport(
    TERMINALITY,
    entries.map((entry, w) => terminalityRows(entry, w, today)),
    input,
    today,
  );
}

// ─── Segurança do trabalho (aba 6) ──────────────────────────────────────────────

/** O "Apontado por" do histórico importado, o mesmo texto da janela do apontamento (seguranca/item-dialog.tsx). */
const SPREADSHEET_AUTHOR = 'Planilha SST - Controle geral';
const UNKNOWN_AUTHOR = 'TST não identificado';

/** `SafetyData` não traz nomes de pessoas. A despachante pode juntar aos dados da obra `inspectors` (o mesmo
 * campo de `SafetyResponse`, os TSTs com a obra) e/ou `users` ({ id, name }), para a coluna "TST" e o filtro
 * `tst` mostrarem quem lançou, como o "Apontado por" da tela (que procura em usuários e TSTs). */
type SafetyNames = { inspectors?: SafetyInspector[]; users?: { id: string; name: string }[] };

const SAFETY: ModuleDef = {
  lex: {
    title: 'Segurança do trabalho (aba 3.1)',
    one: 'apontamento',
    many: 'apontamentos',
    Many: 'Apontamentos',
    open: 'aberto',
    opens: 'abertos',
    done: 'finalizado',
    dones: 'finalizados',
    all: 'todos',
    others: 'outros',
    observedOne: 'apontado',
    observedMany: 'apontados',
    oldest: 'Mais antigo aberto',
    oldestFirst: 'mais antigos primeiro',
    orderAll: 'abertos primeiro, dos mais antigos; depois os finalizados, da correção mais recente',
    issuePhotos: 'do apontamento',
    noneRegistered: 'nenhum apontamento registrado',
    noWorkData: 'Sem apontamento registrado',
    noneSelected: 'nenhum apontamento',
    noneOpen: 'nenhum apontamento aberto',
    noneDone: 'nenhum apontamento finalizado',
    noDone: 'nenhum finalizado',
    allDone: n => (n === 1 ? 'o único está finalizado' : `os ${n} estão finalizados`),
    allOpen: n => (n === 1 ? 'o único está aberto' : `os ${n} estão abertos`),
    inModule: 'na segurança do trabalho',
  },
  fields: [
    { input: 'tipo', label: 'tipo', plural: 'tipos' },
    { input: 'local', label: 'local', plural: 'locais' },
    { input: 'consequencia', label: 'consequência', plural: 'consequências', multi: true },
    { input: 'probabilidade', label: 'probabilidade', plural: 'probabilidades', multi: true },
    { input: 'tst', label: 'TST', plural: 'TSTs' },
  ],
  groupings: [
    { value: 'tipo', label: 'tipo de apontamento', aliases: [] },
    { value: 'local', label: 'local', aliases: [] },
    { value: 'consequencia', label: 'consequência do risco', aliases: ['risco'] },
    { value: 'probabilidade', label: 'probabilidade do risco', aliases: [] },
    { value: 'mes', label: 'mês do apontamento', aliases: ['mensal', 'meses'] },
    { value: 'tst', label: 'quem lançou (TST)', aliases: ['autor', 'tecnico'] },
    { value: 'nenhum', label: 'nenhum', aliases: ['nada', 'sem'] },
  ],
  defaultGroup: 'tipo',
  columns: 'tipo | risco (consequência · probabilidade) | local | descrição | apontado em | dias | situação | TST | fotos',
  legend:
    '(dias: os "Dias para resolver" da planilha, até hoje se aberto ou até a correção se finalizado; fotos: do apontamento + da correção)',
  fieldHint: 'tipo, local, consequência',
  extra: rows => {
    const open = rows.filter(row => row.open);
    if (!open.length) return undefined;
    const counts = SAFETY_CONSEQUENCES.map(c => [c, open.filter(row => row.consequence === c).length] as const).filter(([, n]) => n);
    return `Abertos por consequência: ${counts.map(([c, n]) => `${c} ${n}`).join(' · ')}`;
  },
};

function safetyRows(entry: ModuleReportEntry<SafetyData>, workIndex: number, today: string): WorkRows {
  const data = entry.data;
  const extra = data as SafetyData & SafetyNames;
  const names = new Map<string, string>();
  for (const person of [...(extra.inspectors ?? []), ...(extra.users ?? [])])
    if (person?.id && person.name?.trim() && !names.has(person.id)) names.set(person.id, person.name.trim());
  const index = indexSafety(data);
  let unnamed = 0;
  // Ordem padrão da aba 6 (o mais recente primeiro, depois a ordem dos tipos): é o desempate da lista.
  const rows = [...data.items].sort(compareSafetyItems(index)).map((item, rank): ReportRow => {
    const type = safetyTypeName(index, item);
    const location = locationLabel(index, item);
    const open = item.status === 'open';
    const fromSheet = item.origin === 'planilha';
    const author = fromSheet ? SPREADSHEET_AUTHOR : (names.get(item.createdBy) ?? '');
    if (!fromSheet && !author) unnamed++;
    const issue = photosOfKind(index, item.id, 'issue').length;
    const correction = photosOfKind(index, item.id, 'correction').length;
    const month = item.observedOn.slice(0, 7);
    const days = safetyDays(item, today);
    const note = item.resolutionNote ? `: ${clip(item.resolutionNote, NOTE_CHARS)}` : '';
    // Reaberto com justificativa (09/12/2026): o aberto diz por que voltou; o finalizado de novo, quantas vezes.
    const reopened = item.reopenReason
      ? open
        ? ` (reaberto${item.reopenedAt ? ` em ${brasiliaDay(item.reopenedAt)}` : ''}: ${clip(item.reopenReason, NOTE_CHARS)})`
        : ` (reaberto ${item.reopenCount ?? 1}x antes)`
      : '';
    const situation = (open ? 'aberto' : `finalizado${item.correctedOn ? ` em ${dmy(item.correctedOn)}` : ''}${note}`) + reopened;
    return {
      workIndex,
      workName: entry.workName,
      rank,
      open,
      observedOn: item.observedOn,
      correctedOn: item.correctedOn,
      days,
      issuePhotos: issue,
      correctionPhotos: correction,
      fields: { tipo: type, local: location, consequencia: item.consequence, probabilidade: item.probability, tst: author },
      // A busca da tela (`filterItems`, safety-view.ts): descrição, local, tipo e "como foi corrigido".
      haystack: keyOf([item.description, item.location, type, item.resolutionNote ?? ''].join(' ')),
      groups: {
        tipo:
          type && item.typeId
            ? { key: item.typeId, label: type, order: index.types.get(item.typeId)?.orderIndex ?? LAST }
            : { key: NONE, label: NO_SAFETY_TYPE_LABEL, order: LAST },
        local: location
          ? { key: locationKey(item.location), label: location, order: 0 }
          : { key: NONE, label: NO_LOCATION_LABEL, order: LAST },
        consequencia: { key: item.consequence, label: item.consequence, order: consequenceRank(item.consequence) },
        probabilidade: { key: item.probability, label: item.probability, order: probabilityRank(item.probability) },
        mes: { key: month, label: monthLabel(month), order: 0 },
        tst: fromSheet
          ? { key: 'planilha', label: `${SPREADSHEET_AUTHOR} (histórico importado)`, order: 0 }
          : author
            ? { key: `p:${item.createdBy}`, label: author, order: 0 }
            : { key: NONE, label: UNKNOWN_AUTHOR, order: LAST },
      },
      cells: [
        type || '-',
        `${item.consequence} · ${item.probability}`,
        location || '-',
        clip(item.description, DESCRIPTION_CHARS) || '-',
        dmy(item.observedOn),
        String(days),
        situation,
        fromSheet ? 'Planilha SST' : author || UNKNOWN_AUTHOR,
        `${issue}+${correction}`,
      ],
      brief: `${type || NO_SAFETY_TYPE_LABEL} · ${location || 'sem local'} · ${item.consequence} · ${clip(item.description, BRIEF_CHARS)}`,
      consequence: item.consequence,
    };
  });
  return {
    workName: entry.workName,
    rows,
    options: {
      tipo: data.types.map(t => t.name),
      consequencia: [...SAFETY_CONSEQUENCES],
      probabilidade: [...SAFETY_PROBABILITIES],
      tst: [...names.values(), SPREADSHEET_AUTHOR],
    },
    notes: unnamed ? [`há lançamentos feitos no sistema sem o nome de quem lançou nos dados; aparecem como "${UNKNOWN_AUTHOR}".`] : [],
  };
}

export function safetyReport(entries: ModuleReportEntry<SafetyData>[], input: Record<string, unknown>, today: string): string {
  return runReport(
    SAFETY,
    entries.map((entry, w) => safetyRows(entry, w, today)),
    input,
    today,
  );
}

// ─── Estoque (aba 2.5) ──────────────────────────────────────────────────────────

/** Relatório do estoque para a Claudia (30/11/2026). Só leitura: a Claudia consulta, não movimenta. A posição
 * vem SEMPRE do Sienge (saldo e custo médio do centro de custo da obra; movimentos dos últimos
 * `STOCK_MOVEMENT_WINDOW_DAYS` dias), pela mesma leitura da tela. Todas as contas vêm de `domain/stock.ts`
 * (`stockLedgerOf`, `stockPosition`, `stockSummary`, `stockAnalysis`), para os números baterem com a aba. O
 * valor é saldo × custo médio do Sienge; insumo sem custo médio fica fora do valor e é contado à parte ("sem
 * preço"). Obra que o Sienge não deixou ler sai com o motivo, sem saldo nenhum.
 *
 * Entradas de nota (07/12/2026, regra 15 do modelo "Entrada de nota"): ao lado do estoque vão as entradas que o
 * almoxarife fez pelo botão "Entrada de nota" da aba 2.5. Elas ficam gravadas no banco do Obra 360 (tabela da
 * migração 0069), não vêm do Sienge, e por isso saem mesmo quando o Sienge não pôde ser lido. Toda consulta traz a
 * linha do resumo dos últimos `STOCK_ENTRY_WINDOW_DAYS` dias, a mesma janela do Dashboard geral
 * (`domain/stock-entry-report.ts`), com as contas de `summarizeStockEntries` (as mesmas da aba 0 e do resumo
 * semanal); o foco `notas` lista cada entrada, com os erros do confronto
 * da divergente e a resposta do Sienge na falha e, desde 09/12/2026 (unidade de movimento), os itens convertidos
 * para a unidade do pedido ("5 un = 25 l"). Sem a migração, a linha diz que a entrada de nota não está
 * disponível e o resto do relatório segue. Dados sem `entries` (carregador sem as entradas, como os testes
 * antigos e o smoke) deixam o relatório exatamente como era.
 *
 * 11/12/2026 (primeiro lançamento real, migração 0075): a situação "Excluída" (a nota de compra foi excluída no
 * Sienge pelo Suprimentos e a exclusão conferida no Obra 360; a chave fica livre para bipar de novo), com quando, quem
 * e o motivo; e, na lançada, os insumos que o Sienge deixou fora do estoque (regra do cadastro do insumo no Sienge:
 * a nota baixou o pedido, mas o insumo não entrou na posição). A linha do resumo conta as duas, e a lançada com
 * insumo fora do estoque passa a pedir atenção em "todas" as obras. */

/** As entradas de nota de uma obra, como o carregador as entrega:
 * - `ok`: as entradas registradas desde `from` (AAAA-MM-DD, Brasília), em qualquer ordem;
 * - `unavailable`: a migração 0069 não foi aplicada (a entrada de nota ainda não existe no banco);
 * - `error`: a leitura falhou agora. O estoque sai mesmo assim. */
export type StockEntriesState =
  { status: 'ok'; from: string; records: StockEntryRecord[] } | { status: 'unavailable' } | { status: 'error' };

/** O que o relatório recebe: os dados e, quando vêm da leitura do servidor, a situação da ligação com o Sienge e
 * as entradas de nota da obra. */
export type StockReportData = StockData & { sienge?: StockSiengeState; entries?: StockEntriesState };

export const STOCK_FOCUSES = ['posicao', 'alertas', 'movimentacoes', 'analises', 'notas'] as const;
export type StockFocus = (typeof STOCK_FOCUSES)[number];
export const STOCK_DEFAULT_DAYS = 30;
/** Os movimentos lidos do Sienge cobrem só esta janela. As entradas de nota são lidas na janela de
 * `STOCK_ENTRY_WINDOW_DAYS` (90 dias, a mesma), que é também o padrão do foco `notas`: são poucas por obra, e
 * "quais notas divergiram?" espera todas as que existem. */
const STOCK_MAX_DAYS = STOCK_MOVEMENT_WINDOW_DAYS;
/** Linhas listadas uma a uma em cada foco; o resto vira "e mais N". */
const STOCK_MAX_ROWS = 60;
const STOCK_MAX_MOVEMENTS = 40;
const STOCK_MAX_LIST = 15;
/** Alertas listados por obra quando a consulta é de todas as obras. */
const STOCK_MAX_ALERTS_PER_WORK = 10;
/** Entradas de nota listadas no foco `notas` de uma obra, erros mostrados por entrada divergente e entradas que
 * pedem atenção mostradas por obra quando a consulta é de todas. */
const STOCK_MAX_ENTRIES = 30;
const STOCK_MAX_ISSUES_PER_ENTRY = 6;
/** Itens convertidos para a unidade do pedido citados por entrada (fora os que já saem nos erros). */
const STOCK_MAX_CONVERSIONS_PER_ENTRY = 6;
/** Insumos fora do estoque citados por entrada lançada (11/12/2026). */
const STOCK_MAX_UNMOVED_PER_ENTRY = 6;
const STOCK_MAX_ATTENTION_PER_WORK = 5;
const STOCK_ENTRY_SITUATIONS = ['todas', 'lancada', 'divergente', 'falha', 'recusada', 'excluida'] as const;

export const STOCK_TOOL_SPEC: AgentToolSpec = {
  name: 'consultar_estoque',
  description:
    'Consulta o estoque (aba 2.5, o almoxarifado) de uma obra. A posição vem sempre do Sienge (saldo e custo médio do centro de custo da obra, lidos no máximo a cada 15 minutos; o relatório diz quando foi lido) e os movimentos são os dos últimos 90 dias. Use quando a pessoa perguntar quanto há de um insumo, o que está acabando ou zerado, o que entrou e saiu, quanto vale o estoque, curva ABC, cobertura em dias, material parado ou as entradas de nota. Traz sempre o resumo (insumos com saldo, abaixo do mínimo, zerados, valor em estoque e quantos estão sem preço), a linha das entradas de nota dos últimos 90 dias e, conforme o "foco": posicao (insumo, saldo e unidade, mínimo, situação, custo médio e valor), alertas (abaixo do mínimo, zerados e com saldo negativo), movimentacoes (as últimas entradas e saídas do Sienge: data, tipo de movimento, quantidade, insumo, documento, fornecedor e valor), analises (quanto entrou e saiu no período, curva ABC, cobertura curta, parados e saídas por tipo de movimento) ou notas (as entradas de nota, uma a uma). O valor é saldo × custo médio do Sienge e ignora insumo sem preço (contado à parte). O mínimo de cada insumo é cadastrado no Obra 360, por obra. Se o Sienge não pôde ser lido (obra sem empreendimento ligado, recurso de estoque não liberado para o usuário de API, outra falha), o relatório traz o motivo e nenhum saldo: repasse o motivo e não estime números. ENTRADAS DE NOTA (desde 07/12/2026): o almoxarife bipa na tela ("Entrada de nota") a chave da NF-e; o Obra 360 traz a nota do Sienge, liga cada item ao pedido de compra do fornecedor na obra (pelo item citado na nota, pelo preço, pela descrição ou, sobrando um de cada lado, os dois), leva a quantidade da nota para a unidade do pedido pela unidade de movimento do cadastro do insumo no Sienge (desde 09/12/2026: o fator de conversão, por exemplo 5 un = 25 l; ao Sienge vai a quantidade convertida) e confronta quantidade, custo unitário, custo total e frete na unidade do pedido; a unidade só trava a linha quando a do pedido não tem fator no cadastro do Sienge ou o cadastro não pôde ser lido; batendo, lança a nota de compra no Sienge, ligada ao pedido, que é baixado; não batendo, nada vai ao Sienge e a pessoa avisa o Suprimentos por e-mail. Se cada insumo da nota lançada entra no estoque quem decide é o Sienge, pelo cadastro do insumo (desde 11/12/2026 o relatório mostra o insumo que ficou fora: "sem entrada no estoque do Sienge"; não é falha do Obra 360, e quem resolve, se o insumo devia entrar no estoque da obra, é o Suprimentos, no Sienge). Cada entrada fica gravada no Obra 360 (não vem do Sienge, e por isso sai mesmo sem a leitura do Sienge) com a situação: Lançada no Sienge, Divergente, Falha no lançamento (o Sienge criou a nota de compra e recusou os itens: excluir lá), Recusada pelo Sienge (nada criado) ou Excluída (desde 11/12/2026: a API do Sienge não exclui nota de compra, então o Suprimentos a exclui primeiro no Sienge e depois alguém que movimenta o estoque confirma no botão "Excluir lançamento" da visão Entradas, com o motivo; o Obra 360 confere que a nota sumiu do Sienge, e a chave da NF-e fica livre para ser bipada de novo; a excluída não conta como lançada nem soma valor). A linha do resumo traz notas lançadas e o valor, as lançadas com insumo fora do estoque, divergentes (a mesma nota avisada várias vezes conta uma; a que divergiu e depois foi lançada conta nas duas), falhas, recusadas, excluídas, a média e o máximo de dias da emissão da nota à entrada e os fornecedores com divergência. O foco notas lista cada entrada: quando foi bipada, NF-e e série, emissão, fornecedor, pedidos de compra, valor e itens, situação, quem bipou, número da nota de compra no Sienge, os erros do confronto (nota × pedido, com os dois valores) da divergente, os itens com a unidade convertida ("na unidade do pedido: 5 un = 25 l"), se o Suprimentos foi avisado, a resposta do Sienge na falha ou na recusa, os insumos sem entrada no estoque do Sienge na lançada e, na excluída, quando, por quem e o motivo; aceita "busca" e "situacao". Se a entrada de nota não estiver disponível no sistema, o relatório diz e o resto vale: diga isso e não estime. Com "todas" as obras, traz o resumo de cada obra (e os alertas, no foco alertas; e as entradas que pedem atenção, no foco notas); o detalhe é de uma obra por vez. Só leitura: você não registra entrada, saída nem ajuste e não lança, não refaz nem exclui nota. A saída é bipada pela pessoa na tela ("Bipar saída"), que a lança no Sienge; a entrada é a nota fiscal, lançada pela pessoa na "Entrada de nota" da tela ou direto no Sienge; o acerto de contagem é lançado no Sienge; parcelas, vencimento, boleto e título da nota são do financeiro, no Sienge.',
  input_schema: {
    type: 'object',
    properties: {
      obra: OBRA_INPUT,
      foco: {
        type: 'string',
        enum: [...STOCK_FOCUSES],
        description:
          'O que detalhar depois do resumo. posicao (padrão): saldo de cada insumo. alertas: só o que pede atenção. movimentacoes: últimas entradas e saídas do Sienge. analises: valores do período, ABC, cobertura, parados e saídas por tipo de movimento. notas: as entradas de nota feitas pela tela, com situação, divergências, resposta do Sienge, insumos fora do estoque e exclusões.',
      },
      busca: {
        type: 'string',
        description:
          'Nome do insumo (ou parte dele, sem acento nem caixa), código do Sienge ou código de barras. Vale para posicao, alertas e movimentacoes. No foco notas: número da NF-e, fornecedor, CNPJ, número do pedido de compra, quem bipou, quem excluiu, o motivo da exclusão ou o insumo da nota.',
      },
      dias: {
        type: 'integer',
        minimum: 1,
        maximum: STOCK_MAX_DAYS,
        description: `Período, em dias corridos até hoje, das movimentações, das análises e das entradas de nota (padrão ${STOCK_DEFAULT_DAYS} nas movimentações e análises e ${STOCK_ENTRY_WINDOW_DAYS} nas entradas de nota; no máximo ${STOCK_MAX_DAYS}, a janela lida).`,
      },
      situacao: {
        type: 'string',
        enum: [...STOCK_ENTRY_SITUATIONS],
        description:
          'Só no foco notas: lista só as entradas desta situação. lancada = Lançada no Sienge; divergente; falha = Falha no lançamento; recusada = Recusada pelo Sienge; excluida = Excluída (a nota de compra foi excluída no Sienge e a exclusão conferida no Obra 360). Padrão: todas.',
      },
    },
    additionalProperties: false,
  },
};

/** Os valores em real saem com espaço comum (o `Intl` usa espaço inseparável). */
const money = (value: number) => formatStockMoney(value).replace(/[\u00a0\u202f]/g, ' ');
const quantity = (value: number, unit: string) => `${formatStockQuantity(value)} ${unit}`.trim();
/** "28/11 14:05", no horário de Brasília. */
function stockMoment(iso: string) {
  const local = new Date(Date.parse(iso) - 3 * 3_600_000).toISOString();
  return `${dm(local.slice(0, 10))} ${local.slice(11, 16)}`;
}
/** O Sienge informa só a data do movimento: sem hora. */
const movementMoment = (move: StockMovement) => (move.source === 'sienge' ? dm(stockDay(move.movedAt)) : stockMoment(move.movedAt));
/** A obra que o Sienge não deixou ler: o motivo, sem saldo. Nulo quando há leitura (ou são dados sem a ligação). */
function stockUnread(sienge: StockSiengeState | undefined): string | null {
  if (!sienge || sienge.status === 'ok') return null;
  return `Sem leitura do Sienge, portanto sem saldo a informar (o Obra 360 não guarda saldo próprio). Motivo: ${stockSiengeMessage(sienge)}`;
}

function parseStockFocus(value: unknown, warnings: string[]): StockFocus {
  const key = nameKey(text(value));
  if (!key) return 'posicao';
  if (/^(posi|saldo)/.test(key)) return 'posicao';
  if (/^(alert|falta|minim)/.test(key)) return 'alertas';
  // "entradas de nota" antes de "entradas", que são as movimentações do Sienge.
  if (/^(nota|nfe?\b|entradas?[ _](de[ _]|da[ _])?nota|diverg|confront|recebiment)/.test(key)) return 'notas';
  if (/^(moviment|entrada|saida|retirad)/.test(key)) return 'movimentacoes';
  if (/^(analis|abc|cobertura|valor)/.test(key)) return 'analises';
  warnings.push(`foco "${text(value)}" não reconhecido; usei posicao.`);
  return 'posicao';
}
function parseStockDays(value: unknown, warnings: string[], fallback = STOCK_DEFAULT_DAYS) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = typeof value === 'number' ? value : Number(text(value));
  if (!Number.isFinite(n) || n < 1) {
    warnings.push(`"dias" (${text(value) || String(value)}) inválido; usei ${fallback}.`);
    return fallback;
  }
  return Math.min(STOCK_MAX_DAYS, Math.floor(n));
}
/** A situação pedida no foco `notas`; nulo = todas. */
function parseEntrySituation(value: unknown, warnings: string[]): StockEntryStatus | null {
  const key = nameKey(text(value));
  if (!key || /^(toda|tudo|all)/.test(key)) return null;
  if (/^(lanc|launch)/.test(key)) return 'launched';
  if (/^diverg/.test(key)) return 'divergent';
  if (/^(falh|fail)/.test(key)) return 'failed';
  if (/^(recus|refus)/.test(key)) return 'refused';
  if (/^(exclu|delet|apag)/.test(key)) return 'excluded';
  warnings.push(`situacao "${text(value)}" não reconhecida; listei todas.`);
  return null;
}

function stockSummaryLine(summary: StockSummary) {
  if (!summary.registered) return 'Resumo: nenhum insumo em estoque nesta obra (nada no Sienge e nenhum mínimo cadastrado).';
  const unpriced = summary.unpriced
    ? `; ${count(summary.unpriced, 'insumo com saldo está sem preço e fica', 'insumos com saldo estão sem preço e ficam')} fora do valor`
    : '';
  return [
    `Resumo: ${count(summary.registered, 'insumo', 'insumos')} na obra`,
    `${summary.withBalance} com saldo`,
    `${summary.low} abaixo do mínimo`,
    `${count(summary.zero, 'zerado', 'zerados')}`,
    `${summary.negative} a conferir (saldo negativo)`,
    `valor em estoque ${money(summary.totalValue)} (saldo × custo médio${unpriced})`,
    `hoje: ${count(summary.todayIn, 'entrada', 'entradas')} e ${count(summary.todayOut, 'saída', 'saídas')}.`,
  ].join(' · ');
}

const ALERT_ORDER = { negative: 0, zero: 1, low: 2, ok: 3 } as const;
function stockAlerts(rows: readonly StockPositionRow[]) {
  return rows.filter(row => row.status !== 'ok').sort((a, b) => ALERT_ORDER[a.status] - ALERT_ORDER[b.status]);
}
function stockAlertLine(row: StockPositionRow) {
  const minimum = row.minQuantity === null ? 'sem mínimo' : `mínimo ${formatStockQuantity(row.minQuantity)}`;
  const missing =
    row.status === 'low' && row.minQuantity !== null
      ? ` | faltam ${quantity(roundQuantity(row.minQuantity - row.balance), row.item.unit)}`
      : '';
  return `- ${clip(row.item.name, DESCRIPTION_CHARS)} | ${STOCK_STATUS_LABEL[row.status]} | saldo ${quantity(row.balance, row.item.unit)} | ${minimum}${missing}`;
}
const more = (hidden: number, one: string, many: string, hint = '') => (hidden > 0 ? [`(e mais ${count(hidden, one, many)}${hint}.)`] : []);

// ─── Entradas de nota (07/12/2026) ──────────────────────────────────────────────

export const STOCK_ENTRY_UNAVAILABLE_TEXT =
  'a entrada de nota ainda não está disponível no sistema (falta aplicar a migração 0069 no banco de dados); o resto do estoque vale.';
const STOCK_ENTRY_ERROR_TEXT = 'não foi possível lê-las agora; o resto do estoque vale. Tente de novo em instantes.';
const STOCK_ENTRY_SUPPLIERS_SHOWN = 8;

const supplierOf = (record: StockEntryRecord) => stockEntrySupplier(record) || 'fornecedor sem nome';
const newestFirst = (a: StockEntryRecord, b: StockEntryRecord) => b.createdAt.localeCompare(a.createdAt);
/** Entradas registradas no período [from, to], pelo dia de Brasília em que foram bipadas. */
const entriesIn = (records: readonly StockEntryRecord[], from: string, to: string) => stockEntriesIn(records, { from, to });

/** "Entradas de nota de 09/09/2026 a 07/12/2026 (90 dias): 3 notas lançadas no Sienge (R$ …) · 1 divergente · …",
 * pelas contas de `summarizeStockEntries`. Fora do `ok`, a frase da indisponibilidade ou da falha. */
function stockEntriesLine(state: StockEntriesState, from: string, today: string): string {
  if (state.status === 'unavailable') return `Entradas de nota: ${STOCK_ENTRY_UNAVAILABLE_TEXT}`;
  if (state.status === 'error') return `Entradas de nota: ${STOCK_ENTRY_ERROR_TEXT}`;
  const start = from < state.from ? state.from : from;
  const head = `Entradas de nota de ${dmy(start)} a ${dmy(today)} (${count(daysBetween(start, today) + 1, 'dia', 'dias')})`;
  const records = entriesIn(state.records, start, today);
  if (!records.length) return `${head}: nenhuma entrada de nota registrada no período.`;
  const summary = summarizeStockEntries(records);
  const sending = records.filter(record => record.status === 'sending').length;
  const parts = [
    `${count(summary.launched, 'nota lançada', 'notas lançadas')} no Sienge (${money(summary.launchedValue)})`,
    ...(summary.unstocked
      ? [`${count(summary.unstocked, 'lançada', 'lançadas')} com insumo fora do estoque do Sienge (regra do cadastro do insumo)`]
      : []),
    count(summary.divergent, 'divergente', 'divergentes'),
    count(summary.failed, 'falha no lançamento', 'falhas no lançamento'),
    ...(summary.refused ? [count(summary.refused, 'recusada pelo Sienge', 'recusadas pelo Sienge')] : []),
    ...(summary.excluded ? [`${count(summary.excluded, 'excluída', 'excluídas')} (nota de compra excluída no Sienge)`] : []),
    ...(sending ? [`${count(sending, 'em lançamento ou interrompida', 'em lançamento ou interrompidas')} (conferir no Sienge)`] : []),
    ...(summary.averageDays !== null
      ? [
          `da emissão à entrada: média de ${decimal(summary.averageDays)} ${summary.averageDays === 1 ? 'dia' : 'dias'} (máximo ${count(summary.maxDays ?? 0, 'dia', 'dias')})`,
        ]
      : []),
  ];
  if (summary.bySupplier.length) {
    const shown = summary.bySupplier
      .slice(0, STOCK_ENTRY_SUPPLIERS_SHOWN)
      .map(row => `${clip(row.supplier, BRIEF_CHARS)} (${row.divergent})`);
    const rest = summary.bySupplier.length - shown.length;
    parts.push(`fornecedores com divergência: ${shown.join('; ')}${rest > 0 ? `; e mais ${rest}` : ''}`);
  }
  if (summary.lastAt) parts.push(`última em ${stockMoment(summary.lastAt)}`);
  return `${head}: ${parts.join(' · ')}.`;
}

/** A situação de uma entrada, com o que a pessoa precisa saber para agir. `later`: a mesma nota lançada depois
 * (só para a divergente). */
function stockEntrySituation(record: StockEntryRecord, later: StockEntryRecord | undefined): string {
  const label = STOCK_ENTRY_STATUS_LABEL[record.status];
  const sequential = record.invoiceSequential;
  switch (record.status) {
    case 'launched':
      return `${label}${sequential ? ` (nota de compra ${sequential})` : ''}`;
    case 'failed':
      return sequential
        ? `${label} (o Sienge criou a nota de compra ${sequential} e recusou os itens: o Suprimentos exclui a nota no Sienge antes de bipar de novo)`
        : `${label} (o Sienge não confirmou: conferir no Sienge se a nota de compra foi criada antes de bipar de novo)`;
    case 'refused':
      return `${label} (nada foi criado no Sienge nem entrou no estoque)`;
    case 'sending':
      return `${label} (em andamento ou interrompido: conferir no Sienge antes de bipar de novo)`;
    case 'divergent': {
      const notice = record.notifiedAt ? `Suprimentos avisado em ${stockMoment(record.notifiedAt)}` : 'Suprimentos não avisado';
      const after = later ? `; a nota foi lançada depois, em ${stockMoment(later.createdAt)}` : '';
      return `${label} (${count(record.failing, 'item com erro', 'itens com erro')}; ${notice}${after})`;
    }
    case 'excluded':
      return `${label} (${sequential ? `a nota de compra ${sequential} foi excluída no Sienge` : 'a nota de compra foi excluída no Sienge'}; a chave da NF-e ficou livre para bipar de novo)`;
  }
}

/** Os insumos da lançada que o Sienge deixou fora do estoque (11/12/2026), pela descrição do pedido; vazio nas
 * demais situações, quando tudo entrou ou quando não foi conferido. */
function stockEntryUnmoved(record: StockEntryRecord): string[] {
  return record.status === 'launched' ? unmovedLinesOf(record).map(line => line.description) : [];
}

/** Uma entrada em uma linha, mais as linhas dos erros (divergente) ou da resposta do Sienge (falha e recusa) e, desde
 * 09/12/2026, a linha dos itens convertidos para a unidade do pedido ("5 un = 25 l", `entryLineConversion`). O erro
 * de um item convertido já leva a conversão; a linha dos convertidos cita só os demais. A entrada gravada antes de
 * 09/12 não tem a conversão e sai como antes. Desde 11/12/2026, a lançada com insumo fora do estoque ganha a linha
 * "sem entrada no estoque do Sienge" e a excluída, a linha de quando, por quem e por quê. */
function stockEntryLines(record: StockEntryRecord, later: StockEntryRecord | undefined, indent = ''): string[] {
  const orders = record.purchaseOrderIds.length ? record.purchaseOrderIds.map(id => `PP ${id}`).join(', ') : 'sem pedido';
  const issued = record.issueDate ? `, emitida em ${dmy(record.issueDate)}` : '';
  const lines = [
    `${indent}- ${stockMoment(record.createdAt)} | NF-e ${record.nfeNumber} série ${record.nfeSeries}${issued} | ${clip(supplierOf(record), BRIEF_CHARS)} | ${orders} | ${money(record.total)} (${count(record.lines.length, 'item', 'itens')}) | ${stockEntrySituation(record, later)} | ${clip(record.createdByName || 'pessoa fora do cadastro', NOTE_CHARS)}`,
  ];
  if (record.status === 'divergent') {
    const issues = record.lines.flatMap(line =>
      line.issues.map(issue => {
        const order =
          line.purchaseOrderId !== null && line.itemNumber !== null ? ` → PP ${line.purchaseOrderId}, item ${line.itemNumber}` : '';
        const conversion = entryLineConversion(line);
        const converted = conversion ? ` (na unidade do pedido: ${conversion})` : '';
        return `${indent}  - item ${line.index} da nota (${clip(line.description, BRIEF_CHARS)})${order}${converted}: ${clip(issue.message, 240)}`;
      }),
    );
    lines.push(...issues.slice(0, STOCK_MAX_ISSUES_PER_ENTRY));
    lines.push(
      ...more(issues.length - STOCK_MAX_ISSUES_PER_ENTRY, 'erro', 'erros', ' na tela da entrada').map(line => `${indent}  ${line}`),
    );
  } else if ((record.status === 'failed' || record.status === 'refused') && record.error.trim())
    lines.push(`${indent}  - resposta do Sienge: ${clip(record.error, 300)}`);
  const unmoved = stockEntryUnmoved(record);
  if (unmoved.length) {
    const shown = unmoved.slice(0, STOCK_MAX_UNMOVED_PER_ENTRY).map(description => clip(description, BRIEF_CHARS));
    const rest = unmoved.length - shown.length;
    lines.push(
      `${indent}  - sem entrada no estoque do Sienge: ${shown.join('; ')}${rest > 0 ? `; e mais ${count(rest, 'insumo', 'insumos')}` : ''}`,
    );
  }
  if (record.status === 'excluded') {
    const when = record.excludedAt ? ` em ${stockMoment(record.excludedAt)}` : '';
    const who = record.excludedByName.trim() ? ` por ${clip(record.excludedByName, NOTE_CHARS)}` : '';
    const why = record.exclusionReason.trim() ? `: ${clip(record.exclusionReason, 240)}` : '';
    lines.push(`${indent}  - excluída${when}${who}${why}`);
  }
  const converted = record.lines
    .filter(line => !(record.status === 'divergent' && line.issues.length))
    .map(line => ({ line, conversion: entryLineConversion(line) }))
    .filter(entry => entry.conversion);
  if (converted.length) {
    const shown = converted
      .slice(0, STOCK_MAX_CONVERSIONS_PER_ENTRY)
      .map(({ line, conversion }) => `item ${line.index} (${clip(line.description, 40)}): ${conversion}`);
    const rest = converted.length - shown.length;
    lines.push(`${indent}  - na unidade do pedido: ${shown.join('; ')}${rest > 0 ? `; e mais ${count(rest, 'item', 'itens')}` : ''}`);
  }
  return lines;
}

/** Para cada divergente, a mesma nota lançada depois dela, se houve. */
function launchedLater(records: readonly StockEntryRecord[]): Map<StockEntryRecord, StockEntryRecord> {
  const launched = records.filter(record => record.status === 'launched');
  const out = new Map<StockEntryRecord, StockEntryRecord>();
  for (const record of records) {
    if (record.status !== 'divergent') continue;
    const after = launched
      .filter(other => other.nfeKey === record.nfeKey && other.createdAt >= record.createdAt)
      .sort(newestFirst)
      .at(-1);
    if (after) out.set(record, after);
  }
  return out;
}

/** O que pede atenção numa obra: falha no lançamento, lançamento em andamento ou interrompido, a lançada com insumo
 * fora do estoque do Sienge (11/12/2026) e a divergente mais recente de cada nota que ainda não foi lançada. A mais
 * recente primeiro. */
function stockEntriesAttention(records: readonly StockEntryRecord[]): StockEntryRecord[] {
  const launchedKeys = new Set(records.filter(record => record.status === 'launched').map(record => record.nfeKey));
  const seen = new Set<string>();
  return [...records].sort(newestFirst).filter(record => {
    if (record.status === 'failed' || record.status === 'sending') return true;
    if (stockEntryUnmoved(record).length) return true;
    if (record.status !== 'divergent' || launchedKeys.has(record.nfeKey) || seen.has(record.nfeKey)) return false;
    seen.add(record.nfeKey);
    return true;
  });
}

/** Texto em que a `busca` do foco `notas` procura: número e chave da nota, fornecedor e CNPJ, pedidos, quem
 * bipou, nota de compra no Sienge, os insumos da nota e do pedido e, na excluída, quem excluiu e o motivo. */
const entrySearchText = (record: StockEntryRecord) =>
  stockKey(
    [
      record.nfeNumber,
      record.nfeKey,
      record.supplierName,
      record.supplierCnpj,
      formatCnpj(record.supplierCnpj),
      ...record.purchaseOrderIds.map(id => `pp ${id}`),
      record.createdByName,
      record.invoiceSequential ?? '',
      ...record.lines.map(line => `${line.description} ${line.orderDescription}`),
      record.excludedByName,
      record.exclusionReason,
    ].join(' '),
  );

/** O foco `notas` de uma obra: a linha do período e as entradas, a mais recente primeiro. */
function stockEntriesFocus(
  state: StockEntriesState | undefined,
  options: { days: number; search: string; situation: StockEntryStatus | null },
  today: string,
): string[] {
  if (!state) return ['Entradas de nota: esta consulta não trouxe as entradas de nota.'];
  const from = addStockDays(today, -(options.days - 1));
  const lines = [stockEntriesLine(state, from, today)];
  if (state.status !== 'ok') return lines;
  const start = from < state.from ? state.from : from;
  const inPeriod = entriesIn(state.records, start, today);
  const tokens = stockKey(options.search).split(/\s+/).filter(Boolean);
  const listed = inPeriod
    .filter(record => (options.situation ? record.status === options.situation : true))
    .filter(record => {
      if (!tokens.length) return true;
      const haystack = entrySearchText(record);
      return tokens.every(token => haystack.includes(token));
    })
    .sort(newestFirst);
  const filters = [
    options.situation ? `situação "${STOCK_ENTRY_STATUS_LABEL[options.situation]}"` : '',
    tokens.length ? `com "${options.search}"` : '',
  ].filter(Boolean);
  const filtered = filters.length ? ` (${filters.join(', ')})` : '';
  if (!inPeriod.length) return lines;
  if (!listed.length) {
    lines.push(`Nenhuma entrada de nota${filtered} no período.`);
    return lines;
  }
  lines.push(
    `Entradas${filtered}: ${listed.length}, a mais recente primeiro. Colunas: bipada em | nota | fornecedor | pedidos | valor (itens) | situação | quem bipou. Embaixo da divergente, os erros do confronto (nota × pedido); embaixo da falha e da recusada, a resposta do Sienge; embaixo da lançada, quando houve, os insumos "sem entrada no estoque do Sienge" (o Sienge lançou a nota e baixou o pedido, mas não deu entrada desses insumos no estoque: regra do cadastro do insumo no Sienge, que o Suprimentos confere); embaixo da excluída, quando, por quem e o motivo; e, quando houve, os itens com a unidade convertida ("na unidade do pedido: 5 un = 25 l" = a quantidade da nota na unidade de movimento escolhida e a mesma quantidade na unidade do pedido, a que vai ao Sienge).`,
  );
  const later = launchedLater(state.records);
  for (const record of listed.slice(0, STOCK_MAX_ENTRIES)) lines.push(...stockEntryLines(record, later.get(record)));
  lines.push(...more(listed.length - STOCK_MAX_ENTRIES, 'entrada', 'entradas', '; use "busca", "situacao" ou reduza "dias"'));
  return lines;
}

/** O relatório de uma obra: resumo e o foco pedido. `input`: `foco`, `busca`, `dias` e `situacao` (a obra já foi
 * resolvida). As entradas de nota não dependem do Sienge: saem também quando a posição não pôde ser lida. */
export function stockReport(data: StockReportData, input: Record<string, unknown>, today: string): string {
  const warnings: string[] = [];
  const focus = parseStockFocus(input.foco, warnings);
  const days = parseStockDays(input.dias, warnings, focus === 'notas' ? STOCK_ENTRY_WINDOW_DAYS : STOCK_DEFAULT_DAYS);
  const situation = focus === 'notas' ? parseEntrySituation(input.situacao, warnings) : null;
  const search = text(input.busca);
  const entriesFocus = () => stockEntriesFocus(data.entries, { days, search, situation }, today);
  const entriesSummary = () => (data.entries ? [stockEntriesLine(data.entries, stockEntryWindow(today).from, today)] : []);
  const unread = stockUnread(data.sienge);
  if (unread) {
    const lines = [`Estoque (aba 2.5) · hoje ${dmy(today)}`, unread];
    if (focus === 'notas') {
      if (warnings.length) lines.push(`Avisos: ${warnings.join(' ')}`);
      lines.push(...entriesFocus());
    } else lines.push(...entriesSummary());
    return lines.join('\n');
  }
  const ledger = stockLedgerOf(data);
  const position = stockPosition(data, ledger);
  const summary = stockSummary(position, data.movements, today);
  const read = data.sienge?.status === 'ok' ? data.sienge : null;
  const lines = [
    `Estoque (aba 2.5) · hoje ${dmy(today)}${read ? ` · posição lida do Sienge em ${stockMoment(read.readAt)} (centro de custo ${read.costCenterId})` : ''}`,
    stockSummaryLine(summary),
  ];
  if (read?.movementsError)
    lines.push(`Aviso: os movimentos não foram lidos (${read.movementsError}); entradas, saídas, cobertura e parados ficam sem dado.`);
  if (warnings.length) lines.push(`Avisos: ${warnings.join(' ')}`);
  if (focus === 'notas') return [...lines, ...entriesFocus()].join('\n');
  lines.push(...entriesSummary());
  if (!summary.registered && !data.movements.length) return lines.join('\n');

  // Busca: todas as palavras no nome, ou um trecho do código do Sienge ou de um código de barras.
  const tokens = stockKey(search).split(' ').filter(Boolean);
  const codesOf = new Map<string, string[]>();
  for (const code of data.codes) codesOf.set(code.itemId, [...(codesOf.get(code.itemId) ?? []), stockKey(code.code)]);
  const matches = (item: StockItem) => {
    if (!tokens.length) return true;
    const name = stockKey(item.name);
    if (tokens.every(token => name.includes(token))) return true;
    const needle = tokens.join('');
    return [stockKey(item.siengeCode ?? ''), ...(codesOf.get(item.id) ?? [])].some(code => !!code && code.includes(needle));
  };
  const searched = tokens.length ? ` com "${search}"` : '';
  const from = addStockDays(today, -(days - 1));
  const period = `${dmy(from)} a ${dmy(today)} (${count(days, 'dia', 'dias')})`;

  if (focus === 'posicao') {
    const rows = position.filter(row => matches(row.item));
    if (!rows.length) lines.push(`Nenhum insumo${searched} no estoque desta obra.`);
    else {
      lines.push(
        `Posição${searched} (${count(rows.length, 'insumo', 'insumos')}, em ordem alfabética). Colunas: insumo | saldo | mínimo | situação | custo médio | valor`,
      );
      for (const row of rows.slice(0, STOCK_MAX_ROWS))
        lines.push(
          [
            `- ${clip(row.item.name, DESCRIPTION_CHARS)}`,
            quantity(row.balance, row.item.unit),
            row.minQuantity === null ? 'sem mínimo' : `mínimo ${formatStockQuantity(row.minQuantity)}`,
            STOCK_STATUS_LABEL[row.status],
            row.averagePrice === null ? 'sem preço' : `custo médio ${money(row.averagePrice)}`,
            row.value === null ? 'sem valor' : money(row.value),
          ].join(' | '),
        );
      lines.push(...more(rows.length - STOCK_MAX_ROWS, 'insumo', 'insumos', '; use "busca" para achar um insumo'));
    }
  } else if (focus === 'alertas') {
    const rows = stockAlerts(position).filter(row => matches(row.item));
    if (!rows.length) lines.push(`Nenhum insumo${searched} em alerta: nada abaixo do mínimo, zerado ou com saldo negativo.`);
    else {
      lines.push(
        `Alertas${searched} (${rows.length}): a conferir primeiro, depois zerados e abaixo do mínimo. Colunas: insumo | situação | saldo | mínimo`,
      );
      for (const row of rows.slice(0, STOCK_MAX_ROWS)) lines.push(stockAlertLine(row));
      lines.push(...more(rows.length - STOCK_MAX_ROWS, 'insumo', 'insumos'));
    }
  } else if (focus === 'movimentacoes') {
    const items = new Map(data.items.map(item => [item.id, item]));
    const moves = data.movements
      .filter(move => {
        const day = stockDay(move.movedAt);
        const item = items.get(move.itemId);
        return day >= from && day <= today && (item ? matches(item) : !tokens.length);
      })
      .sort((a, b) => b.movedAt.localeCompare(a.movedAt) || b.createdAt.localeCompare(a.createdAt));
    if (!moves.length) lines.push(`Nenhuma movimentação${searched} de ${period}.`);
    else {
      lines.push(
        `Movimentações${searched} de ${period}: ${moves.length}, a mais recente primeiro. Colunas: quando | tipo | quantidade | insumo | detalhes (tipo de movimento, documento e fornecedor, detalhe do insumo, valor)`,
      );
      for (const move of moves.slice(0, STOCK_MAX_MOVEMENTS)) {
        const item = items.get(move.itemId);
        const unit = item?.unit ?? '';
        const value = ledger.valueOf.get(move.id);
        const kind = move.kind === 'in' ? 'Entrada' : move.kind === 'out' ? 'Saída' : 'Ajuste de contagem';
        const amount =
          move.kind === 'adjust' ? `${move.quantity > 0 ? '+' : ''}${quantity(move.quantity, unit)}` : quantity(move.quantity, unit);
        const details = [
          move.source === 'sienge'
            ? move.typeLabel
              ? `tipo: ${clip(move.typeLabel, NOTE_CHARS)}`
              : ''
            : move.kind === 'out'
              ? `retirou: ${move.contractor ? clip(move.contractor, NOTE_CHARS) : 'não informado'}`
              : '',
          move.document ? `nota/fornecedor: ${clip(move.document, NOTE_CHARS)}` : '',
          move.note ? `obs.: ${clip(move.note, NOTE_CHARS)}` : '',
          value === null || value === undefined ? 'sem preço' : money(value),
        ].filter(Boolean);
        lines.push(
          `- ${movementMoment(move)} | ${kind} | ${amount} | ${item ? clip(item.name, DESCRIPTION_CHARS) : 'insumo fora do cadastro'} | ${details.join(' · ')}`,
        );
      }
      lines.push(...more(moves.length - STOCK_MAX_MOVEMENTS, 'movimentação', 'movimentações', '; reduza "dias" ou use "busca"'));
    }
  } else {
    const analysis = stockAnalysis(data, { from, to: today }, today);
    if (tokens.length) lines.push('Aviso: "busca" não recorta as análises; elas são da obra inteira.');
    lines.push(
      `Análises de ${period}. Valor em estoque = saldo × custo médio; entradas e saídas pelo valor de cada movimento; movimentação e insumo sem preço não entram.`,
      `- Entrou no período: ${money(analysis.inValue)} · saiu: ${money(analysis.outValue)}.`,
    );
    const abc = analysis.abc.filter(group => group.items.length);
    if (abc.length) {
      lines.push('- Curva ABC do valor em estoque hoje:');
      for (const group of abc) {
        const names = group.items.slice(0, STOCK_MAX_LIST).map(item => clip(item.name, BRIEF_CHARS));
        const rest = group.items.length - names.length;
        lines.push(
          `  - Classe ${group.klass}: ${count(group.items.length, 'insumo', 'insumos')}, ${money(group.value)} (${Math.round(group.share * 100)}% do valor): ${names.join('; ')}${rest > 0 ? `; e mais ${rest}` : ''}`,
        );
      }
    } else lines.push('- Curva ABC: nenhum insumo com valor em estoque.');
    if (analysis.byCategory.length)
      lines.push(
        `- Valor por categoria: ${analysis.byCategory
          .slice(0, STOCK_MAX_LIST)
          .map(c => `${c.category || STOCK_NO_CATEGORY} ${money(c.value)} (${count(c.items, 'insumo', 'insumos')})`)
          .join('; ')}.`,
      );
    const short = analysis.coverage.filter(c => c.status !== 'ok');
    if (short.length) {
      lines.push(
        `- Cobertura curta (acaba em menos de ${STOCK_SHORT_COVERAGE_DAYS} dias no ritmo de saída do período, ou já zerou): ${short.length}`,
      );
      for (const c of short.slice(0, STOCK_MAX_LIST))
        lines.push(
          `  - ${clip(c.item.name, BRIEF_CHARS)} | saldo ${quantity(c.balance, c.item.unit)} | sai ${quantity(c.dailyUse, c.item.unit)} por dia | ${c.days === null ? 'sem saldo' : `dá para ${count(c.days, 'dia', 'dias')}`}`,
        );
      lines.push(...more(short.length - STOCK_MAX_LIST, 'insumo', 'insumos').map(line => `  ${line}`));
    } else
      lines.push(
        analysis.coverage.length
          ? `- Cobertura: nenhum insumo com saída no período acaba em menos de ${STOCK_SHORT_COVERAGE_DAYS} dias.`
          : '- Cobertura: nenhuma saída no período para medir o ritmo.',
      );
    const idle = analysis.flags.filter(flag => flag.kind === 'idle').sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    if (idle.length) {
      lines.push(
        `- Parados (com saldo e sem saída há mais de ${STOCK_IDLE_DAYS} dias): ${count(analysis.idleCount, 'insumo', 'insumos')}, ${money(analysis.idleValue)}`,
      );
      for (const flag of idle.slice(0, STOCK_MAX_LIST))
        lines.push(
          `  - ${clip(flag.item.name, BRIEF_CHARS)} | ${flag.atLeast ? 'mais de ' : ''}${flag.days} dias | ${flag.value === undefined ? 'sem preço' : money(flag.value)}`,
        );
      lines.push(...more(idle.length - STOCK_MAX_LIST, 'insumo', 'insumos').map(line => `  ${line}`));
    } else lines.push(`- Parados: nenhum insumo com saldo sem saída há mais de ${STOCK_IDLE_DAYS} dias.`);
    const unpriced = analysis.flags.filter(flag => flag.kind === 'unpriced');
    if (unpriced.length)
      lines.push(
        `- Sem preço (com saldo, fora do valor): ${unpriced
          .slice(0, STOCK_MAX_LIST)
          .map(flag => clip(flag.item.name, BRIEF_CHARS))
          .join('; ')}${unpriced.length > STOCK_MAX_LIST ? `; e mais ${unpriced.length - STOCK_MAX_LIST}` : ''}.`,
      );
    if (analysis.takers.length) {
      const byType = analysis.takersByType;
      lines.push(
        byType ? '- Saídas do período por tipo de movimento do Sienge:' : '- Quem mais retirou no período (valor pelo custo médio):',
      );
      for (const taker of analysis.takers.slice(0, STOCK_MAX_LIST))
        lines.push(
          `  - ${taker.contractor ? clip(taker.contractor, BRIEF_CHARS) : byType ? 'Sem tipo informado' : 'Sem empreiteiro informado'} | ${money(taker.value)} | ${count(taker.movements, 'saída', 'saídas')}`,
        );
      lines.push(
        ...more(analysis.takers.length - STOCK_MAX_LIST, byType ? 'tipo' : 'empreiteiro', byType ? 'tipos' : 'empreiteiros').map(
          line => `  ${line}`,
        ),
      );
    } else lines.push('- Retiradas: nenhuma saída no período.');
  }
  return lines.join('\n');
}

/** Para a despachante: uma obra = `stockReport`; "todas" = o resumo de cada obra, com a linha das entradas de nota
 * (e os alertas, no foco alertas). No foco `notas`, só as entradas: a linha do período de cada obra e as que pedem
 * atenção (falha, lançamento interrompido, lançada com insumo fora do estoque e divergente ainda não lançada). */
export function stockModuleReport(entries: ModuleReportEntry<StockReportData>[], input: Record<string, unknown>, today: string): string {
  if (entries.length === 1) return stockReport(entries[0].data, input, today);
  const focus = parseStockFocus(input.foco, []);
  const lines = [`Estoque (aba 2.5) · ${count(entries.length, 'obra', 'obras')} · hoje ${dmy(today)}`];
  if (focus === 'notas') {
    const days = parseStockDays(input.dias, [], STOCK_ENTRY_WINDOW_DAYS);
    const from = addStockDays(today, -(days - 1));
    for (const entry of entries) {
      const state = entry.data.entries;
      if (!state) {
        lines.push(`${entry.workName}. Entradas de nota: esta consulta não trouxe as entradas de nota.`);
        continue;
      }
      lines.push(`${entry.workName}. ${stockEntriesLine(state, from, today)}`);
      if (state.status !== 'ok') continue;
      const start = from < state.from ? state.from : from;
      const attention = stockEntriesAttention(entriesIn(state.records, start, today));
      const later = launchedLater(state.records);
      for (const record of attention.slice(0, STOCK_MAX_ATTENTION_PER_WORK))
        lines.push(...stockEntryLines(record, later.get(record), '  '));
      lines.push(...more(attention.length - STOCK_MAX_ATTENTION_PER_WORK, 'entrada', 'entradas').map(line => `  ${line}`));
    }
    lines.push(
      'Com todas as obras saem a linha das entradas de nota de cada uma e as que pedem atenção (falha no lançamento, lançamento interrompido, lançada com insumo fora do estoque do Sienge e divergente ainda não lançada); para a lista completa, consulte uma obra por vez.',
    );
    return lines.join('\n');
  }
  const windowFrom = stockEntryWindow(today).from;
  for (const entry of entries) {
    const unread = stockUnread(entry.data.sienge);
    const entriesLine = entry.data.entries ? [`  ${stockEntriesLine(entry.data.entries, windowFrom, today)}`] : [];
    if (unread) {
      lines.push(`${entry.workName}. ${unread}`, ...entriesLine);
      continue;
    }
    const position = stockPosition(entry.data);
    lines.push(`${entry.workName}. ${stockSummaryLine(stockSummary(position, entry.data.movements, today))}`);
    if (focus === 'alertas') {
      const alerts = stockAlerts(position);
      for (const row of alerts.slice(0, STOCK_MAX_ALERTS_PER_WORK)) lines.push(`  ${stockAlertLine(row)}`);
      lines.push(...more(alerts.length - STOCK_MAX_ALERTS_PER_WORK, 'insumo', 'insumos').map(line => `  ${line}`));
    }
    lines.push(...entriesLine);
  }
  lines.push(
    focus === 'alertas'
      ? 'Para a lista completa de uma obra, consulte a obra sozinha.'
      : 'Com todas as obras sai só o resumo de cada uma (e os alertas, com foco "alertas"; e as entradas de nota que pedem atenção, com foco "notas"); para posição, movimentações, análises ou a lista das entradas de nota, consulte uma obra por vez.',
  );
  return lines.join('\n');
}
