import test from 'node:test';
import assert from 'node:assert/strict';
import type { FvsLocal, FvsNc, FvsSheet, FvsWork } from '../src/domain/fvs';
import { FVS_NCS_MESSAGES } from '../src/domain/fvs-ncs';
import { resetFvsWorksCache, type FvsFetch } from '../src/infrastructure/integrations/fvs/client';
import { readFvsNcs, resetFvsNcsCache } from '../src/infrastructure/integrations/fvs/ncs';

/* Leitor das NCs da FVS para o painel do curto prazo (09/12/2026): foco `ncs` do leitor da Claudia, resposta no
 * formato da rota, cache de 2 minutos por obra, falha não guardada. Dados fictícios no formato real da consulta. */

const WORKS: FvsWork[] = [
  { id: 'f-atm', nome: 'Atmos', sigla: 'ATM', sienge_building_id: 32, fase: 'em_obra', ativo: true },
  { id: 'f-blt', nome: 'Blentt', sigla: 'BLT', sienge_building_id: null, fase: 'em_obra', ativo: true },
];
const LOCAIS: FvsLocal[] = [
  { id: 'torre', parent_id: null, nivel: 'Torre', nome: 'ÚNICA', ordem: 1, ativo: true },
  { id: 'pav5', parent_id: 'torre', nivel: 'Pavimento', nome: 'PAV 05', ordem: 5, ativo: true },
  { id: 'ap503', parent_id: 'pav5', nivel: 'Apartamento', nome: 'AP 503', ordem: 3, ativo: true },
];
const FICHAS: FvsSheet[] = [
  {
    ficha_id: 'f1',
    ficha_modelo_id: 'm1',
    ficha_codigo: '012',
    ficha_nome: 'Revestimento cerâmico',
    local_id: 'ap503',
    empreiteiro_id: 'ajax',
    empreiteiro_nome: 'AJAX Empreiteira de Obras Ltda',
    status: 'assinada',
    situacao: null,
    data_ref: null,
    data_liberacao: null,
    vencimento: null,
    assinado_em: null,
  },
];
const nc = (over: Partial<FvsNc> & { id: string }): FvsNc => ({
  numero: 1,
  ficha_id: 'f1',
  local_id: 'ap503',
  status: 'aberta',
  severidade: 'leve',
  descricao: 'Rejunte do box',
  origem: 'envio',
  data_abertura: '2026-12-01',
  data_prazo: '2026-12-12',
  data_encerramento: null,
  tipo_encerramento: null,
  empreiteiro_resolucao_id: null,
  ...over,
});
const NCS: FvsNc[] = [
  nc({ id: 'nc-1', numero: 12, severidade: 'grave' }),
  nc({ id: 'nc-2', numero: 13, status: 'resolvida', data_encerramento: '2026-12-05' }),
];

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
const rows = (consulta: string, linhas: unknown[]) => ({ json: { consulta, gerado_em: '2026-12-09T10:31:00.000Z', linhas } });
const okHandler = (body: Record<string, unknown>) => {
  switch (body.consulta) {
    case 'obras':
      return rows('obras', WORKS);
    case 'ncs':
      return rows('ncs', NCS);
    case 'fichas':
      return rows('fichas', FICHAS);
    case 'locais':
      return rows('locais', LOCAIS);
    default:
      return rows(String(body.consulta), []);
  }
};
const ATMOS = { name: 'Atmos', code: 'ATM', siengeBuildingId: 32 };

test.beforeEach(() => {
  resetFvsWorksCache();
  resetFvsNcsCache();
});

test('lê NCs, fichas e locais da obra, separa abertas e encerradas e nomeia o empreiteiro pela ficha', async () => {
  const { fetcher, calls } = fakeFetch(okHandler);
  const result = await readFvsNcs(ATMOS, { token: 'chave-de-teste', fetcher });
  assert.ok(result.available);
  if (!result.available) return;
  assert.equal(result.fvsWork, 'Atmos');
  assert.equal(result.readAt, '2026-12-09T10:31:00.000Z');
  assert.deepEqual(
    result.open.map(i => [i.id, i.numero, i.contractorName, i.local, i.servico, i.severidade]),
    [['nc-1', 12, 'AJAX Empreiteira de Obras Ltda', 'PAV 05 › AP 503', 'Revestimento cerâmico', 'grave']],
  );
  assert.deepEqual(result.closed, [
    { id: 'nc-2', numero: 13, status: 'resolvida', tipoEncerramento: null, dataEncerramento: '2026-12-05', resolvedBy: null },
  ]);
  // A consulta das NCs vai sem período: todas as registradas até hoje.
  assert.deepEqual(
    calls.find(c => c.consulta === 'ncs'),
    { consulta: 'ncs', obra_id: 'f-atm' },
  );
  assert.deepEqual(calls.map(c => c.consulta).sort(), ['fichas', 'locais', 'ncs', 'obras']);
});

test('cache de 2 minutos por obra; fresh relê', async () => {
  const { fetcher, calls } = fakeFetch(okHandler);
  await readFvsNcs(ATMOS, { token: 't', fetcher });
  const before = calls.length;
  await readFvsNcs(ATMOS, { token: 't', fetcher });
  assert.equal(calls.length, before);
  await readFvsNcs(ATMOS, { token: 't', fetcher, fresh: true });
  assert.ok(calls.length > before);
  // Outra obra é outra entrada.
  await readFvsNcs({ name: 'Blentt', code: 'BLT', siengeBuildingId: null }, { token: 't', fetcher });
  assert.ok(calls.some(c => c.consulta === 'ncs' && c.obra_id === 'f-blt'));
});

test('sem chave não chama a FVS; obra sem correspondente e erro da FVS voltam o motivo, e a falha não fica guardada', async () => {
  const none = fakeFetch(okHandler);
  assert.deepEqual(await readFvsNcs(ATMOS, { token: null, fetcher: none.fetcher }), {
    available: false,
    reason: 'unconfigured',
    message: FVS_NCS_MESSAGES.unconfigured,
  });
  assert.equal(none.calls.length, 0);

  const { fetcher, calls } = fakeFetch(okHandler);
  assert.deepEqual(await readFvsNcs({ name: 'Nova Sede', code: 'NSD' }, { token: 't', fetcher }), {
    available: false,
    reason: 'unmatched',
    message: FVS_NCS_MESSAGES.unmatched,
  });
  assert.deepEqual(
    calls.map(c => c.consulta),
    ['obras'],
  );

  let fail = true;
  const flaky = fakeFetch(body =>
    body.consulta === 'ncs' && fail ? { status: 500, json: { error: 'erro_interno', correlation_id: 'abc-123' } } : okHandler(body),
  );
  const failed = await readFvsNcs(ATMOS, { token: 't', fetcher: flaky.fetcher });
  assert.equal(failed.available, false);
  if (failed.available) return;
  assert.equal(failed.reason, 'error');
  assert.match(failed.message, /^Não foi possível ler a FVS: /);
  fail = false;
  const retried = await readFvsNcs(ATMOS, { token: 't', fetcher: flaky.fetcher });
  assert.equal(retried.available, true);
});
