'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import type { Planning } from '@/application/use-cases/get-planning';
import type { Command } from '@/application/use-cases/commands';
import { applyCommandLocally, applyPlanSavePatch, projectsBeforeServer, readPlanSavePatch } from '@/application/use-cases/local-apply';
import {
  confirmsOwnWrite,
  deferredReloadDelay,
  lightPlanning,
  parseVersion,
  planNeedChange,
  planningNeedOf,
  planningUrl,
  scopeToLoad,
  serves,
  shouldReload,
  type PlanningNeed,
  type PlanningScope,
} from '@/application/planning-version';

type Ready = {
  state: 'ready';
  planning: Planning;
  actorId: string;
  execute: (command: Command) => Promise<string>;
  refresh: () => Promise<void>;
  /** Uma recarga silenciosa está em andamento; os dados na tela continuam válidos. */
  refreshing: boolean;
  /** Quando a última recarga bem-sucedida aconteceu, em milissegundos. */
  updatedAt: number;
  /** A última recarga falhou: os dados na tela são os de `updatedAt`. */
  stale: boolean;
  /** O que `planning` traz nas coleções pesadas (23/12/2026): `'all'`, as de todas as obras da pessoa;
   * `{ workId }`, só as daquela obra (o que as telas de dentro de uma obra recebem); `'base'`, nenhuma
   * (o que `usePlanningBase` entrega antes de a carga chegar). Obras, usuários e equipes vêm iguais nos
   * três. Quem compara obras (lista de obras, Dashboard geral) só calcula com `'all'`. Com a tela numa
   * obra o valor pode ser `'all'`: a carga completa que já estava em memória serve até a recarga seguinte. */
  scope: PlanningScope | 'base';
};
type PlanningState = { state: 'loading' } | { state: 'error'; message: string; retry: () => void } | Ready;
type Loaded = { planning: Planning; actorId: string };
/** O que está em memória e de qual carga veio. */
type Scoped = Loaded & { scope: PlanningScope };
const Context = createContext<PlanningState>({ state: 'loading' });
/** O que `usePlanningBase` entrega: a base (obras, usuários e equipes) até a carga completa chegar. */
const BaseContext = createContext<PlanningState>({ state: 'loading' });
/** Quem desenvolve o sistema vê todos os módulos; os demais, só o curto prazo (go-live). Vem do
 * layout, que lê a sessão no servidor. Só esconde atalhos: a proteção é do proxy e das rotas. */
const DeveloperContext = createContext(false);
/** Módulos em desenvolvimento liberados para a pessoa pelo admin. */
const NO_MODULES: readonly string[] = [];
const ModulesContext = createContext<readonly string[]>(NO_MODULES);

/** Conferência de versão ao voltar para a aba, se a última resposta boa tem mais que isto. */
const FOCUS_AFTER = 30_000;
/** Conferência periódica enquanto a aba está visível: numa reunião, dois planejadores veem o mesmo.
 * Eram 2 min de recarga completa; com a conferência de versão na frente, 5 min bastam, e o
 * planejamento inteiro só desce quando alguém gravou. */
const EVERY = 300_000;

/** Uma resposta inteira de `/api/planning` e o ETag que veio com ela. */
type Tagged = { text: string; etag: string };
/** A carga que está voando: o recorte pedido, a promessa que todos esperam e como cancelar o download.
 * `scope` muda para `'all'` se o servidor recusar a obra e a completa for pedida no lugar. */
type Flight = { scope: PlanningScope; promise: Promise<Loaded>; abort: () => void };
/** O servidor recusou a obra pedida em `?obra=` (excluída, acesso retirado, endereço errado). */
class WorkRefused extends Error {}
/** A carga foi trocada por outra (o endereço passou a pedir outro recorte): a resposta dela não vale. */
const SUPERSEDED = new Error('Carga substituída por outra.');
/** A carga completa. `known` é a última resposta inteira: o ETag dela vai em `If-None-Match` e, se o
 * servidor responder 304 (o corpo de agora é igual, byte a byte, ao daquela resposta), o texto devolvido
 * é o dela, sem baixar nada. Quem chama segue igual nos dois casos: o 304 só poupa o tráfego. A versão
 * do planejamento é uma só para todas as obras, então quase toda recarga trazia de volta os mesmos
 * megabytes (22/12/2026). Resposta sem ETag (servidor de antes desta mudança, intermediário que o tirou)
 * devolve `etag` indefinido, e a próxima carga vai sem `If-None-Match`, como sempre foi.
 *
 * `scope` (23/12/2026) escolhe o endereço: a carga completa ou a de uma obra (`?obra=`). O ETag é o
 * resumo do corpo, não do endereço: `known` pode ser de outro recorte, e o 304 só vem se o corpo de agora
 * for igual ao dele, byte a byte (quem só tem uma obra recebe o mesmo corpo nos dois endereços). */
async function fetchPlanning(
  scope: PlanningScope,
  known: Tagged | undefined,
  signal: AbortSignal,
): Promise<{ text: string; etag?: string }> {
  const res = await fetch(planningUrl(scope), {
    cache: 'no-store',
    headers: known ? { 'If-None-Match': known.etag } : undefined,
    signal,
  });
  if (res.status === 304 && known) return known;
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const message = typeof body.error === 'string' ? body.error : 'Falha ao carregar o planejamento.';
    if (scope !== 'all' && (res.status === 403 || res.status === 404)) throw new WorkRefused(message);
    throw new Error(message);
  }
  return { text: await res.text(), etag: res.headers.get('ETag') ?? undefined };
}
/** A base: obras, usuários e equipes na forma da carga completa, com o resto vazio (`/api/planning/base`). */
async function fetchBase(): Promise<Loaded> {
  const res = await fetch('/api/planning/base', { cache: 'no-store' });
  if (!res.ok) throw new Error('Falha ao carregar a base do planejamento.');
  return parsePlanning(await res.text());
}
/** Só a versão (`planning_meta.version`, que sobe a cada gravação): uns bytes em vez dos 3,9 MB do
 * planejamento. A recarga completa a cada 2 min por aba aberta, mais a cada volta à aba e depois de
 * cada comando, estourava a cota grátis de tráfego da Vercel e do Supabase com poucos usuários
 * (12/10/2026). Falha vira versão desconhecida: quem decide o que fazer com isso é `shouldReload`. */
async function fetchVersion(signal?: AbortSignal): Promise<number | undefined> {
  try {
    const res = await fetch('/api/planning/version', { cache: 'no-store', signal });
    if (!res.ok) return undefined;
    return parseVersion(await res.json());
  } catch {
    return undefined;
  }
}
const parsePlanning = (text: string): Loaded => {
  const { actorId, ...planning } = JSON.parse(text) as Planning & { actorId: string };
  return { planning, actorId };
};

export function PlanningProvider({
  children,
  developer = false,
  modules = NO_MODULES,
}: {
  children: ReactNode;
  developer?: boolean;
  modules?: readonly string[];
}) {
  // Planejamento por obra (23/12/2026). O endereço diz qual carga a tela precisa (`planningNeedOf`): a de
  // uma obra em `/obras/<id>/…`, a completa nas telas de carteira, qualquer uma em Configurações. O valor
  // é refeito só quando a obra ou o tipo muda, não a cada troca de aba dentro da mesma obra.
  const pathname = usePathname();
  const asked = planningNeedOf(pathname);
  const askedWork = typeof asked === 'object' ? asked.workId : undefined;
  const askedKind = typeof asked === 'object' ? 'work' : asked;
  const need = useMemo<PlanningNeed>(() => (askedKind === 'work' ? { workId: askedWork ?? '' } : askedKind), [askedKind, askedWork]);
  /** O que está em memória. Pode não servir à tela por um instante, entre a troca de endereço e o efeito
   * que o descarta: quem decide o que as telas veem é `shown`, calculado a cada desenho. */
  const [loaded, setLoaded] = useState<Scoped>();
  /** A base e a hora em que chegou. Só é mostrada enquanto a carga da tela não chegou: na abertura, a que
   * veio de `/api/planning/base`; ao trocar de recorte, a tirada da carga que estava em memória. */
  const [base, setBase] = useState<Loaded & { at: number }>();
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(0);
  const inFlight = useRef<Flight | undefined>(undefined);
  /** A carga que a tela pede agora, para quem roda fora do desenho (cargas, temporizadores). Acompanha
   * `need` pelo efeito de troca de recorte, que é também quem descarta o que deixou de servir. */
  const needNow = useRef<PlanningNeed>(need);
  /** Obras que o servidor recusou nesta sessão: para elas pede-se a completa (`scopeToLoad`). */
  const refused = useRef(new Set<string>());
  /** Uma conferência de versão por vez: `focus` e `visibilitychange` disparam juntos ao voltar à aba. */
  const checking = useRef<Promise<void> | undefined>(undefined);
  const mutating = useRef(0);
  const latest = useRef(0);
  /** A versão do planejamento que os dados na tela representam. É lida logo antes da carga completa,
   * nunca depois: assim ela nunca é mais nova que os dados, e uma gravação entre as duas leituras
   * aparece na próxima conferência (custa uma recarga a mais, nunca uma a menos). Fica desconhecida
   * até a primeira carga boa e quando a leitura que antecedeu a carga falhou. */
  const version = useRef<number | undefined>(undefined);
  /** A última resposta, como texto. Uma obra com anos de curto prazo passa de 3 MB, e redesenhar a
   * planilha inteira a cada recarga automática travava a tela por meio segundo (09/10/2026): resposta
   * igual à anterior não muda estado nenhum. */
  const lastText = useRef('');
  /** A última resposta inteira e o ETag dela, para a próxima carga perguntar "mudou?" em vez de baixar
   * de novo. Diferente de `lastText`, não é zerada pela projeção: o 304 devolve este texto, e a
   * comparação com `lastText` (zerado) continua fazendo a resposta substituir a projeção. */
  const tagged = useRef<Tagged | undefined>(undefined);
  /** Recarga adiada pendente (`deferredReloadDelay`): o primeiro adiamento e o temporizador armado. */
  const deferred = useRef<{ first: number; timer: number } | undefined>(undefined);
  const current = useRef<Scoped | undefined>(undefined);
  const staleNow = useRef(false);

  /** Uma única requisição por vez: quem pedir enquanto outra corre recebe a mesma promessa. `known`
   * é a versão que a conferência acabou de ler, para a carga não a ler de novo.
   *
   * A carga sai no recorte da tela corrente (`scopeToLoad`, 23/12/2026): a da obra do endereço, a completa
   * nas telas de carteira, e a mesma que está em memória nas telas que aceitam qualquer uma. Toda recarga
   * (depois de comando, adiada, da conferência de versão, do botão) passa por aqui e segue essa regra. O
   * que chega é guardado com o recorte de que veio. Se o endereço passar a pedir outro recorte com a carga
   * voando, o efeito de troca a substitui (`supersede`): o download é cancelado, a promessa rejeita para
   * quem a esperava e nada dela é aplicado, nem a versão, nem o ETag, nem o aviso de conexão. */
  const load = useCallback(async (silent: boolean, known?: number) => {
    if (!inFlight.current) {
      // O "Recarregando…" só aparece no aviso de conexão; fora dele, ligar e desligar redesenharia tudo.
      if (silent && staleNow.current) setRefreshing(true);
      const controller = new AbortController();
      const flight: Flight = {
        scope: scopeToLoad(needNow.current, current.current?.scope, refused.current),
        abort: () => controller.abort(),
        promise: undefined as never,
      };
      const superseded = () => inFlight.current !== flight;
      /** A carga do recorte pedido; se o servidor recusar a obra, a completa no lugar (e a obra fica
       * marcada, para as próximas cargas já pedirem a completa). A tela mostra então "Obra não
       * encontrada", como antes, em vez de um erro de carga. */
      const fetchScoped = async () => {
        try {
          return await fetchPlanning(flight.scope, tagged.current, controller.signal);
        } catch (cause) {
          if (!(cause instanceof WorkRefused) || flight.scope === 'all') throw cause;
          refused.current.add(flight.scope.workId);
          flight.scope = 'all';
          return fetchPlanning('all', tagged.current, controller.signal);
        }
      };
      inFlight.current = flight;
      flight.promise = (known === undefined ? fetchVersion(controller.signal) : Promise.resolve(known))
        .then(async fetched => ({ fetched, ...(await fetchScoped()) }))
        .then(({ fetched, text, etag }) => {
          // Resposta atrasada: a carga foi substituída, ou o que ela traz não serve à tela de agora (a
          // resposta da obra A com a tela já na obra B). Nada é aplicado.
          if (superseded() || !serves(flight.scope, needNow.current)) throw SUPERSEDED;
          tagged.current = etag ? { text, etag } : undefined;
          // Quem adiou a recarga já tinha esperado a carga que corria quando o comando respondeu (`execute`);
          // toda carga que termina depois disso começou depois daquela gravação e já traz o que a recarga
          // adiada buscaria.
          if (deferred.current) {
            window.clearTimeout(deferred.current.timer);
            deferred.current = undefined;
          }
          latest.current = Date.now();
          // Registrada mesmo com resposta igual: a próxima conferência compara com ela.
          version.current = fetched;
          if (text === lastText.current && current.current) {
            if (staleNow.current) {
              staleNow.current = false;
              setStale(false);
            }
            return current.current;
          }
          const result: Scoped = { ...parsePlanning(text), scope: flight.scope };
          lastText.current = text;
          current.current = result;
          staleNow.current = false;
          setLoaded(result);
          setError('');
          setStale(false);
          setUpdatedAt(Date.now());
          return result;
        })
        .catch(cause => {
          // Carga substituída (cancelada ou atrasada): não é falha de conexão; quem a esperava segue adiante.
          if (cause === SUPERSEDED || superseded()) throw cause;
          // Com dados na tela, a falha só marca que eles podem estar velhos; sem dados, é erro.
          // O aviso diz de quando são os dados: a hora da última resposta boa, mesmo que ela tenha
          // sido igual à anterior e não tenha mudado estado nenhum.
          staleNow.current = true;
          setStale(true);
          setUpdatedAt(latest.current);
          if (!silent) setError(cause instanceof Error ? cause.message : 'Falha ao carregar o planejamento.');
          throw cause;
        })
        .finally(() => {
          // Uma carga substituída não desfaz o que é da carga que entrou no lugar dela.
          if (superseded()) return;
          inFlight.current = undefined;
          setRefreshing(current => (current ? false : current));
        });
    }
    return inFlight.current.promise;
  }, []);

  /** Recarga automática: confere a versão e só baixa o planejamento se ela mudou. Versão igual
   * confirma os dados na tela: conta como resposta boa (para a janela do foco e para a hora que o
   * aviso de conexão mostra) e desfaz o aviso de desatualizado. Conferência falha cai na carga
   * completa, que é quem sabe marcar desatualizado e restabelecer a versão conhecida. */
  const check = useCallback(() => {
    // Uma carga em andamento já traz os dados e a versão mais novos.
    if (inFlight.current || checking.current) return;
    checking.current = fetchVersion()
      .then(fetched => {
        // Um comando ou uma carga começaram enquanto a conferência corria: a recarga deles basta.
        if (mutating.current || inFlight.current) return;
        if (shouldReload(version.current, fetched)) {
          load(true, fetched).catch(() => {});
          return;
        }
        latest.current = Date.now();
        if (staleNow.current) {
          staleNow.current = false;
          setStale(false);
        }
      })
      .finally(() => {
        checking.current = undefined;
      });
  }, [load]);

  // Abertura e troca de recorte (23/12/2026). Na abertura não há nada em memória nem voando, e a decisão é
  // a carga normal da tela, no recorte do endereço. Quando o endereço passa a pedir outra carga
  // (`planNeedChange`, função pura com teste):
  // - o que está em memória e não serve à tela nova sai, e fica a base tirada dele (obras, usuários e
  //   equipes são os mesmos em todo recorte), para o cabeçalho e o menu não piscarem. A tela volta ao
  //   estado de "ainda não carregou", com tudo o que ele já significava: versão conhecida indefinida, então
  //   nenhum comando é projetado nem dado como "o único desde a carga", e toda conferência recarrega. Voltar
  //   à mesma obra depois disso carrega de novo; nunca se mostra o que ficou para trás como se fosse atual.
  //   A última resposta e o ETag dela (`tagged`) ficam: se o corpo pedido a seguir for igual, vem 304.
  // - a carga que voava para outro recorte é substituída, e sai uma no recorte novo: silenciosa se o que
  //   está em memória continua servindo (a completa serve qualquer obra), com o carregamento normal se não.
  // A recarga adiada pendente não é mexida: quando vencer, recarrega no recorte da tela daquele momento, e
  // qualquer carga boa antes disso a cancela, como sempre.
  useEffect(() => {
    needNow.current = need;
    const memory = current.current;
    const decision = planNeedChange({ need, memory: memory?.scope, flying: inFlight.current?.scope, refused: refused.current });
    if (decision.drop && memory) {
      setBase({ planning: lightPlanning(memory.planning), actorId: memory.actorId, at: latest.current || Date.now() });
      current.current = undefined;
      version.current = undefined;
      lastText.current = '';
      setLoaded(undefined);
    }
    if (decision.supersede && inFlight.current) {
      const flight = inFlight.current;
      inFlight.current = undefined;
      flight.abort();
      setRefreshing(current => (current ? false : current));
    }
    if (decision.load === 'no') return;
    // Um erro de carga de outro recorte não fica na tela nova: ela mostra o carregamento.
    if (decision.load === 'loud') setError('');
    load(decision.load === 'silent').catch(() => {});
  }, [need, load]);

  /** A base foi pedida: o modo estrito do React roda o efeito de montagem duas vezes no desenvolvimento. */
  const baseRequested = useRef(false);
  useEffect(() => {
    // A base sai junto com a carga completa e chega muito antes dela (obras, usuários e equipes contra
    // megabytes): quem usa `usePlanningBase` abre com ela. Se a completa chegar primeiro, a base não é
    // nem guardada; se a base falhar, nada aparece na tela e `usePlanningBase` espera a completa.
    if (baseRequested.current) return;
    baseRequested.current = true;
    fetchBase()
      .then(result => {
        if (!current.current) setBase({ ...result, at: Date.now() });
      })
      .catch(() => {});
  }, []);

  /** Recarga adiada (22/12/2026): o comando já está projetado na tela, mas a versão gravada não é a
   * conhecida + 1 (alguém gravou no meio, em qualquer obra). Em vez de baixar o planejamento inteiro a
   * cada apontamento, a recarga espera a pessoa parar: `DEFERRED_RELOAD_AFTER` depois do último comando,
   * no máximo `DEFERRED_RELOAD_MAX` desde o primeiro adiado, e nunca com gravação em curso. */
  const deferReload = useCallback(
    (first: number, last: number) => {
      // Cada tentativa refaz a conta com a hora e as gravações daquele instante, e rearma se ainda não dá.
      function attempt() {
        if (deferred.current) window.clearTimeout(deferred.current.timer);
        const wait = deferredReloadDelay({ firstDeferredAt: first, lastCommandAt: last, now: Date.now(), writing: mutating.current > 0 });
        if (wait === 0) {
          deferred.current = undefined;
          load(true).catch(() => {});
          return;
        }
        deferred.current = { first, timer: window.setTimeout(attempt, wait) };
      }
      attempt();
    },
    [load],
  );
  useEffect(
    () => () => {
      if (deferred.current) window.clearTimeout(deferred.current.timer);
      deferred.current = undefined;
    },
    [],
  );

  // Volta para a aba: se a última resposta boa tem mais de meio minuto, confere a versão em silêncio.
  // Nada disso acontece no meio de um comando, para a resposta dele não competir com a recarga.
  useEffect(() => {
    const maybe = () => {
      if (document.visibilityState === 'visible' && !mutating.current && Date.now() - latest.current > FOCUS_AFTER) check();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !mutating.current) check();
    }, EVERY);
    window.addEventListener('focus', maybe);
    document.addEventListener('visibilitychange', maybe);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', maybe);
      document.removeEventListener('visibilitychange', maybe);
    };
  }, [check]);

  // Pedido explícito (botão do aviso de conexão, telas que gravam fora dos comandos): carga completa,
  // sem conferir a versão, porque quem pede sabe que há algo novo ou quer a base refeita.
  const refresh = useCallback(async () => {
    await load(true).catch(() => {});
  }, [load]);
  const retry = useCallback(() => {
    setError('');
    load(false).catch(() => {});
  }, [load]);
  const execute = useCallback(
    async (command: Command) => {
      mutating.current += 1;
      // Curto prazo: a tela mostra o comando projetado sobre os dados carregados, em vez de esperar os
      // 3 MB da recarga (a equipe de obra sentia a planilha lenta, 10/10/2026). A recarga confirma em
      // segundo plano; `lastText` é zerado para a resposta dela, mesmo igual à última, substituir a
      // projeção pelo que o servidor gravou. A projeção é idempotente: se a recarga já trouxe a linha,
      // não cria outra.
      const project = (id: string) => {
        if (!current.current) return false;
        const planning = applyCommandLocally(current.current.planning, command, id, current.current.actorId, new Date().toISOString());
        if (!planning) return false;
        // O recorte de que a carga veio continua valendo: a projeção não muda o que a carga cobre.
        current.current = { ...current.current, planning };
        lastText.current = '';
        setLoaded(current.current);
        return true;
      };
      // Quem muda linha existente é projetado ANTES da ida ao servidor (26/10/2026): o Status, a causa e a
      // justificativa aparecem na célula no mesmo instante do clique, como numa planilha, e a gravação
      // segue por trás. Na obra, cada apontamento esperava a resposta inteira (~4 s) com a linha travada.
      // Se o servidor recusar ou a rede cair, a recarga devolve a linha ao que o banco tem.
      const early = projectsBeforeServer(command) && project('');
      try {
        const res = await fetch('/api/planning/commands', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(command),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Falha ao aplicar o comando.');
        const id = body.id as string;
        const projected = early || project(id);
        // Uma recarga que saiu antes da gravação (timer, volta à aba) ainda traz o estado antigo, e
        // `load` entregaria essa mesma promessa: espera-se ela acabar e pede-se outra, já com o comando.
        // A resposta dela substitui a projeção, por isso o comando é projetado de novo por cima.
        if (inFlight.current) {
          await inFlight.current.promise.catch(() => {});
          if (projected) project(early ? '' : id);
        }
        // Projeção confirmada pela versão: a resposta diz a versão gravada e, se ela é a conhecida + 1,
        // a única gravação desde a última carga foi esta. A projeção já é o que o banco tem; a versão
        // conhecida passa a ser a nova e nada é baixado (antes, cada clique baixava os 3,9 MB e
        // redesenhava a planilha inteira; a tela travava meio segundo a cada apontamento, 12/10/2026).
        if (projected && confirmsOwnWrite(version.current, body.version)) {
          version.current = body.version as number;
          latest.current = Date.now();
          return id;
        }
        // Projetado, mas a versão gravada não é a conhecida + 1: alguém gravou no meio. A tela já mostra
        // o comando, então a recarga fica adiada (`deferReload`) em vez de baixar tudo a cada clique; quem
        // chamou nem espera: a fila da planilha libera a próxima gravação na hora. A versão conhecida NÃO
        // avança: os dados na tela continuam sendo os da última carga mais as projeções, e assim a
        // conferência normal (volta à aba, 5 min) também recarrega, e nenhum comando seguinte é dado como
        // "o único desde a carga" por engano.
        if (projected) {
          const now = Date.now();
          deferReload(deferred.current?.first ?? now, now);
          return id;
        }
        // Salvamento do cronograma do médio prazo (22/12/2026): não é projetado aqui, mas a resposta traz
        // o plano como ficou no banco (`patch`), relido depois da gravação, e ele é encaixado no que está
        // na tela em vez de se baixar o planejamento inteiro a cada pausa de 1,2 s. O retalho só vale
        // quando a versão lida com ele é a que este comando gravou (nada entrou entre a gravação e a
        // releitura). Sem retalho (servidor de antes desta mudança, releitura que falhou, outra gravação
        // no meio, plano fora do que a tela tem), segue a recarga completa logo abaixo, como sempre foi.
        // Com o aviso de conexão na tela também: a recarga completa é quem o desfaz.
        const patch = readPlanSavePatch(body.patch);
        if (patch && patch.version === body.version && current.current && !staleNow.current) {
          // Uma carga completa que começou depois desta gravação já chegou (a espera acima, a recarga de
          // outro comando): a versão dela é lida antes dos dados, então eles já trazem este salvamento, e
          // talvez o de outra pessoa por cima. O retalho é mais velho que a tela e não entra.
          if (version.current !== undefined && version.current >= patch.version) return id;
          const planning = applyPlanSavePatch(current.current.planning, patch);
          if (planning) {
            current.current = { ...current.current, planning };
            // Como na projeção: a próxima carga, mesmo igual à última resposta, substitui o que está aqui.
            lastText.current = '';
            setLoaded(current.current);
            // A mesma regra dos comandos projetados. Conhecida + 1: a única gravação desde a última carga
            // foi esta, e a tela com o retalho é o que o banco tem; nada é baixado.
            if (confirmsOwnWrite(version.current, body.version)) {
              version.current = body.version as number;
              latest.current = Date.now();
              return id;
            }
            // Alguém gravou no meio (em qualquer obra): o plano na tela já é o do banco, e o resto chega
            // pela recarga adiada. A versão conhecida não avança.
            const now = Date.now();
            deferReload(deferred.current?.first ?? now, now);
            return id;
          }
        }
        // Sem projeção, a tela só mostra o comando depois da recarga: ela sai na hora e quem chamou a
        // espera. O comando já foi gravado: se a recarga falhar, a tela fica marcada como desatualizada,
        // mas quem chamou recebe o id e não vê um erro de algo que deu certo. A recarga é completa de
        // propósito (o comando subiu a versão) e registra a versão nova como a conhecida.
        await load(true).catch(() => {});
        return id;
      } catch (cause) {
        // A projeção adiantada já está na tela e o banco não a tem: a recarga é quem desfaz.
        if (early) load(true).catch(() => {});
        throw cause;
      } finally {
        mutating.current -= 1;
      }
    },
    [load, deferReload],
  );

  // O que as telas veem (23/12/2026): o que está em memória só é entregue se serve ao endereço de AGORA
  // (`serves`), conferido a cada desenho. No desenho em que o endereço muda, antes de o efeito de troca
  // rodar, a memória ainda guarda a carga da tela anterior: a tela nova já recebe "carregando", nunca os
  // dados da obra A com a tela na obra B, nem a fatia de uma obra numa tela de carteira.
  const shown = loaded && serves(loaded.scope, need) ? loaded : undefined;
  const value = useMemo<PlanningState>(() => {
    if (shown)
      return {
        state: 'ready',
        planning: shown.planning,
        actorId: shown.actorId,
        execute,
        refresh,
        refreshing,
        updatedAt,
        stale,
        scope: shown.scope,
      };
    if (error) return { state: 'error', message: error, retry };
    return { state: 'loading' };
  }, [shown, error, execute, refresh, refreshing, updatedAt, stale, retry]);
  /** A base daquele mesmo desenho de troca de endereço, tirada da carga que deixou de servir: sem ela o
   * cabeçalho e o menu piscariam até o efeito guardar a base no estado. */
  const leftover = useMemo(
    () => (loaded && !shown ? { planning: lightPlanning(loaded.planning), actorId: loaded.actorId } : undefined),
    [loaded, shown],
  );
  // A base só aparece enquanto a carga da tela não chegou; depois dela, `usePlanningBase` entrega o
  // mesmo objeto de `usePlanning` (e segue as recargas e projeções dele). Com a base na tela e a
  // carga em erro, a base continua valendo, marcada como desatualizada (`stale`), em vez do erro.
  const baseValue = useMemo<PlanningState>(() => {
    if (shown) return value;
    const light = leftover ? { ...leftover, at: updatedAt } : base;
    if (!light) return value;
    return {
      state: 'ready',
      planning: light.planning,
      actorId: light.actorId,
      execute,
      refresh,
      refreshing,
      updatedAt: light.at,
      stale,
      scope: 'base',
    };
  }, [value, shown, leftover, base, execute, refresh, refreshing, updatedAt, stale]);
  return (
    <DeveloperContext.Provider value={developer}>
      <ModulesContext.Provider value={modules}>
        <Context.Provider value={value}>
          <BaseContext.Provider value={baseValue}>{children}</BaseContext.Provider>
        </Context.Provider>
      </ModulesContext.Provider>
    </DeveloperContext.Provider>
  );
}
export function usePlanning() {
  return useContext(Context);
}
/** O planejamento só com obras, usuários e equipes (`planning.data.works`, `.users`, `.teams`), para as
 * telas que não leem mais que isso (22/12/2026): fica pronto assim que a base OU a carga completa
 * chegar, o que vier primeiro, e passa a ser o mesmo valor de `usePlanning()` quando a completa chega.
 * Mesmo contrato de `usePlanning()`. Enquanto só a base chegou, as demais coleções (`wagons`,
 * `commitments`, `plans`…) vêm VAZIAS, e vazio aqui não quer dizer "não existe": tela que leia
 * qualquer uma delas deve usar `usePlanning()`. Nesse intervalo um comando não é projetado na tela
 * (a projeção é sobre a carga completa): `execute` espera a completa e só então devolve o id. Se a
 * base falhar, nada muda na tela: o estado é o de `usePlanning()`. */
export function usePlanningBase() {
  return useContext(BaseContext);
}
export function useDeveloper() {
  return useContext(DeveloperContext);
}
export function useModules() {
  return useContext(ModulesContext);
}
