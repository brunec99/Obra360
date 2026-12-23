import test from 'node:test';
import assert from 'node:assert/strict';
import {
  confirmsOwnWrite,
  DEFERRED_RELOAD_AFTER,
  DEFERRED_RELOAD_MAX,
  DEFERRED_RELOAD_RETRY,
  deferredReloadDelay,
  etagMatches,
  parseVersion,
  shouldReload,
} from '../src/application/planning-version';
import { MockPlanningRepository } from '../src/infrastructure/repositories/mock/planning-repository';

test('shouldReload: só baixa o planejamento inteiro quando a versão mudou', () => {
  assert.equal(shouldReload(7, 7), false, 'versão igual: os dados na tela continuam valendo');
  assert.equal(shouldReload(7, 8), true, 'alguém gravou depois da última carga');
  assert.equal(shouldReload(8, 7), true, 'versão diferente em qualquer direção (banco restaurado) recarrega');
  assert.equal(shouldReload(0, 0), false, 'o banco recém-criado tem versão 0, que é um valor válido');
});

test('shouldReload: sem versão conhecida ou sem versão atual, recarrega', () => {
  assert.equal(shouldReload(undefined, 7), true, 'nunca carregou, ou a leitura antes da carga falhou');
  assert.equal(shouldReload(7, undefined), true, 'a conferência falhou: a carga completa é quem marca desatualizado');
  assert.equal(shouldReload(undefined, undefined), true);
});

test('parseVersion aceita só a resposta {version: número}', () => {
  assert.equal(parseVersion({ version: 42 }), 42);
  assert.equal(parseVersion({ version: 0 }), 0);
  assert.equal(parseVersion({ version: '42' }), undefined, 'texto não vale: melhor recarregar que confiar');
  assert.equal(parseVersion({ version: Number.NaN }), undefined);
  assert.equal(parseVersion({ error: 'Perfil não provisionado.' }), undefined);
  assert.equal(parseVersion(null), undefined);
  assert.equal(parseVersion(undefined), undefined);
  assert.equal(parseVersion('42'), undefined);
});

test('confirmsOwnWrite: só a versão conhecida + 1 dispensa a recarga depois de um comando', () => {
  assert.equal(confirmsOwnWrite(7, 8), true, 'a única gravação desde a carga foi a nossa');
  assert.equal(confirmsOwnWrite(7, 9), false, 'alguém gravou no meio: recarrega');
  assert.equal(confirmsOwnWrite(7, 7), false);
  assert.equal(confirmsOwnWrite(undefined, 8), false, 'sem versão conhecida não há com que comparar');
  assert.equal(confirmsOwnWrite(7, undefined), false, 'resposta antiga, sem versão');
  assert.equal(confirmsOwnWrite(7, '8'), false);
  assert.equal(confirmsOwnWrite(7, Number.NaN), false);
});

test('o repositório em memória sobe a versão a cada gravação, como commit_planning', async () => {
  const repo = new MockPlanningRepository();
  assert.equal(await repo.getVersion(), 0);
  await repo.getSnapshot();
  assert.equal(await repo.getVersion(), 0, 'ler não muda a versão');
  await repo.transaction(draft => {
    draft.works[0].name = 'Obra renomeada';
  });
  assert.equal(await repo.getVersion(), 1);
  await repo.transaction(() => undefined);
  assert.equal(await repo.getVersion(), 2, 'uma gravação sem mudança também sobe, como no banco');
  assert.deepEqual(await repo.commit(() => 'id-x'), { result: 'id-x', version: 3 }, 'commit devolve a versão gravada');
});

test('deferredReloadDelay: a recarga adiada espera 15 s depois do último comando', () => {
  const t0 = 1_000_000;
  const at = (now: number, lastCommandAt = t0, firstDeferredAt = t0, writing = false) =>
    deferredReloadDelay({ firstDeferredAt, lastCommandAt, now, writing });
  assert.equal(DEFERRED_RELOAD_AFTER, 15_000);
  assert.equal(DEFERRED_RELOAD_MAX, 60_000);
  assert.equal(at(t0), 15_000, 'acabou de gravar');
  assert.equal(at(t0 + 5_000), 10_000);
  assert.equal(at(t0 + 15_000), 0, 'parou há 15 s: recarrega agora');
  assert.equal(at(t0 + 40_000), 0, 'o temporizador atrasou (aba em segundo plano): recarrega agora');
  // Outro comando empurra a recarga: 15 s contados dele.
  assert.equal(at(t0 + 12_000, t0 + 10_000), 13_000);
});

test('deferredReloadDelay: no máximo 60 s desde o primeiro comando adiado', () => {
  const t0 = 1_000_000;
  const at = (now: number, lastCommandAt: number, writing = false) =>
    deferredReloadDelay({ firstDeferredAt: t0, lastCommandAt, now, writing });
  // Quem grava sem parar: o último comando pediria mais 15 s, mas o teto é o primeiro adiamento + 60 s.
  assert.equal(at(t0 + 50_000, t0 + 50_000), 10_000);
  assert.equal(at(t0 + 59_000, t0 + 59_000), 1_000);
  assert.equal(at(t0 + 60_000, t0 + 60_000), 0);
  assert.equal(at(t0 + 75_000, t0 + 74_000), 0, 'passou do teto: recarrega mesmo com comando recente');
});

test('deferredReloadDelay: com gravação em curso não recarrega; tenta de novo logo depois', () => {
  const t0 = 1_000_000;
  const writing = (now: number, lastCommandAt = t0) => deferredReloadDelay({ firstDeferredAt: t0, lastCommandAt, now, writing: true });
  assert.equal(writing(t0 + 15_000), DEFERRED_RELOAD_RETRY, 'chegou a hora no meio de uma gravação');
  assert.equal(writing(t0 + 90_000, t0 + 89_000), DEFERRED_RELOAD_RETRY, 'nem o teto recarrega por cima de uma gravação');
  assert.equal(writing(t0 + 5_000), 10_000, 'antes da hora, a espera é a normal');
  assert.ok(DEFERRED_RELOAD_RETRY > 0, 'nunca devolve 0 com gravação em curso');
});

test('etagMatches: comparação fraca do If-None-Match com o ETag da resposta', () => {
  const etag = 'W/"abc123"';
  assert.equal(etagMatches('W/"abc123"', etag), true);
  assert.equal(etagMatches('"abc123"', etag), true, 'um intermediário pode tirar ou pôr o W/: a comparação fraca ignora');
  assert.equal(etagMatches('W/"abc123"', '"abc123"'), true);
  assert.equal(etagMatches('"outro", W/"abc123" , "mais"', etag), true, 'lista separada por vírgula');
  assert.equal(etagMatches('W/"abc124"', etag), false);
  assert.equal(etagMatches('abc123', etag), false, 'sem aspas não é o mesmo ETag');
  assert.equal(etagMatches('W/"abc123-gzip"', etag), false, 'ETag alterado no caminho: vai o corpo inteiro');
  assert.equal(etagMatches('*', etag), false, 'o curinga não é atendido: na dúvida, o corpo inteiro');
  assert.equal(etagMatches(null, etag), false);
  assert.equal(etagMatches(undefined, etag), false);
  assert.equal(etagMatches('', etag), false);
  assert.equal(etagMatches('""', '""'), false, 'ETag vazio nunca casa');
});
