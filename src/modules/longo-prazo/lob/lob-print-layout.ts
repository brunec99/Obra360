/** Folha do botão "Imprimir" da Linha de Balanço (03/12/2026, pedido do usuário: "gere também uma
 * funcionalidade de imprimir linha de balanço"). Modelo aprovado pelo usuário em 03/12/2026
 * (https://claude.ai/artifact/RxkG9XYRWY56hYEkciPXBg), com as 12 regras numeradas que os comentários citam.
 *
 * Funções puras: a folha (`lob-print.tsx`) só desenha o que sai daqui. O papel e as medidas são os da
 * impressão do médio prazo (A3 deitada, `print-layout.ts`), e as alturas das faixas são fixas, então a
 * altura de cada local é uma conta, não uma medição.
 *
 * Marcos (16/12/2026, pedido da Giovanna, regras 17 a 19 do modelo): saem como na tela. O marco num local é um
 * losango no fim do dia dele, no meio da linha, sem repartir a linha em faixas; o da obra inteira é uma linha
 * tracejada por todos os locais da folha, com o nome numa faixa estreita logo abaixo da régua. Passou do prazo:
 * vermelho, com "+N d.u.". */
import {
  activityEnd,
  activityFinish,
  baselineEntryFinish,
  deadlineDelay,
  formatMonths,
  isLate,
  isMilestone,
  type LobActivity,
  type LobBaseline,
  type LobCalendar,
  type LobData,
  type LobId,
  type LobLocal,
  type LobService,
  type LocalDate,
} from '@/domain/lob';
import { addDays, daysBetween } from '@/domain/long-term-plan';
import { SHEET_H, SHEET_W } from '@/modules/medio-prazo/print-layout';
import { TODAY_REACH_DAYS, WHOLE_WORK_NAME, assignLanes, orderedLocals } from './lob-model';

export { PRINT_MARGIN_MM, PRINT_PAPER, SHEET_H, SHEET_W, mixWhite } from '@/modules/medio-prazo/print-layout';

// ─── Medidas da folha (px a 96 ppp) ─────────────────────────────────────────────

export const BAND_H = 56;
export const CARDS_H = 50;
export const META_H = 16;
export const FOOT_H = 18;
export const GAP = 6;
/** Quadro de pacotes à direita (regra 10) e o vão até o gráfico. */
export const PACKAGES_W = 300;
export const BODY_GAP = 10;
/** Coluna dos nomes dos locais e as duas faixas da régua (anos em cima, meses ou trimestres embaixo). */
export const LABEL_W = 96;
export const HEAD_H = 40;
/** Folga à direita do gráfico, para o último bloco não encostar na borda. */
export const CHART_PAD_RIGHT = 8;
export const BODY_H = SHEET_H - BAND_H - CARDS_H - META_H - FOOT_H - 4 * GAP;
export const CHART_W = SHEET_W - PACKAGES_W - BODY_GAP;
/** Largura do tempo, dentro da borda (1 px de cada lado). */
export const PLOT_W = CHART_W - 2 - LABEL_W - CHART_PAD_RIGHT;
/** Altura dos locais, dentro da borda e abaixo da régua. */
export const ROWS_H = BODY_H - 2 - HEAD_H;
/** Regra 5: até 40 locais numa folha; acima disso, a próxima folha repete cabeçalho e régua. */
export const LOCALS_PER_SHEET = 40;
/** Altura máxima de um local: com poucos locais, o bloco não vira um painel. */
export const ROW_MAX_H = 64;
/** Regra 3: acima de 30 meses, a régua passa a trimestres. */
export const QUARTERS_AFTER_MONTHS = 30;
/** Regra 6: o nome do serviço entra no bloco a partir de 7 letras (≈ 5,2 px por letra a 8,5 px, negrito). */
export const LABEL_MIN_CHARS = 7;
const CHAR_W = 5.2;
/** Faixa dos marcos da obra inteira, abaixo da régua (só quando há algum no período), e a meia diagonal do
 * losango do marco num local. */
export const MILESTONE_STRIP_H = 16;
export const MILESTONE_R = 4.5;

// ─── Período e régua ────────────────────────────────────────────────────────────

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const firstOfMonth = (date: LocalDate) => `${date.slice(0, 7)}-01`;
function lastOfMonth(date: LocalDate): LocalDate {
  const y = Number(date.slice(0, 4)),
    m = Number(date.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
const nextMonth = (date: LocalDate) => addDays(lastOfMonth(date), 1);
/** "02/2026". */
export const monthYear = (date: LocalDate) => `${date.slice(5, 7)}/${date.slice(0, 4)}`;

export interface PrintWindow {
  /** Primeiro dia (inclusivo) e o último (inclusivo). */
  start: LocalDate;
  end: LocalDate;
}

/** Regra 3: o período do filtro da tela; sem filtro (obra inteira), do mês do primeiro início ao fim do mês
 * do último término entre os blocos à vista e a linha de base deles. Como na tela, hoje entra quando está a
 * até 120 dias do começo ou do fim (a linha "Hoje" e as últimas medições aparecem). Sem bloco nenhum, o mês
 * de hoje. */
export function printWindow(
  blocks: { start: LocalDate; finish: LocalDate }[],
  range: { start: LocalDate; end: LocalDate } | undefined,
  today: LocalDate,
): PrintWindow {
  if (range) return { start: range.start, end: range.end < range.start ? range.start : range.end };
  if (!blocks.length) return { start: firstOfMonth(today), end: lastOfMonth(today) };
  let start = blocks[0].start,
    end = blocks[0].finish;
  for (const b of blocks) {
    if (b.start < start) start = b.start;
    if (b.finish > end) end = b.finish;
  }
  if (Math.abs(daysBetween(start, today)) <= TODAY_REACH_DAYS || Math.abs(daysBetween(end, today)) <= TODAY_REACH_DAYS) {
    if (today < start) start = today;
    if (today > end) end = today;
  }
  return { start: firstOfMonth(start), end: lastOfMonth(end) };
}

export interface RulerCell {
  label: string;
  x: number;
  width: number;
}
export interface PrintRuler {
  /** Pixels por dia corrido. */
  px: number;
  scale: 'month' | 'quarter';
  top: RulerCell[];
  bottom: RulerCell[];
  /** Linhas da grade: fortes na virada do ano, leves nos meses (ou trimestres). */
  lines: { x: number; strong: boolean }[];
}

/** Primeiro rótulo que cabe na célula (≈ 5,6 px por letra a 9 px). */
const fit = (width: number, ...options: string[]) => options.find(o => o.length * 5.6 + 6 <= width) ?? '';

export function printRuler(window: PrintWindow, width = PLOT_W): PrintRuler {
  const days = daysBetween(window.start, window.end) + 1;
  const px = width / Math.max(1, days);
  const xOf = (date: LocalDate) => Math.max(0, Math.min(width, daysBetween(window.start, date) * px));
  let months = 0;
  for (let m = firstOfMonth(window.start); m <= window.end; m = nextMonth(m)) months++;
  const scale = months > QUARTERS_AFTER_MONTHS ? 'quarter' : 'month';
  const top: RulerCell[] = [];
  const bottom: RulerCell[] = [];
  const lines: PrintRuler['lines'] = [];
  for (let y = Number(window.start.slice(0, 4)); y <= Number(window.end.slice(0, 4)); y++) {
    const x = xOf(`${y}-01-01`);
    const right = xOf(`${y + 1}-01-01`);
    top.push({ x, width: right - x, label: fit(right - x, String(y)) });
    if (`${y}-01-01` > window.start) lines.push({ x, strong: true });
  }
  const step = scale === 'quarter' ? 3 : 1;
  for (let m = firstOfMonth(window.start); m <= window.end; m = nextMonth(m)) {
    const month = Number(m.slice(5, 7)) - 1;
    if (month % step) continue;
    let after = m;
    for (let k = 0; k < step; k++) after = nextMonth(after);
    const x = xOf(m);
    const right = xOf(after);
    const label = scale === 'quarter' ? `T${month / 3 + 1}` : MONTHS[month];
    bottom.push({ x, width: right - x, label: fit(right - x, label, label[0]) });
    if (m > window.start && month !== 0) lines.push({ x, strong: false });
  }
  return { px, scale, top, bottom, lines };
}

// ─── Locais, blocos e folhas ────────────────────────────────────────────────────

export interface PrintBlock {
  id: LobId;
  /** Barra (bloco) ou losango (marco num local, 16/12/2026). No losango, a caixa é o quadrado dele. */
  shape: 'bar' | 'diamond';
  x: number;
  width: number;
  /** Topo e altura dentro da linha do local. */
  y: number;
  height: number;
  color: string;
  label: string;
  /** Regra 6: parte já medida (0–100), desenhada clara à esquerda. */
  measured: number;
  late: boolean;
  /** Regra 8: só com "Caminho crítico" ligado na tela. */
  critical: boolean;
  /** Regra 7: o traço da linha de base, embaixo do bloco; ausente sem linha de base ou sem o bloco nela. */
  baseline?: { x: number; width: number };
  /** Dias úteis que o marco passou do prazo (regra 19 do modelo de 16/12/2026); 0 sem prazo ou dentro dele. */
  overdue: number;
}
/** Marco da obra inteira (16/12/2026): a linha tracejada em `x`, com o nome que cabe até o próximo. */
export interface PrintWholeWork {
  id: LobId;
  x: number;
  label: string;
  color: string;
  measured: number;
  late: boolean;
  overdue: number;
}
export interface PrintRow {
  local: LobLocal;
  y: number;
  height: number;
  blocks: PrintBlock[];
}
export interface PrintMarker {
  x: number;
  label: string;
}
export interface PrintChart {
  window: PrintWindow;
  ruler: PrintRuler;
  /** Uma folha por grupo de até `LOCALS_PER_SHEET` locais, de cima (o local mais alto) para baixo. */
  sheets: PrintRow[][];
  rowHeight: number;
  /** Marcos da obra inteira no período, da esquerda para a direita; saem em todas as folhas. */
  wholeWork: PrintWholeWork[];
  /** Altura da faixa deles abaixo da régua: as linhas dos locais começam em `stripH` (0 sem marco da obra). */
  stripH: number;
  /** Regra 11: hoje e as medições fechadas, dentro do período. */
  todayX?: number;
  measurements: PrintMarker[];
}

export interface PrintChartInput {
  data: Pick<LobData, 'locals' | 'services' | 'activities' | 'calendar'>;
  today: LocalDate;
  percents: Record<LobId, number>;
  hiddenServiceIds?: ReadonlySet<string>;
  visibleLocalIds?: ReadonlySet<string>;
  range?: { start: LocalDate; end: LocalDate };
  baseline?: LobBaseline;
  criticalIds?: ReadonlySet<LobId>;
  measurementDates?: { number: number; date: LocalDate }[];
}

/** Blocos à vista pelos filtros da tela (regra 4), com início e último dia trabalhado. O marco da obra inteira
 * (sem local) vale para todos os locais: entra com qualquer filtro de locais, como na tela. */
export function visibleActivities(input: Pick<PrintChartInput, 'data' | 'hiddenServiceIds' | 'visibleLocalIds'>): LobActivity[] {
  const locals = new Set(orderedLocals(input.data.locals, input.visibleLocalIds).map(l => l.id));
  const services = new Set(input.data.services.map(s => s.id));
  return input.data.activities.filter(
    a =>
      (a.localId === null ? locals.size > 0 : locals.has(a.localId)) &&
      services.has(a.serviceId) &&
      !input.hiddenServiceIds?.has(a.serviceId),
  );
}
/** Centro do marco: o fim do dia dele, como na tela (regra 18). */
const milestoneDay = (start: LocalDate) => addDays(start, 1);
/** O texto do marco da obra inteira na folha: "Fim da estrutura · 30/04 · +3 d.u.", encolhido até `room` px
 * (≈ 4,9 px por letra a 8,5 px em negrito); o atraso fica, o nome encolhe; sem espaço, só o atraso ou nada. */
export function printWholeWorkLabel(name: string, day: LocalDate, overdue: number, room: number): string {
  const late = overdue > 0 ? ` · +${overdue} d.u.` : '';
  const chars = Math.floor(room / 4.9);
  const full = `${name} · ${day.slice(8, 10)}/${day.slice(5, 7)}${late}`;
  if (full.length <= chars) return full;
  const withName = chars - late.length;
  if (withName >= 4) return `${name.slice(0, withName - 1)}…${late}`;
  return overdue > 0 && chars >= late.length - 3 ? `+${overdue} d.u.` : '';
}

export function printChart(input: PrintChartInput): PrintChart {
  const calendar = input.data.calendar;
  const activities = visibleActivities(input);
  const baselineOf = new Map((input.baseline?.snapshot ?? []).map(e => [e.activityId, e]));
  const spans = activities.map(a => ({ start: a.start, finish: activityFinish(a, calendar) }));
  for (const a of activities) {
    const e = baselineOf.get(a.id);
    if (e) spans.push({ start: e.start, finish: baselineEntryFinish(e, calendar) });
  }
  const window = printWindow(spans, input.range, input.today);
  const ruler = printRuler(window);
  const inside = (date: LocalDate) => date >= window.start && date <= window.end;
  const xOf = (date: LocalDate) => daysBetween(window.start, date) * ruler.px;
  /** Do começo do primeiro dia ao fim do último dia trabalhado, recortado no período. */
  const span = (start: LocalDate, finish: LocalDate) => {
    if (finish < window.start || start > window.end) return undefined;
    const left = Math.max(0, xOf(start));
    const right = Math.min(PLOT_W, xOf(addDays(finish, 1)));
    return { x: left, width: Math.max(2, right - left) };
  };

  // De cima (o local mais alto) para baixo, como o gráfico da tela; folhas de até 40 locais (regra 5).
  const locals = orderedLocals(input.data.locals, input.visibleLocalIds).reverse();
  const chunks: LobLocal[][] = [];
  for (let i = 0; i < locals.length; i += LOCALS_PER_SHEET) chunks.push(locals.slice(i, i + LOCALS_PER_SHEET));
  if (!chunks.length) chunks.push([]);

  const serviceById = new Map(input.data.services.map(s => [s.id, s]));
  const byLocal = new Map<LobId, LobActivity[]>();
  const whole: LobActivity[] = [];
  for (const a of activities) {
    const finish = activityFinish(a, calendar);
    if (finish < window.start || a.start > window.end) continue;
    if (a.localId === null) {
      whole.push(a);
      continue;
    }
    const list = byLocal.get(a.localId);
    if (list) list.push(a);
    else byLocal.set(a.localId, [a]);
  }
  // A faixa dos marcos da obra inteira tira a altura dela das linhas dos locais.
  const stripH = whole.length && locals.length ? MILESTONE_STRIP_H : 0;
  const rowHeight = Math.min(ROW_MAX_H, (ROWS_H - stripH) / Math.max(1, Math.min(LOCALS_PER_SHEET, locals.length)));
  const overdueOf = (a: LobActivity) => (a.deadline ? deadlineDelay(a, calendar) : 0);
  const withBaseline = !!input.baseline;
  const sheets = chunks.map(chunk =>
    chunk.map((local, index): PrintRow => {
      const all = byLocal.get(local.id) ?? [];
      // Serviços simultâneos no mesmo local repartem a altura em faixas, como na tela; o marco não entra nas faixas.
      const list = all.filter(a => !isMilestone(a));
      const lanes = assignLanes(
        list.map(a => ({ start: a.start, end: activityEnd(a, calendar), order: serviceById.get(a.serviceId)?.orderIndex ?? 0 })),
      );
      const pad = Math.min(4, rowHeight * 0.12);
      const baseRoom = withBaseline ? 3 : 0;
      const blocks: PrintBlock[] = [];
      list.forEach((a, i) => {
        const where = span(a.start, activityFinish(a, calendar));
        if (!where) return;
        const service = serviceById.get(a.serviceId)!;
        const { lane, lanes: count } = lanes[i];
        const laneH = (rowHeight - 2 * pad) / count;
        const height = Math.max(2, laneH - baseRoom - (count > 1 ? 1 : 0));
        const e = baselineOf.get(a.id);
        const base = e ? span(e.start, baselineEntryFinish(e, calendar)) : undefined;
        const chars = Math.floor((where.width - 6) / CHAR_W);
        blocks.push({
          id: a.id,
          ...where,
          y: pad + lane * laneH,
          height,
          color: service.color,
          label:
            chars >= LABEL_MIN_CHARS && height >= 9
              ? chars >= service.name.length
                ? service.name
                : `${service.name.slice(0, chars - 1)}…`
              : '',
          measured: Math.max(0, Math.min(100, input.percents[a.id] ?? 0)),
          late: isLate(a, input.percents[a.id], input.today, calendar),
          critical: !!input.criticalIds?.has(a.id),
          ...(base ? { baseline: base } : {}),
          shape: 'bar',
          overdue: 0,
        });
      });
      // Marcos do local: losango no meio da linha, por cima das barras (depois delas na lista).
      const r = Math.min(MILESTONE_R, rowHeight * 0.3);
      for (const a of all) {
        if (!isMilestone(a) || !inside(a.start)) continue;
        const cx = Math.min(PLOT_W, xOf(milestoneDay(a.start)));
        const e = baselineOf.get(a.id);
        const service = serviceById.get(a.serviceId)!;
        blocks.push({
          id: a.id,
          shape: 'diamond',
          x: cx - r,
          width: 2 * r,
          y: rowHeight / 2 - r,
          height: 2 * r,
          color: service.color,
          label: '',
          measured: Math.max(0, Math.min(100, input.percents[a.id] ?? 0)),
          late: isLate(a, input.percents[a.id], input.today, calendar),
          critical: !!input.criticalIds?.has(a.id),
          // A linha de base do marco é o traço curto no dia dela.
          ...(e && inside(e.start) ? { baseline: { x: Math.min(PLOT_W, xOf(milestoneDay(e.start))) - 1, width: 2 } } : {}),
          overdue: overdueOf(a),
        });
      }
      return { local, y: stripH + index * rowHeight, height: rowHeight, blocks };
    }),
  );
  whole.sort((a, b) => a.start.localeCompare(b.start));
  const lineXs = whole.map(a => Math.min(PLOT_W, xOf(milestoneDay(a.start))));
  const wholeWork: PrintWholeWork[] = stripH
    ? whole.map((a, i) => {
        const overdue = overdueOf(a);
        const room = (i + 1 < lineXs.length ? lineXs[i + 1] : PLOT_W) - lineXs[i] - 8;
        return {
          id: a.id,
          x: lineXs[i],
          label: printWholeWorkLabel(serviceById.get(a.serviceId)?.name ?? WHOLE_WORK_NAME, a.start, overdue, room),
          color: serviceById.get(a.serviceId)?.color ?? '#59738a',
          measured: Math.max(0, Math.min(100, input.percents[a.id] ?? 0)),
          late: isLate(a, input.percents[a.id], input.today, calendar),
          overdue,
        };
      })
    : [];
  return {
    window,
    ruler,
    sheets,
    rowHeight,
    wholeWork,
    stripH,
    ...(inside(input.today) ? { todayX: xOf(input.today) } : {}),
    measurements: (input.measurementDates ?? [])
      .filter(m => inside(m.date))
      .sort((a, b) => a.date.localeCompare(b.date) || a.number - b.number)
      .map(m => ({ x: xOf(m.date), label: `M${m.number}` })),
  };
}

// ─── Quadro de pacotes (regra 10) ───────────────────────────────────────────────

export interface PrintPackage {
  id: LobId;
  name: string;
  color: string;
  start: LocalDate;
  finish: LocalDate;
  /** % medido do pacote, pesado pela duração dos blocos. */
  measured: number;
}

/** Cada serviço com blocos à vista, na ordem da obra (a do fluxo): primeiro início, último término e o %
 * medido pesado pela duração. Serviço só de marcos (16/12/2026): a duração é zero, então o % é a parte dos
 * marcos cumpridos (o marco não pesa no avanço da obra, regra 20, mas o quadro mostra quantos já foram). */
export function printPackages(
  services: LobService[],
  activities: LobActivity[],
  percents: Record<LobId, number>,
  calendar?: LobCalendar,
): PrintPackage[] {
  const rows: PrintPackage[] = [];
  for (const s of [...services].sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'pt-BR'))) {
    const list = activities.filter(a => a.serviceId === s.id);
    if (!list.length) continue;
    let start = list[0].start,
      finish = activityFinish(list[0], calendar),
      days = 0,
      done = 0;
    for (const a of list) {
      const f = activityFinish(a, calendar);
      if (a.start < start) start = a.start;
      if (f > finish) finish = f;
      days += a.durationDays;
      done += a.durationDays * Math.max(0, Math.min(100, percents[a.id] ?? 0));
    }
    const met = list.filter(a => (percents[a.id] ?? 0) >= 100).length;
    rows.push({ id: s.id, name: s.name, color: s.color, start, finish, measured: days ? done / days : (100 * met) / list.length });
  }
  return rows;
}

/** Altura da linha do quadro: cabe tudo até 13 px; abaixo disso, o quadro corta com "e mais N serviços". */
export function packageRows(count: number, available = BODY_H - 2): { rowH: number; shown: number } {
  const head = 24;
  const rowH = Math.max(13, Math.min(22, (available - head) / Math.max(1, count)));
  const fits = Math.floor((available - head) / rowH);
  return { rowH, shown: count <= fits ? count : Math.max(0, fits - 1) };
}

// ─── Textos ─────────────────────────────────────────────────────────────────────

const pct = (value: number) => `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const formatDay = (date: LocalDate) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;

export interface PrintCard {
  label: string;
  value: string;
  hint: string;
  /** Dica em vermelho (atrasado, acima da linha de base). */
  alert?: boolean;
}

/** Regra 9: os cartões do topo, com os números que a tela já calculou. */
export function printCards(input: {
  durations: {
    plan?: { months: number; start: LocalDate; finish: LocalDate };
    baseline?: { months: number; start: LocalDate; finish: LocalDate };
  };
  durationDiff?: number;
  planned?: number;
  physical?: number;
  lastMeasurement?: { number: number; date: LocalDate };
  /** `current`: o IDP sobre o previsto (cronograma atual, 12/12/2026); sai sempre que há IDP, porque desde 22/12/2026
   * (regra do usuário) não há IDP sem linha de base. */
  idp?: { value: string; label: string; alert: boolean; current?: string };
  /** Por que o IDP ficou sem número (22/12/2026), como no cartão da tela: "sem linha de base manual", "nada previsto
   * até a data"; ausente = "sem medição para comparar", como antes. */
  idpReason?: string;
}): PrintCard[] {
  const { durations, durationDiff } = input;
  return [
    {
      label: 'Duração da linha de base',
      value: durations.baseline ? formatMonths(durations.baseline.months) : '—',
      hint: durations.baseline ? `${formatDay(durations.baseline.start)} a ${formatDay(durations.baseline.finish)}` : 'sem linha de base',
    },
    {
      label: 'Duração do planejamento',
      value: durations.plan ? formatMonths(durations.plan.months) : '—',
      hint:
        durationDiff !== undefined
          ? durationDiff === 0
            ? 'igual à linha de base'
            : formatMonths(durationDiff, true)
          : durations.plan
            ? `${formatDay(durations.plan.start)} a ${formatDay(durations.plan.finish)}`
            : 'sem blocos',
      alert: durationDiff !== undefined && durationDiff > 0,
    },
    {
      label: 'Previsto até hoje',
      value: input.planned !== undefined ? pct(input.planned) : '—',
      hint: 'pelo cronograma atual',
    },
    {
      label: 'Medido',
      value: input.physical !== undefined ? pct(input.physical) : '—',
      hint: input.lastMeasurement
        ? `medição nº ${input.lastMeasurement.number} · ${formatDay(input.lastMeasurement.date)}`
        : 'nenhuma medição fechada',
    },
    {
      label: 'IDP · desempenho de prazo',
      value: input.idp?.value ?? '—',
      hint: input.idp
        ? input.idp.current
          ? `${input.idp.label} (linha de base) · sobre o previsto ${input.idp.current}`
          : input.idp.label
        : (input.idpReason ?? 'sem medição para comparar'),
      alert: input.idp?.alert,
    },
  ];
}

/** "12 serviços · 14 locais · 168 blocos · 3 marcos · 3 atrasados · início 02/02/2026 · término 29/09/2027". Os
 * marcos (16/12/2026) contam à parte dos blocos, e os atrasados juntam os dois. */
export function printSummary(chart: PrintChart, packages: PrintPackage[]): string {
  const rows = chart.sheets.flat();
  const all = rows.flatMap(r => r.blocks);
  const blocks = all.filter(b => b.shape === 'bar');
  const milestones = all.length - blocks.length + chart.wholeWork.length;
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const start = packages.reduce<LocalDate | undefined>((m, p) => (!m || p.start < m ? p.start : m), undefined);
  const finish = packages.reduce<LocalDate | undefined>((m, p) => (!m || p.finish > m ? p.finish : m), undefined);
  return [
    n(packages.length, 'serviço', 'serviços'),
    n(rows.length, 'local', 'locais'),
    n(blocks.length, 'bloco', 'blocos'),
    ...(milestones ? [n(milestones, 'marco', 'marcos')] : []),
    n(all.filter(b => b.late).length + chart.wholeWork.filter(w => w.late).length, 'atrasado', 'atrasados'),
    ...(start ? [`início ${formatDay(start)}`] : []),
    ...(finish ? [`término ${formatDay(finish)}`] : []),
  ].join(' · ');
}

/** Regra 4: os filtros escritos no cabeçalho. */
export function printFilters(input: {
  services: number;
  visibleServices: number;
  locals: number;
  visibleLocals: number;
  critical: boolean;
}): string {
  const part = (shown: number, all: number, what: string) => (shown >= all ? `${what} todos` : `${what} ${shown} de ${all}`);
  return `Filtros: ${part(input.visibleServices, input.services, 'serviços')} · ${part(input.visibleLocals, input.locals, 'locais')} · caminho crítico ${input.critical ? 'ligado' : 'desligado'}`;
}

/** "período: obra inteira (02/2026 a 10/2027)" ou "período: 03/12/2026 a 03/03/2027". */
export function periodText(window: PrintWindow, filtered: boolean): string {
  return filtered
    ? `período: ${formatDay(window.start)} a ${formatDay(window.end)}`
    : `período: obra inteira (${monthYear(window.start)} a ${monthYear(window.end)})`;
}

/** Regra 12: nome sugerido ao salvar em PDF, "Linha de Balanço EXE - 03-12-2026". */
export function lobPrintFileName(code: string | undefined, today: LocalDate): string {
  return ['Linha de Balanço', code, '-', `${today.slice(8, 10)}-${today.slice(5, 7)}-${today.slice(0, 4)}`]
    .filter(Boolean)
    .join(' ')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}
