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
  costControlBlockFromReport,
  costControlBlockFromSnapshot,
  costControlLine,
  costControlPortfolioOf,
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

test('manual: as cinco seções da 2.1, achadas pelas perguntas de custo', () => {
  const ids = MANUAL_SECTIONS.filter(s => s.screen === 'custos').map(s => s.id);
  assert.deepEqual(ids, ['custos-visao-geral', 'custos-origem', 'custos-corte', 'custos-tendencia', 'custos-duvidas']);
  const first = (query: string) => findManualSections(query)[0]?.id;
  assert.equal(first('como funciona a regra da tendência do pacote?'), 'custos-tendencia');
  assert.equal(first('o que é a data de corte e a medição velha?'), 'custos-corte');
  assert.equal(first('de onde vem o realizado e o que é comprometido?'), 'custos-origem');
  assert.equal(first('o que é o controle de custos e quem vê?'), 'custos-visao-geral');
  for (const section of MANUAL_SECTIONS.filter(s => s.screen === 'custos')) {
    assert.ok(section.body.length >= 400 && section.body.length <= 7000, `${section.id}: ${section.body.length}`);
    assert.ok(!section.body.includes('`') && !section.body.includes('${'), section.id);
  }
});
