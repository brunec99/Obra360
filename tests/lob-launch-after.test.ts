import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLobCommand } from '../src/application/use-cases/lob-commands';
import {
  activityEnd,
  addWorkdays,
  localOffsetLabel,
  LOCAL_OFFSETS,
  planLaunch,
  type FlowService,
  type LaunchInput,
  type LobActivity,
  type LobLaunchParams,
  type LobLocal,
  type LobService,
} from '../src/domain/lob';
import { PACKAGE_LIMITS } from '../src/domain/lob-package';

/** Lançar um fluxo "depois de um serviço da obra" (16/12/2026, pedido da Giovanna): o serviço inicial do fluxo começa,
 * em cada local, depois do bloco do serviço predecessor no mesmo local ou N locais abaixo ou acima, com espera.
 *
 * A obra tem Estrutura em quatro locais, encadeada: Térreo 02/11, 1º 16/11, 2º 30/11 e 3º 14/12 de 2026 (10 dias úteis
 * cada, segunda a sexta). O fluxo é Alvenaria (5 dias, inicial) → Reboco (5 dias, logo depois da Alvenaria). */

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
const LOCALS = [local('l1', 'Térreo', 0), local('l2', '1º pavimento', 1), local('l3', '2º pavimento', 2), local('l4', '3º pavimento', 3)];
const ESTRUTURA: LobService = {
  id: 'svc-e',
  workId: W,
  name: 'Estrutura',
  color: '#336699',
  orderIndex: 0,
  createdAt: NOW,
  updatedAt: NOW,
};
const est = (n: number, start: string): LobActivity => ({
  id: `e${n}`,
  workId: W,
  serviceId: 'svc-e',
  localId: `l${n}`,
  start,
  durationDays: 10,
  createdAt: NOW,
  updatedAt: NOW,
});
const BLOCKS = [est(1, '2026-11-02'), est(2, '2026-11-16'), est(3, '2026-11-30'), est(4, '2026-12-14')];
const fs = (id: string, name: string, durationDays: number, predecessors: FlowService['predecessors'] = []): FlowService => ({
  id,
  name,
  color: '#eb6834',
  durationDays,
  predecessors,
});
const FLOW = [fs('f-alv', 'Alvenaria', 5), fs('f-reb', 'Reboco', 5, [{ serviceId: 'f-alv', lagDays: 0 }])];
let seq = 0;
const launch = (params: Partial<LobLaunchParams>, over: Partial<LaunchInput> = {}) =>
  planLaunch({
    workId: W,
    flow: { name: 'Acabamento', direction: 'bottom_up', services: FLOW },
    locals: LOCALS,
    params: {
      localIds: ['l1', 'l2', 'l3', 'l4'],
      direction: 'bottom_up',
      rhythm: { kind: 'continuous' },
      after: { serviceId: 'svc-e', localOffset: 0, lagDays: 0 },
      ...params,
    },
    existing: { services: [ESTRUTURA], activities: BLOCKS, dependencies: [] },
    launchId: 'launch-1',
    now: NOW,
    newId: () => `id-${++seq}`,
    ...over,
  });
type Plan = ReturnType<typeof planLaunch>;
const blockOf = (plan: Plan, name: string, localId: string) => {
  const svc = plan.services.find(s => s.name === name);
  return plan.activities.find(a => a.serviceId === svc?.id && a.localId === localId)!;
};
const linksInto = (plan: Plan, successor: LobActivity) =>
  plan.dependencies
    .filter(d => d.successorId === successor.id)
    .map(d => ({ from: d.predecessorId, lag: d.lagDays, kind: d.kind }))
    .sort((a, b) => a.from.localeCompare(b.from));
const end = (id: string) => activityEnd(BLOCKS.find(b => b.id === id)!);

test('depois de um serviço, no mesmo local: cada Alvenaria começa no fim da Estrutura do local, ligada a ela', () => {
  const plan = launch({});
  assert.deepEqual(
    ['l1', 'l2', 'l3', 'l4'].map(l => blockOf(plan, 'Alvenaria', l).start),
    [end('e1'), end('e2'), end('e3'), end('e4')],
  );
  const a2 = blockOf(plan, 'Alvenaria', 'l2');
  // A ligação com a Estrutura (fs, espera 0) e a equipe que vem do Térreo (crew).
  assert.deepEqual(
    linksInto(plan, a2),
    [
      { from: 'e2', lag: 0, kind: 'fs' },
      { from: blockOf(plan, 'Alvenaria', 'l1').id, lag: 0, kind: 'crew' },
    ].sort((a, b) => a.from.localeCompare(b.from)),
  );
  // O resto do fluxo segue a Alvenaria do mesmo local, como sempre.
  assert.equal(blockOf(plan, 'Reboco', 'l1').start, activityEnd(blockOf(plan, 'Alvenaria', 'l1')));
  // A prévia local a local: o bloco seguido, o início, o que definiu e o fim do fluxo no local.
  assert.deepEqual(
    plan.locals.map(l => ({ local: l.localId, pred: l.predecessorId, start: l.start, driver: l.driver })),
    [
      { local: 'l1', pred: 'e1', start: end('e1'), driver: 'predecessor' },
      { local: 'l2', pred: 'e2', start: end('e2'), driver: 'predecessor' },
      { local: 'l3', pred: 'e3', start: end('e3'), driver: 'predecessor' },
      { local: 'l4', pred: 'e4', start: end('e4'), driver: 'predecessor' },
    ],
  );
  assert.equal(plan.locals[0].finish, addWorkdays(activityEnd(blockOf(plan, 'Alvenaria', 'l1')), 4));
});

test('1 local abaixo: o primeiro local não tem predecessora e precisa da data "Não antes de"', () => {
  assert.throws(() => launch({ after: { serviceId: 'svc-e', localOffset: -1, lagDays: 0 } }), {
    message: 'Térreo: não há bloco de Estrutura 1 local abaixo para o fluxo começar depois. Informe a data "Não antes de".',
  });
  const plan = launch({ start: '2026-11-02', after: { serviceId: 'svc-e', localOffset: -1, lagDays: 0 } });
  const a1 = blockOf(plan, 'Alvenaria', 'l1');
  assert.equal(a1.start, '2026-11-02');
  assert.deepEqual(linksInto(plan, a1), []);
  // 1º pavimento: depois da Estrutura do Térreo (16/11), que vence o ritmo (a Alvenaria do Térreo acaba em 09/11).
  const a2 = blockOf(plan, 'Alvenaria', 'l2');
  assert.equal(a2.start, end('e1'));
  assert.ok(linksInto(plan, a2).some(l => l.from === 'e1' && l.kind === 'fs'));
  assert.deepEqual(
    plan.locals.map(l => [l.predecessorId, l.driver]),
    [
      [undefined, 'date'],
      ['e1', 'predecessor'],
      ['e2', 'predecessor'],
      ['e3', 'predecessor'],
    ],
  );
});

test('1 local acima: o último local, sem Estrutura acima, segue o ritmo da equipe', () => {
  const plan = launch({ after: { serviceId: 'svc-e', localOffset: 1, lagDays: 0 } });
  assert.equal(blockOf(plan, 'Alvenaria', 'l1').start, end('e2'));
  assert.equal(blockOf(plan, 'Alvenaria', 'l3').start, end('e4'));
  const a4 = blockOf(plan, 'Alvenaria', 'l4');
  assert.equal(a4.start, activityEnd(blockOf(plan, 'Alvenaria', 'l3')));
  assert.deepEqual(plan.locals[3], { localId: 'l4', start: a4.start, driver: 'rhythm', finish: plan.locals[3].finish });
  assert.ok(!('predecessorId' in plan.locals[3]));
});

test('a espera conta em dias úteis, negativa antecipa; a data "Não antes de" vence quando é mais tarde', () => {
  const plan = launch({ after: { serviceId: 'svc-e', localOffset: 0, lagDays: 2 } });
  const a1 = blockOf(plan, 'Alvenaria', 'l1');
  assert.equal(a1.start, addWorkdays(end('e1'), 2));
  assert.deepEqual(linksInto(plan, a1), [{ from: 'e1', lag: 2, kind: 'fs' }]);
  const early = launch({ after: { serviceId: 'svc-e', localOffset: 0, lagDays: -3 } });
  assert.equal(blockOf(early, 'Alvenaria', 'l1').start, addWorkdays(end('e1'), -3));
  // "Não antes de" 01/12: o Térreo espera a data; o 1º e o 2º pavimento, a equipe que vem de baixo (ela acaba depois da
  // Estrutura deles); o 3º, a Estrutura (28/12).
  const floor = launch({ start: '2026-12-01' });
  assert.deepEqual(
    floor.locals.map(l => [l.start, l.driver]),
    [
      ['2026-12-01', 'date'],
      ['2026-12-08', 'rhythm'],
      ['2026-12-15', 'rhythm'],
      [end('e4'), 'predecessor'],
    ],
  );
});

test('takt: o ritmo pode vencer a predecessora; "todos juntos" sem predecessora e sem data é recusado', () => {
  // Takt de 12 dias: a Alvenaria do 1º pavimento começa 12 dias úteis depois da do Térreo (02/12), depois da Estrutura (30/11).
  const takt = launch({ rhythm: { kind: 'takt', days: 12 } });
  const a1 = blockOf(takt, 'Alvenaria', 'l1');
  assert.equal(blockOf(takt, 'Alvenaria', 'l2').start, addWorkdays(a1.start, 12));
  assert.deepEqual(takt.locals[1].driver, 'rhythm');
  assert.equal(takt.locals[1].predecessorId, 'e2');
  assert.ok(linksInto(takt, blockOf(takt, 'Alvenaria', 'l2')).some(l => l.from === 'e2' && l.kind === 'fs'));
  assert.throws(() => launch({ rhythm: { kind: 'together' }, after: { serviceId: 'svc-e', localOffset: 1, lagDays: 0 } }), {
    message: '3º pavimento: não há bloco de Estrutura 1 local acima para o fluxo começar depois. Informe a data "Não antes de".',
  });
});

test('topo → base: a ordem dos locais do lançamento inverte, mas "abaixo" continua sendo na ordem da obra', () => {
  const plan = launch({ direction: 'top_down', start: '2026-11-02', after: { serviceId: 'svc-e', localOffset: -1, lagDays: 0 } });
  assert.deepEqual(
    plan.locals.map(l => l.localId),
    ['l4', 'l3', 'l2', 'l1'],
  );
  assert.equal(plan.locals[0].predecessorId, 'e3');
  assert.equal(plan.locals[3].predecessorId, undefined);
});

test('bloco do fluxo que já existe é mantido e aparece como "existing" na prévia', () => {
  const alvenaria: LobService = { ...ESTRUTURA, id: 'svc-a', name: 'Alvenaria', orderIndex: 1 };
  const old: LobActivity = { ...est(2, '2027-01-04'), id: 'old-a2', serviceId: 'svc-a' };
  const plan = launch({}, { existing: { services: [ESTRUTURA, alvenaria], activities: [...BLOCKS, old], dependencies: [] } });
  assert.deepEqual(plan.locals[1], { localId: 'l2', start: '2027-01-04', driver: 'existing', finish: plan.locals[1].finish });
  assert.deepEqual(plan.skipped, [{ serviceName: 'Alvenaria', localName: '1º pavimento' }]);
});

test('o serviço predecessor existe na obra e não faz parte do fluxo; limites da espera e do local', () => {
  assert.throws(() => launch({ after: { serviceId: 'sumiu', localOffset: 0, lagDays: 0 } }), {
    message: 'O serviço predecessor não existe mais na obra. Recarregue a página.',
  });
  const alvenaria: LobService = { ...ESTRUTURA, id: 'svc-a', name: 'ALVENARIA', orderIndex: 1 };
  assert.throws(
    () =>
      launch(
        { after: { serviceId: 'svc-a', localOffset: 0, lagDays: 0 } },
        { existing: { services: [ESTRUTURA, alvenaria], activities: BLOCKS, dependencies: [] } },
      ),
    { message: '"ALVENARIA" faz parte deste fluxo: escolha como predecessora um serviço de fora dele.' },
  );
  assert.throws(() => launch({ after: { serviceId: 'svc-e', localOffset: 4, lagDays: 0 } }), {
    message: 'Local da predecessora inválido: use até 3 locais abaixo ou acima.',
  });
  assert.throws(() => launch({ after: { serviceId: 'svc-e', localOffset: 0, lagDays: 1.5 } }), {
    message: 'Espera inválida: use de −365 a 365 dias úteis.',
  });
  assert.throws(() => launch({ after: undefined }), { message: 'Informe a data de início do lançamento.' });
  assert.throws(() => launch({ start: '05/10/2026' }), { message: 'Data "Não antes de" inválida.' });
});

test('as opções e os nomes do local são os de "Editar o pacote"', () => {
  assert.equal(PACKAGE_LIMITS.localOffset, 3);
  assert.deepEqual(LOCAL_OFFSETS, [0, -1, -2, -3, 1, 2, 3]);
  assert.deepEqual(LOCAL_OFFSETS.map(localOffsetLabel), [
    'mesmo local',
    '1 local abaixo',
    '2 locais abaixo',
    '3 locais abaixo',
    '1 local acima',
    '2 locais acima',
    '3 locais acima',
  ]);
});

test('parse do lançamento: com "depois de", a data é opcional e sai sem chave; sem, continua obrigatória', () => {
  const base = { type: 'launch_flow', workId: W, flowId: 'flow-1' };
  const params = { localIds: ['l1', 'l1', 'l2'], direction: 'bottom_up', rhythm: { kind: 'continuous' } };
  assert.deepEqual(
    parseLobCommand({ ...base, params: { ...params, after: { serviceId: 'svc-e', localOffset: '-1', lagDays: '2' }, start: '' } }),
    {
      ...base,
      params: {
        localIds: ['l1', 'l2'],
        direction: 'bottom_up',
        rhythm: { kind: 'continuous' },
        after: { serviceId: 'svc-e', localOffset: -1, lagDays: 2 },
      },
    },
  );
  assert.deepEqual(parseLobCommand({ ...base, params: { ...params, after: { serviceId: 'svc-e' }, start: '2026-12-01' } }), {
    ...base,
    params: {
      localIds: ['l1', 'l2'],
      start: '2026-12-01',
      direction: 'bottom_up',
      rhythm: { kind: 'continuous' },
      after: { serviceId: 'svc-e', localOffset: 0, lagDays: 0 },
    },
  });
  // O lançamento antigo continua igual, sem `after`.
  assert.deepEqual(parseLobCommand({ ...base, params: { ...params, start: '2026-12-01' } }), {
    ...base,
    params: { localIds: ['l1', 'l2'], start: '2026-12-01', direction: 'bottom_up', rhythm: { kind: 'continuous' } },
  });
  assert.throws(() => parseLobCommand({ ...base, params }), { message: 'Data de início inválida.' });
  assert.throws(() => parseLobCommand({ ...base, params: { ...params, after: {} } }), { message: 'Escolha o serviço que o fluxo segue.' });
  assert.throws(() => parseLobCommand({ ...base, params: { ...params, after: { serviceId: 'svc-e', localOffset: -4 } } }), {
    message: 'Local da predecessora inválido: use até 3 locais abaixo ou acima.',
  });
  assert.throws(() => parseLobCommand({ ...base, params: { ...params, after: { serviceId: 'svc-e' }, start: '01/12/2026' } }), {
    message: 'Data "Não antes de" inválida.',
  });
});

test('com tipo (regra 14, fusão com a etapa b): II começa junto com a Estrutura do local mais a espera, gravado como II', () => {
  // Takt de 10 dias para o ritmo não puxar: cada Alvenaria fica presa só à Estrutura do próprio local.
  const plan = launch({ rhythm: { kind: 'takt', days: 10 }, after: { serviceId: 'svc-e', localOffset: 0, lagDays: 2, type: 'II' } });
  assert.deepEqual(
    ['l1', 'l2', 'l3', 'l4'].map(l => blockOf(plan, 'Alvenaria', l).start),
    BLOCKS.map(b => addWorkdays(b.start, 2)),
  );
  const link = plan.dependencies.find(d => d.predecessorId === 'e1')!;
  assert.equal(link.type, 'II');
  assert.equal(link.lagDays, 2);
  // Sem tipo, TI como antes; e o parse só guarda o tipo quando não é TI.
  assert.equal(launch({}).dependencies.find(d => d.predecessorId === 'e1')!.type, 'TI');
  const parsed = parseLobCommand({
    type: 'launch_flow',
    workId: W,
    flowId: 'flow-1',
    params: {
      localIds: ['l1'],
      direction: 'bottom_up',
      rhythm: { kind: 'continuous' },
      after: { serviceId: 'svc-e', localOffset: 0, lagDays: 0, type: 'TI' },
    },
  });
  assert.ok(parsed.type === 'launch_flow' && parsed.params.after && !('type' in parsed.params.after));
  assert.throws(
    () =>
      parseLobCommand({
        type: 'launch_flow',
        workId: W,
        flowId: 'flow-1',
        params: { localIds: ['l1'], direction: 'bottom_up', rhythm: { kind: 'continuous' }, after: { serviceId: 'svc-e', type: 'XX' } },
      }),
    /Tipo de ligação inválido/,
  );
});

test('depois de um marco da obra inteira: todos os locais seguem o mesmo marco', () => {
  const marco: LobService = { ...ESTRUTURA, id: 'svc-m', name: 'Fim da estrutura', milestone: true, orderIndex: 1 };
  const fim: LobActivity = { ...est(1, '2026-12-28'), id: 'm1', serviceId: 'svc-m', localId: null, durationDays: 0 };
  const plan = launch(
    { rhythm: { kind: 'together' }, after: { serviceId: 'svc-m', localOffset: 0, lagDays: 0 } },
    { existing: { services: [ESTRUTURA, marco], activities: [...BLOCKS, fim], dependencies: [] } },
  );
  // Marco em 28/12 (segunda): a sucessora por TI começa no dia útil seguinte, em todos os locais.
  assert.deepEqual(
    ['l1', 'l2', 'l3', 'l4'].map(l => blockOf(plan, 'Alvenaria', l).start),
    ['2026-12-29', '2026-12-29', '2026-12-29', '2026-12-29'],
  );
  assert.equal(plan.dependencies.filter(d => d.predecessorId === 'm1').length, 4);
});
