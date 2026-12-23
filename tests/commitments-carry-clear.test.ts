import test from 'node:test';
import assert from 'node:assert/strict';
import { carryBlockOf, clearIsUndoable } from '../src/modules/curto-prazo/commitments-overview';

/* Curto prazo, 23/12/2026: o que tira uma linha marcada do "Levar N" da barra, pelas regras do botão "Levar ›" da
 * linha, e quando o "Limpar" pode dispensar a janela de confirmação (só quando o Desfazer devolve o apontamento). */

test('Levar N: a linha com o Não gravado vai, como no botão da linha', () => {
  assert.equal(carryBlockOf({ fulfilled: false }, true, false, false), undefined);
});

test('Levar N: fora das Semanas vizinhas, linha com Sim ou sem Status fica de fora (estado)', () => {
  assert.equal(carryBlockOf({ fulfilled: true }, true, false, false), 'estado');
  assert.equal(carryBlockOf({}, true, false, false), 'estado');
});

test('Levar N: com as Semanas vizinhas qualquer linha vai, não só a do Não', () => {
  assert.equal(carryBlockOf({ fulfilled: true }, true, true, false), undefined);
  assert.equal(carryBlockOf({}, true, true, false), undefined);
  assert.equal(carryBlockOf({ fulfilled: false }, true, true, false), undefined);
});

test('Levar N: semana seguinte encerrada para a pessoa (ou leitor) barra antes de tudo (trava)', () => {
  assert.equal(carryBlockOf({ fulfilled: false }, false, false, false), 'trava');
  assert.equal(carryBlockOf({ fulfilled: false }, false, true, true), 'trava');
  assert.equal(carryBlockOf({}, false, false, false), 'trava');
});

test('Levar N: a linha que já existe na semana seguinte fica de fora do lote (levada)', () => {
  assert.equal(carryBlockOf({ fulfilled: false }, true, false, true), 'levada');
  assert.equal(carryBlockOf({ fulfilled: true }, true, true, true), 'levada');
  // Sem poder ser levada pelo estado, o motivo é o estado, e não o "já levada".
  assert.equal(carryBlockOf({ fulfilled: true }, true, false, true), 'estado');
});

test('Limpar sem perguntar: Sim, e Não com causa da lista, voltam pelo Desfazer', () => {
  assert.equal(clearIsUndoable({ fulfilled: true }), true);
  assert.equal(clearIsUndoable({ fulfilled: false, cause: 'Retrabalho' }), true);
  assert.equal(clearIsUndoable({ fulfilled: false, cause: 'Falta de Material' }), true);
});

test('Limpar continua perguntando: Não sem causa, ou com causa fora da lista, o servidor não regrava', () => {
  assert.equal(clearIsUndoable({ fulfilled: false }), false);
  assert.equal(clearIsUndoable({ fulfilled: false, cause: 'Causa antiga' as never }), false);
  assert.equal(clearIsUndoable({ fulfilled: false, cause: '' as never }), false);
});
