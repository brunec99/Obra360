import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/* O service worker do modo de campo (`public/campo-sw.js`) rodando de verdade, com `self`, `caches`, `fetch` e
 * relógio de mentira. O arquivo é um script clássico, servido como está: o teste o carrega num contexto à parte,
 * dispara os eventos que o navegador dispararia e olha o que a tela recebe e o que fica no cache. */

const SOURCE = readFileSync(new URL('../public/campo-sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://obra.exemplo';
const V2 = 'obra360-campo-v2';
const V3 = 'obra360-campo-v3';

type ResponseLike = Pick<Response, 'ok' | 'status' | 'redirected' | 'type'> & { clone(): ResponseLike; text(): Promise<string> };
type Deferred = { promise: Promise<ResponseLike>; resolve: (r: ResponseLike) => void; reject: (e: unknown) => void };

const pathOf = (key: string | { url: string }) => new URL(typeof key === 'string' ? key : key.url, ORIGIN).pathname;
const html = (...files: string[]) =>
  `<!DOCTYPE html><html><head>${files.map(f => `<script src="/_next/static/chunks/${f}" async=""></script>`).join('')}</head><body>casca</body></html>`;
const page = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise<void>(resolve => setImmediate(resolve));
};

type Network = (input: string | { url: string }) => Promise<ResponseLike>;

class FakeCache {
  entries = new Map<string, ResponseLike>();
  network: Network;
  constructor(network: Network) {
    this.network = network;
  }
  async match(key: string | { url: string }) {
    return this.entries.get(pathOf(key))?.clone();
  }
  async put(key: string | { url: string }, response: ResponseLike) {
    this.entries.set(pathOf(key), response);
  }
  async addAll(urls: string[]) {
    // Como o navegador: ou entram todas, ou nenhuma.
    const responses = await Promise.all(urls.map(url => this.network(url)));
    if (responses.some(r => !r.ok)) throw new TypeError('addAll');
    urls.forEach((url, i) => this.entries.set(pathOf(url), responses[i]));
  }
}

/** Monta um navegador de mentira e carrega o service worker nele. */
function boot(seed: Record<string, Record<string, string>> = {}) {
  // Rede: cada pedido fica pendurado até o teste responder (`answer`) ou derrubar (`fail`).
  const pending = new Map<string, Deferred[]>();
  const requested: string[] = [];
  const network: Network = input => {
    const path = pathOf(input);
    requested.push(path);
    let resolve!: Deferred['resolve'];
    let reject!: Deferred['reject'];
    const promise = new Promise<ResponseLike>((res, rej) => ((resolve = res), (reject = rej)));
    pending.set(path, [...(pending.get(path) ?? []), { promise, resolve, reject }]);
    return promise;
  };
  const stores = new Map<string, FakeCache>();
  for (const [name, entries] of Object.entries(seed)) {
    const cache = new FakeCache(network);
    for (const [url, body] of Object.entries(entries)) cache.entries.set(url, page(body));
    stores.set(name, cache);
  }
  const caches = {
    open: async (name: string) => stores.get(name) ?? stores.set(name, new FakeCache(network)).get(name)!,
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (key: string | { url: string }) => {
      for (const cache of stores.values()) {
        const found = await cache.match(key);
        if (found) return found;
      }
      return undefined;
    },
  };
  const take = (path: string) => {
    const waiting = pending.get(path)?.shift();
    assert.ok(waiting, `ninguém pediu ${path}`);
    return waiting;
  };
  // Relógio: o prazo só vence quando o teste manda.
  const timers = new Map<number, () => void>();
  let lastTimer = 0;
  const listeners: Record<string, (event: unknown) => void> = {};
  const self = {
    addEventListener: (type: string, listener: (event: unknown) => void) => void (listeners[type] = listener),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
    location: { origin: ORIGIN },
  };
  const context = vm.createContext({
    self,
    caches,
    fetch: network,
    Response,
    URL,
    setTimeout: (run: () => void) => (timers.set(++lastTimer, run), lastTimer),
    clearTimeout: (id: number) => void timers.delete(id),
  });
  vm.runInContext(SOURCE, context, { filename: 'campo-sw.js' });

  /** Dispara um `fetch` como o navegador. `handled` diz se o service worker assumiu a resposta. */
  const request = (path: string, init: { method?: string; mode?: string; origin?: string } = {}) => {
    let response: Promise<ResponseLike> | undefined;
    const kept: Promise<unknown>[] = [];
    listeners.fetch({
      request: { method: init.method ?? 'GET', mode: init.mode ?? 'navigate', url: `${init.origin ?? ORIGIN}${path}` },
      respondWith: (r: Promise<ResponseLike>) => void (response = r),
      waitUntil: (p: Promise<unknown>) => void kept.push(p),
    });
    return { handled: response !== undefined, response: response as Promise<ResponseLike>, settled: () => Promise.all(kept) };
  };
  /** Dispara `install` ou `activate` e espera o que o service worker pediu para esperar. */
  const lifecycle = async (type: 'install' | 'activate') => {
    const kept: Promise<unknown>[] = [];
    listeners[type]({ waitUntil: (p: Promise<unknown>) => void kept.push(p) });
    return Promise.all(kept);
  };
  return {
    context: context as unknown as {
      estaticosDe(html: string): string[];
      passouDoPrazo(promise: Promise<unknown>, ms: number): Promise<boolean>;
    },
    request,
    lifecycle,
    requested,
    answer: (path: string, response: ResponseLike) => take(path).resolve(response),
    fail: (path: string) => take(path).reject(new TypeError('Failed to fetch')),
    timeout: () => {
      const due = [...timers.values()];
      timers.clear();
      due.forEach(run => run());
    },
    armed: () => timers.size,
    stored: async (cache: string, path: string) => (await stores.get(cache)?.match(path))?.text(),
    keys: (cache: string) => [...(stores.get(cache)?.entries.keys() ?? [])].sort(),
    cacheNames: () => [...stores.keys()],
  };
}

const SEGURANCA = '/campo/seguranca';
// Com prazo: uma promessa que nunca termina (o relógio de mentira não vence sozinho) reprova o teste em vez de pendurá-lo.
const it = (name: string, run: () => void | Promise<void>) => test(name, { timeout: 5000 }, run);
const A = '/_next/static/chunks/a.js';
const B = '/_next/static/chunks/b.js';
const C = '/_next/static/chunks/c.js';

it('estaticosDe: acha os arquivos nas tags e no trecho de dados, sem repetir', () => {
  const { context } = boot();
  const body =
    '<link rel="stylesheet" href="/_next/static/chunks/estilo.css" data-precedence="next"/>' +
    '<link rel="preload" href="/_next/static/media/fonte.woff2" as="font"/>' +
    '<script src="/_next/static/chunks/a.js" async=""></script>' +
    '<script>self.__next_f.push([1,"0:[\\"$\\",\\"script\\",{\\"src\\":\\"/_next/static/chunks/a.js\\"}],[\\"/_next/static/chunks/b.js\\"]"])</script>' +
    '<a href="/obras">fora</a><img src="/logo-atr.png"/>';
  assert.deepEqual(Array.from(context.estaticosDe(body)), [
    '/_next/static/chunks/estilo.css',
    '/_next/static/media/fonte.woff2',
    '/_next/static/chunks/a.js',
    '/_next/static/chunks/b.js',
  ]);
  assert.deepEqual(Array.from(context.estaticosDe('<html><body>erro do servidor</body></html>')), []);
});

it('passouDoPrazo: só diz que demorou quando o prazo vence antes da resposta, e nunca rejeita', async () => {
  const sw = boot();
  let resolve!: () => void;
  const slow = sw.context.passouDoPrazo(new Promise<void>(r => (resolve = r)), 3000);
  sw.timeout();
  assert.equal(await slow, true);
  resolve();

  const fast = sw.context.passouDoPrazo(Promise.resolve('ok'), 3000);
  assert.equal(await fast, false);
  assert.equal(sw.armed(), 0, 'o relógio é desarmado quando a rede responde');

  const broken = sw.context.passouDoPrazo(Promise.reject(new TypeError('sem rede')), 3000);
  assert.equal(await broken, false);
  assert.equal(sw.armed(), 0);
});

it('rede dentro do prazo: a tela recebe a rede e a casca guardada é trocada (como antes)', async () => {
  const sw = boot({ [V3]: { [SEGURANCA]: html('velho.js') } });
  const { handled, response, settled } = sw.request(`${SEGURANCA}?obra=1`);
  assert.equal(handled, true);
  sw.answer(SEGURANCA, page(html('novo.js')));
  assert.equal(await (await response).text(), html('novo.js'));
  await settled();
  await flush();
  assert.equal(await sw.stored(V3, SEGURANCA), html('novo.js'));
  assert.equal(sw.armed(), 0);
  assert.deepEqual(sw.requested, [SEGURANCA], 'com a rede em dia, nenhum arquivo é baixado por trás');
});

it('rede caiu: abre a cópia da mesma tela; sem cópia, não abre a casca de outra', async () => {
  const sw = boot({ [V3]: { [SEGURANCA]: html('a.js') } });
  const own = sw.request(SEGURANCA);
  sw.fail(SEGURANCA);
  assert.equal(await (await own.response).text(), html('a.js'));

  const other = sw.request('/campo/diario');
  sw.fail('/campo/diario');
  assert.equal((await other.response).type, 'error');
});

it('caminho desconhecido em /campo/: fora da corrida, e só sem rede cai na primeira casca', async () => {
  const sw = boot({ [V3]: { '/campo/terminalidade': html('t.js') } });
  const slow = sw.request('/campo/outra');
  assert.equal(sw.armed(), 0, 'sem prazo: on-line é um 404 de verdade');
  sw.answer('/campo/outra', page('não achei', 404));
  assert.equal((await slow.response).status, 404);
  await flush();
  assert.equal(await sw.stored(V3, '/campo/outra'), undefined);

  const offline = sw.request('/campo/outra');
  sw.fail('/campo/outra');
  assert.equal(await (await offline.response).text(), html('t.js'));
});

it('sinal fraco com cópia: a cópia abre no prazo e a casca nova entra por trás com os arquivos dela', async () => {
  const sw = boot({ [V3]: { [SEGURANCA]: html('a.js'), [A]: 'a' } });
  const { response, settled } = sw.request(`${SEGURANCA}?obra=1`);
  let opened = false;
  void response.then(() => (opened = true));
  await flush();
  assert.equal(opened, false, 'antes do prazo, espera a rede');

  sw.timeout();
  assert.equal(await (await response).text(), html('a.js'), 'a tela abre com a cópia, sem esperar a rede');

  // A rede responde depois, com a versão nova, que cita um arquivo já guardado e dois novos.
  sw.answer(SEGURANCA, page(html('a.js', 'b.js', 'c.js')));
  await flush();
  assert.equal(await sw.stored(V3, SEGURANCA), html('a.js'), 'a casca nova não entra antes dos arquivos dela');
  sw.answer(B, page('b'));
  await flush();
  assert.equal(await sw.stored(V3, SEGURANCA), html('a.js'));
  sw.answer(C, page('c'));
  await settled();
  assert.equal(await sw.stored(V3, SEGURANCA), html('a.js', 'b.js', 'c.js'));
  assert.deepEqual(sw.keys(V3), [A, B, C, SEGURANCA]);
  assert.deepEqual(sw.requested, [SEGURANCA, B, C], 'o arquivo que já estava guardado não é baixado de novo');

  // Na abertura seguinte, mesmo sem rede nenhuma, é a versão nova que abre, com os arquivos dela no cache.
  const next = sw.request(SEGURANCA);
  sw.fail(SEGURANCA);
  assert.equal(await (await next.response).text(), html('a.js', 'b.js', 'c.js'));
  for (const file of [A, B, C]) {
    const asset = sw.request(file, { mode: 'no-cors' });
    assert.equal(asset.handled, true);
    assert.equal((await asset.response).ok, true);
  }
  assert.deepEqual(sw.requested, [SEGURANCA, B, C, SEGURANCA], 'os arquivos saem do cache, sem rede');
});

it('sinal fraco: erro do servidor, desvio e arquivo que falta não trocam a cópia boa', async () => {
  const old = html('a.js');
  const late = async (reply: (sw: ReturnType<typeof boot>) => void | Promise<void>) => {
    const sw = boot({ [V3]: { [SEGURANCA]: old, [A]: 'a' } });
    const { response, settled } = sw.request(SEGURANCA);
    await flush();
    sw.timeout();
    assert.equal(await (await response).text(), old);
    await reply(sw);
    await settled();
    assert.equal(await sw.stored(V3, SEGURANCA), old);
    return sw;
  };

  await late(sw => sw.answer(SEGURANCA, page('<html>502 Bad Gateway</html>', 502)));
  await late(sw => sw.fail(SEGURANCA));
  // Desvio para o login seguido pelo navegador: 200, mas não é a tela de campo.
  const login: ResponseLike = {
    ok: true,
    status: 200,
    redirected: true,
    type: 'basic',
    clone: () => login,
    text: async () => html('login.js'),
  };
  const redirected = await late(sw => sw.answer(SEGURANCA, login));
  assert.deepEqual(redirected.requested, [SEGURANCA], 'nem tenta baixar os arquivos da tela de login');
  // Resposta opaca (status 0): nunca vira casca.
  const opaque: ResponseLike = { ok: false, status: 0, redirected: false, type: 'opaque', clone: () => opaque, text: async () => '' };
  await late(sw => sw.answer(SEGURANCA, opaque));
  // Página 200 que não cita arquivo nenhum do sistema (portal cativo do Wi-Fi, por exemplo).
  await late(sw => sw.answer(SEGURANCA, page('<html>Aceite os termos do Wi-Fi</html>')));

  // Um arquivo da versão nova não chega: fica a casca antiga, e o que já baixou fica guardado para a próxima.
  const missing = await late(async sw => {
    sw.answer(SEGURANCA, page(html('a.js', 'b.js', 'c.js')));
    await flush();
    sw.answer(B, page('b'));
    await flush();
    sw.fail(C);
  });
  assert.deepEqual(missing.keys(V3), [A, B, SEGURANCA]);
  const refused = await late(async sw => {
    sw.answer(SEGURANCA, page(html('b.js')));
    await flush();
    sw.answer(B, page('não achei', 404));
  });
  assert.deepEqual(refused.keys(V3), [A, SEGURANCA], 'o 404 de um arquivo não entra no cache');
});

it('sinal fraco sem cópia: espera a rede como antes', async () => {
  const sw = boot();
  const { response } = sw.request(SEGURANCA);
  let opened = false;
  void response.then(() => (opened = true));
  await flush();
  sw.timeout();
  await flush();
  assert.equal(opened, false, 'sem cópia, o prazo não abre nada');
  sw.answer(SEGURANCA, page(html('a.js')));
  assert.equal(await (await response).text(), html('a.js'));
  await flush();
  assert.equal(await sw.stored(V3, SEGURANCA), html('a.js'));
});

it('API, o que não é GET e outro site nunca passam pelo cache', async () => {
  const sw = boot({ [V3]: { [SEGURANCA]: html('a.js'), '/api/seguranca/campo': 'dado antigo' } });
  assert.equal(sw.request('/api/seguranca/campo?workId=1', { mode: 'cors' }).handled, false);
  assert.equal(sw.request('/api/seguranca/commands', { method: 'POST', mode: 'cors' }).handled, false);
  // Nem aberta como página: sem rede, uma API não pode receber a casca de uma tela no lugar do dado.
  assert.equal(sw.request('/api/seguranca/campo?workId=1').handled, false);
  assert.equal(sw.request(SEGURANCA, { method: 'POST' }).handled, false);
  assert.equal(sw.request('/campo/seguranca', { origin: 'https://outro.exemplo' }).handled, false);
  // Pedido de dados da própria tela (não é navegação nem estático): só rede.
  assert.equal(sw.request(`${SEGURANCA}?_rsc=abc`, { mode: 'cors' }).handled, false);
  assert.equal(sw.armed(), 0);
  assert.deepEqual(sw.requested, []);
});

it('estáticos: cache primeiro, e erro do servidor não é guardado', async () => {
  const sw = boot({ [V3]: { [A]: 'a' } });
  const cached = sw.request(A, { mode: 'no-cors' });
  assert.equal(await (await cached.response).text(), 'a');
  assert.deepEqual(sw.requested, []);

  const broken = sw.request(B, { mode: 'no-cors' });
  await flush();
  sw.answer(B, page('erro', 503));
  assert.equal((await broken.response).status, 503);
  await flush();
  assert.equal(await sw.stored(V3, B), undefined);

  const fresh = sw.request(B, { mode: 'no-cors' });
  await flush();
  sw.answer(B, page('b'));
  assert.equal(await (await fresh.response).text(), 'b');
  await flush();
  assert.equal(await sw.stored(V3, B), 'b');
});

/** Instala a versão nova por cima do cache v2 e ativa. `shells`: o que a rede entrega para cada casca na instalação. */
async function upgrade(v2: Record<string, string>, shells: Record<string, string> | null) {
  const sw = boot({ [V2]: v2 });
  const installed = sw.lifecycle('install');
  await flush();
  for (const path of ['/campo/terminalidade', SEGURANCA, '/campo/diario', '/icon.svg', '/logo-atr.png']) {
    if (shells === null) sw.fail(path);
    else sw.answer(path, page(shells[path] ?? path));
  }
  await installed;
  await sw.lifecycle('activate');
  return sw;
}

it('troca de versão: as cascas e os arquivos delas passam para o cache novo antes de o antigo sair', async () => {
  const sw = await upgrade(
    {
      [SEGURANCA]: html('a.js', 'b.js'),
      [A]: 'a',
      [B]: 'b',
      '/campo/diario': html('a.js', 'd-velho.js'),
      '/_next/static/chunks/d-velho.js': 'd velho',
      '/_next/static/chunks/de-outra-versao.js': 'lixo',
      '/icon.svg': 'icone',
    },
    {
      // A segurança acabou de ser aberta: a casca nova cita só o que o aparelho já tem.
      [SEGURANCA]: html('a.js', 'b.js'),
      // O diário mudou no servidor e este aparelho ainda não baixou o arquivo novo dele.
      '/campo/diario': html('a.js', 'd-novo.js'),
      '/campo/terminalidade': html('a.js', 't.js'),
    },
  );
  assert.deepEqual(sw.cacheNames(), [V3], 'a ativação apaga o cache antigo');
  assert.equal(await sw.stored(V3, SEGURANCA), html('a.js', 'b.js'));
  assert.equal(await sw.stored(V3, A), 'a');
  assert.equal(await sw.stored(V3, B), 'b');
  // Diário: a casca nova ficaria sem o arquivo dela; vale a antiga, que abre sem sinal com o que já estava guardado.
  assert.equal(await sw.stored(V3, '/campo/diario'), html('a.js', 'd-velho.js'));
  assert.equal(await sw.stored(V3, '/_next/static/chunks/d-velho.js'), 'd velho');
  // Terminalidade: não havia casca antiga; entra a nova, e o arquivo que falta vem no primeiro uso, como antes.
  assert.equal(await sw.stored(V3, '/campo/terminalidade'), html('a.js', 't.js'));
  // O que nenhuma casca cita fica para trás.
  assert.equal(await sw.stored(V3, '/_next/static/chunks/de-outra-versao.js'), undefined);
  assert.equal(
    sw.requested.some(path => path.startsWith('/_next/')),
    false,
    'herdar não usa a rede',
  );

  // Sem rede logo depois da troca: a segurança abre com os arquivos do cache novo.
  const offline = sw.request(SEGURANCA);
  sw.fail(SEGURANCA);
  assert.equal(await (await offline.response).text(), html('a.js', 'b.js'));
  assert.equal(await (await sw.request(B, { mode: 'no-cors' }).response).text(), 'b');
});

it('troca de versão sem rede na instalação: as cascas antigas e os ícones vêm do cache antigo', async () => {
  const sw = await upgrade({ [SEGURANCA]: html('a.js'), [A]: 'a', '/icon.svg': 'icone', '/logo-atr.png': 'logo' }, null);
  assert.deepEqual(sw.cacheNames(), [V3]);
  assert.deepEqual(sw.keys(V3), [A, SEGURANCA, '/icon.svg', '/logo-atr.png'].sort());
  assert.equal(await sw.stored(V3, SEGURANCA), html('a.js'));
});

it('primeira instalação: guarda as cascas e os ícones, como antes', async () => {
  const sw = boot();
  const installed = sw.lifecycle('install');
  await flush();
  for (const path of ['/campo/terminalidade', SEGURANCA, '/campo/diario', '/icon.svg', '/logo-atr.png']) sw.answer(path, page(path));
  await installed;
  await sw.lifecycle('activate');
  assert.deepEqual(sw.keys(V3), ['/campo/diario', SEGURANCA, '/campo/terminalidade', '/icon.svg', '/logo-atr.png'].sort());
});
