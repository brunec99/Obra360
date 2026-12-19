import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PresenceEntry, PresenceFlag, PresenceMark } from '../src/domain/presence';
import {
  buildPresenceBlock,
  daysText,
  presenceDetailText,
  presencePortfolioOf,
  presencePortfolioText,
  presenceSummaryText,
  presenceWhen,
  type PresenceBlock,
  type PresenceSource,
} from '../src/modules/dashboard/presence-panel';
import { presenceDetailItems, PresencePanel, wrapText } from '../src/modules/dashboard/extras/presence-panels';
import { presenceFlagLines, presenceWorkLines } from '../src/modules/dashboard/portfolio/presence-charts';
import { extraSources } from '../src/modules/dashboard/portfolio/extras';
import { allowedExtras } from '../src/infrastructure/repositories/supabase/dashboard-extras';
import { parsePresenceInput, presenceReport } from '../src/application/use-cases/agent-presence-report';
import {
  GLOBAL_TOOL_SPECS,
  runGlobalTool,
  type AgentDataLoader,
  type GlobalToolContext,
} from '../src/application/use-cases/agent-global-tools';
import type { DashboardExtrasResponse } from '../src/modules/dashboard/extras/types';

/** Lista de presença nos dashboards, no PDF e na Claudia (03/12/2026). Dados fictícios: semana de 30/11 a 05/12/2026,
 * hoje sexta 04/12 (os dias úteis esperados vão até quinta 03/12). */

const RANGE = { start: '2026-11-30', end: '2026-12-05', today: '2026-12-04' };
const CPF = /\d{3}\.?\d{3}\.?\d{3}-?\d{2}/;

function entry(over: Partial<PresenceEntry> & { name: string; portalMark: PresenceMark }): PresenceEntry {
  return {
    key: over.workerId ? `p:${over.workerId}` : `a:${over.name}`,
    source: over.workerId ? 'portal' : 'avulso',
    workerId: null,
    company: 'Construtora Alfa',
    portalCompany: null,
    role: '',
    portalReason: '',
    manual: null,
    ...over,
  };
}
const ana = (over: Partial<PresenceEntry> = {}) =>
  entry({ name: 'Ana Lima', workerId: 'w-ana', role: 'Pedreira', portalMark: 'liberado', ...over });
const bruno = entry({
  name: 'Bruno Reis',
  workerId: 'w-bruno',
  company: 'Elétrica Beta',
  role: 'Eletricista',
  portalMark: 'bloqueado',
  portalReason: 'ASO vencido',
});
const carla = entry({
  name: 'Carla Dias',
  workerId: 'w-carla',
  company: 'Elétrica Beta',
  portalMark: 'falta_integracao',
  portalReason: 'Falta integração',
  manual: { mark: 'liberado', reason: 'Integração feita hoje cedo', by: 'u-ze', byName: 'Zé Almoxarife', at: '2026-11-30T10:00:00Z' },
});
const dino = entry({ name: 'Dino Avulso', company: 'Pintura Gama', portalMark: 'sem_cadastro' });
const eva = entry({
  name: 'Eva Souza',
  workerId: 'w-eva',
  company: 'ATR Incorporadora',
  portalMark: 'ressalva',
  portalReason: 'NR-35 vence em 10 dias',
});
const flag: PresenceFlag = {
  key: 'f1',
  name: 'Bruno Reis',
  company: 'Elétrica Beta',
  role: 'Eletricista',
  expectedMark: 'bloqueado',
  expectedReason: 'ASO vencido',
  shownMark: 'liberado',
  note: '',
  origin: 'grupo',
  kind: 'liberado_indevido',
};

const source = (): PresenceSource => ({
  lists: [
    {
      id: 'l1',
      day: '2026-11-30',
      shift: 'manha',
      copies: [
        { copiedAt: '2026-11-30T10:00:00Z', emailed: 0, corrected: false },
        { copiedAt: '2026-11-30T10:20:00Z', emailed: 1, corrected: true },
      ],
      entries: [ana(), bruno, carla, dino],
    },
    {
      id: 'l2',
      day: '2026-11-30',
      shift: 'tarde',
      copies: [{ copiedAt: '2026-11-30T16:00:00Z', emailed: 1, corrected: false }],
      entries: [ana(), carla],
    },
    {
      id: 'l3',
      day: '2026-12-01',
      shift: 'tarde',
      copies: [{ copiedAt: '2026-12-01T16:00:00Z', emailed: 0, corrected: false }],
      entries: [ana(), eva],
    },
    { id: 'l4', day: '2026-12-02', shift: 'manha', copies: [] },
    // Fora do período: não conta.
    {
      id: 'l0',
      day: '2026-11-27',
      shift: 'manha',
      copies: [{ copiedAt: '2026-11-27T10:00:00Z', emailed: 5, corrected: false }],
      entries: [bruno],
    },
  ],
  posts: [
    { postedAt: '2026-12-01T13:30:00Z', author: 'Zé Almoxarife', checked: true, withCode: true, flags: [], emailed: 0 },
    { postedAt: '2026-12-02T11:00:00Z', author: 'Encarregado', checked: true, withCode: false, flags: [flag], emailed: 1 },
    { postedAt: '2026-12-03T10:00:00Z', author: 'Encarregado', checked: false, withCode: null, flags: [], emailed: 0 },
    // 05/12 23h30 em Brasília é 06/12 em UTC: ainda é do período.
    { postedAt: '2026-12-06T02:30:00Z', author: 'Encarregado', checked: true, withCode: true, flags: [], emailed: 0 },
    // 06/12 em Brasília: fora.
    { postedAt: '2026-12-06T12:00:00Z', author: 'Encarregado', checked: true, withCode: true, flags: [], emailed: 0 },
  ],
  lastDay: '2026-12-01',
});

const block = (): PresenceBlock => buildPresenceBlock(source(), RANGE)!;

test('buildPresenceBlock: listas copiadas, rascunho fora das contas, lista que vale no dia e dias sem lista', () => {
  const b = block();
  assert.equal(b.lists, 3);
  assert.deepEqual(b.byShift, { manha: 1, tarde: 2 });
  assert.equal(b.copies, 4);
  assert.equal(b.corrected, 1, 'a lista copiada duas vezes conta como corrigida');
  assert.deepEqual(b.drafts, [{ day: '2026-12-02', shift: 'manha' }]);
  assert.deepEqual(
    b.days.map(day => [day.day, day.shifts.join('+'), day.shift, day.present]),
    [
      ['2026-11-30', 'manha+tarde', 'manha', 4],
      ['2026-12-01', 'tarde', 'tarde', 2],
    ],
  );
  assert.equal(b.personDays, 6);
  assert.equal(b.dailyAverage, 3);
  assert.equal(b.peak, 4);
  assert.equal(b.peakDay, '2026-11-30');
  // ❌ junta bloqueado e sem cadastro; a marca à mão vale no lugar da do portal.
  assert.deepEqual(b.marks, { liberado: 3, ressalva: 1, bloqueado: 2, falta_integracao: 0 });
  assert.deepEqual(b.days[0].marks, { liberado: 2, ressalva: 0, bloqueado: 2, falta_integracao: 0 });
  assert.equal(b.days[0].manual, 1);
  assert.deepEqual([b.coverage.launched, b.coverage.expected], [2, 4]);
  assert.deepEqual(b.coverage.missing, ['2026-12-02', '2026-12-03']);
  assert.equal(b.lastDay, '2026-12-01');
});

test('buildPresenceBlock: empresas, quem trabalhou bloqueado, marcas à mão, grupo e e-mails', () => {
  const b = block();
  assert.deepEqual(
    b.companies.map(c => [c.name, c.own, c.personDays, c.days]),
    [
      ['Construtora Alfa', false, 2, 2],
      ['Elétrica Beta', false, 2, 1],
      ['ATR Incorporadora', true, 1, 1],
      ['Pintura Gama', false, 1, 1],
    ],
  );
  assert.deepEqual(b.companies[1].marks, { liberado: 1, ressalva: 0, bloqueado: 1, falta_integracao: 0 });
  // Bruno (❌ do portal) e Dino (sem cadastro); Carla foi liberada à mão e não trabalhou bloqueada.
  assert.deepEqual(
    b.blocked.map(p => [p.name, p.company, p.days.join(','), p.lists, p.marks.join(','), p.reasons.join('; ')]),
    [
      ['Bruno Reis', 'Elétrica Beta', '2026-11-30', 1, 'bloqueado', 'ASO vencido'],
      ['Dino Avulso', 'Pintura Gama', '2026-11-30', 1, 'sem_cadastro', ''],
    ],
  );
  // A mesma troca na manhã e na tarde vira uma linha só, com os dois turnos.
  assert.equal(b.manual.length, 1);
  assert.deepEqual(b.manual[0], {
    day: '2026-11-30',
    shifts: ['manha', 'tarde'],
    name: 'Carla Dias',
    company: 'Elétrica Beta',
    from: 'falta_integracao',
    to: 'liberado',
    reason: 'Integração feita hoje cedo',
    byName: 'Zé Almoxarife',
    cleared: true,
  });
  assert.deepEqual(b.authors, [{ name: 'Zé Almoxarife', marks: 1, cleared: 1, days: 1 }]);
  assert.equal(b.posts.length, 4, 'a lista das 23h30 de sábado em Brasília é do período; a de domingo, não');
  assert.deepEqual(b.postTotals, { total: 4, checked: 3, pending: 1, withCode: 2, withoutCode: 1, withFlags: 1, flags: 1, emailed: 1 });
  assert.deepEqual(b.emails, { copies: 2, posts: 1, total: 3 });
});

test('buildPresenceBlock: obra sem lista nenhuma não tem bloco; só com lista antiga, tem o último dia', () => {
  assert.equal(buildPresenceBlock({ lists: [], posts: [], lastDay: null }, RANGE), undefined);
  const old = buildPresenceBlock({ lists: [], posts: [], lastDay: '2026-11-20' }, RANGE)!;
  assert.equal(old.lists, 0);
  assert.equal(old.lastDay, '2026-11-20');
  assert.equal(old.coverage.launched, 0);
  assert.equal(old.peakDay, undefined);
});

test('textos: resumo, detalhe com todas as listas (cortáveis), soma das obras sem nomes e nenhum CPF', () => {
  const b = block();
  const summary = presenceSummaryText(b);
  assert.ok(summary.includes('3 listas copiadas (1 de manhã, 2 à tarde; 1 corrigida)'), summary);
  assert.ok(summary.includes('dias úteis com lista 2/4'), summary);
  assert.ok(summary.includes('1 rascunho não copiado'), summary);
  assert.ok(summary.includes('2 pessoas trabalharam com ❌ ou 🟡'), summary);
  assert.ok(summary.includes('1 marca trocada à mão (1 liberando'), summary);
  assert.ok(summary.includes('4 listas vistas (2 com código, 1 sem código, 1 aguardando conferência)'), summary);
  assert.ok(summary.includes('3 e-mails enviados à SST'), summary);
  const detail = presenceDetailText(b);
  for (const piece of [
    'sem lista em 02/12 e 03/12',
    '30/11 (manhã e tarde; vale a manhã): 4 presentes',
    'Bruno Reis (Eletricista), Elétrica Beta: ❌ em 1 dia (30/11; 1 lista); motivo: ASO vencido',
    'Carla Dias, Elétrica Beta: portal 🟡 → à mão ✅ (liberou: e-mail à SST); motivo: Integração feita hoje cedo; por Zé Almoxarife',
    'Zé Almoxarife: 1 marca em 1 dia, 1 liberando',
    'sem código (digitada à mão); a conferir: Bruno Reis (Elétrica Beta): portal ❌ → no grupo ✅',
    'aguardando conferência',
    'Rascunhos não copiados (fora das contas) (1):',
  ])
    assert.ok(detail.includes(piece), `faltou "${piece}" em:\n${detail}`);
  const cut = presenceDetailText(b, { listLimit: 1 });
  assert.ok(cut.includes('Presentes por dia (lista da manhã; sem ela, a da tarde) (1 de 2):'), cut);
  assert.ok(cut.includes('- … e mais 1.'), cut);
  assert.ok(!presenceDetailText(b, { compact: true }).includes('Bruno'));
  const total = presencePortfolioOf([
    { work: { id: 'w1', name: 'Mozine', code: 'MZN' }, presence: b },
    { work: { id: 'w2', name: 'Atmos', code: 'ATM' }, presence: b },
    { work: { id: 'w3', name: 'Tauá', code: 'TAU' } },
  ]);
  const text = presencePortfolioText(total);
  assert.ok(text.includes('6 listas copiadas (2 de manhã, 4 à tarde) em 2 obras'), text);
  assert.ok(!text.includes('Bruno') && !text.includes('Zé'), 'a soma das obras não leva nomes');
  for (const value of [summary, detail, text]) assert.ok(!CPF.test(value), 'nenhum CPF');
});

test('presencePortfolioOf: soma as obras, presentes por dia lado a lado e empresas pareadas pelo nome', () => {
  const b = block();
  const other = buildPresenceBlock(
    {
      lists: [
        {
          id: 'x1',
          day: '2026-12-01',
          shift: 'manha',
          copies: [{ copiedAt: '2026-12-01T10:00:00Z', emailed: 0, corrected: false }],
          entries: [ana({ workerId: 'w-ana2', company: 'CONSTRUTORA ALFA' }), ana({ workerId: 'w-ana3', name: 'Ana Rocha' })],
        },
      ],
      posts: [],
      lastDay: null,
    },
    RANGE,
  )!;
  const total = presencePortfolioOf([
    { work: { id: 'a', name: 'Atmos', code: 'ATM' }, presence: b },
    { work: { id: 'm', name: 'Mozine', code: 'MZN' }, presence: other },
  ]);
  assert.equal(total.works, 2);
  assert.equal(total.lists, 4);
  assert.equal(total.personDays, 8);
  assert.equal(total.dailyAverage, 5, 'soma das médias: 3 + 2');
  assert.deepEqual([total.launched, total.expected, total.worksComplete], [3, 8, 0]);
  assert.deepEqual(
    total.days.map(day => [day.day, day.total, Object.keys(day.byWork).join(',')]),
    [
      ['2026-11-30', 4, 'a'],
      ['2026-12-01', 4, 'a,m'],
    ],
  );
  assert.equal(total.days[1].byWork.a.shift, 'tarde');
  assert.equal(total.companies[0].name, 'Construtora Alfa');
  assert.equal(total.companies[0].personDays, 4);
  assert.deepEqual(
    total.companies[0].byWork.map(cell => [cell.work.code, cell.personDays]),
    [
      ['ATM', 2],
      ['MZN', 2],
    ],
  );
  assert.deepEqual(
    total.blockedPeople.map(p => `${p.work.code} ${p.name}`),
    ['ATM Bruno Reis', 'ATM Dino Avulso'],
  );
  assert.equal(total.manualMarks[0].work.code, 'ATM');
  assert.equal(total.draftList.length, 1);
  assert.deepEqual(total.posts, { total: 4, checked: 3, pending: 1, withCode: 2, withoutCode: 1, withFlags: 1, flags: 1, emailed: 1 });
  // As linhas da tabela por obra (com "Todas") e as pessoas a conferir, uma por linha.
  const lines = presenceWorkLines({
    rows: [
      { work: { id: 'a', name: 'Atmos', code: 'ATM' }, presence: b },
      { work: { id: 'm', name: 'Mozine', code: 'MZN' }, presence: other },
    ] as never,
    presence: total,
  });
  assert.deepEqual(
    lines.map(line => [line.work?.code ?? 'Todas', line.lists, line.blocked, line.flags]),
    [
      ['ATM', 3, 2, 1],
      ['MZN', 1, 0, 0],
      ['Todas', 4, 2, 1],
    ],
  );
  assert.deepEqual(
    presenceFlagLines(total).map(line => [line.work.code, line.name, line.expected, line.shown, line.why]),
    [['ATM', 'Bruno Reis', '❌', '✅', 'liberado sem estar liberado no portal']],
  );
});

test('helpers de texto: hora de Brasília, dias e quebra de linha do PDF sem perder palavra', () => {
  assert.equal(presenceWhen('2026-12-02T11:05:00Z'), '02/12 08:05');
  assert.equal(daysText(['2026-11-30', '2026-12-01', '2026-12-02']), '30/11, 01/12 e 02/12');
  assert.equal(daysText(['2026-11-30', '2026-12-01', '2026-12-02'], 1), '30/11 e mais 2');
  const reason = 'Liberado pelo técnico de segurança depois da integração refeita no canteiro com o encarregado';
  const lines = wrapText(reason, 30);
  assert.ok(
    lines.every(line => line.length <= 30),
    lines.join('|'),
  );
  assert.equal(lines.join(' '), reason);
  assert.deepEqual(wrapText('', 10), ['']);
  assert.deepEqual(wrapText('abcdefghijkl', 5), ['abcde', 'fghij', 'kl']);
});

test('PDF da aba 0: as tabelas inteiras, com o motivo longo em linhas de continuação, e o quadro na tela e no papel', () => {
  const b = block();
  const longReason = 'Integração refeita no canteiro com o técnico de segurança, documento entregue ao almoxarifado e conferido';
  b.manual[0] = { ...b.manual[0], reason: longReason };
  const items = presenceDetailItems(b, { periodIn: 'na semana' });
  assert.deepEqual(
    items.map(item => item.key),
    [
      'presenca-dias',
      'presenca-empresas',
      'presenca-bloqueados',
      'presenca-manual',
      'presenca-almoxarifes',
      'presenca-grupo',
      'presenca-conferir',
      'presenca-rascunhos',
    ],
  );
  const manual = items.find(item => item.key === 'presenca-manual')!;
  assert.equal(manual.kind, 'table');
  if (manual.kind !== 'table') return;
  assert.ok(manual.table.rows.length > 1, 'o motivo longo quebra em mais de uma linha');
  const reasonColumn = manual.table.columns.findIndex(column => column.label === 'Motivo');
  assert.equal(
    manual.table.rows
      .map(row => row.cells[reasonColumn])
      .join(' ')
      .trim(),
    longReason,
  );
  const ctx = { periodIn: 'na semana', periodOf: 'da semana', end: '2026-12-05', filtered: false };
  const screen = renderToStaticMarkup(createElement(PresencePanel, { data: b, variant: 'screen', ctx }));
  for (const piece of ['Listas copiadas', 'Trabalharam bloqueados', 'Bruno Reis', 'Zé Almoxarife', 'Rascunhos não copiados'])
    assert.ok(screen.includes(piece), `tela sem "${piece}"`);
  const paper = renderToStaticMarkup(createElement(PresencePanel, { data: b, variant: 'paper', ctx }));
  assert.ok(paper.includes('Aba 3.2 · Lista de presença') && paper.includes('Maiores empresas'));
  assert.ok(!paper.includes('Bruno Reis'), 'no papel os nomes ficam nas folhas das listas completas');
});

test('Dashboard geral: a célula da lista de presença vira o quadro "presenca", e só vem quando pedida', () => {
  const b = block();
  const state = {
    status: 'ready',
    data: { range: RANGE, works: [{ workId: 'w1', presence: { kind: 'ready', data: b } }] } as unknown as DashboardExtrasResponse,
  } as const;
  const all = new Set(['presenca'] as const);
  const entry = state.data.works[0];
  assert.deepEqual(extraSources({ state, entry, inPeriod: true, shown: all }).presence, { status: 'ready', data: b });
  assert.deepEqual(extraSources({ state, entry, inPeriod: true, shown: new Set() }).presence, { status: 'hidden' });
  const missing = extraSources({ state, entry: { workId: 'w1', presence: { kind: 'unavailable' } } as never, inPeriod: true, shown: all });
  assert.deepEqual(missing.presence, { status: 'absent' });
  assert.equal(missing.reasons.presenca, 'A lista de presença não está disponível neste ambiente.');
  // A célula segue o histograma e só entra quando a leitura pede (o resumo semanal por e-mail não pede).
  const histograma = { developer: false, modules: ['histograma'] };
  assert.deepEqual([...allowedExtras(histograma, false)], ['headcount']);
  assert.deepEqual([...allowedExtras(histograma, false, true)], ['headcount', 'presence']);
  assert.ok(!allowedExtras({ developer: false, modules: ['produtividade'] }, true, true).has('presence'));
  // 10 desde 19/12/2026: o controle de custos (2.1).
  assert.equal(allowedExtras({ developer: true, modules: [] }, true, true).size, 10);
});

test('Claudia: consultar_lista_presenca confere o período, lê uma obra com tudo e "todas" sem nomes', async () => {
  assert.ok(GLOBAL_TOOL_SPECS.some(spec => spec.name === 'consultar_lista_presenca'));
  // Sem período: as 4 últimas semanas, da segunda-feira de 3 semanas atrás até hoje.
  assert.deepEqual(parsePresenceInput({}, '2026-12-04'), { ok: true, value: { start: '2026-11-09', end: '2026-12-04' } });
  assert.deepEqual(parsePresenceInput({ de: '2026-11-30', ate: '2026-12-05' }, '2026-12-04'), {
    ok: true,
    value: { start: '2026-11-30', end: '2026-12-05' },
  });
  assert.equal(parsePresenceInput({ de: '30/11/2026' }, '2026-12-04').ok, false);
  assert.equal(parsePresenceInput({ de: '2026-12-05', ate: '2026-12-01' }, '2026-12-04').ok, false);
  assert.equal(parsePresenceInput({ de: '2025-01-01', ate: '2026-12-01' }, '2026-12-04').ok, false);

  const b = block();
  const calls: string[] = [];
  const loader = {
    presence: async (workId: string, period: { start: string; end: string }) => {
      calls.push(`${workId} ${period.start} ${period.end}`);
      if (workId === 'w3') return null;
      return workId === 'w1' ? { ...period, block: b } : { ...period };
    },
  } as unknown as AgentDataLoader;
  const ctx: GlobalToolContext = {
    works: [
      { id: 'w1', name: 'Mozine', code: 'MZN', active: true },
      { id: 'w2', name: 'Atmos', code: 'ATM', active: true },
      { id: 'w3', name: 'Tauá', code: 'TAU', active: false },
    ],
    contextWorkId: 'w1',
    today: '2026-12-04',
    actor: { id: 'u-admin', role: 'admin' },
    loader,
    newId: () => 'g-1',
  };
  const one = await runGlobalTool('consultar_lista_presenca', { obra: 'MZN', de: '2026-11-30', ate: '2026-12-05' }, ctx);
  assert.ok(!one.error, one.result);
  assert.equal(one.consulted, 'Lista de presença · Mozine');
  assert.ok(one.result.includes('Lista de presença de 30/11/2026 a 05/12/2026.'), one.result);
  assert.ok(one.result.includes('Bruno Reis') && one.result.includes('ASO vencido'), one.result);
  assert.ok(!CPF.test(one.result));
  const invalid = await runGlobalTool('consultar_lista_presenca', { obra: 'MZN', de: 'ontem' }, ctx);
  assert.ok(invalid.error);
  assert.equal(calls.length, 1, 'período inválido não chega a ler');
  const all = await runGlobalTool('consultar_lista_presenca', { obra: 'todas', de: '2026-11-30', ate: '2026-12-05' }, ctx);
  assert.ok(all.result.includes('- Mozine: 3 listas copiadas'), all.result);
  assert.ok(all.result.includes('- Atmos: nenhuma lista de presença'), all.result);
  assert.ok(all.result.includes('Sem a lista de presença disponível no sistema: Tauá.'), all.result);
  assert.ok(!all.result.includes('Bruno Reis'), 'com todas as obras, sem nomes');
  assert.deepEqual(all.workIds, ['w1', 'w2']);
  // O relatório nunca passa do limite, mesmo com listas enormes.
  const huge: PresenceBlock = {
    ...b,
    blocked: Array.from({ length: 900 }, (_, i) => ({ ...b.blocked[0], key: `k${i}`, name: `Pessoa ${i}` })),
  };
  const report = presenceReport([{ workId: 'w1', workName: 'Mozine', data: { start: RANGE.start, end: RANGE.end, block: huge } }]);
  assert.ok(report.length <= 11_500, String(report.length));
  assert.ok(report.includes('… e mais'), 'as listas saem cortadas com "e mais N"');
});
