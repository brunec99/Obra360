import test from 'node:test';
import assert from 'node:assert/strict';
import type { LobCalendar } from '../src/domain/lob-calendar';
import {
  INTERNAL_PROFILES,
  comparableName,
  computeSupplyRows,
  computeWorkSupplyRows,
  effectiveRecipe,
  filterSupplyRows,
  internalProfileOf,
  isEmptyContract,
  knownLinksByKey,
  normalizeContractCommand,
  normalizeExclusionCommand,
  normalizeOverrideCommand,
  normalizeRecipeCommand,
  normalizeRecipeExceptionCommand,
  normalizeServiceStandardsCommand,
  normalizeStandardActivityInput,
  normalizeSupplyItemInput,
  orphanContracts,
  resolveServiceStandards,
  serviceKey,
  stagesInOrder,
  suggestStandardActivity,
  summarizeServiceBlocks,
  supplyDates,
  supplyRowKey,
  supplySituation,
  workStandardStatus,
  type ContractStep,
  type RecipeException,
  type ServiceStandardLink,
  type StandardActivity,
  type StepDays,
  type SupplyCatalog,
  type SupplyContract,
  type SupplyItem,
  type SupplyMilestone,
  type SupplyServiceInput,
  type SupplyWorkInput,
} from '../src/domain/supply';

/** Cronograma de suprimentos (15/12/2026, migração 0078): a conta de trás para frente em dias úteis, a situação, a
 * frente, o "cotar junto", o de-para (gravado, fluxo, sugestão), os insumos por atividade na obra, o aviso da Linha de
 * Balanço, os registros órfãos e as mensagens de cada validação. Sem banco.
 *
 * Calendário de referência: 2026-12-15 é terça; 2027-03-01 e 2027-03-15 são segundas. */

const TODAY = '2026-12-15';
const NOW = '2026-12-15T13:00:00.000Z';
const ONE_EACH: StepDays = { eap: 1, alcada1: 1, cotacao: 1, alcada2: 1, contrato: 1 };
const ZERO: StepDays = { eap: 0, alcada1: 0, cotacao: 0, alcada2: 0, contrato: 0 };

const stamp = { createdBy: 'u-0', createdAt: NOW, updatedBy: 'u-0', updatedAt: NOW };
const activity = (id: string, name: string, stage: string, orderIndex: number, over: Partial<StandardActivity> = {}): StandardActivity => ({
  id,
  code: '',
  name,
  stage,
  orderIndex,
  active: true,
  ...stamp,
  ...over,
});
const item = (id: string, name: string, over: Partial<SupplyItem> = {}): SupplyItem => ({
  id,
  name,
  kind: 'mat',
  stepDays: { ...INTERNAL_PROFILES.padrao.days },
  supplierDays: 27,
  supplierConfirmed: false,
  source: 'Cadastro do Suprimentos, 10/12/2026',
  active: true,
  orderIndex: 10,
  ...stamp,
  ...over,
});
const service = (
  id: string,
  name: string,
  firstStart?: string,
  lastFinish?: string,
  over: Partial<SupplyServiceInput> = {},
): SupplyServiceInput => ({
  id,
  name,
  blocks: firstStart ? 1 : 0,
  ...(firstStart ? { firstStart, lastFinish: lastFinish ?? firstStart } : {}),
  ...over,
});
const link = (workId: string, serviceName: string, activityId: string | null): ServiceStandardLink => ({
  workId,
  serviceKey: serviceKey(serviceName),
  serviceName,
  activityId,
  updatedBy: 'u-0',
  updatedAt: NOW,
});
const contract = (workId: string, itemId: string, front: string, step: ContractStep): SupplyContract => ({
  id: `c-${workId}-${itemId}-${front}`,
  workId,
  itemId,
  front,
  step,
  responsible: '',
  nextAction: '',
  ...stamp,
});
const work = (workId: string, over: Partial<SupplyWorkInput> = {}): SupplyWorkInput => ({
  workId,
  code: workId.toUpperCase(),
  name: `Obra ${workId}`,
  lobAvailable: true,
  services: [],
  links: [],
  flowLinks: [],
  exclusions: [],
  exceptions: [],
  contracts: [],
  ...over,
});
const exception = (workId: string, activityId: string, itemId: string, mode: 'add' | 'remove'): RecipeException => ({
  workId,
  activityId,
  itemId,
  mode,
  updatedBy: 'u-0',
  updatedAt: NOW,
});

// ─── Regra 10: a conta de trás para frente ──────────────────────────────────────

test('supplyDates (regra 10): de trás para frente em dias úteis, segunda a sexta sem calendário', () => {
  // 1 dia por etapa + 5 do fornecedor = 10 dias úteis = duas semanas antes da segunda 15/03.
  const short = supplyDates('2027-03-15', ONE_EACH, 5);
  assert.equal(short.leadDays, 10);
  assert.equal(short.internalDays, 5);
  assert.equal(short.start, '2027-03-01');
  assert.deepEqual(
    short.milestones.map(m => [m.step, m.from, m.to, m.days]),
    [
      ['eap', '2027-03-01', '2027-03-02', 1],
      ['alcada1', '2027-03-02', '2027-03-03', 1],
      ['cotacao', '2027-03-03', '2027-03-04', 1],
      ['alcada2', '2027-03-04', '2027-03-05', 1],
      // Sexta → segunda: o fim de semana não conta.
      ['contrato', '2027-03-05', '2027-03-08', 1],
    ],
  );
  assert.equal(short.signature, '2027-03-08');

  // Perfil padrão (15/5/15/3/5 = 43) + 27 do fornecedor = 70 dias úteis = 14 semanas.
  const aco = supplyDates('2027-03-15', INTERNAL_PROFILES.padrao.days, 27);
  assert.equal(aco.leadDays, 70);
  assert.equal(aco.start, '2026-12-07');
  assert.deepEqual(
    aco.milestones.map(m => m.to),
    ['2026-12-28', '2027-01-04', '2027-01-25', '2027-01-28', '2027-02-04'],
  );
  assert.equal(aco.signature, '2027-02-04');
});

test('supplyDates (regra 10): feriado e sábado do calendário da obra mudam as datas', () => {
  const holiday: LobCalendar = { weekdays: [1, 2, 3, 4, 5], holidays: ['2027-03-10'] };
  const withHoliday = supplyDates('2027-03-15', ONE_EACH, 5, holiday);
  // 10 dias úteis para trás pulando a quarta 10/03: cai na sexta 26/02.
  assert.equal(withHoliday.start, '2027-02-26');
  assert.equal(withHoliday.signature, '2027-03-05');
  assert.deepEqual(
    withHoliday.milestones.map(m => m.from),
    ['2027-02-26', '2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04'],
  );

  const saturdays: LobCalendar = { weekdays: [1, 2, 3, 4, 5, 6], holidays: [] };
  assert.equal(supplyDates('2027-03-15', ONE_EACH, 5, saturdays).start, '2027-03-03');
  // Tudo zero: começa no próprio dia da necessidade.
  const none = supplyDates('2027-03-15', ZERO, 0);
  assert.equal(none.start, '2027-03-15');
  assert.equal(none.signature, '2027-03-15');
});

// ─── Regra 12: situação ─────────────────────────────────────────────────────────

const milestones = (to: string): SupplyMilestone[] =>
  (['eap', 'alcada1', 'cotacao', 'alcada2', 'contrato'] as const).map(step => ({ step, from: to, to, days: 1 }));

test('supplySituation (regra 12): cada ramo', () => {
  const base = { daysToStart: 200, serviceStarted: false, milestones: milestones('2026-12-20') };
  assert.deepEqual(supplySituation({ ...base, step: 'contratada' }, TODAY), { situation: 'contratada' });
  assert.deepEqual(supplySituation({ ...base, step: 'entregue', serviceStarted: true }, TODAY), { situation: 'contratada' });
  // Etapa interna registrada: o prazo é o fim da faixa daquela etapa.
  assert.deepEqual(supplySituation({ ...base, step: 'cotacao' }, TODAY), { situation: 'andamento', stepDue: '2026-12-20' });
  assert.deepEqual(supplySituation({ ...base, step: 'cotacao', milestones: milestones('2026-12-14') }, TODAY), {
    situation: 'atrasada',
    stepDue: '2026-12-14',
  });
  // No próprio dia ainda não está atrasada.
  assert.equal(supplySituation({ ...base, step: 'eap', milestones: milestones(TODAY) }, TODAY).situation, 'andamento');
  // A etapa interna vale mais que o serviço iniciado.
  assert.equal(supplySituation({ ...base, step: 'contrato', serviceStarted: true }, TODAY).situation, 'andamento');
  assert.deepEqual(supplySituation({ daysToStart: 5, serviceStarted: false, step: 'alcada2' }, TODAY), { situation: 'andamento' });
  // Não iniciada: serviço iniciado fica fora da lista; depois, pelos dias até "começar até".
  assert.deepEqual(supplySituation({ ...base, step: 'nao_iniciada', serviceStarted: true, daysToStart: -10 }, TODAY), {
    situation: 'iniciado',
  });
  const byDays = (daysToStart: number) => supplySituation({ ...base, step: 'nao_iniciada', daysToStart }, TODAY).situation;
  assert.equal(byDays(-1), 'atrasada');
  assert.equal(byDays(0), 'urgente');
  assert.equal(byDays(30), 'urgente');
  assert.equal(byDays(31), 'proximos_90');
  assert.equal(byDays(90), 'proximos_90');
  assert.equal(byDays(91), 'programada');
});

// ─── Regras 8 e 9: contratações da obra e frente ────────────────────────────────

const ESTACAS = activity('ap-estacas', 'Estacas', 'Infraestrutura', 30, { code: 'FUN' });
const BLOCOS = activity('ap-blocos', 'Blocos de fundação', 'Infraestrutura', 40, { code: 'FUN' });
const ESTRUTURA = activity('ap-estrutura', 'Estrutura de concreto', 'Superestrutura', 50, { code: 'EST' });
const ACO = item('in-aco', 'Aço');
const MADEIRITE = item('in-madeirite', 'Madeirite', { orderIndex: 20 });
const FRONT_CATALOG: SupplyCatalog = {
  activities: [ESTACAS, BLOCOS, ESTRUTURA],
  items: [ACO, MADEIRITE],
  recipe: [
    { activityId: ESTACAS.id, itemId: ACO.id },
    { activityId: BLOCOS.id, itemId: ACO.id },
    { activityId: ESTRUTURA.id, itemId: ACO.id },
    { activityId: ESTRUTURA.id, itemId: MADEIRITE.id },
  ],
  overrides: [],
};

test('computeWorkSupplyRows (regras 8 e 9): insumo em duas etapas vira uma contratação por frente', () => {
  const w = work('w1', {
    services: [
      service('s1', 'FUN - Estacas', '2027-03-01', '2027-03-12'),
      service('s2', 'FUN - Blocos de fundação', '2027-02-15', '2027-03-26'),
      service('s3', 'EST - Estrutura de concreto T1', '2027-05-03', '2027-09-30'),
    ],
    links: [
      link('w1', 'FUN - Estacas', ESTACAS.id),
      link('w1', 'FUN - Blocos de fundação', BLOCOS.id),
      link('w1', 'EST - Estrutura de concreto T1', ESTRUTURA.id),
    ],
  });
  const rows = computeWorkSupplyRows(FRONT_CATALOG, w, TODAY);
  const byKey = new Map(rows.map(r => [r.key, r]));
  assert.deepEqual([...byKey.keys()].sort(), ['w1|in-aco|Infraestrutura', 'w1|in-aco|Superestrutura', 'w1|in-madeirite|'].sort());
  // Infraestrutura: as duas atividades da etapa numa contratação; necessidade = primeiro bloco, fim = último.
  const infra = byKey.get(supplyRowKey('w1', ACO.id, 'Infraestrutura'))!;
  assert.deepEqual(
    infra.activities.map(a => a.activityId),
    [ESTACAS.id, BLOCOS.id],
  );
  assert.equal(infra.need, '2027-02-15');
  assert.equal(infra.end, '2027-03-26');
  assert.equal(infra.leadDays, 70);
  assert.equal(infra.hasDate, true);
  assert.equal(byKey.get(supplyRowKey('w1', ACO.id, 'Superestrutura'))!.need, '2027-05-03');
  // Insumo de uma etapa só: frente vazia.
  assert.equal(byKey.get(supplyRowKey('w1', MADEIRITE.id, ''))!.front, '');
});

test('computeWorkSupplyRows: atividade sem bloco fica em "faltam", lead time da obra e contratação registrada', () => {
  const w = work('w1', {
    services: [service('s1', 'Estacas', '2027-03-01'), service('s3', 'Estrutura de concreto')],
    links: [link('w1', 'Estacas', ESTACAS.id), link('w1', 'Estrutura de concreto', ESTRUTURA.id)],
    contracts: [contract('w1', ACO.id, 'Infraestrutura', 'cotacao')],
  });
  const catalog: SupplyCatalog = {
    ...FRONT_CATALOG,
    overrides: [{ itemId: ACO.id, workId: 'w1', supplierDays: 10, source: 'Fornecedor local', updatedBy: 'u-0', updatedAt: NOW }],
  };
  const rows = computeWorkSupplyRows(catalog, w, TODAY);
  const infra = rows.find(r => r.key === 'w1|in-aco|Infraestrutura')!;
  assert.deepEqual(
    infra.missingActivities.map(a => a.activityId),
    [BLOCOS.id],
  );
  assert.equal(infra.supplierDays, 10);
  assert.equal(infra.leadDays, 53);
  assert.equal(infra.leadFromWork, true);
  assert.equal(infra.supplierConfirmed, false);
  assert.equal(infra.source, 'Fornecedor local');
  assert.equal(infra.step, 'cotacao');
  assert.equal(infra.contract?.id, 'c-w1-in-aco-Infraestrutura');
  // Sem bloco nenhum: sem data.
  const madeirite = rows.find(r => r.itemId === MADEIRITE.id)!;
  assert.equal(madeirite.hasDate, false);
  assert.equal(madeirite.situation, 'sem_data');
  assert.equal(madeirite.need, undefined);
});

test('computeWorkSupplyRows: contratada sem data (serviço ainda sem blocos) aparece como contratada, não sem data', () => {
  const w = work('w1', {
    services: [service('s1', 'Estacas', '2027-03-01'), service('s3', 'Estrutura de concreto')],
    links: [link('w1', 'Estacas', ESTACAS.id), link('w1', 'Estrutura de concreto', ESTRUTURA.id)],
    contracts: [contract('w1', MADEIRITE.id, '', 'contratada')],
  });
  const madeirite = computeWorkSupplyRows(FRONT_CATALOG, w, TODAY).find(r => r.itemId === MADEIRITE.id)!;
  assert.equal(madeirite.hasDate, false);
  assert.equal(madeirite.situation, 'contratada');
});

test('computeWorkSupplyRows: obra sem serviço ligado não entra no cronograma (D7); início real marca serviço iniciado', () => {
  assert.deepEqual(computeWorkSupplyRows(FRONT_CATALOG, work('w1', { services: [service('s1', 'Estacas', '2027-03-01')] }), TODAY), []);
  const started = work('w1', {
    services: [service('s1', 'Estacas', '2027-03-01', '2027-03-05', { firstActualStart: '2026-12-10' })],
    links: [link('w1', 'Estacas', ESTACAS.id)],
  });
  const row = computeWorkSupplyRows(FRONT_CATALOG, started, TODAY).find(r => r.itemId === ACO.id && r.front === 'Infraestrutura')!;
  assert.equal(row.serviceStarted, true);
  assert.equal(row.situation, 'iniciado');
  // Necessidade que já passou também conta como iniciado.
  const past = work('w1', { services: [service('s1', 'Estacas', '2026-12-01')], links: [link('w1', 'Estacas', ESTACAS.id)] });
  assert.equal(computeWorkSupplyRows(FRONT_CATALOG, past, TODAY)[0].situation, 'iniciado');
});

// ─── Regra 13: cotar junto ──────────────────────────────────────────────────────

test('computeSupplyRows (regra 13): mesmo insumo, outra obra, "começar até" a até 60 dias; sem iniciado nem contratada', () => {
  const grua = activity('ap-grua', 'Grua', 'Equipamentos', 70);
  const insumo = item('in-grua', 'Grua', { kind: 'eqp', stepDays: { ...ZERO }, supplierDays: 0 });
  const catalog: SupplyCatalog = {
    activities: [grua],
    items: [insumo],
    recipe: [{ activityId: grua.id, itemId: insumo.id }],
    overrides: [],
  };
  // Fluxo interno e fornecedor zerados: "começar até" = a necessidade.
  const obra = (id: string, need: string, over: Partial<SupplyServiceInput> = {}, contracts: SupplyContract[] = []) =>
    work(id, { services: [service(`s-${id}`, 'Grua', need, need, over)], links: [link(id, 'Grua', grua.id)], contracts });
  const works = [
    obra('w1', '2027-03-01'),
    obra('w2', '2027-04-30'), // 60 dias corridos depois de w1: junto
    obra('w3', '2027-05-03'), // 63 de w1 (fora), 3 de w2 (junto)
    obra('w4', '2027-03-02', {}, [contract('w4', insumo.id, '', 'contratada')]),
    obra('w5', '2027-03-03', { firstActualStart: '2026-12-01' }),
    obra('w6', '2027-03-10', {}, [contract('w6', insumo.id, '', 'cotacao')]), // em andamento: conta
  ];
  const rows = computeSupplyRows(catalog, works, TODAY);
  const together = (workId: string) =>
    rows
      .find(r => r.workId === workId)!
      .together.map(t => t.workId)
      .sort();
  assert.deepEqual(together('w1'), ['w2', 'w6']);
  assert.deepEqual(together('w2'), ['w1', 'w3', 'w6']);
  // w3 (03/05) e w6 (10/03): 54 dias. O "junto" não é transitivo: w1 e w3 não se veem.
  assert.deepEqual(together('w3'), ['w2', 'w6']);
  assert.deepEqual(together('w4'), []);
  assert.deepEqual(together('w5'), []);
  assert.deepEqual(together('w6'), ['w1', 'w2', 'w3']);
  assert.equal(rows.find(r => r.workId === 'w4')!.situation, 'contratada');
  assert.equal(rows.find(r => r.workId === 'w5')!.situation, 'iniciado');
  assert.equal(rows.find(r => r.workId === 'w6')!.situation, 'andamento');
  // Ordem da lista: situação (pior primeiro), depois "começar até". w1 começa em 76 dias (próximos 90); w2 e w3
  // passam de 90 (programada).
  assert.deepEqual(
    rows.map(r => [r.workId, r.situation]),
    [
      ['w1', 'proximos_90'],
      ['w2', 'programada'],
      ['w3', 'programada'],
      ['w6', 'andamento'],
      ['w4', 'contratada'],
      ['w5', 'iniciado'],
    ],
  );
  // D8 e regra 12: o filtro padrão tira o iniciado e a mão de obra.
  assert.ok(!filterSupplyRows(rows).some(r => r.situation === 'iniciado'));
  assert.equal(filterSupplyRows(rows, { includeStarted: true }).length, rows.length);
});

// ─── Regras 3 e 4: de-para ──────────────────────────────────────────────────────

const ALVENARIA = activity('ap-alvenaria', 'Alvenaria', 'Vedações', 140, { code: 'ALV' });
const ALV_EXT = activity('ap-alvenaria-externa', 'Alvenaria externa e muros', 'Vedações', 150, { code: 'ALV' });
const CREMALHEIRA = activity('ap-crem', 'Elevador cremalheira', 'Equipamentos', 80, { code: 'EQP' });
const LOUCAS = activity('ap-loucas', 'Louças e metais', 'Esquadrias, louças e marcenaria', 500, { code: 'HID' });
const ANTIGA = activity('ap-antiga', 'Grua antiga', 'Equipamentos', 900, { active: false });
const MACRO = [ESTRUTURA, ALVENARIA, ALV_EXT, CREMALHEIRA, LOUCAS, ANTIGA];

test('suggestStandardActivity (regra 3): nomes do Prevision sem sigla, sem torre e sem acento', () => {
  assert.equal(suggestStandardActivity('EST - Estrutura de concreto', MACRO), ESTRUTURA.id);
  assert.equal(suggestStandardActivity('EQP - Elevador Cremalheira T1', MACRO), CREMALHEIRA.id);
  assert.equal(suggestStandardActivity('HID - Louças e Metais', MACRO), LOUCAS.id);
  assert.equal(suggestStandardActivity('ALV - Alvenaria Torre 2', MACRO), ALVENARIA.id);
  assert.equal(comparableName('EQP - Elevador Cremalheira T1'), 'elevador cremalheira');
  // Palavras em comum: fica a de maior proporção (2 de 3 contra 1 de 2).
  assert.equal(suggestStandardActivity('Alvenaria externa', MACRO), ALV_EXT.id);
  // Menos da metade das palavras: nada.
  assert.equal(suggestStandardActivity('Execução de alvenaria de vedação', MACRO), undefined);
  // Atividade inativa nunca é sugerida; nome vazio, nada.
  assert.equal(suggestStandardActivity('Grua antiga', MACRO), undefined);
  assert.equal(suggestStandardActivity('  ', MACRO), undefined);
  // A ligação igual em outra obra vem primeiro (se a atividade estiver ativa).
  const known = new Map([[serviceKey('Paredes'), ALVENARIA.id]]);
  assert.equal(suggestStandardActivity('Paredes', MACRO, known), ALVENARIA.id);
  assert.equal(suggestStandardActivity('Paredes', MACRO, new Map([[serviceKey('Paredes'), ANTIGA.id]])), undefined);
});

// 15/12/2026: achado nos testes — a torre do fim era cortada mesmo quando o "t" fechava uma palavra ("Kit 2" virava
// "ki"); corrigido com `\b` antes de `(t|torre)` em `comparableName`.
test('comparableName: só corta "T1"/"Torre 2" como palavra própria', () => {
  assert.equal(comparableName('Kit 2'), 'kit 2');
  assert.equal(comparableName('Pintura apt 2'), 'pintura apt 2');
  assert.equal(comparableName('Estrutura T1'), 'estrutura');
});

test('knownLinksByKey: só o nome ligado a uma atividade só, em todas as obras', () => {
  const known = knownLinksByKey([
    link('w1', 'Paredes', ALVENARIA.id),
    link('w2', 'Paredes', ALVENARIA.id),
    link('w1', 'Muros', ALVENARIA.id),
    link('w2', 'Muros', ALV_EXT.id),
    link('w3', 'Limpeza', null),
  ]);
  assert.deepEqual([...known], [[serviceKey('Paredes'), ALVENARIA.id]]);
});

test('resolveServiceStandards (regras 3 e 4): gravado > fluxo (uma atividade só) > sugestão > nenhuma', () => {
  const w = work('w1', {
    services: [
      service('s1', 'Alvenaria', '2027-03-01'),
      service('s2', 'Limpeza de canteiro'),
      service('s3', 'Serviço do fluxo'),
      service('s4', 'Alvenaria externa'),
      service('s5', 'Ligado em inativa com fluxo'),
      service('s6', 'EST - Estrutura de concreto'),
      service('s7', 'Nada parecido'),
      service('s8', 'Fluxo só com inativa'),
      service('s9', 'Paredes'),
    ],
    links: [
      link('w1', 'Alvenaria', ALV_EXT.id),
      link('w1', 'Limpeza de canteiro', null),
      link('w1', 'Ligado em inativa com fluxo', ANTIGA.id),
      link('w1', 'EST - Estrutura de concreto', ANTIGA.id),
    ],
    flowLinks: [
      { serviceKey: serviceKey('Alvenaria'), activityIds: [ALVENARIA.id] },
      { serviceKey: serviceKey('Serviço do fluxo'), activityIds: [CREMALHEIRA.id] },
      { serviceKey: serviceKey('Alvenaria externa'), activityIds: [ALVENARIA.id, ALV_EXT.id] },
      { serviceKey: serviceKey('Ligado em inativa com fluxo'), activityIds: [LOUCAS.id] },
      { serviceKey: serviceKey('Fluxo só com inativa'), activityIds: [ANTIGA.id] },
    ],
  });
  const known = new Map([[serviceKey('Paredes'), ALVENARIA.id]]);
  const resolved = new Map(resolveServiceStandards(w, MACRO, known).map(s => [s.id, s]));
  const pick = (id: string) => {
    const s = resolved.get(id)!;
    return { activityId: s.activityId, outside: s.outside, source: s.source, suggestionId: s.suggestionId };
  };
  // Gravado vence o fluxo.
  assert.deepEqual(pick('s1'), { activityId: ALV_EXT.id, outside: false, source: 'manual', suggestionId: undefined });
  assert.deepEqual(pick('s2'), { activityId: null, outside: true, source: 'manual', suggestionId: undefined });
  assert.deepEqual(pick('s3'), { activityId: CREMALHEIRA.id, outside: false, source: 'fluxo', suggestionId: undefined });
  // Fluxo com duas atividades não decide: fica a sugestão pelo nome, que não conta.
  assert.deepEqual(pick('s4'), { activityId: null, outside: false, source: 'sugestao', suggestionId: ALV_EXT.id });
  // Gravado numa atividade inativa não vale: cai no fluxo, ou na sugestão.
  assert.deepEqual(pick('s5'), { activityId: LOUCAS.id, outside: false, source: 'fluxo', suggestionId: undefined });
  assert.deepEqual(pick('s6'), { activityId: null, outside: false, source: 'sugestao', suggestionId: ESTRUTURA.id });
  assert.deepEqual(pick('s7'), { activityId: null, outside: false, source: 'nenhuma', suggestionId: undefined });
  assert.equal(pick('s8').source, 'nenhuma');
  assert.deepEqual(pick('s9'), { activityId: null, outside: false, source: 'sugestao', suggestionId: ALVENARIA.id });
  assert.equal(resolved.get('s1')!.key, 'alvenaria');
});

// ─── Regra 7: insumos por atividade na obra ─────────────────────────────────────

test('effectiveRecipe (regra 7): receita geral, "não se aplica", exceções da obra e cadastros inativos', () => {
  const a = activity('a', 'A', 'X', 10);
  const b = activity('b', 'B', 'X', 20);
  const c = activity('c', 'C', 'X', 30, { active: false });
  const d = activity('d', 'D', 'Y', 40);
  const e = activity('e', 'E', 'Y', 50);
  const i1 = item('i1', 'Um');
  const i2 = item('i2', 'Dois');
  const i3 = item('i3', 'Três', { active: false });
  const catalog = {
    activities: [a, b, c, d, e],
    items: [i1, i2, i3],
    recipe: [
      { activityId: 'a', itemId: 'i1' },
      { activityId: 'a', itemId: 'i2' },
      { activityId: 'a', itemId: 'i3' },
      { activityId: 'b', itemId: 'i1' },
      { activityId: 'c', itemId: 'i1' },
      { activityId: 'd', itemId: 'i2' },
      { activityId: 'e', itemId: 'i1' },
    ],
  };
  const recipe = effectiveRecipe(catalog, {
    exclusions: ['b'],
    exceptions: [
      exception('w1', 'a', 'i2', 'remove'),
      exception('w1', 'd', 'i1', 'add'),
      exception('w1', 'd', 'i2', 'remove'),
      exception('w1', 'b', 'i2', 'add'), // atividade que não se aplica: ignorada
      exception('w1', 'a', 'i3', 'add'), // insumo inativo: ignorado
      exception('w1', 'e', 'i1', 'remove'), // o único insumo sai: a atividade some
    ],
  });
  assert.deepEqual([...recipe].map(([id, set]) => [id, [...set].sort()]).sort(), [
    ['a', ['i1']],
    ['d', ['i1']],
  ]);
  // Sem exceções nem exclusões: só tira os inativos.
  assert.deepEqual([...effectiveRecipe(catalog, { exclusions: [], exceptions: [] }).keys()].sort(), ['a', 'b', 'd', 'e']);
});

// ─── D6: aviso da Linha de Balanço ──────────────────────────────────────────────

test('workStandardStatus (D6): faltam sem serviço e sem blocos, "não se aplica" à parte, contagem do de-para', () => {
  const a = activity('a', 'Contenção', 'Infra', 10, { code: 'CON' });
  const b = activity('b', 'Escavação', 'Infra', 20, { code: 'ESC' });
  const c = activity('c', 'Estacas', 'Infra', 30, { code: 'FUN' });
  const d = activity('d', 'Inativa', 'Infra', 40, { active: false });
  const e = activity('e', 'Grua', 'Equipamentos', 50, { code: 'EQP' });
  const i1 = item('i1', 'Tirantes', { orderIndex: 20 });
  const i2 = item('i2', 'Aço', { orderIndex: 10 });
  const i3 = item('i3', 'Concreto', { orderIndex: 30 });
  const catalog: SupplyCatalog = {
    activities: [e, d, c, b, a],
    items: [i1, i2, i3],
    recipe: [
      { activityId: 'a', itemId: 'i1' },
      { activityId: 'b', itemId: 'i3' },
      { activityId: 'b', itemId: 'i1' },
      { activityId: 'b', itemId: 'i2' },
    ],
    overrides: [],
  };
  const w = work('w1', {
    services: [
      service('s1', 'Contenção', '2027-01-04'),
      service('s2', 'Escavação'),
      service('s3', 'Limpeza'),
      service('s4', 'Sem nome parecido'),
    ],
    links: [link('w1', 'Contenção', 'a'), link('w1', 'Escavação', 'b'), link('w1', 'Limpeza', null)],
    exclusions: ['e'],
  });
  const status = workStandardStatus(catalog, w);
  assert.deepEqual(
    status.missing.map(m => [m.activityId, m.reason, m.items.map(i => i.itemId)]),
    [
      ['b', 'sem_blocos', ['i2', 'i1', 'i3']],
      ['c', 'sem_servico', []],
    ],
  );
  assert.deepEqual(status.excluded, [{ activityId: 'e', code: 'EQP', name: 'Grua', stage: 'Equipamentos' }]);
  assert.equal(status.inSchedule, true);
  assert.equal(status.totalServices, 4);
  assert.equal(status.mappedServices, 2);
  assert.equal(status.outsideServices, 1);
  assert.equal(status.unmappedServices, 1);
  assert.equal(status.calendarMissing, true);
  assert.equal(workStandardStatus(catalog, { ...w, calendar: { weekdays: [1, 2, 3, 4, 5], holidays: [] } }).calendarMissing, false);
  // Sem ligação nenhuma: fora do cronograma, todas as ativas faltam por "sem serviço".
  const empty = workStandardStatus(catalog, work('w2', { services: [service('s1', 'Contenção', '2027-01-04')] }));
  assert.equal(empty.inSchedule, false);
  assert.deepEqual(
    empty.missing.map(m => m.reason),
    ['sem_servico', 'sem_servico', 'sem_servico', 'sem_servico'],
  );
});

test('orphanContracts: registro de etapa que não casa com contratação nenhuma', () => {
  const w = work('w1', {
    services: [service('s1', 'Estacas', '2027-03-01')],
    links: [link('w1', 'Estacas', ESTACAS.id)],
    contracts: [contract('w1', ACO.id, 'Infraestrutura', 'eap'), contract('w1', MADEIRITE.id, 'Infraestrutura', 'cotacao')],
  });
  const rows = computeSupplyRows(FRONT_CATALOG, [w], TODAY);
  assert.deepEqual(
    orphanContracts(rows, [w]).map(c => c.itemId),
    [MADEIRITE.id],
  );
});

test('summarizeServiceBlocks, stagesInOrder e internalProfileOf', () => {
  const summary = summarizeServiceBlocks(
    [
      { id: 's1', name: 'A' },
      { id: 's2', name: 'B' },
    ],
    [
      { serviceId: 's1', start: '2027-03-08', durationDays: 5 },
      { serviceId: 's1', start: '2027-03-01', durationDays: 2, actualStart: '2027-03-02' },
      { serviceId: 's1', start: '2027-03-15', durationDays: 0 },
    ],
  );
  assert.deepEqual(summary, [
    { id: 's1', name: 'A', blocks: 3, firstStart: '2027-03-01', lastFinish: '2027-03-15', firstActualStart: '2027-03-02' },
    { id: 's2', name: 'B', blocks: 0 },
  ]);
  assert.deepEqual(stagesInOrder([ESTRUTURA, BLOCOS, ESTACAS, ALVENARIA]), ['Infraestrutura', 'Superestrutura', 'Vedações']);
  assert.equal(internalProfileOf(INTERNAL_PROFILES.padrao.days), 'padrao');
  assert.equal(internalProfileOf(INTERNAL_PROFILES.critico.days), 'critico');
  assert.equal(internalProfileOf(ONE_EACH), 'personalizado');
});

// ─── Validações (as mensagens que a tela mostra) ────────────────────────────────

const throwsMessage = (fn: () => unknown, message: string) => assert.throws(fn, { message });

test('normalizeStandardActivityInput: limpa, põe a sigla em maiúscula e recusa com a mensagem certa', () => {
  assert.deepEqual(normalizeStandardActivityInput({ code: ' est ', name: '  Estrutura   de concreto ', stage: 'Superestrutura' }), {
    code: 'EST',
    name: 'Estrutura de concreto',
    stage: 'Superestrutura',
    active: true,
  });
  assert.equal(normalizeStandardActivityInput({ name: 'A', stage: 'B', active: false }).active, false);
  throwsMessage(() => normalizeStandardActivityInput(null), 'Informe o nome da atividade.');
  throwsMessage(() => normalizeStandardActivityInput({ name: 'x'.repeat(121), stage: 'B' }), 'O nome passa de 120 caracteres.');
  throwsMessage(() => normalizeStandardActivityInput({ name: 'A', code: 'ABCDEFGHIJKLM', stage: 'B' }), 'A sigla passa de 12 caracteres.');
  throwsMessage(() => normalizeStandardActivityInput({ name: 'A', stage: ' ' }), 'Informe a etapa da obra.');
  throwsMessage(() => normalizeStandardActivityInput({ name: 'A', stage: 'x'.repeat(81) }), 'A etapa passa de 80 caracteres.');
  throwsMessage(() => normalizeStandardActivityInput({ name: 'A', stage: 'B', active: 'sim' }), 'Marcação de ativa inválida.');
});

test('normalizeSupplyItemInput: dias inteiros de 0 a 999 em cada etapa e no fornecedor', () => {
  const ok = { name: ' Grua ', kind: 'eqp', stepDays: INTERNAL_PROFILES.critico.days, supplierDays: 203, source: ' Giovanna ' };
  assert.deepEqual(normalizeSupplyItemInput(ok), {
    name: 'Grua',
    kind: 'eqp',
    stepDays: { eap: 20, alcada1: 7, cotacao: 25, alcada2: 5, contrato: 7 },
    supplierDays: 203,
    supplierConfirmed: false,
    source: 'Giovanna',
    active: true,
  });
  throwsMessage(() => normalizeSupplyItemInput({ ...ok, name: '' }), 'Informe o nome do insumo.');
  throwsMessage(() => normalizeSupplyItemInput({ ...ok, name: 'x'.repeat(121) }), 'O nome passa de 120 caracteres.');
  throwsMessage(() => normalizeSupplyItemInput({ ...ok, kind: 'sst' }), 'Escolha o tipo: material, equipamento ou mão de obra.');
  throwsMessage(() => normalizeSupplyItemInput({ ...ok, stepDays: { ...ok.stepDays, eap: -1 } }), 'EAP: de 0 a 999 dias úteis.');
  throwsMessage(() => normalizeSupplyItemInput({ ...ok, stepDays: { ...ok.stepDays, alcada1: 1.5 } }), '1ª alçada: de 0 a 999 dias úteis.');
  throwsMessage(() => normalizeSupplyItemInput({ ...ok, stepDays: { ...ok.stepDays, cotacao: 1000 } }), 'Cotação: de 0 a 999 dias úteis.');
  throwsMessage(() => normalizeSupplyItemInput({ ...ok, stepDays: { ...ok.stepDays, alcada2: '3' } }), '2ª alçada: de 0 a 999 dias úteis.');
  throwsMessage(
    () => normalizeSupplyItemInput({ ...ok, stepDays: { eap: 1, alcada1: 1, cotacao: 1, alcada2: 1 } }),
    'Contrato: de 0 a 999 dias úteis.',
  );
  throwsMessage(() => normalizeSupplyItemInput({ ...ok, supplierDays: null }), 'Fornecedor: de 0 a 999 dias úteis.');
  throwsMessage(() => normalizeSupplyItemInput({ ...ok, source: 'x'.repeat(301) }), 'A fonte passa de 300 caracteres.');
  throwsMessage(() => normalizeSupplyItemInput({ ...ok, supplierConfirmed: 1 }), 'Marcação de confirmado inválida.');
  throwsMessage(() => normalizeSupplyItemInput({ ...ok, active: 'não' }), 'Marcação de ativo inválida.');
});

test('normalizeOverrideCommand, normalizeRecipeCommand e normalizeRecipeExceptionCommand', () => {
  assert.deepEqual(normalizeOverrideCommand({ itemId: 'i', workId: 'w', supplierDays: null }), {
    itemId: 'i',
    workId: 'w',
    supplierDays: null,
    source: '',
  });
  throwsMessage(() => normalizeOverrideCommand({ workId: 'w', supplierDays: 1 }), 'Informe o insumo.');
  throwsMessage(() => normalizeOverrideCommand({ itemId: 'i', supplierDays: 1 }), 'Informe a obra.');
  throwsMessage(() => normalizeOverrideCommand({ itemId: 'i', workId: 'w' }), 'Fornecedor: de 0 a 999 dias úteis.');
  throwsMessage(
    () => normalizeOverrideCommand({ itemId: 'i', workId: 'w', supplierDays: 1, source: 'x'.repeat(301) }),
    'A fonte passa de 300 caracteres.',
  );

  assert.deepEqual(normalizeRecipeCommand({ activityId: 'a', itemIds: ['i1', 'i2', 'i1'] }), { activityId: 'a', itemIds: ['i1', 'i2'] });
  assert.deepEqual(normalizeRecipeCommand({ activityId: 'a', itemIds: [] }).itemIds, []);
  throwsMessage(() => normalizeRecipeCommand({ itemIds: [] }), 'Informe a atividade.');
  throwsMessage(() => normalizeRecipeCommand({ activityId: 'a' }), 'Lista de insumos inválida.');
  throwsMessage(() => normalizeRecipeCommand({ activityId: 'a', itemIds: ['i1', ''] }), 'Insumo inválido.');

  assert.deepEqual(normalizeRecipeExceptionCommand({ workId: 'w', activityId: 'a', itemId: 'i', mode: null }).mode, null);
  throwsMessage(
    () => normalizeRecipeExceptionCommand({ workId: 'w', activityId: 'a', itemId: 'i', mode: 'troca' }),
    'Exceção inválida: acrescentar ou tirar.',
  );
  throwsMessage(() => normalizeRecipeExceptionCommand({ activityId: 'a', itemId: 'i', mode: 'add' }), 'Informe a obra.');
  throwsMessage(() => normalizeRecipeExceptionCommand({ workId: 'w', itemId: 'i', mode: 'add' }), 'Informe a atividade.');
  throwsMessage(() => normalizeRecipeExceptionCommand({ workId: 'w', activityId: 'a', mode: 'remove' }), 'Informe o insumo.');
});

test('normalizeServiceStandardsCommand e normalizeExclusionCommand', () => {
  assert.deepEqual(
    normalizeServiceStandardsCommand({
      workId: 'w',
      links: [
        { serviceName: ' EST - Estrutura ', activityId: 'a' },
        { serviceName: 'est - estrutura', activityId: 'b' }, // mesmo serviço: vale o primeiro
        { serviceName: 'Limpeza', activityId: null },
        { serviceName: 'Paredes' },
      ],
    }),
    {
      workId: 'w',
      links: [
        { serviceName: 'EST - Estrutura', activityId: 'a' },
        { serviceName: 'Limpeza', activityId: null },
        { serviceName: 'Paredes', activityId: undefined },
      ],
    },
  );
  throwsMessage(() => normalizeServiceStandardsCommand({ links: [{ serviceName: 'A' }] }), 'Informe a obra.');
  throwsMessage(() => normalizeServiceStandardsCommand({ workId: 'w', links: [] }), 'Informe ao menos um serviço.');
  throwsMessage(() => normalizeServiceStandardsCommand({ workId: 'w', links: [{ serviceName: ' ' }] }), 'Serviço sem nome.');
  throwsMessage(
    () => normalizeServiceStandardsCommand({ workId: 'w', links: [{ serviceName: 'A', activityId: 3 }] }),
    'Atividade inválida.',
  );

  assert.deepEqual(normalizeExclusionCommand({ workId: 'w', activityId: 'a', excluded: true }), {
    workId: 'w',
    activityId: 'a',
    excluded: true,
  });
  throwsMessage(() => normalizeExclusionCommand({ workId: 'w', activityId: 'a' }), 'Marcação inválida.');
  throwsMessage(() => normalizeExclusionCommand({ activityId: 'a', excluded: false }), 'Informe a obra.');
  throwsMessage(() => normalizeExclusionCommand({ workId: 'w', excluded: false }), 'Informe a atividade.');
});

test('normalizeContractCommand e isEmptyContract (regra 11)', () => {
  const ok = {
    workId: 'w',
    itemId: 'i',
    front: ' Superestrutura ',
    step: 'cotacao',
    responsible: ' Suprimentos ',
    nextAction: 'Cotar',
    nextActionOn: '2026-12-20',
  };
  assert.deepEqual(normalizeContractCommand(ok), {
    workId: 'w',
    itemId: 'i',
    front: 'Superestrutura',
    step: 'cotacao',
    responsible: 'Suprimentos',
    nextAction: 'Cotar',
    nextActionOn: '2026-12-20',
  });
  assert.equal(normalizeContractCommand({ ...ok, nextActionOn: '' }).nextActionOn, null);
  assert.equal(normalizeContractCommand({ ...ok, front: undefined }).front, '');
  throwsMessage(() => normalizeContractCommand({ ...ok, step: 'pedido' }), 'Etapa inválida.');
  throwsMessage(() => normalizeContractCommand({ ...ok, responsible: 'x'.repeat(81) }), 'O responsável passa de 80 caracteres.');
  throwsMessage(() => normalizeContractCommand({ ...ok, nextAction: 'x'.repeat(301) }), 'A próxima ação passa de 300 caracteres.');
  throwsMessage(() => normalizeContractCommand({ ...ok, nextActionOn: '2026-02-30' }), 'Data da próxima ação inválida.');
  throwsMessage(() => normalizeContractCommand({ ...ok, nextActionOn: '20/12/2026' }), 'Data da próxima ação inválida.');
  throwsMessage(() => normalizeContractCommand({ ...ok, front: 'x'.repeat(81) }), 'Frente inválida.');
  throwsMessage(() => normalizeContractCommand({ ...ok, workId: '' }), 'Informe a obra.');
  throwsMessage(() => normalizeContractCommand({ ...ok, itemId: undefined }), 'Informe o insumo.');

  assert.equal(isEmptyContract({ step: 'nao_iniciada', responsible: '', nextAction: '', nextActionOn: null }), true);
  assert.equal(isEmptyContract({ step: 'nao_iniciada', responsible: 'Custos', nextAction: '', nextActionOn: null }), false);
  assert.equal(isEmptyContract({ step: 'nao_iniciada', responsible: '', nextAction: '', nextActionOn: '2026-12-20' }), false);
  assert.equal(isEmptyContract({ step: 'eap', responsible: '', nextAction: '', nextActionOn: null }), false);
});
