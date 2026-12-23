import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enviarConsumo, itemDeConsumo, novoContador } from '../src/infrastructure/integrations/sienge/consumo';
import { listEnterprises, SiengeError } from '../src/infrastructure/integrations/sienge/client';
import { BudgetCache, BUDGET_MIN_INTERVAL_MS } from '../src/infrastructure/integrations/sienge/budget-cache';
import type { SiengeBudget } from '../src/domain/sienge-budget';

// Regras do receptor api-consumo-receber (contrato consumo/1), copiadas para o teste não depender da rede.
const RE_ORIGEM = /^[a-z0-9][a-z0-9-]{0,59}$/;
const RE_SUFIXO_CHAVE = /^[A-Za-z0-9T:._-]{1,64}$/;

test('item de consumo passa nas regras do receptor', () => {
  for (const origem of ['orcamento', 'empreendimentos'] as const) {
    const c = novoContador(origem);
    c.conta();
    c.conta();
    const item = itemDeConsumo(c, new Date('2026-11-24T02:30:00Z'), 'ab12cd34');
    assert.equal(item.sistema, 'obra360');
    assert.equal(item.api, 'sienge');
    assert.equal(item.requisicoes, 2);
    assert.match(item.origem, RE_ORIGEM);
    const prefixo = `${item.sistema}:${item.api}:${item.origem}:`;
    assert.ok(item.chave.startsWith(prefixo));
    assert.match(item.chave.slice(prefixo.length), RE_SUFIXO_CHAVE);
    // Hora de Brasília: 02:30Z é 23h do dia anterior.
    assert.equal(item.chave, `${prefixo}2026-11-23T23.ab12cd34`);
  }
});

test('envio: sem chamada não envia; sem token só avisa; recusa e rede fora não lançam', async () => {
  const chamadas: Array<{ url: string; init: RequestInit }> = [];
  const falso = (async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return new Response(JSON.stringify({ code: 'item_invalido' }), { status: 400 });
  }) as unknown as typeof fetch;

  await enviarConsumo(novoContador('orcamento'), { CONSUMO_RECEBER_TOKEN: 't' }, falso);
  assert.equal(chamadas.length, 0, 'zero chamada não vira item');

  const c = novoContador('orcamento');
  c.conta();
  await enviarConsumo(c, {}, falso);
  assert.equal(chamadas.length, 0, 'sem token não envia');

  await enviarConsumo(c, { CONSUMO_RECEBER_TOKEN: 'segredo' }, falso);
  assert.equal(chamadas.length, 1);
  assert.match(chamadas[0].url, /api-consumo-receber$/);
  assert.equal((chamadas[0].init.headers as Record<string, string>).Authorization, 'Bearer segredo');
  const corpo = JSON.parse(String(chamadas[0].init.body));
  assert.equal(corpo.itens.length, 1);
  assert.equal(corpo.itens[0].requisicoes, 1);

  const quebrado = (async () => {
    throw new TypeError('rede');
  }) as unknown as typeof fetch;
  await enviarConsumo(c, { CONSUMO_RECEBER_TOKEN: 'segredo' }, quebrado);
});

// Desde 22/12/2026 quem lê o Sienge dispara a contagem e não espera o receptor (`dispararConsumo`, em client.ts): o
// POST tem até 10 s de espera e ficava dentro da resposta à pessoa. Aqui o receptor simulado só responde quando o
// teste manda, e a leitura tem de voltar antes disso, com a contagem já enviada.
test('leitura do Sienge: a contagem sai na hora e a leitura não espera o receptor', async () => {
  const chaves = ['SIENGE_SUBDOMAIN', 'SIENGE_API_USER', 'SIENGE_API_PASSWORD', 'CONSUMO_RECEBER_TOKEN', 'CONSUMO_RECEBER_URL'] as const;
  const antes = Object.fromEntries(chaves.map(chave => [chave, process.env[chave]]));
  const fetchReal = globalThis.fetch;
  const RECEPTOR = 'https://consumo.teste/receber';
  process.env.SIENGE_SUBDOMAIN = 'empresa-teste';
  process.env.SIENGE_API_USER = 'usuario-de-teste';
  process.env.SIENGE_API_PASSWORD = 'senha-de-teste';
  process.env.CONSUMO_RECEBER_TOKEN = 'segredo';
  process.env.CONSUMO_RECEBER_URL = RECEPTOR;

  const enviados: Array<{ origem: string; requisicoes: number }> = [];
  const pendentes: Array<{ responder: (resposta: Response) => void; falhar: (erro: Error) => void }> = [];
  let sienge = () => new Response(JSON.stringify({ results: [] }), { status: 200 });
  globalThis.fetch = (async (input: URL | string, init: RequestInit = {}) => {
    const url = String(input);
    if (url.startsWith('https://api.sienge.com.br/empresa-teste/')) return sienge();
    assert.equal(url, RECEPTOR, `chamada fora do Sienge e do receptor simulados: ${url}`);
    assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer segredo');
    enviados.push(JSON.parse(String(init.body)).itens[0]);
    // O receptor fica sem responder até o teste mandar.
    return new Promise<Response>((responder, falhar) => pendentes.push({ responder, falhar }));
  }) as typeof fetch;
  // Se alguém voltar a esperar o receptor, o teste falha com esta frase em vez de ficar parado.
  const semEsperar = <T>(leitura: Promise<T>): Promise<T> => {
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const limite = new Promise<never>((_, falhar) => {
      relogio = setTimeout(() => falhar(new Error('a leitura ficou esperando o receptor de consumo')), 3000);
    });
    return Promise.race([leitura, limite]).finally(() => clearTimeout(relogio));
  };
  const semTratamento: unknown[] = [];
  const anotar = (motivo: unknown) => semTratamento.push(motivo);
  process.on('unhandledRejection', anotar);

  try {
    // Leitura que dá certo: volta com o receptor ainda calado, e a contagem já foi enviada com o total da leitura.
    assert.deepEqual(await semEsperar(listEnterprises()), []);
    assert.equal(enviados.length, 1, 'a contagem sai antes de a leitura voltar');
    assert.equal(pendentes.length, 1, 'o receptor ainda não respondeu');
    assert.equal(enviados[0].origem, 'empreendimentos');
    assert.equal(enviados[0].requisicoes, 1);

    // Leitura que falha: o erro do Sienge chega igual a quem chamou, e a tentativa também é contada.
    sienge = () => new Response('{}', { status: 401 });
    await assert.rejects(semEsperar(listEnterprises()), (erro: unknown) => erro instanceof SiengeError && erro.upstream === 401);
    assert.equal(enviados.length, 2, 'leitura que falha também envia a contagem');
    assert.equal(enviados[1].requisicoes, 1);

    // O receptor recusar ou a rede cair depois não derruba nada nem deixa rejeição sem tratamento.
    pendentes[0].responder(new Response(JSON.stringify({ code: 'item_invalido' }), { status: 400 }));
    pendentes[1].falhar(new TypeError('rede'));
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(semTratamento, []);
  } finally {
    process.off('unhandledRejection', anotar);
    globalThis.fetch = fetchReal;
    for (const chave of chaves)
      if (antes[chave] === undefined) delete process.env[chave];
      else process.env[chave] = antes[chave];
  }
});

const orcamento = (id: number): SiengeBudget => ({ buildingId: id, sheets: [], lines: [], total: 0, readAt: new Date(0).toISOString() });

test('cache: dentro de 15 minutos não lê de novo; depois lê', async () => {
  let agora = 1_000_000;
  let leituras = 0;
  const cache = new BudgetCache(
    async id => {
      leituras++;
      return orcamento(id);
    },
    () => agora,
  );
  const r1 = await cache.get(7);
  await cache.get(7);
  agora += BUDGET_MIN_INTERVAL_MS - 1;
  await cache.get(7);
  assert.equal(leituras, 1);
  assert.equal(r1.nextReadAt, new Date(1_000_000 + BUDGET_MIN_INTERVAL_MS).toISOString());
  agora += 1;
  await cache.get(7);
  assert.equal(leituras, 2);
  await cache.get(8);
  assert.equal(leituras, 3, 'cada empreendimento tem a sua janela');
});

test('cache: pedidos simultâneos viram uma leitura; erro não fica guardado', async () => {
  let leituras = 0;
  let falhar = true;
  const cache = new BudgetCache(async id => {
    leituras++;
    await new Promise(r => setTimeout(r, 10));
    if (falhar) throw new Error('sienge fora');
    return orcamento(id);
  });
  const juntos = await Promise.allSettled([cache.get(1), cache.get(1), cache.get(1)]);
  assert.equal(leituras, 1);
  assert.ok(juntos.every(r => r.status === 'rejected'));
  falhar = false;
  await cache.get(1);
  assert.equal(leituras, 2, 'depois do erro lê de novo');
});
