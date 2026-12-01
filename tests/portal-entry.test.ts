import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { PORTAL_URL, RETURN_COOKIE, clearReturnCookie, redirectToPortal, safeReturnPath } from '../src/infrastructure/auth/portal-entry';

// Entrada só pelo Portal (01/12/2026): o caminho de volta é sempre interno, e o desvio leva ao Portal.

test('caminho de volta: só caminho interno; endereço de outro site, barra invertida e entrada/saída não valem', () => {
  assert.equal(safeReturnPath('/obras/abc/restricoes?card=1'), '/obras/abc/restricoes?card=1');
  assert.equal(safeReturnPath('/campo/diario'), '/campo/diario');
  assert.equal(safeReturnPath('/obras/abc?_rsc=xyz&x=1'), '/obras/abc?x=1');
  assert.equal(safeReturnPath('//atacante.example/x'), null);
  assert.equal(safeReturnPath('/\\atacante.example'), null);
  assert.equal(safeReturnPath('https://atacante.example/obras'), null);
  assert.equal(safeReturnPath('obras'), null);
  assert.equal(safeReturnPath('/obras\n/x'), null);
  assert.equal(safeReturnPath('/login?redirect=/obras'), null);
  assert.equal(safeReturnPath('/portal-login'), null);
  assert.equal(safeReturnPath('/auth/callback?code=1'), null);
  assert.equal(safeReturnPath('/loginho'), '/loginho');
  assert.equal(safeReturnPath(undefined), null);
  assert.equal(safeReturnPath('/' + 'x'.repeat(3000)), null);
});

test('desvio ao Portal: 303 para o Portal, com o caminho num cookie curto que só /portal-login lê', () => {
  const pedido = new NextRequest('http://127.0.0.1:3000/obras/abc', { headers: { 'x-forwarded-proto': 'https' } });
  const resposta = redirectToPortal(pedido, '/obras/abc?card=9');
  assert.equal(resposta.status, 303);
  assert.equal(resposta.headers.get('location'), `${PORTAL_URL}/`);
  const cookie = resposta.cookies.get(RETURN_COOKIE);
  assert.equal(cookie?.value, '/obras/abc?card=9');
  assert.equal(cookie?.path, '/portal-login');
  assert.equal(cookie?.httpOnly, true);
  assert.equal(cookie?.secure, true);
  assert.equal(cookie?.maxAge, 900);
});

test('desvio ao Portal sem caminho, com o destino padrão ou inválido: não grava cookie', () => {
  const pedido = new NextRequest('http://127.0.0.1:3000/');
  assert.equal(redirectToPortal(pedido, null).cookies.get(RETURN_COOKIE), undefined);
  assert.equal(redirectToPortal(pedido, '/obras').cookies.get(RETURN_COOKIE), undefined);
  assert.equal(redirectToPortal(pedido, '//atacante.example').cookies.get(RETURN_COOKIE), undefined);
  // Pedido por http puro (desenvolvimento): o cookie não é Secure.
  assert.equal(redirectToPortal(pedido, '/campo/diario').cookies.get(RETURN_COOKIE)?.secure, false);
});

test('o cookie de volta é apagado depois de usado', () => {
  const pedido = new NextRequest('https://obra360.exemplo.com.br/portal-login', { method: 'POST' });
  const resposta = clearReturnCookie(pedido, redirectToPortal(pedido, '/campo/diario'));
  assert.equal(resposta.cookies.get(RETURN_COOKIE)?.value, '');
  assert.equal(resposta.cookies.get(RETURN_COOKIE)?.maxAge, 0);
});
