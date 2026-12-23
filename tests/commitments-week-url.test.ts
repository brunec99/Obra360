import test from 'node:test';
import assert from 'node:assert/strict';
import { weekFromQuery, weekQuery } from '../src/modules/curto-prazo/commitments-overview';

/* Semana analisada no endereço da planilha do curto prazo (23/12/2026): `?semana=AAAA-MM-DD`. O que a tela lê do
 * parâmetro e o que ela escreve de volta ao trocar a semana, sem mexer nos outros parâmetros da página. */

const CURRENT = '2026-12-21'; // segunda-feira

test('?semana= com a segunda-feira da semana vale como veio', () => {
  assert.equal(weekFromQuery('2026-12-14'), '2026-12-14');
  assert.equal(weekFromQuery(CURRENT), CURRENT);
});

test('?semana= com outro dia da semana cai na segunda-feira dela', () => {
  assert.equal(weekFromQuery('2026-12-16'), '2026-12-14'); // quarta
  assert.equal(weekFromQuery('2026-12-19'), '2026-12-14'); // sábado
  assert.equal(weekFromQuery('2026-12-20'), '2026-12-14'); // domingo fecha a semana que começou na segunda
});

test('sem parâmetro, vazio ou fora do formato: nada pedido (vale a semana atual)', () => {
  for (const value of [null, undefined, '', 'atual', '14/12/2026', '2026-12', '2026-12-14T00:00', ' 2026-12-14', '20261214'])
    assert.equal(weekFromQuery(value), '', String(value));
});

test('data que não existe não é semana', () => {
  assert.equal(weekFromQuery('2026-13-01'), '');
  assert.equal(weekFromQuery('2026-02-31'), '');
  assert.equal(weekFromQuery('2026-00-10'), '');
});

test('trocar para outra semana escreve o parâmetro', () => {
  assert.equal(weekQuery('', '2026-12-14', CURRENT), '?semana=2026-12-14');
  assert.equal(weekQuery('?semana=2026-12-07', '2026-12-14', CURRENT), '?semana=2026-12-14');
});

test('voltar à semana atual tira o parâmetro: o endereço limpo é o que abre a semana de agora', () => {
  assert.equal(weekQuery('?semana=2026-12-14', CURRENT, CURRENT), '');
  assert.equal(weekQuery('', CURRENT, CURRENT), '');
  assert.equal(weekQuery('?semana=2026-12-14', '', CURRENT), '');
});

test('os outros parâmetros da página ficam como estão', () => {
  assert.equal(weekQuery('?secao=planilha', '2026-12-14', CURRENT), '?secao=planilha&semana=2026-12-14');
  assert.equal(weekQuery('?secao=planilha&semana=2026-12-07&x=1', '2026-12-14', CURRENT), '?secao=planilha&semana=2026-12-14&x=1');
  assert.equal(weekQuery('?secao=planilha&semana=2026-12-07&x=1', CURRENT, CURRENT), '?secao=planilha&x=1');
});

test('o que a tela escreve, ela lê de volta igual', () => {
  const query = weekQuery('?secao=planilha', '2026-12-14', CURRENT);
  assert.equal(weekFromQuery(new URLSearchParams(query).get('semana')), '2026-12-14');
});
