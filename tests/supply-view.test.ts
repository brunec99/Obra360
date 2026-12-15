import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupplyCatalog, SupplyItem, SupplyRow, SupplyWorkSummary, WorkStandardStatus } from '../src/domain/supply';
import { supplyDates } from '../src/domain/supply';
import {
  addMonths,
  baseSupplyRows,
  bySituation,
  clearSupplyFilters,
  contractHistory,
  daysText,
  DEFAULT_SUPPLY_PARAMS,
  effectiveWorkIds,
  failedWorksText,
  footerText,
  ganttGroups,
  groupLeadText,
  hasSupplyFilters,
  inRange,
  laneBars,
  listRows,
  monthTicks,
  noDateRows,
  parseSupplyParams,
  rangePct,
  scheduledWorkIds,
  situationShort,
  spanPct,
  supplyKpis,
  supplyPath,
  supplyRange,
  supplySearch,
  toggleKind,
  toggleSituation,
  toggleWork,
  WORK_COLORS,
  workColors,
  worksWithoutMapping,
} from '../src/modules/dashboard/suprimentos/supply-view';

/** Aba Suprimentos do Dashboard geral (cronograma de suprimentos, 15/12/2026). Terça-feira 15/12/2026, a data do modelo. */
const TODAY = '2026-12-15';
const STEP_DAYS = { eap: 15, alcada1: 5, cotacao: 15, alcada2: 3, contrato: 5 };

const row = (key: string, over: Partial<SupplyRow> = {}): SupplyRow => ({
  key,
  workId: 'tau',
  workCode: 'TAU',
  workName: 'Tauá',
  itemId: 'aco',
  itemName: 'Aço',
  kind: 'mat',
  front: '',
  activities: [],
  missingActivities: [],
  hasDate: true,
  serviceStarted: false,
  step: 'nao_iniciada',
  situation: 'programada',
  together: [],
  ...over,
});
/** Uma contratação com as datas da conta de verdade (segunda a sexta), a partir da necessidade. */
const dated = (key: string, need: string, end: string, over: Partial<SupplyRow> = {}): SupplyRow => {
  const d = supplyDates(need, STEP_DAYS, 27);
  return row(key, {
    need,
    end,
    start: d.start,
    signature: d.signature,
    milestones: d.milestones,
    leadDays: d.leadDays,
    internalDays: d.internalDays,
    supplierDays: 27,
    supplierConfirmed: false,
    ...over,
  });
};
const status = (inSchedule: boolean): WorkStandardStatus => ({
  workId: '',
  inSchedule,
  totalServices: 0,
  mappedServices: 0,
  outsideServices: 0,
  unmappedServices: 0,
  calendarMissing: false,
  missing: [],
  excluded: [],
});
const work = (workId: string, code: string, inSchedule = true, lobAvailable = true): SupplyWorkSummary => ({
  workId,
  code,
  name: code,
  lobAvailable,
  status: status(inSchedule),
});
const item = (id: string, supplierDays: number): SupplyItem => ({
  id,
  name: id,
  kind: 'mat',
  stepDays: STEP_DAYS,
  supplierDays,
  supplierConfirmed: false,
  source: '',
  active: true,
  orderIndex: 0,
  createdBy: '',
  createdAt: '',
  updatedBy: '',
  updatedAt: '',
});
const catalog: Pick<SupplyCatalog, 'items'> = { items: [item('aco', 27), item('esq', 237)] };

test('URL: o padrão não escreve nada e volta igual', () => {
  assert.deepEqual(parseSupplyParams({}), DEFAULT_SUPPLY_PARAMS);
  assert.equal(supplySearch(DEFAULT_SUPPLY_PARAMS), '');
  assert.equal(supplyPath(DEFAULT_SUPPLY_PARAMS), '/dashboard/suprimentos');
});

test('URL: cada filtro vai e volta; obra e tipo vazios valem "nenhum"', () => {
  const params = {
    view: 'lista' as const,
    works: ['tau', 'bio'],
    kinds: ['eqp' as const, 'mat' as const, 'mo' as const],
    window: '12' as const,
    includeStarted: true,
    situation: 'urgente' as const,
  };
  const search = supplySearch(params);
  assert.equal(search, 'visao=lista&obra=tau&obra=bio&tipo=mat&tipo=eqp&tipo=mo&janela=12&iniciados=1&situacao=30-dias');
  const back = parseSupplyParams(
    Object.fromEntries([...new URLSearchParams(search).keys()].map(k => [k, new URLSearchParams(search).getAll(k)])),
  );
  assert.deepEqual(back, { ...params, kinds: ['mat', 'eqp', 'mo'] });
  assert.equal(supplySearch({ ...DEFAULT_SUPPLY_PARAMS, works: [], kinds: [] }), 'obra=&tipo=');
  assert.deepEqual(parseSupplyParams({ obra: '', tipo: '' }).works, []);
  assert.deepEqual(parseSupplyParams({ obra: '', tipo: '' }).kinds, []);
});

test('URL: valor inválido é ignorado sem derrubar os outros', () => {
  const p = parseSupplyParams({
    visao: 'kanban',
    janela: '36',
    situacao: 'qualquer',
    tipo: ['mo', 'xyz', 'mo'],
    iniciados: 'sim',
    obra: [' tau ', 'tau'],
  });
  assert.equal(p.view, 'cronograma');
  assert.equal(p.window, 'tudo');
  assert.equal(p.situation, '');
  assert.deepEqual(p.kinds, ['mo']);
  assert.equal(p.includeStarted, false);
  assert.deepEqual(p.works, ['tau']);
});

test('filtros: limpar mantém a visão; "Limpar filtros" só aparece fora do padrão', () => {
  const p = { ...DEFAULT_SUPPLY_PARAMS, view: 'lista' as const, window: '24' as const };
  assert.equal(hasSupplyFilters(DEFAULT_SUPPLY_PARAMS), false);
  assert.equal(hasSupplyFilters({ ...DEFAULT_SUPPLY_PARAMS, view: 'lista' }), false);
  assert.equal(hasSupplyFilters(p), true);
  assert.deepEqual(clearSupplyFilters(p), { ...DEFAULT_SUPPLY_PARAMS, view: 'lista' });
});

test('obras: só as do cronograma (D7), por sigla; desmarcar e voltar a todas', () => {
  const works = [work('t', 'TAU'), work('b', 'BIO'), work('a', 'ATM', false), work('x', 'BLT', false, false)];
  const available = scheduledWorkIds(works);
  assert.deepEqual(available, ['b', 't']);
  assert.deepEqual(effectiveWorkIds(null, available), ['b', 't']);
  assert.deepEqual(effectiveWorkIds(['t', 'a'], available), ['t']);
  const one = toggleWork(null, 'b', available);
  assert.deepEqual(one, ['t']);
  assert.deepEqual(toggleWork(one, 't', available), []);
  assert.equal(toggleWork(one, 'b', available), null);
  assert.deepEqual(
    worksWithoutMapping(works).map(w => w.code),
    ['ATM', 'BLT'],
  );
});

test('tipos e cartão: liga e desliga na ordem fixa', () => {
  assert.deepEqual(toggleKind(['mat', 'eqp'], 'mo'), ['mat', 'eqp', 'mo']);
  assert.deepEqual(toggleKind(['eqp', 'mo'], 'mat'), ['mat', 'eqp', 'mo']);
  assert.deepEqual(toggleKind(['mat', 'eqp'], 'mat'), ['eqp']);
  assert.equal(toggleSituation('', 'atrasada'), 'atrasada');
  assert.equal(toggleSituation('atrasada', 'atrasada'), '');
  assert.equal(toggleSituation('atrasada', 'sem_data'), 'sem_data');
});

test('cores: pela sigla de todas as obras, estáveis e voltando ao início depois da oitava', () => {
  const works = 'ABCDEFGHI'.split('').map(c => work(c.toLowerCase(), `${c}XX`));
  const colors = workColors([...works].reverse());
  assert.equal(colors.get('a'), WORK_COLORS[0]);
  assert.equal(colors.get('h'), WORK_COLORS[7]);
  assert.equal(colors.get('i'), WORK_COLORS[0]);
});

test('recorte: obras, tipos (MAT+EQP por padrão) e serviços iniciados fora; situação à parte', () => {
  const rows = [
    row('1', { situation: 'atrasada' }),
    row('2', { kind: 'mo', situation: 'urgente' }),
    row('3', { situation: 'iniciado' }),
    row('4', { workId: 'bio', situation: 'sem_data', hasDate: false }),
    row('5', { kind: 'eqp', situation: 'urgente' }),
  ];
  const base = baseSupplyRows(rows, DEFAULT_SUPPLY_PARAMS, ['tau', 'bio']);
  assert.deepEqual(
    base.map(r => r.key),
    ['1', '4', '5'],
  );
  assert.deepEqual(
    baseSupplyRows(rows, { ...DEFAULT_SUPPLY_PARAMS, works: ['tau'], includeStarted: true }, ['tau', 'bio']).map(r => r.key),
    ['1', '3', '5'],
  );
  assert.deepEqual(
    bySituation(base, 'urgente').map(r => r.key),
    ['5'],
  );
  const kpis = supplyKpis(base, TODAY);
  assert.deepEqual(
    kpis.map(k => [k.id, k.value]),
    [
      ['atrasada', 1],
      ['urgente', 1],
      ['proximos_90', 0],
      ['sem_data', 1],
    ],
  );
  assert.equal(kpis[1].hint, 'até 14/01/2027');
});

test('rodapé: diz o que ficou de fora e de quando é a leitura', () => {
  const ofWorks = [
    row('1'),
    row('2', { situation: 'iniciado' }),
    row('3', { kind: 'mo' }),
    row('4', { kind: 'mo', situation: 'iniciado' }),
  ];
  assert.equal(
    footerText({ shown: 1, ofWorks, params: DEFAULT_SUPPLY_PARAMS, outsideWindow: 2, readAt: '15/12/2026 10:00' }),
    '1 contratação na tela · 1 de serviço já iniciado fora · 1 de mão de obra fora (filtro Tipo) · 2 fora da janela · lido da Linha de Balanço agora, 15/12/2026 10:00',
  );
  assert.equal(
    footerText({
      shown: 4,
      ofWorks,
      params: { ...DEFAULT_SUPPLY_PARAMS, includeStarted: true, kinds: ['mat', 'eqp', 'mo'] },
      outsideWindow: 0,
      readAt: 'x',
    }),
    '4 contratações na tela · lido da Linha de Balanço agora, x',
  );
});

test('textos: dias corridos e a situação curta da faixa', () => {
  assert.equal(daysText(0), 'hoje');
  assert.equal(daysText(1), 'em 1 dia');
  assert.equal(daysText(12), 'em 12 dias');
  assert.equal(daysText(-3), 'há 3 dias');
  assert.equal(situationShort({ situation: 'urgente', daysToStart: 9 }), 'em 9 d');
  assert.equal(situationShort({ situation: 'proximos_90', daysToStart: 45 }), 'em 45 d');
  assert.equal(situationShort({ situation: 'urgente', daysToStart: 0 }), 'hoje');
  assert.equal(situationShort({ situation: 'atrasada', daysToStart: -2 }), 'Atrasada');
  assert.equal(situationShort({ situation: 'sem_data' }), 'Sem data');
});

test('falha de leitura: sigla quando a obra é conhecida; senão, a contagem', () => {
  assert.equal(failedWorksText([], []), '');
  assert.equal(
    failedWorksText(['t'], [work('t', 'TAU')]),
    'Não foi possível ler TAU agora: fica fora da tela. Tente de novo em instantes.',
  );
  assert.equal(failedWorksText(['x', 'y'], []), 'Não foi possível ler 2 obras agora: ficam fora da tela. Tente de novo em instantes.');
});

test('janela: 12 e 24 meses a partir do mês corrente; "tudo" cobre o que está na tela', () => {
  assert.equal(addMonths('2026-12-01', 1), '2027-01-01');
  assert.equal(addMonths('2026-12-01', -12), '2025-12-01');
  assert.deepEqual(supplyRange('12', TODAY, []), { from: '2026-12-01', to: '2027-12-01' });
  assert.deepEqual(supplyRange('24', TODAY, []), { from: '2026-12-01', to: '2028-12-01' });
  assert.deepEqual(supplyRange('tudo', TODAY, []), { from: '2026-12-01', to: '2027-12-01' });
  const rows = [
    row('a', { start: '2026-06-10', need: '2026-09-01', end: '2027-02-10' }),
    row('b', { start: '2027-05-01', need: '2027-09-01', end: '2029-03-26' }),
    row('c', { hasDate: false }),
  ];
  assert.deepEqual(supplyRange('tudo', TODAY, rows), { from: '2026-06-01', to: '2029-04-01' });
  const range = supplyRange('12', TODAY, rows);
  assert.equal(inRange(rows[0], range), true);
  assert.equal(inRange(rows[2], range), true);
  assert.equal(inRange(row('d', { start: '2028-01-05', need: '2028-04-01', end: '2028-06-01' }), range), false);
  assert.equal(inRange(row('e', { start: '2026-01-05', need: '2026-04-01', end: '2026-11-30' }), range), false);
});

test('posição: dentro de 0 a 100 e recorte das faixas', () => {
  const range = { from: '2027-01-01', to: '2027-01-11' };
  assert.equal(rangePct(range, '2027-01-01'), 0);
  assert.equal(rangePct(range, '2027-01-06'), 50);
  assert.equal(rangePct(range, '2026-12-01'), 0);
  assert.equal(rangePct(range, '2028-01-01'), 100);
  assert.deepEqual(spanPct(range, '2027-01-02', '2027-01-04'), { left: 10, width: 20 });
  assert.deepEqual(spanPct(range, '2026-12-20', '2027-01-03'), { left: 0, width: 20 });
  assert.deepEqual(spanPct(range, '2027-01-10', '2027-02-01'), { left: 90, width: 10 });
  assert.equal(spanPct(range, '2026-12-01', '2027-01-01'), undefined);
  assert.equal(spanPct(range, '2027-01-11', '2027-01-20'), undefined);
  assert.equal(spanPct(range, '2027-01-05', '2027-01-05'), undefined);
});

test('meses: rótulo em todo mês quando cabe, a cada 3 quando aperta; ano em janeiro e no primeiro mês', () => {
  const twelve = monthTicks({ from: '2026-12-01', to: '2027-12-01' });
  assert.equal(twelve.length, 12);
  assert.deepEqual(
    twelve.map(t => t.label),
    ['dez', 'jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov'],
  );
  // Com 60 px por mês, o "2026" de dezembro cabe antes do "2027" de janeiro.
  assert.deepEqual(
    twelve.filter(t => t.year).map(t => [t.date, t.year]),
    [
      ['2026-12-01', '2026'],
      ['2027-01-01', '2027'],
    ],
  );
  // Com 15 px por mês, dezembro encosta em janeiro: o ano do primeiro mês sai para não sobrepor o "2027".
  const tight = monthTicks({ from: '2026-12-01', to: '2030-12-01' });
  assert.equal(tight[0].year, undefined);
  assert.equal(tight[1].year, '2027');
  assert.equal(twelve[0].left, 0);
  assert.ok(Math.abs(twelve.reduce((sum, t) => sum + t.width, 0) - 100) < 1e-9);
  const long = monthTicks({ from: '2026-06-01', to: '2030-06-01' });
  assert.equal(long.length, 48);
  assert.deepEqual(
    long.slice(0, 8).map(t => t.label),
    ['', 'jul', '', '', 'out', '', '', 'jan'],
  );
  assert.equal(long[0].year, '2026');
  assert.ok(long.filter(t => t.january).every(t => t.year && t.label === 'jan'));
  const short = monthTicks({ from: '2027-03-01', to: '2027-06-01' });
  assert.equal(short[0].year, '2027');
});

test('faixas: cinco etapas em sequência, fornecedor até a necessidade, marca e consumo', () => {
  const r = dated('x', '2027-06-01', '2027-08-31');
  const range = supplyRange('tudo', TODAY, [r]);
  const bars = laneBars(r, range);
  assert.deepEqual(
    bars.steps.map(s => s.step),
    ['eap', 'alcada1', 'cotacao', 'alcada2', 'contrato'],
  );
  for (let i = 1; i < bars.steps.length; i++)
    assert.ok(Math.abs(bars.steps[i].left - (bars.steps[i - 1].left + bars.steps[i - 1].width)) < 1e-9);
  assert.equal(bars.steps[0].from, r.start);
  assert.equal(bars.supplier?.from, r.signature);
  assert.equal(bars.supplier?.to, '2027-06-01');
  assert.equal(bars.supplier?.confirmed, false);
  assert.ok(Math.abs(bars.supplier!.left - (bars.steps[4].left + bars.steps[4].width)) < 1e-9);
  assert.equal(bars.need, rangePct(range, '2027-06-01'));
  assert.equal(bars.consumption?.to, '2027-08-31');
  assert.equal(bars.clippedStart, false);
  assert.equal(bars.clippedEnd, false);
});

test('faixas: o que passa da janela é recortado e marcado', () => {
  const r = dated('x', '2027-03-01', '2028-05-31');
  const range = supplyRange('12', TODAY, [r]);
  assert.ok(r.start! < range.from);
  const bars = laneBars(r, range);
  assert.equal(bars.clippedStart, true);
  assert.equal(bars.clippedEnd, true);
  assert.equal(bars.steps[0]?.left ?? 0, 0);
  assert.ok(bars.consumption && bars.consumption.left + bars.consumption.width <= 100 + 1e-9);
  const far = laneBars(dated('y', '2029-06-01', '2029-07-01'), range);
  assert.deepEqual(far.steps, []);
  assert.equal(far.supplier, undefined);
  assert.equal(far.need, undefined);
});

test('grupos: um por insumo, pelo começar até mais cedo; "cotar junto" e lead time próprio da obra', () => {
  const rows = [
    dated('t-aco', '2027-06-01', '2027-08-01'),
    dated('b-aco', '2027-04-01', '2027-05-01', {
      workId: 'bio',
      workCode: 'BIO',
      workName: 'Bioma',
      together: [{ workId: 'tau', workCode: 'TAU', workName: 'Tauá', start: '2027-01-01', front: '' }],
    }),
    dated('t-esq', '2027-02-01', '2027-03-01', { itemId: 'esq', itemName: 'Esquadrias', leadDays: 171, leadFromWork: true }),
    dated('b-esq', '2027-12-01', '2028-01-01', {
      itemId: 'esq',
      itemName: 'Esquadrias',
      workId: 'bio',
      workCode: 'BIO',
      workName: 'Bioma',
      leadDays: 280,
    }),
    row('sem', { hasDate: false, situation: 'sem_data' }),
  ];
  const groups = ganttGroups(rows, catalog);
  assert.deepEqual(
    groups.map(g => g.itemId),
    ['esq', 'aco'],
  );
  assert.deepEqual(
    groups[1].rows.map(r => r.key),
    ['b-aco', 't-aco'],
  );
  assert.equal(groups[1].together, true);
  assert.equal(groups[0].together, false);
  assert.equal(groups[1].leadText, '70 dias úteis');
  assert.equal(groups[0].leadText, 'Tauá 171 · demais 280 dias úteis');
  assert.equal(groupLeadText([row('z', { itemId: 'nada', leadDays: 64 })], catalog), '64 dias úteis');
});

test('sem data e lista: a seção por obra e insumo; a lista pela ordem do domínio', () => {
  const rows = [
    row('1', { hasDate: false, situation: 'sem_data', workCode: 'TAU', itemName: 'Grua' }),
    row('2', { hasDate: false, situation: 'sem_data', workCode: 'BIO', itemName: 'Grua' }),
    row('3', { situation: 'programada', start: '2027-05-01' }),
    row('4', { situation: 'atrasada', start: '2026-10-01' }),
  ];
  assert.deepEqual(
    noDateRows(rows).map(r => r.key),
    ['2', '1'],
  );
  assert.deepEqual(
    listRows(rows).map(r => r.key),
    ['4', '3', '2', '1'],
  );
});

test('histórico: só os eventos desta contratação, lidos com cuidado', () => {
  const target = row('tau|aco|Superestrutura', { front: 'Superestrutura' });
  const events = [
    { id: '1', action: 'set_contract', changes: { itemId: 'aco', front: 'Superestrutura', step: 'cotacao' } },
    { id: '2', action: 'set_contract', changes: { itemId: 'aco', front: 'Infraestrutura' } },
    { id: '3', action: 'set_contract', changes: { contract: { item_id: 'aco', front: 'Superestrutura', work_id: 'tau' } } },
    { id: '4', action: 'set_override', changes: { itemId: 'aco', front: 'Superestrutura' } },
    { id: '5', action: 'set_contract', changes: { key: 'tau|aco|Superestrutura' } },
    { id: '6', action: 'set_contract', changes: { itemId: 'aco', front: 'Superestrutura', workId: 'bio' } },
    { id: '7', action: 'set_contract', changes: null as unknown as Record<string, unknown> },
    { id: '8', action: 'set_contract', changes: { after: { itemId: 'esq', front: 'Superestrutura' } } },
  ];
  assert.deepEqual(
    contractHistory(events, target).map(e => e.id),
    ['1', '3', '5'],
  );
  const single = row('tau|aco|');
  assert.deepEqual(
    contractHistory([{ id: '9', action: 'set_contract', changes: { itemId: 'aco' } }], single).map(e => e.id),
    ['9'],
  );
});
