import test from 'node:test';
import assert from 'node:assert/strict';
import type { StockItem } from '../src/domain/stock';
import type { StockExitRequest } from '../src/domain/stock-exit';
import {
  nextStockView,
  parseScanDraft,
  readScanDraft,
  SCAN_DRAFT_MAX_AGE_MS,
  scanDraftKey,
  scanLaunchedAsShown,
  scanRequestSignature,
  serializeScanDraft,
  stockPollDelay,
  stockRefreshing,
  writeScanDraft,
  type ScanDraft,
  type StockView,
  type StockWireReady,
} from '../src/modules/estoque/api';
import type { ScanBatch, ScanLine } from '../src/modules/estoque/scan-model';

/** Aba 3.5, Estoque (22/12/2026): o lote bipado guardado no aparelho e o que a tela mostra enquanto o
 * servidor relê o Sienge. Só as partes puras de `modules/estoque/api.ts`.
 *
 * O lote guardado mantém o `batchId`: é por ele que a rota não lança o mesmo lote duas vezes no Sienge. */

const NOW = Date.parse('2026-12-22T15:00:00.000Z');
const SAVED = '2026-12-22T14:40:00.000Z';

const line = (itemId: string, over: Partial<ScanLine> = {}): ScanLine => ({
  itemId,
  quantity: '2',
  code: '7891000100103',
  lineKey: '0:0',
  appropriation: { buildingUnitId: 1, sheetItemId: 55, code: '01.002', description: 'Alvenaria', unitName: 'Torre' },
  ...over,
});
const batch = (over: Partial<ScanBatch> = {}): ScanBatch => ({
  batchId: 'lote-1',
  typeId: 2,
  lines: [line('i-cimento'), line('i-areia', { quantity: '1,5', code: '', lineKey: null, appropriation: undefined })],
  contractor: 'Hidrotec',
  localId: 'local-3',
  note: 'Torre A',
  ...over,
});
const item = (id: string, name: string): StockItem => ({
  id,
  name,
  unit: 'sc',
  category: '',
  siengeCode: '101',
  siengeResourceId: 101,
  active: true,
  createdBy: 'u-0',
  createdAt: SAVED,
  updatedAt: SAVED,
});
const draft = (over: Partial<ScanDraft> = {}): ScanDraft => ({
  batch: batch(),
  savedAt: SAVED,
  attempt: null,
  uncertain: null,
  items: [],
  ...over,
});

/** Um `localStorage` de mentira. `full`: recusa gravar, como um aparelho sem espaço. */
function fakeStorage(initial: Record<string, string> = {}, full = false) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error('QuotaExceededError');
      data.set(key, value);
    },
    removeItem: (key: string) => void data.delete(key),
  };
}

test('lote guardado: volta inteiro, com o MESMO batchId, as quantidades como foram digitadas e a apropriação de cada linha', () => {
  const saved = draft({
    attempt: { at: '2026-12-22T14:39:00.000Z', signatures: ['a'] },
    uncertain: 'O Sienge não confirmou.',
    items: [item('i-areia', 'Areia média')],
  });
  const back = parseScanDraft(serializeScanDraft(saved), NOW);
  assert.deepEqual(back, saved);
  assert.equal(back?.batch.batchId, 'lote-1', 'o reenvio do lote recuperado cai na idempotência da rota');
  // `undefined` (apropriação ainda não decidida) e `null` (sem apropriação, por escolha) são diferentes e voltam assim.
  assert.equal(back?.batch.lines[1].appropriation, undefined);
  const chosen = parseScanDraft(serializeScanDraft(draft({ batch: batch({ lines: [line('i-cimento', { appropriation: null })] }) })), NOW);
  assert.equal(chosen?.batch.lines[0].appropriation, null);
});

test('lote guardado: a chave é por obra e por pessoa', () => {
  assert.equal(scanDraftKey('obra-1', 'u-ana'), 'obra360:estoque:lote:obra-1:u-ana');
  assert.notEqual(scanDraftKey('obra-1', 'u-ana'), scanDraftKey('obra-2', 'u-ana'));
  assert.notEqual(scanDraftKey('obra-1', 'u-ana'), scanDraftKey('obra-1', 'u-bia'));
});

test('lote guardado: passa de 12 horas e não volta; relógio do aparelho atrasado também não', () => {
  const raw = serializeScanDraft(draft());
  const saved = Date.parse(SAVED);
  assert.equal(SCAN_DRAFT_MAX_AGE_MS, 12 * 60 * 60 * 1000);
  assert.ok(parseScanDraft(raw, saved + SCAN_DRAFT_MAX_AGE_MS), 'no limite ainda vale');
  assert.equal(parseScanDraft(raw, saved + SCAN_DRAFT_MAX_AGE_MS + 1), null, 'é de outro turno');
  assert.ok(parseScanDraft(raw, saved - 30_000), 'meio minuto de diferença de relógio passa');
  assert.equal(parseScanDraft(raw, saved - 5 * 60_000), null, 'guardado "no futuro" não é confiável');
});

test('lote guardado: nada, texto quebrado, versão desconhecida ou lote vazio começam um lote novo', () => {
  assert.equal(parseScanDraft(null, NOW), null);
  assert.equal(parseScanDraft('', NOW), null);
  assert.equal(parseScanDraft('{"v":1,"batch":', NOW), null);
  assert.equal(parseScanDraft('[1,2]', NOW), null);
  assert.equal(parseScanDraft(JSON.stringify({ ...draft(), v: 2 }), NOW), null);
  assert.equal(parseScanDraft(JSON.stringify({ v: 1, ...draft(), savedAt: 'ontem' }), NOW), null);
  assert.equal(parseScanDraft(serializeScanDraft(draft({ batch: batch({ lines: [] }) })), NOW), null, 'lote sem linhas não é lote');
  assert.equal(parseScanDraft(serializeScanDraft(draft({ batch: batch({ batchId: '' }) })), NOW), null, 'sem batchId não há idempotência');
});

test('lote guardado: uma linha estranha derruba o lote todo (melhor bipar de novo que registrar pela metade)', () => {
  const broken = (change: (lines: Record<string, unknown>[]) => unknown, field: Record<string, unknown> = {}) => {
    const raw = JSON.parse(serializeScanDraft(draft())) as { batch: Record<string, unknown> & { lines: Record<string, unknown>[] } };
    raw.batch.lines = change(raw.batch.lines) as Record<string, unknown>[];
    Object.assign(raw.batch, field);
    return parseScanDraft(JSON.stringify(raw), NOW);
  };
  assert.ok(
    broken(lines => lines),
    'sem mexer, volta',
  );
  assert.equal(
    broken(lines => [lines[0], { ...lines[1], quantity: 3 }]),
    null,
    'quantidade que não é o texto do campo',
  );
  assert.equal(
    broken(lines => [lines[0], { ...lines[1], itemId: '' }]),
    null,
    'linha sem insumo',
  );
  assert.equal(
    broken(lines => [lines[0], { ...lines[0] }]),
    null,
    'o mesmo insumo em duas linhas',
  );
  assert.equal(
    broken(lines => [{ ...lines[0], appropriation: { buildingUnitId: 'x', sheetItemId: 55 } }]),
    null,
    'apropriação sem os códigos do Sienge',
  );
  assert.equal(
    broken(lines => [{ ...lines[0], lineKey: 7 }]),
    null,
    'linha do estoque que não é texto',
  );
  assert.equal(
    broken(lines => Array.from({ length: 201 }, (_, index) => ({ ...lines[0], itemId: `i-${index}` }))),
    null,
    'mais linhas que o limite de um lote',
  );
  assert.equal(
    broken(lines => lines, { typeId: '2' }),
    null,
    'tipo de saída que não é o código',
  );
  assert.equal(
    broken(lines => lines, { contractor: 12 }),
    null,
    'empreiteiro que não é texto',
  );
  assert.equal(
    broken(() => 'linhas'),
    null,
  );
});

test('lote guardado: marca de envio sem resposta malformada derruba o lote; insumo estranho da lista de nomes só sai da lista', () => {
  const withAttempt = (attempt: unknown) => parseScanDraft(JSON.stringify({ v: 1, ...draft(), attempt }), NOW);
  assert.equal(withAttempt({ at: SAVED, signatures: [] }), null, 'envio marcado sem dizer o que mandou');
  assert.equal(withAttempt({ at: 'ontem', signatures: ['a'] }), null);
  assert.equal(withAttempt({ at: SAVED, signatures: [1] }), null);
  assert.deepEqual(withAttempt({ at: SAVED, signatures: ['a', 'b'] })?.attempt, { at: SAVED, signatures: ['a', 'b'] });

  const withItems = parseScanDraft(JSON.stringify({ v: 1, ...draft(), items: [item('i-areia', 'Areia média'), { id: 'x' }, 'lixo'] }), NOW);
  assert.deepEqual(
    withItems?.items.map(found => found.name),
    ['Areia média'],
  );
  assert.equal(withItems?.batch.lines.length, 2, 'o nome é só para mostrar: o lote continua valendo');
});

test('aparelho: guarda, lê de volta, apaga o que não serve mais e apaga quando o lote termina', () => {
  const key = scanDraftKey('obra-1', 'u-ana');
  const storage = fakeStorage();
  assert.equal(readScanDraft(key, NOW, storage), null, 'nada guardado');

  assert.equal(writeScanDraft(key, draft(), storage), true);
  assert.deepEqual(readScanDraft(key, NOW, storage), draft());
  assert.equal(readScanDraft(scanDraftKey('obra-1', 'u-bia'), NOW, storage), null, 'o lote é de quem bipou');

  // Lote sem linhas (lançado, limpo, ou a última linha removida) apaga o guardado.
  assert.equal(writeScanDraft(key, draft({ batch: batch({ lines: [] }) }), storage), true);
  assert.equal(storage.data.has(key), false);
  writeScanDraft(key, draft(), storage);
  assert.equal(writeScanDraft(key, null, storage), true);
  assert.equal(storage.data.has(key), false);

  // Vencido ou quebrado: não volta e sai do aparelho.
  writeScanDraft(key, draft(), storage);
  assert.equal(readScanDraft(key, NOW + SCAN_DRAFT_MAX_AGE_MS, storage), null);
  assert.equal(storage.data.has(key), false, 'o vencido é apagado na leitura');
  storage.data.set(key, 'não é um lote');
  assert.equal(readScanDraft(key, NOW, storage), null);
  assert.equal(storage.data.has(key), false);
});

test('aparelho que não guarda (sem espaço, armazenamento bloqueado): a tela fica sabendo, e nada quebra', () => {
  const key = scanDraftKey('obra-1', 'u-ana');
  assert.equal(writeScanDraft(key, draft(), fakeStorage({}, true)), false, 'a tela avisa que o lote vive só na página');
  assert.equal(writeScanDraft(key, draft(), null), false, 'sem localStorage');
  assert.equal(writeScanDraft(key, null, null), true, 'não havia o que guardar');
  assert.equal(readScanDraft(key, NOW, null), null);
  const broken = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => undefined,
    removeItem: () => undefined,
  };
  assert.equal(readScanDraft(key, NOW, broken), null);
});

// ----- Envio sem resposta -----

const request = (over: Partial<StockExitRequest> = {}): StockExitRequest => ({
  batchId: 'lote-1',
  movementTypeId: 2,
  lines: [
    { itemId: 'i-cimento', detailId: null, trademarkId: null, quantity: 2, appropriation: { buildingUnitId: 1, sheetItemId: 55 } },
    { itemId: 'i-areia', detailId: null, trademarkId: null, quantity: 1.5, appropriation: null },
  ],
  contractor: 'Hidrotec',
  ...over,
});

test('assinatura do pedido: o mesmo conteúdo dá o mesmo texto em qualquer ordem de bipagem; qualquer mudança dá outro', () => {
  const base = scanRequestSignature(request());
  assert.equal(scanRequestSignature(request({ lines: [...request().lines].reverse() })), base);
  const more = request();
  more.lines[0] = { ...more.lines[0], quantity: 3 };
  assert.notEqual(scanRequestSignature(more), base, 'quantidade diferente');
  assert.notEqual(scanRequestSignature(request({ lines: request().lines.slice(0, 1) })), base, 'uma linha a menos');
  assert.notEqual(scanRequestSignature(request({ contractor: 'Outra' })), base, 'outro empreiteiro');
  assert.notEqual(scanRequestSignature(request({ batchId: 'lote-2' })), base, 'outro lote');
});

test('"já lançado" depois de um envio sem resposta: só dá para dizer que a lista foi lançada se ela não mudou desde então', () => {
  const sent = scanRequestSignature(request());
  const changed = scanRequestSignature(request({ lines: request().lines.slice(0, 1) }));
  assert.equal(scanLaunchedAsShown(null, sent), true, 'nenhum envio sem resposta: o duplicado é o próprio lote');
  assert.equal(scanLaunchedAsShown({ at: SAVED, signatures: [sent] }, sent), true, 'reenvio da mesma lista');
  assert.equal(scanLaunchedAsShown({ at: SAVED, signatures: [sent] }, changed), false, 'a lista mudou depois do envio que foi lançado');
  assert.equal(
    scanLaunchedAsShown({ at: SAVED, signatures: [sent, changed] }, changed),
    false,
    'dois envios sem resposta, diferentes: não dá para saber qual foi lançado',
  );
});

// ----- A leitura na tela -----

const ok = (readAt: string) => ({
  status: 'ok' as const,
  costCenterId: 32,
  readAt,
  nextReadAt: '2026-12-22T15:15:00.000Z',
  movementsReadAt: readAt,
});
const wire = (over: Partial<StockWireReady> = {}): StockWireReady =>
  ({
    available: true,
    canEdit: true,
    canManage: false,
    contractors: ['Hidrotec'],
    locals: [{ id: 'local-3', name: 'Torre A' }],
    siengeLinked: true,
    items: [item('i-cimento', 'Cimento CP II')],
    sienge: ok('2026-12-22T14:05:00.000Z'),
    ...over,
  }) as StockWireReady;
const shown = (response: StockWireReady): StockView => nextStockView(null, response).data;

test('tela: a primeira resposta vira o que a tela mostra, com a marca de "atualizando" que veio', () => {
  const refresh = { position: { status: 'refreshing' as const }, movements: { status: 'fresh' as const } };
  const first = nextStockView(null, wire({ refresh }));
  assert.equal(first.kept, null);
  assert.deepEqual([first.data.contractors, first.data.locals.length, first.data.refresh], [['Hidrotec'], 1, refresh]);
  assert.equal('available' in first.data, false);
  assert.equal(stockRefreshing(first.data.refresh), true);
  assert.equal(stockRefreshing(undefined), false);
  assert.equal(stockRefreshing({ position: { status: 'fresh' }, movements: { status: 'refreshing' } }), true);
  assert.equal(
    stockRefreshing({ position: { status: 'failed', at: SAVED, retryAt: SAVED, message: 'Sienge fora.' }, movements: { status: 'fresh' } }),
    false,
    'releitura falhada não é releitura em andamento: a tela para de perguntar',
  );
});

test('tela: resposta só da posição troca o que vem do Sienge e mantém os empreiteiros e os locais que a tela já tinha', () => {
  const current = shown(wire({ refresh: { position: { status: 'refreshing' }, movements: { status: 'fresh' } } }));
  const { contractors: _contractors, locals: _locals, ...positionOnly } = wire({ sienge: ok('2026-12-22T15:00:04.000Z') });
  const next = nextStockView(current, positionOnly);
  assert.equal(next.kept, null);
  assert.deepEqual([next.data.contractors, next.data.locals], [current.contractors, current.locals]);
  assert.equal(next.data.sienge.status === 'ok' && next.data.sienge.readAt, '2026-12-22T15:00:04.000Z', 'a leitura nova entrou');
  assert.equal(next.data.refresh, undefined, 'e a marca de "atualizando" saiu');
  // Sem nada na tela, a resposta sem as listas não quebra.
  assert.deepEqual(nextStockView(null, positionOnly).data.contractors, []);
});

test('tela: o Sienge falhou numa atualização e havia posição lida: os dados anteriores continuam, com o motivo para o aviso', () => {
  const current = shown(wire({ refresh: { position: { status: 'refreshing' }, movements: { status: 'fresh' } } }));
  const failed = nextStockView(current, wire({ items: [], sienge: { status: 'error', message: 'Não foi possível conectar ao Sienge.' } }));
  assert.equal(failed.kept, 'Não foi possível conectar ao Sienge.');
  assert.deepEqual(failed.data.sienge, current.sienge, 'a leitura mostrada é a última boa, com a hora dela');
  assert.deepEqual(failed.data.items, current.items);
  assert.equal(failed.data.refresh, undefined, 'sem a marca de "atualizando": a tela para de perguntar sozinha');

  const denied = nextStockView(current, wire({ sienge: { status: 'denied' } }));
  assert.match(denied.kept ?? '', /recusou a leitura do estoque/);
  assert.deepEqual(denied.data.sienge, current.sienge);
});

test('tela: sem posição lida antes, ou com a obra desligada do Sienge, vale a resposta nova', () => {
  const failing = wire({ sienge: { status: 'error', message: 'Sienge fora.' } });
  assert.deepEqual([nextStockView(null, failing).kept, nextStockView(null, failing).data.sienge.status], [null, 'error']);
  const stillFailing = nextStockView(shown(failing), failing);
  assert.deepEqual([stillFailing.kept, stillFailing.data.sienge.status], [null, 'error'], 'não havia leitura boa para manter');

  // Desligaram a obra do empreendimento: não é falha passageira, e a posição antiga não pode ficar na tela.
  const unlinked = nextStockView(shown(wire()), wire({ sienge: { status: 'unlinked' }, siengeLinked: false }));
  assert.deepEqual([unlinked.kept, unlinked.data.sienge.status, unlinked.data.siengeLinked], [null, 'unlinked', false]);
});

test('tela: pergunta se a releitura chegou em intervalos crescentes e para sozinha', () => {
  const delays: number[] = [];
  for (let attempt = 0; stockPollDelay(attempt) !== null; attempt++) delays.push(stockPollDelay(attempt)!);
  assert.deepEqual(delays.slice(0, 4), [2000, 3000, 5000, 8000]);
  assert.ok(
    delays.every((delay, index) => index === 0 || delay >= delays[index - 1]),
    'nunca aperta o passo',
  );
  assert.equal(delays.length, 10);
  const total = delays.reduce((sum, delay) => sum + delay, 0);
  assert.ok(total >= 150_000 && total <= 300_000, 'cobre a leitura longa dos movimentos e não pergunta para sempre');
  assert.equal(stockPollDelay(delays.length), null, 'depois da última, fica o botão "Atualizar"');
});
