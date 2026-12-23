import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeSafetyLean,
  planSafetyCommand,
  safetyLeanResult,
  type SafetyLean,
  type SafetyMutation,
} from '../src/application/use-cases/safety-commands';
import {
  byCreation,
  LEAN_MAX_ITEMS,
  mergeLeanRows,
  mergeTerminalityLean,
  planTerminalityCommand,
  stampMicros,
  terminalityLeanResult,
  type TerminalityLean,
  type TerminalityMutation,
} from '../src/application/use-cases/terminality-commands';
import { safetyFromRow, safetyToRow } from '../src/infrastructure/repositories/supabase/safety-repository';
import { terminalityFromRow, terminalityToRow } from '../src/infrastructure/repositories/supabase/terminality-repository';
import { safetyPhotoPaths, type SafetyCommand, type SafetyData, type SafetyItem, type SafetyPhoto } from '../src/domain/safety';
import {
  terminalityPhotoPaths,
  type TerminalityCommand,
  type TerminalityData,
  type TerminalityItem,
  type TerminalityPhoto,
} from '../src/domain/terminality';

/* Resposta enxuta dos comandos das abas 5 e 6 (23/12/2026, pacote D3): a tela do computador recebe só as
 * pendências (ou apontamentos) em que o comando mexeu e troca isso no que já tem. A prova pedida é que o resultado
 * é o mesmo de reler a obra. O "banco" daqui grava como o repositório (apaga, insere, atualiza; fotos em cascata
 * com o item), devolve os carimbos no texto do Postgres ("+00:00", zeros à direita cortados) e lê na ordem da
 * leitura de verdade, pelo mesmo mapeador. A resposta enxuta é montada como a rota monta: o que o planejador
 * gravou, ida e volta pelo mapeador, com as URLs assinadas. */

const W = 'obra-1';
const uuid = (group: string, n: number) => `${group.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sign = <P extends { storagePath: string; thumbPath: string }>(photo: P): P => ({
  ...photo,
  url: `assinada:${photo.storagePath}`,
  thumbUrl: `assinada:${photo.thumbPath}`,
});
/** O texto que o PostgREST devolve para um `timestamptz` gravado a partir de um ISO do JavaScript. */
const pgStamp = (iso: string) => {
  const [, head, fraction = ''] = /^(.*?)(?:\.(\d+))?Z$/.exec(iso) ?? [];
  if (!head) return iso;
  const trimmed = fraction.replace(/0+$/, '');
  return `${head}${trimmed ? `.${trimmed}` : ''}+00:00`;
};
const STAMPS = ['createdAt', 'updatedAt', 'resolvedAt', 'reopenedAt'] as const;
const stored = <T extends object>(row: T): T => {
  const out = { ...row } as Record<string, unknown>;
  for (const key of STAMPS) if (typeof out[key] === 'string') out[key] = pgStamp(out[key] as string);
  return out as T;
};
/** Para comparar a tela com a releitura: os carimbos viram o instante (o texto do banco e o do servidor diferem só
 * na forma, "…+00:00" e "…Z"), e o JSON tira as chaves vazias, como a resposta da rota. */
const comparable = <T>(data: T): T =>
  JSON.parse(JSON.stringify(data), (key, value) =>
    (STAMPS as readonly string[]).includes(key) && typeof value === 'string' ? stampMicros(value) : value,
  );
const ids = (rows: { id: string }[]) => rows.map(row => row.id);
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// ----- Segurança do trabalho (aba 6): a leitura ordena apontamentos e fotos por id -----

const SAFE_NOW = '2026-12-23T15:00:00.120Z';
const safetyCtx = (actorId = 'tst-1', now = SAFE_NOW) => ({ actorId, now, today: '2026-12-23', newId: () => 'novo' });
const sItem = (n: number, over: Partial<SafetyItem> = {}): SafetyItem => ({
  id: uuid('a', n),
  workId: W,
  typeId: 't1',
  consequence: 'Severa',
  probability: 'Possível',
  description: `Apontamento ${n}`,
  location: 'Térreo',
  observedOn: '2026-12-01',
  status: 'open',
  origin: 'app',
  createdBy: 'tst-1',
  createdAt: '2026-12-01T12:00:00+00:00',
  updatedAt: '2026-12-01T12:00:00+00:00',
  ...over,
});
const sPhoto = (item: number, n: number, over: Partial<SafetyPhoto> = {}): SafetyPhoto => ({
  id: uuid('b', n),
  itemId: uuid('a', item),
  workId: W,
  kind: 'issue',
  ...safetyPhotoPaths(W, uuid('a', item), uuid('b', n)),
  width: 1600,
  height: 1200,
  bytes: 300_000,
  createdBy: 'tst-1',
  createdAt: '2026-12-01T12:05:00+00:00',
  ...over,
});

/** O banco da aba 6: tipos, apontamentos e fotos de uma obra, como ficam gravados. */
interface SafetyDb {
  types: SafetyData['types'];
  items: SafetyItem[];
  photos: SafetyPhoto[];
}
function safetyDb(): SafetyDb {
  return {
    types: [
      {
        id: 't1',
        name: 'Proteções',
        orderIndex: 0,
        active: true,
        createdAt: '2026-11-01T12:00:00+00:00',
        updatedAt: '2026-11-01T12:00:00+00:00',
      },
    ],
    items: [
      sItem(10),
      sItem(30),
      sItem(50, { status: 'resolved', correctedOn: '2026-12-10', resolvedAt: '2026-12-10T12:00:00+00:00', resolvedBy: 'tst-2' }),
    ],
    photos: [sPhoto(10, 12), sPhoto(30, 5), sPhoto(30, 40), sPhoto(50, 7), sPhoto(50, 8, { kind: 'correction' })],
  };
}
/** Grava como `applyMutation` do repositório (o cascade leva as fotos do apontamento apagado). */
function writeSafety(db: SafetyDb, mutation: SafetyMutation): SafetyDb {
  const gone = new Set(mutation.delete.items);
  const gonePhotos = new Set(mutation.delete.photos);
  const updated = new Map(mutation.update.items.map(item => [item.id, item]));
  return {
    types: db.types,
    items: [...db.items.filter(item => !gone.has(item.id)), ...mutation.insert.items].map(item => stored(updated.get(item.id) ?? item)),
    photos: [...db.photos.filter(photo => !gonePhotos.has(photo.id) && !gone.has(photo.itemId)), ...mutation.insert.photos].map(stored),
  };
}
/** A leitura inteira (`loadSafety` + `withSignedUrls`): mapeador da leitura, ordem por id, tudo assinado. */
function readSafety(db: SafetyDb): SafetyData {
  return {
    types: db.types,
    items: db.items.map(item => safetyFromRow.items(safetyToRow.items(item))).sort(byId),
    photos: db.photos
      .map(photo => safetyFromRow.photos(safetyToRow.photos(photo)))
      .sort(byId)
      .map(sign),
  };
}
/** A resposta enxuta, montada como a rota monta. */
function safetyLean(before: SafetyData, mutation: SafetyMutation): SafetyLean | null {
  const lean = safetyLeanResult(before, mutation);
  if (!lean) return null;
  return {
    itemIds: lean.itemIds,
    items: lean.items.map(item => safetyFromRow.items(safetyToRow.items(item))),
    photos: lean.photos.map(photo => sign(safetyFromRow.photos(safetyToRow.photos(photo)))),
  };
}
const addSafetyPhoto = (item: number, n: number, kind: SafetyPhoto['kind'] = 'issue'): SafetyCommand => ({
  type: 'add_photo',
  itemId: uuid('a', item),
  photoId: uuid('b', n),
  kind,
  ...safetyPhotoPaths(W, uuid('a', item), uuid('b', n)),
  width: 1600,
  height: 1200,
  bytes: 250_000,
});
const safetyFields = {
  typeId: 't1',
  consequence: 'Morte',
  probability: 'Provável',
  location: ' Laje 3 ',
  observedOn: '2026-12-20',
} as const;

/** A sequência de uma ronda: cada comando é aplicado na tela pela resposta enxuta e comparado com a releitura. */
const SAFETY_STEPS: [string, SafetyCommand][] = [
  [
    'lançar (id no meio da ordem)',
    { type: 'create_item', workId: W, itemId: uuid('a', 20), description: '  Guarda-corpo solto ', ...safetyFields },
  ],
  [
    'lançar (id depois de todos)',
    { type: 'create_item', workId: W, itemId: uuid('a', 90), description: 'Fiação exposta', ...safetyFields },
  ],
  ['foto do apontamento novo', addSafetyPhoto(20, 3)],
  ['segunda foto, com id antes da primeira', addSafetyPhoto(20, 1)],
  ['foto da correção', addSafetyPhoto(20, 99, 'correction')],
  ['editar', { type: 'update_item', itemId: uuid('a', 30), description: 'Texto novo', ...safetyFields, typeId: undefined }],
  ['finalizar com texto', { type: 'resolve_item', itemId: uuid('a', 20), correctedOn: '2026-12-22', resolutionNote: ' Refixado. ' }],
  ['reabrir com justificativa', { type: 'reopen_item', itemId: uuid('a', 50), reason: 'Voltou a soltar.\r\nConferir.' }],
  ['apagar uma foto', { type: 'delete_photo', photoId: uuid('b', 40) }],
  ['edição em lote pequena', { type: 'update_items', workId: W, itemIds: [uuid('a', 10), uuid('a', 90)], location: 'Canteiro' }],
  ['apagar apontamento com fotos', { type: 'delete_item', itemId: uuid('a', 20) }],
];

test('segurança: a resposta enxuta aplicada na tela dá o mesmo que reler a obra, comando a comando', () => {
  let db = safetyDb();
  let screen = readSafety(db);
  for (const [name, command] of SAFETY_STEPS) {
    const before = readSafety(db);
    const mutation = planSafetyCommand(before, command, safetyCtx());
    const lean = safetyLean(before, mutation);
    assert.ok(lean, `${name}: tem resposta enxuta`);
    db = writeSafety(db, mutation);
    screen = mergeSafetyLean(screen, lean);
    const reread = readSafety(db);
    assert.deepEqual(comparable(screen), comparable(reread), name);
    // A ordem das listas é a da leitura: quem desempata pela posição continua desempatando igual.
    assert.deepEqual(ids(screen.items), ids(reread.items), `${name}: ordem dos apontamentos`);
    assert.deepEqual(ids(screen.photos), ids(reread.photos), `${name}: ordem das fotos`);
  }
});

test('segurança: a resposta enxuta traz só os apontamentos tocados, com todas as fotos deles, e não mexe no resto', () => {
  const before = readSafety(safetyDb());
  const lean = safetyLean(before, planSafetyCommand(before, addSafetyPhoto(30, 41), safetyCtx()))!;
  assert.deepEqual(lean.itemIds, [uuid('a', 30)]);
  assert.deepEqual(ids(lean.items), [uuid('a', 30)]);
  assert.deepEqual(ids(lean.photos), [uuid('b', 5), uuid('b', 40), uuid('b', 41)]);
  assert.ok(lean.photos.every(photo => photo.url && photo.thumbUrl));
  const merged = mergeSafetyLean(before, lean);
  // Os outros apontamentos e as fotos deles continuam sendo os mesmos objetos (a tela não refaz o que não mudou).
  assert.equal(merged.items[0], before.items[0]);
  assert.equal(
    merged.photos.find(photo => photo.id === uuid('b', 12)),
    before.photos.find(photo => photo.id === uuid('b', 12)),
  );
  assert.equal(merged.types, before.types);
  assert.notEqual(merged.items, before.items);
  // Apagar o apontamento: ele sai da resposta e leva as fotos, como o cascade.
  const removed = safetyLean(before, planSafetyCommand(before, { type: 'delete_item', itemId: uuid('a', 30) }, safetyCtx()))!;
  assert.deepEqual([removed.itemIds, removed.items, removed.photos], [[uuid('a', 30)], [], []]);
  const after = mergeSafetyLean(before, removed);
  assert.deepEqual(ids(after.items), [uuid('a', 10), uuid('a', 50)]);
  assert.deepEqual(ids(after.photos), [uuid('b', 7), uuid('b', 8), uuid('b', 12)]);
});

test('segurança: comando de tipo, repetição que não grava e lote grande ficam com a resposta inteira', () => {
  const before = readSafety(safetyDb());
  const plan = (command: SafetyCommand, actorId = 'tst-1') => planSafetyCommand(before, command, safetyCtx(actorId));
  assert.equal(safetyLeanResult(before, plan({ type: 'create_type', name: 'Elétrica' })), null);
  assert.equal(safetyLeanResult(before, plan({ type: 'update_type', typeId: 't1', active: false })), null);
  assert.equal(safetyLeanResult(before, plan({ type: 'reorder_types', typeIds: ['t1'] })), null);
  // Finalizar de novo o que a mesma pessoa já finalizou, com a mesma data: nada gravado, resposta inteira.
  const repeat = plan({ type: 'resolve_item', itemId: uuid('a', 50), correctedOn: '2026-12-10' }, 'tst-2');
  assert.equal(safetyLeanResult(before, repeat), null);
  const many: SafetyData = { ...before, items: Array.from({ length: LEAN_MAX_ITEMS + 1 }, (_, n) => sItem(100 + n)) };
  const bulk = (count: number) =>
    planSafetyCommand(many, { type: 'update_items', workId: W, itemIds: ids(many.items).slice(0, count), location: 'Torre' }, safetyCtx());
  assert.equal(safetyLeanResult(many, bulk(LEAN_MAX_ITEMS + 1)), null);
  assert.equal(safetyLeanResult(many, bulk(LEAN_MAX_ITEMS))?.items.length, LEAN_MAX_ITEMS);
});

// ----- Terminalidade (aba 5): a leitura ordena pendências e fotos por created_at e, no empate, por id -----

const TERM_NOW = '2026-12-23T15:00:00.500Z';
const termCtx = (actorId = 'user-1', now = TERM_NOW) => ({ actorId, now, today: '2026-12-23', newId: () => 'novo' });
const stamp = { createdAt: '2026-11-01T12:00:00+00:00', updatedAt: '2026-11-01T12:00:00+00:00' };
const tItem = (n: number, createdAt: string, over: Partial<TerminalityItem> = {}): TerminalityItem => ({
  id: uuid('c', n),
  workId: W,
  floorId: 'f1',
  unitId: 'u1',
  description: `Pendência ${n}`,
  typeId: 't1',
  observedOn: '2026-12-01',
  atrPersonId: 'p1',
  contractor: 'Acabamentos Silva',
  status: 'open',
  createdBy: 'user-1',
  createdAt,
  updatedAt: createdAt,
  ...over,
});
const tPhoto = (item: number, n: number, createdAt: string, over: Partial<TerminalityPhoto> = {}): TerminalityPhoto => ({
  id: uuid('d', n),
  itemId: uuid('c', item),
  workId: W,
  kind: 'issue',
  ...terminalityPhotoPaths(W, uuid('c', item), uuid('d', n)),
  width: 1600,
  height: 1200,
  bytes: 300_000,
  createdBy: 'user-1',
  createdAt,
  ...over,
});
type TermDb = TerminalityData;
function termDb(): TermDb {
  return {
    floors: [{ id: 'f1', workId: W, name: '4° pavto', orderIndex: 0, ...stamp }],
    units: [{ id: 'u1', workId: W, floorId: 'f1', name: '401', orderIndex: 0, ...stamp }],
    types: [{ id: 't1', workId: W, name: 'PINTURA', orderIndex: 0, active: true, ...stamp }],
    people: [{ id: 'p1', workId: W, name: 'Joana', active: true, ...stamp }],
    items: [
      // Duas do mesmo instante (importação num comando só) desempatam por id; a 70 nasceu antes da 20.
      tItem(70, '2026-12-01T12:00:00+00:00'),
      tItem(20, '2026-12-02T09:30:00.25+00:00'),
      tItem(40, '2026-12-02T09:30:00.25+00:00', {
        status: 'resolved',
        correctedOn: '2026-12-10',
        resolvedAt: '2026-12-10T12:00:00+00:00',
        resolvedBy: 'user-2',
        resolutionNote: 'Repintado',
      }),
      // Carimbo à frente do relógio do servidor: a pendência nova entra ANTES dela na leitura.
      tItem(5, '2026-12-23T15:00:01.123456+00:00'),
    ],
    photos: [
      tPhoto(70, 9, '2026-12-01T12:01:00+00:00'),
      tPhoto(20, 3, '2026-12-02T09:31:00+00:00'),
      tPhoto(40, 4, '2026-12-02T09:32:00+00:00'),
      tPhoto(40, 2, '2026-12-10T11:59:00+00:00', { kind: 'correction' }),
      tPhoto(5, 1, '2026-12-23T15:00:02+00:00'),
    ],
  };
}
function writeTerm(db: TermDb, mutation: TerminalityMutation): TermDb {
  const gone = new Set(mutation.delete.items);
  const gonePhotos = new Set(mutation.delete.photos);
  const updated = new Map(mutation.update.items.map(item => [item.id, item]));
  return {
    ...db,
    items: [...db.items.filter(item => !gone.has(item.id)), ...mutation.insert.items].map(item => stored(updated.get(item.id) ?? item)),
    photos: [...db.photos.filter(photo => !gonePhotos.has(photo.id) && !gone.has(photo.itemId)), ...mutation.insert.photos].map(stored),
  };
}
/** A ordem do banco: instante com a precisão dele (microssegundos) e, no empate, o id. */
const dbOrder = (a: { id: string; createdAt: string }, b: { id: string; createdAt: string }) =>
  stampMicros(a.createdAt) - stampMicros(b.createdAt) || byId(a, b);
function readTerm(db: TermDb): TerminalityData {
  return {
    ...db,
    items: db.items.map(item => terminalityFromRow.items(terminalityToRow.items(item))).sort(dbOrder),
    photos: db.photos
      .map(photo => terminalityFromRow.photos(terminalityToRow.photos(photo)))
      .sort(dbOrder)
      .map(sign),
  };
}
function termLean(before: TerminalityData, mutation: TerminalityMutation): TerminalityLean | null {
  const lean = terminalityLeanResult(before, mutation);
  if (!lean) return null;
  return {
    itemIds: lean.itemIds,
    items: lean.items.map(item => terminalityFromRow.items(terminalityToRow.items(item))),
    photos: lean.photos.map(photo => sign(terminalityFromRow.photos(terminalityToRow.photos(photo)))),
  };
}
const addTermPhoto = (item: number, n: number, kind: TerminalityPhoto['kind'] = 'issue'): TerminalityCommand => ({
  type: 'add_photo',
  itemId: uuid('c', item),
  photoId: uuid('d', n),
  kind,
  ...terminalityPhotoPaths(W, uuid('c', item), uuid('d', n)),
  width: 1600,
  height: 1200,
  bytes: 250_000,
});
const termFields = { floorId: 'f1', unitId: 'u1', typeId: 't1', observedOn: '2026-12-20', atrPersonId: 'p1', contractor: ' Elétrica Luz ' };

const TERM_STEPS: [string, TerminalityCommand][] = [
  [
    'cadastrar (entra antes da que tem carimbo adiantado)',
    { type: 'create_item', workId: W, itemId: uuid('c', 60), description: ' Tomada sem espelho ', ...termFields },
  ],
  [
    'outra no mesmo instante, com id menor',
    { type: 'create_item', workId: W, itemId: uuid('c', 30), description: 'Rodapé solto', ...termFields },
  ],
  ['foto da pendência nova', addTermPhoto(60, 8)],
  ['segunda foto, mesmo instante e id menor', addTermPhoto(60, 6)],
  ['foto da correção', addTermPhoto(60, 7, 'correction')],
  ['editar', { type: 'update_item', itemId: uuid('c', 20), description: 'Texto novo', ...termFields, unitId: undefined, contractor: '' }],
  ['resolver com texto', { type: 'resolve_item', itemId: uuid('c', 60), correctedOn: '2026-12-22', resolutionNote: ' Espelho colocado. ' }],
  ['reabrir (limpa o texto da correção)', { type: 'reopen_item', itemId: uuid('c', 40) }],
  ['apagar uma foto', { type: 'delete_photo', photoId: uuid('d', 4) }],
  ['edição em lote pequena', { type: 'update_items', workId: W, itemIds: [uuid('c', 70), uuid('c', 5)], contractor: 'Hidrotec' }],
  ['apagar pendência com fotos', { type: 'delete_item', itemId: uuid('c', 60) }],
];

test('terminalidade: a resposta enxuta aplicada na tela dá o mesmo que reler a obra, comando a comando', () => {
  let db = termDb();
  let screen = readTerm(db);
  assert.deepEqual(ids(screen.items), [uuid('c', 70), uuid('c', 20), uuid('c', 40), uuid('c', 5)]);
  for (const [name, command] of TERM_STEPS) {
    const before = readTerm(db);
    const mutation = planTerminalityCommand(before, command, termCtx());
    const lean = termLean(before, mutation);
    assert.ok(lean, `${name}: tem resposta enxuta`);
    db = writeTerm(db, mutation);
    screen = mergeTerminalityLean(screen, lean);
    const reread = readTerm(db);
    assert.deepEqual(comparable(screen), comparable(reread), name);
    assert.deepEqual(ids(screen.items), ids(reread.items), `${name}: ordem das pendências`);
    assert.deepEqual(ids(screen.photos), ids(reread.photos), `${name}: ordem das fotos`);
    // O cadastro (pavimentos, unidades, tipos, responsáveis) nem é tocado: são os mesmos arrays.
    assert.equal(screen.floors, db.floors);
  }
});

test('terminalidade: a pendência nova entra na posição da leitura, não no fim da lista', () => {
  const before = readTerm(termDb());
  const mutation = planTerminalityCommand(
    before,
    { type: 'create_item', workId: W, itemId: uuid('c', 60), description: 'Nova', ...termFields },
    termCtx(),
  );
  const merged = mergeTerminalityLean(before, termLean(before, mutation)!);
  assert.deepEqual(ids(merged.items), [uuid('c', 70), uuid('c', 20), uuid('c', 40), uuid('c', 60), uuid('c', 5)]);
});

test('terminalidade: cadastro, repetição que não grava e lote grande ficam com a resposta inteira', () => {
  const before = readTerm(termDb());
  const plan = (command: TerminalityCommand, actorId = 'user-1') => planTerminalityCommand(before, command, termCtx(actorId));
  assert.equal(terminalityLeanResult(before, plan({ type: 'create_floors', workId: W, names: ['Térreo'] })), null);
  assert.equal(terminalityLeanResult(before, plan({ type: 'create_units', floorId: 'f1', names: ['402'] })), null);
  assert.equal(terminalityLeanResult(before, plan({ type: 'update_type', typeId: 't1', active: false })), null);
  assert.equal(terminalityLeanResult(before, plan({ type: 'create_person', workId: W, name: 'Carlos' })), null);
  const repeat = plan({ type: 'resolve_item', itemId: uuid('c', 40), correctedOn: '2026-12-10', resolutionNote: 'Repintado' }, 'user-2');
  assert.equal(terminalityLeanResult(before, repeat), null);
  const many: TerminalityData = { ...before, items: Array.from({ length: LEAN_MAX_ITEMS + 1 }, (_, n) => tItem(100 + n, stamp.createdAt)) };
  const bulk = (count: number) =>
    planTerminalityCommand(many, { type: 'update_items', workId: W, itemIds: ids(many.items).slice(0, count), contractor: 'X' }, termCtx());
  assert.equal(terminalityLeanResult(many, bulk(LEAN_MAX_ITEMS + 1)), null);
  assert.equal(terminalityLeanResult(many, bulk(LEAN_MAX_ITEMS))?.items.length, LEAN_MAX_ITEMS);
});

// ----- As peças -----

test('carimbo em microssegundos: o texto do banco e o do servidor dão o mesmo instante', () => {
  assert.equal(stampMicros('2026-12-23T15:00:00.500Z'), stampMicros('2026-12-23T15:00:00.5+00:00'));
  assert.equal(stampMicros('2026-12-23T15:00:00Z'), stampMicros('2026-12-23T15:00:00+00:00'));
  assert.equal(stampMicros('2026-12-23T12:00:00-03:00'), stampMicros('2026-12-23T15:00:00Z'));
  assert.equal(stampMicros('2026-12-23T15:00:00.000001+00:00') - stampMicros('2026-12-23T15:00:00+00:00'), 1);
  assert.equal(stampMicros('2026-12-23T15:00:00.123456+00:00') - stampMicros('2026-12-23T15:00:00.123Z'), 456);
  assert.equal(stampMicros('2026-12-23T15:00:00.25+00:00') - stampMicros('2026-12-23T15:00:00Z'), 250_000);
  assert.ok(Number.isNaN(stampMicros('ontem')));
  // Mesmo instante desempata por id; carimbo ilegível cai na comparação de texto, sem quebrar.
  const row = (id: string, createdAt: string) => ({ id, createdAt });
  assert.ok(byCreation(row('b', '2026-12-23T15:00:00.5+00:00'), row('a', '2026-12-23T15:00:00.500Z')) > 0);
  assert.ok(byCreation(row('a', '2026-12-23T15:00:00.499999+00:00'), row('b', '2026-12-23T15:00:00.5Z')) < 0);
  assert.ok(byCreation(row('a', 'x'), row('b', 'y')) < 0);
});

test('troca de linhas: o que continua fica no lugar, o que não voltou sai e o novo entra na ordem', () => {
  const row = (id: string, group: string, value = 0) => ({ id, group, value });
  const current = [row('a', 'x'), row('c', 'y'), row('e', 'x'), row('g', 'y'), row('i', 'x')];
  const merged = mergeLeanRows(current, r => r.group === 'y', [row('g', 'y', 1), row('d', 'y'), row('z', 'y'), row('0', 'y')], byId);
  assert.deepEqual(ids(merged), ['0', 'a', 'd', 'e', 'g', 'i', 'z']);
  assert.equal(merged.find(r => r.id === 'g')?.value, 1);
  assert.equal(merged[1], current[0]);
  // Nada no recorte e nada chegando: a lista sai igual, em outro array.
  assert.deepEqual(
    mergeLeanRows(current, () => false, [], byId),
    current,
  );
});
