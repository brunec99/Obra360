import test from 'node:test';
import assert from 'node:assert/strict';
import type { StandardActivity, SupplyCatalog, SupplyItem, SupplyItemOverride } from '../src/domain/supply';
import {
  activeRecipeCount,
  EMPTY_ITEM_FORM,
  formInternalDays,
  formTotal,
  groupItemsByKind,
  isItemDirty,
  itemFormOf,
  itemOverrides,
  itemTotal,
  itemUsage,
  linkableItems,
  parseItemForm,
  parseOverrideForm,
  pickActivity,
  profileLabel,
  profilesExplanation,
  recipeCountLabel,
  recipeItemIds,
  recipeItemsOf,
  recipeWith,
  recipeWithout,
  stepsBreakdown,
  withProfile,
  withStep,
  workdaysShort,
  workdaysText,
  worksWithoutOverride,
} from '../src/modules/configuracoes/supply-settings-model';

// Configurações › Suprimentos (cronograma de suprimentos, 15/12/2026, Telas 2 e 3 do modelo aprovado, regras 5 a 7).

const stamp = { createdBy: 'u1', createdAt: '2026-12-15T10:00:00.000Z', updatedBy: 'u1', updatedAt: '2026-12-15T10:00:00.000Z' };
const PADRAO = { eap: 15, alcada1: 5, cotacao: 15, alcada2: 3, contrato: 5 };
const CRITICO = { eap: 20, alcada1: 7, cotacao: 25, alcada2: 5, contrato: 7 };
const item = (id: string, over: Partial<SupplyItem> = {}): SupplyItem => ({
  id,
  name: id,
  kind: 'mat',
  stepDays: PADRAO,
  supplierDays: 27,
  supplierConfirmed: false,
  source: 'Cadastro de 10/12',
  active: true,
  orderIndex: 10,
  ...stamp,
  ...over,
});
const act = (id: string, orderIndex: number, over: Partial<StandardActivity> = {}): StandardActivity => ({
  id,
  code: 'X',
  name: id,
  stage: 'Etapa',
  orderIndex,
  active: true,
  ...stamp,
  ...over,
});

const ITEMS = [
  item('grua', { name: 'Grua', kind: 'eqp', stepDays: CRITICO, supplierDays: 203 }),
  item('balancim', { name: 'Balancim de fachada', kind: 'eqp', supplierDays: 86 }),
  item('esq', { name: 'Esquadrias de alumínio', stepDays: CRITICO, supplierDays: 216 }),
  item('aco', { name: 'Aço' }),
  item('conc', { name: 'Concreto usinado' }),
  item('madeira', { name: 'Madeira', supplierDays: 0, active: false }),
  item('moest', { name: 'Mão de obra de estrutura', kind: 'mo', supplierDays: 21 }),
];
const ACTIVITIES = [
  act('contencao', 10, { name: 'Contenção' }),
  act('estrutura', 50, { name: 'Estrutura de concreto' }),
  act('piso', 60, { name: 'Piso de concreto' }),
  act('antiga', 5, { name: 'Antiga', active: false }),
];
const CATALOG: SupplyCatalog = {
  activities: ACTIVITIES,
  items: ITEMS,
  recipe: [
    { activityId: 'estrutura', itemId: 'aco' },
    { activityId: 'estrutura', itemId: 'conc' },
    { activityId: 'estrutura', itemId: 'madeira' },
    { activityId: 'piso', itemId: 'aco' },
    { activityId: 'contencao', itemId: 'aco' },
    { activityId: 'antiga', itemId: 'aco' },
  ],
  overrides: [],
};
const WORKS = [
  { workId: 'w-tau', code: 'TAU', name: 'Tauá' },
  { workId: 'w-bio', code: 'BIO', name: 'Bioma' },
  { workId: 'w-son', code: 'SON', name: 'Sonatta' },
];

test('a explicação da tabela sai dos perfis da planilha de 15/12', () => {
  assert.equal(
    profilesExplanation(),
    'Antecedência total = fluxo interno + fornecedor depois da assinatura, em dias úteis do calendário da obra. Fluxo interno pela planilha de 15/12: Padrão = EAP 15 + 1ª alçada 5 + cotação 15 + 2ª alçada 3 + contrato 5 = 43 dias úteis; Crítico = 20 + 7 + 25 + 5 + 7 = 64.',
  );
  assert.equal(profileLabel('padrao'), 'Padrão · 43');
  assert.equal(profileLabel('critico'), 'Crítico · 64');
  assert.equal(profileLabel('personalizado'), 'Personalizado');
  assert.equal(profileLabel('personalizado', 50), 'Personalizado · 50');
  assert.equal(stepsBreakdown(PADRAO), 'EAP 15 + 1ª alçada 5 + Cotação 15 + 2ª alçada 3 + Contrato 5');
  assert.equal(workdaysShort(171), '171 d.u.');
  assert.equal(workdaysText(1), '1 dia útil');
  assert.equal(workdaysText(43), '43 dias úteis');
});

test('tabela por tipo (EQP, MAT, MO), da maior antecedência para a menor', () => {
  assert.equal(itemTotal(ITEMS[0]), 64 + 203);
  const groups = groupItemsByKind(ITEMS);
  assert.deepEqual(
    groups.map(g => [g.kind, g.items.map(i => i.id)]),
    [
      ['eqp', ['grua', 'balancim']],
      ['mat', ['esq', 'aco', 'conc', 'madeira']],
      ['mo', ['moest']],
    ],
  );
  assert.deepEqual(
    groupItemsByKind(ITEMS.filter(i => i.kind === 'mat')).map(g => g.kind),
    ['mat'],
  );
});

test('formulário: perfil, etapas e total ao vivo', () => {
  const form = itemFormOf(ITEMS[3]);
  assert.equal(form.profile, 'padrao');
  assert.equal(formTotal(form), 70);
  const critical = withProfile(form, 'critico');
  assert.deepEqual(critical.steps, { eap: '20', alcada1: '7', cotacao: '25', alcada2: '5', contrato: '7' });
  assert.equal(formTotal(critical), 91);
  // Personalizado mantém os dias; mudar uma etapa recalcula o perfil.
  const custom = withProfile(critical, 'personalizado');
  assert.deepEqual(custom.steps, critical.steps);
  const edited = withStep(custom, 'cotacao', '30');
  assert.equal(edited.profile, 'personalizado');
  assert.equal(formInternalDays(edited), 69);
  assert.equal(withStep(edited, 'cotacao', '25').profile, 'critico');
  assert.equal(withStep(edited, 'cotacao', '').profile, 'personalizado');
  assert.equal(formTotal(withStep(edited, 'cotacao', 'x')), undefined);
  assert.equal(formTotal({ ...form, supplierDays: '' }), undefined);
});

test('formulário: a regra da rota e a mensagem pronta', () => {
  const ok = parseItemForm({ ...EMPTY_ITEM_FORM, name: '  Elevadores  definitivos ', kind: 'eqp', supplierDays: '216' });
  assert.deepEqual(ok, {
    ok: true,
    input: {
      name: 'Elevadores definitivos',
      kind: 'eqp',
      stepDays: PADRAO,
      supplierDays: 216,
      supplierConfirmed: false,
      source: '',
      active: true,
    },
  });
  assert.deepEqual(parseItemForm({ ...EMPTY_ITEM_FORM, supplierDays: '10' }), { ok: false, message: 'Informe o nome do insumo.' });
  assert.deepEqual(parseItemForm({ ...EMPTY_ITEM_FORM, name: 'Aço', supplierDays: '' }), {
    ok: false,
    message: 'Fornecedor: de 0 a 999 dias úteis.',
  });
  assert.deepEqual(parseItemForm({ ...EMPTY_ITEM_FORM, name: 'Aço', supplierDays: '2,5' }).ok, false);
  assert.deepEqual(parseItemForm(withStep({ ...EMPTY_ITEM_FORM, name: 'Aço', supplierDays: '1' }, 'alcada2', '-1')), {
    ok: false,
    message: '2ª alçada: de 0 a 999 dias úteis.',
  });
});

test('a linha só pede "Salvar" quando algo mudou', () => {
  const aco = ITEMS[3];
  const form = itemFormOf(aco);
  assert.equal(isItemDirty(form, aco), false);
  // Escolher Personalizado sem mudar os dias não é mudança.
  assert.equal(isItemDirty(withProfile(form, 'personalizado'), aco), false);
  assert.equal(isItemDirty(withProfile(form, 'critico'), aco), true);
  assert.equal(isItemDirty({ ...form, supplierDays: '28' }, aco), true);
  assert.equal(isItemDirty({ ...form, supplierDays: ' 27 ' }, aco), false);
  assert.equal(isItemDirty({ ...form, supplierConfirmed: true }, aco), true);
  assert.equal(isItemDirty({ ...form, active: false }, aco), true);
  assert.equal(isItemDirty({ ...form, source: 'Outra' }, aco), true);
});

test('lead time por obra: chips pela sigla, com a antecedência total na obra', () => {
  const overrides: SupplyItemOverride[] = [
    { itemId: 'esq', workId: 'w-tau', supplierDays: 107, source: 'Planilha 15/12', updatedBy: 'u1', updatedAt: stamp.updatedAt },
    { itemId: 'esq', workId: 'w-fora', supplierDays: 50, source: '', updatedBy: 'u1', updatedAt: stamp.updatedAt },
    { itemId: 'aco', workId: 'w-bio', supplierDays: 10, source: '', updatedBy: 'u1', updatedAt: stamp.updatedAt },
  ];
  const chips = itemOverrides(ITEMS[2], overrides, WORKS);
  assert.deepEqual(
    chips.map(c => [c.code, c.supplierDays, c.total]),
    [
      ['TAU', 107, 171],
      ['w-fora', 50, 114],
    ],
  );
  assert.deepEqual(
    worksWithoutOverride('esq', overrides, WORKS).map(w => w.code),
    ['BIO', 'SON'],
  );
  assert.deepEqual(parseOverrideForm('esq', { workId: '', supplierDays: '10', source: '' }), { ok: false, message: 'Escolha a obra.' });
  assert.deepEqual(parseOverrideForm('esq', { workId: 'w-bio', supplierDays: 'abc', source: '' }), {
    ok: false,
    message: 'Fornecedor: de 0 a 999 dias úteis.',
  });
  assert.deepEqual(parseOverrideForm('esq', { workId: 'w-bio', supplierDays: ' 90 ', source: ' Fornecedor X ' }), {
    ok: true,
    command: { itemId: 'esq', workId: 'w-bio', supplierDays: 90, source: 'Fornecedor X' },
  });
});

test('usado em: as atividades ativas que levam o insumo, na ordem do macrofluxo', () => {
  const usage = itemUsage(CATALOG);
  assert.deepEqual(usage.get('aco'), ['Contenção', 'Estrutura de concreto', 'Piso de concreto']);
  assert.deepEqual(usage.get('conc'), ['Estrutura de concreto']);
  assert.equal(usage.get('grua'), undefined);
});

test('insumos por atividade: a lista inteira a gravar, a contagem e o "Ligar insumo…"', () => {
  const ids = recipeItemIds(CATALOG.recipe, 'estrutura');
  assert.deepEqual(ids, ['aco', 'conc', 'madeira']);
  assert.deepEqual(recipeWith(ids, 'grua'), ['aco', 'conc', 'madeira', 'grua']);
  assert.deepEqual(recipeWith(ids, 'aco'), ids);
  assert.deepEqual(recipeWithout(ids, 'conc'), ['aco', 'madeira']);
  // A madeira está inativa: não conta no número, mas aparece na tabela da atividade.
  assert.equal(activeRecipeCount(CATALOG, 'estrutura'), 2);
  assert.equal(activeRecipeCount(CATALOG, 'nada'), 0);
  assert.equal(recipeCountLabel(0), 'nenhum');
  assert.equal(recipeCountLabel(1), '1 insumo');
  assert.equal(recipeCountLabel(6), '6 insumos');
  assert.deepEqual(
    recipeItemsOf(CATALOG, 'estrutura').map(i => i.id),
    ['aco', 'conc', 'madeira'],
  );
  assert.deepEqual(
    linkableItems(CATALOG, 'estrutura').map(g => [g.kind, g.items.map(i => i.id)]),
    [
      ['eqp', ['balancim', 'grua']],
      ['mat', ['esq']],
      ['mo', ['moest']],
    ],
  );
});

test('a atividade aberta: a escolhida se ativa, senão a primeira do macrofluxo', () => {
  assert.equal(pickActivity(ACTIVITIES)?.id, 'contencao');
  assert.equal(pickActivity(ACTIVITIES, 'piso')?.id, 'piso');
  assert.equal(pickActivity(ACTIVITIES, 'antiga')?.id, 'contencao');
  assert.equal(pickActivity([]), undefined);
});
