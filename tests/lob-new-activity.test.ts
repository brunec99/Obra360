import test from 'node:test';
import assert from 'node:assert/strict';
import { LOB_COLORS, LOB_LIMITS, emptyLobData, type LobActivity, type LobData } from '../src/domain/lob';
import {
  NEW_SERVICE,
  effectiveStart,
  forcedStart,
  newActivityProblem,
  nextFreeColor,
  suggestedDuration,
  takenLocals,
  type NewActivityDraft,
} from '../src/modules/longo-prazo/lob/new-activity';

/** Janela "Nova tarefa" da Linha de Balanço (02/12/2026): criar um bloco direto no gráfico, sem lançar
 * fluxo, para os pavimentos que não se repetem. Datas a partir da segunda 01/03/2027. */

const W = 'w';
const OLD = '2026-11-01T12:00:00.000Z';
const act = (id: string, serviceId: string, localId: string, start: string, durationDays = 5): LobActivity => ({
  id,
  workId: W,
  serviceId,
  localId,
  start,
  durationDays,
  createdAt: OLD,
  updatedAt: OLD,
});

function obra(): LobData {
  const data = emptyLobData();
  data.locals = [
    { id: 'L0', workId: W, name: 'Térreo', orderIndex: 0, createdAt: OLD, updatedAt: OLD },
    { id: 'L1', workId: W, name: 'Cobertura', orderIndex: 1, createdAt: OLD, updatedAt: OLD },
  ];
  data.services = [
    { id: 'S1', workId: W, name: 'Alvenaria', color: LOB_COLORS[0], orderIndex: 0, createdAt: OLD, updatedAt: OLD },
    { id: 'S2', workId: W, name: 'Reboco', color: LOB_COLORS[1], orderIndex: 1, createdAt: OLD, updatedAt: OLD },
  ];
  data.activities = [act('A', 'S1', 'L0', '2027-03-01'), act('B', 'S2', 'L0', '2027-03-08', 8)];
  return data;
}
const draft = (over: Partial<NewActivityDraft> = {}): NewActivityDraft => ({
  serviceId: 'S1',
  newName: '',
  newColor: '#000000',
  localId: 'L1',
  start: '2027-03-15',
  durationDays: 5,
  predecessorId: '',
  lagDays: 0,
  ...over,
});

test('nextFreeColor: a primeira cor da paleta sem uso (sem diferenciar caixa); todas usadas, gira', () => {
  assert.equal(nextFreeColor([]), LOB_COLORS[0]);
  assert.equal(nextFreeColor([{ color: LOB_COLORS[0].toUpperCase() }, { color: LOB_COLORS[1] }]), LOB_COLORS[2]);
  const all = LOB_COLORS.map(color => ({ color }));
  assert.equal(nextFreeColor(all), LOB_COLORS[all.length % LOB_COLORS.length]);
});

test('suggestedDuration: a duração mais comum do serviço, a menor no empate; serviço novo ou sem bloco, 5', () => {
  const list = [act('a', 'S', 'L0', '2027-03-01', 8), act('b', 'S', 'L1', '2027-03-01', 8), act('c', 'S', 'L2', '2027-03-01', 3)];
  assert.equal(suggestedDuration(list, 'S'), 8);
  assert.equal(suggestedDuration([act('a', 'S', 'L0', '2027-03-01', 9), act('b', 'S', 'L1', '2027-03-01', 4)], 'S'), 4);
  assert.equal(suggestedDuration(list, 'outro'), 5);
  assert.equal(suggestedDuration(list, NEW_SERVICE), 5);
  assert.equal(suggestedDuration(list, ''), 5);
});

test('takenLocals: os locais em que o serviço já tem bloco; serviço novo, nenhum', () => {
  const data = obra();
  assert.deepEqual([...takenLocals(data.activities, 'S1')], ['L0']);
  assert.deepEqual([...takenLocals(data.activities, NEW_SERVICE)], []);
});

test('forcedStart e effectiveStart: a predecessora obriga o início só quando passa do digitado', () => {
  const data = obra();
  // B (08/03, 8 d) termina 17/03; com espera 2, o mínimo é 22/03 (segunda).
  assert.equal(forcedStart(data, draft({ predecessorId: 'B', lagDays: 2 })), '2027-03-22');
  assert.equal(effectiveStart(data, draft({ predecessorId: 'B', lagDays: 2 })), '2027-03-22');
  // Digitado depois do mínimo: vale o digitado.
  assert.equal(forcedStart(data, draft({ predecessorId: 'B', start: '2027-03-29' })), undefined);
  assert.equal(effectiveStart(data, draft({ predecessorId: 'B', start: '2027-03-29' })), '2027-03-29');
  // Sábado sem predecessora: segunda seguinte. Data inválida: nada.
  assert.equal(effectiveStart(data, draft({ start: '2027-03-13' })), '2027-03-15');
  assert.equal(effectiveStart(data, draft({ start: '' })), undefined);
  // Calendário da obra com sábado trabalhado: o sábado vale.
  assert.equal(
    effectiveStart({ ...data, calendar: { weekdays: [1, 2, 3, 4, 5, 6], holidays: [] } }, draft({ start: '2027-03-13' })),
    '2027-03-13',
  );
});

test('newActivityProblem: cada campo na ordem da janela, com a mensagem certa', () => {
  const data = obra();
  assert.equal(newActivityProblem(data, draft()), undefined);
  const cases: [Partial<NewActivityDraft>, string][] = [
    [{ serviceId: '' }, 'Escolha o serviço.'],
    [{ serviceId: NEW_SERVICE, newName: '  ' }, 'Dê um nome ao serviço novo.'],
    [{ serviceId: NEW_SERVICE, newName: 'x'.repeat(LOB_LIMITS.name + 1) }, `Nome do serviço com até ${LOB_LIMITS.name} caracteres.`],
    [{ serviceId: NEW_SERVICE, newName: 'ALVENÁRIA' }, 'O serviço Alvenaria já existe: escolha-o na lista.'],
    [{ serviceId: 'sumiu' }, 'Serviço não encontrado. Recarregue a página.'],
    [{ localId: '' }, 'Escolha o local.'],
    [{ localId: 'sumiu' }, 'Local não encontrado. Recarregue a página.'],
    [{ localId: 'L0' }, 'Este serviço já tem um bloco neste local.'],
    [{ start: '2027-13-01' }, 'Informe a data de início.'],
    [{ durationDays: 0 }, `Duração de 1 a ${LOB_LIMITS.durationDays} dias úteis.`],
    [{ durationDays: 2.5 }, `Duração de 1 a ${LOB_LIMITS.durationDays} dias úteis.`],
    [{ durationDays: Number.NaN }, `Duração de 1 a ${LOB_LIMITS.durationDays} dias úteis.`],
    [{ predecessorId: 'B', lagDays: LOB_LIMITS.lagDays + 1 }, `Espera de −${LOB_LIMITS.lagDays} a ${LOB_LIMITS.lagDays} dias úteis.`],
    [{ predecessorId: 'sumiu' }, 'Predecessora não encontrada.'],
  ];
  for (const [over, message] of cases) assert.equal(newActivityProblem(data, draft(over)), message, JSON.stringify(over));
  // Serviço novo com nome livre passa, inclusive no local que outro serviço já ocupa.
  assert.equal(newActivityProblem(data, draft({ serviceId: NEW_SERVICE, newName: 'Impermeabilização', localId: 'L0' })), undefined);
});
