// Service worker do modo de campo (terminalidade, segurança do trabalho e diário de obra no celular, sem sinal).
//
// Mesmo desenho da vistoria da Obra do Mês no App-ATR, escrito à mão, sem biblioteca: o que precisa
// abrir sem sinal são as telas de /campo/, e uma lista de precache com nomes de chunk do Next
// envelheceria a cada build. A casca e os estáticos entram no cache conforme são usados, e a primeira
// visita com sinal ("Baixar para usar sem sinal") é o que aquece tudo.
//
// Regras (o escopo é /campo/; o resto do sistema não passa por aqui):
//   navegação em /campo/ → rede primeiro, cópia da própria página como reserva; desde 23/12/2026, a rede
//                          tem 3 s para responder: passou disso e há cópia, abre a cópia (ver `abrirCasca`)
//   /_next/static        → cache primeiro (o nome do arquivo já carrega o hash)
//   /api/                → só rede; resposta de API nunca é servida de cache
//
// Os dados (pacote da obra, fila e fotos) NÃO passam por aqui: ficam no IndexedDB, que é o dono do
// rascunho. O service worker só garante que a tela abra.

// A versão ficou v1 ao entrar a segurança (05/11/2026), para não apagar a casca da terminalidade já guardada.
// Subiu para v2 com o Diário de Obra (24/11/2026), a pedido: na ativação o cache v1 sai, e as cascas e os
// estáticos entram de novo no primeiro acesso com sinal. Quem usa o modo de campo precisa abrir a tela uma
// vez com sinal depois desta versão; os dados (IndexedDB) não são tocados.
// Subiu para v3 com a abertura em sinal fraco (23/12/2026). Desta vez a troca não esfria o aparelho: antes de
// a ativação apagar o cache v2, a instalação leva para o v3 as cascas e os arquivos que elas citam (`herdar`).
// O que não é mais citado por casca nenhuma (estáticos de versões antigas, acumulados desde 24/11) fica para trás.
const VERSAO = 'obra360-campo-v3';
const CASCAS = ['/campo/terminalidade', '/campo/seguranca', '/campo/diario'];
const ICONES = ['/icon.svg', '/logo-atr.png'];
// Quanto a rede tem para começar a responder a abertura de uma tela de campo antes de a cópia guardada abrir.
const PRAZO_REDE = 3000;

// Os estáticos que uma casca cita (scripts, folhas de estilo, fontes): a página do Next traz todos os da
// primeira carga com o caminho inteiro, nas tags e no trecho de dados. Sem repetição.
function estaticosDe(html) {
  return [...new Set(html.match(/\/_next\/static\/[^"'\\\s<>)]+/g) ?? [])];
}

// Troca de versão do cache sem esfriar o aparelho. A ativação apaga os caches antigos; sem isto, a tela de
// campo só voltava a abrir sem sinal depois de mais uma visita com sinal. Para cada tela: se a casca que acabou
// de ser baixada tem todos os arquivos dela à mão, vale ela; senão vale a casca antiga com os arquivos dela,
// que é a dupla que já abria sem sinal (a nova entra na próxima abertura com sinal). Nada aqui usa a rede.
async function herdar(cache) {
  const antigos = (await caches.keys()).filter(c => c.startsWith('obra360-campo') && c !== VERSAO);
  if (!antigos.length) return; // primeira instalação: nada a herdar
  const noAntigo = async url => {
    for (const nome of antigos) {
      const achado = await (await caches.open(nome)).match(url);
      if (achado) return achado;
    }
    return undefined;
  };
  // Leva para o cache novo os arquivos que a casca cita e diz se ficaram todos lá.
  const levar = async casca => {
    const urls = estaticosDe(await casca.clone().text());
    let completo = urls.length > 0;
    for (const url of urls) {
      if (await cache.match(url)) continue;
      const arquivo = await noAntigo(url);
      if (arquivo) await cache.put(url, arquivo);
      else completo = false;
    }
    return completo;
  };
  for (const chave of CASCAS) {
    const nova = await cache.match(chave);
    if (nova && (await levar(nova))) continue;
    const antiga = await noAntigo(chave);
    if (!antiga) continue;
    const inteira = await levar(antiga);
    if (!nova || inteira) await cache.put(chave, antiga);
  }
  for (const url of ICONES) {
    if (await cache.match(url)) continue;
    const arquivo = await noAntigo(url);
    if (arquivo) await cache.put(url, arquivo);
  }
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(VERSAO)
      .then(cache =>
        cache
          .addAll([...CASCAS, ...ICONES])
          .catch(() => {}) // sem rede na instalação: a casca entra no primeiro acesso (ou vem do cache antigo)
          .then(() => herdar(cache)),
      )
      .catch(() => {}) // herdar é um cuidado a mais: se falhar, a instalação segue como antes
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(chaves => Promise.all(chaves.filter(c => c.startsWith('obra360-campo') && c !== VERSAO).map(c => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

const estatico = url =>
  url.pathname.startsWith('/_next/static/') || url.pathname === '/icon.svg' || url.pathname === '/logo-atr.png' || url.pathname.startsWith('/apple-icon');

// Diz se `promessa` passou do prazo sem resposta (true) ou respondeu, ou falhou, antes dele (false). Nunca rejeita.
function passouDoPrazo(promessa, prazo) {
  return new Promise(resolve => {
    const relogio = setTimeout(() => resolve(true), prazo);
    const antes = () => {
      clearTimeout(relogio);
      resolve(false);
    };
    promessa.then(antes, antes);
  });
}

// A casca que chegou depois do prazo, com a cópia antiga já aberta na tela. Ela só troca a guardada quando os
// arquivos que cita já estão todos no cache: a tela aberta é a antiga e não vai pedir os arquivos da nova, e uma
// casca nova guardada sem eles não abriria sem sinal na vez seguinte. Faltou um (sinal caiu, arquivo recusado):
// fica a casca antiga, que tem os arquivos dela, e a próxima abertura tenta de novo só o que falta. Como na
// navegação normal, erro do servidor e desvio para o login nunca viram a casca guardada.
async function atualizarPorTras(chave, resposta) {
  if (!resposta.ok || resposta.redirected) return;
  const urls = estaticosDe(await resposta.clone().text());
  if (!urls.length) return; // não parece uma página do sistema: a cópia boa fica
  const cache = await caches.open(VERSAO);
  for (const url of urls) {
    if (await cache.match(url)) continue;
    const arquivo = await fetch(url);
    if (!arquivo.ok) return;
    await cache.put(url, arquivo);
  }
  await cache.put(chave, resposta);
}

// Abertura de uma tela de /campo/. Tenta a rede para pegar a versão nova; sem rede, devolve a cópia da mesma
// tela (sem a busca da URL, para ?obra= abrir a casca guardada). Só guarda as telas de campo e respostas 200:
// um desvio para o login não pode virar a casca. Uma tela de campo conhecida nunca abre a casca de outra (a
// segurança não guardada não vira a terminalidade); só um caminho desconhecido cai na primeira.
//
// Sinal fraco (23/12/2026): antes a cópia só abria quando a rede falhava de vez, e com uma barra de sinal a
// tela levava dezenas de segundos para abrir. Agora a rede tem `prazo` para responder. Passou disso e há cópia
// da própria tela, a cópia abre na hora, e a resposta da rede, quando chegar, atualiza o cache por trás
// (`atualizarPorTras`). Sem cópia, espera a rede como antes. Consequência aceita: depois de uma publicação, com
// sinal ruim, a tela pode abrir na versão anterior até a rede responder dentro do prazo ou a atualização por
// trás terminar.
//
// Devolve `resposta` (o que a tela recebe) e `depois` (termina quando o trabalho por trás acaba; nunca rejeita),
// para o navegador não encerrar o service worker no meio.
function abrirCasca(req, chave, prazo) {
  const rede = fetch(req);
  const comoAntes = () =>
    rede
      .then(resposta => {
        if (resposta.ok && !resposta.redirected && CASCAS.includes(chave)) {
          const copia = resposta.clone();
          caches.open(VERSAO).then(cache => cache.put(chave, copia)).catch(() => {});
        }
        return resposta;
      })
      .catch(() =>
        caches
          .match(chave)
          .then(c => c ?? (CASCAS.includes(chave) ? undefined : caches.match(CASCAS[0])))
          .then(c => c ?? Response.error()),
      );
  // Caminho desconhecido não entra na corrida: on-line ele é um 404 de verdade, e não a casca de outra tela.
  if (!CASCAS.includes(chave)) return { resposta: comoAntes(), depois: Promise.resolve() };
  const copia = passouDoPrazo(rede, prazo).then(demorou => (demorou ? caches.match(chave).catch(() => undefined) : undefined));
  return {
    resposta: copia.then(c => c ?? comoAntes()),
    depois: copia.then(c => (c ? rede.then(resposta => atualizarPorTras(chave, resposta)) : undefined)).catch(() => {}),
  };
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    const { resposta, depois } = abrirCasca(req, url.pathname.replace(/\/$/, ''), PRAZO_REDE);
    event.respondWith(resposta);
    event.waitUntil(depois);
    return;
  }

  if (!estatico(url)) return;
  event.respondWith(
    caches.match(req).then(
      cacheado =>
        cacheado ??
        fetch(req).then(resposta => {
          if (resposta.ok) {
            const copia = resposta.clone();
            caches.open(VERSAO).then(cache => cache.put(req, copia)).catch(() => {});
          }
          return resposta;
        }),
    ),
  );
});
