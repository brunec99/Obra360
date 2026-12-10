import { matchFvsWork, type FvsWorkKey } from '../../../domain/fvs';
import { cnpjDigits, WORK_CONTRACTORS_MESSAGES, type HubContractor, type HubContractorsRead } from '../../../domain/hub-contractors';
import type { SstWorkerRow } from '../../../domain/presence';
import { FvsError, fvsCall, fvsTokenFromEnv, fvsWorksList, type FvsFetch } from './client';
import { SST_WORKERS_CONSULTA } from './sst-workers';

/** Os empreiteiros de uma obra no cadastro único do Hub de Engenharia (10/12/2026, etapa 2), para a ligação em
 * Configurações da obra. Lidos pela mesma consulta só de leitura da FVS (`fvs-consulta-obra360`, chave só no
 * servidor), em duas consultas juntadas pelo id do Hub:
 *
 * - `empreiteiros` (aberta pelo Thiago em 10/12/2026): os empreiteiros da obra com as NCs abertas de cada um;
 * - `sst_empresas` (portal do SST): obra × empreiteiro com razão social, CNPJ, colaboradores ativos e, desde
 *   10/12/2026, o id do Hub;
 * - `sst_colaboradores_obra` (a da lista de presença, formato conferido em produção desde 03/12/2026): um funcionário
 *   por linha com `empreiteiro_id` (o id do Hub), `razao_social` e `cnpj`. É a fonte segura enquanto o manual das
 *   outras duas não chega: dá nome, CNPJ e a contagem de colaboradores de todo empreiteiro com gente na obra.
 *
 * ATENÇÃO (10/12/2026): os nomes dos campos abaixo seguem o pedido feito ao Thiago em 09/12 e a descrição do e-mail
 * dele de 10/12; o manual atualizado (`docs/integracao/FVS-CONSULTA-OBRA360.md`, no repositório dele) foi pedido e
 * ainda não chegou, e a chave desta máquina responde 401. `toHubRow` aceita as grafias prováveis e precisa ser
 * conferido contra o manual antes da publicação.
 *
 * Cache de 10 minutos por obra; `fresh` relê. Uma das duas consultas falhar não derruba a outra; as duas falharem
 * volta `unavailable` com o motivo em português. Nenhum nome vai a log. */

const TTL_MS = 10 * 60_000;
const cache = new Map<string, { at: number; value: Promise<HubContractorsRead> }>();

/** Só para os testes. */
export function resetHubContractorsCache() {
  cache.clear();
}

export interface HubContractorsOptions {
  fresh?: boolean;
  token?: string | null;
  fetcher?: FvsFetch;
}

type Raw = Record<string, unknown>;
const str = (value: unknown) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : typeof value === 'number' ? String(value) : '';
const num = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value)
    ? value
    : typeof value === 'string' && value.trim() && Number.isFinite(Number(value))
      ? Number(value)
      : null;
const first = (row: Raw, keys: readonly string[]) => keys.map(k => row[k]).find(v => v !== undefined && v !== null && v !== '');

/** Uma linha de qualquer das duas consultas no formato comum. Grafias aceitas: ver o aviso no topo do arquivo. */
export function toHubRow(row: Raw): HubContractor | null {
  const hubId = str(first(row, ['empreiteiro_hub_id', 'hub_id', 'empreiteiro_id', 'id']));
  const name = str(first(row, ['razao_social', 'empreiteiro_nome', 'nome', 'nome_fantasia']));
  if (!hubId || !name) return null;
  return {
    hubId,
    name,
    cnpj: cnpjDigits(first(row, ['cnpj', 'empreiteiro_cnpj'])),
    openNcs: num(first(row, ['ncs_abertas', 'nc_abertas', 'qtd_ncs_abertas'])),
    activeWorkers: num(first(row, ['colaboradores_ativos', 'qtd_colaboradores_ativos', 'colaboradores'])),
  };
}

/** Junta as duas listas pelo id do Hub: o nome e o CNPJ do primeiro que tiver, as contagens de cada consulta. */
export function mergeHubRows(fromFvs: readonly HubContractor[], fromSst: readonly HubContractor[]): HubContractor[] {
  const byId = new Map<string, HubContractor>();
  for (const row of [...fromFvs, ...fromSst]) {
    const current = byId.get(row.hubId);
    if (!current) {
      byId.set(row.hubId, { ...row });
      continue;
    }
    current.name ||= row.name;
    current.cnpj ??= row.cnpj;
    current.openNcs ??= row.openNcs;
    current.activeWorkers ??= row.activeWorkers;
  }
  const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  return [...byId.values()].sort((a, b) => collator.compare(a.name, b.name));
}

/** Os empreiteiros com funcionário no portal da obra, um por `empreiteiro_id`, com a contagem de funcionários. */
export function hubRowsFromWorkers(rows: readonly SstWorkerRow[]): HubContractor[] {
  const byId = new Map<string, HubContractor>();
  for (const row of rows) {
    const hubId = str(row?.empreiteiro_id);
    const name = str(row?.razao_social);
    if (!hubId || !name) continue;
    const current = byId.get(hubId);
    if (current) {
      current.activeWorkers = (current.activeWorkers ?? 0) + 1;
      current.cnpj ??= cnpjDigits(row.cnpj);
    } else byId.set(hubId, { hubId, name, cnpj: cnpjDigits(row.cnpj), openNcs: null, activeWorkers: 1 });
  }
  return [...byId.values()];
}

export async function readHubContractors(work: FvsWorkKey, options: HubContractorsOptions = {}): Promise<HubContractorsRead> {
  const token = options.token === undefined ? fvsTokenFromEnv() : options.token;
  if (!token) return { status: 'unavailable', message: WORK_CONTRACTORS_MESSAGES.unconfigured };
  const fetcher: FvsFetch = options.fetcher ?? ((url, init) => fetch(url, init));
  let target;
  try {
    target = matchFvsWork(work, await fvsWorksList(token, fetcher));
  } catch (cause) {
    if (cause instanceof FvsError) return { status: 'unavailable', message: `Não foi possível ler o Hub: ${cause.message}.` };
    throw cause;
  }
  if (!target) return { status: 'unavailable', message: WORK_CONTRACTORS_MESSAGES.unmatched };
  const key = target.id;
  const hit = cache.get(key);
  if (!options.fresh && hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const pending = load(token, key, fetcher);
  const entry = { at: Date.now(), value: pending };
  cache.set(key, entry);
  const forget = () => {
    if (cache.get(key) === entry) cache.delete(key);
  };
  pending.then(result => {
    if (result.status !== 'ok') forget();
  }, forget);
  return pending;
}

async function load(token: string, obraId: string, fetcher: FvsFetch): Promise<HubContractorsRead> {
  const [fvs, sst, workers] = await Promise.allSettled([
    fvsCall<Raw>(token, { consulta: 'empreiteiros', obra_id: obraId }, fetcher),
    fvsCall<Raw>(token, { consulta: 'sst_empresas', obra_id: obraId }, fetcher),
    fvsCall<SstWorkerRow>(token, { consulta: SST_WORKERS_CONSULTA, obra_id: obraId }, fetcher),
  ]);
  if (fvs.status === 'rejected' && sst.status === 'rejected' && workers.status === 'rejected') {
    const reason = fvs.reason instanceof FvsError ? fvs.reason.message : 'erro desconhecido';
    return { status: 'unavailable', message: `Não foi possível ler os empreiteiros do Hub: ${reason}.` };
  }
  const rows = (result: typeof fvs) =>
    result.status === 'fulfilled' ? result.value.rows.map(toHubRow).filter((r): r is HubContractor => !!r) : [];
  const fromWorkers = workers.status === 'fulfilled' ? hubRowsFromWorkers(workers.value.rows) : [];
  const times = [
    fvs.status === 'fulfilled' ? fvs.value.at : '',
    sst.status === 'fulfilled' ? sst.value.at : '',
    workers.status === 'fulfilled' ? workers.value.at : '',
  ]
    .filter(Boolean)
    .sort();
  // A contagem de colaboradores da sst_empresas (quando vier) vale mais que a soma dos funcionários listados.
  return {
    status: 'ok',
    readAt: times.at(-1) ?? new Date().toISOString(),
    contractors: mergeHubRows(rows(fvs), [...rows(sst), ...fromWorkers]),
  };
}
