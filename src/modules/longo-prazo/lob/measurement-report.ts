import type { LobData, LobMeasurement, LobPhoto, LocalDate } from '@/domain/lob';
import {
  formatIdp,
  IDP_TONE_LABEL,
  idpTone,
  lobPerformance,
  weightingLabel,
  type IdpTone,
  type LobPerformancePoint,
} from '@/domain/lob-performance';
import { formatDate } from '@/shared/format';
import { buildSheet, type SheetRow } from './measurement-sheet';

/** Relatório de medição em PDF (10/12/2026, pedido do Jonatan no Atmos: "gerar um pdf de nossas medições
 * contendo os avanços, IDP, fotos... como era feito no Prevision"). As contas ficam aqui, sem React, para os
 * testes; a folha é `measurement-print.tsx` e o botão "Gerar PDF" fica na visão Medições.
 *
 * Regras:
 * 1. O PDF é da medição selecionada na lista (aberta ou salva), pela janela de impressão do navegador.
 * 2. Avanço físico, previsto e IDP da medição são os mesmos do quadro "IDP por medição": linha de base manual
 *    mais recente (sem ela, o cronograma atual) e o peso da aba (custo quando todo pacote tem custo, senão
 *    duração). A medição em aberto entra como se fosse salva agora, marcada como rascunho.
 * 3. "Avanço na medição" = acumulado desta medição menos o da medição salva anterior, em pontos.
 * 4. A tabela traz as mesmas linhas do "Exportar CSV": os blocos atuais na data e os lançados nas outras abas,
 *    agrupados por local, do mais alto para o mais baixo.
 * 5. As fotos são as desta medição, por bloco, na ordem da tabela, com o realizado e o avanço na legenda. */

export type ReportTone = 'good' | 'warn' | 'bad';
export interface ReportCard {
  label: string;
  value: string;
  hint: string;
  /** Cor do número (o IDP sai na cor da faixa). */
  valueTone?: ReportTone;
  /** Cor da linha de baixo (desvio atrás, atrasados). */
  hintTone?: ReportTone;
}
export interface ReportPoint {
  number: number;
  date: LocalDate;
  real: number;
  planned: number;
  idp?: number;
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

/** A série do IDP até a medição do relatório (regra 2). A aberta é calculada como se fosse salva agora. */
export function reportSeries(data: LobData, measurement: LobMeasurement) {
  const asClosed =
    measurement.status === 'open'
      ? { ...data, measurements: data.measurements.map(m => (m.id === measurement.id ? { ...m, status: 'closed' as const } : m)) }
      : data;
  const performance = lobPerformance(asClosed);
  const index = performance.series.findIndex(p => p.measurementId === measurement.id);
  const points = index < 0 ? [] : performance.series.slice(0, index + 1);
  const series = points.map((p: LobPerformancePoint, i): ReportPoint => ({
    number: p.number,
    date: p.date,
    real: p.real,
    planned: p.planned,
    ...(p.idp !== undefined ? { idp: p.idp } : {}),
    deviation: p.real - p.planned,
    ...(i > 0 ? { gain: p.real - points[i - 1].real } : {}),
    current: p.measurementId === measurement.id,
    draft: p.measurementId === measurement.id && measurement.status === 'open',
  }));
  return { performance, series };
}

export function measurementReport(input: {
  data: LobData;
  measurement: LobMeasurement;
  work?: { name: string; code?: string };
  authorName: (id: string) => string;
}): MeasurementReport {
  const { data, measurement, work, authorName } = input;
  const draft = measurement.status === 'open';
  const { performance, series } = reportSeries(data, measurement);
  const point = series.at(-1);

  const rows = reportRows(data, measurement);
  const groups: ReportGroup[] = [];
  const photoGroups: ReportPhotoGroup[] = [];
  for (const row of rows) {
    const launched = row.item?.value;
    const remark = [
      row.item?.delayCause ? `Atraso: ${row.item.delayCause}` : '',
      row.item?.note ?? '',
      launched === undefined ? 'não lançado' : '',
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
    };
    const last = groups.at(-1);
    if (last && last.local === row.local.name) last.rows.push(reportRow);
    else groups.push({ local: row.local.name, rows: [reportRow] });
    if (row.photos.length) {
      const photos = [...row.photos].sort((a: LobPhoto, b: LobPhoto) => a.createdAt.localeCompare(b.createdAt));
      photoGroups.push({
        id: row.activity.id,
        title: `${row.service.name} · ${row.local.name}`,
        caption:
          launched !== undefined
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
  const cards: ReportCard[] = [
    {
      label: 'Avanço físico acumulado',
      value: point ? pct(point.real) : '—',
      hint: point?.gain !== undefined ? `${signedPp(point.gain, true)} nesta medição` : point ? 'primeira medição' : 'sem blocos',
    },
    {
      label: `Previsto até ${formatDate(measurement.date)}`,
      value: point ? pct(point.planned) : '—',
      hint: point ? `desvio ${signedPp(point.deviation, true)}` : '',
      ...(point && point.deviation < -0.05 ? { hintTone: 'bad' as const } : {}),
    },
    {
      label: 'IDP da medição',
      value: point?.idp !== undefined ? formatIdp(point.idp) : '—',
      hint: tone ? IDP_TONE_LABEL[tone] : 'nada previsto até a data',
      ...(tone ? { valueTone: TONE[tone], hintTone: TONE[tone] } : {}),
    },
    {
      label: 'Blocos lançados',
      value: String(launched),
      hint: `${plural(photos, 'foto', 'fotos')} · ${plural(late, 'atrasado', 'atrasados')}`,
      ...(late ? { hintTone: 'bad' as const } : {}),
    },
  ];

  const baseline = performance.baseline;
  const basis = [
    baseline ? `Planejado pela linha de base “${baseline.name}”` : 'Planejado pelo cronograma atual (a obra não tem linha de base manual)',
    weightingLabel(performance.weights.mode),
    'previsto de cada bloco pela proporção dos dias úteis até a data',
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
    series,
    groups,
    counts: { rows: rows.length, launched, late, photos },
    photoGroups,
  };
}
