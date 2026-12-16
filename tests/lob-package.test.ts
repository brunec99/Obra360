import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activityEnd,
  activityFinish,
  addWorkdays,
  emptyLobData,
  isWorkday,
  type LobActivity,
  type LobCalendar,
  type LobCommand,
  type LobData,
  type LobDependency,
  type LobLocal,
  type LobPackageEdit,
  type LobService,
} from '../src/domain/lob';
import { createPackageMovePlanner, isStartedActivity, packageLogic, planPackageEdit, planPackageMove } from '../src/domain/lob-package';
import { isLobScheduleCommand, parseLobCommand, planLobCommand } from '../src/application/use-cases/lob-commands';

/** O pacote inteiro na Linha de Balanço (25/11/2026, pedido do Jorge Lucas; modelo aprovado com as
 * regras numeradas citadas abaixo). A obra de teste imita o Atmos: reboco (R) → lixamento? não, três
 * pacotes em quatro pavimentos: R (reboco), E (estruturação de drywall) e I (infras de drywall). Cada
 * E depende do R do mesmo pavimento; E e I andam pavimento a pavimento ("equipe segue"); cada I
 * depende do E do mesmo pavimento. */

const W = 'w';
const NOW = '2026-11-25T12:00:00.000Z';
const TODAY = '2026-11-25';
const local = (id: string, orderIndex: number): LobLocal => ({ id, workId: W, name: id, orderIndex, createdAt: NOW, updatedAt: NOW });
const service = (id: string, orderIndex: number): LobService => ({
  id,
  workId: W,
  name: id,
  color: '#336699',
  orderIndex,
  createdAt: NOW,
  updatedAt: NOW,
});
const act = (
  id: string,
  serviceId: string,
  localId: string,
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
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});
const dep = (predecessorId: string, successorId: string, lagDays = 0, kind: 'fs' | 'crew' = 'fs', createdAt = NOW): LobDependency => ({
  id: `${predecessorId}>${successorId}`,
  workId: W,
  predecessorId,
  successorId,
  lagDays,
  kind,
  createdAt,
});
let seq = 0;
const newId = () => `new-${++seq}`;
const LOCALS = [local('L0', 0), local('L1', 1), local('L2', 2), local('L3', 3)];

/** Reboco de 5 dias úteis a cada semana; E (5 dias) logo depois do reboco; I (5 dias) logo depois do E.
 * Com `slack`, cada E começa `slack` dias úteis depois do mínimo. */
function obra(options: { slack?: number; calendar?: LobCalendar; started?: string[] } = {}) {
  const calendar = options.calendar;
  const slack = options.slack ?? 0;
  const activities: LobActivity[] = [];
  const dependencies: LobDependency[] = [];
  const base = '2027-03-01'; // segunda-feira
  for (let i = 0; i < 4; i++) {
    const r = act(`R${i}`, 'R', `L${i}`, addWorkdays(base, 5 * i, calendar), 5);
    activities.push(r);
    if (i) dependencies.push(dep(`R${i - 1}`, `R${i}`, 0, 'crew'));
  }
  for (let i = 0; i < 4; i++) {
    const r = activities.find(a => a.id === `R${i}`)!;
    const prevE = activities.find(a => a.id === `E${i - 1}`);
    let start = addWorkdays(activityEnd(r, calendar), slack, calendar);
    if (prevE && activityEnd(prevE, calendar) > start) start = activityEnd(prevE, calendar);
    activities.push(act(`E${i}`, 'E', `L${i}`, start, 5, options.started?.includes(`E${i}`) ? { actualStart: start } : {}));
    dependencies.push(dep(`R${i}`, `E${i}`));
    if (i) dependencies.push(dep(`E${i - 1}`, `E${i}`, 0, 'crew'));
  }
  for (let i = 0; i < 4; i++) {
    const e = activities.find(a => a.id === `E${i}`)!;
    const prevI = activities.find(a => a.id === `I${i - 1}`);
    let start = activityEnd(e, calendar);
    if (prevI && activityEnd(prevI, calendar) > start) start = activityEnd(prevI, calendar);
    activities.push(act(`I${i}`, 'I', `L${i}`, start, 5));
    dependencies.push(dep(`E${i}`, `I${i}`));
    if (i) dependencies.push(dep(`I${i - 1}`, `I${i}`, 0, 'crew'));
  }
  const data: LobData = {
    ...emptyLobData(),
    locals: LOCALS,
    services: [service('R', 0), service('E', 1), service('I', 2)],
    activities,
    dependencies,
    calendar,
  };
  return data;
}
const startOf = (list: LobActivity[], id: string) => list.find(a => a.id === id)!.start;
const after = (data: LobData, changed: LobActivity[]) => {
  const map = new Map(changed.map(a => [a.id, a]));
  return data.activities.map(a => map.get(a.id) ?? a);
};

// ─── Mover o pacote ─────────────────────────────────────────────────────────────

test('regra 2: para a frente, todos os blocos do pacote andam os mesmos dias úteis e as sucessoras são empurradas', () => {
  const data = obra();
  const result = planPackageMove(data.activities, data.dependencies, 'E', 5);
  assert.equal(result.applied, 5);
  assert.deepEqual(result.moved.sort(), ['E0', 'E1', 'E2', 'E3']);
  const next = after(data, result.changed);
  for (let i = 0; i < 4; i++) {
    assert.equal(startOf(next, `E${i}`), addWorkdays(startOf(data.activities, `E${i}`), 5), `E${i}`);
    assert.equal(startOf(next, `R${i}`), startOf(data.activities, `R${i}`), `R${i} não muda`);
    assert.ok(startOf(next, `I${i}`) >= activityEnd(next.find(a => a.id === `E${i}`)!), `I${i} depois de E${i}`);
  }
  assert.equal(result.pushed, 4);
  assert.equal(result.limiter, undefined);
});

test('regra 4: para trás, sem folga, o pacote não anda e o aviso diz quem travou', () => {
  const data = obra();
  const result = planPackageMove(data.activities, data.dependencies, 'E', -3);
  assert.equal(result.applied, 0);
  assert.deepEqual(result.changed, []);
  assert.deepEqual(result.limiter, { activityId: 'E0', predecessorId: 'R0' });
});

test('regra 4: para trás com folga, o pacote para no limite e as sucessoras não são puxadas', () => {
  const data = obra({ slack: 3 });
  const result = planPackageMove(data.activities, data.dependencies, 'E', -10);
  assert.equal(result.applied, -3);
  assert.ok(result.limiter);
  const next = after(data, result.changed);
  for (let i = 0; i < 4; i++) {
    assert.equal(startOf(next, `E${i}`), addWorkdays(startOf(data.activities, `E${i}`), -3));
    assert.equal(startOf(next, `I${i}`), startOf(data.activities, `I${i}`), `I${i} fica (não é puxada)`);
  }
  assert.equal(result.pushed, 0);
  // Só I0 ganha folga: I1 a I3 seguem presas à infra do pavimento anterior, que não andou.
  assert.deepEqual(result.slack, { count: 1, maxDays: 3 });
});

test('regra 3: bloco iniciado fica, e vira âncora ao antecipar', () => {
  // Como na obra: o pavimento de baixo já começou, os de cima ainda não.
  const data = obra({ slack: 3, started: ['E0'] });
  assert.ok(isStartedActivity(data.activities.find(a => a.id === 'E0')!));
  const forward = planPackageMove(data.activities, data.dependencies, 'E', 2);
  assert.deepEqual(forward.kept, ['E0']);
  assert.deepEqual(forward.moved.sort(), ['E1', 'E2', 'E3']);
  assert.equal(startOf(after(data, forward.changed), 'E0'), startOf(data.activities, 'E0'));
  // Para trás, E1 está preso ao fim de E0 (iniciado, fora do grupo que anda): nada anda.
  const back = planPackageMove(data.activities, data.dependencies, 'E', -2);
  assert.equal(back.applied, 0);
  assert.equal(back.limiter?.activityId, 'E1');
});

test('bloco iniciado não anda com o pacote, mas a rede ainda o empurra se a predecessora andar (regra de sempre)', () => {
  const data = obra({ started: ['E3'] });
  const result = planPackageMove(data.activities, data.dependencies, 'E', 2);
  assert.ok(!result.moved.includes('E3'));
  assert.equal(startOf(after(data, result.changed), 'E3'), addWorkdays(startOf(data.activities, 'E3'), 2));
});

test('pacote todo iniciado não anda', () => {
  const data = obra({ started: ['E0', 'E1', 'E2', 'E3'] });
  const result = planPackageMove(data.activities, data.dependencies, 'E', 5);
  assert.equal(result.applied, 0);
  assert.equal(result.kept.length, 4);
});

test('regra 2: o deslocamento é em dias úteis do calendário da obra; nenhum bloco cai em dia sem trabalho', () => {
  const calendar: LobCalendar = { weekdays: [1, 2, 3, 4, 5], holidays: ['2027-03-26', '2027-04-02', '2027-04-21'] };
  const data = obra({ calendar });
  const result = planPackageMove(data.activities, data.dependencies, 'E', 7, calendar);
  const next = after(data, result.changed);
  for (const a of next) assert.ok(isWorkday(a.start, calendar), `${a.id} começa em dia útil`);
  for (let i = 0; i < 4; i++) assert.equal(startOf(next, `E${i}`), addWorkdays(startOf(data.activities, `E${i}`), 7, calendar));
});

test('o planejador responde vários deslocamentos a partir da mesma foto, igual a mover uma vez', () => {
  const data = obra({ slack: 2 });
  const planner = createPackageMovePlanner(data.activities, data.dependencies);
  for (const delta of [1, 5, -1, -2, -9, 12, 0])
    assert.deepEqual(planner.move('E', delta), planPackageMove(data.activities, data.dependencies, 'E', delta), `delta ${delta}`);
});

test('move_service: comando de datas, grava o pacote e as empurradas, recusa o que não anda', () => {
  const data = obra();
  const command: LobCommand = { type: 'move_service', workId: W, serviceId: 'E', deltaDays: 5 };
  assert.ok(isLobScheduleCommand(command));
  const mutation = planLobCommand(data, command, { actorId: 'u', now: NOW, today: TODAY, newId });
  assert.equal(mutation.update.activities.length, 8);
  assert.deepEqual(mutation.summary, { applied: 5, moved: 4, kept: 0, pushed: 4 });
  assert.throws(
    () => planLobCommand(data, { ...command, deltaDays: -2 }, { actorId: 'u', now: NOW, today: TODAY, newId }),
    /Não dá para antecipar: E · L0 já começa logo depois de R · L0\./,
  );
  assert.deepEqual(parseLobCommand({ type: 'move_service', workId: W, serviceId: 'E', deltaDays: '-3' }), {
    type: 'move_service',
    workId: W,
    serviceId: 'E',
    deltaDays: -3,
  });
  assert.throws(() => parseLobCommand({ type: 'move_service', workId: W, serviceId: 'E', deltaDays: 1.5 }), /Deslocamento inválido/);
});

// ─── Editar o pacote ────────────────────────────────────────────────────────────

const edit = (over: Partial<LobPackageEdit> = {}): LobPackageEdit => ({
  serviceId: 'E',
  localIds: LOCALS.map(l => l.id),
  rhythm: 'chain',
  lagDays: 0,
  rules: [{ serviceId: 'R', localOffset: 0, lagDays: 0 }],
  mode: 'replace',
  ...over,
});
const ctx = { workId: W, now: NOW, newId };

test('packageLogic resume a lógica de hoje (abre a janela com ela)', () => {
  const data = obra();
  const logic = packageLogic(data, 'E');
  assert.deepEqual(logic.external, [{ serviceId: 'R', localOffset: 0, lagDays: 0, type: 'TI', count: 4 }]);
  assert.deepEqual(logic.internal, [{ lagDays: 0, count: 3 }]);
});

test('regras 8 e 9: duração nova e encadear trazem os locais para trás; as sucessoras ganham folga, não são puxadas', () => {
  // Reboco de 3 dias a cada 3 dias úteis: o E (5 dias) é o gargalo e encadeia pela equipe.
  const data = obra({ slack: 0 });
  const plan = planPackageEdit(data, edit({ durationDays: 3, rules: [] }), ctx);
  const next = after(data, plan.changed);
  assert.equal(next.find(a => a.id === 'E0')!.start, startOf(data.activities, 'E0'), 'o primeiro local fica');
  for (let i = 1; i < 4; i++) {
    const prev = next.find(a => a.id === `E${i - 1}`)!;
    const r = next.find(a => a.id === `R${i}`)!;
    const expected = [activityEnd(prev), activityEnd(r)].sort().pop()!;
    assert.equal(startOf(next, `E${i}`), expected, `E${i} encosta no anterior (ou no reboco)`);
    assert.equal(next.find(a => a.id === `E${i}`)!.durationDays, 3);
  }
  for (let i = 0; i < 4; i++) assert.equal(startOf(next, `I${i}`), startOf(data.activities, `I${i}`), `I${i} não é puxada`);
  assert.equal(plan.changedBlocks, 4);
  assert.equal(plan.pushed, 0);
  assert.ok(plan.slack.count > 0);
  assert.ok(plan.finishAfter < plan.finishBefore);
  assert.equal(plan.workFinishAfter, plan.workFinishBefore);
  // "Equipe segue" já existia com a mesma espera: nenhuma ligação muda.
  assert.deepEqual([plan.insert.length, plan.update.length, plan.remove.length], [0, 0, 0]);
});

test('regra 9: manter os inícios só muda a duração e empurra quem precisar', () => {
  const data = obra();
  const plan = planPackageEdit(data, edit({ durationDays: 8, rhythm: 'keep', rules: [] }), ctx);
  const next = after(data, plan.changed);
  assert.equal(startOf(next, 'E0'), startOf(data.activities, 'E0'));
  assert.ok(plan.pushed > 0, 'E mais longo empurra o pavimento seguinte e as infras');
  for (let i = 1; i < 4; i++) assert.ok(startOf(next, `E${i}`) >= activityEnd(next.find(a => a.id === `E${i - 1}`)!));
});

test('regra 10: substituir troca as ligações do pacote da regra e pula local sem correspondente', () => {
  const data = obra({ slack: 4 });
  const plan = planPackageEdit(data, edit({ rhythm: 'keep', rules: [{ serviceId: 'R', localOffset: -1, lagDays: 2 }] }), ctx);
  assert.deepEqual(plan.remove.sort(), ['R0>E0', 'R1>E1', 'R2>E2', 'R3>E3']);
  assert.deepEqual(plan.insert.map(d => `${d.predecessorId}>${d.successorId}:${d.lagDays}:${d.kind}`).sort(), [
    'R0>E1:2:fs',
    'R1>E2:2:fs',
    'R2>E3:2:fs',
  ]);
  assert.deepEqual(plan.skipped, [{ serviceId: 'R', localIds: ['L0'] }]);
});

test('regra 10: somar mantém as ligações atuais; a mesma ligação com outra espera vira atualização', () => {
  const data = obra({ slack: 4 });
  const plan = planPackageEdit(data, edit({ rhythm: 'keep', mode: 'add', rules: [{ serviceId: 'R', localOffset: 0, lagDays: 2 }] }), ctx);
  assert.deepEqual(plan.remove, []);
  assert.deepEqual(plan.insert, []);
  assert.deepEqual(plan.update.map(d => `${d.id}:${d.lagDays}`).sort(), ['R0>E0:2', 'R1>E1:2', 'R2>E2:2', 'R3>E3:2']);
});

test('regra 10: predecessora que fecharia um ciclo é recusada; do próprio pacote também', () => {
  const data = obra();
  assert.throws(() => planPackageEdit(data, edit({ rules: [{ serviceId: 'I', localOffset: 0, lagDays: 0 }] }), ctx), /fecha um ciclo/);
  assert.throws(() => planPackageEdit(data, edit({ rules: [{ serviceId: 'E', localOffset: -1, lagDays: 0 }] }), ctx), /outro pacote/);
});

test('regra 7: só os locais marcados; iniciados ficam de fora; nada a mudar é recusado', () => {
  const data = obra({ started: ['E0'] });
  const plan = planPackageEdit(data, edit({ localIds: ['L0', 'L1'], durationDays: 4, rules: [] }), ctx);
  assert.deepEqual(plan.blockIds, ['E1']);
  assert.deepEqual(plan.kept, ['E0']);
  assert.equal(plan.changed.find(a => a.id === 'E2')?.durationDays ?? 5, 5, 'E2 não marcado mantém a duração');
  assert.throws(() => planPackageEdit(data, edit({ localIds: ['L0'] }), ctx), /só têm blocos já iniciados/);
  assert.throws(() => planPackageEdit(obra(), edit(), ctx), /Nada a mudar/);
});

test('edit_service grava a linha de base automática, as ligações e as datas; revert_service_edit devolve tudo', () => {
  const data = obra({ slack: 4 });
  const context = { actorId: 'u', now: NOW, today: TODAY, newId };
  const command: LobCommand = {
    type: 'edit_service',
    workId: W,
    ...edit({ durationDays: 3, rules: [{ serviceId: 'R', localOffset: -1, lagDays: 1 }] }),
  };
  const mutation = planLobCommand(data, command, context);
  assert.equal(mutation.insert.baselines.length, 1);
  assert.equal(mutation.insert.baselines[0].name, 'Antes da edição do pacote 25/11/2026');
  assert.ok(mutation.insert.baselines[0].automatic);
  assert.equal(mutation.delete.dependencies.length, 4);
  assert.equal(mutation.insert.dependencies.length, 3);
  assert.ok(mutation.update.activities.length >= 4);
  assert.equal(mutation.summary?.linksAdded, 3);

  // Aplica na memória e desfaz.
  const removed = new Set(mutation.delete.dependencies);
  const changedActs = new Map(mutation.update.activities.map(a => [a.id, a]));
  const edited: LobData = {
    ...data,
    activities: data.activities.map(a => changedActs.get(a.id) ?? a),
    dependencies: [...data.dependencies.filter(d => !removed.has(d.id)), ...mutation.insert.dependencies],
    baselines: mutation.insert.baselines,
  };
  const revert = planLobCommand(
    edited,
    {
      type: 'revert_service_edit',
      workId: W,
      items: data.activities
        .filter(a => changedActs.has(a.id))
        .map(a => ({ activityId: a.id, start: a.start, durationDays: a.durationDays })),
      links: {
        remove: mutation.insert.dependencies.map(d => d.id),
        restore: data.dependencies.filter(d => removed.has(d.id)),
        update: [],
      },
    },
    context,
  );
  const back = new Map(revert.update.activities.map(a => [a.id, a]));
  for (const a of data.activities) {
    const b = back.get(a.id) ?? edited.activities.find(x => x.id === a.id)!;
    assert.equal(b.start, a.start, a.id);
    assert.equal(b.durationDays, a.durationDays, a.id);
  }
  assert.deepEqual(revert.delete.dependencies.sort(), mutation.insert.dependencies.map(d => d.id).sort());
  // A ligação volta com o mesmo id e a data de criação original (o script do Prevision depende dela).
  assert.deepEqual(
    revert.insert.dependencies.map(d => [d.id, d.createdAt]).sort(),
    data.dependencies
      .filter(d => removed.has(d.id))
      .map(d => [d.id, d.createdAt])
      .sort(),
  );
});

test('revert_service_edit: a ligação que volta passa pelas regras de add_dependency (ciclo, repetida, ela mesma)', () => {
  const data = obra();
  const context = { actorId: 'u', now: NOW, today: TODAY, newId };
  // A edição tirou R0→E0; depois outra pessoa ligou E0→R0. Devolver R0→E0 fecharia um ciclo.
  const withoutLink = data.dependencies.filter(d => d.id !== 'R0>E0');
  const revert = (dependencies: LobDependency[], restore: LobDependency[]) =>
    planLobCommand(
      { ...data, dependencies },
      { type: 'revert_service_edit', workId: W, items: [], links: { remove: [], restore, update: [] } },
      context,
    );
  assert.throws(() => revert([...withoutLink, dep('E0', 'R0')], [dep('R0', 'E0')]), /fecharia um ciclo/);
  // Outra pessoa já religou o mesmo par (outro id): não grava repetida.
  assert.throws(() => revert([...withoutLink, { ...dep('R0', 'E0'), id: 'outra' }], [dep('R0', 'E0')]), /já existe de novo/);
  assert.throws(() => revert(withoutLink, [{ ...dep('R0', 'R0'), id: 'auto' }]), /a ele mesmo/);
  // Sem conflito, volta com a data original; data no futuro (vinda do navegador) vira a de agora.
  const back = revert(withoutLink, [dep('R0', 'E0', 0, 'fs', '2026-11-01T08:00:00.000Z')]);
  assert.equal(back.insert.dependencies[0].createdAt, '2026-11-01T08:00:00.000Z');
  const future = revert(withoutLink, [dep('R0', 'E0', 0, 'fs', '2099-01-01T00:00:00.000Z')]);
  assert.equal(future.insert.dependencies[0].createdAt, NOW);
});

test('parseLobCommand: edit_service confere forma e limites', () => {
  const parsed = parseLobCommand({
    type: 'edit_service',
    workId: W,
    serviceId: 'E',
    localIds: ['L0', 'L0', 'L1'],
    durationDays: '',
    rules: [],
    lagDays: 0,
  });
  assert.deepEqual(parsed, {
    type: 'edit_service',
    workId: W,
    serviceId: 'E',
    localIds: ['L0', 'L1'],
    durationDays: undefined,
    rhythm: 'chain',
    lagDays: 0,
    rules: [],
    mode: 'replace',
  });
  assert.throws(
    () => parseLobCommand({ type: 'edit_service', workId: W, serviceId: 'E', localIds: [], rules: [] }),
    /Marque ao menos um local/,
  );
  assert.throws(
    () =>
      parseLobCommand({
        type: 'edit_service',
        workId: W,
        serviceId: 'E',
        localIds: ['L0'],
        rules: [{ serviceId: 'R', localOffset: 4, lagDays: 0 }],
      }),
    /até 3 locais/,
  );
  assert.throws(
    () =>
      parseLobCommand({
        type: 'edit_service',
        workId: W,
        serviceId: 'E',
        localIds: ['L0'],
        rules: [
          { serviceId: 'R', localOffset: 0, lagDays: 0 },
          { serviceId: 'R', localOffset: 0, lagDays: 2 },
        ],
      }),
    /aparece duas vezes/,
  );
});

// ─── Tipos de ligação e marcos (16/12/2026, pedido da Giovanna, regras 17 a 23 do modelo) ─────────────

test('regra 22: a regra do pacote leva o tipo; II+7 sobre um reboco de 5 dias empurra como TI+2', () => {
  const data = obra();
  // Somar com a mesma predecessora: as ligações R→E de hoje (TI+0) viram II+7, sem criar nem tirar ligação.
  const plan = planPackageEdit(
    data,
    edit({ rhythm: 'keep', mode: 'add', rules: [{ serviceId: 'R', localOffset: 0, lagDays: 7, type: 'II' }] }),
    ctx,
  );
  assert.deepEqual(plan.insert, []);
  assert.deepEqual(plan.remove, []);
  assert.deepEqual(plan.update.map(d => `${d.id}:${d.type}${d.lagDays}`).sort(), ['R0>E0:II7', 'R1>E1:II7', 'R2>E2:II7', 'R3>E3:II7']);
  // R0 começa seg 01/03/2027 (5 dias, livre em 08/03); II+7 = início + 7 dias úteis = qua 10/03 = TI+2.
  const next = after(data, plan.changed);
  assert.equal(startOf(next, 'E0'), '2027-03-10');
  assert.equal(startOf(next, 'E0'), addWorkdays(activityEnd(data.activities.find(a => a.id === 'R0')!), 2));
  // Ligação nova por regra (substituir, local abaixo) nasce com o tipo; a "equipe segue" continua TI.
  const replaced = planPackageEdit(data, edit({ rules: [{ serviceId: 'R', localOffset: -1, lagDays: 0, type: 'TT' }] }), ctx);
  assert.ok(replaced.insert.filter(d => d.kind === 'fs').every(d => d.type === 'TT'));
  assert.ok(replaced.insert.filter(d => d.kind === 'crew').every(d => d.type === 'TI'));
  // Mesmo tipo e espera de hoje: nada a mudar (a ligação sem tipo gravado é TI).
  assert.throws(
    () => planPackageEdit(data, edit({ mode: 'add', rules: [{ serviceId: 'R', localOffset: 0, lagDays: 0, type: 'TI' }] }), ctx),
    /Nada a mudar/,
  );
  // A janela abre com o tipo de hoje.
  const typed = {
    ...data,
    dependencies: data.dependencies.map(d => (d.id.startsWith('R') && d.kind === 'fs' ? { ...d, type: 'II' as const, lagDays: 3 } : d)),
  };
  assert.deepEqual(packageLogic(typed, 'E').external, [{ serviceId: 'R', localOffset: 0, lagDays: 3, type: 'II', count: 4 }]);
});

test('parseLobCommand: o tipo da regra do pacote vem junto; TI e ausente são o mesmo', () => {
  const parsed = parseLobCommand({
    type: 'edit_service',
    workId: W,
    serviceId: 'E',
    localIds: ['L0'],
    rules: [
      { serviceId: 'R', localOffset: 0, lagDays: 2, type: 'II' },
      { serviceId: 'I', localOffset: 0, lagDays: 0, type: 'TI' },
    ],
  }) as Extract<LobCommand, { type: 'edit_service' }>;
  assert.deepEqual(parsed.rules, [
    { serviceId: 'R', localOffset: 0, lagDays: 2, type: 'II' },
    { serviceId: 'I', localOffset: 0, lagDays: 0 },
  ]);
  assert.throws(
    () => parseLobCommand({ type: 'edit_service', workId: W, serviceId: 'E', localIds: ['L0'], rules: [{ serviceId: 'R', type: 'XX' }] }),
    /Tipo de ligação inválido/,
  );
});

/** A obra de sempre com o marco "Vistoria" (V) em cada pavimento, depois do E do mesmo pavimento (TI: o marco
 * cai no último dia do E), e o marco da obra inteira "Liberação" (F), sem local. */
function obraComMarcos() {
  const data = obra();
  const vistorias = LOCALS.map((l, i) => {
    const e = data.activities.find(a => a.id === `E${i}`)!;
    return act(`V${i}`, 'V', l.id, activityFinish(e), 0);
  });
  const liberacao = act('F', 'F', '', '2027-02-22', 0, { localId: null });
  return {
    ...data,
    services: [...data.services, { ...service('V', 3), milestone: true }, { ...service('F', 4), milestone: true }],
    activities: [...data.activities, ...vistorias, liberacao],
    dependencies: [...data.dependencies, ...LOCALS.map((_, i) => dep(`E${i}`, `V${i}`))],
  };
}

test('regra 17: pacote de marco fica com duração zero; ligado por TI ao I, cada marco cai no último dia dele', () => {
  const data = obraComMarcos();
  assert.throws(() => planPackageEdit(data, edit({ serviceId: 'V', durationDays: 3, rules: [] }), ctx), /é de marco/);
  const plan = planPackageEdit(
    data,
    edit({ serviceId: 'V', rhythm: 'keep', rules: [{ serviceId: 'I', localOffset: 0, lagDays: 0 }] }),
    ctx,
  );
  const next = after(data, plan.changed);
  for (let i = 0; i < 4; i++) {
    const v = next.find(a => a.id === `V${i}`)!;
    assert.equal(v.durationDays, 0, `V${i} continua marco`);
    assert.equal(v.start, activityFinish(next.find(a => a.id === `I${i}`)!), `V${i} no último dia do I${i}`);
  }
  // Sem a lista de pacotes, o pacote só de blocos de duração zero também é de marco.
  const { services: _services, ...withoutServices } = data;
  assert.throws(() => planPackageEdit({ ...withoutServices }, edit({ serviceId: 'V', durationDays: 2, rules: [] }), ctx), /é de marco/);
});

test('marco da obra inteira: fora da edição (sem local) e, como predecessora, vale em todos os locais', () => {
  const data = obraComMarcos();
  assert.throws(() => planPackageEdit(data, edit({ serviceId: 'F', rules: [] }), ctx), /Marque ao menos um local/);
  // F em seg 22/02/2027: a sucessora TI começa no dia útil seguinte (ter 23/02, regra 18), e + 4 dá seg 01/03,
  // o início do R0. O local da regra (2 acima) não conta: o marco da obra inteira não tem local.
  const plan = planPackageEdit(
    data,
    edit({ serviceId: 'R', rhythm: 'keep', rules: [{ serviceId: 'F', localOffset: 2, lagDays: 4 }] }),
    ctx,
  );
  assert.deepEqual(plan.skipped, []);
  assert.deepEqual(plan.insert.map(d => `${d.predecessorId}>${d.successorId}`).sort(), ['F>R0', 'F>R1', 'F>R2', 'F>R3']);
  assert.equal(after(data, plan.changed).find(a => a.id === 'R0')!.start, '2027-03-01');
  const later = planPackageEdit(
    data,
    edit({ serviceId: 'R', rhythm: 'keep', rules: [{ serviceId: 'F', localOffset: 0, lagDays: 7 }] }),
    ctx,
  );
  assert.equal(after(data, later.changed).find(a => a.id === 'R0')!.start, '2027-03-04');
  // A janela mostra a ligação do marco da obra inteira como "mesmo local".
  const linked = { ...data, dependencies: [...data.dependencies, ...plan.insert] };
  assert.deepEqual(packageLogic(linked, 'R').external, [{ serviceId: 'F', localOffset: 0, lagDays: 4, type: 'TI', count: 4 }]);
});

test('mover o pacote de marcos: o marco anda os mesmos dias úteis; o cumprido fica; a sucessora dele começa no dia seguinte', () => {
  const base = obraComMarcos();
  const data = {
    ...base,
    activities: [...base.activities, act('X0', 'X', 'L0', addWorkdays(startOf(base.activities, 'V0'), 1), 2)],
    dependencies: [...base.dependencies, dep('V0', 'X0')],
  };
  const result = planPackageMove(data.activities, data.dependencies, 'V', 3);
  const next = after(data, result.changed);
  for (let i = 0; i < 4; i++) assert.equal(startOf(next, `V${i}`), addWorkdays(startOf(data.activities, `V${i}`), 3));
  // X0 começava no dia útil seguinte ao marco: é empurrado junto, de novo para o dia seguinte.
  assert.equal(startOf(next, 'X0'), addWorkdays(startOf(next, 'V0'), 1));
  // Marco cumprido (só com o término real, corrigido à mão) conta como iniciado e fica.
  const done = data.activities.map(a => (a.id === 'V1' ? { ...a, actualFinish: a.start } : a));
  assert.ok(isStartedActivity(done.find(a => a.id === 'V1')!));
  assert.deepEqual(planPackageMove(done, data.dependencies, 'V', 3).kept, ['V1']);
});
