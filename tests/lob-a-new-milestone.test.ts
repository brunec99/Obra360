import test from 'node:test';
import assert from 'node:assert/strict';
import { LOB_COLORS, emptyLobData, type LobActivity, type LobCommand, type LobData, type LobResponse } from '../src/domain/lob';
import {
  NEW_SERVICE,
  WHOLE_WORK,
  forcedStart,
  milestonePlacements,
  newActivityProblem,
  serviceChoices,
  submitNewActivity,
  takenLocals,
  type NewActivityDraft,
} from '../src/modules/longo-prazo/lob/new-activity';

/** "Nova tarefa" com Tipo Bloco ou Marco (16/12/2026, pedido da Giovanna, regras 17 a 19 e 22 do modelo).
 * Calendário padrão (segunda a sexta); 01/03/2027 é segunda. */

const W = 'w';
const OLD = '2026-11-01T12:00:00.000Z';
const act = (id: string, serviceId: string, localId: string | null, start: string, durationDays = 5): LobActivity => ({
  id,
  workId: W,
  serviceId,
  localId,
  start,
  durationDays,
  createdAt: OLD,
  updatedAt: OLD,
});

function obra(): LobData {
  const data = emptyLobData();
  data.locals = [
    { id: 'L0', workId: W, name: 'Térreo', orderIndex: 0, createdAt: OLD, updatedAt: OLD },
    { id: 'L1', workId: W, name: 'Cobertura', orderIndex: 1, createdAt: OLD, updatedAt: OLD },
  ];
  data.services = [
    { id: 'S1', workId: W, name: 'Estrutura', color: LOB_COLORS[0], orderIndex: 0, createdAt: OLD, updatedAt: OLD },
    { id: 'M1', workId: W, name: 'Vistoria', color: LOB_COLORS[1], orderIndex: 1, milestone: true, createdAt: OLD, updatedAt: OLD },
  ];
  // Estrutura: Térreo seg 01/03 a sex 05/03; Cobertura seg 08/03 a sex 12/03. Vistoria já no Térreo.
  data.activities = [act('E0', 'S1', 'L0', '2027-03-01'), act('E1', 'S1', 'L1', '2027-03-08'), act('V0', 'M1', 'L0', '2027-03-05', 0)];
  return data;
}
const marco = (over: Partial<NewActivityDraft> = {}): NewActivityDraft => ({
  kind: 'milestone',
  serviceId: NEW_SERVICE,
  newName: 'Fim da estrutura',
  newColor: '#000000',
  localId: '',
  localIds: [WHOLE_WORK],
  start: '2027-03-17',
  durationDays: 0,
  deadline: '',
  predecessorId: '',
  predecessorServiceId: '',
  lagDays: 0,
  linkType: 'TI',
  ...over,
});

test('lista de nomes: o Bloco oferece os serviços comuns; o Marco, os de marco', () => {
  const data = obra();
  assert.deepEqual(
    serviceChoices(data.services).map(s => s.id),
    ['S1'],
  );
  assert.deepEqual(
    serviceChoices(data.services, 'milestone').map(s => s.id),
    ['M1'],
  );
  assert.deepEqual([...takenLocals(data.activities, 'M1')], ['L0']);
  assert.deepEqual([...takenLocals([act('F', 'M2', null, '2027-03-01', 0)], 'M2')], [WHOLE_WORK]);
});

test('regra 18: ligado por TI, o marco cai no último dia da predecessora; sem ela, fica na data digitada', () => {
  const data = obra();
  // Obra inteira, depois da Estrutura da Cobertura (termina sex 12/03): o marco é sex 12/03, não a data digitada.
  assert.deepEqual(milestonePlacements(data, marco({ predecessorId: 'E1' })), [
    { localId: null, start: '2027-03-12', predecessorId: 'E1' },
  ]);
  // II + 2: dois dias úteis depois do início dela (qua 10/03).
  assert.deepEqual(milestonePlacements(data, marco({ predecessorId: 'E1', linkType: 'II', lagDays: 2 })), [
    { localId: null, start: '2027-03-10', predecessorId: 'E1' },
  ]);
  // Sem predecessora: a data digitada, no dia útil (sáb 13/03 vira seg 15/03).
  assert.deepEqual(milestonePlacements(data, marco({ start: '2027-03-13' })), [{ localId: null, start: '2027-03-15' }]);
  assert.equal(milestonePlacements(data, marco({ start: '' })), undefined);
});

test('marco em vários locais: a predecessora é um serviço, ligado no mesmo local; local sem ele fica na data', () => {
  const data = obra();
  const draft = marco({ serviceId: NEW_SERVICE, newName: 'Liberação', localIds: ['L1', 'L0'], predecessorServiceId: 'S1' });
  assert.deepEqual(milestonePlacements(data, draft), [
    { localId: 'L1', start: '2027-03-12', predecessorId: 'E1' },
    { localId: 'L0', start: '2027-03-05', predecessorId: 'E0' },
  ]);
  const partial = { ...data, activities: data.activities.filter(a => a.id !== 'E0') };
  assert.deepEqual(milestonePlacements(partial, draft), [
    { localId: 'L1', start: '2027-03-12', predecessorId: 'E1' },
    { localId: 'L0', start: '2027-03-17' },
  ]);
});

test('newActivityProblem do marco: nome, obra inteira sozinha, local repetido, data e prazo', () => {
  const data = obra();
  assert.equal(newActivityProblem(data, marco()), undefined);
  const cases: [Partial<NewActivityDraft>, string][] = [
    [{ serviceId: '' }, 'Escolha o marco ou crie um novo.'],
    [{ newName: ' ' }, 'Dê um nome ao marco novo.'],
    [{ newName: 'VISTORIA' }, 'O marco Vistoria já existe: escolha-o na lista.'],
    [{ newName: 'estrutura' }, 'Já existe o serviço Estrutura: use outro nome.'],
    [{ serviceId: 'S1' }, 'Estrutura não é um marco: escolha um marco da lista.'],
    [{ localIds: [] }, 'Escolha o local ou a obra inteira.'],
    [{ localIds: [WHOLE_WORK, 'L0'] }, 'A obra inteira vale sozinha: desmarque os locais ou a obra inteira.'],
    [{ localIds: ['sumiu'] }, 'Local não encontrado. Recarregue a página.'],
    [{ serviceId: 'M1', localIds: ['L1', 'L0'] }, 'Este marco já está em Térreo.'],
    [{ start: '2027-02-30x' }, 'Informe a data do marco.'],
    [{ deadline: '2027-02-31x' }, 'Data do prazo inválida.'],
    [{ predecessorId: 'sumiu' }, 'Predecessora não encontrada.'],
    [{ localIds: ['L0', 'L1'], newName: 'Outra', predecessorServiceId: 'sumiu' }, 'Predecessora não encontrada.'],
  ];
  for (const [over, message] of cases) assert.equal(newActivityProblem(data, marco(over)), message, JSON.stringify(over));
  // No Bloco, o serviço de marco é recusado (duração zero só no marco).
  assert.equal(
    newActivityProblem(data, { ...marco(), kind: 'block', serviceId: 'M1', localId: 'L1', durationDays: 5 }),
    'Vistoria é um marco: escolha o Tipo Marco.',
  );
});

test('Bloco com tipo: TT faz o bloco terminar junto com a predecessora; II começa junto (só empurra)', () => {
  const data = obra();
  const bloco = (over: Partial<NewActivityDraft>): NewActivityDraft => ({
    ...marco(),
    kind: 'block',
    serviceId: 'S1',
    localId: 'L1',
    ...over,
  });
  // E1 termina sex 12/03; um bloco de 3 dias por TT termina junto: começa qua 10/03 (passa do digitado 01/03).
  assert.equal(forcedStart(data, bloco({ start: '2027-03-01', durationDays: 3, predecessorId: 'E1', linkType: 'TT' })), '2027-03-10');
  // II: começa com ela (seg 08/03); digitado depois disso, vale o digitado.
  assert.equal(forcedStart(data, bloco({ start: '2027-03-01', durationDays: 3, predecessorId: 'E1', linkType: 'II' })), '2027-03-08');
  assert.equal(forcedStart(data, bloco({ start: '2027-03-09', durationDays: 3, predecessorId: 'E1', linkType: 'II' })), undefined);
});

/** Um `execute` de mentira: guarda os comandos e devolve a obra como o servidor devolveria. */
function fakeServer(data: LobData, fail?: (command: LobCommand) => string | undefined) {
  const sent: LobCommand[] = [];
  let seq = 0;
  const execute = async (command: LobCommand): Promise<LobResponse> => {
    sent.push(command);
    const problem = fail?.(command);
    if (problem) throw new Error(problem);
    if (command.type === 'create_service')
      data = {
        ...data,
        services: [
          ...data.services,
          {
            id: `svc-${++seq}`,
            workId: W,
            name: command.name,
            color: command.color ?? '#000000',
            orderIndex: 9,
            milestone: command.milestone,
            createdAt: OLD,
            updatedAt: OLD,
          },
        ],
      };
    if (command.type === 'create_activity')
      data = {
        ...data,
        activities: [...data.activities, act(`blk-${++seq}`, command.serviceId, command.localId, command.start, command.durationDays)],
      };
    return { available: true, ...data };
  };
  return { execute, sent };
}

test('submitNewActivity: marco novo cria o serviço de marco, um marco por local (duração 0, prazo) e as ligações', async () => {
  const server = fakeServer(obra());
  const result = await submitNewActivity(
    {
      service: { name: 'Liberação', color: '#123456', milestone: true },
      localId: 'L1',
      start: '2027-03-12',
      durationDays: 0,
      deadline: '2027-03-11',
      milestones: [
        { localId: 'L1', start: '2027-03-12', predecessor: { activityId: 'E1', lagDays: 0 } },
        { localId: 'L0', start: '2027-03-05', predecessor: { activityId: 'E0', lagDays: 1, linkType: 'II' } },
      ],
    },
    { workId: W, execute: server.execute },
  );
  assert.deepEqual(
    server.sent.map(c => c.type),
    ['create_service', 'create_activity', 'add_dependency', 'create_activity', 'add_dependency'],
  );
  assert.deepEqual(server.sent[0], { type: 'create_service', workId: W, name: 'Liberação', color: '#123456', milestone: true });
  assert.deepEqual(server.sent[1], {
    type: 'create_activity',
    workId: W,
    serviceId: 'svc-1',
    localId: 'L1',
    start: '2027-03-12',
    durationDays: 0,
    deadline: '2027-03-11',
  });
  // TI não vai no comando (ausente = TI); II vai.
  assert.equal('linkType' in server.sent[2], false);
  assert.equal((server.sent[4] as Extract<LobCommand, { type: 'add_dependency' }>).linkType, 'II');
  assert.equal(result.blocks.length, 2);
  assert.equal(result.title, '2 marcos criados');
  assert.equal(result.failed, false);
});

test('submitNewActivity: marco da obra inteira vai com local nulo; bloco segue como antes, com o tipo quando não é TI', async () => {
  const whole = fakeServer(obra());
  await submitNewActivity(
    { service: { id: 'M1' }, localId: null, start: '2027-03-12', durationDays: 0, milestones: [{ localId: null, start: '2027-03-12' }] },
    { workId: W, execute: whole.execute },
  );
  assert.deepEqual(whole.sent, [
    { type: 'create_activity', workId: W, serviceId: 'M1', localId: null, start: '2027-03-12', durationDays: 0 },
  ]);

  const block = fakeServer(obra());
  const result = await submitNewActivity(
    {
      service: { id: 'S1' },
      localId: 'L1',
      start: '2027-03-15',
      durationDays: 4,
      predecessor: { activityId: 'E0', lagDays: 2, linkType: 'TT' },
    },
    { workId: W, execute: block.execute },
  );
  assert.deepEqual(block.sent[0], {
    type: 'create_activity',
    workId: W,
    serviceId: 'S1',
    localId: 'L1',
    start: '2027-03-15',
    durationDays: 4,
  });
  assert.deepEqual(block.sent[1], {
    type: 'add_dependency',
    workId: W,
    predecessorId: 'E0',
    successorId: result.blocks[0].id,
    lagDays: 2,
    kind: 'fs',
    linkType: 'TT',
  });
  assert.equal(result.title, 'Tarefa criada');
});

test('submitNewActivity: o primeiro bloco que falha lança; depois dele, o aviso conta o que ficou de fora', async () => {
  const first = fakeServer(obra(), c => (c.type === 'create_activity' ? 'Local não encontrado.' : undefined));
  await assert.rejects(
    submitNewActivity(
      { service: { id: 'M1' }, localId: 'L1', start: '2027-03-12', durationDays: 0, milestones: [{ localId: 'L1', start: '2027-03-12' }] },
      { workId: W, execute: first.execute },
    ),
    /Local não encontrado/,
  );
  const link = fakeServer(obra(), c => (c.type === 'add_dependency' ? 'fecharia um ciclo' : undefined));
  const result = await submitNewActivity(
    {
      service: { id: 'M1' },
      localId: 'L1',
      start: '2027-03-12',
      durationDays: 0,
      milestones: [{ localId: 'L1', start: '2027-03-12', predecessor: { activityId: 'E1', lagDays: 0 } }],
    },
    { workId: W, execute: link.execute },
  );
  assert.equal(result.failed, true);
  assert.match(result.description, /uma predecessora não foi ligada: fecharia um ciclo/);
});
