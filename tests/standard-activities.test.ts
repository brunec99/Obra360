import test from 'node:test';
import assert from 'node:assert/strict';
import type { ResolvedService, StandardActivity, SupplyWorkResponse, WorkStandardStatus } from '../src/domain/supply';
import {
  activitiesByStage,
  activityLabel,
  blocksLabel,
  compareCounts,
  compareWorks,
  dateRangeText,
  filterServices,
  filterStageGroups,
  isUnmapped,
  linkForSelection,
  moveActivityPlan,
  newActivityOrderIndex,
  NO_LINK_VALUE,
  offersNoLink,
  OUTSIDE_VALUE,
  parseActivityForm,
  scheduleWorkOf,
  serviceSelectValue,
  statusSummary,
  suggestionLinks,
  whereActivityAppears,
  type ScheduleWork,
} from '../src/modules/configuracoes/standard-activities-model';

// Configurações › Macrofluxo padrão (cronograma de suprimentos, 15/12/2026, Tela 4 do modelo aprovado, regras 2 a 4).

const stamp = { createdBy: 'u1', createdAt: '2026-12-15T10:00:00.000Z', updatedBy: 'u1', updatedAt: '2026-12-15T10:00:00.000Z' };
const act = (id: string, stage: string, orderIndex: number, over: Partial<StandardActivity> = {}): StandardActivity => ({
  id,
  code: id.slice(0, 3).toUpperCase(),
  name: id,
  stage,
  orderIndex,
  active: true,
  ...stamp,
  ...over,
});
const ACTIVITIES = [
  act('contencao', 'Infraestrutura', 10, { code: 'CON', name: 'Contenção' }),
  act('escavacao', 'Infraestrutura', 20, { code: 'ESC', name: 'Escavação' }),
  act('estrutura', 'Superestrutura', 50, { code: 'EST', name: 'Estrutura de concreto' }),
  act('piso', 'Superestrutura', 60, { code: 'EST', name: 'Piso de concreto' }),
  act('grua', 'Equipamentos', 70, { code: 'EQP', name: 'Grua' }),
  act('balancim', 'Equipamentos', 80, { code: 'EQP', name: 'Montagem de balancins', active: false }),
];

const service = (name: string, over: Partial<ResolvedService> = {}): ResolvedService => ({
  id: name,
  name,
  blocks: 2,
  firstStart: '2027-02-01',
  lastFinish: '2027-04-23',
  key: name.toLowerCase(),
  activityId: null,
  outside: false,
  source: 'nenhuma',
  ...over,
});

test('atividades por etapa, na ordem do macrofluxo; só as ativas quando pedido', () => {
  const groups = activitiesByStage(ACTIVITIES);
  assert.deepEqual(
    groups.map(g => [g.stage, g.activities.map(a => a.id)]),
    [
      ['Infraestrutura', ['contencao', 'escavacao']],
      ['Superestrutura', ['estrutura', 'piso']],
      ['Equipamentos', ['grua', 'balancim']],
    ],
  );
  const active = activitiesByStage(ACTIVITIES, { activeOnly: true });
  assert.deepEqual(
    active.at(-1)?.activities.map(a => a.id),
    ['grua'],
  );
  assert.equal(activityLabel(ACTIVITIES[0]), 'CON · Contenção');
  assert.equal(activityLabel({ code: '', name: 'Sem sigla' }), 'Sem sigla');
});

test('procura atividade pela sigla ou pelo nome, sem acento', () => {
  const groups = activitiesByStage(ACTIVITIES);
  assert.deepEqual(
    filterStageGroups(groups, 'contencao').map(g => g.activities.map(a => a.id)),
    [['contencao']],
  );
  assert.deepEqual(
    filterStageGroups(groups, 'est').flatMap(g => g.activities.map(a => a.id)),
    ['estrutura', 'piso'],
  );
  assert.equal(filterStageGroups(groups, '  ').length, 3);
  assert.equal(filterStageGroups(groups, 'nada disso').length, 0);
});

test('formulário da atividade: a regra da rota e o nome único', () => {
  const ok = parseActivityForm({ code: ' est ', name: ' Laje  técnica ', stage: 'Superestrutura', active: true }, ACTIVITIES);
  assert.deepEqual(ok, { ok: true, input: { code: 'EST', name: 'Laje técnica', stage: 'Superestrutura', active: true } });
  const noName = parseActivityForm({ code: '', name: ' ', stage: 'X', active: true }, ACTIVITIES);
  assert.deepEqual(noName, { ok: false, message: 'Informe o nome da atividade.' });
  const noStage = parseActivityForm({ code: '', name: 'Nova', stage: '', active: true }, ACTIVITIES);
  assert.deepEqual(noStage, { ok: false, message: 'Informe a etapa da obra.' });
  const duplicate = parseActivityForm({ code: '', name: 'grua', stage: 'Equipamentos', active: true }, ACTIVITIES);
  assert.equal(duplicate.ok, false);
  // A própria atividade pode manter o nome ao ser editada.
  assert.equal(parseActivityForm({ code: 'EQP', name: 'Grua', stage: 'Equipamentos', active: false }, ACTIVITIES, 'grua').ok, true);
});

test('ordem da atividade nova: fim da etapa ou fim do macrofluxo', () => {
  assert.equal(newActivityOrderIndex(ACTIVITIES, 'Superestrutura'), 61);
  assert.equal(newActivityOrderIndex(ACTIVITIES, ' Superestrutura '), 61);
  assert.equal(newActivityOrderIndex([...ACTIVITIES, act('laje', 'Superestrutura', 61)], 'Superestrutura'), 62);
  assert.equal(newActivityOrderIndex([...ACTIVITIES, act('x', 'Outra', 61)], 'Superestrutura'), 62);
  assert.equal(newActivityOrderIndex(ACTIVITIES, 'Paisagismo'), 90);
  assert.equal(newActivityOrderIndex([], 'Infraestrutura'), 10);
});

test('subir e descer dentro da etapa troca a ordem com a vizinha', () => {
  assert.deepEqual(moveActivityPlan(ACTIVITIES, 'escavacao', -1), [
    { id: 'escavacao', orderIndex: 10 },
    { id: 'contencao', orderIndex: 20 },
  ]);
  assert.deepEqual(moveActivityPlan(ACTIVITIES, 'estrutura', 1), [
    { id: 'estrutura', orderIndex: 60 },
    { id: 'piso', orderIndex: 50 },
  ]);
  // A primeira da etapa não sobe para a etapa de cima; a última não desce.
  assert.deepEqual(moveActivityPlan(ACTIVITIES, 'estrutura', -1), []);
  assert.deepEqual(moveActivityPlan(ACTIVITIES, 'piso', 1), []);
  assert.deepEqual(moveActivityPlan(ACTIVITIES, 'nao-existe', 1), []);
});

test('ordem repetida: renumera o macrofluxo de 10 em 10 na ordem nova', () => {
  const tied = [act('a', 'E1', 5), act('b', 'E1', 5), act('c', 'E2', 7)];
  // Empate: a ordem atual é a, b (pelo nome). Descer "a" deixa b, a, c.
  assert.deepEqual(moveActivityPlan(tied, 'a', 1), [
    { id: 'b', orderIndex: 10 },
    { id: 'a', orderIndex: 20 },
    { id: 'c', orderIndex: 30 },
  ]);
});

test('de-para: o que a lista mostra escolhido em cada origem', () => {
  assert.equal(serviceSelectValue(service('A', { source: 'manual', activityId: 'estrutura' })), 'estrutura');
  assert.equal(serviceSelectValue(service('A', { source: 'manual', outside: true })), OUTSIDE_VALUE);
  assert.equal(serviceSelectValue(service('A', { source: 'fluxo', activityId: 'grua' })), 'grua');
  // A sugestão vem pré-escolhida, mas o serviço continua sem ligação (activityId nulo).
  assert.equal(serviceSelectValue(service('A', { source: 'sugestao', suggestionId: 'piso' })), 'piso');
  assert.equal(serviceSelectValue(service('A')), NO_LINK_VALUE);
  assert.equal(offersNoLink({ source: 'manual' }), true);
  assert.equal(offersNoLink({ source: 'nenhuma' }), true);
  assert.equal(offersNoLink({ source: 'fluxo' }), false);
  assert.equal(offersNoLink({ source: 'sugestao' }), false);
});

test('de-para: a ligação que vai para a rota (sem ligação = sem o campo)', () => {
  assert.deepEqual(linkForSelection('EST - Estrutura', 'estrutura'), { serviceName: 'EST - Estrutura', activityId: 'estrutura' });
  assert.deepEqual(linkForSelection('Muros', OUTSIDE_VALUE), { serviceName: 'Muros', activityId: null });
  const removed = JSON.parse(JSON.stringify(linkForSelection('Muros', NO_LINK_VALUE)));
  assert.deepEqual(removed, { serviceName: 'Muros' });
  assert.equal('activityId' in removed, false);
});

test('de-para: confirmar as sugestões, filtro e textos', () => {
  const services = [
    service('Estrutura', { source: 'manual', activityId: 'estrutura' }),
    service('Grua', { source: 'sugestao', suggestionId: 'grua' }),
    service('Muros', { source: 'manual', outside: true }),
    service('Calçamento'),
  ];
  assert.deepEqual(suggestionLinks(services), [{ serviceName: 'Grua', activityId: 'grua' }]);
  assert.deepEqual(
    filterServices(services, true).map(s => s.name),
    ['Grua', 'Calçamento'],
  );
  assert.equal(filterServices(services, false).length, 4);
  assert.equal(isUnmapped(services[2]), false);
  assert.equal(blocksLabel(0), 'sem bloco');
  assert.equal(blocksLabel(1), '1 bloco');
  assert.equal(blocksLabel(22), '22 blocos');
  assert.equal(dateRangeText('2027-08-02', '2028-04-26'), '02/08/2027 a 26/04/2028');
  assert.equal(dateRangeText(undefined, '2028-04-26'), '');
  assert.deepEqual(statusSummary({ mappedServices: 1, outsideServices: 2, unmappedServices: 5, inSchedule: true }), {
    text: '1 serviço ligado · 2 fora do padrão · 5 sem ligação',
    outOfSchedule: false,
  });
  assert.deepEqual(statusSummary({ mappedServices: 0, outsideServices: 0, unmappedServices: 51, inSchedule: false }), {
    text: '0 serviços ligados · 0 fora do padrão · 51 sem ligação',
    outOfSchedule: true,
  });
});

const status = (over: Partial<WorkStandardStatus> = {}): WorkStandardStatus => ({
  workId: 'w',
  inSchedule: true,
  totalServices: 0,
  mappedServices: 0,
  outsideServices: 0,
  unmappedServices: 0,
  calendarMissing: false,
  missing: [],
  excluded: [],
  ...over,
});

test('a obra lida pela rota vira a obra das telas', () => {
  const body = {
    available: true,
    today: '2026-12-15',
    catalog: { activities: ACTIVITIES, items: [], recipe: [], overrides: [] },
    work: {
      workId: 'tau',
      code: 'TAU',
      name: 'Tauá',
      lobAvailable: true,
      status: status({ workId: 'tau', excluded: [{ activityId: 'grua', code: 'EQP', name: 'Grua', stage: 'Equipamentos' }] }),
    },
    services: [service('EQP - Grua', { source: 'manual', activityId: 'grua' })],
    exceptions: [],
    rows: [],
    canEditWork: true,
    canEdit: true,
  } satisfies Extract<SupplyWorkResponse, { available: true }>;
  const work = scheduleWorkOf(body);
  assert.equal(work.code, 'TAU');
  assert.equal(work.inSchedule, true);
  assert.deepEqual(work.excluded, ['grua']);
  assert.equal(work.services.length, 1);
});

const WORKS: ScheduleWork[] = [
  {
    workId: 'tau',
    code: 'TAU',
    name: 'Tauá',
    inSchedule: true,
    excluded: [],
    services: [
      service('CON - Contenção', { source: 'manual', activityId: 'contencao' }),
      service('EST - Estrutura T1', { source: 'manual', activityId: 'estrutura' }),
      service('EST - Estrutura T2', { source: 'fluxo', activityId: 'estrutura', blocks: 0, firstStart: undefined, lastFinish: undefined }),
      service('EQP - Grua', { source: 'manual', activityId: 'grua' }),
    ],
  },
  {
    workId: 'bio',
    code: 'BIO',
    name: 'Bioma',
    inSchedule: true,
    excluded: ['grua'],
    services: [
      service('Contenção Atirantada', { source: 'manual', activityId: 'contencao' }),
      service('Estrutura', { source: 'sugestao', suggestionId: 'estrutura' }),
    ],
  },
  { workId: 'atm', code: 'ATM', name: 'Atmos', inSchedule: false, excluded: [], services: [service('Grua')] },
];

test('onde aparece: só as obras do cronograma, com e sem bloco, e o "não se aplica"', () => {
  const estrutura = whereActivityAppears('estrutura', WORKS);
  assert.deepEqual(
    estrutura.map(r => [r.code, r.services.map(s => `${s.name}:${s.blocks}`)]),
    [
      ['BIO', []],
      ['TAU', ['EST - Estrutura T1:2', 'EST - Estrutura T2:0']],
    ],
  );
  const grua = whereActivityAppears('grua', WORKS);
  assert.deepEqual(
    grua.map(r => [r.code, r.excluded, r.services.length]),
    [
      ['BIO', true, 0],
      ['TAU', false, 1],
    ],
  );
});

test('comparar obras: par direto, só em uma obra e em nenhuma', () => {
  const { columns, groups } = compareWorks(ACTIVITIES, WORKS);
  assert.deepEqual(
    columns.map(c => c.code),
    ['BIO', 'TAU'],
  );
  const rows = groups.flatMap(g => g.rows);
  // A inativa (balancim) não entra.
  assert.deepEqual(
    rows.map(r => r.activity.id),
    ['contencao', 'escavacao', 'estrutura', 'piso', 'grua'],
  );
  const byId = new Map(rows.map(r => [r.activity.id, r]));
  assert.deepEqual([byId.get('contencao')?.kind, byId.get('contencao')?.label], ['par', 'Par direto']);
  // A sugestão não conta: no Bioma a estrutura ainda não está ligada.
  assert.deepEqual([byId.get('estrutura')?.kind, byId.get('estrutura')?.label], ['uma', 'Só em Tauá']);
  assert.deepEqual([byId.get('escavacao')?.kind, byId.get('escavacao')?.label], ['nenhuma', 'Em nenhuma obra']);
  const grua = byId.get('grua');
  assert.deepEqual(
    grua?.cells.map(c => [c.workId, c.excluded, c.services.length]),
    [
      ['bio', true, 0],
      ['tau', false, 1],
    ],
  );
  assert.deepEqual(compareCounts(groups), { todas: 5, par: 1, uma: 2, nenhuma: 2 });
});
