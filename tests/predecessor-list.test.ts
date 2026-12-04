import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterLinkOptions, linkedNumbers, linkQuery, toggleLink, type LinkOption } from '../src/modules/medio-prazo/predecessor-list';
import { parseLinks } from '../src/domain/rules';

const options: LinkOption[] = [
  { number: 1, name: 'Estrutura', summary: true, level: 0 },
  { number: 2, name: 'Alvenaria 1º pavimento', summary: false, level: 1 },
  { number: 3, name: 'Instalações elétricas', summary: false, level: 1 },
  { number: 12, name: 'Reboco interno', summary: false, level: 1 },
  { number: 21, name: 'Alvenaria 2º pavimento', summary: false, level: 1 },
];

test('sem digitar nada desde que abriu (ou desde a última escolha), não há busca', () => {
  assert.equal(linkQuery('3;5II', '3;5II'), '');
  assert.equal(linkQuery('3;5II;alv', '3;5II'), 'alv');
  assert.equal(linkQuery('5', null), '5');
  assert.equal(linkQuery('3; reb ', null), 'reb');
});

test('os Ids já escritos não contam o trecho em digitação', () => {
  assert.deepEqual([...linkedNumbers('3;5II+2 dias', '')], [3, 5]);
  assert.deepEqual([...linkedNumbers('3;5II;1', '1')], [3, 5]);
  assert.deepEqual([...linkedNumbers('', '')], []);
});

test('escolher inclui o Id com o tipo; TI sai só como o número', () => {
  assert.equal(toggleLink('', 12, 'TI', ''), '12');
  assert.equal(toggleLink('3', 12, 'II', ''), '3;12II');
  assert.equal(toggleLink('3;5II+2 dias', 21, 'TT', ''), '3;5II+2 dias;21TT');
});

test('a escolha substitui o trecho que estava sendo digitado', () => {
  assert.equal(toggleLink('3;alv', 21, 'TI', 'alv'), '3;21');
  assert.equal(toggleLink('1', 12, 'TI', '1'), '12');
  // A busca "12" escolhendo o próprio 12 não o tira: ele ainda não estava escrito.
  assert.equal(toggleLink('3;12', 12, 'TI', '12'), '3;12');
});

test('escolher um Id já escrito tira, com o tipo e a defasagem que tinha', () => {
  assert.equal(toggleLink('3;5II+2 dias;21', 5, 'TI', ''), '3;21');
  assert.equal(toggleLink('3', 3, 'TI', ''), '');
});

test('o texto gerado é sempre aceito pela coluna Predecessoras', () => {
  let text = '';
  text = toggleLink(text, 2, 'TI', '');
  text = toggleLink(text, 3, 'II', '');
  text = toggleLink(text, 21, 'IT', '');
  const parsed = parseLinks(text);
  assert.deepEqual(parsed.invalid, []);
  assert.deepEqual(
    parsed.links.map(l => `${l.number}${l.type}`),
    ['2TI', '3II', '21IT'],
  );
});

test('a busca acha o Id pelo começo e o nome sem acento nem maiúscula', () => {
  assert.deepEqual(
    filterLinkOptions(options, '').map(o => o.number),
    [1, 2, 3, 12, 21],
  );
  assert.deepEqual(
    filterLinkOptions(options, '1').map(o => o.number),
    [1, 2, 12],
  );
  assert.deepEqual(
    filterLinkOptions(options, 'alv').map(o => o.number),
    [2, 21],
  );
  assert.deepEqual(
    filterLinkOptions(options, 'INSTALACOES').map(o => o.number),
    [3],
  );
  assert.deepEqual(
    filterLinkOptions(options, 'alvenaria 2').map(o => o.number),
    [21],
  );
  assert.deepEqual(filterLinkOptions(options, 'telhado'), []);
});
