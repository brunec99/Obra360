import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  PORTAL_URL,
  RETURN_COOKIE,
  clearReturnCookie,
  internalRedirectUrl,
  redirectToPortal,
  safeReturnPath,
} from '../src/infrastructure/auth/portal-entry';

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

// Revisão do Thiago (01/12/2026): o texto passava na conferência, mas a normalização virava `//site.com`.
const DESVIOS_PELA_NORMALIZACAO = ['/a/..//site.com', '/.//site.com', '/%2e//site.com', '/%2E//site.com/obras', '/x/%2e%2e//site.com'];

test('caminho de volta: o que vira //outro-site depois de normalizar também é recusado', () => {
  for (const caminho of DESVIOS_PELA_NORMALIZACAO) assert.equal(safeReturnPath(caminho), null, caminho);
  assert.equal(safeReturnPath('/obras/../obras/abc'), '/obras/abc');
});

test('redirecionamento final: só no mesmo site; outro site ou endereço inválido vão para /obras', () => {
  const origem = 'https://obra360.exemplo.com.br';
  assert.equal(internalRedirectUrl('/obras/abc?x=1', origem).href, `${origem}/obras/abc?x=1`);
  assert.equal(internalRedirectUrl(null, origem).href, `${origem}/obras`);
  assert.equal(internalRedirectUrl('//site.com', origem).href, `${origem}/obras`);
  assert.equal(internalRedirectUrl('https://site.com/obras', origem).href, `${origem}/obras`);
  for (const caminho of DESVIOS_PELA_NORMALIZACAO) assert.equal(internalRedirectUrl(caminho, origem).origin, origem, caminho);
});

test('desvio ao Portal com caminho que vira outro site: não guarda cookie de volta', () => {
  for (const caminho of DESVIOS_PELA_NORMALIZACAO) {
    const resposta = redirectToPortal(new NextRequest('https://obra360.exemplo.com.br/login'), caminho);
    assert.equal(resposta.status, 303, caminho);
    assert.equal(new URL(resposta.headers.get('location') ?? '').origin, PORTAL_URL, caminho);
    assert.equal(resposta.cookies.get(RETURN_COOKIE), undefined, caminho);
  }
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
