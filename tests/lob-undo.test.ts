import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOB_TABLES,
  lobMutationTouched,
  parseLobCommand,
  planLobCommand,
  type LobContext,
  type LobMutation,
} from '../src/application/use-cases/lob-commands';
import { buildLobHistoryEntry, describeLobHistory, type LobHistoryNames } from '../src/application/use-cases/lob-history';
import {
  activityEnd,
  addWorkdays,
  LOB_COLORS,
  type LobActivity,
  type LobCommand,
  type LobData,
  type LobDependency,
  type LobDependencyKind,
  type ServiceFlow,
} from '../src/domain/lob';
import {
  diffLob,
  isEmptyChangeSet,
  LOB_UNDO_DEPTH,
  lobUndoEffect,
  lobUndoEntry,
  lobUndoLabel,
  mergeTouched,
  recordUndo,
  emptyUndoStacks,
  revertChangesCommand,
  shortUndoLabel,
  undoDatesCommand,
  type LobUndoEntry,
} from '../src/domain/lob-undo';

/** Desfazer e refazer de tudo na Linha de Balanço (16/12/2026, pedido da Giovanna): a diferença calculada na tela
 * (`diffLob`), o comando `revert_changes` e as conferências do servidor. A obra de teste é a de `lob-commands.test.ts`:
 * Estrutura e Alvenaria em Térreo, 1º e 2º pavimento, encadeadas sem folga; Estrutura · Térreo já medida (50%). */

const NOW = '2026-11-04T12:00:00.000Z';
const LATER = '2026-11-04T12:05:00.000Z';
const TODAY = '2026-11-04';
const OLD = '2026-10-01T12:00:00.000Z';
const W = 'obra-1';
const M1 = '11111111-1111-4111-8111-111111111111';
const I1 = '33333333-3333-4333-8333-000000000001';

let seq = 0;
const ctx = (over: Partial<LobContext> = {}): LobContext => ({
  actorId: 'u1',
  now: NOW,
  today: TODAY,
  newId: () => `id-${++seq}`,
  ...over,
});
const stamp = { createdAt: OLD, updatedAt: OLD };
const act = (id: string, serviceId: string, localId: string, start: string, over: Partial<LobActivity> = {}): LobActivity => ({
  id,
  workId: W,
  serviceId,
  localId,
  start,
  durationDays: 10,
  ...stamp,
  ...over,
});
const dep = (id: string, predecessorId: string, successorId: string, kind: LobDependencyKind, lagDays = 0): LobDependency => ({
  id,
  workId: W,
  predecessorId,
  successorId,
  lagDays,
  kind,
  createdAt: OLD,
});
function fixture(): LobData {
  return {
    locals: [
      { id: 'l1', workId: W, name: 'Térreo', orderIndex: 0, ...stamp },
      { id: 'l2', workId: W, name: '1º pavimento', orderIndex: 1, ...stamp },
      { id: 'l3', workId: W, name: '2º pavimento', orderIndex: 2, ...stamp },
    ],
    services: [
      { id: 's1', workId: W, name: 'Estrutura', color: LOB_COLORS[0], team: 'Equipe A', unit: 'laje', orderIndex: 0, ...stamp },
      { id: 's2', workId: W, name: 'Alvenaria', color: LOB_COLORS[1], orderIndex: 1, ...stamp },
    ],
    activities: [
      act('a11', 's1', 'l1', '2026-10-05', { actualStart: '2026-10-05' }),
      act('a12', 's1', 'l2', '2026-10-19'),
      act('a13', 's1', 'l3', '2026-11-02'),
      act('a21', 's2', 'l1', '2026-10-26'),
      act('a22', 's2', 'l2', '2026-11-09'),
      act('a23', 's2', 'l3', '2026-11-23'),
    ],
    dependencies: [
      dep('d1', 'a11', 'a12', 'crew'),
      dep('d2', 'a12', 'a13', 'crew'),
      dep('d3', 'a11', 'a21', 'fs', 5),
      dep('d4', 'a12', 'a22', 'fs', 5),
      dep('d5', 'a13', 'a23', 'fs', 5),
      dep('d6', 'a21', 'a22', 'crew'),
      dep('d7', 'a22', 'a23', 'crew'),
    ],
    baselines: [],
    launches: [],
    measurements: [
      { id: M1, workId: W, number: 1, date: '2026-10-16', status: 'closed', createdBy: 'u1', closedAt: OLD, closedBy: 'u1', ...stamp },
    ],
    items: [{ id: I1, measurementId: M1, workId: W, activityId: 'a11', value: 50, previousValue: 0, createdBy: 'u1', ...stamp }],
    photos: [],
    costs: [],
  };
}
const flow = (): ServiceFlow => ({
  id: 'flow-1',
  name: 'Acabamento',
  direction: 'bottom_up',
  services: [
    { id: 'f-reb', name: 'Reboco', color: '#2a78d6', durationDays: 5, predecessors: [] },
    { id: 'f-pin', name: 'Pintura', color: '#eb6834', durationDays: 5, predecessors: [{ serviceId: 'f-reb', lagDays: 0 }] },
  ],
  revision: 3,
  createdBy: 'u1',
  createdAt: OLD,
  updatedBy: 'u1',
  updatedAt: OLD,
});

/** A gravação aplicada na memória, como o repositório faria (o calendário inclusive). */
function apply(data: LobData, m: LobMutation): LobData {
  const next = { ...data } as LobData;
  for (const t of LOB_TABLES) {
    const del = new Set(m.delete[t]);
    let rows = (data[t] as { id: string }[]).filter(r => !del.has(r.id));
    for (const row of m.update[t] as { id: string }[]) rows = rows.map(r => (r.id === row.id ? { ...row } : r));
    rows.push(...(m.insert[t] as { id: string }[]));
    (next as unknown as Record<string, unknown>)[t] = rows;
  }
  if (m.calendar) next.calendar = m.calendar.value;
  return next;
}
const plan = (data: LobData, command: LobCommand, over: Partial<LobContext> = {}, extras = {}) =>
  planLobCommand(data, command, ctx(over), extras);
/** Executa como a tela: o comando no servidor, a resposta com as linhas gravadas e o passo do desfazer. */
function perform(data: LobData, command: LobCommand, extras = {}) {
  const mutation = plan(data, command, {}, extras);
  const after = apply(data, mutation);
  const entry = lobUndoEntry(data, after, lobUndoLabel(command, data, after), lobMutationTouched(mutation));
  return { after, mutation, entry };
}
/** A obra sem os carimbos de alteração (o desfazer grava `updatedAt` novo), em ordem de id, como o banco guarda (chave
 * sem valor some, como `team: undefined` do pacote criado pelo lançamento). */
const comparable = (data: LobData) => JSON.parse(JSON.stringify(rows(data)));
const rows = (data: LobData) => ({
  activities: [...data.activities].map(({ updatedAt: _u, ...a }) => a).sort((a, b) => a.id.localeCompare(b.id)),
  dependencies: [...data.dependencies].sort((a, b) => a.id.localeCompare(b.id)),
  services: [...data.services].map(({ updatedAt: _u, ...s }) => s).sort((a, b) => a.id.localeCompare(b.id)),
  launches: [...data.launches].sort((a, b) => a.id.localeCompare(b.id)),
  calendar: data.calendar,
});
/** O passo inteiro: desfaz, confere que voltou ao antes; refaz, confere que voltou ao depois. */
function roundTrip(before: LobData, after: LobData, entry: LobUndoEntry) {
  assert.equal(entry.kind, 'changes');
  const changes = entry as Extract<LobUndoEntry, { kind: 'changes' }>;
  // O comando passa pelo navegador: vai em JSON e volta pelo `parseLobCommand`, como na rota.
  const undo = parseLobCommand(JSON.parse(JSON.stringify(revertChangesCommand(W, 'undo', changes))));
  const undone = apply(after, plan(after, undo, { now: LATER }));
  assert.deepEqual(comparable(undone), comparable({ ...before, calendar: undone.calendar ?? before.calendar }));
  const redo = parseLobCommand(JSON.parse(JSON.stringify(revertChangesCommand(W, 'redo', changes))));
  const redone = apply(undone, plan(undone, redo, { now: LATER }));
  assert.deepEqual(comparable(redone), comparable(after));
  return { undone, redone };
}
const revert = (over: Partial<Extract<LobCommand, { type: 'revert_changes' }>>): LobCommand => ({
  type: 'revert_changes',
  workId: W,
  direction: 'undo',
  label: 'teste',
  activities: { insert: [], update: [], remove: [] },
  dependencies: { insert: [], update: [], remove: [] },
  services: { insert: [], update: [], remove: [] },
  launches: { insert: [], update: [], remove: [] },
  ...over,
});
const rejects = (data: LobData, command: LobCommand, message: string | RegExp) =>
  assert.throws(() => plan(data, command), typeof message === 'string' ? { message } : message);

// ─── A diferença (diffLob) ──────────────────────────────────────────────────────

test('diffLob de uma exclusão com ligações: desfazer recria o bloco e as ligações; refazer exclui de novo', () => {
  const before = fixture();
  const { after, entry } = perform(before, { type: 'delete_activity', activityId: 'a22' });
  const { undo, redo } = diffLob(before, after);
  assert.deepEqual(
    undo.activities.insert.map(a => a.id),
    ['a22'],
  );
  assert.deepEqual(undo.dependencies.insert.map(d => d.id).sort(), ['d4', 'd6', 'd7']);
  assert.deepEqual(redo.activities.remove, ['a22']);
  assert.deepEqual(redo.dependencies.remove.sort(), ['d4', 'd6', 'd7']);
  assert.ok(
    isEmptyChangeSet({ ...undo, activities: { insert: [], update: [], remove: [] }, dependencies: { insert: [], update: [], remove: [] } }),
  );
  assert.equal(entry?.label, 'exclusão de Alvenaria · 1º pavimento');
  roundTrip(before, after, entry!);
});

test('diffLob de um lançamento com pacotes novos: desfazer tira pacotes, lançamento, blocos e ligações; refazer repõe com os mesmos ids', () => {
  const before = fixture();
  const command = parseLobCommand({
    type: 'launch_flow',
    workId: W,
    flowId: 'flow-1',
    params: {
      localIds: ['l1', 'l2', 'l3'],
      after: { serviceId: 's2', localOffset: 0, lagDays: 2 },
      direction: 'bottom_up',
      rhythm: { kind: 'continuous' },
    },
  });
  const { after, mutation, entry } = perform(before, command, { flow: flow() });
  assert.equal(entry?.label, 'lançamento do fluxo Acabamento');
  assert.equal(mutation.insert.baselines.length, 1, 'a linha de base automática continua sendo gravada');
  const { undo, redo } = diffLob(before, after);
  assert.deepEqual(undo.services.remove.length, 2);
  assert.equal(undo.launches.remove.length, 1);
  assert.equal(undo.activities.remove.length, 6);
  assert.equal(redo.services.insert.length, 2);
  assert.equal(redo.launches.insert[0].params.after?.serviceId, 's2');
  assert.equal(redo.launches.insert[0].params.flowRevision, 3);
  const { undone, redone } = roundTrip(before, after, entry!);
  assert.equal(undone.activities.length, 6);
  assert.equal(redone.activities.length, 12);
});

test('diffLob do calendário: os dois lados levam o calendário e as datas; o desfazer não grava linha de base automática', () => {
  const before = fixture();
  const { after, mutation, entry } = perform(before, {
    type: 'set_calendar',
    workId: W,
    calendar: { weekdays: [1, 2, 3, 4, 5], holidays: ['2026-11-02', '2026-11-20'] },
  });
  assert.equal(mutation.insert.baselines.length, 1, 'a mudança de calendário guarda a linha de base automática, como sempre');
  assert.equal(entry?.label, 'mudança do calendário');
  const changes = entry as Extract<LobUndoEntry, { kind: 'changes' }>;
  assert.deepEqual(changes.undo.calendar, { weekdays: [1, 2, 3, 4, 5], holidays: [] });
  assert.deepEqual(changes.redo.calendar?.holidays, ['2026-11-02', '2026-11-20']);
  const undo = plan(after, revertChangesCommand(W, 'undo', changes));
  assert.deepEqual(undo.insert.baselines, []);
  assert.deepEqual(undo.calendar?.value, { weekdays: [1, 2, 3, 4, 5], holidays: [] });
  roundTrip(before, after, entry!);
});

test('diffLob só olha as linhas gravadas: o que outra pessoa mudou depois da leitura da tela fica de fora', () => {
  const before = fixture();
  const { mutation } = perform(before, { type: 'remove_dependency', dependencyId: 'd7' });
  // Enquanto isso, outra pessoa mudou a duração de a13: a resposta já traz a mudança.
  const server = apply(before, mutation);
  server.activities = server.activities.map(a => (a.id === 'a13' ? { ...a, durationDays: 12 } : a));
  const all = diffLob(before, server);
  assert.ok(
    all.undo.activities.update.some(a => a.id === 'a13'),
    'sem `touched`, a mudança alheia entraria',
  );
  const only = diffLob(before, server, lobMutationTouched(mutation));
  assert.deepEqual(only.undo.activities.update, []);
  assert.deepEqual(
    only.undo.dependencies.insert.map(d => d.id),
    ['d7'],
  );
});

test('lobUndoEntry: só datas vai pelo caminho curto (set_activity_dates) com as datas de antes e de depois', () => {
  const before = fixture();
  const { after, entry } = perform(before, { type: 'move_service', workId: W, serviceId: 's2', deltaDays: 3 });
  assert.equal(entry?.kind, 'dates');
  const dates = entry as Extract<LobUndoEntry, { kind: 'dates' }>;
  assert.equal(dates.label, 'movimento do pacote Alvenaria');
  assert.deepEqual(dates.before.map(d => d.id).sort(), ['a21', 'a22', 'a23']);
  const undo = undoDatesCommand(W, 'undo', dates);
  assert.equal(undo.type, 'set_activity_dates');
  const undone = apply(after, plan(after, undo));
  assert.deepEqual(comparable(undone).activities, comparable(before).activities);
  const redone = apply(undone, plan(undone, undoDatesCommand(W, 'redo', dates)));
  assert.deepEqual(comparable(redone).activities, comparable(after).activities);
  // Nada mudou: sem passo.
  assert.equal(lobUndoEntry(before, before, 'nada'), undefined);
});

test('editar o pacote entra como "changes" (datas e ligações) e volta inteiro', () => {
  const before = fixture();
  const { after, entry } = perform(before, {
    type: 'edit_service',
    workId: W,
    serviceId: 's2',
    localIds: ['l1', 'l2', 'l3'],
    durationDays: 6,
    rhythm: 'chain',
    lagDays: 1,
    rules: [{ serviceId: 's1', localOffset: 0, lagDays: 3 }],
    mode: 'replace',
  });
  assert.equal(entry?.kind, 'changes');
  assert.equal(entry?.label, 'edição do pacote Alvenaria');
  roundTrip(before, after, entry!);
});

test('nova tarefa em vários comandos: um passo só, e desfazer tira bloco, ligação e pacote novo', () => {
  const before = fixture();
  const created = perform(before, { type: 'create_service', workId: W, name: 'Forro', color: '#336699' });
  const serviceId = created.after.services.find(s => s.name === 'Forro')!.id;
  const block = perform(created.after, {
    type: 'create_activity',
    workId: W,
    serviceId,
    localId: 'l3',
    start: '2026-12-07',
    durationDays: 4,
  });
  const activityId = block.after.activities.find(a => a.serviceId === serviceId)!.id;
  const link = perform(block.after, { type: 'add_dependency', workId: W, predecessorId: 'a23', successorId: activityId, lagDays: 0 });
  const touched = mergeTouched([created.mutation, block.mutation, link.mutation].map(lobMutationTouched));
  const entry = lobUndoEntry(before, link.after, 'nova tarefa Forro · 2º pavimento', touched)!;
  const changes = entry as Extract<LobUndoEntry, { kind: 'changes' }>;
  assert.deepEqual(changes.undo.services.remove, [serviceId]);
  assert.deepEqual(changes.undo.activities.remove, [activityId]);
  assert.equal(changes.undo.dependencies.remove.length, 1);
  roundTrip(before, link.after, entry);
  assert.equal(mergeTouched([lobMutationTouched(created.mutation), undefined]), undefined);
});

// ─── O servidor (revert_changes) ────────────────────────────────────────────────

test('revert_changes recusa excluir bloco já medido (regra 13), com o pacote e o local', () => {
  rejects(
    fixture(),
    revert({ label: 'nova tarefa Estrutura · Térreo', activities: { insert: [], update: [], remove: ['a11'] } }),
    'Não dá para desfazer "nova tarefa Estrutura · Térreo": Estrutura · Térreo já foi medido e não pode ser excluído (regra 13). Exclua a medição antes, ou deixe como está.',
  );
});

test('revert_changes recusa ligação repetida, ciclo, ponta que não existe e linha de outra obra', () => {
  const data = fixture();
  rejects(
    data,
    revert({ dependencies: { insert: [dep('dx', 'a11', 'a12', 'fs')], update: [], remove: [] } }),
    'Não dá para desfazer "teste": a ligação Estrutura · Térreo → Estrutura · 1º pavimento já existe de novo. Recarregue a página.',
  );
  rejects(
    data,
    revert({ direction: 'redo', dependencies: { insert: [dep('dx', 'a23', 'a11', 'fs')], update: [], remove: [] } }),
    'Não dá para refazer "teste": a ligação Alvenaria · 2º pavimento → Estrutura · Térreo fecharia um ciclo. Recarregue a página.',
  );
  rejects(data, revert({ dependencies: { insert: [dep('dx', 'a23', 'sumiu', 'fs')], update: [], remove: [] } }), /mudou depois/);
  rejects(
    data,
    revert({ activities: { insert: [], update: [{ ...data.activities[1], workId: 'obra-2' }], remove: [] } }),
    'Um dos registros é de outra obra.',
  );
});

test('revert_changes recusa o que mudou depois: id que já voltou, linha que sumiu, par pacote × local repetido', () => {
  const data = fixture();
  rejects(
    data,
    revert({ activities: { insert: [data.activities[1]], update: [], remove: [] } }),
    /mudou depois \(outra pessoa ou outra aba\)/,
  );
  rejects(data, revert({ activities: { insert: [], update: [act('sumiu', 's1', 'l1', '2026-10-05')], remove: [] } }), /mudou depois/);
  rejects(data, revert({ dependencies: { insert: [], update: [], remove: ['sumiu'] } }), /mudou depois/);
  rejects(
    data,
    revert({ activities: { insert: [act('a99', 's1', 'l2', '2026-10-19')], update: [], remove: [] } }),
    'Não dá para desfazer "teste": Estrutura · 1º pavimento já existe de novo. Recarregue a página.',
  );
  rejects(
    data,
    revert({ activities: { insert: [act('a99', 'pacote-sumiu', 'l2', '2026-10-19')], update: [], remove: [] } }),
    /mudou depois/,
  );
});

test('revert_changes: pacote só sai sem blocos e sem custo apropriado; lançamento só sai sem blocos dele', () => {
  const data = fixture();
  rejects(
    data,
    revert({ services: { insert: [], update: [], remove: ['s2'] } }),
    'Não dá para desfazer "teste": o pacote "Alvenaria" ganhou blocos depois. Exclua-os antes, ou deixe como está.',
  );
  const solo = {
    ...fixture(),
    services: [...data.services, { id: 's3', workId: W, name: 'Forro', color: '#336699', orderIndex: 2, ...stamp }],
  };
  solo.costs = [{ id: 'c1', workId: W, serviceId: 's3', description: 'Forro', amount: 10, orderIndex: 0, createdBy: 'u1', ...stamp }];
  rejects(solo, revert({ services: { insert: [], update: [], remove: ['s3'] } }), /já tem custo apropriado/);
  const launched = {
    ...fixture(),
    launches: [
      {
        id: 'L1',
        workId: W,
        flowName: 'F',
        params: { localIds: ['l1'], start: '2026-10-05', direction: 'bottom_up' as const, rhythm: { kind: 'continuous' as const } },
        activityCount: 1,
        launchedBy: 'u1',
        launchedAt: OLD,
      },
    ],
  };
  launched.activities = launched.activities.map(a => (a.id === 'a23' ? { ...a, launchId: 'L1' } : a));
  rejects(launched, revert({ launches: { insert: [], update: [], remove: ['L1'] } }), /mudou depois/);
});

test('revert_changes recalcula a rede para a frente: espera de volta empurra as sucessoras', () => {
  const data = fixture();
  const d3 = data.dependencies.find(d => d.id === 'd3')!;
  const m = plan(data, revert({ dependencies: { insert: [], update: [{ ...d3, lagDays: 15 }], remove: [] } }));
  assert.deepEqual(m.update.dependencies, [{ ...d3, lagDays: 15 }]);
  const moved = new Map(m.update.activities.map(a => [a.id, a.start]));
  const a11 = data.activities.find(a => a.id === 'a11')!;
  assert.equal(moved.get('a21'), addWorkdays(activityEnd(a11), 15));
  assert.ok(moved.has('a22') && moved.has('a23'), 'as sucessoras da Alvenaria andam junto');
  assert.ok(m.update.activities.every(a => a.updatedAt === NOW));
});

test('revert_changes mantém as datas reais que a medição preencheu e devolve o carimbo de criação original', () => {
  const data = fixture();
  const { actualStart: _a, ...withoutActual } = data.activities[0];
  const m = plan(data, revert({ activities: { insert: [], update: [{ ...withoutActual, start: '2026-10-06' }], remove: [] } }));
  const a11 = m.update.activities.find(a => a.id === 'a11')!;
  assert.equal(a11.actualStart, '2026-10-05');
  assert.equal(a11.start, '2026-10-06');
  // Bloco que volta: a data de criação original vale (não no futuro), a de alteração é a de agora.
  const back = act('a24', 's2', 'l3', '2026-12-07', { createdAt: '2026-09-01T00:00:00.000Z' });
  const without = {
    ...data,
    activities: data.activities.filter(a => a.id !== 'a23'),
    dependencies: data.dependencies.filter(d => d.successorId !== 'a23'),
  };
  const recreated = plan(without, revert({ activities: { insert: [back], update: [], remove: [] } }));
  assert.equal(recreated.insert.activities[0].createdAt, '2026-09-01T00:00:00.000Z');
  assert.equal(recreated.insert.activities[0].updatedAt, NOW);
  const future = plan(
    without,
    revert({ activities: { insert: [{ ...back, createdAt: '2030-01-01T00:00:00.000Z' }], update: [], remove: [] } }),
  );
  assert.equal(future.insert.activities[0].createdAt, NOW);
});

test('revert_changes sem nada a gravar é recusado', () => {
  const data = fixture();
  rejects(data, revert({ activities: { insert: [], update: [data.activities[2]], remove: [] } }), 'Nada a desfazer: a obra já está assim.');
  rejects(
    data,
    revert({ direction: 'redo', calendar: { weekdays: [1, 2, 3, 4, 5], holidays: [] } }),
    'Nada a refazer: a obra já está assim.',
  );
});

// ─── Leitura do comando ─────────────────────────────────────────────────────────

test('parse de revert_changes: ida e volta em JSON igual; listas ausentes viram vazias; o que não é campo sai', () => {
  const before = fixture();
  const { entry } = perform(before, { type: 'delete_activity', activityId: 'a22' });
  const command = revertChangesCommand(W, 'undo', entry as Extract<LobUndoEntry, { kind: 'changes' }>);
  assert.deepEqual(parseLobCommand(JSON.parse(JSON.stringify(command))), command);
  const parsed = parseLobCommand({
    type: 'revert_changes',
    workId: W,
    direction: 'redo',
    label: '  ligação   A → B  ',
    dependencies: { insert: [{ ...dep('dx', 'a13', 'a21', 'fs', 2), extra: 'lixo' }] },
  });
  assert.deepEqual(parsed, {
    type: 'revert_changes',
    workId: W,
    direction: 'redo',
    label: 'ligação A → B',
    activities: { insert: [], update: [], remove: [] },
    dependencies: { insert: [dep('dx', 'a13', 'a21', 'fs', 2)], update: [], remove: [] },
    services: { insert: [], update: [], remove: [] },
    launches: { insert: [], update: [], remove: [] },
  });
  assert.throws(
    // Zero passa no parse desde a 0079 (marco); o planejador confere com o pacote. Negativo nunca passa.
    () => parseLobCommand({ ...command, activities: { insert: [{ ...before.activities[0], durationDays: -1 }] } }),
    /Duração inválida/,
  );
  assert.throws(() => parseLobCommand({ ...command, dependencies: { insert: [{ ...dep('dx', 'a', 'b', 'fs'), kind: 'ss' }] } }), {
    message: 'Tipo de ligação inválido.',
  });
  assert.throws(() => parseLobCommand({ ...command, activities: { remove: ['a1', 'a1'] } }), {
    message: 'Um registro aparece duas vezes em blocos.',
  });
  assert.throws(() => parseLobCommand({ ...command, calendar: { weekdays: [] } }), /dia/i);
});

// ─── Pilhas, efeito e texto ─────────────────────────────────────────────────────

test('pilhas: comando novo esvazia o refazer; cada lado guarda até 50 passos', () => {
  const step = (n: number): LobUndoEntry => ({ kind: 'dates', label: `passo ${n}`, before: [], after: [] });
  let stacks = { ...emptyUndoStacks(), redo: [step(0)] };
  stacks = recordUndo(stacks, step(1));
  assert.deepEqual(stacks.redo, []);
  for (let n = 2; n <= 60; n++) stacks = recordUndo(stacks, step(n));
  assert.equal(stacks.undo.length, LOB_UNDO_DEPTH);
  assert.equal(stacks.undo[0].label, 'passo 11');
  assert.equal(stacks.undo.at(-1)?.label, 'passo 60');
});

test('lobUndoEffect: quais comandos entram, quais não mexem e quais limpam as pilhas', () => {
  for (const type of [
    'launch_flow',
    'create_activity',
    'delete_activities',
    'add_dependency',
    'set_calendar',
    'remove_slack',
    'edit_service',
    'sync_flow',
    'restore_baseline',
    'update_activity',
  ] as const)
    assert.equal(lobUndoEffect(type), 'record', type);
  for (const type of ['create_locals', 'rename_local', 'reorder_locals', 'create_baseline', 'delete_baseline'] as const)
    assert.equal(lobUndoEffect(type), 'keep', type);
  for (const type of [
    'import_planner',
    'save_costs',
    'save_items',
    'close_measurement',
    'add_photo',
    'delete_local',
    'delete_service',
    'revert_service_edit',
  ] as const)
    assert.equal(lobUndoEffect(type), 'clear', type);
});

test('lobUndoLabel diz o que volta; o botão encurta com reticências', () => {
  const data = fixture();
  assert.equal(
    lobUndoLabel({ type: 'update_activity', activityId: 'a12', start: '2026-10-26' }, data),
    'movimento de Estrutura · 1º pavimento',
  );
  assert.equal(lobUndoLabel({ type: 'update_activity', activityId: 'a12', durationDays: 3 }, data), 'duração de Estrutura · 1º pavimento');
  assert.equal(lobUndoLabel({ type: 'delete_activities', workId: W, activityIds: ['a12', 'a13'] }, data), 'exclusão de 2 blocos');
  assert.equal(
    lobUndoLabel({ type: 'add_dependency', workId: W, predecessorId: 'a13', successorId: 'a21', lagDays: 0 }, data),
    'ligação Estrutura · 2º pavimento → Alvenaria · Térreo',
  );
  assert.equal(
    lobUndoLabel({ type: 'update_dependency', dependencyId: 'd3', lagDays: 2 }, data),
    'espera da ligação Estrutura · Térreo → Alvenaria · Térreo',
  );
  assert.equal(
    lobUndoLabel({ type: 'remove_dependency', dependencyId: 'd3' }, data),
    'retirada da ligação Estrutura · Térreo → Alvenaria · Térreo',
  );
  assert.equal(lobUndoLabel({ type: 'remove_slack', workId: W }, data), 'remoção das folgas');
  assert.equal(shortUndoLabel('ligação Estrutura · 2º pavimento → Alvenaria · Térreo', 20), 'ligação Estrutura ·…');
});

test('histórico do desfazer e do refazer: o rótulo do botão, os blocos e as ligações', () => {
  const before = fixture();
  const { after, entry } = perform(before, { type: 'delete_activity', activityId: 'a21' });
  const command = revertChangesCommand(W, 'undo', entry as Extract<LobUndoEntry, { kind: 'changes' }>);
  const context = { actorId: 'u1', now: LATER, newId: () => 'h1' };
  const mutation = planLobCommand(after, command, { ...context, today: TODAY });
  const record = buildLobHistoryEntry(after, command, mutation, context)!;
  assert.equal(record.action, 'revert_changes');
  assert.deepEqual(record.changes.revert, { direction: 'undo', label: 'exclusão de Alvenaria · Térreo' });
  const names: LobHistoryNames = {
    services: new Map(before.services.map(s => [s.id, s.name])),
    locals: new Map(before.locals.map(l => [l.id, l.name])),
    activities: new Map(before.activities.map(a => [a.id, { serviceId: a.serviceId, localId: a.localId }])),
    authors: new Map(),
  };
  assert.equal(describeLobHistory(record, names).text, 'Desfez: exclusão de Alvenaria · Térreo (1 bloco; +2 −0 ligações).');
  const redo = revertChangesCommand(W, 'redo', entry as Extract<LobUndoEntry, { kind: 'changes' }>);
  const undone = apply(after, mutation);
  const redoRecord = buildLobHistoryEntry(undone, redo, planLobCommand(undone, redo, { ...context, today: TODAY }), context)!;
  assert.equal(describeLobHistory(redoRecord, names).text, 'Refez: exclusão de Alvenaria · Térreo (1 bloco; +0 −2 ligações).');
});
