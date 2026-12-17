import test from 'node:test';
import assert from 'node:assert/strict';
import { newScenarioDocument, type LobScenario } from '../src/domain/lob-scenario';
import { LOB_COLORS, LOB_LIMITS, type LobActivity, type LobBaseline, type LobData, type LobDependency } from '../src/domain/lob';
import { lobPerformance, performanceBaseline } from '../src/domain/lob-performance';
import { idpLine } from '../src/application/use-cases/agent-global-tools';
import { parseLobCommand, planLobCommand, type LobContext } from '../src/application/use-cases/lob-commands';
import { buildLobHistoryEntry, describeLobHistory, type LobHistoryNames } from '../src/application/use-cases/lob-history';

/** Linha de base de referência (regras 9 e 10) e "Adotar como oficial" pelos comandos (regras 6 e 7), 16/12/2026,
 * pedido da Giovanna. Segunda a sexta; 05/10/2026 é segunda. */

const W = 'obra-1';
const OLD = '2026-10-01T12:00:00.000Z';
const COPY = '2026-10-02T12:00:00.000Z';
const stamp = { createdAt: OLD, updatedAt: OLD };
const block = (
  id: string,
  serviceId: string,
  localId: string | null,
  start: string,
  durationDays: number,
  over: Partial<LobActivity> = {},
): LobActivity => ({
  id,
  workId: W,
  serviceId,
  localId,
  start,
  durationDays,
  ...stamp,
  ...over,
});
const link = (id: string, predecessorId: string, successorId: string, over: Partial<LobDependency> = {}): LobDependency => ({
  id,
  workId: W,
  predecessorId,
  successorId,
  lagDays: 0,
  kind: 'fs',
  type: 'TI',
  createdAt: OLD,
  ...over,
});
const baseline = (id: string, name: string, createdAt: string, over: Partial<LobBaseline> = {}): LobBaseline => ({
  id,
  workId: W,
  name,
  automatic: false,
  createdBy: 'u1',
  createdAt,
  snapshot: [],
  ...over,
});
function data(): LobData {
  return {
    locals: [
      { id: 'l1', workId: W, name: 'Térreo', orderIndex: 0, ...stamp },
      { id: 'l2', workId: W, name: '1º pavimento', orderIndex: 1, ...stamp },
    ],
    services: [
      { id: 's1', workId: W, name: 'Estrutura', color: LOB_COLORS[0], orderIndex: 0, ...stamp },
      { id: 's2', workId: W, name: 'Alvenaria', color: LOB_COLORS[1], orderIndex: 1, ...stamp },
    ],
    activities: [
      block('a1', 's1', 'l1', '2026-10-05', 5, { actualStart: '2026-10-05' }),
      block('a2', 's1', 'l2', '2026-10-12', 5),
      block('b1', 's2', 'l1', '2026-10-12', 5),
      block('b2', 's2', 'l2', '2026-10-19', 5),
    ],
    dependencies: [
      link('d1', 'a1', 'a2', { kind: 'crew' }),
      link('d2', 'a1', 'b1'),
      link('d3', 'a2', 'b2'),
      link('d4', 'b1', 'b2', { kind: 'crew' }),
    ],
    baselines: [],
    launches: [],
    measurements: [
      { id: 'm1', workId: W, number: 1, date: '2026-10-06', status: 'closed', createdBy: 'u1', closedAt: OLD, closedBy: 'u1', ...stamp },
    ],
    items: [{ id: 'i1', measurementId: 'm1', workId: W, activityId: 'a1', value: 30, previousValue: 0, createdBy: 'u1', ...stamp }],
    photos: [],
    costs: [],
  };
}
let seq = 0;
const ctx = (): LobContext => ({ actorId: 'u1', now: '2026-10-04T12:00:00.000Z', today: '2026-10-04', newId: () => `id-${++seq}` });
const names = (d: LobData): LobHistoryNames => ({
  services: new Map(d.services.map(s => [s.id, s.name])),
  locals: new Map(d.locals.map(l => [l.id, l.name])),
  activities: new Map(d.activities.map(a => [a.id, { serviceId: a.serviceId, localId: a.localId }])),
  authors: new Map(),
});
const history = (d: LobData, input: Record<string, unknown>, extras = {}) => {
  const command = parseLobCommand(input);
  const mutation = planLobCommand(d, command, ctx(), extras);
  const entry = buildLobHistoryEntry(d, command, mutation, ctx());
  assert.ok(entry);
  return { mutation, entry, text: describeLobHistory(entry, names(d)).text };
};

test('performanceBaseline: a escolhida; sem escolha, a referência; sem referência, a manual mais recente', () => {
  const list = [
    baseline('contrato', 'Contratual', '2026-01-10T12:00:00.000Z', { reference: true }),
    baseline('dez', 'Revisão de dezembro', '2026-12-01T12:00:00.000Z'),
    baseline('auto', 'Antes do lançamento', '2026-12-10T12:00:00.000Z', { automatic: true }),
  ];
  assert.equal(performanceBaseline(list)?.id, 'contrato');
  assert.equal(performanceBaseline(list, 'dez')?.id, 'dez');
  assert.equal(performanceBaseline(list.map(b => ({ ...b, reference: undefined })))?.id, 'dez');
  assert.equal(performanceBaseline([list[2]]), undefined);
});

test('referência: a primeira manual vira referência; as seguintes entram sem trocar', () => {
  const d = data();
  const first = planLobCommand(d, parseLobCommand({ type: 'create_baseline', workId: W, name: 'Contratual' }), ctx());
  assert.equal(first.insert.baselines[0].reference, true);
  d.baselines = [baseline('contrato', 'Contratual', OLD, { reference: true })];
  const second = planLobCommand(d, parseLobCommand({ type: 'create_baseline', workId: W, name: 'Revisão' }), ctx());
  assert.equal(second.insert.baselines[0].reference, undefined);
});

test('referência: trocar desmarca a antiga antes de marcar a nova, recusa excluir a referência e entra no Histórico', () => {
  const d = data();
  d.baselines = [baseline('contrato', 'Contratual', OLD, { reference: true }), baseline('dez', 'Revisão de dezembro', COPY)];
  const swap = history(d, { type: 'set_reference_baseline', baselineId: 'dez' });
  assert.deepEqual(
    swap.mutation.update.baselines.map(b => [b.id, b.reference]),
    [
      ['contrato', false],
      ['dez', true],
    ],
  );
  assert.equal(swap.text, 'Tornou a linha de base "Revisão de dezembro" a referência dos indicadores (antes: "Contratual").');
  assert.throws(
    () => planLobCommand(d, parseLobCommand({ type: 'set_reference_baseline', baselineId: 'contrato' }), ctx()),
    /já é a referência/,
  );
  assert.throws(
    () => planLobCommand(d, parseLobCommand({ type: 'delete_baseline', baselineId: 'contrato' }), ctx()),
    /não pode ser excluída/,
  );
  assert.deepEqual(planLobCommand(d, parseLobCommand({ type: 'delete_baseline', baselineId: 'dez' }), ctx()).delete.baselines, ['dez']);
});

test('adotar: foto de antes, datas, bloco excluído e medido mantido, Histórico com os números', () => {
  const d = data();
  const scenario: LobScenario = {
    id: 'c1',
    workId: W,
    name: 'Puxado',
    document: newScenarioDocument(d),
    revision: 2,
    createdBy: 'u1',
    createdAt: COPY,
    updatedAt: COPY,
  };
  // No cenário: b2 adiantado (sem a ligação de equipe), a1 (medido) e a2 excluídos.
  scenario.document.activities = scenario.document.activities
    .filter(a => a.id !== 'a1' && a.id !== 'a2')
    .map(a => (a.id === 'b1' ? { ...a, start: '2026-10-05' } : a.id === 'b2' ? { ...a, start: '2026-10-12' } : a));
  scenario.document.dependencies = scenario.document.dependencies.filter(x => x.id === 'd4');
  const adopted = history(d, { type: 'adopt_scenario', workId: W, scenarioId: 'c1', name: 'vem do navegador' }, { scenario });
  const { mutation } = adopted;
  assert.equal(mutation.insert.baselines.length, 1);
  assert.equal(mutation.insert.baselines[0].automatic, true);
  assert.match(mutation.insert.baselines[0].name, /^Antes de adotar o cenário Puxado/);
  assert.deepEqual(mutation.delete.activities, ['a2']); // a1 foi medido: fica
  // a1 (medido) fica no oficial com a d2 (a1 → b1): b1 não começa antes do fim de a1, e b2 segue b1 pela equipe. O
  // adiantamento do cenário não cabe, e nenhum bloco muda de data (sem gravação à toa).
  assert.deepEqual(mutation.update.activities, []);
  assert.deepEqual(mutation.delete.dependencies.sort(), ['d1', 'd3']);
  assert.equal(mutation.summary?.keptMeasured, 1);
  assert.equal(mutation.summary?.deleted, 1);
  // O nome do Histórico é o do cenário carregado pela rota, nunca o que o navegador mandou.
  assert.equal(adopted.entry.changes.name, undefined);
  const withName = buildLobHistoryEntry(d, { type: 'adopt_scenario', workId: W, scenarioId: 'c1', name: 'Puxado' }, mutation, ctx());
  assert.match(
    describeLobHistory(withName!, names(d)).text,
    /^Adotou o cenário "Puxado" como oficial \(.*1 bloco excluído.*1 bloco medido ficou\)\.$/,
  );

  assert.throws(
    () => planLobCommand(d, parseLobCommand({ type: 'adopt_scenario', workId: W, scenarioId: 'c1' }), ctx()),
    /Cenário não encontrado/,
  );
  assert.throws(
    () =>
      planLobCommand(d, parseLobCommand({ type: 'adopt_scenario', workId: W, scenarioId: 'c1' }), ctx(), {
        scenario: { ...scenario, adoptedAt: COPY },
      }),
    /já foi adotado/,
  );
  const same: LobScenario = { ...scenario, document: newScenarioDocument(d) };
  assert.throws(
    () => planLobCommand(d, parseLobCommand({ type: 'adopt_scenario', workId: W, scenarioId: 'c1' }), ctx(), { scenario: same }),
    /igual ao oficial/,
  );
});

test('adotar: os serviços criados no cenário não passam do limite da obra', () => {
  const d = data();
  const scenario: LobScenario = {
    id: 'c2',
    workId: W,
    name: 'Com marco',
    document: newScenarioDocument(d),
    revision: 1,
    createdBy: 'u1',
    createdAt: COPY,
    updatedAt: COPY,
  };
  scenario.document.services = [{ id: 'novo', workId: W, name: 'Vistoria', color: LOB_COLORS[2], orderIndex: 2, ...stamp }];
  scenario.document.activities = [...scenario.document.activities, block('n1', 'novo', 'l1', '2026-10-26', 1)];
  // Depois da cópia, o oficial chegou ao limite de serviços.
  const full = { ...d, services: [...d.services] };
  while (full.services.length < LOB_LIMITS.services)
    full.services.push({
      id: `x${full.services.length}`,
      workId: W,
      name: `Serviço ${full.services.length}`,
      color: LOB_COLORS[0],
      orderIndex: full.services.length,
      ...stamp,
    });
  assert.throws(
    () => planLobCommand(full, parseLobCommand({ type: 'adopt_scenario', workId: W, scenarioId: 'c2' }), ctx(), { scenario }),
    /passaria de 200 serviços/,
  );
  const ok = planLobCommand(d, parseLobCommand({ type: 'adopt_scenario', workId: W, scenarioId: 'c2' }), ctx(), { scenario });
  assert.deepEqual(
    ok.insert.services.map(x => x.id),
    ['novo'],
  );
});

test('IDP da Claudia diz quando a linha de base é a de referência', () => {
  const d = data();
  d.baselines = [baseline('contrato', 'Contratual', OLD, { reference: true, snapshot: [] })];
  const performance = lobPerformance(d);
  assert.equal(performance.baseline?.reference, true);
  assert.match(idpLine(performance), /contra a linha de base de referência "Contratual"/);
  d.baselines = [baseline('contrato', 'Contratual', OLD)];
  assert.match(idpLine(lobPerformance(d)), /contra a linha de base "Contratual"/);
});
