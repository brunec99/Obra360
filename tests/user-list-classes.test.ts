import test from 'node:test';
import assert from 'node:assert/strict';
import type { User } from '../src/domain/entities';
import {
  DEFAULT_USER_SORT,
  EMPTY_USER_FILTER,
  LEGACY_ACCESS,
  NO_CLASS,
  bulkAccessLabel,
  isFiltered,
  listUsers,
  losesLastClass,
  matchesClassFilter,
  suggestionLabel,
} from '../src/modules/configuracoes/user-list';

/** Grade de usuários com as classes de usuário (20/12/2026): filtro de classe, rótulo do lote com obras, classes e
 * avisos, a regra da última classe no lote e o texto da sugestão de quem está com o acesso anterior. */
const base = { createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z', workIds: ['blt'] };
const users: User[] = [
  { ...base, id: 'u1', name: 'Ana', role: 'planner', classIds: ['engenharia'], modules: ['longo-prazo', 'medio-prazo'] },
  { ...base, id: 'u2', name: 'Bruno', role: 'manager', classIds: ['engenharia', 'suprimentos'], modules: ['longo-prazo', 'compras'] },
  // Acesso anterior: sem classe, com módulos de antes da troca.
  { ...base, id: 'u3', name: 'Carla', role: 'viewer', modules: ['curto-prazo', 'presenca-aviso'] },
  // Sem classe: só um aviso, nenhum módulo (como quem chega pelo Portal e ganhou só o aviso).
  { ...base, id: 'u4', name: 'Diego', role: 'viewer', modules: ['checklist-embargo'] },
  { ...base, id: 'u5', name: 'Elisa', role: 'viewer', workIds: [] },
  { ...base, id: 'u6', name: 'Hugo', role: 'admin', modules: [] },
];
const names = (list: User[]) => list.map(u => u.name);
const filter = (classId: string) => names(listUsers(users, {}, { ...EMPTY_USER_FILTER, classId }, DEFAULT_USER_SORT));

test('filtro de classe: com a classe, sem classe e acesso anterior', () => {
  assert.deepEqual(filter('engenharia'), ['Ana', 'Bruno']);
  assert.deepEqual(filter('suprimentos'), ['Bruno']);
  // Avisos não contam como acesso: quem só tem aviso está sem classe, como quem não tem nada. Admin não entra.
  assert.deepEqual(filter(NO_CLASS), ['Diego', 'Elisa']);
  assert.deepEqual(filter(LEGACY_ACCESS), ['Carla']);
  assert.deepEqual(filter(''), ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Hugo']);
  assert.equal(matchesClassFilter(users[5], NO_CLASS), false);
  assert.equal(matchesClassFilter(users[5], LEGACY_ACCESS), false);
});

test('os valores especiais do filtro não colidem com um id de classe', () => {
  // `classIdFromName("Sem classe")` dá "sem-classe"; os valores especiais levam ":", que um id de classe nunca tem.
  assert.ok(NO_CLASS.includes(':') && LEGACY_ACCESS.includes(':'));
  const own: User = { ...base, id: 'u7', name: 'Fábio', role: 'viewer', classIds: ['sem-classe'], modules: ['diario'] };
  assert.equal(matchesClassFilter(own, 'sem-classe'), true);
  assert.equal(matchesClassFilter(own, NO_CLASS), false);
});

test('filtro de classe conta em isFiltered; o filtro antigo, sem o campo, continua valendo', () => {
  assert.equal(isFiltered({ ...EMPTY_USER_FILTER, classId: NO_CLASS }), true);
  assert.equal(isFiltered(EMPTY_USER_FILTER), false);
  assert.equal(listUsers(users, {}, { query: '', role: '', workId: '' }, DEFAULT_USER_SORT).length, users.length);
});

test('rótulo do lote: obras, classes e avisos por extenso até três; depois, a contagem por campo', () => {
  assert.equal(bulkAccessLabel({ works: [], classes: [], notices: [] }), '');
  assert.equal(bulkAccessLabel({ works: [], classes: ['Engenharia da obra'], notices: [] }), 'Engenharia da obra');
  assert.equal(
    bulkAccessLabel({ works: ['Atmos'], classes: ['Engenharia da obra'], notices: ['Aviso de embargo'] }),
    'Atmos, Engenharia da obra e Aviso de embargo',
  );
  assert.equal(
    bulkAccessLabel({ works: ['Atmos', 'Blentt'], classes: ['Engenharia da obra'], notices: ['Aviso de embargo', 'Aviso de nota'] }),
    '2 obras, 1 classe e 2 avisos',
  );
  assert.equal(bulkAccessLabel({ works: [], classes: ['A', 'B', 'C', 'D'], notices: [] }), '4 classes');
  assert.equal(bulkAccessLabel({ works: ['Atmos'], classes: [], notices: ['A', 'B', 'C'] }), '1 obra e 3 avisos');
});

test('lote: revogar não tira a única classe; só conta quem tem uma das classes escolhidas', () => {
  const order = ['engenharia', 'suprimentos', 'seguranca'];
  // Ana só tem Engenharia: revogar Engenharia a deixaria sem classe.
  assert.equal(losesLastClass(users[0], ['engenharia'], order), true);
  // Bruno continua com Suprimentos.
  assert.equal(losesLastClass(users[1], ['engenharia'], order), false);
  // Revogando as duas dele, ficaria sem nenhuma.
  assert.equal(losesLastClass(users[1], ['engenharia', 'suprimentos'], order), true);
  // Quem não tem nenhuma das escolhidas não é afetado; admin não precisa de classe; lote sem classe não conta.
  assert.equal(losesLastClass(users[0], ['seguranca'], order), false);
  assert.equal(losesLastClass(users[2], ['engenharia'], order), false);
  assert.equal(losesLastClass({ role: 'admin', classIds: ['engenharia'] }, ['engenharia'], order), false);
  assert.equal(losesLastClass(users[0], [], order), false);
});

test('texto da sugestão: classes somadas, o que ganha e o que perde', () => {
  const classes = [
    { id: 'engenharia', name: 'Engenharia da obra' },
    { id: 'concluir', name: 'Concluir apontamentos' },
  ];
  assert.equal(suggestionLabel({ classIds: ['engenharia'], gains: [], losses: [] }, classes), 'Engenharia da obra');
  assert.equal(
    suggestionLabel({ classIds: ['engenharia'], gains: ['curto-prazo', 'diario', 'estoque', 'custos'], losses: [] }, classes),
    'Engenharia da obra, ganha 4 módulos',
  );
  assert.equal(
    suggestionLabel({ classIds: ['engenharia', 'concluir'], gains: ['diario'], losses: ['ifc'] }, classes),
    'Engenharia da obra + Concluir apontamentos, ganha 1 módulo, perde 1',
  );
});
