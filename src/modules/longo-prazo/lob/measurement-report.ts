import { closedMeasurements, type LobBaseline, type LobData, type LobMeasurement, type LobPhoto, type LocalDate } from '@/domain/lob';
import {
  formatIdp,
  IDP_CURRENT_HINT,
  IDP_CURRENT_LABEL,
  IDP_TONE_LABEL,
  idpTone,
  lobPerformance,
  outsideIdpText,
  weightedProgress,
  weightingLabel,
  type IdpTone,
  type LobPerformancePoint,
  type LobWeights,
} from '@/domain/lob-performance';
import { formatDate } from '@/shared/format';
import { buildSheet, type SheetRow } from './measurement-sheet';

/** Relatório de medição em PDF (10/12/2026, pedido do Jonatan no Atmos: "gerar um pdf de nossas medições
 * contendo os avanços, IDP, fotos... como era feito no Prevision"). As contas ficam aqui, sem React, para os
 * testes; a folha é `measurement-print.tsx` e o botão "Gerar PDF" fica na visão Medições.
 *
 * Regras:
 * 1. O PDF é da medição selecionada na lista (aberta ou salva), pela janela de impressão do navegador.
 * 2. Avanço físico, planejado e IDP da medição são os mesmos do quadro "IDP por medição": a linha de base de
 *    referência (sem ela, a manual mais recente) e o peso da aba (custo quando a obra tem orçamento apropriado aos
 *    pacotes, senão duração; 22/12/2026). A medição em aberto entra como se fosse salva agora, marcada como rascunho.
 *    Sem linha de base manual (22/12/2026, regra do usuário: "IDP = % físico real ÷ % físico planejado da linha de
 *    base") o PDF não traz IDP: a evolução e os cartões seguem com o avanço real e o previsto pelo cronograma atual,
 *    sem as colunas do IDP, e o cartão do IDP diz "sem linha de base manual".
 *    Bloco fora da linha de base (22/12/2026, decisão do usuário: "tirar esses blocos do cálculo do IDP"): fica fora
 *    do IDP e do IDP sobre o previsto, mas o avanço físico, o planejado pela linha de base e o desvio dos cartões e da
 *    evolução são da obra inteira, como o cartão "Avanço físico" da tela (o bloco fora conta pelas datas atuais no
 *    planejado). O rodapé dos cartões diz quantos ficaram fora.
 * 3. "Avanço na medição" = acumulado desta medição menos o da medição salva anterior, em pontos.
 * 4. A tabela traz as mesmas linhas do "Exportar CSV": os blocos atuais na data e os lançados nas outras abas,
 *    agrupados por local, do mais alto para o mais baixo.
 * 5. As fotos são as desta medição, por bloco, na ordem da tabela, com o realizado e o avanço na legenda.
 * 6. IDP sobre o previsto (12/12/2026): o real ÷ o previsto pelo cronograma atual na mesma data e no mesmo peso
 *    sai como dado secundário no cartão do IDP e numa coluna da evolução; a cor e a faixa continuam sendo só as do
 *    IDP da linha de base. Desde 22/12/2026 ele sai sempre que há IDP e some junto com ele sem linha de base
 *    manual. Com linha de base, o cartão do planejado se chama "Linha de base até", porque "previsto" é o
 *    cronograma atual, como na tela; sem ela, "Previsto até".
 * 7. Marco (16/12/2026, pedido da Giovanna, regra 20 do modelo): sem percentual. A linha sai como "Cumprido em
 *    dd/mm" (data real; sem ela, a da medição em que foi marcado), "não cumprido" (dia passou) ou "a cumprir",
 *    e a legenda da foto diz o mesmo. Não pesa no avanço nem no IDP, mas conta entre os lançados e os atrasados.
 *    O marco da obra inteira fica no grupo "Obra inteira", no topo. */

export type ReportTone = 'good' | 'warn' | 'bad';
export interface ReportCard {
  label: string;
  value: string;
  hint: string;
  /** Cor do número (o IDP sai na cor da faixa). */
  valueTone?: ReportTone;
  /** Cor da linha de baixo (desvio atrás, atrasados). */
  hintTone?: ReportTone;
  /** Linha secundária, sempre na cor neutra (o IDP sobre o previsto no cartão do IDP). */
  note?: string;
}
export interface ReportPoint {
  number: number;
  date: LocalDate;
  real: number;
  planned: number;
  idp?: number;
  /** % previsto na data pelo cronograma atual; só com linha de base manual (sem ela é o próprio `planned`, que
   * então já sai do cronograma atual e não entra em IDP nenhum). */
  currentPlanned?: number;
  /** IDP sobre o previsto da medição, só com os blocos da linha de base (regra 2, 22/12/2026); ausente sem linha de base manual ou sem nada previsto pelo
   * cronograma atual até a data. */
  idpCurrent?: number;
  /** Real − planejado, em pontos. */
  deviation: number;
  /** Acumulado desta menos o da anterior, em pontos; ausente na primeira. */
  gain?: number;
  /** A medição do relatório. */
  current: boolean;
  /** Medição em aberto (rascunho), só a do relatório pode ser. */
  draft: boolean;
}
export interface ReportRow {
  id: string;
  service: string;
  color: string;
  planned: number;
  previous: number;
  /** Lançado nesta medição; ausente = não lançado. */
  value?: number;
  gain?: number;
  deviation?: number;
  actualStart?: LocalDate;
  actualFinish?: LocalDate;
  late: boolean;
  remark: string;
  photos: number;
  /** Marco (regra 7): a tabela mostra `status` no lugar dos percentuais. */
  milestone?: true;
  /** Data em que o marco foi cumprido: a real ou, sem ela, a da medição que o marcou. */
  metOn?: LocalDate;
  /** "Cumprido em 12/03", "não cumprido" ou "a cumprir" (só marcos). */
  status?: string;
}
export interface ReportGroup {
  local: string;
  rows: ReportRow[];
}
export interface ReportPhoto {
  id: string;
  src?: string;
  takenAt: string;
}
export interface ReportPhotoGroup {
  id: string;
  title: string;
  caption: string;
  photos: ReportPhoto[];
}
export interface MeasurementReport {
  title: string;
  subtitle: string;
  fileName: string;
  /** Data da medição. */
  date: LocalDate;
  draft: boolean;
  cards: ReportCard[];
  /** "Planejado pela linha de base “Prevision” · peso por custo". */
  basis: string;
  /** A obra tem linha de base manual (regra 2, 22/12/2026): o relatório traz o IDP. Sem ela, nem a coluna do IDP. */
  withIdp: boolean;
  /** O relatório mostra também o IDP sobre o previsto (regra 6); desde 22/12/2026 vale o mesmo que `withIdp`. */
  withIdpCurrent: boolean;
  series: ReportPoint[];
  groups: ReportGroup[];
  counts: { rows: number; launched: number; late: number; photos: number };
  photoGroups: ReportPhotoGroup[];
}

const pct = (value: number) => `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
/** Acumulado de um bloco: inteiro quando é inteiro ("47%"), uma casa quando não ("47,5%"). */
export const blockPct = (value: number) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
/** "+1,2 pp", "−0,4 pp", "0 pp". `fixed` mantém a casa decimal ("+30,0 pp"), para os números da obra
 * (cartões e evolução) se alinharem; os blocos ficam compactos ("+30 pp"). */
export const signedPp = (value: number, fixed = false) => {
  const rounded = Math.round(value * 10) / 10;
  const digits = { minimumFractionDigits: fixed ? 1 : 0, maximumFractionDigits: 1 };
  if (rounded === 0) return `${(0).toLocaleString('pt-BR', digits)} pp`;
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toLocaleString('pt-BR', digits)} pp`;
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const dayMonth = (date: LocalDate) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
/** Situação de um marco no relatório (regra 7). */
export const milestoneStatus = (metOn: LocalDate | undefined, late: boolean) =>
  metOn ? `Cumprido em ${dayMonth(metOn)}` : late ? 'não cumprido' : 'a cumprir';
const TONE: Record<IdpTone, ReportTone> = { good: 'good', warn: 'warn', bad: 'bad' };

/** "Medicao 05 ATM 10-12-2026": o título da aba vira o nome sugerido do PDF. */
export function measurementPdfFileName(measurement: Pick<LobMeasurement, 'number' | 'date'>, workCode?: string) {
  const day = formatDate(measurement.date).replaceAll('/', '-');
  return ['Medicao', String(measurement.number).padStart(2, '0'), workCode?.trim(), day].filter(Boolean).join(' ');
}

/** Linhas da tabela (regra 4), as mesmas do CSV, numa ordem só: local do mais alto para o mais baixo e,
 * dentro do local, a ordem dos serviços. */
export function reportRows(data: LobData, measurement: LobMeasurement): SheetRow[] {
  const sheet = buildSheet(data, measurement);
  return [...sheet.current, ...sheet.future.filter(r => r.item), ...sheet.done.filter(r => r.item)].sort(
    (a, b) =>
      b.local.orderIndex - a.local.orderIndex ||
      a.local.name.localeCompare(b.local.name, 'pt-BR') ||
      a.service.orderIndex - b.service.orderIndex,
  );
}

/** O avanço da obra inteira em cada medição salva (regra 2, 22/12/2026), no peso da aba: o real, o planejado pela
 * linha de base (sem ela, o previsto pelo cronograma atual) e o previsto pelo cronograma atual. Só as rodadas até a
 * medição, inclusive, como no ponto do IDP. O IDP de cada medição sai à parte, de `lobPerformance`, que deixa de fora
 * os blocos que não estão na linha de base. */
function progressPoints(data: LobData, weights: LobWeights, baseline?: LobBaseline): LobPerformancePoint[] {
  const closed = closedMeasurements(data.measurements);
  return closed.map((m, index) => {
    const progress = weightedProgress({ ...data, measurements: closed.slice(0, index + 1) }, m.date, weights, baseline);
    const real = progress.physical ?? 0;
    const current = progress.planned ?? 0;
    const planned = baseline ? (progress.baselinePlanned ?? 0) : current;
    return { measurementId: m.id, number: m.number, date: m.date, real, planned, current };
  });
}

/** A série do IDP até a medição do relatório (regra 2); sem linha de base manual, a do avanço, sem IDP. A aberta é
 * calculada como se fosse salva agora. */
export function reportSeries(data: LobData, measurement: LobMeasurement) {
  const asClosed =
    measurement.status === 'open'
      ? { ...data, measurements: data.measurements.map(m => (m.id === measurement.id ? { ...m, status: 'closed' as const } : m)) }
      : data;
  const performance = lobPerformance(asClosed);
  // Com IDP há sempre linha de base (22/12/2026); sem ela a série é só do avanço.
  const withIdp = !!performance.baseline;
  const chosen = performance.baseline ? asClosed.baselines.find(b => b.id === performance.baseline!.id) : undefined;
  // O avanço é da obra inteira; o IDP, só dos blocos da linha de base (regra 2).
  const all = progressPoints(asClosed, performance.weights, chosen);
  const idpOf = new Map(performance.series.map(p => [p.measurementId, p]));
  const index = all.findIndex(p => p.measurementId === measurement.id);
  const points = index < 0 ? [] : all.slice(0, index + 1);
  // Regra 6: o segundo índice anda junto com o IDP.
  const withIdpCurrent = withIdp;
  const series = points.map((p: LobPerformancePoint, i): ReportPoint => {
    const idp = idpOf.get(p.measurementId);
    return {
      number: p.number,
      date: p.date,
      real: p.real,
      planned: p.planned,
      ...(idp?.idp !== undefined ? { idp: idp.idp } : {}),
      ...(withIdpCurrent ? { currentPlanned: p.current, ...(idp?.idpCurrent !== undefined ? { idpCurrent: idp.idpCurrent } : {}) } : {}),
      deviation: p.real - p.planned,
      ...(i > 0 ? { gain: p.real - points[i - 1].real } : {}),
      current: p.measurementId === measurement.id,
      draft: p.measurementId === measurement.id && measurement.status === 'open',
    };
  });
  return { performance, series, withIdp, withIdpCurrent };
}

export function measurementReport(input: {
  data: LobData;
  measurement: LobMeasurement;
  work?: { name: string; code?: string };
  authorName: (id: string) => string;
}): MeasurementReport {
  const { data, measurement, work, authorName } = input;
  const draft = measurement.status === 'open';
  const { performance, series, withIdp, withIdpCurrent } = reportSeries(data, measurement);
  const point = series.at(-1);
  const baseline = performance.baseline;

  const rows = reportRows(data, measurement);
  const groups: ReportGroup[] = [];
  const photoGroups: ReportPhotoGroup[] = [];
  for (const row of rows) {
    const launched = row.item?.value;
    // Regra 7: o marco cumprido leva a data real; sem ela, a da medição (o servidor grava essa ao salvar).
    const metOn =
      row.milestone && row.value >= 100 ? (row.activity.actualFinish ?? row.activity.actualStart ?? measurement.date) : undefined;
    const status = row.milestone ? milestoneStatus(metOn, row.late) : undefined;
    const remark = [
      row.item?.delayCause ? `Atraso: ${row.item.delayCause}` : '',
      row.item?.note ?? '',
      launched === undefined && !metOn ? 'não lançado' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const reportRow: ReportRow = {
      id: row.activity.id,
      service: row.service.name,
      color: row.service.color,
      planned: row.planned,
      previous: row.previous,
      ...(launched !== undefined ? { value: launched, gain: launched - row.previous, deviation: launched - row.planned } : {}),
      ...(row.activity.actualStart ? { actualStart: row.activity.actualStart } : {}),
      ...(row.activity.actualFinish ? { actualFinish: row.activity.actualFinish } : {}),
      late: row.late,
      remark,
      photos: row.photos.length,
      ...(row.milestone ? { milestone: true as const, ...(metOn ? { metOn } : {}), status } : {}),
    };
    const last = groups.at(-1);
    if (last && last.local === row.local.name) last.rows.push(reportRow);
    else groups.push({ local: row.local.name, rows: [reportRow] });
    if (row.photos.length) {
      const photos = [...row.photos].sort((a: LobPhoto, b: LobPhoto) => a.createdAt.localeCompare(b.createdAt));
      photoGroups.push({
        id: row.activity.id,
        title: `${row.service.name} · ${row.local.name}`,
        caption: status
          ? `Marco · ${status}`
          : launched !== undefined
            ? `Realizado ${blockPct(launched)} (${signedPp(launched - row.previous)} nesta medição) · previsto ${blockPct(row.planned)}`
            : `Previsto ${blockPct(row.planned)}`,
        photos: photos.map(p => ({ id: p.id, src: p.url ?? p.thumbUrl, takenAt: p.createdAt })),
      });
    }
  }

  const launched = rows.filter(r => r.item).length;
  const late = rows.filter(r => r.late).length;
  const photos = photoGroups.reduce((sum, g) => sum + g.photos.length, 0);
  const tone = point?.idp !== undefined ? idpTone(point.idp) : undefined;
  const idpCurrent = withIdpCurrent ? point?.idpCurrent : undefined;
  const cards: ReportCard[] = [
    {
      label: 'Avanço físico acumulado',
      value: point ? pct(point.real) : '—',
      hint: point?.gain !== undefined ? `${signedPp(point.gain, true)} nesta medição` : point ? 'primeira medição' : 'sem blocos',
    },
    {
      label: `${baseline ? 'Linha de base' : 'Previsto'} até ${formatDate(measurement.date)}`,
      value: point ? pct(point.planned) : '—',
      hint: point ? `desvio ${signedPp(point.deviation, true)}` : '',
      ...(point && point.deviation < -0.05 ? { hintTone: 'bad' as const } : {}),
    },
    {
      label: 'IDP da medição',
      value: point?.idp !== undefined ? formatIdp(point.idp) : '—',
      hint: tone
        ? `${IDP_TONE_LABEL[tone]} · sobre a linha de base`
        : !point
          ? 'sem blocos'
          : withIdp
            ? 'nada previsto até a data'
            : 'sem linha de base manual',
      ...(tone ? { valueTone: TONE[tone], hintTone: TONE[tone] } : {}),
      ...(idpCurrent !== undefined
        ? { note: `${IDP_CURRENT_LABEL} ${formatIdp(idpCurrent)} (${IDP_TONE_LABEL[idpTone(idpCurrent)]})` }
        : {}),
    },
    {
      label: 'Blocos lançados',
      value: String(launched),
      hint: `${plural(photos, 'foto', 'fotos')} · ${plural(late, 'atrasado', 'atrasados')}`,
      ...(late ? { hintTone: 'bad' as const } : {}),
    },
  ];

  const basis = [
    baseline
      ? `Planejado pela linha de base “${baseline.name}”`
      : 'Sem linha de base manual, não há IDP: o previsto é o do cronograma atual',
    weightingLabel(performance.weights.mode),
    ...(outsideIdpText(performance) ? [outsideIdpText(performance)] : []),
    'previsto de cada bloco pela proporção dos dias úteis até a data',
    ...(withIdpCurrent ? [`${IDP_CURRENT_LABEL}: ${IDP_CURRENT_HINT}`] : []),
  ].join(' · ');

  const workLabel = work ? `${work.name}${work.code ? ` (${work.code})` : ''}` : '';
  const saved =
    measurement.status === 'closed'
      ? `salva${measurement.closedAt ? ` em ${formatDate(new Date(measurement.closedAt).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }))}` : ''}${measurement.closedBy ? ` por ${authorName(measurement.closedBy)}` : ''}`
      : 'em aberto: rascunho, ainda pode mudar';
  return {
    title: `Relatório de medição nº ${measurement.number}${workLabel ? ` · ${workLabel}` : ''}`,
    subtitle: `Cronograma de longo prazo · medição de ${formatDate(measurement.date)} · ${saved}`,
    fileName: measurementPdfFileName(measurement, work?.code),
    date: measurement.date,
    draft,
    cards,
    basis,
    withIdp,
    withIdpCurrent,
    series,
    groups,
    counts: { rows: rows.length, launched, late, photos },
    photoGroups,
  };
}
