import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWorkSupplyRows,
  resolveServiceStandards,
  workStandardStatus,
  type RecipeException,
  type StandardActivity,
  type SupplyCatalog,
  type SupplyItem,
  type SupplyKind,
  type SupplyWorkInput,
} from '../src/domain/supply';
import {
  activityGroups,
  activityItemLines,
  addableItems,
  exceptionCommand,
  inlineName,
  missingByStage,
  missingItemChips,
  NO_LINK,
  OUTSIDE,
  serviceStandard,
  showStandardsWarning,
  standardsCommand,
  undatedRows,
  warningSummary,
  type SupplyWorkData,
} from '../src/modules/longo-prazo/lob/supply-standards-model';

/** O cronograma de suprimentos na Linha de Balanço (15/12/2026): o aviso do macrofluxo padrão, a aba Suprimentos do
 * painel do bloco e as opções do campo "Atividade padrão" do editor de fluxo. A obra do exemplo tem Estrutura e
 * Alvenaria com blocos, Emboço ligado sem blocos, um serviço fora do padrão, um sem ligação e um só com sugestão; o
 * macrofluxo tem também Grua, Elevador cremalheira e Pintura final, que a obra não tem. Sem calendário. */

const TODAY = '2026-12-15';
const STAMP = { createdBy: 'u1', createdAt: '2026-12-15T10:00:00Z', updatedBy: 'u1', updatedAt: '2026-12-15T10:00:00Z' };
const activity = (id: string, code: string, name: string, stage: string, orderIndex: number, active = true): StandardActivity => ({
  ...STAMP,
  id,
  code,
  name,
  stage,
  orderIndex,
  active,
});
const item = (id: string, name: string, kind: SupplyKind, orderIndex: number, active = true): SupplyItem => ({
  ...STAMP,
  id,
  name,
  kind,
  stepDays: { eap: 15, alcada1: 5, cotacao: 15, alcada2: 3, contrato: 5 },
  supplierDays: 20,
  supplierConfirmed: false,
  source: 'Planilha de 15/12/2026',
  active,
  orderIndex,
});

const catalog: SupplyCatalog = {
  activities: [
    activity('a-grua', 'EQP', 'Grua', 'Equipamentos', 1),
    activity('a-crem', 'EQP', 'Elevador cremalheira', 'Equipamentos', 2),
    activity('a-est', 'EST', 'Estrutura de concreto', 'Estrutura', 3),
    activity('a-alv', 'ALV', 'Alvenaria', 'Vedação', 4),
    activity('a-emb', 'EMB', 'Emboço interno', 'Vedação', 5),
    activity('a-pin', 'PIN', 'Pintura final', 'Acabamentos finais', 6),
    activity('a-old', 'OLD', 'Atividade antiga', 'Estrutura', 7, false),
  ],
  items: [
    item('i-grua', 'Grua', 'eqp', 1),
    item('i-crem', 'Elevador cremalheira', 'eqp', 2),
    item('i-aco', 'Aço', 'mat', 3),
    item('i-bloco', 'Bloco cerâmico', 'mat', 4),
    item('i-arg', 'Argamassa estabilizada', 'mat', 5),
    item('i-tinta', 'Tinta', 'mat', 6),
    item('i-mo', 'Mão de obra de pintura', 'mo', 7),
    item('i-off', 'Insumo inativo', 'mat', 8, false),
  ],
  recipe: [
    { activityId: 'a-grua', itemId: 'i-grua' },
    { activityId: 'a-crem', itemId: 'i-crem' },
    { activityId: 'a-est', itemId: 'i-aco' },
    { activityId: 'a-alv', itemId: 'i-bloco' },
    { activityId: 'a-alv', itemId: 'i-arg' },
    { activityId: 'a-alv', itemId: 'i-off' },
    { activityId: 'a-emb', itemId: 'i-arg' },
    { activityId: 'a-pin', itemId: 'i-tinta' },
    { activityId: 'a-pin', itemId: 'i-mo' },
  ],
  overrides: [],
};

const link = (serviceName: string, activityId: string | null) => ({
  workId: 'w1',
  serviceKey: serviceName.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(),
  serviceName,
  activityId,
  updatedBy: 'u1',
  updatedAt: STAMP.updatedAt,
});

function work(over: Partial<SupplyWorkInput> = {}): SupplyWorkInput {
  return {
    workId: 'w1',
    code: 'BIO',
    name: 'Bioma',
    lobAvailable: true,
    services: [
      { id: 's1', name: 'Estrutura', blocks: 3, firstStart: '2027-03-01', lastFinish: '2027-05-28' },
      { id: 's2', name: 'Alvenaria', blocks: 3, firstStart: '2027-04-05', lastFinish: '2027-06-30' },
      { id: 's3', name: 'Emboço Interno', blocks: 0 },
      { id: 's4', name: 'Limpeza da obra', blocks: 2, firstStart: '2027-08-02', lastFinish: '2027-08-20' },
      { id: 's6', name: 'Muro', blocks: 1, firstStart: '2027-02-01', lastFinish: '2027-02-12' },
      { id: 's7', name: 'ALV - Alvenaria T2', blocks: 1, firstStart: '2027-05-03', lastFinish: '2027-05-21' },
    ],
    links: [link('Estrutura', 'a-est'), link('Emboço Interno', 'a-emb'), link('Muro', null)],
    flowLinks: [{ serviceKey: 'alvenaria', activityIds: ['a-alv'] }],
    exclusions: [],
    exceptions: [],
    contracts: [],
    ...over,
  };
}

function data(over: Partial<SupplyWorkInput> = {}): SupplyWorkData {
  const input = work(over);
  return {
    available: true,
    today: TODAY,
    catalog,
    work: { workId: input.workId, code: input.code, name: input.name, lobAvailable: true, status: workStandardStatus(catalog, input) },
    services: resolveServiceStandards(input, catalog.activities),
    exceptions: input.exceptions,
    rows: computeWorkSupplyRows(catalog, input, TODAY),
    canEditWork: true,
    canEdit: false,
  };
}

test('inlineName põe o nome no meio da frase sem estragar sigla', () => {
  assert.equal(inlineName('Grua'), 'grua');
  assert.equal(inlineName('Elevador cremalheira'), 'elevador cremalheira');
  assert.equal(inlineName('PVC'), 'PVC');
  assert.equal(inlineName('EAP da obra'), 'EAP da obra');
  assert.equal(inlineName('aço'), 'aço');
});

test('aviso: aparece só para obra do cronograma com algo a resolver', () => {
  const d = data();
  assert.equal(showStandardsWarning(d.work.status), true);
  // Obra sem nenhum serviço ligado não está no cronograma (D7): sem aviso, mesmo faltando tudo.
  const out = data({ links: [], flowLinks: [] });
  assert.equal(out.work.status.inSchedule, false);
  assert.equal(showStandardsWarning(out.work.status), false);
  // Só o calendário faltando já basta.
  assert.equal(showStandardsWarning({ ...d.work.status, missing: [], unmappedServices: 0, calendarMissing: true }), true);
  assert.equal(showStandardsWarning({ ...d.work.status, missing: [], unmappedServices: 0, calendarMissing: false }), false);
});

test('aviso fechado: atividades que faltam, compras sem data (equipamento primeiro, sem mão de obra), sem ligação e calendário', () => {
  const d = data();
  assert.deepEqual(
    d.work.status.missing.map(m => [m.activityId, m.reason]),
    [
      ['a-grua', 'sem_servico'],
      ['a-crem', 'sem_servico'],
      ['a-emb', 'sem_blocos'],
      ['a-pin', 'sem_servico'],
    ],
  );
  // A argamassa tem data pela Alvenaria; a mão de obra fica fora da conta do aviso (D8).
  assert.deepEqual(
    undatedRows(d.rows, catalog).map(r => r.itemId),
    ['i-grua', 'i-crem', 'i-tinta'],
  );
  assert.equal(
    warningSummary(d),
    'Faltam 4 atividades do macrofluxo padrão nesta Linha de Balanço · 3 compras sem data (grua, elevador cremalheira, tinta) · 2 serviços sem ligação · obra sem calendário cadastrado',
  );
  assert.match(warningSummary(d, 2), /3 compras sem data \(grua, elevador cremalheira, …\)/);
});

test('aviso fechado no singular e sem atividade faltando', () => {
  const one = data({ exclusions: ['a-crem', 'a-emb', 'a-pin'] });
  assert.equal(
    warningSummary({ ...one, work: { ...one.work, status: { ...one.work.status, unmappedServices: 0, calendarMissing: false } } }),
    'Falta 1 atividade do macrofluxo padrão nesta Linha de Balanço · 1 compra sem data (grua)',
  );
  const none = data({ exclusions: ['a-grua', 'a-crem', 'a-emb', 'a-pin'] });
  assert.equal(none.work.status.missing.length, 0);
  assert.equal(warningSummary(none), '2 serviços sem ligação ao macrofluxo padrão · obra sem calendário cadastrado');
  assert.equal(
    warningSummary({ ...none, work: { ...none.work, status: { ...none.work.status, unmappedServices: 0 } } }),
    'Obra sem calendário cadastrado',
  );
});

test('aviso aberto: por etapa na ordem do macrofluxo; insumo com data por outra atividade não fica em destaque', () => {
  const d = data();
  const groups = missingByStage(d.work.status, catalog.activities);
  assert.deepEqual(
    groups.map(g => [g.stage, g.activities.map(a => a.activityId)]),
    [
      ['Equipamentos', ['a-grua', 'a-crem']],
      ['Vedação', ['a-emb']],
      ['Acabamentos finais', ['a-pin']],
    ],
  );
  const grua = d.work.status.missing.find(m => m.activityId === 'a-grua')!;
  assert.deepEqual(missingItemChips(grua, d.rows), [{ itemId: 'i-grua', itemName: 'Grua', kind: 'eqp', undated: true }]);
  const emb = d.work.status.missing.find(m => m.activityId === 'a-emb')!;
  assert.deepEqual(
    missingItemChips(emb, d.rows).map(c => [c.itemId, c.undated]),
    [['i-arg', false]],
  );
  const pin = d.work.status.missing.find(m => m.activityId === 'a-pin')!;
  assert.deepEqual(
    missingItemChips(pin, d.rows).map(c => [c.itemId, c.kind, c.undated]),
    [
      ['i-tinta', 'mat', true],
      ['i-mo', 'mo', true],
    ],
  );
  // "Não se aplica": sai do aviso e vai para a lista de baixo.
  const excluded = data({ exclusions: ['a-grua'] });
  assert.ok(!excluded.work.status.missing.some(m => m.activityId === 'a-grua'));
  assert.deepEqual(
    excluded.work.status.excluded.map(e => e.activityId),
    ['a-grua'],
  );
});

test('campo "Atividade padrão": ativas por etapa, na ordem; a escolhida que ficou inativa ou saiu aparece à parte', () => {
  const { groups, orphan } = activityGroups(catalog.activities);
  assert.deepEqual(
    groups.map(g => [g.stage, g.options.map(o => o.label)]),
    [
      ['Equipamentos', ['EQP · Grua', 'EQP · Elevador cremalheira']],
      ['Estrutura', ['EST · Estrutura de concreto']],
      ['Vedação', ['ALV · Alvenaria', 'EMB · Emboço interno']],
      ['Acabamentos finais', ['PIN · Pintura final']],
    ],
  );
  assert.equal(orphan, undefined);
  assert.equal(activityGroups(catalog.activities, 'a-est').orphan, undefined);
  assert.deepEqual(activityGroups(catalog.activities, 'a-old').orphan, { id: 'a-old', label: 'OLD · Atividade antiga (inativa)' });
  assert.deepEqual(activityGroups(catalog.activities, 'sumiu').orphan, { id: 'sumiu', label: 'Atividade que saiu do cadastro' });
});

test('painel do bloco: a ligação do serviço e de onde ela vem', () => {
  const d = data();
  const est = serviceStandard(d, { id: 's1', name: 'Estrutura' });
  assert.equal(est.value, 'a-est');
  assert.equal(est.sourceLabel, 'Ligado na obra');
  assert.equal(est.activity?.id, 'a-est');
  const alv = serviceStandard(d, { id: 's2', name: 'Alvenaria' });
  assert.equal(alv.value, 'a-alv');
  assert.equal(alv.sourceLabel, 'Pelo fluxo lançado');
  const muro = serviceStandard(d, { id: 's6', name: 'Muro' });
  assert.equal(muro.value, OUTSIDE);
  assert.equal(muro.sourceLabel, 'Fora do padrão');
  assert.equal(muro.activity, undefined);
  const limpeza = serviceStandard(d, { id: 's4', name: 'Limpeza da obra' });
  assert.equal(limpeza.value, NO_LINK);
  assert.equal(limpeza.sourceLabel, 'Sem ligação');
  // A sugestão não vale até confirmar (regra 3).
  const sugerido = serviceStandard(d, { id: 's7', name: 'ALV - Alvenaria T2' });
  assert.equal(sugerido.value, NO_LINK);
  assert.equal(sugerido.sourceLabel, 'Sugestão, a confirmar');
  assert.equal(sugerido.suggestion?.id, 'a-alv');
  assert.equal(sugerido.activity, undefined);
  // Serviço relido com outro id (a obra mudou desde a leitura): acha pelo nome.
  assert.equal(serviceStandard(d, { id: 'novo', name: '  estrutura ' }).value, 'a-est');
  // Atividade marcada como "não se aplica".
  assert.equal(serviceStandard(data({ exclusions: ['a-est'] }), { id: 's1', name: 'Estrutura' }).excluded, true);
});

test('painel do bloco: comando do de-para para ligar, fora do padrão e sem ligação (campo ausente no JSON)', () => {
  assert.deepEqual(standardsCommand('w1', 'Estrutura', 'a-est'), {
    workId: 'w1',
    links: [{ serviceName: 'Estrutura', activityId: 'a-est' }],
  });
  assert.deepEqual(standardsCommand('w1', 'Muro', OUTSIDE), { workId: 'w1', links: [{ serviceName: 'Muro', activityId: null }] });
  const none = standardsCommand('w1', 'Estrutura', NO_LINK);
  assert.equal(none.links[0].activityId, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(none)), { workId: 'w1', links: [{ serviceName: 'Estrutura' }] });
  assert.deepEqual(exceptionCommand('w1', 'a-alv', 'i-aco', 'add'), { workId: 'w1', activityId: 'a-alv', itemId: 'i-aco', mode: 'add' });
  assert.equal(exceptionCommand('w1', 'a-alv', 'i-aco', null).mode, null);
});

test('painel do bloco: insumos da atividade nesta obra, com as exceções e a contratação de cada um', () => {
  const exceptions: RecipeException[] = [
    { workId: 'w1', activityId: 'a-alv', itemId: 'i-arg', mode: 'remove', updatedBy: 'u1', updatedAt: STAMP.updatedAt },
    { workId: 'w1', activityId: 'a-alv', itemId: 'i-tinta', mode: 'add', updatedBy: 'u1', updatedAt: STAMP.updatedAt },
    // Exceção de outra atividade não entra.
    { workId: 'w1', activityId: 'a-est', itemId: 'i-bloco', mode: 'add', updatedBy: 'u1', updatedAt: STAMP.updatedAt },
  ];
  const d = data({ exceptions });
  const lines = activityItemLines(d, 'a-alv', 's2');
  // O inativo fica de fora; ordem do cadastro.
  assert.deepEqual(
    lines.map(l => [l.itemId, l.mode]),
    [
      ['i-bloco', 'recipe'],
      ['i-arg', 'removed'],
      ['i-tinta', 'added'],
    ],
  );
  const bloco = lines[0].row!;
  assert.equal(bloco.hasDate, true);
  assert.ok(bloco.activities.some(a => a.services.some(s => s.serviceId === 's2')));
  assert.equal(bloco.step, 'nao_iniciada');
  assert.equal(lines[1].row, undefined);
  // A tinta passa a estar em duas etapas: a contratação desta frente é a da Vedação, com a data da Alvenaria.
  assert.equal(lines[2].row?.front, 'Vedação');
  assert.equal(lines[2].row?.hasDate, true);
  // Serviço sem bloco: a contratação da atividade, sem data.
  const emb = activityItemLines(d, 'a-emb', 's3');
  assert.deepEqual(
    emb.map(l => [l.itemId, l.row?.hasDate]),
    [['i-arg', false]],
  );
  // O que dá para acrescentar só aqui: os ativos que a atividade não leva, equipamento primeiro.
  assert.deepEqual(
    addableItems(catalog, lines).map(i => i.id),
    ['i-crem', 'i-grua', 'i-aco', 'i-mo'],
  );
});
