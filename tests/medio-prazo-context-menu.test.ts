import test from 'node:test';
import assert from 'node:assert/strict';
import { compactMenu } from '../src/domain/context-menu';
import { taskMenuLines, taskMenuTitle, type TaskMenuEntry, type TaskMenuState } from '../src/modules/medio-prazo/task-menu';

/* Menu do botão direito da tarefa no médio prazo (22/12/2026, modelo "Menu do botão direito"). */

const base: TaskMenuState = {
  count: 1,
  canEdit: true,
  filtering: false,
  canMoveUp: true,
  canMoveDown: true,
  canPend: true,
  canCarry: true,
  onTimeline: false,
  ganttShown: true,
  canUnlock: false,
};
const menu = (state: Partial<TaskMenuState>) => compactMenu<TaskMenuEntry>(taskMenuLines({ ...base, ...state }));
const labels = (state: Partial<TaskMenuState>) => menu(state).map(line => ('label' in line ? line.label : '—'));
const entry = (state: Partial<TaskMenuState>, label: string) =>
  menu(state).find((line): line is TaskMenuEntry => 'label' in line && line.label === label);

test('Menu da tarefa: uma tarefa com a grade liberada, na ordem do modelo', () => {
  assert.deepEqual(labels({}), [
    'Informações da tarefa',
    '—',
    'Copiar',
    'Colar',
    '—',
    'Inserir tarefa abaixo',
    'Recuar tarefa',
    'Diminuir recuo',
    'Subir linha',
    'Descer linha',
    'Vincular (marque 2 ou mais)',
    'Desvincular',
    '—',
    'Criar pendência',
    'Levar para o curto prazo',
    'Adicionar à Linha do Tempo',
    'Rolar até a tarefa',
    'Perguntar à Claudia sobre esta tarefa',
    '—',
    'Excluir tarefa',
  ]);
});

test('Menu da tarefa: cada item mostra o atalho que já existe na grade (regra 8)', () => {
  const shortcuts = Object.fromEntries(menu({}).flatMap(line => ('label' in line && line.shortcut ? [[line.label, line.shortcut]] : [])));
  assert.deepEqual(shortcuts, {
    'Informações da tarefa': 'Shift+F2',
    Copiar: 'Mod+C',
    Colar: 'Mod+V',
    'Inserir tarefa abaixo': 'Insert',
    'Recuar tarefa': 'Alt+Shift+→',
    'Diminuir recuo': 'Alt+Shift+←',
    'Subir linha': 'Alt+Shift+↑',
    'Descer linha': 'Alt+Shift+↓',
    'Vincular (marque 2 ou mais)': 'Mod+F2',
    Desvincular: 'Mod+Shift+F2',
    'Rolar até a tarefa': 'Mod+Shift+F5',
    'Excluir tarefa': 'Delete',
  });
});

test('Menu da tarefa: com uma tarefa só, Vincular aparece apagado; Excluir em vermelho', () => {
  assert.equal(entry({}, 'Vincular (marque 2 ou mais)')?.disabled, true);
  assert.equal(entry({}, 'Excluir tarefa')?.danger, true);
});

test('Menu da tarefa: várias linhas marcadas dizem quantas e tiram o que só vale para uma (regra 7)', () => {
  assert.equal(taskMenuTitle(3, 7, 'Alvenaria'), '3 tarefas marcadas');
  assert.deepEqual(labels({ count: 3 }), [
    'Copiar',
    'Colar',
    '—',
    'Recuar tarefas',
    'Diminuir recuo',
    'Subir linhas',
    'Descer linhas',
    'Vincular em sequência',
    'Desvincular',
    '—',
    'Adicionar à Linha do Tempo',
    '—',
    'Excluir 3 tarefas',
  ]);
  assert.equal(entry({ count: 3 }, 'Vincular em sequência')?.disabled, undefined);
});

test('Menu da tarefa: título com o Id e o nome da tarefa', () => {
  assert.equal(taskMenuTitle(1, 7, 'Alvenaria 9º pav.'), '7 · Alvenaria 9º pav.');
  assert.equal(taskMenuTitle(1, 2, '  '), '2 · Sem nome');
});

test('Menu da tarefa: cadeado fechado mostra só o que não edita e "Liberar edição" no fim (regra 6)', () => {
  assert.deepEqual(labels({ canEdit: false, canUnlock: true }), [
    'Informações da tarefa',
    '—',
    'Copiar',
    '—',
    'Rolar até a tarefa',
    'Perguntar à Claudia sobre esta tarefa',
    '—',
    'Liberar edição',
  ]);
  // Papel Consulta e linha de base: sem cadeado para abrir.
  assert.deepEqual(labels({ canEdit: false }), [
    'Informações da tarefa',
    '—',
    'Copiar',
    '—',
    'Rolar até a tarefa',
    'Perguntar à Claudia sobre esta tarefa',
  ]);
  assert.deepEqual(labels({ canEdit: false, canUnlock: true, count: 2 }), ['Copiar', '—', 'Liberar edição']);
});

test('Menu da tarefa: com filtro saem inserir, recuar, mover, vincular e excluir, como na barra', () => {
  assert.deepEqual(labels({ filtering: true }), [
    'Informações da tarefa',
    '—',
    'Copiar',
    'Colar',
    '—',
    'Criar pendência',
    'Levar para o curto prazo',
    'Adicionar à Linha do Tempo',
    'Rolar até a tarefa',
    'Perguntar à Claudia sobre esta tarefa',
  ]);
});

test('Menu da tarefa: condições dos botões da barra valem item a item', () => {
  const sem = labels({ canMoveUp: false, canPend: false, canCarry: false, ganttShown: false, onTimeline: true });
  assert.ok(!sem.includes('Subir linha'));
  assert.ok(sem.includes('Descer linha'));
  assert.ok(!sem.includes('Criar pendência'));
  assert.ok(!sem.includes('Levar para o curto prazo'));
  assert.ok(!sem.includes('Rolar até a tarefa'));
  assert.ok(sem.includes('Remover da Linha do Tempo'));
  assert.ok(!sem.includes('Adicionar à Linha do Tempo'));
});
