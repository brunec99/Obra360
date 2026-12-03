import test from 'node:test';
import assert from 'node:assert/strict';
import { baselineSpan, formatMonths, monthsBetween, type LobBaselineEntry, type LobCalendar } from '../src/domain/lob';

/** Cartões "Duração da linha de base" e "Duração do planejamento" da aba 1.1 (02/12/2026, no lugar de
 * "Serviços" e "Locais"): meses corridos do primeiro início ao último término. */

const entry = (activityId: string, start: string, durationDays: number, finish?: string): LobBaselineEntry => ({
  activityId,
  serviceId: 's',
  localId: 'l',
  start,
  durationDays,
  ...(finish ? { finish } : {}),
});

test('monthsBetween: dias corridos contando os dois dias ÷ mês médio, uma casa decimal', () => {
  assert.equal(monthsBetween('2026-01-01', '2026-12-31'), 12);
  assert.equal(monthsBetween('2026-12-01', '2027-02-28'), 3);
  assert.equal(monthsBetween('2026-12-01', '2026-12-01'), 0);
  assert.equal(monthsBetween('2026-12-01', '2026-12-31'), 1);
  assert.equal(monthsBetween('2025-03-01', '2027-02-28'), 24);
});

test('formatMonths: vírgula decimal, singular abaixo de 2 e sinal quando pedido', () => {
  assert.equal(formatMonths(24.5), '24,5 meses');
  assert.equal(formatMonths(1), '1,0 mês');
  assert.equal(formatMonths(2), '2,0 meses');
  assert.equal(formatMonths(1.2, true), '+1,2 mês');
  assert.equal(formatMonths(-0.8, true), '−0,8 mês');
  assert.equal(formatMonths(0, true), '0,0 mês');
});

test('baselineSpan: menor início e último término da foto, com o término gravado ou pelo calendário', () => {
  const calendar: LobCalendar = { weekdays: [1, 2, 3, 4, 5], holidays: [] };
  // b começa antes; a termina depois (término gravado); c, sem término gravado, é calculado (5 dias úteis).
  const span = baselineSpan(
    {
      snapshot: [entry('a', '2026-11-09', 5, '2026-11-20'), entry('b', '2026-11-02', 3, '2026-11-04'), entry('c', '2026-11-16', 5)],
    },
    calendar,
  );
  assert.deepEqual(span, { start: '2026-11-02', finish: '2026-11-20' });
  assert.equal(baselineSpan({ snapshot: [] }), undefined);
});
