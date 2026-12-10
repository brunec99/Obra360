import { matchFvsWork, type FvsWorkKey } from '../../../domain/fvs';
import { toPortalWorker, type PortalRead, type SstWorkerRow } from '../../../domain/presence';
import { companyForHub, type ContractorLink } from '../../../domain/hub-contractors';
import { FvsError, fvsCall, fvsTokenFromEnv, fvsWorksList, type FvsFetch } from './client';

/** Os funcionários do portal de documentação (app SST do Hub de Engenharia) alocados numa obra, para a lista de presença
 * (03/12/2026). Lidos pela mesma consulta só de leitura da FVS (`fvs-consulta-obra360`), com a mesma chave do servidor,
 * na consulta `sst_colaboradores_obra` pedida ao Thiago (AIRON Labs) em 03/12/2026: uma linha por funcionário, sem
 * CPF. Até ele abrir a consulta, a resposta é `consulta_invalida` e a tela avisa que só o avulso funciona.
 *
 * Cache de 2 minutos por obra (a tela relê a cada troca de dia e turno); a cópia da lista pede `fresh`, que lê de novo
 * (a mensagem diz a hora da leitura). Falha nunca vira exceção: volta `unavailable` com o motivo em português, e
 * nenhum nome vai a log. */

export const SST_WORKERS_CONSULTA = 'sst_colaboradores_obra';
const TTL_MS = 2 * 60_000;
const cache = new Map<string, { at: number; value: Promise<{ rows: SstWorkerRow[]; at: string }> }>();

/** Só para os testes. */
export function resetSstWorkersCache() {
  cache.clear();
}

export const PORTAL_MESSAGES = {
  unconfigured: 'A leitura do portal de documentação não está configurada neste servidor (falta a chave da consulta do Hub).',
  unmatched: 'Esta obra não foi encontrada no portal de documentação.',
  pending:
    'O portal de documentação ainda não libera a lista por funcionário (consulta pedida ao Thiago em 03/12/2026). Por enquanto, monte a lista pelo avulso: todos entram como sem cadastro.',
} as const;

export interface SstWorkersOptions {
  fresh?: boolean;
  /** Empresas da obra ligadas ao Hub (`work_contractors`, 10/12/2026): o funcionário cai na empresa ligada ao
   * `empreiteiro_id` antes de se tentar o nome. */
  links?: readonly ContractorLink[];
  token?: string | null;
  fetcher?: FvsFetch;
}

export async function readPortalWorkers(
  work: FvsWorkKey,
  registeredCompanies: readonly string[],
  options: SstWorkersOptions = {},
): Promise<PortalRead> {
  const token = options.token === undefined ? fvsTokenFromEnv() : options.token;
  if (!token) return { status: 'unavailable', message: PORTAL_MESSAGES.unconfigured };
  const fetcher: FvsFetch = options.fetcher ?? ((url, init) => fetch(url, init));
  try {
    const target = matchFvsWork(work, await fvsWorksList(token, fetcher));
    if (!target) return { status: 'unavailable', message: PORTAL_MESSAGES.unmatched };
    const hit = cache.get(target.id);
    let pending: Promise<{ rows: SstWorkerRow[]; at: string }>;
    if (!options.fresh && hit && Date.now() - hit.at < TTL_MS) pending = hit.value;
    else {
      pending = fvsCall<SstWorkerRow>(token, { consulta: SST_WORKERS_CONSULTA, obra_id: target.id }, fetcher);
      const entry = { at: Date.now(), value: pending };
      cache.set(target.id, entry);
      // Falha não fica guardada.
      pending.catch(() => {
        if (cache.get(target.id) === entry) cache.delete(target.id);
      });
    }
    const { rows, at } = await pending;
    const workers = rows
      .filter(row => row && typeof row.colaborador_id === 'string' && typeof row.nome === 'string')
      .map(row => {
        const worker = toPortalWorker(row, registeredCompanies);
        const linked = options.links?.length
          ? companyForHub(row.empreiteiro_id, row.razao_social, options.links, registeredCompanies)
          : null;
        return linked?.via === 'portal' ? { ...worker, company: linked.company } : worker;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    return { status: 'ok', readAt: at, workers };
  } catch (cause) {
    if (cause instanceof FvsError) {
      if (cause.status === 400 && /consulta inválida/.test(cause.message))
        return { status: 'unavailable', message: PORTAL_MESSAGES.pending };
      return { status: 'unavailable', message: `Não foi possível ler o portal de documentação: ${cause.message}.` };
    }
    throw cause;
  }
}
