import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLobScheduleCommand,
  lobCommandTarget,
  parseLobCommand,
  planLobCommand,
  type LobContext,
} from '../src/application/use-cases/lob-commands';
import {
  emptyLobData,
  LOB_LIMITS,
  removeSlack,
  removeSlackPreview,
  type LobActivity,
  type LobCalendar,
  type LobCommand,
  type LobData,
  type LobDependency,
} from '../src/domain/lob';

/** "Remover folgas" e "Excluir vários blocos" na Linha de Balanço (02/12/2026, pedido do usuário). As datas
 * partem da segunda 01/03/2027; blocos de 5 dias úteis, de segunda a sexta salvo indicação. */

const W = 'w';
const NOW = '2026-12-02T12:00:00.000Z';
const OLD = '2026-11-01T12:00:00.000Z';

const act = (id: string, start: string, over: Partial<LobActivity> = {}): LobActivity => ({
  id,
  workId: W,
  serviceId: `S-${id}`,
  localId: 'L0',
  start,
  durationDays: 5,
  createdAt: OLD,
  updatedAt: OLD,
  ...over,
});
const dep = (predecessorId: string, successorId: string, lagDays = 0): LobDependency => ({
  id: `${predecessorId}>${successorId}`,
  workId: W,
  predecessorId,
  successorId,
  lagDays,
  kind: 'fs',
  createdAt: OLD,
});
const starts = (list: LobActivity[]) => Object.fromEntries(list.map(a => [a.id, a.start]));

// ─── Domínio: removeSlack ───────────────────────────────────────────────────────

test('removeSlack: a folga dada à mão some e só o bloco que mudou volta', () => {
  // A (01–05/03) termina; B, que só depende de A, foi empurrado à mão para 15/03: volta para 08/03.
  const activities = [act('A', '2027-03-01'), act('B', '2027-03-15')];
  const changed = removeSlack(activities, [dep('A', 'B')]);
  assert.deepEqual(starts(changed), { B: '2027-03-08' });
  assert.equal(changed[0].durationDays, 5);
  // Não altera a lista recebida.
  assert.equal(activities[1].start, '2027-03-15');
});

test('removeSlack: bloco antes do fim da predecessora vai para o mínimo; com duas predecessoras vale a mais tardia', () => {
  const later = removeSlack([act('A', '2027-03-01'), act('B', '2027-03-03')], [dep('A', 'B')]);
  assert.deepEqual(starts(later), { B: '2027-03-08' });
  // C depende de A (termina 05/03) e de D (08–12/03): começa em 15/03.
  const two = removeSlack([act('A', '2027-03-01'), act('D', '2027-03-08'), act('C', '2027-03-29')], [dep('A', 'C'), dep('D', 'C')]);
  assert.deepEqual(starts(two), { C: '2027-03-15' });
});

test('removeSlack: bloco sem predecessora e bloco já iniciado ficam; a sucessora do iniciado parte de onde ele está', () => {
  const activities = [
    act('A', '2027-03-10'), // sem predecessora: âncora, fica mesmo "atrasado"
    act('S', '2027-03-22', { actualStart: '2027-03-22' }), // iniciado, com folga: fica
    act('T', '2027-04-05'), // depende de S (22–26/03): vai para 29/03
  ];
  const changed = removeSlack(activities, [dep('A', 'S'), dep('S', 'T')]);
  assert.deepEqual(starts(changed), { T: '2027-03-29' });
  // Nada a remover: lista vazia.
  assert.deepEqual(removeSlack([act('A', '2027-03-01'), act('B', '2027-03-08')], [dep('A', 'B')]), []);
  assert.deepEqual(removeSlack([], []), []);
});

test('removeSlack: cadeia A→B→C em que A antecipa puxa B e C na mesma passada', () => {
  // P (01–05/03) é a âncora. A tem 5 dias de folga; B e C vêm logo depois de A e de B. Em ordem
  // invertida na lista, para a ordem topológica fazer o trabalho.
  const activities = [act('C', '2027-03-29'), act('B', '2027-03-22'), act('A', '2027-03-15'), act('P', '2027-03-01')];
  const changed = removeSlack(activities, [dep('P', 'A'), dep('A', 'B'), dep('B', 'C')]);
  assert.deepEqual(
    changed.map(a => [a.id, a.start]),
    [
      ['A', '2027-03-08'],
      ['B', '2027-03-15'],
      ['C', '2027-03-22'],
    ],
  );
});

test('removeSlack: espera negativa sobrepõe a sucessora e espera positiva conta dias úteis', () => {
  // A termina em 05/03 (fim exclusivo 08/03); espera −2 → quinta 04/03.
  assert.deepEqual(starts(removeSlack([act('A', '2027-03-01'), act('B', '2027-03-15')], [dep('A', 'B', -2)])), {
    B: '2027-03-04',
  });
  // Espera 3 → quinta 11/03.
  assert.deepEqual(starts(removeSlack([act('A', '2027-03-01'), act('B', '2027-03-22')], [dep('A', 'B', 3)])), {
    B: '2027-03-11',
  });
});

test('removeSlack: o calendário da obra entra na conta (feriado e sábado trabalhado)', () => {
  // Quarta 03/03 sem trabalho: A (01/03, 5 d) trabalha 01, 02, 04, 05 e 08/03; com espera 1, B começa em 10/03.
  const holiday: LobCalendar = { weekdays: [1, 2, 3, 4, 5], holidays: ['2027-03-03'] };
  const activities = [act('A', '2027-03-01'), act('B', '2027-03-22')];
  assert.deepEqual(starts(removeSlack(activities, [dep('A', 'B', 1)], holiday)), { B: '2027-03-10' });
  // Sem o calendário, a mesma rede dá 09/03.
  assert.deepEqual(starts(removeSlack(activities, [dep('A', 'B', 1)])), { B: '2027-03-09' });
  // Com sábado trabalhado, A trabalha 01 a 05/03 e B pode começar no sábado 06/03.
  const saturday: LobCalendar = { weekdays: [1, 2, 3, 4, 5, 6], holidays: [] };
  assert.deepEqual(starts(removeSlack(activities, [dep('A', 'B')], saturday)), { B: '2027-03-06' });
});

test('removeSlackPreview conta antecipados e atrasados e dá o término da obra antes e depois', () => {
  // B tinha folga (antecipa) e C estava antes do fim de A (atrasa). O término era o de B, 19/03.
  const activities = [act('A', '2027-03-01'), act('B', '2027-03-15'), act('C', '2027-03-03')];
  const preview = removeSlackPreview(activities, [dep('A', 'B'), dep('A', 'C')]);
  assert.deepEqual(starts(preview.changed), { B: '2027-03-08', C: '2027-03-08' });
  assert.deepEqual([preview.earlier, preview.later, preview.finishBefore, preview.finishAfter], [1, 1, '2027-03-19', '2027-03-12']);
  // Nada a remover: os términos são iguais. Obra vazia: sem término.
  const none = removeSlackPreview([act('A', '2027-03-01'), act('B', '2027-03-08')], [dep('A', 'B')]);
  assert.deepEqual([none.changed, none.earlier, none.later, none.finishBefore, none.finishAfter], [[], 0, 0, '2027-03-12', '2027-03-12']);
  const blank = removeSlackPreview([], []);
  assert.deepEqual([blank.finishBefore, blank.finishAfter], [undefined, undefined]);
});

// ─── Comandos: remove_slack e delete_activities ────────────────────────────────

let seq = 0;
const ctx = (): LobContext => ({ actorId: 'u1', now: NOW, today: '2026-12-02', newId: () => `id-${++seq}` });
const run = (data: LobData, command: LobCommand) => planLobCommand(data, command, ctx());
const rejects = (data: LobData, command: LobCommand, message: string) => assert.throws(() => run(data, command), { message });

/** A âncora P (01/03) puxa A, B e C em cadeia; A tem 5 dias de folga, C está antes do fim de B e Z, sem
 * predecessora, fica. P já começou e foi medido. Nomes: "Pacote <id do bloco> · Térreo". */
function obra(): LobData {
  const data = emptyLobData();
  data.locals = [{ id: 'L0', workId: W, name: 'Térreo', orderIndex: 0, createdAt: OLD, updatedAt: OLD }];
  data.activities = [
    act('P', '2027-03-01', { actualStart: '2026-11-30' }),
    act('A', '2027-03-15'),
    act('B', '2027-03-22'),
    act('C', '2027-03-17'),
    act('Z', '2027-05-03'),
  ];
  data.services = data.activities.map((a, i) => ({
    id: a.serviceId,
    workId: W,
    name: `Pacote ${a.id}`,
    color: '#336699',
    orderIndex: i,
    createdAt: OLD,
    updatedAt: OLD,
  }));
  data.dependencies = [dep('P', 'A'), dep('A', 'B'), dep('B', 'C'), dep('P', 'C')];
  data.measurements = [
    { id: 'M1', workId: W, number: 1, date: '2026-12-01', status: 'closed', createdBy: 'u1', createdAt: OLD, updatedAt: OLD },
  ];
  data.items = [
    {
      id: 'I1',
      measurementId: 'M1',
      workId: W,
      activityId: 'P',
      value: 20,
      previousValue: 0,
      createdBy: 'u1',
      createdAt: OLD,
      updatedAt: OLD,
    },
  ];
  return data;
}

test('parse remove_slack e delete_activities: obra obrigatória, lista não vazia, sem repetição e com limite', () => {
  assert.deepEqual(parseLobCommand({ type: 'remove_slack', workId: W }), { type: 'remove_slack', workId: W });
  assert.throws(() => parseLobCommand({ type: 'remove_slack' }), { message: 'Obra não informada.' });
  assert.deepEqual(parseLobCommand({ type: 'delete_activities', workId: W, activityIds: ['A', 'B'], extra: 1 }), {
    type: 'delete_activities',
    workId: W,
    activityIds: ['A', 'B'],
  });
  const bad: [unknown, string][] = [
    [{ type: 'delete_activities', activityIds: ['A'] }, 'Obra não informada.'],
    [{ type: 'delete_activities', workId: W }, 'Lista de blocos inválida.'],
    [{ type: 'delete_activities', workId: W, activityIds: 'A' }, 'Lista de blocos inválida.'],
    [{ type: 'delete_activities', workId: W, activityIds: [] }, 'Marque ao menos um bloco para excluir.'],
    [{ type: 'delete_activities', workId: W, activityIds: ['A', ''] }, 'Bloco não informado.'],
    [{ type: 'delete_activities', workId: W, activityIds: ['A', 7] }, 'Bloco não informado.'],
    [{ type: 'delete_activities', workId: W, activityIds: ['A', 'B', 'A'] }, 'Um bloco aparece duas vezes na lista a excluir.'],
    [
      { type: 'delete_activities', workId: W, activityIds: Array.from({ length: LOB_LIMITS.activities + 1 }, (_, i) => `x${i}`) },
      `Exclua no máximo ${LOB_LIMITS.activities} blocos por vez.`,
    ],
  ];
  for (const [input, message] of bad) assert.throws(() => parseLobCommand(input), { message });
});

test('remove_slack e delete_activities levam a obra no comando e seguem o caminho completo (não o curto)', () => {
  const slack: LobCommand = { type: 'remove_slack', workId: W };
  const remove: LobCommand = { type: 'delete_activities', workId: W, activityIds: ['A'] };
  assert.deepEqual(lobCommandTarget(slack), { workId: W });
  assert.deepEqual(lobCommandTarget(remove), { workId: W });
  assert.ok(!isLobScheduleCommand(slack));
  assert.ok(!isLobScheduleCommand(remove));
});

test('remove_slack: linha de base automática com as datas de antes, blocos no mínimo e o resumo', () => {
  const data = obra();
  const m = run(data, { type: 'remove_slack', workId: W });
  // A antecipa (15/03 → 08/03) e puxa B (22/03 → 15/03); C (17/03) estava antes do fim de B e atrasa para
  // 22/03; P (medido e iniciado) e Z (sem predecessora) ficam.
  assert.deepEqual(starts(m.update.activities), { A: '2027-03-08', B: '2027-03-15', C: '2027-03-22' });
  assert.ok(m.update.activities.every(a => a.durationDays === 5 && a.updatedAt === NOW));
  assert.deepEqual(m.summary, { changedBlocks: 3, earlier: 2, later: 1 });
  assert.equal(m.insert.baselines.length, 1);
  const [baseline] = m.insert.baselines;
  assert.deepEqual(
    [baseline.name, baseline.automatic, baseline.createdBy, baseline.createdAt, baseline.workId],
    ['Antes de remover folgas 02/12/2026', true, 'u1', NOW, W],
  );
  // A foto guarda o cronograma de ANTES, com o término.
  assert.deepEqual(
    baseline.snapshot.map(e => [e.activityId, e.start, e.finish]),
    [
      ['P', '2027-03-01', '2027-03-05'],
      ['A', '2027-03-15', '2027-03-19'],
      ['B', '2027-03-22', '2027-03-26'],
      ['C', '2027-03-17', '2027-03-23'],
      ['Z', '2027-05-03', '2027-05-07'],
    ],
  );
  // Nada além disso: nenhuma ligação, nada apagado.
  assert.deepEqual(m.insert.dependencies, []);
  assert.deepEqual(m.delete.dependencies, []);
  assert.deepEqual(m.delete.activities, []);
  assert.deepEqual(m.update.baselines, []);
});

test('remove_slack: nada a remover, nome único da linha de base no mesmo dia e limite de linhas de base', () => {
  const tight = obra();
  tight.activities = tight.activities.map(a => ({ ...a, start: { A: '2027-03-08', B: '2027-03-15', C: '2027-03-22' }[a.id] ?? a.start }));
  rejects(
    tight,
    { type: 'remove_slack', workId: W },
    'Nenhuma folga para remover: cada bloco com predecessora já começa logo depois dela.',
  );
  rejects(
    emptyLobData(),
    { type: 'remove_slack', workId: W },
    'Nenhuma folga para remover: cada bloco com predecessora já começa logo depois dela.',
  );

  const named = obra();
  const first = run(named, { type: 'remove_slack', workId: W }).insert.baselines[0];
  named.baselines = [first];
  assert.equal(run(named, { type: 'remove_slack', workId: W }).insert.baselines[0].name, 'Antes de remover folgas 02/12/2026 (2)');

  const full = obra();
  full.baselines = Array.from({ length: LOB_LIMITS.baselines }, (_, i) => ({ ...first, id: `b${i}`, name: `Base ${i}` }));
  rejects(
    full,
    { type: 'remove_slack', workId: W },
    `A obra já tem ${LOB_LIMITS.baselines} linhas de base. Exclua alguma antes de remover as folgas.`,
  );
});

test('remove_slack usa o calendário da obra', () => {
  // Sexta 12/03 sem trabalho: A (08/03, 5 d) vai até 15/03, B começa em 16/03 e C, depois de B, em 23/03.
  // Na foto, o término de A de antes (15/03, 5 d) também passa pelo calendário: 19/03.
  const data = { ...obra(), calendar: { weekdays: [1, 2, 3, 4, 5], holidays: ['2027-03-12'] } };
  const m = run(data, { type: 'remove_slack', workId: W });
  assert.deepEqual(starts(m.update.activities), { A: '2027-03-08', B: '2027-03-16', C: '2027-03-23' });
  assert.equal(m.insert.baselines[0].snapshot.find(e => e.activityId === 'A')!.finish, '2027-03-19');
});

test('delete_activities: apaga os blocos e cada ligação deles uma vez, sem mexer nas datas dos outros', () => {
  const m = run(obra(), { type: 'delete_activities', workId: W, activityIds: ['B', 'A'] });
  assert.deepEqual(m.delete.activities, ['B', 'A']);
  // P>A, A>B (liga os dois excluídos: uma vez só) e B>C; P>C fica.
  assert.deepEqual([...m.delete.dependencies].sort(), ['A>B', 'B>C', 'P>A']);
  assert.deepEqual(m.summary, { deleted: 2, links: 3 });
  // Sem cascata nem linha de base: tirar a predecessora de C só abre folga.
  assert.deepEqual(m.update.activities, []);
  assert.deepEqual(m.insert.baselines, []);
  // Um bloco só também passa, com as ligações dele.
  const one = run(obra(), { type: 'delete_activities', workId: W, activityIds: ['Z'] });
  assert.deepEqual([one.delete.activities, one.delete.dependencies, one.summary], [['Z'], [], { deleted: 1, links: 0 }]);
});

test('delete_activities: bloco que não existe (ou de outra obra) recusa a gravação inteira', () => {
  rejects(
    obra(),
    { type: 'delete_activities', workId: W, activityIds: ['A', 'sumiu'] },
    'Um dos blocos não existe mais. Recarregue a página.',
  );
  const other = obra();
  other.activities.push(act('X', '2027-03-01', { workId: 'outra' }));
  rejects(other, { type: 'delete_activities', workId: W, activityIds: ['A', 'X'] }, 'Um dos blocos não existe mais. Recarregue a página.');
});

test('delete_activities: bloco medido recusa a gravação inteira e diz quais (até três e "e mais N")', () => {
  rejects(obra(), { type: 'delete_activities', workId: W, activityIds: ['P'] }, 'Pacote P · Térreo já foi medido e não pode ser excluído.');
  rejects(
    obra(),
    { type: 'delete_activities', workId: W, activityIds: ['A', 'P'] },
    'Pacote P · Térreo já foi medido e não pode ser excluído. Nenhum bloco foi excluído: desmarque-o e tente de novo.',
  );
  const measured = obra();
  for (const id of ['A', 'B', 'C']) measured.items.push({ ...measured.items[0], id: `I-${id}`, activityId: id });
  rejects(
    measured,
    { type: 'delete_activities', workId: W, activityIds: ['P', 'A', 'B'] },
    'Os blocos marcados já foram medidos e não podem ser excluídos: Pacote P · Térreo, Pacote A · Térreo e Pacote B · Térreo.',
  );
  rejects(
    measured,
    { type: 'delete_activities', workId: W, activityIds: ['Z', 'C', 'B', 'A', 'P'] },
    '4 blocos já foram medidos e não podem ser excluídos: Pacote C · Térreo, Pacote B · Térreo, Pacote A · Térreo e mais 1. Nenhum bloco foi excluído: desmarque-os e tente de novo.',
  );
  rejects(
    measured,
    { type: 'delete_activities', workId: W, activityIds: ['Z', 'C', 'B'] },
    '2 blocos já foram medidos e não podem ser excluídos: Pacote C · Térreo e Pacote B · Térreo. Nenhum bloco foi excluído: desmarque-os e tente de novo.',
  );
});
