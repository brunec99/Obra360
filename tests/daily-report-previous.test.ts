import assert from 'node:assert/strict';
import test from 'node:test';
import {
  copyPreviousEquipments,
  DAILY_LIMITS,
  DAILY_SHIFT_DEFAULT,
  dailyPreviousOf,
  dailyShiftSuggestion,
  emptyDailyContent,
  type DailyEquipment,
  type DailyShift,
  type DailySupport,
} from '../src/domain/daily-report';
import { localDay, type DiaryDay } from '../src/modules/diario/diary-model';

/** Diário de Obra (3.4), 14/12/2026: o que o dia aproveita dos diários anteriores da obra. "Copiar anterior" nos
 * equipamentos e a jornada sugerida pelo último diário (pedido de quem preenche: a obra entra às 7h, não às 8h). */

const equip = (over: Partial<DailyEquipment> = {}): DailyEquipment => ({
  id: 'e1',
  typeId: 10,
  typeLabel: 'Betoneira',
  quantity: 1,
  status: 'in_use',
  ...over,
});
const shift = (over: Partial<DailyShift> = {}): DailyShift => ({
  key: 'morning',
  startTime: '07:00',
  finishTime: '12:00',
  weather: 'fine',
  ...over,
});

test('anteriores: equipamentos do último diário que teve algum, com quantidade e situação', () => {
  const previous = dailyPreviousOf([
    { date: '2026-12-12', shifts: [], equipments: [] },
    { date: '2026-12-10', shifts: [], equipments: [equip({ id: 'x', quantity: 3, status: 'out_of_order' })] },
    { date: '2026-12-11', shifts: [], equipments: [equip({ id: 'y', typeId: 20, typeLabel: 'Grua', status: 'idle' })] },
  ]);
  // A ordem de chegada não importa: vale o mais novo com equipamento (11/12), e não o de 12/12, que veio vazio.
  assert.equal(previous.equipments?.date, '2026-12-11');
  assert.deepEqual(previous.equipments?.equipments, [equip({ id: 'y', typeId: 20, typeLabel: 'Grua', status: 'idle' })]);
});

test('anteriores: sem diário com equipamento, não há o que copiar', () => {
  assert.equal(dailyPreviousOf([]).equipments, null);
  assert.equal(dailyPreviousOf([{ date: '2026-12-12', shifts: [shift()], equipments: [] }]).equipments, null);
});

test('anteriores: a jornada de cada turno vem do último diário que teve o turno', () => {
  const previous = dailyPreviousOf([
    // Sábado só de manhã: a tarde fica com a do diário anterior que teve tarde.
    { date: '2026-12-12', shifts: [shift({ startTime: '07:00', finishTime: '11:00' })], equipments: [] },
    {
      date: '2026-12-11',
      shifts: [shift({ startTime: '07:30' }), shift({ key: 'afternoon', startTime: '13:00', finishTime: '16:48' })],
      equipments: [],
    },
  ]);
  assert.deepEqual(previous.shiftTimes, {
    morning: { startTime: '07:00', finishTime: '11:00' },
    afternoon: { startTime: '13:00', finishTime: '16:48' },
  });
});

test('anteriores: horário fora do formato ou com o fim antes do início não vira sugestão', () => {
  const previous = dailyPreviousOf([
    {
      date: '2026-12-12',
      shifts: [shift({ startTime: '7:00' }), shift({ key: 'afternoon', startTime: '17:00', finishTime: '13:00' })],
      equipments: [],
    },
    { date: '2026-12-11', shifts: [shift({ startTime: '07:15' })], equipments: [] },
  ]);
  assert.deepEqual(previous.shiftTimes, { morning: { startTime: '07:15', finishTime: '12:00' } });
});

test('jornada sugerida: a do último diário; sem ele, a fixa', () => {
  assert.deepEqual(dailyShiftSuggestion('morning'), DAILY_SHIFT_DEFAULT.morning);
  assert.deepEqual(dailyShiftSuggestion('night', { morning: { startTime: '07:00', finishTime: '12:00' } }), DAILY_SHIFT_DEFAULT.night);
  assert.deepEqual(dailyShiftSuggestion('morning', { morning: { startTime: '07:00', finishTime: '12:00' } }), {
    startTime: '07:00',
    finishTime: '12:00',
  });
  const content = emptyDailyContent({ morning: { startTime: '07:00', finishTime: '12:00' } });
  assert.deepEqual(
    content.shifts.map(item => [item.key, item.startTime, item.finishTime]),
    [
      ['morning', '07:00', '12:00'],
      ['afternoon', DAILY_SHIFT_DEFAULT.afternoon.startTime, DAILY_SHIFT_DEFAULT.afternoon.finishTime],
    ],
  );
});

test('copiar anterior: dia vazio recebe todos, com id novo e a mesma situação', () => {
  let n = 0;
  const previous = [
    equip({ id: 'a', status: 'out_of_order', quantity: 2 }),
    equip({ id: 'b', typeId: 20, typeLabel: 'Grua', status: 'idle' }),
  ];
  const copied = copyPreviousEquipments([], previous, () => `novo-${++n}`);
  assert.deepEqual(copied, [
    { ...previous[0], id: 'novo-1' },
    { ...previous[1], id: 'novo-2' },
  ]);
});

test('copiar anterior: o que o dia já tem (mesmo tipo e situação) não duplica; clicar de novo não muda nada', () => {
  const today = [equip({ id: 'hoje', quantity: 5 })];
  const previous = [equip({ id: 'a' }), equip({ id: 'b', status: 'out_of_order' }), equip({ id: 'c', typeId: 20, typeLabel: 'Grua' })];
  const once = copyPreviousEquipments(today, previous, () => 'n');
  // A betoneira em uso do dia fica como está (5); entram a betoneira quebrada e a grua.
  assert.deepEqual(
    once.map(item => [item.typeId, item.status, item.quantity]),
    [
      [10, 'in_use', 5],
      [10, 'out_of_order', 1],
      [20, 'in_use', 1],
    ],
  );
  assert.equal(copyPreviousEquipments(once, previous, () => 'n').length, once.length);
});

test('copiar anterior: respeita o limite de linhas do diário', () => {
  const today = Array.from({ length: DAILY_LIMITS.equipments - 1 }, (_, index) => equip({ id: `h${index}`, typeId: 100 + index }));
  const copied = copyPreviousEquipments(today, [equip({ id: 'a' }), equip({ id: 'b', typeId: 20 })], () => 'n');
  assert.equal(copied.length, DAILY_LIMITS.equipments);
});

const support = (): DailySupport => ({
  siengeAccount: 'atr',
  dailyMode: 'type',
  siengeBuildingId: 32,
  siengeConfigured: true,
  eventTypes: [],
  crewTypes: [],
  equipmentTypes: [{ id: 10, label: 'Betoneira' }],
  sites: null,
  supportError: '',
  locals: [],
  companyLinks: [],
  commitments: [],
  siengeUserCode: '',
  siengeUserMatches: [],
});
const day = (over: Partial<DiaryDay> = {}): DiaryDay => ({
  workId: 'obra',
  date: '2026-12-14',
  today: '2026-12-14',
  canEdit: true,
  canAdmin: false,
  report: null,
  photos: [],
  crews: [],
  days: [],
  support: support(),
  savedAt: '2026-12-14T09:00:00.000Z',
  ...over,
});

test('dia sem diário abre com a jornada do último diário da obra; sem anteriores, com a fixa', () => {
  const withPrevious = localDay(
    day({ previous: { equipments: null, shiftTimes: { morning: { startTime: '07:00', finishTime: '12:00' } } } }),
    [],
    'novo',
  );
  assert.deepEqual(
    withPrevious.content.shifts.map(item => item.startTime),
    ['07:00', DAILY_SHIFT_DEFAULT.afternoon.startTime],
  );
  // Dia guardado no aparelho antes de 14/12/2026 (sem `previous`): como era.
  assert.deepEqual(
    localDay(day(), [], 'novo').content.shifts.map(item => item.startTime),
    [DAILY_SHIFT_DEFAULT.morning.startTime, DAILY_SHIFT_DEFAULT.afternoon.startTime],
  );
});
