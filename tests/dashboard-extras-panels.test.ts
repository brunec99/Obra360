import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { referenceOf } from '../src/modules/dashboard/model';
import { composeSummary, MAX_KPIS } from '../src/modules/dashboard/summary';
import {
  coverageLabel,
  coverageTone,
  crewShareLabel,
  crewSummaryText,
  dailyResponsiblesText,
  dailyWithoutResponsible,
  DETAIL_FLOW,
  flowColumns,
  flowSheets,
  headcountSummary,
  idpCurrentText,
  missingText,
  periodIn,
  restrictionsSummary,
  safetySummary,
  type FlowItem,
} from '../src/modules/dashboard/extras/extras-summary';
import {
  BalancePanel,
  ChecklistPanel,
  controlDetailItems,
  CostPanel,
  CREW_PAPER_ROWS,
  DailyPanel,
  DailyResponsiblesLine,
  DAILY_PAPER_ROWS,
  DetailColumn,
  detailFlowItem,
  HeadcountPanel,
  ProductionPanel,
  RestrictionsPanel,
  SafetyPanel,
  deathAverageHint,
  deathOpenHint,
  SCREEN_ROWS,
  type ExtrasPanelContext,
} from '../src/modules/dashboard/extras/panels';
import type { PortfolioSafety } from '../src/modules/dashboard/portfolio/types';
import type {
  ChecklistBlock,
  CostBlock,
  DailyBlock,
  DailyCrewBlock,
  HeadcountBlock,
  HeadcountRankItem,
  LegalizationBlock,
  LobBlock,
  ProductionBlock,
  RestrictionsBlock,
  WorkdayCoverage,
} from '../src/modules/dashboard/extras/types';

/** Quadros de 12/11/2026 na aba 0: as faixas dos dias lançados, os três cartões novos do resumo e a
 * renderização dos seis quadros, na tela e no papel, com dados de exemplo (os do modelo aprovado).
 * 01/12/2026: o quadro 3.4 (Diário de Obra), as listas inteiras do histograma e da produtividade ("Ver todas" na
 * tela) e as folhas "Listas completas" do PDF, com a quebra por altura fixa de linha (`flowColumns`). */

const coverage = (launched: number, expected: number, missing: string[] = []): WorkdayCoverage => ({
  expected,
  launched,
  missing,
  missingCount: expected - launched,
});
const ref = referenceOf('2026-10-26', '2026-11-12', '2025-08-04');
const ctx: ExtrasPanelContext = { periodIn: 'na semana', periodOf: 'da semana', end: '2026-10-31', filtered: false };

const headcount: HeadcountBlock = {
  manDays: 1680,
  dailyAverage: 84.2,
  peak: 103,
  peakDay: '2026-10-21',
  contractorShare: 0.71,
  coverage: coverage(20, 22, ['2026-10-09', '2026-10-30']),
  lastDay: '2026-10-29',
  series: [
    { key: '2026-10-05', label: '05/10', value: 78 },
    { key: '2026-10-12', label: '12/10', value: 82 },
    { key: '2026-10-19', label: '19/10', value: 94.4 },
    { key: '2026-10-26', label: '26/10', value: 83 },
  ],
  seriesGrain: 'semana',
  companies: [
    { name: 'Alfa Estruturas', manDays: 440, daysPresent: 20, averagePresent: 22, peak: 31, own: false },
    { name: 'ATR', manDays: 380, daysPresent: 20, averagePresent: 19, peak: 24, own: true },
  ],
  roles: [
    { name: 'Pedreiro', manDays: 620, daysPresent: 20, averagePresent: 31, peak: 40, own: false },
    { name: 'Servente', manDays: 510, daysPresent: 19, averagePresent: 26.8, peak: 33, own: false },
  ],
  notes: 7,
};
/** Sete empresas: a tela mostra 5 e "Ver todas (7)"; o papel do quadro continua com as 5 maiores. */
const company = (index: number): HeadcountRankItem => ({
  name: `Empreiteira ${String.fromCharCode(65 + index)}`,
  manDays: 300 - index * 30,
  daysPresent: 18,
  averagePresent: 15 - index,
  peak: 20 - index,
  own: false,
});
const manyCompanies: HeadcountBlock = { ...headcount, companies: Array.from({ length: 7 }, (_, index) => company(index)) };
const production: ProductionBlock = {
  entries: 146,
  measured: 90,
  pending: 56,
  manDays: 612,
  measuredShare: 90 / 146,
  coverage: coverage(19, 22, ['2026-10-09', '2026-10-16', '2026-10-30']),
  lastDay: '2026-10-29',
  services: [
    {
      key: 'alvenaria de vedacao',
      name: 'Alvenaria de vedação',
      unit: 'm²',
      quantity: 2100,
      manDays: 250,
      perManDay: 8.4,
      measured: 30,
      best: 11.5,
      worst: 5.2,
    },
    {
      key: 'reboco interno',
      name: 'Reboco interno',
      unit: 'm²',
      quantity: 1830,
      manDays: 150,
      perManDay: 12.2,
      measured: 22,
      best: 15,
      worst: 9.1,
    },
  ],
  professionals: 400,
  helpers: 212,
  contractors: [
    { key: 'gama', name: 'Gama Acabamentos', entries: 80, measured: 52, manDays: 330, services: 4 },
    { key: 'delta', name: 'Delta Alvenaria', entries: 66, measured: 38, manDays: 282, services: 3 },
  ],
  unmeasured: [{ key: 'contrapiso', name: 'Contrapiso', entries: 20, manDays: 96 }],
  notes: 9,
};
const daily: DailyBlock = {
  reports: 20,
  sent: 17,
  drafts: 3,
  failed: 1,
  coverage: coverage(19, 22, ['2026-10-09', '2026-10-16', '2026-10-30']),
  lastDay: '2026-10-30',
  lastSentDay: '2026-10-28',
  weather: { fine: 12, light_rain: 4, heavy_rain: 2, unworkable: 1 },
  shifts: { morning: 19, afternoon: 18, night: 0 },
  rainfall: 46.5,
  rainfallDays: 7,
  tasks: 85,
  tasksFromPlan: 61,
  events: 6,
  eventTypes: [
    { label: 'Visita técnica', count: 4 },
    { label: 'Acidente sem afastamento', count: 2 },
  ],
  equipment: { in_use: 120, idle: 30, out_of_order: 6 },
  equipmentTypes: [
    { label: 'Betoneira', quantity: 60, outOfOrder: 4 },
    { label: 'Grua', quantity: 40, outOfOrder: 0 },
  ],
  photos: 48,
  photosPending: 5,
};
const restrictions: RestrictionsBlock = {
  asOf: '2026-10-31',
  open: 23,
  byStatus: { todo: 12, doing: 8, paused: 3 },
  overdue: 4,
  startOverdue: 3,
  doneInPeriod: 11,
  cancelledInPeriod: 1,
  createdInPeriod: 9,
  byResponsible: [
    { name: 'Carla', open: 8, overdue: 2 },
    { name: 'Diego', open: 6, overdue: 0 },
  ],
  byTag: [
    { tag: 'mat', label: 'MAT', open: 10, overdue: 2 },
    { tag: 'eqp', label: 'EQP', open: 0, overdue: 0 },
    { tag: 'mo', label: 'MO', open: 6, overdue: 1 },
    { tag: 'sst', label: 'SST', open: 0, overdue: 0 },
    { tag: 'metodo', label: 'Método', open: 4, overdue: 0 },
    { tag: null, label: 'Sem etiqueta', open: 3, overdue: 1 },
  ],
};
const lob: LobBlock = {
  status: 'ok',
  idp: 0.932,
  real: 41,
  planned: 44,
  measurementDate: '2026-10-28',
  measurementNumber: 7,
  weighting: 'cost',
  baselineName: 'LB 2',
};
const legalization: LegalizationBlock = {
  milestones: { done: 9, total: 31 },
  late: 2,
  tasks: { done: 40, total: 120 },
  next: { name: 'Vistoria do Corpo de Bombeiros', date: '2026-11-18' },
  deliveryDate: '2027-06-30',
  forecast: '2027-07-09',
  lateDays: 7,
};
const safety: PortfolioSafety = {
  open: 12,
  openAtStart: 5,
  openOver7: 4,
  opened: 38,
  resolved: 31,
  averageDaysToResolve: 5.2,
  death: { open: 0, resolved: 0 },
  byConsequence: [0, 3, 10, 20, 5, 0],
  byType: [
    { key: 't1', label: 'Trabalho em altura', count: 14 },
    { key: '__vazio__', label: 'Sem tipo', count: 3 },
  ],
};
const checklist: ChecklistBlock = {
  equipment: 14,
  due: 21,
  pending: 4,
  pendingList: [
    { equipmentId: 'e2', modelId: 'm-dia', equipment: 'Betoneira 02', model: 'Betoneira — diário', frequency: 'daily' },
    { equipmentId: 'e7', modelId: 'm-sem', equipment: 'Elevador cremalheira', model: 'Elevador — semanal', frequency: 'weekly' },
  ],
  runsInPeriod: 96,
  runsWithNonConformity: 5,
  nonConformities: 6,
};

test('dias lançados: 90% ou mais em verde, 70% a 89% em âmbar, abaixo em vermelho, sem dia esperado neutro', () => {
  assert.equal(coverageTone(coverage(20, 22)), 'good');
  assert.equal(coverageTone(coverage(18, 20)), 'good');
  assert.equal(coverageTone(coverage(19, 22)), 'warn');
  assert.equal(coverageTone(coverage(7, 10)), 'warn');
  assert.equal(coverageTone(coverage(12, 22)), 'bad');
  assert.equal(coverageTone(coverage(0, 0)), 'neutral');
  // A faixa nunca sai só em cor.
  for (const sample of [coverage(20, 22), coverage(19, 22), coverage(12, 22), coverage(0, 0)]) assert.ok(coverageLabel(sample));
});

test('dias que faltaram: um, dois e muitos', () => {
  assert.equal(missingText(coverage(5, 5)), '');
  assert.equal(missingText(coverage(4, 5, ['2026-10-30'])), 'faltou 30/10');
  assert.equal(missingText(coverage(3, 5, ['2026-10-28', '2026-10-30'])), 'faltaram 28/10 e 30/10');
  const many = {
    expected: 22,
    launched: 12,
    missingCount: 10,
    missing: ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09'],
  };
  assert.equal(missingText(many, 3), 'faltaram 05/10, 06/10, 07/10 e mais 7');
});

test('resumo: os três cartões novos entram depois dos seis antigos, e só o efetivo ganha oração', () => {
  assert.equal(periodIn(ref), 'na semana');
  const head = headcountSummary(headcount, ref);
  assert.equal(head.kpi.module, 'histograma');
  assert.equal(head.kpi.value, '84');
  assert.equal(head.kpi.tag?.text, '20/22 dias lançados');
  assert.equal(head.kpi.tag?.tone, 'good');
  const cards = restrictionsSummary(restrictions);
  assert.equal(cards.kpi.value, '4');
  assert.equal(cards.kpi.tone, 'bad');
  assert.deepEqual(cards.sentence, []);
  const sst = safetySummary(safety, ref);
  assert.equal(sst.kpi.value, '12');
  assert.equal(sst.kpi.tag?.text, '4 há mais de 7 dias');
  assert.deepEqual(sst.sentence, []);

  const summary = composeSummary({ efetivo: head, cards, seguranca: sst });
  assert.deepEqual(
    summary.kpis.map(kpi => kpi.module),
    ['histograma', 'restricoes', 'seguranca'],
  );
  assert.equal(MAX_KPIS, 9);
  const sentence = summary.sentence.map(segment => segment.text).join('');
  // A frase usa o número arredondado do cartão.
  assert.match(sentence, /efetivo médio na semana foi de 84 pessoas por dia útil/);
  assert.match(sentence, /20 de 22 dias úteis/);
  assert.doesNotMatch(sentence, /card|apontamento/);

  const empty = headcountSummary({ ...headcount, manDays: 0, dailyAverage: 0, peak: 0, coverage: coverage(0, 5) }, ref);
  assert.equal(empty.kpi.value, '—');
  assert.equal(empty.kpi.tone, 'bad');
});

const render = (element: ReturnType<typeof createElement>) => renderToStaticMarkup(element);

test('os seis quadros renderizam na tela e no papel, com os números de exemplo', () => {
  for (const variant of ['screen', 'paper'] as const) {
    const balance = render(createElement(BalancePanel, { data: { lob, legalization }, variant, ctx }));
    assert.match(balance, /0,93/);
    assert.match(balance, /atenção/);
    assert.match(balance, /41% × 44%/);
    assert.match(balance, /peso por custo/);
    assert.match(balance, /9\/31/);
    assert.match(balance, /Vistoria do Corpo de Bombeiros/);
    assert.match(balance, /7 dias úteis de atraso/);
    assert.doesNotMatch(balance, /R\$/);

    const kanban = render(createElement(RestrictionsPanel, { data: restrictions, variant, ctx }));
    assert.match(kanban, /12 a fazer · 8 fazendo · 3 pausado/);
    assert.match(kanban, /Carla \(2 vencidos\)/);
    assert.match(kanban, /Concluídos na semana/);
    // Etiquetas (01/12/2026): todas sempre (cinco desde a EQP de 09/12/2026), SST mesmo zerada, e "Sem etiqueta" quando houver.
    assert.match(kanban, /Em aberto por etiqueta/);
    if (variant === 'screen') {
      assert.match(kanban, /MAT \(2 vencidos\)<\/span><span class="num">10</);
      assert.match(kanban, /MO \(1 vencido\)<\/span><span class="num">6</);
      assert.match(kanban, />SST<\/span><span class="num">0</);
      assert.match(kanban, />Método<\/span><span class="num">4</);
      assert.match(kanban, /class="txt none">Sem etiqueta \(1 vencido\)</);
      assert.match(kanban, /Sem etiqueta = card criado antes de a etiqueta ser obrigatória/);
    } else {
      assert.match(kanban, /title="Material">MAT <b>10<\/b> \(2 vencidos\)/);
      assert.match(kanban, /title="Segurança do trabalho">SST <b>0<\/b>/);
      assert.match(kanban, /Sem etiqueta <b>3<\/b> \(1 vencido\)/);
    }

    const crew = render(createElement(HeadcountPanel, { data: headcount, variant, ctx }));
    assert.match(crew, /20\/22/);
    assert.match(crew, /em dia/);
    assert.match(crew, /71%/);
    assert.match(crew, /faltaram 09\/10 e 30\/10/);
    assert.match(crew, /ATR \(próprio\)/);

    const output = render(createElement(ProductionPanel, { data: production, variant, ctx }));
    assert.match(output, /62%/);
    assert.match(output, /56 a medir/);
    assert.match(output, /8,4 m²\/Hd/);
    assert.match(output, /atenção/);

    const sst = render(createElement(SafetyPanel, { data: safety, variant, ctx }));
    assert.match(sst, /4 há mais de 7 dias/);
    assert.match(sst, /5,2 dias em média/);
    assert.match(sst, /Trabalho em altura/);
    // Risco de morte (09/12/2026): sem nenhum, "nenhum aberto" e a média em "—".
    assert.match(sst, /Risco de morte em aberto em 31\/10.*nenhum aberto/s);
    assert.match(sst, /Risco de morte: dias para resolver.*—.*nenhum finalizado na semana/s);
    const death = render(
      createElement(SafetyPanel, {
        data: { ...safety, death: { open: 2, oldestOpenDays: 32, resolved: 3, averageDaysToResolve: 13 / 3 } },
        variant,
        ctx,
      }),
    );
    assert.match(death, /o mais antigo há 32 dias/);
    assert.match(death, /4,3.*média dos 3 finalizados na semana/s);

    const equipment = render(createElement(ChecklistPanel, { data: checklist, variant, ctx }));
    assert.match(equipment, /17\/21/);
    assert.match(equipment, /Betoneira 02/);
    assert.match(equipment, /hoje/);
    assert.match(equipment, /E mais 2/);

    // Sem "Sem etiqueta" (nenhum card antigo em aberto), nem a explicação; nenhum aberto, o aviso.
    const tagged = render(
      createElement(RestrictionsPanel, {
        data: { ...restrictions, open: 20, byTag: restrictions.byTag.filter(item => item.tag !== null) },
        variant,
        ctx,
      }),
    );
    assert.doesNotMatch(tagged, /Sem etiqueta/);
    const none = render(createElement(RestrictionsPanel, { data: { ...restrictions, open: 0, byResponsible: [] }, variant, ctx }));
    assert.match(none, /Em aberto por etiqueta.*Nenhum card em aberto em 31\/10/s);

    // No papel cada quadro é um painel só; na tela, o corpo do módulo.
    for (const html of [balance, kanban, crew, output, sst, equipment])
      assert.match(html, variant === 'paper' ? /^<div class="dsh-panel dsh-xp">/ : /^<div class="dsh-mod-b /);
  }
});

test('1.1 durações (02/12/2026): na tela, dois cartões; no papel, uma linha; com ou sem IDP; bloco antigo sem elas', () => {
  const withDurations: LobBlock = {
    ...lob,
    planDuration: { start: '2025-06-02', finish: '2027-07-22', months: 25.7 },
    baselineDuration: { name: 'LB 2', start: '2025-06-02', finish: '2027-06-15', months: 24.5 },
  };
  const screen = render(createElement(BalancePanel, { data: { lob: withDurations }, variant: 'screen', ctx }));
  assert.match(screen, /Linha de Balanço: IDP e duração/);
  assert.match(
    screen,
    /Duração da linha de base<\/div><div class="v ">24,5 meses<\/div><div class="h">“LB 2” · 02\/06\/2025 a 15\/06\/2027/,
  );
  assert.match(
    screen,
    /Duração do planejamento<\/div><div class="v ">25,7 meses<\/div><div class="h">\+1,2 mês vs linha de base · 02\/06\/2025 a 22\/07\/2027/,
  );
  const paper = render(createElement(BalancePanel, { data: { lob: withDurations }, variant: 'paper', ctx }));
  assert.match(paper, /Duração da linha de base 24,5 meses \(“LB 2”\) · planejamento 25,7 meses \(\+1,2 mês\)\./);
  assert.doesNotMatch(paper, /class="l">Duração/);
  assert.doesNotMatch(paper, /R\$/);
  // No papel a linha toma o lugar da legenda do IDP (a folha tem altura fixa); na tela, a legenda fica.
  assert.doesNotMatch(paper, /O IDP só muda/);
  assert.match(screen, /O IDP só muda quando uma medição é fechada/);

  // Sem medição fechada a duração aparece assim mesmo; sem linha de base, o cartão diz isso.
  const noIdp = render(
    createElement(BalancePanel, {
      data: { lob: { status: 'no-measurement', weighting: 'duration', planDuration: withDurations.planDuration } },
      variant: 'screen',
      ctx,
    }),
  );
  assert.match(noIdp, /Nenhuma medição fechada até a data/);
  assert.match(noIdp, /Duração da linha de base<\/div><div class="v ">—<\/div><div class="h">sem linha de base manual/);
  assert.match(noIdp, /25,7 meses<\/div><div class="h">02\/06\/2025 a 22\/07\/2027/);
  const noIdpPaper = render(
    createElement(BalancePanel, {
      data: { lob: { status: 'no-measurement', weighting: 'duration', planDuration: withDurations.planDuration } },
      variant: 'paper',
      ctx,
    }),
  );
  assert.match(noIdpPaper, /Duração do planejamento 25,7 meses \(sem linha de base\)\./);

  // Mesma duração: "igual à linha de base", sem sinal.
  const same = render(
    createElement(BalancePanel, {
      data: { lob: { ...withDurations, planDuration: { ...withDurations.planDuration!, months: 24.5 } } },
      variant: 'screen',
      ctx,
    }),
  );
  assert.match(same, /igual à linha de base · 02\/06\/2025/);

  // Resposta antiga, sem as durações: nada de cartão vazio, e a legenda do IDP volta ao papel.
  assert.doesNotMatch(render(createElement(BalancePanel, { data: { lob }, variant: 'screen', ctx })), /Duração/);
  const oldPaper = render(createElement(BalancePanel, { data: { lob }, variant: 'paper', ctx }));
  assert.doesNotMatch(oldPaper, /Duração/);
  assert.match(oldPaper, /O IDP só muda/);
});

test('1.1 IDP sobre o previsto (12/12/2026): quarto cartão só com linha de base; o IDP e a cor seguem a linha de base', () => {
  // Linha de base "LB 2": 41% real ÷ 44% planejado = 0,93 (atenção); cronograma atual: 41% ÷ 39,8% = 1,03 (em dia).
  const both: LobBlock = { ...lob, current: 39.8, idpCurrent: 41 / 39.8 };
  const screen = render(createElement(BalancePanel, { data: { lob: both }, variant: 'screen', ctx }));
  assert.match(screen, /class="l">IDP<\/div><div class="v t-warn">0,93 <span class="dsh-tag warn">atenção<\/span>/);
  assert.match(
    screen,
    /class="l">IDP sobre o previsto<\/div><div class="v "><span style="[^"]*">1,03<\/span> <span class="dsh-tag good">em dia<\/span><\/div><div class="h">real × previsto 41% × 40%<\/div>/,
  );
  assert.match(
    screen,
    /IDP sobre o previsto: real ÷ previsto pelo cronograma atual, na mesma data e no mesmo peso; o IDP principal continua/,
  );
  // No papel, a dica curta (o cartão fica na vaga ao lado de "Medição", sem fileira nova) e sem a legenda do índice.
  const paper = render(createElement(BalancePanel, { data: { lob: both }, variant: 'paper', ctx }));
  assert.match(
    paper,
    /class="l">IDP sobre o previsto<\/div><div class="v "><span[^>]*>1,03<\/span>[^]*?<div class="h">previsto 40%<\/div>/,
  );
  assert.doesNotMatch(paper, /real ÷ previsto pelo cronograma atual/);
  assert.equal(paper.match(/class="dsh-mini"/g)?.length, 1);
  assert.equal(paper.match(/<div class="l">/g)?.length, 4, 'IDP, real × planejado, medição e IDP sobre o previsto');
  // O resumo do módulo (subtítulo da aba 0) usa o mesmo texto.
  assert.equal(idpCurrentText(both), 'IDP sobre o previsto 1,03 (em dia)');

  // Sem linha de base o bloco não traz o segundo índice: três cartões, nada de "sobre o previsto".
  for (const variant of ['screen', 'paper'] as const) {
    const html = render(createElement(BalancePanel, { data: { lob: { ...lob, baselineName: undefined } }, variant, ctx }));
    assert.doesNotMatch(html, /sobre o previsto/);
  }
  assert.equal(idpCurrentText(lob), '');
  // Sem IDP (nada planejado pela linha de base), o segundo índice também não aparece sozinho.
  assert.equal(idpCurrentText({ ...both, idp: undefined }), '');
});

test('quadros com recorte ativo avisam que mostram a obra inteira; sem dado, dizem o motivo', () => {
  const filtered = { ...ctx, filtered: true };
  for (const variant of ['screen', 'paper'] as const)
    assert.match(render(createElement(HeadcountPanel, { data: headcount, variant, ctx: filtered })), /não segue o recorte de empreiteiro/);
  assert.doesNotMatch(render(createElement(HeadcountPanel, { data: headcount, variant: 'screen', ctx })), /não segue o recorte/);

  const onlyLegalization = render(createElement(BalancePanel, { data: { legalization }, variant: 'screen', ctx }));
  assert.match(onlyLegalization, /Sem Linha de Balanço nesta obra/);
  const noIdp = render(
    createElement(BalancePanel, { data: { lob: { status: 'no-measurement', weighting: 'duration' } }, variant: 'screen', ctx }),
  );
  assert.match(noIdp, /Nenhuma medição fechada até a data/);
  assert.match(noIdp, /Sem Gantt de legalização/);
  // 22/12/2026: sem linha de base manual não há IDP, e o quadro diz por quê.
  for (const variant of ['screen', 'paper'] as const) {
    const noBaseline = render(createElement(BalancePanel, { data: { lob: { status: 'no-baseline', weighting: 'cost' } }, variant, ctx }));
    assert.match(noBaseline, /Sem linha de base manual: sem IDP\. O IDP compara o real com a linha de base salva na aba 1\.1\./);
    assert.doesNotMatch(noBaseline, /cronograma atual/);
  }

  const clean = render(createElement(ChecklistPanel, { data: { ...checklist, pending: 0, pendingList: [] }, variant: 'screen', ctx }));
  assert.match(clean, /Nenhum checklist vencido hoje/);
  // Com a obra, na tela (09/12/2026, pedido da equipe de SST): "4 vencidos hoje" abre a aba 4.2 e cada item de
  // "Vencidos hoje" abre o preenchimento dele; sem a obra ou no papel, nada é link.
  const linked = render(createElement(ChecklistPanel, { data: checklist, variant: 'screen', ctx, workId: 'w1' }));
  assert.match(linked, /<a [^>]*href="\/obras\/w1\/checklist"[^>]*>4 vencidos hoje<\/a>/);
  assert.match(linked, /<a [^>]*href="\/obras\/w1\/checklist\?preencher=e2&amp;checklist=m-dia"[^>]*>Betoneira 02<\/a>/);
  assert.match(linked, /<a [^>]*href="\/obras\/w1\/checklist\?preencher=e7&amp;checklist=m-sem"[^>]*>Elevador cremalheira<\/a>/);
  assert.match(linked, /E mais 2, em <a [^>]*href="\/obras\/w1\/checklist"[^>]*>Checklists de hoje<\/a>\./);
  assert.match(linked, /Clique num deles para preencher/);
  assert.doesNotMatch(render(createElement(ChecklistPanel, { data: checklist, variant: 'paper', ctx, workId: 'w1' })), /<a /);
  assert.doesNotMatch(render(createElement(ChecklistPanel, { data: checklist, variant: 'screen', ctx })), /<a /);
});

test('3.4 Diário de Obra: todos os campos, na tela e no papel', () => {
  for (const variant of ['screen', 'paper'] as const) {
    const html = render(createElement(DailyPanel, { data: daily, variant, ctx }));
    assert.match(html, variant === 'paper' ? /^<div class="dsh-panel dsh-xp">/ : /^<div class="dsh-mod-b /);
    assert.match(html, /Diários da semana/);
    if (variant === 'paper') assert.match(html, /<h3>Aba 3\.4 · Diário de Obra<\/h3>/);
    // Diários do período: enviados, rascunhos e recusados.
    assert.match(html, /17 enviados · 3 em rascunho/);
    assert.match(html, /Enviados ao Sienge/);
    assert.match(html, /Recusados pelo Sienge/);
    assert.match(html, /rascunhos com a última tentativa recusada/);
    // Dias com diário: a mesma pílula do histograma (19 de 22 = 86%, âmbar) e os dias que faltaram.
    assert.match(html, /Dias com diário/);
    assert.match(html, /19\/22 <span class="dsh-tag warn">atenção<\/span>/);
    assert.match(html, /Sem diário: faltaram 09\/10, 16\/10 e 30\/10/);
    assert.match(html, /último enviado: 28\/10\/2026/);
    // Clima por dia, com os rótulos do domínio; o diário sem turno é avisado.
    for (const label of ['Aberto <b>12</b>', 'Chuva leve <b>4</b>', 'Chuva forte <b>2</b>', 'Impraticável <b>1</b>'])
      assert.ok(html.includes(label), label);
    assert.match(html, /1 diário sem turno não entra no clima/);
    // Turnos, chuva, atividades, ocorrências, equipamentos e fotos.
    assert.match(html, /Manhã/);
    assert.match(html, /Noite/);
    assert.match(html, /46,5 mm/);
    assert.match(html, /em 7 diários/);
    assert.match(html, /61 do curto prazo/);
    assert.match(html, /Visita técnica/);
    assert.match(html, /Acidente sem afastamento/);
    for (const label of ['Em uso <b>120</b>', 'Parado <b>30</b>', 'Quebrado <b>6</b>']) assert.ok(html.includes(label), label);
    assert.match(html, /Betoneira/);
    assert.match(
      html,
      /Betoneira<\/span><span role="cell" class="num">60<\/span><span role="cell" class="num plain"><span class="t-bad">4<\/span>/,
    );
    assert.match(html, /5 ainda não foram ao Sienge/);
  }
  const quiet = render(
    createElement(DailyPanel, {
      data: {
        ...daily,
        reports: 0,
        sent: 0,
        drafts: 0,
        failed: 0,
        weather: { fine: 0, light_rain: 0, heavy_rain: 0, unworkable: 0 },
        rainfallDays: 0,
        eventTypes: [],
        equipment: { in_use: 0, idle: 0, out_of_order: 0 },
        equipmentTypes: [],
        photos: 0,
        photosPending: 0,
      },
      variant: 'screen',
      ctx,
    }),
  );
  assert.match(quiet, /Nenhum diário com turno na semana/);
  assert.match(quiet, /Nenhuma ocorrência nem equipamento nos diários na semana/);
  assert.match(quiet, /índice não informado/);
  assert.match(quiet, /nenhuma recusa/);
});

test('3.4 no papel: ocorrências e equipamentos até o limite da folha, o resto nas listas completas', () => {
  const many = {
    ...daily,
    eventTypes: Array.from({ length: DAILY_PAPER_ROWS + 3 }, (_, index) => ({ label: `Ocorrência ${index + 1}`, count: 30 - index })),
  };
  const paper = render(createElement(DailyPanel, { data: many, variant: 'paper', ctx }));
  assert.match(paper, new RegExp(`Ocorrência ${DAILY_PAPER_ROWS}<`));
  assert.doesNotMatch(paper, new RegExp(`Ocorrência ${DAILY_PAPER_ROWS + 1}<`));
  assert.match(paper, /E mais 3: a lista inteira está na folha &quot;Listas completas&quot;/);
  const screen = render(createElement(DailyPanel, { data: many, variant: 'screen', ctx }));
  assert.match(screen, new RegExp(`Ver todas \\(${DAILY_PAPER_ROWS + 3}\\)`));
  assert.doesNotMatch(screen, /Ocorrência 6</);
  const items = controlDetailItems({ daily: many }, ctx);
  assert.deepEqual(
    items.map(item => item.key),
    ['ocorrencias'],
  );
  // Listas curtas cabem na folha do diário e não se repetem.
  assert.deepEqual(controlDetailItems({ daily }, ctx), []);
});

test('3.2 histograma: todas as empresas e funções com as contas, observações e "Ver todas" na tela', () => {
  const screen = render(createElement(HeadcountPanel, { data: headcount, variant: 'screen', ctx }));
  assert.match(screen, /role="table" aria-label="Empresas do histograma"/);
  assert.match(screen, /role="table" aria-label="Funções do histograma"/);
  assert.match(screen, /Alfa Estruturas<\/span><span role="cell" class="muted">empreiteiro/);
  assert.match(screen, /ATR<\/span><span role="cell" class="muted">próprio/);
  // Pedreiro: 620 homens-dia, 20 dias, média 31, pico 40; Servente com média de uma casa.
  assert.match(
    screen,
    /Pedreiro<\/span><span role="cell" class="num">620<\/span><span role="cell" class="num plain">20<\/span><span role="cell" class="num plain">31<\/span><span role="cell" class="num plain">40</,
  );
  assert.match(screen, /26,8/);
  assert.match(screen, /Observações/);
  assert.match(screen, /linhas com falta, atestado ou day off/);
  assert.doesNotMatch(screen, /Ver todas/);

  const long = render(createElement(HeadcountPanel, { data: manyCompanies, variant: 'screen', ctx }));
  assert.match(long, /Ver todas \(7\)/);
  assert.match(long, /aria-expanded="false"/);
  assert.match(long, /Empreiteira E/);
  assert.doesNotMatch(long, /Empreiteira F/);

  // O papel do quadro fica do tamanho de antes: as 5 maiores no gráfico, sem as tabelas nem as observações.
  const paper = render(createElement(HeadcountPanel, { data: manyCompanies, variant: 'paper', ctx }));
  assert.match(paper, /Empreiteira E/);
  assert.doesNotMatch(paper, /Empreiteira F/);
  assert.doesNotMatch(paper, /Pedreiro|Observações|Ver todas/);
  assert.equal(SCREEN_ROWS, 5);
});

test('3.3 produtividade: serviços com melhor e pior, profissionais × ajudantes, empreiteiros e a medir', () => {
  const screen = render(createElement(ProductionPanel, { data: production, variant: 'screen', ctx }));
  assert.match(screen, /role="table" aria-label="Serviços medidos"/);
  assert.match(screen, /2\.100 m²/);
  assert.match(screen, /8,4 m²\/Hd<\/span><span role="cell" class="num plain">11,5<\/span><span role="cell" class="num plain">5,2</);
  assert.match(screen, /400 × 212/);
  assert.match(
    screen,
    /Gama Acabamentos<\/span><span role="cell" class="num plain">80<\/span><span role="cell" class="num plain">52<\/span><span role="cell" class="num">330<\/span><span role="cell" class="num plain">4</,
  );
  assert.match(screen, /Contrapiso<\/span><span role="cell" class="num plain">20<\/span><span role="cell" class="num">96</);
  assert.match(screen, /linhas com Obs\./);

  const paper = render(createElement(ProductionPanel, { data: production, variant: 'paper', ctx }));
  assert.match(paper, /8,4 m²\/Hd/);
  assert.match(paper, /400 × 212/);
  assert.doesNotMatch(paper, /Gama Acabamentos|Contrapiso|Melhor/);
});

test('listas completas: as listas de cada módulo, na ordem do menu, com as observações', () => {
  const items = controlDetailItems({ headcount, production, daily }, ctx);
  assert.deepEqual(
    items.map(item => item.key),
    ['empresas', 'funcoes', 'histograma-obs', 'produtividade-obs', 'servicos', 'empreiteiros', 'a-medir'],
  );
  const notes = items.filter(item => item.kind === 'note').map(item => (item.kind === 'note' ? item.text : ''));
  assert.match(notes[0], /7 linhas do histograma na semana com "Observação"/);
  assert.match(notes[1], /9 linhas da produtividade na semana com "Obs\."/);
  // Módulo sem nenhuma lista nem observação não entra.
  const empty = { ...production, services: [], contractors: [], unmeasured: [], notes: 0 };
  assert.deepEqual(controlDetailItems({ production: empty }, ctx), []);
});

test('flowColumns: quebra as listas entre colunas sem passar da altura, cobrindo cada linha uma vez', () => {
  const table = (rows: number): FlowItem => ({ rows, overhead: 4, split: true });
  const note: FlowItem = { rows: 0, overhead: 3, split: false };
  // Tudo cabe numa coluna.
  assert.deepEqual(flowColumns([table(2), note]), [
    [
      { item: 0, from: 0, to: 2 },
      { item: 1, from: 0, to: 0 },
    ],
  ]);
  // Uma lista longa continua nas colunas seguintes (33 linhas − 4 do cabeçalho = 29 por coluna).
  assert.deepEqual(flowColumns([table(70)]), [
    [{ item: 0, from: 0, to: 29 }],
    [{ item: 0, from: 29, to: 58 }],
    [{ item: 0, from: 58, to: 70 }],
  ]);
  // Menos de 3 linhas livres não começam uma lista; a nota não quebra.
  assert.deepEqual(flowColumns([table(24), table(10)]), [[{ item: 0, from: 0, to: 24 }], [{ item: 1, from: 0, to: 10 }]]);
  assert.deepEqual(flowColumns([table(27), note]), [[{ item: 0, from: 0, to: 27 }], [{ item: 1, from: 0, to: 0 }]]);

  const sizes = [table(42), note, table(61), note, table(8), table(1), table(130), table(0), table(29)];
  const columns = flowColumns(sizes);
  for (const column of columns) {
    const used = column.reduce(
      (sum, piece, index) => sum + (index ? DETAIL_FLOW.gap : 0) + sizes[piece.item].overhead + piece.to - piece.from,
      0,
    );
    assert.ok(used <= DETAIL_FLOW.capacity, `coluna com ${used} linhas`);
  }
  sizes.forEach((size, index) => {
    const pieces = columns.flat().filter(piece => piece.item === index);
    assert.ok(pieces.length >= 1);
    assert.equal(pieces[0].from, 0);
    assert.equal(pieces.at(-1)!.to, size.rows);
    for (let i = 1; i < pieces.length; i++) assert.equal(pieces[i].from, pieces[i - 1].to);
  });
  const sheets = flowSheets(sizes);
  assert.equal(sheets.length, Math.ceil(columns.length / 2));
  assert.ok(sheets.every(sheet => sheet.length >= 1 && sheet.length <= DETAIL_FLOW.columnsPerSheet));
});

test('listas completas no papel: a continuação repete o título e o cabeçalho, com as linhas certas', () => {
  const items = controlDetailItems({ headcount: { ...manyCompanies, roles: [], notes: 0 } }, ctx);
  const [first, second] = flowColumns(items.map(detailFlowItem), { ...DETAIL_FLOW, capacity: 8 });
  const html1 = render(createElement(DetailColumn, { items, pieces: first }));
  assert.match(html1, /^<div class="dsh-panel dsh-xd">/);
  assert.match(html1, /3\.2 Histograma · 7 empresas<\/h5>/);
  assert.match(html1, /Empreiteira D/);
  assert.doesNotMatch(html1, /Empreiteira E/);
  const html2 = render(createElement(DetailColumn, { items, pieces: second }));
  assert.match(html2, /3\.2 Histograma · 7 empresas \(continuação\)<\/h5>/);
  assert.match(html2, /role="columnheader"/);
  assert.match(html2, /Empreiteira E/);
  assert.match(html2, /Empreiteira G/);
  assert.doesNotMatch(html2, /Empreiteira D/);
});

/** Custo como estava em produção em 01/12/2026: orçamento do Sienge todo em itens sem pacote, peso por duração. */
const costToday: CostBlock = {
  services: 42,
  servicesWithCost: 0,
  unassignedItems: 318,
  weighting: 'duration',
  real: 41,
  planned: 44,
  measurementDate: '2026-10-28',
  measurementNumber: 7,
  siengeLinked: true,
  money: { budget: 0, unassigned: 48_400_000 },
};
const costReady: CostBlock = {
  ...costToday,
  servicesWithCost: 42,
  unassignedItems: 0,
  weighting: 'cost',
  money: { budget: 10_000_000, unassigned: 0, earned: 4_100_000, plannedValue: 4_400_000 },
};

test('1.1 Custo: orçamento carregado e % apropriado antes do valor agregado; com ele, o desvio em reais', () => {
  for (const variant of ['screen', 'paper'] as const) {
    const today = render(createElement(CostPanel, { data: costToday, variant, ctx }));
    assert.match(today, /41% × 44%/);
    assert.match(today, /peso por duração/);
    assert.match(today, /Orçamento carregado<\/span><span role="cell" class="num">R\$\s48\.400\.000,00/);
    assert.match(today, /Apropriado aos pacotes/);
    assert.match(today, />0%</);
    assert.match(today, /0\/42/);
    assert.match(today, /318/);
    assert.match(today, /nº 7/);
    assert.match(today, /Ligado/);
    assert.match(today, /O valor agregado aparece quando o orçamento for apropriado aos pacotes na visão Custos/);
    assert.doesNotMatch(today, /Valor agregado \(|Desvio \(/);

    const ready = render(createElement(CostPanel, { data: costReady, variant, ctx }));
    assert.match(ready, /peso por custo/);
    assert.match(ready, />100%</);
    assert.match(ready, /Valor agregado \(apropriado × % real\)<\/span><span role="cell" class="num">R\$\s4\.100\.000,00/);
    // Desvio = 4,1 mi − 4,4 mi; agregado ÷ planejado = 0,93, a faixa "atenção" do IDP.
    assert.match(ready, /<span class="t-warn">−R\$\s300\.000,00<\/span>/);
    assert.doesNotMatch(ready, /O valor agregado aparece/);
  }
  // Papel Consulta: sem reais, só percentuais e contagens.
  const viewer = render(createElement(CostPanel, { data: { ...costReady, money: undefined }, variant: 'screen', ctx }));
  assert.doesNotMatch(viewer, /R\$/);
  assert.doesNotMatch(viewer, /Apropriado aos pacotes/);
  assert.match(viewer, /42\/42/);
  assert.match(viewer, /não aparecem para o papel Consulta/);
  // 22/12/2026 (regra do usuário): com orçamento em parte dos pacotes, o peso já é o custo e o valor agregado sai; o
  // cartão dos pacotes diz que os sem orçamento próprio pesam só o indireto.
  const partial = render(
    createElement(CostPanel, {
      data: {
        ...costToday,
        servicesWithCost: 30,
        weighting: 'cost',
        money: { budget: 30_000_000, unassigned: 18_400_000, earned: 19_800_000, plannedValue: 21_300_000 },
      },
      variant: 'screen',
      ctx,
    }),
  );
  assert.match(partial, /62%/);
  assert.match(partial, /30\/42/);
  assert.match(partial, /os sem orçamento próprio pesam só o indireto/);
  assert.match(partial, /Valor agregado \(apropriado × % real\)/);
  assert.doesNotMatch(partial, /O valor agregado (aparece|só sai)/);
  // Orçamento apropriado somando zero: o peso fica na duração e o quadro diz por quê.
  const zero = render(
    createElement(CostPanel, { data: { ...costToday, servicesWithCost: 42, money: { budget: 0, unassigned: 0 } }, variant: 'screen', ctx }),
  );
  assert.match(zero, /soma zero: o peso segue a duração/);
  // Sem linha de base manual: sem real × planejado nem agregado, e o motivo no lugar.
  for (const variant of ['screen', 'paper'] as const) {
    const noBaseline = render(
      createElement(CostPanel, {
        data: {
          ...costReady,
          status: 'no-baseline',
          real: undefined,
          planned: undefined,
          measurementDate: undefined,
          measurementNumber: undefined,
          money: { budget: 10_000_000, unassigned: 0 },
        },
        variant,
        ctx,
      }),
    );
    assert.match(noBaseline, /sem linha de base · peso por custo/);
    assert.match(noBaseline, /Sem linha de base manual: o planejado e o valor agregado saem contra a linha de base/);
    assert.doesNotMatch(noBaseline, /nenhuma fechada até|primeira medição fechada/);
  }
});

test('3.4 sem ocorrência nem equipamento no período: a faixa some e o quadro diz isso numa linha', () => {
  const html = render(
    createElement(DailyPanel, {
      data: {
        ...daily,
        events: 0,
        eventTypes: [],
        equipment: { in_use: 0, idle: 0, out_of_order: 0 },
        equipmentTypes: [],
        rainfall: 0,
        rainfallDays: 0,
      },
      variant: 'screen',
      ctx,
    }),
  );
  assert.equal(html.match(/class="dsh-mod-b /g)?.length, 1);
  assert.doesNotMatch(html, /Ocorrências por tipo|Equipamentos por tipo/);
  assert.match(html, /Nenhuma ocorrência nem equipamento nos diários na semana/);
  assert.match(html, /nenhuma na semana/);
});

// ─── 3.4 · Mão de obra no Sienge (14/12/2026) ────────────────────────────────────────────────────────

const crew: DailyCrewBlock = {
  reports: 3,
  listed: 52,
  toSienge: 47,
  wildcard: 5,
  excluded: 5,
  share: 90.4,
  excludedCompanies: [
    { name: 'ESS Pinturas LTDA', personDays: 4 },
    { name: 'Rosa Construtora', personDays: 1 },
  ],
  wildcardCompanies: [
    { name: 'LIMA', personDays: 3 },
    { name: 'IMPERMAD', personDays: 2 },
  ],
  unlinkedCompanies: 2,
};

test('mão de obra no Sienge, textos: "47 de 52 (90%) · 5 no coringa · 5 de fora"; com alguém de fora nunca 100%', () => {
  assert.equal(crewSummaryText(crew), '47 de 52 (90%) · 5 no coringa · 5 de fora');
  assert.equal(crewSummaryText({ listed: 24, toSienge: 24, wildcard: 5, excluded: 0 }), '24 de 24 (100%) · 5 no coringa · 0 de fora');
  assert.equal(crewShareLabel({ listed: 1000, toSienge: 999, excluded: 1 }), '99%');
  assert.equal(crewSummaryText({ listed: 0, toSienge: 0, wildcard: 0, excluded: 0 }), 'nenhuma pessoa na lista no envio');
});

test('3.4 mão de obra no Sienge: na tela, a terceira faixa com os números, "De fora" e "No coringa"; no papel, um bloco', () => {
  const screen = render(createElement(DailyPanel, { data: { ...daily, crew }, variant: 'screen', ctx }));
  assert.equal(screen.match(/class="dsh-mod-b /g)?.length, 3);
  assert.match(screen, /Mão de obra no Sienge/);
  assert.match(screen, /nos diários enviados desde 14\/12\/2026/);
  assert.match(screen, /aria-label="Mão de obra no Sienge: 47 de 52 \(90%\) · 5 no coringa · 5 de fora"/);
  assert.match(screen, /47 de 52 <span class="dsh-tag warn">90%<\/span>/);
  assert.match(screen, /pessoas·dia em 3 diários/);
  assert.match(screen, /De fora<\/div><div class="v t-bad">5</);
  // Empresas sem ligação hoje, em âmbar.
  assert.match(screen, /Empresas sem ligação<\/div><div class="v t-warn">2</);
  assert.match(screen, /De fora do Sienge/);
  assert.match(screen, /ESS Pinturas LTDA<\/span><span role="cell" class="num">4</);
  assert.match(screen, /No coringa/);
  assert.match(screen, /LIMA<\/span><span role="cell" class="num">3</);

  const paper = render(createElement(DailyPanel, { data: { ...daily, crew }, variant: 'paper', ctx }));
  assert.equal(paper.match(/class="dsh-mod-b /g), null);
  assert.match(paper, /<h5>Mão de obra no Sienge<\/h5>/);
  assert.match(paper, /Empresas de fora e no coringa do Sienge/);
  assert.match(paper, /<span class="t-bad">de fora<\/span>/);
  assert.match(paper, /IMPERMAD/);
  // Quatro empresas cabem; a lista inteira não se repete.
  assert.equal(crew.excludedCompanies.length + crew.wildcardCompanies.length, CREW_PAPER_ROWS);
  assert.doesNotMatch(paper, /as listas inteiras estão na folha/);
  assert.deepEqual(controlDetailItems({ daily: { ...daily, crew } }, ctx), []);

  // Período antigo (sem a seção): o quadro fica como antes.
  assert.doesNotMatch(render(createElement(DailyPanel, { data: daily, variant: 'screen', ctx })), /Mão de obra no Sienge/);
});

test('3.4 mão de obra no Sienge: todos foram (verde, ninguém de fora); só empresas sem ligação; listas longas no PDF', () => {
  const all: DailyCrewBlock = {
    reports: 1,
    listed: 24,
    toSienge: 24,
    wildcard: 5,
    excluded: 0,
    share: 100,
    excludedCompanies: [],
    wildcardCompanies: [
      { name: 'LIMA', personDays: 3 },
      { name: 'IMPERMAD', personDays: 2 },
    ],
    unlinkedCompanies: 0,
  };
  const html = render(createElement(DailyPanel, { data: { ...daily, crew: all }, variant: 'screen', ctx }));
  assert.match(html, /24 de 24 <span class="dsh-tag good">100%<\/span>/);
  assert.match(html, /Ninguém ficou de fora na semana/);
  assert.match(html, /todas ligadas ao Sienge hoje/);

  const onlyUnlinked: DailyCrewBlock = {
    ...all,
    reports: 0,
    listed: 0,
    toSienge: 0,
    wildcard: 0,
    wildcardCompanies: [],
    unlinkedCompanies: 4,
  };
  delete onlyUnlinked.share;
  const quiet = render(createElement(DailyPanel, { data: { ...daily, crew: onlyUnlinked }, variant: 'screen', ctx }));
  assert.match(quiet, /Nenhum diário enviado na semana com a mão de obra registrada no envio \(o registro começou em 14\/12\/2026\)/);
  assert.match(quiet, /Empresas sem ligação<\/div><div class="v t-warn">4</);
  assert.doesNotMatch(quiet, /De fora do Sienge|No coringa/);

  const many: DailyCrewBlock = {
    ...crew,
    excludedCompanies: Array.from({ length: 6 }, (_, index) => ({ name: `Empresa ${index + 1}`, personDays: 10 - index })),
  };
  const paper = render(createElement(DailyPanel, { data: { ...daily, crew: many }, variant: 'paper', ctx }));
  assert.match(paper, new RegExp(`Empresa ${CREW_PAPER_ROWS}<`));
  assert.doesNotMatch(paper, new RegExp(`Empresa ${CREW_PAPER_ROWS + 1}<`));
  assert.match(paper, /E mais 4: as listas inteiras estão na folha &quot;Listas completas&quot;/);
  const items = controlDetailItems({ daily: { ...daily, crew: many } }, ctx);
  assert.deepEqual(
    items.map(item => [item.key, item.kind === 'table' ? item.table.rows.length : 0]),
    [
      ['sienge-de-fora', 6],
      ['sienge-coringa', 2],
    ],
  );
  assert.match(items[0].title, /3\.4 Diário de Obra · 6 empresas de fora do Sienge/);
});

test('3.4 responsáveis pelo lembrete (20/12/2026): o texto, o aviso "sem responsável" e a linha no quadro', () => {
  const two = { names: ['Ana Lima', 'Caio Souza'], blocked: 0, siengeLinked: true };
  const none = { names: [], blocked: 1, siengeLinked: true };
  const unlinked = { names: ['Ana Lima'], blocked: 0, siengeLinked: false };
  assert.equal(dailyResponsiblesText(two), 'Ana Lima e Caio Souza');
  assert.equal(dailyResponsiblesText({ ...two, names: ['Ana Lima', 'Caio Souza', 'Dora Melo'] }), 'Ana Lima, Caio Souza e Dora Melo');
  assert.equal(dailyResponsiblesText(none), 'sem responsável · 1 marcado não recebe');
  assert.equal(dailyResponsiblesText(unlinked), 'Ana Lima · sem lembrete: obra sem ligação com o Sienge');
  assert.equal(
    dailyResponsiblesText({ names: [], blocked: 2, siengeLinked: false }),
    'nenhum · 2 marcados não recebem · sem lembrete: obra sem ligação com o Sienge',
  );
  assert.equal(dailyResponsiblesText({ names: [], blocked: 0, siengeLinked: null }), 'nenhum');
  // O aviso só na obra ligada ao Sienge sem ninguém que receba; sem a informação ou sem ligação, não há aviso.
  assert.equal(dailyWithoutResponsible(none), true);
  assert.equal(dailyWithoutResponsible(two), false);
  assert.equal(dailyWithoutResponsible({ names: [], blocked: 0, siengeLinked: false }), false);
  assert.equal(dailyWithoutResponsible({ names: [], blocked: 0, siengeLinked: null }), false);
  assert.equal(dailyWithoutResponsible(undefined), false);

  assert.equal(render(createElement(DailyResponsiblesLine, { responsibles: undefined })), '');
  assert.equal(
    render(createElement(DailyResponsiblesLine, { responsibles: unlinked })),
    '<p class="dsh-legend"><span><b>Responsáveis:</b> Ana Lima · sem lembrete: obra sem ligação com o Sienge</span></p>',
  );
  for (const variant of ['screen', 'paper'] as const) {
    const named = render(createElement(DailyPanel, { data: { ...daily, responsibles: two }, variant, ctx }));
    assert.match(named, /<b>Responsáveis:<\/b> Ana Lima e Caio Souza · lembrete às 10h e às 15h/);
    const flagged = render(createElement(DailyPanel, { data: { ...daily, responsibles: none }, variant, ctx }));
    assert.match(
      flagged,
      /<p class="dsh-callout warn"><b>Sem responsável:<\/b> ninguém recebe o lembrete às 10h e às 15h \(1 marcado não recebe\)\. Marque um responsável em Configurações da obra\.<\/p>/,
    );
    // Sem a informação (banco sem a migração 0082), o quadro fica como antes.
    assert.doesNotMatch(render(createElement(DailyPanel, { data: daily, variant, ctx })), /Responsáveis:|Sem responsável/);
  }
});

test('aba 0, risco de morte: a idade do mais antigo e quantos finalizados entram na média (09/12/2026)', () => {
  assert.equal(deathOpenHint({ open: 0, resolved: 0 }), 'nenhum aberto');
  assert.equal(deathOpenHint({ open: 1, oldestOpenDays: 0, resolved: 0 }), 'aberto hoje');
  assert.equal(deathOpenHint({ open: 1, oldestOpenDays: 1, resolved: 0 }), 'há 1 dia');
  assert.equal(deathOpenHint({ open: 3, oldestOpenDays: 12, resolved: 0 }), 'o mais antigo há 12 dias');
  assert.equal(deathAverageHint({ open: 0, resolved: 0 }, 'no mês'), 'nenhum finalizado no mês');
  assert.equal(deathAverageHint({ open: 0, resolved: 1, averageDaysToResolve: 2 }, 'na semana'), 'média do único finalizado na semana');
  assert.equal(deathAverageHint({ open: 0, resolved: 4, averageDaysToResolve: 2 }, 'no trimestre'), 'média dos 4 finalizados no trimestre');
});
