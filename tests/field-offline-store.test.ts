import test from 'node:test';
import assert from 'node:assert/strict';
import { planSafetyCommand } from '../src/application/use-cases/safety-commands';
import { planTerminalityCommand } from '../src/application/use-cases/terminality-commands';
import { applyMutationToData as applySafety, todayInSaoPaulo } from '../src/modules/seguranca/offline-model';
import * as safetyStore from '../src/modules/seguranca/offline-store';
import { applyMutationToData as applyTerminality } from '../src/modules/terminalidade/offline-model';
import * as terminalityStore from '../src/modules/terminalidade/offline-store';

/* A fila do modo de campo da segurança (aba 4.1) e da terminalidade (aba 3.1) de ponta a ponta, com rede fraca
 * (22/12/2026). O aparelho é um IndexedDB em memória com as transações em série, como no navegador; o servidor de
 * mentira aplica as regras de verdade (`planSafetyCommand`, `planTerminalityCommand`) e recusa arquivo repetido no
 * mesmo caminho, como o Storage. As regras puras da fila (o que entra, o que a tela mostra) estão em
 * `safety-offline.test.ts` e `terminality-offline.test.ts`; aqui é o envio: prazos, um envio de cada vez e os quatro
 * defeitos corrigidos junto (foto presa atrás de arquivo sem registro, lançamento que sumia da fila, pacote cortado
 * gravado por cima do bom e lançamento enviado que sumia da tela).
 *
 * Os prazos não correm no relógio: o `setTimeout` de 10 s para cima fica guardado, e é a requisição pendurada que o
 * vence. O teste confere qual prazo estava armado, sem depender da velocidade da máquina. */

// ————— Prazos —————

const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
const deadlines = new Map<number, { ms: number; fire: () => void }>();
let deadlineSeq = 0;
/** Prazos vencidos, em milissegundos, na ordem. */
let fired: number[] = [];
/** Requisições que ficaram penduradas sem prazo nenhum armado: no aparelho, prenderiam a fila para sempre. */
let unguarded: string[] = [];
const globals = globalThis as unknown as Record<string, unknown>;
globals.setTimeout = (fn: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) => {
  if (ms < 10_000) return realSetTimeout(fn, ms, ...args);
  const id = ++deadlineSeq;
  deadlines.set(id, { ms, fire: () => fn(...args) });
  return { deadline: id };
};
globals.clearTimeout = (handle: unknown) => {
  if (handle && typeof handle === 'object' && 'deadline' in handle) deadlines.delete(handle.deadline as number);
  else realClearTimeout(handle as NodeJS.Timeout);
};
/** Vence os prazos armados (o da requisição pendurada). */
function expireDeadlines(label: string) {
  if (!deadlines.size) unguarded.push(label);
  for (const [id, deadline] of [...deadlines]) {
    deadlines.delete(id);
    fired.push(deadline.ms);
    deadline.fire();
  }
}
const sleep = (ms: number) => new Promise<void>(resolve => realSetTimeout(resolve, ms));

// ————— Aparelho: IndexedDB em memória, uma transação de cada vez —————

const clone = (value: unknown): unknown => {
  if (value instanceof Blob || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(clone);
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, clone(inner)]));
};
interface FakeRequest {
  result: unknown;
  error: null;
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
}
class FakeTransaction {
  private readonly requests: { request: FakeRequest; run: () => unknown }[] = [];
  oncomplete: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  error = null;
  constructor(private readonly db: FakeDb) {}
  objectStore() {
    const add = (run: () => unknown) => {
      const request: FakeRequest = { result: undefined, error: null, onsuccess: null, onerror: null };
      this.requests.push({ request, run });
      return request;
    };
    return {
      get: (key: string) => add(() => clone(this.db.data.get(key))),
      put: (value: unknown, key: string) => add(() => void this.db.data.set(key, clone(value))),
      delete: (key: string) => add(() => void this.db.data.delete(key)),
    };
  }
  /** Um pedido por volta do laço de eventos; sem pedido pendente, a transação termina e a seguinte começa. */
  step() {
    setImmediate(() => {
      const next = this.requests.shift();
      if (!next) {
        this.db.active = null;
        this.oncomplete?.();
        this.db.pump();
        return;
      }
      next.request.result = next.run();
      next.request.onsuccess?.();
      this.step();
    });
  }
}
class FakeDb {
  readonly data = new Map<string, unknown>();
  private readonly waiting: FakeTransaction[] = [];
  active: FakeTransaction | null = null;
  readonly objectStoreNames = { contains: () => true };
  createObjectStore() {}
  transaction() {
    const tx = new FakeTransaction(this);
    this.waiting.push(tx);
    setImmediate(() => this.pump());
    return tx;
  }
  pump() {
    if (this.active || !this.waiting.length) return;
    this.active = this.waiting.shift()!;
    this.active.step();
  }
}
const dbs = new Map<string, FakeDb>();
const dbOf = (name: string) => {
  if (!dbs.has(name)) dbs.set(name, new FakeDb());
  return dbs.get(name)!;
};
globals.window = globalThis;
globals.indexedDB = {
  open(name: string) {
    const request = {
      result: dbOf(name),
      onupgradeneeded: null as (() => void) | null,
      onsuccess: null as (() => void) | null,
      onerror: null,
    };
    setImmediate(() => {
      request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  },
};
let onLine = true;
Object.defineProperty(globalThis, 'navigator', {
  value: {
    get onLine() {
      return onLine;
    },
  },
  configurable: true,
});

// ————— Os dois módulos, pela mesma interface —————

type Row = { id: string } & Record<string, unknown>;
type Data = Record<string, Row[]>;
interface Mutation {
  insert: Record<string, Row[]>;
}
interface Pkg {
  work: { id: string };
  data: Data;
  savedAt: string;
}
interface Sync {
  sent: number;
  pending: number;
  error: string | null;
  sessionExpired: boolean;
}
interface FieldStore {
  preparePackage(workId: string): Promise<Pkg>;
  readPackage(workId: string): Promise<Pkg | null>;
  readQueue(): Promise<{ error?: string }[]>;
  readPhoto(photoId: string): Promise<unknown>;
  readThumb(photoId: string): Promise<unknown>;
  enqueue(pkg: Pkg, operation: unknown, photo?: { image: Blob; thumb: Blob }): Promise<void>;
  synchronize(): Promise<Sync>;
}
type Command = Record<string, unknown>;
interface ServerContext {
  actorId: string;
  now: string;
  today: string;
  newId: () => string;
}
type Mode = 'ok' | 'hang' | 'commit-hang' | 'neterr' | 'body-hang' | 'truncated' | { status: number; error: string };
interface Req {
  method: string;
  /** `commands`, `upload-url`, `campo` ou `storage`. */
  route: string;
  url: URL;
  body: Command | null;
}
interface Field {
  name: 'seguranca' | 'terminalidade';
  store: FieldStore;
  plan: (data: Data, command: Command, ctx: ServerContext) => Mutation;
  apply: (data: Data, mutation: Mutation) => Data;
  empty: () => Data;
  create: (itemId: string) => Command;
  server: {
    data: Data;
    files: Set<string>;
    log: string[];
    bodiesRead: string[];
    inFlight: number;
    maxInFlight: number;
    /** Enquanto existir, toda requisição espera por ela antes de ser atendida. */
    gate: Promise<void> | null;
    mode: (req: Req) => Mode;
  };
}

const W = '11111111-1111-4111-8111-111111111111';
const FLOOR = '99999999-9999-4999-8999-999999999999';
const TODAY = todayInSaoPaulo();
const stamp = { createdAt: '2026-12-01T12:00:00Z', updatedAt: '2026-12-01T12:00:00Z' };
const newServer = (data: Data): Field['server'] => ({
  data,
  files: new Set(),
  log: [],
  bodiesRead: [],
  inFlight: 0,
  maxInFlight: 0,
  gate: null,
  mode: () => 'ok',
});
const emptySafety = (): Data => ({ types: [], items: [], photos: [] });
const emptyTerminality = (): Data => ({
  floors: [{ id: FLOOR, workId: W, name: 'Térreo', orderIndex: 0, ...stamp }],
  units: [],
  types: [],
  people: [],
  items: [],
  photos: [],
});
const FIELDS: Field[] = [
  {
    name: 'seguranca',
    store: safetyStore as unknown as FieldStore,
    plan: planSafetyCommand as unknown as Field['plan'],
    apply: applySafety as unknown as Field['apply'],
    empty: emptySafety,
    create: itemId => ({
      type: 'create_item',
      workId: W,
      itemId,
      consequence: 'Severa',
      probability: 'Possível',
      description: 'Guarda-corpo solto',
      location: 'Laje',
      observedOn: TODAY,
    }),
    server: newServer(emptySafety()),
  },
  {
    name: 'terminalidade',
    store: terminalityStore as unknown as FieldStore,
    plan: planTerminalityCommand as unknown as Field['plan'],
    apply: applyTerminality as unknown as Field['apply'],
    empty: emptyTerminality,
    create: itemId => ({ type: 'create_item', workId: W, itemId, floorId: FLOOR, description: 'Rodapé solto', observedOn: TODAY }),
    server: newServer(emptyTerminality()),
  },
];

// ————— Servidor: as regras de verdade, o Storage que não grava duas vezes no mesmo caminho —————

/** O relógio do servidor anda um segundo por gravação: uma segunda gravação do mesmo registro mudaria o carimbo. */
let serverClock = Date.parse('2026-12-22T12:00:00Z');
const serverContext = (): ServerContext => ({
  actorId: 'user-1',
  now: new Date((serverClock += 1000)).toISOString(),
  today: TODAY,
  newId: () => crypto.randomUUID(),
});
const fail = (status: number, error: string) => ({ status, body: { error } });

function handle(field: Field, req: Req): { status: number; body: unknown } {
  const { server } = field;
  const body = req.body ?? {};
  if (req.route === 'commands') {
    let mutation: Mutation;
    try {
      mutation = field.plan(server.data, body, serverContext());
    } catch (error) {
      return fail(400, (error as Error).message);
    }
    if (body.type === 'add_photo') {
      const photo = mutation.insert.photos[0];
      if (!server.files.has(String(photo.storagePath)) || !server.files.has(String(photo.thumbPath)))
        return fail(400, 'Envie a foto antes de registrá-la.');
    }
    server.data = field.apply(server.data, mutation);
    // A resposta do comando é a obra inteira; a fila não pode baixá-la.
    return { status: 200, body: { available: true, ...server.data, padding: 'x'.repeat(1000) } };
  }
  if (req.route === 'upload-url') {
    const { workId, itemId, photoId } = body as Record<string, string>;
    const storagePath = `${workId}/${itemId}/${photoId}.jpg`;
    const thumbPath = `${workId}/${itemId}/${photoId}-thumb.jpg`;
    const registered = server.data.photos.some(photo => photo.id === photoId);
    if (req.method === 'DELETE') {
      if (registered) return fail(409, 'Esta foto já foi registrada; apague-a.');
      server.files.delete(storagePath);
      server.files.delete(thumbPath);
      return { status: 200, body: { removed: true } };
    }
    if (!server.data.items.some(item => item.id === itemId)) return fail(404, 'Registro não encontrado. Recarregue a página.');
    if (registered) return fail(400, 'Esta foto já foi registrada.');
    // O Storage não assina envio para caminho que já tem arquivo (as URLs são criadas sem upsert).
    if (server.files.has(storagePath) || server.files.has(thumbPath))
      return fail(502, 'Não foi possível liberar o envio da foto. Tente novamente.');
    const signedUrl = (path: string) => `https://storage.test/${field.name}/put?path=${encodeURIComponent(path)}`;
    return {
      status: 200,
      body: {
        image: { path: storagePath, signedUrl: signedUrl(storagePath) },
        thumb: { path: thumbPath, signedUrl: signedUrl(thumbPath) },
      },
    };
  }
  if (req.route === 'storage') {
    const file = req.url.searchParams.get('path')!;
    if (server.files.has(file)) return fail(409, 'The resource already exists');
    server.files.add(file);
    return { status: 200, body: {} };
  }
  if (req.route === 'campo')
    return {
      status: 200,
      body: {
        available: true,
        work: { id: W, name: 'Obra', code: 'OBR' },
        actor: { id: 'user-1', name: 'Joana', role: 'admin', tst: true, canResolve: true },
        canEdit: true,
        canResolve: true,
        inspectors: [],
        companies: [],
        data: server.data,
      },
    };
  return fail(404, 'rota desconhecida');
}

const abortError = () => new DOMException('The operation was aborted.', 'AbortError');
function untilAbort(signal: AbortSignal | null | undefined): Promise<never> {
  return new Promise((_, reject) => {
    if (!signal || signal.aborted) return reject(abortError());
    signal.addEventListener('abort', () => reject(abortError()));
  });
}
/** A requisição nunca responde: só o prazo de quem pediu a encerra. */
function hang(label: string, signal: AbortSignal | null | undefined): Promise<never> {
  expireDeadlines(label);
  return untilAbort(signal);
}

globals.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = new URL(String(input), 'https://campo.test');
  const field = FIELDS.find(candidate => url.pathname.split('/').includes(candidate.name));
  if (!field) throw new TypeError(`requisição inesperada: ${url.href}`);
  const { server } = field;
  const method = init.method ?? 'GET';
  const signal = init.signal;
  const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Command) : null;
  const req: Req = { method, route: url.hostname === 'storage.test' ? 'storage' : url.pathname.split('/').pop()!, url, body };
  const label = `${method} ${req.route}${body?.type ? ` ${String(body.type)}` : ''}`;
  server.log.push(label);
  server.inFlight++;
  server.maxInFlight = Math.max(server.maxInFlight, server.inFlight);
  try {
    if (signal?.aborted) throw abortError();
    if (server.gate) await server.gate;
    await sleep(1);
    const mode = server.mode(req);
    if (mode === 'neterr') throw new TypeError('Failed to fetch');
    if (mode === 'hang') return await hang(label, signal);
    const out = typeof mode === 'object' ? fail(mode.status, mode.error) : handle(field, req);
    // O servidor gravou, e a resposta se perdeu no caminho.
    if (mode === 'commit-hang') return await hang(label, signal);
    return {
      ok: out.status >= 200 && out.status < 300,
      status: out.status,
      json: async () => {
        server.bodiesRead.push(label);
        if (mode === 'truncated') throw new SyntaxError('Unexpected end of JSON input');
        if (mode === 'body-hang') await hang(label, signal);
        if (signal?.aborted) throw abortError();
        return clone(out.body);
      },
      blob: async () => new Blob(['miniatura']),
    };
  } finally {
    server.inFlight--;
  }
};

// ————— Apoio dos cenários —————

const uuid = () => crypto.randomUUID();
const command = (value: Command) => ({ kind: 'command', command: value });
const photoOp = (itemId: string, photoId: string, photoKind = 'issue') => ({
  kind: 'photo',
  itemId,
  photoId,
  photoKind,
  width: 10,
  height: 10,
  bytes: 2000,
});
/** Imagem de 2.000 bytes e miniatura de 200: os prazos de envio ficam em 60,5 s e 60,25 s. */
const files = () => ({ image: new Blob(['i'.repeat(2000)]), thumb: new Blob(['t'.repeat(200)]) });
const IMAGE_DEADLINE = 60_500;
const THUMB_DEADLINE = 60_250;
const COMMAND_DEADLINE = 20_000;
const count = (field: Field, label: string) => field.server.log.filter(line => line.startsWith(label)).length;
const brief = (result: Sync) => ({ sent: result.sent, pending: result.pending, error: result.error });
const DONE = (sent: number) => ({ sent, pending: 0, error: null });

/** Cada cenário roda nos dois módulos, com o aparelho e o servidor vazios. No fim, nenhuma requisição pode ter
 * ficado pendurada sem prazo e nenhum prazo pode continuar armado. */
function scenario(title: string, run: (field: Field) => Promise<void>) {
  for (const field of FIELDS)
    test(`${field.name}: ${title}`, async () => {
      dbOf(`obra360-${field.name}`).data.clear();
      field.server = newServer(field.empty());
      onLine = true;
      fired = [];
      unguarded = [];
      deadlines.clear();
      await run(field);
      assert.deepEqual(unguarded, [], 'toda requisição da fila tem prazo');
      assert.equal(deadlines.size, 0, 'nenhum prazo continua armado depois do envio');
    });
}

// ————— Caminho normal e prazos —————

scenario('registro e foto sobem, o corpo do comando não é baixado e a obra é relida uma vez só', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  const item = uuid();
  const photo = uuid();
  await store.enqueue(pkg, command(field.create(item)));
  await store.enqueue(pkg, photoOp(item, photo), files());
  server.log = [];
  assert.deepEqual(brief(await store.synchronize()), DONE(2));
  assert.equal(server.data.items.length, 1);
  assert.equal(server.data.photos.length, 1);
  assert.equal(count(field, 'GET campo'), 1, 'uma releitura');
  assert.deepEqual(
    server.bodiesRead.filter(label => label.includes('commands')),
    [],
    'a resposta do comando é a obra inteira; a fila não a baixa',
  );
  assert.equal((await store.readPackage(W))!.data.items.length, 1);
  assert.ok(await store.readThumb(photo), 'a miniatura fica no aparelho, para a foto aparecer sem sinal');
  assert.equal(await store.readPhoto(photo), null, 'os arquivos saem do aparelho depois do registro aceito');
  assert.deepEqual(fired, []);
});

scenario('comando pendurado: o prazo de 20 s devolve a rodada, a operação fica na fila sem recusa e sobe depois', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  await store.enqueue(pkg, command(field.create(uuid())));
  server.mode = req => (req.route === 'commands' ? 'hang' : 'ok');
  assert.deepEqual(brief(await store.synchronize()), { sent: 0, pending: 1, error: 'Sem resposta do servidor.' });
  assert.deepEqual(fired, [COMMAND_DEADLINE]);
  assert.equal((await store.readQueue())[0].error, undefined, 'falha passageira não marca recusa');
  server.mode = () => 'ok';
  assert.deepEqual(brief(await store.synchronize()), DONE(1));
  assert.equal(server.data.items.length, 1);
});

scenario('criar: o servidor gravou e a resposta se perdeu; o reenvio ouve "já foi registrado" e não duplica', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  await store.enqueue(pkg, command(field.create(uuid())));
  server.mode = req => (req.route === 'commands' ? 'commit-hang' : 'ok');
  assert.equal((await store.synchronize()).error, 'Sem resposta do servidor.');
  assert.equal(server.data.items.length, 1, 'o servidor gravou');
  server.mode = () => 'ok';
  assert.deepEqual(brief(await store.synchronize()), DONE(1));
  assert.equal(server.data.items.length, 1, 'um registro só');
});

scenario('registro da foto: o servidor gravou e a resposta se perdeu; "já foi registrada" conta como enviada', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  const item = uuid();
  const photo = uuid();
  await store.enqueue(pkg, command(field.create(item)));
  await store.enqueue(pkg, photoOp(item, photo), files());
  server.mode = req => (req.body?.type === 'add_photo' ? 'commit-hang' : 'ok');
  assert.deepEqual(brief(await store.synchronize()), { sent: 1, pending: 1, error: 'Sem resposta do servidor.' });
  assert.equal(server.data.photos.length, 1);
  assert.ok(await store.readPhoto(photo), 'os arquivos ficam no aparelho até a confirmação');
  server.mode = () => 'ok';
  assert.deepEqual(brief(await store.synchronize()), DONE(1));
  assert.equal(server.data.photos.length, 1, 'uma foto só');
  assert.equal(await store.readPhoto(photo), null);
});

scenario('resolver: o servidor gravou e a resposta se perdeu; o reenvio do mesmo pedido não grava de novo', async field => {
  const { store, server } = field;
  const item = uuid();
  const first = await store.preparePackage(W);
  await store.enqueue(first, command(field.create(item)));
  await store.enqueue(first, photoOp(item, uuid(), 'correction'), files());
  assert.deepEqual(brief(await store.synchronize()), DONE(2));
  const pkg = (await store.readPackage(W))!;
  await store.enqueue(pkg, command({ type: 'resolve_item', itemId: item, correctedOn: TODAY }));
  server.mode = req => (req.body?.type === 'resolve_item' ? 'commit-hang' : 'ok');
  assert.equal((await store.synchronize()).error, 'Sem resposta do servidor.');
  assert.equal(server.data.items[0].status, 'resolved');
  const recorded = structuredClone(server.data.items[0]);
  server.mode = () => 'ok';
  const second = await store.synchronize();
  assert.equal(second.sessionExpired, false);
  assert.deepEqual(server.data.items, [recorded], 'data, hora e autor ficam os da primeira vez');
  // O servidor aceita a repetição do mesmo pedido sem gravar (23/12/2026): a fila esvazia, sem recusa falsa na tela.
  assert.deepEqual(brief(second), DONE(1));
});

scenario('um envio de cada vez: chamadas juntas recebem o mesmo envio, e o lançado no meio sobe na rodada extra', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  const a = uuid();
  const b = uuid();
  await store.enqueue(pkg, command(field.create(a)));
  await store.enqueue(pkg, photoOp(a, uuid()), files());
  server.log = [];
  // O envio fica parado na primeira requisição enquanto as outras chamadas e o lançamento novo acontecem.
  let release = () => {};
  server.gate = new Promise(resolve => (release = resolve));
  const first = store.synchronize();
  const second = store.synchronize();
  assert.equal(first, second, 'a segunda chamada recebe o envio em curso');
  await store.enqueue(pkg, command(field.create(b)));
  const third = store.synchronize();
  release();
  assert.deepEqual(brief(await third), DONE(3));
  assert.equal(count(field, 'POST commands create_item'), 2, 'cada registro foi enviado uma vez');
  assert.equal(count(field, 'PUT storage'), 2, 'a foto subiu uma vez (imagem e miniatura)');
  assert.equal(server.data.items.length, 2);
  assert.equal(server.maxInFlight, 1, 'nunca duas requisições da fila ao mesmo tempo');
  assert.deepEqual(brief(await store.synchronize()), DONE(0));
});

scenario('recusa de regra fica marcada e para a fila: a operação seguinte não sobe', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  const item = uuid();
  await store.enqueue(pkg, command(field.create(item)));
  await store.enqueue(pkg, command(field.create(uuid())));
  server.mode = req => (req.body?.itemId === item ? { status: 400, error: 'A data não pode estar no futuro.' } : 'ok');
  assert.deepEqual(brief(await store.synchronize()), { sent: 0, pending: 2, error: 'A data não pode estar no futuro.' });
  const queue = await store.readQueue();
  assert.deepEqual(
    queue.map(queued => queued.error),
    ['A data não pode estar no futuro.', undefined],
  );
  assert.equal(server.data.items.length, 0);
});

scenario('sessão vencida: nada sai da fila e nada é marcado como recusa', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  await store.enqueue(pkg, command(field.create(uuid())));
  server.mode = () => ({ status: 401, error: 'Sessão expirada.' });
  const result = await store.synchronize();
  assert.equal(result.sessionExpired, true);
  assert.equal(result.pending, 1);
  assert.equal((await store.readQueue())[0].error, undefined);
});

scenario('sem conexão: nenhuma requisição sai', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  await store.enqueue(pkg, command(field.create(uuid())));
  onLine = false;
  server.log = [];
  assert.deepEqual(brief(await store.synchronize()), { sent: 0, pending: 1, error: 'Sem conexão.' });
  assert.deepEqual(server.log, []);
});

scenario('fila gravada no formato de antes (sem a transação única) é lida e enviada', async field => {
  const { store, server } = field;
  await store.preparePackage(W);
  dbOf(`obra360-${field.name}`).data.set('fila', [
    { id: 'antiga-1', workId: W, createdAt: '2026-12-20T10:00:00.000Z', operation: command(field.create(uuid())) },
  ]);
  assert.deepEqual(brief(await store.synchronize()), DONE(1));
  assert.equal(server.data.items.length, 1);
});

// ————— Defeito 1: foto presa atrás de arquivo que subiu sem o registro —————

scenario('foto: a miniatura não sobe nas duas tentativas; o que subiu é apagado e a rodada seguinte recomeça limpa', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  const item = uuid();
  const photo = uuid();
  await store.enqueue(pkg, command(field.create(item)));
  await store.enqueue(pkg, photoOp(item, photo), files());
  server.mode = req => (req.route === 'storage' && req.url.searchParams.get('path')!.endsWith('-thumb.jpg') ? 'hang' : 'ok');
  assert.deepEqual(brief(await store.synchronize()), {
    sent: 1,
    pending: 1,
    error: 'A foto não subiu; tenta de novo quando o sinal melhorar.',
  });
  assert.deepEqual(fired, [THUMB_DEADLINE, THUMB_DEADLINE], 'prazo proporcional ao arquivo, nas duas tentativas');
  assert.equal(count(field, 'DELETE upload-url'), 1, 'o servidor disse que faltava arquivo: o que subiu é descartado');
  assert.equal(server.files.size, 0);
  assert.ok(await store.readPhoto(photo), 'os arquivos continuam no aparelho');
  assert.equal((await store.readQueue())[0].error, undefined);
  assert.equal((await store.readPackage(W))!.data.items.length, 1);
  server.mode = () => 'ok';
  assert.deepEqual(brief(await store.synchronize()), DONE(1));
  assert.equal(server.data.photos.length, 1);
  assert.equal(server.files.size, 2);
});

scenario('foto: o arquivo foi gravado e a resposta do envio se perdeu; a fila registra direto, sem ficar presa', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  const item = uuid();
  const photo = uuid();
  await store.enqueue(pkg, command(field.create(item)));
  await store.enqueue(pkg, photoOp(item, photo), files());
  server.mode = req => (req.route === 'storage' && req.url.searchParams.get('path')!.endsWith('-thumb.jpg') ? 'commit-hang' : 'ok');
  assert.deepEqual(brief(await store.synchronize()), DONE(2));
  assert.deepEqual(fired, [THUMB_DEADLINE, THUMB_DEADLINE]);
  assert.equal(server.data.photos.length, 1);
  assert.equal(count(field, 'DELETE upload-url'), 0, 'com os dois arquivos lá, nada é apagado');
  assert.ok(await store.readThumb(photo));
  assert.equal(await store.readPhoto(photo), null);
});

scenario('foto: os arquivos subiram e o registro não chegou; a rodada seguinte registra sem subir de novo', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  const item = uuid();
  const photo = uuid();
  await store.enqueue(pkg, command(field.create(item)));
  await store.enqueue(pkg, photoOp(item, photo), files());
  server.mode = req => (req.body?.type === 'add_photo' ? 'hang' : 'ok');
  assert.deepEqual(brief(await store.synchronize()), { sent: 1, pending: 1, error: 'Sem resposta do servidor.' });
  assert.equal(server.files.size, 2);
  assert.equal(server.data.photos.length, 0);
  server.mode = () => 'ok';
  server.log = [];
  // Antes, o pedido de novas URLs voltava 502 para sempre (caminho ocupado), sem botão de descartar.
  assert.deepEqual(brief(await store.synchronize()), DONE(1));
  assert.equal(server.data.photos.length, 1);
  assert.equal(count(field, 'PUT storage'), 0, 'os arquivos não sobem de novo');
  assert.equal(count(field, 'DELETE upload-url'), 0);
});

scenario('foto: Storage fora (502 sem arquivo lá) continua falha passageira, e nada sai do aparelho', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  const item = uuid();
  const photo = uuid();
  await store.enqueue(pkg, command(field.create(item)));
  await store.enqueue(pkg, photoOp(item, photo), files());
  const refusal = 'Não foi possível liberar o envio da foto. Tente novamente.';
  server.mode = req => (req.route === 'upload-url' && req.method === 'POST' ? { status: 502, error: refusal } : 'ok');
  assert.deepEqual(brief(await store.synchronize()), { sent: 1, pending: 1, error: refusal });
  assert.equal((await store.readQueue())[0].error, undefined, 'sem marca de recusa: tenta de novo sozinha');
  assert.ok(await store.readPhoto(photo));
  server.mode = () => 'ok';
  assert.deepEqual(brief(await store.synchronize()), DONE(1));
  assert.equal(server.data.photos.length, 1);
});

scenario('foto: a imagem pendurada usa o prazo do tamanho dela, não o do comando', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  const item = uuid();
  await store.enqueue(pkg, command(field.create(item)));
  await store.enqueue(pkg, photoOp(item, uuid()), files());
  server.mode = req => (req.route === 'storage' ? 'hang' : 'ok');
  assert.equal((await store.synchronize()).error, 'A foto não subiu; tenta de novo quando o sinal melhorar.');
  assert.deepEqual(fired, [IMAGE_DEADLINE, IMAGE_DEADLINE]);
});

// ————— Defeito 2: lançamento feito durante o envio sumia da fila —————

scenario('lançar enquanto a fila sobe: nenhuma operação se perde', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  const ids = Array.from({ length: 60 }, uuid);
  for (const id of ids.slice(0, 20)) await store.enqueue(pkg, command(field.create(id)));
  const sending = store.synchronize();
  for (const id of ids.slice(20)) await store.enqueue(pkg, command(field.create(id)));
  await sending;
  for (let round = 0; round < 5 && (await store.readQueue()).length; round++) await store.synchronize();
  assert.deepEqual((await store.readQueue()).length, 0);
  assert.deepEqual(server.data.items.map(item => item.id).sort(), [...ids].sort(), 'os 60 lançamentos chegaram ao servidor');
});

// ————— Defeito 3: download cortado gravado por cima do pacote bom —————

scenario('pacote cortado no meio não substitui o guardado', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  server.mode = req => (req.method === 'GET' ? 'truncated' : 'ok');
  await assert.rejects(() => store.preparePackage(W), /Falha na comunicação com o servidor/);
  const stored = (await store.readPackage(W))!;
  assert.equal(stored.work.id, W);
  assert.equal(stored.savedAt, pkg.savedAt);
});

// ————— Defeito 4: lançamento enviado sumia da tela quando a releitura falhava —————

scenario('releitura falha depois do envio: o que subiu continua na base guardada', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  const item = uuid();
  await store.enqueue(pkg, command(field.create(item)));
  await store.enqueue(pkg, photoOp(item, uuid()), files());
  server.mode = req => (req.method === 'GET' ? 'neterr' : 'ok');
  assert.deepEqual(brief(await store.synchronize()), DONE(2));
  const stored = (await store.readPackage(W))!;
  assert.deepEqual(
    stored.data.items.map(row => row.id),
    [item],
  );
  assert.equal(stored.data.photos.length, 1);
  assert.equal(stored.savedAt, pkg.savedAt, 'a data do pacote continua a da última leitura de verdade');
});

scenario('releitura pendurada: 30 s até a resposta começar, e o enviado continua na base', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  await store.enqueue(pkg, command(field.create(uuid())));
  server.mode = req => (req.method === 'GET' ? 'hang' : 'ok');
  assert.deepEqual(brief(await store.synchronize()), DONE(1));
  assert.deepEqual(fired, [30_000]);
  assert.equal((await store.readPackage(W))!.data.items.length, 1);
});

scenario('releitura com o corpo pendurado: 180 s para o corpo, e o que chegou pela metade não vira o pacote', async field => {
  const { store, server } = field;
  const pkg = await store.preparePackage(W);
  await store.enqueue(pkg, command(field.create(uuid())));
  server.mode = req => (req.method === 'GET' ? 'body-hang' : 'ok');
  assert.deepEqual(brief(await store.synchronize()), DONE(1));
  assert.deepEqual(fired, [180_000]);
  const stored = (await store.readPackage(W))!;
  assert.equal(stored.work.id, W);
  assert.equal(stored.data.items.length, 1);
  assert.equal(stored.savedAt, pkg.savedAt);
});
