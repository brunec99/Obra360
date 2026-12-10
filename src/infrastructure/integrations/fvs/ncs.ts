import type { FvsWorkKey } from '../../../domain/fvs';
import { FVS_NCS_MESSAGES, fvsNcItems, type FvsNcsResponse } from '../../../domain/fvs-ncs';
import { createFvsReader, type FvsFetch } from './client';

/** As NCs da FVS de uma obra para o painel "NCs da FVS" do curto prazo (09/12/2026, etapa 1). Lê pela mesma consulta
 * só de leitura da FVS (`fvs-consulta-obra360`, chave só no servidor) com o foco `ncs` do leitor da Claudia: NCs,
 * fichas (dão nome aos empreiteiros) e locais (dão o caminho "PAV 05 › AP 503"). Sem período, a consulta traz todas
 * as NCs registradas até hoje, o que serve para as duas coisas que o painel precisa: as abertas, para programar, e
 * as encerradas, para marcar na linha ligada "NC resolvida na FVS".
 *
 * Cache de 2 minutos por obra: a planilha relê quando abre o painel e a cada troca de semana; o botão "Reler" pede
 * `fresh`. Falha (chave ausente, obra sem correspondente, erro da FVS) nunca vira exceção nem fica guardada: volta
 * `available: false` com o motivo em português. */

const TTL_MS = 2 * 60_000;
const cache = new Map<string, { at: number; value: Promise<FvsNcsResponse> }>();

/** Só para os testes. */
export function resetFvsNcsCache() {
  cache.clear();
}

export interface FvsNcsOptions {
  fresh?: boolean;
  token?: string | null;
  fetcher?: FvsFetch;
}

const cacheKey = (work: FvsWorkKey) => `${work.code}|${work.name}|${work.siengeBuildingId ?? ''}`;

export async function readFvsNcs(work: FvsWorkKey, options: FvsNcsOptions = {}): Promise<FvsNcsResponse> {
  const key = cacheKey(work);
  const hit = cache.get(key);
  if (!options.fresh && hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const pending = load(work, options);
  const entry = { at: Date.now(), value: pending };
  cache.set(key, entry);
  const forget = () => {
    if (cache.get(key) === entry) cache.delete(key);
  };
  pending.then(result => {
    if (!result.available) forget();
  }, forget);
  return pending;
}

async function load(work: FvsWorkKey, options: FvsNcsOptions): Promise<FvsNcsResponse> {
  const read = await createFvsReader({ token: options.token, fetcher: options.fetcher })(work, { foco: 'ncs' });
  switch (read.status) {
    case 'unconfigured':
      return { available: false, reason: 'unconfigured', message: FVS_NCS_MESSAGES.unconfigured };
    case 'unmatched':
      return { available: false, reason: 'unmatched', message: FVS_NCS_MESSAGES.unmatched };
    case 'error':
      return { available: false, reason: 'error', message: `Não foi possível ler a FVS: ${read.message}.` };
  }
  const { open, closed } = fvsNcItems(read);
  // As ligações ao Hub moram no banco do Obra 360 e entram na rota, fora do cache.
  return { available: true, readAt: read.readAt, fvsWork: read.work.nome, open, closed, links: [] };
}
