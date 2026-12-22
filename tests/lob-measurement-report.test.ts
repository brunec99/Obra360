import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  emptyLobData,
  type LobActivity,
  type LobCostItem,
  type LobData,
  type LobLocal,
  type LobMeasurement,
  type LobMeasurementItem,
  type LobPhoto,
  type LobService,
} from '../src/domain/lob';
import { formatIdp, IDP_CURRENT_HINT, IDP_CURRENT_LABEL, IDP_TONE_LABEL, idpTone, lobPerformance } from '../src/domain/lob-performance';
import { CostsIdpCurrent } from '../src/modules/longo-prazo/lob/costs-view';
import { costsBadgeTitle, IdpCard, IdpWeightNote } from '../src/modules/longo-prazo/lob/lob-view';
import { MeasurementPrint } from '../src/modules/longo-prazo/lob/measurement-print';
import { IdpSeries } from '../src/modules/longo-prazo/lob/measurements-view';
import { measurementPdfFileName, measurementReport, reportSeries, signedPp } from '../src/modules/longo-prazo/lob/measurement-report';

/** PDF da medição (10/12/2026, pedido do Jonatan). Obra com Térreo e P2, Estrutura e Alvenaria de 10 dias
 * úteis, peso por duração (sem custo): M1 (06/11) mede a estrutura do térreo em 40%; M2 (20/11) leva o
 * térreo a 100% e a estrutura do P2 a 30%, com fotos; a alvenaria do térreo não é lançada; M3 (27/11) fica em
 * aberto com o P2 em 60%. Desde 22/12/2026 (regra do usuário) não há IDP sem linha de base manual: a obra de
 * exemplo tem a linha de base "Contrato", igual ao cronograma atual, para o planejado continuar o mesmo número;
 * `noBaseline()` tira as linhas de base. */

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

function rawData(): LobData {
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
/** A obra de exemplo com uma linha de base manual das datas de hoje: o planejado pela linha de base é o previsto
 * pelo cronograma atual. */
function data(): LobData {
  const d = rawData();
  d.baselines = [baselineOf(d, 'Contrato', 10)];
  return d;
}
/** A mesma obra sem linha de base manual (22/12/2026): sem IDP. */
function noBaseline(): LobData {
  return { ...rawData(), baselines: [] };
}
function baselineOf(d: LobData, name: string, durationDays: number, automatic = false): LobData['baselines'][number] {
  return {
    id: `b-${name}`,
    workId: W,
    name,
    automatic,
    snapshot: d.activities.map(a => ({ activityId: a.id, serviceId: a.serviceId, localId: a.localId, start: a.start, durationDays })),
    createdBy: 'u1',
    createdAt: NOW,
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

test('cartões: avanço com o ganho da medição, linha de base com o desvio, IDP na cor da faixa', () => {
  const r = report('m2');
  assert.equal(r.cards[0].value, '43,3%');
  assert.equal(r.cards[0].hint, '+30,0 pp nesta medição');
  assert.equal(r.cards[1].label, 'Linha de base até 20/11/2026');
  assert.equal(r.cards[1].hintTone, 'bad');
  assert.equal(r.cards[2].valueTone, 'bad');
  assert.equal(r.cards[3].value, '2');
  assert.equal(r.cards[3].hint, '3 fotos · 2 atrasados');
  assert.match(r.basis, /^Planejado pela linha de base “Contrato” · peso por duração/);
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

/** A mesma obra com uma linha de base manual de blocos de 20 dias úteis: o planejado pela linha de base fica
 * abaixo do previsto pelo cronograma atual (blocos de 10 dias), então o IDP da linha de base e o IDP sobre o
 * previsto saem diferentes. */
function withBaseline(): LobData {
  const d = rawData();
  d.baselines = [baselineOf(d, 'Prevision', 20)];
  return d;
}

test('linha de base manual: o planejado sai dela e o rodapé dos cartões diz qual', () => {
  const r = report('m2', withBaseline());
  assert.match(r.basis, /^Planejado pela linha de base “Prevision”/);
  // Blocos de 20 dias na linha de base: o planejado cai e o IDP sobe em relação à linha de base das datas de hoje.
  assert.ok(r.series[1].planned < report('m2').series[1].planned);
});
test('bloco fora da linha de base (22/12/2026): fica fora do IDP, mas entra no avanço e no planejado dos cartões', () => {
  const d = data();
  // A alvenaria do térreo não está na linha de base; em 20/11 tem 50% medido.
  d.baselines = [{ ...d.baselines[0], snapshot: d.baselines[0].snapshot.filter(e => e.activityId !== 'alv-t') }];
  d.items = [...d.items, item('m2', 'alv-t', 50, 0)];
  const r = report('m2', d);
  const last = r.series.at(-1)!;
  // Avanço da obra inteira: (100 + 30 + 50) ÷ 3; planejado pela linha de base, a alvenaria pelas datas atuais (50%).
  close(last.real, 60);
  close(last.planned, 200 / 3);
  // IDP só com a estrutura: (100 + 30) ÷ 2 = 65% contra (100 + 50) ÷ 2 = 75%.
  close(last.idp!, 65 / 75);
  assert.match(r.basis, /1 bloco fora da linha de base não entra no IDP \(33,3% do peso\)/);
  assert.equal(r.cards[0].value, '60,0%');
});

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

test('sem linha de base manual (22/12/2026): sem IDP nenhum; o PDF segue com o avanço e o previsto pelo cronograma atual', () => {
  const d = noBaseline();
  assert.equal(lobPerformance(d).status, 'no-baseline');
  const r = report('m2', d);
  assert.equal(r.withIdp, false);
  assert.equal(r.withIdpCurrent, false);
  // A evolução continua: o real é o mesmo e o planejado é o previsto pelo cronograma atual na data de cada medição.
  assert.deepEqual(
    r.series.map(p => p.number),
    [1, 2],
  );
  close(r.series[0].real, 40 / 3);
  close(r.series[1].real, 130 / 3);
  const withIdp = report('m2');
  close(r.series[1].planned, withIdp.series[1].currentPlanned!);
  close(r.series[1].gain!, 30);
  assert.ok(r.series.every(p => !('idp' in p) && !('currentPlanned' in p) && !('idpCurrent' in p)));
  assert.equal(r.cards[0].value, '43,3%');
  assert.equal(r.cards[1].label, 'Previsto até 20/11/2026');
  assert.equal(r.cards[1].value, withIdp.cards[1].value);
  assert.equal(r.cards[2].value, '—');
  assert.equal(r.cards[2].hint, 'sem linha de base manual');
  assert.equal(r.cards[2].valueTone, undefined);
  assert.equal(r.cards[2].note, undefined);
  assert.match(r.basis, /^Sem linha de base manual, não há IDP: o previsto é o do cronograma atual · peso por duração/);
  assert.ok(!r.basis.includes(IDP_CURRENT_LABEL));
  // A medição em aberto também: entra como rascunho, sem IDP.
  const open = report('m3', d);
  assert.deepEqual(
    open.series.map(p => [p.number, p.draft, p.idp]),
    [
      [1, false, undefined],
      [2, false, undefined],
      [3, true, undefined],
    ],
  );
  close(open.series[2].gain!, 10);
});

test('sem linha de base manual: as automáticas não contam (sem escolha)', () => {
  const d = noBaseline();
  d.baselines = [baselineOf(d, 'Antes de lançar o fluxo', 10, true)];
  assert.equal(lobPerformance(d).status, 'no-baseline');
  const r = report('m2', d);
  assert.equal(r.withIdp, false);
  assert.equal(r.cards[2].hint, 'sem linha de base manual');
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

  // Sem linha de base manual (22/12/2026): nem a coluna do IDP nem a do IDP sobre o previsto; "Prev." no lugar de
  // "Plan.", seis colunas somando 100%.
  const plain = printed(report('m2', noBaseline()));
  assert.ok(!plain.includes('IDP s/ prev.'));
  assert.ok(!plain.includes(IDP_CURRENT_LABEL));
  assert.ok(!/<th class="mp-r">IDP<\/th>/.test(plain));
  assert.match(plain, /<th class="mp-r">Prev\.<\/th>/);
  assert.ok(plain.includes('Previsto acumulado'));
  assert.ok(plain.includes('Prev. = previsto pelo cronograma atual; sem linha de base manual, não há IDP.'));
  assert.ok(plain.includes('class="mp-evolution"'));
  assert.ok(!plain.includes('class="mp-card-note"'));
  const plainEvolution = plain.slice(
    plain.indexOf('aria-label="Evolução por medição"'),
    plain.indexOf('</colgroup>', plain.indexOf('aria-label="Evolução por medição"')),
  );
  const plainWidths = [...plainEvolution.matchAll(/width:(\d+)%/g)].map(m => Number(m[1]));
  assert.equal(plainWidths.length, 6);
  assert.equal(
    plainWidths.reduce((a, b) => a + b, 0),
    100,
  );
  // Com a linha de base das datas de hoje, a coluna do IDP volta.
  assert.match(printed(report('m2')), /<th class="mp-r">IDP<\/th>/);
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

  // Sem linha de base manual (22/12/2026): o quadro fica sem medição nenhuma, com o motivo e o caminho para salvar.
  const plain = idpSeries(noBaseline());
  assert.ok(!plain.includes('medicoes-idp-previsto'));
  assert.ok(!plain.includes(IDP_CURRENT_LABEL));
  assert.ok(!plain.includes('Medição nº'));
  assert.ok(
    plain.includes('sem linha de base manual: salve uma em “Salvar linha de base” na Linha de Balanço e torne-a referência (cadeado)'),
    plain,
  );
  // Quem só consulta vê só o motivo, sem o convite.
  const viewer = renderToStaticMarkup(
    createElement(IdpSeries, {
      performance: lobPerformance(noBaseline()),
      costsHref: '/obras/obra-1/longo-prazo?visao=custos',
      readOnly: true,
      costsUnavailable: false,
    }),
  );
  assert.match(viewer, /<b class="text-slate-700">—<\/b> sem linha de base manual<\/p>/);
});

test('Custos, cartão do IDP: a linha do IDP sobre o previsto sai com o IDP, e sem linha de base manual some junto', () => {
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
  assert.equal(renderToStaticMarkup(createElement(CostsIdpCurrent, { performance: lobPerformance(noBaseline()) })), '');
});

// ─── Telas da Linha de Balanço com a regra de 22/12/2026 ────────────────────────────

let costSeq = 0;
const costItem = (serviceId: string | undefined, amount: number): LobCostItem => ({
  id: `c${++costSeq}`,
  workId: W,
  ...(serviceId ? { serviceId } : {}),
  description: 'Item',
  amount,
  orderIndex: costSeq,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
const withCosts = (costs: LobCostItem[], d = data()): LobData => ({ ...d, costs });
const costsHref = '/obras/obra-1/longo-prazo?visao=custos';
const note = (d: LobData, readOnly = false, costsUnavailable = false) =>
  renderToStaticMarkup(createElement(IdpWeightNote, { performance: lobPerformance(d), costsHref, readOnly, costsUnavailable }));
const card = (d: LobData, readOnly = false) =>
  renderToStaticMarkup(createElement(IdpCard, { performance: lobPerformance(d), costsHref, readOnly, costsUnavailable: false }));

test('peso (22/12/2026): com orçamento na obra, o pacote sem orçamento próprio é só um aviso em âmbar, e o IDP pesa pelo custo', () => {
  // Estrutura com R$ 900 e R$ 100 de indireto; Alvenaria sem item: pesa só os R$ 50 do indireto que cabem a ela.
  const d = withCosts([costItem('est', 900), costItem(undefined, 100)]);
  const performance = lobPerformance(d);
  assert.equal(performance.weights.mode, 'cost');
  assert.deepEqual(performance.weights.missingServiceIds, ['alv']);
  const html = note(d);
  assert.match(html, /data-testid="idp-sem-orcamento"/);
  assert.match(html, /class="mt-1 block font-semibold text-warning"/);
  assert.ok(html.includes('1 de 2 pacotes sem orçamento próprio: pesa só a parte do indireto.'), html);
  assert.match(html, /href="\/obras\/obra-1\/longo-prazo\?visao=custos">Apropriar custos<\/a>/);
  assert.doesNotMatch(html, /text-danger|Faltam custos/);
  assert.match(note(d, true), />Ver custos<\/a>/);
  // Sem indireto, o pacote sem orçamento pesa zero.
  assert.ok(note(withCosts([costItem('est', 900)])).includes('1 de 2 pacotes sem orçamento próprio: pesa zero.'));
  // Todos com orçamento: nada a avisar.
  assert.equal(note(withCosts([costItem('est', 900), costItem('alv', 100)])), '');
  // No cartão do IDP, a conta diz "peso por custo" e o aviso vem embaixo.
  const html2 = card(d);
  assert.match(html2, /contra a linha de base “Contrato” · peso por custo/);
  assert.ok(html2.includes('1 de 2 pacotes sem orçamento próprio'));
});

test('peso (22/12/2026): obra sem orçamento apropriado aos pacotes pesa pela duração, sem vermelho', () => {
  const none = note(data());
  assert.ok(none.includes('A obra não tem orçamento apropriado aos pacotes: peso por duração.'), none);
  assert.match(none, />Apropriar custos<\/a>/);
  assert.doesNotMatch(none, /text-danger|text-warning/);
  // Só o indireto não faz a obra ter orçamento.
  const indirectOnly = withCosts([costItem(undefined, 500)]);
  assert.equal(lobPerformance(indirectOnly).weights.fallback, 'missing');
  assert.ok(note(indirectOnly).includes('A obra não tem orçamento apropriado aos pacotes'));
  // Itens que somam zero e banco sem a apropriação continuam com o texto deles.
  assert.ok(note(withCosts([costItem('est', 0)])).includes('Os custos apropriados somam zero: peso por duração.'));
  assert.ok(note(data(), false, true).includes('A apropriação de custos ainda não foi ativada no banco: peso por duração.'));
});

test('cartão do IDP (22/12/2026): sem linha de base manual, "—" com o motivo; quem edita recebe o caminho para salvar uma', () => {
  const html = card(noBaseline());
  assert.match(html, /<p class="mt-1\.5 text-2xl font-bold tabular-nums text-slate-900">—<\/p>/);
  assert.ok(
    html.includes(
      '<span class="block" data-testid="idp-motivo">sem linha de base manual: salve uma em “Salvar linha de base” e torne-a referência (cadeado)</span>',
    ),
    html,
  );
  // Sem IDP, nada do IDP sobre o previsto nem do aviso do peso.
  assert.doesNotMatch(html, /idp-previsto|peso por duração|Apropriar custos/);
  assert.ok(card(noBaseline(), true).includes('data-testid="idp-motivo">sem linha de base manual</span>'));
  // Com a linha de base, o número e o IDP sobre o previsto (sempre que há IDP).
  const withIdp = card(data());
  assert.match(withIdp, /data-testid="idp-previsto"/);
  assert.match(withIdp, /contra a linha de base “Contrato”/);
  assert.doesNotMatch(withIdp, /cronograma atual · peso|contra o cronograma atual/);
});

test('selo "Custos N/M" (22/12/2026): o title diz quantos têm orçamento próprio e o que isso faz no peso', () => {
  const weights = (d: LobData) => lobPerformance(d).weights;
  assert.equal(
    costsBadgeTitle(weights(data())),
    '0 de 2 pacotes com blocos têm orçamento próprio: sem orçamento apropriado na obra, o IDP pesa pela duração',
  );
  assert.equal(
    costsBadgeTitle(weights(withCosts([costItem('est', 900), costItem(undefined, 100)]))),
    '1 de 2 pacotes com blocos têm orçamento próprio: o IDP pesa pelo custo, e os outros pesam só a parte do indireto',
  );
  assert.equal(
    costsBadgeTitle(weights(withCosts([costItem('est', 900), costItem('alv', 100)]))),
    '2 de 2 pacotes com blocos têm orçamento próprio: o IDP pesa pelo custo',
  );
  assert.equal(
    costsBadgeTitle(weights(withCosts([costItem('est', 0)]))),
    '1 de 2 pacotes com blocos têm orçamento próprio, mas os custos apropriados somam zero: o IDP pesa pela duração',
  );
  assert.equal(costsBadgeTitle(weights({ ...data(), activities: [] })), 'Custos por pacote de serviço: o peso do IDP');
});
