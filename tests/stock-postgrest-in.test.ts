import test from 'node:test';
import assert from 'node:assert/strict';
import { postgrestInList } from '../src/infrastructure/repositories/supabase/stock-repository';

// 01/12/2026, Blentt: nomes com polegada e parênteses embaralhavam a lista do `.in()` do supabase-js e a aba
// 2.5 não abria. Cada texto vai entre aspas, com as aspas e as barras invertidas de dentro escapadas.

test('postgrestInList põe cada texto entre aspas e escapa a aspa da polegada', () => {
  assert.equal(
    postgrestInList(['porca sextavada 1/4" (sienge 5324)', 'cabo flexivel (pvc) - 750v 70°c 2,5 mm² / amarelo']),
    '("porca sextavada 1/4\\" (sienge 5324)","cabo flexivel (pvc) - 750v 70°c 2,5 mm² / amarelo")',
  );
});

test('postgrestInList escapa a barra invertida antes da aspa e deixa números sem aspas', () => {
  assert.equal(postgrestInList(['a\\b', 'c"d', 12, 'simples']), '("a\\\\b","c\\"d",12,"simples")');
});

test('postgrestInList com um valor só e com texto vazio', () => {
  assert.equal(postgrestInList(['x']), '("x")');
  assert.equal(postgrestInList(['']), '("")');
});
