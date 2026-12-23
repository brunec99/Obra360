import test from 'node:test';
import assert from 'node:assert/strict';
import type { SafetyItem } from '../src/domain/safety';
import type { TerminalityData, TerminalityItem } from '../src/domain/terminality';
import { locationOptions } from '../src/modules/seguranca/safety-view';
import { parseFieldMemory as parseSafety, proposeFromMemory as proposeSafety } from '../src/modules/seguranca/field-app';
import {
  parseFieldMemory as parseTerminality,
  proposeFromMemory as proposeTerminality,
  startLocation,
} from '../src/modules/terminalidade/field-app';

/* O que os formulários de campo (segurança e terminalidade) lembram do último lançamento, por obra: a leitura do
 * que ficou guardado no aparelho e a regra de nunca propor o que não existe mais nas listas da obra. */

const stamp = { createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z' };
const W = 'obra-1';

test('segurança: texto guardado fora do formato vira "nada lembrado"', () => {
  const nothing = { typeId: '', location: '' };
  for (const raw of [null, undefined, '', 'não é json', '[]', '"texto"', 'null', '{"typeId":3,"location":{}}'])
    assert.deepEqual(parseSafety(raw), nothing, String(raw));
  assert.deepEqual(parseSafety('{"typeId":"t1","location":"Térreo","consequence":"Morte"}'), { typeId: 't1', location: 'Térreo' });
  assert.deepEqual(parseSafety('{"location":"Térreo"}'), { typeId: '', location: 'Térreo' });
});

test('segurança: só propõe tipo ativo e local ainda usado na obra, na grafia da lista', () => {
  const types = [
    { id: 't1', active: true },
    { id: 't2', active: false },
  ];
  const safetyItem = (id: string, location: string) => ({ ...stamp, id, workId: W, location }) as unknown as SafetyItem;
  const locations = locationOptions([safetyItem('a', '2º Pavimento'), safetyItem('b', '2º Pavimento'), safetyItem('c', 'Canteiro')]);

  assert.deepEqual(proposeSafety({ typeId: 't1', location: 'Canteiro' }, types, locations), { typeId: 't1', location: 'Canteiro' });
  // Tipo desativado no computador depois do último lançamento, ou excluído: não volta.
  assert.equal(proposeSafety({ typeId: 't2', location: '' }, types, locations).typeId, '');
  assert.equal(proposeSafety({ typeId: 'sumiu', location: '' }, types, locations).typeId, '');
  // O local é texto livre: volta na grafia que a obra usa hoje, mesmo digitado de outro jeito.
  assert.equal(proposeSafety({ typeId: '', location: '  2° pavimento ' }, types, locations).location, '2º Pavimento');
  // Local que nenhum apontamento usa mais (corrigido ou excluído no computador): não renasce.
  assert.equal(proposeSafety({ typeId: '', location: 'Cobertura' }, types, locations).location, '');
  assert.deepEqual(proposeSafety({ typeId: '', location: '' }, types, locations), { typeId: '', location: '' });
  // Obra sem tipo cadastrado e sem apontamento.
  assert.deepEqual(proposeSafety({ typeId: 't1', location: 'Canteiro' }, [], []), { typeId: '', location: '' });
});

const data: Pick<TerminalityData, 'floors' | 'units' | 'types' | 'people' | 'items'> = {
  floors: [
    { ...stamp, id: 'f1', workId: W, name: '1º', orderIndex: 1 },
    { ...stamp, id: 'f2', workId: W, name: '2º', orderIndex: 2 },
  ],
  units: [
    { ...stamp, id: 'u101', workId: W, floorId: 'f1', name: '101', orderIndex: 1 },
    { ...stamp, id: 'u201', workId: W, floorId: 'f2', name: '201', orderIndex: 1 },
  ],
  types: [
    { ...stamp, id: 't1', workId: W, name: 'Pintura', orderIndex: 1, active: true },
    { ...stamp, id: 't2', workId: W, name: 'Antigo', orderIndex: 2, active: false },
  ],
  people: [
    { ...stamp, id: 'p1', workId: W, name: 'Ana', active: true },
    { ...stamp, id: 'p2', workId: W, name: 'Saiu', active: false },
  ],
  items: [{ ...stamp, id: 'i1', workId: W, floorId: 'f1', contractor: 'Gesso Bom' } as unknown as TerminalityItem],
};
const companies = ['Pinturas Silva', 'Elétrica Luz'];
const memory = { floorId: 'f1', unitId: 'u101', typeId: 't1', personId: 'p1', contractor: 'Pinturas Silva' };

test('terminalidade: texto guardado fora do formato vira "nada lembrado"', () => {
  const nothing = { floorId: '', unitId: '', typeId: '', personId: '', contractor: '' };
  for (const raw of [null, undefined, '', '{', '[]', '7', 'null']) assert.deepEqual(parseTerminality(raw), nothing, String(raw));
  assert.deepEqual(parseTerminality(JSON.stringify(memory)), memory);
  assert.deepEqual(parseTerminality('{"floorId":"f1","unitId":null,"description":"não guardo"}'), { ...nothing, floorId: 'f1' });
});

test('terminalidade: propõe o último lançamento inteiro quando tudo ainda existe', () => {
  assert.deepEqual(proposeTerminality(memory, data, companies), memory);
});

test('terminalidade: nunca propõe o que saiu das listas da obra', () => {
  const propose = (patch: Partial<typeof memory>) => proposeTerminality({ ...memory, ...patch }, data, companies);
  // Pavimento excluído: o apto dele também não volta.
  assert.deepEqual(propose({ floorId: 'sumiu' }), { ...memory, floorId: '', unitId: '' });
  // Apto excluído, ou de outro pavimento.
  assert.equal(propose({ unitId: 'sumiu' }).unitId, '');
  assert.equal(propose({ unitId: 'u201' }).unitId, '');
  assert.equal(propose({ unitId: '' }).unitId, '');
  // Tipo e responsável desativados ou excluídos.
  assert.equal(propose({ typeId: 't2' }).typeId, '');
  assert.equal(propose({ typeId: 'sumiu' }).typeId, '');
  assert.equal(propose({ personId: 'p2' }).personId, '');
  assert.equal(propose({ personId: 'sumiu' }).personId, '');
  // Terceiro: vale a empresa das equipes ou de alguma pendência da obra, na grafia da lista.
  assert.equal(propose({ contractor: ' pinturas silva ' }).contractor, 'Pinturas Silva');
  assert.equal(propose({ contractor: 'GESSO BOM' }).contractor, 'Gesso Bom');
  assert.equal(propose({ contractor: 'Empresa que saiu' }).contractor, '');
  assert.equal(propose({ contractor: '' }).contractor, '');
  // Obra esvaziada.
  assert.deepEqual(proposeTerminality(memory, { floors: [], units: [], types: [], people: [], items: [] }, []), {
    floorId: '',
    unitId: '',
    typeId: '',
    personId: '',
    contractor: '',
  });
});

test('terminalidade: o filtro da lista manda no local, menos no "Lançar e abrir outra"', () => {
  const remembered = { floorId: 'f1', unitId: 'u101' };
  const none = { floorId: '', unitId: '' };
  // Sem filtro: o último lançamento.
  assert.deepEqual(startLocation(none, remembered, false), remembered);
  // Filtro em outro pavimento: vale o filtro, e o apto lembrado (de outro pavimento) não entra.
  assert.deepEqual(startLocation({ floorId: 'f2', unitId: '' }, remembered, false), { floorId: 'f2', unitId: '' });
  assert.deepEqual(startLocation({ floorId: 'f2', unitId: 'u201' }, remembered, false), { floorId: 'f2', unitId: 'u201' });
  // Filtro no mesmo pavimento, sem apto: entra o apto lembrado.
  assert.deepEqual(startLocation({ floorId: 'f1', unitId: '' }, remembered, false), remembered);
  // "Lançar e abrir outra": o local da pendência recém-lançada, mesmo com filtro em outro pavimento.
  assert.deepEqual(startLocation({ floorId: 'f2', unitId: 'u201' }, remembered, true), remembered);
  // Nada lembrado e nada filtrado: formulário em branco.
  assert.deepEqual(startLocation(none, none, false), none);
  assert.deepEqual(startLocation(none, none, true), none);
});
