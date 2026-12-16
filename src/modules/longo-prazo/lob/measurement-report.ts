import type { LobData, LobMeasurement, LobPhoto, LocalDate } from '@/domain/lob';
import {
  formatIdp,
  IDP_CURRENT_HINT,
  IDP_CURRENT_LABEL,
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
 * 5. As fotos são as desta medição, por bloco, na ordem da tabela, com o realizado e o avanço na legenda.
 * 6. IDP sobre o previsto (12/12/2026): com linha de base manual, o real ÷ o previsto pelo cronograma atual na
 *    mesma data e no mesmo peso sai como dado secundário no cartão do IDP e numa coluna da evolução; a cor e a
 *    faixa continuam sendo só as do IDP da linha de base. Sem linha de base manual o planejado já é o cronograma
 *    atual (seria o mesmo número) e o segundo índice não aparece. Com linha de base, o cartão do previsto passa a
 *    se chamar "Linha de base até", porque "previsto" fica sendo o cronograma atual, como na tela.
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
  /** % previsto na data pelo cronograma atual; só com linha de base manual (sem ela é o próprio `planned`). */
  currentPlanned?: number;
  /** IDP sobre o previsto: real ÷ `currentPlanned`; ausente sem linha de base manual ou sem nada previsto pelo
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
  /** A obra tem linha de base manual: o relatório mostra também o IDP sobre o previsto (regra 6). */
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

/** A série do IDP até a medição do relatório (regra 2). A aberta é calculada como se fosse salva agora. */
export function reportSeries(data: LobData, measurement: LobMeasurement) {
  const asClosed =
    measurement.status === 'open'
      ? { ...data, measurements: data.measurements.map(m => (m.id === measurement.id ? { ...m, status: 'closed' as const } : m)) }
      : data;
  const performance = lobPerformance(asClosed);
  const index = performance.series.findIndex(p => p.measurementId === measurement.id);
  const points = index < 0 ? [] : performance.series.slice(0, index + 1);
  // Regra 6: sem linha de base manual o segundo índice seria o mesmo número do IDP.
  const withIdpCurrent = !!performance.baseline;
  const series = points.map((p: LobPerformancePoint, i): ReportPoint => ({
    number: p.number,
    date: p.date,
    real: p.real,
    planned: p.planned,
    ...(p.idp !== undefined ? { idp: p.idp } : {}),
    ...(withIdpCurrent ? { currentPlanned: p.current, ...(p.idpCurrent !== undefined ? { idpCurrent: p.idpCurrent } : {}) } : {}),
    deviation: p.real - p.planned,
    ...(i > 0 ? { gain: p.real - points[i - 1].real } : {}),
    current: p.measurementId === measurement.id,
    draft: p.measurementId === measurement.id && measurement.status === 'open',
  }));
  return { performance, series, withIdpCurrent };
}

export function measurementReport(input: {
  data: LobData;
  measurement: LobMeasurement;
  work?: { name: string; code?: string };
  authorName: (id: string) => string;
}): MeasurementReport {
  const { data, measurement, work, authorName } = input;
  const draft = measurement.status === 'open';
  const { performance, series, withIdpCurrent } = reportSeries(data, measurement);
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
      hint: tone ? `${IDP_TONE_LABEL[tone]}${baseline ? ' · sobre a linha de base' : ''}` : 'nada previsto até a data',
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
    baseline ? `Planejado pela linha de base “${baseline.name}”` : 'Planejado pelo cronograma atual (a obra não tem linha de base manual)',
    weightingLabel(performance.weights.mode),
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
    withIdpCurrent,
    series,
    groups,
    counts: { rows: rows.length, launched, late, photos },
    photoGroups,
  };
}
