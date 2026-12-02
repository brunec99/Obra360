import test from 'node:test';
import assert from 'node:assert/strict';
import type { PlanDependency, PlanTask } from '../src/domain/entities';
import { blockEnd, moveTasks, sortByStart, stepTarget } from '../src/modules/medio-prazo/schedule-sheet';

/** Arrastar linhas e ordenar por início no médio prazo (02/12/2026, pedido do Daniel no Blentt: "as
 * linhas não podem ser arrastadas, dessa forma não consigo organizar o gráfico e a tabela de forma
 * cronológica"). */

function task(id: string, level: number, start = '2026-12-01', end = start): PlanTask {
  return {
    id,
    level,
    name: id,
    progress: 0,
    order: 0,
    planId: 'plan',
    plannedStart: start,
    plannedEnd: end,
    createdAt: '',
    updatedAt: '',
  };
}
const link = (from: string, to: string): PlanDependency => ({
  id: `${from}>${to}`,
  predecessorId: from,
  successorId: to,
  type: 'TI',
  lagDays: 0,
  lagBusiness: true,
  createdAt: '',
  updatedAt: '',
});
/** "a0 b1" = id e nível, na ordem da lista. */
const shape = (tasks: PlanTask[]) => tasks.map(t => `${t.id}${t.level}`).join(' ');
const at = (tasks: PlanTask[], id: string) => tasks.findIndex(t => t.id === id);

test('linha solta sobe para cima de outra, a ordem é renumerada e a entrada não muda', () => {
  const tasks = [task('a', 0), task('b', 0), task('c', 0), task('d', 0)];
  const out = moveTasks(tasks, 3, 3, 1, 'before');
  assert.equal(out.moved, true);
  assert.equal(shape(out.tasks), 'a0 d0 b0 c0');
  assert.deepEqual(
    out.tasks.map(t => t.order),
    [1, 2, 3, 4],
  );
  assert.equal(shape(tasks), 'a0 b0 c0 d0');
});

test('linha desce para baixo de outra', () => {
  const tasks = [task('a', 0), task('b', 0), task('c', 0), task('d', 0)];
  assert.equal(shape(moveTasks(tasks, 0, 0, 2, 'after').tasks), 'b0 c0 a0 d0');
});

test('resumo leva as subtarefas, mesmo recolhidas, e a estrutura relativa se mantém', () => {
  // S0 [a1 [x2] b1] T0 [c1]: leva S para depois de T (T recolhido).
  const tasks = [task('S', 0), task('a', 1), task('x', 2), task('b', 1), task('T', 0), task('c', 1)];
  const out = moveTasks(tasks, 0, 0, at(tasks, 'T'), 'after', [], false);
  assert.equal(shape(out.tasks), 'T0 c1 S0 a1 x2 b1');
});

test('soltar abaixo de um resumo aberto faz da linha a primeira subtarefa dele', () => {
  const tasks = [task('S', 0), task('a', 1), task('b', 1), task('z', 0)];
  assert.equal(shape(moveTasks(tasks, 3, 3, 0, 'after').tasks), 'S0 z1 a1 b1');
  // Recolhido: vai para depois das subtarefas, no nível do resumo.
  assert.equal(shape(moveTasks(tasks, 3, 3, 0, 'after', [], false).tasks), 'S0 a1 b1 z0');
});

test('a linha entra no nível da linha de destino: sai de um grupo e entra em outro', () => {
  // S0 [a1 b1] T0 [c1 d1]
  const tasks = [task('S', 0), task('a', 1), task('b', 1), task('T', 0), task('c', 1), task('d', 1)];
  // b para antes de d: vira irmã de d, dentro de T.
  assert.equal(shape(moveTasks(tasks, 2, 2, at(tasks, 'd'), 'before').tasks), 'S0 a1 T0 c1 b1 d1');
  // c para antes de S: sobe ao nível 0.
  assert.equal(shape(moveTasks(tasks, 4, 4, 0, 'before').tasks), 'c0 S0 a1 b1 T0 d1');
  // b para antes de T, logo abaixo dela mesma: sai do grupo no mesmo lugar.
  assert.equal(shape(moveTasks(tasks, 2, 2, at(tasks, 'T'), 'before').tasks), 'S0 a1 b0 T0 c1 d1');
});

test('nenhuma linha vira resumo sem querer; o resumo que fica sem subtarefa volta a ser tarefa', () => {
  const tasks = [task('S', 0), task('a', 1), task('t', 0), task('u', 0)];
  const out = moveTasks(tasks, 1, 1, at(tasks, 'u'), 'after');
  assert.equal(shape(out.tasks), 'S0 t0 u0 a0');
  // Toda linha fica no máximo um nível abaixo da de cima, como o servidor exige.
  out.tasks.forEach((t, i) => assert.ok(t.level <= (i ? out.tasks[i - 1].level + 1 : 0)));
});

test('intervalo selecionado anda junto, com as subtarefas da última linha', () => {
  // a0 b0 S0 [c1] d0 e0: leva de b até S (com c) para depois de e.
  const tasks = [task('a', 0), task('b', 0), task('S', 0), task('c', 1), task('d', 0), task('e', 0)];
  assert.equal(blockEnd(tasks, 1, 2), 4);
  assert.equal(shape(moveTasks(tasks, 1, 2, at(tasks, 'e'), 'after').tasks), 'a0 d0 e0 b0 S0 c1');
});

test('soltar no próprio bloco ou no mesmo lugar não muda nada', () => {
  const tasks = [task('a', 0), task('S', 0), task('b', 1), task('c', 0)];
  const inside = moveTasks(tasks, 1, 1, 2, 'after');
  assert.equal(inside.moved, false);
  assert.equal(inside.tasks, tasks);
  assert.equal(moveTasks(tasks, 0, 0, 1, 'before').moved, false);
  assert.equal(moveTasks(tasks, 3, 3, 1, 'after', [], false).moved, false);
});

test('seleção que sai do resumo para fora dele é recusada com frase curta', () => {
  const tasks = [task('S', 0), task('a', 1), task('b', 0), task('c', 0)];
  const out = moveTasks(tasks, 1, 2, 3, 'after');
  assert.equal(out.moved, false);
  assert.match(out.error ?? '', /nível mais alto/);
  assert.equal(out.tasks, tasks);
});

test('vínculos seguem as tarefas; sai só o que liga o resumo às próprias subtarefas', () => {
  // S0 [a1] b0 c0, S → b e b → c. Levar b para dentro de S deixaria S ligado à própria subtarefa.
  const tasks = [task('S', 0), task('a', 1), task('b', 0), task('c', 0)];
  const links = [link('S', 'b'), link('b', 'c')];
  const out = moveTasks(tasks, 2, 2, at(tasks, 'a'), 'after', links);
  assert.equal(shape(out.tasks), 'S0 a1 b1 c0');
  assert.deepEqual(
    out.links.map(l => l.id),
    ['b>c'],
  );
  assert.equal(out.dropped, 1);
  // Sem conflito de estrutura, todos ficam.
  const plain = moveTasks(tasks, 3, 3, 0, 'before', links);
  assert.equal(plain.links.length, 2);
  assert.equal(plain.dropped, undefined);
});

test('Alt+Shift+↑/↓ troca com a irmã, sai do grupo pela ponta e entra no grupo vizinho', () => {
  // a0 S0 [b1 c1] d0
  const rows = [task('a', 0), task('S', 0), task('b', 1), task('c', 1), task('d', 0)];
  // c sobe: troca com b.
  assert.deepEqual(stepTarget(rows, 3, 3, -1), { id: 'b', edge: 'before', intoSummary: false });
  // b sobe: sai do grupo para cima do resumo.
  assert.deepEqual(stepTarget(rows, 2, 2, -1), { id: 'S', edge: 'before', intoSummary: false });
  // c desce: sai do grupo, logo depois dele.
  assert.deepEqual(stepTarget(rows, 3, 3, 1), { id: 'S', edge: 'after', intoSummary: false });
  // d sobe: entra no fim do grupo de cima.
  assert.deepEqual(stepTarget(rows, 4, 4, -1), { id: 'c', edge: 'after', intoSummary: false });
  // a desce: entra no começo do grupo aberto de baixo; recolhido, passa por ele.
  assert.deepEqual(stepTarget(rows, 0, 0, 1), { id: 'S', edge: 'after', intoSummary: true });
  assert.deepEqual(stepTarget(rows, 0, 0, 1, ['S']), { id: 'S', edge: 'after', intoSummary: false });
  // Pontas: primeira linha não sobe, última no nível 0 não desce.
  assert.equal(stepTarget(rows, 0, 0, -1), undefined);
  assert.equal(stepTarget(rows, 4, 4, 1), undefined);
});

test('o passo do teclado aplicado pelo moveTasks dá o resultado esperado', () => {
  const tasks = [task('a', 0), task('S', 0), task('b', 1), task('c', 1), task('d', 0)];
  const apply = (from: number, delta: -1 | 1, folded: string[] = []) => {
    const step = stepTarget(tasks, from, from, delta, folded)!;
    return shape(moveTasks(tasks, from, from, at(tasks, step.id), step.edge, [], step.intoSummary).tasks);
  };
  assert.equal(apply(3, -1), 'a0 S0 c1 b1 d0');
  assert.equal(apply(2, -1), 'a0 b0 S0 c1 d0');
  assert.equal(apply(3, 1), 'a0 S0 b1 c0 d0');
  assert.equal(apply(4, -1), 'a0 S0 b1 c1 d1');
  assert.equal(apply(0, 1), 'S0 a1 b1 c1 d0');
});

test('ordenar por início: cada grupo em ordem de início, depois de término, sem mudar níveis', () => {
  // 2º PAV [massa 03/12, pintura 01/12, contramarco 01/12 até 02/12], 1º PAV [x 20/11]
  const tasks = [
    task('P2', 0, '2026-12-01', '2026-12-05'),
    task('massa', 1, '2026-12-03'),
    task('pintura', 1, '2026-12-01', '2026-12-04'),
    task('contramarco', 1, '2026-12-01', '2026-12-02'),
    task('P1', 0, '2026-11-20'),
    task('x', 1, '2026-11-20'),
  ];
  const sorted = sortByStart(
    tasks,
    t => t.plannedStart,
    t => t.plannedEnd,
  );
  assert.equal(shape(sorted), 'P10 x1 P20 contramarco1 pintura1 massa1');
  assert.deepEqual(
    sorted.map(t => t.order),
    [1, 2, 3, 4, 5, 6],
  );
});

test('ordenar por início mantém a ordem atual no empate e não mexe no que já está em ordem', () => {
  const tasks = [task('b', 0), task('a', 0), task('c', 0, '2026-12-02')];
  assert.equal(
    shape(
      sortByStart(
        tasks,
        t => t.plannedStart,
        t => t.plannedEnd,
      ),
    ),
    'b0 a0 c0',
  );
});
