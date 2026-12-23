import test from 'node:test';
import assert from 'node:assert/strict';
import { SiengeError } from '../src/infrastructure/integrations/sienge/client';
import {
  STOCK_MOVEMENTS_MIN_INTERVAL_MS,
  STOCK_POSITION_MIN_INTERVAL_MS,
  STOCK_REFRESH_RETRY_MS,
  StockInventoryReader,
  withLastStockReading,
  type SiengeInventoryMovement,
  type SiengeInventoryResource,
} from '../src/infrastructure/integrations/sienge/stock-inventory';

/** Aba 3.5, Estoque, modo "última leitura" (22/12/2026). Vencida a memória da posição (ou depois de um
 * lançamento), `GET /api/estoque` não espera mais o Sienge: devolve na hora a última leitura, com a hora
 * dela, marcada como "sendo relida", e a leitura nova acontece por trás, uma só por centro de custo. A
 * posição continua vindo SEMPRE do Sienge: o que volta é sempre uma leitura inteira de lá. A saída bipada,
 * a entrada de nota, o Dashboard geral e a Claudia continuam na leitura estrita, que espera a nova. */

const NOW = '2026-12-22T15:00:00.000Z';
const iso = (ms: number) => new Date(ms).toISOString();

const resources = (quantity: number): SiengeInventoryResource[] => [
  {
    resourceId: 101,
    name: 'Cimento CP II',
    unit: 'sc',
    quantity,
    averagePrice: 30,
    lines: [{ detailId: null, trademarkId: null, label: '', quantity }],
  },
];
const movement = (id: number): SiengeInventoryMovement => ({
  id,
  resourceId: 101,
  name: 'Cimento CP II',
  unit: 'sc',
  kind: 'out',
  date: '2026-12-22',
  quantity: 1,
  value: 30,
  typeLabel: 'CONSUMO',
  typeId: 2,
  documentId: 'REQ',
  document: `REQ ${id}`,
  supplier: '',
  detail: '',
});

interface Deferred<T> {
  resolve: (value: T) => void;
  reject: (cause: unknown) => void;
}
/** Um Sienge de mentira em que cada leitura fica no ar até o teste soltar: dá para ver o que a tela recebe
 * ENQUANTO a releitura acontece. `positions` e `movements` contam as chamadas feitas. */
function slowSienge() {
  const state = {
    clock: Date.parse(NOW),
    positions: 0,
    movements: 0,
    positionReads: [] as Deferred<SiengeInventoryResource[]>[],
    movementReads: [] as Deferred<SiengeInventoryMovement[]>[],
  };
  const reader = new StockInventoryReader({
    now: () => state.clock,
    readPosition: () =>
      new Promise((resolve, reject) => {
        state.positions += 1;
        state.positionReads.push({ resolve, reject });
      }),
    readMovements: () =>
      new Promise((resolve, reject) => {
        state.movements += 1;
        state.movementReads.push({ resolve, reject });
      }),
  });
  /** Solta a leitura da posição que está no ar, com o saldo dado. */
  const position = (quantity: number) => state.positionReads.shift()!.resolve(resources(quantity));
  const failPosition = (cause: unknown) => state.positionReads.shift()!.reject(cause);
  const moves = (id: number) => state.movementReads.shift()!.resolve([movement(id)]);
  const failMoves = (cause: unknown) => state.movementReads.shift()!.reject(cause);
  /** Deixa as promessas encadeadas andarem. */
  const settle = async () => {
    for (let turn = 0; turn < 10; turn++) await new Promise<void>(resolve => setImmediate(resolve));
  };
  /** A primeira leitura da obra (servidor recém-iniciado): sempre esperada. */
  const firstRead = async () => {
    const reading = reader.read(32, { movements: true, allowStale: true });
    await settle();
    position(10);
    await settle();
    moves(1);
    return reading;
  };
  return { state, reader, position, failPosition, moves, failMoves, settle, firstRead };
}
const offline = () => new SiengeError('Não foi possível conectar ao Sienge. Tente novamente.', 502);

test('última leitura: sem nada guardado a primeira leitura é esperada, e sai sem marca de releitura', async () => {
  const sienge = slowSienge();
  const first = await sienge.firstRead();
  assert.deepEqual(
    [first.resources[0].quantity, first.readAt, first.movements?.[0].id, first.movementsReadAt],
    [10, NOW, 1, NOW],
    'a posição e os movimentos são os que o Sienge devolveu',
  );
  assert.deepEqual(first.refresh, { position: false, movements: false, positionFailure: null, movementsFailure: null });
  assert.deepEqual([sienge.state.positions, sienge.state.movements], [1, 1]);

  // Dentro da janela: a mesma leitura, sem chamada nova e sem marca.
  sienge.state.clock += 14 * 60_000;
  const cached = await sienge.reader.read(32, { movements: true, allowStale: true });
  assert.deepEqual([cached.readAt, cached.refresh?.position, sienge.state.positions], [NOW, false, 1]);
});

test('última leitura: vencida a janela, devolve na hora a leitura anterior marcada e relê por trás', async () => {
  const sienge = slowSienge();
  await sienge.firstRead();
  sienge.state.clock += STOCK_POSITION_MIN_INTERVAL_MS;

  // Não espera: a leitura do Sienge ainda está no ar quando a resposta sai.
  const stale = await sienge.reader.read(32, { movements: true, allowStale: true });
  assert.deepEqual(
    [stale.resources[0].quantity, stale.readAt, stale.refresh?.position, stale.refresh?.positionFailure],
    [10, NOW, true, null],
    'o saldo e a hora são os da última leitura, com a marca de que está sendo relida',
  );
  assert.equal(
    stale.nextReadAt,
    iso(Date.parse(NOW) + STOCK_POSITION_MIN_INTERVAL_MS),
    'a hora da próxima leitura é a da leitura devolvida',
  );
  assert.deepEqual([stale.refresh?.movements, stale.movements?.[0].id], [false, 1], 'os movimentos ainda estão na janela de 60 minutos');
  assert.equal(sienge.state.positions, 2, 'a releitura começou por trás');

  // A tela pergunta de novo enquanto espera: nenhuma chamada nova ao Sienge.
  await sienge.reader.read(32, { movements: true, allowStale: true });
  await sienge.reader.read(32, { movements: false, allowStale: true });
  assert.equal(sienge.state.positions, 2, 'uma releitura por centro de custo de cada vez');

  // Chegou: a próxima resposta troca o saldo e a hora, e a marca sai.
  const arrivedAt = (sienge.state.clock += 4000);
  sienge.position(7);
  await sienge.settle();
  const fresh = await sienge.reader.read(32, { movements: true, allowStale: true });
  assert.deepEqual([fresh.resources[0].quantity, fresh.readAt, fresh.refresh?.position], [7, iso(arrivedAt), false]);
  assert.deepEqual([sienge.state.positions, sienge.state.movements], [2, 1]);
});

test('última leitura: a leitura estrita (saída bipada, entrada de nota) espera a nova, e entra na releitura que já está no ar', async () => {
  const sienge = slowSienge();
  await sienge.firstRead();
  sienge.state.clock += STOCK_POSITION_MIN_INTERVAL_MS;

  const stale = await sienge.reader.read(32, { movements: false, allowStale: true });
  assert.equal(stale.resources[0].quantity, 10);
  let done = false;
  const strict = sienge.reader.read(32, { movements: false }).then(read => {
    done = true;
    return read;
  });
  await sienge.settle();
  assert.deepEqual([done, sienge.state.positions], [false, 2], 'a estrita não recebe a leitura vencida nem dispara outra chamada');
  sienge.position(7);
  const read = await strict;
  assert.deepEqual([read.resources[0].quantity, read.refresh], [7, undefined], 'a leitura estrita não leva o campo refresh');
});

test('última leitura: a releitura que falha mantém a última leitura boa, com o motivo e a hora da próxima tentativa', async () => {
  const sienge = slowSienge();
  await sienge.firstRead();
  sienge.state.clock += STOCK_POSITION_MIN_INTERVAL_MS;
  await sienge.reader.read(32, { movements: false, allowStale: true });
  const failedAt = (sienge.state.clock += 3000);
  sienge.failPosition(offline());
  await sienge.settle();

  const kept = await sienge.reader.read(32, { movements: false, allowStale: true });
  assert.deepEqual([kept.resources[0].quantity, kept.readAt, kept.refresh?.position], [10, NOW, false], 'os dados anteriores continuam');
  assert.deepEqual(
    [kept.refresh?.positionFailure?.at, kept.refresh?.positionFailure?.retryAt],
    [iso(failedAt), iso(failedAt + STOCK_REFRESH_RETRY_MS)],
  );
  assert.match((kept.refresh?.positionFailure?.cause as Error).message, /conectar ao Sienge/);

  // A tela continua perguntando: dentro do minuto, nenhuma chamada paga nova ao Sienge.
  sienge.state.clock += STOCK_REFRESH_RETRY_MS - 1000;
  await sienge.reader.read(32, { movements: false, allowStale: true });
  assert.equal(sienge.state.positions, 2);

  // Passado o minuto, a próxima pergunta tenta de novo por trás; chegando, a falha some.
  sienge.state.clock += 1000;
  const retrying = await sienge.reader.read(32, { movements: false, allowStale: true });
  assert.deepEqual([retrying.refresh?.position, retrying.refresh?.positionFailure, sienge.state.positions], [true, null, 3]);
  sienge.position(8);
  await sienge.settle();
  const fresh = await sienge.reader.read(32, { movements: false, allowStale: true });
  assert.deepEqual([fresh.resources[0].quantity, fresh.refresh?.position, fresh.refresh?.positionFailure], [8, false, null]);
});

test('última leitura: depois da falha por trás, a leitura estrita não espera o minuto e tenta na hora', async () => {
  const sienge = slowSienge();
  await sienge.firstRead();
  sienge.state.clock += STOCK_POSITION_MIN_INTERVAL_MS;
  await sienge.reader.read(32, { movements: false, allowStale: true });
  sienge.failPosition(offline());
  await sienge.settle();

  const strict = sienge.reader.read(32, { movements: false });
  await sienge.settle();
  assert.equal(sienge.state.positions, 3, 'a saída bipada sempre tenta ler o Sienge');
  sienge.failPosition(offline());
  await assert.rejects(strict, /conectar ao Sienge/, 'e a falha é lançada: a estrita nunca devolve leitura vencida');
});

test('saída aceita (invalidatePosition): só a posição é relida; a tela vê a anterior marcada e o próximo registro espera a nova', async () => {
  const sienge = slowSienge();
  await sienge.firstRead();
  sienge.state.clock += 60_000;
  sienge.reader.invalidatePosition(32);

  const stale = await sienge.reader.read(32, { movements: true, allowStale: true });
  assert.deepEqual(
    [stale.resources[0].quantity, stale.readAt, stale.refresh?.position, stale.refresh?.movements, stale.movements?.[0].id],
    [10, NOW, true, false, 1],
    'a posição de antes da saída aparece com a hora dela e a marca; os movimentos seguem na janela deles',
  );
  assert.deepEqual([sienge.state.positions, sienge.state.movements], [2, 1], 'os movimentos (dezenas de páginas) não são relidos');

  // O próximo "Registrar" confere o saldo numa leitura feita depois do lançamento.
  let done = false;
  const strict = sienge.reader.read(32, { movements: false }).then(read => {
    done = true;
    return read;
  });
  await sienge.settle();
  assert.equal(done, false);
  sienge.position(9);
  assert.equal((await strict).resources[0].quantity, 9);
  assert.equal(sienge.state.positions, 2);
});

test('lançamento no meio de uma leitura: o que ela leu não fica guardado, e a leitura seguinte é feita depois do lançamento', async () => {
  const sienge = slowSienge();
  await sienge.firstRead();
  sienge.state.clock += STOCK_POSITION_MIN_INTERVAL_MS;
  await sienge.reader.read(32, { movements: false, allowStale: true });
  assert.equal(sienge.state.positions, 2, 'releitura no ar, começada ANTES do lançamento');

  sienge.reader.invalidatePosition(32);
  const after = await sienge.reader.read(32, { movements: false, allowStale: true });
  assert.deepEqual(
    [after.resources[0].quantity, after.refresh?.position, sienge.state.positions],
    [10, true, 3],
    'uma leitura nova começa',
  );

  // A leitura antiga chega depois: o saldo dela pode ser de antes do lançamento, e não vira a posição.
  sienge.position(10.5);
  await sienge.settle();
  const still = await sienge.reader.read(32, { movements: false, allowStale: true });
  assert.deepEqual([still.resources[0].quantity, still.refresh?.position], [10, true]);
  sienge.position(9);
  await sienge.settle();
  const fresh = await sienge.reader.read(32, { movements: false, allowStale: true });
  assert.deepEqual([fresh.resources[0].quantity, fresh.refresh?.position, sienge.state.positions], [9, false, 3]);
});

test('entrada de nota (invalidate): a posição e os movimentos são relidos, os movimentos só depois que a posição chega', async () => {
  const sienge = slowSienge();
  await sienge.firstRead();
  sienge.state.clock += 60_000;
  sienge.reader.invalidate(32);

  const stale = await sienge.reader.read(32, { movements: true, allowStale: true });
  assert.deepEqual(
    [stale.resources[0].quantity, stale.movements?.[0].id, stale.refresh?.position, stale.refresh?.movements],
    [10, 1, true, true],
    'a última leitura das duas partes, marcadas',
  );
  await sienge.settle();
  assert.deepEqual(
    [sienge.state.positions, sienge.state.movements],
    [2, 1],
    'uma recusa custa uma chamada, não duas: os movimentos esperam',
  );
  sienge.position(12);
  await sienge.settle();
  assert.equal(sienge.state.movements, 2, 'com a posição lida, os movimentos são pedidos');

  const half = await sienge.reader.read(32, { movements: true, allowStale: true });
  assert.deepEqual(
    [half.resources[0].quantity, half.refresh?.position, half.movements?.[0].id, half.refresh?.movements],
    [12, false, 1, true],
  );
  sienge.moves(2);
  await sienge.settle();
  const fresh = await sienge.reader.read(32, { movements: true, allowStale: true });
  assert.deepEqual([fresh.movements?.[0].id, fresh.refresh?.movements, fresh.refresh?.movementsFailure], [2, false, null]);
});

test('releitura da posição falhou: os movimentos vencidos não gastam chamada, e ficam os da última leitura com o aviso', async () => {
  const sienge = slowSienge();
  await sienge.firstRead();
  sienge.state.clock += STOCK_MOVEMENTS_MIN_INTERVAL_MS;

  const stale = await sienge.reader.read(32, { movements: true, allowStale: true });
  assert.deepEqual([stale.refresh?.position, stale.refresh?.movements], [true, true]);
  sienge.failPosition(offline());
  await sienge.settle();
  assert.equal(sienge.state.movements, 1, 'sem a posição, os movimentos nem são pedidos');

  const kept = await sienge.reader.read(32, { movements: true, allowStale: true });
  assert.deepEqual([kept.resources[0].quantity, kept.movements?.[0].id, kept.movementsReadAt, kept.movementsError], [10, 1, NOW, null]);
  assert.equal(kept.refresh?.position, false);
  assert.match((kept.refresh?.positionFailure?.cause as Error).message, /conectar ao Sienge/);
  assert.match((kept.refresh?.movementsFailure?.cause as Error).message, /conectar ao Sienge/);
  assert.deepEqual([sienge.state.positions, sienge.state.movements], [2, 1]);
});

test('só a releitura dos movimentos falhou: a posição nova vale e os movimentos anteriores continuam, com o aviso', async () => {
  const sienge = slowSienge();
  await sienge.firstRead();
  sienge.state.clock += STOCK_MOVEMENTS_MIN_INTERVAL_MS;
  await sienge.reader.read(32, { movements: true, allowStale: true });
  sienge.position(6);
  await sienge.settle();
  sienge.failMoves(new SiengeError('O Sienge recusou a consulta.', 502, 403));
  await sienge.settle();

  const read = await sienge.reader.read(32, { movements: true, allowStale: true });
  assert.deepEqual(
    [read.resources[0].quantity, read.refresh?.position, read.movements?.[0].id, read.movementsReadAt, read.refresh?.movements],
    [6, false, 1, NOW, false],
  );
  assert.equal((read.refresh?.movementsFailure?.cause as SiengeError).upstream, 403);
  assert.equal(read.movementsError, null, 'há movimentos para mostrar: a falha vai só no aviso');
});

test('saída sem confirmação do Sienge (forget): nenhuma leitura de antes do envio volta, nem como última leitura', async () => {
  const sienge = slowSienge();
  await sienge.firstRead();
  sienge.state.clock += 60_000;
  sienge.reader.forget(32);

  let done = false;
  const reading = sienge.reader.read(32, { movements: true, allowStale: true }).then(read => {
    done = true;
    return read;
  });
  await sienge.settle();
  assert.deepEqual([done, sienge.state.positions], [false, 2], 'quem vai conferir a saída espera a leitura nova');
  sienge.position(9);
  await sienge.settle();
  assert.equal(done, false, 'e espera também os movimentos novos');
  sienge.moves(5);
  const read = await reading;
  assert.deepEqual(
    [read.resources[0].quantity, read.movements?.[0].id, read.refresh?.position, read.refresh?.movements],
    [9, 5, false, false],
  );
});

test('cada centro de custo e cada conta do Sienge tem a sua última leitura', async () => {
  const sienge = slowSienge();
  await sienge.firstRead();
  sienge.state.clock += STOCK_POSITION_MIN_INTERVAL_MS;

  let done = false;
  const other = sienge.reader.read(32, { movements: false, allowStale: true, account: 'dreamis' }).then(read => {
    done = true;
    return read;
  });
  await sienge.settle();
  assert.equal(done, false, 'o centro de custo 32 da Dreamis não mostra a leitura do 32 da ATR');
  sienge.position(40);
  assert.equal((await other).resources[0].quantity, 40);

  sienge.reader.invalidatePosition(32, 'dreamis');
  const atr = await sienge.reader.read(32, { movements: false, allowStale: true });
  assert.deepEqual([atr.resources[0].quantity, atr.refresh?.position], [10, true], 'a da ATR só venceu pela janela');
});

test('withLastStockReading: marca o pedido da aba; a leitura feita lá dentro aceita a última leitura e conta o que ficou por trás', async () => {
  const sienge = slowSienge();
  await sienge.firstRead();

  // É assim que GET /api/estoque lê: `readStock` chama o leitor sem opção nenhuma.
  const inWindow = await withLastStockReading(() => sienge.reader.read(32, { movements: true }));
  assert.deepEqual(inWindow.refresh, { position: false, movements: false, positionFailure: null, movementsFailure: null });

  sienge.state.clock += STOCK_POSITION_MIN_INTERVAL_MS;
  const stale = await withLastStockReading(() => sienge.reader.read(32, { movements: true }));
  assert.deepEqual([stale.result.resources[0].quantity, stale.result.readAt, stale.refresh?.position], [10, NOW, true]);
  assert.equal(stale.result.refresh, stale.refresh, 'o mesmo estado sai na leitura e no retorno');

  // Quem pede `allowStale: false` dentro do pedido marcado continua estrito (a marca não se impõe).
  let done = false;
  const strict = withLastStockReading(() => sienge.reader.read(32, { movements: false, allowStale: false })).then(read => {
    done = true;
    return read;
  });
  await sienge.settle();
  assert.equal(done, false);
  sienge.position(7);
  assert.equal((await strict).result.resources[0].quantity, 7);

  // Sem leitura do estoque lá dentro (obra sem ligação com o Sienge), não há o que marcar.
  assert.deepEqual(await withLastStockReading(async () => 'sem leitura'), { result: 'sem leitura', refresh: null });

  // Fora do pedido marcado, a leitura sem opção continua estrita: o Dashboard geral e a Claudia não mudam.
  sienge.state.clock += STOCK_POSITION_MIN_INTERVAL_MS;
  let outside = false;
  const dashboard = sienge.reader.read(32, { movements: false }).then(read => {
    outside = true;
    return read;
  });
  await sienge.settle();
  assert.equal(outside, false);
  sienge.position(5);
  assert.deepEqual([(await dashboard).resources[0].quantity, (await dashboard).refresh], [5, undefined]);
});
