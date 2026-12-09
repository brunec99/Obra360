import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, type Command } from '../src/application/use-cases/commands';
import { applyCommandLocally } from '../src/application/use-cases/local-apply';
import type { Planning } from '../src/application/use-cases/get-planning';
import { planningDataToPayload, rowsToPlanningData } from '../src/infrastructure/repositories/supabase/mappers';
import { carryCommand } from '../src/modules/curto-prazo/commitment-local';
import { createMockData } from '../src/mocks/planning';

/* NC da FVS na linha do curto prazo (09/12/2026): a linha que nasce do painel "NCs da FVS" guarda o id da NC em
 * `WeeklyCommitment.fvsNcId` (coluna `weekly_commitments.fvs_nc_id`, migração 0072). A mesma NC não entra duas
 * vezes na mesma semana da obra; em outra semana pode. Editar a linha mantém a ligação; "Levar ›" a leva junto. */

const WEEK = '2026-09-28';
const NEXT = '2026-10-05';
let id = 0;
const run = (data: ReturnType<typeof createMockData>, command: Command) =>
  applyCommand(data, command, { actorId: 'user-1', today: '2026-10-02', now: '2026-10-02T12:00:00.000Z', newId: () => `nc-${++id}` });
const create = (data: ReturnType<typeof createMockData>, extra: Partial<Extract<Command, { type: 'create_commitment' }>> = {}) =>
  run(data, {
    type: 'create_commitment',
    workId: 'obra-1',
    name: 'NC 12 · Rejunte do box (PAV 05)',
    weekStart: WEEK,
    responsibleId: 'user-1',
    ...extra,
  });
const row = (data: ReturnType<typeof createMockData>, rowId: string) => data.commitments.find(c => c.id === rowId)!;

test('create_commitment grava o id da NC aparado; vazio ou nulo deixa a linha comum', () => {
  const data = createMockData();
  const linked = create(data, { fvsNcId: '  nc-fvs-1  ' });
  assert.equal(row(data, linked).fvsNcId, 'nc-fvs-1');
  const plain = create(data, { fvsNcId: '   ' });
  assert.equal(row(data, plain).fvsNcId, undefined);
  const nulled = create(data, { fvsNcId: null });
  assert.equal(row(data, nulled).fvsNcId, undefined);
  const absent = create(data);
  assert.equal(row(data, absent).fvsNcId, undefined);
});

test('a mesma NC não entra duas vezes na mesma semana da obra; em outra semana ou em outra obra pode', () => {
  const data = createMockData();
  create(data, { fvsNcId: 'nc-fvs-1' });
  assert.throws(() => create(data, { fvsNcId: 'nc-fvs-1' }), /Esta NC já está nesta semana\./);
  // Semana seguinte: a NC que não foi feita segue adiante.
  const next = create(data, { fvsNcId: 'nc-fvs-1', weekStart: NEXT });
  assert.equal(row(data, next).fvsNcId, 'nc-fvs-1');
  // Outra NC na mesma semana, claro.
  create(data, { fvsNcId: 'nc-fvs-2' });
  assert.equal(data.commitments.filter(c => c.fvsNcId).length, 3);
});

test('id inválido é recusado', () => {
  const data = createMockData();
  assert.throws(() => create(data, { fvsNcId: 'x'.repeat(81) }), /NC da FVS inválida\./);
  assert.throws(() => create(data, { fvsNcId: 12 as unknown as string }), /NC da FVS inválida\./);
});

test('update_commitment mantém a ligação, mesmo sem mandar o campo', () => {
  const data = createMockData();
  const created = create(data, { fvsNcId: 'nc-fvs-1', supplier: 'AJAX' });
  const current = row(data, created);
  run(data, {
    type: 'update_commitment',
    commitmentId: created,
    name: 'NC 12 · Rejunte do box (PAV 05) · refeito',
    supplier: 'AJAX Empreiteira',
    weekStart: current.weekStart,
    startDate: current.startDate,
    endDate: current.endDate,
    localId: null,
  });
  assert.equal(row(data, created).fvsNcId, 'nc-fvs-1');
  assert.equal(row(data, created).supplier, 'AJAX Empreiteira');
});

test('o payload do commit_planning leva fvs_nc_id e a leitura devolve fvsNcId', () => {
  const data = createMockData();
  const created = create(data, { fvsNcId: 'nc-fvs-1' });
  const payload = planningDataToPayload(data);
  const saved = payload.weekly_commitments.find(c => c.id === created)!;
  assert.equal(saved.fvs_nc_id, 'nc-fvs-1');
  const plain = create(data, { name: 'Alvenaria' });
  const payloadWithPlain = planningDataToPayload(data);
  assert.equal(payloadWithPlain.weekly_commitments.find(c => c.id === plain)?.fvs_nc_id, null);
  const back = rowsToPlanningData(payloadWithPlain as unknown as Parameters<typeof rowsToPlanningData>[0]);
  assert.equal(back.commitments.find(c => c.id === created)?.fvsNcId, 'nc-fvs-1');
  assert.equal(back.commitments.find(c => c.id === plain)?.fvsNcId, undefined);
});

test('projeção local: a linha nova nasce com a ligação e a edição a mantém', () => {
  const data = createMockData();
  const planning: Planning = { data, today: '2026-10-02', wagons: [] } as unknown as Planning;
  const created = applyCommandLocally(
    planning,
    {
      type: 'create_commitment',
      workId: 'obra-1',
      name: 'NC 12 · Rejunte',
      weekStart: WEEK,
      responsibleId: 'user-1',
      fvsNcId: ' nc-fvs-1 ',
    },
    'novo',
    'user-1',
    '2026-10-02T12:00:00.000Z',
  );
  assert.ok(created);
  const made = created.data.commitments.find(c => c.id === 'novo')!;
  assert.equal(made.fvsNcId, 'nc-fvs-1');
  const edited = applyCommandLocally(
    created,
    {
      type: 'update_commitment',
      commitmentId: 'novo',
      name: 'NC 12 · Rejunte do box',
      supplier: 'AJAX',
      weekStart: WEEK,
      startDate: made.startDate,
      endDate: made.endDate,
    },
    'novo',
    'user-1',
    '2026-10-02T12:01:00.000Z',
  );
  assert.equal(edited?.data.commitments.find(c => c.id === 'novo')?.fvsNcId, 'nc-fvs-1');
  // Sem o campo (ou vazio), linha comum.
  const plain = applyCommandLocally(
    planning,
    { type: 'create_commitment', workId: 'obra-1', name: 'Alvenaria', weekStart: WEEK, responsibleId: 'user-1', fvsNcId: '' },
    'comum',
    'user-1',
    '2026-10-02T12:00:00.000Z',
  );
  assert.equal(plain?.data.commitments.find(c => c.id === 'comum')?.fvsNcId, undefined);
});

test('"Levar ›" leva a NC junto para a semana seguinte', () => {
  const data = createMockData();
  const created = create(data, { fvsNcId: 'nc-fvs-1' });
  const command = carryCommand(row(data, created), 'user-1');
  assert.equal(command.type, 'create_commitment');
  if (command.type !== 'create_commitment') return;
  assert.equal(command.fvsNcId, 'nc-fvs-1');
  assert.equal(command.weekStart, NEXT);
  // Linha comum não ganha o campo.
  const plain = create(data, { name: 'Alvenaria' });
  assert.equal('fvsNcId' in carryCommand(row(data, plain), 'user-1'), false);
});
