import test from 'node:test';
import assert from 'node:assert/strict';
import type { FvsWork } from '../src/domain/fvs';
import { contractorKey, type ContractorLink } from '../src/domain/hub-contractors';
import type { SstWorkerRow } from '../src/domain/presence';
import { resetFvsWorksCache, type FvsFetch } from '../src/infrastructure/integrations/fvs/client';
import {
  hubRowsFromWorkers,
  mergeHubRows,
  readHubContractors,
  resetHubContractorsCache,
  toHubRow,
} from '../src/infrastructure/integrations/fvs/hub-contractors';
import { readPortalWorkers, resetSstWorkersCache } from '../src/infrastructure/integrations/fvs/sst-workers';

/* Leitura dos empreiteiros do Hub da obra (10/12/2026, etapa 2): consultas `empreiteiros`, `sst_empresas` e
 * `sst_colaboradores_obra` juntas pelo id do Hub, cache de 10 minutos, falha não guardada; e a lista de presença
 * casando o funcionário pela ligação. Dados fictícios. */

const WORKS: FvsWork[] = [{ id: 'f-atm', nome: 'Atmos', sigla: 'ATM', sienge_building_id: 32, fase: 'em_obra', ativo: true }];
const ATMOS = { name: 'Atmos', code: 'ATM', siengeBuildingId: 32 };
const worker = (id: string, hubId: string, razao: string, cnpj: string | null = null): SstWorkerRow => ({
  colaborador_id: id,
  nome: `PESSOA ${id}`,
  empreiteiro_id: hubId,
  razao_social: razao,
  cnpj,
  funcao: 'Pedreiro',
  pior_status_fora_integracao: null,
  reprovado: 0,
  ressalva_vencida: 0,
  com_ressalva: 0,
  integrado_na_obra: true,
  pendencias: [],
});

function fakeFetch(handler: (body: Record<string, unknown>) => { status?: number; json: unknown }) {
  const calls: Record<string, unknown>[] = [];
  const fetcher: FvsFetch = async (_url, init) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    calls.push(body);
    const { status = 200, json } = handler(body);
    return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { fetcher, calls };
}
const rows = (linhas: unknown[], at = '2026-12-10T10:00:00.000Z') => ({ json: { gerado_em: at, linhas } });
const fail = { status: 400, json: { error: 'consulta_invalida' } };

test.beforeEach(() => {
  resetFvsWorksCache();
  resetHubContractorsCache();
  resetSstWorkersCache();
});

test('toHubRow aceita as grafias prováveis e descarta linha sem id ou sem nome', () => {
  assert.deepEqual(
    toHubRow({ empreiteiro_id: 'h1', empreiteiro_nome: ' ALFA  LTDA ', empreiteiro_cnpj: '12.345.678/0001-90', ncs_abertas: 3 }),
    {
      hubId: 'h1',
      name: 'ALFA LTDA',
      cnpj: '12345678000190',
      openNcs: 3,
      activeWorkers: null,
    },
  );
  assert.equal(toHubRow({ id: 'h2', razao_social: 'BETA', colaboradores_ativos: '4' })?.activeWorkers, 4);
  assert.equal(toHubRow({ id: 'h3' }), null);
  assert.equal(toHubRow({ nome: 'SEM ID' }), null);
});

test('hubRowsFromWorkers conta os funcionários por empreiteiro; mergeHubRows junta pelo id', () => {
  const fromWorkers = hubRowsFromWorkers([
    worker('1', 'h1', 'ALFA LTDA', '12345678000190'),
    worker('2', 'h1', 'ALFA LTDA'),
    worker('3', 'h2', 'BETA'),
  ]);
  assert.deepEqual(
    fromWorkers.map(h => [h.hubId, h.activeWorkers, h.cnpj]),
    [
      ['h1', 2, '12345678000190'],
      ['h2', 1, null],
    ],
  );
  const merged = mergeHubRows([{ hubId: 'h1', name: 'ALFA FORMAS LTDA', cnpj: null, openNcs: 5, activeWorkers: null }], fromWorkers);
  assert.deepEqual(
    merged.map(h => [h.hubId, h.name, h.cnpj, h.openNcs, h.activeWorkers]),
    [
      ['h1', 'ALFA FORMAS LTDA', '12345678000190', 5, 2],
      ['h2', 'BETA', null, null, 1],
    ],
  );
});

test('readHubContractors: junta as três consultas, aguenta a falha de duas e guarda 10 minutos', async () => {
  const { fetcher, calls } = fakeFetch(body => {
    if (body.consulta === 'obras') return rows(WORKS);
    if (body.consulta === 'empreiteiros')
      return rows([{ empreiteiro_id: 'h1', empreiteiro_nome: 'ALFA', ncs_abertas: 2 }], '2026-12-10T10:05:00.000Z');
    if (body.consulta === 'sst_empresas') return fail;
    return rows([worker('1', 'h1', 'ALFA'), worker('2', 'h9', 'NOVA')]);
  });
  const result = await readHubContractors(ATMOS, { token: 't', fetcher });
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.equal(result.readAt, '2026-12-10T10:05:00.000Z');
  assert.deepEqual(
    result.contractors.map(h => [h.hubId, h.openNcs, h.activeWorkers]),
    [
      ['h1', 2, 1],
      ['h9', null, 1],
    ],
  );
  assert.ok(calls.some(c => c.consulta === 'sst_colaboradores_obra' && c.obra_id === 'f-atm'));
  const before = calls.length;
  await readHubContractors(ATMOS, { token: 't', fetcher });
  assert.equal(calls.length, before, 'segunda leitura vem do cache');
  await readHubContractors(ATMOS, { token: 't', fetcher, fresh: true });
  assert.ok(calls.length > before, 'fresh relê');
});

test('readHubContractors: sem chave, obra fora da FVS ou as três consultas falhando', async () => {
  assert.equal((await readHubContractors(ATMOS, { token: null })).status, 'unavailable');
  const { fetcher } = fakeFetch(body => (body.consulta === 'obras' ? rows(WORKS) : fail));
  const missing = await readHubContractors({ name: 'Outra', code: 'XYZ', siengeBuildingId: null }, { token: 't', fetcher });
  assert.deepEqual(missing.status, 'unavailable');
  const failed = await readHubContractors(ATMOS, { token: 't', fetcher });
  assert.equal(failed.status, 'unavailable');
  if (failed.status === 'unavailable') assert.match(failed.message, /empreiteiros do Hub/);
});

test('lista de presença: a empresa ligada ao empreiteiro_id vale antes do nome', async () => {
  const { fetcher } = fakeFetch(body =>
    body.consulta === 'obras'
      ? rows(WORKS)
      : rows([worker('1', 'h1', 'RAZÃO SOCIAL QUE NÃO PARECE'), worker('2', 'h2', 'GESSO MINAS EIRELI')]),
  );
  const links: ContractorLink[] = [
    {
      workId: 'w',
      companyKey: contractorKey('Alfa Formas'),
      company: 'Alfa Formas',
      hubId: 'h1',
      cnpj: null,
      hubName: '',
      linkedBy: null,
      linkedAt: '',
    },
  ];
  const result = await readPortalWorkers(ATMOS, ['Alfa Formas', 'Gesso Minas'], { token: 't', fetcher, links });
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.deepEqual(
    result.workers.map(w => [w.id, w.company]),
    [
      ['1', 'Alfa Formas'],
      ['2', 'Gesso Minas'],
    ],
  );
});
