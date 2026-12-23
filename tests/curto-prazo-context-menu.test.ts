import test from 'node:test';
import assert from 'node:assert/strict';
import { compactMenu } from '../src/domain/context-menu';
import type { ContextMenuItem, ContextMenuSpec } from '../src/modules/layout/context-menu';
import {
  printKindOf,
  rowClaudiaQuestion,
  rowMenu,
  rowMenuScope,
  rowMenuTitle,
  selectionMenu,
  type RowMenuActions,
  type RowMenuState,
  type SelectionMenuState,
} from '../src/modules/curto-prazo/row-menu';

/* Menu do botão direito do curto prazo (22/12/2026, modelo "Menu do botão direito", aprovado): os itens da linha da
 * semana e das linhas marcadas, com as condições dos botões de hoje (regras 5 a 8). */

const noop = () => {};
const ACTIONS: RowMenuActions = {
  markYes: noop,
  markNo: noop,
  clear: noop,
  carry: noop,
  restriction: noop,
  insertAbove: noop,
  moveUp: noop,
  moveDown: noop,
  toggleSelect: noop,
  remove: noop,
};
const CLAUDIA: ContextMenuItem = { label: 'Perguntar à Claudia sobre esta atividade', onSelect: noop };

/** Linha da semana analisada, aberta, com Não gravado, no meio da lista, para quem edita (com o quadro de restrições). */
const state = (over: Partial<RowMenuState> = {}): RowMenuState => ({
  name: 'Alvenaria 9º pav.',
  company: 'Construtora X',
  status: 'Não',
  nextWeek: 13,
  viewer: false,
  readOnly: false,
  arrange: true,
  canMoveUp: true,
  canMoveDown: true,
  selected: false,
  followUp: { carry: true, restriction: true, clear: true },
  carried: false,
  ...over,
});

const lines = (spec: ContextMenuSpec) => compactMenu<ContextMenuItem>(spec.items);
const labels = (spec: ContextMenuSpec) => lines(spec).map(line => ('label' in line ? line.label : '—'));
const item = (spec: ContextMenuSpec, label: string) =>
  lines(spec).find((line): line is ContextMenuItem => 'label' in line && line.label === label);

test('Linha: todos os itens, na ordem aprovada, para quem edita a semana aberta', () => {
  const spec = rowMenu(state(), ACTIONS, CLAUDIA);
  assert.equal(spec.title, 'Alvenaria 9º pav. · Construtora X');
  assert.deepEqual(labels(spec), [
    'Apontar Sim',
    'Apontar Não e escolher a causa',
    'Limpar o apontamento',
    '—',
    'Levar para a semana 13',
    'Gerar restrição',
    '—',
    'Inserir linha acima',
    'Subir uma posição',
    'Descer uma posição',
    'Marcar a linha',
    '—',
    'Perguntar à Claudia sobre esta atividade',
    '—',
    'Excluir linha',
  ]);
  assert.equal(item(spec, 'Excluir linha')?.danger, true);
  assert.equal(item(spec, 'Limpar o apontamento')?.shortcut, 'Delete');
});

test('Linha: o ✓ marca o apontamento atual; Limpar não é opção', () => {
  const spec = rowMenu(state({ status: 'Sim' }), ACTIONS, CLAUDIA);
  assert.equal(item(spec, 'Apontar Sim')?.checked, true);
  assert.equal(item(spec, 'Apontar Não e escolher a causa')?.checked, false);
  assert.equal(item(spec, 'Limpar o apontamento')?.checked, undefined);
});

test('Linha sem Status: sem Limpar, e "Levar de novo" quando a linha já está na semana seguinte', () => {
  const spec = rowMenu(state({ status: '', followUp: { carry: true, restriction: false, clear: false }, carried: true }), ACTIONS, CLAUDIA);
  assert.equal(item(spec, 'Limpar o apontamento'), undefined);
  assert.equal(item(spec, 'Gerar restrição'), undefined);
  assert.ok(item(spec, 'Levar de novo para a semana 13'));
});

test('Linha: Subir e Descer só quando há para onde mover (regra 6)', () => {
  const first = labels(rowMenu(state({ canMoveUp: false }), ACTIONS, CLAUDIA));
  assert.ok(!first.includes('Subir uma posição'));
  assert.ok(first.includes('Descer uma posição'));
  const last = labels(rowMenu(state({ canMoveDown: false }), ACTIONS, CLAUDIA));
  assert.ok(last.includes('Subir uma posição'));
  assert.ok(!last.includes('Descer uma posição'));
});

test('Semana encerrada para quem não é admin: saem inserir, mover e excluir; apontar e levar continuam', () => {
  const spec = rowMenu(state({ readOnly: true, arrange: false }), ACTIONS, CLAUDIA);
  assert.deepEqual(labels(spec), [
    'Apontar Sim',
    'Apontar Não e escolher a causa',
    'Limpar o apontamento',
    '—',
    'Levar para a semana 13',
    'Gerar restrição',
    '—',
    'Marcar a linha',
    '—',
    'Perguntar à Claudia sobre esta atividade',
  ]);
});

test('Leitor: nada que altere a planilha; sem Claudia, o menu fica vazio e vale o geral', () => {
  const viewer = state({
    viewer: true,
    readOnly: true,
    arrange: false,
    followUp: { carry: false, restriction: false, clear: false },
  });
  assert.deepEqual(labels(rowMenu(viewer, ACTIONS, null)), []);
});

test('Linha marcada sozinha: o menu é o da linha, com "Desmarcar a linha"', () => {
  assert.equal(rowMenuScope('a', ['a']), 'row');
  assert.ok(labels(rowMenu(state({ selected: true }), ACTIONS, CLAUDIA)).includes('Desmarcar a linha'));
});

test('Regra 7: linha não marcada vale só para ela; marcada, com outras marcadas, vale para as marcadas', () => {
  assert.equal(rowMenuScope('a', []), 'row');
  assert.equal(rowMenuScope('a', ['b', 'c']), 'row');
  assert.equal(rowMenuScope('a', ['a', 'b']), 'selection');
});

const selection = (over: Partial<SelectionMenuState> = {}): SelectionMenuState => ({
  count: 3,
  deletable: 3,
  carriable: 3,
  carryWeek: 13,
  busy: false,
  allYes: false,
  allNo: false,
  yesWrites: true,
  ...over,
});
const SELECTION_ACTIONS = { markYes: noop, markNo: noop, carry: noop, clearSelection: noop, remove: noop };

test('Marcadas: o caminho da barra, sem "Limpar" (a barra não limpa em lote)', () => {
  const spec = selectionMenu(selection(), SELECTION_ACTIONS);
  assert.equal(spec.title, '3 linhas marcadas');
  assert.deepEqual(labels(spec), [
    'Apontar Sim nas 3',
    'Apontar Não nas 3 e escolher a causa',
    '—',
    'Levar 3 para a semana 13',
    '—',
    'Desmarcar',
    '—',
    'Excluir 3 linhas',
  ]);
});

test('Marcadas: "Levar N" como o botão da barra, com o destino; chama o lote e some sem nada a levar', () => {
  // Alguma marcada fica de fora (já levada, sem o Não gravado, semana seguinte encerrada): "N de M", como na barra.
  assert.ok(labels(selectionMenu(selection({ carriable: 2 }), SELECTION_ACTIONS)).includes('Levar 2 de 3 para a semana 13'));
  // Com as Semanas vizinhas a seleção atravessa semanas: cada linha vai para a seguinte à dela.
  assert.ok(
    labels(selectionMenu(selection({ carryWeek: undefined }), SELECTION_ACTIONS)).includes('Levar 3 para a semana seguinte de cada uma'),
  );
  // Sem nada a levar entre as marcadas, o item não aparece (como o botão), e não sobra separador dobrado.
  assert.deepEqual(labels(selectionMenu(selection({ carriable: 0 }), SELECTION_ACTIONS)), [
    'Apontar Sim nas 3',
    'Apontar Não nas 3 e escolher a causa',
    '—',
    'Desmarcar',
    '—',
    'Excluir 3 linhas',
  ]);
  let carried = 0;
  const spec = selectionMenu(selection(), { ...SELECTION_ACTIONS, carry: () => void carried++ });
  item(spec, 'Levar 3 para a semana 13')?.onSelect?.();
  assert.equal(carried, 1);
  assert.equal(item(selectionMenu(selection({ busy: true }), SELECTION_ACTIONS), 'Levar 3 para a semana 13')?.disabled, true);
});

test('Marcadas: excluir conta só as editáveis e some sem nenhuma; gravando, tudo travado', () => {
  assert.ok(labels(selectionMenu(selection({ deletable: 1 }), SELECTION_ACTIONS)).includes('Excluir 1 linha'));
  assert.ok(!labels(selectionMenu(selection({ deletable: 0 }), SELECTION_ACTIONS)).some(label => label.startsWith('Excluir')));
  const busy = lines(selectionMenu(selection({ busy: true }), SELECTION_ACTIONS));
  assert.ok(busy.every(line => !('label' in line) || line.disabled));
});

test('Marcadas: todas já com Sim, o Sim fica com ✓ e travado, como o "Aplicar" da barra', () => {
  const spec = selectionMenu(selection({ allYes: true, yesWrites: false }), SELECTION_ACTIONS);
  assert.equal(item(spec, 'Apontar Sim nas 3')?.checked, true);
  assert.equal(item(spec, 'Apontar Sim nas 3')?.disabled, true);
  assert.equal(item(spec, 'Apontar Não nas 3 e escolher a causa')?.disabled, false);
});

test('Título e pergunta da Claudia, com e sem empresa', () => {
  assert.equal(rowMenuTitle('Reboco', ''), 'Reboco');
  assert.equal(
    rowClaudiaQuestion('Reboco', 'Construtora X', 12),
    'Sobre a atividade Reboco (Construtora X) na semana 12 do curto prazo: como ela está e o que fazer?',
  );
  assert.equal(rowClaudiaQuestion('Reboco', ' ', 12), 'Sobre a atividade Reboco na semana 12 do curto prazo: como ela está e o que fazer?');
});

test('PDF do menu geral: fechamento quando a semana tem apontamento, planejamento antes', () => {
  assert.equal(printKindOf([]), 'planejamento');
  assert.equal(printKindOf([{}, { fulfilled: undefined }]), 'planejamento');
  assert.equal(printKindOf([{}, { fulfilled: false }]), 'fechamento');
});
