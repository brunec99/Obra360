import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { emptyLobData, type LobActivity, type LobBaseline, type LobData } from '../src/domain/lob';
import { LobTaskDialog } from '../src/modules/longo-prazo/lob/lob-task-dialog';

/** Janela "Informações da tarefa" (22/12/2026, pedido do usuário: "ao abrir uma tarefa do longo prazo deve aparecer
 * qual a data de início e término da linha de base dela"): a linha do topo, à vista em todas as abas. */

const NOW = '2026-11-01T12:00:00.000Z';
const W = 'obra-1';
const block: LobActivity = {
  id: 'a1',
  workId: W,
  serviceId: 's1',
  localId: 'l1',
  start: '2026-11-09',
  durationDays: 10,
  createdAt: NOW,
  updatedAt: NOW,
};
const data = (): LobData => ({
  ...emptyLobData(),
  locals: [{ id: 'l1', workId: W, name: 'Térreo', orderIndex: 1, createdAt: NOW, updatedAt: NOW }],
  services: [{ id: 's1', workId: W, name: 'Alvenaria', color: '#1a719f', orderIndex: 1, createdAt: NOW, updatedAt: NOW }],
  activities: [block],
});
const baseline = (snapshot: LobBaseline['snapshot']): LobBaseline => ({
  id: 'lb',
  workId: W,
  name: 'Contrato',
  automatic: false,
  createdBy: 'u1',
  createdAt: NOW,
  snapshot,
});
const render = (lb?: LobBaseline, initialTab: 'geral' | 'anotacoes' = 'anotacoes') =>
  renderToStaticMarkup(
    createElement(LobTaskDialog, {
      activity: block,
      data: data(),
      baseline: lb,
      percents: {},
      today: '2026-11-20',
      readOnly: true,
      initialTab,
      onApply: async () => undefined,
      onDelete: async () => false,
      onClose: () => {},
      onOpenOther: () => {},
      workId: W,
    }),
  );
const topLine = (html: string) => {
  const match = html.match(/data-testid="lob-task-baseline-dates"[^>]*>(.*?)<\/p>/);
  assert.ok(match, 'sem a linha da linha de base');
  return match[1].replace(/<[^>]+>/g, '').replace(/&quot;/g, '"');
};

test('janela da tarefa: início e término da linha de base no topo, em qualquer aba', () => {
  // Na linha de base o bloco começava uma semana antes: 02/11 a 13/11, 10 dias úteis.
  const lb = baseline([{ activityId: 'a1', serviceId: 's1', localId: 'l1', start: '2026-11-02', durationDays: 10 }]);
  assert.equal(topLine(render(lb)), 'Linha de base: seg 02/11/2026 → sex 13/11/2026 · 10 dias úteis · “Contrato”');
  assert.equal(topLine(render(lb, 'geral')), topLine(render(lb)));
});

test('janela da tarefa: bloco fora da linha de base e obra sem linha de base manual', () => {
  assert.equal(topLine(render(baseline([]))), 'Linha de base: este bloco não está em “Contrato”');
  assert.equal(topLine(render(undefined)), 'Linha de base: nenhuma manual');
});
