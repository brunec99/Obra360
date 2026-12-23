import test from 'node:test';
import assert from 'node:assert/strict';
import { compactMenu } from '../src/domain/context-menu';
import type { ContextMenuItem, ContextMenuSpec } from '../src/modules/layout/context-menu';
import {
  lobAreaMenu,
  lobAreaMenuTitle,
  lobBlockMenu,
  lobBlockMenuTitle,
  lobBlockQuestion,
  lobMarkedMenu,
  usesMarkedMenu,
  type LobBlockMenuInput,
} from '../src/modules/longo-prazo/lob/lob-context-menu';

/* Menu do botão direito da Linha de Balanço (22/12/2026, modelo "Menu do botão direito", regras 5 a 10). */

const noop = () => {};
const lines = (spec: ContextMenuSpec) => compactMenu<ContextMenuItem>(spec.items);
const labels = (spec: ContextMenuSpec) => lines(spec).map(line => ('label' in line ? line.label : '—'));
const item = (spec: ContextMenuSpec, label: string) =>
  lines(spec).find((line): line is ContextMenuItem => 'label' in line && line.label === label);

const block = (patch: Partial<LobBlockMenuInput> = {}): LobBlockMenuInput => ({
  serviceName: 'Alvenaria',
  localName: '9º pav.',
  start: '2027-02-03',
  finish: '2027-02-14',
  milestone: false,
  predecessors: 2,
  packageBlocks: 12,
  marked: false,
  readOnly: false,
  locked: false,
  canPend: true,
  markShortcut: 'Mod+clique',
  claudia: { label: 'Perguntar à Claudia sobre este bloco', onSelect: noop },
  openTask: noop,
  editPackage: noop,
  toggleMark: noop,
  createPending: noop,
  deleteBlock: noop,
  unlock: noop,
  ...patch,
});

test('Bloco: título com serviço, local e datas; marco com o dia só', () => {
  assert.equal(lobBlockMenuTitle('Alvenaria', '9º pav.', '2027-02-03', '2027-02-14', false), 'Alvenaria · 9º pav. · 03/02 a 14/02');
  assert.equal(lobBlockMenuTitle('Habite-se', 'Obra inteira', '2027-11-30', '2027-11-30', true), 'Habite-se · Obra inteira · 30/11');
  assert.equal(lobBlockMenu(block()).title, 'Alvenaria · 9º pav. · 03/02 a 14/02');
});

test('Bloco: com edição e datas liberadas, a lista inteira na ordem do modelo', () => {
  assert.deepEqual(labels(lobBlockMenu(block())), [
    'Informações da tarefa',
    'Predecessoras (2)',
    'Lançar medição do bloco',
    '—',
    'Editar o pacote (12 blocos)',
    'Marcar o bloco',
    '—',
    'Criar pendência',
    'Perguntar à Claudia sobre este bloco',
    '—',
    'Excluir bloco',
  ]);
  const spec = lobBlockMenu(block());
  assert.equal(item(spec, 'Informações da tarefa')?.shortcut, 'Enter');
  assert.equal(item(spec, 'Marcar o bloco')?.shortcut, 'Mod+clique');
  assert.equal(item(spec, 'Excluir bloco')?.danger, true);
  // Excluir não tem atalho: o Delete da tela exclui os marcados, não o bloco do clique.
  assert.equal(item(spec, 'Excluir bloco')?.shortcut, undefined);
});

test('Bloco: Predecessoras e Lançar medição abrem a janela já na aba', () => {
  const tabs: Array<string | undefined> = [];
  const spec = lobBlockMenu(block({ openTask: tab => tabs.push(tab) }));
  item(spec, 'Informações da tarefa')?.onSelect?.();
  item(spec, 'Predecessoras (2)')?.onSelect?.();
  item(spec, 'Lançar medição do bloco')?.onSelect?.();
  assert.deepEqual(tabs, [undefined, 'predecessoras', 'medicao']);
});

test('Bloco: datas travadas tiram o que mexe no cronograma e põem "Liberar datas" no fim (regra 6)', () => {
  const spec = lobBlockMenu(block({ locked: true, marked: true }));
  assert.deepEqual(labels(spec), [
    'Informações da tarefa',
    'Predecessoras (2)',
    'Lançar medição do bloco',
    '—',
    'Desmarcar o bloco',
    '—',
    'Criar pendência',
    'Perguntar à Claudia sobre este bloco',
    '—',
    'Liberar datas',
  ]);
});

test('Bloco: em consulta (ou cenário adotado) só fica o que se vê, nem com a trava aparece "Liberar datas"', () => {
  assert.deepEqual(labels(lobBlockMenu(block({ readOnly: true, locked: true }))), [
    'Informações da tarefa',
    'Predecessoras (2)',
    '—',
    'Criar pendência',
    'Perguntar à Claudia sobre este bloco',
  ]);
  // Sem o Quadro de Restrições e sem Claudia, os separadores sobrando somem.
  assert.deepEqual(labels(lobBlockMenu(block({ readOnly: true, canPend: false, claudia: null }))), [
    'Informações da tarefa',
    'Predecessoras (2)',
  ]);
});

test('Bloco: marco diz "Excluir marco"; pacote de um bloco no singular; Tabela sem atalho do marcar', () => {
  const spec = lobBlockMenu(block({ milestone: true, packageBlocks: 1, markShortcut: undefined }));
  assert.ok(item(spec, 'Excluir marco'));
  assert.ok(item(spec, 'Editar o pacote (1 bloco)'));
  assert.equal(item(spec, 'Marcar o bloco')?.shortcut, undefined);
});

test('Claudia: a pergunta pronta do bloco', () => {
  assert.equal(
    lobBlockQuestion('Alvenaria', '9º pav.'),
    'Sobre o bloco Alvenaria · 9º pav. na Linha de Balanço: como está o avanço, as predecessoras e o que pode atrasar?',
  );
});

test('Marcados: o menu vale para os marcados só com 2 ou mais e o clique num deles (regra 7)', () => {
  const marked = new Set(['a', 'b']);
  assert.equal(usesMarkedMenu('a', marked, 2, false), true);
  assert.equal(usesMarkedMenu('c', marked, 2, false), false, 'fora da marcação vale o menu do bloco');
  assert.equal(usesMarkedMenu('a', new Set(['a']), 1, false), false, 'um marcado só: o menu do bloco');
  assert.equal(usesMarkedMenu('a', marked, 2, true), false, 'sem edição não há marcação');
});

test('Marcados: "Excluir N blocos" com o Delete e "Desmarcar", como a barra', () => {
  const spec = lobMarkedMenu({ marked: 3, deletable: 2, busy: false, deleteMarked: noop, unmark: noop });
  assert.equal(spec.title, '3 blocos marcados');
  assert.deepEqual(labels(spec), ['Excluir 2 blocos', 'Desmarcar']);
  assert.equal(item(spec, 'Excluir 2 blocos')?.shortcut, 'Delete');
  assert.equal(item(spec, 'Excluir 2 blocos')?.disabled, false);
  // Todos já medidos: o botão da barra fica apagado, e o item também.
  const measured = lobMarkedMenu({ marked: 2, deletable: 0, busy: false, deleteMarked: noop, unmark: noop });
  assert.equal(item(measured, 'Excluir 0 blocos')?.disabled, true);
});

test('Ponto vazio: local e dia no título, nova tarefa e fluxo só com edição, menu geral embaixo', () => {
  const area = (readOnly: boolean, canZoomIn = true) =>
    lobAreaMenu({
      localName: '9º pav.',
      date: '2027-02-03',
      readOnly,
      busy: false,
      canZoomIn,
      canZoomOut: true,
      newTask: noop,
      launchFlow: noop,
      goToday: noop,
      zoomIn: noop,
      zoomOut: noop,
    });
  assert.equal(lobAreaMenuTitle('9º pav.', '2027-02-03'), '9º pav. · 03/02/27');
  const editor = area(false);
  assert.equal(editor.title, '9º pav. · 03/02/27');
  assert.equal(editor.withGeneral, true);
  assert.deepEqual(labels(editor), ['Nova tarefa aqui', 'Lançar fluxo', '—', 'Ir para hoje', 'Aproximar', 'Afastar']);
  assert.equal(item(editor, 'Nova tarefa aqui')?.shortcut, 'Duplo clique');
  assert.equal(item(editor, 'Ir para hoje')?.shortcut, 'H');
  assert.deepEqual(labels(area(true)), ['Ir para hoje', 'Aproximar', 'Afastar']);
  assert.equal(item(area(false, false), 'Aproximar')?.disabled, true);
});
