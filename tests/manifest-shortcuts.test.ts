import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import manifest from '../src/app/manifest';

/* Os atalhos do ícone instalado (`shortcuts` do manifest) levam às telas de campo. Cada um precisa apontar para
 * uma página que existe, dentro do escopo do aplicativo, e a lista precisa acompanhar as telas de `/campo/`. */

const shortcuts = manifest().shortcuts ?? [];
const fieldPages = readdirSync(join('src', 'app', 'campo'), { withFileTypes: true })
  .filter(entry => entry.isDirectory() && existsSync(join('src', 'app', 'campo', entry.name, 'page.tsx')))
  .map(entry => `/campo/${entry.name}`)
  .sort();

test('cada atalho do manifest abre uma tela de campo que existe', () => {
  assert.deepEqual(shortcuts.map(s => s.url).sort(), fieldPages);
});

test('os atalhos têm nome curto e ícone que o sistema já serve', () => {
  const known = new Set(manifest().icons?.map(icon => icon.src));
  for (const shortcut of shortcuts) {
    assert.ok(shortcut.name.trim(), shortcut.url);
    assert.ok(shortcut.short_name && shortcut.short_name.length <= 14, `${shortcut.url}: nome curto cabe embaixo do ícone`);
    assert.ok(!/[—–]/.test(`${shortcut.name}${shortcut.short_name}`), `${shortcut.url}: sem travessão`);
    assert.ok(shortcut.icons?.length, shortcut.url);
    for (const icon of shortcut.icons ?? []) assert.ok(known.has(icon.src), `${shortcut.url}: ${icon.src}`);
  }
  assert.equal(new Set(shortcuts.map(s => s.short_name)).size, shortcuts.length);
});

test('as telas dos atalhos são as que o service worker do campo guarda e o proxy deixa passar sem sessão', () => {
  // Sem sessão a tela abre a casca (sem dado nenhum) e pede o login ela mesma; um atalho para uma rota que o
  // proxy desviasse abriria o login em vez da tela guardada, e sem sinal não abriria nada.
  const sw = readFileSync(join('public', 'campo-sw.js'), 'utf8');
  const proxy = readFileSync(join('src', 'proxy.ts'), 'utf8');
  assert.match(proxy, /\|campo\/\|/);
  for (const { url } of shortcuts) assert.ok(sw.includes(`'${url}'`), `${url} fora da lista de cascas do service worker`);
});
