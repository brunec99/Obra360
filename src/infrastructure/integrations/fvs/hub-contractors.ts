import { matchFvsWork, type FvsWorkKey } from '../../../domain/fvs';
import { cnpjDigits, WORK_CONTRACTORS_MESSAGES, type HubContractor, type HubContractorsRead } from '../../../domain/hub-contractors';
import type { SstWorkerRow } from '../../../domain/presence';
import { FvsError, fvsCall, fvsTokenFromEnv, fvsWorksList, type FvsFetch } from './client';
import { SST_WORKERS_CONSULTA } from './sst-workers';

/** Os empreiteiros de uma obra no cadastro único do Hub de Engenharia (10/12/2026, etapa 2), para a ligação em
 * Configurações da obra. Lidos pela mesma consulta só de leitura da FVS (`fvs-consulta-obra360`, chave só no
 * servidor), com os nomes de campo do manual da consulta (FVS-CONSULTA-OBRA360.md, seção "NCs e empreiteiros",
 * enviado pelo Thiago em 10/12/2026 e conferido em 11/12/2026). Quatro consultas juntadas pelo id do Hub, que é o
 * mesmo nas quatro:
 *
 * - `empreiteiros` (por obra): os vinculados à obra no Hub e quem tem NC nela sem vínculo (`vinculado_a_obra =
 *   false`), com `id`, `nome`, `cnpj`, `ativo` e `ncs_abertas` (só status `aberta`);
 * - `ncs` com `status` aberta e em correção: a contagem de NCs pendentes por quem corrige (`empreiteiro_id`), que
 *   vale no lugar do `ncs_abertas` porque "em correção" participa (decisão do usuário em 11/12/2026);
 * - `sst_empresas` (portal do SST): SEM parâmetro, devolve todas as obras de uma vez; fica só a linha desta obra
 *   (`obra_id`), com `empreiteiro_id`, `razao_social`, `cnpj` e `colaboradores_ativos`;
 * - `sst_colaboradores_obra` (a da lista de presença, por obra): um funcionário por linha com `empreiteiro_id`,
 *   `razao_social` e `cnpj`, para contar quem tem gente na obra mesmo fora das outras.
 *
 * Cache de 10 minutos por obra; `fresh` relê. Uma consulta falhar não derruba as outras; todas falharem volta
 * `unavailable` com o motivo em português. Nenhum nome vai a log. */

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

/** Uma linha da consulta `empreiteiros`: `id` (o do Hub), `nome`, `cnpj`, `ativo`, `vinculado_a_obra`,
 * `ncs_abertas`. Linha sem id ou sem nome é descartada. */
export function fromEmpreiteiros(row: Raw): HubContractor | null {
  const hubId = str(row.id);
  const name = str(row.nome);
  if (!hubId || !name) return null;
  return {
    hubId,
    name,
    cnpj: cnpjDigits(row.cnpj),
    openNcs: num(row.ncs_abertas),
    activeWorkers: null,
    ...(row.ativo === false ? { inactive: true } : {}),
    ...(row.vinculado_a_obra === false ? { unlinked: true } : {}),
  };
}

/** Uma linha da `sst_empresas` (obra × empreiteiro, todas as obras de uma vez), só se for desta obra:
 * `empreiteiro_id`, `razao_social`, `cnpj`, `colaboradores_ativos`. */
export function fromSstEmpresas(row: Raw, obraId: string): HubContractor | null {
  if (str(row.obra_id) !== obraId) return null;
  const hubId = str(row.empreiteiro_id);
  const name = str(row.razao_social);
  if (!hubId || !name) return null;
  return { hubId, name, cnpj: cnpjDigits(row.cnpj), openNcs: null, activeWorkers: num(row.colaboradores_ativos) };
}

/** As NCs pendentes (aberta e em correção) por quem corrige, das linhas da `ncs` com o filtro de status. As que a FVS
 * esconde das telas dela (`nas_leituras_da_fvs = false`) e as sem empreiteiro não contam. */
export function pendingNcsByContractor(rows: readonly Raw[]): Map<string, { name: string; cnpj: string | null; count: number }> {
  const byId = new Map<string, { name: string; cnpj: string | null; count: number }>();
  for (const row of rows) {
    if (row.nas_leituras_da_fvs === false) continue;
    if (row.status !== 'aberta' && row.status !== 'em_correcao') continue;
    const hubId = str(row.empreiteiro_id);
    if (!hubId) continue;
    const current = byId.get(hubId);
    if (current) current.count++;
    else byId.set(hubId, { name: str(row.empreiteiro_nome), cnpj: cnpjDigits(row.empreiteiro_cnpj), count: 1 });
  }
  return byId;
}

/** Junta as listas pelo id do Hub: o nome e o CNPJ do primeiro que tiver, as contagens de cada consulta. Inativo se
 * a FVS disser; sem vínculo só se nenhuma outra consulta o puser na obra (o portal do SST com gente nela vale como
 * vínculo). */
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
    if (row.inactive) current.inactive = true;
    if (current.unlinked && !row.unlinked) delete current.unlinked;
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
  const [fvs, pending, sst, workers] = await Promise.allSettled([
    fvsCall<Raw>(token, { consulta: 'empreiteiros', obra_id: obraId }, fetcher),
    fvsCall<Raw>(token, { consulta: 'ncs', obra_id: obraId, status: ['aberta', 'em_correcao'] }, fetcher),
    fvsCall<Raw>(token, { consulta: 'sst_empresas' }, fetcher),
    fvsCall<SstWorkerRow>(token, { consulta: SST_WORKERS_CONSULTA, obra_id: obraId }, fetcher),
  ]);
  if ([fvs, pending, sst, workers].every(result => result.status === 'rejected')) {
    const reason = fvs.status === 'rejected' && fvs.reason instanceof FvsError ? fvs.reason.message : 'erro desconhecido';
    return { status: 'unavailable', message: `Não foi possível ler os empreiteiros do Hub: ${reason}.` };
  }
  const fromFvs = fvs.status === 'fulfilled' ? fvs.value.rows.map(fromEmpreiteiros).filter((r): r is HubContractor => !!r) : [];
  const fromSst =
    sst.status === 'fulfilled' ? sst.value.rows.map(row => fromSstEmpresas(row, obraId)).filter((r): r is HubContractor => !!r) : [];
  const fromWorkers = workers.status === 'fulfilled' ? hubRowsFromWorkers(workers.value.rows) : [];
  // A contagem de colaboradores da sst_empresas (quando vier) vale mais que a soma dos funcionários listados.
  const contractors = mergeHubRows(fromFvs, [...fromSst, ...fromWorkers]);
  if (pending.status === 'fulfilled') {
    // NCs pendentes (aberta e em correção) no lugar do ncs_abertas; quem tem NC pendente e não veio nas outras entra
    // como sem vínculo, para todo grupo do painel ter a sua linha.
    const counts = pendingNcsByContractor(pending.value.rows);
    for (const contractor of contractors) contractor.openNcs = counts.get(contractor.hubId)?.count ?? 0;
    const known = new Set(contractors.map(c => c.hubId));
    for (const [hubId, entry] of counts)
      if (!known.has(hubId) && entry.name)
        contractors.push({ hubId, name: entry.name, cnpj: entry.cnpj, openNcs: entry.count, activeWorkers: null, unlinked: true });
  }
  const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  contractors.sort((a, b) => collator.compare(a.name, b.name));
  const times = [fvs, pending, sst, workers]
    .map(result => (result.status === 'fulfilled' ? result.value.at : ''))
    .filter(Boolean)
    .sort();
  return { status: 'ok', readAt: times.at(-1) ?? new Date().toISOString(), contractors };
}
