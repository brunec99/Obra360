import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  emptyLobData,
  type LobActivity,
  type LobData,
  type LobLocal,
  type LobMeasurement,
  type LobMeasurementItem,
  type LobPhoto,
  type LobService,
} from '../src/domain/lob';
import { formatIdp, IDP_CURRENT_HINT, IDP_CURRENT_LABEL, IDP_TONE_LABEL, idpTone, lobPerformance } from '../src/domain/lob-performance';
import { CostsIdpCurrent } from '../src/modules/longo-prazo/lob/costs-view';
import { MeasurementPrint } from '../src/modules/longo-prazo/lob/measurement-print';
import { IdpSeries } from '../src/modules/longo-prazo/lob/measurements-view';
import { measurementPdfFileName, measurementReport, reportSeries, signedPp } from '../src/modules/longo-prazo/lob/measurement-report';

/** PDF da medição (10/12/2026, pedido do Jonatan). Obra com Térreo e P2, Estrutura e Alvenaria de 10 dias
 * úteis, peso por duração (sem custo): M1 (06/11) mede a estrutura do térreo em 40%; M2 (20/11) leva o
 * térreo a 100% e a estrutura do P2 a 30%, com fotos; a alvenaria do térreo não é lançada; M3 (27/11) fica em
 * aberto com o P2 em 60%. */

const NOW = '2026-11-01T12:00:00.000Z';
const W = 'obra-1';
const local = (id: string, name: string, orderIndex: number): LobLocal => ({
  id,
  workId: W,
  name,
  orderIndex,
  createdAt: NOW,
  updatedAt: NOW,
});
const service = (id: string, name: string, orderIndex: number): LobService => ({
  id,
  workId: W,
  name,
  color: '#1a719f',
  orderIndex,
  createdAt: NOW,
  updatedAt: NOW,
});
const act = (id: string, serviceId: string, localId: string, start: string): LobActivity => ({
  id,
  workId: W,
  serviceId,
  localId,
  start,
  durationDays: 10,
  createdAt: NOW,
  updatedAt: NOW,
});
const round = (id: string, number: number, date: string, status: LobMeasurement['status'] = 'closed'): LobMeasurement => ({
  id,
  workId: W,
  number,
  date,
  status,
  createdBy: 'u1',
  ...(status === 'closed' ? { closedBy: 'u2', closedAt: `${date}T18:00:00.000Z` } : {}),
  createdAt: NOW,
  updatedAt: NOW,
});
const item = (
  measurementId: string,
  activityId: string,
  value: number,
  previousValue: number,
  extra: Partial<LobMeasurementItem> = {},
) => ({
  id: `${measurementId}-${activityId}`,
  measurementId,
  workId: W,
  activityId,
  value,
  previousValue,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
  ...extra,
});
const photo = (id: string, measurementId: string, activityId: string, createdAt: string): LobPhoto => ({
  id,
  itemId: `${measurementId}-${activityId}`,
  measurementId,
  workId: W,
  activityId,
  storagePath: `${id}.jpg`,
  thumbPath: `${id}-t.jpg`,
  createdBy: 'u1',
  createdAt,
  url: `https://fotos/${id}.jpg`,
  thumbUrl: `https://fotos/${id}-t.jpg`,
});

function data(): LobData {
  return {
    ...emptyLobData(),
    locals: [local('t', 'Térreo', 1), local('p2', 'P2', 2)],
    services: [service('est', 'Estrutura', 1), service('alv', 'Alvenaria', 2)],
    activities: [act('est-t', 'est', 't', '2026-11-02'), act('est-p2', 'est', 'p2', '2026-11-16'), act('alv-t', 'alv', 't', '2026-11-16')],
    measurements: [round('m1', 1, '2026-11-06'), round('m2', 2, '2026-11-20'), round('m3', 3, '2026-11-27', 'open')],
    items: [
      item('m1', 'est-t', 40, 0),
      item('m2', 'est-t', 100, 40),
      item('m2', 'est-p2', 30, 0, { delayCause: 'Mão de obra', note: 'equipe reduzida' }),
      item('m3', 'est-p2', 60, 30),
    ],
    photos: [
      photo('f2', 'm2', 'est-p2', '2026-11-20T15:00:00.000Z'),
      photo('f1', 'm2', 'est-p2', '2026-11-20T14:00:00.000Z'),
      photo('f3', 'm2', 'est-t', '2026-11-20T13:00:00.000Z'),
    ],
  };
}
const names: Record<string, string> = { u1: 'Jorge', u2: 'Jonatan' };
const report = (id: string, d = data()) =>
  measurementReport({
    data: d,
    measurement: d.measurements.find(m => m.id === id)!,
    work: { name: 'Atmos', code: 'ATM' },
    authorName: u => names[u],
  });
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

test('nome do arquivo: número com dois dígitos, código da obra e a data da medição', () => {
  assert.equal(measurementPdfFileName({ number: 5, date: '2026-12-10' }, 'ATM'), 'Medicao 05 ATM 10-12-2026');
  assert.equal(measurementPdfFileName({ number: 12, date: '2026-12-10' }), 'Medicao 12 10-12-2026');
});

test('pontos com sinal: uma casa, menos tipográfico e zero sem sinal', () => {
  assert.equal(signedPp(1.24), '+1,2 pp');
  assert.equal(signedPp(-0.44), '−0,4 pp');
  assert.equal(signedPp(0.04), '0 pp');
  assert.equal(signedPp(30, true), '+30,0 pp');
  assert.equal(signedPp(0, true), '0,0 pp');
});

test('série até a medição do relatório: os mesmos números do quadro "IDP por medição"', () => {
  const d = data();
  const { series } = reportSeries(d, d.measurements[1]);
  const idp = lobPerformance(d).series;
  assert.deepEqual(
    series.map(p => p.number),
    [1, 2],
  );
  close(series[0].real, 40 / 3);
  close(series[1].real, 130 / 3);
  close(series[1].planned, idp[1].planned);
  close(series[1].idp!, idp[1].idp!);
  close(series[1].gain!, 30);
  assert.equal(series[0].gain, undefined);
  assert.equal(series[1].current, true);
  assert.equal(series[0].current, false);
});

test('medição antiga: a série para nela e o primeiro cartão diz "primeira medição"', () => {
  const r = report('m1');
  assert.equal(r.series.length, 1);
  assert.equal(r.cards[0].hint, 'primeira medição');
  assert.equal(r.subtitle, 'Cronograma de longo prazo · medição de 06/11/2026 · salva em 06/11/2026 por Jonatan');
});

test('tabela: linhas do CSV agrupadas por local, do mais alto para o mais baixo', () => {
  const r = report('m2');
  assert.deepEqual(
    r.groups.map(g => [g.local, g.rows.map(row => row.service)]),
    [
      ['P2', ['Estrutura']],
      ['Térreo', ['Estrutura', 'Alvenaria']],
    ],
  );
  const [p2] = r.groups[0].rows;
  assert.equal(p2.value, 30);
  assert.equal(p2.gain, 30);
  assert.equal(p2.remark, 'Atraso: Mão de obra · equipe reduzida');
  assert.equal(p2.late, true);
  const [estT, alvT] = r.groups[1].rows;
  assert.equal(estT.previous, 40);
  assert.equal(estT.gain, 60);
  assert.equal(alvT.value, undefined);
  assert.equal(alvT.remark, 'não lançado');
  assert.deepEqual(r.counts, { rows: 3, launched: 2, late: 2, photos: 3 });
});

test('cartões: avanço com o ganho da medição, previsto com o desvio, IDP na cor da faixa', () => {
  const r = report('m2');
  assert.equal(r.cards[0].value, '43,3%');
  assert.equal(r.cards[0].hint, '+30,0 pp nesta medição');
  assert.equal(r.cards[1].label, 'Previsto até 20/11/2026');
  assert.equal(r.cards[1].hintTone, 'bad');
  assert.equal(r.cards[2].valueTone, 'bad');
  assert.equal(r.cards[3].value, '2');
  assert.equal(r.cards[3].hint, '3 fotos · 2 atrasados');
  assert.match(r.basis, /cronograma atual/);
  assert.match(r.basis, /peso por duração/);
});

test('fotos: as da medição, por bloco na ordem da tabela, cada grupo em ordem de horário', () => {
  const r = report('m2');
  assert.deepEqual(
    r.photoGroups.map(g => [g.title, g.photos.map(p => p.id)]),
    [
      ['Estrutura · P2', ['f1', 'f2']],
      ['Estrutura · Térreo', ['f3']],
    ],
  );
  assert.equal(r.photoGroups[0].photos[0].src, 'https://fotos/f1.jpg');
  assert.equal(
    r.photoGroups[0].caption,
    `Realizado 30% (+30 pp nesta medição) · previsto ${r.groups[0].rows[0].planned.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`,
  );
  // A M1 não tem foto: o PDF dela não traz as da M2.
  assert.equal(report('m1').photoGroups.length, 0);
});

test('medição em aberto: entra como rascunho, com o ganho sobre a última salva', () => {
  const r = report('m3');
  assert.equal(r.draft, true);
  assert.match(r.subtitle, /em aberto/);
  assert.deepEqual(
    r.series.map(p => [p.number, p.draft]),
    [
      [1, false],
      [2, false],
      [3, true],
    ],
  );
  close(r.series[2].gain!, 10);
});

test('linha de base manual: o planejado sai dela e o rodapé dos cartões diz qual', () => {
  const d = data();
  d.baselines = [
    {
      id: 'b1',
      workId: W,
      name: 'Prevision',
      automatic: false,
      snapshot: d.activities.map(a => ({ activityId: a.id, serviceId: a.serviceId, localId: a.localId, start: a.start, durationDays: 20 })),
      createdBy: 'u1',
      createdAt: NOW,
    },
  ];
  const r = report('m2', d);
  assert.match(r.basis, /^Planejado pela linha de base “Prevision”/);
  // Blocos de 20 dias na linha de base: o planejado cai e o IDP sobe em relação ao cronograma atual.
  assert.ok(r.series[1].planned < report('m2').series[1].planned);
});

/** A mesma obra com uma linha de base manual de blocos de 20 dias úteis: o planejado pela linha de base fica
 * abaixo do previsto pelo cronograma atual (blocos de 10 dias), então o IDP da linha de base e o IDP sobre o
 * previsto saem diferentes. */
function withBaseline(): LobData {
  const d = data();
  d.baselines = [
    {
      id: 'b1',
      workId: W,
      name: 'Prevision',
      automatic: false,
      snapshot: d.activities.map(a => ({ activityId: a.id, serviceId: a.serviceId, localId: a.localId, start: a.start, durationDays: 20 })),
      createdBy: 'u1',
      createdAt: NOW,
    },
  ];
  return d;
}
const printed = (r: ReturnType<typeof report>) =>
  renderToStaticMarkup(createElement(MeasurementPrint, { report: r, printedAt: 'Gerado em 12/12/2026 às 10:00' }));

test('IDP sobre o previsto: com linha de base manual, real ÷ previsto pelo cronograma atual ao lado do IDP da linha de base', () => {
  const r = report('m2', withBaseline());
  const plain = report('m2');
  assert.equal(r.withIdpCurrent, true);
  const [m1, m2] = r.series;
  // O previsto pelo cronograma atual é o planejado da obra sem linha de base; o índice também.
  close(m2.currentPlanned!, plain.series[1].planned);
  close(m2.idpCurrent!, plain.series[1].idp!);
  close(m1.idpCurrent!, plain.series[0].idp!);
  assert.ok(m2.idp! > m2.idpCurrent!, `${m2.idp} deveria passar de ${m2.idpCurrent}`);
  assert.notEqual(formatIdp(m2.idp!), formatIdp(m2.idpCurrent!));
  // O cartão segue o IDP da linha de base (cor e faixa); o segundo índice vai na linha neutra de baixo.
  const tone = idpTone(m2.idp!);
  assert.equal(r.cards[1].label, 'Linha de base até 20/11/2026');
  assert.equal(r.cards[2].value, formatIdp(m2.idp!));
  assert.equal(r.cards[2].valueTone, tone);
  assert.equal(r.cards[2].hint, `${IDP_TONE_LABEL[tone]} · sobre a linha de base`);
  assert.equal(r.cards[2].note, `${IDP_CURRENT_LABEL} ${formatIdp(m2.idpCurrent!)} (${IDP_TONE_LABEL[idpTone(m2.idpCurrent!)]})`);
  assert.ok(r.basis.endsWith(`${IDP_CURRENT_LABEL}: ${IDP_CURRENT_HINT}`), r.basis);
});

test('IDP sobre o previsto: sem linha de base manual não aparece (seria o mesmo número do IDP)', () => {
  const r = report('m2');
  assert.equal(r.withIdpCurrent, false);
  assert.ok(r.series.every(p => !('currentPlanned' in p) && !('idpCurrent' in p)));
  assert.equal(r.cards[1].label, 'Previsto até 20/11/2026');
  assert.equal(r.cards[2].hint, IDP_TONE_LABEL[idpTone(r.series[1].idp!)]);
  assert.equal(r.cards[2].note, undefined);
  assert.ok(!r.basis.includes(IDP_CURRENT_LABEL));
});

test('PDF: coluna "IDP s/ prev." e a linha do cartão só com linha de base manual', () => {
  const r = report('m2', withBaseline());
  const html = printed(r);
  assert.match(html, />IDP s\/ prev\.</);
  assert.ok(html.includes('class="mp-evolution mp-evolution-wide"'));
  assert.ok(html.includes(`<span class="mp-card-note">${r.cards[2].note}</span>`));
  assert.ok(html.includes(`IDP sobre a linha de base; IDP s/ prev. = ${IDP_CURRENT_LABEL}.`));
  // Oito colunas na evolução (a tabela dos serviços tem nove), somando 100%.
  const evolution = html.slice(
    html.indexOf('aria-label="Evolução por medição"'),
    html.indexOf('</colgroup>', html.indexOf('aria-label="Evolução por medição"')),
  );
  const widths = [...evolution.matchAll(/width:(\d+)%/g)].map(m => Number(m[1]));
  assert.equal(widths.length, 8);
  assert.equal(
    widths.reduce((a, b) => a + b, 0),
    100,
  );
  for (const p of r.series) assert.ok(html.includes(`>${formatIdp(p.idpCurrent!)}</td>`), `falta ${formatIdp(p.idpCurrent!)}`);

  const plain = printed(report('m2'));
  assert.ok(!plain.includes('IDP s/ prev.'));
  assert.ok(!plain.includes(IDP_CURRENT_LABEL));
  assert.ok(plain.includes('class="mp-evolution"'));
  assert.ok(!plain.includes('class="mp-card-note"'));
});

const idpSeries = (d: LobData) =>
  renderToStaticMarkup(
    createElement(IdpSeries, {
      performance: lobPerformance(d),
      costsHref: '/obras/obra-1/longo-prazo?visao=custos',
      readOnly: false,
      costsUnavailable: false,
    }),
  );

test('Medições, quadro "IDP por medição": com linha de base, uma linha do IDP sobre o previsto em cada medição salva', () => {
  const d = withBaseline();
  const series = lobPerformance(d).series;
  const html = idpSeries(d);
  assert.equal(html.match(/data-testid="medicoes-idp-previsto"/g)?.length, 2);
  for (const p of series) {
    const tone = IDP_TONE_LABEL[idpTone(p.idpCurrent!)];
    assert.ok(html.includes(`${IDP_CURRENT_LABEL} <b class="text-slate-700">${formatIdp(p.idpCurrent!)}</b> · ${tone}`), `M${p.number}`);
    // O número principal (com a faixa) continua sendo o da linha de base.
    assert.ok(html.includes(`${formatIdp(p.idp!)} · ${IDP_TONE_LABEL[idpTone(p.idp!)]}`), `M${p.number}`);
  }
  assert.ok(html.includes('contra a linha de base “Prevision”'));
  assert.ok(html.includes(`Abaixo de cada medição, o ${IDP_CURRENT_LABEL}: ${IDP_CURRENT_HINT}.`));

  const plain = idpSeries(data());
  assert.ok(!plain.includes('medicoes-idp-previsto'));
  assert.ok(!plain.includes(IDP_CURRENT_LABEL));
});

test('Custos, cartão do IDP: a linha do IDP sobre o previsto só com linha de base manual', () => {
  const performance = lobPerformance(withBaseline());
  const point = performance.point!;
  const html = renderToStaticMarkup(createElement(CostsIdpCurrent, { performance }));
  assert.ok(html.includes('data-testid="custos-idp-previsto"'));
  assert.ok(
    html.includes(
      `${IDP_CURRENT_LABEL} <b class="text-slate-700">${formatIdp(point.idpCurrent!)}</b> (${IDP_TONE_LABEL[idpTone(point.idpCurrent!)]})`,
    ),
    html,
  );
  assert.match(html, /÷ .*% pelo cronograma atual/);
  assert.equal(renderToStaticMarkup(createElement(CostsIdpCurrent, { performance: lobPerformance(data()) })), '');
});
