import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activityEnd,
  activityFinish,
  addWorkdays,
  cascade,
  deadlineDelay,
  delayDays,
  isLate,
  isMilestone,
  linkLabel,
  linkMinimumStart,
  linkOffset,
  LOB_COLORS,
  lobSpan,
  moveActivity,
  physicalProgress,
  planLaunch,
  plannedPercent,
  removeSlack,
  validateFlowDocument,
  workdaysBetween,
  type LobActivity,
  type LobData,
  type LobDependency,
  type LobLinkType,
  type ServiceFlowDocument,
} from '../src/domain/lob';
import { lobCriticalPath } from '../src/domain/lob-critical';
import { parseLobCommand, planLobCommand, type LobContext } from '../src/application/use-cases/lob-commands';
import { buildLobHistoryEntry, describeLobHistory, type LobHistoryNames } from '../src/application/use-cases/lob-history';

/** Tipos de ligação e marcos (16/12/2026, pedido da Giovanna, regras 17 a 24 do modelo). Calendário padrão:
 * segunda a sexta. 05/10/2026 é segunda. */

const W = 'obra-1';
const OLD = '2026-10-01T12:00:00.000Z';
const stamp = { createdAt: OLD, updatedAt: OLD };
const block = (id: string, start: string, durationDays: number, over: Partial<LobActivity> = {}): LobActivity => ({
  id,
  workId: W,
  serviceId: `s-${id}`,
  localId: 'l1',
  start,
  durationDays,
  ...stamp,
  ...over,
});
const link = (id: string, predecessorId: string, successorId: string, type: LobLinkType = 'TI', lagDays = 0): LobDependency => ({
  id,
  workId: W,
  predecessorId,
  successorId,
  lagDays,
  kind: 'fs',
  type,
  createdAt: OLD,
});

const P = block('p', '2026-10-05', 5); // termina sex 09/10; fim exclusivo seg 12/10
const M = block('m', '2026-10-09', 0); // marco na sexta 09/10

test('marco: término = o próprio dia, fim exclusivo = dia útil seguinte, como um bloco de um dia', () => {
  assert.equal(isMilestone(M), true);
  assert.equal(isMilestone(P), false);
  assert.equal(activityFinish(M), '2026-10-09');
  assert.equal(activityEnd(M), '2026-10-12');
  assert.equal(activityFinish(P), '2026-10-09');
  assert.equal(activityEnd(P), '2026-10-12');
  assert.deepEqual(lobSpan([M]), { start: '2026-10-09', end: '2026-10-12', finish: '2026-10-09', days: 3 });
});

test('linkMinimumStart: os quatro tipos entre blocos comuns, com e sem espera', () => {
  const cases: [LobLinkType, number, number, string][] = [
    ['TI', 0, 3, '2026-10-12'],
    ['TI', 2, 3, '2026-10-14'],
    ['TI', -1, 3, '2026-10-09'],
    ['II', 0, 3, '2026-10-05'],
    ['II', 2, 3, '2026-10-07'],
    ['TT', 0, 3, '2026-10-07'], // termina na sexta, junto com a predecessora
    ['TT', 1, 3, '2026-10-08'], // termina na segunda seguinte
    ['IT', 0, 3, '2026-10-01'], // termina na segunda 05/10, quando a predecessora começa
    ['IT', 4, 3, '2026-10-07'],
  ];
  for (const [type, lag, days, expected] of cases)
    assert.equal(linkMinimumStart({ type, lagDays: lag }, P, days), expected, `${type}${lag} com ${days} dias`);
});

test('linkMinimumStart: marco como predecessora e como sucessora (regra 18)', () => {
  // Marco depois de um bloco por TI: cai no último dia da predecessora.
  assert.equal(linkMinimumStart({ type: 'TI', lagDays: 0 }, P, 0), '2026-10-09');
  assert.equal(linkMinimumStart({ type: 'TI', lagDays: 2 }, P, 0), '2026-10-13');
  // Sucessora de um marco por TI: dia útil seguinte ao marco.
  assert.equal(linkMinimumStart({ type: 'TI', lagDays: 0 }, M, 3), '2026-10-12');
  // Marco depois de marco: o mesmo dia.
  assert.equal(linkMinimumStart({ type: 'TI', lagDays: 0 }, M, 0), '2026-10-09');
  assert.equal(linkMinimumStart({ type: 'II', lagDays: 0 }, M, 3), '2026-10-09');
  assert.equal(linkMinimumStart({ type: 'TT', lagDays: 0 }, M, 3), '2026-10-07');
  assert.equal(linkMinimumStart({ type: 'IT', lagDays: 0 }, M, 3), '2026-10-07');
  assert.equal(linkMinimumStart({ type: 'TT', lagDays: 0 }, P, 0), '2026-10-09');
  assert.equal(linkMinimumStart({ type: 'IT', lagDays: 0 }, P, 0), '2026-10-05');
});

test('TI entre blocos comuns é exatamente a conta de antes da 0079 (regra 21), sem tipo gravado também', () => {
  const calendar = { weekdays: [1, 2, 3, 4, 5, 6], holidays: ['2026-10-12', '2026-11-02'] };
  for (const start of ['2026-10-03', '2026-10-05', '2026-10-09', '2026-10-30'])
    for (const du of [1, 2, 5, 17])
      for (const lag of [-6, -1, 0, 1, 3, 20])
        for (const succ of [1, 4]) {
          const pred = { start, durationDays: du };
          const old = addWorkdays(activityEnd(pred, calendar), lag, calendar);
          assert.equal(linkMinimumStart({ lagDays: lag }, pred, succ, calendar), old);
          assert.equal(linkMinimumStart({ type: 'TI', lagDays: lag }, pred, succ, calendar), old);
        }
});

test('linkOffset dá a mesma data que linkMinimumStart a partir do início da predecessora', () => {
  for (const type of ['TI', 'II', 'TT', 'IT'] as LobLinkType[])
    for (const pd of [0, 1, 5])
      for (const sd of [0, 1, 3])
        for (const lag of [-3, 0, 2]) {
          const pred = { start: '2026-10-05', durationDays: pd };
          assert.equal(
            addWorkdays(pred.start, linkOffset({ type, lagDays: lag }, pd, sd)),
            linkMinimumStart({ type, lagDays: lag }, pred, sd),
            `${type}${lag} ${pd}→${sd}`,
          );
        }
});

test('linkLabel: "TI", "II+4", "TT−2"', () => {
  assert.equal(linkLabel({ lagDays: 0 }), 'TI');
  assert.equal(linkLabel({ type: 'II', lagDays: 4 }), 'II+4');
  assert.equal(linkLabel({ type: 'TT', lagDays: -2 }), 'TT−2');
});

test('cascade e mover respeitam o tipo: só empurra quem fica antes do mínimo (regra 23)', () => {
  const a = block('a', '2026-10-05', 5);
  const b = block('b', '2026-10-05', 3); // II+2 pede 07/10
  const c = block('c', '2026-10-01', 3); // TT pede 07/10
  const d = block('d', '2026-10-20', 2); // IT com folga dada à mão: fica
  const deps = [link('1', 'a', 'b', 'II', 2), link('2', 'a', 'c', 'TT'), link('3', 'a', 'd', 'IT')];
  const changed = new Map(cascade([a, b, c, d], deps).map(x => [x.id, x.start]));
  assert.deepEqual(Object.fromEntries(changed), { b: '2026-10-07', c: '2026-10-07' });

  // Mover a predecessora uma semana: II e TT andam junto; a IT continua dentro da folga.
  const settled = [a, { ...b, start: '2026-10-07' }, { ...c, start: '2026-10-07' }, d];
  const moved = new Map(moveActivity(settled, deps, 'a', '2026-10-12').map(x => [x.id, x.start]));
  assert.equal(moved.get('a'), '2026-10-12');
  assert.equal(moved.get('b'), '2026-10-14');
  assert.equal(moved.get('c'), '2026-10-14');
  assert.equal(moved.has('d'), false);

  // Esticar a sucessora de uma TT puxa o início dela para trás no mínimo, mas a cascata não antecipa: fica onde está.
  const stretched = moveActivity(settled, deps, 'c', '2026-10-07', 5);
  assert.deepEqual(
    stretched.map(x => [x.id, x.start, x.durationDays]),
    [['c', '2026-10-07', 5]],
  );
});

test('marco no meio da rede: a sucessora começa no dia útil seguinte e "Remover folgas" encosta tudo', () => {
  const a = block('a', '2026-10-05', 5); // termina 09/10
  const m = block('m', '2026-10-20', 0); // folga dada à mão
  const b = block('b', '2026-10-26', 2);
  const deps = [link('1', 'a', 'm'), link('2', 'm', 'b')];
  const slackless = new Map(removeSlack([a, m, b], deps).map(x => [x.id, x.start]));
  assert.equal(slackless.get('m'), '2026-10-09');
  assert.equal(slackless.get('b'), '2026-10-12');
});

test('caminho crítico: igual ao de antes só com TI, e conta II e marco', () => {
  // Referência: o algoritmo de antes da 0079 (fim tardio = início tardio da sucessora − espera).
  const reference = (activities: LobActivity[], dependencies: LobDependency[]) => {
    const byId = new Map(activities.map(a => [a.id, a]));
    let end = activityEnd(activities[0]);
    for (const a of activities) if (activityEnd(a) > end) end = activityEnd(a);
    const lateStart = new Map<string, string>();
    const order = [...activities].sort((x, y) => (x.start < y.start ? 1 : -1));
    const result = new Map<string, number>();
    // Rede em cadeia simples, já em ordem reversa pela data.
    for (const a of order) {
      let lateEnd = end;
      for (const d of dependencies.filter(x => x.predecessorId === a.id)) {
        const limit = addWorkdays(lateStart.get(d.successorId)!, -d.lagDays);
        if (limit < lateEnd) lateEnd = limit;
      }
      const late = addWorkdays(lateEnd, -a.durationDays);
      lateStart.set(a.id, late);
      result.set(a.id, late >= a.start ? workdaysBetween(a.start, late) : -workdaysBetween(late, a.start));
      void byId;
    }
    return result;
  };
  const chain = [block('a', '2026-10-05', 5), block('b', '2026-10-14', 3), block('c', '2026-10-19', 4), block('x', '2026-10-05', 2)];
  const deps = [link('1', 'a', 'b', 'TI', 0), link('2', 'b', 'c', 'TI', 0), link('3', 'x', 'c', 'TI', 1)];
  assert.deepEqual(lobCriticalPath(chain, deps).floatDays, reference(chain, deps));

  // II: o bloco b começa junto com a; a termina depois de b, então a é que define o fim.
  const a = block('a', '2026-10-05', 10);
  const b = block('b', '2026-10-05', 3);
  const m = block('m', '2026-10-16', 0); // marco no último dia de a
  const critical = lobCriticalPath([a, b, m], [link('1', 'a', 'b', 'II'), link('2', 'a', 'm', 'TI')]);
  assert.equal(critical.floatDays.get('a'), 0);
  assert.equal(critical.floatDays.get('m'), 0);
  assert.equal(critical.floatDays.get('b'), 7);
});

test('marco: previsto 100% no dia dele, peso zero no avanço, atraso e prazo (regras 19 e 20)', () => {
  const m = block('m', '2026-10-09', 0, { deadline: '2026-10-07' });
  assert.equal(plannedPercent(m, '2026-10-08'), 0);
  assert.equal(plannedPercent(m, '2026-10-09'), 100);
  assert.equal(deadlineDelay(m), 2);
  assert.equal(deadlineDelay({ ...m, actualFinish: '2026-10-06' }), 0);
  assert.equal(deadlineDelay({ ...m, deadline: undefined }), 0);
  // Prazo estourado: atrasado mesmo antes do dia dele, pelos dias além do prazo.
  assert.equal(isLate(m, 0, '2026-10-01'), true);
  assert.equal(delayDays(m, 0, '2026-10-01'), 2);
  // Sem prazo: atrasado só depois do dia, sem cumprir.
  const free = { ...m, deadline: undefined };
  assert.equal(isLate(free, 0, '2026-10-09'), false);
  assert.equal(isLate(free, 0, '2026-10-13'), true);
  assert.equal(delayDays(free, 0, '2026-10-13'), 2);
  assert.equal(isLate(free, 100, '2026-10-13'), false);
  assert.equal(delayDays(free, 100, '2026-10-13'), 0);
  // Peso pela duração: o marco não mexe no avanço.
  const p = block('p', '2026-10-05', 5);
  assert.equal(physicalProgress([p, free], { p: 50, m: 0 }), 50);
});

test('fluxo: o tipo da predecessora só fica gravado quando não é TI; lançamento usa o tipo', () => {
  const flow = validateFlowDocument({
    name: 'Fluxo',
    direction: 'bottom_up',
    services: [
      { id: 'f1', name: 'Estrutura', color: '#123456', durationDays: 5, predecessors: [] },
      { id: 'f2', name: 'Instalações', color: '#654321', durationDays: 3, predecessors: [{ serviceId: 'f1', lagDays: 2, type: 'II' }] },
      { id: 'f3', name: 'Reboco', color: '#abcdef', durationDays: 4, predecessors: [{ serviceId: 'f1', lagDays: 0, type: 'TI' }] },
    ],
  });
  assert.deepEqual(flow.services[1].predecessors, [{ serviceId: 'f1', lagDays: 2, type: 'II' }]);
  assert.deepEqual(flow.services[2].predecessors, [{ serviceId: 'f1', lagDays: 0 }]);
  assert.throws(
    () =>
      validateFlowDocument({
        ...flow,
        services: [flow.services[0], { ...flow.services[1], predecessors: [{ serviceId: 'f1', lagDays: 0, type: 'XX' }] }],
      }),
    /Tipo de ligação inválido/,
  );
  let n = 0;
  const plan = planLaunch({
    workId: W,
    flow: flow as ServiceFlowDocument,
    locals: [{ id: 'l1', workId: W, name: 'Térreo', orderIndex: 0, ...stamp }],
    params: { localIds: ['l1'], start: '2026-10-05', direction: 'bottom_up', rhythm: { kind: 'continuous' } },
    existing: { services: [], activities: [], dependencies: [] },
    launchId: 'launch',
    now: OLD,
    newId: () => `n${++n}`,
  });
  const byName = new Map(plan.services.map(s => [s.name, s.id]));
  const start = (name: string) => plan.activities.find(a => a.serviceId === byName.get(name))!.start;
  assert.equal(start('Estrutura'), '2026-10-05');
  assert.equal(start('Instalações'), '2026-10-07');
  assert.equal(start('Reboco'), '2026-10-12');
  assert.deepEqual(plan.dependencies.map(d => d.type).sort(), ['II', 'TI']);
});

// ─── Comandos ────────────────────────────────────────────────────────────────

let seq = 0;
const ctx = (): LobContext => ({ actorId: 'u1', now: '2026-10-02T12:00:00.000Z', today: '2026-10-02', newId: () => `id-${++seq}` });
function data(): LobData {
  return {
    locals: [
      { id: 'l1', workId: W, name: 'Térreo', orderIndex: 0, ...stamp },
      { id: 'l2', workId: W, name: '1º pavimento', orderIndex: 1, ...stamp },
    ],
    services: [
      { id: 's1', workId: W, name: 'Estrutura', color: LOB_COLORS[0], orderIndex: 0, ...stamp },
      { id: 'sm', workId: W, name: 'Vistoria de liberação', color: LOB_COLORS[1], orderIndex: 1, milestone: true, ...stamp },
    ],
    activities: [
      block('a1', '2026-10-05', 5, { serviceId: 's1', localId: 'l1' }),
      block('a2', '2026-10-12', 5, { serviceId: 's1', localId: 'l2' }),
    ],
    dependencies: [{ ...link('d1', 'a1', 'a2'), kind: 'crew' }],
    baselines: [],
    launches: [],
    measurements: [],
    items: [],
    photos: [],
    costs: [],
  };
}
const plan = (input: Record<string, unknown>, d = data()) => planLobCommand(d, parseLobCommand(input), ctx());

test('comandos: serviço de marco e marco num local ou na obra inteira', () => {
  const created = plan({ type: 'create_service', workId: W, name: 'Habite-se', milestone: true });
  assert.equal(created.insert.services[0].milestone, true);
  assert.equal(plan({ type: 'create_service', workId: W, name: 'Pintura' }).insert.services[0].milestone, undefined);

  const whole = plan({
    type: 'create_activity',
    workId: W,
    serviceId: 'sm',
    localId: null,
    start: '2026-10-10',
    durationDays: 0,
    deadline: '2026-10-20',
  });
  assert.equal(whole.insert.activities[0].localId, null);
  assert.equal(whole.insert.activities[0].start, '2026-10-12'); // sábado vai ao próximo dia útil
  assert.equal(whole.insert.activities[0].deadline, '2026-10-20');
  assert.equal(
    plan({ type: 'create_activity', workId: W, serviceId: 'sm', localId: 'l1', start: '2026-10-09', durationDays: 0 }).insert.activities[0]
      .localId,
    'l1',
  );

  assert.throws(
    () => plan({ type: 'create_activity', workId: W, serviceId: 's1', localId: null, start: '2026-10-09', durationDays: 3 }),
    /Só o marco/,
  );
  assert.throws(
    () => plan({ type: 'create_activity', workId: W, serviceId: 'sm', localId: 'l1', start: '2026-10-09', durationDays: 2 }),
    /é um marco/,
  );
  const withWhole = data();
  withWhole.activities.push(block('mw', '2026-10-20', 0, { serviceId: 'sm', localId: null }));
  assert.throws(
    () => plan({ type: 'create_activity', workId: W, serviceId: 'sm', localId: null, start: '2026-10-09', durationDays: 0 }, withWhole),
    /já está na obra inteira/,
  );
  // Bloco comum não fica com duração zero, nem por "mover/esticar" nem por "devolver datas".
  assert.throws(() => plan({ type: 'update_activity', activityId: 'a1', durationDays: 0 }), /Só o marco tem duração zero/);
  assert.throws(
    () => plan({ type: 'set_activity_dates', workId: W, items: [{ activityId: 'a1', start: '2026-10-05', durationDays: 0 }] }),
    /Só o marco tem duração zero/,
  );
  const deadline = plan({ type: 'update_activity', activityId: 'mw', deadline: '2026-10-30' }, withWhole);
  assert.equal(deadline.update.activities[0].deadline, '2026-10-30');
  assert.equal(plan({ type: 'update_activity', activityId: 'mw', deadline: null }, withWhole).update.activities[0].deadline, undefined);
});

test('comandos: ligação com tipo, troca de tipo e "equipe segue" sempre TI', () => {
  const d = data();
  d.activities.push(block('b1', '2026-10-05', 3, { serviceId: 's2', localId: 'l1' }));
  d.services.push({ id: 's2', workId: W, name: 'Instalações', color: LOB_COLORS[2], orderIndex: 2, ...stamp });
  const added = plan({ type: 'add_dependency', workId: W, predecessorId: 'a1', successorId: 'b1', lagDays: 2, linkType: 'II' }, d);
  assert.equal(added.insert.dependencies[0].type, 'II');
  assert.deepEqual(
    added.update.activities.map(a => [a.id, a.start]),
    [['b1', '2026-10-07']],
  );
  assert.equal(
    plan({ type: 'add_dependency', workId: W, predecessorId: 'a1', successorId: 'b1', lagDays: 0 }, d).insert.dependencies[0].type,
    'TI',
  );
  assert.throws(
    () => plan({ type: 'add_dependency', workId: W, predecessorId: 'a1', successorId: 'b1', lagDays: 0, linkType: 'XY' }, d),
    /Tipo de ligação inválido/,
  );
  assert.throws(
    () => plan({ type: 'add_dependency', workId: W, predecessorId: 'a1', successorId: 'b1', lagDays: 0, kind: 'crew', linkType: 'TT' }, d),
    /equipe segue/,
  );
  // Só o tipo: a espera fica; a sucessora é empurrada se o novo tipo pedir.
  d.dependencies.push(link('d2', 'a1', 'b1', 'II', 0));
  const changed = plan({ type: 'update_dependency', dependencyId: 'd2', linkType: 'TI' }, d);
  assert.deepEqual(
    changed.update.dependencies.map(x => [x.type, x.lagDays]),
    [['TI', 0]],
  );
  assert.deepEqual(
    changed.update.activities.map(a => [a.id, a.start]),
    [['b1', '2026-10-12']],
  );
  assert.throws(() => plan({ type: 'update_dependency', dependencyId: 'd1', linkType: 'II' }, d), /equipe segue/);
  assert.throws(() => parseLobCommand({ type: 'update_dependency', dependencyId: 'd2' }), /Informe a espera ou o tipo/);
});

test('histórico: tipo da ligação, troca de tipo e marco criado na obra inteira', () => {
  const d = data();
  d.services.push({ id: 's2', workId: W, name: 'Instalações', color: LOB_COLORS[2], orderIndex: 2, ...stamp });
  d.activities.push(block('b1', '2026-10-05', 3, { serviceId: 's2', localId: 'l1' }));
  const names = (x: LobData): LobHistoryNames => ({
    services: new Map(x.services.map(s => [s.id, s.name])),
    locals: new Map(x.locals.map(l => [l.id, l.name])),
    activities: new Map(x.activities.map(a => [a.id, { serviceId: a.serviceId, localId: a.localId }])),
    authors: new Map(),
  });
  const text = (x: LobData, input: Record<string, unknown>) => {
    const command = parseLobCommand(input);
    const entry = buildLobHistoryEntry(x, command, planLobCommand(x, command, ctx()), ctx());
    assert.ok(entry);
    return { entry, text: describeLobHistory(entry, names(x)).text };
  };
  const added = text(d, { type: 'add_dependency', workId: W, predecessorId: 'a1', successorId: 'b1', lagDays: 2, linkType: 'II' });
  assert.equal(added.entry.changes.linkType, 'II');
  assert.equal(added.text, 'Ligou Estrutura · Térreo → Instalações · Térreo (tipo II; espera 2; 1 sucessora empurrada).');
  // Ligação TI (o padrão) não grava o tipo: o histórico de antes continua igual.
  assert.equal(
    text(d, { type: 'add_dependency', workId: W, predecessorId: 'a1', successorId: 'b1', lagDays: 0 }).entry.changes.linkType,
    undefined,
  );

  d.dependencies.push(link('d2', 'a1', 'b1', 'II', 0));
  const changed = text(d, { type: 'update_dependency', dependencyId: 'd2', linkType: 'TT' });
  assert.equal(changed.entry.changes.previousLinkType, 'II');
  assert.match(changed.text, /^Mudou o tipo da ligação Estrutura · Térreo → Instalações · Térreo de II para TT/);
  // Só a espera: a frase de sempre.
  assert.match(text(d, { type: 'update_dependency', dependencyId: 'd2', lagDays: 1 }).text, /^Mudou a espera da ligação/);

  const milestone = text(d, {
    type: 'create_activity',
    workId: W,
    serviceId: 'sm',
    localId: null,
    start: '2026-10-20',
    durationDays: 0,
    deadline: '2026-10-30',
  });
  assert.equal(milestone.entry.changes.milestone, true);
  assert.equal(milestone.entry.changes.deadline, '2026-10-30');
  assert.equal(milestone.text, 'Criou o marco Vistoria de liberação · obra inteira (em 20/10/2026; prazo 30/10/2026).');
});
