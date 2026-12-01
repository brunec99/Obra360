import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_VERSIONS,
  CURRENT_VERSION,
  bumpVersion,
  formatVersion,
  formatVersionDate,
  parseVersion,
  versionStep,
} from '../src/domain/app-version';

test('versão: formato A.B.C com números a partir de 1', () => {
  assert.deepEqual(parseVersion('3.3.2'), [3, 3, 2]);
  assert.deepEqual(parseVersion('12.10.1'), [12, 10, 1]);
  for (const bad of ['0.1.1', '1.0.1', '1.1.0', 'V1.1.1', '1.1', '1.1.1.1', '01.1.1', ' 1.1.1', ''])
    assert.equal(parseVersion(bad), null, bad);
  assert.equal(formatVersion('1.3.1'), 'V1.3.1');
  assert.equal(formatVersionDate('2026-12-01'), '01/12/2026');
});

test('versão: subir um número volta a 1 os da direita (exemplo do pedido: V3.3.2 → V3.4.1 → V4.1.1)', () => {
  assert.equal(bumpVersion('3.3.2', 'feature'), '3.4.1');
  assert.equal(bumpVersion('3.4.1', 'major'), '4.1.1');
  assert.equal(bumpVersion('4.1.1', 'fix'), '4.1.2');
  assert.throws(() => bumpVersion('3.0.1', 'fix'));
  assert.equal(versionStep('3.3.2', '3.4.1'), 'feature');
  assert.equal(versionStep('3.4.1', '4.1.1'), 'major');
  assert.equal(versionStep('4.1.1', '4.1.2'), 'fix');
  assert.equal(versionStep('3.3.2', '3.4.2'), null, 'não voltou C a 1');
  assert.equal(versionStep('3.3.2', '3.5.1'), null, 'pulou um número');
  assert.equal(versionStep('3.3.2', '3.3.2'), null, 'repetiu');
  assert.equal(versionStep('3.3.2', '3.3.1'), null, 'desceu');
});

test('histórico: a primeira é V1.1.1 e cada publicação segue a regra, com o nível declarado', () => {
  assert.ok(APP_VERSIONS.length > 0);
  assert.equal(CURRENT_VERSION, APP_VERSIONS[0], 'a versão em uso é a do topo');
  const oldest = APP_VERSIONS[APP_VERSIONS.length - 1];
  assert.equal(oldest.version, '1.1.1');
  for (let i = 0; i < APP_VERSIONS.length - 1; i++) {
    const newer = APP_VERSIONS[i];
    const older = APP_VERSIONS[i + 1];
    assert.equal(versionStep(older.version, newer.version), newer.level, `${older.version} → ${newer.version}`);
    assert.ok(newer.date >= older.date, `data fora de ordem em ${newer.version}`);
  }
});

test('histórico: datas, textos e commits preenchidos (só a entrada do topo pode ir sem commit)', () => {
  APP_VERSIONS.forEach((entry, index) => {
    assert.ok(parseVersion(entry.version), `formato: ${entry.version}`);
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/, `data: ${entry.version}`);
    assert.ok(!Number.isNaN(Date.parse(`${entry.date}T12:00:00Z`)), `data inválida: ${entry.version}`);
    assert.ok(entry.title.trim().length >= 10, `título: ${entry.version}`);
    assert.ok(entry.changes.length > 0 && entry.changes.every(change => change.trim().length >= 10), `mudanças: ${entry.version}`);
    if (entry.commit !== undefined) assert.match(entry.commit, /^[0-9a-f]{12}$/, `commit: ${entry.version}`);
    if (index > 0) assert.ok(entry.commit, `${entry.version}: preencha o commit publicado ao acrescentar a versão seguinte`);
  });
  assert.equal(new Set(APP_VERSIONS.map(entry => entry.version)).size, APP_VERSIONS.length, 'versão repetida');
});
