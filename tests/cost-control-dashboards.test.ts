import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { costControlReport, snapshotSummary } from '../src/domain/cost-control';
import type { CostAppropriation, CostBudgetLine, CostReading } from '../src/domain/cost-control-types';
import { emptyLobData, type LobActivity, type LobCostItem, type LobData, type LobService } from '../src/domain/lob';
import type { User } from '../src/domain/entities';
import { buildWeeklyReport } from '../src/domain/weekly-report';
import { buildWeeklySummary } from '../src/domain/weekly-summary';
import {
  COST_TOP_OVERRUNS,
  costCommittedBalanceFull,
  costCommittedBalanceShort,
  costControlBlockFromReport,
  costControlBlockFromSnapshot,
  costControlLine,
  costControlPortfolioOf,
  costControlPortfolioText,
  type CostSnapshotPair,
} from '../src/modules/dashboard/cost-control-block';
import { DASHBOARD_MODULES, moduleInfo, type PortfolioModule } from '../src/modules/dashboard/model';
import type { DashboardExtrasResponse, WorkExtras } from '../src/modules/dashboard/extras/types';
import { extraSources } from '../src/modules/dashboard/portfolio/extras';
import { CostControlPanel, costControlSubtitle } from '../src/modules/dashboard/extras/cost-control-panel';
import { CostControlRows } from '../src/modules/dashboard/portfolio/cost-control-charts';
import type { PortfolioData, PortfolioRow } from '../src/modules/dashboard/portfolio/types';
import { allowedExtras, EXTRAS_SECTIONS, readDashboardExtras } from '../src/infrastructure/repositories/supabase/dashboard-extras';
import { latestTwoByWork } from '../src/infrastructure/repositories/supabase/cost-portfolio';
import { createAgentDataLoader } from '../src/infrastructure/agent/global-data';
import {
  GLOBAL_TOOL_SPECS,
  runGlobalTool,
  type AgentDataLoader,
  type GlobalToolContext,
} from '../src/application/use-cases/agent-global-tools';
import { COST_TOOL_SPEC, costReport, type CostRead } from '../src/application/use-cases/agent-cost-report';
import { MANUAL_SECTIONS, findManualSections } from '../src/modules/agente/manual';

/** Controle de custos (aba 2.1, 19/12/2026) nos dashboards, no PDF, na Claudia e no resumo semanal. O acesso é a parte
 * crítica: quem não tem o módulo `custos` não recebe número nenhum (a célula nem é lida), e não só deixa de ver o
 * quadro. A leitura do banco é a do cliente Supabase de verdade, com `fetch` trocado aqui (a biblioteca procura o
 * `fetch` global a cada chamada), para conferir que a consulta das fotos nem sai sem o módulo. */

// O cliente de serviço exige as duas variáveis; a CI as define, e fora dela o teste não pode depender do ambiente.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'chave-de-teste';

const NOW = '2026-12-19T12:00:00.000Z';
const W = 'tau';
const TODAY = '2026-12-19';

const service = (id: string, name: string, orderIndex: number): LobService => ({
  id,
  workId: W,
  name,
  color: '#1a719f',
  orderIndex,
  createdAt: NOW,
  updatedAt: NOW,
});
const act = (id: string, serviceId: string): LobActivity => ({
  id,
  workId: W,
  serviceId,
  localId: `l-${id}`,
  start: '2026-11-02',
  durationDays: 10,
  createdAt: NOW,
  updatedAt: NOW,
});
let seq = 0;
const link = (code: string, serviceId: string): LobCostItem => ({
  id: `c${++seq}`,
  workId: W,
  serviceId,
  code,
  description: `Item ${code}`,
  amount: 1,
  orderIndex: seq,
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
});
const line = (wbsCode: string, amount: number): CostBudgetLine => ({
  sheetId: 1,
  wbsCode,
  code: `UC1 ${wbsCode}`,
  description: `Orçamento ${wbsCode}`,
  amount,
});
let bill = 0;
const appr = (kind: CostAppropriation['kind'], wbsCode: string, amount: number, date: string): CostAppropriation => ({
  kind,
  date,
  sheetId: 1,
  wbsCode,
  itemName: `Apropriação ${wbsCode}`,
  amount,
  document: `DOC ${++bill}`,
  documentType: kind === 'realizado' ? 'NFSE' : 'PCT',
  documentName: kind === 'realizado' ? 'NOTA FISCAL DE SERVIÇO ELETRONICA' : 'PREVISÃO FINANCEIRA DE CONTR. DE MED.',
  creditor: 'Empreiteira Alfa',
  billId: bill,
  installmentId: 1,
});

/** Alvenaria 40% medida com R$ 60 mil gastos (tendência 150 mil, estouro de 50 mil), Pintura sem medição e Fundação
 * 50% medida com R$ 30 mil (tendência 60 mil, economia de 20 mil); medição fechada em 10/12, nove dias antes de hoje. */
function lob(): LobData {
  return {
    ...emptyLobData(),
    services: [service('A', 'Alvenaria', 0), service('B', 'Pintura', 1), service('C', 'Fundação', 2)],
    activities: [act('a-A', 'A'), act('a-B', 'B'), act('a-C', 'C')],
    measurements: [
      { id: 'm1', workId: W, number: 3, date: '2026-12-10', status: 'closed', createdBy: 'u1', createdAt: NOW, updatedAt: NOW },
    ],
    items: [
      {
        id: 'i1',
        measurementId: 'm1',
        workId: W,
        activityId: 'a-A',
        value: 40,
        previousValue: 0,
        createdBy: 'u1',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'i2',
        measurementId: 'm1',
        workId: W,
        activityId: 'a-C',
        value: 50,
        previousValue: 0,
        createdBy: 'u1',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    costs: [link('UC1 01.001', 'A'), link('UC1 02.001', 'B'), link('UC1 03.001', 'C')],
  };
}
const reading = (): CostReading => ({
  account: 'dreamis',
  buildingId: 1,
  readAt: '2026-12-15T10:00:00.000Z',
  startDate: '2025-01-01',
  endDate: TODAY,
  budget: [line('01.001', 100_000), line('02.001', 50_000), line('03.001', 80_000)],
  appropriations: [
    appr('realizado', '01.001', 60_000, '2026-12-01'),
    appr('comprometido', '01.001', 20_000, '2026-12-01'),
    appr('realizado', '02.001', 2_000, '2026-12-05'),
    appr('realizado', '03.001', 30_000, '2026-12-02'),
    appr('realizado', '09.001', 5_000, '2026-12-03'),
  ],
});
const report = () => costControlReport({ lob: lob(), reading: reading(), today: TODAY });

// ─── Blocos e textos (puros) ────────────────────────────────────────────────────

test('bloco montado agora: os totais da 2.1, os 5 de maior estouro, avisos e medição velha', () => {
  const r = report();
  const block = costControlBlockFromReport(r, { today: TODAY })!;
  assert.equal(block.basis, 'tela');
  assert.deepEqual(block.totals, r.totals);
  assert.equal(block.cutDate, '2026-12-10');
  assert.equal(block.measurementNumber, 3);
  assert.equal(block.measurementAgeDays, 9);
  assert.equal(block.measurementStale, true, 'nove dias passam dos sete');
  assert.ok(COST_TOP_OVERRUNS === 5);
  assert.deepEqual(
    block.topOverruns?.map(p => [p.name, Math.round(p.variance)]),
    [['Alvenaria', 50_000]],
    'só o pacote com estouro, sem a Fundação (economia)',
  );
  assert.equal(block.topOverruns?.[0].rule, 'medido');
  assert.equal(block.alertCount, r.alertCount);
  assert.ok(block.unlinked && block.unlinked.spent === 5_000, 'o realizado fora da ligação vai para Sem pacote');
  // Sem leitura do Sienge, não há bloco: a obra ainda não usa a 2.1.
  assert.equal(costControlBlockFromReport(costControlReport({ lob: lob(), reading: null, today: TODAY }), { today: TODAY }), undefined);
});

test('bloco da foto: retrato no dia da foto, pacotes só com os nomes, variação desde a foto anterior', () => {
  const r = report();
  const latest = { takenOn: '2026-12-15', readAt: r.readAt!, source: 'semanal' as const, summary: snapshotSummary(r, '2026-12-15')! };
  const older = {
    ...latest,
    takenOn: '2026-12-08',
    summary: {
      ...latest.summary,
      takenOn: '2026-12-08',
      totals: { ...latest.summary.totals, forecast: latest.summary.totals.forecast - 10_000 },
    },
  };
  const pair: CostSnapshotPair = { latest, previous: older };
  const plain = costControlBlockFromSnapshot(pair);
  assert.equal(plain.basis, 'foto');
  assert.equal(plain.measurementAgeDays, 5, 'idade contada até o dia da foto');
  assert.equal(plain.measurementStale, false);
  assert.equal(plain.topOverruns, undefined, 'sem os nomes, sem a lista');
  assert.equal(plain.previous?.takenOn, '2026-12-08');
  const named = costControlBlockFromSnapshot(pair, new Map(lob().services.map(s => [s.id, s.name])));
  assert.deepEqual(
    named.topOverruns?.map(p => p.name),
    ['Alvenaria'],
  );
  const text = costControlLine(plain);
  for (const part of [
    'orçado',
    'realizado',
    'até o corte',
    'comprometido',
    'tendência',
    'IDC',
    'até a leitura',
    'corte: medição nº 3 de 10/12/2026',
    'foto de 15/12/2026',
  ])
    assert.ok(text.includes(part), `${part} em: ${text}`);
  assert.ok(text.includes('desde a foto de 08/12'), text);
});

test('soma das obras no Dashboard geral e as duas fotos mais novas de cada obra', () => {
  const block = costControlBlockFromReport(report(), { today: TODAY })!;
  const total = costControlPortfolioOf([
    { work: { id: 'a', name: 'Tauá', code: 'TAU' }, costControl: block },
    { work: { id: 'b', name: 'Brizz', code: 'BRZ' } },
    { work: { id: 'c', name: 'Atmos', code: 'ATM' }, costControl: block },
  ]);
  assert.equal(total.works, 2);
  assert.equal(total.budget, block.totals.budget * 2);
  assert.deepEqual(
    total.stale.map(w => w.id),
    ['a', 'c'],
  );
  assert.deepEqual(
    [
      ...latestTwoByWork([
        { id: '3', work_id: 'x', taken_on: '2026-12-15' },
        { id: '2', work_id: 'x', taken_on: '2026-12-08' },
        { id: '9', work_id: 'y', taken_on: '2026-12-08' },
        { id: '1', work_id: 'x', taken_on: '2026-12-01' },
      ]),
    ],
    [
      ['x', ['3', '2']],
      ['y', ['9']],
    ],
  );
});

test('quadros: aba 0 na tela e no papel, e a tabela do geral com o estado vazio', () => {
  const block = costControlBlockFromReport(report(), { today: TODAY })!;
  const ctx = { periodIn: 'na semana', periodOf: 'da semana', end: TODAY, filtered: false };
  const screen = renderToStaticMarkup(createElement(CostControlPanel, { data: block, variant: 'screen', ctx, workId: W }));
  // Na tela o título é o do cartão do módulo (2.1 · Controle de custos); no papel, o do quadro.
  for (const part of [
    'Orçado',
    'Realizado até o corte',
    'Comprometido',
    'Tendência',
    'IDC dos diretos',
    'Alvenaria',
    '/obras/tau/custos',
    'sem INCC',
  ])
    assert.ok(screen.includes(part), part);
  assert.ok(screen.includes('medição com 9 dias'), 'aviso de medição velha');
  const paper = renderToStaticMarkup(createElement(CostControlPanel, { data: block, variant: 'paper', ctx, workId: W }));
  assert.ok(!paper.includes('/obras/tau/custos'), 'o papel não leva o link');
  assert.ok(paper.includes('Aba 2.1 · Controle de custos'));
  assert.match(costControlSubtitle(block), /^corte em 10\/12 · Sienge lido em 15\/12/);
  const work = { id: W, name: 'Tauá', code: 'TAU' };
  const rows = [{ work, costControl: block }] as unknown as PortfolioRow[];
  const table = renderToStaticMarkup(createElement(CostControlRows, { rows, total: costControlPortfolioOf(rows) }));
  assert.ok(table.includes('Tauá') && table.includes('10/12/2026') && table.includes('medição velha, 9 dias'), table);
  const empty = renderToStaticMarkup(createElement(CostControlRows, { rows: [], total: costControlPortfolioOf([]) }));
  assert.ok(empty.includes('Nenhuma obra com foto do controle de custos'), empty);
});

test('itens acima do orçado (V1.40.1): bloco ao vivo, foto nova, foto antiga sem o campo, soma e quadros', () => {
  const r = report();
  assert.equal(r.budgetTree.overBudgetItems, 1, 'só o 09.001, lançado sem orçado');
  const live = costControlBlockFromReport(r, { today: TODAY })!;
  assert.equal(live.overBudgetItems, 1);
  const summary = snapshotSummary(r, '2026-12-15')!;
  const latest = { takenOn: '2026-12-15', readAt: r.readAt!, source: 'semanal' as const, summary };
  assert.equal(costControlBlockFromSnapshot({ latest }).overBudgetItems, 1, 'a foto nova grava a contagem');
  // Foto gravada antes da V1.40.1: o resumo não tem o campo.
  const oldSummary = { ...summary };
  delete oldSummary.overBudgetItems;
  const old = costControlBlockFromSnapshot({ latest: { ...latest, summary: oldSummary } });
  assert.equal(old.overBudgetItems, null);
  assert.ok(costControlLine(live).includes('1 item do orçamento acima do orçado'), costControlLine(live));
  assert.ok(!costControlLine(old).includes('acima do orçado'), costControlLine(old));
  // Soma das obras: só as que têm a contagem; nula quando nenhuma tem.
  const work = (id: string) => ({ id, name: `Obra ${id}`, code: id.toUpperCase() });
  const many = costControlPortfolioOf([
    { work: work('a'), costControl: live },
    { work: work('b'), costControl: old },
    { work: work('c'), costControl: { ...live, overBudgetItems: 4 } },
  ]);
  assert.equal(many.overBudgetItems, 5);
  assert.ok(costControlPortfolioText(many).includes('5 itens do orçamento acima do orçado'), costControlPortfolioText(many));
  assert.equal(costControlPortfolioOf([{ work: work('b'), costControl: old }]).overBudgetItems, null);
  assert.equal(costControlPortfolioOf([]).overBudgetItems, null);
  // Aba 0 (tela e papel) e a tabela do geral (tela e PDF usam a mesma), com "—" na foto antiga.
  const ctx = { periodIn: 'na semana', periodOf: 'da semana', end: TODAY, filtered: false };
  const screen = renderToStaticMarkup(createElement(CostControlPanel, { data: live, variant: 'screen', ctx, workId: W }));
  assert.ok(screen.includes('Itens acima do orçado'), screen);
  const paperOld = renderToStaticMarkup(createElement(CostControlPanel, { data: old, variant: 'paper', ctx, workId: W }));
  assert.ok(paperOld.includes('Itens acima do orçado') && paperOld.includes('foto de antes da visão por linha do orçamento'));
  const rows = [
    { work: work('a'), costControl: live },
    { work: work('b'), costControl: old },
  ] as unknown as PortfolioRow[];
  const table = renderToStaticMarkup(createElement(CostControlRows, { rows, total: costControlPortfolioOf(rows) }));
  assert.ok(table.includes('Acima do orçado'), table);
  assert.ok(table.includes('<td class="t-warn">1</td>'), table);
  assert.ok(table.includes('Foto de antes da visão por linha do orçamento (V1.40.1)'), table);
});

// ─── Saldo do comprometido (20/12/2026) ─────────────────────────────────────────

/** A leitura de sempre com R$ 100 mil de comprometido a mais na Fundação: Fundação 100 mil − 30 mil = R$ 70 mil de saldo;
 * Alvenaria 20 mil − 60 mil = "—"; obra 120 mil − 97 mil = R$ 23 mil (não é a soma das linhas, que daria 70 mil). */
const committedReport = () =>
  costControlReport({
    lob: lob(),
    reading: { ...reading(), appropriations: [...reading().appropriations, appr('comprometido', '03.001', 100_000, '2026-12-04')] },
    today: TODAY,
  });

test('saldo do comprometido: blocos, linhas de texto, soma das obras e quadros, cada um com os próprios números', () => {
  assert.equal(costCommittedBalanceShort({ committed: 120_000, actual: 97_000 }), 'R$ 23,0 mil');
  assert.equal(costCommittedBalanceFull({ committed: 120_000, actual: 97_000 }), 'R$ 23.000,00');
  assert.equal(costCommittedBalanceShort({ committed: 20_000, actual: 20_000 }), '—', 'igual dá traço');
  assert.equal(costCommittedBalanceFull({ committed: 20_000, actual: 97_000 }), '—', 'menor dá traço');

  const r = committedReport();
  assert.equal(Math.round(r.totals.committed), 120_000);
  assert.equal(Math.round(r.totals.actual), 97_000);
  const live = costControlBlockFromReport(r, { today: TODAY })!;
  assert.ok(costControlLine(live).includes('· comprometido R$ 120 mil · saldo do comprometido R$ 23,0 mil ·'), costControlLine(live));
  const plain = costControlBlockFromReport(report(), { today: TODAY })!;
  assert.ok(costControlLine(plain).includes('· saldo do comprometido — ·'), costControlLine(plain));
  // Foto de antes do saldo do comprometido: a conta sai dos totais que ela já tem, nada a gravar.
  const summary = snapshotSummary(r, '2026-12-15')!;
  const old = { ...summary };
  delete old.overBudgetItems;
  const photo = costControlBlockFromSnapshot({ latest: { takenOn: '2026-12-15', readAt: r.readAt!, source: 'semanal', summary: old } });
  assert.ok(costControlLine(photo).includes('saldo do comprometido R$ 23,0 mil'), costControlLine(photo));

  // Soma das obras: comprometido e realizado somados, e o saldo da soma (não a soma dos saldos).
  const work = (id: string) => ({ id, name: `Obra ${id}`, code: id.toUpperCase() });
  const a = { ...live, totals: { ...live.totals, committed: 100_000, actual: 20_000 } };
  const b = { ...live, totals: { ...live.totals, committed: 0, actual: 50_000 } };
  const rows = [
    { work: work('a'), costControl: a },
    { work: work('b'), costControl: b },
  ] as unknown as PortfolioRow[];
  const total = costControlPortfolioOf(rows);
  assert.equal(total.committed, 100_000);
  assert.equal(total.actual, 70_000);
  assert.ok(costControlPortfolioText(total).includes('saldo do comprometido R$ 30,0 mil'), costControlPortfolioText(total));
  const negative = costControlPortfolioOf([{ work: work('b'), costControl: b }]);
  assert.ok(costControlPortfolioText(negative).includes('saldo do comprometido —'), costControlPortfolioText(negative));

  // Tabela do Dashboard geral (a mesma no PDF): a coluna, o valor, o traço e a linha da soma.
  const table = renderToStaticMarkup(createElement(CostControlRows, { rows, total }));
  assert.ok(table.includes('>Saldo do comprometido</th>'), table);
  assert.ok(table.includes('<td title="R$ 80.000,00">R$ 80,0 mil</td>'), table);
  assert.ok(table.includes('<td class="t-mut" title="Comprometido − realizado até a leitura dá zero ou menos">—</td>'), table);
  assert.ok(table.includes('<td title="R$ 30.000,00">R$ 30,0 mil</td>'), 'a soma faz a conta com os próprios números');

  // Aba 0 na tela e no papel.
  const ctx = { periodIn: 'na semana', periodOf: 'da semana', end: TODAY, filtered: false };
  const screen = renderToStaticMarkup(createElement(CostControlPanel, { data: live, variant: 'screen', ctx, workId: W }));
  assert.ok(screen.includes('Saldo do comprometido') && screen.includes('R$ 23,0 mil'), screen);
  assert.ok(screen.includes('comprometido − realizado até hoje'), screen);
  const paper = renderToStaticMarkup(createElement(CostControlPanel, { data: plain, variant: 'paper', ctx, workId: W }));
  assert.ok(paper.includes('Saldo do comprometido') && paper.includes('comprometido − realizado até hoje: zero ou menos'), paper);
  const paperPhoto = renderToStaticMarkup(createElement(CostControlPanel, { data: photo, variant: 'paper', ctx, workId: W }));
  assert.ok(paperPhoto.includes('comprometido − realizado até a leitura'), paperPhoto);
});

test('saldo do comprometido na Claudia: totais, pacote, item, indiretos, linha do orçamento e todas as obras', () => {
  const r = committedReport();
  const data: CostRead = { report: r, history: [], readAt: r.readAt, siengeLinked: true };
  const one = costReport([{ workId: W, workName: 'Tauá', data }], {}, TODAY);
  for (const part of [
    '· comprometido R$ 120.000,00 · saldo do comprometido R$ 23.000,00 · agregado',
    'comprometido R$ 100 mil · saldo do comprometido R$ 70,0 mil · medido',
    'comprometido R$ 20,0 mil · saldo do comprometido — · medido',
    'Saldo do comprometido = comprometido − realizado até hoje',
    'saldo do comprometido = comprometido − realizado, só quando passa de zero',
    'Indiretos (itens do orçamento',
  ])
    assert.ok(one.includes(part), `${part}\n${one}`);
  assert.match(one, /Indiretos \(.*\): orçado R\$ 0,00 .* saldo do comprometido — · tendência/);
  // Linha do orçamento e item do pacote.
  const lines = costReport([{ workId: W, workName: 'Tauá', data }], { linha: '03.001' }, TODAY);
  assert.ok(lines.includes('comprometido R$ 100 mil · saldo do comprometido R$ 70,0 mil · saldo −R$ 50,0 mil'), lines);
  const pkg = costReport([{ workId: W, workName: 'Tauá', data }], { pacote: 'funda' }, TODAY);
  assert.ok(pkg.includes('comprometido R$ 100 mil, saldo do comprometido R$ 70,0 mil'), pkg);
  // Todas: a linha de cada obra traz o saldo dela; a soma, o da soma.
  const all = costReport(
    [
      { workId: W, workName: 'Tauá', data },
      { workId: 'brz', workName: 'Brizz', data: view() },
    ],
    {},
    TODAY,
  );
  assert.ok(all.includes('- Tauá: orçado') && all.includes('saldo do comprometido R$ 23,0 mil'), all);
  assert.ok(all.includes('- Brizz: orçado') && all.includes('comprometido R$ 20,0 mil · saldo do comprometido — ·'), all);
  assert.match(all, /Somando as obras: .*comprometido R\$ 140 mil · saldo do comprometido — ·/);
  assert.ok(COST_TOOL_SPEC.description.includes('saldo do comprometido (comprometido − realizado até hoje'));
});

// ─── Acesso (CRÍTICO) ───────────────────────────────────────────────────────────

const EVERY_OTHER_MODULE = [
  'longo-prazo',
  'medio-prazo',
  'curto-prazo',
  'restricoes',
  'terminalidade',
  'histograma',
  'produtividade',
  'diario',
  'estoque',
  'seguranca',
  'checklist',
  'compras',
];

test('acesso: a célula do controle de custos segue o módulo "custos", e nenhum outro módulo a libera', () => {
  assert.equal(EXTRAS_SECTIONS.costControl, 'custos');
  assert.equal(allowedExtras({ developer: false, modules: EVERY_OTHER_MODULE }, true, true, true).has('costControl'), false);
  assert.equal(allowedExtras({ developer: false, modules: ['custos'] }, false).has('costControl'), true);
  assert.deepEqual([...allowedExtras({ developer: false, modules: ['custos'] }, true, true, true)], ['costControl']);
  // Admin (desenvolvedor) e a leitura do sistema (resumo semanal, só para admins) têm tudo.
  assert.equal(allowedExtras({ developer: true, modules: [] }, false).has('costControl'), true);
  assert.equal(allowedExtras('all', false).has('costControl'), true);
  // O quadro da aba 0 e o do geral seguem a mesma seção.
  assert.equal(moduleInfo('controle-custos').section, 'custos');
  assert.equal(moduleInfo('controle-custos').number, '2.1');
  assert.equal(moduleInfo('custo').section, 'longo-prazo', 'a visão Custos da 1.1 continua no longo prazo');
  assert.equal(DASHBOARD_MODULES.filter(m => m.section === 'custos').length, 1);
});

/** Respostas do PostgREST para as duas consultas das fotos; registra cada tabela pedida. */
function stubFetch(t: { after: (fn: () => void) => void }) {
  const tables: string[] = [];
  const original = globalThis.fetch;
  const r = report();
  const summary = snapshotSummary(r, '2026-12-15')!;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const table = url.pathname.split('/').pop() ?? '';
    tables.push(table);
    const select = url.searchParams.get('select') ?? '';
    const body =
      table !== 'cost_snapshots'
        ? []
        : select.includes('summary')
          ? [{ id: 's1', work_id: W, taken_on: '2026-12-15', read_at: r.readAt, source: 'semanal', summary }]
          : [{ id: 's1', work_id: W, taken_on: '2026-12-15' }];
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  return tables;
}

const RANGE = { start: '2026-12-14', end: '2026-12-19', today: TODAY };
const hasMoney = (payload: unknown) => /"(budget|forecast|actual|committed|variance)"/.test(JSON.stringify(payload));

test('acesso: sem o módulo "custos", a rota dos quadros não lê as fotos e não devolve número nenhum', async t => {
  const tables = stubFetch(t);
  const without = await readDashboardExtras({
    workIds: [W],
    range: RANGE,
    access: { developer: false, modules: ['terminalidade', 'vagoes', 'medio-prazo', 'curto-prazo'] },
    actorId: 'u-sem-custos',
  });
  assert.equal(without.works.length, 1);
  assert.equal('costControl' in without.works[0], false);
  assert.equal(hasMoney(without), false, 'nenhum valor de custo no payload');
  assert.equal(tables.includes('cost_snapshots'), false, 'a consulta das fotos nem sai');

  const withModule = await readDashboardExtras({
    workIds: [W],
    range: RANGE,
    access: { developer: false, modules: ['custos'] },
    actorId: 'u-com-custos',
  });
  const cell = withModule.works[0].costControl;
  assert.equal(cell?.kind, 'ready');
  assert.equal(cell?.kind === 'ready' && cell.data.totals.budget, report().totals.budget);
  assert.ok(tables.includes('cost_snapshots'));
});

test('acesso: a Claudia sem o módulo "custos" recebe null, sem ler nada; obra fora do acesso é recusada', async t => {
  const tables = stubFetch(t);
  const profile = { id: 'u1', name: 'Pessoa', role: 'planner', workIds: [W], createdAt: NOW, updatedAt: NOW } as unknown as User;
  const without = createAgentDataLoader({ profile, developer: false, modules: EVERY_OTHER_MODULE, today: TODAY });
  assert.equal(await without.costControl!(W), null);
  assert.deepEqual(tables, [], 'nenhuma leitura no banco');
  await assert.rejects(() => without.costControl!('outra-obra'), /fora do acesso/);
  const withModule = createAgentDataLoader({ profile, developer: false, modules: ['custos'], today: TODAY });
  await assert.rejects(() => withModule.costControl!('outra-obra'), /fora do acesso/);
});

test('acesso: no Dashboard geral, o quadro escondido não recebe a célula mesmo se ela viesse', () => {
  const block = costControlBlockFromReport(report(), { today: TODAY })!;
  const entry: WorkExtras = { workId: W, costControl: { kind: 'ready', data: block } };
  const state = { status: 'ready', data: { range: RANGE, works: [entry] } as DashboardExtrasResponse } as const;
  const shown = (modules: PortfolioModule[]) => new Set<PortfolioModule>(modules);
  assert.deepEqual(extraSources({ state, entry, inPeriod: true, shown: shown(['custo', 'balanco']) }).costControl, { status: 'hidden' });
  assert.deepEqual(extraSources({ state, entry, inPeriod: true, shown: shown(['controle-custos']) }).costControl, {
    status: 'ready',
    data: block,
  });
  // A rota não mandou a célula (a pessoa não tem o módulo): escondido, nunca "sem dado".
  assert.deepEqual(extraSources({ state, entry: { workId: W }, inPeriod: true, shown: shown(['controle-custos']) }).costControl, {
    status: 'hidden',
  });
});

// ─── Claudia ────────────────────────────────────────────────────────────────────

const view = (): CostRead => {
  const r = report();
  return { report: r, history: [], readAt: r.readAt, siengeLinked: true };
};
const ctxOf = (loader: Partial<AgentDataLoader>): GlobalToolContext => ({
  works: [
    { id: W, name: 'Tauá', code: 'TAU', active: true },
    { id: 'brz', name: 'Brizz', code: 'BRZ', active: true },
  ],
  contextWorkId: W,
  today: TODAY,
  actor: { id: 'u-admin', role: 'admin' },
  loader: loader as AgentDataLoader,
  newId: () => 'g-1',
});

test('Claudia: consultar_custos diz a origem, o corte, a regra de cada pacote, os avisos e "nominais"', async () => {
  assert.ok(GLOBAL_TOOL_SPECS.includes(COST_TOOL_SPEC));
  assert.equal(COST_TOOL_SPEC.name, 'consultar_custos');
  const ctx = ctxOf({ costControl: async id => (id === W ? view() : null) });
  const one = await runGlobalTool('consultar_custos', { obra: 'TAU' }, ctx);
  assert.ok(!one.error, one.result);
  assert.equal(one.consulted, 'Controle de custos · Tauá');
  for (const part of [
    'parcelas do contas a pagar',
    'orçamento atual do Sienge',
    'visão Custos (aba 1.1)',
    'Data de corte: 10/12/2026',
    'mais de 7 dias',
    'Regra da tendência por pacote',
    '- Alvenaria:',
    'regra: Realizado ÷ % medido',
    'regra: Sem medição',
    'Sem pacote',
    'Indiretos',
    'Valores nominais, sem INCC',
    'Sienge lido em 15/12/2026',
  ])
    assert.ok(one.result.includes(part), `${part}\n${one.result}`);
  // Do maior desvio para o menor.
  assert.ok(one.result.indexOf('- Alvenaria:') < one.result.indexOf('- Fundação:'), one.result);
  // Um pacote pelo nome traz os documentos do Sienge.
  const pkg = await runGlobalTool('consultar_custos', { obra: 'TAU', pacote: 'alven' }, ctx);
  assert.ok(pkg.result.includes('Documentos do Sienge') && pkg.result.includes('Empreiteira Alfa'), pkg.result);
  assert.ok(!pkg.result.includes('- Fundação:'), pkg.result);
  // Todas: a linha de cada obra; a sem o módulo (null) sai como "sem controle de custos disponível".
  const all = await runGlobalTool('consultar_custos', { obra: 'todas' }, ctx);
  assert.ok(all.result.includes('Sem o controle de custos disponível no sistema: Brizz.'), all.result);
  assert.ok(all.result.includes('orçado R$'), all.result);
  assert.deepEqual(all.workIds, [W]);
  // O texto nunca passa do limite, mesmo com muitos pacotes.
  const big = view();
  big.report = {
    ...big.report,
    packages: Array.from({ length: 400 }, (_, i) => ({ ...big.report.packages[0], serviceId: `s${i}`, name: `Pacote ${i}` })),
  };
  const text = costReport([{ workId: W, workName: 'Tauá', data: big }], {}, TODAY);
  assert.ok(text.length <= 11_500, String(text.length));
  assert.ok(text.includes('… e mais'), 'os pacotes saem cortados com "e mais N"');
});

test('Claudia: sem o carregador ou sem o módulo, consultar_custos não traz número', async () => {
  for (const loader of [{}, { costControl: async () => null }]) {
    const out = await runGlobalTool('consultar_custos', { obra: 'TAU' }, ctxOf(loader));
    assert.ok(out.result.includes('Controle de custos ainda não está disponível no sistema.'), out.result);
    assert.equal(/R\$/.test(out.result), false, out.result);
  }
  // Obra sem leitura do Sienge.
  const r = costControlReport({ lob: lob(), reading: null, today: TODAY });
  const empty = costReport(
    [{ workId: W, workName: 'Tauá', data: { report: r, history: [], readAt: null, siengeLinked: false } }],
    {},
    TODAY,
  );
  assert.ok(empty.includes('não está ligada a um empreendimento do Sienge'), empty);
});

test('Claudia: consultar_custos por linha do orçamento (V1.40.1), pelo código, pela descrição e na resposta da obra', async () => {
  const ctx = ctxOf({ costControl: async id => (id === W ? view() : null) });
  const one = await runGlobalTool('consultar_custos', { obra: 'TAU' }, ctx);
  for (const part of [
    'Por linha do orçamento (a EAP do orçamento do Sienge, 4 itens)',
    'Totais por unidade construtiva:',
    'Linhas do orçamento acima do orçado: 1 de 4 itens',
    '- UC1 09.001 Apropriação 09.001: orçado R$ 0',
    'saldo −R$ 5,0 mil · pacote: Sem pacote',
    '% físico 34,8%',
    '% financeiro 42,2%',
    'diferença +7,4 p.p.',
    'chegam com a próxima leitura do Sienge',
    'A soma das tendências das linhas pode diferir',
  ])
    assert.ok(one.result.includes(part), `${part}\n${one.result}`);
  assert.ok('linha' in (COST_TOOL_SPEC.input_schema.properties as Record<string, unknown>), 'o campo "linha" está no esquema');

  // Pelo código: a linha e as de baixo dela, com o pacote, a regra e os documentos do item.
  const byCode = await runGlobalTool('consultar_custos', { obra: 'TAU', linha: 'UC1 01' }, ctx);
  for (const part of [
    'Linhas do orçamento com "UC1 01" (2):',
    '- UC1 01 (grupo):',
    '  - UC1 01.001 Orçamento 01.001 (item): orçado R$ 100 mil · realizado R$ 60,0 mil · comprometido R$ 20,0 mil · saldo do comprometido — · saldo R$ 20,0 mil · % físico 40,0% · % financeiro 60,0% · diferença +20,0 p.p. · tendência R$ 150 mil (desvio +R$ 50,0 mil) · pacote: Alvenaria',
    'Documentos do Sienge (2 de 2, do maior valor)',
    'Empreiteira Alfa',
  ])
    assert.ok(byCode.result.includes(part), `${part}\n${byCode.result}`);
  assert.ok(!byCode.result.includes('03.001') && !byCode.result.includes('- Alvenaria:'), byCode.result);
  // Pela descrição, sem acento e sem caixa; e o item lançado sem orçado leva a etiqueta.
  const byText = await runGlobalTool('consultar_custos', { obra: 'TAU', linha: 'ORCAMENTO 03' }, ctx);
  assert.ok(byText.result.includes('UC1 03.001 Orçamento 03.001 (item)') && byText.result.includes('pacote: Fundação'), byText.result);
  const over = await runGlobalTool('consultar_custos', { obra: 'TAU', linha: '09.001' }, ctx);
  assert.ok(over.result.includes('ACIMA DO ORÇADO') && over.result.includes('pacote: Sem pacote'), over.result);
  const none = await runGlobalTool('consultar_custos', { obra: 'TAU', linha: 'xyz' }, ctx);
  assert.ok(none.result.includes('Nenhuma linha do orçamento com "xyz"'), none.result);
  // Leitura com os nomes dos grupos: sem o aviso.
  const named = view();
  named.report = { ...named.report, budgetTree: { ...named.report.budgetTree, named: true } };
  assert.ok(!costReport([{ workId: W, workName: 'Tauá', data: named }], {}, TODAY).includes('próxima leitura do Sienge'));
  // Todas (com duas obras lidas; uma só sai como a resposta da obra): a contagem na linha de cada obra e na soma.
  const all = await runGlobalTool('consultar_custos', { obra: 'todas' }, ctxOf({ costControl: async () => view() }));
  assert.equal(all.result.match(/· 1 item do orçamento acima do orçado ·/g)?.length, 2, all.result);
  assert.ok(all.result.includes('2 itens do orçamento acima do orçado'), all.result);
  assert.ok(!all.result.includes('Totais por unidade construtiva'), 'com todas, só a contagem');

  // Muitas linhas: o texto não passa do limite e avisa o que ficou de fora.
  const big = {
    ...reading(),
    budget: Array.from({ length: 300 }, (_, i) => line(`01.${String(i + 1).padStart(3, '0')}`, 1_000)),
    appropriations: Array.from({ length: 300 }, (_, i) => appr('realizado', `01.${String(i + 1).padStart(3, '0')}`, 2_000, '2026-12-01')),
  };
  const bigReport = costControlReport({ lob: lob(), reading: big, today: TODAY });
  const data: CostRead = { report: bigReport, history: [], readAt: bigReport.readAt, siengeLinked: true };
  const lines = costReport([{ workId: W, workName: 'Tauá', data }], { linha: 'UC1' }, TODAY);
  assert.ok(lines.length <= 11_500, String(lines.length));
  assert.match(lines, /Linhas do orçamento com "UC1" \(302; as \d+ mais altas na árvore\):/);
  assert.ok(lines.includes('- UC1 Unidade construtiva 1 (unidade construtiva)') && lines.includes('… e mais'), lines);
  const whole = costReport([{ workId: W, workName: 'Tauá', data }], {}, TODAY);
  assert.ok(whole.length <= 11_500, String(whole.length));
  assert.ok(whole.includes('Linhas do orçamento acima do orçado: 300 de 300 itens; os 15 piores pelo saldo:'), whole);
});

// ─── Resumo semanal ─────────────────────────────────────────────────────────────

test('resumo de sábado: a seção "2 · Custo" entre Prazo e Controles, só com obra com foto', () => {
  const r = report();
  const block = costControlBlockFromSnapshot({
    latest: { takenOn: '2026-12-15', readAt: r.readAt!, source: 'semanal', summary: snapshotSummary(r, '2026-12-15')! },
  });
  const work = { id: W, name: 'Tauá', code: 'TAU' };
  const other = { id: 'brz', name: 'Brizz', code: 'BRZ' };
  const summary = buildWeeklySummary({
    week: '2026-12-14',
    works: [
      { work, lines: [{ fulfilled: true }] },
      { work: other, lines: [] },
    ],
  });
  const build = (rows: unknown[]) =>
    buildWeeklyReport({
      week: '2026-12-14',
      today: TODAY,
      current: { summary, portfolio: { rows } as unknown as PortfolioData, diary: {}, stock: {} },
    });
  const report1 = build([{ work, costControl: block }, { work: other }] as unknown as PortfolioRow[]);
  const keys = report1.sections.map(s => s.key);
  const custo = report1.sections.find(s => s.key === 'custo')!;
  assert.ok(custo, keys.join(','));
  assert.equal(custo.title, '2 · Custo');
  assert.ok(keys.indexOf('custo') > keys.indexOf('prazo') || !keys.includes('prazo'));
  if (keys.includes('controles')) assert.ok(keys.indexOf('custo') < keys.indexOf('controles'));
  assert.deepEqual(custo.columns, ['Orçado', 'Realizado', 'Comprometido', 'Tendência', 'IDC', 'Corte']);
  assert.deepEqual(
    custo.rows.map(row => row.work),
    ['Tauá'],
  );
  assert.equal(custo.rows[0].cells[5].main, '10/12');
  // Saldo do comprometido embaixo do comprometido (20/12/2026): 20 mil − 97 mil dá traço; com mais comprometido, o valor.
  assert.equal(custo.rows[0].cells[2].detail, 'saldo do comprometido —');
  assert.ok(custo.footnotes.some(note => note.includes('saldo do comprometido = comprometido − realizado até a leitura')));
  const more = committedReport();
  const moreBlock = costControlBlockFromSnapshot({
    latest: { takenOn: '2026-12-15', readAt: more.readAt!, source: 'semanal', summary: snapshotSummary(more, '2026-12-15')! },
  });
  const report2 = build([{ work, costControl: moreBlock }] as unknown as PortfolioRow[]);
  const cell = report2.sections.find(s => s.key === 'custo')!.rows[0].cells[2];
  assert.equal(cell.main, 'R$ 120 mil');
  assert.equal(cell.detail, 'saldo do comprometido R$ 23,0 mil');
  assert.ok(custo.footnotes.some(note => note.includes('Valores nominais, sem INCC')));
  assert.ok(
    custo.footnotes.some(note => note === 'Sem controle de custos: Brizz.'),
    custo.footnotes.join('\n'),
  );
  // Sem obra com foto, a seção some.
  assert.equal(
    build([{ work }, { work: other }] as unknown as PortfolioRow[]).sections.some(s => s.key === 'custo'),
    false,
  );
});

// ─── Manual ─────────────────────────────────────────────────────────────────────

test('manual: as seis seções da 2.1, achadas pelas perguntas de custo', () => {
  const ids = MANUAL_SECTIONS.filter(s => s.screen === 'custos').map(s => s.id);
  assert.deepEqual(ids, [
    'custos-visao-geral',
    'custos-origem',
    'custos-corte',
    'custos-tendencia',
    'custos-por-orcamento',
    'custos-duvidas',
  ]);
  const first = (query: string) => findManualSections(query)[0]?.id;
  assert.equal(first('como funciona a regra da tendência do pacote?'), 'custos-tendencia');
  assert.equal(first('o que é a data de corte e a medição velha?'), 'custos-corte');
  assert.equal(first('de onde vem o realizado e o que é comprometido?'), 'custos-origem');
  assert.equal(first('o que é o saldo do comprometido?'), 'custos-origem');
  assert.equal(first('o que é o controle de custos e quem vê?'), 'custos-visao-geral');
  assert.equal(first('o que é a diferença entre o físico e o financeiro na linha do orçamento?'), 'custos-por-orcamento');
  assert.equal(first('como vejo só os itens acima do orçado por linha do orçamento?'), 'custos-por-orcamento');
  for (const section of MANUAL_SECTIONS.filter(s => s.screen === 'custos')) {
    assert.ok(section.body.length >= 400 && section.body.length <= 7000, `${section.id}: ${section.body.length}`);
    assert.ok(!section.body.includes('`') && !section.body.includes('${'), section.id);
  }
});
