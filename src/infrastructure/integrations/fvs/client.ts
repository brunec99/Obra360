import {
  matchFvsWork,
  type FvsAudit,
  type FvsLocal,
  type FvsMonth,
  type FvsNc,
  type FvsPanel,
  type FvsRead,
  type FvsRelease,
  type FvsRequest,
  type FvsSheet,
  type FvsWork,
  type FvsWorkKey,
} from '../../../domain/fvs';

/** Leitura da FVS (01/12/2026), o sistema de Fichas de Verificação de Serviço do Thiago (AIRON Labs), pela consulta
 * só de leitura `fvs-consulta-obra360` que ele publicou para o Obra 360. Usada só no servidor, pela Claudia geral.
 *
 * A chave (`FVS_OBRA360_TOKEN`) dá leitura de TODAS as obras da FVS: fica só na variável de ambiente do servidor,
 * nunca no navegador, no repositório nem em registro. O recorte por pessoa é do Obra 360: o carregador da Claudia
 * só chama esta leitura para obras que a pessoa pode abrir, e a obra da FVS é achada a partir da obra do Obra 360
 * (`matchFvsWork`), nunca escolhida pelo modelo.
 *
 * Toda chamada é `POST` com `{consulta, obra_id, …}`. A lista de obras fica 10 minutos na memória do processo; o
 * resto, só durante a pergunta (`createFvsReader`, um por requisição), para duas ferramentas da mesma volta não
 * lerem duas vezes. Falha da FVS não vira exceção: volta como `{ status: 'error' }` com o motivo em português. */

/** Endereço da consulta. Não é segredo; só a chave é. */
export const FVS_CONSULTA_URL = 'https://lqqlcoxxdkjkxtocygrf.supabase.co/functions/v1/fvs-consulta-obra360';
const TIMEOUT_MS = 25_000;
const WORKS_TTL_MS = 10 * 60_000;

export const fvsTokenFromEnv = (env: Record<string, string | undefined> = process.env) => (env.FVS_OBRA360_TOKEN ?? '').trim() || null;

/** Os erros documentados pela FVS, em português, para a Claudia repassar. */
const ERROR_TEXT: Record<string, string> = {
  nao_autorizado: 'a chave de acesso foi recusada (peça ao Thiago para conferir a chave no servidor)',
  config_ausente: 'a consulta está desligada do lado da FVS',
  muitas_linhas: 'resposta grande demais (mais de 20.000 linhas); diminua o período',
  periodo_invalido: 'período inválido',
  recorte_invalido: 'recorte inválido',
  obra_id_invalido: 'obra inválida',
  consulta_invalida: 'consulta inválida',
  corpo_invalido: 'pedido mal formado',
  corpo_grande: 'pedido grande demais',
  erro_interno: 'erro interno da FVS',
};

export class FvsError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

interface FvsResponse<T> {
  gerado_em?: string;
  linhas?: T[];
  error?: string;
  correlation_id?: string;
}

export type FvsFetch = (url: string, init: RequestInit) => Promise<Response>;

async function call<T>(token: string, body: Record<string, unknown>, fetcher: FvsFetch): Promise<{ rows: T[]; at: string }> {
  let response: Response;
  try {
    response = await fetcher(FVS_CONSULTA_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (cause) {
    const timeout = cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError');
    throw new FvsError(timeout ? 'a FVS demorou demais para responder' : 'não foi possível falar com a FVS', 0);
  }
  let parsed: FvsResponse<T> | null = null;
  try {
    parsed = (await response.json()) as FvsResponse<T>;
  } catch {
    parsed = null;
  }
  if (!response.ok || !parsed || !Array.isArray(parsed.linhas)) {
    const code = parsed?.error ?? '';
    const text = ERROR_TEXT[code] ?? `resposta inesperada (HTTP ${response.status})`;
    throw new FvsError(`${text}${parsed?.correlation_id ? ` [código ${parsed.correlation_id}]` : ''}`, response.status);
  }
  return { rows: parsed.linhas, at: parsed.gerado_em ?? new Date().toISOString() };
}

let worksCache: { at: number; token: string; value: Promise<FvsWork[]> } | null = null;
function fvsWorks(token: string, fetcher: FvsFetch): Promise<FvsWork[]> {
  if (worksCache && worksCache.token === token && Date.now() - worksCache.at < WORKS_TTL_MS) return worksCache.value;
  const value = call<FvsWork>(token, { consulta: 'obras' }, fetcher).then(r => r.rows);
  worksCache = { at: Date.now(), token, value };
  // Falha não fica guardada.
  value.catch(() => {
    if (worksCache?.value === value) worksCache = null;
  });
  return value;
}
/** Só para os testes. */
export function resetFvsWorksCache() {
  worksCache = null;
}

export interface FvsReaderOptions {
  token?: string | null;
  fetcher?: FvsFetch;
}

/** Um leitor por requisição. `read` recebe a obra do Obra 360 (nome, sigla e o empreendimento do Sienge) e o que a
 * ferramenta pediu, e devolve só o que o foco precisa. */
export function createFvsReader(options: FvsReaderOptions = {}) {
  const token = options.token === undefined ? fvsTokenFromEnv() : options.token;
  const fetcher: FvsFetch = options.fetcher ?? ((url, init) => fetch(url, init));
  const memo = new Map<string, Promise<{ rows: unknown[]; at: string }>>();
  const query = <T>(body: Record<string, unknown>) => {
    const key = JSON.stringify(body);
    let pending = memo.get(key);
    if (!pending) {
      pending = call<unknown>(token!, body, fetcher);
      memo.set(key, pending);
      pending.catch(() => memo.delete(key));
    }
    return pending as Promise<{ rows: T[]; at: string }>;
  };

  return async function read(work: FvsWorkKey, request: FvsRequest): Promise<FvsRead> {
    if (!token) return { status: 'unconfigured' };
    try {
      const target = matchFvsWork(work, await fvsWorks(token, fetcher));
      if (!target) return { status: 'unmatched' };
      const obra = { obra_id: target.id };
      const period = request.de && request.ate ? { de: request.de, ate: request.ate } : {};
      const times: string[] = [];
      const take = async <T>(body: Record<string, unknown>) => {
        const result = await query<T>(body);
        times.push(result.at);
        return result.rows;
      };
      const sheets = () => take<FvsSheet>({ consulta: 'fichas', ...obra, recorte: 'fvs_abertas', ...period });
      // Todas as fichas, sem período: dão nome aos empreiteiros e serviços das NCs (a NC de novembro pode ser de uma ficha de outubro).
      const allSheets = () => take<FvsSheet>({ consulta: 'fichas', ...obra, recorte: 'fvs_abertas' });
      const locals = () => take<FvsLocal>({ consulta: 'locais', ...obra });
      const out: Omit<Extract<FvsRead, { status: 'ok' }>, 'status' | 'work' | 'request' | 'readAt'> = {};
      switch (request.foco) {
        case 'resumo': {
          const [painel, pqt, fichas] = await Promise.all([
            take<FvsPanel>({ consulta: 'painel', ...obra, ...period }),
            take<FvsAudit>({ consulta: 'pqt', ...obra }),
            // As fichas só servem para dar nome aos empreiteiros das NCs em aberto; "todas" as obras não precisam.
            request.light ? Promise.resolve(undefined) : allSheets(),
          ]);
          Object.assign(out, { painel: painel[0], pqt, ...(fichas ? { fichas } : {}) });
          break;
        }
        case 'fichas': {
          const [fichas, locais] = await Promise.all([sheets(), locals()]);
          Object.assign(out, { fichas, locais });
          break;
        }
        case 'ncs': {
          const [ncs, fichas, locais] = await Promise.all([take<FvsNc>({ consulta: 'ncs', ...obra, ...period }), allSheets(), locals()]);
          Object.assign(out, { ncs, fichas, locais });
          break;
        }
        case 'liberacoes': {
          const [liberacoes, locais] = await Promise.all([take<FvsRelease>({ consulta: 'liberacoes', ...obra }), locals()]);
          Object.assign(out, { liberacoes, locais });
          break;
        }
        case 'evolucao':
          out.evolucao = await take<FvsMonth>({ consulta: 'evolucao', ...obra, de: request.de, ate: request.ate });
          break;
        case 'pqt':
          out.pqt = await take<FvsAudit>({ consulta: 'pqt', ...obra });
          break;
      }
      const readAt = times.sort().at(-1) ?? new Date().toISOString();
      return { status: 'ok', work: target, request, readAt, ...out };
    } catch (cause) {
      if (cause instanceof FvsError) return { status: 'error', message: cause.message };
      throw cause;
    }
  };
}

/** Para as outras leituras do Hub pela mesma consulta (03/12/2026: lista de presença, `sst-workers.ts`): a chamada com
 * os mesmos erros em português e a lista de obras com o mesmo cache. */
export const fvsCall = call;
export const fvsWorksList = fvsWorks;
