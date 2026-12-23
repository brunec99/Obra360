import test from 'node:test';
import assert from 'node:assert/strict';
import { compactMenu, formatShortcut, nextEnabled, placeMenu, placeSubmenu } from '../src/domain/context-menu';

type Item = { label: string };
const sep = { type: 'separator' } as const;
const labels = (lines: Array<Item | { type: 'separator' }>) => lines.map(line => ('label' in line ? line.label : '—'));

test('Menu: linhas vazias somem e os separadores sobrando também (regra 6)', () => {
  const editavel = false;
  const lines = compactMenu<Item>([
    sep,
    { label: 'Informações da tarefa' },
    sep,
    editavel && { label: 'Recuar tarefa' },
    null,
    sep,
    { label: 'Criar pendência' },
    sep,
    undefined,
    sep,
  ]);
  assert.deepEqual(labels(lines), ['Informações da tarefa', '—', 'Criar pendência']);
});

test('Menu: lista só de separadores fica vazia', () => {
  assert.deepEqual(compactMenu<Item>([sep, false, sep]), []);
});

test('Posição: abre no ponto do clique quando cabe', () => {
  assert.deepEqual(placeMenu({ x: 100, y: 120 }, { width: 300, height: 200 }, { width: 1280, height: 800 }), { left: 100, top: 120 });
});

test('Posição: perto da borda direita e de baixo, abre para a esquerda e para cima (regra 9)', () => {
  assert.deepEqual(placeMenu({ x: 1200, y: 700 }, { width: 300, height: 200 }, { width: 1280, height: 800 }), { left: 900, top: 500 });
});

test('Posição: menu mais alto que a janela fica preso à margem de cima', () => {
  assert.deepEqual(placeMenu({ x: 10, y: 300 }, { width: 200, height: 900 }, { width: 1280, height: 800 }), { left: 10, top: 8 });
});

test('Posição: clique quase no canto esquerdo não deixa o menu sair da tela', () => {
  assert.deepEqual(placeMenu({ x: 2, y: 2 }, { width: 200, height: 100 }, { width: 1280, height: 800 }), { left: 8, top: 8 });
});

test('Submenu: abre à direita da linha e, sem espaço, à esquerda do menu', () => {
  const viewport = { width: 1280, height: 800 };
  assert.deepEqual(placeSubmenu({ left: 100, right: 400, top: 200 }, { width: 200, height: 160 }, viewport), { left: 396, top: 196 });
  assert.deepEqual(placeSubmenu({ left: 900, right: 1200, top: 200 }, { width: 200, height: 160 }, viewport), { left: 704, top: 196 });
});

test('Atalhos: Windows mostra Ctrl, Mac troca pelos símbolos', () => {
  assert.equal(formatShortcut('Mod+C', false), 'Ctrl+C');
  assert.equal(formatShortcut('Ctrl+Shift+F5', false), 'Ctrl+Shift+F5');
  assert.equal(formatShortcut('Mod+C', true), '⌘C');
  assert.equal(formatShortcut('Alt+Shift+→', true), '⌥⇧→');
  assert.equal(formatShortcut('Ctrl+F2', true), '⌃F2');
  assert.equal(formatShortcut('Shift+F2', true), '⇧F2');
  assert.equal(formatShortcut('Mod+clique', true), '⌘+clique');
  assert.equal(formatShortcut('Mod+clique', false), 'Ctrl+clique');
  assert.equal(formatShortcut('Delete', true), 'Delete');
  assert.equal(formatShortcut('+', true), '+');
});

test('Teclado: setas pulam os itens apagados e dão a volta', () => {
  const disabled = [false, true, false, false];
  assert.equal(nextEnabled(disabled, -1, 1), 0);
  assert.equal(nextEnabled(disabled, 0, 1), 2);
  assert.equal(nextEnabled(disabled, 3, 1), 0);
  assert.equal(nextEnabled(disabled, 0, -1), 3);
  assert.equal(nextEnabled([true, true], -1, 1), -1);
});
