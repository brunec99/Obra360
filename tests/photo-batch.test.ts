import test from 'node:test';
import assert from 'node:assert/strict';
import { PHOTO_UPLOAD_CONCURRENCY, sendPendingPhotos } from '../src/modules/terminalidade/api';
import type { PendingPhoto } from '../src/modules/terminalidade/photo-input';

/* Envio das fotos pendentes dos diálogos das abas 5 e 6 (23/12/2026, pacote D3): os arquivos sobem até três de
 * cada vez, o registro (`add_photo`) segue em série na ordem das fotos, a tela é atualizada uma vez no fim e, em
 * falha parcial, a nova tentativa só refaz o que faltou. */

type Command = { photoId: string };
const blob = new Blob(['x'], { type: 'image/jpeg' });
const pending = (count: number): PendingPhoto[] =>
  Array.from({ length: count }, (_, n) => ({ id: `p${n + 1}`, name: `foto-${n + 1}.jpg`, image: blob, thumb: blob, width: 1, height: 1 }));
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));
class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Um servidor e um Storage de mentira, com o diário do que aconteceu. */
function harness(
  options: { upload?: (photo: PendingPhoto, attempt: number) => Promise<void> | void; register?: (command: Command) => void } = {},
) {
  const log: string[] = [];
  const state = { uploading: 0, peak: 0, held: 0, refreshed: 0, seq: 0 };
  const attempts = new Map<string, number>();
  const uploaded = new Map<string, string>();
  const run = (photos: PendingPhoto[]) =>
    sendPendingPhotos<Command>({
      photos,
      upload: async photo => {
        const attempt = (attempts.get(photo.id) ?? 0) + 1;
        attempts.set(photo.id, attempt);
        state.uploading += 1;
        state.peak = Math.max(state.peak, state.uploading);
        try {
          await tick();
          await options.upload?.(photo, attempt);
          const photoId = `id-${++state.seq}`;
          uploaded.set(photo.id, photoId);
          log.push(`sobe ${photo.id}`);
          return { photoId };
        } finally {
          state.uploading -= 1;
        }
      },
      register: async command => {
        await tick();
        options.register?.(command);
        log.push(`registra ${command.photoId}`);
      },
      discard: async command => {
        log.push(`descarta ${command.photoId}`);
      },
      hold: () => {
        state.held += 1;
        log.push('segura');
        return () => {
          state.held -= 1;
          log.push('solta');
        };
      },
      refresh: () => {
        state.refreshed += 1;
      },
      onProgress: (current, total) => log.push(`progresso ${current}/${total}`),
      onUploaded: id => log.push(`sai ${id} (segurando: ${state.held})`),
    });
  return { log, state, attempts, uploaded, run };
}

test('fotos: os arquivos sobem até três de cada vez e o registro segue a ordem das fotos', async () => {
  const h = harness({
    // A primeira foto é a mais lenta: as outras terminam de subir antes, mas não são registradas na frente dela.
    upload: async photo => {
      if (photo.id === 'p1') for (let i = 0; i < 5; i++) await tick();
    },
  });
  await h.run(pending(5));
  assert.equal(PHOTO_UPLOAD_CONCURRENCY, 3);
  assert.equal(h.state.peak, 3);
  const registered = h.log.filter(line => line.startsWith('registra')).map(line => line.slice(9));
  assert.deepEqual(
    registered,
    ['p1', 'p2', 'p3', 'p4', 'p5'].map(id => h.uploaded.get(id)),
  );
  assert.ok(h.log.indexOf('sobe p2') < h.log.indexOf('sobe p1'));
  // A tela é solta uma vez, depois do último registro, e só então as fotos saem da fila, todas no mesmo passo.
  const released = h.log.indexOf('solta');
  assert.equal(h.log.filter(line => line === 'solta').length, 1);
  assert.ok(released > h.log.lastIndexOf(`registra ${h.uploaded.get('p5')}`));
  assert.deepEqual(
    h.log.slice(released + 1),
    ['p1', 'p2', 'p3', 'p4', 'p5'].map(id => `sai ${id} (segurando: 0)`),
  );
  assert.deepEqual(
    h.log.filter(line => line.startsWith('progresso')),
    [1, 2, 3, 4, 5].map(n => `progresso ${n}/5`),
  );
  assert.equal(h.state.refreshed, 0);
});

test('fotos: arquivo que não sobe fica na fila, as outras são registradas e a nova tentativa só refaz a que faltou', async () => {
  const h = harness({
    upload: (photo, attempt) => {
      if (photo.id === 'p2' && attempt === 1) throw new Error('Não foi possível enviar a foto. Verifique a conexão e tente de novo.');
    },
  });
  const photos = pending(3);
  await assert.rejects(h.run(photos), {
    message: 'A foto 2 de 3 não foi enviada. Não foi possível enviar a foto. Verifique a conexão e tente de novo.',
  });
  assert.deepEqual(
    h.log.filter(line => line.startsWith('sai')),
    ['sai p1 (segurando: 0)', 'sai p3 (segurando: 0)'],
  );
  // A tela tira da fila o que saiu; a nova tentativa manda só a que ficou.
  h.log.length = 0;
  await h.run([photos[1]]);
  assert.deepEqual(h.log, ['segura', 'progresso 1/1', 'sobe p2', `registra ${h.uploaded.get('p2')}`, 'solta', 'sai p2 (segurando: 0)']);
  assert.deepEqual(
    [...h.attempts],
    [
      ['p1', 1],
      ['p2', 2],
      ['p3', 1],
    ],
  );
});

test('fotos: registro que cai sem resposta para os seguintes, e a nova tentativa registra sem subir o arquivo de novo', async () => {
  let offline = true;
  const h = harness({
    register: command => {
      if (offline && command.photoId !== 'id-1') throw new Error('Failed to fetch');
    },
  });
  const photos = pending(3);
  await assert.rejects(h.run(photos), { message: '2 das 3 fotos não foram enviadas. Failed to fetch' });
  assert.deepEqual(
    h.log.filter(line => line.startsWith('sai') || line.startsWith('descarta')),
    ['sai p1 (segurando: 0)'],
  );
  // Só a segunda foi tentada: a terceira nem foi ao servidor.
  assert.equal(h.log.filter(line => line.startsWith('registra')).length, 1);
  offline = false;
  h.log.length = 0;
  await h.run(photos.slice(1));
  assert.deepEqual(
    h.log.filter(line => !line.startsWith('progresso')),
    [
      'segura',
      `registra ${h.uploaded.get('p2')}`,
      `registra ${h.uploaded.get('p3')}`,
      'solta',
      'sai p2 (segurando: 0)',
      'sai p3 (segurando: 0)',
    ],
  );
  // Nenhum arquivo subiu duas vezes: os ids do registro são os do primeiro envio.
  assert.deepEqual([...h.attempts.values()], [1, 1, 1]);
});

test('fotos: "já foi registrada" conta como enviada e pede a releitura; recusa de regra descarta os arquivos', async () => {
  const already = harness({
    register: command => {
      if (command.photoId === 'id-1') throw new ApiError('Esta foto já foi registrada.', 400);
    },
  });
  await already.run(pending(2));
  assert.deepEqual(
    already.log.filter(line => line.startsWith('sai')),
    ['sai p1 (segurando: 0)', 'sai p2 (segurando: 0)'],
  );
  assert.equal(already.state.refreshed, 1);

  const refused = harness({
    register: () => {
      throw new ApiError('O apontamento já tem 10 fotos, o máximo permitido.', 400);
    },
  });
  const photos = pending(2);
  await assert.rejects(refused.run(photos), {
    message: '2 das 2 fotos não foram enviadas. O apontamento já tem 10 fotos, o máximo permitido.',
  });
  // A recusada sai do Storage e a tentativa seguinte recomeça do envio; a que nem foi tentada continua guardada.
  assert.deepEqual(
    refused.log.filter(line => line.startsWith('descarta')),
    ['descarta id-1'],
  );
  refused.log.length = 0;
  await assert.rejects(refused.run(photos));
  assert.deepEqual(
    [...refused.attempts],
    [
      ['p1', 2],
      ['p2', 1],
    ],
  );

  // Arquivo que o servidor não achou: descarta e segue com as outras, sem parar a fila.
  const missing = harness({
    register: command => {
      if (command.photoId === 'id-1') throw new ApiError('Envie a foto antes de registrá-la.', 400);
    },
  });
  await assert.rejects(missing.run(pending(2)), { message: 'A foto 1 de 2 não foi enviada. Envie a foto antes de registrá-la.' });
  assert.deepEqual(
    missing.log.filter(line => line.startsWith('sai') || line.startsWith('descarta')),
    ['descarta id-1', 'sai p2 (segurando: 0)'],
  );

  // Conflito (409): o que subiu fica guardado para a nova tentativa.
  const conflict = harness({
    register: () => {
      throw new ApiError('Os dados mudaram enquanto você editava. Recarregue a página e tente de novo.', 409);
    },
  });
  await assert.rejects(conflict.run(pending(1)), { message: /^A foto não foi enviada\. Os dados mudaram/ });
  assert.deepEqual(
    conflict.log.filter(line => line.startsWith('descarta')),
    [],
  );
});

test('fotos: sem fotos não segura a tela nem chama ninguém', async () => {
  const h = harness();
  await h.run([]);
  assert.deepEqual(h.log, []);
});
