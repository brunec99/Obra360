import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedEmail, isExternalEmail } from '../src/application/access-request';

/* Domínios das contas (o pedido de acesso da tela de login saiu em 01/12/2026, com a entrada só pelo Portal). */

test('contas da Takt também são da empresa; domínio parecido ou subdomínio não (28/10/2026)', () => {
  assert.equal(isAllowedEmail('ana@atrincorporadora.com.br'), true);
  assert.equal(isAllowedEmail(' Joao.Silva@TaktEngenharia.com.br '), true);
  assert.equal(isAllowedEmail('ana@gmail.com'), false);
  assert.equal(isAllowedEmail('ana@taktengenharia.com.br.evil.com'), false);
  assert.equal(isAllowedEmail('ana@obra.taktengenharia.com.br'), false);
  assert.equal(isAllowedEmail('ana@faketaktengenharia.com.br'), false);
  assert.equal(isAllowedEmail(null), false);
});

test('conta externa: e-mail válido fora dos dois domínios; não vale para ATR, Takt nem texto que não é e-mail', () => {
  assert.equal(isExternalEmail(' Obras@Gmail.com '), true);
  assert.equal(isExternalEmail('ana@taktengenharia.com.br.evil.com'), true);
  assert.equal(isExternalEmail('ana@atrincorporadora.com.br'), false);
  assert.equal(isExternalEmail('joao@taktengenharia.com.br'), false);
  assert.equal(isExternalEmail('semarroba'), false);
  assert.equal(isExternalEmail('a@b'), false);
  assert.equal(isExternalEmail(null), false);
});
