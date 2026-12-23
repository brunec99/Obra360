import test from 'node:test';
import assert from 'node:assert/strict';
import { compactMenu } from '../src/domain/context-menu';
import type { PendingCard, PendingStatus, PendingTag } from '../src/domain/pending-board';
import type { ContextMenuItem, ContextMenuLine } from '../src/modules/layout/context-menu';
import {
  cardClaudiaQuestion,
  cardMenu,
  columnMenu,
  deleteCardConfirmation,
  moveLabel,
  type CardMenuActions,
} from '../src/modules/pendencias/pending-menu';
import { applyTag } from '../src/modules/pendencias/pending-view';

// Menu do botão direito no Quadro de Restrições (22/12/2026, modelo "Menu do botão direito").

const labels = (lines: readonly ContextMenuLine[]) => compactMenu<ContextMenuItem>(lines).map(line => ('label' in line ? line.label : '—'));
const item = (lines: readonly ContextMenuLine[], label: string) =>
  compactMenu<ContextMenuItem>(lines).find((line): line is ContextMenuItem => 'label' in line && line.label === label);

function actions(overrides: Partial<CardMenuActions> = {}) {
  const calls: string[] = [];
  const base: CardMenuActions = {
    open: () => calls.push('open'),
    move: (status: PendingStatus) => calls.push(`move:${status}`),
    reassign: () => calls.push('reassign'),
    setTag: (tag: PendingTag) => calls.push(`tag:${tag}`),
    copyLink: () => calls.push('link'),
    remove: () => calls.push('remove'),
    claudia: { label: 'Perguntar à Claudia sobre esta pendência', onSelect: () => calls.push('claudia') },
    ...overrides,
  };
  return { calls, actions: base };
}

const card = { title: 'Contratar a grua', status: 'doing' as const, tag: 'eqp' as const };

test('Card: título e itens na ordem aprovada, com Excluir para quem pode', () => {
  const spec = cardMenu(card, actions().actions);
  assert.equal(spec.title, 'Contratar a grua');
  assert.equal(spec.withGeneral, undefined);
  assert.deepEqual(labels(spec.items), [
    'Abrir o card',
    '—',
    'Mover para',
    'Trocar o responsável',
    'Etiqueta',
    '—',
    'Copiar o link do card',
    'Perguntar à Claudia sobre esta pendência',
    '—',
    'Excluir card',
  ]);
  assert.equal(item(spec.items, 'Abrir o card')?.shortcut, 'Enter');
  assert.equal(item(spec.items, 'Excluir card')?.danger, true);
});

test('Card de outra pessoa e sem Claudia: Excluir e Claudia somem, sem separador sobrando (regra 6)', () => {
  const spec = cardMenu(card, actions({ remove: undefined, claudia: null }).actions);
  assert.deepEqual(labels(spec.items), [
    'Abrir o card',
    '—',
    'Mover para',
    'Trocar o responsável',
    'Etiqueta',
    '—',
    'Copiar o link do card',
  ]);
});

test('Mover para: as cinco colunas na ordem do quadro, reticências nas que pedem motivo, ✓ e sem ação na atual', () => {
  const { calls, actions: a } = actions();
  const submenu = compactMenu<ContextMenuItem>(item(cardMenu(card, a).items, 'Mover para')?.submenu ?? []) as ContextMenuItem[];
  assert.deepEqual(
    submenu.map(line => line.label),
    ['A fazer', 'Fazendo', 'Pausado…', 'Concluído', 'Cancelado…'],
  );
  assert.deepEqual(
    submenu.map(line => line.checked),
    [false, true, false, false, false],
  );
  assert.equal(submenu[1].onSelect, undefined);
  submenu[2].onSelect?.();
  submenu[3].onSelect?.();
  assert.deepEqual(calls, ['move:paused', 'move:done']);
  assert.equal(moveLabel('todo'), 'A fazer');
  assert.equal(moveLabel('cancelled'), 'Cancelado…');
});

test('Etiqueta: as cinco na ordem do seletor, ✓ e sem ação na atual; card antigo sem etiqueta não marca nenhuma', () => {
  const { calls, actions: a } = actions();
  const submenu = compactMenu<ContextMenuItem>(item(cardMenu(card, a).items, 'Etiqueta')?.submenu ?? []) as ContextMenuItem[];
  assert.deepEqual(
    submenu.map(line => line.label),
    ['MAT', 'EQP', 'MO', 'SST', 'Método'],
  );
  assert.deepEqual(
    submenu.map(line => line.checked),
    [false, true, false, false, false],
  );
  assert.equal(submenu[1].onSelect, undefined);
  submenu[3].onSelect?.();
  assert.deepEqual(calls, ['tag:sst']);

  const old = compactMenu<ContextMenuItem>(
    item(cardMenu({ ...card, tag: undefined }, a).items, 'Etiqueta')?.submenu ?? [],
  ) as ContextMenuItem[];
  assert.ok(old.every(line => line.checked === false && typeof line.onSelect === 'function'));
});

test('Card: cada item chama a ação do quadro', () => {
  const { calls, actions: a } = actions();
  const spec = cardMenu(card, a);
  for (const label of ['Abrir o card', 'Trocar o responsável', 'Copiar o link do card', 'Excluir card'])
    item(spec.items, label)?.onSelect?.();
  assert.deepEqual(calls, ['open', 'reassign', 'link', 'remove']);
});

test('Coluna: "Nova pendência" só em A fazer, "Limpar filtros" só com filtro, sempre com o menu geral', () => {
  const noop = () => {};
  const todo = columnMenu('todo', { create: noop });
  assert.equal(todo.title, 'Coluna A fazer');
  assert.equal(todo.withGeneral, true);
  assert.deepEqual(labels(todo.items), ['Nova pendência']);
  assert.deepEqual(labels(columnMenu('todo', { create: noop, clearFilters: noop }).items), ['Nova pendência', 'Limpar filtros']);
  assert.deepEqual(labels(columnMenu('doing', { create: noop, clearFilters: noop }).items), ['Limpar filtros']);
  const paused = columnMenu('paused', { create: noop });
  assert.equal(paused.title, 'Coluna Pausado');
  assert.deepEqual(labels(paused.items), []);
  assert.equal(paused.withGeneral, true);
});

test('Claudia, confirmação de excluir e etiqueta otimista', () => {
  assert.equal(
    cardClaudiaQuestion('Contratar a grua'),
    'Sobre a pendência "Contratar a grua" no Quadro de Restrições: o que falta para resolver e o que ela está travando?',
  );
  assert.deepEqual(deleteCardConfirmation('Contratar a grua'), {
    title: 'Excluir este card?',
    description: '“Contratar a grua” sai do quadro com a conversa e as checklists. Não dá para desfazer.',
    confirmLabel: 'Excluir card',
    tone: 'danger',
  });
  const cards = [
    { id: 'a', tag: 'mat' },
    { id: 'b', tag: undefined },
  ] as PendingCard[];
  const next = applyTag({ admin: false, cards }, 'b', 'mo');
  assert.deepEqual(
    next.cards.map(c => c.tag),
    ['mat', 'mo'],
  );
  assert.equal(next.admin, false);
  assert.equal(cards[1].tag, undefined);
});
