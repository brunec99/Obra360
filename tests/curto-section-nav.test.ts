import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionHref } from '../src/modules/curto-prazo/section-nav';

/* Curto prazo (23/12/2026): a semana analisada (`?semana=`) atravessa a troca de seção. Antes, ir ao Fechamento e
 * voltar pela aba "Planilha da semana" devolvia a planilha à semana atual. */

const BASE = '/obras/w1/curto-prazo';

test('sem semana no endereço, os endereços das seções são os de sempre', () => {
  assert.equal(sectionHref(BASE, 'planilha', ''), BASE);
  assert.equal(sectionHref(BASE, 'fechamento', ''), `${BASE}?secao=fechamento`);
  assert.equal(sectionHref(BASE, 'planilha', '?secao=fechamento'), BASE);
});

test('a semana analisada vai junto para o Fechamento e volta para a planilha', () => {
  assert.equal(sectionHref(BASE, 'fechamento', '?semana=2026-12-14'), `${BASE}?secao=fechamento&semana=2026-12-14`);
  assert.equal(sectionHref(BASE, 'planilha', '?secao=fechamento&semana=2026-12-14'), `${BASE}?semana=2026-12-14`);
  // O `useSearchParams().toString()` vem sem a interrogação.
  assert.equal(sectionHref(BASE, 'planilha', 'secao=fechamento&semana=2026-12-14'), `${BASE}?semana=2026-12-14`);
});

test('só a semana atravessa: os outros parâmetros não passam de uma seção para a outra, como antes', () => {
  assert.equal(sectionHref(BASE, 'fechamento', '?x=1&semana=2026-12-14&secao=planilha'), `${BASE}?secao=fechamento&semana=2026-12-14`);
  assert.equal(sectionHref(BASE, 'planilha', '?x=1'), BASE);
});

test('valor que não tem forma de data não é levado adiante', () => {
  assert.equal(sectionHref(BASE, 'fechamento', '?semana=abc'), `${BASE}?secao=fechamento`);
  assert.equal(sectionHref(BASE, 'planilha', '?semana='), BASE);
  assert.equal(sectionHref(BASE, 'planilha', '?semana=2026-12-14%22%3E'), BASE);
});
