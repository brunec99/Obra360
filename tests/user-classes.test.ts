import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLASS_MODULES,
  NOTICE_MODULES,
  classBatchChange,
  classEditImpact,
  classIdFromName,
  classStatus,
  effectiveModules,
  isLastClass,
  legacyModules,
  moduleSources,
  normalizeClassIds,
  normalizeClassModules,
  suggestClasses,
  validateClassDescription,
  validateClassName,
} from '../src/application/user-classes';
import { MODULES, grantableSection } from '../src/application/module-access';

/** As 8 classes da migração 0083, com os módulos de lá. */
const CLASSES = [
  {
    id: 'engenharia-da-obra',
    name: 'Engenharia da obra',
    modules: [
      'longo-prazo',
      'vagoes',
      'medio-prazo',
      'curto-prazo',
      'restricoes',
      'custos',
      'terminalidade',
      'seguranca',
      'histograma',
    ].concat(['produtividade', 'diario', 'estoque', 'checklist', 'federacao', 'ifc', 'dividas', 'importar']),
  },
  {
    id: 'coordenacao-de-obras',
    name: 'Coordenação de obras',
    modules: ['medio-prazo', 'curto-prazo', 'custos', 'terminalidade', 'seguranca', 'diario', 'estoque', 'checklist', 'federacao', 'ifc'],
  },
  { id: 'suprimentos', name: 'Suprimentos', modules: ['longo-prazo', 'vagoes', 'medio-prazo', 'curto-prazo', 'estoque', 'compras'] },
  { id: 'administrativo-de-obra', name: 'Administrativo de obra', modules: ['histograma', 'produtividade', 'diario', 'estoque'] },
  { id: 'seguranca-do-trabalho', name: 'Segurança do trabalho', modules: ['seguranca', 'checklist'] },
  { id: 'concluir-apontamentos', name: 'Concluir apontamentos', modules: ['seguranca-concluir'] },
];

test('catálogo das classes: tudo o que se libera por pessoa, menos os avisos e os módulos abertos', () => {
  const notices = MODULES.filter(m => m.notice).map(m => m.section);
  assert.deepEqual(
    NOTICE_MODULES.map(m => m.section),
    notices,
  );
  assert.equal(notices.length, 4);
  for (const m of CLASS_MODULES) {
    assert.equal(m.notice, undefined, m.section);
    assert.equal(m.open, undefined, m.section);
    assert.ok(grantableSection(m.section), m.section);
  }
  assert.ok(CLASS_MODULES.some(m => m.section === 'seguranca-concluir'));
  assert.equal(CLASS_MODULES.length + notices.length, MODULES.filter(m => !m.open).length);
  // Aviso, módulo aberto e lixo não entram numa classe; a ordem é a do catálogo.
  assert.deepEqual(normalizeClassModules(['ifc', 'presenca-aviso', 'dashboard', 'xyz', 'longo-prazo', 'ifc']), ['longo-prazo', 'ifc']);
  assert.deepEqual(normalizeClassModules('ifc'), []);
});

test('acesso da pessoa = soma das classes + avisos dela; sem classe, o acesso anterior fica', () => {
  const eng = CLASSES[0];
  assert.deepEqual(effectiveModules(['administrativo-de-obra'], CLASSES, ['longo-prazo', 'presenca-aviso']), [
    'histograma',
    'presenca-aviso',
    'produtividade',
    'diario',
    'estoque',
  ]);
  // Duas classes: a soma, sem repetir.
  const both = effectiveModules(['seguranca-do-trabalho', 'concluir-apontamentos'], CLASSES, ['checklist-embargo']);
  assert.deepEqual(both, ['seguranca', 'seguranca-concluir', 'checklist', 'checklist-embargo']);
  assert.deepEqual(effectiveModules([eng.id], CLASSES, []), normalizeClassModules(eng.modules));
  // Sem classe (ou classe que não existe mais), a lista de antes não muda.
  assert.deepEqual(effectiveModules([], CLASSES, ['ifc', 'medio-prazo']), ['medio-prazo', 'ifc']);
  assert.deepEqual(effectiveModules(['apagada'], CLASSES, ['ifc']), ['ifc']);
});

test('situação de cada pessoa na troca: admin, com classe, acesso anterior ou sem classe', () => {
  assert.equal(classStatus({ id: 'a', role: 'admin', modules: [] }), 'admin');
  assert.equal(classStatus({ id: 'b', role: 'planner', classIds: ['suprimentos'], modules: [] }), 'classes');
  assert.equal(classStatus({ id: 'c', role: 'planner', modules: ['ifc', 'presenca-aviso'] }), 'legacy');
  // Só aviso não é acesso: quem chegou pelo Portal e tem só um aviso marcado está sem classe.
  assert.equal(classStatus({ id: 'd', role: 'viewer', modules: ['presenca-aviso'] }), 'none');
  assert.equal(classStatus({ id: 'e', role: 'viewer' }), 'none');
  assert.deepEqual(legacyModules({ id: 'c', role: 'planner', modules: ['ifc', 'presenca-aviso', 'medio-prazo'] }), ['medio-prazo', 'ifc']);
});

test('de onde vem cada módulo (visão Acesso final)', () => {
  const sources = moduleSources({ id: 'x', role: 'planner', classIds: ['suprimentos', 'administrativo-de-obra'] }, CLASSES);
  assert.deepEqual(sources.estoque, { classes: ['Suprimentos', 'Administrativo de obra'], legacy: false });
  assert.deepEqual(sources.compras, { classes: ['Suprimentos'], legacy: false });
  assert.equal(sources.ifc, undefined);
  const legacy = moduleSources({ id: 'y', role: 'planner', modules: ['ifc', 'presenca-aviso'] }, CLASSES);
  assert.deepEqual(legacy, { ifc: { classes: [], legacy: true } });
});

test('a última classe não sai (regra 10), nem no lote; admin não precisa de classe', () => {
  const order = CLASSES.map(c => c.id);
  const ana = { id: 'ana', role: 'planner', classIds: ['suprimentos'] };
  assert.equal(isLastClass(ana, 'suprimentos'), true);
  assert.equal(isLastClass(ana, 'diretoria'), false);
  assert.equal(isLastClass({ ...ana, classIds: ['suprimentos', 'concluir-apontamentos'] }, 'suprimentos'), false);
  assert.equal(isLastClass({ ...ana, role: 'admin' }, 'suprimentos'), false);

  assert.deepEqual(classBatchChange(ana, { classIds: ['concluir-apontamentos', 'engenharia-da-obra'], enabled: true }, order), [
    'engenharia-da-obra',
    'suprimentos',
    'concluir-apontamentos',
  ]);
  assert.equal(classBatchChange(ana, { classIds: ['suprimentos'], enabled: true }, order), null);
  // Retirar a única classe: a pessoa fica como está.
  assert.equal(classBatchChange(ana, { classIds: ['suprimentos'], enabled: false }, order), null);
  assert.deepEqual(
    classBatchChange(
      { ...ana, classIds: ['suprimentos', 'concluir-apontamentos'] },
      { classIds: ['concluir-apontamentos'], enabled: false },
      order,
    ),
    ['suprimentos'],
  );
  // Retirar todas as que ela tem também não a deixa sem nenhuma.
  assert.equal(
    classBatchChange(
      { ...ana, classIds: ['suprimentos', 'concluir-apontamentos'] },
      { classIds: ['suprimentos', 'concluir-apontamentos'], enabled: false },
      order,
    ),
    null,
  );
  assert.deepEqual(classBatchChange({ ...ana, role: 'admin' }, { classIds: ['suprimentos'], enabled: false }, order), []);
  // Classe desconhecida não conta.
  assert.equal(classBatchChange(ana, { classIds: ['nao-existe'], enabled: true }, order), null);
  assert.deepEqual(normalizeClassIds(['suprimentos', 'x', 'engenharia-da-obra', 'suprimentos', 3], CLASSES), [
    'engenharia-da-obra',
    'suprimentos',
  ]);
});

test('impacto de editar uma classe: quem ganha e quem perde, descontando quem mantém por outra classe', () => {
  const users = [
    { id: 'u1', role: 'planner', classIds: ['coordenacao-de-obras'], modules: [] },
    { id: 'u2', role: 'planner', classIds: ['coordenacao-de-obras', 'administrativo-de-obra'], modules: [] },
    { id: 'u3', role: 'planner', classIds: ['suprimentos'], modules: [] },
    { id: 'adm', role: 'admin', classIds: ['coordenacao-de-obras'], modules: [] },
  ];
  const coord = CLASSES[1];
  const after = coord.modules.filter(m => m !== 'estoque').concat('vagoes');
  const impact = classEditImpact(coord.id, after, users, CLASSES);
  assert.equal(impact.members, 2);
  // u2 continua com o Estoque pela Administrativo de obra.
  assert.deepEqual(impact.losses, { estoque: ['u1'] });
  assert.deepEqual(impact.gains, { vagoes: ['u1', 'u2'] });
});

test('sugestão para quem está com o acesso anterior: sem perder nada e ganhando o mínimo', () => {
  // Exato: a classe só.
  assert.deepEqual(
    suggestClasses({ id: 'a', role: 'planner', modules: ['histograma', 'produtividade', 'diario', 'estoque', 'presenca-aviso'] }, CLASSES),
    {
      classIds: ['administrativo-de-obra'],
      gains: [],
      losses: [],
    },
  );
  // Exato com a complementar.
  assert.deepEqual(suggestClasses({ id: 'b', role: 'planner', modules: ['seguranca', 'seguranca-concluir', 'checklist'] }, CLASSES), {
    classIds: ['seguranca-do-trabalho', 'concluir-apontamentos'],
    gains: [],
    losses: [],
  });
  // Faltando o checklist: a Engenharia da obra cobre tudo e ganha só ele.
  const eng = CLASSES[0].modules.filter(m => m !== 'checklist');
  assert.deepEqual(suggestClasses({ id: 'c', role: 'planner', modules: eng }, CLASSES), {
    classIds: ['engenharia-da-obra'],
    gains: ['checklist'],
    losses: [],
  });
  assert.equal(suggestClasses({ id: 'd', role: 'viewer', modules: ['presenca-aviso'] }, CLASSES), null);
  assert.equal(suggestClasses({ id: 'e', role: 'viewer', modules: ['ifc'] }, []), null);
});

test('nome, descrição e id da classe', () => {
  assert.equal(validateClassName('  Engenharia   nova ', CLASSES), 'Engenharia nova');
  assert.throws(() => validateClassName('', CLASSES), /Dê um nome/);
  assert.throws(() => validateClassName('x'.repeat(61), CLASSES), /no máximo 60/);
  assert.throws(() => validateClassName('suprimentos', CLASSES), /Já existe/);
  assert.throws(() => validateClassName('Coordenacao de obras', CLASSES), /Já existe/);
  assert.equal(validateClassName('Suprimentos', CLASSES, 'suprimentos'), 'Suprimentos');
  assert.equal(validateClassDescription(undefined), '');
  assert.throws(() => validateClassDescription('x'.repeat(241)), /no máximo 240/);
  assert.equal(classIdFromName('Coordenação de Obras', []), 'coordenacao-de-obras');
  assert.equal(classIdFromName('Suprimentos', ['suprimentos', 'suprimentos-2']), 'suprimentos-3');
  assert.equal(classIdFromName('!!!', []), 'classe');
});
